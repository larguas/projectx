"""Insights structurés d'une séance analysée (feature 12 — « analyses avancées »).

Cinq types d'insights, TOUJOURS présents dans l'ordre fixe ``INSIGHT_TYPES`` :
``muscle``, ``movement``, ``fatigue``, ``balance``, ``progress``. Chaque insight
porte une suffisance de données (``sufficient`` / ``limited`` / ``insufficient``)
et des caveats stables en snake_case ; un insight ``insufficient`` a ses champs
numériques à ``null`` (le frontend ne formule alors aucune conclusion).

Règle scientifique : la fatigue est un INDICATEUR INDIRECT — la sortie API ne
contient jamais de texte libre ni de localisation, uniquement des codes de
caveat stables (réutilisés quand ils existent déjà dans le produit :
``setup_not_declared``, ``no_applicable_calibration``, ``low_signal_quality``,
``artifact_sessions_present``, ``one_side_only``).

Aucun recalcul : les valeurs proviennent des résultats du run affiché (plus
récent épinglé, sinon plus récent réussi — même règle que
``get_session_analytics``) et des services existants (``compare_sessions``).
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from statistics import mean

from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.analytics.services import AnalyticsServiceError, _get_readable_session

#: Ordre fixe de la liste d'insights (contrat API — le frontend s'y fie).
INSIGHT_TYPES = ("muscle", "movement", "fatigue", "balance", "progress")

SUFFICIENT = "sufficient"
LIMITED = "limited"
INSUFFICIENT = "insufficient"

#: Nombre de canaux « les plus sollicités » dans l'insight ``muscle``.
MUSCLE_TOP_N = 3
#: Score qualité minimal pour qu'un canal soit considéré « correct » (pas de
#: seuil équivalent dans le moteur — décision documentée dans docs/12-ai-engine.md).
MIN_QUALITY_SCORE = 80.0


def _run_caveats(run: AnalysisRun) -> list[str]:
    """Caveats produits pendant l'analyse du run (``input_summary["caveats"]``)."""
    return [str(c) for c in ((run.input_summary or {}).get("caveats") or [])]


def _has_artifact_annotation(session) -> bool:
    from apps.sessions.models import SessionAnnotation

    return SessionAnnotation.objects.filter(
        session=session, kind=SessionAnnotation.Kind.ARTIFACT
    ).exists()


def _caveats(run: AnalysisRun, *, kinds: tuple[str, ...], has_artifact: bool) -> list[str]:
    """Caveats du run applicables à un insight + drapeau artefact de la séance.

    ``artifact_sessions_present`` (annotation « artefact » sur la séance) est un
    signal de qualité GLOBAL : il est porté par les cinq insights.
    """
    out = [c for c in _run_caveats(run) if c in kinds]
    if has_artifact:
        out.append("artifact_sessions_present")
    return out


def _dedupe(caveats: list[str]) -> list[str]:
    return list(dict.fromkeys(caveats))


def _insight(insight_type: str, sufficiency: str, caveats: list[str], data: dict) -> dict:
    return {"type": insight_type, "sufficiency": sufficiency, "caveats": caveats, "data": data}


def _selected_run(session) -> AnalysisRun | None:
    """Run affiché : le plus récent épinglé, sinon le plus récent réussi."""
    succeeded = session.analysis_runs.filter(status=AnalysisRun.Status.SUCCEEDED)
    pinned = succeeded.filter(is_pinned=True).order_by("-created_at").first()
    return pinned or succeeded.order_by("-created_at").first()


