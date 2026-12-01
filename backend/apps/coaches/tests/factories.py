"""Factories de test de la feature 03 (app ``coaches``).

Usage : ``from apps.coaches.tests.factories import CoachProfileFactory``.
"""

import factory
from factory.django import DjangoModelFactory

from apps.accounts.tests.factories import UserFactory
from apps.coaches.models import CoachProfile


def coach_subscription_for(user):
    """Abonnement Coach actif pour ``user`` (offre seedée ``coach``).

    Crée la ligne si absente ; renvoie ``True`` si elle existe après coup.
    """
    from datetime import timedelta

    from django.utils import timezone

    from apps.subscriptions.models import Plan, Subscription

    plan = Plan.objects.filter(slug="coach").first()
    if plan is None:
        # Seed absent (base de test incomplète) : on n'invente pas d'offre.
        return False
    Subscription.objects.get_or_create(
        user=user,
        plan=plan,
        defaults={
            "status": Subscription.Status.ACTIVE,
            "billing_period": Subscription.BillingPeriod.MONTHLY,
            "current_period_start": timezone.now() - timedelta(days=30),
            "current_period_end": timezone.now() + timedelta(days=30),
            "cancel_at_period_end": False,
        },
    )
    return True


class CoachProfileFactory(DjangoModelFactory):
    """Profil coach rattaché à un utilisateur de test.

    Pour respecter l'invariant métier (un profil coach n'est utilisable qu'avec
    un abonnement Coach actif), la fabrique crée aussi l'abonnement Coach actif
    du profil — ``user`` est donc toujours abonné après création.
    """

    class Meta:
        model = CoachProfile

    user = factory.SubFactory(UserFactory)
    organization_name = "EMG Coaching"
    bio = ""

    @factory.post_generation
    def coach_subscription(self, create, extracted):
        if not create:
            return
        coach_subscription_for(self.user)
