"""P12 — Logique de la barre de menus (indépendante de l'OS).

:class:`MenuController` transforme le statut ``/v1/status`` en état d'icône,
libellé et notifications. Testable sans daemon : on lui passe des dicts.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from emg_agent.platform.tray import TrayState

#: États de séance considérés « actifs » (la barre propose alors « Arrêter »).
ACTIVE_SESSION_STATES = frozenset({"preparing", "ready", "recording", "stopping"})

#: États terminaux qui déclenchent la notification « séance terminée ».
TERMINAL_SESSION_STATES = frozenset({"done", "cancelled", "failed"})


def _session_state(status: dict[str, Any]) -> str | None:
    session = status.get("session")
    if not isinstance(session, dict):
        return None
    state = session.get("state")
    return state if isinstance(state, str) else None


def tray_state_for(status: dict[str, Any]) -> TrayState:
    """État d'icône depuis le statut : rouge > orange > vert > gris."""
    connection = status.get("connection")
    if _session_state(status) == "failed" or connection == "reauth_required":
        return TrayState.ERROR
    if connection != "online":
        return TrayState.OFFLINE
    outbox = status.get("outbox") or {}
    pending = outbox.get("pending_blocks") if isinstance(outbox, dict) else None
    if isinstance(pending, int) and pending > 100:
        return TrayState.WARNING  # envoi bloqué / file d'envoi qui grossit
    return TrayState.OK


def label_for(status: dict[str, Any]) -> str:
    """Libellé de la ligne d'état du menu."""
    connection = status.get("connection")
    if connection == "reauth_required":
        return "Réauthentification requise"
    if connection != "online":
        return "Hors ligne"
    state = _session_state(status)
    return f"Séance : {state}" if state is not None else "En ligne — prêt"


def session_active(status: dict[str, Any]) -> bool:
    return _session_state(status) in ACTIVE_SESSION_STATES


def _connected_identifiers(status: dict[str, Any]) -> set[str]:
    sensors = status.get("sensors") or []
    if not isinstance(sensors, list):
        return set()
    return {
        str(s.get("identifier"))
        for s in sensors
        if isinstance(s, dict) and s.get("connected") is True
    }


class MenuController:
    """Détecte les transitions de statut et émet les notifications (P12).

    Une notification par transition (pas de spam à chaque rafraîchissement).
    """

    def __init__(self, notify: Callable[[str, str], None]) -> None:
        self._notify = notify
        self._prev_connection: str | None = None
        self._prev_session_state: str | None = None
        self._prev_connected: set[str] | None = None

    def on_status(self, status: dict[str, Any]) -> None:
        """Appelé à chaque rafraîchissement du statut (≈1 s)."""
        connection = status.get("connection")
        state = _session_state(status)
        connected = _connected_identifiers(status)

        if self._prev_connection == "online" and connection in ("offline", "reauth_required"):
            self._notify("EMG Agent", "Envoi bloqué : connexion au serveur perdue.")

        if self._prev_connected is not None:
            lost = sorted(self._prev_connected - connected)
            if lost:
                self._notify("EMG Agent", f"Capteur perdu : {', '.join(lost)}.")

        if (
            state in TERMINAL_SESSION_STATES
            and self._prev_session_state is not None
            and self._prev_session_state not in TERMINAL_SESSION_STATES
        ):
            titles = {
                "done": "Séance terminée",
                "cancelled": "Séance annulée",
                "failed": "Séance en échec",
            }
            self._notify(titles[state], "Voir le résumé dans l'interface.")

        self._prev_connection = connection if isinstance(connection, str) else None
        self._prev_session_state = state
        self._prev_connected = connected
