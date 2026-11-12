"""Tests matériel de l'adaptateur BLE (P10) — à exécuter avec le vrai capteur.

Ignorés par ``make check`` (marqueur ``hardware``) ; lancer avec
``make test-hw``. Checklist manuelle associée :
``documentation/acquisition-protocol/SENSOR_RELAY_BLE_NOTES.md``.
"""

from __future__ import annotations

import asyncio

import pytest

from emg_agent.adapters.ble import BleAdapter
from emg_agent.adapters.types import SampleFrame

pytestmark = [pytest.mark.hardware, pytest.mark.macos]


async def test_scan_finds_real_sensor() -> None:
    adapter = BleAdapter()
    descriptors = await adapter.discover()
    assert descriptors, "aucun capteur BLE détecté (vérifier Bluetooth + permission)"
    for descriptor in descriptors:
        print(f"  {descriptor.identifier}  {descriptor.name}")


async def test_connect_and_stream_30s() -> None:
    adapter = BleAdapter()
    descriptors = await adapter.discover()
    info = await adapter.connect(descriptors[0])
    print(f"connecté : {info.model_code} série={info.serial_number} fw={info.firmware}")

    frames: list[SampleFrame] = []
    stop_at = asyncio.get_running_loop().time() + 30.0

    async def _drain() -> None:
        async for frame in adapter.stream():
            frames.append(frame)
            if asyncio.get_running_loop().time() >= stop_at:
                break

    await _drain()
    await adapter.disconnect()

    assert len(frames) > 1000, f"flux trop court : {len(frames)} trames en 30 s"
    counters = [f.device_counter for f in frames if f.device_counter is not None]
    assert len(counters) == len(frames), "trames sans compteur capteur"
    print(f"{len(frames)} trames, pertes estimées : {adapter.stats.lost_samples} échantillons")
