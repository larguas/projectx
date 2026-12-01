"""Couche de services de la feature 13 (app ``subscriptions``).

Un utilisateur possède au plus UN abonnement pertinent : l'abonnement le
plus récent (par ``created_at`` décroissant). Les droits exposés par ``me``
sont calculés à partir de l'ENVELOPPE de cet abonnement :

- ``effective_status`` : statut réel de l'abonnement, à partir du stockage et
  de la période courante (``cancel_at_period_end`` ne prend effet qu'à la fin
  de la période, le provider reste maître de la facturation) ;
- ``effective_plan`` : l'offre effective — le plan de l'abonnement tant qu'il
  est actif, sinon l'offre GRATUITE (``essential``).

Pas de code HTTP ici : toute erreur métier lève ``SubscriptionsServiceError``
(code stable), chaque vue mappe le code en statut HTTP via ``error_response``.

Aucune donnée fictive de prestataire n'est introduite : tant que
``BILLING_CHECKOUT_URL_TEMPLATE`` est vide (état par défaut), ``start_checkout``
lève ``billing_not_configured`` (503) — c'est l'état HONNÊTE de la feature.
"""

from __future__ import annotations

import math
from datetime import datetime
from typing import Any

from django.conf import settings
from django.db.models import Sum
from django.utils import timezone

#: Slug de l'offre gratuite — fallback effectif (aucune valeur métier inventée).
ESSENTIAL_SLUG = "essential"
#: Statuts pour lesquels l'utilisateur garde son accès (essai, actif, retard).
_ACTIVE_EFFECTIVE_STATUSES = ("trialing", "active", "past_due")
#: Statuts terminaux : accès fermé.
_TERMINAL_STATUSES = ("canceled", "expired")


