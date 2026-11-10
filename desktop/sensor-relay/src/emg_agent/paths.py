"""Chemins par OS (platformdirs) et création des dossiers avec permissions restrictives.

Tous les chemins du module passent par ce module : aucun chemin en dur ailleurs
(un test garde-fou le vérifie, voir ``tests/test_platform_guard.py``).
"""

from __future__ import annotations

import logging
import os
from pathlib import Path

import platformdirs

#: Nom d'application centralisé : utilisé par platformdirs pour tous les chemins.
APP_NAME: str = "emg-agent"

# Permissions POSIX (sans effet sur Windows, où l'ACL fait le travail).
_DATA_MODE: int = 0o700  # spool/outbox : données utilisateur, strictement privé
_CONFIG_MODE: int = 0o700
_LOG_MODE: int = 0o700
_CACHE_MODE: int = 0o755

_log = logging.getLogger(__name__)


def _ensure_dir(path: Path, mode: int) -> Path:
    """Crée ``path`` (et ses parents) puis applique ``mode`` en best effort."""
    path.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(path, mode)
    except OSError as exc:
        # Dossier exotique (root, fs sans chmod…) : on avertit, on ne casse pas.
        _log.warning("chmod %s impossible sur %s : %s", oct(mode), path, exc)
    return path


def data_dir() -> Path:
    """Dossier de données utilisateur (spool, outbox SQLite). Permissions 0700."""
    return _ensure_dir(Path(platformdirs.user_data_dir(APP_NAME)), _DATA_MODE)


def config_dir() -> Path:
    """Dossier de configuration utilisateur (``config.toml``). Permissions 0700."""
    return _ensure_dir(Path(platformdirs.user_config_dir(APP_NAME)), _CONFIG_MODE)


def log_dir() -> Path:
    """Dossier de logs (JSON rotatif). Permissions 0700."""
    return _ensure_dir(Path(platformdirs.user_log_dir(APP_NAME)), _LOG_MODE)


def cache_dir() -> Path:
    """Dossier de cache (effaçable). Permissions 0755."""
    return _ensure_dir(Path(platformdirs.user_cache_dir(APP_NAME)), _CACHE_MODE)


def config_file_path() -> Path:
    """Chemin du fichier de configuration TOML (le fichier est optionnel)."""
    return config_dir() / "config.toml"


def ensure_dirs() -> dict[str, Path]:
    """Créait tous les dossiers et retourne la carte nom → chemin (pour ``doctor``)."""
    return {
        "data": data_dir(),
        "config": config_dir(),
        "logs": log_dir(),
        "cache": cache_dir(),
    }
