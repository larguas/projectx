"""Couche de services de la feature 03 (app ``athletes``).

Le profil sportif est créé À LA DEMANDE (pas à l'inscription) :
``create_own_profile`` est appelé par ``POST /api/v1/athletes/``. La mise à
jour reste réservée au propriétaire du profil — les grants n'autorisent que la
lecture des données métier, pas la modification du profil.

Le champ ``weight_kg`` du profil et le suivi pondéral (feature 15) partagent
la même donnée : une saisie du profil devient la pesée du jour
(``bodyweight.services.record_profile_weight``), et chaque pesée resynchronise
le profil — les deux sens laissent le profil à jour, sans double saisie.

Les erreurs lèvent ``AthletesServiceError`` avec un code stable mappé en HTTP
par les vues (``conflict`` -> 409, ``forbidden`` -> 403).

Synthèse du tableau de bord (F13) : ``get_dashboard_summary`` reproduit à
l'identique l'agrégation côté client (frontend F13 ``aggregate.ts``) —
compteurs de fenêtres glissantes, durée cumulée, séances à examiner et
tendance par séance sur la fenêtre.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING

from django.utils import timezone

if TYPE_CHECKING:  # pragma: no cover — annotations uniquement (pas de cycle)
    from apps.analytics.models import AnalysisRun, AnalyticsResult
    from apps.athletes.models import AthleteProfile
    from apps.sessions.models import Session


class AthletesServiceError(Exception):
    """Erreur métier des services athletes ; ``code`` est le code stable de l'API."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def get_own_profile(user):
    """Profil sportif de ``user`` ou ``None`` (pas encore créé)."""
    from apps.athletes.models import AthleteProfile

    return AthleteProfile.objects.filter(user=user).first()


def create_own_profile(user, data: dict):
    """Crée le profil sportif de ``user`` ; ``conflict`` s'il existe déjà.

    Un poids renseigné à la création alimente le suivi pondéral : la pesée
    du jour est créée automatiquement (cf. ``record_profile_weight``) — la
    section « Poids » se remplit sans double saisie.
    """
    from apps.athletes.models import AthleteProfile
    from apps.bodyweight.services import record_profile_weight

    if AthleteProfile.objects.filter(user=user).exists():
        raise AthletesServiceError("conflict", "Vous avez déjà un profil sportif.")
    profile = AthleteProfile.objects.create(user=user, **data)
    record_profile_weight(profile, previous_weight_kg=None)
    return profile


def update_own_profile(user, profile, data: dict):
    """Met à jour le profil ; seul le propriétaire peut le faire.

    Une modification du champ poids se répercute sur les pesées : la pesée
    du jour est créée ou mise à jour (cf. ``record_profile_weight``) ; une
    sauvegarde sans changement de poids n'en crée aucune.
    """
    from apps.bodyweight.services import record_profile_weight

    if profile.user_id != user.pk:
        raise AthletesServiceError("forbidden", "Seul le propriétaire peut modifier ce profil.")
    previous_weight_kg = profile.weight_kg
    for field, value in data.items():
        setattr(profile, field, value)
    profile.save()
    if "weight_kg" in data:
        record_profile_weight(profile, previous_weight_kg=previous_weight_kg)
    return profile


# --- Synthèse du tableau de bord (F13) ------------------------------------------


#: Fenêtres glissantes du tableau de bord — mêmes valeurs que le frontend F13
#: (``PERIOD_DAYS`` : week = 7 j, month = 30 j, quarter = 90 j).
DASHBOARD_PERIODS: dict[str, int] = {"week": 7, "month": 30, "quarter": 90}

#: Indicateurs de tendance — mêmes identifiants que le mapping frontend
#: (``METRIC_ID_BY_BACKEND``) et que les valeurs ``AnalyticsResult.metric``.
DASHBOARD_METRICS: tuple[str, ...] = (
    "rms",
    "mav",
    "iemg",
    "peak",
    "mean_freq",
    "median_freq",
    "zero_crossing_rate",
    "waveform_length",
)

