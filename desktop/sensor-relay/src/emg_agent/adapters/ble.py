"""Transport BLE (``bleak``) — P10.

Un adaptateur BLE = profil du capteur (``adapters/profiles/``) + parser pur
(``adapters/<modele>/parser.py``) + ce transport générique. Le reste du code ne
connaît jamais le modèle de capteur. Le parser est sélectionné par le profil
(``adapters.parsers.parser_for``).

Spécificités macOS (docs/P10-ble-adapter-macos.md) :
- pas d'adresse MAC stable (CoreBluetooth) : l'identifiant local est un UUID ;
  la correspondance UUID ↔ numéro de série (service Device Information) est
  mémorisée dans ``data_dir()/ble-identities.json`` ;
- permission Bluetooth : sans autorisation, le scan ne trouve rien — les
  erreurs d'ici expliquent ce cas (voir aussi ``doctor``).

Dépendance injectable pour la CI : ``client_factory`` (retourne un client type
``bleak.BleakClient``) et ``discover_fn`` (scan). Sans injection, le vrai
``bleak`` est importé paresseusement.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast

from emg_agent.adapters.base import (
    AdapterConnectionError,
    AdapterDisconnected,
    AdapterError,
    SensorAdapter,
)
from emg_agent.adapters.parsers import parser_for
from emg_agent.adapters.profiles import SensorProfile, default_profile_path, load_profile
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

# Service Device Information (Bluetooth SIG) + service batterie.
_DIS_SERVICE = "0000180a-0000-1000-8000-00805f9b34fb"
_MODEL_CHAR = "00002a24-0000-1000-8000-00805f9b34fb"
_SERIAL_CHAR = "00002a25-0000-1000-8000-00805f9b34fb"
_FIRMWARE_CHAR = "00002a26-0000-1000-8000-00805f9b34fb"
_BATTERY_SERVICE = "0000180f-0000-1000-8000-00805f9b34fb"
_BATTERY_LEVEL_CHAR = "00002a19-0000-1000-8000-00805f9b34fb"

# ``Any`` volontaire à la frontière bleak (bibliothèque tierce, API instable) :
# le contrat réel est celui de ``bleak.BleakClient``, reproduit par les faux.
ClientFactory = Callable[[str], Any]
DiscoverFn = Callable[[float], Awaitable[list[tuple[str, str]]]]  # (timeout) → [(adresse, nom)]

_FRAME_QUEUE_MAXSIZE = 2048


@dataclass(frozen=True, slots=True)
class _DeviceLost:
    """Sentinelle interne : le capteur s'est déconnecté en plein flux."""


@dataclass(slots=True)
class BleAdapterStats:
    """Compteurs de pertes/anomalies du transport (aucune perte silencieuse)."""

    dropped_frames: int = 0  # file interne pleine
    invalid_payloads: int = 0  # trames mal formées (voir parser)
    duplicate_notifications: int = 0  # notifications dupliquées (dé-dupliquées)
    lost_samples: int = 0  # échantillons manquants (trous du compteur)
    reconnects: int = 0


