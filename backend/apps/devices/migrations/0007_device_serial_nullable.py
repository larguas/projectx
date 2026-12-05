"""Série optionnelle pour les modèles temporaires (P08 — élargissement).

Le contrat P08 initial (option a) interdisait la création de Device pour un
métal marqueur ``temporary`` : aucun Device n'était enregistré, aucun bloc ne
partait. Depuis que le relay enregistre une Device honnête pour les modèles
temporaires (aucune série inventée), ``Device.serial_number`` devient
optional :

- modèle temporaire : la série peut être ``None`` (jamais inventée) ;
- modèle non temporaire : la série reste obligatoire au moment de la création
  (validée côté sérialiseur/serviço — la contrainte de base reste l'filet) ;
- la contrainte ``unique_serial_per_device_model`` est conservée : elle ne se
  déclenche que sur une série non nulle, les (device_model, NULL) ne se
  marchent pas.
"""

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("devices", "0006_device_model_temporary"),
    ]

    operations = [
        migrations.AlterField(
            model_name="device",
            name="serial_number",
            field=models.CharField(
                blank=True,
                max_length=100,
                null=True,
                verbose_name="numéro de série",
            ),
        ),
        migrations.AlterField(
            model_name="devicemodel",
            name="temporary",
            field=models.BooleanField(
                default=False,
                help_text=(
                    "Vrai pour un modèle temporaire (ex. capteur de test) : son relay "
                    "enregistre une Device sans série (la série n'est jamais inventée) "
                    "et l'expose comme temporaire (P08)."
                ),
                verbose_name="modèle temporaire",
            ),
        ),
    ]
