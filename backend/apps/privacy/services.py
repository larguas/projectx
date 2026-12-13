"""Services de la feature 14 (app ``privacy``) — sous-ensemble RGPD.

- Suppression/anonymisation de compte (``delete_account``) : révocation des
  grants (historique conservé), suppression des consentements et notifications,
  désactivation + anonymisation de la ligne ``User``, anonymisation des profils
  sportifs/coach, event d'audit ``account.deleted`` (actor anonymisé — PROTECT
  conservé, c'est la trace légale).
- Export des données (``build_export_zip``) : zip construit en mémoire,
  écrit par la task Celery ``privacy.generate_export``.
- Consentements (``consents_payload`` / ``upsert_consent``).
- Journal d'accès (``audit_queryset``) : filtré au périmètre de l'utilisateur.

Décisions documentées ici (et dans le compte rendu) :

- ``date_of_birth`` est CONSERVÉE sur les profils sportifs : champ NOT NULL
  dont l'effacement exigerait un changement de modèle (à vie, hors sous-ensemble
  RGPD). Les champs optionnels (``sex``, ``height_cm``, ``weight_kg``,
  ``dominant_side``, ``sport``, ``notes``) sont effacés. Écart documenté.
- Les profils coach : ``organization_name`` est effacé ; ``bio`` n'est PAS
  effacé (hors sous-ensemble RGPD — à faire décider par le légal, cf. TODO(legal)).
- Les grants déjà terminaux (``revoked`` / ``denied`` / ``expired``) ne sont
  PAS re-touchés : l'historique (et ``revoked_at``) est conservé. Seuls les
  grants ``pending`` / ``active`` sont révoqués.
- Le password est remplacé par une valeur aléatoire (le compte reste
  désactivé : login impossible — ``is_active=False``).
- L'is_active contrôle le login ET le refresh (au passage de
  ``USER_AUTHENTICATION_RULE`` dans simplejwt) : blocage complet au bout de
  la suppression.
"""

from __future__ import annotations

import io
import json
import secrets
import zipfile
from datetime import UTC, datetime
from datetime import time as dt_time

import structlog
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from django.utils.timezone import make_aware

logger = structlog.get_logger(__name__)

#: Confirmation obligatoire (jamais la valeur en dur dans les vues).
ACCOUNT_DELETION_CONFIRMATION = "SUPPRIMER"

#: Versions courantes des documents légaux — TODO(legal) : à faire valider par
#: un juriste (textes jamais inventés ici).
LEGAL_DOCUMENT_VERSIONS: dict[str, str] = {"terms": "1.0", "privacy": "1.0"}

#: Titres affichés des documents (TODO(legal) — textes jamais inventés ici).
LEGAL_DOCUMENT_TITLES: dict[str, str] = {
    "terms": "Conditions d'utilisation",
    "privacy": "Politique de confidentialité",
}

#: État des grants révocables à la suppression (les terminaux restent tels quels).
_REVOCABLE_GRANT_STATUSES = ("pending", "active")

#: Fragments de clés sensibles supprimés des metadata exposées (lecture et export).
_SENSITIVE_METADATA_KEY_PARTS = (
    "password",
    "passwd",
    "token",
    "secret",
    "api_key",
    "apikey",
    "authorization",
    "auth_header",
    "access_token",
    "refresh_token",
    "session_token",
    "email",
    "phone",
    "address",
    "credit_card",
    "iban",
    "bank_account",
    "national_id",
)

_EXPORT_VERSION = 1


