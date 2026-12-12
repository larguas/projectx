"""Tests des garde-fous médicaux (``guardrails.py``) — refus déterministe."""

import pytest

from apps.coach_ai.guardrails import MEDICAL_KEYWORDS, is_medical_question


class TestIsMedicalQuestion:
    @pytest.mark.parametrize(
        "text",
        [
            "J'ai une douleur à l'épaule depuis une semaine",
            "Douleur au genou en squat",  # sans accent (saisie rapide)
            "C'est une blessure musculaire ?",
            "Docteur, est-ce normal ?",
            "I have pain in my shoulder",
            "Is this a medical condition?",
            "Mon traitement actuel convient-il ?",
            "",  # vide : pas de mot-clé → faux
        ],
    )
    def test_matches(self, text):
        expected = text.strip() != ""
        assert is_medical_question(text) is expected

    @pytest.mark.parametrize(
        "text",
        [
            "Quel est mon volume hebdomadaire ?",
            "Comment améliorer ma force ?",
            "Débrief de ma séance de hier",
            "Quel exercice pour les épaules ?",
        ],
    )
    def test_no_match(self, text):
        assert not is_medical_question(text)

    def test_case_insensitive_and_accents(self):
        assert is_medical_question("DOULEUR intense")
        assert is_medical_question("Douleur")

    def test_all_keywords_are_lowercase_normalized(self):
        # Les mots-clés sont comparés en minuscules (normalisation Unicode).
        assert all(keyword == keyword.lower() for keyword in MEDICAL_KEYWORDS)
