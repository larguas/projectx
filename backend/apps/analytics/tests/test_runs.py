"""Runs : échec moteur, retraitement à la demande, épinglage.

- échec moteur (aucun fichier brut consolidé) ⇒ run ``failed``, message
  explicite, séance inchangée ;
- ``POST .../analytics/runs/`` : NOUVEAU run (l'ancien est conservé),
  paramètres validés AVANT création (400 sinon, aucun run créé) ;
- épinglage : le run épinglé reste le « dernier run » affiché.
"""

from apps.analytics import services
from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.analytics.tests.helpers import complete, completed_emg_session


class TestEngineFailure:
    def test_no_raw_files_marks_run_failed(self, client):
        """Séance terminée SANS bloc : le run automatique est ``failed``."""
        from apps.devices.tests.factories import DeviceFactory
        from apps.measurements.tests.helpers import setup_session
        from apps.sessions.models import Session

        session = setup_session(
            devices_channels={DeviceFactory(): [(1, "emg_raw")]},
            status=Session.Status.RECORDING,
        )
        user = session.athlete.user
        complete(client, user, session)

        runs = list(session.analysis_runs.all())
        assert len(runs) == 1
        run = runs[0]
        assert run.status == AnalysisRun.Status.FAILED
        assert "no_raw_files" in (run.error or "").lower() or "fichier brut" in (run.error or "")
        # La séance reste terminée : l'échec du pipeline ne la modifie pas.
        session.refresh_from_db()
        assert session.status == Session.Status.COMPLETED


class TestManualRun:
    def test_create_run_keeps_old_one(self, client):
        """Relance manuelle : nouveau run réussi, l'ancien et SES résultats restent."""
        from apps.accounts.tests.helpers import auth_headers

        user, session = completed_emg_session(client)
        first = session.analysis_runs.get()
        n_results_first = AnalyticsResult.objects.filter(run=first).count()

        response = client.post(
            f"/api/v1/sessions/{session.pk}/analytics/runs/",
            data="{}",
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 201, response.data

        runs = list(session.analysis_runs.order_by("created_at"))
        assert len(runs) == 2
        second = runs[1]
        assert second.pk != first.pk
        assert second.triggered_by == AnalysisRun.TriggeredBy.USER
        # EAGER : le nouveau run a déjà été exécuté.
        second.refresh_from_db()
        assert second.status == AnalysisRun.Status.SUCCEEDED
        # L'ancien run et ses résultats sont intacts (jamais supprimés).
        first.refresh_from_db()
        assert first.status == AnalysisRun.Status.SUCCEEDED
        assert AnalyticsResult.objects.filter(run=first).count() == n_results_first

    def test_invalid_params_rejected_before_creation(self, client):
        """Paramètre inconnu : 400 et AUCUN run créé."""
        from apps.accounts.tests.helpers import auth_headers

        user, session = completed_emg_session(client)

        response = client.post(
            f"/api/v1/sessions/{session.pk}/analytics/runs/",
            data='{"params": {"parametres_inconnus": 1}}',
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 400, response.data
        assert session.analysis_runs.count() == 1

    def test_runs_are_plain_array_not_paginated(self, client):
        """Contrat verrouillé : la liste des runs est un tableau simple.

        ``GenericAPIView`` sans ``paginate_queryset`` — le schéma ne doit pas
        documenter d'enveloppe paginée (correction 13, même motif).
        """
        from apps.accounts.tests.helpers import auth_headers

        user, session = completed_emg_session(client)

        response = client.get(
            f"/api/v1/sessions/{session.pk}/analytics/runs/", **auth_headers(user)
        )
        assert response.status_code == 200, response.data
        assert isinstance(response.data, list), (
            "La liste des runs doit être un tableau simple, jamais une enveloppe paginée."
        )

    def test_create_run_on_uncompleted_session_rejected(self, client):
        """Séance en cours d'enregistrement : 409 (pas de fichiers consolidés)."""
        from apps.accounts.tests.helpers import auth_headers
        from apps.devices.tests.factories import DeviceFactory
        from apps.measurements.tests.helpers import setup_session
        from apps.sessions.models import Session

        session = setup_session(
            devices_channels={DeviceFactory(): [(1, "emg_raw")]},
            status=Session.Status.RECORDING,
        )
        user = session.athlete.user

        response = client.post(
            f"/api/v1/sessions/{session.pk}/analytics/runs/",
            data="{}",
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 409, response.data


class TestPinning:
    def test_pinned_run_stays_displayed(self, client):
        """Le run épinglé reste le « dernier run » affiché après un nouveau run."""
        from apps.accounts.tests.helpers import auth_headers

        user, session = completed_emg_session(client)
        first = session.analysis_runs.get()
        services.pin_run(user, str(session.pk), str(first.pk))

        response = client.post(
            f"/api/v1/sessions/{session.pk}/analytics/runs/",
            data="{}",
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 201, response.data
        assert session.analysis_runs.count() == 2

        displayed = client.get(f"/api/v1/sessions/{session.pk}/analytics/", **auth_headers(user))
        assert displayed.status_code == 200
        assert displayed.data["id"] == str(first.pk)  # l'épingle prime sur le plus récent

    def test_pin_requires_succeeded_run(self, client):
        """Épingler un run non réussi : refus explicite."""
        from apps.devices.tests.factories import DeviceFactory
        from apps.measurements.tests.helpers import setup_session
        from apps.sessions.models import Session

        session = setup_session(
            devices_channels={DeviceFactory(): [(1, "emg_raw")]},
            status=Session.Status.RECORDING,
        )
        user = session.athlete.user
        complete(client, user, session)  # run automatique ``failed`` (aucun fichier)
        failed_run = session.analysis_runs.get()

        try:
            services.pin_run(user, str(session.pk), str(failed_run.pk))
            raise AssertionError("pin_run aurait dû lever AnalyticsServiceError")
        except services.AnalyticsServiceError as exc:
            assert exc.code == "run_not_succeeded"
