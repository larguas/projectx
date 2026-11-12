"""Tests matériel de l'adaptateur série (P11) — à exécuter avec le vrai capteur.

Ignorés par ``make check`` (marqueur ``hardware``) ; lancer avec
``make test-hw``. Checklist manuelle associée :
``documentation/acquisition-protocol/SENSOR_RELAY_BLE_NOTES.md`` (section
série, P11).
"""

from __future__ import annotations

import asyncio

import pytest

from emg_agent.adapters.base import AdapterDisconnected
from emg_agent.adapters.serial import SerialAdapter

pytestmark = [pytest.mark.hardware]


async def test_scan_finds_real_sensor() -> None:
    adapter = SerialAdapter()
    descriptors = await adapter.discover()
    assert descriptors, "aucun port série détecté (vérifier VID/PID du profil)"
    for descriptor in descriptors:
        print(f"  {descriptor.identifier}  {descriptor.name}")


async def test_connect_and_stream_30s() -> None:
    adapter = SerialAdapter()
    descriptors = await adapter.discover()
    info = await adapter.connect(descriptors[0])
    print(f"connecté : {info.model_code} série={info.serial_number}")

    count = 0

    async def _count() -> None:
        nonlocal count
        async for _ in adapter.stream():
            count += 1

    task = asyncio.create_task(_count())
    await asyncio.sleep(30)
    task.cancel()
    await adapter.disconnect()
    print(f"{count} trames en 30 s, stats={adapter.stats}")
    assert count >= 1


async def test_unplug_and_reconnect() -> None:
    """Branchement/débranchement réels : AdapterDisconnected puis reconnexion."""
    adapter = SerialAdapter()
    descriptors = await adapter.discover()
    await adapter.connect(descriptors[0])

    async def _count() -> None:
        async for _ in adapter.stream():
            pass

    task = asyncio.create_task(_count())
    await asyncio.sleep(2)
    print("→ Débranchez le capteur (délai 30 s), puis rebranchez-le.")
    with pytest.raises(AdapterDisconnected):
        await asyncio.wait_for(task, timeout=30)

    # Reconnexion après rebranchement.
    await adapter.disconnect()
    for _ in range(10):
        descriptors = await adapter.discover()
        if descriptors:
            break
        await asyncio.sleep(2)
    assert descriptors, "capteur toujours absent après 20 s"
    await adapter.connect(descriptors[0])
    got = False
    async for _ in adapter.stream():
        got = True
        break
    await adapter.disconnect()
    assert got