class BleAdapter(SensorAdapter):
    """Adaptateur capteur BLE générique, piloté par un profil TOML."""

    name = "ble"

    def __init__(
        self,
        *,
        profile: SensorProfile | None = None,
        client_factory: ClientFactory | None = None,
        discover_fn: DiscoverFn | None = None,
        connect_timeout: float = 10.0,
        scan_timeout: float = 10.0,  # comme le POC (myo_live.py) : fenêtre de scan large
        identities_path: Path | None = None,
    ) -> None:
        self._profile = profile if profile is not None else load_profile(default_profile_path())
        self._client_factory = client_factory or _default_client_factory
        self._discover_fn = discover_fn or _default_discover(self._profile)
        self._connect_timeout = connect_timeout
        self._scan_timeout = scan_timeout
        self._identities_path = identities_path

        self._descriptor: SensorDescriptor | None = None
        self._info: SensorInfo | None = None
        self._client: Any = None
        self._connected = False
        self._device_lost = False
        # Sélection du parser pur par profil (``adapters.parsers.parser_for``).
        self._parse_fn, self._state_factory = parser_for(self._profile)
        self._characteristic_uuid: str | None = None  # caractéristique réelle utilisée
        # L'état du parser survit aux reconnexions : reprise du flux sans
        # doublon (un compteur déjà vu est dé-dupliqué).
        self._lost_task: asyncio.Task[None] | None = None
        self._parser_state = self._state_factory()
        self._frames: asyncio.Queue[SampleFrame | _DeviceLost | None] = asyncio.Queue(
            maxsize=_FRAME_QUEUE_MAXSIZE
        )
        self._events: asyncio.Queue[AdapterEvent | None] = asyncio.Queue()
        self.stats = BleAdapterStats()

    # ------------------------------------------------------------------ scan

    async def discover(self) -> list[SensorDescriptor]:
        """Scan BLE filtré par le profil (préfixe d'annonce / UUID de service)."""
        try:
            found = await self._discover_fn(self._scan_timeout)
        except Exception as exc:  # Bluetooth éteint, permission refusée…
            raise AdapterConnectionError(
                f"Scan BLE impossible : {exc!r} (sur macOS, vérifier la permission "
                "Bluetooth de l'application qui lance Python — Réglages Système → "
                "Confidentialité et sécurité → Bluetooth)"
            ) from exc
        descriptors: list[SensorDescriptor] = []
        for address, name in found:
            label = _decorate_name(address, name, self._read_identities())
            descriptors.append(
                SensorDescriptor(identifier=address, name=label, transport=ConnectionType.BLE)
            )
        return descriptors

    # --------------------------------------------------------------- connect

    async def connect(self, descriptor: SensorDescriptor) -> SensorInfo:
        """Connecte au capteur, lit le Device Information, s'abonne aux notifs."""
        if self._connected:
            raise AdapterError("Déjà connecté (appeler d'abord disconnect())")
        try:
            client = self._client_factory(descriptor.identifier)
            await client.connect(timeout=self._connect_timeout)
        except Exception as exc:
            raise AdapterConnectionError(
                f"Connexion BLE refusée ({descriptor.identifier}): {exc!r}"
            ) from exc

        model, serial, firmware = await _read_device_information(client)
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
            model_code=model or self._profile.code,
            serial_number=serial,
            firmware=firmware,
            channels=channels,
        )
        # Abonnement aux notifications : d'abord la caractéristique déclarée
        # par le profil ; repli « POC » (première caractéristique non standard
        # avec notify) si le firmware ne correspond pas au profil documenté.
        used_uuid: str | None = None
        documented = self._profile.data_characteristic_uuid
        if documented:
            try:
                await client.start_notify(documented, self._on_notify)
                used_uuid = str(documented)
            except Exception as exc:
                _log.info(
                    "caractéristique documentée %s inutilisable (%r) — repli dynamique",
                    documented,
                    exc,
                )
        if used_uuid is None:  # repli POC
            characteristic = await _find_notify_characteristic(client)
            if characteristic is None:
                with contextlib.suppress(Exception):
                    await client.disconnect()
                raise AdapterConnectionError(
                    "Abonnement aux notifications impossible : aucune caractéristique "
                    "non standard « notify » trouvée sur le capteur"
                )
            try:
                await client.start_notify(str(characteristic.uuid), self._on_notify)
            except Exception as exc:
                with contextlib.suppress(Exception):
                    await client.disconnect()
                raise AdapterConnectionError(
                    f"Abonnement aux notifications impossible : {exc!r}"
                ) from exc
            used_uuid = str(characteristic.uuid)
            _log.info("caractéristique notify dynamique utilisée : %s", used_uuid)
        self._characteristic_uuid = used_uuid

        # Files propres à chaque connexion (les sentinelles d'un flux précédent
        # ne doivent pas polluer le nouveau).
        self._frames = asyncio.Queue(maxsize=_FRAME_QUEUE_MAXSIZE)
        self._events = asyncio.Queue()
        self._client = client
        self._descriptor = descriptor
        self._info = info
        self._connected = True
        self._device_lost = False
        with contextlib.suppress(Exception):
            if hasattr(client, "set_disconnection_callback"):
                client.set_disconnection_callback(self._on_device_lost_sync)
        self._remember_identity(descriptor.identifier, info)
        await self._events.put(
            AdapterEvent(kind=AdapterEventKind.CONNECTED, descriptor=descriptor, info=info)
        )
        battery = await _read_battery_level(client)
        if battery is not None:
            await self._events.put(
                AdapterEvent(
                    kind=AdapterEventKind.BATTERY,
                    descriptor=descriptor,
                    info=info,
                    battery_level=battery,
                )
            )
        return info

    async def disconnect(self) -> None:
        """Ferme la connexion proprement (le flux se termine sans exception)."""
        if not self._connected and self._client is None:
            return
        self._connected = False
        client, self._client = self._client, None
        if client is not None:
            with contextlib.suppress(Exception):
                if hasattr(client, "set_disconnection_callback"):
                    client.set_disconnection_callback(None)
                if self._characteristic_uuid:
                    await client.stop_notify(self._characteristic_uuid)
                await client.disconnect()
        self._characteristic_uuid = None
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
        """Trames décodées ; ``AdapterDisconnected`` si le capteur se perd.

        Une déconnexion propre (:meth:`disconnect`) termine le flux sans
        exception ; une perte inattendue du capteur lève
        :class:`AdapterDisconnected` (le Device Manager relance la connexion).
        """
        if not self._connected:
            raise AdapterError("stream() appelé sans connexion")
        while True:
            item = await self._frames.get()
            if item is None:
                return
            if isinstance(item, _DeviceLost):
                raise AdapterDisconnected("déconnexion inattendue du capteur")
            yield item

    async def events(self) -> AsyncIterator[AdapterEvent]:
        while True:
            event = await self._events.get()
            if event is None:
                return
            yield event

    # ------------------------------------------------------------- callbacks

    def _on_notify(self, characteristic: Any, data: bytearray) -> None:
        """Callback de notification (thread de la boucle asyncio, synchrone)."""
        frames = self._parse_fn(bytes(data), self._profile, self._parser_state)
        # Aucune perte silencieuse : les compteurs du parser sont exposés ici.
        self.stats.invalid_payloads = self._parser_state.invalid_payloads
        self.stats.duplicate_notifications = self._parser_state.duplicates
        self.stats.lost_samples = self._parser_state.lost_samples
        for frame in frames:
            try:
                self._frames.put_nowait(frame)
            except asyncio.QueueFull:
                self.stats.dropped_frames += 1
                _log.warning("file de trames BLE pleine : trame perdue (comptée)")

    def _on_device_lost_sync(self) -> None:
        """Callback de déconnexion inattendue de bleak (synchrone)."""
        loop = asyncio.get_running_loop()
        self._lost_task = loop.create_task(self._handle_device_lost())

    async def _handle_device_lost(self) -> None:
        if not self._connected or self._device_lost:
            return
        self._device_lost = True
        self._connected = False
        client, self._client = self._client, None
        if client is not None:
            with contextlib.suppress(Exception):
                await client.disconnect()
        await self._events.put(
            AdapterEvent(
                kind=AdapterEventKind.DISCONNECTED,
                descriptor=self._descriptor,
                info=self._info,
                error="déconnexion inattendue du capteur",
            )
        )
        await self._events.put(None)
        with contextlib.suppress(asyncio.QueueFull):
            self._frames.put_nowait(_DeviceLost())

    # ------------------------------------------------------------- identités

    def _read_identities(self) -> dict[str, dict[str, str]]:
        path = self._identities_path or _default_identities_path()
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return cast("dict[str, dict[str, str]]", data)

    def _remember_identity(self, address: str, info: SensorInfo) -> None:
        path = self._identities_path or _default_identities_path()
        identities = self._read_identities()
        entry: dict[str, str] = {"model": info.model_code}
        if info.serial_number is not None:
            entry["serial"] = info.serial_number
        identities[address] = entry
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(identities, indent=2), encoding="utf-8")
        except OSError as exc:  # persister l'identité ne doit pas casser la séance
            _log.warning("impossible de mémoriser l'identité BLE : %r", exc)


