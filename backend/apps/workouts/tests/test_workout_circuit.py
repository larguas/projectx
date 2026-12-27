"""Tests des « circuits » openGym (exercices enchaînés, modes horlogés).

``PUT /api/v1/workouts/{id}/exercises/`` permet de grouper des lignes
CONSÉCUTIVES en circuit : chaque membre du groupe porte le MÊME jeton
``circuit`` et la MÊME configuration (``circuit_mode`` + champs propres au
mode — plages alignées sur les ``LIMITS`` d'openGym ``lib/circuit.js``) :

- ``circuit`` : ``circuit_rounds`` requis (1–50), ``circuit_gap``
  (0–300 s entre stations, NULL/0 = enchaînement sans pause) et
  ``circuit_rest`` (0–600 s entre tours) optionnels ;
- ``emom`` : ``circuit_every`` (10–600 s) et ``circuit_count`` (1–99 min)
  requis ;
- ``amrap`` : ``circuit_cap`` (60–3600 s) requis.

Règles de groupe (croisées dans ``ReplaceWorkoutExercisesSerializer``) :
lignes consécutives, au moins 2 (écart assumé avec openGym qui permet l'EMOM
à un exercice), configuration identique sur tous les membres. Le mode
« intervals » (Tabata) d'openGym n'est PAS repris.
"""

import json

import pytest

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.exercises.models import Exercise
from apps.workouts.tests.factories import WorkoutExerciseFactory, WorkoutFactory

#: Configurations de référence (mêmes valeurs sur tous les membres d'un groupe).
CIRCUIT_CONFIG = {
    "circuit_mode": "circuit",
    "circuit_rounds": 3,
    "circuit_gap": 0,
    "circuit_rest": 90,
}
EMOM_CONFIG = {"circuit_mode": "emom", "circuit_every": 60, "circuit_count": 12}
AMRAP_CONFIG = {"circuit_mode": "amrap", "circuit_cap": 600}

#: Les 8 clés circuit, toujours présentes en lecture (valeur ou ``null``).
CIRCUIT_KEYS = (
    "circuit",
    "circuit_mode",
    "circuit_rounds",
    "circuit_gap",
    "circuit_rest",
    "circuit_every",
    "circuit_count",
    "circuit_cap",
)


def _seeded(name: str) -> Exercise:
    """Exercice global seedé par la migration 0003 (nom stable)."""
    return Exercise.objects.get(name=name, is_global=True)


def _entry(exercise: Exercise, **prescription) -> dict:
    """Payload d'une ligne : exercice + séries, puis champs optionnels."""
    payload = {"exercise": str(exercise.pk), "target_sets": prescription.pop("target_sets", 3)}
    payload.update(prescription)
    return payload


def _member(exercise: Exercise, token: str, config: dict) -> dict:
    """Une ligne de circuit : exercice + la configuration partagée du groupe."""
    return _entry(exercise, target_reps=10, circuit=token, **config)


def _put(client, user, workout_id, entries):
    url = f"/api/v1/workouts/{workout_id}/exercises/"
    return client.put(
        url,
        data=json.dumps({"exercises": entries}),
        content_type="application/json",
        **auth_headers(user),
    )


