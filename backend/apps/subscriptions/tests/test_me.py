"""Tests de ``GET /api/v1/subscriptions/me/`` : plan effectif, droits et quotas.

Les cases couvertes :

- sans abonnement → plan gratuit (``essential``), ``is_subscribed=false``,
  ``needs_upgrade=true``, quotas calculés sur les sportifs visibles ;
- abonnement actif → plan de l'offre, ``is_subscribed=true`` ;
- abonnement expiré → plan gratuit (repli) avec ``effective_status="expired"`` ;
- abonnement past_due → plan conservé, ``effective_status="past_due"`` ;
- annulation demandée (période en cours) → plan conservé.
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.devices.tests.factories import DeviceFactory
from apps.measurements.models import RawFile
from apps.sessions.tests.factories import SessionFactory
from apps.subscriptions.models import Plan, Subscription
from apps.subscriptions.tests.factories import SubscriptionFactory


def create_raw_file(session, size_bytes: int = 1048576):
    """Fichier brut consolidé (1 appareil) — le `RawFile` de test minimal."""
    return RawFile.objects.create(
        session=session,
        device=DeviceFactory(),
        data_type="emg_raw",
        storage_path="test.npz",
        size_bytes=size_bytes,
        checksum="a" * 64,
        n_samples=1,
        sample_rate=100.0,
        format="npz",
    )


class TestSubscriptionMe:
    def test_anonymous_refused(self, client):
        response = client.get("/api/v1/subscriptions/me/")
        assert response.status_code == 401

    def test_user_without_subscription_gets_essential_plan(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        session = SessionFactory(athlete=profile)
        create_raw_file(session, size_bytes=1048576)
        response = client.get("/api/v1/subscriptions/me/", **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        assert body["subscription"] is None
        assert body["plan"]["slug"] == "essential"
        assert body["entitlements"] == ["basic"]
        assert body["is_subscribed"] is False
        assert body["needs_upgrade"] is True
        # Quotas : 1 sportif visible (limité à 3), 1 séance ce mois-ci (limitée à 3).
        assert body["quotas"]["athletes"] == {"used": 1, "limit": 3}
        assert body["quotas"]["sessions_this_month"] == {"used": 1, "limit": 3}
        assert body["quotas"]["storage_mb"] == {
            "used": 1,
            "used_bytes": 1048576,
            "limit": 100,
        }

    def test_active_subscription_keeps_the_paid_plan(self, client):
        user = UserFactory()
        athlete = Plan.objects.get(slug="athlete")
        SubscriptionFactory(
            user=user,
            plan=athlete,
            status=Subscription.Status.ACTIVE,
            current_period_end=timezone.now() + timedelta(days=30),
        )
        response = client.get("/api/v1/subscriptions/me/", **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        assert body["plan"]["slug"] == "athlete"
        assert body["entitlements"] == ["basic", "analytics", "insights"]
        assert body["is_subscribed"] is True
        assert body["needs_upgrade"] is False
        assert body["subscription"]["status"] == "active"
        assert body["subscription"]["effective_status"] == "active"
        assert body["subscription"]["plan"] == {
            "slug": "athlete",
            "name": {"fr": "Athlète", "en": "Athlete"},
        }
        assert body["quotas"]["storage_mb"]["limit"] == 1024
        assert body["quotas"]["athletes"]["limit"] is None

    def test_expired_subscription_falls_back_to_essential(self, client):
        user = UserFactory()
        athlete = Plan.objects.get(slug="athlete")
        SubscriptionFactory(
            user=user,
            plan=athlete,
            status=Subscription.Status.ACTIVE,
            current_period_end=timezone.now() - timedelta(days=1),
            cancel_at_period_end=False,
        )
        response = client.get("/api/v1/subscriptions/me/", **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        assert body["subscription"]["status"] == "active"  # statut stocké inchangé
        assert body["subscription"]["effective_status"] == "expired"
        assert body["plan"]["slug"] == "essential"
        assert body["is_subscribed"] is False
        assert body["needs_upgrade"] is True

    def test_past_due_keeps_the_paid_plan(self, client):
        user = UserFactory()
        athlete = Plan.objects.get(slug="athlete")
        SubscriptionFactory(
            user=user,
            plan=athlete,
            status=Subscription.Status.PAST_DUE,
            current_period_end=timezone.now() + timedelta(days=30),
        )
        response = client.get("/api/v1/subscriptions/me/", **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        assert body["plan"]["slug"] == "athlete"
        assert body["subscription"]["effective_status"] == "past_due"
        assert body["is_subscribed"] is True
        assert body["needs_upgrade"] is True

    def test_cancel_at_period_end_keeps_the_plan_until_period_end(self, client):
        user = UserFactory()
        athlete = Plan.objects.get(slug="athlete")
        SubscriptionFactory(
            user=user,
            plan=athlete,
            status=Subscription.Status.ACTIVE,
            current_period_end=timezone.now() + timedelta(days=30),
            cancel_at_period_end=True,
        )
        response = client.get("/api/v1/subscriptions/me/", **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        assert body["plan"]["slug"] == "athlete"
        assert body["subscription"]["effective_status"] == "active"
        assert body["subscription"]["cancel_at_period_end"] is True
        assert body["is_subscribed"] is True
        assert body["needs_upgrade"] is False
