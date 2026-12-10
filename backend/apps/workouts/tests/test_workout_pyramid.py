"""Tests des « pyramid sets » openGym (prescription PAR série).

``PUT /api/v1/workouts/{id}/exercises/`` accepte trois champs JSON alignés
sur les séries, en PLUS de la prescription uniforme : ``pyramid`` (cibles de
reps par série — entier 1–100 ou la chaîne « max »), ``pyramid_weight`` (kg
par série) et ``pyramid_rest`` (secondes par série). Règles openGym :

- pyramide = mode reps uniquement (``target_seconds`` doit être ``null``) et
  ``target_sets`` = ``len(pyramid)`` (le tableau EST la liste des séries) ;
- ``pyramid_weight`` / ``pyramid_rest`` : au plus ``target_sets`` cellules,
  0 = « pas de plan » → repli sur la valeur uniforme de la ligne ;
- « all zeros is no field at all » : liste vide ou tout à zéro → stocké
  ``null`` (convention ``normalizePyramidRest``/``normalizePyramidWeight``) ;
- les poids/repos par série restent valables SANS pyramide (reps uniformes,
  poids qui varient d'une série à l'autre).
"""

import json

import pytest

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.exercises.models import Exercise
from apps.workouts.tests.factories import WorkoutExerciseFactory, WorkoutFactory


def _seeded(name: str) -> Exercise:
    """Exercice global seedé par la migration 0003 (nom stable)."""
    return Exercise.objects.get(name=name, is_global=True)


def _entry(exercise: Exercise, **prescription) -> dict:
    """Payload d'une ligne : exercice + séries, puis champs optionnels."""
    payload = {"exercise": str(exercise.pk), "target_sets": prescription.pop("target_sets", 3)}
    payload.update(prescription)
    return payload


def _put(client, user, workout_id, entries):
    url = f"/api/v1/workouts/{workout_id}/exercises/"
    return client.put(
        url,
        data=json.dumps({"exercises": entries}),
        content_type="application/json",
        **auth_headers(user),
    )


class TestPyramidRoundTrip:
    def test_full_pyramid_round_trip(self, client):
        """Pyramide 12·10·8·6 avec poids/repos par série : persistés puis exposés."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(
                    _seeded("Bicep Curl"),
                    target_sets=4,
                    target_reps=12,
                    target_weight=60,
                    rest_seconds=120,
                    pyramid=[12, 10, 8, 6],
                    pyramid_weight=[60, 55, 50, 0],
                    pyramid_rest=[120, 90, 60, 0],
                )
            ],
        )
        assert response.status_code == 200, response.data
        line = workout.exercises.get()
        assert line.pyramid == [12, 10, 8, 6]
        # Les 0 (cellules « repli ») sont CONSERVÉS : seuls les tableaux tout
        # à zéro sont normalisés NULL.
        assert line.pyramid_weight == [60.0, 55.0, 50.0, 0.0]
        assert line.pyramid_rest == [120, 90, 60, 0]
        body = response.json()[0]
        assert body["pyramid"] == [12, 10, 8, 6]
        assert body["pyramid_weight"] == [60.0, 55.0, 50.0, 0.0]
        assert body["pyramid_rest"] == [120, 90, 60, 0]
        # Les valeurs uniformes restent la base du repli (contrat inchangé).
        assert body["target_reps"] == 12
        assert body["target_weight"] == 60.0
        assert body["rest_seconds"] == 120

    def test_max_targets_accepted(self, client):
        """La chaîne « max » (PYRAMID_MAX openGym) est une cible valide par série."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Push-Up"), target_sets=2, pyramid=[12, "max"])],
        )
        assert response.status_code == 200, response.data
        assert workout.exercises.get().pyramid == [12, "max"]
        assert response.json()[0]["pyramid"] == [12, "max"]

    def test_single_set_pyramid(self, client):
        """Pyramide d'une seule série : longueur 1 valide, ``target_sets`` = 1."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_sets=1, pyramid=[10])],
        )
        assert response.status_code == 200, response.data
        assert workout.exercises.get().pyramid == [10]

    def test_weight_and_rest_without_pyramid(self, client):
        """Poids/repos par série SANS pyramide : reps uniformes, poids variables."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(
                    _seeded("Bicep Curl"),
                    target_sets=3,
                    target_reps=10,
                    pyramid_weight=[50, 45, 40],
                    pyramid_rest=[90, 75, 60],
                )
            ],
        )
        assert response.status_code == 200, response.data
        line = workout.exercises.get()
        assert line.pyramid is None
        assert line.pyramid_weight == [50.0, 45.0, 40.0]
        assert line.pyramid_rest == [90, 75, 60]


