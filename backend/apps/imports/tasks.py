"""Tâches Celery de l'app ``imports`` (feature 11).

``process_import`` suit le §Pipeline de ``docs/11-import-reports.md`` :

1. job ``processing`` + ``started_at`` ; séance créée via
   ``apps.sessions.services.create_session`` (training / source=import /
   protocole courant, setup OU un canal manuel par colonne de données) puis
   transition ``recording`` (l'ingestion l'exige) ;
2. lecture EN STREAMING du fichier depuis le stockage, regroupement en blocs
   du protocole v1.0 et ingestion par lots via
   ``apps.measurements.services.ingest_block`` (lot ≤
   ``INGEST_MAX_BLOCKS_PER_REQUEST``) ;
3. lignes rejetées → rapport d'erreurs CSV (``line,column,value,reason``) écrit
   dans le stockage + compteurs dans ``stats`` ;
4. aucun échantillon valide → job FAILED (« aucune donnée valide »), séance
   annulée si possible ;
5. sinon transition ``completed`` — le hook existant ``on_session_completed``
   enchaîne finalisation + analyse automatique ; séance rattachée au job ;
6. toute exception → job FAILED + message lisible, séance marquée failed.

La task ne reçoit QUE le pk du job : la configuration est relue dans
``stats["config"]`` (le modèle ``ImportJob`` n'a pas de champs dédiés) et le
fichier depuis le stockage (``job.file``).

``generate_session_report`` génère un rapport de séance (JSON/CSV/PDF) :
processing → génération du contenu (run de référence + indicateurs, cf.
``apps.imports.services.report_generator``) → écriture dans le stockage
(``report.file``) → completed + ``finished_at`` ; toute exception → failed +
message lisible dans ``error`` (même pattern que l'étape 6 ci-dessus). La task
ne reçoit QUE le pk du rapport.
"""

from __future__ import annotations

import csv
import io

import structlog
from celery import shared_task
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.utils import timezone

from apps.imports.services.import_job import current_protocol_major
from apps.imports.services.report_generator import build_report_content, report_filename
from core.tasks import RequestIDTask

logger = structlog.get_logger(__name__)


