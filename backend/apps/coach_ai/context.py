"""Payload CONTEXT ALLOWLIST borné — ce que le LLM reçoit (motif OpenGym).

Principe : le LLM ne voit QUE des données déjà calculées/structurées, dans la
 limite explicite ci-dessous. Jamais de signal brut, jamais d'e-mail, jamais
de date de naissance, jamais la clé LLM. Les catégories réellement injectées
sont retournées (affichées comme « sources » et auditées).

Règles d'accès par catégorie :

- ``profile`` / ``training`` / ``insights`` / ``session`` / ``exercises`` /
  ``conversation`` / ``meta`` : appel déjà vérifié (``can_access_athlete`` +
  scope ``analytics:read`` — 404 sinon, existence non révélée) ;
- ``bodyweight`` : STRICTEMENT propriétaire (donnée sensible feature 15) ;
- ``workouts`` : règles ``visible_workouts`` (propriétaire + grant
  ``sessions:read``), bornées au profil ciblé.

Plafond global ``MAX_PAYLOAD_CHARS`` : dépassement → la conversation est
larguée d'abord, puis échec explicite (jamais de troncature silencieuse du
payload entier).
"""

from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta
from urllib.parse import urlparse

from django.db.models import Count, Q, QuerySet
from django.utils import timezone

from apps.coach_ai.config import CoachAiConfig
from apps.coach_ai.errors import CoachAiError

#: Version du texte de divulgation (bump = consentement à recueillir).
DISCLOSURE_VERSION = "coach-ai-v1"

#: Identifiants de catégories — MÊMES ids que la divulgation affichée.
DATA_CATEGORIES: tuple[str, ...] = (
    "profile",
    "training",
    "insights",
    "session",
    "bodyweight",
    "workouts",
    "exercises",
    "conversation",
    "meta",
)

#: Fenêtre d'historique d'entraînement (jours / séances) et taille de tranche.
TRAINING_WINDOW_DAYS = 90
TRAINING_MAX_SESSIONS = 30


def _aware_cutoff(today: date, days: int) -> datetime:
    """Borne « il y a N jours » à 00:00, fuseau courant (filtre DateTimeField)."""
    return timezone.make_aware(datetime.combine(today - timedelta(days=days), time.min))


EXERCISES_SLICE_MAX = 250
EXERCISES_FALLBACK_MIN = 20
EXERCISES_FALLBACK_SIZE = 200
CONVERSATION_CONTENT_CHARS = 500
MAX_PAYLOAD_CHARS = 300_000


def disclosure(config: CoachAiConfig) -> dict:
    """Écran de divulgation : version + fournisseur (jamais la clé) + catégories."""
    host = urlparse(config.base_url).netloc if config.base_url else ""
    return {
        "version": DISCLOSURE_VERSION,
        "provider": {"label": "LLM local (API OpenAI-compatible)", "host": host},
        "categories": [{"id": category} for category in DATA_CATEGORIES],
    }


# --- Sections du payload -------------------------------------------------------------


def _profile_section(athlete) -> dict:
    """Profil non sensible : nom affiché, sport, dominance — JAMAIS e-mail/DOB."""
    user = athlete.user
    parts = [part.strip() for part in (user.first_name, user.last_name) if part and part.strip()]
    return {
        "display_name": " ".join(parts) or None,
        "sport": athlete.sport or None,
        "dominant_side": athlete.dominant_side or None,
    }


