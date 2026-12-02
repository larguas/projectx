"""Tests du profil + parser + adaptateur BLE — MyoWare 2.0 Wireless Shield (P16).

Capteur de test TEMPORAIRE : tests sans matériel (faux client ``bleak``), en
prenant comme vérité terrain le POC ``myo_live.py`` (nom "MyoWare*", une
chaîne ASCII float par notification, pas de compteur).
"""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest

from emg_agent.adapters.ble import BleAdapter
from emg_agent.adapters.myoware.parser import ParserState, parse
from emg_agent.adapters.parsers import parser_for
from emg_agent.adapters.profiles import list_profiles, load_profile, profile_path
from emg_agent.adapters.types import SampleFrame
from emg_agent.protocol.models import ConnectionType, DataType

PROFILE = load_profile(profile_path("myoware_2_0"))


# --------------------------------------------------------------- profil


def test_profile_is_loadable_and_uses_official_uuids() -> None:
    profile = load_profile(profile_path("myoware_2_0"))
    assert profile.code == "myoware_2_0"
    assert profile.connection_type is ConnectionType.BLE
    assert profile.service_uuid == "EC3AF789-2154-49F4-A9FC-BC6C88E9E930"
    assert profile.data_characteristic_uuid == "F3A56EDF-8F1E-4533-93BF-5601B2E91308"
    assert profile.advertisement_name_prefix == "MyoWare"
    assert profile.samples_per_frame == 1  # une notification = une mesure
    assert profile.counter_bit_width is None  # pas de compteur exposé
    assert not profile.has_device_timestamp
    assert len(profile.channels) == 1
    ch = profile.channels[0]
    assert ch.id == "ch_01"
    assert ch.data_type is DataType.EMG_RAW
    assert ch.units == "mV"
    assert ch.scale == 1.0
    assert ch.offset == 0.0


def test_profile_path_rejects_unknown_code() -> None:
    with pytest.raises(ValueError, match="Profil capteur inconnu"):
        profile_path("capteur_fantaisie")


def test_profile_listed_by_list_profiles() -> None:
    assert profile_path("myoware_2_0") in list_profiles()


# --------------------------------------------------------------- parser


def _parse(payload: bytes) -> tuple[list[Any], ParserState]:
    state = ParserState()
    frames = parse(payload, PROFILE, state)
    return frames, state


def test_parser_accepts_plain_float_text() -> None:
    frames, state = _parse(b"42.5\n")
    assert state.invalid_payloads == 0
    assert len(frames) == 1
    frame = frames[0]
    assert frame.values["ch_01"] == (42.5,)
    assert frame.device_counter is None  # pas de compteur capteur
    assert frame.device_timestamp is None


def test_parser_strips_nulls_and_whitespace() -> None:
    frames, _ = _parse(b"\x00\x00  32.1  \r\n")
    assert frames[0].values["ch_01"] == (32.1,)


def test_parser_negative_and_scientific_notation() -> None:
    frames, _ = _parse(b"-1.5e2")
    assert frames[0].values["ch_01"] == (-150.0,)


@pytest.mark.parametrize(
    "payload",
    [
        b"",
        b"\x00\x00 \r\n",
        b"abc",
        b"1.2.3",
        b"nan",
        b"inf",
        b"-inf",
        b"1e999",
        b"x" * 65,
    ],
)
def test_parser_counts_invalid_payloads(payload: bytes) -> None:
    frames, state = _parse(payload)
    assert frames == []
    assert state.invalid_payloads == 1


def test_parser_state_continues_after_invalid_payload() -> None:
    state = ParserState()
    assert parse(b"garbage", PROFILE, state) == []
    frames = parse(b"7.75", PROFILE, state)
    assert len(frames) == 1
    assert frames[0].values["ch_01"] == (7.75,)
    assert state.invalid_payloads == 1
    assert state.duplicates == 0  # pas de compteur → pas de doublon détectable
    assert state.lost_samples == 0


