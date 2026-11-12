"""P07 — uploader : accusés, rejets permanent/transitoire, 409, 429, reprise."""

from __future__ import annotations

import asyncio
import datetime as dt
import gzip
import json
import sqlite3
from collections.abc import Callable
from pathlib import Path

import httpx
import pytest

from emg_agent.protocol.models import make_block
from emg_agent.storage.outbox import OutboxStore
from emg_agent.transport.client import AuthRequired, BackendClient
from emg_agent.transport.connection import ConnectionManager
from emg_agent.transport.uploader import Uploader, is_permanent_rejection

BASE = "http://backend.test/api/v1"
SERVER_TIME = "2026-11-12T10:00:00Z"
TS = dt.datetime(2026, 11, 12, 9, 59, tzinfo=dt.UTC)

Handler = Callable[[httpx.Request], httpx.Response]


def _receipt(**overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "received": [],
        "duplicates": [],
        "rejected": [],
        "next_expected": None,
        "server_time": SERVER_TIME,
        "warnings": [],
    }
    payload.update(overrides)
    return payload


def _protocol(max_blocks: int = 50) -> dict[str, object]:
    return {
        "current_version": "1.0",
        "min_supported": "1.0",
        "deprecated_versions": [],
        "upgrade_url": None,
        "limits": {"max_blocks_per_request": max_blocks},
    }


def make_client(routes: dict[str, Handler]) -> BackendClient:
    def handler(request: httpx.Request) -> httpx.Response:
        route = routes.get(request.url.path)
        if route is None:
            return httpx.Response(404, json={"error": {"code": "not_found"}})
        return route(request)

    transport = httpx.MockTransport(handler)
    return BackendClient(BASE, client=httpx.AsyncClient(base_url=BASE, transport=transport))


def _block(seq: int, device: str = "d1", data_type: str = "emg_raw") -> object:
    return make_block(
        session_id="s1",
        device_id=device,
        sequence_number=seq,
        acquisition_timestamp=TS,
        sample_rate=100.0,
        data_type=data_type,
        channels=[("c1", "uV", [1, 2, 3])],
    )


@pytest.fixture()
def outbox(tmp_path: Path) -> OutboxStore:
    store = OutboxStore(tmp_path / "agent.db")
    return store


def _status_counts(store: OutboxStore) -> dict[str, int]:
    conn = sqlite3.connect(str(store.db_path))
    try:
        rows = conn.execute("SELECT status, COUNT(*) FROM outbox GROUP BY status").fetchall()
    finally:
        conn.close()
    return {str(status): int(count) for status, count in rows}


# -- classification ---------------------------------------------------------


def test_rejection_classification() -> None:
    assert is_permanent_rejection("checksum_mismatch")
    assert is_permanent_rejection("invalid_content")
    assert is_permanent_rejection("content_truncated")
    assert not is_permanent_rejection("busy")
    assert not is_permanent_rejection("weird_unknown_reason")
    # L'indication explicite du serveur prime sur la raison.
    assert not is_permanent_rejection("checksum_mismatch", kind="transient")
    assert is_permanent_rejection("busy", kind="permanent")


# -- envoi nominal ----------------------------------------------------------


@pytest.mark.asyncio
async def test_nominal_send_acks_and_updates_client_sent_at(
    outbox: OutboxStore,
) -> None:
    for seq in range(3):
        await outbox.enqueue(_block(seq))  # type: ignore[arg-type]
    seen_bodies: list[list[dict[str, object]]] = []

    def data(request: httpx.Request) -> httpx.Response:
        payload = json.loads(gzip.decompress(request.content))
        seen_bodies.append(payload)
        seqs = [int(b["sequence_number"]) for b in payload]
        return httpx.Response(200, json=_receipt(received=seqs, next_expected=max(seqs) + 1))

    client = make_client({"/api/v1/sessions/s1/data/": data})
    uploader = Uploader(client, outbox)
    result = await uploader.pump_session("s1")

    assert result.acked == 3 and result.sent == 3
    assert [b["client_sent_at"] for b in seen_bodies[0]] and all(
        str(b["client_sent_at"]).endswith("Z") for b in seen_bodies[0]
    )
    counts = _status_counts(outbox)
    assert counts.get("acked") == 3 and counts.get("pending", 0) == 0


