"""Mise à jour du catalogue : le débit mesuré du MyoWare 2.0 (50 Hz → 331 Hz).

Contexte : la migration ``0004_seed_myoware_2_0`` a inséré le modèle de test
avec ``sample_rates: [50]`` (hypothèse non mesurée). La mesure réelle
(2026-12-04, capture relay, ~10 600 trames / 10 s → ~331 trames/s ; fenêtre
45 s : 320–345 Hz observés) fixe le débit à **331 Hz**. La migration ``0004``
est appliquée : elle n'est pas éditée — cette migration de suivi la corrige.

Idempotente : si le modèle n'existe pas ou n'a plus ``[50]``, rien n'est fait.
"""

from django.db import migrations


def update_rate_331(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    model = DeviceModel.objects.filter(manufacturer="SparkFun", name="MyoWare 2.0").first()
    if model is None:
        return
    caps = dict(model.capabilities or {})
    if caps.get("sample_rates") == [331]:
        return
    caps["sample_rates"] = [331]
    model.capabilities = caps
    model.save(update_fields=["capabilities", "updated_at"])


def revert_rate_50(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    model = DeviceModel.objects.filter(manufacturer="SparkFun", name="MyoWare 2.0").first()
    if model is None:
        return
    caps = dict(model.capabilities or {})
    caps["sample_rates"] = [50]
    model.capabilities = caps
    model.save(update_fields=["capabilities", "updated_at"])


class Migration(migrations.Migration):
    dependencies = [
        ("devices", "0004_seed_myoware_2_0"),
    ]

    operations = [
        migrations.RunPython(update_rate_331, revert_rate_50),
    ]
