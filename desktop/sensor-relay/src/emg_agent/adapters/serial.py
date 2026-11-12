"""Adaptateur capteur USB / port série (P11), piloté par un profil TOML.

- découverte via ``serial.tools.list_ports`` filtrée par les VID/PID du profil ;
  **sous macOS, seuls les ports ``/dev/cu.*`` sont proposés** (les paires
  ``/dev/tty.*`` sont bloquantes et dupliquées — voir docs/P11) ;
- lecture dans un thread dédié → file bornée → asyncio (aucun appel bloquant
  dans la boucle d'événements) ;
- décodage des trames par le module pur :mod:`serial_protocol` (synchro,
  longueur, CRC16), puis parser de payload du profil (P10) ;
- débranchement à chaud → ``AdapterDisconnected`` → reconnexion par le Device
  Manager **sans doublon** (l'état du parser survit aux reconnexions).

⚠️ Le protocole de trame est HYPOTHETIQUE (spike 06b non mesuré) : voir
``serial_protocol.py`` et ``documentation/acquisition-protocol/SENSOR_FINDINGS.md``.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import sys
import threading
import time
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from typing import Any, Protocol, cast

from emg_agent.adapters.base import (
    AdapterConnectionError,
    AdapterDisconnected,
    AdapterError,
    SensorAdapter,
)
from emg_agent.adapters.profiles import (
    SensorProfile,
    default_serial_profile_path,
    load_profile,
)
from emg_agent.adapters.prototype_v1.parser import make_parser_state, parse
from emg_agent.adapters.serial_protocol import feed, make_framer_state
from emg_agent.adapters.types import (
    AdapterEvent,
    AdapterEventKind,
    ChannelSpec,
    SampleFrame,
    SensorDescriptor,
    SensorInfo,
)
from emg_agent.protocol.models import ConnectionType

_log = logging.getLogger(__name__)

_FRAME_QUEUE_MAXSIZE = 2048
_READ_CHUNK = 2048


class _DeviceLost:
    """Sentinelle : le capteur s'est débranché en plein flux."""


@dataclass(slots=True)
class SerialAdapterStats:
    """Compteurs de pertes (exposés dans le statut, jamais de perte silencieuse)."""

    dropped_frames: int = 0  # file de trames pleine
    invalid_frames: int = 0  # CRC / longueur invalides (serial_protocol)
    garbage_bytes: int = 0  # octets jetés avant resynchronisation
    duplicates: int = 0  # compteur d'échantillon en double
    lost_samples: int = 0  # trous dans le compteur


class _PortInfo(Protocol):
    """Attribus de ``serial.tools.list_ports.ListPortInfo`` utilisés ici."""

    device: str
    description: str
    product: str | None
    serial_number: str | None
    vid: int | None
    pid: int | None


class _SerialPort(Protocol):
    """Surface d'un port série ouvert (pyserial ou faux port de test)."""

    def read(self, size: int) -> bytes: ...

    def close(self) -> None: ...


@dataclass(frozen=True, slots=True)
class _DiscoveredPort:
    device: str  # chemin réel du port (ex. /dev/cu.usbmodem1)
    serial_number: str | None


