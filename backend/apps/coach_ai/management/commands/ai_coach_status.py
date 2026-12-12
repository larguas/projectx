"""Diagnostic admin du Coach IA (feature 16) — motif « test admin » OpenGym.

Usage::

    python manage.py ai_coach_status          # configuration + compteurs
    python manage.py ai_coach_status --ping   # + aller-retour LLM réel

La clé API n'est JAMAIS affichée (masquée). ``--ping`` poste une micro-question
(``ask``) et affiche la réponse brute du modèle — vérification de bout en bout
point d'entrée / modèle / quota d'un coup. En mode fixture, le ping est
simulé (aucun appel réseau).
"""

from django.core.management.base import BaseCommand, CommandError

from apps.coach_ai.config import get_config


class Command(BaseCommand):
    help = "Diagnostic du Coach IA : configuration, compteurs, --ping aller-retour réel."

    def add_arguments(self, parser):
        parser.add_argument(
            "--ping",
            action="store_true",
            help="Émet une micro-question au LLM et affiche la réponse.",
        )

    def handle(self, *args, **options):
        from django.utils import timezone

        from apps.coach_ai.models import AiJob

        config = get_config()
        today = timezone.localdate()

        self.stdout.write("Coach IA — configuration (AI_COACH_*)")
        self.stdout.write(f"  enabled          : {config.enabled}")
        self.stdout.write(f"  configured       : {config.configured}")
        self.stdout.write(f"  fixture          : {config.fixture}")
        self.stdout.write(f"  base_url         : {config.base_url or '(vide)'}")
        self.stdout.write(f"  model            : {config.model or '(vide)'}")
        self.stdout.write(f"  api_key          : {'********' if config.api_key else '(aucune)'}")
        self.stdout.write(f"  temperature      : {config.temperature}")
        self.stdout.write(f"  max_output_tokens: {config.max_output_tokens}")
        self.stdout.write(
            f"  timeout          : {config.timeout_seconds}s (job {config.job_timeout_seconds}s)"
        )
        self.stdout.write(
            f"  caps             : {config.daily_cap_per_user}/user, {config.daily_cap_instance or '∞'}/instance"
        )
        self.stdout.write(f"  max_message_chars: {config.max_message_chars}")
        self.stdout.write(f"  history_messages : {config.history_messages}")
        self.stdout.write(
            f"  travaux du jour : {AiJob.objects.filter(created_at__date=today).count()}"
        )

        if not (config.configured or config.fixture):
            self.stdout.write(
                self.style.WARNING(
                    "→ Coach IA INACTIF : définissez AI_COACH_ENABLED + AI_COACH_BASE_URL "
                    "+ AI_COACH_MODEL dans backend/.env (voir .env.example)."
                )
            )
            return

        if options["ping"]:
            if config.fixture:
                self.stdout.write("→ ping fixture : aucun appel réseau (mode fixture).")
                return
            self._ping(config)

    def _ping(self, config):
        from apps.coach_ai.llm import LLMError, OpenAICompatClient, extract_json
        from apps.coach_ai.schemas import ASK_SCHEMA

        messages = [
            {
                "role": "system",
                "content": "Tu réponds en JSON strict. Contrat : coach_contract=1.",
            },
            {
                "role": "user",
                "content": (
                    'Réponds exactement : {"coach_contract": 1, "answer": "pong", "follow_ups": []}'
                ),
            },
        ]
        client = OpenAICompatClient(config)
        try:
            result = client.chat(
                messages=messages,
                schema=ASK_SCHEMA,
                schema_name="coach_ping",
                kind="ask",
                payload={},
            )
        except LLMError as exc:
            raise CommandError(f"ping échoué : [{exc.code}] {exc.message}") from exc
        try:
            data = extract_json(result.content)
        except ValueError as exc:
            raise CommandError(f"ping : réponse non JSON : {result.content[:200]!r}") from exc
        self.stdout.write(
            self.style.SUCCESS(
                f"→ ping OK : modèle={result.model} finish={result.finish_reason} "
                f"tokens={result.usage.get('total_tokens')} answer={data.get('answer')!r}"
            )
        )
