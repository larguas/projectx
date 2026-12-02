"""P12 — API locale : réglages, kinds de marqueurs, amorçage + service de l'UI.

Même dispositif que P09 : cœur branché sur le faux backend in-process, API
testée par httpx ASGITransport (pas de lifespan). Le service statique est
testé avec un dossier d'assets factice injecté dans ``emg_agent.control.api``.

P17 — l'UI embarquée est dev-only (``EMGAGENT_DEV_MODE=1``) : le daemon de
production (coque Tauri) ne sert jamais ``/ui/``.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from starlette.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from emg_agent.adapters.synthetic import SyntheticAdapter
from emg_agent.authentication.token_store import TokenStore
from emg_agent.config import load_config
from emg_agent.control import api as api_module
from emg_agent.control.api import create_app
from emg_agent.control.core import AgentCore
from emg_agent.paths import config_file_path
from emg_agent.sessions.orchestrator import MARKER_KINDS
from fake_backend.app import FakeBackendState
from fake_backend.app import create_app as create_fake


@pytest.fixture(autouse=True)
def dev_mode(monkeypatch: pytest.MonkeyPatch) -> object:
    """La UI embarquée n'est servie qu'en mode développement (P17)."""
    monkeypatch.setenv("EMGAGENT_DEV_MODE", "1")
    return None


TOKEN = "test-control-token"
BASE = "http://fake-backend"


@pytest.fixture()
def fake_app(fake_state: FakeBackendState) -> FastAPI:
    """Une seule instance du faux backend (catalogue partagé, cf. P09)."""
    return create_fake(state=fake_state)


@pytest.fixture()
async def core(fake_app: FastAPI) -> AsyncIterator[AgentCore]:
    settings = load_config(api_base_url=BASE)
    agent = AgentCore(
        settings,
        adapters=(SyntheticAdapter(num_frames=None),),
        http_transport=httpx.ASGITransport(app=fake_app),
        token_store=TokenStore(BASE, insecure_file_store=True),
    )
    await agent.start()
    try:
        yield agent
    finally:
        await agent.shutdown()


@pytest.fixture()
async def api(core: AgentCore) -> AsyncIterator[httpx.AsyncClient]:
    app = create_app(core, token=TOKEN)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://127.0.0.1",
        headers={"Authorization": f"Bearer {TOKEN}"},
        timeout=15.0,
    ) as client:
        yield client


@pytest.fixture()
async def raw_api(core: AgentCore) -> AsyncIterator[httpx.AsyncClient]:
    """Client sans jeton Bearer (amorçage de l'UI embarquée)."""
    app = create_app(core, token=TOKEN)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://127.0.0.1", timeout=15.0
    ) as client:
        yield client


