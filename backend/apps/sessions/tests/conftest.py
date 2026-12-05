"""Configuration des tests de la feature 06 (app ``sessions``) : accès BDD actif."""

import pytest
from django.core.cache import cache


def pytest_collection_modifyitems(items):
    for item in items:
        item.add_marker(pytest.mark.django_db)


@pytest.fixture(autouse=True)
def _clear_throttle_cache():
    """Évite la contamination entre tests du cache de throttling (locmem)."""
    cache.clear()
    yield
    cache.clear()


# --- Relay agent (P19) : la machine à états de démarrage exige un relay en ligne. ---


class _FakeCommandResult:
    def __init__(self, ok: bool = True, payload: dict | None = None):
        self.ok = ok
        self.payload = payload or {}

    @property
    def pending_blocks(self):
        return self.payload.get("pending_blocks", 0)


@pytest.fixture
def reset_registry():
    """Vide le registre singleton du relay entre tests (isolement)."""
    from apps.agent import registry as registry_module

    registry = registry_module.get_registry()
    with registry._lock:
        registry.relays.clear()
        registry.devices.clear()
        registry._pending_acks.clear()
    yield registry
    with registry._lock:
        registry.relays.clear()
        registry.devices.clear()
        registry._pending_acks.clear()


@pytest.fixture
def fake_relay(monkeypatch):
    """Simule un relay en ligne : toutes les commandes aboutissent."""
    from apps.agent import services as agent_services

    def _send(device_id, event_type, session_id, relay_id, timeout, extra=None):
        return _FakeCommandResult(True, {"pending_blocks": 0})

    def _relay_id(device_id):
        return "relay-test"

    monkeypatch.setattr(agent_services, "send_session_command", _send)
    monkeypatch.setattr(agent_services, "device_relay_id", _relay_id)
    yield


@pytest.fixture
def fake_relay_offline(monkeypatch):
    """Simule un relay absent au moment d'une commande (ack jamais reçu)."""
    from apps.agent import services as agent_services

    def _send(device_id, event_type, session_id, relay_id, timeout, extra=None):
        return _FakeCommandResult(False, {})

    def _relay_id(device_id):
        return "relay-test"

    monkeypatch.setattr(agent_services, "send_session_command", _send)
    monkeypatch.setattr(agent_services, "device_relay_id", _relay_id)
    yield