#: Date de référence pour le tri quand ``created_at`` est absent (frontend : 0,
#: soit l'époque UTC) — défensif, ``auto_now_add`` rend le cas théorique.
_EPOCH_UTC = datetime(1970, 1, 1, tzinfo=UTC)

#: Bloc ``muscles`` : fenêtre et métrique FIXES (indépendantes de
#: ``period_days`` / ``metric`` — même principe que le bloc sessions) ; les
#: visualisations par zone corporelle affichent des agrégats RMS sur 30 jours.
MUSCLE_PERIOD_DAYS = 30
MUSCLE_METRIC = "rms"

#: Bloc ``daily_activity`` : nombre de jours UTC les plus récents affichés
#: (jours vides inclus, à zéro).
DAILY_ACTIVITY_DAYS = 14

#: Bloc ``heatmap`` : fenêtre FIXE — jours UTC les plus récents de la grille
#: annuelle du tableau de bord (jours vides inclus, à zéro) ; indépendante de
#: ``period_days`` / ``metric`` (même principe que le bloc muscles).
HEATMAP_DAYS = 365


def _session_duration_s(session: Session) -> float | None:
    """Durée d'une séance en secondes (frontend ``durationS``).

    ``None`` si début/fin absents ou si la durée n'est pas finie et ≥ 0 —
    ces séances ne comptent PAS dans la durée cumulée.
    """
    if session.started_at is None or session.ended_at is None:
        return None
    seconds = (session.ended_at - session.started_at).total_seconds()
    return seconds if math.isfinite(seconds) and seconds >= 0 else None


def _is_attention(session: Session) -> bool:
    """Séance à examiner : échouée ou avec une liste ``warnings`` non vide.

    Même règle que les lignes de liste (``SessionListSerializer.get_warnings``) :
    les avertissements ne sont non vides que si le placement n'est pas déclaré.
    """
    from apps.sessions.models import Session

    return session.status == Session.Status.FAILED or not session.setup_declared


def _mean_window_metric(results: Sequence[AnalyticsResult]) -> float | None:
    """Moyenne d'un indicateur de portée ``window`` sur les canaux (``meanWindowMetric``).

    Seules les valeurs finies sont comptées ; ``None`` si aucune valeur
    calculable (la séance est alors exclue de la tendance — pas de point à 0).
    """
    values = [r.value for r in results if r.value is not None and math.isfinite(r.value)]
    return sum(values) / len(values) if values else None


def _current_runs_by_session(sessions: Sequence[Session]) -> dict[str, AnalysisRun]:
    """« Run courant » par séance — même sélection que ``get_session_analytics``.

    Le run réussi le plus récent, SANS compter si un run réussi est épinglé
    (l'épingle reste le run affiché). Chargé en une seule requête pour toutes
    les séances (pas d'appel par séance) : l'ordre ``-created_at`` fait que le
    premier run vu par séance est le plus récent, et le premier épinglé vu est
    le run épinglé à retenir. Clés : ``str(session_id)``.
    """
    from apps.analytics.models import AnalysisRun

    if not sessions:
        return {}
    latest: dict[str, AnalysisRun] = {}
    pinned: dict[str, AnalysisRun] = {}
    for run in AnalysisRun.objects.filter(
        session__in=[s.pk for s in sessions], status=AnalysisRun.Status.SUCCEEDED
    ).order_by("-created_at"):
        session_id = str(run.session_id)
        if session_id not in pinned and run.is_pinned:
            pinned[session_id] = run
        latest.setdefault(session_id, run)
    return {session_id: pinned.get(session_id, latest[session_id]) for session_id in latest}