def _decorate_name(address: str, name: str, identities: dict[str, dict[str, str]]) -> str:
    """Nom d'affichage : annonce + numéro de série connu (pas l'adresse MAC)."""
    entry = identities.get(address)
    if entry and "serial" in entry:
        return f"{name} ({entry['serial']})" if name else entry["serial"]
    return name


def _default_identities_path() -> Path:
    from emg_agent.paths import data_dir

    return data_dir() / "ble-identities.json"


# ------------------------------------------------------------------- défauts


def _default_client_factory(address: str) -> Any:
    from bleak import BleakClient

    return BleakClient(address)


async def _find_notify_characteristic(client: Any) -> Any | None:
    """Repli POC : première caractéristique non standard avec notify.

    Même logique que le script POC (``find_notify_characteristic``) : on ignore
    les services BLE standard (Generic Access/GATT) et on choisit la première
    caractéristique dont les propriétés incluent ``notify``.
    """
    try:
        services = client.services
        if not services:
            return None
        for service in services:
            if str(service.uuid).lower().startswith(("00001800", "00001801")):
                continue
            for characteristic in service.characteristics:
                if "notify" in (characteristic.properties or []):
                    return characteristic
    except (AttributeError, TypeError):
        pass
    return None


def _default_discover(
    profile: SensorProfile,
) -> Callable[[float], Awaitable[list[tuple[str, str]]]]:
    """Scan ``bleak`` filtré par profil (UUID de service et/ou préfixe d'annonce)."""
    from bleak import BleakScanner

    async def _discover(timeout: float) -> list[tuple[str, str]]:
        prefix = profile.advertisement_name_prefix
        if prefix:
            # Filtre par nom d'annonce UNIQUEMENT, comme le POC myo_live.py :
            # le shield publie un nom stable « MyoWare* » ; CoreBluetooth n'expose
            # pas d'adresse MAC stable et le service UUID n'est pas toujours
            # annoncé dans la réponse de scan — le nom d'annonce est la seule
            # option fiable (POC validé sur le shield réel). On collecte TOUS les
            # appareils correspondants (dédupliqués par adresse — ``return_adv``
            # indexe par adresse) plutôt qu'un seul premier résultat
            # (comportement de ``find_device_by_filter``).
            found = await BleakScanner.discover(timeout=timeout, return_adv=True)
            seen: list[tuple[str, str]] = []
            for address, (device, adv) in found.items():
                name = adv.local_name or device.name or ""
                if name.startswith(prefix):
                    seen.append((address, name))
            return seen
        if profile.service_uuid:
            devices = await BleakScanner.discover(
                timeout=timeout, service_uuids=[profile.service_uuid]
            )
        else:
            devices = await BleakScanner.discover(timeout=timeout)
        return [(device.address, device.name or "") for device in devices]

    return _discover


