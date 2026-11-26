"""Factories de test de la feature 13 (app ``subscriptions``).

Usage : ``from apps.subscriptions.tests.factories import PlanFactory, SubscriptionFactory``.
"""

from datetime import timedelta

import factory
from django.utils import timezone
from factory.django import DjangoModelFactory

from apps.accounts.tests.factories import UserFactory
from apps.subscriptions.models import Plan, Subscription


class PlanFactory(DjangoModelFactory):
    """Offre fictive (slug et nom uniques, quotas illimités par défaut)."""

    class Meta:
        model = Plan

    slug = factory.Sequence(lambda n: f"plan-{n}")
    name = factory.Sequence(lambda n: {"fr": f"Offre {n}", "en": f"Plan {n}"})
    features = {"fr": [], "en": []}
    entitlements = ["basic"]
    price_monthly_cents = 0
    price_annual_cents = 0
    is_active = True
    sort_order = factory.Sequence(lambda n: n)
    max_storage_mb = 100


class SubscriptionFactory(DjangoModelFactory):
    """Abonnement d'un utilisateur (période courante en cours par défaut)."""

    class Meta:
        model = Subscription

    user = factory.SubFactory(UserFactory)
    plan = factory.SubFactory(PlanFactory)
    status = Subscription.Status.ACTIVE
    billing_period = Subscription.BillingPeriod.MONTHLY
    current_period_start = factory.LazyFunction(lambda: timezone.now() - timedelta(days=30))
    current_period_end = factory.LazyFunction(lambda: timezone.now() + timedelta(days=30))
    cancel_at_period_end = False