class SerialAdapter(SensorAdapter):
    """Adaptateur série générique : profil + thread de lecture + files asyncio."""

    name = "serial"

    def __init__(
        self,
        *,
        profile: SensorProfile | None = None,
        port_factory: Callable[[SensorDescriptor], _SerialPort] | None = None,
        list_ports_fn: Callable[[], list[_PortInfo]] | None = None,
    ) -> None:
        self._profile = (
            profile if profile is not None else load_profile(default_serial_profile_path())
        )
        if self._profile.serial is None:
            raise ValueError(
                f"Profil {self._profile.code!r} sans section [serial] : "
                "impossible de l'utiliser avec le transport série"
            )
        self._port_factory = port_factory or _default_port_factory(self._profile)
        self._list_ports_fn = list_ports_fn or _default_list_ports

        self._descriptor: SensorDescriptor | None = None
        self._info: SensorInfo | None = None
        self._port: _SerialPort | None = None
        self._connected = False
        self._device_lost = False
        # Survit aux reconnexions : reprise du flux sans doublon (compteur vu).
        self._framer = make_framer_state()
        self._parser_state = make_parser_state()
        self._discovered: dict[str, _DiscoveredPort] = {}
        self._reader: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._stop = threading.Event()
        self._flushed_bytes = 0  # bytes purgés à l'ouverture (comptés)
        self.stats = SerialAdapterStats()
        self._frames: asyncio.Queue[SampleFrame | _DeviceLost | None] = asyncio.Queue(
            maxsize=_FRAME_QUEUE_MAXSIZE
        )
        self._events: asyncio.Queue[AdapterEvent | None] = asyncio.Queue()

    # ------------------------------------------------------------------ scan

    async def discover(self) -> list[SensorDescriptor]:
        """Liste les ports série (filtre VID/PID du profil, ``/dev/cu.*`` sur macOS)."""
        try:
            infos = await asyncio.get_running_loop().run_in_executor(None, self._list_ports_fn)
        except Exception as exc:
            raise AdapterConnectionError(
                f"Découverte des ports série impossible : {exc!r}"
            ) from exc

        descriptors: list[SensorDescriptor] = []
        for info in _select_ports(infos):
            if not _matches_profile(self._profile, info):
                continue
            identifier = info.serial_number or info.device
            label = f"{info.product or 'Capteur série'}" + (
                f" ({info.serial_number})" if info.serial_number else ""
            )
            self._discovered[identifier] = _DiscoveredPort(info.device, info.serial_number)
            descriptors.append(
                SensorDescriptor(identifier=identifier, name=label, transport=ConnectionType.SERIAL)
            )
        return descriptors

    # --------------------------------------------------------------- connect

    async def connect(self, descriptor: SensorDescriptor) -> SensorInfo:
        """Ouvre le port (paramètres du profil) et lance le thread de lecture."""
        if self._connected:
            raise AdapterError("Déjà connecté (appeler d'abord disconnect())")
        discovered = self._discovered.get(descriptor.identifier)
        if discovered is None:
            # Permet quand même de connecter un port connu hors découverte.
            discovered = _DiscoveredPort(descriptor.identifier, None)

        def _open() -> _SerialPort:
            return self._port_factory(
                SensorDescriptor(
                    identifier=discovered.device,
                    name=descriptor.name,
                    transport=ConnectionType.SERIAL,
                )
            )

        try:
            port = await asyncio.get_running_loop().run_in_executor(None, _open)
            # Purge les bytes tamponnés avant la connexion (reconnexion après
            # coupure) : sans cela, de vieilles trames seraient re-décodées.
            self._flushed_bytes = await asyncio.get_running_loop().run_in_executor(
                None, _flush_stale, port
            )
        except Exception as exc:
            raise AdapterConnectionError(
                f"Ouverture du port série impossible ({discovered.device}): {exc!r} "
                "(périphérique débranché ? pilote manquant ?)"
            ) from exc

        channels = tuple(
            ChannelSpec(
                id=ch.id,
                data_type=ch.data_type,
                units=ch.units,
                sample_rate=self._profile.sample_rate,
                resolution=ch.resolution,
                scale=ch.scale,
            )
            for ch in self._profile.channels
        )
        info = SensorInfo(
            model_code=self._profile.code,
            serial_number=discovered.serial_number,
            firmware=None,  # le transport série n'expose pas de version de firmware
            channels=channels,
        )

        # Files propres à chaque connexion (sentinelles d'un flux précédent).
        self._frames = asyncio.Queue[SampleFrame | _DeviceLost | None](maxsize=_FRAME_QUEUE_MAXSIZE)
        self._events = asyncio.Queue[AdapterEvent | None]()
        self._port = port
        self._descriptor = descriptor
        self._info = info
        self._connected = True
        self._device_lost = False
        self._stop.clear()
        self._loop = asyncio.get_running_loop()
        self._reader = threading.Thread(
            target=self._read_loop, name="serial-adapter-reader", daemon=True
        )
        self._reader.start()
        await self._events.put(
            AdapterEvent(kind=AdapterEventKind.CONNECTED, descriptor=descriptor, info=info)
        )
        return info

    async def disconnect(self) -> None:
        """Arrête le thread de lecture, ferme le port (flux terminé sans exception)."""
        if not self._connected and self._port is None:
            return
        self._connected = False
        self._stop.set()
        port, self._port = self._port, None
        reader, self._reader = self._reader, None
        if port is not None:
            with contextlib.suppress(Exception):
                await asyncio.get_running_loop().run_in_executor(None, port.close)
        if reader is not None and reader.is_alive():
            reader.join(timeout=2.0)
            if reader.is_alive():  # pragma: no cover - dépend du timing OS
                _log.warning("thread de lecture série n'a pas terminé dans les temps")
        previous_info = self._info
        self._info = None
        await self._events.put(
            AdapterEvent(
                kind=AdapterEventKind.DISCONNECTED,
                descriptor=self._descriptor,
                info=previous_info,
            )
        )
        await self._events.put(None)
        with contextlib.suppress(asyncio.QueueFull):
            self._frames.put_nowait(None)

    def info(self) -> SensorInfo | None:
        return self._info

    @property
    def connected(self) -> bool:
        return self._connected

    # ------------------------------------------------------------------ flux

    async def stream(self) -> AsyncIterator[SampleFrame]:
        """Trames décodées ; ``AdapterDisconnected`` si le capteur se débranche.

        Une déconnexion propre (:meth:`disconnect`) termine le flux sans
        exception ; un débranchement à chaud lève :class:`AdapterDisconnected`
        (le Device Manager relance la connexion, sans trame en double).
        """
        if not self._connected:
            raise AdapterError("stream() appelé sans connexion")
        while True:
            item = await self._frames.get()
            if item is None:
                return
            if isinstance(item, _DeviceLost):
                raise AdapterDisconnected("débranchement du capteur série détecté")
            yield item

    async def events(self) -> AsyncIterator[AdapterEvent]:
        while True:
            event = await self._events.get()
            if event is None:
                return
            yield event

    # ------------------------------------------------------------- thread I/O

    def _read_loop(self) -> None:
        """Thread dédié : lecture bloquante → trames décodées → file asyncio.

        La file asyncio n'est pas thread-safe : chaque insertion passe par
        ``call_soon_threadsafe`` (débit faible : ~20 trames/s).
        """
        assert self._port is not None
        port = self._port
        while not self._stop.is_set():
            try:
                data = port.read(_READ_CHUNK)
            except Exception as exc:
                _log.info("lecture série interrompue : %s", exc)
                self._signal_lost(f"erreur de lecture : {exc!r}")
                break
            if not data:
                continue  # timeout de lecture, port silencieux (normal)
            payloads = feed(data, self._framer, expected_size=self._profile.frame_payload_size)
            for payload in payloads:
                frames = parse(payload, self._profile, self._parser_state)
                for frame in frames:
                    self._schedule_enqueue(frame)
            # Aucune perte silencieuse : les compteurs du décodage sont exposés.
            self.stats.invalid_frames = self._framer.invalid_frames
            self.stats.garbage_bytes = self._framer.garbage_bytes + self._flushed_bytes
            self.stats.duplicates = self._parser_state.duplicates
            self.stats.lost_samples = self._parser_state.lost_samples

    def _enqueue_frame(self, frame: SampleFrame) -> None:
        """Insère une trame dans la file (exécuté sur le thread de la boucle)."""
        try:
            self._frames.put_nowait(frame)
        except asyncio.QueueFull:
            self.stats.dropped_frames += 1
            _log.warning("file de trames série pleine : trame perdue (comptée)")

    def _schedule_enqueue(self, frame: SampleFrame) -> None:
        loop = self._loop
        if loop is not None and loop.is_running():
            with contextlib.suppress(RuntimeError):
                loop.call_soon_threadsafe(self._enqueue_frame, frame)
        else:  # pragma: no cover - boucle fermée (arrêt du daemon)
            self.stats.dropped_frames += 1

    def _signal_lost(self, reason: str) -> None:
        if self._device_lost or not self._connected:
            return
        self._device_lost = True
        loop = self._loop
        if loop is not None and loop.is_running():
            with contextlib.suppress(RuntimeError):
                loop.call_soon_threadsafe(self._put_lost, reason)
        else:  # pragma: no cover - boucle déjà fermée (arrêt du daemon)
            self._put_lost(reason)

    def _put_lost(self, reason: str) -> None:
        with contextlib.suppress(asyncio.QueueFull):
            self._frames.put_nowait(_DeviceLost())
        with contextlib.suppress(asyncio.QueueFull):
            self._events.put_nowait(
                AdapterEvent(
                    kind=AdapterEventKind.DISCONNECTED,
                    descriptor=self._descriptor,
                    info=self._info,
                    error=reason,
                )
            )


