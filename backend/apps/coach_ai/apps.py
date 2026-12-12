from django.apps import AppConfig


class CoachAiConfig(AppConfig):
    """Feature 16 : Coach IA génératif (LLM local de l'instance)."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.coach_ai"
    label = "coach_ai"
    verbose_name = "Coach IA"
