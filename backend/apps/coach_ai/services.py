"""Services de la feature 16 — Coach IA : mise en file, pipeline, propositions.

Ordonnance des contrôles à la mise en file (motif assistant F12 + OpenGym) :
configuration → consentement → sportif lisible (404, existence non révélée) →
travail actif unique (409 ``busy``) → quotas (429 ``cap_reached``) → bornes
message (400) → pré-vérifications par kind (404/409).

Pipeline par travail (``run_job``) : catalogue de la bibliothèque entière →
payload allowlist → pour ``plan``/``review`` : stage ``select`` (le modèle
choisit des exercices dans l'INDEX de toute la bibliothèque) puis tranche
sélectionnée à UUID réels → prompt → appel LLM → extraction JSON → contrat →
validation → **UN seul tour de réparation par stage** → persistance (message
+ proposition éventuelle). Le refus médical intervient AVANT tout appel LLM
(travail réussi avec ``result.refusal``).

Apply/undo : plan → crée UN ``Workout`` par routine (exercices revalidés) ;
review → applique le jeu de changements avec instantané pré-application.
Péremètre : empreinte des cibles (review : horodatages des workouts visés ;
plan : existence des exercices) + expiration 14 jours.
"""

from __future__ import annotations

import hashlib
from datetime import timedelta

import structlog
from celery.exceptions import SoftTimeLimitExceeded
from django.db import transaction
from django.utils import timezone

from apps.coach_ai import prompting
from apps.coach_ai.config import CoachAiConfig, get_config
from apps.coach_ai.context import (
    DISCLOSURE_VERSION,
    ExerciseCatalog,
    build_exercise_catalog,
    build_payload,
    disclosure,
)
from apps.coach_ai.errors import CoachAiError
from apps.coach_ai.guardrails import is_medical_question
from apps.coach_ai.llm import LLMError, OpenAICompatClient, extract_json
from apps.coach_ai.models import (
    PROPOSAL_TTL_DAYS,
    AiConsent,
    AiConversation,
    AiJob,
    AiMessage,
    AiProposal,
)
from apps.coach_ai.schemas import SCHEMAS
from apps.coach_ai.validate import ValidationContext, validate_output
from core import access, scopes

logger = structlog.get_logger(__name__)

#: Kinds exposés par l'API (``refine`` est un ``plan`` avec entrée refine).
KINDS: tuple[str, ...] = ("ask", "debrief", "plan", "review")

_ACTIVE_STATES = (AiJob.State.QUEUED, AiJob.State.RUNNING)
_DONE_STATES = (AiJob.State.SUCCEEDED, AiJob.State.FAILED)


# --- Consentement / divulgation / statut ------------------------------------------------


def has_current_consent(user) -> bool:
    """Vrai si le consentement le plus récent porte la version courante."""
    consent = AiConsent.objects.filter(user=user).order_by("-created_at").first()
    return consent is not None and consent.version == DISCLOSURE_VERSION


def get_disclosure() -> dict:
    """Écran de divulgation (version + fournisseur + catégories)."""
    return disclosure(get_config())


def record_consent(user, version: str) -> None:
    """Enregistre un consentement ; version inconnue → 400 ``consent_version``."""
    if version != DISCLOSURE_VERSION:
        raise CoachAiError(
            "consent_version",
            "Version de divulgation inconnue — rechargez la page et réessayez.",
        )
    AiConsent.objects.update_or_create(user=user, version=version)


def get_status(user) -> dict:
    """Statut Coach IA pour ``user`` (enveloppe stable — voir docs/16)."""
    config = get_config()
    today = timezone.localdate()
    active_job = (
        AiJob.objects.filter(user=user, state__in=_ACTIVE_STATES).order_by("-created_at").first()
    )
    pending = (
        AiProposal.objects.filter(
            user=user, status=AiProposal.Status.PENDING, expires_at__gt=timezone.now()
        )
        .order_by("-created_at")
        .first()
    )
    last_done = (
        AiJob.objects.filter(user=user, state__in=_DONE_STATES)
        .order_by("-finished_at", "-created_at")
        .first()
    )
    return {
        "configured": config.configured or config.fixture,
        "fixture": config.fixture,
        "disclosure_version": DISCLOSURE_VERSION,
        "consent_required": not has_current_consent(user),
        "job": (
            {
                "id": str(active_job.pk),
                "kind": active_job.kind,
                "state": active_job.state,
            }
            if active_job
            else None
        ),
        "pending_proposal": (
            {
                "id": str(pending.pk),
                "kind": pending.kind,
                "conversation_id": str(pending.job.conversation_id),
            }
            if pending
            else None
        ),
        "cap": {
            "used": AiJob.objects.filter(user=user, created_at__date=today).count(),
            "limit": config.daily_cap_per_user,
        },
        "last_outcome": (
            {
                "kind": last_done.kind,
                "state": last_done.state,
                "error": (last_done.error or {}).get("code") if last_done.error else None,
            }
            if last_done
            else None
        ),
        "max_message_len": config.max_message_chars,
        "kinds": list(KINDS),
    }


