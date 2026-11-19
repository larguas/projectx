"""Alignement multi-appareils et répétitions manuelles (feature 09).

- décalage d'horloge de l'appareil secondaire enregistré dans ``input_summary`` ;
- affinement par annotations ``sync_pulse`` (médiane des impulsions, robuste à
  une valeur aberrante) ;
- paires ``rep_start``/``rep_end`` manuelles : priorité sur la détection
  automatique (résultat ``repetition_count`` avec ``source = manual_annotations``).
"""

from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.measurements.tests.helpers import imu_device, make_block, setup_session
from apps.sessions.models import Session, SessionAnnotation


def _two_device_session():
    """Séance 2 appareils EMG (1er = primaire) ; ``(user, session, dev_a, dev_b)``."""
    from apps.devices.tests.factories import DeviceFactory

    dev_a, dev_b = DeviceFactory(), DeviceFactory()
    session = setup_session(
        devices_channels={dev_a: [(1, "emg_raw")], dev_b: [(1, "emg_raw")]},
        status=Session.Status.RECORDING,
    )
    return session.athlete.user, session, dev_a, dev_b


def _ingest_both(client, user, session, dev_a, dev_b):
    from apps.analytics.tests.helpers import ingest

    blocks = [
        make_block(session, dev_a, sequence_number=seq, channel_ids=[1], n_samples=1000)
        for seq in range(2)
    ] + [
        make_block(session, dev_b, sequence_number=seq, channel_ids=[1], n_samples=1000)
        for seq in range(2)
    ]
    ingest(client, user, session, blocks)


def _complete(client, user, session):
    from apps.analytics.tests.helpers import complete

    return complete(client, user, session)


def _finalize_and_analyze(session, dev_b, offset_ms=None):
    """Finalisation + run direct (hors Celery).

    L'offset du secondaire est fixé APRÈS la finalisation : celle-ci réestime
    ``clock_offset_ms`` (feature 07) et écraserait la valeur de test — le test
    porte sur l'ALIGNEMENT, pas sur l'estimation.
    """
    from apps.analytics.models import AnalysisRun
    from apps.analytics.services import execute_run
    from apps.measurements.services import finalize_session
    from apps.sessions.models import SessionDevice
    from apps.signal_processing.engine.types import ALGORITHM_VERSION

    finalize_session(session)
    if offset_ms is not None:
        SessionDevice.objects.filter(session=session, device=dev_b).update(
            clock_offset_ms=offset_ms
        )
    run = AnalysisRun.objects.create(
        session=session,
        status=AnalysisRun.Status.PENDING,
        algorithm_version=ALGORITHM_VERSION,
        params={},
        triggered_by=AnalysisRun.TriggeredBy.USER,
    )
    execute_run(run)
    return run


class TestClockOffsetAlignment:
    def test_secondary_offset_recorded(self, client):
        """``clock_offset_ms`` de l'appareil secondaire : appliqué + tracé."""
        user, session, dev_a, dev_b = _two_device_session()

        _ingest_both(client, user, session, dev_a, dev_b)
        _finalize_and_analyze(session, dev_b, offset_ms=100)

        run = session.analysis_runs.get()
        assert run.status == AnalysisRun.Status.SUCCEEDED
        alignment = run.input_summary["alignment"]
        assert set(alignment) == {str(dev_a.pk), str(dev_b.pk)}
        primary, secondary = alignment[str(dev_a.pk)], alignment[str(dev_b.pk)]
        assert primary["role"] == "primary" and primary["applied_offset_ms"] == 0
        assert secondary["role"] == "secondary"
        assert secondary["clock_offset_ms"] == 100
        assert secondary["applied_offset_ms"] == 100
        assert secondary["refined_by_sync_pulse"] is False

    def test_sync_pulse_refines_offset(self, client):
        """Médiane des impulsions (3 valeurs dont une aberrante) remplace l'offset."""
        user, session, dev_a, dev_b = _two_device_session()
        for offset in (80, 90, 5000):  # médiane = 90 (l'aberrante est écartée)
            SessionAnnotation.objects.create(
                session=session,
                kind=SessionAnnotation.Kind.SYNC_PULSE,
                offset_ms=offset,
                metadata={"offsets_by_device": {str(dev_b.pk): offset}},
                author=user,
            )

        _ingest_both(client, user, session, dev_a, dev_b)
        _finalize_and_analyze(session, dev_b, offset_ms=100)

        run = session.analysis_runs.get()
        secondary = run.input_summary["alignment"][str(dev_b.pk)]
        assert secondary["applied_offset_ms"] == 90
        assert secondary["refined_by_sync_pulse"] is True


class TestManualReps:
    def test_manual_reps_take_priority(self, client):
        """Paires manuelles : ``repetition_count`` source ``manual_annotations``."""
        imu = imu_device()
        session = setup_session(
            devices_channels={imu: [(1, "imu_accel"), (2, "imu_accel"), (3, "imu_accel")]},
            status=Session.Status.RECORDING,
        )
        user = session.athlete.user
        for kind, offset in (
            (SessionAnnotation.Kind.REP_START, 100),
            (SessionAnnotation.Kind.REP_END, 500),
            (SessionAnnotation.Kind.REP_START, 600),
            (SessionAnnotation.Kind.REP_END, 1000),
        ):
            SessionAnnotation.objects.create(
                session=session, kind=kind, offset_ms=offset, author=user
            )

        from apps.analytics.tests.helpers import ingest

        blocks = [
            make_block(
                session,
                imu,
                sequence_number=seq,
                data_type="imu_accel",
                channel_ids=[1, 2, 3],
                sample_rate=100.0,
                units="m/s^2",
                n_samples=200,
            )
            for seq in range(2)
        ]
        ingest(client, user, session, blocks)
        _complete(client, user, session)

        run = session.analysis_runs.get()
        assert run.status == AnalysisRun.Status.SUCCEEDED
        assert run.input_summary["manual_reps"] == 2
        result = AnalyticsResult.objects.get(run=run, metric="repetition_count")
        assert float(result.value) == 2.0
        assert result.result["source"] == "manual_annotations"
        assert [r["start_s"] for r in result.result["reps"]] == [0.1, 0.6]

    def test_unclosed_start_kept(self, client):
        """``rep_start`` sans ``rep_end`` : conservé avec ``end_s = None``."""
        from apps.analytics.pipeline_adapter import manual_reps

        imu = imu_device()
        session = setup_session(
            devices_channels={imu: [(1, "imu_accel")]}, status=Session.Status.RECORDING
        )
        user = session.athlete.user
        SessionAnnotation.objects.create(
            session=session, kind=SessionAnnotation.Kind.REP_START, offset_ms=250, author=user
        )

        reps = manual_reps(session)
        assert len(reps) == 1
        assert reps[0].start_s == 0.25 and reps[0].end_s is None
