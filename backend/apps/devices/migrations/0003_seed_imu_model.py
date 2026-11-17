"""Seed du catalogue : un modèle IMU-capable ``imu_v1`` (feature 07).

Choix documenté — migration de données plutôt que fixture (même convention
que ``0002_seed_prototype_v1``) :

- le seul modèle seedé par la feature 04 (``prototype_v1``) porte
  ``capabilities.imu = False`` ; or le protocole v1.0 et la référence
  ``tests/data/sample_emg_imu.npz`` couvrent aussi les flux IMU, et
  ``_check_device_capabilities`` (feature 06) refuse tout canal ``imu_*``
  sur un modèle sans IMU. Le simulateur (feature 07) et le test de charge
  ont donc besoin d'un modèle IMU-capable dans le catalogue ;
- le catalogue est géré en admin (lecture seule via l'API publique) : une
  migration de données est le seul point d'entrée disponible — les valeurs
  seront ajustées sur le vrai capteur lors du spike matériel ;
- idempotente : ``get_or_create`` sur ``(manufacturer, name)``.

Les fréquences incluent 50/100 Hz (IMU typique — la référence utilise
100 Hz) en plus des fréquences EMG de ``prototype_v1``.
"""

from django.db import migrations


def seed_imu_v1(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    DeviceModel.objects.get_or_create(
        manufacturer="EMG",
        name="imu_v1",
        defaults={
            "protocol_version": 1,
            "connection_types": ["ble"],
            "capabilities": {
                "emg_channels_max": 8,
                "imu": True,
                "sample_rates": [50, 100, 250, 500, 1000],
                "resolution_bits": 16,
            },
        },
    )


def remove_imu_v1(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    DeviceModel.objects.filter(manufacturer="EMG", name="imu_v1").delete()


class Migration(migrations.Migration):
    dependencies = [
        ("devices", "0002_seed_prototype_v1"),
    ]

    operations = [
        migrations.RunPython(seed_imu_v1, remove_imu_v1),
    ]
