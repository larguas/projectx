"""P08 — préparation : scope, suggested-setup, access-grants, serial_number (faux backend)."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable

import httpx
import pytest
from fastapi import FastAPI

from emg_agent.authentication.session import AuthSession, SessionAuth
from emg_agent.authentication.token_store import TokenStore
from emg_agent.authentication.types import TokenPair
from emg_agent.sessions.preparation import (
    link_device_by_serial,
    resolve_setup,
    verify_write_scope,
)
from emg_agent.transport.client import BackendClient
from fake_backend.app import FakeBackendState, create_app
from fake_backend.clock import FakeClock

BASE = "http://fake-backend"

Bundle = tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI, FakeBackendState]


@pytest.fixture()
async def fake_bundle(
    fake_state: FakeBackendState,
) -> AsyncIterator[Bundle]:
    app = create_app(state=fake_state)
    async with (
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as browser,
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as tokens,
    ):
        yield browser, tokens, app, fake_state


@pytest.fixture()
def token_store() -> TokenStore:
    return TokenStore(BASE, insecure_file_store=True)


async def _login(
    fake_bundle: Bundle,
    store: TokenStore,
    now: Callable[[], float],
) -> BackendClient:
    browser, tokens_client, app, state = fake_bundle
    response = await browser.post(
        f"{BASE}/api/v1/auth/device/code/", json={"client_type": "pc_agent"}
    )
    assert response.status_code == 201
    body = response.json()
    state.approve(body["user_code"], approve=True)
    response = await browser.post(
        f"{BASE}/api/v1/auth/device/token/", json={"device_code": body["device_code"]}
    )
    assert response.status_code == 200
    payload = response.json()
    pair = TokenPair(access=payload["access"], refresh=payload["refresh"])
    session = AuthSession(tokens_client, BASE, store, now=now)
    await session.login(pair)
    auth = SessionAuth(session)
    return BackendClient(
        BASE,
        auth=auth,
        client=httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=f"{BASE}/api/v1", auth=auth
        ),
    )


@pytest.fixture()
async def api(
    fake_bundle: Bundle, token_store: TokenStore, fake_clock: FakeClock
) -> AsyncIterator[BackendClient]:
    client = await _login(fake_bundle, token_store, fake_clock.now)
    try:
        yield client
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_suggested_setup_none_without_session(api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    result = await api.suggested_setup(athlete.id)
    assert result.setup is None


@pytest.mark.asyncio
async def test_suggested_setup_returns_last_session_setup(api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    setup_a = await api.create_setup({"name": "A", "channels": []})
    setup_b = await api.create_setup({"name": "B", "channels": []})
    first = await api.create_session(
        {"session_type": "training", "athlete": athlete.id, "setup": setup_a.id}
    )
    assert first.setup == setup_a.id
    await api.start_session(first.id)
    await api.complete_session(first.id)

    second = await api.create_session(
        {"session_type": "training", "athlete": athlete.id, "setup": setup_b.id}
    )
    await api.start_session(second.id)

    result = await api.suggested_setup(athlete.id)
    assert result.setup is not None
    assert result.setup.id == setup_b.id
    assert result.setup.name == "B"
    assert result.setup.version == 1


@pytest.mark.asyncio
async def test_suggested_setup_unknown_athlete_404(api: BackendClient) -> None:
    from emg_agent.transport.client import NotFound

    with pytest.raises(NotFound):
        await api.suggested_setup("ath-inconnu")


@pytest.mark.asyncio
async def test_access_grants_requires_auth(fake_bundle: Bundle) -> None:
    browser, _, _, _ = fake_bundle
    response = await browser.get(f"{BASE}/api/v1/access-grants/")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_access_grants_status_filter(
    api: BackendClient, fake_state: FakeBackendState
) -> None:
    state = fake_state
    athlete = await api.create_athlete({"first_name": "Ana"})
    coach_id = "coach-1"
    state.add_grant(
        athlete_id=athlete.id,
        granted_by_id="u1",
        grantee_type="coach",
        grantee_coach_id=coach_id,
        scopes=["sessions:read", "sessions:write"],
    )
    state.add_grant(
        athlete_id=athlete.id,
        granted_by_id="u1",
        grantee_type="coach",
        grantee_coach_id=coach_id,
        scopes=["sessions:read"],
        status="revoked",
    )

    active = await api.list_access_grants(status="active")
    assert active.count == 1
    assert "sessions:write" in active.results[0].scopes
    assert active.results[0].athlete_id == athlete.id

    all_grants = await api.list_access_grants()
    assert all_grants.count == 2


@pytest.mark.asyncio
async def test_device_serial_number_roundtrip(api: BackendClient) -> None:
    device = await api.create_device(
        {"name": "FlexEMG", "device_model": "dm-flexemg-8", "serial_number": "SN-42"}
    )
    assert device.serial_number == "SN-42"
    listed = await api.list_devices()
    assert listed.results[0].serial_number == "SN-42"


# --- P08 : scope, placement, rattachement capteurs --------------------------


@pytest.mark.asyncio
async def test_scope_owner(api: BackendClient) -> None:
    athlete = await api.create_athlete({"first_name": "Ana", "email": "user@example.com"})
    verdict = await verify_write_scope(api, athlete)
    assert verdict.ok is True
    assert verdict.reason == "owner"


@pytest.mark.asyncio
async def test_scope_grant_with_write(api: BackendClient, fake_state: FakeBackendState) -> None:
    me = await api.me()
    athlete = await api.create_athlete({"first_name": "Ben"})
    fake_state.add_grant(
        athlete_id=athlete.id,
        granted_by_id="owner-1",
        grantee_type="coach",
        grantee_coach_id=me.id,
        scopes=["sessions:read", "sessions:write"],
    )
    verdict = await verify_write_scope(api, athlete)
    assert verdict.ok is True
    assert verdict.reason == "grant_active"


@pytest.mark.asyncio
async def test_scope_read_only_denied(api: BackendClient, fake_state: FakeBackendState) -> None:
    me = await api.me()
    athlete = await api.create_athlete({"first_name": "Ben"})
    fake_state.add_grant(
        athlete_id=athlete.id,
        granted_by_id="owner-1",
        grantee_type="coach",
        grantee_coach_id=me.id,
        scopes=["sessions:read"],
    )
    verdict = await verify_write_scope(api, athlete)
    assert verdict.ok is False
    assert verdict.reason == "no_write_scope"
    assert "demande l'autorisation au sportif" in verdict.message


@pytest.mark.asyncio
async def test_scope_revoked_grant_denied(api: BackendClient, fake_state: FakeBackendState) -> None:
    me = await api.me()
    athlete = await api.create_athlete({"first_name": "Ben"})
    fake_state.add_grant(
        athlete_id=athlete.id,
        granted_by_id="owner-1",
        grantee_type="coach",
        grantee_coach_id=me.id,
        scopes=["sessions:write"],
        status="revoked",
    )
    verdict = await verify_write_scope(api, athlete)
    assert verdict.ok is False


@pytest.mark.asyncio
async def test_resolve_setup_proposes_last_session(
    api: BackendClient, fake_state: FakeBackendState
) -> None:
    athlete = await api.create_athlete({"first_name": "Ana"})
    assert await resolve_setup(api, athlete.id) is None

    setup = await api.create_setup({"name": "Pec", "channels": []})
    session = await api.create_session(
        {"session_type": "training", "athlete": athlete.id, "setup": setup.id}
    )
    await api.start_session(session.id)

    reference = await resolve_setup(api, athlete.id)
    assert reference is not None
    assert reference.id == setup.id


@pytest.mark.asyncio
async def test_link_device_creates_then_reuses(api: BackendClient) -> None:
    kwargs = dict(name="FlexEMG", device_model_id="dm-flexemg-8", serial_number="SN-42")
    first = await link_device_by_serial(api, **kwargs)
    assert first.created is True
    assert first.device.serial_number == "SN-42"

    second = await link_device_by_serial(api, **kwargs)
    assert second.created is False
    assert second.device.id == first.device.id
