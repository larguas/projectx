"""Seed du catalogue : le modèle ``MyoWare 2.0 Wireless Shield`` (capteur de test).

Choix documenté — migration de données plutôt que fixture (même convention que
``0002_seed_prototype_v1`` et ``0003_seed_imu_model``) :

- le relay (feature P16, capteur **TEMPORAIRE** MyoWare 2.0 Wireless Shield,
  DEV-23387 — cf. ``desktop/sensor-relay/docs/P16-capture-myo-ware.md``) résout
  un modèle du catalogue par correspondance exacte puis normalisée (casse et
  séparateurs ignorés) entre le ``code`` du profil (``myoware_2_0``) et le
  ``name`` ou l'``id`` des entrées du catalogue ; sans entrée correspondante,
  l'enregistrement du capteur backend est **refusé** (aucun modèle n'est
  inventé) ;
- la convention de nommage reste alignée sur les modèles existants : le nom
  « MyoWare 2.0 » normalise en ``myoware20``, identique à la normalisation de
  ``myoware_2_0`` (casse/séparateurs ignorés) — le pont de résolution marche ;
- idempotente : ``get_or_create`` sur ``(manufacturer, name)``, couple protégé
  par la contrainte d'unicité ``unique_device_model_manufacturer_name``.

Les ``capabilities`` reprennent les valeurs du profil temporaire
(``adapters/profiles/myoware_2_0.toml``) : **1 canal, 50 Hz (hypothèse non
mesurée), 32 bits** — ajuster dès la première mesure réelle (``sensors dump``).
« myoware_2_0 » est un capteur de test : ce modèle sera remplacé par celui du
capteur maison dès que ce dernier existe.
"""

from django.db import migrations


def seed_myoware_2_0(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    DeviceModel.objects.get_or_create(
        manufacturer="SparkFun",
        name="MyoWare 2.0",
        defaults={
            "protocol_version": 1,
            "connection_types": ["ble"],
            "capabilities": {
                "emg_channels_max": 1,
                "imu": False,
                "sample_rates": [50],
                "resolution_bits": 32,
            },
        },
    )


def remove_myoware_2_0(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    DeviceModel.objects.filter(manufacturer="SparkFun", name="MyoWare 2.0").delete()


class Migration(migrations.Migration):
    dependencies = [
        ("devices", "0003_seed_imu_model"),
    ]

    operations = [
        migrations.RunPython(seed_myoware_2_0, remove_myoware_2_0),
    ]