def get_session_insights(user, session_pk) -> dict:
    """Insights structurés d'une séance (contrat feature 12).

    Renvoie ``{"run", "session", "run_id", "algorithm_version", "insights"}`` —
    ``run``/``session`` sont les objets Django (traçage de la vue) ; le reste est
    le payload API. Erreurs : ``not_found`` (séance inconnue ou non lisible au
    scope ``analytics:read``), ``session_not_completed``, ``no_run``.
    """
    from apps.sessions.models import Session

    session = _get_readable_session(user, session_pk)
    if session.status != Session.Status.COMPLETED:
        raise AnalyticsServiceError(
            "session_not_completed",
            "Cette séance n'est pas terminée : les analyses ne sont pas disponibles.",
        )
    run = _selected_run(session)
    if run is None:
        raise AnalyticsServiceError("no_run", "Aucun run réussi pour cette séance.")

    has_artifact = _has_artifact_annotation(session)
    builders = (
        _muscle_insight,
        _movement_insight,
        _fatigue_insight,
        _balance_insight,
        _progress_insight,
    )
    insights = [builder(user, session, run, has_artifact) for builder in builders]
    return {
        "run": run,
        "session": session,
        "run_id": str(run.pk),
        "algorithm_version": run.algorithm_version,
        "insights": insights,
    }


# --- Lecture des résultats du run ---------------------------------------------------


def _window_results(run: AnalysisRun, metric: str) -> list[AnalyticsResult]:
    """Résultats de portée ``window`` pour une métrique (tous canaux confondus)."""
    return list(
        AnalyticsResult.objects.filter(
            run=run, metric=metric, scope=AnalyticsResult.Scope.WINDOW
        ).order_by("channel_id", "window_start")
    )


def _session_result(run: AnalysisRun, metric: str) -> AnalyticsResult | None:
    """Résultat de portée ``session`` pour une métrique (premier trouvé)."""
    return (
        AnalyticsResult.objects.filter(run=run, metric=metric, scope=AnalyticsResult.Scope.SESSION)
        .order_by("channel_id")
        .first()
    )


def _window_series(result: AnalyticsResult, cache: dict | None = None) -> list[float | None] | None:
    """Valeurs par fenêtre d'un résultat ``window`` (série inline ou fichier).

    Les positions sont conservées (valeurs non finies → ``None``) : le découpage
    première/deuxième moitié se fait sur l'index. ``cache`` évite de recharger un
    même fichier ``ProcessedFile`` pour plusieurs métriques d'un même canal.
    """
    import numpy as np

    from apps.analytics.models import ProcessedFile
    from apps.signal_processing.engine.types import FeatureResult
    from core.storage import get_raw_store

    payload = result.result or {}
    series = payload.get("series")
    if series is not None:
        return list(series)
    file_pk = payload.get("file")
    if file_pk is None:
        return None
    cache = cache if cache is not None else {}
    fr = cache.get(file_pk)
    if fr is None:
        pf = ProcessedFile.objects.filter(pk=file_pk).first()
        if pf is None:
            return None
        fr = FeatureResult.load_npz(get_raw_store().root / pf.storage_path)
        cache[file_pk] = fr
    values = fr.values
    if isinstance(values, Mapping):
        # Fichier EMG : {métrique : [array par canal]} — un seul canal par fichier.
        per_channel = values.get(result.metric)
        if per_channel is None:
            return None
        if isinstance(per_channel, (list, tuple)):
            per_channel = per_channel[0]
        values = per_channel
    return [
        None if v is None or not math.isfinite(float(v)) else float(v)
        for v in np.asarray(values).ravel()
    ]


