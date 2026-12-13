"""Tests du pipeline d'exécution : réparation en UN tour, jamais de boucle.

Le client LLM est remplacé par un double scripté (``monkeypatch``) : on contrôle
chaque réponse brute pour vérifier l'extraction JSON, le contrat, le
validateur et le tour de réparation unique — y compris pour le pipeline
DEUX stages de ``plan``/``review`` (``select`` sur l'index complet, puis
stage principal sur la tranche à UUID réels).
"""

import json

import pytest

from apps.accounts.tests.helpers import auth_headers, post_json
from apps.coach_ai.context import DISCLOSURE_VERSION, build_exercise_catalog
from apps.coach_ai.llm import LLMResult
from apps.coach_ai.services import record_consent
from apps.exercises.tests.factories import ExerciseFactory

PREFIX = "/api/v1/coach-ai"


class _StubClient:
    """Client LLM scripté : une réponse par appel (la dernière se répète)."""

    instances: list["_StubClient"] = []

    def __init__(self, config, responses):
        self.responses = responses
        self.calls: list[list[dict]] = []
        _StubClient.instances.append(self)

    def chat(self, *, messages, schema, schema_name, kind, payload=None):
        self.calls.append(messages)
        index = min(len(self.calls) - 1, len(self.responses) - 1)
        return LLMResult(
            content=self.responses[index], finish_reason="stop", model="stub", usage={}
        )


def _install(monkeypatch, responses):
    _StubClient.instances = []

    def _factory(config):
        return _StubClient(config, responses)

    monkeypatch.setattr("apps.coach_ai.services.OpenAICompatClient", _factory)


def _ask(client, user, text="Quel est mon volume ?"):
    response = post_json(
        client,
        f"{PREFIX}/ask/",
        {"athlete": str(user.athlete_profile.pk), "text": text},
        **auth_headers(user),
    )
    assert response.status_code == 202
    job_id = response.json()["job"]["id"]
    return client.get(f"{PREFIX}/jobs/{job_id}/", **auth_headers(user)).json()


def _enqueue(client, user, url, payload):
    response = post_json(client, f"{PREFIX}/{url}/", payload, **auth_headers(user))
    assert response.status_code == 202
    job_id = response.json()["job"]["id"]
    return client.get(f"{PREFIX}/jobs/{job_id}/", **auth_headers(user)).json()


def _selection_with(index: int, count: int, size: int = 5) -> list[int]:
    """Indices valides (5 par défaut) incluant ``index``, dans l'intervalle."""
    selected = [index]
    selected += [candidate for candidate in range(count) if candidate != index][: size - 1]
    return selected


def _plan_response(exercise_pk) -> str:
    """Réponse ``plan`` valide : un exercice de la tranche sélectionnée."""
    return json.dumps(
        {
            "coach_contract": 1,
            "name": "Programme test",
            "summary": "Programme de test du pipeline deux stages.",
            "routines": [
                {
                    "name": "Séance A",
                    "why": "Couvre les objectifs de l'intake.",
                    "exercises": [
                        {
                            "exercise_id": str(exercise_pk),
                            "sets": 3,
                            "reps": 10,
                            "why": "Exercice principal de la séance.",
                        }
                    ],
                }
            ],
        },
        ensure_ascii=False,
    )


@pytest.fixture
def athlete_user():
    from apps.accounts.tests.factories import UserFactory
    from apps.athletes.tests.factories import AthleteProfileFactory

    user = UserFactory()
    AthleteProfileFactory(user=user)
    record_consent(user, DISCLOSURE_VERSION)
    return user


class TestRepairRound:
    def test_invalid_then_valid_succeeds(self, client, athlete_user, monkeypatch):
        _install(
            monkeypatch,
            [
                json.dumps({"coach_contract": 1, "answer": ""}),  # invalide (vide)
                json.dumps({"coach_contract": 1, "answer": "Volume hebdomadaire : 240 min."}),
            ],
        )
        job = _ask(client, athlete_user)
        assert job["state"] == "succeeded"
        assert job["result"]["answer"] == "Volume hebdomadaire : 240 min."
        stub = _StubClient.instances[0]
        assert len(stub.calls) == 2  # UN tour de réparation, pas une boucle
        # Le second appel porte les erreurs de validation (prompt de réparation).
        repair_blob = json.dumps(stub.calls[1], ensure_ascii=False)
        assert "answer" in repair_blob

    def test_never_loops_more_than_two_calls(self, client, athlete_user, monkeypatch):
        _install(monkeypatch, [json.dumps({"coach_contract": 1})])  # toujours invalide
        job = _ask(client, athlete_user)
        assert job["state"] == "failed"
        assert job["error"]["code"] == "validation_failed"
        stub = _StubClient.instances[0]
        assert len(stub.calls) == 2  # strictement : appel + réparation

    def test_missing_contract_fails_cleanly(self, client, athlete_user, monkeypatch):
        _install(monkeypatch, ["ceci n'est pas du json"])
        job = _ask(client, athlete_user)
        assert job["state"] == "failed"
        assert job["error"]["code"] == "validation_failed"
        assert any("JSON" in error for error in job["error"]["details"]["errors"])

    def test_truncated_response_is_not_repaired(self, client, athlete_user, monkeypatch):
        # finish_reason=length → erreur dure ai_truncated (pas de réparation :
        # une réponse tronquée se reproduirait à l'identique).
        from apps.coach_ai import services as services_module
        from apps.coach_ai.llm import LLMError

        def _factory(config):
            class _TruncatingClient:
                def chat(self, **kwargs):
                    raise LLMError("ai_truncated", "coupé")

            return _TruncatingClient()

        monkeypatch.setattr(services_module, "OpenAICompatClient", _factory)
        job = _ask(client, athlete_user)
        assert job["state"] == "failed"
        assert job["error"]["code"] == "ai_truncated"