# --- Conversations ---------------------------------------------------------------------


def list_conversations(user, athlete_id=None):
    qs = AiConversation.objects.filter(user=user).select_related("athlete")
    if athlete_id:
        qs = qs.filter(athlete_id=athlete_id)
    return qs


def get_conversation(user, pk):
    conversation = AiConversation.objects.filter(pk=pk, user=user).select_related("athlete").first()
    if conversation is None:
        raise CoachAiError("not_found", "Conversation introuvable.")
    return conversation


def create_conversation(user, athlete) -> AiConversation:
    """Conversation vide (création explicite — le flux chat en crée une sinon)."""
    return AiConversation.objects.create(user=user, athlete=athlete, title="")


def delete_conversation(user, pk, *, request=None) -> None:
    conversation = get_conversation(user, pk)
    from apps.audit.services import record_event

    record_event(
        user,
        "coach_ai.conversation_deleted",
        conversation,
        athlete=conversation.athlete,
        metadata={"messages": conversation.messages.count()},
        request=request,
    )
    conversation.delete()


# --- Mise en file -----------------------------------------------------------------------


def _resolve_athlete(user, athlete_pk):
    from apps.athletes.models import AthleteProfile

    athlete = AthleteProfile.objects.filter(pk=athlete_pk).first()
    if athlete is None or not access.can_access_athlete(user, athlete, scopes.ANALYTICS_READ.name):
        # 404 (et non 403) : l'existence n'est jamais révélée (motif F12/F15).
        raise CoachAiError("not_found", "Sportif introuvable.")
    return athlete


def _check_caps(user, config: CoachAiConfig) -> None:
    today = timezone.localdate()
    if config.daily_cap_per_user > 0:
        used = AiJob.objects.filter(user=user, created_at__date=today).count()
        if used >= config.daily_cap_per_user:
            raise CoachAiError(
                "cap_reached",
                "Quota journalier atteint — réessayez demain.",
            )
    if config.daily_cap_instance > 0:
        used = AiJob.objects.filter(created_at__date=today).count()
        if used >= config.daily_cap_instance:
            raise CoachAiError(
                "cap_reached",
                "Le service IA est momentanément saturé — réessayez plus tard.",
            )


def _resolve_debrief_session(athlete, session_id):
    from apps.sessions.models import Session

    if session_id:
        session = Session.objects.filter(
            pk=session_id, athlete=athlete, status=Session.Status.COMPLETED
        ).first()
        if session is None:
            raise CoachAiError("no_session", "Séance introuvable ou non terminée.")
        return session
    session = (
        athlete.sessions.filter(status=Session.Status.COMPLETED, started_at__isnull=False)
        .order_by("-started_at")
        .first()
    )
    if session is None:
        raise CoachAiError("no_session", "Aucune séance terminée à débrief.")
    return session


def _conversation_title(kind: str, *, text: str | None, session=None) -> str:
    if kind == "ask":
        return (text or "").strip()[:60]
    if kind == "debrief":
        if session and session.started_at:
            return f"Débrief du {session.started_at.date().isoformat()}"
        return "Débrief de séance"
    if kind == "plan":
        return "Programme d'entraînement"
    return "Revoir mon plan"


