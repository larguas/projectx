"""Admin Django de la feature 11 (app ``imports``) : suivi exploitation.

La création des jobs et des rapports passe par l'API ; l'admin sert au suivi
des statuts et à la consultation du rapport d'erreurs — pas d'ajout manuel de
fichier.
"""

from django.contrib import admin

from apps.imports.models import ImportJob, SessionReport


@admin.register(ImportJob)
class ImportJobAdmin(admin.ModelAdmin):
    """Jobs d'import CSV : statut, séance créée et rapport d'erreurs."""

    list_display = ("id", "athlete", "file_size", "status", "session", "created_at")
    list_filter = ("status",)
    search_fields = ("athlete__user__email",)
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(SessionReport)
class SessionReportAdmin(admin.ModelAdmin):
    """Rapports de séance : format, statut et fichier généré."""

    list_display = ("id", "session", "format", "status", "created_at")
    list_filter = ("format", "status")
    search_fields = ("created_by__email",)
    readonly_fields = ("id", "created_at", "updated_at")
