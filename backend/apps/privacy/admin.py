"""Admin Django de la feature 14 (app ``privacy``) : consultation seule.

L'export est généré par la task Celery (jamais ici) ; la suppression passe
par l'API (``DELETE /api/v1/privacy/account/``) — l'admin ne fait qu'afficher.
"""

from django.contrib import admin

from apps.privacy.models import Consent, PrivacyExport


@admin.register(PrivacyExport)
class PrivacyExportAdmin(admin.ModelAdmin):
    """Jobs d'export : lecture seule (la génération reste la task Celery)."""

    list_display = ("id", "user", "status", "include_audit", "created_at", "finished_at")
    list_filter = ("status",)
    search_fields = ("user__email", "id")
    readonly_fields = (
        "id",
        "user",
        "status",
        "include_audit",
        "file",
        "error",
        "created_at",
        "updated_at",
        "started_at",
        "finished_at",
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Consent)
class ConsentAdmin(admin.ModelAdmin):
    """Consentements de l'utilisateur : lecture seule."""

    list_display = ("user", "document", "version", "accepted_at", "created_at")
    list_filter = ("document",)
    search_fields = ("user__email",)
    readonly_fields = (
        "id",
        "user",
        "document",
        "version",
        "accepted_at",
        "ip",
        "user_agent",
        "created_at",
    )

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