def _results_by_run(runs: dict[str, AnalysisRun], metric: str) -> dict[str, list[AnalyticsResult]]:
    """Résultats de portée ``window`` par run courant, pour l'indicateur donné.

    Une seule requête pour TOUS les runs (pas d'appel par run). Clés :
    ``str(run_id)``. Le bloc muscles réutilise ces résultats quand la métrique
    demandée est déjà celle du bloc (``rms``) sur la même fenêtre.
    """
    from apps.analytics.models import AnalyticsResult

    results_by_run: dict[str, list[AnalyticsResult]] = {}
    if not runs:
        return results_by_run
    for result in AnalyticsResult.objects.filter(
        run_id__in=[run.pk for run in runs.values()],
        scope=AnalyticsResult.Scope.WINDOW,
        metric=metric,
        channel_id__isnull=False,
    ):
        results_by_run.setdefault(str(result.run_id), []).append(result)
    return results_by_run


def get_dashboard_summary(
    profile: AthleteProfile, period_days: int, metric: str, zone: str | None = None
) -> dict:
    """Synthèse du tableau de bord d'un profil sportif (F13).

    Reproduit à l'identique l'agrégation côté client (frontend ``aggregate.ts``),
    calculée côté serveur :

    - ``sessions`` : compteurs des fenêtres glissantes 7/30/90 jours (séances
      créées depuis ``now - N`` jours, tous statuts confondus), mêmes compteurs
      sur les fenêtres PRÉCÉDENTES de même longueur (séances terminées —
      comparaison période sur période : [now−14 j, now−7 j) et
      [now−60 j, now−30 j)), durée cumulée (début ET fin présents, durée ≥ 0 —
      ``None`` si aucune séance mesurable), dernière séance (max ``created_at``,
      sérialisée comme les lignes de liste), séances à examiner (échouées ou avec
      avertissements, plus récentes d'abord) et leur nombre, séances terminées ;
    - ``daily_activity`` : TOUJOURS 14 jours UTC les plus récents (du plus ancien
      au plus récent, jours vides à zéro) — séances terminées démarrées ce jour-là
      et somme de leurs durées (0.0 si aucune) ;
    - ``heatmap`` : fenêtre FIXE de 365 jours UTC les plus récents (du plus
      ancien au plus récent, jours vides à zéro) — mêmes sémantiques que
      ``daily_activity`` ; grille annuelle d'activité du tableau de bord,
      indépendante de ``period_days`` / ``metric`` ;
    - ``trend`` : un point par séance TERMINÉE de la fenêtre (``created_at >=
      now - period_days``) ayant un run réussi ET une valeur calculable — moyenne
      des résultats de portée ``window`` pour l'indicateur demandé, sur les canaux
      du « run courant » ; tri chronologique croissant. Si ``zone`` est fournie
      (code d'un groupe musculaire), seuls les canaux dont le muscle appartient au
      groupe comptent — une séance sans canal dans la zone n'a pas de point
      (graphique honnête, même principe que l'existant). Les réserves sont
      l'union dédoublonnée des caveats des runs courants (inchangées par le filtre
      de zone — les séances sans run réussi n'en apportent pas) ;
    - ``muscles`` : fenêtre FIXE de 30 jours et métrique FIXE ``rms``
      (indépendantes de ``period_days`` / ``metric``, comme le bloc sessions).
      Uniquement les groupes/muscles ayant ≥1 canal mesuré avec run réussi dans la
      fenêtre : ``value`` = moyenne des résultats de portée ``window`` des canaux
      du groupe/muscle, ``session_count`` = séances terminées avec ≥1 point,
      ``groups[].trend`` = valeur par séance (moyenne des canaux de la séance),
      tri par ``value`` décroissant ; ``muscles[].sides`` = moyennes par côté
      (``null`` si non mesuré — les muscles médians ont donc {left: null,
      right: null} mais une ``value`` renseignée) et ``asymmetry_pct`` =
      |L−R|/max(L,R)*100 arrondi à 1 décimale (``null`` sauf si les deux côtés
      sont mesurés). Les réserves sont l'union des caveats des runs utilisés.
      Valeurs flottantes BRUTES — le frontend formate.

    Retourne un dict prêt à être sérialisé par ``AthleteSummarySerializer``
    (séances en instances modèle, tendance en valeurs pures).
    """
    from apps.sessions.models import Session, SessionChannel

    now = timezone.now()
    sessions: list[Session] = list(
        Session.objects.filter(athlete=profile)
        .order_by("-created_at")
        .select_related("athlete", "setup", "exercise", "workout")
    )

    def _count_since(days: int) -> int:
        since = now - timedelta(days=days)
        return sum(1 for s in sessions if s.created_at is not None and s.created_at >= since)

    # Fenêtres PRÉCÉDENTES de même longueur (séances terminées uniquement) :
    # [now−2N, now−N) — comparaison période sur période du dashboard.
    def _previous_count(days: int) -> int:
        start = now - timedelta(days=2 * days)
        end = now - timedelta(days=days)
        return sum(
            1
            for s in sessions
            if s.status == Session.Status.COMPLETED
            and s.created_at is not None
            and start <= s.created_at < end
        )

    durations = [d for d in (_session_duration_s(s) for s in sessions) if d is not None]

    # Dernière séance : max ``created_at`` (la liste est déjà triée décroissante).
    last_session: Session | None = next((s for s in sessions if s.created_at is not None), None)

    # Séances à examiner, plus récentes d'abord (tri stable — ordre de liste en cas d'égalité).
    attention = sorted(
        (s for s in sessions if _is_attention(s)),
        key=lambda s: s.created_at or _EPOCH_UTC,
        reverse=True,
    )

    completed_count = sum(1 for s in sessions if s.status == Session.Status.COMPLETED)

    # --- Activité quotidienne (14 jours) + heatmap annuelle (365 jours) : du plus
    # ancien au plus récent, jours vides à zéro ; mêmes sémantiques (séances
    # terminées démarrées ce jour-là UTC + somme des durées mesurables). Une seule
    # passe sur les séances : la journée UTC de ``started_at`` fait foi dans les
    # deux blocs (``created_at`` ne pilote que les fenêtres glissantes).
    today = now.astimezone(UTC).date()
    daily: list[dict] = [
        {"date": today - timedelta(days=offset), "session_count": 0, "duration_s": 0.0}
        for offset in range(DAILY_ACTIVITY_DAYS - 1, -1, -1)
    ]
    day_index = {entry["date"]: i for i, entry in enumerate(daily)}
    heatmap: list[dict] = [
        {"date": today - timedelta(days=offset), "session_count": 0, "duration_s": 0.0}
        for offset in range(HEATMAP_DAYS - 1, -1, -1)
    ]
    heatmap_index = {entry["date"]: i for i, entry in enumerate(heatmap)}
    for s in sessions:
        if s.status != Session.Status.COMPLETED or s.started_at is None:
            continue
        started_day = s.started_at.astimezone(UTC).date()
        duration = _session_duration_s(s)
        index = day_index.get(started_day)
        if index is not None:
            daily[index]["session_count"] += 1
            if duration is not None:
                daily[index]["duration_s"] += duration
        heatmap_idx = heatmap_index.get(started_day)
        if heatmap_idx is not None:
            heatmap[heatmap_idx]["session_count"] += 1
            if duration is not None:
                heatmap[heatmap_idx]["duration_s"] += duration

    # --- Tendance + muscles : séances terminées de leurs fenêtres et runs courants.
    trend_since = now - timedelta(days=period_days)
    muscle_since = now - timedelta(days=MUSCLE_PERIOD_DAYS)
    window_completed = [
        s
        for s in sessions
        if s.status == Session.Status.COMPLETED
        and s.created_at is not None
        and s.created_at >= trend_since
    ]
    muscle_window_completed = [
        s
        for s in sessions
        if s.status == Session.Status.COMPLETED
        and s.created_at is not None
        and s.created_at >= muscle_since
    ]
    current_runs = _current_runs_by_session(window_completed)
    muscle_runs = (
        current_runs
        if set(s.pk for s in window_completed) == set(s.pk for s in muscle_window_completed)
        else _current_runs_by_session(muscle_window_completed)
    )

    # Canaux des séances terminées des deux fenêtres (une seule requête — l'union
    # couvre la plus large) : {(session_id, channel_id) → (muscle_code, group_code,
    # side)} + métadonnées d'affichage par muscle/groupe.
    all_since = min(trend_since, muscle_since)
    channel_sessions = [
        s
        for s in sessions
        if s.status == Session.Status.COMPLETED
        and s.created_at is not None
        and s.created_at >= all_since
    ]
    channel_info: dict[tuple[str, int], tuple[str, str, str]] = {}
    muscle_meta: dict[
        str, tuple[str, str, str, str]
    ] = {}  # code → (name, group_code, group_name, body_region)
    group_meta: dict[str, tuple[str, str]] = {}  # code → (name, body_region)
    if channel_sessions:
        for ch in SessionChannel.objects.filter(
            session__in=[s.pk for s in channel_sessions]
        ).select_related("muscle", "muscle__muscle_group"):
            channel_info[(str(ch.session_id), ch.channel_id)] = (
                ch.muscle.code,
                ch.muscle.muscle_group.code,
                ch.side,
            )
            muscle_meta.setdefault(
                ch.muscle.code,
                (
                    ch.muscle.name,
                    ch.muscle.muscle_group.code,
                    ch.muscle.muscle_group.name,
                    ch.muscle.muscle_group.body_region,
                ),
            )
            group_meta.setdefault(
                ch.muscle.muscle_group.code,
                (ch.muscle.muscle_group.name, ch.muscle.muscle_group.body_region),
            )

    trend_results_by_run = _results_by_run(current_runs, metric)
    # Le bloc muscles a besoin de ``rms`` : mêmes résultats que la tendance quand
    # la métrique demandée est déjà rms sur la même fenêtre (sinon 2e requête).
    muscle_results_by_run = (
        trend_results_by_run
        if metric == MUSCLE_METRIC and muscle_runs is current_runs
        else _results_by_run(muscle_runs, MUSCLE_METRIC)
    )

    points: list[dict] = []
    for session in sorted(window_completed, key=lambda s: s.created_at):
        run = current_runs.get(str(session.pk))
        if run is None:
            continue  # pas de run réussi : pas de point (graphique honnête)
        results = trend_results_by_run.get(str(run.pk), [])
        if zone is not None:
            session_id = str(session.pk)
            results = [
                r
                for r in results
                if channel_info.get((session_id, r.channel_id)) is not None
                and channel_info[(session_id, r.channel_id)][1] == zone
            ]
        value = _mean_window_metric(results)
        if value is None:
            continue  # aucune valeur calculable : pas de point à 0 ni null
        points.append({"session_id": str(session.pk), "date": session.created_at, "value": value})

    # Caveats : union des runs courants des séances terminées de la fenêtre —
    # ordre d'apparition = ordre de liste (``-created_at``, comme le frontend).
    # Inchangées par le filtre de zone (collecte sur TOUTES les séances).
    caveats: dict[str, None] = {}
    for session in window_completed:
        run = current_runs.get(str(session.pk))
        if run is None:
            continue
        for code in (run.input_summary or {}).get("caveats", []):
            caveats.setdefault(code, None)

    # --- Muscles : agrégats par groupe/muscle sur la fenêtre fixe (rms).
    group_by_session: dict[str, list[tuple[Session, float]]] = {}  # code → [(session, moyenne)]
    muscle_by_session: dict[str, list[tuple[Session, float]]] = {}
    group_raw_values: dict[str, list[float]] = {}
    muscle_raw_values: dict[str, list[float]] = {}
    muscle_side_values: dict[tuple[str, str], list[float]] = {}  # (muscle_code, side) → valeurs
    for session in muscle_window_completed:
        run = muscle_runs.get(str(session.pk))
        if run is None:
            continue
        group_values: dict[str, list[float]] = {}
        muscle_values: dict[str, list[float]] = {}
        for result in muscle_results_by_run.get(str(run.pk), []):
            info = channel_info.get((str(session.pk), result.channel_id))
            if info is None or result.value is None or not math.isfinite(result.value):
                continue  # canal non déclaré ou valeur non calculable : non attribuable
            muscle_code, group_code, side = info
            group_values.setdefault(group_code, []).append(result.value)
            muscle_values.setdefault(muscle_code, []).append(result.value)
            if side in (SessionChannel.Side.LEFT, SessionChannel.Side.RIGHT):
                muscle_side_values.setdefault((muscle_code, side), []).append(result.value)
        for group_code, values in group_values.items():
            group_by_session.setdefault(group_code, []).append((session, sum(values) / len(values)))
            group_raw_values.setdefault(group_code, []).extend(values)
        for muscle_code, values in muscle_values.items():
            muscle_by_session.setdefault(muscle_code, []).append(
                (session, sum(values) / len(values))
            )
            muscle_raw_values.setdefault(muscle_code, []).extend(values)

    groups_payload: list[dict] = []
    for group_code, entries in group_by_session.items():
        name, body_region = group_meta[group_code]
        groups_payload.append(
            {
                "code": group_code,
                "name": name,
                "body_region": body_region,
                "value": sum(group_raw_values[group_code]) / len(group_raw_values[group_code]),
                "session_count": len(entries),
                "trend": [
                    {"session_id": str(s.pk), "date": s.created_at, "value": mean}
                    for s, mean in sorted(entries, key=lambda entry: entry[0].created_at)
                ],
            }
        )
    groups_payload.sort(key=lambda group: group["value"], reverse=True)

    muscles_payload: list[dict] = []
    for muscle_code, _entries in muscle_by_session.items():
        name, group_code, group_name, body_region = muscle_meta[muscle_code]
        left_values = muscle_side_values.get((muscle_code, SessionChannel.Side.LEFT), [])
        right_values = muscle_side_values.get((muscle_code, SessionChannel.Side.RIGHT), [])
        left = sum(left_values) / len(left_values) if left_values else None
        right = sum(right_values) / len(right_values) if right_values else None
        if left is not None and right is not None:
            # max == 0 (RMS nul des deux côtés) : aucune différence mesurable.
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
                "body_region": body_region,
                "value": sum(muscle_raw_values[muscle_code]) / len(muscle_raw_values[muscle_code]),
                "sides": {"left": left, "right": right},
                "asymmetry_pct": asymmetry_pct,
            }
        )
    muscles_payload.sort(key=lambda muscle: muscle["value"], reverse=True)

    # Caveats du bloc muscles : union des runs courants de la fenêtre muscles.
    muscle_caveats: dict[str, None] = {}
    for session in muscle_window_completed:
        run = muscle_runs.get(str(session.pk))
        if run is None:
            continue
        for code in (run.input_summary or {}).get("caveats", []):
            muscle_caveats.setdefault(code, None)

    return {
        "athlete": profile,
        "sessions": {
            "count_7d": _count_since(7),
            "count_30d": _count_since(30),
            "count_90d": _count_since(90),
            "total_duration_s": sum(durations) if durations else None,
            "last_session": last_session,
            "attention_count": len(attention),
            "completed_count": completed_count,
            "attention": attention,
            "previous_7d_count": _previous_count(7),
            "previous_30d_count": _previous_count(30),
        },
        "daily_activity": {"days": daily},
        "heatmap": {"days": heatmap},
        "trend": {
            "period_days": period_days,
            "metric": metric,
            "zone": zone,
            "points": points,
            "caveats": list(caveats),
        },
        "muscles": {
            "period_days": MUSCLE_PERIOD_DAYS,
            "metric": MUSCLE_METRIC,
            "groups": groups_payload,
            "muscles": muscles_payload,
            "caveats": list(muscle_caveats),
        },
    }
