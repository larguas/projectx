"""Seed du catalogue : le modèle ``MyoX`` (capteur maison sEMG 2 canaux + IMU).

Choix documenté — migration de données plutôt que fixture (même convention que
``0002_seed_prototype_v1``, ``0003_seed_imu_model`` et ``0004_seed_myoware_2_0``) :

- le relay intègre le capteur maison **MyoX** (sEMG 2 canaux + IMU 6 axes, BLE —
  cf. ``hardware/docs/SENSOR-WIRE.md`` et ``desktop/sensor-relay/src/adapters.rs``)
  sous le ``model_code`` de profil ``myox`` ; il résout un modèle du catalogue par
  correspondance exacte puis normalisée (casse et séparateurs ignorés) entre ce
  ``code`` et le ``name`` ou l'``id`` des entrées du catalogue. « MyoX » normalise
  en ``myox``, identique à la normalisation de ``myox`` — le pont de résolution
  marche. Sans entrée correspondante, l'enregistrement du capteur backend est
  **refusé** (aucun modèle n'est inventé, P08) ;
- **non temporaire** : contrairement au MyoWare 2.0 (capteur de test sans service
  Device Information), le MyoX expose un vrai numéro de série via DIS (0x180A,
  série 0x2A25 — SENSOR-WIRE.md §1.1). Il est donc enregistré comme un Device
  ordinaire (``temporary=False``, série exigée) ; le MyoWare 2.0 reste marqué
  temporaire (cf. ``0006_device_model_temporary``) ;
- fabricant « EMG » : cohérent avec les modèles maison existants
  (``prototype_v1``, ``imu_v1``) ;
- idempotente : ``get_or_create`` sur ``(manufacturer, name)``, couple protégé
  par la contrainte d'unicité ``unique_device_model_manufacturer_name``.

Les ``capabilities`` reflètent le contrat fil figé (SENSOR-WIRE.md §3) : 2 canaux
EMG à 2000 Hz, IMU embarquée (accéléro + gyro à 500 Hz), 16 bits. La fréquence
et le nombre de canaux sont figés par le firmware ; les échelles physiques
(µV/LSB, mg/LSB) restent « à valider » sur le hardware et ne touchent pas les
capabilities.
"""

from django.db import migrations


def seed_myox(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    DeviceModel.objects.get_or_create(
        manufacturer="EMG",
        name="MyoX",
        defaults={
            "protocol_version": 1,
            "connection_types": ["ble"],
            "capabilities": {
                "emg_channels_max": 2,
                "imu": True,
                "sample_rates": [2000, 500],
                "resolution_bits": 16,
            },
            # Non temporaire : le MyoX fournit un vrai numéro de série (DIS).
            "temporary": False,
        },
    )


def remove_myox(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    DeviceModel.objects.filter(manufacturer="EMG", name="MyoX").delete()


class Migration(migrations.Migration):
    dependencies = [
        ("devices", "0007_device_serial_nullable"),
    ]

    operations = [
        migrations.RunPython(seed_myox, remove_myox),
    ]
