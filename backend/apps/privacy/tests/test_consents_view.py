"""Tests de ``GET`` / ``POST /api/v1/privacy/consents/``.

GET : ``required`` (documents légaux en cours — constantes TODO(legal)) +
``mine`` (consentements de l'utilisateur, même ordre que ``required``).
POST : crée ou met à jour le consentement — jamais de doublon ; un seul
consentement par ``(user, document)`` ; ``version``/``accepted_at`` reflètent
la DERNIÈRE acceptation.
"""

import json
from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.privacy.models import Consent
from apps.privacy.services import LEGAL_DOCUMENT_VERSIONS
from apps.privacy.tests.factories import ConsentFactory


def _payload(user, document="terms", version="1.0"):
    return {"document": document, "version": version}


class TestConsentsGet:
    def test_anonymous_refused(self, client):
        assert client.get("/api/v1/privacy/consents/").status_code == 401

    def test_required_lists_legal_documents(self, client):
        user = UserFactory()
        response = client.get("/api/v1/privacy/consents/", **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        assert [item["document"] for item in body["required"]] == ["terms", "privacy"]
        assert body["required"][0]["version"] == LEGAL_DOCUMENT_VERSIONS["terms"]
        assert body["required"][0]["title"]
        assert body["mine"] == []

    def test_mine_lists_existing_consents(self, client):
        user = UserFactory()
        ConsentFactory(user=user, document=Consent.Document.TERMS, version="1.0")
        response = client.get("/api/v1/privacy/consents/", **auth_headers(user))
        body = response.json()
        assert [item["document"] for item in body["mine"]] == ["terms"]
        assert body["mine"][0]["version"] == "1.0"

    def test_mine_only_own_consents(self, client):
        user = UserFactory()
        other = UserFactory()
        ConsentFactory(user=user, document=Consent.Document.TERMS, version="1.0")
        ConsentFactory(user=other, document=Consent.Document.TERMS, version="9.9")
        response = client.get("/api/v1/privacy/consents/", **auth_headers(user))
        assert response.json()["mine"][0]["version"] == "1.0"


class TestConsentsUpsert:
    def test_anonymous_refused(self, client):
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps(_payload(None)),
            content_type="application/json",
        )
        assert response.status_code == 401

    def test_create_consent_200(self, client):
        user = UserFactory()
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps(_payload(user)),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 200
        body = response.json()
        assert body["document"] == "terms"
        assert body["version"] == "1.0"
        consent = Consent.objects.get(user=user, document="terms")
        assert consent.version == "1.0"
        assert consent.ip  # IP enregistrée depuis la requête

    def test_update_replaces_not_duplicates(self, client):
        user = UserFactory()
        ConsentFactory(user=user, document=Consent.Document.TERMS, version="0.9")
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps({"document": "terms", "version": "1.0"}),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 200
        assert Consent.objects.filter(user=user, document="terms").count() == 1
        consent = Consent.objects.get(user=user, document="terms")
        assert consent.version == "1.0"
        assert consent.accepted_at >= timezone.now() - timedelta(minutes=1)

    def test_only_one_consent_per_user_document(self, client):
        user = UserFactory()
        ConsentFactory(user=user, document=Consent.Document.TERMS, version="1.0")
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps({"document": "terms", "version": "1.1"}),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 200
        assert list(Consent.objects.filter(user=user, document="terms"))
        assert Consent.objects.filter(user=user, document="terms").count() == 1

    def test_distinct_documents_independent(self, client):
        user = UserFactory()
        client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps({"document": "terms", "version": "1.0"}),
            content_type="application/json",
            **auth_headers(user),
        )
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps({"document": "privacy", "version": "1.0"}),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 200
        assert Consent.objects.filter(user=user).count() == 2

    def test_invalid_document_400(self, client):
        user = UserFactory()
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps({"document": "cookie", "version": "1.0"}),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 400

    def test_invalid_version_400(self, client):
        user = UserFactory()
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps({"document": "terms", "version": ""}),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 400

    def test_oversized_version_400(self, client):
        user = UserFactory()
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps({"document": "terms", "version": "v" * 50}),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 400

    def test_missing_document_400(self, client):
        user = UserFactory()
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps({"version": "1.0"}),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 400

    def test_missing_version_400(self, client):
        user = UserFactory()
        response = client.post(
            "/api/v1/privacy/consents/",
            data=json.dumps({"document": "terms"}),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 400
