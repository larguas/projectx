from django.apps import AppConfig


class PrivacyConfig(AppConfig):
    """Feature 14 : droits RGPD — journal d'accès, export de données, suppression, consentements."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.privacy"
    label = "privacy"
    verbose_name = "Confidentialité (RGPD)"
