"""Tests de la feature 11 — pipeline CSV d'import + API imports.

- E2E (task Celery EAGER) : POST multipart → job ``completed`` → séance
  ``completed`` analysée (run automatique ``succeeded``), capteur « Import CSV »
  auto-créé, compteurs de stats cohérents ;
- timestamps ISO et secondes relatives (± ``timestamp_base``) ;
- lignes corrompues : rapport d'erreurs CSV ligne par ligne + ``stats.line_errors`` ;
- zéro échantillon valide → job FAILED + séance annulée ;
- gros fichier en streaming (~200 000 lignes générées à la volée) ;
- séparateur ``;`` + BOM UTF-8 ;
- validation du POST (mapping, data_type, extension, taille) et accès
  (404 indistincts / codes stables du service) ;
- visibilité du détail et du rapport d'erreurs (créateur ou grant
  ``sessions:read``, sinon 404 indistinct) ;
- ``GET /imports/format/`` : spécification du format v1.
"""

from __future__ import annotations

import csv
import io
import uuid
from datetime import datetime, timedelta

from django.conf import settings
from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.analytics.models import AnalysisRun
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.devices.models import Device
from apps.imports.models import ImportJob
from apps.measurements.models import DataBlock
from apps.sessions.models import Session, SessionChannel
from apps.setups.tests.factories import SensorSetupFactory, SetupChannelFactory
from apps.teams.tests.factories import AccessGrantFactory

from .helpers import (
    BASE_TIME,
    DEFAULT_HEADER,
    assert_error,
    csv_bytes,
    data_row,
    iso_utc,
    post_import,
    relative_row,
)


def _user_and_athlete(user=None):
    """Utilisateur + profil sportif qui lui appartient (tous les droits)."""
    if user is None:
        user = UserFactory()
    return user, AthleteProfileFactory(user=user)


class TestImportEndToEnd:
    """POST multipart → task EAGER : job completed, séance terminée et analysée."""

    def test_valid_import_completes_session_and_analysis(self, client):
        user, athlete = _user_and_athlete()
        n_rows = 30_000
        content = csv_bytes(DEFAULT_HEADER, (data_row(i) for i in range(n_rows)))

        response = post_import(client, user, content, athlete=athlete)

        assert response.status_code == 202, response.data
        body = response.json()
        assert body["status"] == ImportJob.Status.PENDING
        job = ImportJob.objects.get(pk=body["id"])
        assert job.file_size == len(content)

        # Task EAGER : le job est déjà traité au retour de la requête.
        job.refresh_from_db()
        assert job.status == ImportJob.Status.COMPLETED
        assert job.started_at is not None and job.finished_at is not None
        assert job.message == ""

        # Compteurs cohérents (2 canaux × 30 000 lignes, aucun rejet).
        stats = job.stats
        assert stats["total_lines"] == n_rows
        assert stats["valid_samples"] == n_rows * 2
        assert stats["line_errors"] == 0
        assert stats["rejected_blocks"] == 0
        assert stats["warnings"] == []
        assert stats["duration_s"] >= 0.0

        # Séance : training / import, terminée, rattachée au job.
        session = Session.objects.get(pk=job.session_id)
        assert session.status == Session.Status.COMPLETED
        assert session.source == Session.Source.IMPORT
        assert session.session_type == Session.SessionType.TRAINING
        assert session.setup_declared is False

        # Analyse automatique (chaîne Celery EAGER) : run réussi.
        runs = list(session.analysis_runs.all())
        assert len(runs) == 1
        assert runs[0].status == AnalysisRun.Status.SUCCEEDED
        assert runs[0].triggered_by == AnalysisRun.TriggeredBy.AUTO

        # Capteur « Import CSV » auto-créé (DeviceModel singleton).
        device = Device.objects.get(name="Import CSV", owner=user)
        assert device.device_model.manufacturer == "Import"
        assert device.device_model.name == "CSV import"
        assert set(
            SessionChannel.objects.filter(session=session).values_list("device_id", flat=True)
        ) == {device.pk}

        # 30 000 échantillons / 5 000 par bloc = plusieurs blocs ; ISO repris.
        blocks = DataBlock.objects.filter(session=session).order_by("sequence_number")
        assert blocks.count() == n_rows // settings.INGEST_MAX_SAMPLES_PER_BLOCK
        assert blocks.first().acquired_at == BASE_TIME


