"""P06 — flux « device code » contre le faux backend (horloge pilotable)."""

from __future__ import annotations

import asyncio
import re
import time
from collections.abc import Callable

import httpx
import pytest

from emg_agent.authentication.device_flow import (
    ACCESS_DENIED,
    AccessDeniedError,
    CodeExpiredError,
    DeviceCodeInfo,
    DeviceFlowCancelled,
    InvalidGrantError,
    await_authorization,
    request_device_code,
    run_device_flow,
)
from emg_agent.authentication.types import TokenPair
from fake_backend.app import FakeAuthorization, FakeBackendState, decode_jwt
from fake_backend.clock import FakeClock

BASE = "http://fake-backend"
_USER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
USER_CODE_RE = re.compile(rf"^[{_USER_CODE_ALPHABET}]{{4}}-[{_USER_CODE_ALPHABET}]{{4}}$")


class GatedSleep:
    """Sommeil injectable : avance l'horloge simulée puis attend un feu vert du test.

    Le flux reste suspendu dans le « sommeil » tant que le test n'appelle pas
    :meth:`release` — chaque polling est donc déterministe et instantané.
    """

    def __init__(self, clock: FakeClock) -> None:
        self._clock = clock
        self._gate = asyncio.Event()
        self.durations: list[float] = []

    async def __call__(self, seconds: float) -> None:
        self.durations.append(seconds)
        self._clock.advance(seconds)
        await self._gate.wait()
        self._gate.clear()

    def release(self) -> None:
        """Réveille le flux (fin du sommeil en cours)."""
        self._gate.set()


async def wait_until(predicate: Callable[[], bool], timeout: float = 5.0) -> None:
    """Cède la boucle d'événements jusqu'à ce que ``predicate`` soit vrai."""
    deadline = time.monotonic() + timeout
    while not predicate():
        if time.monotonic() >= deadline:
            raise AssertionError("condition non atteinte à temps")
        await asyncio.sleep(0)


def _auth(state: FakeBackendState) -> FakeAuthorization:
    """L'unique autorisation du faux backend (les tests n'en créent qu'une)."""
    return next(iter(state.authorizations.values()))


def _polled(state: FakeBackendState) -> bool:
    """Vrai dès que l'autorisation existe ET a été pollée au moins une fois.

    Gère le cas où l'autorisation n'existe pas encore : dans les tests du flux
    complet, le task de test ne la crée qu'en cours d'exécution (après un
    ``await``), donc le premier passage du prédicat peut trouver un dictionnaire
    vide. ``any`` sur un itérable vide renvoie False — pas de ``StopIteration``.
    """
    return any(a.last_polled_at is not None for a in state.authorizations.values())


async def _approve(fake_backend: httpx.AsyncClient, user_code: str, approve: bool) -> None:
    response = await fake_backend.post(
        "/api/v1/auth/device/approve/", json={"user_code": user_code, "approve": approve}
    )
    assert response.status_code == 200


@pytest.mark.asyncio
async def test_request_device_code_returns_display_fields(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState
) -> None:
    info = await request_device_code(fake_backend, BASE)

    assert USER_CODE_RE.fullmatch(info.user_code)
    assert info.verification_uri == (
        f"http://localhost:5173/auth/device?user_code={info.user_code}"
    )
    assert info.interval == 5
    assert info.expires_in == 300
    assert info.device_code
    assert _auth(fake_state).status == "pending"


