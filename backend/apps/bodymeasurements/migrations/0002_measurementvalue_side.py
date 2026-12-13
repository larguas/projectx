"""Feature 17 (itération) : côté des valeurs bilatérales + suppression des bornes.

- ``MeasurementValue.side`` : côté d'une valeur bilatérale (``left``/``right``),
  vide pour les points du tronc — unicité portée par (séance, point, côté) ;
- rétrocompat : les valeurs existantes de points bilatéraux portent le côté
  DROIT (convention historique — le mannequin ne marquait que le côté droit,
  une valeur par point = une mesure du côté droit) ;
- ``value_cm`` : les validateurs de bornes modèle (10–300 cm) sont retirés —
  la saisie est libre (seule la précision de stockage limite la valeur).
"""

from django.db import migrations, models

#: Points bilatéraux du catalogue (miroir de ``sites.bilateral_codes()``).
BILATERAL_CODES = ("biceps", "forearm", "wrist", "thigh", "calf")


def backfill_bilateral_right(apps, schema_editor):
    """Les valeurs bilatérales existantes passent au côté DROIT."""
    MeasurementValue = apps.get_model("bodymeasurements", "MeasurementValue")
    MeasurementValue.objects.filter(site_code__in=BILATERAL_CODES).update(side="right")


class Migration(migrations.Migration):
    dependencies = [
        ("bodymeasurements", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="measurementvalue",
            name="side",
            field=models.CharField(
                blank=True,
                choices=[("left", "gauche"), ("right", "droit")],
                default="",
                max_length=5,
                verbose_name="côté",
            ),
        ),
        migrations.RunPython(backfill_bilateral_right, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="measurementvalue",
            name="value_cm",
            field=models.DecimalField(decimal_places=1, max_digits=5, verbose_name="valeur (cm)"),
        ),
        migrations.AlterModelOptions(
            name="measurementvalue",
            options={
                "verbose_name": "mensuration",
                "verbose_name_plural": "mensurations",
                "ordering": ("site_code", "side"),
            },
        ),
        migrations.RemoveConstraint(
            model_name="measurementvalue",
            name="bodymeasurement_value_unique_per_site",
        ),
        migrations.AddConstraint(
            model_name="measurementvalue",
            constraint=models.UniqueConstraint(
                fields=("entry", "site_code", "side"),
                name="bodymeasurement_value_unique_per_site_side",
            ),
        ),
    ]
