"""P06 — session d'authentification contre le faux backend (horloge pilotable).

Couvre les exigences de la tâche 3 : refresh avant expiration (claim ``exp``),
rotation persistée immédiatement, verrou « un seul rafraîchissement à la fois »
(10 requêtes parallèles → UN appel ``/auth/refresh/``), sur 401 un rafraîchissement
puis un nouvel essai, sinon état ``reauth_required`` (pas de boucle infinie),
déconnexion (blacklist serveur + suppression locale) et restauration depuis le
stockage après « redémarrage ».
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Awaitable, Callable

import httpx
import pytest
from fastapi import FastAPI

from emg_agent.authentication.session import AuthSession, SessionAuth
from emg_agent.authentication.token_store import TokenStore
from emg_agent.authentication.types import TokenPair
from fake_backend.app import FakeBackendState, create_app
from fake_backend.clock import FakeClock

BASE = "http://fake-backend"
ME_PATH = "/api/v1/users/me/"

#: Hook httpx comptant les appels réels à ``/auth/refresh/``.
RefreshHook = Callable[[httpx.Request], Awaitable[None]]


@pytest.fixture()
def refresh_hits() -> tuple[list[str], RefreshHook]:
    """Compteur d'appels réels à ``POST /auth/refresh/`` (via hook du client jetons)."""
    hits: list[str] = []

    async def hook(request: httpx.Request) -> None:
        if request.url.path == "/api/v1/auth/refresh/":
            hits.append(request.url.path)

    return hits, hook


@pytest.fixture()
async def backend(
    fake_state: FakeBackendState, refresh_hits: tuple[list[str], RefreshHook]
) -> AsyncIterator[tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI]]:
    """Clients sur le MÊME état : « navigateur » (flux device/admin), jetons, app."""
    _hits, hook = refresh_hits
    app = create_app(state=fake_state)
    async with (
        httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as browser,
        httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=BASE, event_hooks={"request": [hook]}
        ) as tokens,
    ):
        yield browser, tokens, app


@pytest.fixture()
def store() -> TokenStore:
    """Stockage fichier 0600 isolé (``iso_dirs``) — trousseau simulé sur disque."""
    return TokenStore(BASE, insecure_file_store=True)


async def run_device_flow_to_pair(
    state: FakeBackendState, browser: httpx.AsyncClient
) -> tuple[TokenPair, str]:
    """Flux device code complet (code → approbation → polling).

    Retourne la paire obtenue et l'identifiant de l'autorisation (pour la révocation).
    """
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
    tokens = response.json()
    pair = TokenPair(access=tokens["access"], refresh=tokens["refresh"])
    # Le flux a créé exactement une autorisation.
    auth_id = next(iter(state.authorizations))
    return pair, auth_id


def make_client(app: FastAPI, session: AuthSession) -> httpx.AsyncClient:
    """Client métier avec le ``httpx.Auth`` partagé (``SessionAuth``)."""
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url=BASE, auth=SessionAuth(session)
    )


@pytest.mark.asyncio
async def test_refresh_avant_expiration_rotation_persistee(
    backend: tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI],
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    store: TokenStore,
) -> None:
    """Access token proche de l'expiration → refresh anticipé, rotation persistée."""
    browser, _tokens, app = backend
    pair, _auth_id = await run_device_flow_to_pair(fake_state, browser)
    session = AuthSession(_tokens, BASE, store, now=fake_clock.now)
    await session.login(pair)
    assert (await store.load()) == pair

    # TTL access 300 s : à +280 s la marge (30 s) est franchie mais pas l'expiration.
    fake_clock.advance(280)
    client = make_client(app, session)
    async with client:
        response = await client.get(f"{BASE}{ME_PATH}")
    assert response.status_code == 200

    # Rotation : l'ancien refresh est blacklisté, la nouvelle paire est persistée.
    assert len(fake_state.blacklisted_jtis) == 1
    new_pair = await store.load()
    assert new_pair is not None and new_pair != pair
    assert session.pair == new_pair


