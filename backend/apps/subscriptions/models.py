"""Modèles de la feature 13 (app ``subscriptions``).

``Plan`` est une offre tarifaire : il définit les entitlements machines
stables (``entitlements``) que peut accorder l'abonnement, plus les quotas
maximaux (athlètes, séances par mois, stockage). Les features affichées au
frontend sont des chaînes locales (``features`` : ``{"fr": [...], "en": [...]}``).

``Subscription`` est l'abonnement d'un utilisateur à une offre. L'absence
volontaire de compteur ou de panier local : seule la période et le
``cancel_at_period_end`` sont suivis — la facturation reste côté prestataire
(hors périmètre).
"""

from django.conf import settings
from django.db import models

from core.models import TimestampedModel, UUIDModel


class Plan(TimestampedModel, UUIDModel):
    """Offre tarifaire de la plateforme (seedée, lecture publique)."""

    slug = models.CharField("slug", max_length=32, unique=True)
    name = models.JSONField(
        "nom",
        default=dict,
        help_text='Nom affiché par langue, ex. {"fr": "...", "en": "..."}.',
    )
    tagline = models.JSONField(
        "accroche",
        default=dict,
        blank=True,
        help_text='Accroche par langue, ex. {"fr": "...", "en": "..."}.',
    )
    features = models.JSONField(
        "features affichées",
        default=dict,
        help_text='Chaînes d\'affichage par langue, ex. {"fr": [...], "en": [...]}.',
    )
    entitlements = models.JSONField(
        "entitlements",
        default=list,
        help_text='Clés machines stables, ex. ["basic", "analytics"].',
    )
    price_monthly_cents = models.IntegerField("prix mensuel (centimes)", default=0)
    price_annual_cents = models.IntegerField("prix annuel (centimes)", default=0)
    currency = models.CharField("devise", max_length=3, default="EUR")
    is_active = models.BooleanField("actif", default=True)
    is_recommended = models.BooleanField("recommandé", default=False)
    max_athletes = models.IntegerField(
        "nombre maximal de sportifs",
        null=True,
        blank=True,
        help_text="NULL = illimité.",
    )
    max_sessions_per_month = models.IntegerField(
        "nombre maximal de séances par mois",
        null=True,
        blank=True,
        help_text="NULL = illimité.",
    )
    max_storage_mb = models.IntegerField("stockage maximal (Mo)", default=100)
    sort_order = models.IntegerField("ordre d'affichage", default=0)

    class Meta:
        verbose_name = "offre tarifaire"
        verbose_name_plural = "offres tarificés"
        ordering = ("sort_order", "created_at")

    def __str__(self) -> str:
        return f"{self.name} ({self.slug})"


class Subscription(TimestampedModel, UUIDModel):
    """Abonnement d'un utilisateur à une offre.

    La facturation reste côté prestataire (hors périmètre) : on ne suit que la
    période courante et l'éventuelle annulation à la fin de celle-ci. L'état
    réel (facturation, paiements) n'est donc jamais déduit ici.
    """

    class Status(models.TextChoices):
        TRIALING = "trialing", "Période d'essai"
        ACTIVE = "active", "Actif"
        PAST_DUE = "past_due", "En retard"
        CANCELED = "canceled", "Annulé"
        EXPIRED = "expired", "Expiré"

    class BillingPeriod(models.TextChoices):
        MONTHLY = "monthly", "Mensuel"
        ANNUAL = "annual", "Annuel"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="utilisateur",
        on_delete=models.CASCADE,
        related_name="subscriptions",
    )
    plan = models.ForeignKey(
        Plan,
        verbose_name="offre",
        on_delete=models.PROTECT,
        related_name="subscriptions",
    )
    status = models.CharField(
        "statut",
        max_length=12,
        choices=Status.choices,
        default=Status.TRIALING,
    )
    billing_period = models.CharField(
        "période de facturation",
        max_length=12,
        choices=BillingPeriod.choices,
        blank=True,
        default="",
    )
    current_period_start = models.DateTimeField("début de la période courante", null=True)
    current_period_end = models.DateTimeField("fin de la période courante", null=True)
    cancel_at_period_end = models.BooleanField("annulation à la fin de la période", default=False)
    canceled_at = models.DateTimeField(
        "annulé le",
        null=True,
        help_text="Mis à jour par le prestataire (hors périmètre) — reste NULL ici.",
    )
    provider = models.CharField("prestataire", max_length=64, blank=True, default="")
    provider_subscription_id = models.CharField(
        "identifiant prestataire", max_length=128, blank=True, default=""
    )

    class Meta:
        verbose_name = "abonnement"
        verbose_name_plural = "abonnements"
        ordering = ("-created_at", "-pk")

    def __str__(self) -> str:
        return f"Abonnement {self.user.email} — {self.plan.slug} ({self.status})"
