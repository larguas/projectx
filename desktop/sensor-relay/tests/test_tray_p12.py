"""P12 — barre de menus : logique pure (build_menu) + repli générique."""

from __future__ import annotations

import threading
import time
from collections.abc import Callable

from emg_agent.platform.tray import (
    GenericTray,
    TrayIcon,
    TrayItem,
    TrayState,
    build_menu,
    create_tray,
)


def _actions() -> tuple[dict[str, Callable[[], None]], dict[str, int]]:
    counts: dict[str, int] = {}

    def make(name: str) -> Callable[[], None]:
        def _action() -> None:
            counts[name] = counts.get(name, 0) + 1

        return _action

    actions = {name: make(name) for name in ("open", "start_stop", "quit")}
    return actions, counts


def test_build_menu_sans_seance() -> None:
    actions, counts = _actions()
    items = build_menu(
        state_label="Hors ligne",
        session_active=False,
        open_action=actions["open"],
        start_stop_action=actions["start_stop"],
        quit_action=actions["quit"],
    )
    assert [i.title for i in items] == [
        "Hors ligne",
        "",
        "Ouvrir l'interface",
        "Démarrer la séance",
        "Quitter",
    ]
    assert items[0].enabled is False  # ligne d'état non cliquable
    assert items[1].is_separator
    for item in items[2:]:
        if item.action is not None:
            item.action()
    assert counts == {"open": 1, "start_stop": 1, "quit": 1}


def test_build_menu_seance_active() -> None:
    actions, _counts = _actions()
    items = build_menu(
        state_label="En ligne — séance en cours",
        session_active=True,
        open_action=actions["open"],
        start_stop_action=actions["start_stop"],
        quit_action=actions["quit"],
    )
    assert items[3].title == "Arrêter la séance"


def test_generic_tray_stocke_et_attend() -> None:
    tray = GenericTray()
    assert isinstance(tray, TrayIcon)  # respecte le protocole
    tray.set_state(TrayState.OK)
    tray.set_menu([TrayItem(title="x")])
    assert tray.state is TrayState.OK
    assert tray.items == [TrayItem(title="x")]

    # run() bloque ; stop() depuis un autre thread libère.
    thread = threading.Thread(target=tray.run)
    thread.start()
    time.sleep(0.05)
    assert thread.is_alive()
    tray.stop()
    thread.join(timeout=2)
    assert not thread.is_alive()


def test_create_tray_retourne_un_tray_icon() -> None:
    # Sous Linux/CI : repli générique (rumps n'existe que sur macOS).
    tray = create_tray()
    assert isinstance(tray, TrayIcon)
    if isinstance(tray, GenericTray):
        assert tray.state is TrayState.OFFLINE
