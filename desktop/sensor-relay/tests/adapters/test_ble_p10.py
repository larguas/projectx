"""Tests de l'adaptateur BLE (P10) avec un faux client ``bleak`` pour la CI.

Scénarios couverts : suite de contrat P03, lecture du Device Information,
déconnexion en plein flux + reconnexion sans doublon, notifications dupliquées
et corrompues, bouclage du compteur, persistance des identités, échec de scan.
Les tests sur vrai matériel sont dans ``test_ble_hardware.py`` (marqueur
``hardware``, ignorés par défaut).
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import struct
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from emg_agent.adapters.base import AdapterConnectionError, AdapterDisconnected, AdapterError
from emg_agent.adapters.ble import (
    _BATTERY_LEVEL_CHAR,
    _BATTERY_SERVICE,
    _DIS_SERVICE,
    _FIRMWARE_CHAR,
    _MODEL_CHAR,
    _SERIAL_CHAR,
    BleAdapter,
)
from emg_agent.adapters.profiles import default_profile_path, load_profile
from emg_agent.adapters.types import AdapterEvent, SampleFrame, SensorDescriptor
from emg_agent.protocol.models import ConnectionType

from .contract import SensorAdapterContract

PROFILE = load_profile(default_profile_path())
STEP = PROFILE.samples_per_frame
ADDR = "AA:BB:CC:EE:01"


def make_payload(counter: int) -> bytes:
    ch1 = list(range(STEP))
    ch2 = [-i for i in range(STEP)]
    return (
        counter.to_bytes(4, "little")
        + struct.pack(f"<{STEP}h", *ch1)
        + struct.pack(f"<{STEP}h", *ch2)
    )


# ---------------------------------------------------------------- faux bleak


class _FakeCharacteristic:
    def __init__(self, value: bytes = b"") -> None:
        self.value = value


class _FakeService:
    def __init__(self, chars: dict[str, _FakeCharacteristic]) -> None:
        self._chars = {uuid.lower(): ch for uuid, ch in chars.items()}

    def get_characteristic(self, uuid: str) -> _FakeCharacteristic | None:
        return self._chars.get(uuid.lower())


class _FakeServices:
    def __init__(self, services: dict[str, _FakeService]) -> None:
        self._services = {uuid.lower(): s for uuid, s in services.items()}

    def get_service(self, uuid: str) -> _FakeService | None:
        return self._services.get(uuid.lower())


class FakeBleakClient:
    """Surface de ``bleak.BleakClient`` utilisée par :class:`BleAdapter`."""

    def __init__(self, address: str, payloads: list[bytes] | None = None) -> None:
        self.address = address
        self.connected = False
        self._notify_callback: Callable[[Any, bytearray], None] | None = None
        self._disconnection_callback: Callable[[], None] | None = None
        self._pump_task: asyncio.Task[None] | None = None
        self._payloads = list(payloads or [])
        services = {
            _DIS_SERVICE: _FakeService(
                {
                    _MODEL_CHAR: _FakeCharacteristic(b"prototype_v1"),
                    _SERIAL_CHAR: _FakeCharacteristic(b"SN-12345\x00"),
                    _FIRMWARE_CHAR: _FakeCharacteristic(b"1.2.3"),
                }
            ),
            _BATTERY_SERVICE: _FakeService({_BATTERY_LEVEL_CHAR: _FakeCharacteristic(bytes([87]))}),
        }
        self._services = _FakeServices(services)

    # -- API bleak ---------------------------------------------------------

    async def connect(self, *, timeout: float | None = None) -> bool:
        self.connected = True
        return True

    @property
    def is_connected(self) -> bool:
        return self.connected

    async def disconnect(self) -> None:
        self.connected = False
        await self._stop_pump()

    @property
    def services(self) -> _FakeServices:
        return self._services

    async def read_gatt_char(self, characteristic: _FakeCharacteristic) -> bytearray:
        return bytearray(characteristic.value)

    def set_disconnection_callback(self, callback: Callable[[], None] | None) -> None:
        self._disconnection_callback = callback

    async def start_notify(
        self, characteristic: Any, callback: Callable[[Any, bytearray], None]
    ) -> None:
        self._notify_callback = callback
        if self._payloads and self._pump_task is None:
            self._pump_task = asyncio.create_task(self._pump())

    async def stop_notify(self, characteristic: Any) -> None:
        self._notify_callback = None
        await self._stop_pump()

    # -- aidees de test ----------------------------------------------------

    async def _pump(self) -> None:
        for payload in self._payloads:
            if self._notify_callback is None:
                return
            self._notify_callback(None, bytearray(payload))
            await asyncio.sleep(0)

    async def _stop_pump(self) -> None:
        task, self._pump_task = self._pump_task, None
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    def deliver(self, payload: bytes) -> None:
        """Simule une notification entrante (hors flux automatique)."""
        assert self._notify_callback is not None, "aucune notification active"
        self._notify_callback(None, bytearray(payload))

    def simulate_device_lost(self) -> None:
        """Simule la perte du capteur (callback de déconnexion de bleak)."""
        if self._disconnection_callback is not None:
            self._disconnection_callback()


def make_adapter(
    tmp_path: Path,
    client_holder: dict[str, FakeBleakClient],
    payloads: list[bytes] | None = None,
    discover_error: Exception | None = None,
) -> tuple[BleAdapter, FakeBleakClient]:
    client = client_holder.get("client") or FakeBleakClient(ADDR, payloads=payloads)
    if "client" not in client_holder:
        client_holder["client"] = client

    async def _discover(timeout: float) -> list[tuple[str, str]]:
        if discover_error is not None:
            raise discover_error
        return [(ADDR, "EMG-PROTO-01")]

    def _factory(address: str) -> Any:
        holder_client = client_holder["client"]
        if address != holder_client.address:
            raise OSError(f"capteur introuvable ({address})")
        return holder_client

    adapter = BleAdapter(
        profile=PROFILE,
        client_factory=_factory,
        discover_fn=_discover,
        identities_path=tmp_path / "ble-identities.json",
    )
    return adapter, client


async def _collect_events(adapter: BleAdapter, n: int) -> list[AdapterEvent]:
    events: list[AdapterEvent] = []
    async for event in adapter.events():
        events.append(event)
        if len(events) >= n:
            break
    return events


# ------------------------------------------------------------------ contrat


class TestBleAdapterContract(SensorAdapterContract):
    """L'adaptateur BLE passe la suite de contrat P03 (faux client pour CI)."""

    __test__ = True  # hérité de ``False`` : pytest ne collecte pas sinon

    @pytest.fixture
    def adapter(self, tmp_path: Path) -> BleAdapter:
        adapter, _ = make_adapter(tmp_path, {}, payloads=[make_payload(i * STEP) for i in range(6)])
        return adapter


