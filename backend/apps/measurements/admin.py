"""Admin Django de la feature 07 (app ``measurements``).

Consultation en LECTURE SEULE : le chemin opérationnel est l'API (ingestion
par blocs via ``POST /sessions/{id}/data/``, finalisation par tâche Celery) —
éditer ces lignes à la main casserait les invariants (offsets dans les
segments, checksums d'idempotence, compteurs). Les fichiers bruts ne sont
JAMAIS servis depuis l'admin : seuls les métadonnées (chemin relatif, taille,
checksum) sont visibles.
"""

from django.contrib import admin

from apps.measurements.models import DataBlock, IngestionStats, RawFile, RawSegment


@admin.register(RawSegment)
class RawSegmentAdmin(admin.ModelAdmin):
    """Segments bruts par flux ``(session, device, data_type)``."""

    list_display = (
        "id",
        "session",
        "device",
        "data_type",
        "index",
        "n_blocks",
        "size_bytes",
        "sealed",
    )
    list_filter = ("data_type", "sealed")
    search_fields = ("storage_path", "session__athlete__user__email")
    readonly_fields = (
        "id",
        "session",
        "device",
        "data_type",
        "index",
        "storage_path",
        "n_blocks",
        "size_bytes",
        "sealed",
        "created_at",
    )


@admin.register(DataBlock)
class DataBlockAdmin(admin.ModelAdmin):
    """Métadonnées des blocs reçus (aucun échantillon en base)."""

    list_display = (
        "id",
        "session",
        "device",
        "data_type",
        "sequence_number",
        "n_samples",
        "segment",
        "offset",
        "length",
        "received_at",
    )
    list_filter = ("data_type", "status")
    search_fields = ("checksum", "session__athlete__user__email")
    readonly_fields = (
        "id",
        "session",
        "device",
        "sequence_number",
        "data_type",
        "sample_rate",
        "acquired_at",
        "received_at",
        "n_samples",
        "channel_ids",
        "checksum",
        "segment",
        "offset",
        "length",
        "encoding",
        "status",
    )


@admin.register(RawFile)
class RawFileAdmin(admin.ModelAdmin):
    """Fichiers consolidés de fin de séance."""

    list_display = (
        "id",
        "session",
        "device",
        "data_type",
        "format",
        "size_bytes",
        "n_samples",
        "finalized_at",
    )
    list_filter = ("format", "data_type")
    search_fields = ("storage_path", "checksum", "session__athlete__user__email")
    readonly_fields = (
        "id",
        "session",
        "device",
        "data_type",
        "storage_path",
        "size_bytes",
        "checksum",
        "n_samples",
        "sample_rate",
        "format",
        "finalized_at",
    )


@admin.register(IngestionStats)
class IngestionStatsAdmin(admin.ModelAdmin):
    """Compteurs d'ingestion par flux."""

    list_display = (
        "id",
        "session",
        "device",
        "data_type",
        "blocks_received",
        "last_sequence",
        "declared_dropped_samples",
        "last_received_at",
    )
    list_filter = ("data_type",)
    search_fields = ("session__athlete__user__email",)
    readonly_fields = (
        "id",
        "session",
        "device",
        "data_type",
        "blocks_received",
        "last_sequence",
        "declared_dropped_samples",
        "last_received_at",
    )
