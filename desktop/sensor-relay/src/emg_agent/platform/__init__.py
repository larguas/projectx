"""Couche plateforme : fabrique selon ``sys.platform``.

- macOS → :class:`~emg_agent.platform.macos.MacosPlatform`
- Windows → :class:`~emg_agent.platform.windows.WindowsPlatform` (P15)
- tout le reste (Linux, CI…) → :class:`~emg_agent.platform.generic.GenericPlatform`
"""

from __future__ import annotations

import sys

from emg_agent.platform.base import BluetoothStatus, PlatformServices
from emg_agent.platform.generic import GenericPlatform
from emg_agent.platform.macos import MacosPlatform
from emg_agent.platform.windows import WindowsPlatform

__all__ = [
    "BluetoothStatus",
    "GenericPlatform",
    "MacosPlatform",
    "PlatformServices",
    "WindowsPlatform",
    "get_platform",
    "reset_platform_cache",
]

_cache: PlatformServices | None = None


def get_platform() -> PlatformServices:
    """Retourne les services OS pour la plateforme courante (singleton par processus)."""
    global _cache
    if _cache is None:
        if sys.platform == "darwin":
            _cache = MacosPlatform()
        elif sys.platform == "win32":
            _cache = WindowsPlatform()
        else:
            _cache = GenericPlatform()
    return _cache


def reset_platform_cache() -> None:
    """Vide le cache de la fabrique (tests uniquement)."""
    global _cache
    _cache = None
