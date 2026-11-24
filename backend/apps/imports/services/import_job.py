"""Création des jobs d'import CSV (feature 11 — ``POST /imports/``).

Côté requête : contrôles d'accès, capteur d'import, lecture de l'en-tête
AVANT acceptation (première ligne seulement), création du job PENDING et
expédition de la task ``imports.process_import``. Le traitement lui-même vit
dans ``apps.imports.tasks``.
"""

from __future__ import annotations

import uuid

from django.conf import settings

from core import access, scopes


class ImportsServiceError(Exception):
    """Erreur métier des services imports ; ``status`` + ``code`` stables pour la vue."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def current_protocol_major() -> int:
    """Majeure de ``PROTOCOL_CURRENT`` (« 1.0 » → 1) pour les champs entiers."""
    return int(str(settings.PROTOCOL_CURRENT).split(".", 1)[0])


def create_import_job(user, data: dict):
    """Crée un job d'import PENDING et expédie la task de traitement.

    Contrat de ``data`` (la vue a résolu les uuids en instances et validé la
    FORME des champs — taille/extension du fichier comprises) :

    - ``file`` : fichier uploadé (``Django File``, ``.csv``) ;
    - ``athlete`` : ``AthleteProfile`` | None ;
    - ``device`` : ``Device`` | None (None = non fourni → capteur auto) ;
    - ``setup`` : ``SensorSetup`` | None ;
    - ``sample_rate`` : float > 0 ;
    - ``data_type`` : valeur de ``SessionChannel.DataType`` ;
    - ``units`` : str (défaut « raw » — même unité pour tous les canaux) ;
    - ``channel_mapping`` : ``[{"column": str, "channel_id": int}, ...]`` ;
    - ``timestamp_base`` : str ISO-8601 | None (base des secondes relatives) ;
    - ``notes`` : str (optionnel — repris par la séance créée).

    Lève ``ImportsServiceError`` :

    - 404 ``not_found`` : athlète inconnu/inaccessible, capteur non accessible,
      setup d'un autre sportif ;
    - 400 ``unknown_channel`` : ``channel_id`` du mapping absent du setup ;
    - 400 ``unsupported_data_type`` : setup fourni avec un type de flux autre
      qu'``emg_raw`` (le placement fige les canaux en ``emg_raw``) ;
    - 400 ``mapping_mismatch`` : en-tête illisible, timestamp absent, mapping
      incomplet/inconnu/dupliqué (colonnes attendues dans le message) ;
    - 400 ``invalid_timestamp_base`` : base d'horodatage non ISO-8601.

    La configuration du job est persistée dans ``stats["config"]`` — le modèle
    n'a pas de champs dédiés — et la task ne reçoit que le pk du job.
    """
    from apps.imports.models import ImportJob
    from apps.imports.services.csv_parser import (
        CsvParseError,
        parse_iso_utc,
        read_header,
        validate_mapping,
    )

    athlete = data.get("athlete")
    if athlete is None or not access.can_access_athlete(user, athlete, scopes.SESSIONS_WRITE.name):
        raise ImportsServiceError(404, "not_found", "Sportif inconnu ou inaccessible.")

    device = data.get("device")
    if device is not None:
        from apps.devices.selectors import can_read_device

        if not can_read_device(user, device):
            raise ImportsServiceError(404, "not_found", "Capteur inconnu ou inaccessible.")

    # Mapping colonne → canal : sans doublon de colonne ni de canal.
    mapping: dict[str, int] = {}
    for entry in data["channel_mapping"]:
        column = str(entry["column"])
        if column in mapping:
            raise ImportsServiceError(
                400, "mapping_mismatch", f"Colonne dupliquée dans le mapping : « {column} »."
            )
        channel_id = entry["channel_id"]
        if isinstance(channel_id, bool) or not isinstance(channel_id, int) or channel_id < 1:
            raise ImportsServiceError(
                400, "mapping_mismatch", f"channel_id invalide pour « {column} » : {channel_id!r}."
            )
        mapping[column] = channel_id

    setup = data.get("setup")
    if setup is not None:
        if setup.athlete_id != athlete.pk:
            raise ImportsServiceError(404, "not_found", "Ce setup n'appartient pas à ce sportif.")
        declared = set(setup.channels.values_list("channel_id", flat=True))
        unknown = sorted({ch for ch in mapping.values() if ch not in declared})
        if unknown:
            raise ImportsServiceError(
                400,
                "unknown_channel",
                f"Canaux du mapping absents du setup : {', '.join(map(str, unknown))}.",
            )
        from apps.sessions.models import SessionChannel

        # ``create_session`` copie les canaux du placement TOUJOURS en emg_raw :
        # tout autre type de flux serait intégralement rejeté à l'ingestion.
        if data["data_type"] != SessionChannel.DataType.EMG_RAW:
            raise ImportsServiceError(
                400,
                "unsupported_data_type",
                "Avec un setup, les canaux sont figés en emg_raw : le type de flux "
                f"« {data['data_type']} » ne peut pas y être importé.",
            )

    # Capteur d'import : celui fourni, sinon un « Import CSV » auto-créé
    # (DeviceModel singleton — même pattern que le capteur de simulation).
    if device is None:
        from apps.devices.models import Device, DeviceModel

        model, _created = DeviceModel.objects.get_or_create(
            manufacturer="Import",
            name="CSV import",
            defaults={
                "protocol_version": current_protocol_major(),
                "connection_types": ["usb"],
                # Aucune capacité documentée → rien n'est bloqué à l'ingestion.
                "capabilities": {},
            },
        )
        device = Device.objects.create(
            device_model=model,
            serial_number=f"imp-{uuid.uuid4().hex[:8]}",
            owner=user,
            name="Import CSV",
        )

    timestamp_base = None
    if data.get("timestamp_base"):
        try:
            timestamp_base = parse_iso_utc(str(data["timestamp_base"]))
        except ValueError as exc:
            raise ImportsServiceError(
                400,
                "invalid_timestamp_base",
                f"timestamp_base illisible (ISO-8601 attendu) : {data['timestamp_base']!r}.",
            ) from exc

    # En-tête lu AVANT acceptation (première ligne seulement) ; le curseur est
    # remis à zéro pour que ``save()`` copie le fichier en entier.
    uploaded = data["file"]
    stream = uploaded.open("rb")
    try:
        header = read_header(stream)
        validate_mapping(header.columns, mapping)
    except CsvParseError as exc:
        raise ImportsServiceError(400, "mapping_mismatch", str(exc)) from exc
    stream.seek(0)

    # Configuration du job : le modèle n'a pas de champs dédiés → ``stats``.
    # La task ne reçoit que le pk et la relit AVANT de créer la séance.
    config = {
        "device_id": str(device.pk),
        "setup_id": str(setup.pk) if setup is not None else None,
        "columns": list(header.columns[1:]),
        "mapping": mapping,
        "sample_rate": float(data["sample_rate"]),
        "data_type": data["data_type"],
        "units": data.get("units") or "raw",
        "timestamp_base": timestamp_base.isoformat() if timestamp_base else None,
        "notes": data.get("notes") or "",
    }
    job = ImportJob.objects.create(
        created_by=user,
        athlete=athlete,
        file=uploaded,
        status=ImportJob.Status.PENDING,
        stats={"config": config},
        file_size=uploaded.size,
    )
    from apps.imports import tasks  # import local : la task importe ce module

    tasks.process_import.delay(str(job.pk))
    return job
