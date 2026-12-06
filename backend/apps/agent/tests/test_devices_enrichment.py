"""Tests de l'enrichissement `connected` / `battery_level` / `acquisition` sur GET /devices/."""

import pytest

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.agent import registry as registry_module
from apps.devices.tests.factories import DeviceFactory


@pytest.fixture
def registry():
    reg = registry_module.get_registry()
    with reg._lock:
        reg.relays.clear()
        reg.devices.clear()
        reg._pending_acks.clear()
    yield reg
    with reg._lock:
        reg.relays.clear()
        reg.devices.clear()
        reg._pending_acks.clear()


class TestDevicesConnectedField:
    def test_device_offline_is_marked_false(self, client, registry):
        owner = UserFactory()
        device = DeviceFactory(owner=owner, name="Capteur test")
        response = client.get("/api/v1/devices/", **auth_headers(owner))
        assert response.status_code == 200
        payload = response.json()
        item = next(d for d in payload["results"] if d["id"] == str(device.id))
        assert item["connected"] is False
        assert item["battery_level"] is None
        assert item["acquisition"] is None

    def test_device_online_with_quality(self, client, registry):
        owner = UserFactory()
        device = DeviceFactory(owner=owner, name="Capteur test")
        registry.connect_relay("relay-x", owner.pk, "test", "ch-x")
        registry.register_devices("relay-x", [{"device_id": str(device.id)}])
        registry.update_status(
            "relay-x",
            [
                {
                    "device_id": str(device.id),
                    "connected": True,
                    "battery_level": 89,
                    "quality": {"frames": 10, "samples": 900, "rate_hz": 100.0},
                    "acquisition_state": "recording",
                    "session_id": "session-1",
                }
            ],
            None,
        )
        response = client.get("/api/v1/devices/", **auth_headers(owner))
        payload = response.json()
        item = next(d for d in payload["results"] if d["id"] == str(device.id))
        assert item["connected"] is True
        assert item["battery_level"] == 89
        assert item["acquisition"]["state"] == "recording"
        assert item["acquisition"]["session_id"] == "session-1"
        assert item["acquisition"]["quality"]["frames"] == 10

    def test_stale_device_reports_offline(self, client, registry):
        from datetime import datetime, timedelta

        from apps.agent.registry import HEARTBEAT_STALE_SECONDS

        owner = UserFactory()
        device = DeviceFactory(owner=owner)
        registry.connect_relay("relay-x", owner.pk, "test", "ch-x")
        registry.register_devices("relay-x", [{"device_id": str(device.id)}])
        registry.update_status(
            "relay-x",
            [{"device_id": str(device.id), "connected": True}],
            None,
        )
        # Force le battement lointain — hors ligne pour le registre
        st = registry.get_device(str(device.id))
        st.last_status_at = datetime.now() - timedelta(seconds=HEARTBEAT_STALE_SECONDS + 1)
        response = client.get("/api/v1/devices/", **auth_headers(owner))
        item = next(d for d in response.json()["results"] if d["id"] == str(device.id))
        assert item["connected"] is False
