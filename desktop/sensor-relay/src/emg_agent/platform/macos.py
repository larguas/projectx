"""Implémentation macOS : ``open``, ``osascript``, ``caffeinate``, Bluetooth.

L'autostart est un **stub documenté** : implémenté en P14 (LaunchAgent), pas avant.
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
from collections.abc import Callable, Sequence

from emg_agent.platform.base import BluetoothStatus
from emg_agent.platform.tray import STATE_GLYPHS, TrayItem, TrayState

_log = logging.getLogger(__name__)


def _escape_applescript(value: str) -> str:
    """Échappe une chaîne pour l'insérer dans un script AppleScript (``display notification``)."""
    return value.replace("\\", "\\\\").replace('"', '\\"')


class MacosPlatform:
    """Services OS sous macOS."""

    def __init__(self) -> None:
        self._caffeinate: subprocess.Popen[bytes] | None = None

    def prevent_sleep(self) -> None:
        """Lance ``caffeinate -i -w <pid>`` : la veille est bloquée tant que le processus vit."""
        if self._caffeinate is not None and self._caffeinate.poll() is None:
            return  # déjà actif
        try:
            self._caffeinate = subprocess.Popen(
                ["caffeinate", "-i", "-w", str(os.getpid())],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except OSError as exc:
            _log.warning("prevent_sleep : impossible de lancer caffeinate : %s", exc)

    def allow_sleep(self) -> None:
        """Termine le ``caffeinate`` éventuel (idempotent)."""
        proc = self._caffeinate
        if proc is None:
            return
        self._caffeinate = None
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()

    def open_url(self, url: str) -> None:
        """Ouvre l'URL avec ``open`` (non bloquant)."""
        try:
            subprocess.Popen(["open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError as exc:
            _log.warning("open_url : impossible d'ouvrir %r : %s", url, exc)

    def notify(self, title: str, body: str) -> None:
        """Notification macOS via ``osascript`` (non bloquant)."""
        script = (
            f'display notification "{_escape_applescript(body)}"'
            f' with title "{_escape_applescript(title)}"'
        )
        try:
            subprocess.Popen(
                ["osascript", "-e", script],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except OSError as exc:
            _log.warning("notify : osascript indisponible : %s", exc)

    # ------------------------------------------------------------------
    # Stubs documentés (P10 / P14)
    # ------------------------------------------------------------------

    def autostart_enable(self) -> None:
        raise NotImplementedError("autostart macOS implémenté en P14 (LaunchAgent)")

    def autostart_disable(self) -> None:
        raise NotImplementedError("autostart macOS implémenté en P14 (LaunchAgent)")

    def autostart_is_enabled(self) -> bool:
        # Stub : rien n'active l'autostart avant P14.
        return False

    def bluetooth_status(self) -> BluetoothStatus:
        """État du contrôleur Bluetooth via ``system_profiler`` (P10).

        L'appel est lent (~2 s) : à n'invoquer que depuis un contexte synchrone
        ou un exécuteur, jamais dans la boucle asyncio.
        """
        try:
            proc = subprocess.run(
                ["system_profiler", "SPBluetoothDataType", "-json"],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            _log.warning("bluetooth_status : system_profiler indisponible : %s", exc)
            return BluetoothStatus.UNKNOWN
        if proc.returncode != 0:
            return BluetoothStatus.UNKNOWN
        try:
            data = json.loads(proc.stdout)
            state = data["SPBluetoothDataType"][0]["controller"]["state"]
        except (json.JSONDecodeError, KeyError, IndexError, TypeError):
            return BluetoothStatus.UNKNOWN
        return BluetoothStatus.AVAILABLE if state == "on" else BluetoothStatus.UNAVAILABLE


class MacosTray:
    """Barre de menus macOS via ``rumps`` (extra ``macos`` ; thread principal).

    ``run()`` lance la boucle d'événements Cocoa : à n'appeler que depuis le
    thread principal. Le cœur asyncio du daemon tourne dans un autre thread.
    """

    def __init__(self) -> None:
        import rumps  # type: ignore[import-not-found]  # extra "macos"

        self._rumps = rumps
        self._app = rumps.App("EMG Agent", title=STATE_GLYPHS[TrayState.OFFLINE])

    def set_state(self, state: TrayState) -> None:
        self._app.title = STATE_GLYPHS[state]

    def set_menu(self, items: Sequence[TrayItem]) -> None:
        rumps = self._rumps
        menu: list[object] = []
        for item in items:
            if item.is_separator:
                menu.append(rumps.separator)
                continue
            callback = None
            if item.action is not None:
                action = item.action

                def _callback(_sender: object, _action: Callable[[], None] = action) -> None:
                    _action()

                callback = _callback
            entry = rumps.MenuItem(item.title, callback=callback)
            entry.set_enabled(bool(item.enabled))
            menu.append(entry)
        self._app.menu = menu

    def run(self) -> None:
        self._app.run()

    def stop(self) -> None:
        self._app.stop()
