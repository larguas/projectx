"""Calibrations (feature 09 — séances ``calibration``).

- séance MVC exploitable → run ``succeeded`` + une ``setups.Calibration`` par
  canal (valeurs mvc_rms / rest_rms / fenêtre, provenance = la séance) ;
- effort trop faible OU signal saturé → run ``failed`` avec message explicite,
  AUCUNE calibration créée ;
- nouvelle calibration du même (setup, canal, type) : l'ancienne reçoit
  ``valid_until`` (conservée, jamais supprimée) ;
- séance d'entraînement rattachée au setup : normalisation %MVC appliquée
  (pas de caveat ``no_applicable_calibration``).
"""

from apps.analytics.models import AnalysisRun
from apps.analytics.tests.helpers import (
    calibration_session,
    complete,
    custom_block,
    ingest,
    mvc_samples,
    saturated_samples,
    weak_samples,
)
from apps.setups.models import Calibration


def _run_calibration(client, user, session, samples):
    """Ingeste un bloc de calibration et termine la séance (chaîne EAGER)."""
    from apps.sessions.models import SessionChannel

    channel_row = SessionChannel.objects.filter(session=session).first()
    channels = {
        sc.channel_id: list(samples) for sc in SessionChannel.objects.filter(session=session)
    }
    ingest(client, user, session, [custom_block(session, channel_row.device, channels=channels)])
    complete(client, user, session)


class TestMVC:
    def test_mvc_calibration_created(self, client):
        """Séance MVC exploitable : calibration persistée par canal."""
        from apps.setups.models import SetupChannel

        user, session, setup = calibration_session(channels=(1, 2))
        _run_calibration(client, user, session, mvc_samples())

        run = session.analysis_runs.get()
        assert run.status == AnalysisRun.Status.SUCCEEDED

        cals = list(Calibration.objects.filter(setup=setup, source_session=session))
        assert len(cals) == 2
        for cal in cals:
            assert cal.type == Calibration.Type.MVC
            assert cal.athlete_id == session.athlete_id
            values = cal.values
            assert values["mvc_rms"] > values["rest_rms"] > 0
            assert values["window_s"] == 0.5
        # Chaque canal de séance a sa propre calibration (canal 1 ≠ canal 2).
        setup_channels = set(SetupChannel.objects.filter(setup=setup).values_list("pk", flat=True))
        assert {c.setup_channel_id for c in cals} == setup_channels

    def test_weak_effort_fails_without_calibration(self, client):
        """Effort trop faible (pic < 3 × repos) : run ``failed``, rien créé."""
        user, session, setup = calibration_session()
        _run_calibration(client, user, session, weak_samples())

        run = session.analysis_runs.get()
        assert run.status == AnalysisRun.Status.FAILED
        assert "trop faible" in (run.error or "")
        assert Calibration.objects.filter(setup=setup).count() == 0

    def test_saturated_fails_without_calibration(self, client):
        """Canal saturé (≥ 5 % hors pleine échelle) : run ``failed``, rien créé."""
        user, session, setup = calibration_session()
        _run_calibration(client, user, session, saturated_samples())

        run = session.analysis_runs.get()
        assert run.status == AnalysisRun.Status.FAILED
        assert "saturé" in (run.error or "")
        assert Calibration.objects.filter(setup=setup).count() == 0

    def test_old_calibration_replaced(self, client):
        """Deux séances de calibration : l'ancienne reçoit ``valid_until``."""
        from apps.sessions.models import Session, SessionChannel, SessionDevice
        from apps.sessions.tests.factories import SessionFactory

        user, session, setup = calibration_session()
        _run_calibration(client, user, session, mvc_samples())
        old = Calibration.objects.get(setup=setup)
        assert old.valid_until is None

        # Seconde séance sur le MÊME placement (MÊMES canaux de setup).
        sc = SessionChannel.objects.get(session=session, channel_id=1)
        device = sc.device
        session2 = SessionFactory(
            athlete=session.athlete,
            created_by=user,
            status=Session.Status.RECORDING,
            session_type=Session.SessionType.CALIBRATION,
            calibration_type="mvc",
            setup=setup,
        )
        SessionDevice.objects.create(
            session=session2, device=device, role=SessionDevice.Role.PRIMARY
        )
        SessionChannel.objects.create(
            session=session2,
            device=device,
            channel_id=1,
            data_type="emg_raw",
            muscle=sc.muscle,
            side=sc.side,
            setup_channel=sc.setup_channel,
        )
        _run_calibration(client, user, session2, mvc_samples())

        old.refresh_from_db()
        assert old.valid_until is not None  # remplacée, mais conservée
        new = Calibration.objects.filter(setup=setup).exclude(pk=old.pk).get()
        assert new.valid_until is None
        assert new.source_session_id == session2.pk


class TestNormalization:
    def test_training_session_uses_applicable_mvc(self, client):
        """Séance d'entraînement sur le setup calibré : %MVC, pas de caveat."""
        from apps.sessions.models import Session, SessionChannel, SessionDevice
        from apps.sessions.tests.factories import SessionFactory

        user, session, setup = calibration_session()
        _run_calibration(client, user, session, mvc_samples())

        # Séance d'entraînement rattachée au même placement.
        training = SessionFactory(
            athlete=session.athlete,
            created_by=user,
            status=Session.Status.RECORDING,
            session_type=Session.SessionType.TRAINING,
            setup=setup,
        )
        device = SessionDevice.objects.get(session=session).device
        SessionDevice.objects.create(
            session=training, device=device, role=SessionDevice.Role.PRIMARY
        )
        sc = SessionChannel.objects.get(session=session, channel_id=1)
        SessionChannel.objects.create(
            session=training,
            device=device,
            channel_id=1,
            data_type="emg_raw",
            muscle=sc.muscle,
            side=sc.side,
            setup_channel=sc.setup_channel,
        )

        from apps.measurements.tests.helpers import make_block

        ingest(
            client, user, training, [make_block(training, device, n_samples=500, channel_ids=[1])]
        )
        complete(client, user, training)

        run = training.analysis_runs.get()
        assert run.status == AnalysisRun.Status.SUCCEEDED
        caveats = run.input_summary["caveats"]
        assert "no_applicable_calibration" not in caveats
