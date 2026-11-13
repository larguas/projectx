"""Implémentation macOS : ``open``, ``osascript``, ``caffeinate``, Bluetooth.

L'autostart est un **LaunchAgent** (P14) : ``~/Library/LaunchAgents/<bundle-id>.plist``
activable/désactivable depuis les réglages ; le plist est écrit avant tout appel
``launchctl`` (pas d'état incohérent si le daemon meurt entre-temps).
"""

from __future__ import annotations

import contextlib
import json
import logging
import os
import subprocess
import sys
from collections.abc import Callable, Sequence
from pathlib import Path

from emg_agent import paths
from emg_agent.platform.base import BluetoothStatus
from emg_agent.platform.tray import STATE_GLYPHS, TrayItem, TrayState

_log = logging.getLogger(__name__)

#: Identifiant de bundle par défaut (dev / hors .app) : variable en build
#: (``EMG_BUNDLE_ID``), lu depuis l'Info.plist dans l'app empaquetée.
DEFAULT_BUNDLE_ID: str = "com.emgagent.desktop"


def render_launch_agent_plist(
    *, label: str, program: str, stdout_path: str, stderr_path: str
) -> str:
    """Contenu du plist LaunchAgent (fonction pure : testable hors macOS)."""
    return f"""\
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>{label}</string>
    <key>ProgramArguments</key>
    <array>
        <string>{program}</string>
        <string>daemon</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <false/>
    <key>StandardOutPath</key>
    <string>{stdout_path}</string>
    <key>StandardErrorPath</key>
    <string>{stderr_path}</string>
</dict>
</plist>
"""


def running_bundle_id() -> str:
    """Identifiant de bundle de l'app empaquetée, sinon ``EMG_BUNDLE_ID``/défaut."""
    if getattr(sys, "frozen", False):  # PyInstaller : Contents/MacOS/emg-agent
        info = Path(sys.executable).resolve().parent.parent / "Info.plist"
        try:
            out = subprocess.run(
                ["/usr/libexec/PlistBuddy", "-c", "Print CFBundleIdentifier", str(info)],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if out.returncode == 0 and out.stdout.strip():
                return out.stdout.strip()
        except (OSError, subprocess.TimeoutExpired):
            pass
    return os.environ.get("EMG_BUNDLE_ID", DEFAULT_BUNDLE_ID)


def _escape_applescript(value: str) -> str:
    """Échappe une chaîne pour l'insérer dans un script AppleScript (``display notification``)."""
    return value.replace("\\", "\\\\").replace('"', '\\"')


class MacosPlatform:
    """Services OS sous macOS."""

    def __init__(self, *, home: Path | None = None) -> None:
        self._caffeinate: subprocess.Popen[bytes] | None = None
        # ``home`` injectable (tests) ; défaut : répertoire utilisateur réel.
        self._launch_agents_dir = (home or Path.home()) / "Library" / "LaunchAgents"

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
    # Autostart — LaunchAgent (P14)
    # ------------------------------------------------------------------

    def _launch_agent_path(self) -> Path:
        return self._launch_agents_dir / f"{running_bundle_id()}.plist"

    def _run_launchctl(self, *args: str) -> None:
        """Appel ``launchctl`` (isolé pour les tests) ; avertit sans lever."""
        try:
            proc = subprocess.run(
                ["launchctl", *args], capture_output=True, text=True, timeout=15, check=False
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            _log.warning("autostart : launchctl indisponible : %s", exc)
            return
        if proc.returncode != 0:
            _log.warning(
                "autostart : launchctl %s a échoué : %s", " ".join(args), proc.stderr.strip()
            )

    def autostart_enable(self) -> None:
        """Écrit le plist puis l'enregistre dans la session utilisateur."""
        path = self._launch_agent_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        log_dir = paths.log_dir()  # journaux du LaunchAgent (dossier standard du module)
        plist = render_launch_agent_plist(
            label=running_bundle_id(),
            program=sys.executable,
            stdout_path=str(log_dir / "emg-agent.out.log"),
            stderr_path=str(log_dir / "emg-agent.err.log"),
        )
        path.write_text(plist, encoding="utf-8")
        self._run_launchctl("bootstrap", f"gui/{os.getuid()}", str(path))

    def autostart_disable(self) -> None:
        """Retire le LaunchAgent de la session puis supprime le plist."""
        path = self._launch_agent_path()
        self._run_launchctl("bootout", f"gui/{os.getuid()}/{running_bundle_id()}")
        with contextlib.suppress(OSError):
            path.unlink()

    def autostart_is_enabled(self) -> bool:
        return self._launch_agent_path().is_file()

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
