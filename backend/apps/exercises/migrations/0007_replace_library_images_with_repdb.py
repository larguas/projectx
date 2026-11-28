"""Remplacement des photos de bibliothèque (feature 08) : photos scrapées -> illustrations RepDB.

La migration ``0006`` a seedé la bibliothèque avec des fichiers ``.jpg`` (photos
reprises du web, non vérifiées libres de droits). Le repo de la feature ne embarque
désormais que des illustrations plates (512×512 WebP) de RepDB, sous licence Free
tier (attribution requise — cf. ``docs/photo-credits.md``).

Pour chaque slug seedé dans la table ``EXERCISE_IMAGES`` ci-dessous :

1. le fichier ``.webp`` embarqué est copié vers ``MEDIA_ROOT/exercise-images/library/``
   s'il n'y est pas déjà (un fichier déjà présent est laissé tel quel — cohérent avec
   ``0006`` et avec l'admin qui peut avoir ajouté un fichier au même chemin) ;
2. la ligne ``ExerciseImageLibrary`` est re-pointée vers le nouveau fichier ``.webp``
   (uniquement si son ``file`` pointe encore vers un fichier ``.jpg`` laissé par l'ancienne
   ``0006`` — un choix administrateur à un autre chemin n'est pas tocifié) ;
3. les fichiers ``.jpg`` laissés dans ``MEDIA_ROOT`` sont volontairement laissés en place
   (ni supprimés ni écrasés) — ils deviennent inactifs, les lignes en base pointent vers
   les fichiers ``.webp``.

Idempotente : exécuter la migration deux fois ne change rien au second passage.

Légers points de comportement assumés :
- les exercices globaux du seed partagent déjà leur ligne ``ExerciseImageLibrary`` par
  clé étrangère, donc ne sont pas touchés ;
- le renversement de la migration n'est pas possible : les fichiers ``.jpg`` d'origine
  (et leur contenu) ne sont plus dans le repo, donc impossible à restaurer. La
  fonction ``unseed`` est un no-op documenté pour conserver la symétrie de structure.
"""

from pathlib import Path

from django.apps import apps
from django.conf import settings
from django.db import migrations

# (slug, fichier) — même table que 0006 (0006 n'est plus modifié par cette migration ;
# cette table ne sert que de garde pour ne re-point que ce qui avait été seedé par 0006).
REPLACEMENTS = [
    ("barbell-bench-press", "barbell-bench-press.webp"),
    ("dumbbell-bicep-curl", "dumbbell-bicep-curl.webp"),
    ("seated-calf-raise", "seated-calf-raise.webp"),
    ("barbell-deadlift", "barbell-deadlift.webp"),
    ("side-lateral-raise", "side-lateral-raise.webp"),
    ("lying-leg-curls", "lying-leg-curls.webp"),
    ("leg-extensions", "leg-extensions.webp"),
    ("leg-press", "leg-press.webp"),
    ("plank", "plank.webp"),
    ("pullups", "pullups.webp"),
    ("pushups", "pushups.webp"),
    ("romanian-deadlift", "romanian-deadlift.webp"),
    ("barbell-shoulder-press", "barbell-shoulder-press.webp"),
    ("barbell-squat", "barbell-squat.webp"),
    ("cable-rope-overhead-triceps-extension", "cable-rope-overhead-triceps-extension.webp"),
]


def repoint_library_images(apps_registry, schema_editor):
    ExerciseImageLibrary = apps_registry.get_model("exercises", "ExerciseImageLibrary")
    library_images_dir = Path(apps.get_app_config("exercises").path) / "library_images"
    media_root = Path(settings.MEDIA_ROOT)

    for slug, filename in REPLACEMENTS:
        source = library_images_dir / filename
        target = media_root / "exercise-images" / "library" / filename
        # Fichier source absent (installation neuve — voir 0006) : la copie est sautée.
        if source.exists() and not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(source.read_bytes())

        entry = ExerciseImageLibrary.objects.filter(slug=slug).first()
        if entry is None:
            continue
        current = (entry.file.name or "").replace("\\", "/")
        if not current.endswith(".jpg"):
            # Ligne déjà re-pointée (autre 0007) ou admin-ajoutée : ne pas toucher.
            continue
        entry.file.name = f"exercise-images/library/{filename}"
        entry.save()


def noop(apps_registry, schema_editor):
    """Renversement volontairement sans effet (cf. docstring)."""


class Migration(migrations.Migration):
    dependencies = [
        ("exercises", "0006_seed_exercise_image_library"),
    ]

    operations = [
        migrations.RunPython(repoint_library_images, noop),
    ]
