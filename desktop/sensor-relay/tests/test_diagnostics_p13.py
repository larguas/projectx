"""P13 — paquet de diagnostic : contenu de l'archive (aucun secret, aucun échantillon)."""

from __future__ import annotations

import asyncio
import datetime as dt
import subprocess
import zipfile
from collections.abc import Sequence
from pathlib import Path

import pytest
from typer.testing import CliRunner

from emg_agent import paths
from emg_agent.authentication.token_store import TokenStore
from emg_agent.authentication.types import TokenPair
from emg_agent.cli import app
from emg_agent.control import security
from emg_agent.logging import LOG_FILE_NAME
from emg_agent.monitoring.diagnostics import (
    build_diagnostics_archive,
    capture_doctor,
    recent_log_files,
)
from emg_agent.protocol.models import make_block
from emg_agent.storage.outbox import OutboxStore, default_db_path

runner = CliRunner()
CONTROL_TOKEN = "secret-control-0123456789abcdef"
ACCESS_TOKEN = "secret-access-token-XYZ"
REFRESH_TOKEN = "secret-refresh-token-RST"
SAMPLE_MARKER = "EMG-SAMPLE-MARKER-0123456789"


def _entries(archive: Path) -> dict[str, bytes]:
    with zipfile.ZipFile(archive) as zf:
        return {name: zf.read(name) for name in zf.namelist()}


@pytest.fixture()
def secrets_on_disk() -> None:
    """Jetons et échantillons présents sur disque (ils ne doivent pas fuir)."""
    security.token_path().write_text(CONTROL_TOKEN + "\n", encoding="utf-8")
    store = TokenStore("http://fake-backend", insecure_file_store=True)
    asyncio.run(store.save(TokenPair(access=ACCESS_TOKEN, refresh=REFRESH_TOKEN)))
    log_file = paths.log_dir() / LOG_FILE_NAME
    log_file.write_text('{"event": "test", "level": "info"}\n', encoding="utf-8")
    outbox = OutboxStore(default_db_path())
    block = make_block(
        session_id="s1",
        device_id="d1",
        sequence_number=1,
        acquisition_timestamp=dt.datetime(2026, 11, 13, tzinfo=dt.UTC),
        sample_rate=1000,
        data_type="emg_raw",
        channels=[("ch_01", "v", [1.0] * 8)],
        metadata={"note": SAMPLE_MARKER},
    )
    asyncio.run(outbox.enqueue(block))


def test_archive_contient_tous_les_fichiers_attendus(secrets_on_disk: None, tmp_path: Path) -> None:
    archive = build_diagnostics_archive(
        version="9.9.9",
        config_view={"api_base_url": "http://x"},
        status={"ok": True},
        events=[{"kind": "state_changed"}],
        out_dir=tmp_path / "diag",
    )
    entries = _entries(archive)
    for name in ("manifest.json", "config.json", "status.json", "events.json", "doctor.txt"):
        assert name in entries
    assert any(name.startswith("logs/") for name in entries)


def test_archive_sans_secret_ni_echantillon(secrets_on_disk: None, tmp_path: Path) -> None:
    args = ["diagnostics", "export", "--out", str(tmp_path / "diag")]
    result = runner.invoke(app, args)
    assert result.exit_code == 0, result.output
    archives = list((tmp_path / "diag").glob("emg-agent-diagnostics-*.zip"))
    assert len(archives) == 1
    entries = _entries(archives[0])
    blob = b"\n".join(entries.values())
    assert CONTROL_TOKEN.encode() not in blob
    assert ACCESS_TOKEN.encode() not in blob
    assert REFRESH_TOKEN.encode() not in blob
    assert SAMPLE_MARKER.encode() not in blob
    # L'outbox (contenu) n'est jamais copiée : seules ses stats voyagent.
    assert not any("agent.db" in name for name in entries)
    status = entries["status.json"]
    assert b'"daemon": "absent"' in status


def test_capture_doctor_sous_processus(monkeypatch: pytest.MonkeyPatch) -> None:
    def fake_run(cmd: Sequence[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        del kwargs
        return subprocess.CompletedProcess(
            args=list(cmd), returncode=0, stdout="tout va bien\n", stderr=""
        )

    monkeypatch.setattr("emg_agent.monitoring.diagnostics.subprocess.run", fake_run)
    text, rc = capture_doctor()
    assert rc == 0
    assert "tout va bien" in text


def test_capture_doctor_indisponible(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(*args: object, **kwargs: object) -> subprocess.CompletedProcess[str]:
        raise OSError("binaire absent")

    monkeypatch.setattr("emg_agent.monitoring.diagnostics.subprocess.run", boom)
    text, rc = capture_doctor()
    assert rc == -1
    assert "doctor indisponible" in text


def test_recent_log_files_trie_par_recence(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    a = tmp_path / "a.jsonl"
    b = tmp_path / "b.jsonl"
    a.write_text("x")
    b.write_text("y")
    import os

    past = dt.datetime.now(dt.UTC).timestamp() - 100
    os.utime(a, (past, past))
    monkeypatch.setattr(paths, "log_dir", lambda: tmp_path)
    files = recent_log_files(limit=1)
    assert [f.name for f in files] == ["b.jsonl"]