class TestPyramidNormalization:
    @pytest.mark.parametrize(
        "field",
        ["pyramid_weight", "pyramid_rest"],
        ids=["poids", "repos"],
    )
    def test_all_zero_is_null(self, client, field):
        """« all zeros is no field at all » : tableau tout à zéro → stocké ``null``."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_sets=2, **{field: [0, 0]})],
        )
        assert response.status_code == 200, response.data
        assert getattr(workout.exercises.get(), field) is None
        assert response.json()[0][field] is None

    @pytest.mark.parametrize(
        "field",
        ["pyramid_weight", "pyramid_rest"],
        ids=["poids", "repos"],
    )
    def test_empty_list_is_null(self, client, field):
        """Liste vide : équivalente à « non prescrit » → ``null``."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_sets=2, **{field: []})],
        )
        assert response.status_code == 200, response.data
        assert getattr(workout.exercises.get(), field) is None

    def test_mixed_zeros_kept(self, client):
        """Zéros MIXÉS (certains repli, certains prescrits) : conservés tels quels."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_sets=3, pyramid_weight=[0, 55, 0])],
        )
        assert response.status_code == 200, response.data
        assert workout.exercises.get().pyramid_weight == [0.0, 55.0, 0.0]


class TestPyramidRejections:
    def test_pyramid_with_time_mode_rejected(self, client):
        """Pyramide + durée cible : interdite (openGym ``isPyramid`` = mode reps)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Push-Up"), target_sets=2, target_seconds=30, pyramid=[12, 10])],
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()

    def test_pyramid_length_mismatch_rejected(self, client):
        """``len(pyramid)`` ≠ ``target_sets`` : le tableau EST la liste des séries."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_sets=4, pyramid=[12, 10, 8])],
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()

    def test_empty_pyramid_rejected(self, client):
        """Pyramide vide : il faut au moins une cible (≠ « non prescrit » = ``null``)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_sets=1, pyramid=[])],
        )
        assert response.status_code == 400, response.data

    @pytest.mark.parametrize(
        "pyramid",
        [
            [0],
            [101],
            [-1],
            [12, "x"],
            [12, True],
            [12, 10.5],
            [12, None],
        ],
        ids=["zero", "101", "negatif", "chaine-invalide", "bool", "flottant", "null"],
    )
    def test_invalid_targets_rejected(self, client, pyramid):
        """Chaque cible : entier 1–100 OU « max » — rien d'autre ne passe."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_sets=len(pyramid), pyramid=pyramid)],
        )
        assert response.status_code == 400, response.data

    @pytest.mark.parametrize(
        ("field", "value"),
        [
            ("pyramid_weight", [10000]),  # > 9999.99
            ("pyramid_weight", [-1]),
            ("pyramid_rest", [3601]),
            ("pyramid_rest", [-1]),
        ],
        ids=["poids-trop-grand", "poids-negatif", "repos-trop-grand", "repos-negatif"],
    )
    def test_per_set_out_of_range_rejected(self, client, field, value):
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_sets=1, **{field: value})],
        )
        assert response.status_code == 400, response.data

    @pytest.mark.parametrize(
        "field",
        ["pyramid_weight", "pyramid_rest"],
        ids=["poids", "repos"],
    )
    def test_more_cells_than_sets_rejected(self, client, field):
        """Au plus ``target_sets`` cellules : un index au-delà n'a pas de série."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_sets=2, **{field: [60, 50, 40]})],
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()


class TestPyramidReadShape:
    def test_detail_exposes_pyramid_fields(self, client):
        """``GET /workouts/{id}/`` expose les 3 champs (valeurs ou ``null``)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        WorkoutExerciseFactory(
            workout=workout,
            order=1,
            pyramid=[12, "max"],
            pyramid_weight=[60.0, 0.0],
            pyramid_rest=[120, 0],
        )
        response = client.get(f"/api/v1/workouts/{workout.pk}/", **auth_headers(owner))
        assert response.status_code == 200, response.data
        line = response.json()["exercises"][0]
        assert line["pyramid"] == [12, "max"]
        assert line["pyramid_weight"] == [60.0, 0.0]
        assert line["pyramid_rest"] == [120, 0]

    def test_detail_nulls_for_plain_line(self, client):
        """Ligne sans pyramide : les 3 champs sont présents à ``null``."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_reps=10)],
        )
        assert response.status_code == 200, response.data
        body = response.json()[0]
        assert body["pyramid"] is None
        assert body["pyramid_weight"] is None
        assert body["pyramid_rest"] is None


class TestExerciseReferenceMedia:
    def test_reference_exposes_media_keys(self, client):
        """La référence compacte d'exercice porte ``image_url``/``animation_url``."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_reps=10)],
        )
        assert response.status_code == 200, response.data
        exercise = response.json()[0]["exercise"]
        # Clés TOUJOURS présentes : ``null`` = pas de média (aucun média
        # inventé) ou URL servie sous ``/media/`` (seed = médias réels).
        assert "image_url" in exercise
        assert "animation_url" in exercise
        for value in (exercise["image_url"], exercise["animation_url"]):
            assert value is None or value.startswith("/media/")

    def test_list_detail_exposes_media_keys(self, client):
        """Même forme dans ``GET /workouts/`` (lignes imbriquées)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        _put(client, owner, workout.pk, [_entry(_seeded("Push-Up"), target_reps=10)])
        response = client.get("/api/v1/workouts/", **auth_headers(owner))
        assert response.status_code == 200, response.data
        payloads = response.json()
        plans = payloads.get("results", payloads) if isinstance(payloads, dict) else payloads
        lines = [line for plan in plans for line in plan.get("exercises", [])]
        assert lines, "au moins une ligne attendue dans la liste"
        assert "image_url" in lines[0]["exercise"]
        assert "animation_url" in lines[0]["exercise"]
