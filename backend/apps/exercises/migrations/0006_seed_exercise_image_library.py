"""Seed de la bibliothèque de photos d'exercices (feature 08).

Même approche que les seeds ``0003``/``0004`` : migration de données exécutée par
``migrate`` dans tous les environnements (dev, tests, prod), sans étape
``loaddata`` à ne pas oublier ; idempotente — relancer la migration ne crée ni ne
duplique rien.

Pour chaque entrée de la table ``EXERCISE_IMAGES`` (nom d'exercice du seed de
``0003``, image RepDB de la bibliothèque — les fichiers ne sont pas embarqués
dans le repo, cf. ``0008``/``make library-images``) :

1. le fichier est copié vers ``MEDIA_ROOT/exercise-images/library/<file>`` (jamais
   écrasé : un fichier déjà présent est laissé tel quel — l'admin peut avoir ajouté
   un fichier au même chemin) ;
2. la ligne ``ExerciseImageLibrary`` est créée (``slug``, ``label``, ``file``,
   ``order``) ;
3. l'exercice portant le même nom (bibliothèque globale du seed) reçoit la photo en
   ``image_library`` — uniquement s'il n'en a pas déjà (ni bibliothèque, ni upload),
   pour ne pas écraser un choix utilisateur.

L'ordre du seed est celui d'affichage dans le picker (``order``).
"""

from pathlib import Path

from django.apps import apps
from django.conf import settings
from django.db import migrations

# (nom d'exercice du seed, slug, fichier, ordre)
# Les fichiers ci-après sont les illustrations plates (512×512 WebP) d'origine RepDB
# (https://repdb.co), sous licence Free tier (attribution requise — cf. 0007).
EXERCISE_IMAGES = [
    ("Bench Press", "barbell-bench-press", "barbell-bench-press.webp", 10),
    ("Bicep Curl", "dumbbell-bicep-curl", "dumbbell-bicep-curl.webp", 20),
    ("Calf Raise", "seated-calf-raise", "seated-calf-raise.webp", 30),
    ("Deadlift", "barbell-deadlift", "barbell-deadlift.webp", 40),
    ("Lateral Raise", "side-lateral-raise", "side-lateral-raise.webp", 50),
    ("Leg Curl", "lying-leg-curls", "lying-leg-curls.webp", 60),
    ("Leg Extension", "leg-extensions", "leg-extensions.webp", 70),
    ("Leg Press", "leg-press", "leg-press.webp", 80),
    ("Plank", "plank", "plank.webp", 90),
    ("Pull-Up", "pullups", "pullups.webp", 100),
    ("Push-Up", "pushups", "pushups.webp", 110),
    ("Romanian Deadlift", "romanian-deadlift", "romanian-deadlift.webp", 120),
    ("Shoulder Press", "barbell-shoulder-press", "barbell-shoulder-press.webp", 130),
    ("Squat", "barbell-squat", "barbell-squat.webp", 140),
    (
        "Triceps Extension",
        "cable-rope-overhead-triceps-extension",
        "cable-rope-overhead-triceps-extension.webp",
        150,
    ),
]


def seed_exercise_images(apps_registry, schema_editor):
    Exercise = apps_registry.get_model("exercises", "Exercise")
    ExerciseImageLibrary = apps_registry.get_model("exercises", "ExerciseImageLibrary")
    library_images_dir = Path(apps.get_app_config("exercises").path) / "library_images"
    media_root = Path(settings.MEDIA_ROOT)

    for name, slug, filename, order in EXERCISE_IMAGES:
        source = library_images_dir / filename
        target = media_root / "exercise-images" / "library" / filename
        # Les fichiers ne sont plus embarqués dans le repo (licence 3 — pas de
        # redistribution du dataset RepDB) : ils sont téléchargés au déploiement
        # via `make library-images`. En l'absence du fichier source (installation
        # neuve), la copie est sautée — les lignes sont créées normalement, les
        # fichiers apparaîtront après `make library-images`.
        if source.exists() and not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(source.read_bytes())

        entry, _ = ExerciseImageLibrary.objects.get_or_create(
            slug=slug,
            defaults={
                "label": name,
                "file": f"exercise-images/library/{filename}",
                "order": order,
            },
        )
        # N'associe l'exercice que s'il n'a AUCUNE photo déjà (un choix de l'utilisateur
        # — bibliothèque ou upload — ne doit jamais être écrasé par le seed).
        Exercise.objects.filter(
            name=name, image_library__isnull=True, image_upload__isnull=True
        ).update(image_library=entry)


def unseed_exercise_images(apps_registry, schema_editor):
    Exercise = apps_registry.get_model("exercises", "Exercise")
    ExerciseImageLibrary = apps_registry.get_model("exercises", "ExerciseImageLibrary")
    slugs = [slug for _, slug, _, _ in EXERCISE_IMAGES]
    entries = ExerciseImageLibrary.objects.filter(slug__in=slugs)
    Exercise.objects.filter(image_library__in=entries).update(image_library=None)
    entries.delete()


class Migration(migrations.Migration):
    dependencies = [
        ("exercises", "0005_exerciseimagelibrary_exercise_image_upload_and_more"),
    ]

    operations = [
        migrations.RunPython(seed_exercise_images, unseed_exercise_images),
    ]
