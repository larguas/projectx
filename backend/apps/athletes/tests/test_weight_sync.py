"""Synchronisation champ poids du profil ↔ pesées (features 03 + 15).

Le champ « poids » du profil sportif alimente le suivi pondéral : une
première saisie crée la pesée du jour (la section « Poids » se remplit
sans double saisie), une saisie modifiée met à jour la pesée du jour.
La synchronisation inverse (pesée → profil) est testée côté bodyweight.
"""

import json
from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.athletes.models import AthleteProfile
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodyweight.models import WeightEntry
from apps.bodyweight.tests.factories import WeightEntryFactory

TODAY = timezone.localdate()


def patch_json(client, url: str, payload: dict, **extra):
    """PATCH JSON via le client de test Django (``**extra`` : en-têtes HTTP)."""
    return client.patch(url, data=json.dumps(payload), content_type="application/json", **extra)


class TestCreateProfileWeightSync:
    def test_creation_with_weight_creates_today_entry(self, client):
        owner = UserFactory()
        response = post_json(
            client,
            "/api/v1/athletes/",
            {"date_of_birth": "1992-03-10", "weight_kg": 80},
            **auth_headers(owner),
        )
        assert response.status_code == 201, response.data
        profile = AthleteProfile.objects.get(user=owner)
        entry = WeightEntry.objects.get(athlete=profile)
        assert entry.measured_on == TODAY
        assert entry.weight_kg == 80  # Decimal("80.00") == 80
        # Le profil reste à jour (même valeur — champ entier du profil).
        profile.refresh_from_db()
        assert profile.weight_kg == 80

    def test_creation_without_weight_creates_no_entry(self, client):
        owner = UserFactory()
        response = post_json(
            client,
            "/api/v1/athletes/",
            {"date_of_birth": "1992-03-10"},
            **auth_headers(owner),
        )
        assert response.status_code == 201, response.data
        profile = AthleteProfile.objects.get(user=owner)
        assert not WeightEntry.objects.filter(athlete=profile).exists()

    def test_creation_with_out_of_range_weight_keeps_profile(self, client):
        # 10 kg : plausible pour le profil (borne création 1–500) mais hors
        # bornes de pesée (20–400) — le profil la conserve, aucune pesée.
        owner = UserFactory()
        response = post_json(
            client,
            "/api/v1/athletes/",
            {"date_of_birth": "1992-03-10", "weight_kg": 10},
            **auth_headers(owner),
        )
        assert response.status_code == 201, response.data
        profile = AthleteProfile.objects.get(user=owner)
        assert profile.weight_kg == 10
        assert not WeightEntry.objects.filter(athlete=profile).exists()


class TestUpdateProfileWeightSync:
    def test_first_weight_creates_today_entry(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)  # sans poids, sans pesée
        response = patch_json(
            client,
            f"/api/v1/athletes/{profile.pk}/",
            {"weight_kg": 78},
            **auth_headers(owner),
        )
        assert response.status_code == 200, response.data
        entry = WeightEntry.objects.get(athlete=profile)
        assert entry.measured_on == TODAY
        assert entry.weight_kg == 78

    def test_changed_weight_updates_today_entry(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner, weight_kg=75)
        entry = WeightEntryFactory(athlete=profile, weight_kg=75, notes="Matin")
        response = patch_json(
            client,
            f"/api/v1/athletes/{profile.pk}/",
            {"weight_kg": 80},
            **auth_headers(owner),
        )
        assert response.status_code == 200, response.data
        entry.refresh_from_db()
        assert entry.weight_kg == 80
        assert entry.notes == "Matin"  # les notes sont préservées

    def test_changed_weight_creates_entry_when_today_has_none(self, client):
        # Dernière pesée il y a 3 jours ; le poids change → pesée du jour créée.
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner, weight_kg=75)
        WeightEntryFactory(
            athlete=profile,
            measured_on=TODAY - timedelta(days=3),
            weight_kg=75,
        )
        response = patch_json(
            client,
            f"/api/v1/athletes/{profile.pk}/",
            {"weight_kg": 80},
            **auth_headers(owner),
        )
        assert response.status_code == 200, response.data
        assert WeightEntry.objects.filter(athlete=profile, measured_on=TODAY).exists()
        assert WeightEntry.objects.filter(athlete=profile).count() == 2

    def test_unchanged_weight_creates_no_entry(self, client):
        # Le formulaire profil envoie toujours le jeu complet : une
        # sauvegarde sans changement de poids n'est pas une nouvelle pesée.
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner, weight_kg=78)
        response = patch_json(
            client,
            f"/api/v1/athletes/{profile.pk}/",
            {"weight_kg": 78, "sport": "Triathlon"},
            **auth_headers(owner),
        )
        assert response.status_code == 200, response.data
        profile.refresh_from_db()
        assert profile.sport == "Triathlon"
        assert not WeightEntry.objects.filter(athlete=profile).exists()

    def test_out_of_range_weight_keeps_profile_without_entry(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = patch_json(
            client,
            f"/api/v1/athletes/{profile.pk}/",
            {"weight_kg": 10},
            **auth_headers(owner),
        )
        assert response.status_code == 200, response.data
        profile.refresh_from_db()
        assert profile.weight_kg == 10
        assert not WeightEntry.objects.filter(athlete=profile).exists()

    def test_cleared_weight_creates_no_entry(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner, weight_kg=78)
        response = patch_json(
            client,
            f"/api/v1/athletes/{profile.pk}/",
            {"weight_kg": None},
            **auth_headers(owner),
        )
        assert response.status_code == 200, response.data
        profile.refresh_from_db()
        assert profile.weight_kg is None
        assert not WeightEntry.objects.filter(athlete=profile).exists()

    def test_other_fields_only_no_entry(self, client):
        # Le champ poids n'est pas dans la charge utile : aucune pesée.
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = patch_json(
            client,
            f"/api/v1/athletes/{profile.pk}/",
            {"sport": "Natation"},
            **auth_headers(owner),
        )
        assert response.status_code == 200, response.data
        assert not WeightEntry.objects.filter(athlete=profile).exists()