class TestRelativeTimestamps:
    """Cellules de timestamp numériques : secondes depuis le début."""

    def test_relative_seconds_with_timestamp_base(self, client):
        user, athlete = _user_and_athlete()
        n_rows = 10_000
        content = csv_bytes(DEFAULT_HEADER, (relative_row(i) for i in range(n_rows)))

        response = post_import(
            client, user, content, athlete=athlete, timestamp_base=iso_utc(BASE_TIME)
        )
        assert response.status_code == 202, response.data
        job = ImportJob.objects.get(pk=response.json()["id"])
        job.refresh_from_db()
        assert job.status == ImportJob.Status.COMPLETED

        # Base fournie : conservée en config et reportée sur les secondes.
        assert datetime.fromisoformat(job.stats["config"]["timestamp_base"]) == BASE_TIME

        blocks = list(DataBlock.objects.filter(session=job.session).order_by("sequence_number"))
        assert len(blocks) == 2  # 10 000 échantillons / 5 000 par bloc
        assert blocks[0].acquired_at == BASE_TIME
        assert blocks[1].acquired_at == BASE_TIME + timedelta(seconds=5_000 / 500.0)

    def test_relative_seconds_without_base_uses_now_utc(self, client):
        user, athlete = _user_and_athlete()
        content = csv_bytes(DEFAULT_HEADER, (relative_row(i) for i in range(10)))

        started = timezone.now()
        response = post_import(client, user, content, athlete=athlete)
        assert response.status_code == 202, response.data
        job = ImportJob.objects.get(pk=response.json()["id"])
        job.refresh_from_db()
        assert job.status == ImportJob.Status.COMPLETED

        block = DataBlock.objects.get(session=job.session)
        # Base absente : « maintenant UTC » figé au démarrage du parsing.
        assert (
            started - timedelta(seconds=5)
            <= block.acquired_at
            <= timezone.now() + timedelta(seconds=1)
        )


class TestCorruptedLines:
    """Lignes rejetées → rapport d'erreurs CSV + compteurs exacts."""

    def test_rejected_lines_produce_error_report(self, client):
        user, athlete = _user_and_athlete()
        rows = [
            data_row(0),  # ligne 2 : valide
            ["not-a-date", "1.0", "2.0"],  # ligne 3 : timestamp illisible
            data_row(1),  # ligne 4 : valide
            [iso_utc(BASE_TIME + timedelta(seconds=2 / 500)), "3.0", "abc"],  # ligne 5
            data_row(2),  # ligne 6 : valide
            [iso_utc(BASE_TIME + timedelta(seconds=3 / 500)), "", "4.0"],  # ligne 7
            ["1.0", "2.0"],  # ligne 8 : nombre de colonnes incohérent
            data_row(3),  # ligne 9 : valide
            [],  # ligne 10 : blanche (ignorée, ni comptée ni rejetée)
        ]
        content = csv_bytes(DEFAULT_HEADER, rows)

        response = post_import(client, user, content, athlete=athlete)
        assert response.status_code == 202, response.data
        job = ImportJob.objects.get(pk=response.json()["id"])
        job.refresh_from_db()
        assert job.status == ImportJob.Status.COMPLETED

        stats = job.stats
        assert stats["total_lines"] == 8  # la ligne blanche n'est pas comptée
        assert stats["valid_samples"] == 4 * 2  # 4 lignes valides × 2 canaux
        assert stats["line_errors"] == 4
        assert stats["config"]["mapping"] == {"ch_a": 1, "ch_b": 2}
        assert job.error_report is not None

        # Le détail annonce le rapport d'erreurs.
        response = client.get(f"/api/v1/imports/{job.pk}/", **auth_headers(user))
        assert response.status_code == 200, response.data
        assert response.json()["error_report_url"] == f"/api/v1/imports/{job.pk}/errors/"

        # Contenu du rapport : line,column,value,reason — lignes exactes.
        response = client.get(f"/api/v1/imports/{job.pk}/errors/", **auth_headers(user))
        assert response.status_code == 200
        assert response["Content-Type"].startswith("text/csv")
        body = b"".join(response.streaming_content)  # FileResponse
        lines = list(csv.reader(io.StringIO(body.decode("utf-8"))))
        assert lines[0] == ["line", "column", "value", "reason"]
        by_line = {row[0]: row for row in lines[1:]}
        assert sorted(by_line) == ["3", "5", "7", "8"]
        assert by_line["3"][1:] == ["timestamp", "not-a-date", "timestamp illisible"]
        assert by_line["5"][1:] == ["ch_b", "abc", "valeur non numérique"]
        assert by_line["7"][1:] == ["ch_a", "", "cellule vide"]
        assert by_line["8"][1] == ""
        assert by_line["8"][2] == "1.0"
        assert "nombre de colonnes incohérent" in by_line["8"][3]


