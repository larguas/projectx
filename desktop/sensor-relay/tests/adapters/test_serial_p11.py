"""Tests de l'adaptateur série (P11) avec un port virtuel (``os.openpty``).

Le « capteur » est factice : il écrit des trames encadrées (``serial_protocol``)
du côté maître d'un pty ; l'adaptateur lit le côté esclave par son chemin.
Couvre : suite de contrat P03, trames valides/corrompues/coupées, débit élevé,
débranchement à chaud, reconnexion sans doublon. Les tests sur vrai matériel
sont dans ``test_serial_hardware.py`` (marqueur ``hardware``). Sous Windows,
le fichier est sauté en bloc (marqueur ``posix``, P15) : le port virtuel pty
n'existe pas — voir la checklist matériel de P10 à relancer sur un PC.
"""

from __future__ import annotations

import asyncio
import contextlib
import itertools
import os
import struct
import threading
from collections.abc import Iterator
from dataclasses import dataclass

import pytest

from emg_agent.adapters.base import AdapterDisconnected
from emg_agent.adapters.profiles import SensorProfile, default_serial_profile_path, load_profile
from emg_agent.adapters.serial import SerialAdapter, _matches_profile
from emg_agent.adapters.serial_protocol import make_frame
from emg_agent.adapters.types import SampleFrame, SensorDescriptor

from .contract import SensorAdapterContract

# Port virtuel via pty : POSIX uniquement — sautés sous Windows (P15).
pytestmark = pytest.mark.posix

STEP = 50  # échantillons par trame (profil prototype_v1)


@dataclass
class FakePortInfo:
    """Équivalent minimal de ``serial.tools.list_ports.ListPortInfo``."""

    device: str
    description: str = "capteur factice"
    product: str | None = "EMG-PROTO"
    serial_number: str | None = "SN001"
    vid: int | None = 0xCAFE
    pid: int | None = 0xD001


def make_payload(counter: int, profile: SensorProfile) -> bytes:
    """Payload dans l'agencement du profil (compteur u32 + canaux i16)."""
    out = bytearray(counter.to_bytes(4, "little"))
    for _ in profile.channels:
        n = profile.samples_per_frame
        raw = [(counter + i) % 30000 for i in range(n)]
        out += struct.pack(f"<{n}h", *raw)
    return bytes(out)


class FakePort:
    """Port série factice : lecture du côté esclave du pty (timeout select)."""

    def __init__(self, fd: int) -> None:
        import termios
        import tty

        self._fd = fd
        self.closed = False
        # Le pty est en mode canonique par défaut (N_TTY : tampon ligne par
        # ligne, contrôle de flux XON/XOFF) — inutilisable pour du binaire.
        tty.setraw(fd)
        termios.tcflush(fd, termios.TCIFLUSH)

    def read(self, size: int) -> bytes:
        import select

        if self.closed:
            raise OSError("port fermé")
        ready, _, _ = select.select([self._fd], [], [], 0.05)
        if not ready:
            return b""
        data = os.read(self._fd, size)
        if not data:
            raise OSError("EIO : côté maître du pty fermé (débranchement)")
        return data

    def close(self) -> None:
        if not self.closed:
            self.closed = True
            with contextlib.suppress(OSError):
                os.close(self._fd)


class FakeSensor:
    """Capteur factice : écrit des trames encadrées du côté maître d'un pty."""

    def __init__(self, profile: SensorProfile) -> None:
        self.profile = profile
        self.master_fd, self.slave_fd = os.openpty()
        self.path = os.ttyname(self.slave_fd)
        self.counter = 0
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._master_closed = False

    def start(self, interval: float = 0.05) -> None:
        if self._thread is not None:
            return
        self._interval = interval
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def _run(self) -> None:
        while not self._stop.is_set():
            try:
                self.write_raw(make_frame(make_payload(self.counter, self.profile)))
                self.counter += STEP
            except OSError:
                return  # débranchement : côté maître fermé
            self._stop.wait(self._interval)

    def write_raw(self, data: bytes) -> None:
        view = memoryview(data)
        while view:
            written = os.write(self.master_fd, view)
            view = view[written:]

    def unplug(self) -> None:
        """Débranchement à chaud : le côté maître disparaît (lecture → EIO)."""
        if not self._master_closed:
            self._master_closed = True
            os.close(self.master_fd)

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=2.0)
        with contextlib.suppress(OSError):
            if not self._master_closed:
                os.close(self.master_fd)
            os.close(self.slave_fd)


