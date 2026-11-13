"""Implémentation Windows (P15) : veille, autostart, notifications, Bluetooth, tray.

Règle du module (AGENTS.md) : tout le code OS-spécifique vit ici. Les appels
Win32 (``ctypes``, ``winreg``) sont **retardés** (dans les méthodes) pour que le
module reste importable partout — les fonctions pures sont testables hors
Windows ; l'exécution réelle est à valider sur un PC Windows propre
(documentation/desktop/release-windows.md). Hors Windows, chaque appel système
reste sans effet de bord : averti ou journalisé en debug, jamais d'exception
(même contrat que :class:`~emg_agent.platform.generic.GenericPlatform`).
"""

from __future__ import annotations

import ctypes
import importlib
import logging
import os
import subprocess
import sys
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import TYPE_CHECKING, Any, Protocol, runtime_checkable

from emg_agent.platform.base import BluetoothStatus
from emg_agent.platform.tray import TrayItem, TrayState

if TYPE_CHECKING:  # pragma: no cover - annotations uniquement
    import PIL.Image

_log = logging.getLogger(__name__)

#: Clé de registre du démarrage automatique (utilisateur courant).
RUN_KEY_PATH: str = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_VALUE_NAME: str = "EMG Agent"

# SetThreadExecutionState (kernel32) — constantes Win32.
_ES_CONTINUOUS: int = 0x80000000
_ES_SYSTEM_REQUIRED: int = 0x00000001


def render_autostart_command() -> str:
    """Commande de la clé ``Run`` (fonction pure : testable hors Windows).

    App empaquetée (PyInstaller, ``sys.frozen``) : l'exécutable + sous-commande
    ``daemon`` ; en développement : interpréteur + ``cli.py``.
    """
    if getattr(sys, "frozen", False):
        return f'"{sys.executable}" daemon'
    cli = Path(__file__).resolve().parent.parent / "cli.py"
    return f'"{sys.executable}" "{cli}" daemon'


@runtime_checkable
class RunKey(Protocol):
    """Accès à la valeur d'autostart (injectable pour les tests)."""

    def set(self, command: str) -> None: ...

    def clear(self) -> None: ...

    def get(self) -> str | None: ...


def _load_winreg() -> Any | None:
    """Module ``winreg`` (Windows uniquement), chargé à l'appel pas à l'import.

    ``importlib`` plutôt qu'un import direct : le module n'existe pas hors
    Windows et mypy doit passer sur toutes les plateformes CI (P15).
    """
    try:
        return importlib.import_module("winreg")
    except ImportError:
        _log.warning("autostart : registre Windows indisponible (hors Windows)")
        return None


class _WinregRunKey:
    """Clé ``HKCU\\…\\Run`` via ``winreg`` ; avertit sans lever hors Windows."""

    def set(self, command: str) -> None:
        winreg = _load_winreg()
        if winreg is None:
            return
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY_PATH, 0, winreg.KEY_SET_VALUE) as key:
            winreg.SetValueEx(key, RUN_VALUE_NAME, 0, winreg.REG_SZ, command)

    def clear(self) -> None:
        winreg = _load_winreg()
        if winreg is None:
            return
        try:
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER, RUN_KEY_PATH, 0, winreg.KEY_SET_VALUE
            ) as key:
                winreg.DeleteValue(key, RUN_VALUE_NAME)
        except FileNotFoundError:
            pass  # déjà absente : idempotent

    def get(self) -> str | None:
        winreg = _load_winreg()
        if winreg is None:
            return None
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY_PATH) as key:
                value, _ = winreg.QueryValueEx(key, RUN_VALUE_NAME)
        except FileNotFoundError:
            return None
        return str(value)


