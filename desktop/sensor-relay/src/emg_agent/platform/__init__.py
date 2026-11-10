"""Couche plateforme : fabrique selon ``sys.platform``.

- macOS → :class:`~emg_agent.platform.macos.MacosPlatform`
- tout le reste (Linux, CI…) → :class:`~emg_agent.platform.generic.GenericPlatform`
"""

from __future__ import annotations

import sys

from emg_agent.platform.base import BluetoothStatus, PlatformServices
from emg_agent.platform.generic import GenericPlatform
from emg_agent.platform.macos import MacosPlatform

__all__ = [
    "BluetoothStatus",
    "GenericPlatform",
    "MacosPlatform",
    "PlatformServices",
    "get_platform",
    "reset_platform_cache",
]

_cache: PlatformServices | None = None


def get_platform() -> PlatformServices:
    """Retourne les services OS pour la plateforme courante (singleton par processus)."""
    global _cache
    if _cache is None:
        _cache = MacosPlatform() if sys.platform == "darwin" else GenericPlatform()
    return _cache


def reset_platform_cache() -> None:
    """Vide le cache de la fabrique (tests uniquement)."""
    global _cache
    _cache = None
