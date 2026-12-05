"""Fixtures partagées des tests du relay agent.

``fake_relay`` simule un relay en ligne : toute commande ``session.*`` passe
(aucun WS réel — l'acquisition réelle vit dans le relay, testé séparément),
et ``device_relay_id`` renvoie toujours un relay fictif. Les modèles de test
utilisent ``make_session`` avec des canaux pour que le capteur soit lié à la séance.
"""

from __future__ import annotations

import pytest

from apps.agent import registry as registry_module
from apps.agent import services as agent_services


class _FakeCommandResult:
    def __init__(self, ok: bool = True, payload: dict | None = None):
        self.ok = ok
        self.payload = payload or {}

    @property
    def pending_blocks(self):
        return self.payload.get("pending_blocks", 0)


@pytest.fixture
def fake_relay(monkeypatch):
    """Simule un relay en ligne : toutes les commandes aboutissent."""

    def _send(device_id, event_type, session_id, relay_id, timeout, extra=None):
        return _FakeCommandResult(True, {"pending_blocks": 0})

    def _relay_id(device_id):
        return "relay-test"

    monkeypatch.setattr(agent_services, "send_session_command", _send)
    monkeypatch.setattr(agent_services, "device_relay_id", _relay_id)
    yield


@pytest.fixture
def fake_relay_offline(monkeypatch):
    """Simule un relay absent : toutes les commandes échouent."""

    def _send(device_id, event_type, session_id, relay_id, timeout, extra=None):
        return _FakeCommandResult(False, {})

    def _relay_id(device_id):
        return "relay-test"

    monkeypatch.setattr(agent_services, "send_session_command", _send)
    monkeypatch.setattr(agent_services, "device_relay_id", _relay_id)
    yield


@pytest.fixture
def reset_registry():
    """Vide le registre singleton entre les tests (isolement)."""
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


def pytest_collection_modifyitems(items):
    import pytest as _pytest

    for item in items:
        item.add_marker(_pytest.mark.django_db)