@shared_task(bind=True, base=RequestIDTask, name="imports.process_import")
def process_import(self, job_pk: str) -> dict:
    """Pipeline d'import CSV (6 étapes — cf. docstring de module)."""
    from apps.imports.models import ImportJob

    try:
        job = ImportJob.objects.filter(pk=job_pk).select_related("athlete", "created_by").first()
    except ValidationError:
        return {"job_id": job_pk, "skipped": "invalid_job_id"}
    if job is None:
        return {"job_id": job_pk, "skipped": "job_not_found"}

    # Configuration persistée à la création (le modèle n'a pas de champs dédiés)
    # — indispensable AVANT ``create_session`` pour les canaux manuels.
    config = (job.stats or {}).get("config")
    if not isinstance(config, dict):
        job.status = ImportJob.Status.FAILED
        job.message = "Configuration du job absente (stats.config) : import impossible."
        job.finished_at = timezone.now()
        job.save(update_fields=["status", "message", "finished_at"])
        return {"job_id": job_pk, "status": ImportJob.Status.FAILED}

    user = job.created_by
    session = None
    try:
        # --- Étape 1 : processing + séance créée puis recording.
        job.status = ImportJob.Status.PROCESSING
        job.started_at = timezone.now()
        job.save(update_fields=["status", "started_at"])

        from apps.devices.models import Device
        from apps.sessions import services as session_services
        from apps.sessions.models import Session, SessionChannel
        from apps.setups.models import SensorSetup

        device = Device.objects.get(pk=config["device_id"])
        setup = None
        if config.get("setup_id"):
            setup = SensorSetup.objects.get(pk=config["setup_id"])

        session_data: dict = {
            "athlete": job.athlete,
            "session_type": Session.SessionType.TRAINING,
            "source": Session.Source.IMPORT,
            "protocol_version": current_protocol_major(),
            "notes": config.get("notes", ""),
        }
        if setup is not None:
            session_data["setup"] = setup
        else:
            # Un canal manuel par colonne de données, sur le capteur d'import.
            muscle = _import_muscle()
            session_data["channels"] = [
                {
                    "device": device,
                    "channel_id": config["mapping"][column],
                    "muscle": muscle,
                    "side": SessionChannel.Side.NA,
                    "data_type": config["data_type"],
                    "units": config["units"],
                }
                for column in config["columns"]
            ]
        session, _warnings = session_services.create_session(user, session_data)
        # Le flux d'import rejoue des données historiques : aucune acquisition
        # vivante — la transition passe sans commande relay (P19).
        session_services.start_session(user, str(session.pk), relay_required=False)

        # Appareil des blocs : celui qui porte les canaux du mapping pour ce
        # type de flux — unique par conception (un import couvre UN flux).
        stream_devices = set(
            SessionChannel.objects.filter(
                session=session,
                data_type=config["data_type"],
                channel_id__in=set(config["mapping"].values()),
            ).values_list("device_id", flat=True)
        )
        if len(stream_devices) != 1:
            raise RuntimeError(
                "Les canaux du mapping ne portent pas sur un capteur unique pour ce "
                f"type de flux ({config['data_type']}) — un import couvre un seul flux."
            )
        block_device = Device.objects.get(pk=next(iter(stream_devices)))

        # --- Étape 2 : streaming + ingestion par lots.
        from apps.imports.services.csv_parser import CsvImportParser, parse_iso_utc

        timestamp_base = (
            parse_iso_utc(config["timestamp_base"]) if config.get("timestamp_base") else None
        )
        rejected_blocks = 0
        accepted_blocks = 0
        rejection_details: list[str] = []
        with job.file.open("rb") as stream:
            parser = CsvImportParser(
                stream,
                mapping=config["mapping"],
                sample_rate=config["sample_rate"],
                data_type=config["data_type"],
                units=config["units"],
                timestamp_base=timestamp_base,
            )
            batch: list[dict] = []
            for block in parser.blocks():
                # Le parser est sans contexte : la séance et le capteur ne sont
                # connus qu'ici.
                block["session_id"] = str(session.pk)
                block["device_id"] = str(block_device.pk)
                batch.append(block)
                if len(batch) >= settings.INGEST_MAX_BLOCKS_PER_REQUEST:
                    report = _ingest_batch(user, session, batch)
                    rejected_blocks += len(report["rejected"])
                    accepted_blocks += len(report["received"]) + len(report["duplicates"])
                    _collect_rejections(rejection_details, report)
                    batch = []
            if batch:
                report = _ingest_batch(user, session, batch)
                rejected_blocks += len(report["rejected"])
                accepted_blocks += len(report["received"]) + len(report["duplicates"])
                _collect_rejections(rejection_details, report)

        # --- Étape 3 : rapport d'erreurs + compteurs (la config est conservée).
        stats = {"config": config, **parser.stats}
        stats["rejected_blocks"] = rejected_blocks
        job.stats = stats
        if parser.errors:
            buffer = io.StringIO()
            writer = csv.writer(buffer)
            writer.writerow(["line", "column", "value", "reason"])
            writer.writerows(parser.errors)
            job.error_report.save(
                f"errors-{job.pk}.csv",
                ContentFile(buffer.getvalue().encode("utf-8")),
                save=False,
            )

        # --- Étapes 4/5 : zéro valide → FAILED + séance annulée ; sinon completed.
        if stats["valid_samples"] == 0:
            job.status = ImportJob.Status.FAILED
            job.message = "Aucune donnée valide dans le fichier" + (
                f" ({stats['line_errors']} ligne(s) rejetée(s))." if stats["line_errors"] else "."
            )
            _safe_cancel(user, session)
        elif accepted_blocks == 0:
            # Lignes valides mais AUCUN bloc ingéré (ex. canaux non déclarés
            # pour ce type de flux) : un job « completed » sans aucune donnée
            # serait trompeur — échec avec le détail des rejets.
            job.status = ImportJob.Status.FAILED
            job.message = (
                "Aucun bloc ingéré : " + "; ".join(rejection_details[:3])
                if rejection_details
                else "Aucun bloc ingéré (raison inconnue)."
            )
            _safe_cancel(user, session)
        else:
            session_services.complete_session(user, str(session.pk))
            job.session = session
            job.status = ImportJob.Status.COMPLETED
        job.finished_at = timezone.now()
        job.save()
        return {"job_id": job_pk, "status": job.status, "stats": stats}

    except Exception as exc:  # noqa: BLE001 — étape 6 : toute exception → FAILED
        logger.exception("imports.process_import.failed", job_id=job_pk)
        try:
            if session is not None:
                _safe_fail(user, session)
            job.status = ImportJob.Status.FAILED
            job.message = _failure_message(exc)
            job.finished_at = timezone.now()
            job.save()
        except Exception:  # noqa: BLE001 — consigner l'échec ne doit pas masquer l'erreur
            logger.exception("imports.process_import.failure_record_failed", job_id=job_pk)
        return {"job_id": job_pk, "status": ImportJob.Status.FAILED}


