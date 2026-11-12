"""P08 — préparation : scope, suggested-setup, access-grants, serial_number (faux backend)."""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI

from emg_agent.adapters.types import ChannelSpec, SampleFrame
from emg_agent.authentication.session import AuthSession, SessionAuth
from emg_agent.authentication.token_store import TokenStore
from emg_agent.authentication.types import TokenPair
from emg_agent.collector.events import ChannelQuality, QualityReport
from emg_agent.protocol.models import DataType
from emg_agent.sessions.preparation import (
    PreparationError,
    assess_quality,
    link_device_by_serial,
    map_channels,
    probe_quality,
    resolve_setup,
    run_preflight,
    verify_write_scope,
)
from emg_agent.transport.client import BackendClient, SetupChannel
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
    kwargs = {
        "name": "FlexEMG",
        "device_model_id": "dm-flexemg-8",
        "serial_number": "SN-42",
    }
    first = await link_device_by_serial(api, **kwargs)
    assert first.created is True
    assert first.device.serial_number == "SN-42"

    second = await link_device_by_serial(api, **kwargs)
    assert second.created is False
    assert second.device.id == first.device.id


# --- P08 : mappage canaux et contrôle préalable ------------------------------


def _setup_channels(*ids: int) -> list[SetupChannel]:
    return [SetupChannel(channel_id=i, muscle=f"m{i}") for i in ids]


def _sensor_channels(*ids: str) -> list[ChannelSpec]:
    return [
        ChannelSpec(id=cid, data_type=DataType.EMG_RAW, units="uV", sample_rate=500.0)
        for cid in ids
    ]


def test_map_channels_ok() -> None:
    mapping = map_channels(
        _setup_channels(0, 1), _sensor_channels("ch0", "ch1"), {0: "ch0", 1: "ch1"}
    )
    assert mapping.pairs == ((0, "ch0"), (1, "ch1"))


@pytest.mark.parametrize(
    ("setup_ids", "sensor_ids", "assignment", "needle"),
    [
        ([0, 1], ["ch0", "ch1"], {0: "ch0"}, "non mappé"),
        ([0, 1], ["ch0", "ch1"], {0: "ch0", 1: "ch0"}, "partagé"),
        ([0], ["ch0"], {0: "nope"}, "canal capteur inconnu : nope"),
        ([0], ["ch0"], {0: "ch0", 7: "ch0"}, "canal de setup inconnu : 7"),
    ],
)
def test_map_channels_rejected(
    setup_ids: list[int], sensor_ids: list[str], assignment: dict[int, str], needle: str
) -> None:
    with pytest.raises(PreparationError, match=needle):
        map_channels(_setup_channels(*setup_ids), _sensor_channels(*sensor_ids), assignment)


def _report(*, flat: bool = False, dropped: int = 0) -> QualityReport:
    report = QualityReport()
    report.inc_frames(200)
    if dropped:
        report.add_dropped("gap", dropped)
    report.set_channel("ch0", ChannelQuality(flat=flat))
    return report


def test_assess_quality_ok() -> None:
    check = assess_quality(_report())
    assert check.ok is True


def test_assess_quality_flat_rejected() -> None:
    check = assess_quality(_report(flat=True))
    assert check.ok is False
    assert "plat" in check.detail


def test_assess_quality_lossy_rejected() -> None:
    check = assess_quality(_report(dropped=30))  # 30/230 ≈ 13 % > 5 %
    assert check.ok is False
    assert "Pertes" in check.detail


def test_assess_quality_no_samples_rejected() -> None:
    check = assess_quality(QualityReport())
    assert check.ok is False
    assert "Aucun échantillon" in check.detail


@pytest.mark.asyncio
async def test_probe_quality_collects_samples() -> None:
    async def stream() -> AsyncIterator[SampleFrame]:
        for i in range(20):
            yield SampleFrame(
                values={"ch0": (float(i % 7) + 1.0,)},
                host_monotonic_ns=i * 1_000_000,
                device_counter=i,
            )

    report = await probe_quality(stream(), duration_s=60.0)
    assert report.samples_received == 20


@pytest.mark.asyncio
async def test_run_preflight_all_ok(api: BackendClient, tmp_path: Path) -> None:
    checks = await run_preflight(
        client=api,
        clock_skew_ms=12.0,
        sensor_connected=True,
        quality_report=_report(),
        data_dir=tmp_path,
        spool_max_mb=1,
    )
    by_name = {c.name: c for c in checks}
    assert set(by_name) == {"network", "token", "protocol", "clock", "sensor", "quality", "disk"}
    assert all(c.ok for c in checks), [(c.name, c.detail) for c in checks]


@pytest.mark.asyncio
async def test_run_preflight_failures_reported(api: BackendClient, tmp_path: Path) -> None:
    checks = await run_preflight(
        client=api,
        clock_skew_ms=9000.0,
        sensor_connected=False,
        quality_report=_report(flat=True),
        data_dir=tmp_path,
        spool_max_mb=1,
    )
    by_name = {c.name: c for c in checks}
    assert by_name["network"].ok is True
    assert by_name["token"].ok is True
    assert by_name["clock"].ok is False
    assert by_name["sensor"].ok is False
    assert by_name["quality"].ok is False


@pytest.mark.asyncio
async def test_run_preflight_network_down(tmp_path: Path) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    client = BackendClient(
        BASE,
        client=httpx.AsyncClient(base_url=f"{BASE}/api/v1", transport=httpx.MockTransport(handler)),
    )
    try:
        checks = await run_preflight(
            client=client,
            clock_skew_ms=None,
            sensor_connected=True,
            quality_report=_report(),
            data_dir=tmp_path,
            spool_max_mb=1,
        )
    finally:
        await client.aclose()

    by_name = {c.name: c for c in checks}
    assert by_name["network"].ok is False
    assert by_name["token"].ok is False and "Non vérifié" in by_name["token"].detail
    assert by_name["protocol"].ok is False and "Non vérifié" in by_name["protocol"].detail
    assert by_name["clock"].ok is True  # inconnu mais non bloquant


@pytest.mark.asyncio
async def test_run_preflight_disk_low(api: BackendClient, tmp_path: Path) -> None:
    checks = await run_preflight(
        client=api,
        clock_skew_ms=None,
        sensor_connected=True,
        quality_report=_report(),
        data_dir=tmp_path,
        spool_max_mb=10**9,  # 1 To : jamais disponible
    )
    by_name = {c.name: c for c in checks}
    assert by_name["disk"].ok is False
