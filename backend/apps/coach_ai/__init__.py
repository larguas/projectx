"""Feature 16 — Coach IA : assistant génératif branché sur un LLM local.

App isolée : client OpenAI-compatible (``llm.py``), prompts versionnés
(``prompts/``), payload allowlist borné (``context.py``), garde-fous médicaux
(``guardrails.py``), validateurs = frontière de sécurité (``validate.py``),
travaux Celery (``tasks.py``) et persistance des conversations/propositions
(``models.py``). Voir ``docs/16-coach-ai.md`` pour le contrat complet.
"""