def enqueue(
    *,
    user,
    athlete_pk,
    kind: str,
    lang: str = "fr",
    conversation_id=None,
    text: str | None = None,
    intake: dict | None = None,
    note: str | None = None,
    refine_proposal_id=None,
    session_id=None,
) -> tuple[AiJob, AiConversation]:
    """Crée le travail (et la conversation) puis dispatche la tâche Celery.

    Raises:
        CoachAiError: ``ai_not_configured`` (503), ``consent_required`` (403),
            ``not_found`` (404), ``busy`` (409), ``cap_reached`` (429),
            ``message_too_long`` (400), ``no_session`` / ``no_workouts`` /
            ``not_pending`` (404/409).

    Returns:
        ``(job, conversation)`` — le frontend poll ``jobs/{id}/``.
    """
    config = get_config()
    if not (config.configured or config.fixture):
        raise CoachAiError(
            "ai_not_configured",
            "Le Coach IA n'est pas configuré sur cette instance.",
        )
    if not has_current_consent(user):
        raise CoachAiError(
            "consent_required",
            "Vous devez accepter la divulgation des données avant d'utiliser le Coach IA.",
        )
    athlete = _resolve_athlete(user, athlete_pk)
    if AiJob.objects.filter(user=user, state__in=_ACTIVE_STATES).exists():
        raise CoachAiError("busy", "Un travail Coach IA est déjà en cours — attendez sa fin.")
    _check_caps(user, config)
    for label, value in (("question", text), ("note", note)):
        if value and len(value) > config.max_message_chars:
            raise CoachAiError(
                "message_too_long",
                f"{label.capitalize()} trop longue (max {config.max_message_chars} caractères).",
            )

    # Pré-vérifications par kind.
    session = None
    refine = None
    if kind == "debrief":
        session = _resolve_debrief_session(athlete, session_id)
    elif kind == "review":
        from apps.workouts.selectors import visible_workouts

        workouts = visible_workouts(user)
        if athlete.user_id == user.pk:
            from django.db.models import Q

            workouts = workouts.filter(Q(athlete=athlete) | Q(owner=user, athlete__isnull=True))
        else:
            workouts = workouts.filter(athlete=athlete)
        if not workouts.exists():
            raise CoachAiError("no_workouts", "Aucun plan d'entraînement visible à revoir.")
    elif kind == "plan" and refine_proposal_id:
        proposal = (
            AiProposal.objects.filter(pk=refine_proposal_id, user=user)
            .select_related("job")
            .first()
        )
        if proposal is None:
            raise CoachAiError("not_found", "Proposition introuvable.")
        _refresh_stale(proposal)
        if proposal.status != AiProposal.Status.PENDING:
            raise CoachAiError("not_pending", "Cette proposition n'est plus en attente.")
        refine = {
            "proposal_id": str(proposal.pk),
            "text": text,
            "proposal": proposal.payload,
        }
        conversation_id = proposal.job.conversation_id

    # Conversation : existante (ask/refine) ou nouvelle (titre auto).
    if conversation_id:
        conversation = get_conversation(user, conversation_id)
    else:
        conversation = AiConversation.objects.create(
            user=user,
            athlete=athlete,
            title=_conversation_title(kind, text=text, session=session),
        )

    job_input = {
        "lang": lang,
        "text": text,
        "intake": intake,
        "note": note,
        "session_id": str(session.pk) if session else None,
        "refine": (
            {"proposal_id": refine["proposal_id"], "text": refine["text"]} if refine else None
        ),
    }
    job = AiJob.objects.create(
        user=user,
        athlete=athlete,
        kind=kind,
        conversation=conversation,
        input=job_input,
    )
    AiMessage.objects.create(
        conversation=conversation,
        role=AiMessage.Role.USER,
        kind=job.kind,
        content=(text or note or ""),
        job=job,
    )
    _dispatch(job, config)
    return job, conversation


def _dispatch(job: AiJob, config: CoachAiConfig) -> None:
    """Dispatch Celery avec l'identifiant de requête (logs corrélés)."""
    from apps.coach_ai.tasks import run_job

    headers = {}
    request_id = structlog.contextvars.get_contextvars().get("request_id")
    if request_id:
        headers["request_id"] = request_id
    run_job.apply_async(
        [str(job.pk)],
        headers=headers,
        soft_time_limit=config.job_timeout_seconds,
        time_limit=config.job_timeout_seconds + 30,
    )


# --- Exécution du travail ---------------------------------------------------------------


def run_job(job_pk) -> None:
    """Corps du travail (appelé par ``coach_ai.run_job``) — jamais d'exception."""
    job = AiJob.objects.select_related("user", "athlete", "conversation").filter(pk=job_pk).first()
    if job is None or job.state != AiJob.State.QUEUED:
        return
    job.state = AiJob.State.RUNNING
    job.started_at = timezone.now()
    job.save(update_fields=["state", "started_at", "updated_at"])
    config = get_config()
    try:
        _execute(job, config)
    except SoftTimeLimitExceeded:
        _fail(job, "ai_timeout", "Travail interrompu : délai dépassé.")
    except LLMError as exc:
        _fail(job, exc.code, exc.message, details=getattr(exc, "details", None))
    except CoachAiError as exc:
        _fail(job, exc.code, exc.message, details=getattr(exc, "details", None))
    except Exception:  # noqa: BLE001 — le travail ne doit jamais propager
        logger.exception("coach_ai.job_error", job_id=str(job.pk))
        _fail(job, "job_error", "Erreur interne du travail.")


