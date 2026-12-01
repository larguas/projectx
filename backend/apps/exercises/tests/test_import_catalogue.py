"""Tests de la commande ``import_exercise_catalogue`` (catalogue ExerciseDB MIT).

Couvre : création d'exercices globaux avec leurs champs riches et leurs liens
muscle, idempotence (relance sans duplication), non-interférence avec les
exercices personnels, et le comportement sur le fichier réel embarqué.
"""

import json

from django.core.management import call_command

from apps.accounts.tests.factories import UserFactory
from apps.exercises.models import Exercise, ExerciseMuscle
from apps.exercises.tests.factories import ExerciseFactory


def _write_catalogue(tmp_path, entries):
    path = tmp_path / "catalogue.json"
    path.write_text(json.dumps(entries, ensure_ascii=False), encoding="utf-8")
    return str(path)


class TestImportMapping:
    def test_creates_global_exercise_with_rich_fields_and_muscles(self, tmp_path):
        """Cible → principal, secondaires mappés → secondaires, libellés inconnus ignorés."""
        data = _write_catalogue(
            tmp_path,
            [
                {
                    "id": "0100",
                    "name": "Crunch Test",
                    "bodyPart": "waist",
                    "equipment": "body weight",
                    "target": "abs",
                    "secondaryMuscles": ["obliques", "cardiovascular system"],
                    "category": "calisthenics",
                    "instructions": ["Allongez-vous.", "Montez le buste."],
                }
            ],
        )
        call_command("import_exercise_catalogue", data=data)

        exercise = Exercise.objects.get(source_id="exercisedb:0100")
        assert exercise.is_global is True
        assert exercise.name == "Crunch Test"
        assert exercise.equipment == "body weight"
        assert exercise.body_part == "waist"
        assert exercise.category == "calisthenics"
        assert exercise.instructions == ["Allongez-vous.", "Montez le buste."]
        # Pas de description reprise (descriptions openGym = AGPL).
        assert exercise.description == ""

        links = {link.muscle.code: link.role for link in exercise.muscle_links.all()}
        assert links["rectus_abdominis"] == ExerciseMuscle.Role.PRIMARY
        assert links["external_oblique"] == ExerciseMuscle.Role.SECONDARY
        # « cardiovascular system » n'a pas d'équivalent : absent, rien inventé.
        assert len(links) == 2

    def test_isometric_category_maps_to_isometric_movement(self, tmp_path):
        data = _write_catalogue(
            tmp_path,
            [
                {
                    "id": "0200",
                    "name": "Plank Test",
                    "bodyPart": "waist",
                    "equipment": "body weight",
                    "target": "abs",
                    "secondaryMuscles": [],
                    "category": "isometric",
                    "instructions": ["Gardez la position."],
                }
            ],
        )
        call_command("import_exercise_catalogue", data=data)
        exercise = Exercise.objects.get(source_id="exercisedb:0200")
        assert exercise.movement_type == Exercise.MovementType.ISOMETRIC

    def test_reimport_is_idempotent(self, tmp_path):
        """Relancer ne duplique ni les exercices ni leurs liens."""
        data = _write_catalogue(
            tmp_path,
            [
                {
                    "id": "0300",
                    "name": "Dup Test",
                    "bodyPart": "waist",
                    "equipment": "body weight",
                    "target": "abs",
                    "secondaryMuscles": ["obliques"],
                    "category": "strength",
                    "instructions": ["Étape 1."],
                }
            ],
        )
        call_command("import_exercise_catalogue", data=data)
        exercise = Exercise.objects.get(source_id="exercisedb:0300")
        first_link_count = exercise.muscle_links.count()

        call_command("import_exercise_catalogue", data=data)
        assert Exercise.objects.filter(source_id="exercisedb:0300").count() == 1
        # Liens reconstruits, pas dupliqués.
        assert exercise.muscle_links.count() == first_link_count

    def test_does_not_touch_personal_exercises(self, tmp_path):
        """Un exercice personnel (source_id NULL) n'est jamais modifié ni supprimé."""
        personal = ExerciseFactory(name="Mon exercice perso", is_global=False)
        data = _write_catalogue(
            tmp_path,
            [
                {
                    "id": "0400",
                    "name": "Import Test",
                    "bodyPart": "chest",
                    "equipment": "dumbbell",
                    "target": "pectorals",
                    "secondaryMuscles": [],
                    "category": "strength",
                    "instructions": ["Étape."],
                }
            ],
        )
        call_command("import_exercise_catalogue", data=data)
        personal.refresh_from_db()
        assert personal.is_global is False
        assert personal.source_id is None


class TestImportRealCatalogue:
    def test_real_catalogue_import_and_idempotency(self):
        """Le fichier embarqué (1 323 exercices MIT) s'importe et se ré-importe sans dupliquer."""
        call_command("import_exercise_catalogue")
        imported = Exercise.objects.filter(source_id__startswith="exercisedb:")
        assert imported.count() == 1323

        # Échantillon : un exercice a bien ses champs riches et au moins un muscle.
        sample = imported.first()
        assert sample.is_global is True
        assert isinstance(sample.instructions, list)
        assert sample.muscle_links.exists()

        call_command("import_exercise_catalogue")
        assert Exercise.objects.filter(source_id__startswith="exercisedb:").count() == 1323
