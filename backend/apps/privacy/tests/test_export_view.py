"""Tests de ``POST /privacy/export/``, ``GET /privacy/export/{id}/`` et
``GET /privacy/export/{id}/download/``.

Le task ``privacy.generate_export`` est synchrone en test (eager) : le job est
``completed`` à la fin du POST (la réponse 202 reste « pending » — l'état du
job est consultable via le détail). L'intégrité : le zip ne modifie aucune
ligne de séance/audit (en dehors de l'event ``privacy.export.requested``).
"""

import json
import zipfile
from io import BytesIO

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.audit.services import record_event
from apps.privacy.models import PrivacyExport
from apps.privacy.tasks import generate_export
from apps.privacy.tests.factories import PrivacyExportFactory
from apps.sessions.tests.factories import SessionFactory


class TestExportCreate:
    def test_post_202_and_task_runs_eager(self, client):
        user = UserFactory()
        AthleteProfileFactory(user=user)
        response = post_json(client, "/api/v1/privacy/export/", {}, **auth_headers(user))
        assert response.status_code == 202
        body = response.json()
        assert body["status"] == "pending"

        job = PrivacyExport.objects.get(pk=body["id"])
        # Task synchrone : le job est complété après le POST.
        assert job.status == PrivacyExport.Status.COMPLETED
        assert job.file
        assert job.finished_at is not None
        # Audit enregistré (action sensible — requested).
        assert AuditEvent.objects.filter(actor=user, action="privacy.export.requested").exists()

    def test_include_audit_flag_recorded(self, client):
        user = UserFactory()
        response = post_json(
            client, "/api/v1/privacy/export/", {"include_audit": True}, **auth_headers(user)
        )
        assert response.status_code == 202
        job = PrivacyExport.objects.get(pk=response.json()["id"])
        assert job.include_audit is True

    def test_anonymous_refused(self, client):
        assert post_json(client, "/api/v1/privacy/export/", {}).status_code == 401

    def test_invalid_body_400(self, client):
        user = UserFactory()
        response = post_json(
            client, "/api/v1/privacy/export/", {"include_audit": "banana"}, **auth_headers(user)
        )
        assert response.status_code == 400


