"""Couche service de l'ingestion (feature 07).

``ingest_block(session, payload, user)`` est le point d'entrée unique de la
réception des blocs d'acquisition (endpoint ``POST /sessions/{id}/data/``) :

- ``payload`` est UN bloc OU une liste de blocs ; chaque bloc est traité
  individuellement — les blocs valides d'une requête contenant un bloc invalide
  sont quand même acceptés (conformément au protocole) ;
- le contrôle d'accès passe par ``core.access`` (scope ``sessions:write``,
  mêmes règles que la feature 06 via ``apps.sessions.selectors``) ;
- une séance non ``recording`` est refusée en ``409`` avec un message clair —
  jamais d'auto-démarrage (décision de la spec) ;
- l'idempotence repose sur la contrainte unique ``(session, device, data_type,
  sequence_number)`` de ``DataBlock`` : même séquence + même checksum →
  doublon accusé sans réécriture ; même séquence + checksum différent → conflit
  (la requête renvoie ``409`` avec le rapport complet — les autres blocs valides
  sont quand même enregistrés, décision documentée : le client reconverge par
  rejeu, les doublons étant accusés) ;
- la CONCURRENCE est gérée par un verrou de ligne sur la séance
  (``select_for_update``) qui sérialise l'ingestion d'une même séance entre
  processus : appends de segment et créations de ``DataBlock`` d'un flux sont
  alors sans course ; la contrainte unique reste le filet de sécurité.

Synchronisation d'horloge : après chaque bloc accepté, ``SessionDevice.clock_offset_ms``
est réestimé (cf. ``estimate_clock_offset_ms``) ; EMG et IMU d'un même appareil
partagent une horloge → l'estimation est par APPAREIL, jamais par type de flux.
"""

from __future__ import annotations

import statistics
from dataclasses import dataclass

import structlog
from django.conf import settings
from django.db import transaction
from django.db.models import F, Max, Value
from django.db.models.functions import Greatest
from django.utils import timezone

from apps.measurements import blocks as block_format
from apps.measurements.models import DataBlock, IngestionStats, RawFile, RawSegment
from apps.measurements.serializers import CHANNEL_ID_RE, BlockSerializer
from apps.sessions.models import Session, SessionDevice
from core import protocol
from core.storage import get_raw_store

logger = structlog.get_logger(__name__)


