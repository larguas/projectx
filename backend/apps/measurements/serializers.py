"""Sérialiseur de validation des blocs d'acquisition (feature 07).

Le sérialiseur contrôle la FORME d'un bloc (types, champs requis, enum
``data_type``, stricte — ``additionalProperties: false`` du schéma
``shared/protocol/block.schema.json``). Les règles MÉTIER qui exigent la base
(appareil de la séance, canaux déclarés, cohérence ``sample_rate``, limites de
taille) sont appliquées en service (``apps.measurements.services``) : chaque
bloc invalide y est rejeté individuellement avec un code stable
(``unknown_device``, ``unknown_channel``, …) plutôt qu'une erreur de requête
entière.

Identité d'un canal : le protocole porte des ``channel_id`` EN CHAÎNE ; la
séance déclare des numéros entiers (``SessionChannel.channel_id``). La forme
canonique est ``ch_<n:>02d>`` (ex. canal 1 → ``"ch_01"`` — même convention que
le fichier de référence ``tests/data/sample_emg_imu.npz``) ; la validation
accepte ``ch_<n>`` avec n'importe quel padding et rejoute sur l'entier.
"""

from __future__ import annotations

import re

from rest_framework import serializers

from apps.measurements.models import RawFile
from apps.sessions.models import SessionChannel

#: Enum ``data_type`` du protocole v1.0 — même ensemble que
#: ``SessionChannel.DataType`` (source unique : le modèle).
PROTOCOL_DATA_TYPES = [choice.value for choice in SessionChannel.DataType]

#: Forme des ``channel_id`` du protocole : ``ch_`` + numéro de canal de la séance.
CHANNEL_ID_RE = re.compile(r"^ch_(\d+)$")


class StrictSerializer(serializers.Serializer):
    """Sérialiseur STRICT : tout champ inconnu est refusé.

    DRF ignore par défaut les clés non déclarées ; le schéma du protocole est
    strict (``additionalProperties: false`` de ``block.schema.json``) — un champ
    inattendu signale un client mal versionné et doit être rejeté, pas ignoré.
    """

    def to_internal_value(self, data):
        # Le détail est un DICTIOMNAIRE (pas une chaîne) : DRF 3.18 force les
        # chaînes en liste dans ``ValidationError.detail``, et une lève depuis
        # ``to_internal_value`` (hors du re-empaquetage de ``run_validation``)
        # laisserait ``serializer._errors`` sous forme de liste — le property
        # ``.errors`` planterait ensuite en l'enveloppant dans un ReturnDict.
        if not isinstance(data, dict):
            raise serializers.ValidationError({"non_field_errors": ["Objet JSON attendu."]})
        unknown = set(data) - set(self.fields)
        if unknown:
            raise serializers.ValidationError(
                {"non_field_errors": [f"Champs inattendus (schéma strict) : {sorted(unknown)}."]}
            )
        return super().to_internal_value(data)


class BlockChannelSerializer(StrictSerializer):
    """Un canal du bloc (stricte : tout champ inconnu est refusé)."""

    channel_id = serializers.CharField(max_length=64)
    units = serializers.CharField(max_length=32)
    # DRF ≥ 3.18 : ``FloatField`` rejette déjà NaN/Inf (``math.isfinite``).
    samples = serializers.ListField(child=serializers.FloatField())


class BlockSerializer(StrictSerializer):
    """Validation de la forme d'UN bloc du protocole v1.0 (stricte).

    Une requête porte un bloc OU une liste de blocs : le service valide chaque
    bloc individuellement avec ce sérialiseur et convertit les erreurs en
    rejets portant un code stable (``invalid_block``) — les blocs valides d'une
    même requête continuent d'être acceptés.
    """

    protocol_version = serializers.CharField(max_length=16)
    session_id = serializers.UUIDField()
    device_id = serializers.UUIDField()
    sequence_number = serializers.IntegerField(min_value=0)
    acquisition_timestamp = serializers.DateTimeField()
    client_sent_at = serializers.DateTimeField()
    sample_rate = serializers.FloatField()
    # Même ensemble de choix que la feature 06 (source unique : le modèle) —
    # un même objet de choix évite au schéma OpenAPI un second enum en collision.
    data_type = serializers.ChoiceField(choices=SessionChannel.DataType.choices)
    channels = serializers.ListField(min_length=1, child=BlockChannelSerializer())
    calibration = serializers.DictField(required=False)
    metadata = serializers.DictField(required=False)
    sample_timestamps = serializers.ListField(child=serializers.FloatField(), required=False)
    dropped_samples = serializers.IntegerField(min_value=0, required=False)


