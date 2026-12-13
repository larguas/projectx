"""Validateurs par kind — LA frontière de sécurité (motif OpenGym ``validate.js``).

Le prompt guide le modèle ; RIEN n'est accepté sans validation ici. Chaque
validateur retourne la liste des erreurs (vide = valide) ; ces erreurs alimentent
le prompt de réparation (tour unique) puis, à épuisement, l'échec du travail.

Contrôles : contrat ``coach_contract: 1``, types, bornes numériques, listes
fermées (types de changement, jours), appartenance des identifiants
(``exercise_id``/``replacement_exercise_id`` dans la tranche fournie,
``workout_id``/exercice présent dans les routines visibles), indices du stage
``select`` dans l'intervalle du catalogue complet, ``why`` obligatoire sur
chaque changement/exercice.

Les clés supplémentaires sont TOLÉRÉES (ignorées à l'application) : la
sécurité porte sur les champs connus, pas sur la propreté du JSON.
"""

from __future__ import annotations

from dataclasses import dataclass, field

from apps.coach_ai.schemas import CONTRACT, REVIEW_CHANGE_TYPES

_DAYS = {
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
}

# Bornes validateur (légèrement plus larges que les invites : une réponse
# légèrement hors consigne ne doit pas gaspiller un tour de réparation).
_ANSWER_MAX = 8000
_TEXT_MAX = 1200
_ITEM_MAX = 300
_LIST_MAX = 6
_NAME_MAX = 120
_ROUTINE_NAME_MAX = 80
_WHY_MAX = 240
_NOTE_MAX = 160
_ROUTINES_MAX = 6
_EXERCISES_PER_ROUTINE_MAX = 12
_CHANGES_MAX = 12
_SELECT_MIN = 5
_SELECT_MAX = 300
_WEIGHT_MAX = 1000.0


@dataclass
class ValidationContext:
    """Contexte d'appartenance des identifiants (tranche + routines + catalogue)."""

    exercise_ids: frozenset[str] = field(default_factory=frozenset)
    workout_exercises: dict[str, set[str]] = field(default_factory=dict)
    #: Nombre de lignes de l'index complet (stage ``select`` uniquement).
    catalog_count: int = 0