class TestExportDetail:
    def test_owner_sees_job(self, client):
        user = UserFactory()
        job = PrivacyExportFactory(user=user, status=PrivacyExport.Status.PENDING)
        response = client.get(f"/api/v1/privacy/export/{job.pk}/", **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        assert body["id"] == str(job.pk)
        assert body["status"] == "pending"
        assert body["error"] is None

    def test_other_user_gets_404(self, client):
        user = UserFactory()
        stranger = UserFactory()
        job = PrivacyExportFactory(user=user)
        response = client.get(f"/api/v1/privacy/export/{job.pk}/", **auth_headers(stranger))
        assert response.status_code == 404

    def test_unknown_id_404(self, client):
        user = UserFactory()
        response = client.get(f"/api/v1/privacy/export/{user.pk}/", **auth_headers(user))
        assert response.status_code == 404


class TestExportDownload:
    def test_not_completed_409_not_ready(self, client):
        user = UserFactory()
        job = PrivacyExportFactory(user=user, status=PrivacyExport.Status.PENDING)
        response = client.get(f"/api/v1/privacy/export/{job.pk}/download/", **auth_headers(user))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "not_ready"

    def test_failed_job_409_not_ready(self, client):
        user = UserFactory()
        job = PrivacyExportFactory(user=user, status=PrivacyExport.Status.FAILED, error="boom")
        response = client.get(f"/api/v1/privacy/export/{job.pk}/download/", **auth_headers(user))
        assert response.status_code == 409

    def test_non_owner_404(self, client):
        user = UserFactory()
        stranger = UserFactory()
        job = PrivacyExportFactory(user=user, status=PrivacyExport.Status.COMPLETED, file=None)
        response = client.get(
            f"/api/v1/privacy/export/{job.pk}/download/", **auth_headers(stranger)
        )
        assert response.status_code == 404

    def test_download_zip_ok(self, client):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        SessionFactory(athlete=athlete)
        response = post_json(client, "/api/v1/privacy/export/", {}, **auth_headers(user))
        job = PrivacyExport.objects.get(pk=response.json()["id"])
        assert job.status == PrivacyExport.Status.COMPLETED

        download = client.get(f"/api/v1/privacy/export/{job.pk}/download/", **auth_headers(user))
        assert download.status_code == 200
        assert download["Content-Type"] == "application/zip"
        disposition = download["Content-Disposition"]
        assert "attachment" in disposition
        assert f"emg-export-{user.pk}-" in disposition

        content = (
            b"".join(download.streaming_content) if hasattr(download, "streaming_content") else b""
        )
        if not content:
            # FileResponse sans streaming : content via ``download.content``.
            content = download.content
        with zipfile.ZipFile(BytesIO(content)) as zf:
            names = zf.namelist()
            assert "manifest.json" in names
            assert "profile.json" in names
            assert "athlete_profiles.json" in names
            assert "sessions.json" in names
            assert "grants.json" in names
            assert "consents.json" in names
            assert "audit.json" not in names  # include_audit=False par défaut
            manifest = json.loads(zf.read("manifest.json"))
            assert manifest["user_id"] == str(user.pk)
            assert manifest["counts"]["athlete_profiles"] == 1
            assert manifest["counts"]["sessions"] == 1
            assert manifest["include_audit"] is False

    def test_download_with_audit_includes_audit_json(self, client):
        user = UserFactory()
        record_event(user, "athlete.viewed", None)
        response = post_json(
            client,
            "/api/v1/privacy/export/",
            {"include_audit": True},
            **auth_headers(user),
        )
        job = PrivacyExport.objects.get(pk=response.json()["id"])
        download = client.get(f"/api/v1/privacy/export/{job.pk}/download/", **auth_headers(user))
        assert download.status_code == 200
        content = (
            download.streaming_content and b"".join(download.streaming_content) or download.content
        )
        with zipfile.ZipFile(BytesIO(content)) as zf:
            assert "audit.json" in zf.namelist()
            audit = json.loads(zf.read("audit.json"))
            assert len(audit) >= 1
            assert audit[0]["action"] in {"athlete.viewed", "privacy.export.requested"}


class TestExportTaskIntegrity:
    """Compter les lignes de séances/audits : le zip ne doit rien réécrire."""

    def test_zip_creation_does_not_touch_sessions_or_audit_history(self, client):
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        SessionFactory(athlete=athlete)
        sessions_before = athlete.sessions.count()
        audit_before = AuditEvent.objects.count()

        response = post_json(client, "/api/v1/privacy/export/", {}, **auth_headers(user))
        job = PrivacyExport.objects.get(pk=response.json()["id"])
        assert job.status == PrivacyExport.Status.COMPLETED

        # Seule l'event d'audit « privacy.export.requested » est ajouté.
        audit_after = AuditEvent.objects.count()
        assert audit_after == audit_before + 1
        assert athlete.sessions.count() == sessions_before

    def test_task_retry_after_failure_records_error(self, client):
        """Le task ne lève jamais : en cas d'échec, job FAILED + erreur lisible."""
        user = UserFactory()
        job = PrivacyExportFactory(user=user, status=PrivacyExport.Status.PENDING)
        # La task doit pouvoir être relancée et échouer proprement.
        from apps.privacy import tasks

        def boom(*args, **kwargs):
            raise RuntimeError("test de chute du zip")

        orig = tasks.build_export_zip
        tasks.build_export_zip = boom
        try:
            result = generate_export(str(job.pk))
        finally:
            tasks.build_export_zip = orig
        assert result["status"] == PrivacyExport.Status.FAILED
        job.refresh_from_db()
        assert job.status == PrivacyExport.Status.FAILED
        assert "test de chute du zip" in job.error

    def test_task_unknown_job_returns_skipped(self, client):
        result = generate_export("00000000-0000-0000-0000-000000000000")
        assert result["skipped"] == "export_not_found"
