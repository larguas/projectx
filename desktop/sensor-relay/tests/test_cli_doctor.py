"""Tests de la CLI minimale (``version``, ``doctor``).

Les chemins sont isolés par la fixture ``iso_dirs`` : ``doctor`` ne crée ni ne lit
que des dossiers temporaires, même en CI.
"""

from __future__ import annotations

import pytest
from typer.testing import CliRunner

from emg_agent import paths
from emg_agent.cli import app


def test_no_args_shows_usage() -> None:
    # Sans argument : usage affiché, code d'erreur d'usage (2) — comportement typer/click.
    result = CliRunner().invoke(app, [])
    assert result.exit_code == 2
    assert "Usage: emg-agent" in result.output
    assert "doctor" in result.output


def test_version_command() -> None:
    result = CliRunner().invoke(app, ["version"])
    assert result.exit_code == 0
    assert "emg-agent" in result.output
    assert "python" in result.output.lower()


def test_doctor_ok() -> None:
    result = CliRunner().invoke(app, ["doctor"])
    assert result.exit_code == 0, result.output + result.stderr
    # les tableaux (rich) vont sur stdout…
    assert "Configuration" in result.output
    assert "platformdirs" in result.output
    # …et le verdict final sur stderr
    assert "installation opérationnelle" in result.stderr


def test_doctor_reports_configured_values() -> None:
    toml = paths.config_file_path()
    toml.parent.mkdir(parents=True, exist_ok=True)
    toml.write_text('api_base_url = "https://ci.example.com"\n', encoding="utf-8")
    result = CliRunner().invoke(app, ["doctor"])
    assert result.exit_code == 0, result.output + result.stderr
    assert "https://ci.example.com" in result.output


def test_doctor_fails_on_invalid_toml() -> None:
    toml = paths.config_file_path()
    toml.parent.mkdir(parents=True, exist_ok=True)
    toml.write_text("api_base_url = ???\n", encoding="utf-8")
    result = CliRunner().invoke(app, ["doctor"])
    assert result.exit_code == 1
    assert "configuration illisible" in result.stderr


@pytest.mark.macos
def test_doctor_platform_is_macos() -> None:
    """Sous macOS uniquement : la fabrique retourne bien l'implémentation dédiée."""
    from emg_agent.platform import MacosPlatform, get_platform

    assert isinstance(get_platform(), MacosPlatform)