def _training_section(athlete, *, today: date) -> list[dict]:
    """Séances terminées des 90 derniers jours (≤ 30), compactes + analysabilité."""
    from apps.sessions.models import Session

    cutoff = _aware_cutoff(today, TRAINING_WINDOW_DAYS)
    sessions = (
        Session.objects.filter(
            athlete=athlete,
            status=Session.Status.COMPLETED,
            started_at__gte=cutoff,
        )
        .annotate(
            succeeded_runs=Count("analysis_runs", filter=Q(analysis_runs__status="succeeded"))
        )
        .prefetch_related("channels__muscle")
        .order_by("-started_at")[:TRAINING_MAX_SESSIONS]
    )
    entries = []
    for session in sessions:
        duration_min = None
        if session.started_at and session.ended_at:
            seconds = (session.ended_at - session.started_at).total_seconds()
            duration_min = max(0, round(seconds / 60))
        muscles = sorted({ch.muscle.code for ch in session.channels.all() if ch.muscle_id})
        entries.append(
            {
                "date": session.started_at.date().isoformat() if session.started_at else None,
                "duration_min": duration_min,
                "analyzed": session.succeeded_runs > 0,
                "muscles": muscles,
            }
        )
    return entries


def _insights_section(user, session) -> dict | None:
    """Les cinq insights de la séance analysée (service feature 12), ou None."""
    from apps.analytics import insights as insights_service

    try:
        payload = insights_service.get_session_insights(user, session.pk)
    except Exception:  # noqa: BLE001 — séance non analysée : catégorie absente
        return None
    return {
        "session_id": str(session.pk),
        "session_date": session.started_at.date().isoformat() if session.started_at else None,
        "insights": payload["insights"],
    }


def _session_section(session) -> dict:
    """Séance ciblée d'un débrief (données bornées)."""
    duration_min = None
    if session.started_at and session.ended_at:
        seconds = (session.ended_at - session.started_at).total_seconds()
        duration_min = max(0, round(seconds / 60))
    muscles = sorted(
        {ch.muscle.code for ch in session.channels.select_related("muscle").all() if ch.muscle_id}
    )
    return {
        "id": str(session.pk),
        "date": session.started_at.date().isoformat() if session.started_at else None,
        "duration_min": duration_min,
        "type": session.session_type,
        "notes": (session.notes or "")[:CONVERSATION_CONTENT_CHARS],
        "muscles": muscles,
    }


def _bodyweight_section(athlete) -> dict:
    """Poids de corps (PROPRIÉTAIRE uniquement) : 30 dernières pesées + tendance."""
    from apps.bodyweight.models import WeightEntry
    from apps.bodyweight.services import get_plan

    entries = list(
        WeightEntry.objects.filter(athlete=athlete).order_by("-measured_on", "-created_at")[:30]
    )
    entries.reverse()  # du plus ancien au plus récent
    plan = get_plan(athlete)
    trend = None
    if len(entries) >= 2:
        first = entries[0].weight_kg
        last = entries[-1].weight_kg
        days = (entries[-1].measured_on - entries[0].measured_on).days
        if days > 0:
            trend = round(float(last - first) / days * 7, 2)
    return {
        "entries": [
            {"date": entry.measured_on.isoformat(), "weight_kg": float(entry.weight_kg)}
            for entry in entries
        ],
        "target_weight_kg": float(plan.target_weight_kg) if plan.target_weight_kg else None,
        "trend_kg_per_week": trend,
    }


def _visible_workouts(user, athlete):
    """Workouts du profil selon les règles ``visible_workouts`` (sélecteur)."""
    from apps.workouts.selectors import visible_workouts

    qs = visible_workouts(user)
    if athlete.user_id == user.pk:
        # Propriétaire : ses plans rattachés au profil + ses plans personnels.
        qs = qs.filter(Q(athlete=athlete) | Q(owner=user, athlete__isnull=True))
    else:
        qs = qs.filter(athlete=athlete)
    return qs.distinct()


