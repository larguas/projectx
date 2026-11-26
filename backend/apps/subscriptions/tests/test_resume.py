"""Tests de ``POST /api/v1/subscriptions/resume/`` (réactivation)."""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.subscriptions.models import Plan, Subscription
from apps.subscriptions.tests.factories import SubscriptionFactory


def _athlete():
    return Plan.objects.get(slug="athlete")


class TestResume:
    def test_anonymous_refused(self, client):
        response = post_json(client, "/api/v1/subscriptions/resume/", {})
        assert response.status_code == 401

    def test_without_subscription_conflict(self, client):
        user = UserFactory()
        response = post_json(client, "/api/v1/subscriptions/resume/", {}, **auth_headers(user))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "no_active_subscription"

    def test_not_canceled_is_idempotent(self, client):
        user = UserFactory()
        SubscriptionFactory(user=user, plan=_athlete(), cancel_at_period_end=False)
        response = post_json(client, "/api/v1/subscriptions/resume/", {}, **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        assert body["subscription"]["cancel_at_period_end"] is False

    def test_pending_cancel_is_resumed(self, client):
        user = UserFactory()
        subscription = SubscriptionFactory(
            user=user,
            plan=_athlete(),
            current_period_end=timezone.now() + timedelta(days=30),
            cancel_at_period_end=True,
        )
        response = post_json(client, "/api/v1/subscriptions/resume/", {}, **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        assert body["subscription"]["cancel_at_period_end"] is False
        subscription.refresh_from_db()
        assert subscription.cancel_at_period_end is False

    def test_already_canceled_is_not_resumable(self, client):
        user = UserFactory()
        SubscriptionFactory(
            user=user,
            plan=_athlete(),
            status=Subscription.Status.ACTIVE,
            current_period_end=timezone.now() - timedelta(days=1),
            cancel_at_period_end=True,
        )
        response = post_json(client, "/api/v1/subscriptions/resume/", {}, **auth_headers(user))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "subscription_not_resumable"

    def test_expired_subscription_is_not_resumable(self, client):
        user = UserFactory()
        SubscriptionFactory(
            user=user,
            plan=_athlete(),
            status=Subscription.Status.ACTIVE,
            current_period_end=timezone.now() - timedelta(days=1),
            cancel_at_period_end=False,
        )
        response = post_json(client, "/api/v1/subscriptions/resume/", {}, **auth_headers(user))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "subscription_not_resumable"