class TestZeroValidSamples:
    """Aucun échantillon valide → job FAILED + séance annulée."""

    def test_all_corrupted_file_fails_and_cancels_session(self, client):
        user, athlete = _user_and_athlete()
        rows = [["corrompu", "1.0", "2.0"] for _ in range(5)]
        content = csv_bytes(DEFAULT_HEADER, rows)

        response = post_import(client, user, content, athlete=athlete)
        assert response.status_code == 202, response.data
        job = ImportJob.objects.get(pk=response.json()["id"])
        job.refresh_from_db()
        assert job.status == ImportJob.Status.FAILED
        assert "Aucune donnée valide" in job.message
        assert job.stats["valid_samples"] == 0
        assert job.stats["line_errors"] == 5

        session = Session.objects.get(athlete=athlete)
        assert session.status == Session.Status.CANCELLED


class TestBigFile:
    """~200 000 lignes générées à la volée (pas de liste en mémoire)."""

    def test_200k_rows_streamed_and_analyzed(self, client):
        user, athlete = _user_and_athlete()
        n_rows = 200_000
        header = ("timestamp", "emg_a")
        mapping = [{"column": "emg_a", "channel_id": 1}]

        def rows():
            for index in range(n_rows):
                yield relative_row(index, n_channels=1)

        content = csv_bytes(header, rows())
        assert len(content) < settings.IMPORT_MAX_FILE_BYTES

        response = post_import(client, user, content, athlete=athlete, mapping=mapping)
        assert response.status_code == 202, response.data
        job = ImportJob.objects.get(pk=response.json()["id"])
        job.refresh_from_db()
        assert job.status == ImportJob.Status.COMPLETED

        stats = job.stats
        assert stats["total_lines"] == n_rows
        assert stats["valid_samples"] == n_rows
        assert stats["line_errors"] == 0

        session = Session.objects.get(pk=job.session_id)
        assert (
            DataBlock.objects.filter(session=session).count()
            == n_rows // settings.INGEST_MAX_SAMPLES_PER_BLOCK
        )
        run = session.analysis_runs.get()
        assert run.status == AnalysisRun.Status.SUCCEEDED


class TestSeparatorAndBom:
    """Séparateur ``;`` détecté sur l'en-tête + BOM UTF-8 toléré."""

    def test_semicolon_separator_and_utf8_bom(self, client):
        user, athlete = _user_and_athlete()
        n_rows = 50
        header = ("timestamp", "emg_a", "emg_b")
        mapping = [{"column": "emg_a", "channel_id": 1}, {"column": "emg_b", "channel_id": 2}]
        content = csv_bytes(header, (data_row(i) for i in range(n_rows)), separator=";", bom=True)
        assert content.startswith(b"\xef\xbb\xbf")

        response = post_import(client, user, content, athlete=athlete, mapping=mapping)
        assert response.status_code == 202, response.data
        job = ImportJob.objects.get(pk=response.json()["id"])
        job.refresh_from_db()
        assert job.status == ImportJob.Status.COMPLETED
        assert job.stats["valid_samples"] == n_rows * 2
        assert job.stats["line_errors"] == 0