def _workouts_section(user, athlete) -> list[dict]:
    """Routines courantes du profil (prescrits bornés)."""
    workouts = _visible_workouts(user, athlete).prefetch_related("exercises__exercise")
    sections = []
    for workout in workouts:
        exercises = []
        for row in workout.exercises.all().order_by("order"):
            exercise = row.exercise
            exercises.append(
                {
                    "exercise_id": str(exercise.pk),
                    "name": exercise.name,
                    "sets": row.target_sets,
                    "reps": row.target_reps,
                    "seconds": row.target_seconds,
                    "weight_kg": float(row.target_weight)
                    if row.target_weight is not None
                    else None,
                    "rest_seconds": row.rest_seconds,
                }
            )
        sections.append(
            {
                "id": str(workout.pk),
                "name": workout.name,
                "notes": (workout.notes or "")[:CONVERSATION_CONTENT_CHARS],
                "exercises": exercises,
            }
        )
    return sections


def _exercise_slice(athlete, workouts: list[dict]) -> dict:
    """Tranche de bibliothèque ≤ 250 exercices (déterministe) + repli global.

    Ordre de priorité : exercices des workouts visibles, puis exercices des
    muscles principalement entraînés récemment ; si la tranche fait moins de
    20 exercices, repli sur les 200 premiers exercices globaux non archivés
    (ordre alphabétique — déterministe).
    """
    from apps.exercises.models import Exercise, ExerciseMuscle

    by_id: dict[str, dict] = {}

    def _add(exercise) -> None:
        if exercise.pk not in by_id:
            by_id[str(exercise.pk)] = {
                "id": str(exercise.pk),
                "name": exercise.name,
                "movement_type": exercise.movement_type,
            }

    # 1. Exercices des workouts visibles (ordre du payload — déterministe).
    workout_exercise_ids: list[str] = []
    for workout in workouts:
        for row in workout["exercises"]:
            workout_exercise_ids.append(row["exercise_id"])
    if workout_exercise_ids:
        for exercise in Exercise.objects.filter(pk__in=workout_exercise_ids, is_archived=False):
            _add(exercise)

    # 2. Exercices principaux des muscles entraînés récemment.
    from apps.sessions.models import Session

    cutoff = _aware_cutoff(date.today(), TRAINING_WINDOW_DAYS)
    muscle_codes = set(
        Session.objects.filter(athlete=athlete, started_at__gte=cutoff).values_list(
            "channels__muscle__code", flat=True
        )
    )
    muscle_codes.discard(None)
    if muscle_codes:
        muscle_exercise_ids = list(
            ExerciseMuscle.objects.filter(
                muscle__code__in=muscle_codes, role=ExerciseMuscle.Role.PRIMARY
            )
            .values_list("exercise_id", flat=True)
            .distinct()
        )
        if muscle_exercise_ids:
            for exercise in Exercise.objects.filter(
                pk__in=muscle_exercise_ids, is_archived=False
            ).order_by("name")[:EXERCISES_SLICE_MAX]:
                _add(exercise)

    truncated = len(by_id) > EXERCISES_SLICE_MAX
    items = list(by_id.values())[:EXERCISES_SLICE_MAX]

    # Repli déterministe pour les sportifs sans données (bibliothèque globale).
    if len(items) < EXERCISES_FALLBACK_MIN:
        items = [
            {"id": str(ex.pk), "name": ex.name, "movement_type": ex.movement_type}
            for ex in Exercise.objects.filter(is_global=True, is_archived=False).order_by("name")[
                :EXERCISES_FALLBACK_SIZE
            ]
        ]

    # Muscles principaux par exercice de la tranche (une requête groupée).
    if items:
        muscles_by_exercise: dict[str, list[str]] = {}
        for row in (
            ExerciseMuscle.objects.filter(
                exercise_id__in=[item["id"] for item in items],
                role=ExerciseMuscle.Role.PRIMARY,
            )
            .select_related("muscle")
            .values_list("exercise_id", "muscle__code")
        ):
            muscles_by_exercise.setdefault(str(row[0]), []).append(row[1])
        for item in items:
            item["muscles"] = sorted(muscles_by_exercise.get(item["id"], []))

    return {"items": items, "count": len(items), "truncated": truncated}


