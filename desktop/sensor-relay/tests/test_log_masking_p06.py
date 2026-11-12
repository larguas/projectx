"""P06 — masquage des secrets dans les logs (tâche 5) : jamais de jeton ni de ``device_code``.

Le cycle d'authentification réel est exécuté contre le faux backend avec la
journalisation JSON activée vers un dossier temporaire ; on vérifie ensuite
qu'aucune valeur secrète n'apparaît nulle part dans le fichier de log :
``device_code``, jetons access/refresh initiaux et jetons rotatifs.

Le ``user_code`` n'est PAS masqué par conception (c'est lui que l'utilisateur lit
dans le navigateur pour approuver) — on vérifie qu'il apparaît bien, pour que le
masquage ne soit pas excessif. Un second test couvre le chemin d'erreur (client
révoqué → refresh refusé + ``reauth_required``) : les événements d'erreur ne
fuitent rien non plus.
"""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from emg_agent import logging as app_logging
from emg_agent.authentication.device_flow import (
    DeviceCodeInfo,
    await_authorization,
    request_device_code,
)
from emg_agent.authentication.session import AuthSession, SessionAuth
from emg_agent.authentication.token_store import TokenStore
from emg_agent.authentication.types import TokenPair
from fake_backend.app import FakeBackendState, create_app
from fake_backend.clock import FakeClock

BASE = "http://fake-backend"
ME_PATH = "/api/v1/users/me/"


def _assert_no_secrets(log_text: str, secrets: dict[str, str]) -> None:
    """Aucune valeur de ``secrets`` (nom → valeur) n'apparaît dans le texte.

    Le nom sert au message d'échec ; la valeur fuitée n'est jamais ré-écho.
    """
    for name, value in secrets.items():
        assert value not in log_text, f"le secret {name!r} apparaît dans les logs"


async def _device_flow(
    client: httpx.AsyncClient, state: FakeBackendState
) -> tuple[DeviceCodeInfo, TokenPair]:
    """Flux réel (code → approbation → polling) ; le premier poll suffit (déjà approuvé)."""
    info = await request_device_code(client, BASE)
    state.approve(info.user_code, approve=True)
    pair = await await_authorization(client, BASE, info)
    return info, pair


@pytest.mark.asyncio
async def test_cycle_complet_aucun_secret_dans_les_logs(
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    tmp_path: Path,
) -> None:
    """Code → connexion → rotation → déconnexion : aucune valeur secrète dans les logs."""
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")

    app = create_app(state=fake_state)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as client:
        info, pair = await _device_flow(client, fake_state)

    store = TokenStore(BASE, insecure_file_store=True)
    secrets = {
        "device_code": info.device_code,
        "access (initial)": pair.access,
        "refresh (initial)": pair.refresh,
    }

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as tokens:
        session = AuthSession(tokens, BASE, store, now=fake_clock.now)
        await session.login(pair)  # → session_connectee + jetons_stockes

        fake_clock.advance(280)  # access (TTL 300 s) dans la marge de rafraîchissement
        biz = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=BASE, auth=SessionAuth(session)
        )
        async with biz:
            response = await biz.get(f"{BASE}{ME_PATH}")  # → jetons_rotationnes
        assert response.status_code == 200

        rotated = await store.load()
        assert rotated is not None and rotated != pair
        secrets["access (rotatif)"] = rotated.access
        secrets["refresh (rotatif)"] = rotated.refresh

        await session.logout()  # → session_deconnectee + jetons_supprimes

    log_text = log_file.read_text(encoding="utf-8")
    _assert_no_secrets(log_text, secrets)
    # Garde-fou anti-vacuité : les événements du cycle ont bien été journalisés.
    for event in ("device_code_obtenu", "jetons_rotationnes", "session_deconnectee"):
        assert event in log_text
    # Le user_code n'est pas un secret : il est volontairement journalisé/affiché.
    assert info.user_code in log_text


@pytest.mark.asyncio
async def test_refresh_refuse_aucun_secret_dans_les_logs(
    fake_state: FakeBackendState,
    fake_clock: FakeClock,
    tmp_path: Path,
) -> None:
    """Client révoqué → refresh refusé + ``reauth_required`` : les erreurs ne fuient rien."""
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")

    app = create_app(state=fake_state)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE) as client:
        info, pair = await _device_flow(client, fake_state)
        auth_id = next(iter(fake_state.authorizations))

        store = TokenStore(BASE, insecure_file_store=True)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url=BASE
        ) as tokens:
            session = AuthSession(tokens, BASE, store, now=fake_clock.now)
            await session.login(pair)

            # L'access (TTL 300 s) est dans la marge de rafraîchissement ; la révocation
            # fait échouer le refresh anticipé qui suit. Le client jetons reste ouvert :
            # c'est lui que ``AuthSession`` utilise pour le refresh.
            fake_clock.advance(280)
            response = await client.delete(f"{BASE}/api/v1/auth/clients/{auth_id}/")
            assert response.status_code == 204

            biz = httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url=BASE, auth=SessionAuth(session)
            )
            async with biz:
                # → refresh_refuse + session_reauth_necessaire, puis le 401 remonte tel quel.
                response = await biz.get(f"{BASE}{ME_PATH}")
        assert response.status_code == 401
        assert session.reauth_required

    log_text = log_file.read_text(encoding="utf-8")
    _assert_no_secrets(
        log_text,
        {
            "device_code": info.device_code,
            "access (initial)": pair.access,
            "refresh (initial)": pair.refresh,
        },
    )
    for event in ("refresh_refuse", "session_reauth_necessaire"):
        assert event in log_text
