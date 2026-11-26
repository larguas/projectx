"""Tests de ``POST /api/v1/subscriptions/checkout/``.

Le prestataire n'est pas branché par défaut : ``billing_not_configured``
renvoie 503 (état HONNÊTE). La branche « configuré » passe par
``override_settings`` (template + nom fournis par le test).
"""

import pytest
from django.test import override_settings

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.subscriptions.tests.factories import PlanFactory

BILLING_TEMPLATE = "https://billing.example.com/{plan}/{period}"


class TestCheckout:
    def test_anonymous_refused(self, client):
        response = post_json(
            client,
            "/api/v1/subscriptions/checkout/",
            {"plan": "athlete", "billing_period": "monthly"},
        )
        assert response.status_code == 401

    def test_unknown_plan_rejected(self, client):
        user = UserFactory()
        response = post_json(
            client,
            "/api/v1/subscriptions/checkout/",
            {"plan": "no-such-plan", "billing_period": "monthly"},
            **auth_headers(user),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "unknown_plan"

    def test_invalid_billing_period_rejected(self, client):
        user = UserFactory()
        response = post_json(
            client,
            "/api/v1/subscriptions/checkout/",
            {"plan": "athlete", "billing_period": "yearly"},
            **auth_headers(user),
        )
        assert response.status_code == 400

    def test_invalid_period_at_service_level(self, client):
        from apps.subscriptions.services import SubscriptionsServiceError, start_checkout

        user = UserFactory()
        with pytest.raises(SubscriptionsServiceError) as exc_info:
            start_checkout(user, "athlete", "yearly")
        assert exc_info.value.code == "invalid_period"

    def test_inactive_plan_conflict(self, client):
        user = UserFactory()
        PlanFactory(slug="inactive-plan", is_active=False)
        response = post_json(
            client,
            "/api/v1/subscriptions/checkout/",
            {"plan": "inactive-plan", "billing_period": "monthly"},
            **auth_headers(user),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "plan_inactive"

    def test_billing_not_configured_503_with_stable_code(self, client):
        user = UserFactory()
        with override_settings(BILLING_CHECKOUT_URL_TEMPLATE="", BILLING_PROVIDER_NAME=""):
            response = post_json(
                client,
                "/api/v1/subscriptions/checkout/",
                {"plan": "athlete", "billing_period": "monthly"},
                **auth_headers(user),
            )
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "billing_not_configured"

    def test_checkout_url_and_provider_when_configured(self, client):
        user = UserFactory()
        with override_settings(
            BILLING_CHECKOUT_URL_TEMPLATE=BILLING_TEMPLATE,
            BILLING_PROVIDER_NAME="Yeti",
        ):
            response = post_json(
                client,
                "/api/v1/subscriptions/checkout/",
                {"plan": "athlete", "billing_period": "monthly"},
                **auth_headers(user),
            )
        assert response.status_code == 200
        body = response.json()
        assert body["checkout_url"] == "https://billing.example.com/athlete/monthly"
        assert body["provider"] == "Yeti"

    def test_inactive_plan_still_conflict_when_billing_configured(self, client):
        user = UserFactory()
        PlanFactory(slug="inactive-plan-2", is_active=False)
        with override_settings(
            BILLING_CHECKOUT_URL_TEMPLATE=BILLING_TEMPLATE,
            BILLING_PROVIDER_NAME="Yeti",
        ):
            response = post_json(
                client,
                "/api/v1/subscriptions/checkout/",
                {"plan": "inactive-plan-2", "billing_period": "monthly"},
                **auth_headers(user),
            )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "plan_inactive"
