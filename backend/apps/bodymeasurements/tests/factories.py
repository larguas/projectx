"""Factories de test de la feature 17 (app ``bodymeasurements``).

Usage : ``from apps.bodymeasurements.tests.factories import ...``.

Attention : une séance par jour au maximum (contrainte d'unicité) et une
valeur par point par séance — pour plusieurs séances d'un même sportif,
passer des ``measured_on`` distincts ; pour plusieurs valeurs d'une même
séance, des ``site_code`` distincts.
"""

from decimal import Decimal

import factory
from django.utils import timezone
from factory.django import DjangoModelFactory

from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodymeasurements.models import MeasurementEntry, MeasurementValue


class MeasurementEntryFactory(DjangoModelFactory):
    """Séance de mensurations rattachée à un profil sportif de test."""

    class Meta:
        model = MeasurementEntry

    athlete = factory.SubFactory(AthleteProfileFactory)
    measured_on = factory.LazyFunction(timezone.localdate)
    notes = ""


class MeasurementValueFactory(DjangoModelFactory):
    """Valeur (tour de mètre) d'une séance — point par défaut ``waist``."""

    class Meta:
        model = MeasurementValue

    entry = factory.SubFactory(MeasurementEntryFactory)
    site_code = "waist"
    value_cm = Decimal("82.0")
