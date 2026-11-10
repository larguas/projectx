"""Tests des chemins par OS (platformdirs) et des permissions des dossiers.

La fixture ``iso_dirs`` redirige platformdirs vers ``tmp_path`` ; les assertions
vérifient donc la structure relative + les permissions POSIX (sans effet ailleurs).
"""

from __future__ import annotations

import os
from pathlib import Path

from emg_agent import paths


def _mode(path: Path) -> int:
    return path.stat().st_mode & 0o777


def test_dirs_are_under_isolated_root(tmp_path: Path) -> None:
    for name, path in paths.ensure_dirs().items():
        assert str(path).startswith(str(tmp_path)), f"{name} : {path}"
        assert path.is_dir()


def test_paths_use_centralized_app_name(tmp_path: Path) -> None:
    assert paths.data_dir() == tmp_path / "data" / paths.APP_NAME
    assert paths.config_dir() == tmp_path / "config" / paths.APP_NAME
    assert paths.log_dir() == tmp_path / "log" / paths.APP_NAME
    assert paths.cache_dir() == tmp_path / "cache" / paths.APP_NAME


def test_private_dirs_are_0700(tmp_path: Path) -> None:
    if os.name != "posix":
        return  # les permissions POSIX n'ont pas de sens ailleurs (P15 : Windows)
    assert _mode(paths.data_dir()) == 0o700
    assert _mode(paths.config_dir()) == 0o700
    assert _mode(paths.log_dir()) == 0o700


def test_cache_dir_is_0755(tmp_path: Path) -> None:
    if os.name != "posix":
        return
    assert _mode(paths.cache_dir()) == 0o755


def test_config_file_path_in_config_dir() -> None:
    path = paths.config_file_path()
    assert path.name == "config.toml"
    assert path.parent == paths.config_dir()


def test_ensure_dirs_returns_all_four(tmp_path: Path) -> None:
    dirs = paths.ensure_dirs()
    assert set(dirs) == {"data", "config", "logs", "cache"}


def test_calling_twice_is_idempotent() -> None:
    first, second = paths.data_dir(), paths.data_dir()
    assert first == second