class TestPostValidation:
    """Validation de la FORME du multipart (400, aucun job créé)."""

    def test_mapping_missing_column(self, client):
        user, athlete = _user_and_athlete()
        content = csv_bytes(DEFAULT_HEADER, [data_row(0)])
        response = post_import(
            client,
            user,
            content,
            athlete=athlete,
            mapping=[{"column": "ch_a", "channel_id": 1}],
        )
        assert_error(response, 400, "mapping_mismatch")
        assert ImportJob.objects.count() == 0

    def test_mapping_unknown_column(self, client):
        user, athlete = _user_and_athlete()
        content = csv_bytes(DEFAULT_HEADER, [data_row(0)])
        response = post_import(
            client,
            user,
            content,
            athlete=athlete,
            mapping=[{"column": "ch_a", "channel_id": 1}, {"column": "ghost", "channel_id": 2}],
        )
        assert_error(response, 400, "mapping_mismatch")
        assert ImportJob.objects.count() == 0

    def test_invalid_data_type(self, client):
        user, athlete = _user_and_athlete()
        content = csv_bytes(DEFAULT_HEADER, [data_row(0)])
        response = post_import(client, user, content, athlete=athlete, data_type="banane")
        assert_error(response, 400, "validation_error")
        assert ImportJob.objects.count() == 0

    def test_non_csv_extension(self, client):
        user, athlete = _user_and_athlete()
        content = csv_bytes(DEFAULT_HEADER, [data_row(0)])
        response = post_import(client, user, content, athlete=athlete, file_name="data.txt")
        assert_error(response, 400, "validation_error")
        assert ImportJob.objects.count() == 0

    def test_file_too_large(self, client, settings):
        user, athlete = _user_and_athlete()
        settings.IMPORT_MAX_FILE_BYTES = 1_024
        content = b"timestamp,ch_a,ch_b\n" + b"0.000000,1.0,2.0\n" * 100
        assert len(content) > 1_024
        response = post_import(client, user, content, athlete=athlete)
        assert_error(response, 400, "validation_error")
        assert ImportJob.objects.count() == 0


class TestPostAccess:
    """Contrôles d'accès du POST (404 indistincts / codes stables du service)."""

    def test_inaccessible_athlete(self, client):
        owner = UserFactory()
        athlete = AthleteProfileFactory(user=owner)
        stranger = UserFactory()
        content = csv_bytes(DEFAULT_HEADER, [data_row(0)])
        response = post_import(client, stranger, content, athlete=athlete)
        assert_error(response, 404, "not_found")
        assert ImportJob.objects.count() == 0

    def test_unknown_device(self, client):
        user, athlete = _user_and_athlete()
        content = csv_bytes(DEFAULT_HEADER, [data_row(0)])
        response = post_import(client, user, content, athlete=athlete, device_id=uuid.uuid4())
        assert_error(response, 404, "not_found")

    def test_another_athletes_setup(self, client):
        user, athlete = _user_and_athlete()
        other_athlete = AthleteProfileFactory()
        setup = SensorSetupFactory(athlete=other_athlete)
        content = csv_bytes(DEFAULT_HEADER, [data_row(0)])
        response = post_import(client, user, content, athlete=athlete, setup_id=setup.pk)
        assert_error(response, 404, "not_found")

    def test_setup_unknown_channel(self, client):
        user, athlete = _user_and_athlete()
        setup = SensorSetupFactory(athlete=athlete)
        SetupChannelFactory(setup=setup, channel_id=1)
        SetupChannelFactory(setup=setup, channel_id=2)
        content = csv_bytes(("timestamp", "ch_a"), [data_row(0, n_channels=1)])
        response = post_import(
            client,
            user,
            content,
            athlete=athlete,
            setup_id=setup.pk,
            mapping=[{"column": "ch_a", "channel_id": 3}],
        )
        assert_error(response, 400, "unknown_channel")

    def test_setup_unsupported_data_type(self, client):
        user, athlete = _user_and_athlete()
        setup = SensorSetupFactory(athlete=athlete)
        SetupChannelFactory(setup=setup, channel_id=1)
        content = csv_bytes(("timestamp", "ch_a"), [data_row(0, n_channels=1)])
        response = post_import(
            client,
            user,
            content,
            athlete=athlete,
            setup_id=setup.pk,
            mapping=[{"column": "ch_a", "channel_id": 1}],
            data_type="imu_accel",
        )
        assert_error(response, 400, "unsupported_data_type")


