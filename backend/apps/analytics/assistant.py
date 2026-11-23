"""Assistant structuré (feature 12 — « analyses avancées + assistant structuré »).

L'assistant reçoit UNIQUEMENT des résultats structurés déjà calculés (jamais de
brut) et ne renvoie que des données auxquelles l'utilisateur est autorisé à
accéder (scope ``analytics:read`` — vérifié par la vue, 404 sinon). Derrière le
réglage ``AI_ASSISTANT_ENABLED`` : désactivé, les deux routes renvoient 404.

Ordre des contrôles d'une requête ``POST /query/`` :

1. validation du corps (sérialiseur DRF) ;
2. ``session_id`` et ``period`` mutuellement exclusifs → 400 ``invalid_context`` ;
3. lisibilité du sportif au scope ``analytics:read`` (404 sinon — l'existence
   n'est pas révélée) ;
4. REFUS MÉDICAL testé AVANT toute classification d'intention : une question
   contenant un mot-clé médical renvoie ``refusal = {"code": "medical"}`` et
   ``answer = null`` (l'intention classée est conservée, sinon ``general``) ;
5. classification d'intention par mots-clés FR/EN — hors domaine →
   ``unsupported`` (``answer = null``) ; sans intention précise mais dans le
   domaine → ``general``.

Règle scientifique : aucun texte libre en sortie — uniquement des payloads
structurés réutilisés tels quels depuis les services existants (aucun
recalcul).
"""

from __future__ import annotations

import math
import re

from apps.analytics.insights import (
    _fatigue_halves,
    _median_freq_series,
    _selected_run,
    get_session_insights,
)
from apps.analytics.services import AnalyticsServiceError, _parse_period_bound

#: Identifiants d'intentions suggérés par ``GET /api/v1/assistant/``.
SUGGESTED_QUESTIONS = ("muscle_load", "activity_evolution", "fatigue_trend", "left_right_balance")

INTENT_UNSUPPORTED = "unsupported"
INTENT_GENERAL = "general"

#: Mot-clés médicaux (FR + EN) — le refus est testé AVANT la classification.
MEDICAL_KEYWORDS: tuple[str, ...] = (
    "douleur",
    "blessure",
    "maladie",
    "diagnostic",
    "médical",
    "medicale",
    "medicinale",
    "médecin",
    "santé",
    "pain",
    "injury",
    "disease",
    "medical",
    "doctor",
    "est-ce normal",
    "is this normal",
)

#: Mot-clés d'intention (FR + EN), par intention. L'ordre des tuples n'a pas
#: d'importance : une question peut en contenir plusieurs, la première dans
#: l'ordre de ``INTENT_KEYWORDS`` gagne.
INTENT_KEYWORDS: dict[str, tuple[str, ...]] = {
    "muscle_load": (
        "muscle",
        "sollicit",
        "charge musculaire",
        "muscular",
        "load",
        "effort musculaire",
    ),
    "activity_evolution": (
        "évolution",
        "evolution",
        "activité",
        "activite",
        "progression",
        "progresse",
        "progress",
        "trend",
        "change",
        "variation",
    ),
    "fatigue_trend": (
        "fatigue",
        "fatigué",
        "fatiguee",
        "récupération",
        "recuperation",
        "recovery",
        "déclin",
        "decline",
    ),
    "left_right_balance": (
        "équilibre",
        "equilibre",
        "gauche",
        "droite",
        "asymétr",
        "asymetrie",
        "balance",
        "left",
        "right",
        "latéral",
    ),
}

#: Mot-clés du domaine (pour distinguer ``general`` d'``unsupported``).
DOMAIN_KEYWORDS: tuple[str, ...] = (
    "analyse",
    "séance",
    "seance",
    "session",
    "sport",
    "training",
    "workout",
    "enchaînement",
    "performance",
    "charge",
    "rythme",
)


def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().lower()


def is_medical_question(question: str) -> bool:
    """Vrai si la question contient un mot-clé médical (refus prioritaire)."""
    normalized = _normalize(question)
    return any(keyword in normalized for keyword in MEDICAL_KEYWORDS)


