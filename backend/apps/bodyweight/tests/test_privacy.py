"""Intégrations RGPD du suivi pondéral (feature 15 × feature 14).

- ``delete_account`` : pesées et plans supprimés sèche (donnée personnelle
  sensible sans conservation légale) ;
- ``build_export_zip`` : ``body_weight.json`` (plans + pesées) et compteur
  ``body_weight_entries`` du manifeste.
"""

import io
import json
import zipfile
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.accounts.tests.factories import DEFAULT_TEST_PASSWORD
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodyweight.models import WeightEntry, WeightPlan
from apps.bodyweight.tests.factories import WeightEntryFactory, WeightPlanFactory
from apps.privacy.services import (
    ACCOUNT_DELETION_CONFIRMATION,
    build_export_zip,
    delete_account,
)


class TestAccountDeletion:
    def test_delete_account_wipes_entries_and_plans(self):
        profile = AthleteProfileFactory()
        user = profile.user
        WeightEntryFactory(athlete=profile, weight_kg=Decimal("80"))
        WeightEntryFactory(
            athlete=profile,
            measured_on=timezone.localdate() - timedelta(days=1),
            weight_kg=Decimal("79"),
        )
        WeightPlanFactory(athlete=profile, target_weight_kg=Decimal("75"))

        delete_account(
            user,
            password=DEFAULT_TEST_PASSWORD,
            confirmation=ACCOUNT_DELETION_CONFIRMATION,
        )

        assert WeightEntry.objects.count() == 0
        assert WeightPlan.objects.count() == 0

    def test_delete_account_leaves_other_athletes_untouched(self):
        mine = AthleteProfileFactory()
        other = AthleteProfileFactory()
        WeightEntryFactory(athlete=mine, weight_kg=Decimal("80"))
        WeightEntryFactory(athlete=other, weight_kg=Decimal("90"))

        delete_account(
            mine.user,
            password=DEFAULT_TEST_PASSWORD,
            confirmation=ACCOUNT_DELETION_CONFIRMATION,
        )

        assert WeightEntry.objects.filter(athlete=other).count() == 1


class TestExport:
    def test_export_includes_body_weight(self):
        profile = AthleteProfileFactory()
        user = profile.user
        WeightEntryFactory(athlete=profile, weight_kg=Decimal("78.4"), notes="Matin")
        WeightPlanFactory(athlete=profile, target_weight_kg=Decimal("75"), frequency="monthly")

        data = build_export_zip(user)
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = zf.namelist()
            assert "body_weight.json" in names
            payload = json.loads(zf.read("body_weight.json"))
            manifest = json.loads(zf.read("manifest.json"))

        assert manifest["counts"]["body_weight_entries"] == 1
        assert len(payload["entries"]) == 1
        entry = payload["entries"][0]
        assert entry["athlete_id"] == str(profile.pk)
        assert entry["weight_kg"] == 78.4
        assert entry["notes"] == "Matin"
        assert len(payload["plans"]) == 1
        plan = payload["plans"][0]
        assert plan["target_weight_kg"] == 75.0
        assert plan["frequency"] == "monthly"

    def test_export_empty_body_weight(self):
        user = AthleteProfileFactory().user
        data = build_export_zip(user)
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            payload = json.loads(zf.read("body_weight.json"))
            manifest = json.loads(zf.read("manifest.json"))
        assert payload == {"plans": [], "entries": []}
        assert manifest["counts"]["body_weight_entries"] == 0
