"""Assembleur de prompts — sources ``.md`` versionnées (motif OpenGym).

Les prompts vivent dans ``prompts/*.md`` (lisibilité, relecture produit) ; ce
module les charge ( mémoïsé) et construit les messages de la conversation
envoyée au LLM :

- ``system``  = ``common.md`` + le fichier de la tâche ;
- ``user``    = le payload JSON (allowlist — voir ``context.py``) ;
- réparation  = payload + réponse précédente + erreurs de validation
  (``repair.md``) — UN seul tour, jamais de boucle.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path

PROMPTS_DIR = Path(__file__).resolve().parent / "prompts"

#: clé de tâche → fichier source du prompt.
_TASK_PROMPTS: dict[str, str] = {
    "ask": "ask",
    "debrief": "debrief",
    "plan": "plan",
    "refine": "refine",
    "review": "review",
    "select": "select",
}


@cache
def _read(name: str) -> str:
    """Contenu d'un fichier prompt (mémoïsé — fichiers figés au commit)."""
    return (PROMPTS_DIR / f"{name}.md").read_text(encoding="utf-8").strip()


def system_prompt(prompt_key: str) -> str:
    """Prompt système complet : règles communes + règles de la tâche."""
    if prompt_key not in _TASK_PROMPTS:
        raise KeyError(f"prompt inconnu : {prompt_key}")
    return f"{_read('common')}\n\n{_read(_TASK_PROMPTS[prompt_key])}"


def repair_prompt(errors: list[str]) -> str:
    """Prompt de réparation : erreurs exactes de validation (tour unique)."""
    listed = "\n".join(f"- {err}" for err in errors) or "- (aucune erreur listée)"
    return _read("repair").replace("{errors}", listed)


def build_messages(
    *,
    prompt_key: str,
    payload: dict,
    repair: tuple[str, list[str]] | None = None,
) -> list[dict]:
    """Messages de chat pour un appel LLM.

    Args:
        prompt_key: ``ask`` / ``debrief`` / ``plan`` / ``refine`` / ``review``.
        payload: contexte JSON (déjà construit par ``context.py``).
        repair: ``(réponse brute précédente, erreurs)`` — ajoute les deux
            tours de réparation (assistant + consignes) après le payload.

    Returns:
        Liste de messages ``{"role", "content"}`` prête pour
        ``chat/completions``.
    """
    messages: list[dict] = [
        {"role": "system", "content": system_prompt(prompt_key)},
        {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
    ]
    if repair is not None:
        previous_raw, errors = repair
        messages.append({"role": "assistant", "content": previous_raw})
        messages.append({"role": "user", "content": repair_prompt(errors)})
    return messages
