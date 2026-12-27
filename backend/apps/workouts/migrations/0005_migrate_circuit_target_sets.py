# Migration de données — convention « 1 série par tour » du lecteur guidé.

from django.db import migrations, models


def align_circuit_target_sets(apps, schema_editor):
    """Aligne les lignes circuit sur la convention `target_sets` = `circuit_rounds`.

    Le lecteur guidé valide un circuit TOUR PAR TOUR : le tour N est la série N
    de chaque station, donc une ligne circuit doit porter autant de séries que
    de tours (plafond backend commun : 50). Les lignes créées avant cette
    convention portaient `target_sets` = 1 : le lecteur ne voyait qu'un seul
    tour. Les lignes déjà alignées et les modes EMOM/AMRAP (pas de tours) sont
    laissés tels quels.
    """
    WorkoutExercise = apps.get_model("workouts", "WorkoutExercise")
    WorkoutExercise.objects.filter(circuit_mode="circuit", circuit_rounds__isnull=False).exclude(
        target_sets=models.F("circuit_rounds")
    ).update(target_sets=models.F("circuit_rounds"))


def noop(apps, schema_editor):
    """Inverse non réversible : l'ancienne valeur de `target_sets` est perdue."""


class Migration(migrations.Migration):
    dependencies = [
        ("workouts", "0004_workoutexercise_circuit_workoutexercise_circuit_cap_and_more"),
    ]

    operations = [
        migrations.RunPython(align_circuit_target_sets, noop),
    ]