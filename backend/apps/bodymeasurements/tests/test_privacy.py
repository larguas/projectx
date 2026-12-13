"""Intégrations RGPD des mensurations corporelles (feature 17 × feature 14).

- ``delete_account`` : séances de mensurations supprimées sèches (donnée
  personnelle sensible sans conservation légale ; valeurs en cascade) ;
- ``build_export_zip`` : ``body_measurements.json`` (séances + valeurs par
  point) et compteur ``body_measurement_entries`` du manifeste.
"""

import io
import json
import zipfile
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.accounts.tests.factories import DEFAULT_TEST_PASSWORD
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodymeasurements.models import MeasurementEntry, MeasurementValue
from apps.bodymeasurements.tests.factories import (
    MeasurementEntryFactory,
    MeasurementValueFactory,
)
from apps.privacy.services import (
    ACCOUNT_DELETION_CONFIRMATION,
    build_export_zip,
    delete_account,
)


class TestAccountDeletion:
    def test_delete_account_wipes_entries_and_values(self):
        profile = AthleteProfileFactory()
        user = profile.user
        entry = MeasurementEntryFactory(athlete=profile)
        MeasurementValueFactory(entry=entry, site_code="waist", value_cm=Decimal("82.0"))
        MeasurementValueFactory(entry=entry, site_code="neck", value_cm=Decimal("38.5"))
        MeasurementEntryFactory(
            athlete=profile, measured_on=timezone.localdate() - timedelta(days=7)
        )

        delete_account(
            user,
            password=DEFAULT_TEST_PASSWORD,
            confirmation=ACCOUNT_DELETION_CONFIRMATION,
        )

        assert MeasurementEntry.objects.count() == 0
        assert MeasurementValue.objects.count() == 0  # cascade.

    def test_delete_account_leaves_other_athletes_untouched(self):
        mine = AthleteProfileFactory()
        other = AthleteProfileFactory()
        MeasurementEntryFactory(athlete=mine)
        other_entry = MeasurementEntryFactory(athlete=other)
        MeasurementValueFactory(entry=other_entry, site_code="waist")

        delete_account(
            mine.user,
            password=DEFAULT_TEST_PASSWORD,
            confirmation=ACCOUNT_DELETION_CONFIRMATION,
        )

        assert MeasurementEntry.objects.filter(athlete=other).count() == 1
        assert MeasurementValue.objects.filter(entry=other_entry).count() == 1


class TestExport:
    def test_export_includes_body_measurements(self):
        profile = AthleteProfileFactory()
        user = profile.user
        entry = MeasurementEntryFactory(athlete=profile, notes="Prise initiale")
        MeasurementValueFactory(entry=entry, site_code="waist", value_cm=Decimal("82.0"))
        MeasurementValueFactory(entry=entry, site_code="neck", value_cm=Decimal("38.5"))
        MeasurementValueFactory(
            entry=entry, site_code="biceps", side="right", value_cm=Decimal("35.0")
        )

        data = build_export_zip(user)
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            names = zf.namelist()
            assert "body_measurements.json" in names
            payload = json.loads(zf.read("body_measurements.json"))
            manifest = json.loads(zf.read("manifest.json"))

        assert manifest["counts"]["body_measurement_entries"] == 1
        assert len(payload["entries"]) == 1
        exported = payload["entries"][0]
        assert exported["athlete_id"] == str(profile.pk)
        assert exported["notes"] == "Prise initiale"
        # Les valeurs sont exposées (code + côté + cm en nombre) : le côté
        # bilatéral est conservé (tronc : chaîne vide).
        triples = {
            (value["site_code"], value["side"]): value["value_cm"] for value in exported["values"]
        }
        assert triples == {
            ("waist", ""): 82.0,
            ("neck", ""): 38.5,
            ("biceps", "right"): 35.0,
        }

    def test_export_empty_body_measurements(self):
        user = AthleteProfileFactory().user
        data = build_export_zip(user)
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            payload = json.loads(zf.read("body_measurements.json"))
            manifest = json.loads(zf.read("manifest.json"))
        assert payload == {"entries": []}
        assert manifest["counts"]["body_measurement_entries"] == 0