@pytest.mark.asyncio
async def test_duplicates_are_acked(outbox: OutboxStore) -> None:
    await outbox.enqueue(_block(0))  # type: ignore[arg-type]
    client = make_client(
        {"/api/v1/sessions/s1/data/": lambda _r: httpx.Response(200, json=_receipt(duplicates=[0]))}
    )
    result = await Uploader(client, outbox).pump_session("s1")
    assert result.duplicates == 1 and result.acked == 0
    assert _status_counts(outbox).get("acked") == 1


@pytest.mark.asyncio
async def test_streams_sent_separately(outbox: OutboxStore) -> None:
    """Deux flux partagent la séquence 0 : deux requêtes, pas de conflit d'accusé."""
    await outbox.enqueue(_block(0, device="d1"))  # type: ignore[arg-type]
    await outbox.enqueue(_block(0, device="d2"))  # type: ignore[arg-type]
    posts: list[list[str]] = []

    def data(request: httpx.Request) -> httpx.Response:
        payload = json.loads(gzip.decompress(request.content))
        posts.append([str(b["device_id"]) for b in payload])
        return httpx.Response(200, json=_receipt(received=[0]))

    client = make_client({"/api/v1/sessions/s1/data/": data})
    result = await Uploader(client, outbox).pump_session("s1")
    assert sorted(posts) == [["d1"], ["d2"]]
    assert result.acked == 2 and _status_counts(outbox).get("acked") == 2


# -- rejets -----------------------------------------------------------------


@pytest.mark.asyncio
async def test_permanent_rejection_marked_and_alerts(outbox: OutboxStore) -> None:
    for seq in range(2):
        await outbox.enqueue(_block(seq))  # type: ignore[arg-type]
    alerts: list[str] = []
    client = make_client(
        {
            "/api/v1/sessions/s1/data/": lambda _r: httpx.Response(
                200,
                json=_receipt(received=[0], rejected=[{"seq": 1, "reason": "checksum_mismatch"}]),
            )
        }
    )
    uploader = Uploader(client, outbox, on_alert=alerts.append)
    result = await uploader.pump_session("s1")

    assert result.rejected_permanent == 1 and result.acked == 1
    counts = _status_counts(outbox)
    assert counts.get("rejected") == 1 and counts.get("acked") == 1
    assert any("rejeté définitivement" in a for a in alerts)


