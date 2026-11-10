"""Implémentation macOS : ``open``, ``osascript``, ``caffeinate``.

Autostart et Bluetooth sont des **stubs documentés** : implémentés en P14
(LaunchAgent) et P10 (état du capteur BLE), pas avant.
"""

from __future__ import annotations

import logging
import os
import subprocess

from emg_agent.platform.base import BluetoothStatus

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
        # Stub : interrogé réellement en P10 avec le capteur BLE.
        return BluetoothStatus.UNKNOWN
