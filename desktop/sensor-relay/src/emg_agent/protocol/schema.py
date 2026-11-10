"""Validation des blocs contre le schéma JSON partagé (protocole v1.0).

La copie embarquée ``block.schema.json`` est produite par ``make sync-protocol``
depuis ``shared/protocol/block.schema.json`` ; un test de dérive (``tests/``)
garantit qu'elle reste identique au fichier source du dépôt.

jsonschema ne vérifie pas les ``format`` par défaut : on enregistre donc un vrai
checkeur ``date-time`` (ISO-8601 avec partie temporelle) pour que les horodatages
mal formés soient effectivement rejetés, et non seulement typés ``string``.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from datetime import datetime
from functools import lru_cache
from pathlib import Path
from typing import Any, cast

from jsonschema import Draft202012Validator, FormatChecker

#: Nom du schéma embarqué dans le package (copie de ``shared/protocol/``).
SCHEMA_FILE_NAME: str = "block.schema.json"


class BlockValidationError(ValueError):
    """Bloc non conforme au protocole.

    :attr:`errors` contient un message lisible par erreur (chemin JSON + détail),
    prêt à être journalisé ou renvoyé en ``422``.
    """

    def __init__(self, errors: list[str]) -> None:
        self.errors: list[str] = list(errors)
        detail = "\n".join(f"- {error}" for error in self.errors)
        message = f"bloc non conforme au protocole ({len(self.errors)} erreur(s)) :\n{detail}"
        super().__init__(message)


def schema_path() -> Path:
    """Chemin de la copie embarquée du schéma (même répertoire que ce module)."""
    return Path(__file__).resolve().parent / SCHEMA_FILE_NAME


@lru_cache(maxsize=1)
def load_schema() -> dict[str, Any]:
    """Charge une seule fois le schéma JSON embarqué."""
    with schema_path().open(encoding="utf-8") as file:
        return cast("dict[str, Any]", json.load(file))


_FORMAT_CHECKER: FormatChecker = FormatChecker()

# jsonschema ne fournit pas de ``py.typed`` : on précise le type du décorateur
# (il renvoie la fonction enregistrée, inchangée) pour satisfaire mypy strict.
_DateTimeChecker = Callable[[object], bool]


@cast("Callable[[_DateTimeChecker], _DateTimeChecker]", _FORMAT_CHECKER.checks("date-time"))
def _check_date_time(value: object) -> bool:
    """Vérifie un horodatage ISO-8601 avec partie temporelle (RFC 3339).

    ``datetime.fromisoformat`` (3.12) accepte le suffixe ``Z`` et les offsets ;
    on normalise ``Z`` en ``+00:00`` et on exige la présence de l'heure
    (``fromisoformat`` accepterait une date seule, ce que le format
    ``date-time`` n'autorise pas).
    """
    if not isinstance(value, str):
        return False
    candidate = value[:-1] + "+00:00" if value[-1:] in {"Z", "z"} else value
    try:
        datetime.fromisoformat(candidate)
    except ValueError:
        return False
    return "t" in candidate.lower()


@lru_cache(maxsize=1)
def _validator() -> Draft202012Validator:
    """Valideur 2020-12 construit une seule fois sur le schéma embarqué."""
    schema = load_schema()
    Draft202012Validator.check_schema(schema)  # le schéma lui-même doit être valide
    return Draft202012Validator(schema, format_checker=_FORMAT_CHECKER)


def _format_path(path: Iterator[object]) -> str:
    """Formate un chemin JSON (``channels/0/samples``) ; « racine » si vide."""
    parts = [str(part) for part in path]
    return ".".join(parts) if parts else "<racine>"


def validate_block(block: dict[str, Any]) -> None:
    """Valide un bloc au **format fil** (dict JSON) contre le schéma embarqué.

    À appeler sur ``block.to_wire()`` : c'est exactement cette
    forme qui part vers le backend et que le schéma décrit.

    :raises BlockValidationError: si le bloc ne respecte pas le protocole,
        avec un message par erreur (chemin + détail).
    """
    errors = [
        f"{_format_path(error.absolute_path)} : {error.message}"
        for error in _validator().iter_errors(block)
    ]
    if errors:
        raise BlockValidationError(errors)