def _flush_stale(port: _SerialPort) -> int:
    """Purge les bytes déjà tamponnés au moment de l'ouverture (comptés).

    Après une coupure, le port peut contenir des trames produites pendant la
    déconnexion : elles seraient re-décodées en double à la reconnexion. On
    attend un court silence pour vider le tampon ; les octets purgés sont
    comptés dans ``garbage_bytes`` (jamais de perte silencieuse).
    """
    deadline = time.monotonic() + 0.15
    flushed = 0
    while time.monotonic() < deadline:
        data = port.read(_READ_CHUNK)
        if not data:
            break  # silence : tampon vide
        flushed += len(data)
    return flushed


def _default_list_ports() -> list[Any]:
    from serial.tools.list_ports import comports

    return list(comports())


def _default_port_factory(profile: SensorProfile) -> Callable[[SensorDescriptor], _SerialPort]:
    def make(descriptor: SensorDescriptor) -> _SerialPort:
        import serial

        params = profile.serial
        assert params is not None  # vérifié dans __init__
        port = serial.Serial(
            port=descriptor.identifier,
            baudrate=params.baud_rate,
            bytesize=params.bytesize,
            parity=params.parity,
            stopbits=params.stopbits,
            timeout=0.1,  # lecture non bloquante : le thread vérifie l'arrêt
        )
        return cast("_SerialPort", port)

    return make