async def _read_device_information(client: Any) -> tuple[str | None, str | None, str | None]:
    """Lit modèle / série / firmware (Device Information), sans échouer."""
    try:
        services = client.services
        service = services.get_service(_DIS_SERVICE) if services else None
        if service is None:
            return (None, None, None)

        async def _read(char_uuid: str) -> str | None:
            characteristic = service.get_characteristic(char_uuid)
            if characteristic is None:
                return None
            data = await client.read_gatt_char(characteristic)
            text = bytes(data).decode("utf-8", errors="replace").strip("\x00 ")
            return text or None

        model, serial, firmware = await asyncio.gather(
            _read(_MODEL_CHAR), _read(_SERIAL_CHAR), _read(_FIRMWARE_CHAR)
        )
        return (model, serial, firmware)
    except Exception as exc:  # capteur sans DIS : pas grave
        _log.debug("lecture Device Information impossible : %r", exc)
        return (None, None, None)


async def _read_battery_level(client: Any) -> float | None:
    """Niveau de batterie (%) si le service est exposé, sinon None."""
    try:
        services = client.services
        service = services.get_service(_BATTERY_SERVICE) if services else None
        if service is None:
            return None
        characteristic = service.get_characteristic(_BATTERY_LEVEL_CHAR)
        if characteristic is None:
            return None
        data = await client.read_gatt_char(characteristic)
        level = int.from_bytes(bytes(data[:1]), "little")
        return float(level) if 0 <= level <= 100 else None
    except Exception:
        return None
