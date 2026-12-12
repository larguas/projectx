"""Tests REST de la progression pondérale (feature 15)."""

from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodyweight.models import WeightEntry
from apps.bodyweight.tests.factories import WeightEntryFactory, WeightPlanFactory


def _progress_url(profile) -> str:
    return f"/api/v1/athletes/{profile.pk}/body-weight/progress/"


class TestProgressEmpty:
    def test_empty_state(self, client):
        profile = AthleteProfileFactory()
        response = client.get(_progress_url(profile), **auth_headers(profile.user))
        assert response.status_code == 200
        body = response.json()
        assert body["current_weight_kg"] is None
        assert body["target_weight_kg"] is None
        assert body["distance_to_goal_kg"] is None
        assert body["direction"] is None
        assert body["trend_kg_per_week"] is None
        assert body["trend_percent_per_week"] is None
        assert body["entry_count"] == 0
        assert body["points"] == []
        # Sans pesée : le premier enregistrement est immédiatement dû.
        assert body["check_in"] == {
            "due": True,
            "next_due_on": timezone.localdate().isoformat(),
            "days_overdue": 0,
            "interval_days": 7,
            "reminders_enabled": True,
        }

    def test_other_users_profile_404(self, client):
        profile = AthleteProfileFactory()
        intruder = AthleteProfileFactory()
        assert client.get(_progress_url(profile), **auth_headers(intruder.user)).status_code == 404


class TestProgressSummary:
    def test_values_trend_and_check_in(self, client):
        profile = AthleteProfileFactory()
        today = timezone.localdate()
        WeightPlanFactory(athlete=profile, target_weight_kg=Decimal("75"))
        WeightEntryFactory(
            athlete=profile, measured_on=today - timedelta(days=14), weight_kg=Decimal("80")
        )
        WeightEntryFactory(
            athlete=profile, measured_on=today - timedelta(days=6), weight_kg=Decimal("78")
        )

        response = client.get(_progress_url(profile), **auth_headers(profile.user))
        body = response.json()
        assert body["current_weight_kg"] == 78.0
        assert body["target_weight_kg"] == 75.0
        assert body["distance_to_goal_kg"] == 3.0
        assert body["direction"] == "lose"
        # Régression linéaire : (80 → 78) sur 8 jours = -0.25 kg/jour = -1.75 kg/semaine.
        assert body["trend_kg_per_week"] == -1.75
        assert body["trend_percent_per_week"] == round(-1.75 / 79.0 * 100, 2)
        assert body["entry_count"] == 2
        assert body["first_logged_on"] == (today - timedelta(days=14)).isoformat()
        assert body["last_logged_on"] == (today - timedelta(days=6)).isoformat()
        assert [point["weight_kg"] for point in body["points"]] == [80.0, 78.0]
        # Dernière pesée il y a 6 jours, intervalle 7 → plus rien est dû.
        assert body["check_in"]["due"] is False
        assert body["check_in"]["next_due_on"] == (today + timedelta(days=1)).isoformat()
        assert body["check_in"]["days_overdue"] == 0

    def test_direction_gain_and_maintain(self, client):
        profile = AthleteProfileFactory()
        WeightPlanFactory(athlete=profile, target_weight_kg=Decimal("75"))
        WeightEntryFactory(athlete=profile, weight_kg=Decimal("70"))
        body = client.get(_progress_url(profile), **auth_headers(profile.user)).json()
        assert body["direction"] == "gain"
        assert body["distance_to_goal_kg"] == -5.0

        WeightEntry.objects.filter(athlete=profile).update(weight_kg=Decimal("75"))
        body = client.get(_progress_url(profile), **auth_headers(profile.user)).json()
        assert body["direction"] == "maintain"
        assert body["distance_to_goal_kg"] == 0.0

    def test_no_target_direction_none(self, client):
        profile = AthleteProfileFactory()
        WeightEntryFactory(athlete=profile, weight_kg=Decimal("78"))
        body = client.get(_progress_url(profile), **auth_headers(profile.user)).json()
        assert body["direction"] is None
        assert body["distance_to_goal_kg"] is None

    def test_check_in_due_after_interval(self, client):
        profile = AthleteProfileFactory()
        today = timezone.localdate()
        WeightEntryFactory(
            athlete=profile, measured_on=today - timedelta(days=8), weight_kg=Decimal("80")
        )
        body = client.get(_progress_url(profile), **auth_headers(profile.user)).json()
        check_in = body["check_in"]
        assert check_in["due"] is True
        assert check_in["next_due_on"] == (today - timedelta(days=1)).isoformat()
        assert check_in["days_overdue"] == 1

    def test_custom_interval_respected(self, client):
        profile = AthleteProfileFactory()
        today = timezone.localdate()
        WeightPlanFactory(
            athlete=profile,
            frequency="custom",
            custom_interval_days="2",
        )
        WeightEntryFactory(
            athlete=profile, measured_on=today - timedelta(days=3), weight_kg=Decimal("80")
        )
        body = client.get(_progress_url(profile), **auth_headers(profile.user)).json()
        assert body["check_in"]["interval_days"] == 2
        assert body["check_in"]["due"] is True
        assert body["check_in"]["days_overdue"] == 1

    def test_single_entry_no_trend(self, client):
        profile = AthleteProfileFactory()
        WeightEntryFactory(athlete=profile, weight_kg=Decimal("78"))
        body = client.get(_progress_url(profile), **auth_headers(profile.user)).json()
        assert body["trend_kg_per_week"] is None
        assert body["trend_percent_per_week"] is None
