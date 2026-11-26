"""Factories de test de la feature 14 (app ``privacy``).

Usage : ``from apps.privacy.tests.factories import PrivacyExportFactory, ConsentFactory``.
"""

import factory
from django.utils import timezone
from factory.django import DjangoModelFactory

from apps.accounts.tests.factories import UserFactory
from apps.privacy.models import Consent, PrivacyExport


class PrivacyExportFactory(DjangoModelFactory):
    """Job d'export — status PENDING par défaut."""

    class Meta:
        model = PrivacyExport

    user = factory.SubFactory(UserFactory)
    status = PrivacyExport.Status.PENDING
    include_audit = False


class ConsentFactory(DjangoModelFactory):
    """Consentement (document ``terms`` par défaut)."""

    class Meta:
        model = Consent

    user = factory.SubFactory(UserFactory)
    document = Consent.Document.TERMS
    version = "1.0"
    accepted_at = factory.LazyFunction(timezone.now)
