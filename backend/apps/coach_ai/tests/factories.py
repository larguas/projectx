"""Factories de test de la feature 16 (app ``coach_ai``).

Usage : ``from apps.coach_ai.tests.factories import AiConversationFactory``.
"""

from datetime import timedelta

import factory
from django.utils import timezone
from factory.django import DjangoModelFactory

from apps.athletes.tests.factories import AthleteProfileFactory
from apps.coach_ai.models import AiConversation, AiJob, AiProposal


def _fingerprint_for(proposal) -> str:
    """Empreinte réelle des cibles (sinon ``_refresh_stale`` périmme tout)."""
    from apps.coach_ai.services import _plan_fingerprint, _review_fingerprint

    if proposal.kind == AiProposal.Kind.PLAN:
        return _plan_fingerprint(proposal.payload)
    return _review_fingerprint(proposal.payload)


class AiConversationFactory(DjangoModelFactory):
    """Conversation rattachée à un sportif de test."""

    class Meta:
        model = AiConversation

    user = factory.LazyAttribute(lambda o: o.athlete.user)
    athlete = factory.SubFactory(AthleteProfileFactory)
    title = "Conversation de test"


class AiJobFactory(DjangoModelFactory):
    """Travail Coach IA (défaut : ``ask`` en file)."""

    class Meta:
        model = AiJob

    user = factory.LazyAttribute(lambda o: o.conversation.user)
    athlete = factory.LazyAttribute(lambda o: o.conversation.athlete)
    conversation = factory.SubFactory(AiConversationFactory)
    kind = AiJob.Kind.ASK
    state = AiJob.State.QUEUED
    input = factory.LazyFunction(dict)


class AiProposalFactory(DjangoModelFactory):
    """Proposition en attente (payload minimal — les tests le surchargent)."""

    class Meta:
        model = AiProposal

    user = factory.LazyAttribute(lambda o: o.job.user)
    athlete = factory.LazyAttribute(lambda o: o.job.athlete)
    job = factory.SubFactory(AiJobFactory, kind=AiJob.Kind.PLAN)
    kind = AiProposal.Kind.PLAN
    payload = factory.LazyFunction(
        lambda: {
            "coach_contract": 1,
            "name": "Plan de test",
            "summary": "Résumé de test.",
            "routines": [],
        }
    )
    fingerprint = factory.LazyAttribute(_fingerprint_for)
    expires_at = factory.LazyFunction(lambda: timezone.now() + timedelta(days=14))
