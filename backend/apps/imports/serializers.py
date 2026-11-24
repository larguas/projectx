"""Sérialiseurs de la couche API des imports CSV (feature 11 — app ``imports``).

Un sérialiseur par route :

- ``ImportFormatSerializer`` : corps de ``GET /imports/format/`` — description
  condensée du format v1 (règles du §Format CSV de
  ``docs/11-import-reports.md``), contraintes lues depuis les settings et
  exemple minimal valide ; un client peut se configurer AVANT d'envoyer ;
- ``ImportCreateSerializer`` : validation de la FORME du multipart
  ``POST /imports/`` (extension/taille du fichier, JSON du mapping, enum
  ``data_type``) — les règles MÉTIER (accès à l'athlète au scope
  ``sessions:write``, capteur/setup accessibles, en-tête confronté au mapping)
  sont contrôlées en service (``apps.imports.services.import_job``) avec des
  codes stables ;
- ``ImportJobAcceptedSerializer`` / ``ImportJobSerializer`` : formes de
  réponse de création (202) et de détail (``GET /imports/{id}/``) ;
- ``SessionReportCreateSerializer`` / ``SessionReportAcceptedSerializer`` /
  ``SessionReportSerializer`` / ``SessionReportListItemSerializer`` : API
  rapports (création sous la séance, liste paginée par sportif, détail).
"""

from __future__ import annotations

import json
import os

from django.conf import settings
from rest_framework import serializers

from apps.imports.models import ImportJob, SessionReport
from apps.imports.services.csv_parser import TIMESTAMP_COLUMNS
from apps.sessions.models import SessionChannel

#: Version du contrat d'import (distincte de la version du protocole).
FORMAT_VERSION = "v1"

#: Exemple minimal valide : 2 canaux, timestamps ISO-8601 UTC à 50 Hz.
_EXAMPLE_CSV = """\
timestamp,emg_flexor,emg_extensor
2026-11-24T10:00:00Z,12.5,-3.1
2026-11-24T10:00:00.02Z,13.1,-2.8
2026-11-24T10:00:00.04Z,11.9,-3.4
2026-11-24T10:00:00.06Z,14.2,-2.5
2026-11-24T10:00:00.08Z,12.8,-3.0
"""


class ImportFormatSerializer(serializers.Serializer):
    """Spécification du format CSV v1 d'import (``GET /imports/format/``, body JSON).

    Les valeurs dynamiques sont lues au moment de la réponse
    (``format_v1_spec``) : un changement de ``IMPORT_MAX_FILE_BYTES`` est
    documenté sans modification du contrat.
    """

    version = serializers.CharField(help_text="Version du format d'import.")
    encoding = serializers.CharField()
    separators = serializers.ListField(
        child=serializers.CharField(),
        help_text="Séparateurs acceptés (le plus fréquent de la ligne d'en-tête l'emporte).",
    )
    line_endings = serializers.ListField(child=serializers.CharField())
    timestamp_columns = serializers.ListField(
        child=serializers.CharField(),
        help_text="Noms acceptés pour la première colonne (insensible à la casse).",
    )
    timestamp_formats = serializers.ListField(
        child=serializers.CharField(),
        help_text="Formes acceptées par cellule de timestamp.",
    )
    rules = serializers.ListField(
        child=serializers.CharField(),
        help_text="Règles du format, condensées.",
    )
    max_file_bytes = serializers.IntegerField(help_text="Taille maximale du fichier (octets).")
    file_extension = serializers.CharField()
    data_types = serializers.ListField(
        child=serializers.CharField(),
        help_text="Types de flux acceptés (enum protocole — un seul par job).",
    )
    example = serializers.CharField(help_text="Exemple minimal valide (CSV).")


