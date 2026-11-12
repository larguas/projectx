"""P07 — vérification de version au démarrage (blocage 426, avertissements)."""

from __future__ import annotations

import httpx
import pytest

from emg_agent.protocol.versions import PROTOCOL_VERSION
from emg_agent.transport.client import BackendClient, ProtocolInfo, ProtocolTooOld
from emg_agent.transport.protocol_check import (
    check_protocol,
    evaluate_protocol,
    version_key,
)

BASE = "http://backend.test/api/v1"


def _model(payload: dict[str, object]) -> ProtocolInfo:
    return ProtocolInfo.model_validate(payload)


def _info(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "current_version": "1.0",
        "min_supported": "1.0",
        "deprecated_versions": [],
        "upgrade_url": None,
    }
    payload.update(overrides)
    return payload


def _client(payload: dict[str, object], headers: dict[str, str] | None = None) -> BackendClient:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload, headers=headers or {})

    transport = httpx.MockTransport(handler)
    return BackendClient(BASE, client=httpx.AsyncClient(base_url=BASE, transport=transport))


def test_version_key() -> None:
    assert version_key("1.0") == (1, 0)
    assert version_key("1.10") == (1, 10)
    assert version_key("2.0-beta") == (2, 0)
    assert version_key("") == (0,)


def test_below_minimum_blocks_with_upgrade_url() -> None:
    payload = _info(min_supported="2.0", upgrade_url="https://ex.test/dl")
    with pytest.raises(ProtocolTooOld) as excinfo:
        evaluate_protocol(_model(payload), {})
    assert excinfo.value.min_version == "2.0"
    assert excinfo.value.upgrade_url == "https://ex.test/dl"
    assert PROTOCOL_VERSION in str(excinfo.value)


def test_deprecated_version_warns() -> None:
    payload = _info(deprecated_versions=[PROTOCOL_VERSION])
    result = evaluate_protocol(_model(payload), {})
    assert result.deprecated is True
    assert len(result.warnings) == 1 and "dépréciée" in result.warnings[0]


def test_deprecation_and_sunset_headers_warn() -> None:
    result = evaluate_protocol(
        _model(_info()), {"deprecation": "true", "sunset": "Sat, 01 Jan 2027 00:00:00 GMT"}
    )
    assert result.deprecated is False
    assert any("Deprecation" in w for w in result.warnings)
    assert any("Sunset" in w for w in result.warnings)


def test_ok_no_warnings() -> None:
    result = evaluate_protocol(_model(_info()), {})
    assert not result.deprecated and not result.warnings


async def test_check_protocol_uses_client() -> None:
    client = _client(_info())
    result = await check_protocol(client)
    assert result.info.min_supported == "1.0"
    assert not result.warnings


async def test_check_protocol_426_from_server_raises() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(426, json={"min_version": "2.0", "current_version": PROTOCOL_VERSION})

    transport = httpx.MockTransport(handler)
    client = BackendClient(BASE, client=httpx.AsyncClient(base_url=BASE, transport=transport))
    with pytest.raises(ProtocolTooOld):
        await check_protocol(client)