def classify_intent(question: str) -> str:
    """Intention par mots-clés FR/EN.

    Retourne l'un des quatre identifiants d'``INTENT_KEYWORDS``, ``general`` si
    la question est dans le domaine sans intention précise, ou ``unsupported``
    sinon (hors domaine).
    """
    normalized = _normalize(question)
    for intent, keywords in INTENT_KEYWORDS.items():
        if any(keyword in normalized for keyword in keywords):
            return intent
    if any(keyword in normalized for keyword in DOMAIN_KEYWORDS):
        return INTENT_GENERAL
    return INTENT_UNSUPPORTED


# --- Contextes ----------------------------------------------------------------------

#: Période par défaut du contexte sportif : 30 derniers jours (même fenêtre que
#: l'endpoint balance et le bloc « muscles » du tableau de bord).
DEFAULT_PERIOD_DAYS = 30


def _readable_profile(user, athlete_id):
    """Profil lisible au scope ``analytics:read`` — sinon erreur ``not_found``.

    Un profil inconnu OU non accessible renvoie la même erreur (404 côté vue) :
    l'existence n'est pas révélée.
    """
    from apps.athletes.models import AthleteProfile
    from core.access import can_access_athlete
    from core.scopes import ANALYTICS_READ

    profile = AthleteProfile.objects.filter(pk=athlete_id).select_related("user").first()
    if profile is None or not can_access_athlete(user, profile, ANALYTICS_READ.name):
        raise AnalyticsServiceError("not_found", "Ressource introuvable.")
    return profile


def _resolve_period(period: dict | None):
    """Bornes de période (datetime) — sémantique de l'endpoint balance.

    Sans période : 30 derniers jours. Borne absente : défaut propre (début =
    ``now - 30 j``, fin = ``now``). Bornes invalides → ``invalid_criteria``.
    """
    from datetime import timedelta

    from django.utils import timezone

    now = timezone.now()
    period_from = (period or {}).get("from")
    period_to = (period or {}).get("to")
    period_end = _parse_period_bound(period_to, is_end=True) if period_to else now
    period_start = (
        _parse_period_bound(period_from, is_end=False)
        if period_from
        else now - timedelta(days=DEFAULT_PERIOD_DAYS)
    )
    if period_start > period_end:
        raise AnalyticsServiceError(
            "invalid_criteria", "Période invalide : la borne haute précède la borne basse."
        )
    return period_start, period_end


def _dedupe(caveats: list[str]) -> list[str]:
    return list(dict.fromkeys(caveats))


# --- Réponses par intention ---------------------------------------------------------

#: Intention → type d'insight équivalent en contexte séance.
_INTENT_INSIGHT_TYPE = {
    "muscle_load": "muscle",
    "activity_evolution": "movement",
    "fatigue_trend": "fatigue",
    "left_right_balance": "balance",
}


def _session_context_answer(user, profile, intent: str, session_id) -> dict:
    """Réponse en contexte séance : payloads de l'insight correspondant.

    ``general`` renvoie les CINQ insights de la séance. La séance doit appartenir
    au sportif (sinon 404 — l'existence n'est pas révélée) ; une séance non
    terminée ou sans run réussi propage ``session_not_completed`` / ``no_run``
    (mêmes statuts que l'endpoint insights).
    """
    from apps.sessions.models import Session

    session = Session.objects.filter(pk=session_id, athlete=profile).first()
    if session is None:
        raise AnalyticsServiceError("not_found", "Ressource introuvable.")

    payload = get_session_insights(user, str(session.pk))
    caveats: list[str] = []
    if intent == INTENT_GENERAL:
        answer = {
            "session_id": str(session.pk),
            "run_id": payload["run_id"],
            "insights": payload["insights"],
        }
        caveats = [c for insight in payload["insights"] for c in insight["caveats"]]
    else:
        insight = next(i for i in payload["insights"] if i["type"] == _INTENT_INSIGHT_TYPE[intent])
        answer = insight["data"]
        caveats = list(insight["caveats"])
    return {"answer": answer, "caveats": _dedupe(caveats), "sources": ["session", "insights"]}


