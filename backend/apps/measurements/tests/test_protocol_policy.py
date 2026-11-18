"""Tests de la politique de version du protocole (feature 07 §versions).

Couvre ``core.protocol.decide`` (unitaire) et le comportement HTTP du
middleware : ``426 Upgrade Required`` sous le minimum supporté, versions
dépréciées acceptées avec en-têtes ``Deprecation``/``Sunset`` + avertissement
de corps, tolérance de l'en-tête absent, et ``server_time`` sur les réponses
JSON dictionnaires (y compris les erreurs).
"""

import json
from datetime import UTC, datetime

import pytest
from django.conf import settings

from apps.accounts.tests.helpers import auth_headers, post_json
from apps.measurements.tests.helpers import make_block
from core import protocol


class TestDecide:
    """Unitaires de ``core.protocol.decide`` — aucune base nécessaire."""

    @pytest.mark.parametrize(
        ("raw", "expected_action", "expected_version"),
        [
            (None, "ok", None),  # en-tête absent : toléré, version courante implicite
            ("", "ok", None),  # en-tête vide = absent
            ("1.0", "ok", (1, 0)),  # version courante
            ("1.5", "ok", (1, 5)),  # mineure future : compatible
            ("2.0", "ok", (2, 0)),  # majeure future : acceptée (le client porte la sienne)
        ],
    )
    def test_accepted(self, raw, expected_action, expected_version):
        decision = protocol.decide(raw, current="1.0", min_supported="1.0", deprecated=[])
        assert decision.action == expected_action
        assert decision.version == expected_version

    @pytest.mark.parametrize(
        "raw",
        [
            "0.9",  # sous le minimum supporté
            "0.0",
            "banana",  # illisibles : format figé, pas de tolérance
            "1",
            "1.0.0",
            "v1.0",
        ],
    )
    def test_upgrade_required(self, raw):
        decision = protocol.decide(raw, current="1.0", min_supported="1.0", deprecated=[])
        assert decision.action == "upgrade_required"

    def test_deprecated_accepted_with_flag(self):
        decision = protocol.decide("1.0", current="2.0", min_supported="1.0", deprecated=["1.0"])
        assert decision.action == "deprecated"
        assert decision.version == (1, 0)

    def test_deprecated_not_below_minimum(self):
        """Une version dépréciée SOUS le minimum reste un 426 (la dépréciation n'excuse pas)."""
        decision = protocol.decide("0.9", current="1.0", min_supported="1.0", deprecated=["0.9"])
        assert decision.action == "upgrade_required"

    def test_parse_version_roundtrip(self):
        assert protocol.parse_version("1.0") == (1, 0)
        assert protocol.format_version((2, 7)) == "2.7"
        assert protocol.major_of("1.9") == 1
        with pytest.raises(ValueError):
            protocol.parse_version("1")


class TestProtocolEndpoint:
    """``GET /api/v1/protocol/`` : informations publiques (sans JWT)."""

    def test_public_info(self, client):
        response = client.get("/api/v1/protocol/")

        assert response.status_code == 200
        body = response.json()
        assert body["current_version"] == settings.PROTOCOL_CURRENT
        assert body["min_supported_version"] == settings.PROTOCOL_MIN_SUPPORTED
        assert body["deprecated_versions"] == list(settings.PROTOCOL_DEPRECATED)
        assert body["sunset"] == settings.PROTOCOL_SUNSET
        assert body["upgrade_url"] == settings.PROTOCOL_UPGRADE_URL
        assert body["max_block_bytes"] == settings.INGEST_MAX_BLOCK_BYTES
        assert body["max_samples_per_block"] == settings.INGEST_MAX_SAMPLES_PER_BLOCK
        assert body["max_blocks_per_request"] == settings.INGEST_MAX_BLOCKS_PER_REQUEST
        assert "server_time" in body