def _execute(job: AiJob, config: CoachAiConfig) -> None:
    user, athlete = job.user, job.athlete
    job_input = job.input or {}

    # 1. Refus médical AVANT tout appel LLM (données libres uniquement).
    screened = []
    if job.kind == "ask":
        screened.append(job_input.get("text") or "")
    elif job.kind == "review":
        screened.append(job_input.get("note") or "")
    elif job.kind == "plan" and job_input.get("refine"):
        screened.append(job_input["refine"].get("text") or "")
    if any(is_medical_question(text) for text in screened):
        AiMessage.objects.create(
            conversation=job.conversation,
            role=AiMessage.Role.ASSISTANT,
            kind=job.kind,
            content="",
            job=job,
            meta={"refused": True, "code": "medical"},
            sources=[],
        )
        job.result = {"refusal": {"code": "medical"}}
        _succeed(job)
        _audit_query(user, athlete)
        return

    # 2. Catalogue de la bibliothèque entière (UNE fois par travail : index
    #    pour ``select``/``ask``/``debrief``, résolution index → UUID ensuite).
    catalog = build_exercise_catalog()

    session = None
    if job.kind == "debrief" and job_input.get("session_id"):
        from apps.sessions.models import Session

        session = Session.objects.filter(pk=job_input["session_id"], athlete=athlete).first()
    refine = job_input.get("refine")
    if refine and refine.get("proposal_id"):
        # Le payload de la proposition visée est rechargé à l'exécution (elle
        # a pu être appliquée ou révisée entre-temps — l'empreinte rattrape).
        target = AiProposal.objects.filter(pk=refine["proposal_id"]).first()
        refine = {**refine, "proposal": target.payload if target else None}
    history = job.conversation.messages.exclude(job=job)
    payload_kwargs = dict(
        user=user,
        athlete=athlete,
        config=config,
        kind=job.kind,
        lang=job_input.get("lang") or "fr",
        question=job_input.get("text") if job.kind == "ask" else None,
        intake=job_input.get("intake"),
        note=job_input.get("note") if job.kind == "review" else None,
        refine=refine,
        session=session,
        messages=history,
    )
    client = OpenAICompatClient(config)
    tokens = 0

    # 3. ``plan``/``review`` — stage 1 : sélection d'exercices dans l'index
    #    complet de la bibliothèque (UN tour de réparation inclus).
    selected_pks: list[str] | None = None
    if job.kind in ("plan", "review"):
        select_payload, categories = build_payload(catalog=catalog, **payload_kwargs)
        select_data, _, select_tokens = _run_stage(
            client, job_id=job.pk, prompt_key="select", payload=select_payload
        )
        tokens += select_tokens
        selected_pks = _resolve_selection(select_data["selected"], catalog)
        if job.kind == "review":
            # review : la tranche doit aussi contenir les exercices des routines
            # visibles (ce sont les cibles possibles des changements).
            selected_pks = _review_selected_pks(selected_pks, select_payload)

    # 4. Stage principal (+ UN tour de réparation) : ``plan``/``refine``/
    #    ``review`` travaillent sur la tranche sélectionnée (UUID réels) ;
    #    ``ask``/``debrief`` répondent depuis l'index complet.
    payload, categories = build_payload(
        catalog=catalog, selected_pks=selected_pks, **payload_kwargs
    )
    prompt_key = "refine" if (job.kind == "plan" and job_input.get("refine")) else job.kind
    data, raw, stage_tokens = _run_stage(
        client, job_id=job.pk, prompt_key=prompt_key, payload=payload
    )
    tokens += stage_tokens

    # 5. Persistance : proposition (plan/review) + message assistant + résultat.
    proposal = None
    if job.kind in ("plan", "review"):
        proposal = _create_proposal(job=job, user=user, athlete=athlete, data=data)
        # Révision : la proposition remplacée est rejetée (plusieurs
        # propositions « en attente » sur le même fil serait ambigu).
        refine_input = job_input.get("refine") or {}
        if refine_input.get("proposal_id"):
            AiProposal.objects.filter(
                pk=refine_input["proposal_id"], status=AiProposal.Status.PENDING
            ).update(status=AiProposal.Status.DISMISSED, updated_at=timezone.now())
    content = {
        "ask": data.get("answer") or "",
        "debrief": data.get("summary") or "",
        "plan": data.get("summary") or "",
        "review": data.get("summary") or "",
    }[job.kind]
    meta = {"model": raw.model, "tokens": tokens}
    if job.kind == "debrief":
        meta["score"] = data.get("score")
    if proposal is not None:
        meta["proposal_id"] = str(proposal.pk)
    AiMessage.objects.create(
        conversation=job.conversation,
        role=AiMessage.Role.ASSISTANT,
        kind=job.kind,
        content=content,
        job=job,
        meta=meta,
        sources=categories,
    )
    if job.kind == "ask":
        job.result = {
            "answer": data.get("answer") or "",
            "follow_ups": data.get("follow_ups") or [],
        }
    elif job.kind == "debrief":
        job.result = {
            "score": data.get("score"),
            "summary": data.get("summary") or "",
            "highlights": data.get("highlights") or [],
            "watch_items": data.get("watch_items") or [],
            "next_time": data.get("next_time") or [],
        }
    else:
        job.result = {"proposal_id": str(proposal.pk)}
    _succeed(job)
    _audit_query(user, athlete)


