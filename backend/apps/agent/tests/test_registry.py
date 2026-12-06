"""Tests du registre de présence des capteurs (P19) — mécanisme pur."""

from datetime import datetime, timedelta

import pytest

from apps.agent.registry import HEARTBEAT_STALE_SECONDS, AgentRegistry


@pytest.fixture
def registry():
    return AgentRegistry()


class TestRelayLifecycle:
    def test_connect_and_disconnect(self, registry):
        registry.connect_relay("r1", 42, "relay", "ch-1")
        assert registry.get_relay("r1") is not None
        device_ids = registry.disconnect_relay("r1")
        assert registry.get_relay("r1") is None
        assert device_ids == []

    def test_disconnect_marks_devices_offline(self, registry):
        registry.connect_relay("r1", 42, "relay", "ch-1")
        registry.register_devices("r1", [{"device_id": "d1"}, {"device_id": "d2"}])
        registry.update_status("r1", [{"device_id": "d1", "connected": True}], None)
        device_ids = registry.disconnect_relay("r1")
        assert sorted(device_ids) == ["d1", "d2"]
        st = registry.get_device("d1")
        assert st.connected is False
        assert st.session_id is None

    def test_stale_relay_is_treated_as_offline(self, registry):
        registry.connect_relay("r1", 42, "relay", "ch-1")
        registry.update_status("r1", [{"device_id": "d1", "connected": True}], None)
        # Force le battement lointain — le relay (et le capteur) sont morts
        relay = registry.get_relay("r1")
        relay.last_heartbeat_at = datetime.now() - timedelta(seconds=HEARTBEAT_STALE_SECONDS + 1)
        st = registry.get_device("d1")
        st.last_status_at = datetime.now() - timedelta(seconds=HEARTBEAT_STALE_SECONDS + 1)
        assert registry.get_relay("r1").connected is False
        assert registry.get_device_connected("d1", datetime.now()) is False

    def test_new_device_after_disconnect_reappears(self, registry):
        registry.connect_relay("r1", 42, "relay", "ch-1")
        registry.update_status("r1", [{"device_id": "d1", "connected": True}], None)
        registry.disconnect_relay("r1")
        # Re-register sur un nouveau relay — le capteur peut réapparaître
        registry.connect_relay("r2", 42, "relay", "ch-2")
        registry.register_devices("r2", [{"device_id": "d1"}])
        registry.update_status("r2", [{"device_id": "d1", "connected": True}], None)
        st = registry.get_device("d1")
        assert st.connected is True
        assert st.relay_id == "r2"


class TestStatusUpdate:
    def test_transition_connected_to_disconnected(self, registry):
        registry.connect_relay("r1", 42, "relay", "ch-1")
        registry.register_devices("r1", [{"device_id": "d1"}])
        touched = registry.update_status("r1", [{"device_id": "d1", "connected": True}], None)
        assert touched[0][0].connected is True
        assert touched[0][1]["connected"] is False
        touched2 = registry.update_status("r1", [{"device_id": "d1", "connected": False}], None)
        assert touched2[0][1]["connected"] is True
        assert touched2[0][0].connected is False

    def test_session_id_from_session_payload(self, registry):
        registry.connect_relay("r1", 42, "relay", "ch-1")
        registry.register_devices("r1", [{"device_id": "d1"}])
        touched = registry.update_status(
            "r1",
            [{"device_id": "d1", "connected": True, "acquisition_state": "recording"}],
            {"session_id": "session-xyz"},
        )
        assert touched[0][0].session_id == "session-xyz"
        assert touched[0][0].acquisition_state == "recording"

    def test_quality_and_battery_stored(self, registry):
        registry.connect_relay("r1", 42, "relay", "ch-1")
        registry.register_devices("r1", [{"device_id": "d1"}])
        touched = registry.update_status(
            "r1",
            [
                {
                    "device_id": "d1",
                    "connected": True,
                    "battery_level": 73,
                    "quality": {"frames": 12, "samples": 900, "rate_hz": 100.0},
                }
            ],
            None,
        )
        st = touched[0][0]
        assert st.battery_level == 73
        assert st.quality["frames"] == 12


class TestPendingAcks:
    def test_pending_ack_resolved(self):
        registry = AgentRegistry()
        pending = registry.register_pending_ack("r1", "session-1", "session.pause")
        ack_payload = {"event": "session.pause", "pending_blocks": 3}
        registry.resolve_ack("r1", "session-1", "session.pause", ack_payload)
        ok, payload = pending.wait(timeout=0.1)
        assert ok is True
        assert payload["pending_blocks"] == 3

    def test_pending_ack_timeout(self):
        registry = AgentRegistry()
        pending = registry.register_pending_ack("r1", "session-1", "session.start")
        ok, payload = pending.wait(timeout=0.01)
        assert ok is False

    def test_disconnect_resolves_pending(self):
        registry = AgentRegistry()
        registry.connect_relay("r1", 42, "relay", "ch-1")
        pending = registry.register_pending_ack("r1", "session-1", "session.stop")
        registry.disconnect_relay("r1")
        ok, payload = pending.wait(timeout=0.5)
        assert ok is True
        assert payload.get("error") == "relay_disconnected"