@pytest.mark.asyncio
async def test_transient_rejection_is_retried(outbox: OutboxStore) -> None:
    await outbox.enqueue(_block(0))  # type: ignore[arg-type]
    calls = {"n": 0}

    def data(_request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(
                200, json=_receipt(rejected=[{"seq": 0, "reason": "busy", "kind": "transient"}])
            )
        return httpx.Response(200, json=_receipt(received=[0], next_expected=1))

    client = make_client({"/api/v1/sessions/s1/data/": data})
    uploader = Uploader(client, outbox)
    first = await uploader.pump_session("s1")
    assert first.transient_retries == 1 and _status_counts(outbox).get("inflight") == 1
    second = await uploader.pump_session("s1")
    assert second.acked == 1 and _status_counts(outbox).get("acked") == 1


@pytest.mark.asyncio
async def test_unknown_reason_retries_until_max_attempts(outbox: OutboxStore) -> None:
    await outbox.enqueue(_block(0))  # type: ignore[arg-type]
    alerts: list[str] = []
    client = make_client(
        {
            "/api/v1/sessions/s1/data/": lambda _r: httpx.Response(
                200, json=_receipt(rejected=[{"seq": 0, "reason": "weird"}])
            )
        }
    )
    uploader = Uploader(client, outbox, max_attempts=2, on_alert=alerts.append)
    for _ in range(3):
        await uploader.pump_session("s1")
    # 3e passage : attempts atteint la borne → rejet définitif (conservé).
    assert _status_counts(outbox).get("rejected") == 1
    assert any("rejeté définitivement" in a for a in alerts)


@pytest.mark.asyncio
async def test_conflict_409_quarantines_group(outbox: OutboxStore) -> None:
    for seq in range(2):
        await outbox.enqueue(_block(seq))  # type: ignore[arg-type]
    alerts: list[str] = []
    client = make_client(
        {
            "/api/v1/sessions/s1/data/": lambda _r: httpx.Response(
                409, json={"error": {"code": "content_conflict", "message": "bloc différent"}}
            )
        }
    )
    uploader = Uploader(client, outbox, on_alert=alerts.append)
    result = await uploader.pump_session("s1")

    assert result.quarantined == 2
    counts = _status_counts(outbox)
    assert counts.get("rejected") == 2 and counts.get("acked", 0) == 0
    assert any("quarantaine" in a for a in alerts)


# -- erreurs transitoires ----------------------------------------------------


@pytest.mark.asyncio
async def test_rate_limited_stops_early(outbox: OutboxStore) -> None:
    await outbox.enqueue(_block(0))  # type: ignore[arg-type]
    client = make_client(
        {
            "/api/v1/sessions/s1/data/": lambda _r: httpx.Response(
                429,
                headers={"Retry-After": "5"},
                json={"error": {"code": "rate_limited"}},
            )
        }
    )
    result = await Uploader(client, outbox).pump_session("s1")
    assert result.stopped_early is True
    assert _status_counts(outbox).get("inflight") == 1


@pytest.mark.asyncio
async def test_network_error_then_recovery(outbox: OutboxStore) -> None:
    """Coupure réseau pendant l'envoi : rien de perdu, reprise ordonnée."""
    for seq in range(2):
        await outbox.enqueue(_block(seq))  # type: ignore[arg-type]
    outage = {"active": True}

    def data(request: httpx.Request) -> httpx.Response:
        if outage["active"]:
            raise httpx.ConnectError("backend injoignable")
        payload = json.loads(gzip.decompress(request.content))
        seqs = [int(b["sequence_number"]) for b in payload]
        return httpx.Response(200, json=_receipt(received=seqs, next_expected=max(seqs) + 1))

    client = make_client({"/api/v1/sessions/s1/data/": data})
    uploader = Uploader(client, outbox)
    first = await uploader.pump_session("s1")
    assert first.stopped_early is True and _status_counts(outbox).get("inflight") == 2

    outage["active"] = False
    second = await uploader.pump_session("s1")
    assert second.acked == 2 and _status_counts(outbox).get("acked") == 2


@pytest.mark.asyncio
async def test_next_expected_mismatch_alerts(outbox: OutboxStore) -> None:
    await outbox.enqueue(_block(0))  # type: ignore[arg-type]
    alerts: list[str] = []
    client = make_client(
        {
            "/api/v1/sessions/s1/data/": lambda _r: httpx.Response(
                200, json=_receipt(received=[0], next_expected=7)
            )
        }
    )
    await Uploader(client, outbox, on_alert=alerts.append).pump_session("s1")
    assert any("décalage" in a for a in alerts)


# -- limites et boucle -------------------------------------------------------


@pytest.mark.asyncio
async def test_limits_from_protocol(outbox: OutboxStore) -> None:
    for seq in range(3):
        await outbox.enqueue(_block(seq))  # type: ignore[arg-type]
    sizes: list[int] = []

    def data(request: httpx.Request) -> httpx.Response:
        payload = json.loads(gzip.decompress(request.content))
        sizes.append(len(payload))
        seqs = [int(b["sequence_number"]) for b in payload]
        return httpx.Response(200, json=_receipt(received=seqs))

    client = make_client(
        {
            "/api/v1/protocol/": lambda _r: httpx.Response(200, json=_protocol(max_blocks=2)),
            "/api/v1/sessions/s1/data/": data,
        }
    )
    uploader = Uploader(client, outbox)
    await uploader.pump_session("s1")
    await uploader.pump_session("s1")
    assert sizes == [2, 1]
    assert _status_counts(outbox).get("acked") == 3


@pytest.mark.asyncio
async def test_run_loop_pumps_until_stop(outbox: OutboxStore) -> None:
    for seq in range(2):
        await outbox.enqueue(_block(seq))  # type: ignore[arg-type]
    client = make_client(
        {
            "/api/v1/protocol/": lambda _r: httpx.Response(200, json=_protocol()),
            "/api/v1/sessions/s1/data/": lambda _r: httpx.Response(
                200, json=_receipt(received=[0, 1])
            ),
        }
    )
    stop = asyncio.Event()
    uploader = Uploader(client, outbox, poll_interval=0.05)
    task = asyncio.create_task(uploader.run(stop))
    for _ in range(200):
        if (_status_counts(outbox).get("acked") or 0) == 2:
            break
        await asyncio.sleep(0.01)
    stop.set()
    await task
    assert _status_counts(outbox).get("acked") == 2


@pytest.mark.asyncio
async def test_reauth_required_skips_sending(outbox: OutboxStore) -> None:
    await outbox.enqueue(_block(0))  # type: ignore[arg-type]
    posts = {"n": 0}

    def data(_request: httpx.Request) -> httpx.Response:
        posts["n"] += 1
        return httpx.Response(200, json=_receipt(received=[0]))

    client = make_client({"/api/v1/sessions/s1/data/": data})
    manager = ConnectionManager(client)
    manager.record_failure(AuthRequired("401"))
    uploader = Uploader(client, outbox, connection=manager)
    result = await uploader.pump_session("s1")
    assert posts["n"] == 0 and _status_counts(outbox).get("inflight", 0) == 0

    manager.reset_reauth()
    result = await uploader.pump_session("s1")
    assert posts["n"] == 1 and result.acked == 1


# -- rétention / purge -------------------------------------------------------


def _stats(missing: list[int] | None = None, device: str = "d1") -> dict[str, object]:
    return {
        "devices": [
            {
                "device_id": device,
                "data_type": "emg_raw",
                "blocks_received": 2,
                "last_sequence": 1,
                "missing_sequences": missing or [],
            }
        ]
    }


@pytest.mark.asyncio
async def test_verify_and_purge_only_when_complete(outbox: OutboxStore) -> None:
    for seq in range(2):
        await outbox.enqueue(_block(seq))  # type: ignore[arg-type]
    client = make_client(
        {
            "/api/v1/sessions/s1/data/": lambda _r: httpx.Response(
                200, json=_receipt(received=[0, 1])
            ),
            "/api/v1/sessions/s1/ingestion/": lambda _r: httpx.Response(200, json=_stats()),
        }
    )
    uploader = Uploader(client, outbox)
    await uploader.pump_session("s1")
    result = await uploader.verify_and_purge("s1")
    assert result.purged == 2 and result.missing_sequences == []
    assert _status_counts(outbox).get("acked", 0) == 0


@pytest.mark.asyncio
async def test_verify_and_purge_holds_on_missing(outbox: OutboxStore) -> None:
    for seq in range(2):
        await outbox.enqueue(_block(seq))  # type: ignore[arg-type]
    alerts: list[str] = []
    client = make_client(
        {
            "/api/v1/sessions/s1/data/": lambda _r: httpx.Response(
                200, json=_receipt(received=[0], rejected=[{"seq": 1, "reason": "busy"}])
            ),
            "/api/v1/sessions/s1/ingestion/": lambda _r: httpx.Response(
                200, json=_stats(missing=[1])
            ),
        }
    )
    uploader = Uploader(client, outbox, on_alert=alerts.append)
    await uploader.pump_session("s1")
    result = await uploader.verify_and_purge("s1")
    assert result.purged == 0 and result.missing_sequences == [1]
    assert _status_counts(outbox).get("acked") == 1  # rien n'a été purgé
    assert any("manquante" in a for a in alerts)
