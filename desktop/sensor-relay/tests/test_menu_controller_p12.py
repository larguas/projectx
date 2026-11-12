"""P12 — logique de la barre de menus : état d'icône + notifications."""

from __future__ import annotations

from typing import Any

from emg_agent.platform.tray import TrayState
from emg_agent.ui.app import (
    MenuController,
    label_for,
    session_active,
    tray_state_for,
)


def _status(**over: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "connection": "online",
        "sensors": [{"identifier": "sens-1", "connected": True}],
        "session": None,
        "outbox": {"pending_blocks": 0},
    }
    base.update(over)
    return base


def test_tray_state() -> None:
    assert tray_state_for(_status()) is TrayState.OK
    assert tray_state_for(_status(connection="offline")) is TrayState.OFFLINE
    assert tray_state_for(_status(connection="reauth_required")) is TrayState.ERROR
    assert tray_state_for(_status(session={"state": "failed"})) is TrayState.ERROR
    assert tray_state_for(_status(outbox={"pending_blocks": 101})) is TrayState.WARNING


def test_label_and_active() -> None:
    assert label_for(_status()) == "En ligne — prêt"
    assert label_for(_status(connection="offline")) == "Hors ligne"
    assert label_for(_status(session={"state": "recording"})) == "Séance : recording"
    assert session_active(_status(session={"state": "recording"})) is True
    assert session_active(_status(session={"state": "done"})) is False
    assert session_active(_status()) is False


def _controller() -> tuple[MenuController, list[tuple[str, str]]]:
    calls: list[tuple[str, str]] = []
    return MenuController(lambda title, body: calls.append((title, body))), calls


def test_notifications_transitions() -> None:
    ctrl, calls = _controller()

    # 1er statut : aucune notification (pas d'historique).
    ctrl.on_status(_status())
    assert calls == []

    # Capteur perdu → une seule notification, pas de spam au rafraîchissement.
    ctrl.on_status(_status(sensors=[{"identifier": "sens-1", "connected": False}]))
    ctrl.on_status(_status(sensors=[{"identifier": "sens-1", "connected": False}]))
    assert len(calls) == 1 and "Capteur perdu" in calls[0][1]

    # Envoi bloqué (online → offline) puis retour : une notification.
    ctrl.on_status(_status(connection="offline"))
    assert any("Envoi bloqué" in body for _t, body in calls[-1:])
    ctrl.on_status(_status(connection="online"))
    n = len(calls)

    # Séance terminée (recording → done).
    ctrl.on_status(_status(session={"state": "recording"}))
    ctrl.on_status(_status(session={"state": "done"}))
    assert calls[-1][0] == "Séance terminée"
    assert len(calls) == n + 1
