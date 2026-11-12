"""P06 — commandes d'authentification de la CLI (``login``, ``logout``, ``whoami``).

Le client HTTP est injecté par monkeypatch de ``emg_agent.cli._client_factory``
(transport ASGI sur le faux backend in-process, qui partage l'état des tests) ;
pour ``login``, le flux device code est remplacé par un stub déterministe qui
réalise le vrai échange (code → approbation → jetons) contre le même état : pas
de timing ni d'approbateur en arrière-plan. Le flux complet (polling,
``slow_down``, annulation…) est couvert par ``test_device_flow_p06.py`` ; ici on
teste le câblage CLI : affichage du code/URL, persistance dans le store, codes
de retour et messages.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from typing import Any

import httpx
import pytest
from typer.testing import CliRunner

from emg_agent import cli
from emg_agent.authentication.device_flow import (
    AccessDeniedError,
    DeviceCodeInfo,
    DeviceFlowCancelled,
)
from emg_agent.authentication.token_store import TokenStore
from emg_agent.authentication.types import TokenPair
from fake_backend.app import FakeBackendState, create_app

BASE = "http://fake-backend"
ARGS = ["--api-base-url", BASE, "--insecure-file-store"]


def asgi_factory(state: FakeBackendState) -> Callable[..., httpx.AsyncClient]:
    """Fabrique pour ``_client_factory`` : clients ASGI sur le faux backend in-process."""
    app = create_app(state=state)

    def factory(base_url: str, *, auth: httpx.Auth | None = None) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=base_url, timeout=10.0, auth=auth
        )

    return factory


def _store() -> TokenStore:
    """Store fichier « insecure » (isolé par ``iso_dirs``) — comme la CLI avec le drapeau."""
    return TokenStore(BASE, insecure_file_store=True)


async def _device_flow(
    client: httpx.AsyncClient,
    state: FakeBackendState,
    on_code: Callable[[DeviceCodeInfo], None] | None = None,
) -> TokenPair:
    """Flux complet (code → approbation → jetons), avec notification du code si demandée."""
    response = await client.post(
        f"{BASE}/api/v1/auth/device/code/", json={"client_type": "pc_agent"}
    )
    assert response.status_code == 201
    body: dict[str, Any] = response.json()
    if on_code is not None:
        on_code(
            DeviceCodeInfo(
                device_code=str(body["device_code"]),
                user_code=str(body["user_code"]),
                verification_uri=str(body["verification_uri"]),
                expires_in=int(body["expires_in"]),
                interval=int(body["interval"]),
            )
        )
    state.approve(str(body["user_code"]), approve=True)
    response = await client.post(
        f"{BASE}/api/v1/auth/device/token/", json={"device_code": str(body["device_code"])}
    )
    assert response.status_code == 200
    tokens: dict[str, Any] = response.json()
    return TokenPair(access=str(tokens["access"]), refresh=str(tokens["refresh"]))


def seed_valid_pair(state: FakeBackendState) -> TokenPair:
    """Stocke une paire valide (flux complet) dans le store fichier."""

    async def _run() -> TokenPair:
        app = create_app(state=state)
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url=BASE) as client:
            pair = await _device_flow(client, state)
        await _store().save(pair)
        return pair

    return asyncio.run(_run())


def stub_login_flow(state: FakeBackendState, monkeypatch: pytest.MonkeyPatch) -> None:
    """Remplace ``run_device_flow`` (attribut de module de la CLI) par un stub déterministe."""

    async def fake_run_device_flow(
        client: httpx.AsyncClient, _api_base_url: str, **kwargs: object
    ) -> TokenPair:
        on_code = kwargs.get("on_code")
        return await _device_flow(client, state, on_code if callable(on_code) else None)

    monkeypatch.setattr(cli, "run_device_flow", fake_run_device_flow)


# --- login -------------------------------------------------------------------


def test_login_affiche_code_url_et_stocke_session(
    fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Cas nominal : code + URL affichés, paire stockée, sortie 0."""
    monkeypatch.setattr(cli, "_client_factory", asgi_factory(fake_state))
    stub_login_flow(fake_state, monkeypatch)

    result = CliRunner().invoke(cli.app, ["login", *ARGS])

    assert result.exit_code == 0, result.output + result.stderr
    # Le ``user_code`` (pas un secret) et l'URL d'approbation sont affichés.
    user_code = next(iter(fake_state.authorizations.values())).user_code
    assert user_code in result.output
    assert "http://localhost:5173/auth/device" in result.output
    assert "Connecté" in result.output
    saved = asyncio.run(_store().load())
    assert saved is not None


