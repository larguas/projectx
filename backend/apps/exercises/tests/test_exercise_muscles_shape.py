"""Tests de régression : forme de sortie des muscles d'un exercice.

Le champ ``muscles`` de ``ExerciseSerializer`` doit renvoyer les lignes de la
table intermédiaire (composant OpenAPI ``ExerciseMuscle``) et non le M2M brut
: sérialiser un objet ``Muscle`` brut ferait sauter les attributs manquants et
ne laisserait que ``{id}``, crashant le frontend sur ``entry.muscle.name``.

Vérifié sur les deux endpoints :
- détail (``GET /api/v1/exercises/{id}/``) : chaque entrée est exactement
  ``{id, muscle, role}`` où ``muscle`` est un objet complet (au moins ``id``,
  ``name``, ``code``, ``muscle_group``) et ``role`` l'un des rôles stockés
  dans ``ExerciseMuscle`` ;
- liste (``GET /api/v1/exercises/``) : idem sur au moins un exercice avec
  muscles, et un exercice sans lien renvoie une liste vide.
"""

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.exercises.models import ExerciseMuscle
from apps.exercises.tests.factories import (
    ExerciseFactory,
    ExerciseMuscleFactory,
    MuscleFactory,
)

_VALID_ROLES = {value for value, _label in ExerciseMuscle.Role.choices}


def _assert_muscle_entry_shape(entry):
    """Une entrée de ``muscles`` est exactement ``{id, muscle, role}`` (schéma OpenAPI)."""
    assert set(entry) == {"id", "muscle", "role"}, f"forme inattendue : {entry}"
    muscle = entry["muscle"]
    assert isinstance(muscle, dict), f"muscle doit être un objet : {entry}"
    for key in ("id", "name", "code", "muscle_group"):
        assert key in muscle, f"clé manquante dans muscle : {key} ({entry})"
    group = muscle["muscle_group"]
    assert set(group) >= {"id", "code", "name"}, f"muscle_group incomplet : {group}"
    assert entry["role"] in _VALID_ROLES, f"rôle invalide : {entry['role']}"


class TestDetailMusclesShape:
    def test_entries_match_openapi_shape(self, client):
        """Les trois rôles sont présents : la forme est vérifiée entrée par entrée."""
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        primary_muscle = MuscleFactory()
        secondary_muscle = MuscleFactory()
        stabilizer_muscle = MuscleFactory()
        ExerciseMuscleFactory(exercise=exercise, muscle=primary_muscle, role="primary")
        ExerciseMuscleFactory(exercise=exercise, muscle=secondary_muscle, role="secondary")
        ExerciseMuscleFactory(exercise=exercise, muscle=stabilizer_muscle, role="stabilizer")

        response = client.get(f"/api/v1/exercises/{exercise.pk}/", **auth_headers(user))
        assert response.status_code == 200, response.data
        entries = {entry["muscle"]["id"]: entry for entry in response.json()["muscles"]}
        assert len(entries) == 3
        for entry in entries.values():
            _assert_muscle_entry_shape(entry)
        # Le muscle imbriqué est bien celui du lien (nom, code, groupe).
        primary = entries[str(primary_muscle.pk)]
        assert primary["muscle"]["name"] == primary_muscle.name
        assert primary["muscle"]["code"] == primary_muscle.code
        assert primary["muscle"]["muscle_group"]["id"] == str(primary_muscle.muscle_group_id)

    def test_roles_match_stored_links(self, client):
        """Le rôle renvoyé est celui stocké dans ``ExerciseMuscle``."""
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        muscle_1 = MuscleFactory()
        muscle_2 = MuscleFactory()
        ExerciseMuscleFactory(exercise=exercise, muscle=muscle_1, role="stabilizer")
        ExerciseMuscleFactory(exercise=exercise, muscle=muscle_2, role="secondary")

        response = client.get(f"/api/v1/exercises/{exercise.pk}/", **auth_headers(user))
        assert response.status_code == 200, response.data
        stored = {str(link.muscle_id): link.role for link in exercise.muscle_links.all()}
        returned = {entry["muscle"]["id"]: entry["role"] for entry in response.json()["muscles"]}
        assert returned == stored


class TestListMusclesShape:
    def test_entries_match_openapi_shape(self, client):
        user = UserFactory()
        muscle = MuscleFactory()
        with_muscles = ExerciseFactory(created_by=user)
        ExerciseMuscleFactory(exercise=with_muscles, muscle=muscle, role="primary")
        without_muscles = ExerciseFactory(created_by=user)

        response = client.get("/api/v1/exercises/", **auth_headers(user))
        assert response.status_code == 200, response.data
        by_id = {exercise["id"]: exercise for exercise in response.json()["results"]}
        # Au moins un exercice avec muscles dans la page.
        entries = by_id[str(with_muscles.pk)]["muscles"]
        assert len(entries) == 1
        for entry in entries:
            _assert_muscle_entry_shape(entry)
        assert entries[0]["muscle"]["id"] == str(muscle.pk)
        assert entries[0]["role"] == "primary"
        # Un exercice sans lien renvoie une liste vide.
        assert by_id[str(without_muscles.pk)]["muscles"] == []