class TestCircuitRoundTrip:
    def test_circuit_round_trip(self, client):
        """3 lignes consécutives (jeton c1) + 1 hors circuit : persistés puis exposés."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Squat"), target_reps=10)]
            + [
                _member(exercise, "c1", CIRCUIT_CONFIG)
                for exercise in (
                    _seeded("Bicep Curl"),
                    _seeded("Push-Up"),
                    _seeded("Triceps Extension"),
                )
            ],
        )
        assert response.status_code == 200, response.data
        lines = list(workout.exercises.order_by("order"))
        assert [line.circuit for line in lines] == [None, "c1", "c1", "c1"]
        # Chaque membre porte la MÊME configuration (modèle openGym ``sgCircuit``).
        for line in lines[1:]:
            assert line.circuit_mode == "circuit"
            assert line.circuit_rounds == 3
            assert line.circuit_gap == 0
            assert line.circuit_rest == 90
            assert line.circuit_every is None
            assert line.circuit_count is None
            assert line.circuit_cap is None
        body = response.json()
        assert body[0]["circuit"] is None
        assert body[0]["circuit_mode"] is None
        assert body[1]["circuit"] == "c1"
        assert body[1]["circuit_mode"] == "circuit"
        assert body[1]["circuit_rest"] == 90

    def test_emom_round_trip(self, client):
        """EMOM : marque de temps (s) + minutes totales, sur 2 stations."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _member(_seeded("Bicep Curl"), "em1", EMOM_CONFIG),
                _member(_seeded("Push-Up"), "em1", EMOM_CONFIG),
            ],
        )
        assert response.status_code == 200, response.data
        line = workout.exercises.order_by("order").first()
        assert line.circuit_mode == "emom"
        assert line.circuit_every == 60
        assert line.circuit_count == 12
        assert line.circuit_rounds is None
        body = response.json()[0]
        assert body["circuit_every"] == 60
        assert body["circuit_count"] == 12

    def test_amrap_round_trip(self, client):
        """AMRAP : temps imparti (s), sur 2 stations."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _member(_seeded("Squat"), "am1", AMRAP_CONFIG),
                _member(_seeded("Bench Press"), "am1", AMRAP_CONFIG),
            ],
        )
        assert response.status_code == 200, response.data
        line = workout.exercises.order_by("order").first()
        assert line.circuit_mode == "amrap"
        assert line.circuit_cap == 600
        assert response.json()[0]["circuit_cap"] == 600

    def test_two_circuits_in_one_plan(self, client):
        """Deux circuits distincts dans un même plan (jetons différents)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _member(_seeded("Bicep Curl"), "c1", CIRCUIT_CONFIG),
                _member(_seeded("Push-Up"), "c1", CIRCUIT_CONFIG),
                _entry(_seeded("Squat"), target_reps=10),
                _member(_seeded("Triceps Extension"), "c2", AMRAP_CONFIG),
                _member(_seeded("Pull-Up"), "c2", AMRAP_CONFIG),
            ],
        )
        assert response.status_code == 200, response.data
        assert [line.circuit for line in workout.exercises.order_by("order")] == [
            "c1",
            "c1",
            None,
            "c2",
            "c2",
        ]

    def test_gap_and_rest_optional(self, client):
        """Mode circuit sans gap/repos : ``null`` stocké (0 = enchaînement, porté par l'UI)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _member(
                    _seeded("Bicep Curl"), "c1", {"circuit_mode": "circuit", "circuit_rounds": 4}
                ),
                _member(_seeded("Push-Up"), "c1", {"circuit_mode": "circuit", "circuit_rounds": 4}),
            ],
        )
        assert response.status_code == 200, response.data
        line = workout.exercises.order_by("order").first()
        assert line.circuit_rounds == 4
        assert line.circuit_gap is None
        assert line.circuit_rest is None

    def test_pyramid_inside_circuit(self, client):
        """La prescription reste PAR ligne : une pyramide vit dans un circuit sans conflit."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(
                    _seeded("Bicep Curl"),
                    target_sets=2,
                    pyramid=[12, "max"],
                    circuit="c1",
                    **CIRCUIT_CONFIG,
                ),
                _member(_seeded("Push-Up"), "c1", CIRCUIT_CONFIG),
            ],
        )
        assert response.status_code == 200, response.data
        line = workout.exercises.order_by("order").first()
        assert line.pyramid == [12, "max"]
        assert line.circuit == "c1"

    def test_token_is_trimmed(self, client):
        """Le jeton est taillé : «  c1  » et « c1 » forment le MÊME groupe."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, circuit="  c1  ", **CIRCUIT_CONFIG),
                _entry(_seeded("Push-Up"), target_reps=10, circuit="c1 ", **CIRCUIT_CONFIG),
            ],
        )
        assert response.status_code == 200, response.data
        assert [line.circuit for line in workout.exercises.order_by("order")] == ["c1", "c1"]


class TestCircuitRejections:
    def test_single_member_group_rejected(self, client):
        """Un circuit enchaîne DES exercices : une seule ligne au jeton → 400."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client, owner, workout.pk, [_member(_seeded("Bicep Curl"), "c1", CIRCUIT_CONFIG)]
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()

    def test_non_contiguous_group_rejected(self, client):
        """Les lignes d'un circuit doivent être consécutives (jeton sur 0, 1 et 3)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _member(_seeded("Bicep Curl"), "c1", CIRCUIT_CONFIG),
                _member(_seeded("Push-Up"), "c1", CIRCUIT_CONFIG),
                _entry(_seeded("Squat"), target_reps=10),
                _member(_seeded("Triceps Extension"), "c1", CIRCUIT_CONFIG),
            ],
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()

    def test_inconsistent_rounds_rejected(self, client):
        """Configuration incohérente dans le groupe (tours 3 vs 4) → 400."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _member(_seeded("Bicep Curl"), "c1", CIRCUIT_CONFIG),
                _member(
                    _seeded("Push-Up"),
                    "c1",
                    {**CIRCUIT_CONFIG, "circuit_rounds": 4},
                ),
            ],
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()

    def test_inconsistent_mode_rejected(self, client):
        """Deux modes différents dans le même groupe → 400."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _member(_seeded("Bicep Curl"), "c1", CIRCUIT_CONFIG),
                _member(_seeded("Push-Up"), "c1", EMOM_CONFIG),
            ],
        )
        assert response.status_code == 400, response.data

    def test_mode_without_token_rejected(self, client):
        """Mode sans jeton : la config vit sur les membres d'un GROUPE → 400."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, **CIRCUIT_CONFIG),
                _entry(_seeded("Push-Up"), target_reps=10, **CIRCUIT_CONFIG),
            ],
        )
        assert response.status_code == 400, response.data

    def test_token_without_mode_rejected(self, client):
        """Jeton sans mode : un circuit porte un MODE qui déclenche sa config → 400."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, circuit="c1"),
                _entry(_seeded("Push-Up"), target_reps=10, circuit="c1"),
            ],
        )
        assert response.status_code == 400, response.data

    def test_config_without_circuit_rejected(self, client):
        """Configuration sans jeton ni mode → 400 (aucun circuit implicite)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [_entry(_seeded("Bicep Curl"), target_reps=10, circuit_rounds=3)],
        )
        assert response.status_code == 400, response.data

    def test_circuit_mode_requires_rounds(self, client):
        """Mode circuit : ``circuit_rounds`` est exigé (tours par stations)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, circuit="c1", circuit_mode="circuit"),
                _entry(_seeded("Push-Up"), target_reps=10, circuit="c1", circuit_mode="circuit"),
            ],
        )
        assert response.status_code == 400, response.data

    @pytest.mark.parametrize(
        "missing",
        ["circuit_every", "circuit_count"],
        ids=["sans-toutes-les-marques", "sans-minutes"],
    )
    def test_emom_requires_every_and_count(self, client, missing):
        """Mode emom : marque de temps ET minutes totales exigées."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        config = {key: value for key, value in EMOM_CONFIG.items() if key != missing}
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, circuit="c1", **config),
                _entry(_seeded("Push-Up"), target_reps=10, circuit="c1", **config),
            ],
        )
        assert response.status_code == 400, response.data

    def test_amrap_requires_cap(self, client):
        """Mode amrap : le temps imparti (``circuit_cap``) est exigé."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, circuit="c1", circuit_mode="amrap"),
                _entry(_seeded("Push-Up"), target_reps=10, circuit="c1", circuit_mode="amrap"),
            ],
        )
        assert response.status_code == 400, response.data

    @pytest.mark.parametrize(
        ("config", "token"),
        [
            ({**CIRCUIT_CONFIG, "circuit_cap": 600}, "c1"),
            ({**EMOM_CONFIG, "circuit_rounds": 3}, "c1"),
            ({**AMRAP_CONFIG, "circuit_every": 60}, "c1"),
        ],
        ids=["circuit+cap", "emom+tours", "amrap+marque"],
    )
    def test_foreign_mode_field_rejected(self, client, config, token):
        """Chaque mode n'accepte QUE ses champs de configuration."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, circuit=token, **config),
                _entry(_seeded("Push-Up"), target_reps=10, circuit=token, **config),
            ],
        )
        assert response.status_code == 400, response.data

    def test_blank_token_rejected(self, client):
        """Jeton vide (après taille) : pas de circuit implicite."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, circuit="   ", **CIRCUIT_CONFIG),
                _entry(_seeded("Push-Up"), target_reps=10, circuit="   ", **CIRCUIT_CONFIG),
            ],
        )
        assert response.status_code == 400, response.data

    def test_oversized_token_rejected(self, client):
        """Jeton au-delà de 40 caractères → 400 (colonne ``circuit``)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, circuit="x" * 41, **CIRCUIT_CONFIG),
                _entry(_seeded("Push-Up"), target_reps=10, circuit="x" * 41, **CIRCUIT_CONFIG),
            ],
        )
        assert response.status_code == 400, response.data

    @pytest.mark.parametrize(
        ("base", "field", "value"),
        [
            (CIRCUIT_CONFIG, "circuit_rounds", 0),
            (CIRCUIT_CONFIG, "circuit_rounds", 51),
            (CIRCUIT_CONFIG, "circuit_gap", 301),
            (CIRCUIT_CONFIG, "circuit_rest", 601),
            (EMOM_CONFIG, "circuit_every", 9),
            (EMOM_CONFIG, "circuit_every", 601),
            (EMOM_CONFIG, "circuit_count", 0),
            (EMOM_CONFIG, "circuit_count", 100),
            (AMRAP_CONFIG, "circuit_cap", 59),
            (AMRAP_CONFIG, "circuit_cap", 3601),
        ],
        ids=[
            "tours-0",
            "tours-51",
            "gap-301",
            "repos-601",
            "marque-9",
            "marque-601",
            "minutes-0",
            "minutes-100",
            "cap-59",
            "cap-3601",
        ],
    )
    def test_out_of_range_rejected(self, client, base, field, value):
        """Plages = ``LIMITS`` d'openGym : hors plage → 400."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        config = {**base, field: value}
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(_seeded("Bicep Curl"), target_reps=10, circuit="c1", **config),
                _entry(_seeded("Push-Up"), target_reps=10, circuit="c1", **config),
            ],
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()


class TestCircuitSetsPerRound:
    """Convention du lecteur guidé : 1 série par tour en mode « circuit ».

    ``target_sets`` suit ``circuit_rounds`` (plafond 50) : le lecteur valide
    le circuit TOUR PAR TOUR (une validation par tour = une série par
    station). Ailleurs (hors circuit, EMOM, AMRAP), la plage openGym 1–10
    est conservée.
    """

    def test_circuit_sets_follow_rounds(self, client):
        """Ligne circuit : ``target_sets`` = nombre de tours (ici 5) → accepté."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        config = {**CIRCUIT_CONFIG, "circuit_rounds": 5}
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(
                    _seeded("Bicep Curl"),
                    target_reps=10,
                    target_sets=5,
                    circuit="c1",
                    **config,
                ),
                _entry(
                    _seeded("Push-Up"),
                    target_reps=10,
                    target_sets=5,
                    circuit="c1",
                    **config,
                ),
            ],
        )
        assert response.status_code == 200, response.data
        for line in workout.exercises.order_by("order"):
            assert line.target_sets == 5

    def test_circuit_sets_cap_50(self, client):
        """Plafond 50 (comme ``circuit_rounds``) : accepté."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        config = {**CIRCUIT_CONFIG, "circuit_rounds": 50}
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(
                    _seeded("Bicep Curl"),
                    target_reps=10,
                    target_sets=50,
                    circuit="c1",
                    **config,
                ),
                _entry(
                    _seeded("Push-Up"),
                    target_reps=10,
                    target_sets=50,
                    circuit="c1",
                    **config,
                ),
            ],
        )
        assert response.status_code == 200, response.data

    def test_circuit_sets_above_cap_rejected(self, client):
        """``target_sets`` = 51 → 400 (plafond du champ, aligné sur les tours)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(
                    _seeded("Bicep Curl"),
                    target_reps=10,
                    target_sets=51,
                    circuit="c1",
                    **CIRCUIT_CONFIG,
                ),
                _entry(
                    _seeded("Push-Up"),
                    target_reps=10,
                    target_sets=51,
                    circuit="c1",
                    **CIRCUIT_CONFIG,
                ),
            ],
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()

    def test_non_circuit_sets_above_10_rejected(self, client):
        """Hors circuit : ``target_sets`` = 11 → 400 (plage openGym 1–10)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(
                    _seeded("Bicep Curl"),
                    target_reps=10,
                    target_sets=11,
                ),
                _entry(
                    _seeded("Push-Up"),
                    target_reps=10,
                ),
            ],
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()

    def test_emom_sets_above_10_rejected(self, client):
        """EMOM : pas de tours — ``target_sets`` = 11 → 400 (plage 1–10)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(
            client,
            owner,
            workout.pk,
            [
                _entry(
                    _seeded("Bicep Curl"),
                    target_reps=10,
                    target_sets=11,
                    circuit="c1",
                    **EMOM_CONFIG,
                ),
                _entry(
                    _seeded("Push-Up"),
                    target_reps=10,
                    circuit="c1",
                    **EMOM_CONFIG,
                ),
            ],
        )
        assert response.status_code == 400, response.data
        assert not workout.exercises.exists()


