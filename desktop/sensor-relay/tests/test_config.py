"""Tests de la configuration : défauts, variables ``EMGAGENT_*``, fichier TOML, priorité.

Les chemins sont isolés dans un dossier temporaire par la fixture ``iso_dirs``
(conftest) : le fichier TOML testé est ``paths.config_file_path()`` de l'iso.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from pydantic import ValidationError

from emg_agent import config, paths


def _write_toml(content: str) -> Path:
    path = paths.config_file_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    return path


def test_defaults() -> None:
    s = config.load_config()
    assert str(s.api_base_url).rstrip("/") == "http://localhost:8000"
    assert s.web_base_url is None
    assert s.block_duration_ms == 200
    assert s.spool_max_mb > 0
    assert s.log_level == "INFO"
    assert s.control_port == 8420


def test_env_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EMGAGENT_API_BASE_URL", "https://api.example.com")
    monkeypatch.setenv("EMGAGENT_BLOCK_DURATION_MS", "120")
    monkeypatch.setenv("EMGAGENT_LOG_LEVEL", "debug")
    s = config.load_config()
    assert str(s.api_base_url).startswith("https://api.example.com")
    assert s.block_duration_ms == 120
    assert s.log_level == "DEBUG"


def test_toml_root_keys() -> None:
    _write_toml('api_base_url = "https://toml.example.com"\nblock_duration_ms = 400\n')
    s = config.load_config()
    assert str(s.api_base_url).startswith("https://toml.example.com")
    assert s.block_duration_ms == 400


def test_toml_table_priority_over_root_keys() -> None:
    _write_toml(
        'api_base_url = "https://root.example.com"\n'
        "[emgagent]\n"
        'api_base_url = "https://table.example.com"\n'
    )
    s = config.load_config()
    assert str(s.api_base_url).startswith("https://table.example.com")


def test_toml_table_only() -> None:
    _write_toml("[emgagent]\ncontrol_port = 9999\n")
    s = config.load_config()
    assert s.control_port == 9999


def test_priority_kwargs_over_env_over_toml(monkeypatch: pytest.MonkeyPatch) -> None:
    _write_toml('api_base_url = "https://toml.example.com"\n')
    monkeypatch.setenv("EMGAGENT_API_BASE_URL", "https://env.example.com")

    # environnement > TOML
    s = config.load_config()
    assert str(s.api_base_url).startswith("https://env.example.com")

    # kwargs > environnement
    s = config.load_config(api_base_url="https://kwargs.example.com")
    assert str(s.api_base_url).startswith("https://kwargs.example.com")


def test_missing_toml_file_uses_defaults() -> None:
    assert not paths.config_file_path().exists()
    s = config.load_config()
    assert str(s.api_base_url).rstrip("/") == "http://localhost:8000"


def test_invalid_toml_raises() -> None:
    _write_toml("api_base_url = ???\n")
    with pytest.raises(Exception) as excinfo:
        config.load_config()
    assert "TOML" in type(excinfo.value).__name__ or "TOML" in str(excinfo.value)


def test_invalid_values_rejected() -> None:
    with pytest.raises(ValidationError):
        config.load_config(block_duration_ms=0)
    with pytest.raises(ValidationError):
        config.load_config(control_port=70000)
    with pytest.raises(ValidationError):
        config.load_config(api_base_url="pas une url")


def test_log_level_normalized_to_uppercase(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("EMGAGENT_LOG_LEVEL", "warning")
    assert config.load_config().log_level == "WARNING"
