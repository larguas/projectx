"""E2E : séance → chaîne Celery (finalisation + run automatique) → résultats.

- e2e succès : run ``succeeded``, indicateurs EMG persistés, résumé des entrées ;
- échec moteur (aucun fichier brut) : run ``failed`` avec message explicite ;
- retraitement à la demande : NOUVEAU run, les anciens sont conservés ;
- épinglage : le run épinglé reste le « dernier run » affiché.
"""

from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.analytics.tests.helpers import completed_emg_session


class TestE2ESuccess:
    def test_complete_session_runs_pipeline(self, client):
        """``POST .../complete/`` (chaîne EAGER) : run automatique réussi."""
        user, session = completed_emg_session(client)

        runs = list(session.analysis_runs.all())
        assert len(runs) == 1
        run = runs[0]
        assert run.status == AnalysisRun.Status.SUCCEEDED
        assert run.triggered_by == AnalysisRun.TriggeredBy.AUTO
        assert run.started_at is not None and run.finished_at is not None
        assert run.error in ("", None)

    def test_results_persisted(self, client):
        """Indicateurs par canal : features par fenêtre, enveloppe, activation."""
        user, session = completed_emg_session(client)
        run = session.analysis_runs.get()

        metrics = set(AnalyticsResult.objects.filter(run=run).values_list("metric", flat=True))
        for expected in ("quality_score", "rms", "envelope", "activation"):
            assert expected in metrics, f"métrique manquante : {expected}"
        # Deux canaux déclarés → chaque métrique porte un canal de séance.
        channels = set(AnalyticsResult.objects.filter(run=run).values_list("channel_id", flat=True))
        assert channels == {1, 2}

    def test_input_summary(self, client):
        """Résumé des entrées : fréquences, modèles, protocole, caveats."""
        user, session = completed_emg_session(client)
        run = session.analysis_runs.get()

        summary = run.input_summary
        assert summary["sample_rates"] == {"emg_raw": 500.0}
        assert summary["protocol_version"] == 1
        assert summary["n_streams"] == 1
        assert "no_applicable_calibration" in summary["caveats"]
        assert "setup_not_declared" in summary["caveats"]

    def test_read_api_latest_run(self, client):
        """``GET /sessions/{id}/analytics/`` : dernier run réussi + caveats."""
        from apps.accounts.tests.helpers import auth_headers

        user, session = completed_emg_session(client)
        run = session.analysis_runs.get()

        response = client.get(f"/api/v1/sessions/{session.pk}/analytics/", **auth_headers(user))
        assert response.status_code == 200, response.data
        assert response.data["id"] == str(run.pk)
        assert response.data["status"] == "succeeded"
        assert "no_applicable_calibration" in response.data["caveats"]
