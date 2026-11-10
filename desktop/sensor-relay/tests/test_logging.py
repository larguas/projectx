"""Tests des logs : masquage des champs sensibles, rendu JSON rotatif, liaison de contexte.

Le fichier JSON est écrit dans un dossier temporaire (``tmp_path``) ; la console
(stderr) est capturée par pytest.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from emg_agent import logging as app_logging


def _last_record(log_file: Path) -> dict[str, Any]:
    lines = log_file.read_text(encoding="utf-8").strip().splitlines()
    assert lines, "aucune ligne de log écrite"
    record = json.loads(lines[-1])
    assert isinstance(record, dict)
    return record


@pytest.mark.parametrize(
    "key", ["samples", "token", "access", "refresh", "authorization", "device_code"]
)
def test_sensitive_keys_never_written(key: str, tmp_path: Path) -> None:
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")
    logger = app_logging.get_logger("test")
    logger.info("evenement", **{key: "secret"})
    rec = _last_record(log_file)
    assert rec[key] == app_logging.MASKED


@pytest.mark.parametrize("key", ["access_token", "refresh_token", "x-authorization"])
def test_keys_containing_sensitive_substrings_are_masked(key: str, tmp_path: Path) -> None:
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")
    logger = app_logging.get_logger("test")
    logger.info("evenement", **{key: "secret"})
    rec = _last_record(log_file)
    assert rec[key] == app_logging.MASKED


def test_non_sensitive_keys_pass_through(tmp_path: Path) -> None:
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")
    logger = app_logging.get_logger("test")
    logger.info("bloc ecrit", block_number=42, device_id="dev-1")
    rec = _last_record(log_file)
    assert rec["block_number"] == 42
    assert rec["device_id"] == "dev-1"


def test_nested_dicts_and_lists_are_masked(tmp_path: Path) -> None:
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")
    logger = app_logging.get_logger("test")
    logger.info(
        "evenement",
        payload={"access_token": "secret", "ok": 1, "liste": [{"refresh": "x"}, "plain"]},
    )
    rec = _last_record(log_file)
    payload = rec["payload"]
    assert payload["access_token"] == app_logging.MASKED
    assert payload["ok"] == 1
    assert payload["liste"][0]["refresh"] == app_logging.MASKED
    assert payload["liste"][1] == "plain"


def test_mask_sensitive_processor_direct() -> None:
    out = app_logging.mask_sensitive(None, "info", {"samples": [1], "token": "t", "ok": 2})
    assert out == {"samples": app_logging.MASKED, "token": app_logging.MASKED, "ok": 2}


def test_context_binding_appears_in_logs(tmp_path: Path) -> None:
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")
    app_logging.bind_context(session_id="sess-1", device_id="dev-42")
    try:
        app_logging.get_logger("test").info("evenement")
    finally:
        app_logging.clear_context()
    rec = _last_record(log_file)
    assert rec["session_id"] == "sess-1"
    assert rec["device_id"] == "dev-42"


def test_exception_rendered_in_json(tmp_path: Path) -> None:
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")
    logger = app_logging.get_logger("test")
    try:
        raise ValueError("boom")
    except ValueError:
        logger.exception("erreur test")
    rec = _last_record(log_file)
    assert "boom" in str(rec.get("exception"))


def test_json_lines_are_valid_and_meta_free(tmp_path: Path) -> None:
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")
    logger = app_logging.get_logger("test")
    logger.info("un")
    logger.warning("deux")
    lines = log_file.read_text(encoding="utf-8").strip().splitlines()
    assert len(lines) == 2
    for line in lines:
        rec = json.loads(line)
        assert "_record" not in rec and "_from_structlog" not in rec
        assert "timestamp" in rec and "level" in rec


def test_unknown_level_raises(tmp_path: Path) -> None:
    with pytest.raises(ValueError):
        app_logging.setup_logging("BOGUS", log_dir=tmp_path / "log")
