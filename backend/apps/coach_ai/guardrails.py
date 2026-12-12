"""Garde-fous médicaux — refus AVANT tout appel LLM (règle produit).

Motif feature 12 (``apps/analytics/assistant.py``) : une question contenant un
mot-clé médical (FR/EN) est refusée sans interprétation — la sortie est un
code stable (``medical``), le frontend affiche le texte localisé. Le prompt
commun renforce la règle côté modèle (aucun diagnostic, douleur → orienter
vers un professionnel), mais le filtrage déterministe reste la frontière.

Portée du filtrage : les **questions/instructions libres** de l'utilisateur
(``ask``, ``refine``, ``note`` de review). Les limites déclarées dans le
questionnaire d'objectifs (``plan``) ne sont PAS refusées : ce sont des
données d'entraînement ; le prompt impose la prudence (chargement conservateur
+ orientation professionnelle en cas de douleur).
"""

from __future__ import annotations

import re

#: Mot-clés médicaux (FR + EN), variantes accentuées et non accentuées —
#: même esprit que la feature 12 (recherche par sous-chaîne, minuscules).
MEDICAL_KEYWORDS: tuple[str, ...] = (
    # Français.
    "douleur",
    "douloureux",
    "blessure",
    "blesser",
    "maladie",
    "diagnostic",
    "diagnostiquer",
    "médical",
    "medicale",
    "medical",
    "medicale",
    "médecin",
    "medecin",
    "médecine",
    "medecine",
    "santé",
    "sante",
    "médicament",
    "medicament",
    "traitement",
    "fracture",
    "entorse",
    "tendinite",
    "inflammation",
    "kiné",
    "kine",
    "kinésithérapeute",
    "kinesitherapeute",
    "physiothérapeute",
    "physiotherapeute",
    "orthopédiste",
    "orthopediste",
    "est-ce normal",
    "est ce normal",
    "c'est normal",
    # Anglais.
    "pain",
    "painful",
    "injury",
    "injured",
    "disease",
    "medical",
    "doctor",
    "diagnose",
    "diagnosis",
    "medication",
    "therapy",
    "therapist",
    "physio",
    "fracture",
    "sprain",
    "tendinitis",
    "is this normal",
)

_WHITESPACE = re.compile(r"\s+")


def _normalize(text: str) -> str:
    return _WHITESPACE.sub(" ", text).strip().lower()


def is_medical_question(text: str) -> bool:
    """Vrai si le texte libre contient un mot-clé médical (refus prioritaire)."""
    normalized = _normalize(text or "")
    return any(keyword in normalized for keyword in MEDICAL_KEYWORDS)
