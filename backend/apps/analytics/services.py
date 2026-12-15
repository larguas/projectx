"""Services de la feature 09 (app ``analytics``).

Trois responsabilités :

- **exécution** : ``execute_run(run)`` — pipeline moteur sur les fichiers bruts
  consolidés, calibrations de séance, persistance traçable des indicateurs
  (idempotent : un run réussi n'est jamais rejoué ; la relance d'un run
  ré-écrit SES résultats, jamais ceux d'un autre run) ;
- **lecture** : dernier run affiché (respect de l'épingle), liste des runs,
  création manuelle d'un run (retraitement à la demande), signaux décimés ;
- **comparabilité / retraitement en masse** : service ``compare_sessions``
  (utilisé par l'endpoint et, plus tard, la feature 12) et sélection /
  dispatch / reprise des jobs de retraitement.

Les erreurs métier lèvent :class:`AnalyticsServiceError` (code stable +
message) — la vue les traduit en réponses HTTP (``core.exceptions``).
"""

from __future__ import annotations

import math
import uuid
from collections.abc import Mapping

import structlog
from django.db import transaction
from django.utils import timezone

from apps.analytics.calibration import (
    DEFAULT_MVC_WINDOW_S,
    CalibrationServiceError,
    assess_channel,
    check_mvc_quality,
    check_rest_quality,
)
from apps.analytics.models import AnalysisRun, AnalyticsResult, ProcessedFile, ReprocessJob
from apps.analytics.pipeline_adapter import (
    decimate_minmax,
    effective_offsets,
    load_streams,
    load_streams_for,
    manual_reps,
    shift_signal,
    time_axis,
)
from apps.signal_processing.engine import pipeline as engine_pipeline
from apps.signal_processing.engine.types import ALGORITHM_VERSION, ProcessingParams, SignalError
from core.storage import get_raw_store

logger = structlog.get_logger(__name__)


