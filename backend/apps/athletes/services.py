"""Couche de services de la feature 03 (app ``athletes``).

Le profil sportif est créé À LA DEMANDE (pas à l'inscription) :
``create_own_profile`` est appelé par ``POST /api/v1/athletes/``. La mise à
jour reste réservée au propriétaire du profil — les grants n'autorisent que la
lecture des données métier, pas la modification du profil.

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
    """Crée le profil sportif de ``user`` ; ``conflict`` s'il existe déjà."""
    from apps.athletes.models import AthleteProfile

    if AthleteProfile.objects.filter(user=user).exists():
        raise AthletesServiceError("conflict", "Vous avez déjà un profil sportif.")
    return AthleteProfile.objects.create(user=user, **data)


def update_own_profile(user, profile, data: dict):
    """Met à jour le profil ; seul le propriétaire peut le faire."""
    if profile.user_id != user.pk:
        raise AthletesServiceError("forbidden", "Seul le propriétaire peut modifier ce profil.")
    for field, value in data.items():
        setattr(profile, field, value)
    profile.save()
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


def get_dashboard_summary(profile: AthleteProfile, period_days: int, metric: str) -> dict:
    """Synthèse du tableau de bord d'un profil sportif (F13).

    Reproduit à l'identique l'agrégation côté client (frontend ``aggregate.ts``),
    calculée côté serveur :

    - ``sessions`` : compteurs des fenêtres glissantes 7/30/90 jours (séances
      créées depuis ``now - N`` jours, tous statuts confondus), durée cumulée
      (début ET fin présents, durée ≥ 0 — ``None`` si aucune séance mesurable),
      dernière séance (max ``created_at``, sérialisée comme les lignes de liste),
      séances à examiner (échouées ou avec avertissements, plus récentes d'abord)
      et leur nombre, séances terminées ;
    - ``trend`` : un point par séance TERMINÉE de la fenêtre (``created_at >=
      now - period_days``) ayant un run réussi ET une valeur calculable — moyenne
      des résultats de portée ``window`` pour l'indicateur demandé, sur les canaux
      du « run courant » ; tri chronologique croissant. Les réserves sont l'union
      dédoublonnée des caveats des runs courants (les séances sans run réussi
      n'en apportent pas).

    Retourne un dict prêt à être sérialisé par ``AthleteSummarySerializer``
    (séances en instances modèle, tendance en valeurs pures).
    """
    from apps.analytics.models import AnalyticsResult
    from apps.sessions.models import Session

    now = timezone.now()
    sessions: list[Session] = list(
        Session.objects.filter(athlete=profile)
        .order_by("-created_at")
        .select_related("athlete", "setup", "exercise", "workout")
    )

    def _count_since(days: int) -> int:
        since = now - timedelta(days=days)
        return sum(1 for s in sessions if s.created_at is not None and s.created_at >= since)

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

    # --- Tendance : séances terminées de la fenêtre et leur run courant.
    since = now - timedelta(days=period_days)
    window_completed = [
        s
        for s in sessions
        if s.status == Session.Status.COMPLETED
        and s.created_at is not None
        and s.created_at >= since
    ]
    current_runs = _current_runs_by_session(window_completed)

    results_by_run: dict[str, list[AnalyticsResult]] = {}
    if current_runs:
        for result in AnalyticsResult.objects.filter(
            run_id__in=[run.pk for run in current_runs.values()],
            scope=AnalyticsResult.Scope.WINDOW,
            metric=metric,
            channel_id__isnull=False,
        ):
            results_by_run.setdefault(str(result.run_id), []).append(result)

    points: list[dict] = []
    for session in sorted(window_completed, key=lambda s: s.created_at):
        run = current_runs.get(str(session.pk))
        if run is None:
            continue  # pas de run réussi : pas de point (graphique honnête)
        value = _mean_window_metric(results_by_run.get(str(run.pk), []))
        if value is None:
            continue  # aucune valeur calculable : pas de point à 0 ni null
        points.append({"session_id": str(session.pk), "date": session.created_at, "value": value})

    # Caveats : union des runs courants des séances terminées de la fenêtre —
    # ordre d'apparition = ordre de liste (``-created_at``, comme le frontend).
    caveats: dict[str, None] = {}
    for session in window_completed:
        run = current_runs.get(str(session.pk))
        if run is None:
            continue
        for code in (run.input_summary or {}).get("caveats", []):
            caveats.setdefault(code, None)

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
        },
        "trend": {
            "period_days": period_days,
            "metric": metric,
            "points": points,
            "caveats": list(caveats),
        },
    }
