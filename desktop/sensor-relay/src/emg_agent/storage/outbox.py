"""Outbox SQLite (P05) — persistance locale avant envoi.

Un bloc est écrit dans l'outbox avant tout envoi réseau (P07) et n'est supprimé
qu'après accusé et vérification de fin de séance. Les accès SQLite passent par
un exécuteur dédié afin de ne jamais bloquer la boucle asyncio.

L'outbox implémente à la fois :class:`~emg_agent.protocol.sequence.SequenceStore`
(compteurs de séquence persistés) et :class:`~emg_agent.buffer.sink.BlockSink`
(``write`` = ``enqueue``), ce qui permet de la brancher directement sur le
:class:`~emg_agent.pipeline.RecordingPipeline` comme store de séquences et comme
sink.
"""

from __future__ import annotations

import asyncio
import contextlib
import gzip
import json
import os
import sqlite3
import threading
from collections.abc import Callable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, TypeVar

from emg_agent.protocol.models import Block
from emg_agent.protocol.sequence import SequenceStore, StreamKey, _normalize_data_type

T = TypeVar("T")

#: Version de schéma (``PRAGMA user_version``).
_SCHEMA_VERSION = 1

#: Bytes encore à envoyer (quota spool) : ``IN (…)`` et non ``!= 'acked'``,
#: car SQLite ne fait pas de plage indexée avec ``!=`` → scan complet.
_UNACKED_SIZE_SQL = (
    "SELECT COALESCE(SUM(LENGTH(payload)), 0) FROM outbox "
    "WHERE status IN ('pending','inflight','rejected')"
)

#: Taille de lot par défaut pour ``claim_batch``.
DEFAULT_CLAIM_MAX_BLOCKS = 50


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _block_n_samples(block: Block) -> int:
    if not block.channels:
        return 0
    return len(block.channels[0].samples)


def default_db_path() -> Path:
    """Chemin par défaut de la base outbox (dossier de données utilisateur)."""
    from emg_agent import paths

    return paths.data_dir() / "agent.db"


@dataclass(frozen=True, slots=True)
class OutboxBlock:
    """Entrée d'outbox retournée par ``claim_batch``."""

    id: int
    session_id: str
    device_id: str
    data_type: str
    sequence_number: int
    payload: bytes
    n_samples: int
    attempts: int


@dataclass(frozen=True, slots=True)
class PendingStats:
    """Statistiques des blocs en attente d'envoi."""

    pending_blocks: int
    pending_samples: int
    pending_bytes: int
    inflight_blocks: int
    rejected_blocks: int
    acked_blocks: int
    sessions_with_unsent: list[str]


class OutboxFullError(RuntimeError):
    """Le spool a atteint son quota : aucune donnée ne doit être perdue."""