def _activity_evolution_answer(profile, period_start, period_end) -> dict:
    """Évolution de l'activité : progression ``rms`` résumée sur la période."""
    from apps.analytics.services import get_athlete_progress

    progress = get_athlete_progress(
        profile, metric="rms", period_from=period_start, period_to=period_end
    )
    points = progress["points"]
    first_value = points[0]["value"] if points else None
    last_value = points[-1]["value"] if points else None
    delta_pct = (
        round((last_value - first_value) / first_value * 100.0, 1)
        if first_value not in (None, 0) and last_value is not None
        else None
    )
    answer = {
        "metric": progress["metric"],
        "points_count": len(points),
        "first_value": first_value,
        "last_value": last_value,
        "delta_pct": delta_pct,
    }
    return {"answer": answer, "caveats": list(progress["caveats"]), "sources": ["progress"]}


def _balance_answer(profile, period_start, period_end) -> dict:
    """Équilibre G/D : même payload que l'endpoint balance (période imposée)."""
    from apps.analytics.services import get_athlete_balance

    balance = get_athlete_balance(
        profile, metric="rms", period_from=period_start, period_to=period_end
    )
    return {"answer": balance, "caveats": list(balance["caveats"]), "sources": ["balance"]}


def _muscle_load_answer(profile, period_start, period_end) -> dict:
    """Charge musculaire : agrégat par muscle de la fenêtre (logique du bloc
    « muscles » du tableau de bord — mêmes règles d'attribution)."""
    from apps.athletes.services import _current_runs_by_session, _results_by_run
    from apps.sessions.models import Session, SessionChannel

    sessions = list(
        Session.objects.filter(
            athlete=profile,
            status=Session.Status.COMPLETED,
            created_at__gte=period_start,
            created_at__lte=period_end,
        ).order_by("created_at")
    )
    current_runs = _current_runs_by_session(sessions)
    contributing = [s for s in sessions if current_runs.get(str(s.pk)) is not None]

    muscles: dict[str, list[float]] = {}
    if contributing:
        results_by_run = _results_by_run(current_runs, "rms")
        channel_muscle = {
            (str(ch.session_id), ch.channel_id): ch.muscle.code
            for ch in SessionChannel.objects.filter(
                session__in=[s.pk for s in contributing]
            ).select_related("muscle")
            if ch.muscle_id is not None
        }
        for session in contributing:
            run = current_runs[str(session.pk)]
            for result in results_by_run.get(str(run.pk), []):
                muscle_code = channel_muscle.get((str(session.pk), result.channel_id))
                if muscle_code is None or result.value is None or not math.isfinite(result.value):
                    continue  # canal non déclaré ou valeur non calculable : non attribuable
                muscles.setdefault(muscle_code, []).append(float(result.value))

    payload = [
        {"muscle_code": code, "value": sum(values) / len(values)}
        for code, values in muscles.items()
    ]
    payload.sort(key=lambda muscle: muscle["value"], reverse=True)
    answer = {"metric": "rms", "muscles": payload}

    # Caveats : union des runs courants de la fenêtre (même règle que le bloc).
    caveats: list[str] = []
    for session in contributing:
        run = current_runs[str(session.pk)]
        for code in (run.input_summary or {}).get("caveats", []):
            if code not in caveats:
                caveats.append(str(code))
    return {"answer": answer, "caveats": caveats, "sources": ["muscles"]}


def _fatigue_trend_answer(profile, period_start, period_end) -> dict:
    """Dérive ``median_freq`` agrégée sur les séances analysées de la période.

    Par séance : dérive première → deuxième moitié (même calcul que l'insight
    fatigue du run courant) ; agrégat = moyenne des dérives par séance. Moins de
    2 séances analysées (ou aucune dérive calculable) → champs à ``null`` +
    caveat ``insufficient_windows``. Indicateur INDIRECT : pas de texte libre.
    """
    from apps.analytics.services import get_athlete_progress
    from apps.sessions.models import Session

    # Séances analysées de la période = points de progression (terminées, run
    # réussi courant, valeur calculable) — même sélection que l'activité.
    progress = get_athlete_progress(
        profile, metric="rms", period_from=period_start, period_to=period_end
    )
    session_ids = [point["session_id"] for point in progress["points"]]
    sessions = list(Session.objects.filter(pk__in=session_ids).order_by("created_at"))

    drifts: list[float] = []
    windows_used = 0
    for session in sessions:
        run = _selected_run(session)
        if run is None:
            continue
        series_by_channel = _median_freq_series(run)
        windows_used += sum(
            1 for series in series_by_channel.values() for v in series if v is not None
        )
        first_mean, second_mean, _half = _fatigue_halves(series_by_channel)
        if (
            first_mean is not None
            and second_mean is not None
            and first_mean > 0
            and math.isfinite(first_mean)
        ):
            drifts.append((second_mean - first_mean) / first_mean * 100.0)

    if len(sessions) < 2 or not drifts:
        answer = {"drift_pct": None, "direction": None, "windows_used": None}
        return {
            "answer": answer,
            "caveats": ["insufficient_windows"],
            "sources": ["fatigue"],
        }

    drift_pct = round(sum(drifts) / len(drifts), 1)
    direction = "increase" if drift_pct >= 5 else "decrease" if drift_pct <= -5 else "stable"
    answer = {"drift_pct": drift_pct, "direction": direction, "windows_used": windows_used}
    return {"answer": answer, "caveats": [], "sources": ["fatigue"]}