def format_v1_spec() -> dict:
    """Corps de ``GET /imports/format/`` : règles du §Format CSV condensées.

    Sources uniques des valeurs dynamiques : les settings pour la taille max,
    ``SessionChannel.DataType`` pour l'enum des flux et
    ``csv_parser.TIMESTAMP_COLUMNS`` pour les noms de colonnes acceptés.
    """
    return {
        "version": FORMAT_VERSION,
        "encoding": "UTF-8 (BOM toléré)",
        "separators": [",", ";"],
        "line_endings": ["\n", "\r\n"],
        "timestamp_columns": sorted(TIMESTAMP_COLUMNS),
        "timestamp_formats": [
            "ISO-8601 UTC (ex. 2026-11-24T10:00:00Z — offset accepté, naïf supposé UTC)",
            "Nombre = secondes depuis le début de l'enregistrement (base : "
            "timestamp_base fourni à la création, sinon maintenant UTC)",
        ],
        "rules": [
            "Ligne 1 = en-tête : la première colonne est le timestamp ; les colonnes "
            "suivantes sont les canaux (noms arbitraires, uniques).",
            "Une ligne de données = un instant d'échantillonnage : timestamp + une "
            "valeur numérique par canal.",
            "Cellule vide ou illisible → ligne entière rejetée et consignée dans le "
            "rapport d'erreurs (jamais de devinette) ; les lignes valides continuent.",
            "Si l'intervalle médian des timestamps valides s'écarte de 1/sample_rate "
            "de plus de 20 %, un avertissement est ajouté à stats.warnings.",
        ],
        "max_file_bytes": settings.IMPORT_MAX_FILE_BYTES,
        "file_extension": ".csv",
        "data_types": [choice.value for choice in SessionChannel.DataType],
        "example": _EXAMPLE_CSV,
    }


class ImportCreateSerializer(serializers.Serializer):
    """Validation de la FORME du multipart ``POST /imports/``.

    - ``file`` : CSV requis — extension ``.csv`` et taille ≤
      ``settings.IMPORT_MAX_FILE_BYTES`` (contrôlées ici, comme la forme) ;
    - ``athlete_id`` requis, ``device_id`` / ``setup_id`` optionnels : uuid
      résolus en instances par la vue (fourni mais inconnu → 404 indistinct —
      existence non révélée) ; l'ACCÈS est ensuite contrôlé en service (scope
      ``sessions:write`` sur l'athlète cible, capteur lisible, setup de
      l'athlète) ;
    - ``channel_mapping`` : JSON string d'une liste
      ``[{"column": <nom colonne>, "channel_id": <int ≥ 1>}]`` — la couverture
      de TOUTES les colonnes de données de l'en-tête est vérifiée en service,
      après lecture de l'en-tête (400 ``mapping_mismatch``).
    """

    file = serializers.FileField()
    athlete_id = serializers.UUIDField()
    device_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    setup_id = serializers.UUIDField(required=False, allow_null=True, default=None)
    # DRF ≥ 3.18 : ``FloatField`` rejette déjà NaN/Inf (``math.isfinite``).
    sample_rate = serializers.FloatField(min_value=0)
    data_type = serializers.ChoiceField(choices=SessionChannel.DataType.choices)
    units = serializers.CharField(max_length=32, required=False, allow_blank=True, default="raw")
    channel_mapping = serializers.CharField()
    timestamp_base = serializers.CharField(required=False, allow_blank=True, default="")
    notes = serializers.CharField(required=False, allow_blank=True, default="")

    def validate_file(self, value):
        extension = os.path.splitext(value.name)[1].lower()
        if extension != ".csv":
            raise serializers.ValidationError("Extension .csv exigée.")
        if value.size > settings.IMPORT_MAX_FILE_BYTES:
            raise serializers.ValidationError(
                f"Fichier trop volumineux ({value.size} octets — maximum "
                f"{settings.IMPORT_MAX_FILE_BYTES})."
            )
        return value

    def validate_sample_rate(self, value):
        if value <= 0:
            raise serializers.ValidationError("Doit être strictement positif.")
        return value

    def validate_channel_mapping(self, value):
        try:
            parsed = json.loads(value)
        except ValueError as exc:
            raise serializers.ValidationError(
                'JSON attendu : liste d\'objets {"column": <nom colonne>, "channel_id": <int>}.'
            ) from exc
        if not isinstance(parsed, list) or not parsed:
            raise serializers.ValidationError("Le mapping doit être une liste non vide.")
        entries = []
        for entry in parsed:
            if not isinstance(entry, dict):
                raise serializers.ValidationError(
                    "Chaque entrée du mapping doit être un objet {column, channel_id}."
                )
            column = entry.get("column")
            if not isinstance(column, str) or not column.strip():
                raise serializers.ValidationError(
                    "Chaque entrée du mapping exige une « column » (nom non vide)."
                )
            channel_id = entry.get("channel_id")
            if isinstance(channel_id, bool) or not isinstance(channel_id, int) or channel_id < 1:
                raise serializers.ValidationError(
                    "Chaque entrée du mapping exige un « channel_id » entier ≥ 1."
                )
            entries.append({"column": column.strip(), "channel_id": channel_id})
        return entries