class WindowsPlatform:
    r"""Services OS sous Windows (P15).

    ``run_key`` injectable pour les tests ; défaut : clé de registre
    ``HKCU\…\Run``. Toutes les méthodes sont synchrones et non bloquantes.
    """

    def __init__(self, *, run_key: RunKey | None = None) -> None:
        self._run_key = run_key if run_key is not None else _WinregRunKey()

    # ------------------------------------------------------------------
    # Veille (SetThreadExecutionState)
    # ------------------------------------------------------------------

    def prevent_sleep(self) -> None:
        """Bloque la veille système tant que le processus vit."""
        self._set_execution_state(_ES_CONTINUOUS | _ES_SYSTEM_REQUIRED, "prevent_sleep")

    def allow_sleep(self) -> None:
        """Réautorise la veille (idempotent)."""
        self._set_execution_state(_ES_CONTINUOUS, "allow_sleep")

    @staticmethod
    def _set_execution_state(state: int, op: str) -> None:
        windll = getattr(ctypes, "windll", None)  # attribut Windows uniquement
        if windll is None:
            _log.debug("%s : non géré hors Windows (no-op)", op)
            return
        try:
            windll.kernel32.SetThreadExecutionState(state)
        except OSError as exc:
            _log.warning("%s : SetThreadExecutionState indisponible : %s", op, exc)

    # ------------------------------------------------------------------
    # URL / notifications
    # ------------------------------------------------------------------

    def open_url(self, url: str) -> None:
        """Ouvre l'URL avec le navigateur par défaut (``os.startfile``)."""
        startfile = getattr(os, "startfile", None)  # attribut Windows uniquement
        if startfile is None:
            _log.debug("open_url(%r) : non géré hors Windows (no-op)", url)
            return
        try:
            startfile(url)
        except OSError as exc:
            _log.warning("open_url : impossible d'ouvrir %r : %s", url, exc)

    def notify(self, title: str, body: str) -> None:
        """Notification Win10+ via ``winotify`` ; repli no-op journalisé."""
        try:
            from winotify import Notification  # type: ignore[import-not-found]
        except ImportError:
            _log.warning("notify : winotify non installé (extra « windows ») — ignorée")
            return
        try:
            Notification(app_id=RUN_VALUE_NAME, title=title, msg=body).show()
        except Exception as exc:
            _log.warning("notify : échec de la notification : %s", exc)

    # ------------------------------------------------------------------
    # Autostart — clé Run (P15)
    # ------------------------------------------------------------------

    def autostart_enable(self) -> None:
        r"""Écrit la valeur ``EMG Agent`` dans ``HKCU\…\Run``."""
        self._run_key.set(render_autostart_command())

    def autostart_disable(self) -> None:
        """Supprime la valeur d'autostart (idempotent)."""
        self._run_key.clear()

    def autostart_is_enabled(self) -> bool:
        return self._run_key.get() is not None

    # ------------------------------------------------------------------
    # Bluetooth
    # ------------------------------------------------------------------

    def bluetooth_status(self) -> BluetoothStatus:
        """État du contrôleur via PowerShell (best effort, ~1 s)."""
        output = self._run_powershell(
            "-NoProfile -Command (Get-CimInstance -ClassName Win32_BluetoothAdapter).Status"
        )
        if output is None:
            return BluetoothStatus.UNKNOWN
        return bluetooth_status_from_output(output)

    def _run_powershell(self, command: str) -> str | None:
        """Appel ``powershell`` (isolé pour les tests) ; ``None`` si indisponible."""
        try:
            proc = subprocess.run(
                ["powershell", command],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as exc:
            _log.warning("bluetooth_status : powershell indisponible : %s", exc)
            return None
        if proc.returncode != 0:
            return None
        return proc.stdout


def bluetooth_status_from_output(output: str) -> BluetoothStatus:
    """Parse l'état ``Win32_BluetoothAdapter`` (fonction pure).

    Plusieurs lignes possibles (plusieurs adaptateurs) : un seul « OK » suffit
    pour considérer le Bluetooth utilisable.
    """
    states = [line.strip().upper() for line in output.splitlines() if line.strip()]
    if not states:
        return BluetoothStatus.UNKNOWN
    if any(state == "OK" for state in states):
        return BluetoothStatus.AVAILABLE
    if all(state in {"DISABLED", "NOT PRESENT", "ABSENT", "DEGRADED"} for state in states):
        return BluetoothStatus.UNAVAILABLE
    return BluetoothStatus.UNKNOWN


# ----------------------------------------------------------------------
# Barre système — pystray (extra « windows »)
# ----------------------------------------------------------------------


def _state_color(state: TrayState) -> tuple[int, int, int]:
    return {
        TrayState.OFFLINE: (128, 128, 128),
        TrayState.OK: (46, 125, 50),
        TrayState.WARNING: (245, 124, 0),
        TrayState.ERROR: (211, 47, 47),
    }[state]


def state_image(state: TrayState) -> PIL.Image.Image:
    """Pastille de 16 par 16 px de l'état (fonction pure : Pillow seulement)."""
    from PIL import Image, ImageDraw

    img = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.ellipse((1, 1, 14, 14), fill=(*_state_color(state), 255))
    return img


def _to_pystray_menu(items: Sequence[TrayItem]) -> Any:
    """Conversion des ``TrayItem`` en menu pystray (séparateur = ``None``)."""
    import pystray  # type: ignore[import-not-found]

    entries: list[object] = []
    for item in items:
        if item.is_separator:
            entries.append(None)
            continue
        callback: Callable[[object, object], None] | None = None
        if item.action is not None:
            action = item.action

            def _callback(
                icon: object, menu_item: object, _action: Callable[[], None] = action
            ) -> None:
                _action()

            callback = _callback
        entries.append(pystray.MenuItem(item.title, callback, enabled=item.enabled))
    return pystray.Menu(*entries)


class WindowsTray:
    """Barre système Windows via ``pystray`` (extra « windows »).

    Threads : ``run()`` s'appelle sur le thread principal (comme Cocoa sous
    macOS) ; ``set_state``/``set_menu`` viennent du thread de veille —
    ``update_menu`` est documenté thread-safe par pystray, le changement
    d'icône est best effort (à valider sur Windows, P15).
    """

    def __init__(self) -> None:
        import pystray  # extra « windows » (ignore mypy dans _to_pystray_menu)

        self.state: TrayState = TrayState.OFFLINE
        self.items: list[TrayItem] = []
        self._icon: Any = pystray.Icon(
            "emg-agent", state_image(TrayState.OFFLINE), "EMG Agent", pystray.Menu()
        )

    def set_state(self, state: TrayState) -> None:
        self.state = state
        try:
            self._icon.icon = state_image(state)  # best effort (pystray)
        except Exception as exc:
            _log.debug("set_state : mise à jour de l'icône ignorée : %s", exc)

    def set_menu(self, items: Sequence[TrayItem]) -> None:
        self.items = list(items)
        self._icon.update_menu(_to_pystray_menu(self.items))

    def run(self) -> None:
        self._icon.run()

    def stop(self) -> None:
        self._icon.stop()