@pytest.mark.asyncio
async def test_dix_requetes_paralleles_un_seul_refresh(
    backend: tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI],
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    store: TokenStore,
) -> None:
    """10 requêtes parallèles sur un jeton périmé → exactement UN refresh (verrou)."""
    browser, _tokens, app = backend
    pair, _auth_id = await run_device_flow_to_pair(fake_state, browser)
    session = AuthSession(_tokens, BASE, store, now=fake_clock.now)
    await session.login(pair)
    fake_clock.advance(280)  # jeton périmé pour les dix requêtes

    client = make_client(app, session)
    async with client:
        responses = await asyncio.gather(*(client.get(f"{BASE}{ME_PATH}") for _ in range(10)))
    assert all(r.status_code == 200 for r in responses)
    assert len(fake_state.blacklisted_jtis) == 1  # une seule rotation, pas dix


@pytest.mark.asyncio
async def test_401_un_refresh_puis_nouvel_essai(
    backend: tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI],
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    store: TokenStore,
) -> None:
    """Désynchronisation d'horloges : 401 → un refresh forcé → nouvel essai réussi."""
    browser, _tokens, app = backend
    pair, _auth_id = await run_device_flow_to_pair(fake_state, browser)
    # L'horloge de la session reste figée : pour elle, l'access token est encore valide.
    session_clock = FakeClock(start=fake_clock.now() + 10)
    session = AuthSession(_tokens, BASE, store, now=session_clock.now)
    await session.login(pair)

    fake_clock.advance(350)  # côté serveur : access expiré (300 s), refresh valide (7 j)
    client = make_client(app, session)
    async with client:
        response = await client.get(f"{BASE}{ME_PATH}")
    assert response.status_code == 200  # le nouvel essai après refresh a réussi
    assert len(fake_state.blacklisted_jtis) == 1


@pytest.mark.asyncio
async def test_client_revoque_reauth_sans_boucle(
    backend: tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI],
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    store: TokenStore,
    refresh_hits: tuple[list[str], RefreshHook],
) -> None:
    """Client révoqué → état ``reauth_required``, plus AUCUNE nouvelle tentative."""
    browser, _tokens, app = backend
    hits, _hook = refresh_hits
    pair, auth_id = await run_device_flow_to_pair(fake_state, browser)
    session = AuthSession(_tokens, BASE, store, now=fake_clock.now)
    await session.login(pair)

    fake_clock.advance(280)  # le prochain appel va déclencher un refresh anticipé…
    response = await browser.delete(f"{BASE}/api/v1/auth/clients/{auth_id}/")
    assert response.status_code == 204  # …qui sera refusé (client révoqué).

    client = make_client(app, session)
    async with client:
        first = await client.get(f"{BASE}{ME_PATH}")
        assert first.status_code == 401
        assert session.reauth_required
        assert session.reauth_event.is_set()
        second = await client.get(f"{BASE}{ME_PATH}")
        assert second.status_code == 401
    # Une seule tentative de refresh au total : l'état court-circuite la suite.
    assert len(hits) == 1


@pytest.mark.asyncio
async def test_logout_blacklist_serveur_et_suppression_locale(
    backend: tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI],
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    store: TokenStore,
) -> None:
    """Logout : refresh blacklisté côté serveur + entrée locale supprimée."""
    browser, tokens, _app = backend
    pair, _auth_id = await run_device_flow_to_pair(fake_state, browser)
    session = AuthSession(tokens, BASE, store, now=fake_clock.now)
    await session.login(pair)

    await session.logout()
    assert session.pair is None
    assert (await store.load()) is None

    # Le refresh n'est plus utilisable côté serveur.
    response = await tokens.post(f"{BASE}/api/v1/auth/refresh/", json={"refresh": pair.refresh})
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_sans_session_le_401_remonte_tel_quel(
    backend: tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI],
    fake_clock: FakeClock,
    store: TokenStore,
) -> None:
    """Jamais connecté : la requête part sans jeton, le 401 remonte, état cohérent."""
    _browser, tokens, app = backend
    session = AuthSession(tokens, BASE, store, now=fake_clock.now)
    client = make_client(app, session)
    async with client:
        response = await client.get(f"{BASE}{ME_PATH}")
    assert response.status_code == 401
    assert session.reauth_required