def _run_stage(client, *, job_id, prompt_key: str, payload: dict) -> tuple[dict, object, int]:
    """Un stage LLM complet : appel → extraction → validation (+ réparation).

    Retourne ``(data, raw, tokens)``. Lève ``CoachAiError``
    (``validation_failed``) si le tour de réparation UNIQUE ne corrige pas —
    jamais de boucle (même règle pour le stage ``select`` que pour le stage
    principal).
    """
    schema = SCHEMAS[prompt_key]
    messages = prompting.build_messages(prompt_key=prompt_key, payload=payload)
    raw = client.chat(
        messages=messages,
        schema=schema,
        schema_name=f"coach_{prompt_key}",
        kind=prompt_key,
        payload=payload,
    )
    data, errors = _parse_and_validate(prompt_key, raw.content, payload)
    tokens = _total_tokens(raw)
    if errors:
        logger.info(
            "coach_ai.repair",
            job_id=str(job_id),
            prompt=prompt_key,
            errors=errors[:5],
            count=len(errors),
        )
        repair_messages = prompting.build_messages(
            prompt_key=prompt_key, payload=payload, repair=(raw.content, errors)
        )
        raw = client.chat(
            messages=repair_messages,
            schema=schema,
            schema_name=f"coach_{prompt_key}",
            kind=prompt_key,
            payload=payload,
        )
        data, errors = _parse_and_validate(prompt_key, raw.content, payload)
        tokens += _total_tokens(raw)
        if errors:
            raise CoachAiError(
                "validation_failed",
                "La réponse du modèle n'a pas passé la validation.",
                details={"errors": errors[:10]},
            )
    return data, raw, tokens


def _resolve_selection(selected: list[int], catalog: ExerciseCatalog) -> list[str]:
    """Indices → UUID, dans l'ordre du modèle, dédupliqués.

    Les bornes (entiers, intervalle, minimum après déduplication) ont déjà
    été vérifiées par ``validate._validate_selection``.
    """
    seen: set[str] = set()
    pks: list[str] = []
    for index in selected:
        pk = catalog.pks[index]
        if pk not in seen:
            seen.add(pk)
            pks.append(pk)
    return pks


def _review_selected_pks(selected_pks: list[str], payload: dict) -> list[str]:
    """``review`` : sélection + exercices des routines visibles.

    Les exercices des routines sont les cibles possibles des changements
    (``exercise_id``) — ils doivent donc figurer dans la tranche, même s'ils
    n'ont pas été sélectionnés par le stage 1.
    """
    ordered = list(selected_pks)
    seen = set(ordered)
    for workout in payload.get("workouts") or []:
        for row in workout.get("exercises") or []:
            exercise_id = row.get("exercise_id")
            if exercise_id and exercise_id not in seen:
                seen.add(exercise_id)
                ordered.append(exercise_id)
    return ordered


def _parse_and_validate(prompt_key: str, raw_content: str, payload: dict) -> tuple:
    """Extraction JSON + contrat + validateur ; ``(data, erreurs)``."""
    try:
        data = extract_json(raw_content)
    except ValueError as exc:
        return None, [f"JSON illisible : {exc}"]
    exercises = payload.get("exercises") or {}
    exercise_ids = frozenset(item.get("id", "") for item in exercises.get("items") or [])
    workout_exercises = {
        workout["id"]: {row["exercise_id"] for row in workout.get("exercises") or []}
        for workout in payload.get("workouts") or []
    }
    context = ValidationContext(
        exercise_ids=exercise_ids if prompt_key in ("plan", "refine", "review") else frozenset(),
        workout_exercises=workout_exercises,
        catalog_count=exercises.get("count", 0) if prompt_key == "select" else 0,
    )
    return data, validate_output(prompt_key, data, context)


def _total_tokens(raw) -> int:
    usage = raw.usage or {}
    total = usage.get("total_tokens")
    if isinstance(total, int):
        return total
    prompt = usage.get("prompt_tokens") or 0
    completion = usage.get("completion_tokens") or 0
    return int(prompt) + int(completion)


def _succeed(job: AiJob) -> None:
    job.state = AiJob.State.SUCCEEDED
    job.finished_at = timezone.now()
    job.save(update_fields=["state", "result", "finished_at", "updated_at"])


def _fail(job: AiJob, code: str, message: str, details=None) -> None:
    job.state = AiJob.State.FAILED
    job.error = {"code": code, "message": message, "details": details}
    job.finished_at = timezone.now()
    job.save(update_fields=["state", "error", "finished_at", "updated_at"])
    logger.warning("coach_ai.job_failed", job_id=str(job.pk), code=code)


def _audit_query(user, athlete) -> None:
    """Trace la lecture des données d'un AUTRE profil (motif ``assistant.query``)."""
    if athlete.user_id == user.pk:
        return
    from apps.audit.services import record_event

    record_event(
        user,
        "coach_ai.query",
        athlete,
        athlete=athlete,
        metadata={"kind": "coach_ai"},
    )


# --- Propositions -----------------------------------------------------------------------


def _plan_exercise_ids(payload: dict) -> set[str]:
    return {
        exercise["exercise_id"]
        for routine in payload.get("routines") or []
        for exercise in routine.get("exercises") or []
    }


def _plan_fingerprint(payload: dict) -> str:
    ids = sorted(_plan_exercise_ids(payload))
    return hashlib.sha256("\n".join(ids).encode("utf-8")).hexdigest()