def test_parser_applies_scale_and_offset() -> None:
    from emg_agent.adapters.profiles import ProfileChannel, SensorProfile

    profile = SensorProfile(
        code="test",
        name="test",
        connection_type=ConnectionType.BLE,
        service_uuid=None,
        data_characteristic_uuid=None,
        advertisement_name_prefix=None,
        sample_rate=10.0,
        samples_per_frame=1,
        counter_bit_width=None,
        has_device_timestamp=False,
        channels=(
            ProfileChannel(
                id="ch_01",
                data_type=DataType.EMG_RAW,
                units="mV",
                resolution=32,
                scale=2.0,
                offset=1.5,
            ),
        ),
    )
    frames = parse(b"10", profile, ParserState())
    assert frames[0].values["ch_01"] == (21.5,)  # 10 * 2.0 + 1.5


def test_registry_selects_myoware_parser() -> None:
    parse_fn, state_factory = parser_for(PROFILE)
    assert parse_fn.__module__ == "emg_agent.adapters.myoware.parser"
    state = state_factory()
    assert isinstance(state, ParserState)
    assert state.invalid_payloads == 0


def test_registry_falls_back_to_prototype_parser() -> None:
    prototype = load_profile(profile_path("prototype_v1"))
    parse_fn, _ = parser_for(prototype)
    assert parse_fn.__module__ == "emg_agent.adapters.prototype_v1.parser"


# --------------------------------------------------------------- adaptateur


ADDR = "3C:A3:F0:11:11:11"
DYNAMIC_UUID = "FFFFFFFF-1234-5678-9ABC-def0123456789"
DISCOVERED_NAME = "MyoWareSensor1"


class _FakeCharacteristic:
    def __init__(self, uuid: str, properties: list[str]) -> None:
        self.uuid = uuid
        self.properties = properties


class _FakeService:
    def __init__(self, uuid: str, characteristics: list[_FakeCharacteristic]) -> None:
        self.uuid = uuid
        self.characteristics = characteristics

    def get_characteristic(self, uuid: str) -> _FakeCharacteristic | None:
        return next((c for c in self.characteristics if c.uuid.lower() == str(uuid).lower()), None)


class _FakeServices:
    def __init__(self, services: list[_FakeService]) -> None:
        self._services = services

    def __iter__(self) -> Any:
        return iter(self._services)

    def get_service(self, uuid: str) -> _FakeService | None:
        return next((s for s in self._services if s.uuid.lower() == str(uuid).lower()), None)


class FakeMyoClient:
    """Surface de ``bleak.BleakClient`` utilisée par :class:`BleAdapter`."""

    def __init__(self, payloads: list[bytes], *, fail_documented: bool = False) -> None:
        self.payloads = list(payloads)
        self.fail_documented = fail_documented
        self.connected = False
        self._notify_callback: Any = None
        self.notify_calls: list[str] = []
        self.stop_calls: list[str] = []
        self._callback: Any = None

        assert PROFILE.service_uuid is not None
        assert PROFILE.data_characteristic_uuid is not None
        services = [
            _FakeService(
                "00001800-0000-1000-8000-00805f9b34fb",  # Generic Access — ignoré par le repli
                [_FakeCharacteristic("00002a00-0000-1000-8000-00805f9b34fb", ["read"])],
            ),
        ]
        if fail_documented:
            # Firmware « différent » : pas d'UUID documenté ; seule la
            # caractéristique dynamique répond aux notifs.
            services.append(
                _FakeService(
                    "deadbeef-0000-0000-0000-000000000000",
                    [_FakeCharacteristic(DYNAMIC_UUID, ["notify"])],
                )
            )
        else:
            services.append(
                _FakeService(
                    PROFILE.service_uuid,
                    [_FakeCharacteristic(PROFILE.data_characteristic_uuid, ["notify"])],
                )
            )
        self._services = _FakeServices(services)

    # -- API bleak ---------------------------------------------------------

    async def connect(self, *, timeout: float | None = None) -> bool:
        self.connected = True
        return True

    async def disconnect(self) -> None:
        self.connected = False

    @property
    def is_connected(self) -> bool:
        return self.connected

    @property
    def services(self) -> _FakeServices:
        return self._services

    async def start_notify(self, characteristic_uuid: Any, callback: Any) -> None:
        self.notify_calls.append(str(characteristic_uuid))
        documented = PROFILE.data_characteristic_uuid
        if (
            self.fail_documented
            and documented is not None
            and str(characteristic_uuid).lower() == documented.lower()
        ):
            raise OSError("caractéristique documentée introuvable")
        self._notify_callback = callback

    async def stop_notify(self, characteristic_uuid: Any) -> None:
        self.stop_calls.append(str(characteristic_uuid))
        self._notify_callback = None

    async def read_gatt_char(self, characteristic: Any) -> bytearray:
        return bytearray(b"")

    def set_disconnection_callback(self, callback: Any) -> None:
        self._callback = callback

    def deliver(self, payload: bytes) -> None:
        assert self._notify_callback is not None, "aucune notification active"
        self._notify_callback(None, bytearray(payload))


