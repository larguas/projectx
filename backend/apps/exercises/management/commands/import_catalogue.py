"""Importe le catalogue d'exercices openGym (clips animés + texte) dans la bibliothèque globale.

Usage : ``python manage.py import_catalogue [--catalogue-dir CHEMIN] [--no-media]``

Source : ``/home/larguas/gym/catalogue`` — 6 554 entrées (``exercises/<id>.json`` +
``media/clip/<id>.mp4``). Les entrées « squelette » (``variantOf`` : simple dessin d'un
autre exercice, sans texte ni instructions) sont ignorées — ce ne sont pas des exercices.

Le reste du texte du catalogue (descriptions, étapes, noms des entrées non MIT) est openGym's
own work et est importé à la demande de l'exploitant ; voir le compte rendu et le NOTICE du
catalogue. Les entrées ``textSource: "exercisedb"`` réutilisent la ligne existante
(``source_id: exercisedb:<id>``) et n'y réécrivent jamais le texte (descriptions exclues) :
elles ne déclenchent qu'une mise à jour de l'animation.

Comportement idempotent : relances sans duplication, copiés seulement si absents ou de
taille différente. Les exercices personnels (``source_id`` NULL) ne sont jamais touchés.
"""

import json
from pathlib import Path

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError

from apps.exercises.models import Exercise, ExerciseMuscle, Muscle


# Correspondance libellé catalogue → code projectx (cf. migration 0003). Un libellé absent
# de ce dictionnaire n'a pas d'équivalent : la liaison est ignorée, rien n'est inventé.
MUSCLE_CODE_BY_LABEL = {
    "abs": "rectus_abdominis",
    "abdominals": "rectus_abdominis",
    "core": "rectus_abdominis",
    "lower abs": "rectus_abdominis",
    "obliques": "external_oblique",
    "quads": "rectus_femoris",
    "quadriceps": "rectus_femoris",
    "glutes": "gluteus_maximus",
    "hamstrings": "biceps_femoris",
    "calves": "gastrocnemius",
    "soleus": "soleus",
    "shins": "tibialis_anterior",
    "adductors": "adductors",
    "inner thighs": "adductors",
    "groin": "adductors",
    "abductors": "gluteus_medius",
    "pectorals": "pectoralis_major",
    "chest": "pectoralis_major",
    "upper chest": "pectoralis_major",
    "front delts": "deltoid",
    "side delts": "deltoid",
    "rear delts": "deltoid",
    "delts": "deltoid",
    "deltoids": "deltoid",
    "shoulders": "deltoid",
    "rear deltoids": "deltoid",
    "biceps": "biceps_brachii",
    "triceps": "triceps_brachii",
    "forearms": "forearm_flexors",
    "grip muscles": "forearm_flexors",
    "wrists": "forearm_flexors",
    "wrist flexors": "forearm_flexors",
    "wrist extensors": "forearm_extensors",
    "lats": "latissimus_dorsi",
    "latissimus dorsi": "latissimus_dorsi",
    "upper back": "latissimus_dorsi",
    "lower back": "erector_spinae",
    "spine": "erector_spinae",
    "traps": "trapezius",
    "trapezius": "trapezius",
    "rhomboids": "rhomboids",
    "levator scapulae": "trapezius",
    "serratus anterior": "serratus_anterior",
    "rotator cuff": "infraspinatus",
}


