"""Retraitement en masse (feature 09 — admin).

- sélection par critères cumulatifs (version d'algorithme, athlète, type, période) ;
- job via API admin : rapport immédiat + ``GET .../reprocess/{id}/`` ;
- reprise d'un job interrompu : runs manquants créés, idempotent au 2e appel ;
- l'épingle n'est jamais volée par un retraitement.
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.analytics.models import AnalysisRun, ReprocessJob
from apps.analytics.services import (
    create_reprocess_job,
    get_session_analytics,
    pin_run,
    resume_reprocess_job,
    select_reprocess_sessions,
)
from apps.analytics.tests.helpers import complete, completed_emg_session, ingest
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.measurements.tests.helpers import make_block, setup_session
from apps.sessions.models import Session
from apps.sessions.tests.factories import SessionFactory


def _completed(athlete=None, session_type="training", created_at=None):
    """Séance complétée ; ``created_at`` forcé par ``update()`` (auto_now_add)."""
    session = SessionFactory(
        athlete=athlete or AthleteProfileFactory(),
        status=Session.Status.COMPLETED,
        session_type=session_type,
    )
    if created_at is not None:
        Session.objects.filter(pk=session.pk).update(created_at=created_at)
        session.refresh_from_db()
    return session


def _run(session, version, status=AnalysisRun.Status.SUCCEEDED):
    return AnalysisRun.objects.create(
        session=session,
        status=status,
        algorithm_version=version,
        params={},
        triggered_by=AnalysisRun.TriggeredBy.USER,
    )


class TestSelection:
    def test_algorithm_version_below(self):
        """Version du DERNIER run ; séance sans run = version 0 (retenue)."""
        s_old = _completed()
        s_new = _completed()
        s_none = _completed()
        _run(s_old, "1.0")
        _run(s_new, "1.2.0")

        qs = select_reprocess_sessions({"algorithm_version_below": "1.2.0"})
        assert set(qs.values_list("pk", flat=True)) == {s_old.pk, s_none.pk}

    def test_cumulative_criteria(self):
        """Athlète + type + période cumulés ; non-complétée exclue."""
        athlete = AthleteProfileFactory()
        other = AthleteProfileFactory()
        t0 = timezone.now() - timedelta(hours=2)
        s1, s2 = (
            _completed(athlete, created_at=t0),
            _completed(athlete, created_at=t0 + timedelta(hours=1)),
        )
        _completed(other, created_at=t0)
        recording = SessionFactory(
            athlete=athlete, status=Session.Status.RECORDING, session_type="training", created_at=t0
        )

        criteria = {
            "athlete": str(athlete.pk),
            "session_type": "training",
            "since": (t0 - timedelta(hours=1)).isoformat(),
            "until": (t0 + timedelta(hours=2)).isoformat(),
        }
        qs = select_reprocess_sessions(criteria)
        selected = set(qs.values_list("pk", flat=True))
        assert selected == {s1.pk, s2.pk}
        assert recording.pk not in selected


class TestJobApi:
    def test_create_job_and_report(self, client):
        """POST admin : 201 + rapport ; EAGER → job déjà ``completed``."""
        from apps.accounts.tests.helpers import auth_headers

        user = UserFactory(is_staff=True, is_superuser=True)
        completed_emg_session(client)
        completed_emg_session(client)

        response = client.post("/api/v1/admin/reprocess/", {}, **auth_headers(user))
        assert response.status_code == 201, response.data
        report = response.data
        assert report["total"] == 2 and report["dispatched"] == 2
        assert report["succeeded"] == 2 and report["failed"] == 0
        assert report["status"] == ReprocessJob.Status.COMPLETED

        fetched = client.get(f"/api/v1/admin/reprocess/{report['id']}/", **auth_headers(user))
        assert fetched.status_code == 200
        assert fetched.data["succeeded"] == 2

    def test_non_admin_forbidden(self, client):
        from apps.accounts.tests.helpers import auth_headers

        user = UserFactory()
        response = client.post("/api/v1/admin/reprocess/", {}, **auth_headers(user))
        assert response.status_code == 403


class TestResume:
    def test_resume_creates_missing_runs_and_is_idempotent(self, client):
        """Job « crashé » (aucun run) : reprise → runs créés + exécutés."""
        from apps.sessions.models import SessionDevice

        admin = UserFactory(is_staff=True, is_superuser=True)
        sessions = []
        for _ in range(2):
            session = setup_session(
                devices_channels={_device(): [(1, "emg_raw")]}, status=Session.Status.RECORDING
            )
            user = session.athlete.user
            dev = SessionDevice.objects.get(session=session).device
            ingest(
                client, user, session, [make_block(session, dev, channel_ids=[1], n_samples=500)]
            )
            complete(client, user, session)
            sessions.append(session)

        job = ReprocessJob.objects.create(created_by=admin, criteria={}, total=0)
        report = resume_reprocess_job(str(job.pk))
        assert report["total"] == 2 and report["succeeded"] == 2
        for s in sessions:
            assert s.analysis_runs.filter(reprocess_job=job).count() == 1

        # Deuxième reprise : aucun doublon, compteurs stables.
        report2 = resume_reprocess_job(str(job.pk))
        assert report2["succeeded"] == 2 and report2["total"] == 2
        for s in sessions:
            assert s.analysis_runs.filter(reprocess_job=job).count() == 1


def _device():
    from apps.devices.tests.factories import DeviceFactory

    return DeviceFactory()


class TestPinnedNotReplaced:
    def test_pinned_run_kept_after_reprocess(self, client):
        """Le run épinglé reste le run affiché après un retraitement."""
        user, session = completed_emg_session(client)
        first = session.analysis_runs.get()
        pin_run(user, str(session.pk), str(first.pk))

        job = create_reprocess_job(user, {"athlete": str(session.athlete_id)})
        assert job.total == 1
        runs = list(session.analysis_runs.order_by("created_at"))
        assert len(runs) == 2
        assert runs[1].reprocess_job_id == job.pk

        displayed = get_session_analytics(user, str(session.pk))
        assert displayed["run"].pk == first.pk  # l'épingle prime sur le nouveau run
