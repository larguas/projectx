"""Adaptateur Django du moteur de traitement du signal (feature 09).

Lit les fichiers bruts consolidés d'une séance (``RawFile`` → ``.npz``,
feature 07) et produit des :class:`Stream` prêts à passer dans
``engine.pipeline.run``. L'adaptateur ne fait QUE produire des données —
l'orchestration et la persistance sont dans ``apps.analytics.services``.

Alignement multi-appareils : le décalage d'horloge des appareils secondaires
(``SessionDevice.clock_offset_ms``, convention ``t_serveur ≈ t_appareil +
offset``) est appliqué aux signaux, AFFINÉ par les annotations ``sync_pulse``
quand elles existent (le client peut y porter le décalage mesuré par chaque
appareil dans ``metadata.offsets_by_device`` — médiane si plusieurs impulsions).

Annotations manuelles : les paires ``rep_start``/``rep_end`` sont extraites en
référence PRIORITAIRE sur la détection automatique de répétitions (doc 09,
revue de roadmap).
"""

from __future__ import annotations

import re
from dataclasses import dataclass

import numpy as np

from apps.signal_processing.engine.io import load_npz
from apps.signal_processing.engine.types import Signal, SignalError
from core.storage import get_raw_store

_CHANNEL_RE = re.compile(r"^ch_(\d+)$")


@dataclass(frozen=True)
class Stream:
    """Un signal consolidé de la séance (un ``RawFile``).

    - ``channel_numbers`` : les ``SessionChannel.channel_id`` correspondant à
      chaque LIGNE de la matrice (ordre de déclaration, cf. finalisation f. 07) ;
    - ``offset_ms`` : décalage d'horloge appliqué pour l'alignement sur
      l'appareil primaire (0 pour le primaire).
    """

    device_id: str
    data_type: str
    signal: Signal
    channel_numbers: tuple[int, ...]
    offset_ms: int = 0


@dataclass(frozen=True)
class ManualRep:
    """Une répétition manuelle (paire ``rep_start``/``rep_end``), en secondes
    sur l'horloge de l'appareil primaire."""

    start_s: float | None
    end_s: float | None


def _row_channel_numbers(
    data_type: str, channel_ids: tuple[str, ...] | None, declared
) -> tuple[int, ...]:
    """Numéros de canaux de séance par ligne (cf. ``_consolidated_ids`` f. 07).

    Un flux IMU à 3 canaux est écrit ``x``/``y``/``z`` par ORDRE de déclaration
    — pas par numéro ; les autres flux portent ``ch_<n>``.
    """
    if (
        data_type.startswith("imu_")
        and channel_ids is not None
        and len(channel_ids) == len(declared)
    ):
        return tuple(declared)
    numbers: list[int] = []
    for cid in channel_ids or ():
        match = _CHANNEL_RE.match(str(cid))
        if match:
            numbers.append(int(match.group(1)))
    return tuple(numbers)


def load_streams(session) -> list[Stream]:
    """Lit les fichiers bruts consolidés de la séance en :class:`Stream`.

    L'ordre des lignes de chaque fichier est l'ordre des canaux DÉCLARÉS
    (finalisation feature 07) : chaque ligne est mappée sur le
    ``SessionChannel.channel_id`` correspondant.

    Lève :class:`SignalError` si un fichier consolidé est absent, corrompu ou
    ne porte pas le ``data_type`` attendu — l'appelant décide de la traduction
    (``execute_run`` marque le run ``failed`` ; ``get_session_signals`` répond
    une erreur structurée).
    """
    from apps.measurements.models import RawFile
    from apps.sessions.models import SessionChannel

    store = get_raw_store()
    streams: list[Stream] = []
    raw_files = (
        RawFile.objects.filter(session=session)
        .select_related("device")
        .order_by("device_id", "data_type")
    )
    for rf in raw_files:
        path = store.root / rf.storage_path
        signals = load_npz(path)
        signal = signals.get(rf.data_type)
        if signal is None:
            # Clé absente du fichier consolidé : erreur EXPLICITE (un ``KeyError``
            # nu remonterait en 500 opaque — même famille que le bug « fichiers
            # bruts absents » ; le message porte le chemin et les clés présentes).
            raise SignalError(
                f"{path} : signal {rf.data_type!r} absent du fichier consolidé "
                f"(clés disponibles : {sorted(signals)})"
            )
        declared = list(
            SessionChannel.objects.filter(
                session=session, device_id=rf.device_id, data_type=rf.data_type
            )
            .order_by("channel_id")
            .values_list("channel_id", flat=True)
        )
        streams.append(
            Stream(
                device_id=str(rf.device_id),
                data_type=rf.data_type,
                signal=signal,
                channel_numbers=_row_channel_numbers(rf.data_type, signal.channel_ids, declared),
            )
        )
    return streams


