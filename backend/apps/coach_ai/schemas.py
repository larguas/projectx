"""Schemas JSON de sortie par kind (motif OpenGym ``core/schemas.js``).

Ils sont envoyés au LLM en ``response_format`` (échelle de compatibilité :
``json_schema → json_object → aucun`` — voir ``llm.py``). Voluntairesment
**plats** (pas de ``$ref``/``anyOf`` : le convertisseur de grammaires des
serveurs locaux comme llama.cpp bute dessus). Les contraintes fines (longueurs
de texte, bornes numériques, appartenance des identifiants) sont vérifiées par
``validate.py`` — le schéma ne fait que guider le modèle.

Toujours : ``coach_contract`` vaut ``1`` (contrat d'appartenance vérifié après
extraction — un modèle qui « improvise » hors tâche est rejeté).
"""

from __future__ import annotations

#: Contrat commun : première clé de toute réponse valide.
CONTRACT = 1

_COMMON_PROPS = {"coach_contract": {"type": "integer", "enum": [CONTRACT]}}

#: ``ask`` — réponse textuelle + suggestions de suivi (optionnelles).
ASK_SCHEMA: dict = {
    "type": "object",
    "properties": {
        **_COMMON_PROPS,
        "answer": {"type": "string"},
        "follow_ups": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["coach_contract", "answer"],
    "additionalProperties": False,
}

#: ``debrief`` — lecture d'une séance : score /10 + textes bornés.
DEBRIEF_SCHEMA: dict = {
    "type": "object",
    "properties": {
        **_COMMON_PROPS,
        "score": {"type": "integer"},
        "summary": {"type": "string"},
        "highlights": {"type": "array", "items": {"type": "string"}},
        "watch_items": {"type": "array", "items": {"type": "string"}},
        "next_time": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["coach_contract", "score", "summary", "highlights", "watch_items", "next_time"],
    "additionalProperties": False,
}

#: ``plan`` / ``refine`` — programme hebdomadaire applicable (routines → Workout).
PLAN_SCHEMA: dict = {
    "type": "object",
    "properties": {
        **_COMMON_PROPS,
        "name": {"type": "string"},
        "summary": {"type": "string"},
        "routines": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "why": {"type": "string"},
                    "exercises": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "exercise_id": {"type": "string"},
                                "sets": {"type": "integer"},
                                "reps": {"type": "integer"},
                                "seconds": {"type": "integer"},
                                "weight_kg": {"type": "number"},
                                "rest_seconds": {"type": "integer"},
                                "note": {"type": "string"},
                                "why": {"type": "string"},
                            },
                            "required": ["exercise_id", "sets"],
                            "additionalProperties": False,
                        },
                    },
                },
                "required": ["name", "exercises"],
                "additionalProperties": False,
            },
        },
        "week_template": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "day": {
                        "type": "string",
                        "enum": [
                            "monday",
                            "tuesday",
                            "wednesday",
                            "thursday",
                            "friday",
                            "saturday",
                            "sunday",
                        ],
                    },
                    "routine": {"type": ["string", "null"]},
                    "focus": {"type": "string"},
                },
                "required": ["day"],
                "additionalProperties": False,
            },
        },
        "progression": {
            "type": "object",
            "properties": {
                "policy": {"type": "string"},
                "why": {"type": "string"},
            },
            "additionalProperties": False,
        },
    },
    "required": ["coach_contract", "name", "summary", "routines"],
    "additionalProperties": False,
}

#: ``select`` — stage 1 de ``plan``/``review`` : indices d'exercices choisis
#: dans l'index complet (``exercises.catalog``). Bornes validées par
#: ``validate.py`` (5–300, dans l'intervalle) — le schéma ne fait que guider.
SELECT_SCHEMA: dict = {
    "type": "object",
    "properties": {
        **_COMMON_PROPS,
        "selected": {"type": "array", "items": {"type": "integer"}},
    },
    "required": ["coach_contract", "selected"],
    "additionalProperties": False,
}

#: Types de changement bornés d'une ``review`` (liste fermée — voir validate.py).
#: Parité avec l'API ``/workouts/`` : champs simples des lignes (séries,
#: répétitions, secondes isométriques, charge, repos), ajout / retrait /
#: remplacement / réordonnancement d'exercices, et niveau routine (renommer,
#: note, supprimer). Pyramid / circuit : écart documenté (itération suivante).
REVIEW_CHANGE_TYPES: tuple[str, ...] = (
    "swap_exercise",
    "set_sets",
    "set_reps",
    "set_seconds",
    "set_weight",
    "set_rest",
    "add_exercise",
    "remove_exercise",
    "reorder_exercises",
    "rename_workout",
    "set_notes",
    "delete_workout",
)

#: ``review`` — jeu de changements sur les Workout existants.
REVIEW_SCHEMA: dict = {
    "type": "object",
    "properties": {
        **_COMMON_PROPS,
        "summary": {"type": "string"},
        "changes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "type": {"type": "string", "enum": list(REVIEW_CHANGE_TYPES)},
                    "workout_id": {"type": "string"},
                    "exercise_id": {"type": "string"},
                    "replacement_exercise_id": {"type": "string"},
                    "sets": {"type": "integer"},
                    "reps": {"type": "integer"},
                    "seconds": {"type": "integer"},
                    "weight_kg": {"type": "number"},
                    "rest_seconds": {"type": "integer"},
                    "notes": {"type": "string"},
                    "name": {"type": "string"},
                    "orders": {"type": "array", "items": {"type": "string"}},
                    "why": {"type": "string"},
                },
                "required": ["type", "workout_id", "why"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["coach_contract", "summary", "changes"],
    "additionalProperties": False,
}

#: kind de travail → schema de sortie (``plan`` et ``refine`` partagent PLAN_SCHEMA).
SCHEMAS: dict[str, dict] = {
    "ask": ASK_SCHEMA,
    "debrief": DEBRIEF_SCHEMA,
    "plan": PLAN_SCHEMA,
    "refine": PLAN_SCHEMA,
    "review": REVIEW_SCHEMA,
    "select": SELECT_SCHEMA,
}
