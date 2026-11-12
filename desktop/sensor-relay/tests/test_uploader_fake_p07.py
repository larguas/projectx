"""P07 — uploader contre le faux backend (ASGI) : bout-en-bout, idempotence, pannes.

Le faux backend joue ici son rôle de double du contrat d'ingestion (feature 07) :
reçus idempotents par ``(device, data_type, séquence)``, ``409`` si la séance n'est
pas en cours d'enregistrement ou si le contenu diffère, statistiques d'ingestion.
"""

from __future__ import annotations

import datetime as dt
import sqlite3
from collections.abc import AsyncIterator, Callable
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI

from emg_agent.authentication.session import AuthSession, SessionAuth
from emg_agent.authentication.token_store import TokenStore
from emg_agent.authentication.types import TokenPair
from emg_agent.protocol.models import Block, make_block
from emg_agent.storage.outbox import OutboxStore
from emg_agent.transport.client import BackendClient, ProtocolTooOld
from emg_agent.transport.uploader import Uploader
from fake_backend.app import FakeBackendState, create_app
from fake_backend.clock import FakeClock

BASE = "http://fake-backend"
TS = dt.datetime(2026, 11, 12, 9, 59, tzinfo=dt.UTC)

#: (« navigateur », client jetons, app, état) du faux backend.
Bundle = tuple[httpx.AsyncClient, httpx.AsyncClient, FastAPI, FakeBackendState]


def _block(seq: int, session_id: str, device: str = "d1", data_type: str = "emg_raw") -> Block:
    return make_block(
        session_id=session_id,
        device_id=device,
        sequence_number=seq,
        acquisition_timestamp=TS,
        sample_rate=100.0,
        data_type=data_type,
        channels=[("c1", "uV", [1, 2, 3])],
    )


def _status_counts(store: OutboxStore) -> dict[str, int]:
    conn = sqlite3.connect(str(store.db_path))
    try:
        rows = conn.execute("SELECT status, COUNT(*) FROM outbox GROUP BY status").fetchall()
    finally:
        conn.close()
    return {str(status): int(count) for status, count in rows}


@pytest.fixture()
async def fake_bundle(
    fake_state: FakeBackendState,
) -> AsyncIterator[Bundle]:
    """« Navigateur » (flux device), client jetons, app et état — même backend."""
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
    """Flux device code complet → ``BackendClient`` authentifié sur l'app."""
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
    fake_bundle: Bundle,
    token_store: TokenStore,
    fake_clock: FakeClock,
) -> AsyncIterator[BackendClient]:
    client = await _login(fake_bundle, token_store, fake_clock.now)
    try:
        yield client
    finally:
        await client.aclose()


@pytest.fixture()
def outbox(tmp_path: Path) -> OutboxStore:
    return OutboxStore(tmp_path / "agent.db")


async def _recording_session(api: BackendClient) -> str:
    """Crée et démarre une séance sur le faux backend ; retourne son id."""
    session = await api.create_session({"session_type": "training"})
    await api.start_session(session.id)
    return session.id


# -- Envoi nominal bout-en-bout ---------------------------------------------


@pytest.mark.asyncio
async def test_pump_envoie_et_acquitte(api: BackendClient, outbox: OutboxStore) -> None:
    """3 blocs dans l'outbox → POST /data/ → acquittés des deux côtés."""
    session_id = await _recording_session(api)

    for seq in range(3):
        await outbox.enqueue(_block(seq, session_id))

    uploader = Uploader(api, outbox)
    result = await uploader.pump_session(session_id)

    assert result.sent == 3 and result.acked == 3
    assert _status_counts(outbox).get("acked") == 3
    stats = await api.ingestion_stats(session_id)
    device = next(d for d in stats.devices if d.data_type == "emg_raw")
    assert device.blocks_received == 3
    assert device.missing_sequences == []


# -- Idempotence -------------------------------------------------------------


@pytest.mark.asyncio
async def test_reenvoi_identique_compte_doublon(api: BackendClient, outbox: OutboxStore) -> None:
    """Bloc déjà reçu renvoyé (crash avant accusé local) → doublon, pas d'erreur."""
    session_id = await _recording_session(api)
    await outbox.enqueue(_block(0, session_id))

    uploader = Uploader(api, outbox)
    first = await uploader.pump_session(session_id)
    assert first.acked == 1 and first.duplicates == 0

    # Simule un crash avant l'accusé local : on renvoie le même bloc.
    conn = sqlite3.connect(str(outbox.db_path))
    conn.execute("UPDATE outbox SET status='pending', attempts=0")
    conn.commit()
    conn.close()

    second = await uploader.pump_session(session_id)
    assert second.duplicates == 1 and second.acked == 0
    # Le faux backend ne conserve qu'un seul bloc pour la séquence.
    stats = await api.ingestion_stats(session_id)
    device = next(d for d in stats.devices if d.data_type == "emg_raw")
    assert device.blocks_received == 1
    assert _status_counts(outbox).get("acked") == 1


# -- Quarantaine 409 ----------------------------------------------------------


