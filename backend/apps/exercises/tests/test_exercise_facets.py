"""Tests : facettes de la bibliothèque + filtres de taxonomie (picker d'exercices).

``GET /api/v1/exercises/facets/`` (authentifié, SANS pagination) renvoie les
valeurs distinctes non vides triées alphabétiquement de ``body_part`` /
``equipment`` / ``category`` — les options des filtres du picker (façon
Library d'openGym). La taxonomie étant partagée et non sensible, les facettes
sont calculées sur TOUS les exercices (pas de filtrage par visibilité).

Les filtres ``body_part`` / ``equipment`` / ``category`` de la liste sont des
correspondances EXACTES (valeurs du catalogue importé) et se combinent avec la
recherche texte existante (``?search=``).
"""

import pytest

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.exercises.tests.factories import ExerciseFactory


def _results(response) -> set:
    """Ids des exercices d'une réponse paginée de ``GET /api/v1/exercises/``."""
    assert response.status_code == 200, response.data
    return {item["id"] for item in response.json()["results"]}


class TestExerciseFacets:
    def test_anonymous_refused(self, client):
        assert client.get("/api/v1/exercises/facets/").status_code == 401

    def test_shape_and_content(self, client):
        """Shape du contrat : trois listes de libellés, triées alphabétiquement."""
        user = UserFactory()
        ExerciseFactory(
            created_by=user, body_part="chest", equipment="barbell", category="strength"
        )
        ExerciseFactory(
            created_by=user, body_part="back", equipment="body weight", category="calisthenics"
        )
        response = client.get("/api/v1/exercises/facets/", **auth_headers(user))
        assert response.status_code == 200
        # Feature 07 : ``server_time`` est injecté dans toute réponse JSON dict
        # (convention plateforme — même traitement que les autres suites de tests).
        payload = {k: v for k, v in response.json().items() if k != "server_time"}
        assert set(payload) == {"body_parts", "equipment", "categories"}
        assert payload["body_parts"] == ["back", "chest"]
        assert payload["equipment"] == ["barbell", "body weight"]
        assert payload["categories"] == ["calisthenics", "strength"]

    def test_blank_values_excluded(self, client):
        """Les libellés vides (exercices non importés) n'apparaissent jamais."""
        user = UserFactory()
        ExerciseFactory(created_by=user)  # taxonomie vide (défaut du modèle)
        ExerciseFactory(created_by=user, body_part="chest")
        payload = client.get("/api/v1/exercises/facets/", **auth_headers(user)).json()
        assert "" not in payload["body_parts"]
        assert payload["body_parts"] == ["chest"]
        assert payload["equipment"] == []
        assert payload["categories"] == []

    def test_values_are_distinct_and_sorted(self, client):
        """Un libellé présent sur plusieurs exercices n'apparaît qu'une fois."""
        user = UserFactory()
        for body_part in ("zebra", "alpha", "zebra", "mid"):
            ExerciseFactory(created_by=user, body_part=body_part)
        payload = client.get("/api/v1/exercises/facets/", **auth_headers(user)).json()
        assert payload["body_parts"] == ["alpha", "mid", "zebra"]

    def test_computed_on_all_exercises(self, client):
        """Taxonomie partagée : y compris les exercices personnels d'un tiers."""
        user = UserFactory()
        ExerciseFactory(created_by=UserFactory(), body_part="chest")  # invisible pour ``user``
        payload = client.get("/api/v1/exercises/facets/", **auth_headers(user)).json()
        assert payload["body_parts"] == ["chest"]

    def test_not_paginated(self, client):
        """Réponse brute (pas d'enveloppe ``results``/``count``)."""
        user = UserFactory()
        payload = client.get("/api/v1/exercises/facets/", **auth_headers(user)).json()
        assert isinstance(payload, dict)
        assert "results" not in payload


class TestTaxonomyFilters:
    def test_filter_by_body_part(self, client):
        user = UserFactory()
        chest = ExerciseFactory(created_by=user, body_part="chest")
        ExerciseFactory(created_by=user, body_part="back")
        response = client.get("/api/v1/exercises/", {"body_part": "chest"}, **auth_headers(user))
        assert _results(response) == {str(chest.pk)}

    def test_filter_is_exact_not_substring(self, client):
        """Correspondance EXACTE : « che » ne matche pas « chest » (le picker fournit les valeurs)."""
        user = UserFactory()
        ExerciseFactory(created_by=user, body_part="chest")
        response = client.get("/api/v1/exercises/", {"body_part": "che"}, **auth_headers(user))
        assert _results(response) == set()

    @pytest.mark.parametrize(
        ("filter_name", "value", "other"),
        [
            ("body_part", "chest", "back"),
            ("equipment", "dumbbell", "barbell"),
            ("category", "strength", "calisthenics"),
        ],
    )
    def test_each_filter_matches_only_its_value(self, client, filter_name, value, other):
        """Chaque filtre ne renvoie que les exercices portant EXACTEMENT la valeur."""
        user = UserFactory()
        match = ExerciseFactory(created_by=user, **{filter_name: value})
        ExerciseFactory(created_by=user, **{filter_name: other})
        response = client.get("/api/v1/exercises/", {filter_name: value}, **auth_headers(user))
        assert _results(response) == {str(match.pk)}

    def test_combined_filters_are_intersective(self, client):
        user = UserFactory()
        barbell_chest = ExerciseFactory(created_by=user, body_part="chest", equipment="barbell")
        ExerciseFactory(created_by=user, body_part="chest", equipment="band")
        response = client.get(
            "/api/v1/exercises/",
            {"body_part": "chest", "equipment": "barbell"},
            **auth_headers(user),
        )
        assert _results(response) == {str(barbell_chest.pk)}

    def test_filters_combine_with_search(self, client):
        """Recherche texte + facettes : le picker combine ``?search=`` et les filtres exacts."""
        user = UserFactory()
        push_chest = ExerciseFactory(created_by=user, name="Push-Up Chest", body_part="chest")
        ExerciseFactory(created_by=user, name="Push-Up Back", body_part="back")
        response = client.get(
            "/api/v1/exercises/",
            {"search": "push-up", "body_part": "chest"},
            **auth_headers(user),
        )
        assert _results(response) == {str(push_chest.pk)}
