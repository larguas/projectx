from django.apps import AppConfig


class SubscriptionsConfig(AppConfig):
    """Feature 13 : abonnements et droits."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.subscriptions"
    label = "subscriptions"
    verbose_name = "Abonnements"
