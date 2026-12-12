"""Tests du pipeline d'exécution : réparation en UN tour, jamais de boucle.

Le client LLM est remplacé par un double scripté (``monkeypatch``) : on contrôle
chaque réponse brute pour vérifier l'extraction JSON, le contrat, le
validateur et le tour de réparation unique.
"""

import json

import pytest

from apps.accounts.tests.helpers import auth_headers, post_json
from apps.coach_ai.context import DISCLOSURE_VERSION
from apps.coach_ai.llm import LLMResult
from apps.coach_ai.services import record_consent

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