class IngestError(Exception):
    """Erreur de requête d'ingestion (statut HTTP + code stable + message).

    ``body`` optionnel : corps de réponse alternatif (le conflit de contenu
    renvoie le rapport complet — reçus/doublons/rejets — enrichi de l'erreur).
    """

    def __init__(self, status: int, code: str, message: str, body: dict | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.body = body


class _BlockRejected(Exception):
    """Rejet d'UN bloc (la requête continue sur les suivants)."""

    def __init__(self, reason: str, detail: str = "") -> None:
        super().__init__(detail or reason)
        self.reason = reason
        self.detail = detail


@dataclass
class _StreamState:
    """État de travail d'un flux ``(device, data_type)`` pendant une requête."""

    device_id: str
    data_type: str
    segment: RawSegment | None = None
    next_index: int = 0
    last_sequence: int | None = None


@dataclass(frozen=True)
class _BlockResult:
    outcome: str  # "received" | "duplicate"
    seq: int
    version: tuple[int, int] | None


# Écart brut au-delà duquel l'estimation est refusée : bien au-delà de la latence
# LAN + décalage d'horloge d'une installation réelle (10-100 ms), un écart aussi
# grand ne peut être qu'une horloge de client mal réglée ou un horodatage faux.
# Refuser l'estimation (et ne rien écrire) vaut mieux qu'écrire une valeur
# fantaisiste — ou écrasser l'ingestion avec un dépassement de type entier.
_MAX_PLAUSIBLE_RAW_MS = 60_000.0


def estimate_clock_offset_ms(session, device_id: str) -> int | None:
    """Estimation robuste du décalage d'horloge d'un appareil (ms).

    Formule : pour chaque bloc reçu, ``raw = received_at - client_sent_at``
    (mélange du décalage horloge et de la latence unidirectionnelle) ; on pose
    ``latence_estimée = médiane(raw) - min(raw)`` (l'excès de latence au-dessus
    du chemin le plus rapide — file d'attente / jitter, sans information sur
    l'horloge), puis ``offset = round(médiane(raw) - latence_estimée)``.

    Hypothèse documentée : le plus petit écart observé est dominé par la
    propagation (pas de file d'attente) ; l'erreur résiduelle est bornée par la
    latence unidirectionnelle minimale (~10-100 ms en LAN), inévitable sans
    mesure aller-retour côté client — le recalage précis via les annotations
    ``sync_pulse`` (feature 09) affine ensuite.

    Retourne ``None`` (jamais une valeur inventée) avec moins de deux blocs, ou
    quand l'écart brut minimum dépasse ``_MAX_PLAUSIBLE_RAW_MS`` : ce n'est
    qu'un horodatage de client absurde — l'estimation serait fantaisiste et
    dépasserait la plage de l'entier. Convention : ``t_serveur ≈ t_appareil +
    clock_offset_ms``.
    """
    pairs = DataBlock.objects.filter(session=session, device_id=device_id).values_list(
        "received_at", "client_sent_at"
    )
    raws = [(received - sent).total_seconds() * 1000.0 for received, sent in pairs]
    if len(raws) < 2:
        return None
    if abs(min(raws)) > _MAX_PLAUSIBLE_RAW_MS:
        logger.warning(
            "clock_offset.refused",
            device_id=device_id,
            min_raw_ms=round(min(raws), 1),
            n_blocks=len(raws),
        )
        return None
    latency_estimate = statistics.median(raws) - min(raws)
    return round(statistics.median(raws) - latency_estimate)


def missing_sequences(session, device_id: str, data_type: str) -> list[int]:
    """Séquences manquantes d'un flux (calculées à la lecture depuis ``DataBlock``).

    Source de vérité : les lignes ``DataBlock`` — robuste à l'arrivée hors
    ordre. Retourne la liste triée des trous dans ``[min, max]`` observés.
    """
    seqs = set(
        DataBlock.objects.filter(
            session=session, device_id=device_id, data_type=data_type
        ).values_list("sequence_number", flat=True)
    )
    if not seqs:
        return []
    low, high = min(seqs), max(seqs)
    if high - low > 10_000_000:  # garde-fou mémoire (flux pathologique)
        return []
    return [seq for seq in range(low, high + 1) if seq not in seqs]


def _first_error_detail(errors: object) -> str:
    """Premier message lisible d'une structure d'erreurs DRF (dicts/listes imbriqués)."""
    if isinstance(errors, dict):
        for value in errors.values():
            detail = _first_error_detail(value)
            if detail:
                return detail
        return ""
    if isinstance(errors, list) and errors:
        return str(errors[0])
    return str(errors)


def _validate_block_form(raw: object) -> dict:
    """Validation de la FORME d'un bloc (sérialiseur strict du protocole)."""
    if not isinstance(raw, dict):
        raise _BlockRejected("invalid_block", "Un bloc doit être un objet JSON.")
    serializer = BlockSerializer(data=raw)
    if not serializer.is_valid():
        detail = _first_error_detail(serializer.errors) or "Bloc invalide."
        raise _BlockRejected("invalid_block", detail)
    return serializer.validated_data


def _process_block(session, raw, device_cache, channels_by_stream, states) -> _BlockResult:
    """Valide puis enregistre UN bloc (sous le verrou de séance, en transaction).

    Lève ``_BlockRejected`` pour un rejet (code stable dans ``reason``).
    """
    validated = _validate_block_form(raw)
    seq = int(validated["sequence_number"])
    data_type = validated["data_type"]

    # --- Version du protocole portée par le bloc (politique + traçabilité).
    try:
        version = protocol.parse_version(validated["protocol_version"])
    except ValueError:
        raise _BlockRejected(
            "unsupported_protocol_version",
            f"Version illisible : {validated['protocol_version']!r} "
            "(format « majeure.minore » attendu).",
        ) from None
    if version < protocol.parse_version(settings.PROTOCOL_MIN_SUPPORTED):
        raise _BlockRejected(
            "unsupported_protocol_version",
            f"Version {protocol.format_version(version)} du bloc inférieure au minimum "
            f"supporté {settings.PROTOCOL_MIN_SUPPORTED}.",
        )

    # --- Identité : la séance et l'appareil doivent être ceux de l'endpoint.
    if str(validated["session_id"]) != str(session.pk):
        raise _BlockRejected(
            "session_mismatch",
            f"Le bloc porte la séance {validated['session_id']} mais a été envoyé sur "
            f"{session.pk}.",
        )
    device_id = str(validated["device_id"])
    if device_id not in device_cache:
        raise _BlockRejected(
            "unknown_device",
            f"L'appareil {device_id} n'est pas rattaché à la séance {session.pk}.",
        )
    device = device_cache[device_id]

    # --- Canaux : déclarés sur la séance pour CET appareil et CE type de flux.
    declared = channels_by_stream.get((device_id, data_type), set())
    channel_ints: list[int] = []
    for channel in validated["channels"]:
        match = CHANNEL_ID_RE.match(channel["channel_id"])
        channel_ints.append(int(match.group(1)))
    if len(set(channel_ints)) != len(channel_ints):
        raise _BlockRejected("invalid_block", "Canaux dupliqués dans le bloc.")
    unknown = [n for n in channel_ints if n not in declared]
    if unknown:
        raise _BlockRejected(
            "unknown_channel",
            f"Canaux non déclarés pour cet appareil/flux : {sorted(unknown)}.",
        )

    # --- Cohérence de fréquence : un flux a UNE seule ``sample_rate``.
    rate = float(validated["sample_rate"])
    existing_rate = (
        DataBlock.objects.filter(session=session, device_id=device_id, data_type=data_type)
        .values_list("sample_rate", flat=True)
        .first()
    )
    if existing_rate is not None and abs(float(existing_rate) - rate) > 1e-9:
        raise _BlockRejected(
            "sample_rate_mismatch",
            f"Le flux {device_id}/{data_type} a déjà été reçu à {existing_rate} Hz ; "
            f"le bloc annonce {rate} Hz.",
        )

    # --- Limites configurables (échantillons, puis taille du payload encodé).
    n_samples = len(validated["channels"][0]["samples"])
    if n_samples > settings.INGEST_MAX_SAMPLES_PER_BLOCK:
        raise _BlockRejected(
            "too_many_samples",
            f"{n_samples} échantillons par canal dépasse la limite "
            f"{settings.INGEST_MAX_SAMPLES_PER_BLOCK}.",
        )
    try:
        payload = block_format.encode_block(validated)
    except ValueError as exc:
        raise _BlockRejected("invalid_block", str(exc)) from None
    if len(payload) > settings.INGEST_MAX_BLOCK_BYTES:
        raise _BlockRejected(
            "block_too_large",
            f"Payload encodé de {len(payload)} octets dépasse la limite "
            f"{settings.INGEST_MAX_BLOCK_BYTES}.",
        )

    # --- Idempotence : même séquence + même checksum → doublon ; sinon conflit.
    checksum = block_format.block_checksum(validated)
    existing = DataBlock.objects.filter(
        session=session, device_id=device_id, data_type=data_type, sequence_number=seq
    ).first()
    if existing is not None:
        if existing.checksum == checksum:
            return _BlockResult(outcome="duplicate", seq=seq, version=version)
        raise _BlockRejected(
            "conflict",
            f"La séquence {seq} du flux {device_id}/{data_type} existe déjà avec un "
            "contenu différent (checksum divergent) — conflit irréconciliable.",
        )

    # --- Écriture : segment (rôle + scellement à la limite) puis ``DataBlock``.
    store = get_raw_store()
    state = states[(device_id, data_type)]
    if (
        state.segment is None
        or state.segment.n_blocks >= settings.RAW_SEGMENT_MAX_BLOCKS
        or state.segment.size_bytes + len(payload) > settings.RAW_SEGMENT_MAX_BYTES
    ):
        if state.segment is not None:
            store.seal(state.segment.storage_path)
            state.segment.sealed = True
            state.segment.save(update_fields=["sealed"])
        index = state.next_index
        state.next_index += 1
        state.segment = RawSegment.objects.create(
            session=session,
            device=device,
            data_type=data_type,
            index=index,
            storage_path=store.segment_path(str(session.pk), device_id, data_type, index),
        )
    placement = store.append(state.segment.storage_path, payload)
    state.segment.n_blocks += 1
    state.segment.size_bytes += placement.length
    state.segment.save(update_fields=["n_blocks", "size_bytes"])

    received_at = timezone.now()
    DataBlock.objects.create(
        session=session,
        device=device,
        sequence_number=seq,
        data_type=data_type,
        sample_rate=rate,
        acquired_at=validated["acquisition_timestamp"],
        client_sent_at=validated["client_sent_at"],
        received_at=received_at,
        n_samples=n_samples,
        channel_ids=[f"ch_{n:02d}" for n in channel_ints],
        checksum=checksum,
        segment=state.segment,
        offset=placement.offset,
        length=placement.length,
    )

    # --- Compteurs atomiques du flux (les doublons ne comptent pas).
    stats, _ = IngestionStats.objects.get_or_create(
        session=session, device=device, data_type=data_type
    )
    IngestionStats.objects.filter(pk=stats.pk).update(
        blocks_received=F("blocks_received") + 1,
        last_sequence=Greatest(F("last_sequence"), Value(seq)),
        declared_dropped_samples=F("declared_dropped_samples")
        + int(validated.get("dropped_samples") or 0),
        last_received_at=received_at,
    )

    state.last_sequence = max(state.last_sequence or -1, seq)
    return _BlockResult(outcome="received", seq=seq, version=version)


def ingest_block(session: Session, payload: object, user) -> dict:
    """Réceptionne UN bloc ou une LISTE de blocs pour la séance ``session``.

    Retourne le corps de réponse documenté::

        {
          "received": [seq...], "duplicates": [seq...],
          "rejected": [{"seq": n, "reason": "code"}],
          "next_expected": n | {"<device_id>__<data_type>": n},
          "warnings": ["..."],
        }

    (``server_time`` est ajouté par le middleware ``ProtocolPolicyMiddleware``.)
    Lève ``IngestError`` : 403 (scope d'écriture), 409 (séance non ``recording``
    — pas d'auto-démarrage ; ou conflit de contenu, avec le rapport complet en
    corps), 400 (payload invalide / vide / trop de blocs).
    """
    from apps.sessions import selectors

    if isinstance(payload, dict):
        raw_blocks = [payload]
    elif isinstance(payload, list):
        raw_blocks = payload
    else:
        raise IngestError(
            400, "invalid_payload", "Le corps doit être un bloc ou une liste de blocs."
        )
    if not raw_blocks:
        raise IngestError(400, "empty_request", "La requête ne porte aucun bloc.")
    if len(raw_blocks) > settings.INGEST_MAX_BLOCKS_PER_REQUEST:
        raise IngestError(
            400,
            "too_many_blocks",
            f"Maximum {settings.INGEST_MAX_BLOCKS_PER_REQUEST} blocs par requête "
            f"(reçu : {len(raw_blocks)}).",
        )

    if not selectors.can_write_session(user, session):
        raise IngestError(403, "forbidden", "Droit d'écriture insuffisant (scope sessions:write).")

    received: list[int] = []
    duplicates: list[int] = []
    rejected: list[dict] = []
    warnings: list[str] = []
    conflict = False
    accepted_devices: set[str] = set()
    accepted_majors: set[int] = set()

    with transaction.atomic():
        locked = Session.objects.select_for_update().get(pk=session.pk)
        if locked.status != Session.Status.RECORDING:
            raise IngestError(
                409,
                "not_recording",
                f"La séance est au statut « {locked.status} » ; l'ingestion exige le "
                "statut « recording » (démarrage via POST /sessions/{id}/start/).",
            )

        device_cache = {
            str(sd.device_id): sd.device for sd in locked.devices.select_related("device")
        }
        channels_by_stream: dict[tuple[str, str], set[int]] = {}
        for channel in locked.channels.all():
            channels_by_stream.setdefault((str(channel.device_id), channel.data_type), set()).add(
                channel.channel_id
            )

        # État de travail par flux TENU PAR LA REQUÊTE (jamais d'état global).
        states: dict[tuple[str, str], _StreamState] = {}
        for raw in raw_blocks:
            if not isinstance(raw, dict):
                continue
            device_id, data_type = raw.get("device_id"), raw.get("data_type")
            if not isinstance(device_id, str) or not isinstance(data_type, str):
                continue
            key = (device_id, data_type)
            if key in states:
                continue
            state = _StreamState(device_id=device_id, data_type=data_type)
            last_index = RawSegment.objects.filter(
                session=locked, device_id=device_id, data_type=data_type
            ).aggregate(m=Max("index"))["m"]
            # NB : ``last_index`` peut valoir 0 (segment initial) → test d'identité,
            # pas de vérité booléenne.
            state.next_index = last_index + 1 if last_index is not None else 0
            state.segment = RawSegment.objects.filter(
                session=locked, device_id=device_id, data_type=data_type, sealed=False
            ).first()
            stats = IngestionStats.objects.filter(
                session=locked, device_id=device_id, data_type=data_type
            ).first()
            state.last_sequence = stats.last_sequence if stats else None
            states[key] = state

        for raw in raw_blocks:
            seq_for_reject = raw.get("sequence_number") if isinstance(raw, dict) else None
            try:
                result = _process_block(locked, raw, device_cache, channels_by_stream, states)
            except _BlockRejected as exc:
                rejected.append({"seq": seq_for_reject, "reason": exc.reason})
                if exc.reason == "conflict":
                    conflict = True
                continue
            (received if result.outcome == "received" else duplicates).append(result.seq)
            if result.outcome == "received":
                accepted_devices.add(str(raw["device_id"]))
                if result.version is not None:
                    accepted_majors.add(result.version[0])
                    deprecated = _deprecated_versions()
                    label = protocol.format_version(result.version)
                    if label in deprecated and f"protocol_deprecated:{label}" not in warnings:
                        warnings.append(
                            f"protocol_deprecated:{label} — migrez vers "
                            f"{settings.PROTOCOL_CURRENT} avant le {settings.PROTOCOL_SUNSET}."
                        )

        # --- Traçabilité : MAJEURE du protocole sur la séance (cf. core.protocol).
        if accepted_majors and locked.protocol_version != max(accepted_majors):
            locked.protocol_version = max(accepted_majors)
            locked.save(update_fields=["protocol_version"])

        # --- Synchronisation d'horloge : réestimation par appareil (pendant la séance).
        for device_id in accepted_devices:
            offset = estimate_clock_offset_ms(locked, device_id)
            if offset is None:
                continue
            session_device = SessionDevice.objects.filter(
                session=locked, device_id=device_id
            ).first()
            if session_device is not None and session_device.clock_offset_ms != offset:
                session_device.clock_offset_ms = offset
                session_device.save(update_fields=["clock_offset_ms"])

        # --- Trous de séquence détectés en temps réel (avertissements).
        for key in states:
            missing = missing_sequences(locked, *key)
            if missing:
                shown = ", ".join(str(s) for s in missing[:5])
                more = f" (+{len(missing) - 5} autres)" if len(missing) > 5 else ""
                warnings.append(f"gap_detected:{key[0]}__{key[1]}:séquences {shown}{more}")

    # --- Témoin de vie des capteurs (point d'entrée dédié, feature 04).
    from apps.devices.services import touch_device

    for device_id in accepted_devices:
        try:
            touch_device(device_cache[device_id])
        except Exception:  # noqa: BLE001 — le témoin de vie ne doit jamais bloquer l'ingestion
            logger.warning("ingest.touch_device_failed", device_id=device_id)

    # ``next_expected`` : entier si la requête n'identifie qu'UN flux (forme du
    # contrat), sinon objet par flux — extension documentée pour les séances
    # multi-appareils (cf. docs/07-ingestion.md).
    if len(states) == 1:
        next_expected = _next_expected(locked, *next(iter(states)))
    else:
        next_expected = {f"{d}__{t}": _next_expected(locked, d, t) for (d, t) in states}

    response = {
        "received": received,
        "duplicates": duplicates,
        "rejected": rejected,
        "next_expected": next_expected,
        "warnings": warnings,
    }
    if conflict:
        raise IngestError(
            409, "conflict", "Conflit de contenu sur au moins une séquence.", response
        )
    _request_ingestion_events(session, response)
    return response


def _request_ingestion_events(session, response: dict) -> None:
    """Diffuse ``ingestion.progress`` après commit (best-effort)."""
    from django.db import transaction

    from apps.notifications.services import emit_session_event

    session_id = str(session.pk)

    def _emit():
        emit_session_event(
            session_id,
            "ingestion.progress",
            {
                "blocks_received": len(response["received"]),
                "blocks_duplicates": len(response["duplicates"]),
                "blocks_rejected": len(response["rejected"]),
                "missing_sequences": _missing_warning_count(response.get("warnings", [])),
            },
        )

    transaction.on_commit(_emit)


def _missing_warning_count(warnings: list) -> int:
    return sum(
        1 for warning in warnings if isinstance(warning, str) and warning.startswith("gap_detected")
    )


def _deprecated_versions() -> set[str]:
    return {str(v).strip() for v in settings.PROTOCOL_DEPRECATED}


def _next_expected(session, device_id: str, data_type: str) -> int:
    """Prochaine séquence attendue d'un flux = dernière observée + 1 (0 si vierge)."""
    stats = IngestionStats.objects.filter(
        session=session, device_id=device_id, data_type=data_type
    ).first()
    return (stats.last_sequence + 1) if stats and stats.last_sequence is not None else 0


# --- Finalisation de séance (tâche Celery ``finalize_session_data``) ----------


def _consolidated_ids(data_type: str, channel_ints: list[int]) -> list[str]:
    """Identifiants de lignes du fichier consolidé (convention du fichier référence).

    Un flux ``imu_*`` à 3 canaux est écrit ``x``/``y``/``z`` par ORDRE de
    déclaration — pas par numéro de canal : la contrainte unique
    ``(session, device, channel_id)`` interdit à un appareil multi-flux de
    réutiliser les numéros 1/2/3 (déjà pris par l'EMG), alors que le format de
    référence des features 08/09 exige les axes ``x``/``y``/``z``.
    """
    if data_type.startswith("imu_") and len(channel_ints) == 3:
        return ["x", "y", "z"]
    return [f"ch_{n:02d}" for n in channel_ints]


def _ids_key(data_type: str) -> str:
    """Suffixe de la clé d'identifiants : ``_axis_ids`` pour IMU, sinon ``_channel_ids``."""
    return "_axis_ids" if data_type.startswith("imu_") else "_channel_ids"


def finalize_session(session: Session) -> dict:
    """Consolide les données brutes de la séance (appelée par la tâche Celery).

    Pour chaque flux ``(device, data_type)`` ayant des blocs : relecture des
    segments par offset, consolidation en UN fichier ``.npz`` compact au format
    du fichier de référence (``tests/data/sample_emg_imu.npz``), création / mise
    à jour de la ligne ``RawFile``, vérification des séquences manquantes et
    scellement définitif des segments. L'estimation d'horloge est recalculée en
    fin de séance (tous blocs confondus). Idempotent : une re-finalisation met
    simplement à jour le fichier et la ligne ``RawFile``.

    Retourne un récapitulatif (aussi résultat de tâche, pour l'observabilité) ;
    ne lève que les erreurs d'I/O / base inattendues (propagées au worker).
    """
    import hashlib

    import numpy as np

    from apps.devices.models import Device
    from apps.sessions.models import SessionChannel

    store = get_raw_store()
    result: dict = {
        "session_id": str(session.pk),
        "files": [],
        "missing": {},
        "sealed_segments": 0,
        "clock_offsets_ms": {},
    }
    # ``.order_by()`` VIDE : l'ordre par défaut de ``DataBlock`` (qui sort du
    # ``values()``) ferait sinon élargir le ``DISTINCT`` aux colonnes d'ordre —
    # un flux unique renverrait alors UNE LIGNE PAR BLOC.
    streams = (
        DataBlock.objects.filter(session=session)
        .values("device_id", "data_type")
        .order_by()
        .distinct()
    )
    for stream in streams:
        device_id, data_type = str(stream["device_id"]), stream["data_type"]
        device = Device.objects.get(pk=device_id)

        # Ordre des lignes : canaux DÉCLARÉS sur la séance (ordre ``channel_id``).
        declared = list(
            SessionChannel.objects.filter(session=session, device_id=device_id, data_type=data_type)
            .order_by("channel_id")
            .values_list("channel_id", flat=True)
        )
        row_index = {n: i for i, n in enumerate(declared)}

        blocks_ = list(
            DataBlock.objects.filter(session=session, device_id=device_id, data_type=data_type)
            .order_by("sequence_number")
            .select_related("segment")
        )
        if not blocks_:
            continue

        # Relecture des segments (un fichier ouvert par segment).
        matrix: list[np.ndarray] = []
        units = ""
        sample_rate = 0.0
        open_files: dict[str, object] = {}
        try:
            for block in blocks_:
                fh = open_files.get(block.segment.storage_path)
                if fh is None:
                    fh = store.open(block.segment.storage_path)
                    open_files[block.segment.storage_path] = fh
                fh.seek(block.offset)
                decoded = block_format.decode_block(fh.read(block.length))
                sample_rate = float(block.sample_rate)
                if not units:
                    units = decoded["units"][0]
                n_samp = decoded["samples"].shape[1]
                row = np.full((len(declared), n_samp), np.nan, dtype=np.float64)
                for column, channel_id in enumerate(decoded["channel_ids"]):
                    number = int(CHANNEL_ID_RE.match(channel_id).group(1))
                    if number in row_index:
                        row[row_index[number]] = decoded["samples"][column]
                matrix.append(row)
        finally:
            for fh in open_files.values():
                fh.close()

        consolidated = np.concatenate(matrix, axis=1)  # (n_canal, Σ n_samp)

        # Séquences manquantes (vérification à la finalisation).
        missing = missing_sequences(session, device_id, data_type)
        if missing:
            result["missing"][f"{device_id}__{data_type}"] = missing
            logger.warning(
                "finalize.missing_sequences",
                session_id=session.pk,
                device_id=device_id,
                data_type=data_type,
                count=len(missing),
            )

        # Écriture du fichier consolidé (même agencement de clés que les segments).
        storage_key = f"{session.pk}/{device_id}__{data_type}.npz"
        target = store.root / storage_key
        target.parent.mkdir(parents=True, exist_ok=True)
        np.savez(
            target,
            **{
                data_type: consolidated,
                data_type + _ids_key(data_type): np.array(_consolidated_ids(data_type, declared)),
                data_type + "_units": np.array(units),
                data_type + "_sample_rate": np.array(sample_rate),
            },
        )
        digest = hashlib.sha256(target.read_bytes()).hexdigest()

        RawFile.objects.update_or_create(
            session=session,
            device=device,
            data_type=data_type,
            defaults={
                "storage_path": storage_key,
                "size_bytes": target.stat().st_size,
                "checksum": digest,
                "n_samples": int(consolidated.shape[1]),
                "sample_rate": sample_rate,
                "format": RawFile.Format.NPZ,
                "finalized_at": timezone.now(),
            },
        )
        result["files"].append(
            {
                "device_id": device_id,
                "data_type": data_type,
                "storage_path": storage_key,
                "size_bytes": target.stat().st_size,
                "checksum": digest,
                "n_samples": int(consolidated.shape[1]),
            }
        )

        # Scellement définitif des segments du flux.
        for segment in RawSegment.objects.filter(
            session=session, device_id=device_id, data_type=data_type, sealed=False
        ):
            store.seal(segment.storage_path)
            segment.sealed = True
            segment.save(update_fields=["sealed"])
            result["sealed_segments"] += 1

    # --- Synchronisation d'horloge : recalcul en fin de séance (tous blocs).
    for device_id in {str(s["device_id"]) for s in streams}:
        offset = estimate_clock_offset_ms(session, device_id)
        if offset is None:
            continue
        session_device = SessionDevice.objects.filter(session=session, device_id=device_id).first()
        if session_device is not None and session_device.clock_offset_ms != offset:
            session_device.clock_offset_ms = offset
            session_device.save(update_fields=["clock_offset_ms"])
        result["clock_offsets_ms"][device_id] = offset

    logger.info(
        "finalize.completed",
        session_id=session.pk,
        files=len(result["files"]),
        sealed_segments=result["sealed_segments"],
    )
    return result
