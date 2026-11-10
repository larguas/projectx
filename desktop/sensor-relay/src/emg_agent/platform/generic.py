"""Repli sans effet de bord (Linux, CI, plateformes non ciblées).

Tous les appels sont des no-ops journalisés en debug : le daemon fonctionne
identiquement sur ces plateformes, sans dépendance d'OS.
"""

from __future__ import annotations

import logging

from emg_agent.platform.base import BluetoothStatus

_log = logging.getLogger(__name__)


class GenericPlatform:
    """Aucun effet de bord : no-ops documentés."""

    def prevent_sleep(self) -> None:
        _log.debug("prevent_sleep : non géré sur cette plateforme (no-op)")

    def allow_sleep(self) -> None:
        _log.debug("allow_sleep : non géré sur cette plateforme (no-op)")

    def open_url(self, url: str) -> None:
        _log.debug("open_url(%r) : non géré sur cette plateforme (no-op)", url)

    def notify(self, title: str, body: str) -> None:
        _log.debug("notify(%r) : non géré sur cette plateforme (no-op)", title)

    def autostart_enable(self) -> None:
        _log.debug("autostart_enable : non géré sur cette plateforme (no-op)")

    def autostart_disable(self) -> None:
        _log.debug("autostart_disable : non géré sur cette plateforme (no-op)")

    def autostart_is_enabled(self) -> bool:
        return False

    def bluetooth_status(self) -> BluetoothStatus:
        return BluetoothStatus.UNKNOWN
