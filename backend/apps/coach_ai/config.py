"""Réglages admin du Coach IA (variables ``AI_COACH_*`` — voir docs/16-coach-ai.md).

L'utilisateur final ne configure RIEN : toutes les valeurs viennent de
l'environnement (``.env`` via django-environ, règle AGENT.md « aucun secret
dans le code »). ``get_config()`` lit les réglages Django à chaud (un
redémarrage du processus suffit après modification du ``.env``).
"""

from __future__ import annotations

from dataclasses import dataclass

from django.conf import settings


@dataclass(frozen=True)
class CoachAiConfig:
    """Snapshot immuable des réglages ``AI_COACH_*`` pour une requête/exécution."""

    enabled: bool
    base_url: str
    api_key: str
    model: str
    temperature: float
    max_output_tokens: int
    timeout_seconds: int
    job_timeout_seconds: int
    max_message_chars: int
    daily_cap_per_user: int
    daily_cap_instance: int
    history_messages: int
    fixture: bool

    @property
    def configured(self) -> bool:
        """Vrai si un appel LLM est possible (activé + point d'entrée + modèle).

        La clé est optionnelle (certains serveurs locaux n'exigent pas de
        jeton) : son absence ne bloque pas la configuration.
        """
        return bool(self.enabled and self.base_url and self.model)


def get_config() -> CoachAiConfig:
    """Construit le snapshot depuis les réglages Django (défaux sûrs)."""
    return CoachAiConfig(
        enabled=bool(getattr(settings, "AI_COACH_ENABLED", False)),
        base_url=str(getattr(settings, "AI_COACH_BASE_URL", "") or ""),
        api_key=str(getattr(settings, "AI_COACH_API_KEY", "") or ""),
        model=str(getattr(settings, "AI_COACH_MODEL", "") or ""),
        temperature=float(getattr(settings, "AI_COACH_TEMPERATURE", 0.0)),
        max_output_tokens=int(getattr(settings, "AI_COACH_MAX_OUTPUT_TOKENS", 16384)),
        timeout_seconds=int(getattr(settings, "AI_COACH_TIMEOUT_SECONDS", 300)),
        job_timeout_seconds=int(getattr(settings, "AI_COACH_JOB_TIMEOUT_SECONDS", 600)),
        max_message_chars=int(getattr(settings, "AI_COACH_MAX_MESSAGE_CHARS", 2000)),
        daily_cap_per_user=int(getattr(settings, "AI_COACH_DAILY_CAP_PER_USER", 30)),
        daily_cap_instance=int(getattr(settings, "AI_COACH_DAILY_CAP_INSTANCE", 0)),
        history_messages=int(getattr(settings, "AI_COACH_HISTORY_MESSAGES", 20)),
        fixture=bool(getattr(settings, "AI_COACH_FIXTURE", False)),
    )