def _make_adapter(tmp_path: Path, client: FakeMyoClient) -> BleAdapter:
    async def _discover(timeout: float) -> list[tuple[str, str]]:
        return [(ADDR, DISCOVERED_NAME)]

    def _factory(address: str) -> Any:
        return client

    return BleAdapter(
        profile=PROFILE,
        client_factory=_factory,
        discover_fn=_discover,
        identities_path=tmp_path / "ble-identities.json",
    )


async def test_discover_returns_myo_ware_sensor(tmp_path: Path) -> None:
    adapter = _make_adapter(tmp_path, FakeMyoClient([]))
    descriptors = await adapter.discover()
    assert descriptors[0].transport is ConnectionType.BLE
    assert descriptors[0].identifier == ADDR
    assert descriptors[0].name == DISCOVERED_NAME


async def test_connect_uses_documented_characteristic(tmp_path: Path) -> None:
    client = FakeMyoClient([])
    adapter = _make_adapter(tmp_path, client)
    await adapter.discover()
    desc = (await adapter.discover())[0]
    await adapter.connect(desc)
    assert client.notify_calls == [PROFILE.data_characteristic_uuid]
    assert adapter._characteristic_uuid == PROFILE.data_characteristic_uuid
    # les trames arrivent et le parser courant les décode
    client.deliver(b"12.5\n")
    item = await asyncio.wait_for(adapter._frames.get(), timeout=1.0)
    assert isinstance(item, SampleFrame)
    assert item.values["ch_01"] == (12.5,)
    await adapter.disconnect()
    assert client.stop_calls == [PROFILE.data_characteristic_uuid]


async def test_connect_falls_back_to_dynamic_characteristic(tmp_path: Path) -> None:
    """Si le firmware ne parle pas l'UUID documenté : repli POC (première char notify)."""
    client = FakeMyoClient([], fail_documented=True)
    adapter = _make_adapter(tmp_path, client)
    descriptors = await adapter.discover()
    await adapter.connect(descriptors[0])
    # première tentative : UUID documenté (refusée) ; puis repli dynamique
    assert client.notify_calls == [PROFILE.data_characteristic_uuid, DYNAMIC_UUID]
    assert adapter._characteristic_uuid == DYNAMIC_UUID
    client.deliver(b"7.5\n")
    item = await asyncio.wait_for(adapter._frames.get(), timeout=1.0)
    assert isinstance(item, SampleFrame)
    assert item.values["ch_01"] == (7.5,)
    await adapter.disconnect()
    assert client.stop_calls == [DYNAMIC_UUID]


