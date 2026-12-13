"""Tests du payload allowlist borné (``context.py``) — ce que le LLM reçoit.

La règle produit : aucune donnée hors allowlist (pas d'e-mail, pas de date de
naissance), ``bodyweight`` strictement propriétaire, catalogue complet de la
bibliothèque (index compact SANS UUID + tranche sélectionnée à UUID réels),
historique conversation borné.
"""

import json
import re

import pytest

from apps.accounts.tests.factories import UserFactory
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.coach_ai.config import get_config
from apps.coach_ai.context import build_exercise_catalog, build_payload, disclosure
from apps.coach_ai.errors import CoachAiError
from apps.coach_ai.models import AiConversation, AiMessage
from apps.exercises.models import Exercise
from apps.exercises.tests.factories import ExerciseFactory, ExerciseMuscleFactory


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


class TestMeasurementsOwnerOnly:
    """Mensurations (feature 17) : strictement propriétaire, comme le poids."""

    def test_owner_with_data_sees_measurements(self):
        from decimal import Decimal

        from apps.bodymeasurements.tests.factories import (
            MeasurementEntryFactory,
            MeasurementValueFactory,
        )

        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        entry = MeasurementEntryFactory(athlete=athlete)
        MeasurementValueFactory(entry=entry, site_code="waist", value_cm=Decimal("82.0"))
        MeasurementValueFactory(
            entry=entry, site_code="biceps", side="right", value_cm=Decimal("35.0")
        )

        payload, categories = _payload(user, athlete)
        assert "measurements" in payload
        assert "measurements" in categories
        session = payload["measurements"]["sessions"][0]
        # Tronc : clé simple ; point bilatéral : clé ``code:côté``.
        assert session["values"] == {"waist": 82.0, "biceps:right": 35.0}

    def test_owner_without_data_omits_measurements(self):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        payload, categories = _payload(user, athlete)
        # Aucune séance : la section n'est pas déclarée (payload compact).
        assert "measurements" not in payload
        assert "measurements" not in categories

    def test_coach_never_sees_measurements(self):
        from decimal import Decimal

        from apps.bodymeasurements.tests.factories import (
            MeasurementEntryFactory,
            MeasurementValueFactory,
        )

        owner = UserFactory()
        athlete = AthleteProfileFactory(user=owner)
        entry = MeasurementEntryFactory(athlete=athlete)
        MeasurementValueFactory(entry=entry, site_code="waist", value_cm=Decimal("82.0"))

        coach = UserFactory()
        payload, categories = _payload(coach, athlete)
        assert "measurements" not in payload
        assert "measurements" not in categories


class TestExerciseCatalog:
    """Catalogue de la bibliothèque ENTIÈRE : index compact + tranche choisie."""

    def test_index_section_is_full_library_without_uuids(self):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        payload, _categories = _payload(user, athlete)
        section = payload["exercises"]
        assert section["columns"] == "index|name|movement_type|muscle_codes"
        lines = section["catalog"].split("\n")
        assert section["count"] == len(lines)
        assert section["count"] > 0
        # Jamais d'UUID dans l'index (résolution index → UUID côté serveur).
        assert not re.search(r"[0-9a-f]{8}-[0-9a-f]{4}-", section["catalog"])
        # Chaque ligne porte exactement 4 champs.
        assert all(len(line.split("|")) == 4 for line in lines)

    def test_catalog_is_deterministic_and_matches_orm_order(self):
        first = build_exercise_catalog()
        second = build_exercise_catalog()
        assert first.text == second.text
        assert first.pks == second.pks
        expected = [
            str(exercise.pk)
            for exercise in Exercise.objects.filter(is_archived=False).order_by("name", "pk")
        ]
        assert list(first.pks) == expected

    def test_catalog_excludes_archived(self):
        archived = ExerciseFactory(name="Aaa archivé", is_archived=True)
        catalog = build_exercise_catalog()
        assert str(archived.pk) not in catalog.pks

    def test_catalog_index_aligns_with_pk_order(self):
        catalog = build_exercise_catalog()
        lines = catalog.text.split("\n")
        assert len(lines) == len(catalog.pks)
        for position, line in enumerate(lines):
            assert line.split("|", 1)[0] == str(position)

    def test_catalog_lines_carry_primary_muscle_codes(self):
        exercise = ExerciseFactory(name="Catalogue muscle test")
        link = ExerciseMuscleFactory(exercise=exercise)
        catalog = build_exercise_catalog()
        index = catalog.pks.index(str(exercise.pk))
        fields = catalog.text.split("\n")[index].split("|")
        assert fields[1] == "Catalogue muscle test"
        assert link.muscle.code in fields[3].split(",")

    def test_selected_slice_has_uuids_and_full_metadata(self):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        exercise = ExerciseFactory(name="Exercice sélectionné", equipment="barbell")
        link = ExerciseMuscleFactory(exercise=exercise)
        payload, _categories = _payload(user, athlete, selected_pks=[str(exercise.pk)])
        section = payload["exercises"]
        # Tranche sélectionnée : détail complet, PAS d'index.
        assert "catalog" not in section
        assert section["count"] == 1
        assert section["truncated"] is False
        item = section["items"][0]
        assert item["id"] == str(exercise.pk)
        assert item["name"] == "Exercice sélectionné"
        assert item["equipment"] == "barbell"
        assert link.muscle.code in item["muscles"]

    def test_selected_slice_preserves_order_and_drops_archived(self):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        first = ExerciseFactory(name="Zfirst")
        second = ExerciseFactory(name="Asecond")
        archived = ExerciseFactory(name="Marchivé", is_archived=True)
        payload, _categories = _payload(
            user, athlete, selected_pks=[str(first.pk), str(archived.pk), str(second.pk)]
        )
        items = payload["exercises"]["items"]
        # Ordre de sélection préservé ; archivés écartés (défensif).
        assert [item["id"] for item in items] == [str(first.pk), str(second.pk)]
        assert payload["exercises"]["count"] == 2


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