@shared_task(bind=True, base=RequestIDTask, name="imports.generate_session_report")
def generate_session_report(self, report_pk: str) -> dict:
    """Génère un rapport de séance (JSON/CSV/PDF) et l'écrit dans le stockage.

    La task ne reçoit QUE le pk du rapport : le contenu est généré par
    ``report_generator.build_report_content`` (run de référence = réussi
    épinglé ou plus récent réussi, indicateurs du run), écrit via
    ``report.file.save()`` sous le nom lisible ASCII de ``report_filename``,
    puis statut ``completed`` + ``finished_at``. Toute exception → statut
    ``failed`` + message lisible dans ``error`` (même pattern que l'étape 6 de
    ``process_import`` — les erreurs métier portent leur code stable, ex.
    ``no_analysis``).
    """
    from apps.imports.models import SessionReport

    try:
        report = SessionReport.objects.filter(pk=report_pk).select_related("session").first()
    except ValidationError:
        return {"report_id": report_pk, "skipped": "invalid_report_id"}
    if report is None:
        return {"report_id": report_pk, "skipped": "report_not_found"}

    try:
        report.status = SessionReport.Status.PROCESSING
        report.started_at = timezone.now()
        report.error = ""  # une régénération ne conserve pas l'erreur précédente
        report.save(update_fields=["status", "started_at", "error"])

        content = build_report_content(report)
        report.file.save(report_filename(report), ContentFile(content), save=False)
        report.status = SessionReport.Status.COMPLETED
        report.finished_at = timezone.now()
        report.save()
        return {"report_id": report_pk, "status": report.status}

    except Exception as exc:  # noqa: BLE001 — toute exception → failed + message lisible
        logger.exception("imports.generate_session_report.failed", report_id=report_pk)
        try:
            report.status = SessionReport.Status.FAILED
            report.error = _failure_message(exc)
            report.finished_at = timezone.now()
            report.save(update_fields=["status", "error", "finished_at"])
        except Exception:  # noqa: BLE001 — consigner l'échec ne doit pas masquer l'erreur
            logger.exception(
                "imports.generate_session_report.failure_record_failed", report_id=report_pk
            )
        return {"report_id": report_pk, "status": SessionReport.Status.FAILED}


def _import_muscle():
    """Muscle générique des canaux d'import sans placement déclaré.

    ``SessionChannel.muscle`` est non nullable et aucun muscle « inconnu »
    n'est seedé : un groupe + un muscle génériques sont créés à la volée
    (get_or_create — partagés par tous les imports sans setup).
    """
    from apps.exercises.models import Muscle, MuscleGroup

    group, _created = MuscleGroup.objects.get_or_create(
        code="import",
        defaults={"name": "Import", "body_region": "other"},
    )
    muscle, _created = Muscle.objects.get_or_create(
        code="import_csv",
        defaults={"name": "Import CSV", "muscle_group": group},
    )
    return muscle


def _ingest_batch(user, session, blocks: list[dict]) -> dict:
    """Ingeste un lot de blocs ; renvoie le rapport ``ingest_block``."""
    from apps.measurements.services import ingest_block

    return ingest_block(session, blocks, user)


def _collect_rejections(details: list[str], report: dict) -> None:
    """Conserve les premiers détails de rejet (pour le message d'échec du job)."""
    for rejected in report.get("rejected", []):
        if len(details) >= 5:
            return
        seq = rejected.get("seq")
        reason = rejected.get("reason")
        details.append(f"bloc {seq} : {reason}" if seq is not None else f"rejet : {reason}")


def _safe_cancel(user, session) -> None:
    """Annule la séance si possible (jamais bloquant)."""
    from apps.sessions import services as session_services

    try:
        session_services.cancel_session(user, str(session.pk))
    except Exception as exc:  # noqa: BLE001
        logger.warning("imports.session_cancel_failed", session_id=session.pk, error=str(exc))


def _safe_fail(user, session) -> None:
    """Marque la séance failed (étape 6) ; repli ``cancelled`` si encore créée."""
    from apps.sessions import services as session_services
    from apps.sessions.services import SessionsServiceError

    try:
        session_services.fail_session(user, str(session.pk))
    except SessionsServiceError:
        _safe_cancel(user, session)


def _failure_message(exc: Exception) -> str:
    """Message lisible du job : code stable + détail si disponibles."""
    code = getattr(exc, "code", None)
    message = getattr(exc, "message", None) or str(exc)
    return f"[{code}] {message}" if code else message