def _muscle_insight(user, session, run: AnalysisRun, has_artifact: bool) -> dict:
    """Canal le plus sollicité : top 3 par RMS moyen + placement déclaré.

    Suffisance : ``sufficient`` si ≥1 canal mesuré a un placement ET une qualité
    correcte (score ≥ ``MIN_QUALITY_SCORE``) ; ``limited`` si mesuré sans
    placement/qualité ; ``insufficient`` si aucun résultat EMG.
    """
    from apps.sessions.models import SessionChannel

    caveats = _caveats(
        run, kinds=("setup_not_declared", "no_applicable_calibration"), has_artifact=has_artifact
    )
    channels_by_id = {
        ch.channel_id: ch
        for ch in SessionChannel.objects.filter(session=session).select_related("muscle")
    }
    quality_by_channel = {
        r.channel_id: r.value
        for r in AnalyticsResult.objects.filter(
            run=run, metric="quality_score", scope=AnalyticsResult.Scope.SESSION
        )
        if r.channel_id is not None and isinstance(r.value, (int, float))
    }

    entries = []  # (channel_id, mean_rms, muscle_code | None, side | None)
    for r in _window_results(run, "rms"):
        if r.channel_id is None or not (
            isinstance(r.value, (int, float)) and math.isfinite(r.value)
        ):
            continue
        ch = channels_by_id.get(r.channel_id)
        muscle_code = ch.muscle.code if (ch is not None and ch.muscle_id is not None) else None
        side = ch.side if ch is not None else None
        entries.append((r.channel_id, float(r.value), muscle_code, side))

    if not entries:
        return _insight("muscle", INSUFFICIENT, caveats, {"channels": []})

    ranked = sorted(entries, key=lambda e: e[1], reverse=True)[:MUSCLE_TOP_N]
    top_sum = sum(e[1] for e in ranked)
    channels = [
        {
            "channel_id": channel_id,
            "muscle_code": muscle_code,
            "side": side,
            "mean_rms": value,
            "share_pct": round(value / top_sum * 100.0, 1) if top_sum > 0 else None,
        }
        for channel_id, value, muscle_code, side in ranked
    ]

    good_quality = {
        e[0]
        for e in entries
        if isinstance(quality_by_channel.get(e[0]), (int, float))
        and quality_by_channel[e[0]] >= MIN_QUALITY_SCORE
    }
    if not any(e[2] is not None for e in entries):
        caveats.append("setup_not_declared")  # placement absent au niveau canal
    if not all(e[0] in good_quality for e in ranked):
        caveats.append("low_signal_quality")
    sufficiency = (
        SUFFICIENT if any(e[2] is not None and e[0] in good_quality for e in entries) else LIMITED
    )
    return _insight("muscle", sufficiency, _dedupe(caveats), {"channels": channels})


def _movement_insight(user, session, run: AnalysisRun, has_artifact: bool) -> dict:
    """Activité de la séance : répétitions + normes IMU + durée.

    Suffisance : ``sufficient`` si répétitions ET séries IMU ; ``limited`` si
    l'un des deux seulement ; ``insufficient`` si aucun (champs à ``null``).
    """
    caveats = _caveats(run, kinds=(), has_artifact=has_artifact)

    rep = _session_result(run, "repetition_count")
    repetition_count = None
    if rep is not None and isinstance(rep.value, (int, float)) and math.isfinite(rep.value):
        repetition_count = int(rep.value)

    imu_means: dict[str, float | None] = {}
    for metric in ("angular_speed", "accel_norm"):
        values = [
            r.value
            for r in _window_results(run, metric)
            if isinstance(r.value, (int, float)) and math.isfinite(r.value)
        ]
        imu_means[metric] = mean(values) if values else None
    has_imu_series = any(v is not None for v in imu_means.values())

    ends = [
        r.window_end
        for r in AnalyticsResult.objects.filter(run=run, scope=AnalyticsResult.Scope.WINDOW)
        if r.window_end is not None
    ]
    duration_s = round(max(ends), 1) if ends else None

    if repetition_count is not None and has_imu_series:
        sufficiency = SUFFICIENT
    elif repetition_count is not None or has_imu_series:
        sufficiency = LIMITED
    else:
        sufficiency = INSUFFICIENT
        data = {
            "repetition_count": None,
            "angular_speed_mean": None,
            "accel_norm_mean": None,
            "duration_s": None,
        }
        return _insight("movement", sufficiency, caveats, data)

    data = {
        "repetition_count": repetition_count,
        "angular_speed_mean": imu_means["angular_speed"],
        "accel_norm_mean": imu_means["accel_norm"],
        "duration_s": duration_s,
    }
    return _insight("movement", sufficiency, caveats, data)


def _median_freq_series(
    run: AnalysisRun, cache: dict | None = None
) -> dict[int, list[float | None]]:
    """Séries ``median_freq`` par canal EMG (canal → valeurs par fenêtre)."""
    out: dict[int, list[float | None]] = {}
    for r in _window_results(run, "median_freq"):
        if r.channel_id is None:
            continue
        series = _window_series(r, cache)
        if series:
            out[r.channel_id] = series
    return out