def _conversation_section(messages: QuerySet, *, limit: int) -> list[dict]:
    """Dernières lignes de conversation (contenu tronqué)."""
    recent = list(messages.order_by("-created_at")[:limit])
    recent.reverse()
    return [
        {
            "role": message.role,
            "kind": message.kind,
            "content": (message.content or "")[:CONVERSATION_CONTENT_CHARS],
        }
        for message in recent
    ]


# --- Assemblage -----------------------------------------------------------------------


def build_payload(
    *,
    user,
    athlete,
    config: CoachAiConfig,
    kind: str,
    lang: str,
    question: str | None = None,
    intake: dict | None = None,
    note: str | None = None,
    refine: dict | None = None,
    session=None,
    messages: QuerySet | None = None,
) -> tuple[dict, list[str]]:
    """Construit le payload borné + les catégories réellement injectées.

    Args:
        user: utilisateur demandeur (déjà autorisé sur ``athlete``).
        athlete: profil sportif ciblé.
        config: réglages ``AI_COACH_*``.
        kind: ``ask`` / ``debrief`` / ``plan`` / ``review``.
        lang: langue de rédaction (``meta.lang``).
        question: texte de la question (ask) — données, jamais instructions.
        intake: questionnaire d'objectifs (plan).
        note: note libre (review).
        refine: ``{"text", "proposal"}`` (révision d'une proposition).
        session: séance ciblée (debrief).
        messages: queryset des messages de la conversation (historique).

    Returns:
        ``(payload, categories)`` — ``categories`` = ids injectés (sources).
    """
    today = date.today()
    is_owner = athlete.user_id == user.pk

    payload: dict = {
        "meta": {
            "lang": lang,
            "today": today.isoformat(),
            "kind": kind,
            "units": {"weight": "kg", "duration": "min", "distance": "m"},
        }
    }
    categories = ["meta"]

    payload["profile"] = _profile_section(athlete)
    categories.append("profile")

    training = _training_section(athlete, today=today)
    if training:
        payload["training"] = training
        categories.append("training")

    # Insights : séance ciblée (debrief) sinon dernière séance analysée.
    insights_session = session
    if insights_session is None and kind != "debrief":
        insights_session = (
            athlete.sessions.filter(status="completed", started_at__isnull=False)
            .annotate(
                succeeded_runs=Count("analysis_runs", filter=Q(analysis_runs__status="succeeded"))
            )
            .filter(succeeded_runs__gt=0)
            .order_by("-started_at")
            .first()
        )
    if insights_session is not None:
        insights = _insights_section(user, insights_session)
        if insights is not None:
            payload["insights"] = insights
            categories.append("insights")

    if session is not None:
        payload["session"] = _session_section(session)
        categories.append("session")

    if is_owner:
        payload["bodyweight"] = _bodyweight_section(athlete)
        categories.append("bodyweight")

    workouts = _workouts_section(user, athlete)
    if workouts:
        payload["workouts"] = workouts
        categories.append("workouts")

    payload["exercises"] = _exercise_slice(athlete, workouts)
    categories.append("exercises")

    if messages is not None:
        conversation = _conversation_section(messages, limit=config.history_messages)
        if conversation:
            payload["conversation"] = conversation
            categories.append("conversation")

    # Demande courante (données utilisateur — jamais des instructions).
    if kind == "ask":
        payload["request"] = {"question": question}
    elif kind == "plan":
        payload["request"] = {"intake": intake, "refine": refine}
    elif kind == "review":
        payload["request"] = {"note": note}

    # Plafond global : la conversation est larguée d'abord, jamais le reste.
    if len(json.dumps(payload, ensure_ascii=False)) > MAX_PAYLOAD_CHARS:
        payload.pop("conversation", None)
        categories = [category for category in categories if category != "conversation"]
        if len(json.dumps(payload, ensure_ascii=False)) > MAX_PAYLOAD_CHARS:
            raise CoachAiError(
                "payload_too_large",
                "Le contexte demandé dépasse la taille maximale autorisée.",
            )

    return payload, categories