class TestTwoStagePipeline:
    """``plan``/``review`` : stage 1 ``select`` (index complet) puis stage principal."""

    def _plan_payload(self, athlete_user):
        return {
            "athlete": str(athlete_user.athlete_profile.pk),
            "intake": {
                "goal": "Renforcer le haut du corps",
                "experience": "beginner",
                "days_per_week": 3,
                "session_minutes": 45,
            },
        }

    def test_plan_selects_from_full_index_then_builds(self, client, athlete_user, monkeypatch):
        exercise = ExerciseFactory(name="Cible sélectionnée")
        catalog = build_exercise_catalog()
        index = catalog.pks.index(str(exercise.pk))
        _install(
            monkeypatch,
            [
                json.dumps(
                    {"coach_contract": 1, "selected": _selection_with(index, catalog.count)}
                ),
                _plan_response(exercise.pk),
            ],
        )
        job = _enqueue(client, athlete_user, "plan", self._plan_payload(athlete_user))
        assert job["state"] == "succeeded"
        assert job["result"]["proposal_id"]
        stub = _StubClient.instances[0]
        assert len(stub.calls) == 2  # select puis plan — pas de réparation ici
        # Stage 1 : prompt ``select``, payload = INDEX complet (pas d'UUID).
        assert "Tâche `select`" in stub.calls[0][0]["content"]
        select_payload = json.loads(stub.calls[0][1]["content"])
        assert "catalog" in select_payload["exercises"]
        assert "items" not in select_payload["exercises"]
        # Stage 2 : prompt ``plan``, payload = tranche sélectionnée (UUID réels).
        assert "Tâche `plan`" in stub.calls[1][0]["content"]
        build_payload = json.loads(stub.calls[1][1]["content"])
        section = build_payload["exercises"]
        assert "catalog" not in section
        assert section["count"] == 5
        assert str(exercise.pk) in {item["id"] for item in section["items"]}

    def test_select_out_of_range_is_repaired_once_then_succeeds(
        self, client, athlete_user, monkeypatch
    ):
        exercise = ExerciseFactory()
        catalog = build_exercise_catalog()
        index = catalog.pks.index(str(exercise.pk))
        _install(
            monkeypatch,
            [
                json.dumps({"coach_contract": 1, "selected": [catalog.count + 999]}),  # hors index
                json.dumps(
                    {"coach_contract": 1, "selected": _selection_with(index, catalog.count)}
                ),
                _plan_response(exercise.pk),
            ],
        )
        job = _enqueue(client, athlete_user, "plan", self._plan_payload(athlete_user))
        assert job["state"] == "succeeded"
        stub = _StubClient.instances[0]
        assert len(stub.calls) == 3  # select invalide + réparation select + plan

    def test_select_never_valid_fails_before_main_stage(self, client, athlete_user, monkeypatch):
        _install(
            monkeypatch,
            [json.dumps({"coach_contract": 1, "selected": [999999]})],  # toujours hors index
        )
        job = _enqueue(client, athlete_user, "plan", self._plan_payload(athlete_user))
        assert job["state"] == "failed"
        assert job["error"]["code"] == "validation_failed"
        stub = _StubClient.instances[0]
        assert len(stub.calls) == 2  # select + réparation select — le plan n'est jamais appelé

    def test_selection_dedup_keeps_min_valid_size(self, client, athlete_user, monkeypatch):
        exercise = ExerciseFactory()
        catalog = build_exercise_catalog()
        index = catalog.pks.index(str(exercise.pk))
        # Doublons tolérés : 5 indices ≠ 5 après déduplication → réparation.
        duplicated = [index, index, index, index, index]
        _install(
            monkeypatch,
            [
                json.dumps({"coach_contract": 1, "selected": duplicated}),
                json.dumps(
                    {"coach_contract": 1, "selected": _selection_with(index, catalog.count)}
                ),
                _plan_response(exercise.pk),
            ],
        )
        job = _enqueue(client, athlete_user, "plan", self._plan_payload(athlete_user))
        assert job["state"] == "succeeded"
        assert len(_StubClient.instances[0].calls) == 3

    def test_review_slice_adds_routine_exercises(self, client, athlete_user, monkeypatch):
        from apps.workouts.tests.factories import WorkoutExerciseFactory, WorkoutFactory

        profile = athlete_user.athlete_profile
        routine_exercise = ExerciseFactory(name="Exercice de routine")
        replacement = ExerciseFactory(name="Candidat remplacement")
        workout = WorkoutFactory(owner=athlete_user, athlete=profile)
        WorkoutExerciseFactory(workout=workout, exercise=routine_exercise, order=1)
        catalog = build_exercise_catalog()
        index = catalog.pks.index(str(replacement.pk))
        _install(
            monkeypatch,
            [
                json.dumps(
                    {"coach_contract": 1, "selected": _selection_with(index, catalog.count)}
                ),
                json.dumps(
                    {
                        "coach_contract": 1,
                        "summary": "Revue test : aucun changement proposé.",
                        "changes": [],
                    },
                    ensure_ascii=False,
                ),
            ],
        )
        job = _enqueue(client, athlete_user, "review", {"athlete": str(profile.pk)})
        assert job["state"] == "succeeded"
        stub = _StubClient.instances[0]
        assert len(stub.calls) == 2
        build_payload = json.loads(stub.calls[1][1]["content"])
        ids = {item["id"] for item in build_payload["exercises"]["items"]}
        # La sélection du stage 1 + les exercices des routines visibles.
        assert str(routine_exercise.pk) in ids
        assert str(replacement.pk) in ids
