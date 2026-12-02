"""P09 — sécurité de l'API locale : jeton, Host, Origin."""

from __future__ import annotations

import os
from pathlib import Path

from emg_agent.control.security import (
    bearer_from_header,
    host_allowed,
    load_or_create_token,
    origin_allowed,
    verify_token,
)


def test_token_created_0600_and_stable(tmp_path: Path) -> None:
    path = tmp_path / "control-token"
    first = load_or_create_token(path)
    assert len(first) == 64 and all(c in "0123456789abcdef" for c in first)
    mode = os.stat(path).st_mode & 0o777
    assert mode == 0o600, oct(mode)
    # Stable : relire ne change rien.
    assert load_or_create_token(path) == first


def test_verify_token() -> None:
    assert verify_token("abc", "abc")
    assert not verify_token(None, "abc")
    assert not verify_token("", "abc")
    assert not verify_token("abc", "")
    assert not verify_token("abd", "abc")
    # Les espaces d'encadrement sont tolérés.
    assert verify_token("  abc  ", "abc")


def test_bearer_from_header() -> None:
    assert bearer_from_header("Bearer abc123") == "abc123"
    assert bearer_from_header("bearer abc123") == "abc123"
    assert bearer_from_header(None) is None
    assert bearer_from_header("") is None
    assert bearer_from_header("Basic abc") is None
    assert bearer_from_header("Bearer") is None
    assert bearer_from_header("Bearer   ") is None


def test_host_allowed() -> None:
    assert host_allowed("127.0.0.1")
    assert host_allowed("127.0.0.1:8420")
    assert host_allowed("localhost")
    assert host_allowed("LOCALHOST:9999")
    assert host_allowed("[::1]")
    assert host_allowed("[::1]:8420")
    assert not host_allowed(None)
    assert not host_allowed("")
    assert not host_allowed("evil.com")
    assert not host_allowed("10.0.0.1:8420")
    assert not host_allowed("localhost.evil.com")


def test_origin_allowed() -> None:
    # Absent (CLI) : accepté, le jeton fait le travail.
    assert origin_allowed(None)
    assert origin_allowed("http://localhost:8420")
    assert origin_allowed("http://127.0.0.1")
    # Origine du webview de la coque native (P17) — celle que plugin-http ajoute.
    assert origin_allowed("tauri://localhost")
    assert not origin_allowed("")
    assert not origin_allowed("null")  # page file://
    assert not origin_allowed("https://localhost:8420")  # l'UI embarquée est http
    assert not origin_allowed("http://evil.com")
    assert not origin_allowed("http://10.0.0.1:8420")
    assert not origin_allowed("pas une url")