def _fatigue_halves(
    series_by_channel: dict[int, list[float | None]],
) -> tuple[float | None, float | None, int]:
    """Moyennes première/deuxième moitié de ``median_freq`` (indicateur indirect).

    Par canal : moyenne des valeurs finies de chaque moitié ; puis moyenne des
    canaux. Retourne ``(first_mean, second_mean, fenêtres par moitié)`` —
    ``None`` si non calculable.
    """
    first_means: list[float] = []
    second_means: list[float] = []
    max_half = 0
    for series in series_by_channel.values():
        half = len(series) // 2
        if half == 0:
            continue
        max_half = max(max_half, half)
        first = [v for v in series[:half] if v is not None and math.isfinite(v)]
        second = [v for v in series[half:] if v is not None and math.isfinite(v)]
        if first and second:
            first_means.append(mean(first))
            second_means.append(mean(second))
    if not first_means or not second_means:
        return None, None, max_half
    return mean(first_means), mean(second_means), max_half


def _fatigue_insight(user, session, run: AnalysisRun, has_artifact: bool) -> dict:
    """Dérive de ``median_freq`` première → deuxième moitié (indicateur indirect).

    Suffisance : ``sufficient`` ≥16 fenêtres à ``median_freq`` finie ;
    ``limited`` 8–15 ; ``insufficient`` <8 — les deux derniers portent le caveat
    ``insufficient_windows``. Aucune localisation ni texte libre dans la sortie.
    """
    caveats = _caveats(run, kinds=(), has_artifact=has_artifact)
    series_by_channel = _median_freq_series(run)

    n_finite = 0
    for series in series_by_channel.values():
        n_finite = max(n_finite, sum(1 for v in series if v is not None and math.isfinite(v)))
    if n_finite >= 16:
        sufficiency = SUFFICIENT
    elif n_finite >= 8:
        sufficiency = LIMITED
    else:
        sufficiency = INSUFFICIENT

    first_mean, second_mean, windows_used = _fatigue_halves(series_by_channel)
    drift_pct = None
    direction = None
    if first_mean is not None and second_mean is not None:
        if first_mean == 0 or not math.isfinite(first_mean):
            direction = "stable"
        else:
            drift_pct = round((second_mean - first_mean) / first_mean * 100.0, 1)
            # Seuil de stabilité : |dérive| < 5 %.
            direction = (
                "increase" if drift_pct >= 5 else "decrease" if drift_pct <= -5 else "stable"
            )

    if sufficiency == INSUFFICIENT:
        data = {"drift_pct": None, "direction": None, "windows_used": None}
    else:
        data = {
            "drift_pct": drift_pct,
            "direction": direction,
            "windows_used": windows_used if windows_used > 0 else None,
        }
    if sufficiency in (LIMITED, INSUFFICIENT):
        caveats.append("insufficient_windows")
    return _insight("fatigue", sufficiency, _dedupe(caveats), data)


