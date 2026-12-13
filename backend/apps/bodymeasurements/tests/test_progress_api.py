"""Tests du suivi — ``GET .../body-measurements/progress/`` (feature 17)."""

from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodymeasurements.tests.factories import (
    MeasurementEntryFactory,
    MeasurementValueFactory,
)


def _progress_url(profile) -> str:
    return f"/api/v1/athletes/{profile.pk}/body-measurements/progress/"


class TestProgress:
    def test_anonymous_refused(self, client):
        profile = AthleteProfileFactory()
        assert client.get(_progress_url(profile)).status_code == 401

    def test_empty_profile(self, client):
        profile = AthleteProfileFactory()
        response = client.get(_progress_url(profile), **auth_headers(profile.user))
        assert response.status_code == 200
        data = response.json()
        # (le middleware injecte ``server_time`` dans toute réponse JSON.)
        assert data["session_count"] == 0
        assert data["last_measured_on"] is None
        assert data["sites"] == []

    def test_series_with_delta(self, client):
        profile = AthleteProfileFactory()
        day = timezone.localdate() - timedelta(days=28)
        first = MeasurementEntryFactory(athlete=profile, measured_on=day)
        MeasurementValueFactory(entry=first, site_code="waist", value_cm=Decimal("85.0"))
        last = MeasurementEntryFactory(athlete=profile, measured_on=timezone.localdate())
        MeasurementValueFactory(entry=last, site_code="waist", value_cm=Decimal("82.0"))

        response = client.get(_progress_url(profile), **auth_headers(profile.user))
        assert response.status_code == 200
        data = response.json()
        assert data["session_count"] == 2
        assert data["last_measured_on"] == timezone.localdate().isoformat()
        assert len(data["sites"]) == 1
        site = data["sites"][0]
        assert site["site_code"] == "waist"
        assert site["sessions"] == 2
        assert site["latest_cm"] == 82.0
        assert site["latest_on"] == timezone.localdate().isoformat()
        assert site["delta_cm"] == -3.0  # 82.0 − 85.0.
        assert [point["value_cm"] for point in site["points"]] == [85.0, 82.0]
        assert [point["date"] for point in site["points"]] == [
            day.isoformat(),
            timezone.localdate().isoformat(),
        ]

    def test_single_session_has_null_delta(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        MeasurementValueFactory(entry=entry, site_code="neck", value_cm=Decimal("38.0"))
        response = client.get(_progress_url(profile), **auth_headers(profile.user))
        site = response.json()["sites"][0]
        assert site["delta_cm"] is None
        assert site["sessions"] == 1

    def test_sites_in_catalog_order_and_only_with_data(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        # Données dans le désordre du catalogue (calf=9, hip=8, neck=1).
        MeasurementValueFactory(
            entry=entry, site_code="calf", side="right", value_cm=Decimal("38.0")
        )
        MeasurementValueFactory(entry=entry, site_code="hip", value_cm=Decimal("97.0"))
        MeasurementValueFactory(entry=entry, site_code="neck", value_cm=Decimal("38.5"))
        response = client.get(_progress_url(profile), **auth_headers(profile.user))
        codes = [site["site_code"] for site in response.json()["sites"]]
        # Ordre du catalogue : neck (1), hip (8), calf (9) — et uniquement
        # les points avec données (pas de chest/waist/…).
        assert codes == ["neck", "hip", "calf"]

    def test_bilateral_site_has_one_series_per_side(self, client):
        profile = AthleteProfileFactory()
        day = timezone.localdate() - timedelta(days=21)
        first = MeasurementEntryFactory(athlete=profile, measured_on=day)
        MeasurementValueFactory(
            entry=first, site_code="biceps", side="left", value_cm=Decimal("33.0")
        )
        MeasurementValueFactory(
            entry=first, site_code="biceps", side="right", value_cm=Decimal("34.0")
        )
        last = MeasurementEntryFactory(athlete=profile)
        MeasurementValueFactory(
            entry=last, site_code="biceps", side="left", value_cm=Decimal("33.5")
        )
        MeasurementValueFactory(
            entry=last, site_code="biceps", side="right", value_cm=Decimal("34.5")
        )

        response = client.get(_progress_url(profile), **auth_headers(profile.user))
        sites = response.json()["sites"]
        # Chaque côté a sa PROPRE série (et son propre delta) — ordre canonique
        # gauche puis droite.
        assert [(site["site_code"], site["side"]) for site in sites] == [
            ("biceps", "left"),
            ("biceps", "right"),
        ]
        left, right = sites
        assert left["delta_cm"] == 0.5  # 33.5 − 33.0.
        assert right["delta_cm"] == 0.5  # 34.5 − 34.0.
        assert [point["value_cm"] for point in left["points"]] == [33.0, 33.5]
        assert left["sessions"] == 2 and right["sessions"] == 2

    def test_trunk_series_has_empty_side(self, client):
        profile = AthleteProfileFactory()
        entry = MeasurementEntryFactory(athlete=profile)
        MeasurementValueFactory(entry=entry, site_code="waist", value_cm=Decimal("82.0"))
        response = client.get(_progress_url(profile), **auth_headers(profile.user))
        site = response.json()["sites"][0]
        assert site["site_code"] == "waist"
        assert site["side"] == ""  # tronc : pas de côté.

    def test_partial_sessions_counted_globally(self, client):
        profile = AthleteProfileFactory()
        day = timezone.localdate() - timedelta(days=7)
        first = MeasurementEntryFactory(athlete=profile, measured_on=day)
        MeasurementValueFactory(entry=first, site_code="waist", value_cm=Decimal("85.0"))
        second = MeasurementEntryFactory(athlete=profile)
        MeasurementValueFactory(entry=second, site_code="neck", value_cm=Decimal("38.0"))
        response = client.get(_progress_url(profile), **auth_headers(profile.user))
        data = response.json()
        assert data["session_count"] == 2  # portée globale (séances partielles).
        waist = next(site for site in data["sites"] if site["site_code"] == "waist")
        assert waist["sessions"] == 1
        assert waist["delta_cm"] is None

    def test_other_users_profile_is_404(self, client):
        profile = AthleteProfileFactory()
        stranger = AthleteProfileFactory()
        response = client.get(_progress_url(profile), **auth_headers(stranger.user))
        assert response.status_code == 404