class Command(BaseCommand):
    help = "Importe le catalogue d'exercices openGym (clips animés + texte) dans la bibliothèque globale."

    def add_arguments(self, parser):
        parser.add_argument(
            "--catalogue-dir",
            dest="catalogue_dir",
            metavar="CHEMIN",
            default="/home/larguas/gym/catalogue",
            help="Racine du catalogue (défaut : /home/larguas/gym/catalogue).",
        )
        parser.add_argument(
            "--no-media",
            action="store_true",
            help="N'importe que le texte (pas de copie des clips animés).",
        )

    def handle(self, *args, **options):
        catalogue_dir = Path(options["catalogue_dir"])
        ex_dir = catalogue_dir / "exercises"
        clip_dir = catalogue_dir / "media" / "clip"
        if not ex_dir.is_dir():
            raise CommandError(f"Catalogue introuvable : {ex_dir}")

        muscle_by_code = {m.code: m for m in Muscle.objects.all()}
        skipped_labels: set[str] = set()
        created = updated = skipped = 0
        media_copied = media_kept = media_missing = 0

        entries = []
        for path in sorted(ex_dir.glob("*.json")):
            with open(path, encoding="utf-8") as fh:
                entry = json.load(fh)
            if entry.get("variantOf") or not entry.get("name"):
                skipped += 1
                continue
            entries.append(entry)

        for entry in entries:
            exercise_id = str(entry["id"])
            source_id = (
                f"exercisedb:{exercise_id}"
                if entry.get("textSource") == "exercisedb"
                else f"catalogue:{exercise_id}"
            )
            clip = clip_dir / f"{exercise_id}.mp4"
            is_exercisedb = source_id.startswith("exercisedb:")

            existing = Exercise.objects.filter(source_id=source_id).first()
            if existing is not None:
                exercise = existing
                if is_exercisedb:
                    # Import ExerciseDB existant : le texte n'est jamais réécrit ;
                    # seule l'animation peut la rejoindre.
                    if not options["no_media"]:
                        code, copied = self._sync_animation(exercise, clip)
                        media_copied += int(copied)
                        media_kept += int(code == "kept")
                        media_missing += int(code == "missing")
                        if copied:
                            exercise.save()
                else:
                    # Ligne catalogue : texte identique à la source — on rafraîchit
                    # tout (idempotence des relances).
                    exercise.name = entry["name"]
                    exercise.description = entry.get("description") or ""
                    exercise.instructions = entry.get("instructions") or []
                    exercise.equipment = entry.get("equipment") or ""
                    exercise.body_part = entry.get("bodyPart") or ""
                    exercise.category = entry.get("category") or ""
                    exercise.movement_type = self._movement_type(entry)
                    exercise.is_global = True
                    exercise.save()
                    self._refresh_muscles(exercise, entry, muscle_by_code, skipped_labels)
                    if not options["no_media"]:
                        code, copied = self._sync_animation(exercise, clip)
                        media_copied += int(copied)
                        media_kept += int(code == "kept")
                        media_missing += int(code == "missing")
                        exercise.save()
                updated += 1
                continue

            # Nouvelle ligne (cataloguée ou ExerciseDB non encore importée).
            exercise = Exercise(
                source_id=source_id,
                name=entry["name"].strip(),
                description=entry.get("description") or "",
                instructions=entry.get("instructions") or [],
                equipment=entry.get("equipment") or "",
                body_part=entry.get("bodyPart") or "",
                category=entry.get("category") or "",
                movement_type=self._movement_type(entry),
                is_global=True,
            )
            exercise.save()
            self._refresh_muscles(exercise, entry, muscle_by_code, skipped_labels)
            if not options["no_media"]:
                code, copied = self._sync_animation(exercise, clip)
                media_copied += int(copied)
                media_kept += int(code == "kept")
                media_missing += int(code == "missing")
                exercise.save()
            created += 1

        ignored = ", ".join(sorted(skipped_labels)) if skipped_labels else "aucun"
        self.stdout.write(
            self.style.SUCCESS(
                f"import_catalogue : {created} créé(s), {updated} mis à jour, "
                f"{skipped} squelettes ignorés. "
                f"Clips : {media_copied} copié(s), {media_kept} conservé(s), "
                f"{media_missing} absent(s). Libellés de muscle sans équivalent ignorés : {ignored}"
            )
        )

    def _movement_type(self, entry):
        category = entry.get("category") or ""
        if category == "isometric" or entry.get("hold") is True:
            return Exercise.MovementType.ISOMETRIC
        return Exercise.MovementType.COMPOUND

    def _refresh_muscles(self, exercise, entry, muscle_by_code, skipped_labels):
        """Muscles d'une ligne : cible → principal, secondaires → secondaires.

        Ne touche aux liens qu'en cas de différence réelle (relances sans duplication).
        """
        seen: set = set()
        desired: list = []

        def _add(label, role):
            key = (label or "").strip().lower()
            if not key:
                return
            code = MUSCLE_CODE_BY_LABEL.get(key)
            if code is None:
                skipped_labels.add(label.strip())
                return
            muscle = muscle_by_code.get(code)
            if muscle is None or muscle.pk in seen:
                return
            seen.add(muscle.pk)
            desired.append((muscle, role))

        _add(entry.get("target"), ExerciseMuscle.Role.PRIMARY)
        for secondary in entry.get("secondaryMuscles") or []:
            _add(secondary, ExerciseMuscle.Role.SECONDARY)

        existing = {(link.muscle_id, link.role) for link in exercise.muscle_links.all()}
        wanted = {(muscle.pk, role) for muscle, role in desired}
        if existing == wanted:
            return
        exercise.muscle_links.all().delete()
        for muscle, role in desired:
            ExerciseMuscle.objects.create(exercise=exercise, muscle=muscle, role=role)

    def _sync_animation(self, exercise, clip):
        """Copie le clip dans ``exercise-media/clip/`` si besoin.

        Retourne ``(code, copied)`` où ``code`` est ``\"copied\"``, ``\"kept\"``,
        ``\"missing\"`` (pas de clip source).
        """
        if not clip.exists():
            return "missing", False

        if exercise.animation_upload:
            try:
                existing = Path(exercise.animation_upload.path)
                if existing.exists() and existing.stat().st_size == clip.stat().st_size:
                    return "kept", False
            except Exception:
                pass

        data = ContentFile(clip.read_bytes(), name=clip.name)
        exercise.animation_upload.save(f"{clip.stem}.mp4", data, save=False)
        return "copied", True
