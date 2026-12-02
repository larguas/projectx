"""P07 — client typé : en-têtes, gzip, erreurs typées (httpx.MockTransport)."""

from __future__ import annotations

import datetime as dt
import email.utils
import gzip
import json
from collections.abc import Callable

import httpx
import pytest

from emg_agent.protocol.models import make_block
from emg_agent.transport.client import (
    AuthRequired,
    BackendClient,
    BackendError,
    Conflict,
    Forbidden,
    NetworkError,
    NotFound,
    ProtocolTooOld,
    RateLimited,
    ServerError,
    ValidationFailed,
)

BASE = "http://backend.test/api/v1"


Handler = Callable[[httpx.Request], httpx.Response]


def make_client(handler: Handler) -> BackendClient:
    transport = httpx.MockTransport(handler)
    return BackendClient(BASE, client=httpx.AsyncClient(base_url=BASE, transport=transport))


def _error_body(code: str, message: str = "Erreur.", details: object = None) -> dict[str, object]:
    return {"error": {"code": code, "message": message, "details": details}}


async def test_version_headers_and_request_id() -> None:
    request_ids: list[str] = []
    first: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        headers = dict(request.headers)
        if not request_ids:
            first.update(headers)
        request_ids.append(headers["x-request-id"])
        return httpx.Response(200, json={"id": "u1", "email": "a@b.c"})

    client = make_client(handler)
    await client.me()
    await client.me()
    assert first["x-protocol-version"] == "1.0"
    assert first["x-client-type"] == "pc_agent"
    assert first["x-client-version"]
    assert len(first["x-request-id"]) == 36
    assert request_ids[0] != request_ids[1]  # un identifiant par requête


async def test_protocol_info_parsed() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "current_version": "1.0",
                "min_supported": "1.0",
                "deprecated_versions": ["0.9"],
                "upgrade_url": "https://ex.test/dl",
                "limits": {
                    "max_blocks_per_request": 7,
                    "max_block_bytes": 1234,
                    "max_samples_per_block": 8,
                },
            },
        )

    client = make_client(handler)
    info = await client.protocol()
    assert info.min_supported == "1.0"
    assert info.upgrade_url == "https://ex.test/dl"
    assert info.limits.max_blocks_per_request == 7


async def test_send_blocks_gzip_and_wire_format() -> None:
    seen_headers: dict[str, str] = {}
    body: list[bytes] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen_headers.update(dict(request.headers))
        body.append(gzip.decompress(request.content))
        return httpx.Response(
            200,
            json={
                "received": [0],
                "duplicates": [],
                "rejected": [],
                "next_expected": 1,
                "server_time": "2026-11-12T10:00:00Z",
                "warnings": [],
            },
        )

    client = make_client(handler)
    block = make_block(
        session_id="s1",
        device_id="d1",
        sequence_number=0,
        acquisition_timestamp=dt.datetime(2026, 11, 12, 9, 59, tzinfo=dt.UTC),
        sample_rate=1000,
        data_type="emg_raw",
        channels=[("c1", "uV", [1, 2, 3])],
    )
    receipt = await client.send_blocks("s1", [block])
    assert seen_headers["content-encoding"] == "gzip"
    payload = json.loads(body[0])
    assert payload[0]["acquisition_timestamp"].endswith("Z")
    assert payload[0]["client_sent_at"].endswith("Z")
    assert receipt.received == [0] and receipt.next_expected == 1


@pytest.mark.parametrize(
    ("status", "body", "exc_type"),
    [
        (400, _error_body("validation_error", "Invalide.", {"a": ["b"]}), ValidationFailed),
        (401, _error_body("auth_required", "Authentifie-toi."), AuthRequired),
        (403, _error_body("forbidden", "Refusé."), Forbidden),
        (404, _error_body("not_found", "Introuvable."), NotFound),
        (409, _error_body("conflict", "Conflit."), Conflict),
        (500, _error_body("server_error", "Boom."), ServerError),
        (503, {"detail": "indisponible"}, ServerError),
    ],
)
async def test_error_mapping(
    status: int, body: dict[str, object], exc_type: type[BackendError]
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json=body)

    client = make_client(handler)
    with pytest.raises(exc_type) as excinfo:
        await client.me()
    assert excinfo.value.status_code == status


async def test_validation_failed_details() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            400, json=_error_body("validation_error", "Invalide.", {"athlete": ["requis"]})
        )

    client = make_client(handler)
    with pytest.raises(ValidationFailed) as excinfo:
        await client.me()
    assert excinfo.value.details == {"athlete": ["requis"]}


async def test_426_protocol_too_old_body() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            426,
            json={
                "min_version": "1.0",
                "current_version": "2.0",
                "upgrade_url": "https://ex.test/dl",
            },
        )

    client = make_client(handler)
    with pytest.raises(ProtocolTooOld) as excinfo:
        await client.me()
    assert excinfo.value.min_version == "1.0"
    assert excinfo.value.upgrade_url == "https://ex.test/dl"


async def test_429_retry_after_seconds() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, headers={"Retry-After": "3"}, json=_error_body("rate_limited"))

    client = make_client(handler)
    with pytest.raises(RateLimited) as excinfo:
        await client.me()
    assert excinfo.value.retry_after == 3.0


async def test_429_retry_after_http_date() -> None:
    when = dt.datetime.now(dt.UTC) + dt.timedelta(seconds=5)
    raw = email.utils.format_datetime(when)

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(429, headers={"Retry-After": raw}, json=_error_body("rate_limited"))

    client = make_client(handler)
    with pytest.raises(RateLimited) as excinfo:
        await client.me()
    assert 3.0 <= (excinfo.value.retry_after or 0) <= 6.0


async def test_network_error_wrapped() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("coupure")

    client = make_client(handler)
    with pytest.raises(NetworkError):
        await client.me()


async def test_protocol_incompatible_schema_raises_backend_error() -> None:
    """Schéma hors contrat de /protocol/ (ex. backend ancien) → BackendError
    (code incompatible_backend), jamais une ValidationError brute."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"current_version": "1.0", "server_time": "2026-12-01T21:54:33.363Z"},
        )

    client = make_client(handler)
    with pytest.raises(BackendError) as excinfo:
        await client.protocol()
    assert excinfo.value.code == "incompatible_backend"


async def test_incompatible_schema_on_health_raises_backend_error() -> None:
    """Même contrat sur /health/ : schéma inattendu → BackendError, pas de
    ValidationError qui ferait planter la boucle de sonde."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"unexpected": True})

    client = make_client(handler)
    with pytest.raises(BackendError) as excinfo:
        await client.health()
    assert excinfo.value.code == "incompatible_backend"


async def test_non_json_response_raises_backend_error() -> None:
    """Réponse non-JSON (proxy/erreurs) → BackendError, pas de JSONDecodeError."""

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text="<html>not json</html>")

    client = make_client(handler)
    with pytest.raises(BackendError) as excinfo:
        await client.me()
    assert excinfo.value.code == "incompatible_backend"
