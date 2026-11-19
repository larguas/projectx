"""Tests des infos client avant approbation : ``GET /api/v1/auth/device/<user_code>/``.

Politique de non-divulgation : 404 générique identique pour un code inconnu,
expiré ou déjà traité (l'existence d'un code n'est jamais révélée).
"""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.accounts.models import DeviceAuthorization, generate_user_code, hash_code
from apps.accounts.tests.factories import DeviceAuthorizationFactory

INFO_URL = "/api/v1/auth/device/{code}/"


def info_url(user_code: str) -> str:
    return INFO_URL.format(code=user_code)


def make_pending(user_code: str | None = None, **kwargs) -> DeviceAuthorization:
    """Autorisation ``pending`` non expirée avec un ``user_code`` connu."""
    code = user_code or generate_user_code()
    return DeviceAuthorizationFactory(user_code_hash=hash_code(code), **kwargs)


class TestDeviceClientInfo:
    def test_pending_code_returns_client_info(self, client):
        user_code = generate_user_code()
        make_pending(
            user_code=user_code,
            client_name="EMG PC Agent",
            client_version="1.2.3",
            client_type=DeviceAuthorization.ClientType.MOBILE,
        )

        response = client.get(info_url(user_code))
        assert response.status_code == 200, response.data
        body = {k: v for k, v in response.json().items() if k != "server_time"}
        assert body == {
            "client_name": "EMG PC Agent",
            "client_type": DeviceAuthorization.ClientType.MOBILE,
            "client_version": "1.2.3",
        }

    def test_client_name_may_be_empty(self, client):
        user_code = generate_user_code()
        make_pending(user_code=user_code, client_name="", client_version="")

        response = client.get(info_url(user_code))
        assert response.status_code == 200
        body = {k: v for k, v in response.json().items() if k != "server_time"}
        assert body["client_name"] == ""
        assert body["client_version"] == ""

    def test_unknown_code_is_404(self, client):
        response = client.get(info_url("AAAA-BBBB"))
        assert response.status_code == 404
        error = response.json()["error"]
        assert error["code"] == "invalid_request"

    def test_expired_code_is_404(self, client):
        user_code = generate_user_code()
        make_pending(user_code=user_code, expires_at=timezone.now() - timedelta(minutes=1))

        response = client.get(info_url(user_code))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "invalid_request"

    @pytest.mark.parametrize(
        "status",
        [
            DeviceAuthorization.Status.APPROVED,
            DeviceAuthorization.Status.DENIED,
            DeviceAuthorization.Status.CONSUMED,
        ],
    )
    def test_processed_authorizations_are_404(self, client, status):
        user_code = generate_user_code()
        make_pending(user_code=user_code, status=status)

        response = client.get(info_url(user_code))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "invalid_request"

    def test_code_is_normalized_like_approval(self, client):
        user_code = generate_user_code()
        make_pending(user_code=user_code)

        # Minuscules + espaces (même normalisation que l'approbation).
        response = client.get(info_url(f"  {user_code.lower()}  "))
        assert response.status_code == 200, response.data

    def test_is_public(self, client):
        user_code = generate_user_code()
        make_pending(user_code=user_code)

        # Pas d'en-tête d'authentification : l'endpoint est public.
        response = client.get(info_url(user_code))
        assert response.status_code == 200