# ------------------------------------------------------------------- tests


async def test_discover_returns_profile_sensor(tmp_path: Path) -> None:
    adapter, _ = make_adapter(tmp_path, {})
    descriptors = await adapter.discover()
    assert len(descriptors) == 1
    assert descriptors[0].identifier == ADDR
    assert descriptors[0].name.startswith("EMG-PROTO")


async def test_discover_decorates_with_known_serial(tmp_path: Path) -> None:
    identities = tmp_path / "ble-identities.json"
    identities.write_text(json.dumps({ADDR: {"serial": "SN-9", "model": "prototype_v1"}}))
    adapter, _ = make_adapter(tmp_path, {})
    descriptors = await adapter.discover()
    assert "SN-9" in descriptors[0].name


async def test_scan_failure_raises_typed_error_with_hint(tmp_path: Path) -> None:
    adapter, _ = make_adapter(tmp_path, {}, discover_error=OSError("no bluetooth"))
    with pytest.raises(AdapterConnectionError, match="Bluetooth"):
        await adapter.discover()


async def test_connect_reads_device_information_and_battery(
    tmp_path: Path,
) -> None:
    adapter, _ = make_adapter(tmp_path, {})
    desc = (await adapter.discover())[0]
    info = await adapter.connect(desc)
    assert info.model_code == "prototype_v1"
    assert info.serial_number == "SN-12345"
    assert info.firmware == "1.2.3"
    assert len(info.channels) == 2
    events = await _collect_events(adapter, 2)
    kinds = [e.kind for e in events]
    assert "connected" in kinds and "battery" in kinds
    battery = next(e for e in events if e.kind == "battery")
    assert battery.battery_level == 87.0
    # l'identité (UUID ↔ série) est mémorisée localement
    identities = json.loads((tmp_path / "ble-identities.json").read_text())
    assert identities[ADDR]["serial"] == "SN-12345"
    await adapter.disconnect()


