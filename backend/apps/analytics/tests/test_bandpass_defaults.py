"""Défauts de passe-bande dérivés du signal réel (Nyquist).

Le défaut du moteur (``bandpass_high_hz = 200 Hz``) est calibré pour le
protocole v1.0 (échantillonnage 500 Hz). Les capteurs réels échantillonnent
plus bas (MyoWare 2.0 : ~331 Hz → Nyquist 165,5 Hz) : sans dérivation,
l'analyse automatique de leur signal échouerait sur la validation Nyquist.

- séance EMG à 331 Hz : run automatique réussi, borne haute dérivée sous
  Nyquist et persistée sur ``run.params`` (provenance) ;
- séance EMG très basse fréquence (fs=40 Hz) : passe-bande désactivé +
  caveat ``bandpass_disabled`` (jamais deviné) ;
- borne haute EXPLICITE : validation stricte du moteur inchangée (échec) ;
- pas de dérivation quand le filtre est explicitement désactivé ;
- séance à 500 Hz : le défaut respecte Nyquist → rien n'est dérivé.
"""

from apps.accounts.tests.helpers import auth_headers
from apps.analytics.models import AnalysisRun
from apps.analytics.tests.helpers import complete, ingest
from apps.devices.tests.factories import DeviceFactory
from apps.measurements.tests.helpers import make_block, setup_session
from apps.sessions.models import Session


def _emg_session(client, *, sample_rate, n_blocks=2, user=None, channel_ids=(1,)):
    """Séance ``completed`` EMG à un échantillonnage donné (dérive de test)."""
    device = DeviceFactory()
    session = setup_session(
        devices_channels={device: [(n, "emg_raw") for n in channel_ids]},
        status=Session.Status.RECORDING,
        user=user,
    )
    user = user or session.athlete.user
    blocks = [
        make_block(
            session,
            device,
            sequence_number=seq,
            n_samples=int(sample_rate),
            sample_rate=sample_rate,
            channel_ids=list(channel_ids),
        )
        for seq in range(n_blocks)
    ]
    ingest(client, user, session, blocks)
    complete(client, user, session)
    return session


class TestBandpassDefaults:
    def test_auto_run_derives_bandpass_high_from_real_signal(self, client):
        """331 Hz : run auto réussi, borne haute dérivée < Nyquist, persistée."""
        session = _emg_session(client, sample_rate=331.0)

        run = session.analysis_runs.get()
        assert run.status == AnalysisRun.Status.SUCCEEDED, run.error
        assert "bandpass_high_hz" in run.params
        high = run.params["bandpass_high_hz"]
        # Dérivée sous Nyquist (165,5 Hz) et au-dessus de la borne basse (20 Hz).
        assert 20.0 < high < 331.0 / 2.0
        # Le pipeline a bien tourné (pas de caveat de filtre désactivé).
        assert "bandpass_disabled" not in run.input_summary.get("caveats", [])

    def test_explicit_bandpass_high_strictly_validated(self, client):
        """Borne haute EXPLICITE : validation stricte du moteur inchangée."""
        session = _emg_session(client, sample_rate=331.0)
        user = session.athlete.user

        response = client.post(
            f"/api/v1/sessions/{session.pk}/analytics/runs/",
            data='{"params": {"bandpass_high_hz": 200.0}}',
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 201, response.data

        run = session.analysis_runs.order_by("-created_at").first()
        assert run.status == AnalysisRun.Status.FAILED
        assert "nyquist" in (run.error or "").lower()
        # Aucune dérivation : la borne explicite est conservée telle quelle.
        assert run.params.get("bandpass_high_hz") == 200.0

    def test_bandpass_disabled_when_nyquist_too_low(self, client):
        """fs=40 Hz (Nyquist 20 Hz) : passe-bande désactivé + caveat, run réussi."""
        session = _emg_session(client, sample_rate=40.0)

        run = session.analysis_runs.get()
        assert run.status == AnalysisRun.Status.SUCCEEDED, run.error
        assert run.params.get("bandpass_enabled") is False
        assert "bandpass_disabled" in run.input_summary.get("caveats", [])

    def test_no_derivation_when_bandpass_explicitly_disabled(self, client):
        """Filtre explicitement désactivé : aucune dérivation, run réussi."""
        session = _emg_session(client, sample_rate=331.0)
        user = session.athlete.user

        response = client.post(
            f"/api/v1/sessions/{session.pk}/analytics/runs/",
            data='{"params": {"bandpass_enabled": false}}',
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 201, response.data

        run = session.analysis_runs.order_by("-created_at").first()
        assert run.status == AnalysisRun.Status.SUCCEEDED, run.error
        # Le défaut n'est pas injecté : le filtre reste désactivé, pas de borne haute.
        assert "bandpass_high_hz" not in run.params

    def test_default_untouched_at_500hz(self, client):
        """500 Hz : le défaut (200 Hz) respecte Nyquist → rien n'est dérivé."""
        session = _emg_session(client, sample_rate=500.0)

        run = session.analysis_runs.get()
        assert run.status == AnalysisRun.Status.SUCCEEDED, run.error
        assert "bandpass_high_hz" not in run.params
        assert run.params.get("bandpass_enabled", True) is True