class ImportJobAcceptedSerializer(serializers.Serializer):
    """Réponse de création (202) : l'identifiant du job et son statut initial.

    Le traitement est asynchrone (task Celery ``imports.process_import``) —
    l'état courant se consulte via ``GET /imports/{id}/``.
    """

    id = serializers.UUIDField(read_only=True)
    status = serializers.ChoiceField(choices=ImportJob.Status.choices, read_only=True)


class ImportJobSerializer(serializers.Serializer):
    """Détail d'un job d'import (``GET /imports/{id}/``).

    ``error_report_url`` pointe sur la route de téléchargement du rapport
    d'erreurs (``null`` tant qu'aucun rapport n'a été produit) ; ``stats``
    porte les compteurs du pipeline (+ ``config`` persistée à la création —
    le modèle n'a pas de champs dédiés) ; ``message`` l'erreur lisible si le
    job a échoué.
    """

    id = serializers.UUIDField(read_only=True)
    status = serializers.ChoiceField(choices=ImportJob.Status.choices, read_only=True)
    session_id = serializers.UUIDField(allow_null=True, read_only=True)
    stats = serializers.DictField(read_only=True)
    error_report_url = serializers.CharField(allow_null=True, read_only=True)
    message = serializers.CharField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    started_at = serializers.DateTimeField(allow_null=True, read_only=True)
    finished_at = serializers.DateTimeField(allow_null=True, read_only=True)


# --- Rapports de séance (feature 11 — ``POST /sessions/{id}/reports/``, ``/reports/``) ---


class SessionReportCreateSerializer(serializers.Serializer):
    """Corps de ``POST /sessions/{id}/reports/`` : le format du rapport demandé.

    La génération est asynchrone (task Celery ``imports.generate_session_report``) ;
    le scope ``reports:read`` sur l'athlète de la séance et l'exigence d'un run
    ``succeeded`` (400 ``no_analysis``) sont contrôlés en vue/service.
    """

    format = serializers.ChoiceField(choices=SessionReport.Format.choices)


class SessionReportAcceptedSerializer(serializers.Serializer):
    """Réponse de création (201) : identifiant du rapport et statut initial.

    L'état courant se consulte via ``GET /reports/{id}/`` (le traitement est
    asynchrone, comme pour les jobs d'import).
    """

    id = serializers.UUIDField(read_only=True)
    status = serializers.ChoiceField(choices=SessionReport.Status.choices, read_only=True)


class SessionReportSerializer(serializers.Serializer):
    """Détail d'un rapport de séance (``GET /reports/{id}/``).

    ``download_url`` pointe sur la route de téléchargement — ``null`` tant que
    le rapport n'est pas ``completed`` ; ``error`` l'erreur lisible si la
    génération a échoué (``null`` sinon).
    """

    id = serializers.UUIDField(read_only=True)
    session_id = serializers.UUIDField(read_only=True)
    format = serializers.ChoiceField(choices=SessionReport.Format.choices, read_only=True)
    status = serializers.ChoiceField(choices=SessionReport.Status.choices, read_only=True)
    download_url = serializers.CharField(allow_null=True, read_only=True)
    error = serializers.CharField(allow_null=True, read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    started_at = serializers.DateTimeField(allow_null=True, read_only=True)
    finished_at = serializers.DateTimeField(allow_null=True, read_only=True)


class SessionReportListItemSerializer(serializers.ModelSerializer):
    """Élément de la liste paginée (``GET /reports/?athlete_id=``).

    Porte l'identifiant de la séance, son début et le nom du sportif — la
    liste sert à retrouver un rapport sans ouvrir le détail.
    """

    session_started_at = serializers.DateTimeField(
        source="session.started_at", read_only=True, allow_null=True
    )
    athlete_name = serializers.SerializerMethodField()

    class Meta:
        model = SessionReport
        fields = (
            "id",
            "session_id",
            "session_started_at",
            "athlete_name",
            "format",
            "status",
            "created_at",
        )

    def get_athlete_name(self, obj) -> str | None:
        """« Prénom Nom » du sportif (même règle que ``display_name``, feature 03)."""
        user = obj.session.athlete.user
        parts = [part.strip() for part in (user.first_name, user.last_name)]
        name = " ".join(part for part in parts if part)
        return name or None