# --- Sérialiseurs de RÉPONSE (contrat OpenAPI des vues feature 07) -----------


class IngestRejectedSerializer(serializers.Serializer):
    """Un bloc rejeté individuellement dans une requête d'ingestion."""

    seq = serializers.IntegerField(
        allow_null=True, help_text="Séquence du bloc refusé (si connue)."
    )
    reason = serializers.CharField(help_text="Code stable du rejet (unknown_channel, conflict, …).")


class IngestReportSerializer(serializers.Serializer):
    """Accusé de réception d'une requête ``POST /sessions/{id}/data/``."""

    received = serializers.ListField(
        child=serializers.IntegerField(), help_text="Séquences nouvellement écrites."
    )
    duplicates = serializers.ListField(
        child=serializers.IntegerField(),
        help_text="Séquences déjà présentes (même checksum) — accusé sans réécriture.",
    )
    rejected = serializers.ListField(child=IngestRejectedSerializer())
    next_expected = serializers.JSONField(
        help_text=(
            "Prochaine séquence attendue : entier si la requête n'identifie qu'un seul flux "
            '(device, data_type), sinon objet clé ``"<device_id>__<data_type>"`` → entier.'
        )
    )
    warnings = serializers.ListField(
        child=serializers.CharField(),
        help_text="Avertissements (trous de séquence détectés, protocole déprécié, …).",
    )


class IngestionStreamStatsSerializer(serializers.Serializer):
    """Statistiques d'un flux ``(device, data_type)`` d'une séance."""

    device_id = serializers.UUIDField()
    data_type = serializers.CharField()
    blocks_received = serializers.IntegerField(help_text="Blocs nouveaux reçus (doublons exclus).")
    last_sequence = serializers.IntegerField(allow_null=True)
    declared_dropped_samples = serializers.IntegerField(
        help_text="Échantillons déclarés perdus par le client (jamais devinés côté serveur)."
    )
    last_received_at = serializers.DateTimeField(allow_null=True)
    missing_sequences = serializers.ListField(
        child=serializers.IntegerField(),
        help_text="Séquences manquantes, calculées à la lecture depuis les lignes DataBlock.",
    )
    n_segments = serializers.IntegerField()
    sealed_segments = serializers.IntegerField()
    clock_offset_ms = serializers.IntegerField(
        allow_null=True,
        help_text="Estimation du décalage d'horloge de l'appareil (ms) — None si < 2 blocs.",
    )


class IngestionStatsSerializer(serializers.Serializer):
    """Réponse de ``GET /sessions/{id}/ingestion/``."""

    session_id = serializers.UUIDField()
    status = serializers.CharField(help_text="Statut courant de la séance.")
    streams = serializers.ListField(child=IngestionStreamStatsSerializer())


class RawFileSerializer(serializers.ModelSerializer):
    """Fichier consolidé produit par la tâche de finalisation (lecture seule)."""

    class Meta:
        model = RawFile
        fields = (
            "id",
            "device_id",
            "data_type",
            "storage_path",
            "size_bytes",
            "checksum",
            "n_samples",
            "sample_rate",
            "format",
            "finalized_at",
        )
        read_only_fields = fields


class ProtocolInfoSerializer(serializers.Serializer):
    """Réponse publique de ``GET /api/v1/protocol/``."""

    current_version = serializers.CharField()
    min_supported_version = serializers.CharField()
    deprecated_versions = serializers.ListField(child=serializers.CharField())
    sunset = serializers.CharField(
        help_text="Date (ISO) à laquelle les versions dépréciées seront retirées."
    )
    upgrade_url = serializers.URLField()
    max_block_bytes = serializers.IntegerField()
    max_samples_per_block = serializers.IntegerField()
    max_blocks_per_request = serializers.IntegerField()