@pytest.mark.asyncio
async def test_full_flow_grants_tokens(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    sleeper = GatedSleep(fake_clock)
    info = await request_device_code(fake_backend, BASE)
    task = asyncio.create_task(
        await_authorization(fake_backend, BASE, info, sleep=sleeper, now=fake_clock.now)
    )

    await wait_until(lambda: _polled(fake_state))
    await _approve(fake_backend, info.user_code, approve=True)
    sleeper.release()

    pair = await asyncio.wait_for(task, 5.0)
    assert isinstance(pair, TokenPair)
    assert pair.access and pair.refresh

    # Les jetons portent les claims de révocabilité (client_type + device_auth_id).
    access = decode_jwt(pair.access, fake_state.config.secret, fake_clock.now())
    assert access is not None
    assert access["token_type"] == "access"
    assert access["email"] == "user@example.com"
    assert access["client_type"] == "pc_agent"
    assert access["device_auth_id"] == _auth(fake_state).id
    assert _auth(fake_state).status == "consumed"


@pytest.mark.asyncio
async def test_slow_down_increases_interval(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    sleeper = GatedSleep(fake_clock)
    info = await request_device_code(fake_backend, BASE)
    task = asyncio.create_task(
        await_authorization(fake_backend, BASE, info, sleep=sleeper, now=fake_clock.now)
    )

    # Premier polling (pending) ; le serveur exige désormais 10 s entre deux polls.
    await wait_until(lambda: _polled(fake_state))
    response = await fake_backend.post("/admin/config/", json={"poll_interval_seconds": 10})
    assert response.status_code == 200
    sleeper.release()

    # Polling trop rapide → slow_down ; le client passe de 5 s à 10 s.
    await wait_until(lambda: len(sleeper.durations) == 2)
    assert sleeper.durations == [5.0, 10.0]
    sleeper.release()

    # Avec l'intervalle augmenté, le polling suivant est accepté (pending).
    await wait_until(lambda: len(sleeper.durations) == 3)
    assert sleeper.durations[2] == 10.0
    await _approve(fake_backend, info.user_code, approve=True)
    sleeper.release()

    pair = await asyncio.wait_for(task, 5.0)
    assert isinstance(pair, TokenPair)
    assert sleeper.durations == [5.0, 10.0, 10.0]


@pytest.mark.asyncio
async def test_denied_raises_access_denied(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    sleeper = GatedSleep(fake_clock)
    info = await request_device_code(fake_backend, BASE)
    task = asyncio.create_task(
        await_authorization(fake_backend, BASE, info, sleep=sleeper, now=fake_clock.now)
    )

    await wait_until(lambda: _polled(fake_state))
    await _approve(fake_backend, info.user_code, approve=False)
    sleeper.release()

    with pytest.raises(AccessDeniedError) as excinfo:
        await asyncio.wait_for(task, 5.0)
    assert excinfo.value.code == ACCESS_DENIED


@pytest.mark.asyncio
async def test_expired_code_server_side(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    response = await fake_backend.post("/admin/config/", json={"max_poll_attempts": 2})
    assert response.status_code == 200
    sleeper = GatedSleep(fake_clock)
    info = await request_device_code(fake_backend, BASE)
    task = asyncio.create_task(
        await_authorization(fake_backend, BASE, info, sleep=sleeper, now=fake_clock.now)
    )

    # Deux tentatives comptées, puis le backend clôture l'autorisation.
    await wait_until(lambda: len(sleeper.durations) == 1)
    sleeper.release()
    await wait_until(lambda: len(sleeper.durations) == 2)
    sleeper.release()

    with pytest.raises(CodeExpiredError) as excinfo:
        await asyncio.wait_for(task, 5.0)
    assert excinfo.value.code == "expired_token"
    assert _auth(fake_state).status == "expired"


@pytest.mark.asyncio
async def test_client_max_delay(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    # TTL de code de 1 s : après un seul sommeil de 5 s, le délai maximal côté
    # client est dépassé — le flux s'arrête sans attendre le backend.
    response = await fake_backend.post("/admin/config/", json={"code_ttl_seconds": 1})
    assert response.status_code == 200
    sleeper = GatedSleep(fake_clock)
    info = await request_device_code(fake_backend, BASE)
    task = asyncio.create_task(
        await_authorization(fake_backend, BASE, info, sleep=sleeper, now=fake_clock.now)
    )

    await wait_until(lambda: _polled(fake_state))
    sleeper.release()

    with pytest.raises(CodeExpiredError) as excinfo:
        await asyncio.wait_for(task, 5.0)
    assert excinfo.value.code == "expired_token"
    assert sleeper.durations == [5.0]


@pytest.mark.asyncio
async def test_invalid_grant(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    info = DeviceCodeInfo(
        device_code="inexistant",
        user_code="AAAA-BBBB",
        verification_uri="http://localhost:5173/auth/device",
        expires_in=300,
        interval=5,
    )
    with pytest.raises(InvalidGrantError) as excinfo:
        await await_authorization(fake_backend, BASE, info, now=fake_clock.now)
    assert excinfo.value.code == "invalid_grant"


@pytest.mark.asyncio
async def test_cancellation(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    cancel = asyncio.Event()
    sleeper = GatedSleep(fake_clock)
    info = await request_device_code(fake_backend, BASE)
    task = asyncio.create_task(
        await_authorization(
            fake_backend, BASE, info, cancel_event=cancel, sleep=sleeper, now=fake_clock.now
        )
    )

    await wait_until(lambda: _polled(fake_state))
    cancel.set()
    sleeper.release()

    with pytest.raises(DeviceFlowCancelled):
        await asyncio.wait_for(task, 5.0)


@pytest.mark.asyncio
async def test_run_device_flow_opens_url_and_reports_code(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    sleeper = GatedSleep(fake_clock)
    opened: list[str] = []
    codes: list[DeviceCodeInfo] = []
    task = asyncio.create_task(
        run_device_flow(
            fake_backend,
            BASE,
            open_url=opened.append,
            on_code=codes.append,
            sleep=sleeper,
            now=fake_clock.now,
        )
    )

    await wait_until(lambda: _polled(fake_state))
    await _approve(fake_backend, codes[0].user_code, approve=True)
    sleeper.release()

    pair = await asyncio.wait_for(task, 5.0)
    assert isinstance(pair, TokenPair)
    assert len(codes) == 1
    assert opened == [codes[0].verification_uri]


@pytest.mark.asyncio
async def test_run_device_flow_survives_open_url_failure(
    fake_backend: httpx.AsyncClient, fake_state: FakeBackendState, fake_clock: FakeClock
) -> None:
    sleeper = GatedSleep(fake_clock)

    def broken_open_url(url: str) -> None:
        raise RuntimeError("aucun navigateur disponible")

    task = asyncio.create_task(
        run_device_flow(
            fake_backend, BASE, open_url=broken_open_url, sleep=sleeper, now=fake_clock.now
        )
    )

    await wait_until(lambda: _polled(fake_state))
    user_code = _auth(fake_state).user_code
    await _approve(fake_backend, user_code, approve=True)
    sleeper.release()

    pair = await asyncio.wait_for(task, 5.0)
    assert isinstance(pair, TokenPair)