def _select_ports(infos: list[_PortInfo]) -> list[_PortInfo]:
    """Sous macOS, ne proposer que les ports ``/dev/cu.*`` (P11).

    Les paires ``/dev/tty.*`` sont des vues « bloquantes » des mêmes puces :
    elles dupliquent la découverte et peuvent se verrouiller. En l'absence de
    port ``cu.*`` (cas rare), on dégrade en douceur vers la liste complète.

    (Forme de condition composée comme dans ``cli.py`` : mypy ne réduit pas
    ``sys.platform`` dans ce cas, contrairement à une comparaison seule.)
    """
    if sys.platform == "darwin" and infos:
        cu_ports = [info for info in infos if info.device.startswith("/dev/cu.")]
        if cu_ports:
            return cu_ports
    return infos


def _matches_profile(profile: SensorProfile, info: _PortInfo) -> bool:
    """Filtre VID/PID du profil (vide = pas de filtre)."""
    if not profile.usb_vids and not profile.usb_pids:
        return True
    # Un port non-USB (vid/pid absents) ne passe pas un filtre USB déclaré.
    if info.vid is None or info.pid is None:
        return False
    return (not profile.usb_vids or info.vid in profile.usb_vids) and (
        not profile.usb_pids or info.pid in profile.usb_pids
    )