def _review_fingerprint(payload: dict) -> str:
    """Empreinte = horodatages des workouts visés (changement → péremption)."""
    from apps.workouts.models import Workout

    workout_ids = sorted({change["workout_id"] for change in payload.get("changes") or []})
    if not workout_ids:
        return hashlib.sha256(b"no-changes").hexdigest()
    stamps = Workout.objects.filter(pk__in=workout_ids).values_list("pk", "updated_at")
    raw = "\n".join(f"{pk}:{moment.isoformat()}" for pk, moment in sorted(stamps, key=str))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _create_proposal(*, job: AiJob, user, athlete, data: dict) -> AiProposal:
    fingerprint = _plan_fingerprint(data) if job.kind == "plan" else _review_fingerprint(data)
    return AiProposal.objects.create(
        user=user,
        athlete=athlete,
        job=job,
        kind=job.kind,
        payload=data,
        fingerprint=fingerprint,
        expires_at=timezone.now() + timedelta(days=PROPOSAL_TTL_DAYS),
    )


def get_proposal(user, pk) -> AiProposal:
    proposal = AiProposal.objects.filter(pk=pk, user=user).select_related("job").first()
    if proposal is None:
        raise CoachAiError("not_found", "Proposition introuvable.")
    _refresh_stale(proposal)
    return proposal


def _refresh_stale(proposal: AiProposal) -> None:
    """Péremètre paresseux : expiration + empreinte des cibles."""
    if proposal.status != AiProposal.Status.PENDING:
        return
    if proposal.expires_at and proposal.expires_at <= timezone.now():
        proposal.status = AiProposal.Status.STALE
        proposal.save(update_fields=["status", "updated_at"])
        return
    if proposal.kind == AiProposal.Kind.PLAN:
        from apps.exercises.models import Exercise

        ids = _plan_exercise_ids(proposal.payload)
        if ids:
            existing = Exercise.objects.filter(pk__in=ids, is_archived=False).count()
            if existing < len(ids):
                proposal.status = AiProposal.Status.STALE
                proposal.save(update_fields=["status", "updated_at"])
    else:
        if _review_fingerprint(proposal.payload) != proposal.fingerprint:
            proposal.status = AiProposal.Status.STALE
            proposal.save(update_fields=["status", "updated_at"])


def _owner_only(proposal: AiProposal, user) -> None:
    if proposal.athlete.user_id != user.pk:
        raise CoachAiError(
            "owner_only",
            "Seul le propriétaire du profil peut appliquer ce plan.",
        )


def apply_proposal(user, pk, *, request=None) -> AiProposal:
    """Applique une proposition (plan → workouts créés ; review → changements)."""
    proposal = AiProposal.objects.filter(pk=pk, user=user).select_related("job").first()
    if proposal is None:
        raise CoachAiError("not_found", "Proposition introuvable.")
    _refresh_stale(proposal)
    if proposal.status == AiProposal.Status.STALE:
        raise CoachAiError("stale", "Cette proposition porte sur des données modifiées.")
    if proposal.status != AiProposal.Status.PENDING:
        raise CoachAiError("not_pending", "Cette proposition n'est plus en attente.")
    _owner_only(proposal, user)
    if proposal.kind == AiProposal.Kind.PLAN:
        _apply_plan(user, proposal)
    else:
        _apply_review(user, proposal)
    proposal.status = AiProposal.Status.ACCEPTED
    proposal.applied_at = timezone.now()
    proposal.save(
        update_fields=["status", "applied_at", "applied_workouts", "undo_snapshot", "updated_at"]
    )
    from apps.audit.services import record_event

    record_event(
        user,
        "coach_ai.proposal_applied",
        proposal,
        athlete=proposal.athlete,
        metadata={"kind": proposal.kind},
        request=request,
    )
    return proposal


def _apply_plan(user, proposal: AiProposal) -> None:
    from apps.exercises.models import Exercise
    from apps.workouts.models import Workout, WorkoutExercise

    data = proposal.payload
    ids = _plan_exercise_ids(data)
    existing = set(
        str(pk)
        for pk in Exercise.objects.filter(pk__in=ids, is_archived=False).values_list(
            "pk", flat=True
        )
    )
    if ids - existing:
        raise CoachAiError("stale", "Certains exercices du plan ne existent plus.")
    created: list[str] = []
    with transaction.atomic():
        for routine in data.get("routines") or []:
            workout = Workout.objects.create(
                name=routine["name"], owner=user, athlete=proposal.athlete
            )
            for order, exercise in enumerate(routine.get("exercises") or [], start=1):
                WorkoutExercise.objects.create(
                    workout=workout,
                    exercise_id=exercise["exercise_id"],
                    order=order,
                    target_sets=exercise["sets"],
                    target_reps=exercise.get("reps"),
                    target_seconds=exercise.get("seconds"),
                    target_weight=exercise.get("weight_kg"),
                    rest_seconds=exercise.get("rest_seconds"),
                )
            created.append(str(workout.pk))
    proposal.applied_workouts = created


def _row_for(workout, exercise_id):
    from apps.workouts.models import WorkoutExercise

    row = WorkoutExercise.objects.filter(workout=workout, exercise_id=exercise_id).first()
    if row is None:
        raise CoachAiError("stale", "L'exercice visé n'est plus dans la routine modifiée.")
    return row


