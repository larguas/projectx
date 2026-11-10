from __future__ import annotations

from typer.testing import CliRunner

from emg_agent.cli import app


def test_sensors_scan_synthetic() -> None:
    runner = CliRunner()
    result = runner.invoke(app, ["sensors", "scan", "--adapter", "synthetic"])
    assert result.exit_code == 0
    assert "synthetic-001" in result.stdout or "synthetic" in result.stdout