class SubscriptionsServiceError(Exception):
    """Erreur métier des services subscriptions ; ``code`` est le code stable de l'API."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def get_plans():
    """Offres actives, dans l'ordre d'affichage (ne télécharge pas les plans inactifs)."""
    from apps.subscriptions.models import Plan

    return Plan.objects.filter(is_active=True).order_by("sort_order", "created_at")


def get_plan_by_slug(slug: str):
    """Offre par slug, active ou non — ``None`` si inconnue."""
    from apps.subscriptions.models import Plan

    return Plan.objects.filter(slug=slug).first()


def effective_status(subscription, now: datetime | None = None) -> str:
    """Statut réel de l'abonnement à l'instant ``now``.

    Un abonnement dont la période est écoulée n'est plus actif : il devient
    ``canceled`` (annulation demandée à la fin de la période) ou ``expired``
    (sans annulation demandée). Avant la fin de la période, le statut stocké
    est retourné tel quel.
    """
    if now is None:
        now = timezone.now()
    period_end = subscription.current_period_end
    if period_end is not None and now >= period_end:
        return "canceled" if subscription.cancel_at_period_end else "expired"
    return subscription.status


def _essential_plan():
    """Offre gratuite (``essential``) ; ``None`` si le seed est absent (erreur, jamais silencieuse)."""
    from apps.subscriptions.models import Plan

    return Plan.objects.filter(slug=ESSENTIAL_SLUG).first()


def _latest_subscription(user):
    """Abonnement le plus récent de ``user`` (par ``created_at`` décroissant)."""
    from apps.subscriptions.models import Subscription

    return Subscription.objects.select_related("plan").filter(user=user).first()


def effective_plan(user, now: datetime | None = None):
    """Plan effectif de ``user`` à l'instant ``now``.

    Abonnement absent ou terminal → plan gratuit (``essential``). Sinon, le plan
    de l'abonnement à condition que le plan soit encore exploitable — s'il a
    disparu (suppression hors API), le fallback gratuit s'applique.
    """
    if now is None:
        now = timezone.now()
    essential = _essential_plan()
    subscription = _latest_subscription(user)
    if subscription is None:
        return essential
    if effective_status(subscription, now) in _TERMINAL_STATUSES:
        return essential
    try:
        return subscription.plan
    except Exception:
        # Plan supprimé hors API (PROTECT) ou orphelin : repli gratuit honnête.
        return essential


#: Entitlement machines « espace coach » (plan Coach : ``["basic", "analytics", "insights", "coach"]``).
COACH_ENTITLEMENT = "coach"


def has_entitlement(user, entitlement: str, now: datetime | None = None) -> bool:
    """Vrai si ``user`` possède ``entitlement`` via son offre EFFECTIVE.

    Le plan effectif suit ``effective_plan`` (repli ``essential`` si l'abonnement
    est terminal ou absent — l'offre gratuite ne porte pas l'entitlement coach).
    """
    plan = effective_plan(user, now)
    if plan is None:
        return False
    entitlements = plan.entitlements if isinstance(plan.entitlements, list) else []
    return entitlement in entitlements


def ensure_coach_subscription(user, now: datetime | None = None):
    """Abonnement Coach ACTIF pour ``user`` (offre seedée ``coach``) — idempotent.

    Crée l'abonnement s'il n'existe pas, sinon le ramène à un état valide :
    statut ``active``, période courante en cours (la période est rouverte si
    elle est expirée), ``cancel_at_period_end`` remis à ``False``. Sert aux
    seeders de données démo / comptes de test — ne touche jamais un abonnement
    d'une AUTRE offre.

    Raises:
        SubscriptionsServiceError: code ``coach_plan_missing`` si l'offre Coach
        est absente de la base (seed manquant).
    """
    from datetime import timedelta

    from apps.subscriptions.models import Plan, Subscription

    if now is None:
        now = timezone.now()
    plan = Plan.objects.filter(slug="coach").first()
    if plan is None:
        raise SubscriptionsServiceError(
            "coach_plan_missing",
            "Offre 'coach' absente de la base : exécutez d'abord les migrations "
            "(l'offre est seedée par apps.subscriptions.migrations 0002).",
        )
    subscription, _created = Subscription.objects.get_or_create(
        user=user,
        plan=plan,
        defaults={
            "status": Subscription.Status.ACTIVE,
            "billing_period": Subscription.BillingPeriod.MONTHLY,
            "current_period_start": now - timedelta(days=30),
            "current_period_end": now + timedelta(days=30),
            "cancel_at_period_end": False,
        },
    )
    subscription.status = Subscription.Status.ACTIVE
    if not subscription.billing_period:
        subscription.billing_period = Subscription.BillingPeriod.MONTHLY
    subscription.cancel_at_period_end = False
    if subscription.current_period_end is None or subscription.current_period_end <= now:
        subscription.current_period_start = now - timedelta(days=30)
        subscription.current_period_end = now + timedelta(days=30)
    subscription.save()
    return subscription


def get_me_payload(user, now: datetime | None = None) -> dict[str, Any]:
    """Payload ``GET /api/v1/subscriptions/me/`` : abonnement, plan, droits, quotas.

    Le plan de l'ENVELOPPE (``plan`` + ``entitlements`` + ``quotas``) est
    toujours celui EFFECTIF (repli gratuit si le statut est terminal) ; le
    sous-objet ``subscription`` expose le statut STOCKÉ et son plan d'origine.

    Choix de mesure — ``sessions_this_month`` : SÉANCES des sportifs visibles
    par l'utilisateur (propriétaire + grants ``sessions:read`` actifs) créées
    depuis le premier jour du mois courant ; les séances des sportifs invisibles
    ne sont JAMAIS comptées. ``storage_mb`` : taille totale (octets) des
    ``RawFile`` des séances de ces mêmes sportifs visibles, convertie en Mo
    (arrondi supérieur) ; ``used_bytes`` reporte la valeur brute.
    """
    from apps.measurements.models import RawFile
    from apps.sessions.models import Session
    from core.access import visible_athletes

    if now is None:
        now = timezone.now()
    subscription = _latest_subscription(user)
    plan = effective_plan(user, now)
    status = effective_status(subscription, now) if subscription is not None else None

    athletes = visible_athletes(user, "sessions:read")
    athletes_used = athletes.count()
    local_now = timezone.localtime(now)
    month_start = local_now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    sessions_used = Session.objects.filter(
        athlete__in=athletes, created_at__gte=month_start
    ).count()
    total_bytes = (
        RawFile.objects.filter(session__athlete__in=athletes).aggregate(total=Sum("size_bytes"))[
            "total"
        ]
        or 0
    )
    used_mb = math.ceil(total_bytes / 1048576) if total_bytes else 0

    if subscription is not None:
        subscription_payload = {
            "id": subscription.id,
            "status": subscription.status,
            "effective_status": status,
            "billing_period": subscription.billing_period,
            "current_period_start": subscription.current_period_start,
            "current_period_end": subscription.current_period_end,
            "cancel_at_period_end": subscription.cancel_at_period_end,
            "canceled_at": subscription.canceled_at,
            "provider": subscription.provider,
            "plan": {"slug": subscription.plan.slug, "name": subscription.plan.name},
        }
    else:
        subscription_payload = None

    if plan is None:
        # Le seed (migration ``0002_seed_plans``) a fait défaut : état d'invariants
        # cassé — on refuse de publier un plan fantôme plutôt que de le deviner.
        raise RuntimeError("Offre de référence « essential » absente (seed 0002_seed_plans).")
    entitlements = list(plan.entitlements) if isinstance(plan.entitlements, list) else []
    features = dict(plan.features) if isinstance(plan.features, dict) else {}
    plan_payload = {
        "slug": plan.slug,
        "name": plan.name,
        "price_monthly_cents": plan.price_monthly_cents,
        "price_annual_cents": plan.price_annual_cents,
        "currency": plan.currency,
        "is_recommended": plan.is_recommended,
        "entitlements": entitlements,
        "features": features,
        "max_athletes": plan.max_athletes,
        "max_sessions_per_month": plan.max_sessions_per_month,
        "max_storage_mb": plan.max_storage_mb,
    }

    is_subscribed = subscription is not None and status in _ACTIVE_EFFECTIVE_STATUSES
    needs_upgrade = status in ("past_due", "canceled", "expired") or subscription is None

    return {
        "subscription": subscription_payload,
        "plan": plan_payload,
        "entitlements": list(plan_payload["entitlements"]),
        "is_subscribed": is_subscribed,
        "needs_upgrade": needs_upgrade,
        "quotas": {
            "athletes": {"used": athletes_used, "limit": plan_payload["max_athletes"]},
            "sessions_this_month": {
                "used": sessions_used,
                "limit": plan_payload["max_sessions_per_month"],
            },
            "storage_mb": {
                "used": used_mb,
                "used_bytes": total_bytes,
                "limit": plan_payload["max_storage_mb"],
            },
        },
    }


def start_checkout(user, plan_slug: str, billing_period: str) -> dict[str, Any]:
    """Démarre la création d'un abonnement via le prestataire (à brancher).

    Raises:
        SubscriptionsServiceError: ``unknown_plan`` (400), ``plan_inactive`` (409),
            ``invalid_period`` (400), ``billing_not_configured`` (503).
    """
    plan = get_plan_by_slug(plan_slug)
    if plan is None:
        raise SubscriptionsServiceError("unknown_plan", f"Offre inconnue : « {plan_slug} ».")
    if not plan.is_active:
        raise SubscriptionsServiceError(
            "plan_inactive", f"L'offre « {plan.name} » n'est plus disponible."
        )
    if billing_period not in ("monthly", "annual"):
        raise SubscriptionsServiceError(
            "invalid_period", "Période de facturation invalide : « monthly » ou « annual »."
        )

    template = settings.BILLING_CHECKOUT_URL_TEMPLATE
    if not template:
        raise SubscriptionsServiceError(
            "billing_not_configured",
            "Paiement non configuré : le prestataire n'est pas encore branché.",
        )
    try:
        checkout_url = template.format(plan=plan.slug, period=billing_period)
    except Exception:
        # Tolérance : templates non « format_at » (placeholders simples).
        checkout_url = template.replace("{plan}", plan.slug).replace("{period}", billing_period)
    provider = settings.BILLING_PROVIDER_NAME or "provider"
    return {"checkout_url": checkout_url, "provider": provider}


def cancel_subscription(user, now: datetime | None = None) -> dict[str, Any]:
    """Demande l'annulation en fin de période (idempotente).

    Raises:
        SubscriptionsServiceError: ``no_active_subscription`` (409).
    """
    subscription = _latest_subscription(user)
    if subscription is None:
        raise SubscriptionsServiceError(
            "no_active_subscription", "Vous n'avez aucun abonnement actif à annuler."
        )
    if effective_status(subscription, now) in _TERMINAL_STATUSES:
        raise SubscriptionsServiceError(
            "no_active_subscription", "Votre abonnement est déjà terminé."
        )
    if subscription.cancel_at_period_end:
        return get_me_payload(user, now)
    subscription.cancel_at_period_end = True
    # Le provider (hors périmètre) mettra à jour ``canceled_at`` — on le laisse NULL.
    subscription.canceled_at = None
    subscription.save(update_fields=("cancel_at_period_end", "canceled_at", "updated_at"))
    return get_me_payload(user, now)


def resume_subscription(user, now: datetime | None = None) -> dict[str, Any]:
    """Annule l'annulation en cours (idempotente).

    Raises:
        SubscriptionsServiceError: ``no_active_subscription`` (409),
            ``subscription_not_resumable`` (409).
    """
    subscription = _latest_subscription(user)
    if subscription is None:
        raise SubscriptionsServiceError(
            "no_active_subscription", "Vous n'avez aucun abonnement à réactiver."
        )
    if effective_status(subscription, now) in _TERMINAL_STATUSES:
        raise SubscriptionsServiceError(
            "subscription_not_resumable", "Cet abonnement est terminé et ne peut pas être réactivé."
        )
    if not subscription.cancel_at_period_end:
        return get_me_payload(user, now)
    subscription.cancel_at_period_end = False
    subscription.save(update_fields=("cancel_at_period_end", "updated_at"))
    return get_me_payload(user, now)
