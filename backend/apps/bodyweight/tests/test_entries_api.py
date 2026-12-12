"""Tests REST des pesées — ``/api/v1/athletes/{id}/body-weight/`` (feature 15)."""

from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.accounts.tests.helpers import auth_headers, post_json
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodyweight.models import WeightEntry
from apps.bodyweight.tests.factories import WeightEntryFactory


def _entries_url(profile) -> str:
    return f"/api/v1/athletes/{profile.pk}/body-weight/"


class TestEntryList:
    def test_anonymous_refused(self, client):
        profile = AthleteProfileFactory()
        assert client.get(_entries_url(profile)).status_code == 401

    def test_lists_own_entries_newest_first(self, client):
        profile = AthleteProfileFactory()
        today = timezone.localdate()
        WeightEntryFactory(
            athlete=profile, measured_on=today - timedelta(days=2), weight_kg=Decimal("80")
        )
        WeightEntryFactory(
            athlete=profile, measured_on=today - timedelta(days=1), weight_kg=Decimal("79")
        )
        WeightEntryFactory(athlete=profile, measured_on=today, weight_kg=Decimal("78.4"))

        response = client.get(_entries_url(profile), **auth_headers(profile.user))
        assert response.status_code == 200
        results = response.json()["results"]
        assert [item["weight_kg"] for item in results] == [78.4, 79.0, 80.0]
        assert results[0]["measured_on"] == today.isoformat()

    def test_filters_from_to(self, client):
        profile = AthleteProfileFactory()
        day = timezone.localdate() - timedelta(days=10)
        WeightEntryFactory(athlete=profile, measured_on=day, weight_kg=Decimal("80"))
        WeightEntryFactory(
            athlete=profile, measured_on=day + timedelta(days=5), weight_kg=Decimal("79")
        )
        WeightEntryFactory(
            athlete=profile, measured_on=day + timedelta(days=10), weight_kg=Decimal("78")
        )

        response = client.get(
            _entries_url(profile) + f"?from={day + timedelta(days=1)}&to={day + timedelta(days=6)}",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        assert response.json()["count"] == 1

    def test_invalid_date_filter_400(self, client):
        profile = AthleteProfileFactory()
        response = client.get(
            _entries_url(profile) + "?from=pas-une-date", **auth_headers(profile.user)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"

    def test_other_users_profile_404(self, client):
        profile = AthleteProfileFactory()
        intruder = AthleteProfileFactory()
        response = client.get(_entries_url(profile), **auth_headers(intruder.user))
        assert response.status_code == 404

    def test_unknown_profile_404(self, client):
        user = AthleteProfileFactory().user
        response = client.get(
            "/api/v1/athletes/00000000-0000-0000-0000-000000000001/body-weight/",
            **auth_headers(user),
        )
        assert response.status_code == 404


class TestEntryCreate:
    def test_creates_with_explicit_date(self, client):
        profile = AthleteProfileFactory()
        day = timezone.localdate() - timedelta(days=1)
        response = post_json(
            client,
            _entries_url(profile),
            {"measured_on": day.isoformat(), "weight_kg": "78.40", "notes": "Matin"},
            **auth_headers(profile.user),
        )
        assert response.status_code == 201
        body = response.json()
        assert body["measured_on"] == day.isoformat()
        assert body["weight_kg"] == 78.4  # NOMBRE JSON (coerce_to_string=False)
        assert body["notes"] == "Matin"
        assert WeightEntry.objects.filter(athlete=profile, measured_on=day).exists()

    def test_defaults_to_today(self, client):
        profile = AthleteProfileFactory()
        response = post_json(
            client, _entries_url(profile), {"weight_kg": "78.4"}, **auth_headers(profile.user)
        )
        assert response.status_code == 201
        assert response.json()["measured_on"] == timezone.localdate().isoformat()

    def test_future_date_400(self, client):
        profile = AthleteProfileFactory()
        tomorrow = timezone.localdate() + timedelta(days=1)
        response = post_json(
            client,
            _entries_url(profile),
            {"measured_on": tomorrow.isoformat(), "weight_kg": "78.4"},
            **auth_headers(profile.user),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"

    def test_weight_out_of_range_400(self, client):
        profile = AthleteProfileFactory()
        for value in ("10", "500"):
            response = post_json(
                client, _entries_url(profile), {"weight_kg": value}, **auth_headers(profile.user)
            )
            assert response.status_code == 400, value
            assert response.json()["error"]["code"] == "validation_error"

    def test_duplicate_day_409(self, client):
        profile = AthleteProfileFactory()
        assert (
            post_json(
                client, _entries_url(profile), {"weight_kg": "78.4"}, **auth_headers(profile.user)
            ).status_code
            == 201
        )
        response = post_json(
            client, _entries_url(profile), {"weight_kg": "79"}, **auth_headers(profile.user)
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "entry_exists"

    def test_syncs_profile_weight(self, client):
        profile = AthleteProfileFactory()
        post_json(
            client, _entries_url(profile), {"weight_kg": "78.4"}, **auth_headers(profile.user)
        )
        profile.refresh_from_db()
        assert profile.weight_kg == 78  # ROUND_HALF_UP vers l'entier (champ PositiveIntegerField)

    def test_other_users_profile_404(self, client):
        profile = AthleteProfileFactory()
        intruder = AthleteProfileFactory()
        response = post_json(
            client, _entries_url(profile), {"weight_kg": "78.4"}, **auth_headers(intruder.user)
        )
        assert response.status_code == 404


class TestEntryUpdate:
    def test_updates_weight(self, client):
        profile = AthleteProfileFactory()
        entry = WeightEntryFactory(athlete=profile, weight_kg=Decimal("80"))
        response = client.patch(
            _entries_url(profile) + f"{entry.pk}/",
            data='{"weight_kg": "77.5"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        assert response.json()["weight_kg"] == 77.5

    def test_moves_date_and_conflicts_409(self, client):
        profile = AthleteProfileFactory()
        today = timezone.localdate()
        entry = WeightEntryFactory(
            athlete=profile, measured_on=today - timedelta(days=2), weight_kg=Decimal("80")
        )
        WeightEntryFactory(athlete=profile, measured_on=today, weight_kg=Decimal("78"))
        response = client.patch(
            _entries_url(profile) + f"{entry.pk}/",
            data=f'{{"measured_on": "{today.isoformat()}"}}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "entry_exists"

    def test_syncs_profile_weight_on_update(self, client):
        profile = AthleteProfileFactory()
        entry = WeightEntryFactory(athlete=profile, weight_kg=Decimal("80"))
        client.patch(
            _entries_url(profile) + f"{entry.pk}/",
            data='{"weight_kg": "76.6"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        profile.refresh_from_db()
        assert profile.weight_kg == 77  # 76.6 → ROUND_HALF_UP

    def test_unknown_entry_404(self, client):
        profile = AthleteProfileFactory()
        response = client.patch(
            _entries_url(profile) + "00000000-0000-0000-0000-000000000009/",
            data='{"weight_kg": "77"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 404

    def test_entry_of_another_athlete_404(self, client):
        victim = AthleteProfileFactory()
        entry = WeightEntryFactory(athlete=victim)
        intruder = AthleteProfileFactory()
        response = client.patch(
            _entries_url(victim) + f"{entry.pk}/",
            data='{"weight_kg": "77"}',
            content_type="application/json",
            **auth_headers(intruder.user),
        )
        assert response.status_code == 404


class TestEntryDelete:
    def test_deletes_and_resyncs_profile(self, client):
        profile = AthleteProfileFactory()
        today = timezone.localdate()
        old = WeightEntryFactory(
            athlete=profile, measured_on=today - timedelta(days=7), weight_kg=Decimal("82")
        )
        WeightEntryFactory(athlete=profile, measured_on=today, weight_kg=Decimal("78.4"))
        response = client.delete(_entries_url(profile) + f"{old.pk}/", **auth_headers(profile.user))
        assert response.status_code == 204
        profile.refresh_from_db()
        assert profile.weight_kg == 78  # resynchronisé sur la pesée restante

    def test_keeps_profile_value_when_last_entry_deleted(self, client):
        profile = AthleteProfileFactory()
        entry = WeightEntryFactory(athlete=profile, weight_kg=Decimal("80"))
        client.delete(_entries_url(profile) + f"{entry.pk}/", **auth_headers(profile.user))
        profile.refresh_from_db()
        assert (
            profile.weight_kg is None
        )  # aucune pesée : valeur existante conservée (ici jamais saisie)

    def test_other_users_profile_404(self, client):
        victim = AthleteProfileFactory()
        entry = WeightEntryFactory(athlete=victim)
        intruder = AthleteProfileFactory()
        response = client.delete(
            _entries_url(victim) + f"{entry.pk}/", **auth_headers(intruder.user)
        )
        assert response.status_code == 404
        assert WeightEntry.objects.filter(pk=entry.pk).exists()