@pytest.mark.asyncio
async def test_refresh_reseau_indisponible_etat_inchange(
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    store: TokenStore,
) -> None:
    """Réseau coupé pendant le refresh : avertissement, paire courante conservée."""

    def failing_transport(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("réseau indisponible", request=request)

    pair = TokenPair(access="access-mort", refresh="refresh-mort")
    async with httpx.AsyncClient(transport=httpx.MockTransport(failing_transport)) as tokens:
        session = AuthSession(tokens, BASE, store, now=fake_clock.now)
        await session.login(pair)
        request = httpx.Request("GET", f"{BASE}{ME_PATH}")
        prepared = await session.prepare_request(request)
    # Pas de reauth (échec transitoire) et le jeton courant part quand même.
    assert not session.reauth_required
    assert prepared.headers["Authorization"] == "Bearer access-mort"


@pytest.mark.asyncio
async def test_refresh_5xx_transitoire_conserve_la_session(
    backend: tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI],
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    store: TokenStore,
) -> None:
    """Panne serveur (503) pendant le refresh : pas de reauth, la session repart ensuite.

    Régression P13 : un 5xx transitoire ne doit PAS mettre la session en état
    ``reauth_required`` — cet état ne peut être levé que par un nouveau login, si
    bien qu'une panne de quelques secondes tuait l'envoi pour le reste de la séance.
    """
    browser, _tokens, _app = backend
    pair, _auth_id = await run_device_flow_to_pair(fake_state, browser)
    session = AuthSession(_tokens, BASE, store, now=fake_clock.now)
    await session.login(pair)

    fake_clock.advance(280)  # marge (30 s) franchie → refresh anticipé au prochain appel
    response = await browser.post("/admin/config/", json={"fault_5xx_rate": 1.0})
    assert response.status_code == 200

    prepared = await session.prepare_request(httpx.Request("GET", f"{BASE}{ME_PATH}"))
    # Échec transitoire : pas de reauth, l'ancien jeton part quand même.
    assert not session.reauth_required
    assert prepared.headers["Authorization"] == f"Bearer {pair.access}"

    response = await browser.post("/admin/config/", json={"fault_5xx_rate": 0.0})
    assert response.status_code == 200
    fake_clock.advance(30)  # access expiré → le refresh est retenté…
    prepared = await session.prepare_request(httpx.Request("GET", f"{BASE}{ME_PATH}"))

    # …et réussit : rotation installée, session saine.
    assert not session.reauth_required
    new_pair = await store.load()
    assert new_pair is not None and new_pair != pair
    assert prepared.headers["Authorization"] == f"Bearer {new_pair.access}"


@pytest.mark.asyncio
async def test_session_restoree_depuis_le_stockage(
    backend: tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI],
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    store: TokenStore,
) -> None:
    """Après « redémarrage » : la session est restaurée depuis le trousseau."""
    browser, tokens, app = backend
    pair, _auth_id = await run_device_flow_to_pair(fake_state, browser)
    first = AuthSession(tokens, BASE, store, now=fake_clock.now)
    await first.login(pair)

    # Nouveau processus : nouvelle session sur le même stockage.
    stored = await store.load()
    assert stored == pair
    second = AuthSession(tokens, BASE, store, now=fake_clock.now)
    await second.login(stored)
    client = make_client(app, second)
    async with client:
        response = await client.get(f"{BASE}{ME_PATH}")
    assert response.status_code == 200