async def test_connect_to_unknown_address_raises_typed_error(tmp_path: Path) -> None:
    adapter, _ = make_adapter(tmp_path, {})
    bad = SensorDescriptor(identifier="XX:XX", name="x", transport=ConnectionType.BLE)
    with pytest.raises(AdapterError):
        await adapter.connect(bad)


async def test_disconnect_mid_stream_raises_then_reconnects_without_duplicates(
    tmp_path: Path,
) -> None:
    holder: dict[str, FakeBleakClient] = {}
    client1 = FakeBleakClient(ADDR, payloads=[make_payload(i * STEP) for i in range(3)])
    holder["client"] = client1
    adapter, _ = make_adapter(tmp_path, holder)
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)

    frames: list[SampleFrame] = []
    stream_task = asyncio.create_task(_drain_stream(adapter, frames))
    await asyncio.sleep(0.05)  # laisse le flux consommer les 3 trames
    client1.simulate_device_lost()
    with pytest.raises(AdapterDisconnected):
        await stream_task

    events = await _collect_events(adapter, 3)  # connected, battery, disconnected
    assert [e.kind for e in events] == ["connected", "battery", "disconnected"]
    assert events[2].error is not None
    assert adapter.connected is False

    # Reconnexion : le capteur ré-émet la dernière trame (doublon) puis continue.
    client2 = FakeBleakClient(
        ADDR, payloads=[make_payload(2 * STEP), make_payload(3 * STEP), make_payload(4 * STEP)]
    )
    holder["client"] = client2
    await adapter.connect(desc)
    frames.clear()
    stream_task = asyncio.create_task(_drain_stream(adapter, frames))
    await asyncio.sleep(0.05)
    assert [f.device_counter for f in frames] == [3 * STEP, 4 * STEP]
    assert adapter.stats.duplicate_notifications == 1
    await adapter.disconnect()


async def _drain_stream(adapter: BleAdapter, sink: list[SampleFrame]) -> None:
    async for frame in adapter.stream():
        sink.append(frame)


async def test_duplicate_and_garbage_notifications_are_counted(tmp_path: Path) -> None:
    holder: dict[str, FakeBleakClient] = {}
    client = FakeBleakClient(ADDR)  # pas de flux automatique
    holder["client"] = client
    adapter, _ = make_adapter(tmp_path, holder)
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)

    frames: list[SampleFrame] = []
    stream_task = asyncio.create_task(_drain_stream(adapter, frames))
    await asyncio.sleep(0)
    client.deliver(make_payload(0))
    client.deliver(make_payload(0))  # doublon
    client.deliver(b"\x00" * 10)  # corrompue (mauvaise taille)
    client.deliver(make_payload(STEP))
    await asyncio.sleep(0.05)

    assert [f.device_counter for f in frames] == [0, STEP]
    assert adapter.stats.duplicate_notifications == 1
    assert adapter.stats.invalid_payloads == 1
    stream_task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await stream_task
    await adapter.disconnect()


async def test_counter_wraparound_through_transport(tmp_path: Path) -> None:
    modulus = PROFILE.counter_modulus
    assert modulus is not None
    payloads = [make_payload(modulus - 60), make_payload(40)]
    holder: dict[str, FakeBleakClient] = {}
    client = FakeBleakClient(ADDR, payloads=payloads)
    holder["client"] = client
    adapter, _ = make_adapter(tmp_path, holder)
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)

    frames: list[SampleFrame] = []
    stream_task = asyncio.create_task(_drain_stream(adapter, frames))
    await asyncio.sleep(0.05)
    assert [f.device_counter for f in frames] == [modulus - 60, 40]
    assert adapter.stats.lost_samples == STEP
    stream_task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await stream_task
    await adapter.disconnect()
