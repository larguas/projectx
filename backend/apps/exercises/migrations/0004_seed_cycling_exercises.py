"""Seed des exercices de cyclisme (3e lot : sport du profil sportif de démo).

Même approche que ``0003_seed_library_v1`` : migration de données idempotente
(``get_or_create`` sur ``(name, is_global=True)`` et ``(exercise, muscle)``),
exécutée par ``migrate`` dans tous les environnements.

Contenu : trois exercices globaux de cyclisme (``movement_type="compound"``),
utilisés en rotation par le seed de démonstration du frontend
(``frontend/scripts/development/seed_demo.py`` → ``POST /sessions/simulate/``
avec ``exercise_names``). Les noms d'exercices sont validés côté API contre la
bibliothèque globale : ils doivent donc EXISTER ici et rester IDENTIQUES dans
les deux endroits.

Les muscles référencés sont tous seedés par ``0003_seed_library_v1`` (cuisse,
fessiers, mollet, dos) — aucun nouveau muscle n'est créé dans ce lot.
"""

from django.db import migrations

# (nom, description, type de mouvement, paramètres par défaut, [(code muscle, rôle)])
CYCLING_EXERCISES = [
    (
        "Cycling Endurance",
        "Roulage à allure régulière sur plat ou vallonné — effort soutenu.",
        "compound",
        {"duration_minutes": 60},
        [
            ("rectus_femoris", "primary"),
            ("vastus_lateralis", "primary"),
            ("gluteus_maximus", "secondary"),
            ("gastrocnemius", "secondary"),
            ("erector_spinae", "stabilizer"),
        ],
    ),
    (
        "Cycling Sprint",
        "Efforts courts à intensité maximale sur le vélo, récupération entre les répétitions.",
        "compound",
        {"duration_minutes": 30, "sprint_seconds": 20},
        [
            ("rectus_femoris", "primary"),
            ("vastus_lateralis", "primary"),
            ("vastus_medialis", "primary"),
            ("gluteus_maximus", "secondary"),
            ("gastrocnemius", "secondary"),
        ],
    ),
    (
        "Hill Climb",
        "Montée soutenue à cadence contrôlée, rapport lourd.",
        "compound",
        {"duration_minutes": 45},
        [
            ("gluteus_maximus", "primary"),
            ("biceps_femoris", "primary"),
            ("semitendinosus", "secondary"),
            ("gastrocnemius", "secondary"),
            ("erector_spinae", "stabilizer"),
        ],
    ),
]


def seed_cycling_exercises(apps, schema_editor):
    """Crée (ou récupère) les exercices de cyclisme, idempotemment."""
    Muscle = apps.get_model("exercises", "Muscle")
    Exercise = apps.get_model("exercises", "Exercise")
    ExerciseMuscle = apps.get_model("exercises", "ExerciseMuscle")

    muscle_codes = {
        muscle_code
        for _item, _desc, _type, _params, links in CYCLING_EXERCISES
        for muscle_code, _role in links
    }
    muscles = {code: Muscle.objects.get(code=code) for code in muscle_codes}

    for name, description, movement_type, default_parameters, links in CYCLING_EXERCISES:
        exercise, _created = Exercise.objects.get_or_create(
            name=name,
            is_global=True,
            defaults={
                "description": description,
                "movement_type": movement_type,
                "default_parameters": default_parameters,
            },
        )
        for muscle_code, role in links:
            ExerciseMuscle.objects.get_or_create(
                exercise=exercise,
                muscle=muscles[muscle_code],
                defaults={"role": role},
            )


def unseed_cycling_exercises(apps, schema_editor):
    """Retire uniquement les lignes seedées (inverse de ``seed_cycling_exercises``)."""
    Exercise = apps.get_model("exercises", "Exercise")

    # Les liens ExerciseMuscle sont supprimés en cascade avec les exercices.
    Exercise.objects.filter(
        name__in=[item[0] for item in CYCLING_EXERCISES], is_global=True
    ).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("exercises", "0003_seed_library_v1"),
    ]

    operations = [
        migrations.RunPython(seed_cycling_exercises, unseed_cycling_exercises),
    ]