def _reorder_workout(workout, orders: list[str]) -> None:
    """Réindexe les lignes 1..N selon ``orders`` (permutation validée).

    Deux passes : décalage vers le haut (``base + index``, au-dessus de tout
    ordre existant) puis ordres finaux — la contrainte
    ``unique_order_per_workout`` interdit toute réassignation en place. Les
    lignes absentes de ``orders`` — ajoutées par un changement
    ``add_exercise`` préalable de la même proposition — suivent, dans leur
    ordre actuel : un exercice ajouté se retrouve donc en fin de routine.
    """
    from apps.workouts.models import WorkoutExercise

    rows = list(WorkoutExercise.objects.filter(workout=workout).order_by("order"))
    by_exercise = {str(row.exercise_id): row for row in rows}
    base = max((row.order for row in rows), default=0)
    for index, row in enumerate(rows, start=1):
        row.order = base + index
        row.save(update_fields=["order", "updated_at"])
    position = 0
    for exercise_id in orders:
        row = by_exercise.pop(exercise_id, None)
        if row is None:
            raise CoachAiError(
                "stale", "Un exercice de la réorganisation n'est plus dans la routine."
            )
        position += 1
        row.order = position
        row.save(update_fields=["order", "updated_at"])
    for row in by_exercise.values():
        position += 1
        row.order = position
        row.save(update_fields=["order", "updated_at"])


def _delete_workout(workout) -> None:
    """Supprime un plan (``delete_workout``) — refusé s'il porte des séances.

    ``Session.workout`` est en ``PROTECT`` : un plan avec historique de
    séances ne peut pas être supprimé (même règle que l'API ``/workouts/``).
    """
    from django.db.models import ProtectedError

    try:
        workout.delete()
    except ProtectedError:
        raise CoachAiError(
            "stale",
            "Ce plan est lié à des séances enregistrées : il ne peut pas être supprimé.",
        ) from None


def _snapshot_workout(snapshot: dict, workout) -> None:
    from apps.workouts.models import WorkoutExercise

    key = str(workout.pk)
    if key in snapshot:
        return
    snapshot[key] = {
        # Niveau routine : ``name``/``owner_id``/``athlete_id`` permettent à
        # ``_restore_snapshot`` de recréer un plan supprimé par
        # ``delete_workout`` (même identifiant, même rattachement).
        "name": workout.name,
        "owner_id": str(workout.owner_id),
        "athlete_id": str(workout.athlete_id) if workout.athlete_id else None,
        "notes": workout.notes,
        "exercises": [
            {
                "exercise_id": str(row.exercise_id),
                "order": row.order,
                "target_sets": row.target_sets,
                "target_reps": row.target_reps,
                "target_seconds": row.target_seconds,
                "target_weight": (
                    float(row.target_weight) if row.target_weight is not None else None
                ),
                "rest_seconds": row.rest_seconds,
            }
            for row in WorkoutExercise.objects.filter(workout=workout).order_by("order")
        ],
    }


def _apply_review(user, proposal: AiProposal) -> None:
    from apps.workouts.models import Workout, WorkoutExercise

    snapshot: dict = {}
    with transaction.atomic():
        for change in proposal.payload.get("changes") or []:
            workout = Workout.objects.filter(pk=change["workout_id"], owner=user).first()
            if workout is None:
                raise CoachAiError("stale", "La routine visée n'existe plus.")
            _snapshot_workout(snapshot, workout)
            change_type = change["type"]
            if change_type == "swap_exercise":
                # ``exercise_id`` = exercice REMPLACÉ (dans la routine) ;
                # ``replacement_exercise_id`` = remplaçant (tranche validée).
                row = _row_for(workout, change["exercise_id"])
                row.exercise_id = change["replacement_exercise_id"]
                row.save(update_fields=["exercise_id", "updated_at"])
            elif change_type == "set_sets":
                row = _row_for(workout, change["exercise_id"])
                row.target_sets = change["sets"]
                row.save(update_fields=["target_sets", "updated_at"])
            elif change_type == "set_reps":
                row = _row_for(workout, change["exercise_id"])
                row.target_reps = change["reps"]
                row.target_seconds = None
                row.save(update_fields=["target_reps", "target_seconds", "updated_at"])
            elif change_type == "set_weight":
                row = _row_for(workout, change["exercise_id"])
                row.target_weight = change["weight_kg"]
                row.save(update_fields=["target_weight", "updated_at"])
            elif change_type == "set_rest":
                row = _row_for(workout, change["exercise_id"])
                row.rest_seconds = change["rest_seconds"]
                row.save(update_fields=["rest_seconds", "updated_at"])
            elif change_type == "add_exercise":
                last_order = (
                    WorkoutExercise.objects.filter(workout=workout)
                    .order_by("-order")
                    .values_list("order", flat=True)
                    .first()
                    or 0
                )
                WorkoutExercise.objects.create(
                    workout=workout,
                    exercise_id=change["exercise_id"],
                    order=last_order + 1,
                    target_sets=change["sets"],
                    target_reps=change.get("reps"),
                    target_seconds=change.get("seconds"),
                    target_weight=change.get("weight_kg"),
                    rest_seconds=change.get("rest_seconds"),
                )
            elif change_type == "remove_exercise":
                WorkoutExercise.objects.filter(
                    workout=workout, exercise_id=change["exercise_id"]
                ).delete()
                rows = list(WorkoutExercise.objects.filter(workout=workout).order_by("order"))
                for index, row in enumerate(rows, start=1):
                    if row.order != index:
                        row.order = index
                        row.save(update_fields=["order", "updated_at"])
            elif change_type == "set_seconds":
                row = _row_for(workout, change["exercise_id"])
                row.target_seconds = change["seconds"]
                row.save(update_fields=["target_seconds", "updated_at"])
            elif change_type == "reorder_exercises":
                _reorder_workout(workout, change["orders"])
            elif change_type == "rename_workout":
                workout.name = change["name"]
                workout.save(update_fields=["name", "updated_at"])
            elif change_type == "delete_workout":
                _delete_workout(workout)
            elif change_type == "set_notes":
                workout.notes = change.get("notes") or ""
                workout.save(update_fields=["notes", "updated_at"])
    proposal.undo_snapshot = snapshot
    proposal.applied_workouts = sorted(snapshot.keys())