class PrivacyServiceError(Exception):
    """Erreur métier des services privacy ; ``code`` stable pour la vue."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


# ---------------------------------------------------------------------------
# Parties communes (extraction IP / UA — même politique que ``audit.services``)


def _client_ip(request) -> str | None:
    if request is None:
        return None
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR")


def _user_agent(request) -> str:
    if request is None:
        return ""
    return request.META.get("HTTP_USER_AGENT", "")[:512]


# ---------------------------------------------------------------------------
# Metadata : rédaction


def _redact_key(value) -> bool:
    lower = str(value).lower()
    return any(part in lower for part in _SENSITIVE_METADATA_KEY_PARTS)


def redact_metadata(metadata: dict | None) -> dict:
    """Réduit les clés sensibles (recursif) — valeurs remplacées par ``[redacted]``."""
    if not isinstance(metadata, dict):
        return {}
    redacted: dict = {}
    for key, value in metadata.items():
        if _redact_key(key):
            redacted[key] = "[redacted]"
        elif isinstance(value, dict):
            redacted[key] = redact_metadata(value)
        elif isinstance(value, list):
            redacted[key] = [
                redact_metadata(item) if isinstance(item, dict) else item for item in value
            ]
        else:
            redacted[key] = value
    return redacted


# ---------------------------------------------------------------------------
# Journal d'accès (GET /privacy/audit/)


def audit_queryset(user, *, actor=None, action=None, from_dt=None, to_dt=None, global_access=False):
    """Base du journal d'accès — périmètre strict par défaut.

    Sans ``global_access`` (staff only — vérifié par la vue), retourne les
    événements où l'athlète appartient à un profil sportif de l'utilisateur
    courant OU où ``actor`` est l'utilisateur courant. ``global_access=True``
    retourne tous les événements.
    """
    from django.db.models import Q

    from apps.audit.models import AuditEvent

    qs = AuditEvent.objects.all()
    if not global_access:
        qs = qs.filter(Q(actor=user) | Q(athlete__user=user))
    if actor is not None:
        qs = qs.filter(actor_id=actor)
    if action:
        qs = qs.filter(action=action)
    if from_dt is not None:
        qs = qs.filter(created_at__gte=from_dt)
    if to_dt is not None:
        qs = qs.filter(created_at__lte=to_dt)
    return qs.select_related("actor").order_by("-created_at")


def parse_actor_param(raw, user):
    """Paramètre ``actor`` : ``None`` (sans filtre), ``me`` (utilisateur courant)
    ou un UUID. Lève ``PrivacyServiceError("invalid_actor")`` sinon."""
    import uuid as uuid_module

    if raw is None:
        return None
    raw = raw.strip()
    if not raw:
        return None
    if raw.lower() == "me":
        return user.pk
    try:
        return uuid_module.UUID(raw)
    except ValueError:
        raise PrivacyServiceError(
            "invalid_actor", "Le paramètre « actor » doit valoir « me » ou un UUID."
        ) from None


def parse_date_bounds(from_raw, to_raw):
    """Paramètres ``from`` / ``to`` (dates ISO, ex. ``2026-01-01``).

    Une date sans heure porte toute la journée (``from`` → minuit, ``to`` →
    fin de journée) ; un datetime ISO est utilisé tel quel (naïf supposé UTC).
    Lève ``PrivacyServiceError("invalid_date")`` sinon.
    """
    from_dt = _parse_bound(from_raw, start=True)
    to_dt = _parse_bound(to_raw, start=False)
    if from_dt is not None and to_dt is not None and from_dt > to_dt:
        raise PrivacyServiceError(
            "invalid_date", "La date « from » ne peut pas être postérieure à la date « to »."
        )
    return from_dt, to_dt


def _parse_bound(raw, *, start):
    if raw is None:
        return None
    raw = raw.strip()
    if not raw:
        return None
    parsed = parse_datetime(raw) or parse_date(raw)
    if parsed is None:
        raise PrivacyServiceError(
            "invalid_date", "Le paramètre doit être une date ISO-8601 (ex. « 2026-01-01 »)."
        )
    if isinstance(parsed, datetime):
        if parsed.tzinfo is None:
            parsed = make_aware(parsed, UTC)
        return parsed
    # Seulement une date : borne de journée (UTC).
    if start:
        return datetime.combine(parsed, dt_time.min, tzinfo=UTC)
    return datetime.combine(parsed, dt_time.max, tzinfo=UTC)


# ---------------------------------------------------------------------------
# Consentements (GET/POST /privacy/consents/)


def consents_payload(user) -> dict:
    """Réponse de ``GET /privacy/consents/`` : ``required`` + ``mine``.

    ``required`` : les documents légaux en cours (constantes TODO(legal)) — la
    liste des documents, jamais leur contenu (lien légal séparé).
    ``mine`` : les consentements existants de l'utilisateur, dans l'ordre des
    documents requis.
    """
    from apps.privacy.models import Consent

    required = [
        {
            "document": document,
            "version": version,
            "title": LEGAL_DOCUMENT_TITLES.get(document, document),
        }
        for document, version in LEGAL_DOCUMENT_VERSIONS.items()
    ]
    mine_by_doc = {c.document: c for c in Consent.objects.filter(user=user)}
    mine = []
    for document in LEGAL_DOCUMENT_VERSIONS:
        consent = mine_by_doc.get(document)
        if consent is not None:
            mine.append(
                {
                    "document": consent.document,
                    "version": consent.version,
                    "accepted_at": consent.accepted_at,
                }
            )
    return {"required": required, "mine": mine}


def upsert_consent(user, *, document, version, request=None):
    """Crée ou met à jour le consentement ``(user, document)`` — jamais de doublon."""
    from django.db import transaction

    from apps.privacy.models import Consent

    now = timezone.now()
    ip = _client_ip(request)
    ua = _user_agent(request)
    with transaction.atomic():
        consent = Consent.objects.filter(user=user, document=document).select_for_update().first()
        if consent is not None:
            consent.version = version
            consent.accepted_at = now
            consent.ip = ip
            consent.user_agent = ua
            consent.save(update_fields=["version", "accepted_at", "ip", "user_agent"])
            return consent
        return Consent.objects.create(
            user=user,
            document=document,
            version=version,
            accepted_at=now,
            ip=ip,
            user_agent=ua,
        )


# ---------------------------------------------------------------------------
# Export (POST/GET /privacy/export/)


def create_export_job(user, *, include_audit=False, request=None):
    """Crée le job PENDING + expédie la task ``privacy.generate_export``.

    Un event d'audit (``privacy.export.requested``) est enregistré — action
    sensible (partage des données). Best-effort : ne bloque jamais la création.
    """
    from apps.audit.services import record_event
    from apps.privacy.models import PrivacyExport

    job = PrivacyExport.objects.create(user=user, include_audit=include_audit)
    record_event(
        user,
        "privacy.export.requested",
        job,
        request=request,
        metadata={"include_audit": bool(include_audit)},
    )
    # Import local : la task importe ce module.
    from apps.privacy import tasks

    tasks.generate_export.delay(str(job.pk))
    return job


def export_filename(user_id, timestamp=None) -> str:
    """Nom du fichier zip : ``emg-export-<user-id>-<ts>.zip`` (ASCII)."""
    ts = (timestamp or timezone.now()).strftime("%Y%m%dT%H%M%S")
    return f"emg-export-{user_id}-{ts}.zip"


def _profile_payload(instance) -> dict:
    return {
        "id": str(instance.id),
        "sex": instance.sex,
        "height_cm": instance.height_cm,
        "weight_kg": instance.weight_kg,
        "dominant_side": instance.dominant_side,
        "sport": instance.sport,
        "notes": instance.notes,
        "date_of_birth": instance.date_of_birth.isoformat() if instance.date_of_birth else None,
        "created_at": instance.created_at.isoformat(),
    }


def _session_payload(session) -> dict:
    # Métadonnées seulement (jamais le brut) — cf. spec.
    return {
        "id": str(session.id),
        "session_type": session.session_type,
        "status": session.status,
        "source": session.source,
        "protocol_version": session.protocol_version,
        "setup_declared": session.setup_declared,
        "started_at": session.started_at.isoformat() if session.started_at else None,
        "ended_at": session.ended_at.isoformat() if session.ended_at else None,
        "created_at": session.created_at.isoformat(),
    }


def _grant_payload(grant) -> dict:
    return {
        "id": str(grant.id),
        "athlete_id": str(grant.athlete_id),
        "granted_by_id": str(grant.granted_by_id),
        "grantee_type": grant.grantee_type,
        "grantee_coach_id": (
            str(grant.grantee_coach_id) if grant.grantee_coach_id is not None else None
        ),
        "grantee_team_id": (
            str(grant.grantee_team_id) if grant.grantee_team_id is not None else None
        ),
        "scopes": list(grant.scopes or []),
        "status": grant.status,
        "granted_at": grant.granted_at.isoformat() if grant.granted_at else None,
        "revoked_at": grant.revoked_at.isoformat() if grant.revoked_at else None,
        "expires_at": grant.expires_at.isoformat() if grant.expires_at else None,
        "created_at": grant.created_at.isoformat(),
    }


def _consent_payload(consent) -> dict:
    return {
        "document": consent.document,
        "version": consent.version,
        "accepted_at": consent.accepted_at.isoformat(),
        "ip": consent.ip,
        "user_agent": consent.user_agent,
        "created_at": consent.created_at.isoformat(),
    }


def _audit_event_payload(event) -> dict:
    # Même forme que l'API GET /privacy/audit/ (actor idem, metadata rédigée).
    return {
        "id": str(event.id),
        "actor": {
            "id": str(event.actor_id),
            "email": event.actor.email,
            "first_name": event.actor.first_name,
            "last_name": event.actor.last_name,
        },
        "action": event.action,
        "target_type": event.target_type,
        "target_id": str(event.target_id) if event.target_id is not None else None,
        "athlete_id": str(event.athlete_id) if event.athlete_id is not None else None,
        "ip": event.ip,
        "user_agent": event.user_agent,
        "metadata": redact_metadata(event.metadata),
        "created_at": event.created_at.isoformat(),
    }


def build_export_zip(user, *, include_audit=False) -> bytes:
    """Construit le zip de l'export personnel de ``user`` (mémoire).

    Entrées : ``manifest.json`` (métadonnées + compteurs), ``profile.json``,
    ``athlete_profiles.json``, ``sessions.json`` (métadonnées seulement),
    ``body_weight.json`` (plans de suivi + pesées — feature 15),
    ``body_measurements.json`` (séances de mensurations — feature 17),
    ``grants.json`` (partages accordés par l'utilisateur OU vers son profil
    coach), ``consents.json`` et ``audit.json`` (si ``include_audit``).
    Les notifications sont volontairement absentes (peu de données — cf. spec).
    """
    from apps.athletes.models import AthleteProfile
    from apps.privacy.models import Consent
    from apps.teams.models import AccessGrant

    now = timezone.now()
    athletes = list(AthleteProfile.objects.filter(user=user).order_by("created_at"))
    athlete_ids = [a.id for a in athletes]

    from apps.sessions.models import Session

    sessions = list(Session.objects.filter(athlete_id__in=athlete_ids).order_by("-created_at"))

    from apps.bodyweight.models import WeightEntry, WeightPlan

    weight_plans = list(
        WeightPlan.objects.filter(athlete_id__in=athlete_ids).order_by("athlete_id")
    )
    weight_entries = list(
        WeightEntry.objects.filter(athlete_id__in=athlete_ids).order_by("measured_on", "created_at")
    )

    from apps.bodymeasurements.models import MeasurementEntry

    measurement_entries = list(
        MeasurementEntry.objects.filter(athlete_id__in=athlete_ids)
        .prefetch_related("values")
        .order_by("measured_on", "created_at")
    )

    from django.db.models import Q

    coach_profile = getattr(user, "coach_profile", None)
    grants_q = Q(granted_by=user)
    if coach_profile is not None:
        grants_q = grants_q | Q(grantee_coach=coach_profile)
    grants = list(AccessGrant.objects.filter(grants_q).order_by("created_at").distinct())

    consents = list(Consent.objects.filter(user=user).order_by("document"))

    # Même périmètre que l'API (actor == user OU athlete == profil de l'utilisateur).
    audit_events = list(audit_queryset(user)) if include_audit else []

    manifest = {
        "export_version": _EXPORT_VERSION,
        "user_id": str(user.id),
        "generated_at": now.isoformat(),
        "include_audit": bool(include_audit),
        "counts": {
            "athlete_profiles": len(athletes),
            "sessions": len(sessions),
            "body_weight_entries": len(weight_entries),
            "body_measurement_entries": len(measurement_entries),
            "grants": len(grants),
            "consents": len(consents),
            "audit_events": len(audit_events) if include_audit else None,
        },
    }

    profile = {
        "id": str(user.id),
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "is_active": user.is_active,
        "locale": user.locale,
        "timezone": user.timezone,
        "date_joined": user.date_joined.isoformat() if user.date_joined else None,
        "email_verified_at": user.email_verified_at.isoformat() if user.email_verified_at else None,
    }

    payload = {
        "manifest.json": manifest,
        "profile.json": profile,
        "athlete_profiles.json": [_profile_payload(a) for a in athletes],
        "sessions.json": [_session_payload(s) for s in sessions],
        "body_weight.json": {
            "plans": [
                {
                    "athlete_id": str(plan.athlete_id),
                    "target_weight_kg": (
                        float(plan.target_weight_kg) if plan.target_weight_kg is not None else None
                    ),
                    "frequency": plan.frequency,
                    "custom_interval_days": plan.custom_interval_days,
                    "reminders_enabled": plan.reminders_enabled,
                }
                for plan in weight_plans
            ],
            "entries": [
                {
                    "athlete_id": str(entry.athlete_id),
                    "measured_on": entry.measured_on.isoformat(),
                    "weight_kg": float(entry.weight_kg),
                    "notes": entry.notes,
                    "created_at": entry.created_at.isoformat(),
                }
                for entry in weight_entries
            ],
        },
        # Feature 17 : séances de mensurations + valeurs par point (cm).
        "body_measurements.json": {
            "entries": [
                {
                    "athlete_id": str(entry.athlete_id),
                    "measured_on": entry.measured_on.isoformat(),
                    "notes": entry.notes,
                    "created_at": entry.created_at.isoformat(),
                    "values": [
                        {
                            "site_code": value.site_code,
                            # Côté d'une valeur bilatérale (left/right) — vide
                            # pour les points du tronc.
                            "side": value.side,
                            "value_cm": float(value.value_cm),
                        }
                        for value in entry.values.all()
                    ],
                }
                for entry in measurement_entries
            ],
        },
        "grants.json": [_grant_payload(g) for g in grants],
        "consents.json": [_consent_payload(c) for c in consents],
    }
    if include_audit:
        payload["audit.json"] = [_audit_event_payload(e) for e in audit_events]

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for filename, data in payload.items():
            zf.writestr(filename, json.dumps(data, ensure_ascii=False, indent=2))
    return buffer.getvalue()


# ---------------------------------------------------------------------------
# Suppression de compte (DELETE /privacy/account/)


def delete_account(user, *, password, confirmation, request=None):
    """Anonymise le compte de ``user`` (effet RGPD).

    Ordre (tout dans une transaction — toute erreur annule tout) :

    1. révocation des grants « visible » par ``user`` — grants dont il est
       ``granted_by`` OU dont il est ``grantee_coach`` (si profil coach) :
       ``status → revoked`` + ``revoked_at → now``, historique conservé.
       Les grants déjà terminaux (``revoked`` / ``denied`` / ``expired``) ne
       sont PAS touchés (historique honnête) ;
    2. suppression des consentements, notifications ET du suivi pondéral
       (pesées + plans) de ``user`` — données personnelles sans conservation
       légale (feature 15) ;
    3. désactivation + anonymisation de la ligne ``User`` : ``is_active=False``,
       ``email_verified_at=None``, ``email → deleted-<uuid>@deleted.invalid``
       (unique, ASCII), ``first_name``/``last_name`` → "", ``locale → fr``,
       ``timezone → UTC``, ``password`` → aléatoire ; ``date_joined`` conservé ;
    4. anonymisation des profils sportifs : ``sex``/``height_cm``/``weight_kg``/
       ``dominant_side``/``sport``/``notes`` effacés — ``date_of_birth`` est
       CONSERVÉE (champ NOT NULL ; écart documenté) ; profils coach :
       ``organization_name → ""`` (``bio`` conservée — à faire décider par le
       légal, TODO(legal)) ;
    5. event d'audit ``account.deleted`` (actor anonymisé — l'event est conservé,
       PROTECT actor : c'est la trace légale).

    Lève ``PrivacyServiceError`` : ``invalid_confirmation`` (confirmation non
    exacte) ou ``invalid_password`` (mot de passe faux).
    """
    from django.db import transaction

    if confirmation != ACCOUNT_DELETION_CONFIRMATION:
        raise PrivacyServiceError(
            "invalid_confirmation",
            f"La confirmation doit valoir exactement « {ACCOUNT_DELETION_CONFIRMATION} ».",
        )
    if not password or not user.check_password(password):
        raise PrivacyServiceError("invalid_password", "Mot de passe incorrect.")

    now = timezone.now()
    with transaction.atomic():
        _revoke_user_grants(user, now)

        from apps.notifications.models import Notification
        from apps.privacy.models import Consent

        Consent.objects.filter(user=user).delete()
        Notification.objects.filter(user=user).delete()

        # Feature 15 : le suivi pondéral est une donnée sensible sans
        # conservation légale — suppression sèche (le profil sportif est
        # conservé anonymisé à l'étape 4, pas supprimé).
        from apps.bodyweight.models import WeightEntry, WeightPlan

        WeightPlan.objects.filter(athlete__user=user).delete()
        WeightEntry.objects.filter(athlete__user=user).delete()

        # Feature 17 : idem pour les mensurations (valeurs en cascade).
        from apps.bodymeasurements.models import MeasurementEntry

        MeasurementEntry.objects.filter(athlete__user=user).delete()

        user.is_active = False
        user.email_verified_at = None
        user.email = f"deleted-{user.id}@deleted.invalid"
        user.first_name = ""
        user.last_name = ""
        user.locale = "fr"
        user.timezone = "UTC"
        user.set_password(secrets.token_urlsafe(32))
        user.save()  # ``date_joined`` n'est jamais réécrit (auto_now_add)

        from apps.athletes.models import AthleteProfile
        from apps.coaches.models import CoachProfile

        AthleteProfile.objects.filter(user=user).update(
            sex="",
            height_cm=None,
            weight_kg=None,
            dominant_side="",
            sport="",
            notes="",
        )
        for coach in CoachProfile.objects.filter(user=user):
            coach.organization_name = ""
            coach.save(update_fields=["organization_name", "updated_at"])

        # Audit AVANT la sortie de la transaction : toute erreur métier postérieure
        # annule la suppression ENTIÈRE (aucun changement partiel).
        from apps.audit.services import record_event

        record_event(
            user,
            "account.deleted",
            user,
            request=request,
            metadata={"confirmation": "ok"},
        )

    logger.info("privacy.account_deleted", user_id=str(user.id))
    return user


def _revoke_user_grants(user, now):
    """Révoque les grants « visibles » pour ``user`` (pending/active).

    Couvre deux cas : ``user`` est ``granted_by`` (partages accordés par le
    sportif) OU ``user`` a un profil coach et ``grantee_coach`` pointe vers
    son profil. Les grants terminaux (revoked/denied/expired) ne sont pas
    touchés — leur historique est conservé.
    """
    from django.db.models import Q

    from apps.teams.models import AccessGrant

    coach_profile = getattr(user, "coach_profile", None)
    grants_q = Q(granted_by=user)
    if coach_profile is not None:
        grants_q = grants_q | Q(grantee_coach=coach_profile)
    grants = AccessGrant.objects.filter(grants_q, status__in=_REVOCABLE_GRANT_STATUSES)
    for grant in grants.distinct():
        grant.status = AccessGrant.Status.REVOKED
        grant.revoked_at = now
        grant.save(update_fields=["status", "revoked_at", "updated_at"])
