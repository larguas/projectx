"""Tests des en-têtes de version (P02 — versions.py).

Contrat backend : chaque requête porte ``X-Protocol-Version``,
``X-Client-Version`` et ``X-Client-Type: pc_agent``.
"""

from __future__ import annotations

import importlib.metadata
import re

import pytest

from emg_agent.protocol.versions import (
    CLIENT_TYPE,
    PROTOCOL_VERSION,
    client_version,
    headers,
)


def test_protocol_version_matches_schema_const() -> None:
    # Le schéma v1.0 fige ``protocol_version`` sur la constante "1.0".
    assert PROTOCOL_VERSION == "1.0"


def test_client_type_is_pc_agent() -> None:
    assert CLIENT_TYPE == "pc_agent"


def test_client_version_comes_from_package_metadata() -> None:
    # Le package est installé dans le venv (``uv sync``) : version réelle,
    # pas la valeur de repli dev.
    version = client_version()
    assert re.fullmatch(r"\d+\.\d+\.\d+", version), version


def test_client_version_fallback_when_not_installed(monkeypatch: pytest.MonkeyPatch) -> None:
    def _missing(name: str) -> str:
        raise importlib.metadata.PackageNotFoundError(name=name)

    monkeypatch.setattr(importlib.metadata, "version", _missing)
    assert client_version() == "0.0.0+dev"


def test_headers_follow_backend_contract() -> None:
    h = headers()
    assert set(h) == {"X-Protocol-Version", "X-Client-Version", "X-Client-Type"}
    assert h["X-Protocol-Version"] == PROTOCOL_VERSION
    assert h["X-Client-Type"] == "pc_agent"
    assert h["X-Client-Version"] == client_version()