@pytest.mark.asyncio
async def test_409_seance_non_recording_quarantaine(
    api: BackendClient, outbox: OutboxStore
) -> None:
    """Séance non démarrée → 409 → groupe mis en quarantaine + alerte."""
    session = await api.create_session({"session_type": "training"})
    await outbox.enqueue(_block(0, session.id))

    alerts: list[str] = []
    uploader = Uploader(api, outbox, on_alert=alerts.append)
    result = await uploader.pump_session(session.id)

    assert result.quarantined == 1 and result.acked == 0
    assert _status_counts(outbox).get("rejected") == 1
    conn = sqlite3.connect(str(outbox.db_path))
    reason = conn.execute("SELECT last_error FROM outbox").fetchone()[0]
    conn.close()
    assert reason is not None and reason.startswith("conflict_409")
    assert alerts and "409" in alerts[0]


# -- Rétention / purge ---------------------------------------------------------


@pytest.mark.asyncio
async def test_verify_and_purge_si_tout_recu(api: BackendClient, outbox: OutboxStore) -> None:
    """Aucune séquence manquante côté serveur → purge des lignes acquittées."""
    session_id = await _recording_session(api)
    for seq in range(2):
        await outbox.enqueue(_block(seq, session_id))

    uploader = Uploader(api, outbox)
    await uploader.pump_session(session_id)

    purge = await uploader.verify_and_purge(session_id)
    assert purge.purged == 2 and purge.reason is None
    assert sum(_status_counts(outbox).values()) == 0


@pytest.mark.asyncio
async def test_verify_and_purge_refuse_si_trou(api: BackendClient, outbox: OutboxStore) -> None:
    """Le serveur déclare des séquences manquantes → pas de purge (raison « trous »)."""
    session_id = await _recording_session(api)
    await outbox.enqueue(_block(0, session_id))
    await outbox.enqueue(_block(2, session_id))  # la séquence 1 est perdue → trou

    alerts: list[str] = []
    uploader = Uploader(api, outbox, on_alert=alerts.append)
    await uploader.pump_session(session_id)

    purge = await uploader.verify_and_purge(session_id)
    assert purge.purged == 0 and purge.reason == "trous"
    assert purge.missing_sequences == [1]
    assert alerts


# -- Pannes simulées (429 + reprise) -------------------------------------------


@pytest.mark.asyncio
async def test_429_arrete_le_passage_puis_reprise(
    api: BackendClient, outbox: OutboxStore, fake_bundle: Bundle
) -> None:
    """429 → passage arrêté tôt, rien de perdu ; panne levée → acquittement."""
    state = fake_bundle[3]
    session_id = await _recording_session(api)
    await outbox.enqueue(_block(0, session_id))

    uploader = Uploader(api, outbox)
    state.config.fault_429 = 1.0
    first = await uploader.pump_session(session_id)
    assert first.stopped_early and first.acked == 0

    state.config.fault_429 = None
    second = await uploader.pump_session(session_id)
    assert second.acked == 1
    assert _status_counts(outbox).get("acked") == 1


# -- Pannes simulées (426 + 5xx) ----------------------------------------------


@pytest.mark.asyncio
async def test_426_protocole_obsolete_rien_de_perdu(
    api: BackendClient, outbox: OutboxStore, fake_bundle: Bundle
) -> None:
    """426 → erreur typée ; blocs conservés (inflight), acquittés après reprise."""
    state = fake_bundle[3]
    session_id = await _recording_session(api)
    await outbox.enqueue(_block(0, session_id))

    uploader = Uploader(api, outbox)
    state.config.fault_426 = True
    with pytest.raises(ProtocolTooOld):
        await uploader.pump_session(session_id)
    assert _status_counts(outbox).get("inflight") == 1  # rien de perdu

    state.config.fault_426 = False
    result = await uploader.pump_session(session_id)
    assert result.acked == 1
    assert _status_counts(outbox).get("acked") == 1


@pytest.mark.asyncio
async def test_5xx_arrete_le_passage_puis_reprise(
    api: BackendClient, outbox: OutboxStore, fake_bundle: Bundle
) -> None:
    """503 systématique → passage arrêté tôt ; panne levée → acquittement."""
    state = fake_bundle[3]
    session_id = await _recording_session(api)
    await outbox.enqueue(_block(0, session_id))

    uploader = Uploader(api, outbox)
    state.config.fault_5xx_rate = 1.0
    first = await uploader.pump_session(session_id)
    assert first.stopped_early and first.acked == 0

    state.config.fault_5xx_rate = 0.0
    second = await uploader.pump_session(session_id)
    assert second.acked == 1
    assert _status_counts(outbox).get("acked") == 1


@pytest.mark.asyncio
async def test_redemarrage_pendant_envois_en_cours(
    api: BackendClient, outbox: OutboxStore, fake_bundle: Bundle, tmp_path: Path
) -> None:
    """Crash pendant l'envoi : un nouveau processus reprend les blocs inflight."""
    state = fake_bundle[3]
    session_id = await _recording_session(api)
    for seq in range(3):
        await outbox.enqueue(_block(seq, session_id))

    uploader = Uploader(api, outbox)
    state.config.fault_5xx_rate = 1.0
    first = await uploader.pump_session(session_id)
    assert first.stopped_early and _status_counts(outbox).get("inflight") == 3
    await outbox.aclose()  # « le processus meurt »

    # Nouveau processus : même base, nouvel Uploader.
    fresh = OutboxStore(tmp_path / "agent.db")
    try:
        state.config.fault_5xx_rate = 0.0
        second = await Uploader(api, fresh).pump_session(session_id)
        assert second.acked == 3
        assert _status_counts(fresh).get("acked") == 3
    finally:
        await fresh.aclose()