class TestDetailVisibility:
    """Détail + rapport d'erreurs : créateur ou grant sessions:read, sinon 404."""

    @staticmethod
    def _create_job(client):
        user, athlete = _user_and_athlete()
        content = csv_bytes(DEFAULT_HEADER, [data_row(i) for i in range(10)])
        response = post_import(client, user, content, athlete=athlete)
        assert response.status_code == 202, response.data
        return user, athlete, ImportJob.objects.get(pk=response.json()["id"])

    def test_other_user_without_grant_gets_404(self, client):
        _user, _athlete, job = self._create_job(client)
        stranger = UserFactory()
        response = client.get(f"/api/v1/imports/{job.pk}/", **auth_headers(stranger))
        assert_error(response, 404, "not_found")
        # Indistinct d'un job inconnu (l'existence n'est pas révélée).
        unknown = client.get(f"/api/v1/imports/{uuid.uuid4()}/", **auth_headers(stranger))
        assert unknown.status_code == 404

    def test_creator_gets_200(self, client):
        user, _athlete, job = self._create_job(client)
        response = client.get(f"/api/v1/imports/{job.pk}/", **auth_headers(user))
        assert response.status_code == 200, response.data
        body = response.json()
        assert body["id"] == str(job.pk)
        assert body["status"] == ImportJob.Status.COMPLETED
        assert body["session_id"] is not None
        assert body["stats"]["valid_samples"] == 20

    def test_coach_with_sessions_read_grant_gets_200(self, client):
        _user, athlete, job = self._create_job(client)
        grant = AccessGrantFactory(athlete=athlete)  # scopes par défaut : sessions:read
        coach_user = grant.grantee_coach.user
        response = client.get(f"/api/v1/imports/{job.pk}/", **auth_headers(coach_user))
        assert response.status_code == 200, response.data
        assert response.json()["id"] == str(job.pk)

    def test_error_report_same_visibility(self, client):
        user, athlete = _user_and_athlete()
        rows = [data_row(0), ["not-a-date", "1.0", "2.0"], data_row(1)]
        content = csv_bytes(DEFAULT_HEADER, rows)
        response = post_import(client, user, content, athlete=athlete)
        assert response.status_code == 202, response.data
        job = ImportJob.objects.get(pk=response.json()["id"])
        job.refresh_from_db()
        assert job.error_report is not None

        url = f"/api/v1/imports/{job.pk}/errors/"
        stranger = UserFactory()
        assert client.get(url, **auth_headers(stranger)).status_code == 404

        grant = AccessGrantFactory(athlete=athlete)
        response = client.get(url, **auth_headers(grant.grantee_coach.user))
        assert response.status_code == 200


class TestFormatEndpoint:
    """``GET /imports/format/`` : spécification du format v1 (auth)."""

    def test_format_spec(self, client):
        user = UserFactory()
        response = client.get("/api/v1/imports/format/", **auth_headers(user))
        assert response.status_code == 200, response.data
        body = response.json()
        assert body["version"] == "v1"
        assert body["max_file_bytes"] == settings.IMPORT_MAX_FILE_BYTES
        assert body["file_extension"] == ".csv"
        assert "emg_raw" in body["data_types"]
        assert "timestamp" in body["timestamp_columns"]

        lines = [line for line in body["example"].splitlines() if line.strip()]
        header, *data_lines = lines
        assert header.split(",")[0] == "timestamp"
        assert len(data_lines) > 0

    def test_format_requires_authentication(self, client):
        response = client.get("/api/v1/imports/format/")
        assert response.status_code == 401