@pytest.fixture()
def profile() -> SensorProfile:
    return load_profile(default_serial_profile_path())


@pytest.fixture()
def sensor(profile: SensorProfile) -> Iterator[FakeSensor]:
    fake = FakeSensor(profile)
    yield fake
    fake.stop()


def _make_adapter(
    sensor: FakeSensor, profile: SensorProfile, *, auto_start: bool = True
) -> SerialAdapter:
    def factory(descriptor: SensorDescriptor) -> FakePort:
        if descriptor.identifier != sensor.path:
            raise OSError(f"port introuvable : {descriptor.identifier}")
        fd = os.open(sensor.path, os.O_RDWR | os.O_NOCTTY)
        # Le port doit passer en mode raw/vide AVANT que le capteur ne produise
        # de données : `tcsetattr` sur un pty avec données en attente se bloque
        # en noyau sous macOS (reproduit — et ne correspond pas à la vraie
        # voie : pyserial applique le mode raw à la création du port).
        port = FakePort(fd)
        if auto_start:
            sensor.start()
        return port

    return SerialAdapter(
        profile=profile,
        port_factory=factory,
        list_ports_fn=lambda: [FakePortInfo(device=sensor.path)],
    )


async def _safe_disconnect(ad: SerialAdapter) -> None:
    with contextlib.suppress(Exception):
        await ad.disconnect()


class TestSerialAdapterContract(SensorAdapterContract):
    """La suite de contrat P03 doit passer sur le transport série (pty)."""

    __test__ = True  # hérité de ``False`` : pytest ne collecte pas sinon

    @pytest.fixture()
    def adapter(self, sensor: FakeSensor, profile: SensorProfile) -> Iterator[SerialAdapter]:
        ad = _make_adapter(sensor, profile)
        yield ad
        asyncio.run(_safe_disconnect(ad))


async def test_stream_yields_frames_with_counters(
    sensor: FakeSensor, profile: SensorProfile
) -> None:
    ad = _make_adapter(sensor, profile)
    desc = (await ad.discover())[0]
    await ad.connect(desc)
    counters: list[int | None] = []
    async for frame in ad.stream():
        counters.append(frame.device_counter)
        if len(counters) >= 5:
            break
    await ad.disconnect()
    # La purge à l'ouverture peut jeter les premières trames : on vérifie la
    # continuité (pas de trou, pas de doublon), pas le point de départ.
    values = [c for c in counters if c is not None]
    assert len(values) == len(counters)
    for prev_c, next_c in itertools.pairwise(values):
        assert next_c == prev_c + STEP


async def test_corrupt_frames_are_counted_and_resynced(
    sensor: FakeSensor, profile: SensorProfile
) -> None:
    """Trames corrompues (CRC, longueur) + bruit : comptées, puis resynchronisation."""
    ad = _make_adapter(sensor, profile, auto_start=False)
    desc = (await ad.discover())[0]
    await ad.connect(desc)

    good_1 = make_frame(make_payload(0, profile))
    bad_crc = bytearray(make_frame(make_payload(STEP, profile)))
    bad_crc[-1] ^= 0xFF  # corrompt le CRC
    bad_len = b"\xa5\x5a" + struct.pack("<H", 0xFFFF) + bytes(8)
    good_2 = make_frame(make_payload(2 * STEP, profile))
    # Le bruit ne contient volontairement pas d'octet de synchro (0xA5).
    sensor.write_raw(b"\x00\xff\x13garbage" + good_1 + bytes(bad_crc) + bad_len + good_2)

    frames: list[SampleFrame] = []
    async for frame in ad.stream():
        frames.append(frame)
        if len(frames) >= 2:
            break
    await ad.disconnect()

    assert [f.device_counter for f in frames] == [0, 2 * STEP]
    assert ad.stats.invalid_frames >= 2  # CRC + longueur
    assert ad.stats.garbage_bytes > 0