class AnalyticsServiceError(Exception):
    """Erreur métier de la feature 09 (code stable + message lisible)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def _split_params(raw: dict) -> tuple[dict, dict]:
    """Sépare les champs moteur des réglages d'analyse (clé ``calibration``).

    Retourne ``(params_moteur, calibration_cfg)`` — la clé ``calibration``
    (fenêtre MVC...) n'est PAS un champ de ``ProcessingParams`` et doit être
    retirée avant validation.
    """
    data = dict(raw or {})
    cal_cfg = data.pop("calibration", None)
    if cal_cfg is not None and not isinstance(cal_cfg, dict):
        raise AnalyticsServiceError("invalid_params", "Le bloc « calibration » doit être un objet.")
    return data, (cal_cfg or {})


#: Marge (fraction de Nyquist) appliquée à la borne haute dérivée par défaut :
#: on garde un peu de marge sous Nyquist plutôt que de coller à la limite.
_BANDPASS_DERIVED_NYQUIST_MARGIN = 0.95


def _derive_bandpass_defaults(params_data: dict, streams) -> tuple[dict, list[str]]:
    """Complète les paramètres de traitement NON explicités par le signal réel.

    Le défaut du moteur (``bandpass_high_hz = 200 Hz``) est calibré pour le
    protocole v1.0 (échantillonnage 500 Hz, doc feature 09). Les capteurs réels
    échantillonnent plus bas (ex. MyoWare 2.0 : ~331 Hz → Nyquist 165,5 Hz) :
    sans ce complément, l'analyse automatique de leur signal échouerait sur la
    validation Nyquist du moteur. Seule une borne haute EXPLICITE est laissée
    telle quelle — la validation stricte du moteur reste inchangée pour un
    paramètre fourni par l'utilisateur.

    Retourne ``(params_complétés, caveats)`` — les valeurs dérivées sont
    ensuite persistées sur ``run.params`` (provenance : le drawer affiche les
    valeurs réellement appliquées, pas celles par défaut du moteur).
    """
    derived = dict(params_data)
    caveats: list[str] = []
    if "bandpass_high_hz" in derived or not derived.get("bandpass_enabled", True):
        return derived, caveats

    emg_rates = [
        stream.signal.sample_rate for stream in streams if stream.data_type.startswith("emg_")
    ]
    if not emg_rates:
        return derived, caveats

    nyquist = min(emg_rates) / 2.0
    default_high = ProcessingParams().bandpass_high_hz
    low = derived.get("bandpass_low_hz", ProcessingParams().bandpass_low_hz)
    candidate = min(default_high, _BANDPASS_DERIVED_NYQUIST_MARGIN * nyquist)
    if candidate >= default_high:
        # Le défaut respecte déjà Nyquist (ex. 500 Hz) : rien à dériver.
        return derived, caveats
    if candidate > low:
        derived["bandpass_high_hz"] = round(candidate, 2)
    else:
        # Signal trop bas pour le passe-bande par défaut : filtrer serait
        # non physique — on désactive le filtre et on le journalise (jamais
        # deviné). Les features spectrales ne sont alors pas calculées.
        derived["bandpass_enabled"] = False
        caveats.append("bandpass_disabled")
    return derived, caveats


def _mark_running(run: AnalysisRun) -> None:
    run.status = AnalysisRun.Status.RUNNING
    run.started_at = timezone.now()
    run.error = ""
    run.save(update_fields=("status", "started_at", "error", "updated_at"))
    _emit_analysis_event(run, "analysis.started")


def _mark_failed(run: AnalysisRun, message: str) -> None:
    run.status = AnalysisRun.Status.FAILED
    run.finished_at = timezone.now()
    run.error = message[:2000]
    run.save(update_fields=("status", "finished_at", "error", "updated_at"))
    logger.warning("analytics.run_failed", run_id=run.pk, session_id=run.session_id, error=message)
    _emit_analysis_failed(run, message)


def _emit_analysis_event(run: AnalysisRun, event_type: str, payload: dict | None = None) -> None:
    """Best-effort emission of an analysis lifecycle event (never blocks)."""
    try:
        from apps.notifications.services import emit_session_event

        emit_session_event(
            run.session_id,
            event_type,
            {"run_id": str(run.pk), **(payload or {})},
        )
    except Exception:  # noqa: BLE001 — la salle WS ne doit jamais bloquer l'analyse
        logger.exception("analytics.realtime_emit_failed", run_id=run.pk, event_type=event_type)


def _emit_analysis_progress(run: AnalysisRun, stream_index: int, total_streams: int) -> None:
    """Diffuse ``analysis.progress`` (granulaire par flux — honest, pas inventé)."""
    if total_streams <= 0:
        return
    _emit_analysis_event(
        run,
        "analysis.progress",
        {
            "stream_index": stream_index + 1,
            "total_streams": total_streams,
            "progress": round((stream_index + 1) / total_streams, 3),
        },
    )


def _emit_analysis_failed(run: AnalysisRun, message: str) -> None:
    """``analysis.failed`` + notification ``analysis`` vers le public de la séance."""
    _emit_analysis_event(run, "analysis.failed", {"error": message[:500]})
    try:
        session = run.session
        if session is not None:
            from apps.notifications.services import notify_session_audience

            notify_session_audience(
                session,
                type="analysis",
                title="Échec de l'analyse",
                message="L'analyse automatique de la séance a échoué.",
            )
    except Exception:  # noqa: BLE001
        logger.exception("analytics.failed_notify_failed", run_id=run.pk)


def execute_run(run: AnalysisRun) -> None:
    """Exécute le pipeline d'analyse d'un run (appelé par la tâche Celery).

    Idempotent : un run ``succeeded`` n'est jamais rejoué. En cas de relance
    après crash (``acks_late``), les résultats du run sont ré-écrits (suppression
    des anciens AVANT écriture, dans la même transaction) — jamais de doublon.

    Les erreurs moteur / calibration / I/O marquent le run ``failed`` avec un
    message explicite (propagées à la tâche uniquement pour les pannes
    transitoires de base de données, qui déclenchent ses retries).
    """
    from apps.sessions.models import Session

    if run.status == AnalysisRun.Status.SUCCEEDED:
        return
    session = run.session
    _mark_running(run)

    try:
        streams = load_streams(session)
        if not streams:
            raise AnalyticsServiceError(
                "no_raw_files",
                "Aucun fichier brut consolidé pour cette séance (finalisation inconnue ou vide).",
            )
        raw_params = dict(run.params or {})
        params_data, cal_cfg = _split_params(raw_params)
        # Paramètres NON explicités : complétés d'après le signal réel (Nyquist)
        # AVANT validation — sinon le défaut moteur (200 Hz) échouerait sur les
        # capteurs échantillonnant sous 400 Hz. Les valeurs dérivées sont
        # persistées sur ``run.params`` (provenance honnête).
        derived_params, band_caveats = _derive_bandpass_defaults(params_data, streams)
        if derived_params != params_data:
            run.params = {**derived_params, **({"calibration": cal_cfg} if cal_cfg else {})}
            run.save(update_fields=("params", "updated_at"))
            params_data = derived_params
        base_params = ProcessingParams.from_dict(params_data)
        offsets = effective_offsets(session)
        caveats: list[str] = list(band_caveats)
        if not session.setup_declared:
            caveats.append("setup_not_declared")

        # --- Séance de calibration : calibrations calculées AVANT le pipeline
        # (porte de qualité — si un canal est refusé, rien n'est persisté).
        new_calibrations = []
        if session.session_type == Session.SessionType.CALIBRATION:
            new_calibrations = _assess_session_calibrations(session, streams, cal_cfg)

        # --- Normalisation %MVC : calibration applicable par canal (les séances
        # de calibration traitent leurs propres signaux en valeurs brutes).
        mvc_by_channel = {}
        if session.setup is not None and session.session_type != Session.SessionType.CALIBRATION:
            mvc_by_channel = _applicable_mvc_by_channel(session)

        manual_reps_ = manual_reps(session)
        results, files = [], []
        total_streams = len(streams)
        for idx, stream in enumerate(streams):
            offset_ms = offsets.get(stream.device_id, {}).get("applied_offset_ms", 0) or 0
            aligned = shift_signal(stream.signal, offset_ms)
            if stream.data_type.startswith("emg_"):
                _process_emg_stream(
                    run,
                    session,
                    stream,
                    aligned,
                    base_params,
                    mvc_by_channel,
                    caveats,
                    results,
                    files,
                )
            else:
                _process_imu_stream(
                    run, session, stream, aligned, base_params, manual_reps_, results, files
                )
            _emit_analysis_progress(run, idx, total_streams)

        input_summary = {
            "sample_rates": {s.data_type: s.signal.sample_rate for s in streams},
            "device_models": [
                f"{sd.device.name} ({sd.device.device_model.name})" for sd in session.devices.all()
            ],
            "protocol_version": session.protocol_version,
            "alignment": offsets,
            "caveats": caveats,
            "calibration": {
                str(ch): {"id": str(cal.pk), "mvc_rms": cal.values.get("mvc_rms")}
                for ch, cal in mvc_by_channel.items()
            }
            or None,
            "manual_reps": len(manual_reps_),
            "n_streams": len(streams),
        }

        with transaction.atomic():
            _persist_calibrations(run.session, new_calibrations)
            # Idempotence : on ré-écrit les résultats de CE run (et uniquement les siens).
            ProcessedFile.objects.filter(run=run).delete()
            AnalyticsResult.objects.filter(run=run).delete()
            for pf in files:
                pf.save()
            AnalyticsResult.objects.bulk_create(results)
            run.input_summary = input_summary
            run.status = AnalysisRun.Status.SUCCEEDED
            run.finished_at = timezone.now()
            run.error = ""
            run.save(
                update_fields=("input_summary", "status", "finished_at", "error", "updated_at")
            )
            _register_success_events(run, session)
    except (AnalyticsServiceError, CalibrationServiceError, SignalError, OSError) as exc:
        message = getattr(exc, "message", None) or str(exc)
        _mark_failed(run, message)
    logger.info("analytics.run_finished", run_id=run.pk, status=run.status)


def _register_success_events(run: AnalysisRun, session) -> None:
    """Après commit : ``analysis.succeeded`` + notification ``analysis``."""
    from django.db import transaction

    def _emit():
        _emit_analysis_event(run, "analysis.succeeded")
        try:
            from apps.notifications.services import notify_session_audience

            notify_session_audience(
                session,
                type="analysis",
                title="Analyse terminée",
                message="Les résultats de l'analyse sont prêts.",
            )
        except Exception:  # noqa: BLE001
            logger.exception("analytics.success_notify_failed", run_id=run.pk)

    transaction.on_commit(_emit)


def _assess_session_calibrations(session, streams, cal_cfg: dict):
    """Valeurs de calibration par canal EMG d'une séance ``calibration``.

    Lève :class:`CalibrationServiceError` si un canal est saturé ou l'effort
    trop faible (aucune calibration n'est alors créée — run ``failed``).
    Retourne une liste de dicts prêts à persister (un par canal EMG ayant un
    ``setup_channel`` rattaché).
    """
    from apps.sessions.models import SessionChannel

    window_s = float(cal_cfg.get("window_s", DEFAULT_MVC_WINDOW_S))
    is_mvc = session.calibration_type == "mvc"
    check = check_mvc_quality if is_mvc else check_rest_quality
    channel_ids = list(
        SessionChannel.objects.filter(session=session)
        .order_by("device_id", "channel_id")
        .values_list("device_id", "channel_id", "setup_channel_id")
    )
    wanted = {(str(d), n): sc for d, n, sc in channel_ids}
    out = []
    for stream in streams:
        if not stream.data_type.startswith("emg_"):
            continue
        for index, number in enumerate(stream.channel_numbers):
            cal = assess_channel(stream.signal, index, number, window_s=window_s)
            error = check(cal)
            if error is not None:
                raise CalibrationServiceError(error)
            setup_channel_id = wanted.get((str(stream.device_id), number))
            if setup_channel_id is None:
                continue  # canal sans rattachement de placement : rien à calibrer
            values = {"window_s": window_s, "rest_rms": cal.rest_rms}
            if is_mvc:
                values["mvc_rms"] = cal.mvc_rms
            out.append(
                {
                    "channel_number": number,
                    "setup_channel_id": setup_channel_id,
                    "type": session.calibration_type,
                    "values": values,
                }
            )
    if not out:
        raise CalibrationServiceError(
            "Aucun canal EMG rattaché à un placement de setup : calibration impossible."
        )
    return out


def _persist_calibrations(session, new_calibrations) -> None:
    """Crée les calibrations d'une séance et remplace les anciennes.

    Remplacement : pour le même ``(setup, canal, type)``, l'ancienne calibration
    non invalidée reçoit ``valid_until`` (elle reste consultable, jamais
    supprimée). À appeler DANS la transaction du run.
    """
    from apps.setups.models import Calibration, SetupChannel

    if not new_calibrations:
        return
    now = timezone.now()
    channels = {
        sc.pk: sc
        for sc in SetupChannel.objects.filter(
            pk__in=[c["setup_channel_id"] for c in new_calibrations]
        )
    }
    for item in new_calibrations:
        setup_channel = channels[item["setup_channel_id"]]
        old = Calibration.objects.filter(
            setup=setup_channel.setup,
            setup_channel=setup_channel,
            type=item["type"],
            invalidated_at__isnull=True,
        )
        for calibration in old:
            calibration.valid_until = now
            calibration.save(update_fields=("valid_until", "updated_at"))
        Calibration.objects.create(
            athlete=session.athlete,
            setup=setup_channel.setup,
            setup_channel=setup_channel,
            source_session=session,
            type=item["type"],
            values=item["values"],
            algorithm_version=ALGORITHM_VERSION,
            valid_from=now,
        )


def _applicable_mvc_by_channel(session) -> dict[int, object]:
    """Calibrations MVC applicables au setup de la séance, par numéro de canal.

    Le pont entre le placement et la séance passe par
    ``SessionChannel.setup_channel`` (canal figé depuis le placement).
    """
    from apps.sessions.models import SessionChannel
    from apps.setups.models import Calibration
    from apps.setups.services import applicable_calibrations

    by_setup_channel = {
        c.setup_channel_id: c
        for c in applicable_calibrations(session.setup)
        if c.type == Calibration.Type.MVC
    }
    out: dict[int, object] = {}
    for sc in SessionChannel.objects.filter(session=session).select_related("setup_channel"):
        if sc.setup_channel_id is None or sc.setup_channel_id not in by_setup_channel:
            continue
        calibration = by_setup_channel[sc.setup_channel_id]
        mvc_rms = (calibration.values or {}).get("mvc_rms")
        if isinstance(mvc_rms, (int, float)) and mvc_rms > 0:
            out[sc.channel_id] = calibration
    return out


def _json_series(values) -> list[float | None]:
    """Série → liste JSON-safe (NaN/infini → ``null``, jamais de ``NaN`` en jsonb)."""
    import math

    return [None if v is None or not math.isfinite(v) else float(v) for v in values]


def _nanmean(values) -> float | None:
    """Moyenne NaN-safe (``None`` si la série est vide ou toute nulle)."""
    import numpy as np

    arr = np.asarray(values, dtype=np.float64)
    if arr.size == 0 or not np.isfinite(arr).any():
        return None
    return float(np.nanmean(arr))


def _save_processed_file(run: AnalysisRun, session, kind: str, feature_result) -> ProcessedFile:
    """Série volumineuse → fichier ``processed/{session}/{run}/{kind}.npz``.

    Le format est celui de ``FeatureResult.save_npz`` (relecture via
    ``FeatureResult.load_npz`` — cf. docstring du modèle).
    """
    store = get_raw_store()
    key = f"processed/{session.pk}/{run.pk}/{kind}.npz"
    path = store.root / key
    path.parent.mkdir(parents=True, exist_ok=True)
    feature_result.save_npz(path)
    return ProcessedFile(run=run, kind=kind, storage_path=key, size_bytes=path.stat().st_size)


def _process_emg_stream(
    run, session, stream, aligned, base_params, mvc_by_channel, caveats, results, files
):
    """Pipeline EMG : UNE exécution par canal (normalisation %MVC propre à chacun).

    Chaque canal est traité comme un signal mono-canal : la calibration MVC
    applicable à CE canal (si elle existe) normalise ses features d'amplitude ;
    sinon valeurs brutes + caveat ``no_applicable_calibration`` (doc 09).
    """
    from dataclasses import replace

    from django.conf import settings

    from apps.analytics.calibration import EMG_SATURATION_RANGE
    from apps.signal_processing.engine.features_emg import FEATURE_NAMES
    from apps.signal_processing.engine.types import Signal

    for index, number in enumerate(stream.channel_numbers):
        row_ids = (aligned.channel_ids[index],) if aligned.channel_ids else None
        sig = Signal(
            samples=aligned.samples[index : index + 1],
            sample_rate=aligned.sample_rate,
            data_type=stream.data_type,
            units=aligned.units,
            channel_ids=row_ids,
            timestamps=aligned.timestamps,
        )
        calibration = mvc_by_channel.get(number)
        kwargs: dict = {}
        if stream.data_type == "emg_raw":
            # Pleine échelle ADC : le rapport de qualité signale la saturation.
            kwargs["saturation_range"] = EMG_SATURATION_RANGE
        if calibration is not None:
            mvc_rms = (calibration.values or {}).get("mvc_rms")
            if isinstance(mvc_rms, (int, float)) and mvc_rms > 0:
                kwargs["mvc_value"] = float(mvc_rms)
        else:
            if "no_applicable_calibration" not in caveats:
                caveats.append("no_applicable_calibration")
        params = replace(base_params, **kwargs) if kwargs else base_params

        pr = engine_pipeline.run(sig, params)
        quality_dict = pr.quality.to_dict()
        quality_dict["device_id"] = stream.device_id
        quality_dict["data_type"] = stream.data_type
        results.append(
            AnalyticsResult(
                run=run,
                channel_id=number,
                metric="quality_score",
                scope=AnalyticsResult.Scope.SESSION,
                value=float(pr.quality.score),
                result=quality_dict,
            )
        )

        fr = pr.results["emg_features"]
        times = [float(t) for t in fr.times] if fr.times is not None else []
        n_windows = len(times)
        span = {
            "window_start": times[0] if times else None,
            "window_end": times[-1] if times else None,
        }
        if n_windows > settings.ANALYTICS_INLINE_SERIES_MAX_POINTS:
            pf = _save_processed_file(run, session, f"emg_features_ch_{number:02d}", fr)
            files.append(pf)
            ref = {"file": str(pf.pk), "kind": pf.kind}
            for feature in FEATURE_NAMES:
                results.append(
                    AnalyticsResult(
                        run=run,
                        channel_id=number,
                        metric=feature,
                        scope=AnalyticsResult.Scope.WINDOW,
                        value=_nanmean(fr.values[feature][0]),
                        result={**ref, "feature": feature},
                        **span,
                    )
                )
        else:
            for feature in FEATURE_NAMES:
                results.append(
                    AnalyticsResult(
                        run=run,
                        channel_id=number,
                        metric=feature,
                        scope=AnalyticsResult.Scope.WINDOW,
                        value=_nanmean(fr.values[feature][0]),
                        result={"series": _json_series(fr.values[feature][0]), "times": times},
                        **span,
                    )
                )

        envelope = pr.intermediates.get("emg_envelope")
        if envelope is not None:
            env_values = envelope.samples[0]
            env_times = [float(t) for t in envelope.time_axis()]
            if len(env_values) > settings.ANALYTICS_INLINE_SERIES_MAX_POINTS:
                from apps.signal_processing.engine.types import FeatureResult

                pf = _save_processed_file(
                    run,
                    session,
                    f"emg_envelope_ch_{number:02d}",
                    FeatureResult(
                        name="emg_envelope", values=envelope.samples, times=envelope.time_axis()
                    ),
                )
                files.append(pf)
                env_payload = {"file": str(pf.pk), "kind": pf.kind}
            else:
                env_payload = {"series": _json_series(env_values), "times": env_times}
            results.append(
                AnalyticsResult(
                    run=run,
                    channel_id=number,
                    metric="envelope",
                    scope=AnalyticsResult.Scope.WINDOW,
                    value=_nanmean(env_values),
                    result=env_payload,
                    window_start=env_times[0] if env_times else None,
                    window_end=env_times[-1] if env_times else None,
                )
            )

        activation = pr.results.get("emg_activation")
        if activation is not None:
            label = row_ids[0] if row_ids else "channel_0"
            results.append(
                AnalyticsResult(
                    run=run,
                    channel_id=number,
                    metric="activation",
                    scope=AnalyticsResult.Scope.SESSION,
                    value=None,
                    result=dict(activation.values[label]),
                )
            )


def _json_safe(obj):
    """Conversion récursive JSON-safe (ndarrays → listes, non fini → ``null``)."""
    import math

    import numpy as np

    if isinstance(obj, np.ndarray):
        return [_json_safe(v) for v in obj.tolist()]
    if isinstance(obj, Mapping):
        return {str(k): _json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_json_safe(v) for v in obj]
    if isinstance(obj, float) and not math.isfinite(obj):
        return None
    if isinstance(obj, (np.floating,)):
        value = float(obj)
        return value if math.isfinite(value) else None
    if isinstance(obj, (np.integer,)):
        return int(obj)
    return obj


def _imu_series_result(run, session, kind, fr, metric, results, files):
    """Série IMU 1D (norme d'accélération / vitesse angulaire) → résultat fenêtre."""
    import numpy as np
    from django.conf import settings

    from apps.signal_processing.engine.types import FeatureResult

    values = np.asarray(fr.values, dtype=np.float64).ravel()
    times = [float(t) for t in fr.times] if fr.times is not None else []
    if values.size > settings.ANALYTICS_INLINE_SERIES_MAX_POINTS:
        pf = _save_processed_file(
            run, session, kind, FeatureResult(name=kind, values=values, times=np.asarray(times))
        )
        files.append(pf)
        payload = {"file": str(pf.pk), "kind": pf.kind}
    else:
        payload = {"series": _json_series(values), "times": times}
    results.append(
        AnalyticsResult(
            run=run,
            channel_id=None,
            metric=metric,
            scope=AnalyticsResult.Scope.WINDOW,
            value=_nanmean(values),
            result=payload,
            window_start=times[0] if times else None,
            window_end=times[-1] if times else None,
        )
    )


def _process_imu_stream(run, session, stream, aligned, base_params, manual_reps_, results, files):
    """Pipeline IMU : normes + orientation (si fournie) + répétitions.

    Les annotations manuelles ``rep_start``/``rep_end`` sont la référence
    PRIORITAIRE : si elles existent, les répétitions automatiques du moteur ne
    sont pas stockées (le résultat porte ``source = manual_annotations``).
    """
    import numpy as np
    from django.conf import settings

    from apps.signal_processing.engine.types import FeatureResult

    pr = engine_pipeline.run(aligned, base_params)
    quality_dict = pr.quality.to_dict()
    quality_dict["device_id"] = stream.device_id
    quality_dict["data_type"] = stream.data_type
    results.append(
        AnalyticsResult(
            run=run,
            channel_id=None,
            metric="quality_score",
            scope=AnalyticsResult.Scope.SESSION,
            value=float(pr.quality.score),
            result=quality_dict,
        )
    )

    for name, metric in (("imu_accel_norm", "accel_norm"), ("imu_angular_speed", "angular_speed")):
        if name in pr.results:
            _imu_series_result(run, session, name, pr.results[name], metric, results, files)

    orientation = pr.results.get("imu_orientation_euler")
    if orientation is not None:
        euler = np.asarray(orientation.values, dtype=np.float64)  # (3, n)
        times = [float(t) for t in orientation.times] if orientation.times is not None else []
        if euler.shape[1] > settings.ANALYTICS_INLINE_SERIES_MAX_POINTS:
            pf = _save_processed_file(
                run,
                session,
                "imu_orientation_euler",
                FeatureResult(name="imu_orientation_euler", values=euler, times=np.asarray(times)),
            )
            files.append(pf)
            payload = {"file": str(pf.pk), "kind": pf.kind}
        else:
            payload = {"series": _json_series(euler.T), "times": times}
        results.append(
            AnalyticsResult(
                run=run,
                channel_id=None,
                metric="orientation_euler",
                scope=AnalyticsResult.Scope.WINDOW,
                value=None,
                result=payload,
                window_start=times[0] if times else None,
                window_end=times[-1] if times else None,
            )
        )

    repetitions = pr.results.get("imu_repetitions")
    if manual_reps_:
        results.append(
            AnalyticsResult(
                run=run,
                channel_id=None,
                metric="repetition_count",
                scope=AnalyticsResult.Scope.SESSION,
                value=float(len(manual_reps_)),
                result={
                    "source": "manual_annotations",
                    "reps": [{"start_s": rep.start_s, "end_s": rep.end_s} for rep in manual_reps_],
                },
            )
        )
    elif repetitions is not None:
        values = _json_safe(dict(repetitions.values))
        n_reps = values.get("n_repetitions")
        results.append(
            AnalyticsResult(
                run=run,
                channel_id=None,
                metric="repetition_count",
                scope=AnalyticsResult.Scope.SESSION,
                value=float(n_reps) if isinstance(n_reps, (int, float)) else None,
                result={"source": "auto_detection", **values},
            )
        )


# --- Lecture API -----------------------------------------------------------------


def _get_readable_session(user, session_pk):
    """Séance visible pour ``user`` au scope ``analytics:read`` (404 sinon —
    l'existence n'est pas révélée, convention des features 03/04/05/06)."""
    from apps.sessions.models import Session
    from core.access import can_access_athlete
    from core.scopes import ANALYTICS_READ

    session = Session.objects.filter(pk=session_pk).select_related("athlete").first()
    if session is None or not can_access_athlete(user, session.athlete, ANALYTICS_READ.name):
        raise AnalyticsServiceError("not_found", "Ressource introuvable.")
    return session


def get_session_analytics(user, session_pk, run_pk: str | None = None) -> dict:
    """Dernier run affiché de la séance (ou un run précis via ``run_pk``).

    « Dernier run » : le run réussi le plus récent — SANS compter si un run est
    épinglé (``is_pinned``) : l'épingle reste le run affiché tant qu'aucune
    action explicite ne la change (les retraitements en masse n'altèrent pas
    des résultats déjà communiqués).
    """
    session = _get_readable_session(user, session_pk)
    if run_pk is not None:
        run = AnalysisRun.objects.filter(pk=run_pk, session=session).first()
        if run is None:
            raise AnalyticsServiceError("not_found", "Ressource introuvable.")
    else:
        succeeded = session.analysis_runs.filter(status=AnalysisRun.Status.SUCCEEDED)
        pinned = succeeded.filter(is_pinned=True).order_by("-created_at").first()
        run = pinned or succeeded.order_by("-created_at").first()
        if run is None:
            raise AnalyticsServiceError("no_run", "Aucun run réussi pour cette séance.")
    return {
        "run": run,
        "results": list(run.results.all()),
        "caveats": (run.input_summary or {}).get("caveats", []),
    }


def list_runs(user, session_pk) -> list[AnalysisRun]:
    """Tous les runs de la séance (les plus récents d'abord)."""
    session = _get_readable_session(user, session_pk)
    return list(session.analysis_runs.all())


def create_run(user, session_pk: str, params: dict) -> AnalysisRun:
    """Crée un run manuel (retraitement à la demande) et l'expédie.

    La séance doit être ``completed`` (les fichiers consolidés n'existent qu'après
    finalisation) ; les paramètres sont validés contre le moteur AVANT création
    (un paramètre inconnu ou invalide ne crée pas de run).
    """
    from apps.sessions.models import Session

    session = _get_readable_session(user, session_pk)
    if session.status != Session.Status.COMPLETED:
        raise AnalyticsServiceError(
            "session_not_completed", "L'analyse n'est disponible que sur une séance terminée."
        )
    data, cal_cfg = _split_params(params or {})
    ProcessingParams.from_dict(data)  # lève SignalError → invalid_params (vue)
    run = AnalysisRun.objects.create(
        session=session,
        status=AnalysisRun.Status.PENDING,
        algorithm_version=ALGORITHM_VERSION,
        params=params or {},
        triggered_by=AnalysisRun.TriggeredBy.USER,
    )
    _dispatch_run(run)
    return run


def pin_run(user, session_pk: str, run_pk: str) -> AnalysisRun:
    """Épingle un run réussi : il reste le « dernier run » affiché."""
    from apps.analytics.models import AnalysisRun as _AR  # noqa: F401 — clarté du type

    session = _get_readable_session(user, session_pk)
    run = AnalysisRun.objects.filter(pk=run_pk, session=session).first()
    if run is None:
        raise AnalyticsServiceError("not_found", "Ressource introuvable.")
    if run.status != AnalysisRun.Status.SUCCEEDED:
        raise AnalyticsServiceError("run_not_succeeded", "Seul un run réussi peut être épinglé.")
    # Une seule épingle par séance : on dé-épingle les autres.
    session.analysis_runs.filter(is_pinned=True).exclude(pk=run.pk).update(is_pinned=False)
    run.is_pinned = True
    run.save(update_fields=("is_pinned", "updated_at"))
    return run


def unpin_run(user, session_pk: str, run_pk: str) -> AnalysisRun:
    """Lève l'épingle d'un run : le « dernier run » affiché redevient le plus récent réussi.

    Idempotent : un run non épinglé est renvoyé tel quel (pas d'erreur) —
    l'action explicite opposée à :func:`pin_run`, sans contrainte de statut.
    """
    session = _get_readable_session(user, session_pk)
    run = AnalysisRun.objects.filter(pk=run_pk, session=session).first()
    if run is None:
        raise AnalyticsServiceError("not_found", "Ressource introuvable.")
    if run.is_pinned:
        run.is_pinned = False
        run.save(update_fields=("is_pinned", "updated_at"))
    return run


def delete_run(user, run_pk: str) -> None:
    """Supprime un run d'analyse et ses fichiers traités (``DELETE /analytics/{id}/``).

    Ordre des opérations (même sémantique storage-first que la suppression de
    séance) :

    - chargement du run (``session`` et ``session.athlete`` préchargés) —
      absent → ``not_found`` ;
    - droit d'écriture du demandeur sur le sportif (scope ``sessions:write`` —
      ``forbidden``, 403) : la suppression de la séance exige déjà ce scope, la
      suppression d'un run suit la même règle pour permettre sa suppression ;
    - nettoyage des fichiers traités AVANT la suppression DB : un fichier absent
      est toléré (``FileNotFoundError``), tout autre échec OS propage et annule
      toute l'opération (dans la même transaction) ; le répertoire du run
      (``processed/{session_id}/{run_pk}``) est retiré au mieux si vidé —
      non vide ou absent : ignoré (le répertoire de séance reste pour la future
      suppression de la séance) ;
    - suppression du run dans la même transaction : cascade sur
      ``AnalyticsResult`` et ``ProcessedFile`` ; le drapeau ``is_pinned`` n'a
      aucun effet.
    """
    from core import access, scopes

    with transaction.atomic():
        run = AnalysisRun.objects.select_related("session__athlete").filter(pk=run_pk).first()
        if run is None:
            raise AnalyticsServiceError("not_found", "Ressource introuvable.")
        if not access.can_access_athlete(user, run.session.athlete, scopes.SESSIONS_WRITE.name):
            raise AnalyticsServiceError(
                "forbidden",
                "Vous n'avez pas le droit de supprimer les runs d'analyse de ce sportif.",
            )
        store = get_raw_store()
        for processed in run.processed_files.all():
            try:
                (store.root / processed.storage_path).unlink()
            except FileNotFoundError:
                logger.warning(
                    "analytics.run_delete_missing_file",
                    run_id=str(run.pk),
                    path=processed.storage_path,
                )
        run_dir = store.root / f"processed/{run.session_id}/{run.pk}"
        try:
            run_dir.rmdir()
        except OSError:
            # Non vide ou absent : au mieux, jamais bloquant — le répertoire de
            # séance reste pour la suppression future de la séance.
            logger.warning("analytics.run_delete_dir_not_removed", run_dir=str(run_dir))
        run.delete()


def _dispatch_run(run: AnalysisRun) -> None:
    """Expédie ``run_analysis`` pour un run (best-effort observé)."""
    import structlog

    from apps.analytics.tasks import run_analysis

    context = structlog.contextvars.get_contextvars()
    headers = {"request_id": context["request_id"]} if context.get("request_id") else None
    try:
        run_analysis.apply_async([str(run.pk)], headers=headers)
    except Exception:  # noqa: BLE001 — l'envoi est observé, jamais bloquant (run restant pending)
        logger.exception("analytics.dispatch_failed", run_id=run.pk)


def create_auto_run(session_pk: str) -> AnalysisRun:
    """Run automatique créé par la chaîne de fin de séance.

    Deuxième maillon du chaînage Celery ``finalize_session_data | dispatch`` :
    les fichiers consolidés existent (finalisation réussie) — sans quoi la
    chaîne ne serait pas arrivée ici.
    """
    from apps.sessions.models import Session

    session = Session.objects.filter(pk=session_pk).first()
    if session is None or session.status != Session.Status.COMPLETED:
        raise AnalyticsServiceError("not_found", "Séance introuvable ou non terminée.")
    run = AnalysisRun.objects.create(
        session=session,
        status=AnalysisRun.Status.PENDING,
        algorithm_version=ALGORITHM_VERSION,
        params={},
        triggered_by=AnalysisRun.TriggeredBy.AUTO,
    )
    _dispatch_run(run)
    return run


# --- Signaux décimés (visualisation frontend) ------------------------------------


def get_session_signals(
    user,
    session_pk: str,
    *,
    channel: int | None = None,
    start: float | None = None,
    end: float | None = None,
    max_points: int | None = None,
) -> dict:
    """Séries décimées (min/max par bucket) pour la visualisation.

    Le frontend ne reçoit jamais des millions de points : chaque canal est
    résumé en ``max_points`` buckets portant le minimum et le maximum —
    l'enveloppe de la forme d'onde reste visible. ``channel`` filtre sur un
    numéro de canal de séance (les flux IMU, sans numéro, sont exclus dans ce
    cas) ; ``start``/``end`` bornent la plage en secondes.

    Séances éligibles : ``completed`` (fichiers consolidés de finalisation) et
    ``recording`` (relecture des segments d'ingestion — aperçu de la séance EN
    COURS, à l'instant où les blocs ont été reçus ; une séance encore vierge
    renvoie ``streams: []``, pas d'erreur). Tout autre statut : 409.

    Fichiers bruts absents ou corrompus (consolidés illisibles) :
    ``AnalyticsServiceError("raw_data_unavailable")`` — erreur structurée et
    journalisée, jamais un 500 nu.
    """
    import numpy as np
    from django.conf import settings

    from apps.sessions.models import Session

    session = _get_readable_session(user, session_pk)
    if session.status not in (Session.Status.COMPLETED, Session.Status.RECORDING):
        raise AnalyticsServiceError(
            "session_not_completed",
            "Les signaux ne sont disponibles que sur une séance en cours ou terminée.",
        )
    if max_points is None:
        max_points = settings.ANALYTICS_DECIMATE_DEFAULT_POINTS
    max_points = max(1, min(int(max_points), settings.ANALYTICS_DECIMATE_MAX_POINTS_LIMIT))

    try:
        streams = load_streams_for(session)
    except (SignalError, OSError, KeyError, ValueError) as exc:
        # Fichiers bruts consolidés absents ou corrompus (ou segments d'ingestion
        # illisibles en séance ``recording``) : erreur STRUCTURÉE + journalisée.
        # Le ``SignalError`` non catché remontait en 500 ``server_error`` opaque
        # (bug signalé sur toutes les séances terminées d'un serveur) ; la
        # traduction porte le détail (chemin du fichier fautif) dans le message,
        # diagnostiquable sans accès aux logs serveur.
        logger.exception(
            "analytics.signals_raw_unreadable",
            session_id=str(session.pk),
            session_status=session.status,
            error=str(exc),
        )
        raise AnalyticsServiceError(
            "raw_data_unavailable",
            f"Fichiers bruts de la séance illisibles (consolidation absente ou corrompue) : {exc}",
        ) from exc

    streams_out = []
    for stream in streams:
        channels_out = []
        labels = stream.signal.channel_ids or tuple(
            f"channel_{i}" for i in range(stream.signal.n_channels)
        )
        for index, number in enumerate(stream.channel_numbers):
            if channel is not None and number != channel:
                continue
            values = np.asarray(stream.signal.samples[index], dtype=np.float64)
            times = time_axis(stream.signal)
            mask = np.ones(times.size, dtype=bool)
            if start is not None:
                mask &= times >= float(start)
            if end is not None:
                mask &= times <= float(end)
            t_slice, v_slice = times[mask], values[mask]
            bucket_t, mins, maxs = decimate_minmax(t_slice, v_slice, max_points)
            channels_out.append(
                {
                    "channel": number if number is not None else None,
                    "label": str(labels[index]) if index < len(labels) else f"channel_{index}",
                    "start_s": float(t_slice[0]) if t_slice.size else None,
                    "end_s": float(t_slice[-1]) if t_slice.size else None,
                    "n_points": len(bucket_t),
                    "times": bucket_t,
                    "min": mins,
                    "max": maxs,
                }
            )
        if channels_out:
            streams_out.append(
                {
                    "device_id": stream.device_id,
                    "data_type": stream.data_type,
                    "sample_rate": stream.signal.sample_rate,
                    "units": stream.signal.units,
                    "channels": channels_out,
                }
            )
    return {"session_id": str(session.pk), "streams": streams_out}


# --- Comparabilité entre séances ---------------------------------------------------


def _calibration_summary(session) -> list[dict]:
    """Calibrations applicables au setup de la séance (par canal de séance).

    Le pont calibration → canal de séance passe par ``SessionChannel.setup_channel``
    (le canal figé depuis le placement) : une calibration ne normalise que les
    canaux de LA séance qui correspondent à son canal de setup.
    """
    from apps.sessions.models import SessionChannel
    from apps.setups.services import applicable_calibrations

    if session.setup is None:
        return []
    cals = list(applicable_calibrations(session.setup))
    if not cals:
        return []
    channel_map = dict(
        SessionChannel.objects.filter(
            session=session, setup_channel_id__in=[c.setup_channel_id for c in cals]
        ).values_list("setup_channel_id", "channel_id")
    )
    out = [
        {
            "type": cal.type,
            "channel_id": channel_map.get(cal.setup_channel_id),
            "calibration_id": str(cal.pk),
        }
        for cal in cals
    ]
    return sorted(out, key=lambda item: (item["channel_id"] or 0, item["type"]))


def compare_sessions(user, athlete_pk, session_a_pk, session_b_pk) -> dict:
    """Comparabilité de deux séances d'un même sportif (doc 09 — revue).

    Renvoie : le niveau de comparabilité des setups (``compare_setups``, cinq
    niveaux), le statut des calibrations applicables de chaque séance, la
    correspondance des modèles d'appareils, et une liste de ``caveats`` stables.
    Les endpoints de comparaison/progression (feature 12) passent par ce service.

    Règles de visibilité : les deux séances doivent appartenir au sportif ET être
    lisibles au scope ``analytics:read`` — sinon 404 (l'existence n'est pas révélée).
    """
    from apps.sessions.models import Session
    from apps.setups.services import compare_setups
    from core.access import can_access_athlete
    from core.scopes import ANALYTICS_READ

    def _readable(session_pk: str):
        session = (
            Session.objects.filter(pk=session_pk, athlete_id=athlete_pk)
            .select_related("athlete", "setup")
            .first()
        )
        if session is None or not can_access_athlete(user, session.athlete, ANALYTICS_READ.name):
            raise AnalyticsServiceError("not_found", "Ressource introuvable.")
        return session

    a = _readable(session_a_pk)
    b = _readable(session_b_pk)

    setup_comparison = compare_setups(a.setup, b.setup)
    calibrations = {"a": _calibration_summary(a), "b": _calibration_summary(b)}

    def _device_models(session):
        return {
            sd.device.device_model.name
            for sd in session.devices.select_related("device__device_model")
        }

    models_a, models_b = _device_models(a), _device_models(b)
    device_model_match = bool(models_a) and models_a == models_b

    caveats: list[str] = []
    if a.setup is None:
        caveats.append("setup_not_declared_a")
    if b.setup is None:
        caveats.append("setup_not_declared_b")
    if a.setup is not None and not calibrations["a"]:
        caveats.append("no_applicable_calibration_a")
    if b.setup is not None and not calibrations["b"]:
        caveats.append("no_applicable_calibration_b")
    if not device_model_match:
        caveats.append("device_model_mismatch")

    return {
        "sessions": {"a": str(a.pk), "b": str(b.pk)},
        "setup_comparison": setup_comparison,
        "calibrations": calibrations,
        "device_model_match": device_model_match,
        "caveats": caveats,
    }


# --- Progression et équilibre (feature 12) ------------------------------------------

#: Fenêtre par défaut de l'équilibre G/D : 30 derniers jours (même valeur que la
#: fenêtre fixe du bloc ``muscles`` du tableau de bord).
BALANCE_PERIOD_DAYS = 30


def _parse_uuid_param(value: str, field: str) -> uuid.UUID:
    """Identifiant UUID en paramètre de requête — 400 si le format est invalide."""
    try:
        return uuid.UUID(str(value))
    except ValueError:
        raise AnalyticsServiceError(
            "invalid_criteria", f"Valeur invalide pour {field} : {value!r}."
        ) from None


def get_athlete_progress(
    profile,
    *,
    metric: str = "rms",
    exercise=None,
    period_from=None,
    period_to=None,
    baseline_session_id=None,
) -> dict:
    """Progression d'un indicateur sur les séances terminées (feature 12).

    Un point par séance TERMINÉE de la période ayant un run réussi courant ET
    une valeur calculable — moyenne des résultats de portée ``window`` pour
    l'indicateur demandé, sur le « run courant » (même sélection que la
    synthèse du tableau de bord) ; tri chronologique croissant. Les séances
    sans valeur n'apparaissent pas (pas de point à 0 ni null).

    - ``baseline`` : séance de référence des niveaux de comparabilité — par
      défaut la plus ancienne des séances analysées de la période ; le
      paramètre ``baseline_session_id`` l'épingle explicitement (la séance doit
      appartenir au sportif, sinon 404) ;
    - chaque point porte son niveau de comparabilité avec la baseline
      (``compare_setups``, cinq niveaux), sa calibration applicable et son
      drapeau ``artifact`` (≥1 annotation « artefact »). Le backend MARQUE,
      n'exclut pas : l'exclusion de la courbe est une règle d'affichage ;
    - ``caveats`` stables : ``mixed_comparability_levels``,
      ``baseline_setup_not_declared``, ``artifact_sessions_present``.

    Erreurs : 404 (séance baseline inconnue), 400 (indicateur, exercice,
    baseline ou bornes de période invalides). L'accès au profil est vérifié
    par la vue (scope ``analytics:read``, 404 sinon).
    """
    from apps.athletes.services import DASHBOARD_METRICS
    from apps.exercises.models import Exercise
    from apps.sessions.models import Session, SessionAnnotation
    from apps.setups.services import applicable_calibrations, compare_setups

    if metric not in DASHBOARD_METRICS:
        raise AnalyticsServiceError(
            "invalid_criteria",
            f"Indicateur inconnu : {metric!r}. "
            f"Valeurs autorisées : {', '.join(DASHBOARD_METRICS)}.",
        )

    exercise_obj = None
    if exercise is not None:
        exercise_obj = Exercise.objects.filter(pk=_parse_uuid_param(exercise, "exercise")).first()
        if exercise_obj is None:
            raise AnalyticsServiceError("invalid_criteria", f"Exercice inconnu : {exercise!r}.")

    period_start = _parse_period_bound(period_from, is_end=False) if period_from else None
    period_end = _parse_period_bound(period_to, is_end=True) if period_to else None
    if period_start is not None and period_end is not None and period_start > period_end:
        raise AnalyticsServiceError(
            "invalid_criteria", "Période invalide : la borne haute précède la borne basse."
        )

    qs = Session.objects.filter(athlete=profile, status=Session.Status.COMPLETED)
    if exercise_obj is not None:
        qs = qs.filter(exercise=exercise_obj)
    if period_start is not None:
        qs = qs.filter(created_at__gte=period_start)
    if period_end is not None:
        qs = qs.filter(created_at__lte=period_end)
    sessions = list(qs.order_by("created_at").select_related("setup", "exercise"))

    baseline = None
    if baseline_session_id is not None:
        candidate = Session.objects.filter(
            pk=_parse_uuid_param(baseline_session_id, "baseline"), athlete=profile
        ).first()
        if candidate is None:
            raise AnalyticsServiceError("not_found", "Ressource introuvable.")
        baseline = candidate

    # Runs courants + résultats : mêmes helpers que la synthèse du tableau de bord
    # (sélection « run épinglé sinon plus récent réussi » — jamais redéfinie ici).
    from apps.athletes.services import (
        _current_runs_by_session,
        _mean_window_metric,
        _results_by_run,
    )

    current_runs = _current_runs_by_session(sessions)
    results_by_run = _results_by_run(current_runs, metric)

    artifact_ids: set = set()
    if sessions:
        artifact_ids = set(
            SessionAnnotation.objects.filter(
                session__in=[s.pk for s in sessions], kind=SessionAnnotation.Kind.ARTIFACT
            ).values_list("session_id", flat=True)
        )

    # Calibrations applicables par setup distinct (une seule requête par setup).
    calibrated_setups: set = set()
    for setup in {s.setup for s in sessions if s.setup is not None}:
        if any(applicable_calibrations(setup)):
            calibrated_setups.add(setup.pk)

    raw_points: list[tuple] = []  # (session, valeur moyenne) — ordre croissant
    for session in sessions:
        if session.created_at is None:
            continue  # défensif : auto_now_add rend le cas théorique
        run = current_runs.get(str(session.pk))
        if run is None:
            continue  # pas de run réussi courant : pas de point (courbe honnête)
        value = _mean_window_metric(results_by_run.get(str(run.pk), []))
        if value is None:
            continue  # aucune valeur calculable : pas de point à 0 ni null
        raw_points.append((session, value))

    if baseline is None and raw_points:
        baseline = raw_points[0][0]  # la plus ancienne séance analysée de la période

    points: list[dict] = []
    levels: set[str] = set()
    for session, value in raw_points:
        level = compare_setups(baseline.setup, session.setup)["level"]
        levels.add(level)
        setup = session.setup
        points.append(
            {
                "session_id": str(session.pk),
                "date": session.created_at.date(),
                "value": value,
                "exercise_name": session.exercise.name if session.exercise is not None else None,
                "setup_declared": session.setup_declared,
                "setup_name": setup.name if setup is not None else None,
                "setup_version": setup.version if setup is not None else None,
                "calibration_applicable": (
                    setup.pk in calibrated_setups if setup is not None else False
                ),
                "comparability_level": level,
                "artifact": session.pk in artifact_ids,
            }
        )

    caveats: list[str] = []
    if len(levels) > 1:
        caveats.append("mixed_comparability_levels")
    if baseline is not None and baseline.setup is None:
        caveats.append("baseline_setup_not_declared")
    if any(point["artifact"] for point in points):
        caveats.append("artifact_sessions_present")

    return {
        "metric": metric,
        "exercise": str(exercise_obj.pk) if exercise_obj is not None else None,
        "period": {
            "start": period_start.date() if period_start is not None else None,
            "end": period_end.date() if period_end is not None else None,
        },
        "baseline": (
            {"session_id": str(baseline.pk), "date": baseline.created_at.date()}
            if baseline is not None
            else None
        ),
        "points": points,
        "caveats": caveats,
    }


def get_athlete_balance(
    profile,
    *,
    metric: str = "rms",
    group=None,
    period_from=None,
    period_to=None,
) -> dict:
    """Équilibre gauche/droite par muscle (feature 12).

    Moyennes par côté des résultats de portée ``window`` de la période (défaut :
    30 derniers jours), sur les séances terminées ayant un run réussi courant —
    mêmes règles d'agrégation que le bloc ``muscles`` du tableau de bord
    (moyenne brute, ``asymmetry_pct`` = |L−R|/max(L,R)*100 arrondi à 1 décimale,
    ``null`` si un côté n'a pas été mesuré, 0.0 si les deux moyennes sont nulles).

    Les CONDITIONS de mesure sont toujours renvoyées (``conditions``) :
    placement déclaré / détaillé, calibrations MVC applicables aux DEUX côtés
    (par setup distinct de la période ; restreintes au groupe demandé s'il y en
    a un) et couverture des côtés par les mesures. ``comparable`` est vrai
    UNIQUEMENT si toutes les conditions sont réunies — sinon les ``caveats``
    stables s'empilent (``no_setup_declared``, ``setup_not_detailed``,
    ``no_mvc_calibration``, ``one_side_only``) et le frontend ne formule aucune
    conclusion. Période sans séance : agrégats vides, conditions fausses, aucun
    caveat (l'état « pas assez de données » est porté par ``session_count``).

    Erreurs : 400 (indicateur, groupe ou bornes de période invalides). L'accès
    au profil est vérifié par la vue (scope ``analytics:read``, 404 sinon).
    """
    from datetime import timedelta

    from apps.athletes.services import DASHBOARD_METRICS, _current_runs_by_session, _results_by_run
    from apps.exercises.models import MuscleGroup
    from apps.sessions.models import Session, SessionChannel
    from apps.setups.models import Calibration, SensorSetup, SetupChannel
    from apps.setups.services import applicable_calibrations

    if metric not in DASHBOARD_METRICS:
        raise AnalyticsServiceError(
            "invalid_criteria",
            f"Indicateur inconnu : {metric!r}. "
            f"Valeurs autorisées : {', '.join(DASHBOARD_METRICS)}.",
        )

    group_obj = None
    if group is not None:
        group_obj = MuscleGroup.objects.filter(code=group).first()
        if group_obj is None:
            raise AnalyticsServiceError(
                "invalid_criteria", f"Groupe musculaire inconnu : {group!r}."
            )

    now = timezone.now()
    period_end = _parse_period_bound(period_to, is_end=True) if period_to else now
    period_start = (
        _parse_period_bound(period_from, is_end=False)
        if period_from
        else now - timedelta(days=BALANCE_PERIOD_DAYS)
    )
    if period_start > period_end:
        raise AnalyticsServiceError(
            "invalid_criteria", "Période invalide : la borne haute précède la borne basse."
        )

    sessions = list(
        Session.objects.filter(
            athlete=profile,
            status=Session.Status.COMPLETED,
            created_at__gte=period_start,
            created_at__lte=period_end,
        )
        .order_by("created_at")
        .select_related("setup")
    )

    current_runs = _current_runs_by_session(sessions)
    contributing = [s for s in sessions if current_runs.get(str(s.pk)) is not None]
    results_by_run = _results_by_run(current_runs, metric)

    # Canaux des séances de la période : {(session_id, channel_id) →
    # (muscle_code, group_code, side)} + métadonnées d'affichage par muscle.
    channel_info: dict[tuple[str, int], tuple[str, str, str]] = {}
    muscle_meta: dict[str, tuple[str, str, str]] = {}  # code → (name, group_code, group_name)
    if sessions:
        for ch in SessionChannel.objects.filter(
            session__in=[s.pk for s in sessions]
        ).select_related("muscle", "muscle__muscle_group"):
            channel_info[(str(ch.session_id), ch.channel_id)] = (
                ch.muscle.code,
                ch.muscle.muscle_group.code,
                ch.side,
            )
            muscle_meta.setdefault(
                ch.muscle.code,
                (ch.muscle.name, ch.muscle.muscle_group.code, ch.muscle.muscle_group.name),
            )

    muscle_raw_values: dict[str, list[float]] = {}
    muscle_side_values: dict[tuple[str, str], list[float]] = {}  # (muscle_code, side) → valeurs
    muscle_sessions: dict[str, set] = {}  # muscle_code → séances avec ≥1 mesure
    for session in contributing:
        run = current_runs[str(session.pk)]
        seen_muscles: set[str] = set()
        for result in results_by_run.get(str(run.pk), []):
            info = channel_info.get((str(session.pk), result.channel_id))
            if info is None or result.value is None or not math.isfinite(result.value):
                continue  # canal non déclaré ou valeur non calculable : non attribuable
            muscle_code, group_code, side = info
            if group_obj is not None and group_code != group_obj.code:
                continue
            muscle_raw_values.setdefault(muscle_code, []).append(result.value)
            seen_muscles.add(muscle_code)
            if side in (SessionChannel.Side.LEFT, SessionChannel.Side.RIGHT):
                muscle_side_values.setdefault((muscle_code, side), []).append(result.value)
        for code in seen_muscles:
            muscle_sessions.setdefault(code, set()).add(session.pk)

    muscles_payload: list[dict] = []
    for muscle_code, values in muscle_raw_values.items():
        name, group_code, group_name = muscle_meta[muscle_code]
        left_values = muscle_side_values.get((muscle_code, SessionChannel.Side.LEFT), [])
        right_values = muscle_side_values.get((muscle_code, SessionChannel.Side.RIGHT), [])
        left = sum(left_values) / len(left_values) if left_values else None
        right = sum(right_values) / len(right_values) if right_values else None
        if left is not None and right is not None:
            # max == 0 (valeurs nulles des deux côtés) : aucune différence mesurable.
            asymmetry_pct = (
                round(abs(left - right) / max(left, right) * 100.0, 1)
                if max(left, right) > 0
                else 0.0
            )
        else:
            asymmetry_pct = None
        muscles_payload.append(
            {
                "code": muscle_code,
                "name": name,
                "group_code": group_code,
                "group_name": group_name,
                "value": sum(values) / len(values),
                "sides": {"left": left, "right": right},
                "asymmetry_pct": asymmetry_pct,
                "session_count": len(muscle_sessions.get(muscle_code, set())),
            }
        )
    muscles_payload.sort(key=lambda muscle: muscle["value"], reverse=True)

    caveats: list[str] = []
    if not contributing:
        setup_declared = setup_detailed = mvc_ok = False
        left_covered = right_covered = False
    else:
        setup_declared = all(s.setup is not None for s in contributing)
        setup_detailed = setup_declared and all(
            s.setup.detail_level == SensorSetup.DetailLevel.DETAILED for s in contributing
        )

        def _mvc_sides(setup) -> set[str]:
            """Côtés couverts par des calibrations MVC applicables au ``setup``.

            Une calibration n'apporte que le côté de SON canal de setup ; avec
            un groupe demandé, seules les calibrations des muscles du groupe
            comptent (une MVC d'un autre muscle ne normalise pas ce groupe).
            """
            sides: set[str] = set()
            for cal in applicable_calibrations(setup):
                if cal.type != Calibration.Type.MVC:
                    continue
                channel = cal.setup_channel
                if group_obj is not None and channel.muscle.muscle_group_id != group_obj.pk:
                    continue
                if channel.side in (SetupChannel.Side.LEFT, SetupChannel.Side.RIGHT):
                    sides.add(channel.side)
            return sides

        mvc_ok = setup_declared and all(
            {SetupChannel.Side.LEFT, SetupChannel.Side.RIGHT} <= _mvc_sides(setup)
            for setup in {s.setup for s in contributing}
        )
        left_covered = any(side == SessionChannel.Side.LEFT for (_code, side) in muscle_side_values)
        right_covered = any(
            side == SessionChannel.Side.RIGHT for (_code, side) in muscle_side_values
        )

        if not setup_declared:
            caveats.append("no_setup_declared")
        if not setup_detailed:
            caveats.append("setup_not_detailed")
        if not mvc_ok:
            caveats.append("no_mvc_calibration")
        if not (left_covered and right_covered):
            # Au moins un côté n'est pas couvert par les mesures de la période
            # (un seul côté, ou aucun côté gauche/droite — muscles médians).
            caveats.append("one_side_only")

    comparable = (
        bool(contributing)
        and setup_declared
        and setup_detailed
        and mvc_ok
        and left_covered
        and right_covered
    )

    return {
        "metric": metric,
        "group": group_obj.code if group_obj is not None else None,
        "period": {"start": period_start.date(), "end": period_end.date()},
        "session_count": len(contributing),
        "muscles": muscles_payload,
        "conditions": {
            "setup_declared": setup_declared,
            "setup_detailed": setup_detailed,
            "mvc_calibration_applicable": mvc_ok,
            "sides_covered": {"left": left_covered, "right": right_covered},
        },
        "comparable": comparable,
        "caveats": caveats,
    }


# --- Retraitement en masse ---------------------------------------------------------


def _version_key(version: str) -> tuple[int, ...]:
    """Version « X.Y.Z » → tuple numérique comparable (les parties manquantes = 0)."""
    parts = []
    for part in str(version or "").split("."):
        digits = "".join(ch for ch in part if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    return tuple(parts) or (0,)


def _parse_period_bound(value, *, is_end: bool):
    """Borne de période : datetime ISO ou date ISO (→ début/fin de journée UTC)."""
    from datetime import datetime, time

    from django.utils import dateparse, timezone

    parsed = dateparse.parse_datetime(str(value))
    if parsed is not None:
        return timezone.make_aware(parsed) if timezone.is_naive(parsed) else parsed
    day = dateparse.parse_date(str(value))
    if day is None:
        raise AnalyticsServiceError("invalid_criteria", f"Période invalide : {value!r}.")
    bound = datetime.combine(day, time.max if is_end else time.min)
    return timezone.make_aware(bound)


def select_reprocess_sessions(criteria: dict):
    """Sélection des séances à retraiter (doc 09 — revue de roadmap).

    Critères cumulatifs : ``athlete``, ``session_type``, ``since``/``until``
    (période sur ``created_at``), ``algorithm_version_below`` (version du DERNIER
    run de la séance — une séance sans run est à « version 0 », donc retenue).
    Seules les séances ``completed`` sont sélectionnables.
    """
    from apps.sessions.models import Session

    qs = Session.objects.filter(status=Session.Status.COMPLETED)
    if criteria.get("athlete"):
        qs = qs.filter(athlete_id=criteria["athlete"])
    if criteria.get("session_type"):
        qs = qs.filter(session_type=criteria["session_type"])
    if criteria.get("since"):
        qs = qs.filter(created_at__gte=_parse_period_bound(criteria["since"], is_end=False))
    if criteria.get("until"):
        qs = qs.filter(created_at__lte=_parse_period_bound(criteria["until"], is_end=True))

    below = criteria.get("algorithm_version_below")
    if not below:
        return qs
    target = _version_key(below)
    sessions = list(qs)
    latest_version: dict[str, str] = {}
    for row in (
        AnalysisRun.objects.filter(session__in=sessions)
        .order_by("-created_at")
        .values("session_id", "algorithm_version")
    ):
        latest_version.setdefault(str(row["session_id"]), row["algorithm_version"])
    selected = [s.pk for s in sessions if _version_key(latest_version.get(str(s.pk), "")) < target]
    return Session.objects.filter(pk__in=selected)


def create_reprocess_job(user, criteria: dict) -> ReprocessJob:
    """Crée un job de retraitement en masse et expédie ses lots.

    Les runs sont créés ``pending`` puis expédiés par lots (``batch_size``,
    rate limit Celery ``ANALYTICS_REPROCESS_RATE_LIMIT``) — la tâche est
    idempotente, l'expédition est best-effort observée : un échec de broker ne
    bloque pas la création du job (les runs restent reprisables).
    """
    from django.conf import settings

    session_ids = [s.pk for s in select_reprocess_sessions(criteria or {})]
    job = ReprocessJob.objects.create(
        created_by=user,
        criteria=dict(criteria or {}),
        total=len(session_ids),
        batch_size=settings.ANALYTICS_REPROCESS_BATCH_SIZE,
    )
    _dispatch_job_runs(job, session_ids)
    return job


def _dispatch_job_runs(job: ReprocessJob, session_ids: list) -> None:
    """Crée les runs manquants d'un lot de séances et les expédie (rate limit)."""
    from django.conf import settings
    from django.db.models import F

    from apps.analytics.tasks import run_analysis

    context = structlog.contextvars.get_contextvars()
    headers = {"request_id": context["request_id"]} if context.get("request_id") else None
    existing = set(
        AnalysisRun.objects.filter(reprocess_job=job, session_id__in=session_ids).values_list(
            "session_id", flat=True
        )
    )
    to_create = [sid for sid in session_ids if sid not in existing]
    created: list[AnalysisRun] = []
    for i in range(0, len(to_create), max(1, job.batch_size)):
        for sid in to_create[i : i + max(1, job.batch_size)]:
            run = AnalysisRun.objects.create(
                session_id=sid,
                status=AnalysisRun.Status.PENDING,
                algorithm_version=ALGORITHM_VERSION,
                params={},
                triggered_by=AnalysisRun.TriggeredBy.USER,
                reprocess_job=job,
            )
            created.append(run)
    for run in created:
        try:
            run_analysis.apply_async(
                [str(run.pk)], headers=headers, rate_limit=settings.ANALYTICS_REPROCESS_RATE_LIMIT
            )
        except Exception:  # noqa: BLE001 — best-effort observé (reprise possible)
            logger.exception("analytics.reprocess_dispatch_failed", run_id=run.pk)
    if created:
        ReprocessJob.objects.filter(pk=job.pk).update(dispatched=F("dispatched") + len(created))


def resume_reprocess_job(job_pk: str) -> dict:
    """Reprise d'un job interrompu : re-sélection, runs manquants, redispatch.

    - les séances de la sélection sans run pour le job obtiennent un run ;
    - les runs encore ``pending``/``running`` (zombies après crash, ``acks_late``)
      sont ré-expédiés — la tâche est idempotente, aucun doublon de résultats ;
    - ``total`` est re-synchronisé sur la sélection courante.

    Retourne le rapport du job à chaud.
    """

    from apps.analytics.tasks import run_analysis

    job = ReprocessJob.objects.filter(pk=job_pk).first()
    if job is None:
        raise AnalyticsServiceError("not_found", "Ressource introuvable.")
    session_ids = [s.pk for s in select_reprocess_sessions(job.criteria or {})]
    _dispatch_job_runs(job, session_ids)

    context = structlog.contextvars.get_contextvars()
    headers = {"request_id": context["request_id"]} if context.get("request_id") else None
    redispatched = 0
    for run in AnalysisRun.objects.filter(
        reprocess_job=job, status__in=[AnalysisRun.Status.PENDING, AnalysisRun.Status.RUNNING]
    ):
        try:
            run_analysis.apply_async([str(run.pk)], headers=headers)
            redispatched += 1
        except Exception:  # noqa: BLE001 — best-effort observé
            logger.exception("analytics.reprocess_redispatch_failed", run_id=run.pk)

    ReprocessJob.objects.filter(pk=job.pk).update(total=len(session_ids))
    job.refresh_from_db()
    report = reprocess_report(job_pk)
    report["redispatched"] = redispatched
    return report


def reprocess_report(job_pk: str) -> dict:
    """Rapport d'un job : compteurs succès/échecs + critères (doc 09)."""
    job = ReprocessJob.objects.filter(pk=job_pk).first()
    if job is None:
        raise AnalyticsServiceError("not_found", "Ressource introuvable.")
    job.refresh_from_db()
    return {
        "id": str(job.pk),
        "status": job.status,
        "criteria": job.criteria,
        "total": job.total,
        "dispatched": job.dispatched,
        "succeeded": job.succeeded,
        "failed": job.failed,
        "batch_size": job.batch_size,
    }


def record_run_completion(run: AnalysisRun) -> None:
    """Compteurs du job de retraitement après fin d'un run (appelé par la tâche).

    Incrémente ``succeeded``/``failed`` atomiquement ; quand PLUS AUCUN run du
    job n'est en cours, le job passe en état terminal : ``completed`` si aucun
    échec, ``failed`` sinon. Les runs restent tous consultables (les anciens ne
    sont jamais supprimés).
    """
    if run.reprocess_job_id is None or not run.is_terminal:
        return
    from django.db.models import F

    with transaction.atomic():
        job = ReprocessJob.objects.select_for_update().filter(pk=run.reprocess_job_id).first()
        if job is None:
            return
        field = "succeeded" if run.status == AnalysisRun.Status.SUCCEEDED else "failed"
        setattr(job, field, F(field) + 1)
        job.save(update_fields=(field, "updated_at"))
        still_active = (
            AnalysisRun.objects.filter(reprocess_job=job)
            .exclude(status__in=[AnalysisRun.Status.SUCCEEDED, AnalysisRun.Status.FAILED])
            .exists()
        )
        if not still_active:
            failed_count = AnalysisRun.objects.filter(
                reprocess_job=job, status=AnalysisRun.Status.FAILED
            ).count()
            job.status = (
                ReprocessJob.Status.COMPLETED if failed_count == 0 else ReprocessJob.Status.FAILED
            )
            job.save(update_fields=("status", "updated_at"))
