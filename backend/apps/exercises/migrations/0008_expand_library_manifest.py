"""Expansion de la bibliothèque de photos : manifest du free tier RepDB (1 231 entrées).

La bibliothèque de photos est passée de 15 entrées (migration ``0006`` +
``0007``) à l'intégralité des illustrations plates du free tier RepDB
(708 exercices × poses start/peak/main, 1 231 fichiers WebP).

Les fichiers WebP ne sont PAS embarqués dans le repo (licence 3 du Free tier
RepDB — pas de redistribution du dataset) : ils sont téléchargés au déploiement
via ``make library-images`` (extraction du ZIP officiel dans
``MEDIA_ROOT/exercise-images/library/``). Cette migration se contente donc de
créer les métadonnées — slug, label, order, file — ; la présence des fichiers
reste la responsabilité de ``make library-images``.

Le manifest (``library_manifest.json``, un objet JSON par ligne, à la racine de
l'app) est la source de vérité des métadonnées. Il est généré une fois à partir
du ZIP officiel (``images/flat/*.webp`` + ``free.json``) et committé tel quel.

Tâches de la migration (idempotente — relancer ``migrate`` ne duplique rien) :

1. re-point des 15 lignes héritées de la migration ``0006`` vers leur entrée
   canonique du manifest (slug, file, label, order) ; la FK de l'exercice porte
   sur la PK de la ligne, donc les associations ne sont pas touchées ;
2. création des entrées manquantes du manifest (``get_or_create``, sans UPDATE —
   les entrées existantes, qu'elles soient seedées ou ajoutées en admin, ne sont
   jamais modifiées).

Corrections assumées par le re-point (au 1.) :
- ``barbell-squat`` affichait en réalité le *pause squat* → <squat-peak> ;
- ``romanian-deadlift`` affichait en réalité l'*EZ-bar romanian deadlift* →
  <romanian-deadlift-peak> ;
- les autres lignes reprennent leur entrée canonique (aujourd'hui : fichier
  d'origine, sans changement visuel pour la plupart).

Renversement : no-op documenté (les entrées héritées ne sont pas restaurées —
les fichiers d'origine et leurs noms de slug ne sont plus présents).
"""

import json
from pathlib import Path

from django.apps import apps
from django.db import migrations

# Slugs hérités (migration 0006) -> slugs canoniques du manifest.
LEGACY_REPOINT = {
    "barbell-bench-press": "bench-press-peak",
    "dumbbell-bicep-curl": "bicep-curl-peak",
    "seated-calf-raise": "seated-calf-raise-peak",
    "barbell-deadlift": "deadlift-peak",
    "side-lateral-raise": "lateral-raise-peak",
    "lying-leg-curls": "leg-curl-peak",
    "leg-extensions": "leg-extension-peak",
    "leg-press": "leg-press-peak",
    "plank": "plank-main",
    "pullups": "pull-up-peak",
    "pushups": "push-up-peak",
    "romanian-deadlift": "romanian-deadlift-peak",
    "barbell-shoulder-press": "ohp-peak",
    "barbell-squat": "squat-peak",
    "cable-rope-overhead-triceps-extension": "cable-overhead-tricep-extension-peak",
}


def load_manifest() -> list[dict]:
    """Charge le manifest livre ``library_manifest.json`` (un objet JSON par ligne)."""
    manifest_path = Path(apps.get_app_config("exercises").path) / "library_manifest.json"
    entries: list[dict] = []
    with open(manifest_path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            entries.append(json.loads(line))
    slugs = [e["slug"] for e in entries]
    if len(slugs) != len(set(slugs)):
        raise RuntimeError("manifest : slug dupliqué")
    return entries


def expand_library(apps_registry, schema_editor):
    Exercise = apps_registry.get_model("exercises", "Exercise")
    ExerciseImageLibrary = apps_registry.get_model("exercises", "ExerciseImageLibrary")

    manifest = load_manifest()
    by_slug = {entry["slug"]: entry for entry in manifest}

    # 1. Re-point des lignes héritées (0006) vers leur slug canonique.
    for legacy_slug, canonical_slug in LEGACY_REPOINT.items():
        manifest_entry = by_slug.get(canonical_slug)
        if manifest_entry is None:
            raise RuntimeError(f"manifest absent : {canonical_slug}")
        row = ExerciseImageLibrary.objects.filter(slug=legacy_slug).first()
        if row is None:
            continue
        canonical_row = ExerciseImageLibrary.objects.filter(slug=canonical_slug).first()
        if canonical_row is not None and canonical_row.pk != row.pk:
            # Cas défensif : une ligne canonique existe déjà (0008 exécuté deux
            # fois) — les exercices sont rattachés à celle-ci, la ligne héritée
            # est supprimée sans casse de FK.
            Exercise.objects.filter(image_library=row).update(image_library=canonical_row)
            row.delete()
            continue
        row.slug = canonical_slug
        row.file.name = manifest_entry["file"]
        row.label = manifest_entry["label"]
        row.order = manifest_entry["order"]
        row.save()

    # 2. Création des entrées manquantes (idempotente — jamais d'UPDATE).
    for entry in manifest:
        ExerciseImageLibrary.objects.get_or_create(
            slug=entry["slug"],
            defaults={
                "label": entry["label"],
                "file": entry["file"],
                "order": entry["order"],
            },
        )


def noop(apps_registry, schema_editor):
    """Renversement volontairement sans effet (cf. docstring)."""


class Migration(migrations.Migration):
    dependencies = [
        ("exercises", "0007_replace_library_images_with_repdb"),
    ]

    operations = [
        migrations.RunPython(expand_library, noop),
    ]