def _live_row_ids(data_type: str, declared: list[int]) -> tuple[str, ...]:
    """Identifiants de lignes d'un flux en cours — MÊME convention que le fichier
    consolidé (``_consolidated_ids``, feature 07) : ``x``/``y``/``z`` par ordre de
    déclaration pour un flux IMU à 3 axes, sinon ``ch_<n>``. Les libellés de la
    visualisation doivent rester stables entre l'aperçu et les données finales."""
    if data_type.startswith("imu_") and len(declared) == 3:
        return ("x", "y", "z")
    return tuple(f"ch_{n:02d}" for n in declared)


def load_live_streams(session) -> list[Stream]:
    """Streams reconstruits depuis les segments d'ingestion (séance non finalisée).

    Même relecture que la consolidation (feature 07, ``finalize_session``) SANS
    écriture de fichier : blocs lus par ordre de séquence, lignes alignées sur
    les canaux DÉCLARÉS (``NaN`` si un canal est absent d'un bloc), matrices
    concaténées. L'axe temps reste ``i / rate`` — pas d'horodatages absolus,
    même base que le fichier consolidé : l'aperçu d'une séance en cours et les
    données finales sont strictement comparables.

    Lecture sûre pendant l'ingestion : les octets d'un bloc sont écrits dans le
    segment AVANT le commit de sa ligne ``DataBlock`` (même transaction) et un
    append ne tronque jamais le fichier — tout bloc dont la ligne est visible
    est intégralement lisible.
    """
    from apps.measurements import blocks as block_format
    from apps.measurements.models import DataBlock
    from apps.measurements.serializers import CHANNEL_ID_RE
    from apps.sessions.models import SessionChannel

    store = get_raw_store()
    streams: list[Stream] = []
    stream_keys = sorted(
        set(DataBlock.objects.filter(session=session).values_list("device_id", "data_type"))
    )
    for device_id, data_type in stream_keys:
        # Ordre des lignes : canaux DÉCLARÉS sur la séance (ordre ``channel_id``) —
        # même règle que la consolidation.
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
        row_ids = _live_row_ids(data_type, declared)
        streams.append(
            Stream(
                device_id=str(device_id),
                data_type=data_type,
                signal=Signal(
                    samples=consolidated,
                    sample_rate=sample_rate,
                    data_type=data_type,
                    units=units,
                    channel_ids=row_ids,
                ),
                channel_numbers=_row_channel_numbers(data_type, row_ids, declared),
            )
        )
    return streams


def load_streams_for(session) -> list[Stream]:
    """Streams de visualisation d'une séance : fichiers consolidés (``completed``)
    ou relecture des segments d'ingestion (``recording``)."""
    from apps.sessions.models import Session

    if session.status == Session.Status.COMPLETED:
        return load_streams(session)
    return load_live_streams(session)


