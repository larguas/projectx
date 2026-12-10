"""Tests de la prescription optionnelle des lignes d'entraînement (openGym).

``PUT /api/v1/workouts/{id}/exercises/`` accepte en plus de ``exercise`` +
``target_sets`` (requis, 1–10) : ``target_reps`` (1–100) OU ``target_seconds``
(5–3600, mode temps — XOR validé au sérialiseur), ``target_weight`` (kg,
0–9999.99) et ``rest_seconds`` (0–3600 ; ``null`` = défaut 90 s, standard
openGym). Tous optionnels et nullable : absent ou ``null`` → non prescrit ;
les deux cibles à ``null`` est autorisé (ligne « séries seules »).
"""

import decimal
import json

import pytest

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.exercises.models import Exercise
from apps.workouts.models import WorkoutExercise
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


class TestOptionalPrescription:
    def test_absent_optional_fields_stay_null(self, client):
        """Ligne avec séries seules : reps/durée/poids/repos à ``null`` (base + réponse)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(client, owner, workout.pk, [_entry(_seeded("Bicep Curl"))])
        assert response.status_code == 200, response.data
        line = workout.exercises.get()
        assert line.target_reps is None
        assert line.target_seconds is None
        assert line.target_weight is None
        assert line.rest_seconds is None
        body = response.json()[0]
        assert body["target_reps"] is None
        assert body["target_seconds"] is None
        assert body["target_weight"] is None
        assert body["rest_seconds"] is None

    def test_explicit_nulls_allowed(self, client):
        """``null`` explicites sur reps ET durée : la ligne « séries seules » passe."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_reps=None, target_seconds=None)],
        )
        assert response.status_code == 200, response.data
        assert workout.exercises.count() == 1

    def test_full_prescription_round_trip(self, client):
        """Tous les champs fournis → persistés puis exposés tels quels (round-trip)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(
                    _seeded("Bicep Curl"),
                    target_reps=8,
                    target_weight=62.5,
                    rest_seconds=120,
                    parameters={"tempo": "3-1-2"},
                )
            ],
        )
        assert response.status_code == 200, response.data
        line = workout.exercises.get()
        assert line.target_reps == 8
        assert line.target_weight == decimal.Decimal("62.50")
        assert line.rest_seconds == 120
        body = response.json()[0]
        assert body["target_sets"] == 3
        assert body["target_reps"] == 8
        assert body["target_seconds"] is None
        assert body["target_weight"] == 62.5  # nombre JSON (jamais une chaîne)
        assert body["rest_seconds"] == 120
        assert body["parameters"] == {"tempo": "3-1-2"}

    def test_time_mode_without_reps(self, client):
        """Mode temps (durée seule, isométrique) : XOR satisfait, valeur persistée."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(client, owner, workout.pk, [_entry(_seeded("Push-Up"), target_seconds=40)])
        assert response.status_code == 200, response.data
        line = workout.exercises.get()
        assert line.target_reps is None
        assert line.target_seconds == 40
        assert response.json()[0]["target_seconds"] == 40

    def test_zero_weight_is_not_null(self, client):
        """Poids 0 (poids du corps) : conservé comme 0, jamais confondu avec ``null``."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(client, owner, workout.pk, [_entry(_seeded("Push-Up"), target_weight=0)])
        assert response.status_code == 200, response.data
        line = workout.exercises.get()
        assert line.target_weight == decimal.Decimal("0.00")
        assert response.json()[0]["target_weight"] == 0

    def test_decimal_weight_preserved(self, client):
        """Le poids décimal (2 décimales) est conservé exactement en base."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client, owner, workout.pk, [_entry(_seeded("Bicep Curl"), target_weight=62.25)]
        )
        assert response.status_code == 200, response.data
        line = workout.exercises.get()
        line.refresh_from_db()
        assert line.target_weight == decimal.Decimal("62.25")
        assert response.json()[0]["target_weight"] == 62.25

    def test_boundaries_accepted(self, client):
        """Bornes des plages openGym : toutes acceptées (1/10, 1/100, 5/3600, 0/3600, 0/9999.99)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        e1 = _seeded("Bicep Curl")
        e2 = _seeded("Push-Up")
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(e1, target_sets=1, target_reps=1, target_weight=0, rest_seconds=0),
                _entry(
                    e2,
                    target_sets=10,
                    target_seconds=3600,
                    target_weight=9999.99,
                    rest_seconds=3600,
                ),
            ],
        )
        assert response.status_code == 200, response.data
        lines = list(workout.exercises.order_by("order"))
        assert lines[0].target_weight == decimal.Decimal("0.00")
        assert lines[1].target_weight == decimal.Decimal("9999.99")


class TestPrescriptionXor:
    def test_reps_and_seconds_together_rejected(self, client):
        """XOR openGym : reps ET durée non nuls sur la même ligne → 400, rien n'est modifié."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        WorkoutExerciseFactory(workout=workout, order=1)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_reps=10, target_seconds=30)],
        )
        assert response.status_code == 400
        # Le PUT refusé laisse l'ancien état intact (remplacement atomique).
        assert workout.exercises.count() == 1
        assert not WorkoutExercise.objects.filter(exercise__name="Bicep Curl").exists()


class TestPrescriptionRanges:
    @pytest.mark.parametrize(
        ("field", "value"),
        [
            ("target_sets", 0),
            ("target_sets", 11),
            ("target_reps", 0),
            ("target_reps", 101),
            ("target_seconds", 4),
            ("target_seconds", 3601),
            ("rest_seconds", -1),
            ("rest_seconds", 3601),
            ("target_weight", -0.5),
            ("target_weight", 10000),
            ("target_weight", 9999.999),  # 3 décimales > 2 autorisées
        ],
        ids=[
            "sets-0",
            "sets-11",
            "reps-0",
            "reps-101",
            "sec-4",
            "sec-3601",
            "rest--1",
            "rest-3601",
            "weight-negatif",
            "weight-trop-grand",
            "weight-3-decimales",
        ],
    )
    def test_out_of_range_rejected(self, client, field, value):
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client, owner, workout.pk, [_entry(_seeded("Bicep Curl"), **{field: value})]
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()


class TestPrescriptionReadShape:
    def test_detail_exposes_new_fields(self, client):
        """``GET /workouts/{id}/`` expose les nouveaux champs (y compris ``null``)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        WorkoutExerciseFactory(
            workout=workout,
            order=1,
            target_reps=None,
            target_seconds=30,
            target_weight=decimal.Decimal("40.00"),
            rest_seconds=90,
        )
        response = client.get(f"/api/v1/workouts/{workout.pk}/", **auth_headers(owner))
        assert response.status_code == 200, response.data
        line = response.json()["exercises"][0]
        assert line["target_reps"] is None
        assert line["target_seconds"] == 30
        assert line["target_weight"] == 40.0
        assert line["rest_seconds"] == 90