async def test_high_throughput_no_uncounted_loss(
    sensor: FakeSensor, profile: SensorProfile
) -> None:
    """Débit élevé : toutes les trames sont livrées, aucun trou non compté."""
    n = 2000
    ad = _make_adapter(sensor, profile, auto_start=False)
    desc = (await ad.discover())[0]
    await ad.connect(desc)
    for i in range(n):
        sensor.write_raw(make_frame(make_payload(i * STEP, profile)))

    received: list[int | None] = []

    async def _collect() -> None:
        async for frame in ad.stream():
            received.append(frame.device_counter)
            if len(received) >= n:
                break

    await asyncio.wait_for(_collect(), timeout=20.0)
    await ad.disconnect()

    assert len(received) == n
    assert received == [i * STEP for i in range(n)]
    assert ad.stats.lost_samples == 0
    assert ad.stats.invalid_frames == 0
    assert ad.stats.dropped_frames == 0


async def test_unplug_raises_adapter_disconnected(
    sensor: FakeSensor, profile: SensorProfile
) -> None:
    """Débranchement à chaud → AdapterDisconnected (le Device Manager relance)."""
    ad = _make_adapter(sensor, profile)
    desc = (await ad.discover())[0]
    await ad.connect(desc)
    async for _ in ad.stream():
        break  # une trame suffit pour être en flux

    sensor.unplug()

    with pytest.raises(AdapterDisconnected):
        async for _ in ad.stream():
            pass
    await ad.disconnect()


async def test_reconnect_without_duplicate_frames(
    sensor: FakeSensor, profile: SensorProfile
) -> None:
    """Reconnexion : les bytes tamponnés sont purgés, aucun échantillon en double."""
    ad = _make_adapter(sensor, profile)
    desc = (await ad.discover())[0]
    await ad.connect(desc)
    first: list[int | None] = []
    async for frame in ad.stream():
        first.append(frame.device_counter)
        if len(first) >= 5:
            break
    await ad.disconnect()

    await ad.connect(desc)
    second: list[int | None] = []
    async for frame in ad.stream():
        second.append(frame.device_counter)
        if len(second) >= 5:
            break
    await ad.disconnect()

    all_counters = first + second
    assert len(set(all_counters)) == len(all_counters), "trames en double après reconnexion"
    # Les échantillons produits pendant la coupure sont perdus (comptés dans
    # lost_samples) ; les compteurs émis restent strictement croissants.
    for prev_c, next_c in itertools.pairwise(all_counters):
        assert prev_c is not None and next_c is not None
        assert next_c > prev_c


def test_discovery_filters_by_vid_pid(profile: SensorProfile) -> None:
    matching = FakePortInfo(device="/dev/cu.usbmodem1")
    wrong_vid = FakePortInfo(device="/dev/ttyUSB0", vid=0x1234, pid=0xD001)
    non_usb = FakePortInfo(device="/dev/ttyS0", vid=None, pid=None)
    assert _matches_profile(profile, matching) is True
    assert _matches_profile(profile, wrong_vid) is False
    assert _matches_profile(profile, non_usb) is False


async def test_discover_lists_matching_ports(sensor: FakeSensor, profile: SensorProfile) -> None:
    def _unused(descriptor: SensorDescriptor) -> FakePort:
        raise AssertionError("port_factory ne doit pas être appelé")

    ad = SerialAdapter(
        profile=profile,
        port_factory=_unused,
        list_ports_fn=lambda: [
            FakePortInfo(device=sensor.path),
            FakePortInfo(device="/dev/ttyUSB9", vid=0x1234, pid=0x5678),
        ],
    )
    descriptors = await ad.discover()
    assert [d.identifier for d in descriptors] == ["SN001"]