def sync_pulse_offsets(session) -> dict[str, int]:
    """Décalages affinés par les annotations ``sync_pulse`` (par appareil).

    Le client peut porter dans la métadonnée de l'annotation le décalage
    mesuré par chaque appareil secondaire :
    ``{"offsets_by_device": {"<device_id>": <ms>}}``. Avec plusieurs impulsions,
    la MÉDIANE est retenue (robuste à une impulsion aberrante). Retourne un
    dictionnaire vide si aucune impulsion exploitable n'existe.
    """
    from apps.sessions.models import SessionAnnotation

    per_device: dict[str, list[int]] = {}
    for pulse in session.annotations.filter(kind=SessionAnnotation.Kind.SYNC_PULSE):
        offsets = (pulse.metadata or {}).get("offsets_by_device") or {}
        for device_id, value in offsets.items():
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                per_device.setdefault(str(device_id), []).append(int(round(float(value))))
    return {d: sorted(v)[len(v) // 2] for d, v in per_device.items()}


def effective_offsets(session) -> dict[str, dict]:
    """Alignement appliqué par appareil (enregistré dans ``input_summary``).

    Appareil primaire : 0. Secondaire : ``clock_offset_ms``, affiné par la
    médiane des décalages portés par les annotations ``sync_pulse`` quand
    elles existent.
    """
    from apps.sessions.models import SessionDevice

    refined = sync_pulse_offsets(session)
    summary: dict[str, dict] = {}
    for sd in session.devices.all():
        device_id = str(sd.device_id)
        is_primary = sd.role == SessionDevice.Role.PRIMARY
        base = 0 if is_primary else (sd.clock_offset_ms or 0)
        applied = refined.get(device_id, base)
        summary[device_id] = {
            "role": sd.role,
            "clock_offset_ms": sd.clock_offset_ms,
            "applied_offset_ms": applied,
            "refined_by_sync_pulse": (not is_primary) and device_id in refined,
        }
    return summary


def shift_signal(signal: Signal, offset_ms: int) -> Signal:
    """Applique le décalage d'horloge à l'axe temporel du signal.

    Avec des horodatages absolus : translation. Sinon : un axe ``i/rate +
    offset`` est généré — les signaux alignés sont alors comparables sur une
    base de temps commune (les fenêtres internes au signal ne changent pas).
    """
    if not offset_ms:
        return signal
    delta = offset_ms / 1000.0
    if signal.timestamps is not None:
        ts = signal.timestamps + delta
    else:
        ts = np.arange(signal.n_samples, dtype=np.float64) / signal.sample_rate + delta
    return Signal(
        samples=signal.samples,
        sample_rate=signal.sample_rate,
        data_type=signal.data_type,
        units=signal.units,
        calibration=signal.calibration,
        channel_ids=signal.channel_ids,
        timestamps=ts,
    )


def manual_reps(session) -> list[ManualRep]:
    """Répétitions manuelles (paires ``rep_start``/``rep_end``), en priorité.

    Les paires sont formées dans l'ordre des offsets : un ``rep_end`` orphelin
    (sans début ouvert) est ignoré ; un ``rep_start`` non fermé est conservé
    avec ``end_s = None``. Temps sur l'horloge de l'appareil primaire.
    """
    from apps.sessions.models import SessionAnnotation

    reps: list[ManualRep] = []
    open_start: float | None = None
    kinds = (SessionAnnotation.Kind.REP_START, SessionAnnotation.Kind.REP_END)
    for ann in session.annotations.filter(kind__in=list(kinds)).order_by("offset_ms", "created_at"):
        t = ann.offset_ms / 1000.0
        if ann.kind == SessionAnnotation.Kind.REP_START:
            open_start = t
        elif open_start is not None:
            reps.append(ManualRep(start_s=open_start, end_s=t))
            open_start = None
    if open_start is not None:
        reps.append(ManualRep(start_s=open_start, end_s=None))
    return reps


def time_axis(signal: Signal) -> np.ndarray:
    """Axe temporel (s) d'un signal : horodatages absolus ou ``i / rate``."""
    if signal.timestamps is not None:
        return np.asarray(signal.timestamps, dtype=np.float64)
    return np.arange(signal.n_samples, dtype=np.float64) / signal.sample_rate


def decimate_minmax(
    times: np.ndarray, values: np.ndarray, max_points: int
) -> tuple[list[float], list[float], list[float]]:
    """Décimation min/max par bucket (visualisation sans millions de points).

    ``times`` (croissant) et ``values`` : tableaux 1D alignés. Le temps est
    découpé en ``max_points`` tranches uniformes ; pour chaque tranche non vide
    on conserve le centre du bucket, le MINIMUM et le MAXIMUM des valeurs —
    l'enveloppe de la forme d'onde reste visible quelle que soit la résolution
    (doc 09 : « min/max par bucket »).

    Retourne ``(bucket_times, mins, maxs)``. Si ``n <= max_points``, aucun
    échantillonnage : les séries sont retournées telles quelles.
    """
    times = np.asarray(times, dtype=np.float64)
    values = np.asarray(values, dtype=np.float64)
    n = values.size
    if max_points <= 0 or n <= max_points:
        return [float(t) for t in times], _finite_list(values), _finite_list(values)
    t0, t1 = float(times[0]), float(times[-1])
    if t1 <= t0:
        finite = values[np.isfinite(values)]
        if finite.size == 0:
            return [], [], []
        return [t0], [float(finite.min())], [float(finite.max())]
    bucket_times: list[float] = []
    mins: list[float] = []
    maxs: list[float] = []
    for i in range(max_points):
        a = t0 + (t1 - t0) * i / max_points
        b = t0 + (t1 - t0) * (i + 1) / max_points
        lo = int(np.searchsorted(times, a, side="left"))
        hi = int(np.searchsorted(times, b, side="left"))
        if hi <= lo:
            continue
        chunk = values[lo:hi]
        finite = chunk[np.isfinite(chunk)]
        if finite.size == 0:
            continue
        bucket_times.append((a + b) / 2.0)
        mins.append(float(finite.min()))
        maxs.append(float(finite.max()))
    return bucket_times, mins, maxs


def _finite_list(values: np.ndarray) -> list[float | None]:
    """Liste JSON-safe : non fini → ``null`` (jamais de ``NaN`` en sortie API)."""
    return [None if not np.isfinite(v) else float(v) for v in values]
