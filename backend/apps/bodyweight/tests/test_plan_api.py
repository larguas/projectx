"""Tests REST du plan de suivi pondéral (feature 15)."""

from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodyweight.models import WeightPlan
from apps.bodyweight.tests.factories import WeightPlanFactory


def _plan_url(profile) -> str:
    return f"/api/v1/athletes/{profile.pk}/body-weight/plan/"


class TestPlanGet:
    def test_anonymous_refused(self, client):
        profile = AthleteProfileFactory()
        assert client.get(_plan_url(profile)).status_code == 401

    def test_defaults_without_plan(self, client):
        profile = AthleteProfileFactory()
        response = client.get(_plan_url(profile), **auth_headers(profile.user))
        assert response.status_code == 200
        body = response.json()
        body.pop("server_time", None)  # horodatage protocolaire (middleware)
        assert body == {
            "target_weight_kg": None,
            "frequency": "weekly",
            "custom_interval_days": None,
            "reminders_enabled": True,
            "interval_days": 7,
        }

    def test_existing_plan(self, client):
        profile = AthleteProfileFactory()
        WeightPlanFactory(
            athlete=profile,
            frequency=WeightPlan.Frequency.MONTHLY,
            target_weight_kg=None,
        )
        response = client.get(_plan_url(profile), **auth_headers(profile.user))
        body = response.json()
        assert body["frequency"] == "monthly"
        assert body["interval_days"] == 30

    def test_other_users_profile_404(self, client):
        profile = AthleteProfileFactory()
        intruder = AthleteProfileFactory()
        assert client.get(_plan_url(profile), **auth_headers(intruder.user)).status_code == 404


class TestPlanUpdate:
    def test_updates_target_frequency_and_reminders(self, client):
        profile = AthleteProfileFactory()
        response = client.put(
            _plan_url(profile),
            data='{"target_weight_kg": "75.00", "frequency": "biweekly", "reminders_enabled": false}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        body = response.json()
        assert body["target_weight_kg"] == 75.0
        assert body["frequency"] == "biweekly"
        assert body["interval_days"] == 14
        assert body["reminders_enabled"] is False

    def test_creates_plan_if_absent(self, client):
        profile = AthleteProfileFactory()
        client.put(
            _plan_url(profile),
            data='{"frequency": "monthly"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert WeightPlan.objects.filter(athlete=profile).exists()

    def test_custom_requires_interval(self, client):
        profile = AthleteProfileFactory()
        response = client.put(
            _plan_url(profile),
            data='{"frequency": "custom"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 400
        assert "custom_interval_days" in response.json()["error"]["details"]

    def test_custom_interval_range(self, client):
        profile = AthleteProfileFactory()
        for value in ("0", "200"):
            response = client.put(
                _plan_url(profile),
                data=f'{{"frequency": "custom", "custom_interval_days": {value}}}',
                content_type="application/json",
                **auth_headers(profile.user),
            )
            assert response.status_code == 400, value

    def test_custom_interval_one_day_accepted(self, client):
        # La borne basse suit « quotidien » : un intervalle d'un jour est légitime.
        profile = AthleteProfileFactory()
        response = client.put(
            _plan_url(profile),
            data='{"frequency": "custom", "custom_interval_days": 1}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        assert response.json()["interval_days"] == 1

    def test_daily_frequency_roundtrip(self, client):
        # Fréquence « quotidien » : 1 jour, sans intervalle personnalisé.
        profile = AthleteProfileFactory()
        response = client.put(
            _plan_url(profile),
            data='{"frequency": "daily"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        body = response.json()
        assert body["frequency"] == "daily"
        assert body["interval_days"] == 1

    def test_custom_plan_roundtrip(self, client):
        profile = AthleteProfileFactory()
        response = client.put(
            _plan_url(profile),
            data='{"frequency": "custom", "custom_interval_days": "10"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        assert response.json()["interval_days"] == 10

    def test_interval_ignored_for_prefined_frequency(self, client):
        profile = AthleteProfileFactory()
        response = client.put(
            _plan_url(profile),
            data='{"frequency": "weekly", "custom_interval_days": "10"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        body = response.json()
        assert body["custom_interval_days"] is None
        assert body["interval_days"] == 7

    def test_clears_target(self, client):
        profile = AthleteProfileFactory()
        WeightPlanFactory(athlete=profile)
        WeightPlan.objects.filter(athlete=profile).update(target_weight_kg="80")
        response = client.put(
            _plan_url(profile),
            data='{"target_weight_kg": null}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        assert response.json()["target_weight_kg"] is None

    def test_target_out_of_range_400(self, client):
        profile = AthleteProfileFactory()
        response = client.put(
            _plan_url(profile),
            data='{"target_weight_kg": "5"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 400

    def test_other_users_profile_404(self, client):
        profile = AthleteProfileFactory()
        intruder = AthleteProfileFactory()
        response = client.put(
            _plan_url(profile),
            data='{"frequency": "monthly"}',
            content_type="application/json",
            **auth_headers(intruder.user),
        )
        assert response.status_code == 404