class TestVersionEnforcement:
    """Middleware ``ProtocolPolicyMiddleware`` sur les routes ``/api/v1/``."""

    def test_below_minimum_426(self, client):
        response = client.get("/api/v1/protocol/", HTTP_X_PROTOCOL_VERSION="0.9")

        assert response.status_code == 426
        body = response.json()
        assert body["min_version"] == settings.PROTOCOL_MIN_SUPPORTED
        assert body["current_version"] == settings.PROTOCOL_CURRENT
        assert body["upgrade_url"] == settings.PROTOCOL_UPGRADE_URL
        assert "below_minimum" in body["reason"]
        assert "server_time" in body

    def test_unparseable_version_426(self, client):
        response = client.get("/api/v1/protocol/", HTTP_X_PROTOCOL_VERSION="banana")

        assert response.status_code == 426
        assert "below_minimum" not in response.json()["reason"]

    def test_absent_header_tolerated(self, client):
        """Pas d'en-tête → toléré (outils d'import), pas de 426."""
        assert client.get("/api/v1/protocol/").status_code == 200

    def test_deprecated_version_accepted_with_headers(self, client, settings):
        settings.PROTOCOL_CURRENT = "2.0"
        settings.PROTOCOL_MIN_SUPPORTED = "1.0"
        settings.PROTOCOL_DEPRECATED = ["1.0"]

        response = client.get("/api/v1/protocol/", HTTP_X_PROTOCOL_VERSION="1.0")

        assert response.status_code == 200
        assert response["Deprecation"] == "true"
        assert response["Sunset"] == settings.PROTOCOL_SUNSET
        body = response.json()
        assert "1.0" in body["warning"]
        assert "2.0" in body["warning"]
        assert "server_time" in body

    def test_deprecated_version_still_ingests(self, client, owner, device, settings):
        """Une version dépréciée reste ACCEPTÉE en ingestion (avec avertissement)."""
        settings.PROTOCOL_CURRENT = "2.0"
        settings.PROTOCOL_MIN_SUPPORTED = "1.0"
        settings.PROTOCOL_DEPRECATED = ["1.0"]
        user, session = owner
        block = make_block(session, device, sequence_number=0)

        response = post_json(
            client,
            f"/api/v1/sessions/{session.pk}/data/",
            block,
            **auth_headers(user),
            HTTP_X_PROTOCOL_VERSION="1.0",
        )

        assert response.status_code == 200, response.data
        body = response.json()
        assert body["received"] == [0]
        assert any(w.startswith("protocol_deprecated:1.0") for w in body["warnings"])
        assert response["Deprecation"] == "true"

    def test_old_version_426_even_on_ingest(self, client, owner):
        """Le 426 précède toute logique métier (aucun bloc écrit)."""
        user, session = owner
        response = client.post(
            f"/api/v1/sessions/{session.pk}/data/",
            data="{}",
            content_type="application/json",
            HTTP_X_PROTOCOL_VERSION="0.9",
        )

        assert response.status_code == 426


class TestServerTime:
    """``server_time`` sur TOUTE réponse JSON dictionnaire (y compris erreurs)."""

    def test_on_success_response(self, client):
        from django.utils import timezone

        body = client.get("/api/v1/protocol/").json()
        assert body["server_time"].endswith("Z")
        # Format ISO-8601 UTC à la milliseconde : ``...T12:34:56.789Z`` — et
        # l'instant doit être celui du SERVEUR (pas de dérive de fuseau).
        parsed = datetime.strptime(body["server_time"], "%Y-%m-%dT%H:%M:%S.%fZ")
        delta = abs((timezone.now() - parsed.replace(tzinfo=UTC)).total_seconds())
        assert delta < 5

    def test_on_error_response(self, client, owner):
        """Une réponse d'ERREUR JSON porte aussi ``server_time`` (utile au client)."""
        user, session = owner
        # Liste vide → 400 ``empty_request`` (le dict vide serait un bloc invalide → 200 + rejet).
        response = post_json(
            client, f"/api/v1/sessions/{session.pk}/data/", [], **auth_headers(user)
        )

        assert response.status_code == 400
        assert "server_time" in response.json()

    def test_content_length_resynced_after_injection(self):
        """Régression : ``CommonMiddleware`` fige ``Content-Length`` AVANT que le
        middleware protocole n'ajoute ``server_time``. Sans resynchronisation, le
        serveur tronque la réponse au premier Content-Length et brise le framing
        keep-alive (httpx ``RemoteProtocolError: illegal status line``)."""
        from django.http import HttpResponse

        from core.middleware import _inject_into_json_dict

        response = HttpResponse('{"a":1}', content_type="application/json")
        # Ce que CommonMiddleware fait en amont du middleware protocole.
        response.headers["Content-Length"] = str(len(response.content))
        assert _inject_into_json_dict(response, "server_time", "t") is True
        assert int(response["Content-Length"]) == len(response.content)

    def test_api_response_content_length_matches_body(self, client):
        """Sur le fil : la longueur annoncée égale la longueur réelle — le corps
        complet (avec ``server_time``) est transmis, pas un tronçonnage."""
        response = client.get("/api/v1/protocol/")
        body = response.content
        assert int(response["Content-Length"]) == len(body)
        data = json.loads(body)  # JSON valide de bout en bout
        assert "server_time" in data

    def test_not_injected_into_non_dict_json(self):
        """Liste JSON / corps non-JSON / streaming : le corps reste intact."""
        from django.http import HttpResponse, StreamingHttpResponse

        from core.middleware import _inject_into_json_dict

        list_response = HttpResponse("[1, 2, 3]", content_type="application/json")
        assert _inject_into_json_dict(list_response, "server_time", "t") is False
        assert list_response.content == b"[1, 2, 3]"

        yaml_response = HttpResponse("openapi: 3.1", content_type="text/yaml")
        assert _inject_into_json_dict(yaml_response, "server_time", "t") is False

        streaming = StreamingHttpResponse(iter([b"chunk"]), content_type="application/json")
        assert _inject_into_json_dict(streaming, "server_time", "t") is False