def test_login_deja_connecte_avertit(
    fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Session existante : avertissement avant remplacement (sonde du store)."""
    seed_valid_pair(fake_state)
    monkeypatch.setattr(cli, "_client_factory", asgi_factory(fake_state))
    stub_login_flow(fake_state, monkeypatch)

    result = CliRunner().invoke(cli.app, ["login", *ARGS])

    assert result.exit_code == 0, result.output + result.stderr
    assert "Déjà connecté" in result.stderr


def test_login_annule_par_utilisateur(
    fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Annulation volontaire : message clair, sortie 1, rien de stocké."""
    monkeypatch.setattr(cli, "_client_factory", asgi_factory(fake_state))

    async def cancelled(_client: httpx.AsyncClient, _url: str, **_kwargs: object) -> TokenPair:
        raise DeviceFlowCancelled("annulé par l'utilisateur")

    monkeypatch.setattr(cli, "run_device_flow", cancelled)

    result = CliRunner().invoke(cli.app, ["login", *ARGS])

    assert result.exit_code == 1
    assert "Connexion annulée par l'utilisateur." in result.stderr
    assert asyncio.run(_store().load()) is None


def test_login_acces_refuse(fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch) -> None:
    """L'utilisateur a refusé l'autorisation : message clair, sortie 1."""
    monkeypatch.setattr(cli, "_client_factory", asgi_factory(fake_state))

    async def denied(_client: httpx.AsyncClient, _url: str, **_kwargs: object) -> TokenPair:
        raise AccessDeniedError("L'utilisateur a refusé l'autorisation.", code="access_denied")

    monkeypatch.setattr(cli, "run_device_flow", denied)

    result = CliRunner().invoke(cli.app, ["login", *ARGS])

    assert result.exit_code == 1
    assert "Accès refusé" in result.stderr


# --- logout ------------------------------------------------------------------


def test_logout_blacklist_serveur_et_suppression_locale(
    fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Cas nominal : refresh blacklisté côté serveur + entrée locale supprimée."""
    seed_valid_pair(fake_state)
    monkeypatch.setattr(cli, "_client_factory", asgi_factory(fake_state))

    result = CliRunner().invoke(cli.app, ["logout", *ARGS])

    assert result.exit_code == 0, result.output + result.stderr
    assert "Déconnecté" in result.output
    assert asyncio.run(_store().load()) is None
    assert len(fake_state.blacklisted_jtis) == 1


def test_logout_sans_session(fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch) -> None:
    """Jamais connecté : rien à déconnecter, sortie 1."""
    monkeypatch.setattr(cli, "_client_factory", asgi_factory(fake_state))

    result = CliRunner().invoke(cli.app, ["logout", *ARGS])

    assert result.exit_code == 1
    assert "Non connecté : rien à déconnecter." in result.stderr


def test_logout_reseau_coupe_conserve_la_session(
    fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Serveur injoignable : erreur + sortie 1 — la session locale est conservée."""
    seed_valid_pair(fake_state)

    def failing_factory(base_url: str, *, auth: httpx.Auth | None = None) -> httpx.AsyncClient:
        def handler(request: httpx.Request) -> httpx.Response:
            raise httpx.ConnectError("réseau indisponible", request=request)

        return httpx.AsyncClient(
            transport=httpx.MockTransport(handler), base_url=base_url, auth=auth
        )

    monkeypatch.setattr(cli, "_client_factory", failing_factory)

    result = CliRunner().invoke(cli.app, ["logout", *ARGS])

    assert result.exit_code == 1
    # Espaces normalisés : rich peut casser la ligne dans le terminal capturé.
    stderr = " ".join(result.stderr.split())
    assert "la session locale est conservée" in stderr
    assert asyncio.run(_store().load()) is not None


# --- whoami ------------------------------------------------------------------


def test_whoami_affiche_le_profil(
    fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Session valide : profil affiché (nom + email), sortie 0."""
    seed_valid_pair(fake_state)
    monkeypatch.setattr(cli, "_client_factory", asgi_factory(fake_state))

    result = CliRunner().invoke(cli.app, ["whoami", *ARGS])

    assert result.exit_code == 0, result.output + result.stderr
    assert "Ada Lovelace" in result.output
    assert "user@example.com" in result.output


def test_whoami_sans_session(fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch) -> None:
    """Jamais connecté : message clair, sortie 1."""
    monkeypatch.setattr(cli, "_client_factory", asgi_factory(fake_state))

    result = CliRunner().invoke(cli.app, ["whoami", *ARGS])

    assert result.exit_code == 1
    assert "Non connecté. Utilisez `emg-agent login`." in result.stderr


def test_whoami_session_morte(
    fake_state: FakeBackendState, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Paire invalide (401 + refresh refusé) : reconnexion requise, sortie 1."""
    asyncio.run(_store().save(TokenPair(access="access-mort", refresh="refresh-mort")))
    monkeypatch.setattr(cli, "_client_factory", asgi_factory(fake_state))

    result = CliRunner().invoke(cli.app, ["whoami", *ARGS])

    assert result.exit_code == 1
    assert "Session invalide ou révoquée" in result.stderr
