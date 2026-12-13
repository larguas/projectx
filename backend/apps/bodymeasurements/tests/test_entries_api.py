"""Tests REST des séances — ``/api/v1/athletes/{id}/body-measurements/`` (feature 17)."""

from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.accounts.tests.helpers import auth_headers, post_json
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodymeasurements.models import MeasurementEntry, MeasurementValue
from apps.bodymeasurements.tests.factories import (
    MeasurementEntryFactory,
    MeasurementValueFactory,
)


def _entries_url(profile) -> str:
    return f"/api/v1/athletes/{profile.pk}/body-measurements/"


def _entry_url(profile, entry) -> str:
    return f"{_entries_url(profile)}{entry.pk}/"


def _create_payload(values=None, **extra) -> dict:
    # ``values is None`` (et non ``values or ...``) : la liste VIDE doit
    # traverser tel quel pour tester le refus.
    payload: dict = {
        "values": [
            {"site_code": "waist", "value_cm": "82.0"},
            {"site_code": "neck", "value_cm": "38.5"},
        ]
    }
    if values is not None:
        payload["values"] = values
    payload.update(extra)
    return payload


class TestEntryList:
    def test_anonymous_refused(self, client):
        profile = AthleteProfileFactory()
        assert client.get(_entries_url(profile)).status_code == 401

    def test_lists_own_entries_newest_first_with_values(self, client):
        profile = AthleteProfileFactory()
        today = timezone.localdate()
        old = MeasurementEntryFactory(
            athlete=profile, measured_on=today - timedelta(days=14), notes="avant"
        )
        MeasurementValueFactory(entry=old, site_code="waist", value_cm=Decimal("85.0"))
        new = MeasurementEntryFactory(athlete=profile, measured_on=today)
        MeasurementValueFactory(entry=new, site_code="waist", value_cm=Decimal("82.5"))
        MeasurementValueFactory(entry=new, site_code="hip", value_cm=Decimal("98.0"))

        response = client.get(_entries_url(profile), **auth_headers(profile.user))
        assert response.status_code == 200
        results = response.json()["results"]
        assert [item["id"] for item in results] == [str(new.pk), str(old.pk)]
        # Valeurs triées par ordre du catalogue (neck < waist dans le catalogue).
        waist = next(v for v in results[0]["values"] if v["site_code"] == "waist")
        assert waist["value_cm"] == 82.5
        assert isinstance(results[0]["values"][0]["value_cm"], (int, float))

    def test_filters_from_to(self, client):
        profile = AthleteProfileFactory()
        day = timezone.localdate() - timedelta(days=20)
        first = MeasurementEntryFactory(athlete=profile, measured_on=day)
        middle = MeasurementEntryFactory(athlete=profile, measured_on=day + timedelta(days=10))
        MeasurementEntryFactory(athlete=profile, measured_on=day + timedelta(days=20))

        window = (day + timedelta(days=10)).isoformat()
        response = client.get(
            _entries_url(profile) + f"?from={day.isoformat()}&to={window}",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        # Bornes incluses : day et middle (day+10) dans la fenêtre, day+20 hors.
        assert [item["id"] for item in response.json()["results"]] == [
            str(middle.pk),
            str(first.pk),
        ]

    def test_invalid_from_is_400(self, client):
        profile = AthleteProfileFactory()
        response = client.get(
            _entries_url(profile) + "?from=pas-une-date", **auth_headers(profile.user)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"

    def test_other_users_profile_is_404(self, client):
        profile = AthleteProfileFactory()
        stranger = AthleteProfileFactory()
        response = client.get(_entries_url(profile), **auth_headers(stranger.user))
        assert response.status_code == 404


class TestEntryCreate:
    def test_creates_entry_with_values(self, client):
        profile = AthleteProfileFactory()
        day = timezone.localdate() - timedelta(days=1)
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(measured_on=day.isoformat(), notes="séance initiale"),
            **auth_headers(profile.user),
        )
        assert response.status_code == 201
        data = response.json()
        assert data["measured_on"] == day.isoformat()
        assert data["notes"] == "séance initiale"
        codes = [value["site_code"] for value in data["values"]]
        # Tri par ordre du catalogue : neck (1) avant waist (3).
        assert codes == ["neck", "waist"]
        entry = MeasurementEntry.objects.get(pk=data["id"])
        assert entry.values.count() == 2

    def test_measured_on_defaults_to_today(self, client):
        profile = AthleteProfileFactory()
        response = post_json(
            client, _entries_url(profile), _create_payload(), **auth_headers(profile.user)
        )
        assert response.status_code == 201
        assert response.json()["measured_on"] == timezone.localdate().isoformat()

    def test_future_date_rejected(self, client):
        profile = AthleteProfileFactory()
        tomorrow = timezone.localdate() + timedelta(days=1)
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(measured_on=tomorrow.isoformat()),
            **auth_headers(profile.user),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"

    def test_same_day_twice_is_409(self, client):
        profile = AthleteProfileFactory()
        first = post_json(
            client, _entries_url(profile), _create_payload(), **auth_headers(profile.user)
        )
        assert first.status_code == 201
        second = post_json(
            client, _entries_url(profile), _create_payload(), **auth_headers(profile.user)
        )
        assert second.status_code == 409
        assert second.json()["error"]["code"] == "entry_exists"

    def test_empty_values_rejected(self, client):
        profile = AthleteProfileFactory()
        response = post_json(
            client, _entries_url(profile), _create_payload(values=[]), **auth_headers(profile.user)
        )
        assert response.status_code == 400

    def test_unknown_site_code_rejected(self, client):
        profile = AthleteProfileFactory()
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(values=[{"site_code": "genou", "value_cm": "40.0"}]),
            **auth_headers(profile.user),
        )
        assert response.status_code == 400

    def test_duplicate_site_code_rejected(self, client):
        profile = AthleteProfileFactory()
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(
                values=[
                    {"site_code": "waist", "value_cm": "82.0"},
                    {"site_code": "waist", "value_cm": "83.0"},
                ]
            ),
            **auth_headers(profile.user),
        )
        assert response.status_code == 400

    def test_no_bounds_enforced(self, client):
        profile = AthleteProfileFactory()
        # Saisie LIBRE : aucune borne par point ni globale — 250 cm passe.
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(values=[{"site_code": "waist", "value_cm": "250.0"}]),
            **auth_headers(profile.user),
        )
        assert response.status_code == 201
        assert response.json()["values"][0]["value_cm"] == 250.0

    def test_bilateral_site_requires_side(self, client):
        profile = AthleteProfileFactory()
        # Le biceps est bilatéral : sans côté, la valeur est refusée.
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(values=[{"site_code": "biceps", "value_cm": "35.0"}]),
            **auth_headers(profile.user),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"

    def test_bilateral_side_invalid_rejected(self, client):
        profile = AthleteProfileFactory()
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(values=[{"site_code": "biceps", "side": "middle", "value_cm": "35.0"}]),
            **auth_headers(profile.user),
        )
        assert response.status_code == 400

    def test_trunk_site_rejects_side(self, client):
        profile = AthleteProfileFactory()
        # La taille (tronc) se mesure sans côté.
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(values=[{"site_code": "waist", "side": "right", "value_cm": "82.0"}]),
            **auth_headers(profile.user),
        )
        assert response.status_code == 400

    def test_bilateral_both_sides_accepted(self, client):
        profile = AthleteProfileFactory()
        # Un côté = une valeur : gauche et droite stockées séparément.
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(
                values=[
                    {"site_code": "biceps", "side": "left", "value_cm": "34.0"},
                    {"site_code": "biceps", "side": "right", "value_cm": "35.0"},
                ]
            ),
            **auth_headers(profile.user),
        )
        assert response.status_code == 201
        biceps = [v for v in response.json()["values"] if v["site_code"] == "biceps"]
        # Ordre canonique : gauche puis droite.
        assert [(v["side"], v["value_cm"]) for v in biceps] == [
            ("left", 34.0),
            ("right", 35.0),
        ]

    def test_bilateral_duplicate_side_rejected(self, client):
        profile = AthleteProfileFactory()
        response = post_json(
            client,
            _entries_url(profile),
            _create_payload(
                values=[
                    {"site_code": "biceps", "side": "right", "value_cm": "34.0"},
                    {"site_code": "biceps", "side": "right", "value_cm": "35.0"},
                ]
            ),
            **auth_headers(profile.user),
        )
        assert response.status_code == 400

    def test_other_users_profile_is_404(self, client):
        profile = AthleteProfileFactory()
        stranger = AthleteProfileFactory()
        response = post_json(
            client, _entries_url(profile), _create_payload(), **auth_headers(stranger.user)
        )
        assert response.status_code == 404


