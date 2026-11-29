"""Tests de la commande ``emg-agent setup`` (installation/configuration au premier démarrage)."""

from __future__ import annotations

import sys
import tomllib
from typing import Any

import pytest
import typer
from typer.testing import CliRunner

from emg_agent.cli import app
from emg_agent.paths import config_file_path


def test_setup_non_interactive_writes_config_and_skips_check() -> None:
    runner = CliRunner()
    result = runner.invoke(
        app,
        [
            "setup",
            "--yes",
            "--no-check",
            "--api-base-url",
            "http://backend.example.test",
            "--web-base-url",
            "http://web.example.test",
        ],
    )
    assert result.exit_code == 0, result.output
    config_file = config_file_path()
    assert config_file.is_file()
    with config_file.open("rb") as fh:
        data = tomllib.load(fh)
    assert data["emgagent"]["api_base_url"] == "http://backend.example.test"
    assert data["emgagent"]["web_base_url"] == "http://web.example.test"
    assert "Prochaines étapes" in result.output or "login" in result.output


def test_setup_requires_backend_url_in_script_mode() -> None:
    runner = CliRunner()
    result = runner.invoke(app, ["setup", "--yes", "--no-check"])
    assert result.exit_code == 1
    assert "URL du backend requise" in result.output


def test_setup_interactive_prompts_for_backend_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Sans ``--yes`` : pose une question pour le backend (aucune requête réseau)."""

    def _prompt(message: str, default: str = "", **kwargs: Any) -> str:
        return "http://backend.py"

    monkeypatch.setattr(typer, "prompt", _prompt)
    runner = CliRunner()
    result = runner.invoke(
        app,
        ["setup", "--no-check", "--block-duration-ms", "100"],
    )
    assert result.exit_code == 0, result.output
    assert config_file_path().is_file()


def test_main_frozen_no_args_invokes_app_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    """App empaquetée lancée sans argument : mode ``app`` implicite (double-clic)."""
    import emg_agent.cli as cli_mod

    captured: list[str] = []

    def _fake_app() -> None:
        captured.append("called")

    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "argv", ["emg-agent"])
    monkeypatch.setattr(cli_mod, "app", _fake_app)

    cli_mod.main()
    assert captured == ["called"]
    assert sys.argv == ["emg-agent", "app"]