def undo_proposal(user, pk, *, request=None) -> AiProposal:
    """Annule une application (UNE seule annulation par proposition)."""
    proposal = AiProposal.objects.filter(pk=pk, user=user).select_related("job").first()
    if proposal is None:
        raise CoachAiError("not_found", "Proposition introuvable.")
    if proposal.status != AiProposal.Status.ACCEPTED or proposal.undone_at is not None:
        raise CoachAiError("not_undoable", "Cette proposition ne peut pas être annulée.")
    _owner_only(proposal, user)
    if proposal.kind == AiProposal.Kind.PLAN:
        from apps.workouts.models import Workout

        Workout.objects.filter(pk__in=proposal.applied_workouts).delete()
    else:
        _restore_snapshot(proposal.undo_snapshot)
    proposal.status = AiProposal.Status.PENDING
    proposal.undone_at = timezone.now()
    proposal.applied_at = None
    proposal.undo_snapshot = None
    proposal.applied_workouts = []
    proposal.save(
        update_fields=[
            "status",
            "undone_at",
            "applied_at",
            "undo_snapshot",
            "applied_workouts",
            "updated_at",
        ]
    )
    from apps.audit.services import record_event

    record_event(
        user,
        "coach_ai.proposal_undone",
        proposal,
        athlete=proposal.athlete,
        metadata={"kind": proposal.kind},
        request=request,
    )
    return proposal


def _restore_snapshot(snapshot) -> None:
    from apps.workouts.models import Workout, WorkoutExercise

    for workout_id, entry in (snapshot or {}).items():
        workout = Workout.objects.filter(pk=workout_id).first()
        if workout is None:
            # ``delete_workout`` appliqué puis annulé : recréer le plan avec
            # son identifiant d'origine (``created_at`` repart à l'annulation —
            # écart assumé, cf. docs 16-coach-ai).
            workout = Workout.objects.create(
                pk=workout_id,
                name=entry.get("name") or "",
                notes=entry.get("notes") or "",
                owner_id=entry.get("owner_id"),
                athlete_id=entry.get("athlete_id"),
            )
        WorkoutExercise.objects.filter(workout=workout).delete()
        for row in entry.get("exercises") or []:
            WorkoutExercise.objects.create(
                workout=workout,
                exercise_id=row["exercise_id"],
                order=row["order"],
                target_sets=row["target_sets"],
                target_reps=row["target_reps"],
                target_seconds=row["target_seconds"],
                target_weight=row["target_weight"],
                rest_seconds=row["rest_seconds"],
            )
        workout.notes = entry.get("notes") or ""
        if entry.get("name") is not None:
            workout.name = entry["name"]
        workout.save(update_fields=["notes", "name", "updated_at"])


def dismiss_proposal(user, pk) -> AiProposal:
    """Rejette une proposition en attente (auteur OU propriétaire du profil)."""
    proposal = AiProposal.objects.filter(pk=pk, user=user).first()
    if proposal is None:
        from apps.athletes.models import AthleteProfile

        owned_ids = list(AthleteProfile.objects.filter(user=user).values_list("pk", flat=True))
        proposal = AiProposal.objects.filter(pk=pk, athlete_id__in=owned_ids).first()
    if proposal is None:
        raise CoachAiError("not_found", "Proposition introuvable.")
    _refresh_stale(proposal)
    if proposal.status != AiProposal.Status.PENDING:
        raise CoachAiError("not_pending", "Cette proposition n'est plus en attente.")
    proposal.status = AiProposal.Status.DISMISSED
    proposal.save(update_fields=["status", "updated_at"])
    return proposal
