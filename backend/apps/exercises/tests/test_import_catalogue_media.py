"""Tests de la commande ``import_catalogue`` (clips animés + texte, catalogue openGym).

Couvre : création/mise à jour d'exercices globaux avec champs riches et liens muscle,
copie des clips dans ``exercise-media/clip/``, non-duplication des lignes ExerciseDB,
squelettes ``variantOf`` ignorés, idempotence et mode ``--no-media``.
"""

import json
from pathlib import Path

from django.core.management import call_command

from apps.exercises.models import Exercise, ExerciseMuscle


def _make_catalogue(tmp_path, entries):
    """Écrit un catalogue minimal (exercises/*.json + media/clip/<id>.mp4)."""
    ex_dir = tmp_path / "exercises"
    clip_dir = tmp_path / "media" / "clip"
    ex_dir.mkdir(parents=True)
    clip_dir.mkdir(parents=True)
    for entry in entries:
        (ex_dir / f"{entry['id']}.json").write_text(
            json.dumps(entry, ensure_ascii=False), encoding="utf-8"
        )
        if entry.get("_clip_size", 0):
            (clip_dir / f"{entry['id']}.mp4").write_bytes(b"fake-clip" * entry["_clip_size"])
    return str(tmp_path)


def _entry(exercise_id, **overrides):
    entry = {
        "id": exercise_id,
        "name": f"exercice {exercise_id}",
        "bodyPart": "chest",
        "equipment": "barbell",
        "target": "pectorals",
        "secondaryMuscles": ["triceps"],
        "category": "strength",
        "description": "Description de test.",
        "instructions": ["Étape 1.", "Étape 2."],
        "_clip_size": 2,
    }
    entry.update(overrides)
    return entry


class TestImportCatalogue:
    def test_creates_exercisedb_row_with_media_and_text(self, tmp_path):
        catalogue = _make_catalogue(
            tmp_path,
            [_entry("0100", textSource="exercisedb", name="barbell bench press")],
        )
        call_command("import_catalogue", catalogue_dir=catalogue)

        exercise = Exercise.objects.get(source_id="exercisedb:0100")
        assert exercise.is_global is True
        assert exercise.name == "barbell bench press"
        assert exercise.equipment == "barbell"
        assert exercise.body_part == "chest"
        assert exercise.category == "strength"
        assert exercise.instructions == ["Étape 1.", "Étape 2."]
        assert exercise.animation_upload.name
        assert Path(exercise.animation_upload.path).exists()
        links = {link.muscle.code: link.role for link in exercise.muscle_links.all()}
        assert links["pectoralis_major"] == ExerciseMuscle.Role.PRIMARY
        assert links["triceps_brachii"] == ExerciseMuscle.Role.SECONDARY

    def test_creates_full_entry_with_opengym_text(self, tmp_path):
        """Les entrées non MIT portent leurs descriptions/étapes (importé à la demande de l'exploitant)."""
        catalogue = _make_catalogue(
            tmp_path, [_entry("0200", textSource="opengym", name="leaning press")]
        )
        call_command("import_catalogue", catalogue_dir=catalogue)

        exercise = Exercise.objects.get(source_id="catalogue:0200")
        assert exercise.name == "leaning press"
        assert exercise.description == "Description de test."
        assert exercise.instructions == ["Étape 1.", "Étape 2."]
        assert exercise.animation_upload.name

    def test_skips_stub_entries(self, tmp_path):
        catalogue = _make_catalogue(
            tmp_path,
            [
                _entry("0300", name="stub exercise", **{}),
                {"id": "0301", "variantOf": "0300"},
            ],
        )
        call_command("import_catalogue", catalogue_dir=catalogue, no_media=True)

        ids = set(Exercise.objects.values_list("source_id", flat=True))
        assert "catalogue:0300" in ids
        assert "catalogue:0301" not in ids

    def test_reimport_is_idempotent(self, tmp_path):
        catalogue = _make_catalogue(tmp_path, [_entry("0400")])
        call_command("import_catalogue", catalogue_dir=catalogue)
        first = Exercise.objects.get(source_id="catalogue:0400")
        first_path = first.animation_upload.path

        call_command("import_catalogue", catalogue_dir=catalogue)
        second = Exercise.objects.get(source_id="catalogue:0400")
        assert second.pk == first.pk
        assert second.animation_upload.path == first_path
        assert Exercise.objects.filter(source_id="catalogue:0400").count() == 1
        assert second.muscle_links.count() == 2

    def test_existing_exercisedb_row_keeps_text_and_joins_animation(self, tmp_path):
        """Une ligne ExerciseDB existante n'est pas réécrite : seule l'animation rejoint."""
        catalogue = _make_catalogue(
            tmp_path, [_entry("0500", textSource="exercisedb", name="custom name")]
        )
        existing = Exercise.objects.create(
            source_id="exercisedb:0500",
            name="mon nom technique",
            description="ma description perso",
            is_global=True,
        )
        call_command("import_catalogue", catalogue_dir=catalogue)

        existing.refresh_from_db()
        assert existing.name == "mon nom technique"
        assert existing.description == "ma description perso"
        assert existing.animation_upload.name

    def test_no_media_keeps_row_without_clip(self, tmp_path):
        catalogue = _make_catalogue(
            tmp_path,
            [_entry("0600", _clip_size=0)],
        )
        call_command("import_catalogue", catalogue_dir=catalogue, no_media=True)

        exercise = Exercise.objects.get(source_id="catalogue:0600")
        assert exercise.name == "exercice 0600"
        assert not exercise.animation_upload

    def test_missing_clip_is_logged_and_row_created(self, tmp_path):
        catalogue = _make_catalogue(tmp_path, [_entry("0700", _clip_size=0)])
        call_command("import_catalogue", catalogue_dir=catalogue)

        exercise = Exercise.objects.get(source_id="catalogue:0700")
        assert not exercise.animation_upload

    def test_unmapped_muscle_labels_are_skipped(self, tmp_path):
        catalogue = _make_catalogue(
            tmp_path,
            [_entry("0800", secondaryMuscles=["cardiovascular system", "triceps"])],
        )
        call_command("import_catalogue", catalogue_dir=catalogue, no_media=True)

        exercise = Exercise.objects.get(source_id="catalogue:0800")
        codes = {link.muscle.code for link in exercise.muscle_links.all()}
        assert codes == {"pectoralis_major", "triceps_brachii"}

    def test_isometric_category_maps_to_isometric_movement(self, tmp_path):
        catalogue = _make_catalogue(
            tmp_path,
            [_entry("0900", category="isometric")],
        )
        call_command("import_catalogue", catalogue_dir=catalogue, no_media=True)

        exercise = Exercise.objects.get(source_id="catalogue:0900")
        assert exercise.movement_type == Exercise.MovementType.ISOMETRIC

    def test_hold_entry_is_isometric(self, tmp_path):
        catalogue = _make_catalogue(
            tmp_path,
            [_entry("1000", hold=True)],
        )
        call_command("import_catalogue", catalogue_dir=catalogue, no_media=True)

        exercise = Exercise.objects.get(source_id="catalogue:1000")
        assert exercise.movement_type == Exercise.MovementType.ISOMETRIC
