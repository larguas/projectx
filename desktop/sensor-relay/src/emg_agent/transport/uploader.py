"""P07 — Uploader : boucle d'envoi des blocs de l'outbox vers le backend.

- lots issus de ``claim_batch`` (nombre limité par ``/protocol/``) ;
- un envoi par flux ``(device_id, data_type)`` : les séquences sont alors
  uniques dans la requête, donc l'accusé à plat du serveur est non ambigu ;
- ``received`` + ``duplicates`` → acquittés ;
- ``rejected`` permanent → marqué ``rejected`` (conservé pour diagnostic)
  + alerte ; transitoire → réessai au passage suivant ;
- ``409`` contenu différent → quarantaine (``rejected``) + alerte ;
- ``next_expected`` : avertissement de resynchronisation en cas d'écart ;
- ``client_sent_at`` posé à chaque tentative.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import gzip
import json
import time
from collections.abc import Callable
from dataclasses import dataclass, field

import structlog

from emg_agent.monitoring.metrics import MetricsRegistry
from emg_agent.protocol.models import Block
from emg_agent.storage.outbox import OutboxBlock, OutboxStore
from emg_agent.transport.client import (
    BackendClient,
    BackendError,
    Conflict,
    NetworkError,
    ProtocolInfo,
    RateLimited,
    ServerError,
)
from emg_agent.transport.connection import ConnectionManager, ConnectionState

#: Raisons de rejet considérées comme permanentes (problème de contenu).
PERMANENT_REASONS: frozenset[str] = frozenset(
    {
        "checksum_mismatch",
        "invalid_content",
        "corrupt_block",
        "schema_violation",
        "unknown_session",
        "unknown_device",
    }
)

#: Préfixes de raisons également considérés comme permanents.
PERMANENT_PREFIXES: tuple[str, ...] = ("content_", "invalid_")


def is_permanent_rejection(reason: str, kind: str | None = None) -> bool:
    """Classement d'un rejet serveur : ``True`` si le bloc ne doit pas être renvoyé.

    L'indication explicite du serveur (``kind``) prime ; à défaut (contrat
    actuel sans ``kind``), la raison est analysée. Raison inconnue → transitoire
    ; la borne de tentatives évite une boucle infinie sur un défaut réel.
    """
    if kind == "transient":
        return False
    if kind == "permanent":
        return True
    return reason in PERMANENT_REASONS or reason.startswith(PERMANENT_PREFIXES)


@dataclass(slots=True)
class UploadResult:
    """Comptage d'un passage de la boucle d'envoi."""

    sent: int = 0
    acked: int = 0
    duplicates: int = 0
    rejected_permanent: int = 0
    transient_retries: int = 0
    quarantined: int = 0
    stopped_early: bool = False


@dataclass(slots=True)
class PurgeResult:
    """Résultat de la vérification de fin de séance avant purge."""

    purged: int
    missing_sequences: list[int] = field(default_factory=list)
    unsent_blocks: int = 0
    reason: str | None = None


class Uploader:
    """Boucle d'envoi outbox → ``POST /sessions/{id}/data/``.

    ``on_alert`` est appelé (synchrones) pour chaque alerte : rejet permanent,
    quarantaine 409, resynchronisation, perte déclarée.
    """

    def __init__(
        self,
        client: BackendClient,
        outbox: OutboxStore,
        *,
        max_attempts: int = 10,
        poll_interval: float = 2.0,
        on_alert: Callable[[str], None] | None = None,
        connection: ConnectionManager | None = None,
        metrics: MetricsRegistry | None = None,
    ) -> None:
        self._client = client
        self._outbox = outbox
        self._max_attempts = max_attempts
        self._poll_interval = poll_interval
        self._on_alert = on_alert or (lambda _message: None)
        self._connection = connection
        self._metrics = metrics
        self._limits: ProtocolInfo | None = None

    @property
    def limits(self) -> ProtocolInfo | None:
        """Limites issues de ``/protocol/`` (si déjà rafraîchies)."""
        return self._limits

    async def refresh_limits(self) -> ProtocolInfo:
        """Rafraîchit les limites d'ingestion depuis ``GET /protocol/``."""
        info = await self._client.protocol()
        self._limits = info
        return info

    async def pump_session(self, session_id: str) -> UploadResult:
        """Un passage complet sur la séance : réclame et envoie tous les lots."""
        logger = structlog.get_logger()
        result = UploadResult()
        if (
            self._connection is not None
            and self._connection.state is ConnectionState.REAUTH_REQUIRED
        ):
            return result  # Aucune requête tant que l'authentification n'est pas rétablie.
        # Réessais transitoires du passage précédent + reprise après crash.
        await self._outbox.release_inflight(session_id)
        if self._limits is None:
            try:
                await self.refresh_limits()
            except BackendError as exc:
                logger.warning("uploader.limites_indisponibles", erreur=str(exc))
        max_blocks = self._limits.limits.max_blocks_per_request if self._limits else 50
        claimed = await self._outbox.claim_batch(session_id, max_blocks=max_blocks)
        if not claimed:
            return result
        groups: dict[tuple[str, str], list[OutboxBlock]] = {}
        for entry in claimed:
            groups.setdefault((entry.device_id, entry.data_type), []).append(entry)
        for (device_id, data_type), entries in groups.items():
            await self._send_group(session_id, device_id, data_type, entries, result)
        logger.info(
            "uploader.passage",
            session_id=session_id,
            envoyes=result.sent,
            acquittes=result.acked,
            doublons=result.duplicates,
            rejetes_permanents=result.rejected_permanent,
            reessais=result.transient_retries,
            quarantaine=result.quarantined,
        )
        return result

    async def run(self, stop: asyncio.Event) -> None:
        """Boucle d'envoi jusqu'à ``stop`` (une passe sur toutes les séances)."""
        logger = structlog.get_logger()
        await self.refresh_limits()
        while not stop.is_set():
            try:
                sessions = await self._outbox.sessions_with_unsent_blocks()
            except Exception:  # base verrouillée : on réessaie au tour suivant
                logger.exception("uploader.statut_outbox")
                sessions = []
            for session_id in sessions:
                if stop.is_set():
                    break
                await self.pump_session(session_id)
            try:
                await asyncio.wait_for(stop.wait(), timeout=self._poll_interval)
            except TimeoutError:
                continue

    async def verify_and_purge(self, session_id: str) -> PurgeResult:
        """Vérification de fin de séance : purge uniquement si tout est reçu.

        Si le serveur déclare des séquences manquantes que le client possède
        encore (``pending``/``inflight``), elles seront renvoyées par la boucle
        : on ne purge pas tant qu'il reste des blocs non envoyés ou des trous.
        """
        logger = structlog.get_logger()
        stats = await self._client.ingestion_stats(session_id)
        missing: list[int] = sorted({seq for dev in stats.devices for seq in dev.missing_sequences})
        pending = await self._outbox.pending_stats(session_id)
        unsent = pending.pending_blocks + pending.inflight_blocks
        if missing:
            # La boucle renvoie les blocs que le client possède encore.
            logger.warning(
                "uploader.trous_declares",
                session_id=session_id,
                manquantes=missing[:32],
                blocs_en_attente=unsent,
            )
            self._on_alert(
                f"Séance {session_id} : le serveur déclare {len(missing)} "
                f"séquence(s) manquante(s) ; renvoi en cours."
            )
            return PurgeResult(
                purged=0, missing_sequences=missing, unsent_blocks=unsent, reason="trous"
            )
        if unsent:
            return PurgeResult(
                purged=0,
                missing_sequences=[],
                unsent_blocks=unsent,
                reason="envois_en_cours",
            )
        purged = await self._outbox.purge_acked(session_id)
        logger.info("uploader.purge", session_id=session_id, purgees=purged)
        return PurgeResult(purged=purged)

    def _report_failure(self, exc: BackendError) -> None:
        """Signale l'échec au Connection Manager (si présent)."""
        if self._connection is not None:
            self._connection.record_failure(exc)

    async def _send_group(
        self,
        session_id: str,
        device_id: str,
        data_type: str,
        entries: list[OutboxBlock],
        result: UploadResult,
    ) -> None:
        logger = structlog.get_logger()
        now = dt.datetime.now(dt.UTC)
        by_seq: dict[int, OutboxBlock] = {}
        blocks: list[Block] = []
        for entry in entries:
            wire = json.loads(gzip.decompress(entry.payload))
            block = Block.model_validate(wire).model_copy(update={"client_sent_at": now})
            by_seq[entry.sequence_number] = entry
            blocks.append(block)
        result.sent += len(blocks)
        batch_bytes = sum(len(entry.payload) for entry in entries)
        t0 = time.monotonic()
        try:
            receipt = await self._client.send_blocks(session_id, blocks)
        except Conflict as exc:
            # 409 : le backend répond — la connexion reste en ligne.
            # Contenu différent pour une séquence déjà reçue : quarantaine + alerte.
            for seq in by_seq:
                await self._outbox.mark_rejected(session_id, seq, f"conflict_409: {exc}")
            result.quarantined += len(blocks)
            self._on_alert(
                f"Séance {session_id} / {device_id} ({data_type}) : conflit de contenu "
                f"(409), {len(blocks)} bloc(s) mis en quarantaine."
            )
            return
        except RateLimited as exc:
            logger.warning(
                "uploader.rate_limited", session_id=session_id, retry_after=exc.retry_after
            )
            self._report_failure(exc)
            if self._metrics is not None:
                self._metrics.inc("upload_failures")
            result.stopped_early = True
            return
        except (NetworkError, ServerError) as exc:
            logger.warning("uploader.erreur_envoi", session_id=session_id, erreur=str(exc))
            self._report_failure(exc)
            if self._metrics is not None:
                self._metrics.inc("upload_failures")
            result.stopped_early = True
            return

        latency_ms = (time.monotonic() - t0) * 1000.0
        if self._metrics is not None:
            self._metrics.inc("blocks_sent", len(blocks))
            self._metrics.inc("bytes_sent", batch_bytes)
            self._metrics.record_latency("upload", latency_ms)
        if self._connection is not None:
            self._connection.record_success(receipt.server_time)

        acked_seqs = [*receipt.received, *receipt.duplicates]
        if acked_seqs:
            await self._outbox.mark_acked(session_id, acked_seqs)
        result.acked += len(receipt.received)
        result.duplicates += len(receipt.duplicates)
        if self._metrics is not None:
            self._metrics.inc("blocks_acked", len(receipt.received))

        for rej in receipt.rejected:
            claimed = by_seq.get(rej.seq)
            if claimed is None:
                continue  # séquence non envoyée dans ce lot : rien à faire
            permanent = is_permanent_rejection(rej.reason, rej.kind) or (
                claimed.attempts >= self._max_attempts
            )
            if permanent:
                await self._outbox.mark_rejected(session_id, rej.seq, rej.reason)
                result.rejected_permanent += 1
                self._on_alert(
                    f"Séance {session_id} / {device_id} ({data_type}) : bloc n°"
                    f"{rej.seq} rejeté définitivement ({rej.reason})."
                )
            else:
                result.transient_retries += 1

        # Resynchronisation : le serveur indique la prochaine séquence attendue.
        if receipt.next_expected is not None and acked_seqs:
            local_next = max(acked_seqs) + 1
            if receipt.next_expected != local_next:
                logger.warning(
                    "uploader.resynchronisation",
                    session_id=session_id,
                    serveur=receipt.next_expected,
                    local=local_next,
                )
                self._on_alert(
                    f"Séance {session_id} : décalage de séquence détecté "
                    f"(serveur attend {receipt.next_expected}, local {local_next})."
                )