def _is_int(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _check_text(errors: list[str], data: dict, key: str, *, required: bool, max_len: int) -> None:
    value = data.get(key)
    if value is None:
        if required:
            errors.append(f"« {key} » est obligatoire (texte).")
        return
    if not isinstance(value, str):
        errors.append(f"« {key} » doit être une chaîne de caractères.")
        return
    if required and not value.strip():
        errors.append(f"« {key} » ne peut pas être vide.")
    if len(value) > max_len:
        errors.append(f"« {key} » dépasse {max_len} caractères ({len(value)}).")


def _check_int_range(
    errors: list[str], data: dict, key: str, *, required: bool, low: int, high: int
) -> None:
    value = data.get(key)
    if value is None:
        if required:
            errors.append(f"« {key} » est obligatoire (entier {low}–{high}).")
        return
    if not _is_int(value):
        errors.append(f"« {key} » doit être un entier ({low}–{high}).")
        return
    if not low <= value <= high:
        errors.append(f"« {key} » hors bornes ({value} ∉ [{low}, {high}]).")


def _check_str_list(
    errors: list[str], data: dict, key: str, *, required: bool, max_items: int, max_len: int
) -> None:
    value = data.get(key)
    if value is None:
        if required:
            errors.append(f"« {key} » est obligatoire (liste de textes).")
        return
    if not isinstance(value, list):
        errors.append(f"« {key} » doit être une liste de textes.")
        return
    if len(value) > max_items:
        errors.append(f"« {key} » dépasse {max_items} entrées ({len(value)}).")
        return
    for index, item in enumerate(value):
        if not isinstance(item, str):
            errors.append(f"« {key}[{index}] » doit être une chaîne.")
        elif len(item) > max_len:
            errors.append(f"« {key}[{index}] » dépasse {max_len} caractères.")


# --- ask ------------------------------------------------------------------------------


def _validate_ask(data: dict, context: ValidationContext) -> list[str]:
    errors: list[str] = []
    _check_text(errors, data, "answer", required=True, max_len=_ANSWER_MAX)
    if "follow_ups" in data:
        _check_str_list(errors, data, "follow_ups", required=False, max_items=4, max_len=200)
    return errors


# --- debrief ---------------------------------------------------------------------------


def _validate_debrief(data: dict, context: ValidationContext) -> list[str]:
    errors: list[str] = []
    _check_int_range(errors, data, "score", required=True, low=0, high=10)
    _check_text(errors, data, "summary", required=True, max_len=_TEXT_MAX)
    _check_str_list(
        errors, data, "highlights", required=True, max_items=_LIST_MAX, max_len=_ITEM_MAX
    )
    _check_str_list(
        errors, data, "watch_items", required=True, max_items=_LIST_MAX, max_len=_ITEM_MAX
    )
    _check_str_list(
        errors, data, "next_time", required=True, max_items=_LIST_MAX, max_len=_ITEM_MAX
    )
    return errors


# --- plan / refine ---------------------------------------------------------------------


def _validate_plan_exercise(
    errors: list[str], item, index: int, context: ValidationContext
) -> None:
    prefix = f"routines.exercises[{index}]"
    if not isinstance(item, dict):
        errors.append(f"{prefix} doit être un objet.")
        return
    exercise_id = item.get("exercise_id")
    if not isinstance(exercise_id, str) or not exercise_id:
        errors.append(f"{prefix}.exercise_id est obligatoire (identifiant de la tranche).")
    elif exercise_id not in context.exercise_ids:
        errors.append(f"{prefix}.exercise_id hors tranche fournie ({exercise_id}).")
    _check_int_range(errors, item, "sets", required=True, low=1, high=20)
    has_reps = item.get("reps") is not None
    has_seconds = item.get("seconds") is not None
    if has_reps == has_seconds:
        errors.append(f"{prefix} doit préciser « reps » OU « seconds » (pas les deux, pas zéro).")
    if has_reps:
        _check_int_range(errors, item, "reps", required=False, low=1, high=100)
    if has_seconds:
        _check_int_range(errors, item, "seconds", required=False, low=5, high=3600)
    if item.get("weight_kg") is not None:
        if not _is_number(item["weight_kg"]) or not 0 <= item["weight_kg"] <= _WEIGHT_MAX:
            errors.append(f"{prefix}.weight_kg hors bornes (0–{_WEIGHT_MAX:.0f}).")
    if item.get("rest_seconds") is not None:
        _check_int_range(errors, item, "rest_seconds", required=False, low=0, high=600)
    if item.get("note") is not None:
        _check_text(errors, item, "note", required=False, max_len=_NOTE_MAX)
    _check_text(errors, item, "why", required=True, max_len=_WHY_MAX)


def _validate_plan(data: dict, context: ValidationContext) -> list[str]:
    errors: list[str] = []
    _check_text(errors, data, "name", required=True, max_len=_NAME_MAX)
    _check_text(errors, data, "summary", required=True, max_len=_TEXT_MAX)
    routines = data.get("routines")
    if not isinstance(routines, list) or not routines:
        errors.append("« routines » doit être une liste d'au moins une routine.")
        routines = []
    elif len(routines) > _ROUTINES_MAX:
        errors.append(f"« routines » dépasse {_ROUTINES_MAX} routines ({len(routines)}).")
        routines = routines[:_ROUTINES_MAX]
    for index, routine in enumerate(routines):
        prefix = f"routines[{index}]"
        if not isinstance(routine, dict):
            errors.append(f"{prefix} doit être un objet.")
            continue
        _check_text(errors, routine, "name", required=True, max_len=_ROUTINE_NAME_MAX)
        _check_text(errors, routine, "why", required=True, max_len=_WHY_MAX)
        exercises = routine.get("exercises")
        if not isinstance(exercises, list) or not exercises:
            errors.append(f"{prefix}.exercises doit être une liste d'au moins un exercice.")
            continue
        if len(exercises) > _EXERCISES_PER_ROUTINE_MAX:
            errors.append(f"{prefix}.exercises dépasse {_EXERCISES_PER_ROUTINE_MAX} exercices.")
            exercises = exercises[:_EXERCISES_PER_ROUTINE_MAX]
        for ex_index, item in enumerate(exercises):
            _validate_plan_exercise(errors, item, ex_index, context)
    if data.get("week_template") is not None:
        template = data["week_template"]
        if not isinstance(template, list) or len(template) > 8:
            errors.append("« week_template » doit être une liste d'au plus 8 jours.")
        else:
            for index, day in enumerate(template):
                if not isinstance(day, dict):
                    errors.append(f"week_template[{index}] doit être un objet.")
                    continue
                if day.get("day") not in _DAYS:
                    errors.append(f"week_template[{index}].day invalide (jour anglais attendu).")
                if day.get("routine") is not None and not isinstance(day["routine"], str):
                    errors.append(f"week_template[{index}].routine doit être un texte ou null.")
                if day.get("focus") is not None:
                    _check_text(errors, day, "focus", required=False, max_len=80)
    if data.get("progression") is not None:
        progression = data["progression"]
        if not isinstance(progression, dict):
            errors.append("« progression » doit être un objet.")
        else:
            _check_text(errors, progression, "policy", required=False, max_len=500)
            _check_text(errors, progression, "why", required=False, max_len=_WHY_MAX)
    return errors


# --- review ----------------------------------------------------------------------------


_CHANGE_FIELD_RULES: dict[str, tuple[str, int, int]] = {
    # type → (champ cible, borne basse, borne haute)
    "set_sets": ("sets", 1, 20),
    "set_reps": ("reps", 1, 100),
    "set_seconds": ("seconds", 5, 3600),
    "set_rest": ("rest_seconds", 0, 600),
}


def _validate_reorder(errors: list[str], change: dict, prefix: str, known: set[str]) -> None:
    """``orders`` : permutation COMPLÈTE des exercices actuels de la routine.

    Pas d'ajout ni de retrait via ce changement (``add_exercise`` /
    ``remove_exercise`` portent ces opérations) : la liste doit couvrir
    exactement ``known``, sans doublon.
    """
    orders = change.get("orders")
    if not isinstance(orders, list) or not orders:
        errors.append(
            f"{prefix}.orders doit être la liste COMPLÈTE des exercices de la "
            "routine, dans l'ordre souhaité."
        )
        return
    seen: set[str] = set()
    for index, value in enumerate(orders):
        if not isinstance(value, str) or not value:
            errors.append(f"{prefix}.orders[{index}] doit être un identifiant d'exercice.")
        elif value not in known:
            errors.append(f"{prefix}.orders[{index}] hors routine visée ({value}).")
        elif value in seen:
            errors.append(f"{prefix}.orders contient un doublon ({value}).")
        else:
            seen.add(value)
    if seen != known:
        errors.append(
            f"{prefix}.orders doit être une permutation exacte des {len(known)} exercices "
            f"de la routine ({len(seen)} identifiants valides, doublons exclus)."
        )


def _validate_review(data: dict, context: ValidationContext) -> list[str]:
    errors: list[str] = []
    _check_text(errors, data, "summary", required=True, max_len=_TEXT_MAX)
    changes = data.get("changes")
    if not isinstance(changes, list):
        errors.append("« changes » doit être une liste (vide si aucun changement).")
        return errors
    if len(changes) > _CHANGES_MAX:
        errors.append(f"« changes » dépasse {_CHANGES_MAX} changements ({len(changes)}).")
        changes = changes[:_CHANGES_MAX]
    for index, change in enumerate(changes):
        prefix = f"changes[{index}]"
        if not isinstance(change, dict):
            errors.append(f"{prefix} doit être un objet.")
            continue
        change_type = change.get("type")
        if change_type not in REVIEW_CHANGE_TYPES:
            errors.append(f"{prefix}.type invalide : parmi {', '.join(REVIEW_CHANGE_TYPES)}.")
            continue
        workout_id = change.get("workout_id")
        if not isinstance(workout_id, str) or workout_id not in context.workout_exercises:
            errors.append(f"{prefix}.workout_id hors routines visibles ({workout_id}).")
            continue
        _check_text(errors, change, "why", required=True, max_len=_WHY_MAX)
        known_workout_exercises = context.workout_exercises.get(workout_id, set())

        def _require_in_workout(change: dict, prefix: str, known: set[str]) -> str | None:
            """Vérifie que ``exercise_id`` est de la tranche ET dans la routine."""
            value = change.get("exercise_id")
            if not isinstance(value, str) or not value:
                errors.append(f"{prefix}.exercise_id est obligatoire.")
                return None
            if value not in context.exercise_ids:
                errors.append(f"{prefix}.exercise_id hors tranche fournie ({value}).")
                return None
            if value not in known:
                errors.append(f"{prefix}.exercise_id absent de la routine visée ({value}).")
                return None
            return value

        if change_type in _CHANGE_FIELD_RULES:
            field_name, low, high = _CHANGE_FIELD_RULES[change_type]
            _require_in_workout(change, prefix, known_workout_exercises)
            _check_int_range(errors, change, field_name, required=True, low=low, high=high)
        elif change_type == "set_weight":
            _require_in_workout(change, prefix, known_workout_exercises)
            value = change.get("weight_kg")
            if not _is_number(value) or not 0 <= value <= _WEIGHT_MAX:
                errors.append(f"{prefix}.weight_kg obligatoire (0–{_WEIGHT_MAX:.0f}).")
        elif change_type in ("swap_exercise", "add_exercise"):
            _require_in_workout(change, prefix, known_workout_exercises)
            if change_type == "swap_exercise":
                replacement = change.get("replacement_exercise_id")
                if not isinstance(replacement, str) or replacement not in context.exercise_ids:
                    errors.append(
                        f"{prefix}.replacement_exercise_id doit venir de la tranche fournie."
                    )
            if change_type == "add_exercise":
                _check_int_range(errors, change, "sets", required=True, low=1, high=20)
        elif change_type == "remove_exercise":
            _require_in_workout(change, prefix, known_workout_exercises)
        elif change_type == "reorder_exercises":
            _validate_reorder(errors, change, prefix, known_workout_exercises)
        elif change_type == "rename_workout":
            _check_text(errors, change, "name", required=True, max_len=_ROUTINE_NAME_MAX)
        elif change_type == "set_notes":
            _check_text(errors, change, "notes", required=True, max_len=_NOTE_MAX)
        # ``delete_workout`` : ``workout_id`` déjà contrôlé, pas de champ
        # supplémentaire — la règle inter-changements ci-dessous borne sa portée.

    # ``delete_workout`` est destructif : jamais combiné avec un autre
    # changement sur la même routine (ni dupliqué).
    deleted_ids = [
        change.get("workout_id")
        for change in changes
        if isinstance(change, dict) and change.get("type") == "delete_workout"
    ]
    for workout_id in sorted(set(deleted_ids)):
        if deleted_ids.count(workout_id) > 1:
            errors.append(f"delete_workout en double sur la routine {workout_id}.")
        if any(
            isinstance(change, dict)
            and change.get("type") != "delete_workout"
            and change.get("workout_id") == workout_id
            for change in changes
        ):
            errors.append(
                f"delete_workout sur {workout_id} : aucun autre changement ne peut "
                "viser la même routine."
            )
    return errors


# --- select (stage 1 de plan/review) -------------------------------------------------------


def _validate_selection(data: dict, context: ValidationContext) -> list[str]:
    """Indices de ``selected`` : entiers dans l'intervalle du catalogue, 5–300.

    La déduplication est tolérée (le serveur résout les indices en UUID) ;
    seule la taille APRÈS déduplication est bornée par ``_SELECT_MIN``.
    """
    errors: list[str] = []
    selected = data.get("selected")
    if not isinstance(selected, list):
        errors.append("« selected » doit être une liste d'indices (entiers).")
        return errors
    if len(selected) > _SELECT_MAX:
        errors.append(f"« selected » dépasse {_SELECT_MAX} exercices ({len(selected)}).")
        selected = selected[:_SELECT_MAX]
    valid: set[int] = set()
    for index, value in enumerate(selected):
        if not _is_int(value):
            errors.append(f"selected[{index}] doit être un entier (index du catalogue).")
            continue
        if not 0 <= value < context.catalog_count:
            errors.append(
                f"selected[{index}] hors catalogue ({value} ∉ [0, {context.catalog_count - 1}])."
            )
            continue
        valid.add(value)
    if len(valid) < _SELECT_MIN:
        errors.append(
            f"sélection insuffisante : au moins {_SELECT_MIN} exercices valides "
            f"(unicité comprise — {len(valid)} fournis)."
        )
    return errors


# --- Point d'entrée ----------------------------------------------------------------------


_VALIDATORS = {
    "ask": _validate_ask,
    "debrief": _validate_debrief,
    "plan": _validate_plan,
    "refine": _validate_plan,
    "review": _validate_review,
    "select": _validate_selection,
}


def validate_output(kind: str, data: dict, context: ValidationContext) -> list[str]:
    """Valide une sortie LLM pour ``kind`` ; retourne la liste des erreurs.

    Contrat vérifié en premier : ``coach_contract`` doit valoir ``1`` (sinon
    la réponse est hors tâche — on s'arrête là, le tour de réparation repart
    du contrat). Listes vides = sortie valide.
    """
    if not isinstance(data, dict):
        return ["la réponse doit être un objet JSON."]
    if data.get("coach_contract") != CONTRACT:
        return [f"contrat manquant : « coach_contract » doit valoir {CONTRACT}."]
    validator = _VALIDATORS.get(kind)
    if validator is None:
        return [f"kind inconnu : {kind}."]
    return validator(data, context)
