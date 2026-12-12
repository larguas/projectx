"""Factories de test de la feature 15 (app ``bodyweight``).

Usage : ``from apps.bodyweight.tests.factories import WeightEntryFactory``.

Attention : une pesée par jour au maximum (contrainte d'unicité) — pour
plusieurs pesées d'un même sportif, passer des ``measured_on`` distincts.
"""

from decimal import Decimal

import factory
from django.utils import timezone
from factory.django import DjangoModelFactory

from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodyweight.models import WeightEntry, WeightPlan


class WeightEntryFactory(DjangoModelFactory):
    """Pesée rattachée à un profil sportif de test."""

    class Meta:
        model = WeightEntry

    athlete = factory.SubFactory(AthleteProfileFactory)
    measured_on = factory.LazyFunction(timezone.localdate)
    weight_kg = Decimal("78.40")
    notes = ""


class WeightPlanFactory(DjangoModelFactory):
    """Plan de suivi pondéral (défauts : hebdomadaire, sans objectif, rappels activés)."""

    class Meta:
        model = WeightPlan

    athlete = factory.SubFactory(AthleteProfileFactory)
    target_weight_kg = None
    frequency = WeightPlan.Frequency.WEEKLY
    custom_interval_days = None
    reminders_enabled = True
