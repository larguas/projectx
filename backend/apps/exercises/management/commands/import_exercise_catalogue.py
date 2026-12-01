"""Importe le catalogue d'exercices ExerciseDB (MIT) dans la bibliothèque globale.

Usage : ``python manage.py import_exercise_catalogue [--data <chemin>]``

Source : ``data/catalogue_exercisedb.json`` — 1 323 exercices dont les noms,
muscles et instructions proviennent d'**ExerciseDB v1** (AscendAPI), relayés par
``hasaneyldrm/exercises-dataset`` sous licence **MIT** (cf. ``data/README.md``).

Ce qui n'est PAS importé, et pourquoi :
- les **descriptions** ont été écrites par openGym (AGPL) — on ne reprend que
  les champs MIT (nom, muscles, instructions + taxonomie factuelle) ;
- les **animations / photos** d'openGym sont licenciées par Gym Visual pour
  openGym uniquement — jamais copiées ici.

Comportement idempotent : chaque exercice est identifié par ``source_id``
(``exercisedb:<id>``). Relancer la commande met à jour les lignes existantes
sans en dupliquer et reconstruit leurs liens muscle. Les exercices personnels
(créés via l'API) ne sont jamais touchés (leur ``source_id`` est NULL).
"""

import json
from pathlib import Path

from django.apps import apps
from django.core.management.base import BaseCommand, CommandError

from apps.exercises.models import Exercise, ExerciseMuscle, Muscle


# Correspondance entre le libellé libre de muscle (ExerciseDB) et le code du
# catalogue projectx (cf. migration 0003). Un libellé absent de ce dictionnaire
# n'a pas d'équivalent dans le catalogue : la liaison est ignorée, rien n'est
# inventé (les libellés ignorés sont listés à l'issue de l'import).
MUSCLE_CODE_BY_LABEL = {
    "abs": "rectus_abdominis",
    "core": "rectus_abdominis",
    "lower abs": "rectus_abdominis",
    "obliques": "external_oblique",
    "quads": "rectus_femoris",
    "quadriceps": "rectus_femoris",
    "glutes": "gluteus_maximus",
    "hamstrings": "biceps_femoris",
    "calves": "gastrocnemius",
    "shins": "tibialis_anterior",
    "adductors": "adductors",
    "abductors": "gluteus_medius",
    "pectorals": "pectoralis_major",
    "chest": "pectoralis_major",
    "upper chest": "pectoralis_major",
    "front delts": "deltoid",
    "side delts": "deltoid",
    "rear delts": "deltoid",
    "delts": "deltoid",
    "biceps": "biceps_brachii",
    "triceps": "triceps_brachii",
    "forearms": "forearm_flexors",
    "grip muscles": "forearm_flexors",
    "lats": "latissimus_dorsi",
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
    help = "Importe le catalogue ExerciseDB (MIT) dans la bibliothèque d'exercices globale."

    def add_arguments(self, parser):
        parser.add_argument(
            "--data",
            dest="data_path",
            metavar="CHEMIN",
            help="Chemin du JSON de catalogue (défaut : data/catalogue_exercisedb.json).",
        )

    def handle(self, *args, **options):
        data_path = (
            Path(options["data_path"]) if options["data_path"] else self._default_data_path()
        )
        if not data_path.exists():
            raise CommandError(f"Catalogue introuvable : {data_path}")
        with open(data_path, encoding="utf-8") as fh:
            entries = json.load(fh)
        if not isinstance(entries, list) or not entries:
            raise CommandError(f"Catalogue invalide (attendu : liste non vide) : {data_path}")

        muscle_by_code = {m.code: m for m in Muscle.objects.all()}
        skipped_labels: set[str] = set()

        created = updated = linked = 0
        for entry in entries:
            source_id = f"exercisedb:{entry['id']}"
            movement_type = (
                Exercise.MovementType.ISOMETRIC
                if entry.get("category") == "isometric"
                else Exercise.MovementType.COMPOUND
            )
            exercise, was_created = Exercise.objects.update_or_create(
                source_id=source_id,
                defaults={
                    "name": entry["name"],
                    # Pas de description : celles d'openGym sont AGPL (cf. README).
                    "description": "",
                    "equipment": entry.get("equipment") or "",
                    "body_part": entry.get("bodyPart") or "",
                    "category": entry.get("category") or "",
                    "instructions": entry.get("instructions") or [],
                    "movement_type": movement_type,
                    "is_global": True,
                },
            )
            if was_created:
                created += 1
            else:
                updated += 1

            # Liens muscle reconstruits à chaque import (cible → principal).
            ExerciseMuscle.objects.filter(exercise=exercise).delete()
            for muscle, role in self._muscle_links(entry, muscle_by_code, skipped_labels):
                ExerciseMuscle.objects.create(exercise=exercise, muscle=muscle, role=role)
                linked += 1

        ignored = ", ".join(sorted(skipped_labels)) if skipped_labels else "aucun"
        self.stdout.write(
            self.style.SUCCESS(
                f"import_exercise_catalogue : {created} créé(s), {updated} mis à jour, "
                f"{linked} lien(s) muscle. Libellés sans équivalent ignorés : {ignored}"
            )
        )

    def _muscle_links(self, entry, muscle_by_code, skipped_labels):
        """Renvoie ``[(muscle, rôle)]`` déduits de la cible et des secondaires."""
        links = []
        seen_pks: set = set()

        def add(label, role):
            key = (label or "").strip().lower()
            if not key:
                return
            code = MUSCLE_CODE_BY_LABEL.get(key)
            if code is None:
                skipped_labels.add((label or "").strip())
                return
            muscle = muscle_by_code.get(code)
            if muscle is None or muscle.pk in seen_pks:
                return
            seen_pks.add(muscle.pk)
            links.append((muscle, role))

        add(entry.get("target"), ExerciseMuscle.Role.PRIMARY)
        for secondary in entry.get("secondaryMuscles") or []:
            add(secondary, ExerciseMuscle.Role.SECONDARY)
        return links

    def _default_data_path(self):
        app_path = Path(apps.get_app_config("exercises").path)
        return app_path / "data" / "catalogue_exercisedb.json"
