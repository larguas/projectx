"""P12 — Abstraction de la barre de menus (``TrayIcon``).

Les implémentations dépendantes de l'OS : ``macos.py`` (``rumps``, thread
principal) et :class:`GenericTray` ici (repli sans effet de bord, Linux/CI).
La logique du menu est pure (:func:`build_menu`) et testée via une interface
``TrayIcon`` simulée.
"""

from __future__ import annotations

import sys
import threading
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol, runtime_checkable


class TrayState(StrEnum):
    """État de l'icône de la barre de menus."""

    OFFLINE = "offline"  # gris : hors ligne / inactif
    OK = "ok"  # vert : opérationnel
    WARNING = "warning"  # orange : attention (envoi bloqué, qualité…)
    ERROR = "error"  # rouge : erreur


#: Glyphe affiché dans la barre de menus pour chaque état.
STATE_GLYPHS: dict[TrayState, str] = {
    TrayState.OFFLINE: "●",
    TrayState.OK: "✓",
    TrayState.WARNING: "!",
    TrayState.ERROR: "✗",
}


@dataclass(frozen=True)
class TrayItem:
    """Un élément de menu ; un séparateur a le titre vide et aucune action."""

    title: str
    action: Callable[[], None] | None = None
    enabled: bool = True

    @property
    def is_separator(self) -> bool:
        return self.title == "" and self.action is None


@runtime_checkable
class TrayIcon(Protocol):
    """Contrat de la barre de menus (thread principal sous macOS)."""

    def set_state(self, state: TrayState) -> None: ...

    def set_menu(self, items: Sequence[TrayItem]) -> None: ...

    def run(self) -> None:
        """Boucle bloquante ; à lancer sur le thread principal."""

    def stop(self) -> None:
        """Demande l'arrêt de la boucle (appelable depuis tout thread)."""


def build_menu(
    *,
    state_label: str,
    session_active: bool,
    open_action: Callable[[], None],
    start_stop_action: Callable[[], None],
    quit_action: Callable[[], None],
) -> list[TrayItem]:
    """Construit le menu depuis un instantané (logique pure)."""
    return [
        TrayItem(title=state_label, enabled=False),
        TrayItem(title=""),
        TrayItem(title="Ouvrir l'interface", action=open_action),
        TrayItem(
            title="Arrêter la séance" if session_active else "Démarrer la séance",
            action=start_stop_action,
        ),
        TrayItem(title="Quitter", action=quit_action),
    ]


class GenericTray:
    """Repli sans effet de bord : ``run()`` attend simplement ``stop()``."""

    def __init__(self) -> None:
        self._stop = threading.Event()
        self.state: TrayState = TrayState.OFFLINE
        self.items: list[TrayItem] = []

    def set_state(self, state: TrayState) -> None:
        self.state = state

    def set_menu(self, items: Sequence[TrayItem]) -> None:
        self.items = list(items)

    def run(self) -> None:
        self._stop.wait()

    def stop(self) -> None:
        self._stop.set()


def create_tray() -> TrayIcon:
    """Fabrique : ``rumps`` (macOS), ``pystray`` (Windows, P15), sinon générique."""
    if sys.platform == "darwin":
        from emg_agent.platform.macos import MacosTray

        try:
            return MacosTray()
        except ImportError:  # rumps non installé → repli documenté
            pass
    if sys.platform == "win32":
        from emg_agent.platform.windows import WindowsTray

        try:
            return WindowsTray()
        except ImportError:  # pystray non installé → repli documenté
            pass
    return GenericTray()
