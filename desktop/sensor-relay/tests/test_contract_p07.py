"""P07 — Test de contrat : le client est validé contre ``backend/openapi.yaml``.

Équivalent allégé d'``openapi-core`` (aucune dépendance réseau) :
- les routes appelées par ``BackendClient`` existent dans l'OpenAPI ;
- le corps de requête réellement envoyé (capturé sur le transport) respecte
  le schéma de requête correspondant ;
- la sérialisation fil d'un bloc respecte ``shared/protocol/block.schema.json``.

Les réponses des endpoints d'ingestion (``/data/``, ``/ingestion/``,
``/protocol/``) ne sont pas encore dans l'OpenAPI : feature backend 07
(phase B de la P07).
"""

from __future__ import annotations

import datetime as dt
import json
from pathlib import Path
from typing import Any

import httpx
import jsonschema
import pytest
import yaml

from emg_agent.protocol.models import make_block
from emg_agent.transport.client import BackendClient, _block_to_wire
from fake_backend.app import FakeBackendState, create_app

REPO_ROOT = Path(__file__).resolve().parents[3]
OPENAPI_PATH = REPO_ROOT / "backend" / "openapi.yaml"
BLOCK_SCHEMA_PATH = REPO_ROOT / "shared" / "protocol" / "block.schema.json"


def _norm(path: str) -> tuple[str, ...]:
    """Normalise ``/api/v1/a/{x}/`` → segments avec ``P`` pour les paramètres."""
    path = path.split("?")[0]
    segments = [seg for seg in path.strip("/").split("/") if seg]
    if segments[:2] == ["api", "v1"]:
        segments = segments[2:]
    return tuple("P" if seg.startswith("{") else seg for seg in segments)


def _resolve(schema: Any, components: dict[str, Any]) -> Any:
    """Résout récursivement les ``$ref`` internes aux composants."""
    if isinstance(schema, dict):
        if "$ref" in schema:
            name = str(schema["$ref"]).rsplit("/", 1)[-1]
            return _resolve(components[name], components)
        return {key: _resolve(value, components) for key, value in schema.items()}
    if isinstance(schema, list):
        return [_resolve(item, components) for item in schema]
    return schema


@pytest.fixture(scope="module")
def openapi() -> dict[str, Any]:
    with OPENAPI_PATH.open(encoding="utf-8") as fh:
        return yaml.safe_load(fh)  # type: ignore[no-any-return]


# -- Routes du client présentes dans l'OpenAPI --------------------------------


CLIENT_ROUTES: list[tuple[str, str]] = [
    ("GET", "/protocol/"),
    ("GET", "/health/"),
    ("GET", "/users/me/"),
    ("GET", "/athletes/"),
    ("POST", "/athletes/"),
    ("GET", "/device-models/"),
    ("GET", "/devices/"),
    ("POST", "/devices/"),
    ("PATCH", "/devices/{device_id}/"),
    ("DELETE", "/devices/{device_id}/"),
    ("GET", "/setups/"),
    ("POST", "/setups/"),
    ("PATCH", "/setups/{setup_id}/"),
    ("DELETE", "/setups/{setup_id}/"),
    ("GET", "/setups/{setup_id}/channels/"),
    ("PUT", "/setups/{setup_id}/channels/"),
    ("GET", "/sessions/"),
    ("POST", "/sessions/"),
    ("GET", "/sessions/{session_id}/"),
    ("PATCH", "/sessions/{session_id}/"),
    ("POST", "/sessions/{session_id}/start/"),
    ("POST", "/sessions/{session_id}/complete/"),
    ("POST", "/sessions/{session_id}/cancel/"),
    ("GET", "/sessions/{session_id}/channels/"),
    ("PUT", "/sessions/{session_id}/channels/"),
    ("GET", "/sessions/{session_id}/devices/"),
    ("PUT", "/sessions/{session_id}/devices/"),
    ("GET", "/sessions/{session_id}/annotations/"),
    ("POST", "/sessions/{session_id}/annotations/"),
    ("PATCH", "/sessions/{session_id}/annotations/{annotation_id}/"),
    ("DELETE", "/sessions/{session_id}/annotations/{annotation_id}/"),
    ("POST", "/sessions/{session_id}/data/"),
    ("GET", "/sessions/{session_id}/ingestion/"),
]


def test_client_routes_exist_in_openapi(openapi: dict[str, Any]) -> None:
    paths = openapi["paths"]
    known = {_norm(path): {str(op).upper() for op in ops} for path, ops in paths.items()}
    missing = [
        (method, route)
        for method, route in CLIENT_ROUTES
        if _norm(route) not in known or method not in known[_norm(route)]
    ]
    # /protocol/, /data/ et /ingestion/ arrivent avec la feature backend 07 (phase B).
    expected_gaps = {
        ("GET", "/protocol/"),
        ("POST", "/sessions/{session_id}/data/"),
        ("GET", "/sessions/{session_id}/ingestion/"),
    }
    assert set(missing) == expected_gaps, f"Écarts inattendus : {missing}"


# -- Corps de requête capturé vs schéma OpenAPI -------------------------------


class _Recorder(httpx.AsyncBaseTransport):
    """Délegue au transport ASGI et capture les corps de requête JSON."""

    def __init__(self, app: object) -> None:
        self._inner = httpx.ASGITransport(app=app)  # type: ignore[arg-type]
        self.calls: list[tuple[str, str, dict[str, object] | None]] = []

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        body: dict[str, object] | None = json.loads(request.content) if request.content else None
        self.calls.append((request.method, request.url.path, body))
        return await self._inner.handle_async_request(request)


@pytest.mark.asyncio
async def test_athlete_request_body_conforms(openapi: dict[str, Any]) -> None:
    """Le corps réellement POSTé par le client respecte ``AthleteProfileRequest``."""
    app = create_app(state=FakeBackendState())
    recorder = _Recorder(app)
    client = BackendClient(
        "http://contract",
        client=httpx.AsyncClient(transport=recorder, base_url="http://contract/api/v1"),
    )
    try:
        # Le faux backend n'exige pas d'authentification sur cette route :
        # la requête part et le corps est capturé.
        await client.create_athlete({"date_of_birth": "1990-04-12", "sport": "Course"})
    finally:
        await client.aclose()

    assert len(recorder.calls) == 1
    method, path, body = recorder.calls[0]
    assert (method, _norm(path)) == ("POST", ("athletes",))
    components = openapi["components"]["schemas"]
    schema = _resolve(components["AthleteProfileRequest"], components)
    jsonschema.validate(instance=body, schema=schema)


# -- Sérialisation fil d'un bloc vs schéma partagé ----------------------------


def test_block_wire_matches_protocol_schema() -> None:
    """``_block_to_wire`` produit un JSON conforme à ``block.schema.json``."""
    block = make_block(
        session_id="s1",
        device_id="d1",
        sequence_number=0,
        acquisition_timestamp=dt.datetime(2026, 11, 12, 9, 59, tzinfo=dt.UTC),
        sample_rate=100.0,
        data_type="emg_raw",
        channels=[("c1", "uV", [1, 2, 3])],
    )
    wire = _block_to_wire(block)
    schema = json.loads(BLOCK_SCHEMA_PATH.read_text(encoding="utf-8"))
    jsonschema.validate(instance=wire, schema=schema)
