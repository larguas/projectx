"""Tests du catalogue des points — ``GET .../body-measurements/sites/`` (feature 17)."""

from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodymeasurements.sites import MEASUREMENT_SITES, bilateral_codes


def _sites_url(profile) -> str:
    return f"/api/v1/athletes/{profile.pk}/body-measurements/sites/"


class TestSiteCatalog:
    def test_anonymous_refused(self, client):
        profile = AthleteProfileFactory()
        assert client.get(_sites_url(profile)).status_code == 401

    def test_lists_catalog_in_display_order(self, client):
        profile = AthleteProfileFactory()
        response = client.get(_sites_url(profile), **auth_headers(profile.user))
        assert response.status_code == 200
        data = response.json()
        assert len(data) == len(MEASUREMENT_SITES)
        assert [site["code"] for site in data] == [site.code for site in MEASUREMENT_SITES]
        assert [site["order"] for site in data] == sorted(site["order"] for site in data)

    def test_site_shape(self, client):
        profile = AthleteProfileFactory()
        response = client.get(_sites_url(profile), **auth_headers(profile.user))
        site = response.json()[0]
        assert set(site) == {
            "code",
            "label_fr",
            "label_en",
            "hint_fr",
            "hint_en",
            "view",
            "bilateral",
            "order",
        }
        assert site["view"] in ("front", "back")
        # Aucune borne exposée : la saisie est libre.
        assert "min_cm" not in site and "max_cm" not in site

    def test_codes_unique_and_views_valid(self):
        codes = [site.code for site in MEASUREMENT_SITES]
        assert len(codes) == len(set(codes))
        assert all(site.view in ("front", "back") for site in MEASUREMENT_SITES)
        # Points bilatéraux = membres (bras + jambes) ; le tronc est unique.
        assert set(bilateral_codes()) == {"biceps", "forearm", "wrist", "thigh", "calf"}

    def test_other_users_profile_is_404(self, client):
        profile = AthleteProfileFactory()
        stranger = AthleteProfileFactory()
        response = client.get(_sites_url(profile), **auth_headers(stranger.user))
        assert response.status_code == 404

    def test_unknown_profile_is_404(self, client):
        profile = AthleteProfileFactory()
        response = client.get(
            "/api/v1/athletes/00000000-0000-0000-0000-000000000000/body-measurements/sites/",
            **auth_headers(profile.user),
        )
        assert response.status_code == 404