class TestCircuitReadShape:
    def test_detail_exposes_circuit_fields(self, client):
        """``GET /workouts/{id}/`` : les 8 clés circuit sur chaque ligne (valeur ou ``null``)."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        for order in (1, 2):
            WorkoutExerciseFactory(
                workout=workout,
                order=order,
                circuit="c1",
                circuit_mode="circuit",
                circuit_rounds=3,
                circuit_gap=15,
                circuit_rest=60,
            )
        response = client.get(f"/api/v1/workouts/{workout.pk}/", **auth_headers(owner))
        assert response.status_code == 200, response.data
        lines = response.json()["exercises"]
        assert len(lines) == 2
        for line in lines:
            assert set(CIRCUIT_KEYS) <= set(line)
        first = lines[0]
        assert first["circuit"] == "c1"
        assert first["circuit_mode"] == "circuit"
        assert first["circuit_rounds"] == 3
        assert first["circuit_gap"] == 15
        assert first["circuit_rest"] == 60
        assert first["circuit_every"] is None
        assert first["circuit_count"] is None
        assert first["circuit_cap"] is None

    def test_plain_line_nulls(self, client):
        """Ligne hors circuit : les 8 clés sont présentes à ``null``."""
        owner = UserFactory()
        workout = WorkoutFactory(owner=owner)
        response = _put(client, owner, workout.pk, [_entry(_seeded("Bicep Curl"), target_reps=10)])
        assert response.status_code == 200, response.data
        body = response.json()[0]
        for key in CIRCUIT_KEYS:
            assert body[key] is None