def _balance_insight(user, session, run: AnalysisRun, has_artifact: bool) -> dict:
    """Équilibre gauche/droite des paires de canaux du placement déclaré.

    ``diff_pct`` = |L−R|/max(L,R)*100 (1 décimale), ``null`` si un côté manque ;
    ``comparable`` uniquement si toutes les paires ont les deux côtés mesurés.
    Caveats : ``setup_not_detailed`` (placement non détaillé), ``one_side_only``
    (une paire n'a qu'un côté). Suffisance : ``sufficient`` ≥1 paire comparable,
    ``limited`` paires mesurées aucune comparable, ``insufficient`` pas de
    placement déclaré.
    """
    from apps.sessions.models import SessionChannel
    from apps.setups.models import SensorSetup

    caveats = _caveats(
        run, kinds=("setup_not_declared", "no_applicable_calibration"), has_artifact=has_artifact
    )
    channels = list(SessionChannel.objects.filter(session=session).select_related("muscle"))
    placed = [ch for ch in channels if ch.muscle_id is not None]

    rms_by_channel = {
        r.channel_id: float(r.value)
        for r in _window_results(run, "rms")
        if r.channel_id is not None and isinstance(r.value, (int, float)) and math.isfinite(r.value)
    }

    if session.setup is None or not placed:
        caveats.append("setup_not_declared")
        return _insight(
            "balance", INSUFFICIENT, _dedupe(caveats), {"pairs": [], "comparable": False}
        )

    if session.setup.detail_level != SensorSetup.DetailLevel.DETAILED:
        caveats.append("setup_not_detailed")

    sides_by_muscle: dict[str, dict[str, list[float]]] = {}
    for ch in placed:
        value = rms_by_channel.get(ch.channel_id)
        if value is None or ch.side not in (SessionChannel.Side.LEFT, SessionChannel.Side.RIGHT):
            continue
        sides_by_muscle.setdefault(ch.muscle.code, {}).setdefault(ch.side, []).append(value)

    pairs: list[dict] = []
    one_side = False
    for muscle_code in sorted(sides_by_muscle):
        sides = sides_by_muscle[muscle_code]
        left = mean(sides[SessionChannel.Side.LEFT]) if SessionChannel.Side.LEFT in sides else None
        right = (
            mean(sides[SessionChannel.Side.RIGHT]) if SessionChannel.Side.RIGHT in sides else None
        )
        if left is not None and right is not None:
            diff_pct = (
                round(abs(left - right) / max(left, right) * 100.0, 1)
                if max(left, right) > 0
                else 0.0
            )
        else:
            diff_pct = None
            one_side = True
        pairs.append(
            {"muscle_code": muscle_code, "left": left, "right": right, "diff_pct": diff_pct}
        )

    if not pairs:
        # Placement déclaré mais aucun canal gauche/droite mesuré (ex. muscles médians).
        return _insight(
            "balance", INSUFFICIENT, _dedupe(caveats), {"pairs": [], "comparable": False}
        )

    comparable = all(p["diff_pct"] is not None for p in pairs)
    if one_side:
        caveats.append("one_side_only")
    sufficiency = SUFFICIENT if comparable else LIMITED
    return _insight(
        "balance", sufficiency, _dedupe(caveats), {"pairs": pairs, "comparable": comparable}
    )


def _progress_insight(user, session, run: AnalysisRun, has_artifact: bool) -> dict:
    """Comparaison avec la séance analysée précédente du même sportif.

    « Précédente » : terminée, ayant un run réussi, antérieure à celle-ci — et de
    même exercice si celui-ci est déclaré. La comparabilité réutilise
    ``compare_sessions`` (niveaux + caveats stables fusionnés ici). Suffisance :
    ``sufficient`` si le niveau est ``identical``/``equivalent``, ``limited`` si
    ``approximate``/``different``, sinon ``insufficient`` (+ caveat
    ``no_previous_session`` s'il n'y a pas de séance précédente).
    """
    from apps.analytics.services import compare_sessions
    from apps.sessions.models import Session

    caveats = _caveats(run, kinds=(), has_artifact=has_artifact)
    previous = (
        Session.objects.filter(
            athlete=session.athlete,
            status=Session.Status.COMPLETED,
            created_at__lt=session.created_at,
        )
        .exclude(pk=session.pk)
        .filter(analysis_runs__status=AnalysisRun.Status.SUCCEEDED)
        .order_by("-created_at")
        .select_related("setup", "exercise")
        .distinct()
    )
    if session.exercise_id is not None:
        previous = previous.filter(exercise=session.exercise_id)
    prev = previous.first()
    if prev is None:
        caveats.append("no_previous_session")
        return _insight(
            "progress",
            INSUFFICIENT,
            caveats,
            {"previous_session_id": None, "level": None, "reasons": []},
        )

    comparison = compare_sessions(user, str(session.athlete_id), str(prev.pk), str(session.pk))
    level = comparison["setup_comparison"]["level"]
    caveats.extend(comparison["caveats"])
    if level in ("identical", "equivalent"):
        sufficiency = SUFFICIENT
    elif level in ("approximate", "different"):
        sufficiency = LIMITED
    else:  # « unknown » : comparabilité non établie
        sufficiency = INSUFFICIENT
    data = {
        "previous_session_id": str(prev.pk),
        "level": level,
        "reasons": comparison["setup_comparison"]["reasons"],
    }
    return _insight("progress", sufficiency, _dedupe(caveats), data)
