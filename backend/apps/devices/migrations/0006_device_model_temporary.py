"""Modèle temporaire — flag explicite sur le catalogue (P08).

Le capteur MyoWare 2.0 Wireless Shield (capteur de TEST, DEV-23387) n'expose
pas de numéro de série (pas de service Device Information) et reste NON
enregistré. Pour qu'une session puisse démarrer pour lui, le modèle doit être
explicitement marqué temporaire (``temporary=True``) — cf. le contrat P08 :
« une session sans Device enregistré pour un modèle temporaire explicitement
marqué ». Aucune série n'est inventée, aucun Device n'est créé.

``0004`` / ``0005`` ne sont pas éditées (migrations appliquées) : cette
migration ajoute le champ et active le flag sur le modèle MyoWare 2.0.
"""

from django.db import migrations, models


def set_temporary(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    DeviceModel.objects.filter(manufacturer="SparkFun", name="MyoWare 2.0").update(temporary=True)


def unset_temporary(apps, schema_editor):
    DeviceModel = apps.get_model("devices", "DeviceModel")
    DeviceModel.objects.filter(manufacturer="SparkFun", name="MyoWare 2.0").update(temporary=False)


class Migration(migrations.Migration):
    dependencies = [
        ("devices", "0005_myoware_2_0_rate_331"),
    ]

    operations = [
        migrations.AddField(
            model_name="devicemodel",
            name="temporary",
            field=models.BooleanField(
                default=False,
                help_text=(
                    "Vrai pour un modèle temporaire (ex. capteur de test) : son relay "
                    "peut démarrer une séance sans Device enregistré (P08). Le capteur "
                    "reste NON enregistré ; l'absence de Device est affichée, jamais "
                    "masquée, et aucune série n'est inventée."
                ),
                verbose_name="modèle temporaire",
            ),
        ),
        migrations.RunPython(set_temporary, unset_temporary),
    ]