def _general_answer(user, profile) -> dict:
    """Intention ``general`` sans contexte : insights de la DERNIÈRE séance
    analysée du sportif ; sinon ``answer = null`` + caveat ``no_analyzed_session``.
    """
    from apps.analytics.models import AnalysisRun
    from apps.sessions.models import Session

    last = (
        Session.objects.filter(
            athlete=profile,
            status=Session.Status.COMPLETED,
            analysis_runs__status=AnalysisRun.Status.SUCCEEDED,
        )
        .order_by("-created_at")
        .distinct()
        .first()
    )
    if last is None:
        return {
            "answer": None,
            "caveats": ["no_analyzed_session"],
            "sources": [],
        }

    payload = get_session_insights(user, str(last.pk))
    caveats = [c for insight in payload["insights"] for c in insight["caveats"]]
    answer = {
        "session_id": str(last.pk),
        "run_id": payload["run_id"],
        "insights": payload["insights"],
    }
    return {"answer": answer, "caveats": _dedupe(caveats), "sources": ["insights"]}


# --- Point d'entrée -----------------------------------------------------------------


def run_assistant_query(
    user,
    *,
    athlete_id,
    question: str,
    session_id=None,
    period: dict | None = None,
) -> dict:
    """Réponse structurée de l'assistant (contrat feature 12).

    Renvoie ``{"intent", "refusal", "answer", "caveats", "sources"}`` — jamais
    de texte libre. Ordre des contrôles : contexte mutuellement exclusif →
    profil lisible (404) → refus médical AVANT la classification → intention.

    Le résultat porte aussi la clé interne ``profile`` (objet Django — la vue
    l'utilise pour le traçage d'audit puis l'écarte du payload API).

    Erreurs : ``invalid_context`` (session_id ET period), ``not_found``
    (sportif ou séance inconnu/inaccessible), ``invalid_criteria`` (bornes de
    période invalides), plus les erreurs propagées des services réutilisés
    (``session_not_completed``, ``no_run`` en contexte séance).
    """
    if session_id is not None and period:
        raise AnalyticsServiceError(
            "invalid_context",
            "Les contextes sont mutuellement exclusifs : fournir soit session_id, soit period.",
        )

    profile = _readable_profile(user, athlete_id)

    # Refus médical — testé AVANT la classification d'intention. L'intention
    # classée est conservée si elle est précise, sinon ``general``.
    if is_medical_question(question):
        intent = classify_intent(question)
        if intent == INTENT_UNSUPPORTED:
            intent = INTENT_GENERAL
        return {
            "intent": intent,
            "refusal": {"code": "medical"},
            "answer": None,
            "caveats": [],
            "sources": [],
            "profile": profile,
        }

    intent = classify_intent(question)
    if intent == INTENT_UNSUPPORTED:
        return {
            "intent": INTENT_UNSUPPORTED,
            "refusal": None,
            "answer": None,
            "caveats": [],
            "sources": [],
            "profile": profile,
        }

    if session_id is not None:
        built = _session_context_answer(user, profile, intent, session_id)
    elif intent == INTENT_GENERAL:
        built = _general_answer(user, profile)
    else:
        period_start, period_end = _resolve_period(period)
        builders = {
            "activity_evolution": _activity_evolution_answer,
            "left_right_balance": _balance_answer,
            "muscle_load": _muscle_load_answer,
            "fatigue_trend": _fatigue_trend_answer,
        }
        built = builders[intent](profile, period_start, period_end)

    return {
        "intent": intent,
        "refusal": None,
        **built,
        "profile": profile,
    }