@pytest.fixture()
def assets(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """UI « buildée » factice injectée dans le module de l'API."""
    base = tmp_path / "ui-build"
    (base / "assets").mkdir(parents=True)
    (base / "index.html").write_text("<html>ui-p12</html>", encoding="utf-8")
    (base / "assets" / "app.js").write_text("console.log(1)", encoding="utf-8")
    monkeypatch.setattr(api_module, "static_dir", lambda: base)
    return base


# -- réglages -----------------------------------------------------------------


async def test_settings_get(api: httpx.AsyncClient) -> None:
    body = (await api.get("/v1/settings")).json()
    assert body["api_base_url"] == BASE
    assert body["block_duration_ms"] > 0
    assert body["spool_max_mb"] > 0
    assert "autostart_enabled" in body


async def test_settings_put_partial_and_persist(api: httpx.AsyncClient) -> None:
    resp = await api.put("/v1/settings", json={"block_duration_ms": 400, "spool_max_mb": 512})
    assert resp.status_code == 200
    body = resp.json()
    assert body["settings"]["block_duration_ms"] == 400
    assert body["settings"]["spool_max_mb"] == 512
    assert body["restart_required_for"] == []
    toml = config_file_path().read_text(encoding="utf-8")
    assert "block_duration_ms = 400" in toml
    assert "spool_max_mb = 512" in toml


async def test_settings_put_url_change_requires_restart(api: httpx.AsyncClient) -> None:
    resp = await api.put("/v1/settings", json={"api_base_url": "http://autre-backend"})
    assert resp.status_code == 200
    assert resp.json()["restart_required_for"] == ["api_base_url"]


async def test_settings_put_invalid_rejected(api: httpx.AsyncClient) -> None:
    assert (await api.put("/v1/settings", json={"block_duration_ms": 0})).status_code == 422


# -- kinds de marqueurs ---------------------------------------------------------


async def test_markers_kinds(api: httpx.AsyncClient) -> None:
    body = (await api.get("/v1/markers/kinds")).json()
    assert body["kinds"] == list(MARKER_KINDS)


# -- UI embarquée ---------------------------------------------------------------


async def test_ui_config_bootstraps_token(raw_api: httpx.AsyncClient) -> None:
    resp = await raw_api.get("/ui/config")
    assert resp.status_code == 200
    assert resp.json() == {"token": TOKEN}


async def test_v1_still_requires_token(raw_api: httpx.AsyncClient) -> None:
    assert (await raw_api.get("/v1/status")).status_code == 401


async def test_ui_root_redirects(raw_api: httpx.AsyncClient, assets: Path) -> None:
    resp = await raw_api.get("/ui")
    assert resp.status_code == 307
    assert resp.headers["location"] == "/ui/"


async def test_ui_not_built_404(api: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(api_module, "static_dir", lambda: None)
    resp = await api.get("/ui/")
    assert resp.status_code == 404
    assert "build-ui" in resp.json()["detail"]


async def test_ui_serves_index_and_assets(raw_api: httpx.AsyncClient, assets: Path) -> None:
    resp = await raw_api.get("/ui/")
    assert resp.status_code == 200
    assert "ui-p12" in resp.text
    assert resp.headers["content-type"].startswith("text/html")
    resp = await raw_api.get("/ui/assets/app.js")
    assert resp.status_code == 200
    assert "javascript" in resp.headers["content-type"]


async def test_ui_spa_fallback_and_missing_file(raw_api: httpx.AsyncClient, assets: Path) -> None:
    resp = await raw_api.get("/ui/sessions/42")
    assert resp.status_code == 200
    assert "ui-p12" in resp.text
    assert (await raw_api.get("/ui/assets/nope.js")).status_code == 404


# -- WebSocket : jeton en query (navigateur) ----------------------------------


def _expect_ws_close(client: TestClient, url: str) -> int:
    with (
        pytest.raises(WebSocketDisconnect) as excinfo,
        client.websocket_connect(url, headers={"host": "127.0.0.1"}) as ws,
    ):
        ws.receive_text()
    return excinfo.value.code or 1005


def test_ws_token_query_param(fake_app: FastAPI) -> None:
    """WS navigateur (pas d'en-têtes possibles) : le jeton passe en query.

    Cœur non démarré (comme P09) : le TestClient tourne sur son propre loop.
    """
    settings = load_config(api_base_url=BASE)
    core = AgentCore(
        settings,
        adapters=(SyntheticAdapter(num_frames=None),),
        http_transport=httpx.ASGITransport(app=fake_app),
        token_store=TokenStore(BASE, insecure_file_store=True),
    )
    app = create_app(core, token=TOKEN)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        # Sans jeton → refusé (4401).
        assert _expect_ws_close(client, "/v1/live") == 4401
        # Jeton en query : accepté, puis 4404 car aucune séance active.
        assert _expect_ws_close(client, f"/v1/live?token={TOKEN}") == 4404
        # Jeton invalide en query → toujours refusé.
        assert _expect_ws_close(client, "/v1/live?token=autre") == 4401
        # Flux d'événements : connexion acceptée avec le jeton en query.
        with client.websocket_connect(
            f"/v1/events/ws?token={TOKEN}", headers={"host": "127.0.0.1"}
        ) as ws:
            ws.close()


async def test_ui_disabled_in_production(
    raw_api: httpx.AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """P17 — hors mode développement (coque Tauri), /ui/ n'existe plus."""
    monkeypatch.delenv("EMGAGENT_DEV_MODE", raising=False)
    resp = await raw_api.get("/ui/")
    assert resp.status_code == 404
    assert "développement" in resp.json()["detail"]
