"""P09 — ``openapi-local.yaml`` reste aligné avec les routes réelles de l'API.

Le document est une référence committée (pas un artefact généré) : on vérifie
que l'ensemble des ``(méthode, chemin)`` déclarés correspond exactement aux
routes de l'application. Les deux WebSocket sont décrits en ``get`` dans le
document (OpenAPI 3.0 ne connaît pas ce schéma) et comparés comme WEBSOCKET.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, cast

import yaml
from fastapi.routing import APIRoute
from starlette.routing import WebSocketRoute

from emg_agent.control.api import create_app
from emg_agent.control.core import AgentCore

OPENAPI_PATH = Path(__file__).resolve().parent.parent / "openapi-local.yaml"
WS_PATHS: frozenset[str] = frozenset({"/v1/events/ws", "/v1/live"})


class _StubCore:
    """Substitut d'``AgentCore`` : seule l'énumération des routes est faite."""


def _app_routes() -> set[tuple[str, str]]:
    app = create_app(cast("AgentCore", _StubCore()))
    routes: set[tuple[str, str]] = set()
    for route in app.routes:
        if isinstance(route, APIRoute):
            for method in route.methods or ():
                routes.add((method.upper(), route.path))
        elif isinstance(route, WebSocketRoute):
            routes.add(("WEBSOCKET", route.path))
    return routes


def _spec_routes() -> set[tuple[str, str]]:
    with OPENAPI_PATH.open(encoding="utf-8") as fh:
        spec: Any = yaml.safe_load(fh)
    routes: set[tuple[str, str]] = set()
    for path, item in spec["paths"].items():
        for method in item:
            if method not in ("get", "post", "put", "patch", "delete"):
                continue
            name = "WEBSOCKET" if path in WS_PATHS else method.upper()
            routes.add((name, path))
    return routes


def test_spec_is_valid_openapi_document() -> None:
    with OPENAPI_PATH.open(encoding="utf-8") as fh:
        spec: Any = yaml.safe_load(fh)
    assert str(spec["openapi"]).startswith("3.")
    assert spec["info"]["title"]
    assert isinstance(spec["paths"], dict) and spec["paths"]


def test_app_routes_match_spec() -> None:
    app_routes = _app_routes()
    spec_routes = _spec_routes()
    missing_in_spec = sorted(app_routes - spec_routes)
    missing_in_app = sorted(spec_routes - app_routes)
    assert not missing_in_spec, f"Routes absentes d'openapi-local.yaml : {missing_in_spec}"
    assert not missing_in_app, f"Routes du schéma inexistantes dans l'app : {missing_in_app}"