class TestEntryDetail:
    def test_retrieve_own_entry(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        MeasurementValueFactory(entry=entry, site_code="chest", value_cm=Decimal("96.0"))
        response = client.get(_entry_url(profile, entry), **auth_headers(profile.user))
        assert response.status_code == 200
        # Tronc : pas de côté (chaîne vide).
        assert response.json()["values"] == [{"site_code": "chest", "side": "", "value_cm": 96.0}]

    def test_retrieve_other_users_entry_is_404(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        stranger = AthleteProfileFactory()
        response = client.get(_entry_url(stranger, entry), **auth_headers(stranger.user))
        assert response.status_code == 404

    def test_patch_notes(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        response = client.patch(
            _entry_url(profile, entry),
            data='{"notes": "matin à jeun"}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        assert response.json()["notes"] == "matin à jeun"
        entry.refresh_from_db()
        assert entry.notes == "matin à jeun"

    def test_patch_values_replaces_completely(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        MeasurementValueFactory(entry=entry, site_code="waist", value_cm=Decimal("85.0"))
        MeasurementValueFactory(entry=entry, site_code="neck", value_cm=Decimal("40.0"))
        response = client.patch(
            _entry_url(profile, entry),
            data='{"values": [{"site_code": "calf", "side": "right", "value_cm": "39.5"}]}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 200
        codes = [value["site_code"] for value in response.json()["values"]]
        assert codes == ["calf"]  # remplacement complet : waist/neck partis.
        assert entry.values.count() == 1

    def test_patch_date_clash_is_409(self, client):
        profile = AthleteProfileFactory()
        today = timezone.localdate()
        entry = MeasurementEntryFactory(athlete=profile, measured_on=today - timedelta(days=7))
        MeasurementEntryFactory(athlete=profile, measured_on=today)
        response = client.patch(
            _entry_url(profile, entry),
            data=f'{{"measured_on": "{today.isoformat()}"}}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "entry_exists"

    def test_patch_invalid_side_rejected(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        # Le cou (tronc) porte de côté — la valeur est refusée, rien n'est écrit.
        response = client.patch(
            _entry_url(profile, entry),
            data='{"values": [{"site_code": "neck", "side": "left", "value_cm": "38.0"}]}',
            content_type="application/json",
            **auth_headers(profile.user),
        )
        assert response.status_code == 400
        entry.refresh_from_db()
        assert entry.values.count() == 0

    def test_delete_entry(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        value = MeasurementValueFactory(entry=entry)
        response = client.delete(_entry_url(profile, entry), **auth_headers(profile.user))
        assert response.status_code == 204
        assert not MeasurementEntry.objects.filter(pk=entry.pk).exists()
        assert not MeasurementValue.objects.filter(pk=value.pk).exists()  # cascade.

    def test_delete_other_users_entry_is_404(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        stranger = AthleteProfileFactory()
        response = client.delete(_entry_url(stranger, entry), **auth_headers(stranger.user))
        assert response.status_code == 404
