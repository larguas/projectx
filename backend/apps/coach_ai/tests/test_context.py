"""Tests du payload allowlist borné (``context.py``) — ce que le LLM reçoit.

La règle produit : aucune donnée hors allowlist (pas d'e-mail, pas de date de
naissance), ``bodyweight`` strictement propriétaire, tranche de bibliothèque
bornée, historique conversation borné.
"""

import json

import pytest

from apps.accounts.tests.factories import UserFactory
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.coach_ai.config import get_config
from apps.coach_ai.context import build_payload, disclosure
from apps.coach_ai.errors import CoachAiError
from apps.coach_ai.models import AiConversation, AiMessage


def _payload(user, athlete, **kwargs):
    config = get_config()
    defaults = dict(user=user, athlete=athlete, config=config, kind="ask", lang="fr")
    defaults.update(kwargs)
    return build_payload(**defaults)


class TestAllowlist:
    def test_no_email_no_dob(self):
        user = UserFactory(email="secret@example.com", first_name="Marie", last_name="Dupont")
        athlete = AthleteProfileFactory(user=user, date_of_birth="1988-03-14")
        payload, _categories = _payload(user, athlete, question="question")
        blob = json.dumps(payload, ensure_ascii=False).lower()
        assert "secret@example.com" not in blob
        assert "1988-03-14" not in blob
        # Le nom AFFICHE est autorisé (display_name), pas les champs bruts.
        assert payload["profile"]["display_name"] == "Marie Dupont"
        assert "first_name" not in payload["profile"]
        assert "last_name" not in payload["profile"]

    def test_categories_are_ids_only(self):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        payload, categories = _payload(user, athlete)
        assert "meta" in categories and "profile" in categories and "exercises" in categories
        # Aucune donnée sensible hors allowlist : les catégories sont des ids.
        assert all(isinstance(category, str) for category in categories)


class TestBodyweightOwnerOnly:
    def test_owner_sees_bodyweight(self):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        payload, categories = _payload(user, athlete)
        assert "bodyweight" in payload
        assert "bodyweight" in categories

    def test_coach_never_sees_bodyweight(self):
        owner = UserFactory()
        athlete = AthleteProfileFactory(user=owner)
        coach = UserFactory()
        payload, categories = _payload(coach, athlete)
        assert "bodyweight" not in payload
        assert "bodyweight" not in categories


class TestExerciseSlice:
    def test_slice_bounded(self):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        payload, _categories = _payload(user, athlete)
        items = payload["exercises"]["items"]
        assert 0 < len(items) <= 250
        # Chaque item porte un id + un nom (format du sérialiseur bibliothèque).
        assert all("id" in item and "name" in item for item in items)

    def test_slice_deterministic(self):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        first, _ = _payload(user, athlete)
        second, _ = _payload(user, athlete)
        assert first["exercises"]["items"] == second["exercises"]["items"]


class TestConversationHistory:
    def test_history_bounded_and_truncated(self):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        conversation = AiConversation.objects.create(user=user, athlete=athlete)
        long_text = "x" * 5000
        for index in range(5):
            AiMessage.objects.create(
                conversation=conversation,
                role=AiMessage.Role.USER if index % 2 == 0 else AiMessage.Role.ASSISTANT,
                kind="ask",
                content=long_text,
            )
        from apps.coach_ai.config import CoachAiConfig

        config = CoachAiConfig(
            enabled=True,
            base_url="",
            api_key="",
            model="",
            temperature=0.0,
            max_output_tokens=1024,
            timeout_seconds=5,
            job_timeout_seconds=10,
            max_message_chars=2000,
            daily_cap_per_user=30,
            daily_cap_instance=0,
            history_messages=3,
            fixture=True,
        )
        messages = conversation.messages.order_by("created_at")
        payload, categories = _payload(user, athlete, config=config, messages=messages)
        history = payload["conversation"]
        assert len(history) == 3  # borné par history_messages
        assert all(len(entry["content"]) <= 500 for entry in history)  # contenu tronqué
        assert "conversation" in categories


class TestPayloadLimit:
    def test_oversized_payload_raises(self, monkeypatch):
        import apps.coach_ai.context as context_module

        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        monkeypatch.setattr(context_module, "MAX_PAYLOAD_CHARS", 10)
        with pytest.raises(CoachAiError) as excinfo:
            _payload(user, athlete, question="question")
        assert excinfo.value.code == "payload_too_large"


class TestDisclosure:
    def test_provider_never_exposes_key(self):
        from apps.coach_ai.config import CoachAiConfig

        config = CoachAiConfig(
            enabled=True,
            base_url="http://llm.local:8888/v1",
            api_key="sk-top-secret",
            model="m",
            temperature=0.0,
            max_output_tokens=1024,
            timeout_seconds=5,
            job_timeout_seconds=10,
            max_message_chars=2000,
            daily_cap_per_user=30,
            daily_cap_instance=0,
            history_messages=20,
            fixture=False,
        )
        data = disclosure(config)
        blob = json.dumps(data)
        assert "sk-top-secret" not in blob  # la clé n'apparaît JAMAIS
        assert data["provider"]["host"] == "llm.local:8888"
        assert data["version"]