class OutboxStore(SequenceStore):
    """Stockage local SQLite (outbox + compteurs de séquence).

    Toutes les opérations SQLite synchrones sont exécutées dans un exécuteur
    mono-thread dédié. Les méthodes ``async_*``/``write`` les délèguent via
    :func:`asyncio.to_thread`-like sur cet exécuteur pour ne pas bloquer la
    boucle asyncio.
    """

    def __init__(
        self,
        db_path: str | Path,
        *,
        spool_max_mb: int = 2048,
        spool_warn_ratio: float = 0.8,
    ) -> None:
        self.db_path = Path(db_path)
        self.spool_max_mb = spool_max_mb
        self.spool_warn_ratio = spool_warn_ratio
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="outbox-db")
        self._closed = False
        self._lock = threading.RLock()
        # Connexion permanente (WAL), ouverte dans ``_init_db``.
        self._keeper: sqlite3.Connection | None = None
        # Initialisation synchrone (constructeur appelé hors boucle ou via to_thread).
        self._run_sync(self._init_db)

    # ------------------------------------------------------------------
    # Exécution dans le thread dédié
    # ------------------------------------------------------------------

    def _run_sync(self, fn: Callable[[], T]) -> T:
        with self._lock:
            if self._closed:
                raise RuntimeError("OutboxStore fermé")
        # Exécuter dans le thread de l'exécuteur (mono-thread) pour sérialiser.
        future = self._executor.submit(fn)
        return future.result()

    async def _run(self, fn: Callable[[], T]) -> T:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._executor, fn)

    # ------------------------------------------------------------------
    # Initialisation / schéma / migrations
    # ------------------------------------------------------------------

    def _ensure_private_dir(self) -> None:
        directory = self.db_path.parent
        directory.mkdir(parents=True, exist_ok=True)
        with contextlib.suppress(OSError):
            os.chmod(directory, 0o700)

    def _connect(self) -> sqlite3.Connection:
        self._ensure_private_dir()
        conn = sqlite3.connect(
            self.db_path,
            timeout=30.0,
            isolation_level=None,  # autocommit, on gère les transactions
            check_same_thread=False,
        )
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=30000")
        return conn

    def _ensure_private_file(self) -> None:
        if self.db_path.exists():
            with contextlib.suppress(OSError):
                os.chmod(self.db_path, 0o600)
        for suffix in ("-wal", "-shm"):
            sidecar = Path(str(self.db_path) + suffix)
            if sidecar.exists():
                with contextlib.suppress(OSError):
                    os.chmod(sidecar, 0o600)

    def _init_db(self) -> None:
        self._ensure_private_dir()
        conn = self._connect()
        try:
            self._migrate(conn)
        except Exception:
            conn.close()
            raise
        # On garde une connexion ouverte pour la vie du store : la fermeture
        # de la *dernière* connexion WAL déclenche un checkpoint coûteux
        # (mesuré 200-400 ms par écriture sur certains disques). Avec le
        # keeper, les connexions par opération ferment sans checkpoint.
        self._reconcile_acked_counters(conn)
        self._keeper = conn
        self._ensure_private_file()

    def _migrate(self, conn: sqlite3.Connection) -> None:
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if version > _SCHEMA_VERSION:
            raise RuntimeError(
                f"Schéma outbox plus récent ({version}) que supporté ({_SCHEMA_VERSION})"
            )
        if version < 1:
            self._migrate_v1(conn)
        conn.execute(f"PRAGMA user_version={_SCHEMA_VERSION}")

    def _migrate_v1(self, conn: sqlite3.Connection) -> None:
        conn.executescript(
            """
            BEGIN;
            CREATE TABLE IF NOT EXISTS local_sessions (
                local_id TEXT PRIMARY KEY,
                server_id TEXT,
                athlete_id TEXT,
                state TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sequence_counters (
                session_id TEXT NOT NULL,
                device_id TEXT NOT NULL,
                data_type TEXT NOT NULL,
                next_sequence INTEGER NOT NULL,
                PRIMARY KEY (session_id, device_id, data_type)
            );

            CREATE TABLE IF NOT EXISTS outbox (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                device_id TEXT NOT NULL,
                data_type TEXT NOT NULL,
                sequence_number INTEGER NOT NULL,
                payload BLOB NOT NULL,
                n_samples INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                attempts INTEGER NOT NULL DEFAULT 0,
                last_error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE (session_id, device_id, data_type, sequence_number)
            );
            CREATE INDEX IF NOT EXISTS idx_outbox_status_session_seq
                ON outbox (status, session_id, sequence_number);
            CREATE INDEX IF NOT EXISTS idx_outbox_session_status
                ON outbox (session_id, status);

            CREATE TABLE IF NOT EXISTS annotations_outbox (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                payload BLOB NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                attempts INTEGER NOT NULL DEFAULT 0,
                last_error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS kv (
                key TEXT PRIMARY KEY,
                value TEXT
            );
            COMMIT;
            """
        )

    # ------------------------------------------------------------------
    # SequenceStore (P02)
    # ------------------------------------------------------------------

    def load(self, key: StreamKey) -> int | None:
        """Dernier numéro délivré pour le flux, ou ``None`` s'il est neuf."""

        def _op() -> int | None:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT next_sequence FROM sequence_counters "
                    "WHERE session_id=? AND device_id=? AND data_type=?",
                    (key.session_id, key.device_id, key.data_type),
                ).fetchone()
                if row is None:
                    # Compat: déduire depuis l'outbox si compteur absent.
                    row2 = conn.execute(
                        "SELECT MAX(sequence_number) AS m FROM outbox "
                        "WHERE session_id=? AND device_id=? AND data_type=?",
                        (key.session_id, key.device_id, key.data_type),
                    ).fetchone()
                    if row2 is None or row2["m"] is None:
                        return None
                    return int(row2["m"])
                next_seq = int(row[0])
                return None if next_seq <= 0 else next_seq - 1
            finally:
                conn.close()

        return self._run_sync(_op)

    def save(self, key: StreamKey, sequence_number: int) -> None:
        """Persiste le dernier numéro délivré (monotone)."""

        def _op() -> None:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                self._upsert_counter(
                    conn, key.session_id, key.device_id, key.data_type, sequence_number
                )
                conn.execute("COMMIT")
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

        self._run_sync(_op)

    @staticmethod
    def _upsert_counter(
        conn: sqlite3.Connection,
        session_id: str,
        device_id: str,
        data_type: str,
        delivered_sequence: int,
    ) -> None:
        """Met à jour ``next_sequence`` (prochain à allouer) de façon monotone."""
        next_seq = delivered_sequence + 1
        conn.execute(
            """
            INSERT INTO sequence_counters (session_id, device_id, data_type, next_sequence)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(session_id, device_id, data_type)
            DO UPDATE SET next_sequence = MAX(
                sequence_counters.next_sequence, excluded.next_sequence
            )
            """,
            (session_id, device_id, data_type, next_seq),
        )

    # ------------------------------------------------------------------
    # BlockSink (P04) / enqueue
    # ------------------------------------------------------------------

    async def write(self, block: Block) -> None:
        """Sink async : persiste le bloc (écrire avant d'envoyer)."""
        await self.enqueue(block)

    async def enqueue(self, block: Block) -> int:
        """Persiste un bloc et met à jour le compteur dans la même transaction."""

        def _op() -> int:
            return self._enqueue_sync(block)

        return await self._run(_op)

    # ------------------------------------------------------------------
    # Compteurs acked (kv) — O(1) au lieu d'un scan des lignes acked
    # ------------------------------------------------------------------

    def _reconcile_acked_counters(self, conn: sqlite3.Connection) -> None:
        """Recalcule les compteurs de blocs acked par séance à l'ouverture.

        Un seul scan O(n) par ouverture du store (négligeable au démarrage) ;
        ensuite chaque ``mark_acked``/``purge_acked`` met le compteur à jour
        dans sa transaction, et ``pending_stats`` devient O(1).
        """
        conn.execute("DELETE FROM kv WHERE key LIKE 'acked_count:%'")
        conn.execute(
            "INSERT INTO kv (key, value) "
            "SELECT ? || session_id, CAST(COUNT(*) AS TEXT) "
            "FROM outbox WHERE status='acked' GROUP BY session_id",
            ("acked_count:",),
        )

    def _bump_acked_counter(self, conn: sqlite3.Connection, session_id: str, delta: int) -> None:
        key = f"acked_count:{session_id}"
        if delta > 0:
            conn.execute(
                "INSERT INTO kv (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET "
                "value = CAST(value AS INTEGER) + excluded.value",
                (key, str(delta)),
            )
            return
        row = conn.execute("SELECT value FROM kv WHERE key=?", (key,)).fetchone()
        if row is None:
            return  # absente : recréée par la réconciliation à l'ouverture
        new = max(int(row[0]) + delta, 0)
        if new == 0:
            conn.execute("DELETE FROM kv WHERE key=?", (key,))
        else:
            conn.execute("UPDATE kv SET value=? WHERE key=?", (str(new), key))

    def _acked_count_unlocked(self, conn: sqlite3.Connection, session_id: str | None) -> int:
        if session_id is not None:
            row = conn.execute(
                "SELECT value FROM kv WHERE key=?", (f"acked_count:{session_id}",)
            ).fetchone()
            return int(row[0]) if row else 0
        row = conn.execute(
            "SELECT COALESCE(SUM(CAST(value AS INTEGER)), 0) FROM kv WHERE key LIKE 'acked_count:%'"
        ).fetchone()
        return int(row[0]) if row else 0

    def _size_bytes_unlocked(self, conn: sqlite3.Connection) -> int:
        # Garde-fou : voir ``_UNACKED_SIZE_SQL`` — un ``!= 'acked'`` ici serait
        # un scan complet à chaque enqueue (mesuré ~13 ms à 60 k lignes acked).
        row = conn.execute(_UNACKED_SIZE_SQL).fetchone()
        return int(row[0]) if row else 0

    def _enqueue_sync(self, block: Block) -> int:
        payload = gzip.compress(
            json.dumps(block.to_wire(), separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        )
        data_type = _normalize_data_type(block.data_type)
        now = _utc_now_iso()
        n_samples = _block_n_samples(block)
        session_id = block.session_id
        device_id = block.device_id
        seq = int(block.sequence_number)

        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            # Vérifier quota avant insertion (refus sans perte : pas d'insertion).
            if self.spool_max_mb > 0:
                current = self._size_bytes_unlocked(conn)
                limit = self.spool_max_mb * 1024 * 1024
                if current + len(payload) > limit:
                    raise OutboxFullError(
                        f"Spool plein ({current + len(payload)} > {limit} octets) : "
                        "impossible d'enregistrer le bloc sans perte"
                    )
            cur = conn.execute(
                """
                INSERT INTO outbox (
                    session_id, device_id, data_type, sequence_number,
                    payload, n_samples, status, attempts, last_error,
                    created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, NULL, ?, ?)
                """,
                (session_id, device_id, data_type, seq, payload, n_samples, now, now),
            )
            # Même transaction : compteur >= numéro du bloc (prochaine séquence).
            self._upsert_counter(conn, session_id, device_id, data_type, seq)
            conn.execute("COMMIT")
            assert cur.lastrowid is not None
            rowid = int(cur.lastrowid)
        except sqlite3.IntegrityError:
            conn.execute("ROLLBACK")
            # Idempotence locale : si le bloc existe déjà, ne pas échouer.
            row = conn.execute(
                "SELECT id FROM outbox "
                "WHERE session_id=? AND device_id=? AND data_type=? AND sequence_number=?",
                (session_id, device_id, data_type, seq),
            ).fetchone()
            if row is None:
                raise
            rowid = int(row[0])
        except Exception:
            conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()
        self._ensure_private_file()
        return rowid

    # ------------------------------------------------------------------
    # Claim / ack / reject / release / purge
    # ------------------------------------------------------------------

    async def claim_batch(
        self,
        session_id: str,
        max_blocks: int = DEFAULT_CLAIM_MAX_BLOCKS,
        max_bytes: int | None = None,
    ) -> list[OutboxBlock]:
        def _op() -> list[OutboxBlock]:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                rows = conn.execute(
                    """
                    SELECT id, session_id, device_id, data_type, sequence_number,
                           payload, n_samples, attempts
                    FROM outbox
                    WHERE session_id=? AND status='pending'
                    ORDER BY sequence_number ASC, id ASC
                    """,
                    (session_id,),
                ).fetchall()
                selected: list[OutboxBlock] = []
                total = 0
                ids: list[int] = []
                for r in rows:
                    if len(selected) >= max_blocks:
                        break
                    payload = bytes(r["payload"])
                    size = len(payload)
                    if max_bytes is not None and selected and total + size > max_bytes:
                        break
                    total += size
                    selected.append(
                        OutboxBlock(
                            id=int(r["id"]),
                            session_id=str(r["session_id"]),
                            device_id=str(r["device_id"]),
                            data_type=str(r["data_type"]),
                            sequence_number=int(r["sequence_number"]),
                            payload=payload,
                            n_samples=int(r["n_samples"]),
                            attempts=int(r["attempts"]),
                        )
                    )
                    ids.append(int(r["id"]))
                if ids:
                    now = _utc_now_iso()
                    conn.executemany(
                        "UPDATE outbox SET status='inflight', attempts=attempts+1, "
                        "updated_at=? WHERE id=?",
                        [(now, i) for i in ids],
                    )
                conn.execute("COMMIT")
                return selected
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

        return await self._run(_op)

    async def mark_acked(
        self, session_id_or_seqs: str | list[int], seqs: list[int] | None = None
    ) -> int:
        if seqs is None:
            session_id = None
            seq_list = (
                list(session_id_or_seqs)
                if isinstance(session_id_or_seqs, list)
                else [int(session_id_or_seqs)]
            )
        else:
            session_id = str(session_id_or_seqs)
            seq_list = list(seqs)
        if not seq_list:
            return 0

        def _op() -> int:
            conn = self._connect()
            try:
                now = _utc_now_iso()
                placeholders = ",".join("?" for _ in seq_list)
                conn.execute("BEGIN IMMEDIATE")
                if session_id is not None:
                    cur = conn.execute(
                        f"UPDATE outbox SET status='acked', updated_at=? "
                        f"WHERE session_id=? AND sequence_number IN ({placeholders}) "
                        f"AND status IN ('inflight','pending')",
                        [now, session_id, *seq_list],
                    )
                    acked = int(cur.rowcount)
                    if acked:
                        self._bump_acked_counter(conn, session_id, acked)
                else:
                    # Par séance : chaque UPDATE reste un seek indexé (sans
                    # session_id, ``sequence_number IN (…)`` scannerait tout).
                    sessions = [
                        str(r[0])
                        for r in conn.execute(
                            "SELECT DISTINCT session_id FROM outbox "
                            "WHERE status IN ('inflight','pending')"
                        ).fetchall()
                    ]
                    acked = 0
                    for sid in sessions:
                        cur = conn.execute(
                            f"UPDATE outbox SET status='acked', updated_at=? "
                            f"WHERE session_id=? AND sequence_number IN ({placeholders}) "
                            f"AND status IN ('inflight','pending')",
                            [now, sid, *seq_list],
                        )
                        n = int(cur.rowcount)
                        if n:
                            self._bump_acked_counter(conn, sid, n)
                        acked += n
                conn.execute("COMMIT")
                return acked
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

        return await self._run(_op)

    async def mark_rejected(
        self, session_id_or_seq: str | int, seq_or_reason: int | str, reason: str | None = None
    ) -> int:
        if reason is None:
            session_id = None
            seq = int(session_id_or_seq)
            reason_str = str(seq_or_reason)
        else:
            session_id = str(session_id_or_seq)
            seq = int(seq_or_reason)
            reason_str = reason

        def _op() -> int:
            conn = self._connect()
            try:
                now = _utc_now_iso()
                base = (
                    "UPDATE outbox SET status='rejected', last_error=?, updated_at=? "
                    "WHERE sequence_number=? AND status IN ('inflight','pending')"
                )
                if session_id is None:
                    cur = conn.execute(base, (reason_str, now, seq))
                else:
                    cur = conn.execute(
                        base.replace(
                            "WHERE sequence_number=?",
                            "WHERE session_id=? AND sequence_number=?",
                        ),
                        (reason_str, now, session_id, seq),
                    )
                return int(cur.rowcount)
            finally:
                conn.close()

        return await self._run(_op)

    async def reject_session(self, session_id: str, reason: str) -> int:
        """Rejette tous les blocs ``pending``/``inflight`` d'une séance (perte déclarée)."""

        def _op() -> int:
            conn = self._connect()
            try:
                now = _utc_now_iso()
                cur = conn.execute(
                    "UPDATE outbox SET status='rejected', last_error=?, updated_at=? "
                    "WHERE session_id=? AND status IN ('inflight','pending')",
                    (reason, now, session_id),
                )
                return int(cur.rowcount)
            finally:
                conn.close()

        return await self._run(_op)

    async def release_inflight(self, session_id: str | None = None) -> int:
        """Remet les blocs ``inflight`` en ``pending`` (reprise après crash/redémarrage)."""

        def _op() -> int:
            conn = self._connect()
            try:
                now = _utc_now_iso()
                if session_id is None:
                    cur = conn.execute(
                        "UPDATE outbox SET status='pending', updated_at=? WHERE status='inflight'",
                        (now,),
                    )
                else:
                    cur = conn.execute(
                        "UPDATE outbox SET status='pending', updated_at=? "
                        "WHERE status='inflight' AND session_id=?",
                        (now, session_id),
                    )
                return int(cur.rowcount)
            finally:
                conn.close()

        return await self._run(_op)

    async def pending_stats(self, session_id: str | None = None) -> PendingStats:
        def _op() -> PendingStats:
            conn = self._connect()
            try:

                def count(status: str) -> int:
                    if session_id is not None:
                        row = conn.execute(
                            "SELECT COUNT(*) FROM outbox WHERE session_id=? AND status=?",
                            (session_id, status),
                        ).fetchone()
                    else:
                        row = conn.execute(
                            "SELECT COUNT(*) FROM outbox WHERE status=?", (status,)
                        ).fetchone()
                    return int(row[0]) if row else 0

                sel = (
                    "SELECT COUNT(*), COALESCE(SUM(n_samples),0), "
                    "COALESCE(SUM(LENGTH(payload)),0) FROM outbox"
                )
                if session_id is not None:
                    prow = conn.execute(
                        sel + " WHERE session_id=? AND status='pending'",
                        (session_id,),
                    ).fetchone()
                    unsent = conn.execute(
                        "SELECT DISTINCT session_id FROM outbox "
                        "WHERE session_id=? AND status IN ('pending','inflight')",
                        (session_id,),
                    ).fetchall()
                else:
                    prow = conn.execute(sel + " WHERE status='pending'").fetchone()
                    unsent = conn.execute(
                        "SELECT DISTINCT session_id FROM outbox "
                        "WHERE status IN ('pending','inflight') ORDER BY session_id"
                    ).fetchall()

                return PendingStats(
                    pending_blocks=int(prow[0]) if prow else 0,
                    pending_samples=int(prow[1]) if prow else 0,
                    pending_bytes=int(prow[2]) if prow else 0,
                    inflight_blocks=count("inflight"),
                    rejected_blocks=count("rejected"),
                    # Compteur kv (O(1)) : un COUNT(*) des lignes acked serait
                    # O(n) et ``pending_stats`` est appelée toutes les 0,25 s.
                    acked_blocks=self._acked_count_unlocked(conn, session_id),
                    sessions_with_unsent=[str(r[0]) for r in unsent],
                )
            finally:
                conn.close()

        return await self._run(_op)

    async def purge_acked(self, session_id: str) -> int:
        """Supprime les blocs acquittés d'une séance (après vérification fin de séance)."""

        def _op() -> int:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                cur = conn.execute(
                    "DELETE FROM outbox WHERE session_id=? AND status='acked'", (session_id,)
                )
                n = int(cur.rowcount)
                if n:
                    self._bump_acked_counter(conn, session_id, -n)
                conn.execute("COMMIT")
                return n
            except Exception:
                conn.execute("ROLLBACK")
                raise
            finally:
                conn.close()

        return await self._run(_op)

    async def size_bytes(self) -> int:
        """Taille occupée par les blocs non purgés (payloads)."""

        def _op() -> int:
            conn = self._connect()
            try:
                return self._size_bytes_unlocked(conn)
            finally:
                conn.close()

        return await self._run(_op)

    async def sessions_with_unsent_blocks(self) -> list[str]:
        """Séances ayant des blocs non envoyés (requête indexée, sans compter
        les lignes ``acked`` : la boucle d'envoi l'appelle à haute fréquence et
        les acquittés s'accumulent jusqu'à la purge de fin de séance)."""

        def _op() -> list[str]:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT DISTINCT session_id FROM outbox "
                    "WHERE status IN ('pending','inflight') ORDER BY session_id"
                ).fetchall()
                return [str(r[0]) for r in rows]
            finally:
                conn.close()

        return await self._run(_op)

    # ------------------------------------------------------------------
    # Sessions locales / kv (utilitaires P05+)
    # ------------------------------------------------------------------

    async def upsert_local_session(
        self,
        local_id: str,
        *,
        server_id: str | None = None,
        athlete_id: str | None = None,
        state: str | None = None,
    ) -> None:
        def _op() -> None:
            conn = self._connect()
            try:
                now = _utc_now_iso()
                conn.execute(
                    """
                    INSERT INTO local_sessions (
                        local_id, server_id, athlete_id, state, created_at, updated_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(local_id) DO UPDATE SET
                        server_id=COALESCE(excluded.server_id, local_sessions.server_id),
                        athlete_id=COALESCE(excluded.athlete_id, local_sessions.athlete_id),
                        state=COALESCE(excluded.state, local_sessions.state),
                        updated_at=excluded.updated_at
                    """,
                    (local_id, server_id, athlete_id, state, now, now),
                )
            finally:
                conn.close()

        await self._run(_op)

    async def get_local_session(self, local_id: str) -> dict[str, Any] | None:
        """Ligne ``local_sessions`` (état persisté P08), ou ``None``."""

        def _op() -> dict[str, Any] | None:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT local_id, server_id, athlete_id, state, created_at, updated_at "
                    "FROM local_sessions WHERE local_id=?",
                    (local_id,),
                ).fetchone()
                return dict(row) if row is not None else None
            finally:
                conn.close()

        return await self._run(_op)

    async def list_local_sessions(
        self, states: Sequence[str] | None = None
    ) -> list[dict[str, Any]]:
        """Séances locales, optionnellement filtrées par état (reprise P08)."""

        def _op() -> list[dict[str, Any]]:
            conn = self._connect()
            try:
                if states is None:
                    rows = conn.execute(
                        "SELECT local_id, server_id, athlete_id, state, created_at, updated_at "
                        "FROM local_sessions ORDER BY updated_at"
                    ).fetchall()
                else:
                    placeholders = ",".join("?" for _ in states)
                    rows = conn.execute(
                        f"SELECT local_id, server_id, athlete_id, state, created_at, updated_at "
                        f"FROM local_sessions WHERE state IN ({placeholders}) ORDER BY updated_at",
                        tuple(states),
                    ).fetchall()
                return [dict(row) for row in rows]
            finally:
                conn.close()

        return await self._run(_op)

    async def get_kv(self, key: str) -> str | None:
        """Valeur du store ``kv`` (contextes de séance P08), ou ``None``."""

        def _op() -> str | None:
            conn = self._connect()
            try:
                row = conn.execute("SELECT value FROM kv WHERE key=?", (key,)).fetchone()
                return row[0] if row is not None else None
            finally:
                conn.close()

        return await self._run(_op)

    async def set_kv(self, key: str, value: str | None) -> None:
        """Écrit (ou supprime si ``None``) une clé du store ``kv``."""

        def _op() -> None:
            conn = self._connect()
            try:
                if value is None:
                    conn.execute("DELETE FROM kv WHERE key=?", (key,))
                else:
                    conn.execute(
                        "INSERT INTO kv (key, value) VALUES (?, ?) "
                        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                        (key, value),
                    )
            finally:
                conn.close()

        await self._run(_op)

    # ------------------------------------------------------------------
    # Quotas / disque
    # ------------------------------------------------------------------

    def quota_status(self, current_bytes: int) -> str:
        """Retourne 'ok', 'warn' ou 'full' selon le remplissage."""
        if self.spool_max_mb <= 0:
            return "ok"
        limit = self.spool_max_mb * 1024 * 1024
        if current_bytes >= limit:
            return "full"
        if current_bytes >= int(limit * self.spool_warn_ratio):
            return "warn"
        return "ok"

    @staticmethod
    def check_disk_space(path: Path, min_free_bytes: int = 100 * 1024 * 1024) -> tuple[bool, int]:
        """Vérifie l'espace disque disponible sur le volume de ``path``."""
        target = path if path.exists() else path.parent
        try:
            stat = os.statvfs(target)
            free = stat.f_bavail * stat.f_frsize
        except OSError:
            return True, -1
        return free >= min_free_bytes, int(free)

    # ------------------------------------------------------------------
    # File d'annotations (P08 marqueurs) — mêmes garanties de reprise que les blocs
    # ------------------------------------------------------------------

    async def enqueue_annotation(self, session_id: str, payload: dict[str, Any]) -> int:
        """Persiste une annotation en attente d'envoi (écrit avant d'envoyer)."""

        def _op() -> int:
            conn = self._connect()
            try:
                now = _utc_now_iso()
                cur = conn.execute(
                    "INSERT INTO annotations_outbox "
                    "(session_id, payload, status, attempts, created_at, updated_at) "
                    "VALUES (?, ?, 'pending', 0, ?, ?)",
                    (
                        session_id,
                        json.dumps(payload, sort_keys=True).encode("utf-8"),
                        now,
                        now,
                    ),
                )
                lastrowid = cur.lastrowid
                if lastrowid is None:
                    raise RuntimeError("Insertion d'annotation sans identifiant")
                return int(lastrowid)
            finally:
                conn.close()

        return await self._run(_op)

    async def claim_annotations(self, session_id: str, limit: int = 20) -> list[dict[str, Any]]:
        """Passé ``pending`` → ``inflight`` (dans l'ordre d'insertion)."""

        def _op() -> list[dict[str, Any]]:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT id, payload FROM annotations_outbox "
                    "WHERE session_id=? AND status='pending' ORDER BY id LIMIT ?",
                    (session_id, limit),
                ).fetchall()
                now = _utc_now_iso()
                for row in rows:
                    conn.execute(
                        "UPDATE annotations_outbox SET status='inflight', "
                        "attempts=attempts+1, updated_at=? WHERE id=?",
                        (now, int(row["id"])),
                    )
                return [
                    {"id": int(r["id"]), "payload": json.loads(r["payload"].decode("utf-8"))}
                    for r in rows
                ]
            finally:
                conn.close()

        return await self._run(_op)

    async def mark_annotation_done(
        self, annotation_id: int, *, rejected: bool = False, reason: str | None = None
    ) -> None:
        """Accusé (``acked``) ou rejet définitif (``rejected``) d'une annotation."""

        def _op() -> None:
            conn = self._connect()
            try:
                status = "rejected" if rejected else "acked"
                conn.execute(
                    "UPDATE annotations_outbox SET status=?, last_error=?, updated_at=? WHERE id=?",
                    (status, reason, _utc_now_iso(), annotation_id),
                )
            finally:
                conn.close()

        await self._run(_op)

    async def annotation_stats(self, session_id: str) -> tuple[int, int]:
        """``(en_attente, envoyés)`` : pending+inflight / acked+rejected."""

        def _op() -> tuple[int, int]:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT "
                    "SUM(CASE WHEN status IN ('pending','inflight') THEN 1 ELSE 0 END), "
                    "SUM(CASE WHEN status IN ('acked','rejected') THEN 1 ELSE 0 END) "
                    "FROM annotations_outbox WHERE session_id=?",
                    (session_id,),
                ).fetchone()
                return (int(row[0] or 0), int(row[1] or 0))
            finally:
                conn.close()

        return await self._run(_op)

    async def purge_annotations(self, session_id: str) -> int:
        """Supprime les annotations accusées (fin de séance vérifiée)."""

        def _op() -> int:
            conn = self._connect()
            try:
                cur = conn.execute(
                    "DELETE FROM annotations_outbox WHERE session_id=? AND status='acked'",
                    (session_id,),
                )
                return int(cur.rowcount)
            finally:
                conn.close()

        return await self._run(_op)

    # ------------------------------------------------------------------
    # Cycle de vie
    # ------------------------------------------------------------------

    async def startup_recover(self) -> dict[str, Any]:
        """Reprise au démarrage : libère les inflight et signale les séances à synchroniser."""
        released = await self.release_inflight()
        stats = await self.pending_stats()
        return {
            "released_inflight": released,
            "sessions_with_unsent": stats.sessions_with_unsent,
            "pending_blocks": stats.pending_blocks,
            "annotations_released": await self.release_annotation_inflight(),
        }

    async def release_annotation_inflight(self) -> int:
        """Reprend les annotations ``inflight`` (crash pendant l'envoi)."""

        def _op() -> int:
            conn = self._connect()
            try:
                cur = conn.execute(
                    "UPDATE annotations_outbox SET status='pending', updated_at=? "
                    "WHERE status='inflight'",
                    (_utc_now_iso(),),
                )
                return int(cur.rowcount)
            finally:
                conn.close()

        return await self._run(_op)

    def _close_keeper(self) -> None:
        keeper = self._keeper
        self._keeper = None
        if keeper is not None:
            with contextlib.suppress(Exception):
                keeper.close()

    async def aclose(self) -> None:
        with self._lock:
            if self._closed:
                return
            self._closed = True
        self._executor.shutdown(wait=True, cancel_futures=False)
        self._close_keeper()

    def close(self) -> None:
        with self._lock:
            if self._closed:
                return
            self._closed = True
        self._executor.shutdown(wait=True, cancel_futures=False)
        self._close_keeper()
