"""Tests du client LLM OpenAI-compatible (``httpx.MockTransport`` — sans réseau).

Couvre : extraction JSON (trois formes), échelle de compatibilité
(``json_schema → json_object → aucun``), reprise transitoire (429/5xx),
timeouts, troncature, réponse malformed, mode fixture.
"""

import json

import httpx
import pytest

from apps.coach_ai.config import CoachAiConfig
from apps.coach_ai.llm import (
    LLMError,
    OpenAICompatClient,
    extract_json,
    fixture_response,
)


def _config(**overrides) -> CoachAiConfig:
    defaults = dict(
        enabled=True,
        base_url="http://llm.test/v1",
        api_key="sk-test",
        model="test-model",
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
    defaults.update(overrides)
    return CoachAiConfig(**defaults)


def _client(handler, **overrides) -> OpenAICompatClient:
    return OpenAICompatClient(_config(**overrides), transport=httpx.MockTransport(handler))


def _chat_response(content='{"coach_contract": 1, "answer": "pong"}', finish="stop"):
    return httpx.Response(
        200,
        json={
            "choices": [
                {"message": {"role": "assistant", "content": content}, "finish_reason": finish}
            ],
            "model": "test-model",
            "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15},
        },
    )


def _messages():
    return [{"role": "user", "content": "question"}]


def _call(client, **kwargs):
    return client.chat(
        messages=kwargs.pop("messages", _messages()),
        schema={"type": "object"},
        schema_name="coach_test",
        kind=kwargs.pop("kind", "ask"),
        **kwargs,
    )


# --- extract_json -----------------------------------------------------------------------


class TestExtractJson:
    def test_raw(self):
        assert extract_json('{"a": 1}') == {"a": 1}

    def test_fenced(self):
        assert extract_json('voici:\n```json\n{"a": 1}\n```\nmerci') == {"a": 1}

    def test_embedded_balanced(self):
        text = 'blabla {"a": "}&{", "b": [1,2]} trailing'
        assert extract_json(text) == {"a": "}&{", "b": [1, 2]}

    def test_nested(self):
        assert extract_json('x {"a": {"b": {"c": 1}}} y') == {"a": {"b": {"c": 1}}}

    @pytest.mark.parametrize("text", ["", "pas de json", "[1, 2]", "{incomplet"])
    def test_invalid_raises(self, text):
        with pytest.raises(ValueError):
            extract_json(text)


# --- appel nominal ----------------------------------------------------------------------


class TestChat:
    def test_success_sends_json_schema_and_auth(self):
        seen = {}

        def handler(request):
            seen["body"] = json.loads(request.content)
            seen["auth"] = request.headers.get("Authorization")
            seen["url"] = str(request.url)
            return _chat_response()

        result = _call(_client(handler))
        assert result.content == '{"coach_contract": 1, "answer": "pong"}'
        assert result.finish_reason == "stop"
        assert result.model == "test-model"
        assert result.usage["total_tokens"] == 15
        assert seen["url"] == "http://llm.test/v1/chat/completions"
        assert seen["auth"] == "Bearer sk-test"
        assert seen["body"]["response_format"]["type"] == "json_schema"
        assert seen["body"]["temperature"] == 0.0

    def test_truncated_finish_reason(self):
        def handler(request):
            return _chat_response(finish="length")

        with pytest.raises(LLMError) as excinfo:
            _call(_client(handler))
        assert excinfo.value.code == "ai_truncated"

    def test_malformed_response(self):
        def handler(request):
            return httpx.Response(200, json={"nope": True})

        with pytest.raises(LLMError) as excinfo:
            _call(_client(handler))
        assert excinfo.value.code == "ai_upstream_unavailable"

    def test_auth_error_no_ladder(self):
        calls = []

        def handler(request):
            calls.append(request)
            return httpx.Response(401, json={"error": {"message": "bad key"}})

        with pytest.raises(LLMError) as excinfo:
            _call(_client(handler))
        assert excinfo.value.code == "ai_upstream_unavailable"
        assert len(calls) == 1  # 401 ne fait pas descendre l'échelle.


# --- échelle de compatibilité -------------------------------------------------------------


class TestCompatLadder:
    def test_fallback_json_object_on_400(self):
        formats = []

        def handler(request):
            body = json.loads(request.content)
            response_format = (body.get("response_format") or {}).get("type")
            formats.append(response_format)
            if response_format == "json_schema":
                return httpx.Response(400, json={"error": {"message": "unsupported"}})
            return _chat_response()

        result = _call(_client(handler))
        assert result.content
        assert formats == ["json_schema", "json_object"]

    def test_fallback_to_none(self):
        formats = []

        def handler(request):
            body = json.loads(request.content)
            formats.append((body.get("response_format") or {}).get("type", "none"))
            if len(formats) < 3:
                return httpx.Response(400, json={"error": {"message": "unsupported"}})
            return _chat_response()

        result = _call(_client(handler))
        assert result.content
        assert formats == ["json_schema", "json_object", "none"]

    def test_all_formats_rejected(self):
        def handler(request):
            return httpx.Response(400, json={"error": {"message": "no"}})

        with pytest.raises(LLMError):
            _call(_client(handler))


# --- reprises transitoires ----------------------------------------------------------------


class TestRetry:
    def test_retry_on_429(self):
        calls = []

        def handler(request):
            calls.append(request)
            if len(calls) == 1:
                return httpx.Response(429, json={"error": {"message": "slow down"}})
            return _chat_response()

        result = _call(_client(handler))
        assert result.content
        assert len(calls) == 2

    def test_retry_on_5xx_then_success(self):
        calls = []

        def handler(request):
            calls.append(request)
            if len(calls) == 1:
                return httpx.Response(503)
            return _chat_response()

        assert _call(_client(handler)).content
        assert len(calls) == 2

    def test_exhausted_retries_fail(self):
        calls = []

        def handler(request):
            calls.append(request)
            return httpx.Response(500)

        with pytest.raises(LLMError) as excinfo:
            _call(_client(handler))
        assert excinfo.value.code == "ai_upstream_unavailable"
        assert len(calls) == 2  # une seule reprise.

    def test_timeout_mapped(self):
        def handler(request):
            raise httpx.ReadTimeout("trop lent")

        with pytest.raises(LLMError) as excinfo:
            _call(_client(handler))
        assert excinfo.value.code == "ai_timeout"

    def test_connection_error_mapped(self):
        def handler(request):
            raise httpx.ConnectError("refusé")

        with pytest.raises(LLMError) as excinfo:
            _call(_client(handler))
        assert excinfo.value.code == "ai_upstream_unavailable"


# --- configuration / fixture ----------------------------------------------------------------


class TestConfigAndFixture:
    def test_unconfigured_raises_without_http(self):
        def handler(request):
            raise AssertionError("aucun appel HTTP attendu")

        client = _client(handler, base_url="", fixture=False)
        with pytest.raises(LLMError) as excinfo:
            _call(client)
        assert excinfo.value.code == "ai_not_configured"

    def test_fixture_mode_no_http(self):
        def handler(request):
            raise AssertionError("aucun appel HTTP attendu en mode fixture")

        client = _client(handler, fixture=True)
        result = _call(client, kind="ask")
        assert result.model == "fixture"
        data = json.loads(result.content)
        assert data["coach_contract"] == 1


class TestFixtureResponses:
    def test_ask(self):
        data = json.loads(fixture_response("ask", {}))
        assert data["coach_contract"] == 1
        assert data["answer"]

    def test_debrief(self):
        data = json.loads(fixture_response("debrief", {}))
        assert 0 <= data["score"] <= 10

    def test_plan_uses_payload_exercise_slice(self):
        payload = {"exercises": {"items": [{"id": "ex-1"}, {"id": "ex-2"}, {"id": "ex-3"}]}}
        data = json.loads(fixture_response("plan", payload))
        used = {
            exercise["exercise_id"]
            for routine in data["routines"]
            for exercise in routine["exercises"]
        }
        assert used == {"ex-1", "ex-2"}

    def test_plan_without_exercises_has_no_routines(self):
        data = json.loads(fixture_response("plan", {"exercises": {"items": []}}))
        assert data["routines"] == []

    def test_select_returns_spaced_unique_valid_indices(self):
        payload = {"exercises": {"count": 100, "catalog": "0|a|compound|b"}}
        data = json.loads(fixture_response("select", payload))
        assert data["coach_contract"] == 1
        selected = data["selected"]
        assert 5 <= len(selected) <= 30
        assert len(set(selected)) == len(selected)  # sans doublon
        assert all(isinstance(index, int) and 0 <= index < 100 for index in selected)

    def test_select_small_catalog_returns_every_index(self):
        data = json.loads(fixture_response("select", {"exercises": {"count": 3}}))
        assert data["selected"] == [0, 1, 2]

    def test_select_empty_catalog_returns_empty(self):
        data = json.loads(fixture_response("select", {"exercises": {"count": 0}}))
        assert data["selected"] == []

    def test_review_empty_changes(self):
        data = json.loads(fixture_response("review", {}))
        assert data["changes"] == []

    def test_unknown_kind_raises(self):
        from apps.coach_ai.errors import CoachAiError

        with pytest.raises(CoachAiError):
            fixture_response("inconnu", {})