async def test_invalid_payloads_are_counted_not_dropped_silently(tmp_path: Path) -> None:
    client = FakeMyoClient([])
    adapter = _make_adapter(tmp_path, client)
    descriptors = await adapter.discover()
    await adapter.connect(descriptors[0])
    client.deliver(b"garbage")
    client.deliver(b"3.25")
    item = await asyncio.wait_for(adapter._frames.get(), timeout=1.0)
    assert isinstance(item, SampleFrame)
    assert item.values["ch_01"] == (3.25,)
    assert adapter.stats.invalid_payloads == 1
    assert adapter.stats.duplicate_notifications == 0
    await adapter.disconnect()


async def test_profile_used_via_cli_factory() -> None:
    from emg_agent.cli import _make_scan_adapter

    adapter = _make_scan_adapter("myoware")
    assert isinstance(adapter, BleAdapter)
    assert adapter._profile.code == "myoware_2_0"


async def test_default_daemon_adapter_is_myoware() -> None:
    from emg_agent.cli import _daemon_args

    _, adapters = _daemon_args(False)
    assert len(adapters) == 1
    daemon_adapter = adapters[0]
    assert isinstance(daemon_adapter, BleAdapter)
    assert daemon_adapter._profile.code == "myoware_2_0"


async def test_discover_filters_by_advertisement_prefix(monkeypatch: pytest.MonkeyPatch) -> None:
    """Scan par défaut : vise les annonces « MyoWare* » (et non tous les BLE)."""
    import bleak

    import emg_agent.adapters.ble as ble_module

    class FakeDevice:
        def __init__(self, address: str, name: str | None) -> None:
            self.address = address
            self.name = name

    class FakeAdvertisement:
        def __init__(self, local_name: str | None) -> None:
            self.local_name = local_name

    async def _fake_discover(timeout: float, **kwargs: Any) -> dict[str, Any]:
        assert kwargs.get("service_uuids") is None  # filtre par préfixe seul (POC)
        assert kwargs.get("return_adv") is True
        return {
            "AA:AA:AA:AA:AA:AA": (
                FakeDevice("AA:AA:AA:AA:AA:AA", "MyoWareSensor1"),
                FakeAdvertisement("MyoWareSensor1"),
            ),
            "BB:BB:BB:BB:BB:BB": (
                FakeDevice("BB:BB:BB:BB:BB:BB", "AutrePeriphe"),
                FakeAdvertisement("AutrePeriphe"),
            ),
            "CC:CC:CC:CC:CC:CC": (FakeDevice("CC:CC:CC:CC:CC:CC", None), FakeAdvertisement(None)),
        }

    monkeypatch.setattr(bleak.BleakScanner, "discover", _fake_discover)

    discover_fn = ble_module._default_discover(PROFILE)
    found = await discover_fn(5.0)
    assert found == [("AA:AA:AA:AA:AA:AA", "MyoWareSensor1")]


async def test_discover_uses_os_name_fallback_when_advertisement_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Repli identique au POC : nom d'OS quand l'annonce ne fournit pas de nom."""
    import bleak

    import emg_agent.adapters.ble as ble_module

    class FakeDevice:
        def __init__(self, address: str, name: str | None) -> None:
            self.address = address
            self.name = name

    class FakeAdvertisement:
        def __init__(self, local_name: str | None) -> None:
            self.local_name = local_name

    async def _fake_discover(timeout: float, **kwargs: Any) -> dict[str, Any]:
        return {
            "AA:AA:AA:AA:AA:AA": (
                FakeDevice("AA:AA:AA:AA:AA:AA", "MyoWareSensor1"),
                FakeAdvertisement(None),
            ),
        }

    monkeypatch.setattr(bleak.BleakScanner, "discover", _fake_discover)

    discover_fn = ble_module._default_discover(PROFILE)
    found = await discover_fn(5.0)
    assert found == [("AA:AA:AA:AA:AA:AA", "MyoWareSensor1")]
