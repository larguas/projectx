"""Sérialiseurs de la feature 13 (app ``subscriptions``).

Deux usages :

- ``PlanReadSerializer`` sérialise les offres tarifaires (lecture publique) ;
- ``CheckoutSerializer`` valident la demande de départ d'un abonnement
  (entrée) ;
- les sérialiseurs ``SubscriptionMe*`` décrivent le contrat de ``me`` — ils
  servent uniquement à l'OpenAPI (la sérialisation réelle vit dans
  ``services.get_me_payload``, jamais ici).
"""

from rest_framework import serializers

from apps.subscriptions.models import Plan


class PlanReadSerializer(serializers.ModelSerializer):
    """Offre tarifaire (liste publique des plans)."""

    class Meta:
        model = Plan
        fields = (
            "id",
            "slug",
            "name",
            "tagline",
            "features",
            "entitlements",
            "price_monthly_cents",
            "price_annual_cents",
            "currency",
            "is_recommended",
            "is_active",
            "max_athletes",
            "max_sessions_per_month",
            "max_storage_mb",
            "sort_order",
        )
        read_only_fields = fields


class CheckoutSerializer(serializers.Serializer):
    """Demande de départ d'un abonnement (``POST /api/v1/subscriptions/checkout/``)."""

    plan = serializers.CharField(max_length=32)
    billing_period = serializers.ChoiceField(choices=["monthly", "annual"])


class CheckoutResponseSerializer(serializers.Serializer):
    """Réponse de ``POST /api/v1/subscriptions/checkout/`` (prestataire branché)."""

    checkout_url = serializers.CharField(
        help_text="URL (absolue ou relative) de la page de paiement du prestataire."
    )
    provider = serializers.CharField()


class SubscriptionPlanSummarySerializer(serializers.Serializer):
    """Sous-objet ``plan`` compact dans ``subscription`` : slug + nom."""

    slug = serializers.CharField()
    name = serializers.JSONField(
        help_text='Nom affiché par langue, ex. {"fr": "...", "en": "..."}.'
    )


class SubscriptionReadSerializer(serializers.Serializer):
    """Sous-objet ``subscription`` de ``me`` (contrat OpenAPI)."""

    id = serializers.UUIDField()
    status = serializers.CharField()
    effective_status = serializers.CharField()
    billing_period = serializers.CharField()
    current_period_start = serializers.DateTimeField(allow_null=True)
    current_period_end = serializers.DateTimeField(allow_null=True)
    cancel_at_period_end = serializers.BooleanField()
    canceled_at = serializers.DateTimeField(allow_null=True)
    provider = serializers.CharField()
    plan = SubscriptionPlanSummarySerializer()


class SubscriptionEffectivePlanSerializer(serializers.Serializer):
    """Sous-objet ``plan`` du payload ``me`` : plan effectif + droits."""

    slug = serializers.CharField()
    name = serializers.JSONField(
        help_text='Nom affiché par langue, ex. {"fr": "...", "en": "..."}.'
    )
    price_monthly_cents = serializers.IntegerField()
    price_annual_cents = serializers.IntegerField()
    currency = serializers.CharField()
    is_recommended = serializers.BooleanField()
    entitlements = serializers.ListField(child=serializers.CharField())
    features = serializers.JSONField()
    max_athletes = serializers.IntegerField(allow_null=True)
    max_sessions_per_month = serializers.IntegerField(allow_null=True)
    max_storage_mb = serializers.IntegerField()


class QuotaEntrySerializer(serializers.Serializer):
    """Entrée de quota générique : utilisé / limite (NULL = illimité)."""

    used = serializers.IntegerField()
    limit = serializers.IntegerField(allow_null=True)


class QuotaStorageSerializer(serializers.Serializer):
    """Entrée de quota stockage : utilisé (Mo), octets bruts, limite (Mo)."""

    used = serializers.IntegerField()
    used_bytes = serializers.IntegerField()
    limit = serializers.IntegerField()


class QuotaSerializer(serializers.Serializer):
    """Sous-objet ``quotas`` du payload ``me``."""

    athletes = QuotaEntrySerializer()
    sessions_this_month = QuotaEntrySerializer()
    storage_mb = QuotaStorageSerializer()


class SubscriptionMeSerializer(serializers.Serializer):
    """Contrat de réponse de ``GET /api/v1/subscriptions/me/``."""

    subscription = SubscriptionReadSerializer(required=False, allow_null=True)
    plan = SubscriptionEffectivePlanSerializer()
    entitlements = serializers.ListField(child=serializers.CharField())
    is_subscribed = serializers.BooleanField()
    needs_upgrade = serializers.BooleanField()
    quotas = QuotaSerializer()
