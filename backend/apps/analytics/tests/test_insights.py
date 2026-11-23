"""Insights structurés d'une séance : ``GET /api/v1/sessions/{pk}/insights/`` (F12).

Cinq types TOUJOURS présents, ordre fixe (muscle, movement, fatigue, balance,
progress) ; suffisance de données + caveats stables par insight. Deux familles
de tests : e2e avec le VRAI moteur (séances simulées analysées via la chaîne
EAGER, comme ``test_e2e.py``) et cas ciblés à résultats seedés (valeurs exactes).
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.devices.tests.factories import DeviceFactory
from apps.exercises.models import Muscle
from apps.sessions.models import Session, SessionAnnotation, SessionChannel, SessionDevice
from apps.sessions.tests.factories import SessionFactory
from apps.setups.models import SensorSetup, SetupChannel
from apps.setups.tests.factories import SensorSetupFactory
from apps.teams.tests.factories import AccessGrantFactory

SCOPE = "analytics:read"


def _insights_url(session) -> str:
    return f"/api/v1/sessions/{session.pk}/insights/"


def _backdate(obj, when):
    """Recale ``created_at`` (``auto_now_add`` — mise à jour par queryset)."""
    type(obj).objects.filter(pk=obj.pk).update(created_at=when)
    obj.refresh_from_db()


def _session(profile, *, days_ago, status=Session.Status.COMPLETED, **kwargs):
    """Séance du profil avec ``created_at`` à ``days_ago`` jours de maintenant."""
    session = SessionFactory(athlete=profile, status=status, **kwargs)
    _backdate(session, timezone.now() - timedelta(days=days_ago))
    return session


def _run(session, *, is_pinned=False, days_ago=0, input_summary=None):
    """Run réussi de la séance (``created_at`` à ``days_ago`` jours)."""
    run = AnalysisRun.objects.create(
        session=session,
        status=AnalysisRun.Status.SUCCEEDED,
        algorithm_version="0.1.0",
        params={},
        input_summary=input_summary if input_summary is not None else {},
        is_pinned=is_pinned,
        triggered_by=AnalysisRun.TriggeredBy.AUTO,
    )
    _backdate(run, timezone.now() - timedelta(days=days_ago))
    return run


def _result(
    run, *, channel_id=None, metric="rms", value=None, scope=AnalyticsResult.Scope.WINDOW, **kwargs
):
    """Résultat d'analyse du run (portée ``window`` par défaut)."""
    return AnalyticsResult.objects.create(
        run=run, channel_id=channel_id, metric=metric, scope=scope, value=value, **kwargs
    )


def _seed_muscle(code):
    """Muscle du catalogue seedé (migration 0003 — codes stables, base de tests)."""
    return Muscle.objects.get(code=code)


def _channel(session, channel_id, *, muscle=None, side="right", device=None):
    """Canal de séance (un appareil distinct par canal : unicité (session, device, id))."""
    if device is None:
        device = DeviceFactory()
    return SessionChannel.objects.create(
        session=session,
        device=device,
        channel_id=channel_id,
        side=side,
        muscle=muscle,
    )


def _detailed_setup(profile, *, name, pairs):
    """Setup DÉTAILLÉ : un canal par (muscle, côté) du placement."""
    setup = SensorSetupFactory(
        athlete=profile, name=name, detail_level=SensorSetup.DetailLevel.DETAILED
    )
    for channel_id, (muscle, side) in enumerate(pairs, start=1):
        SetupChannel.objects.create(setup=setup, channel_id=channel_id, muscle=muscle, side=side)
    return setup


def _analyzed_session(profile, *, days_ago, setup=None, device=None, channels=None, **kwargs):
    """Séance terminée + run réussi (+ canaux ``(id, muscle, side)`` si donnés)."""
    session = _session(profile, days_ago=days_ago, setup=setup, **kwargs)
    run = _run(session)
    for channel_id, muscle, side in channels or []:
        _channel(session, channel_id, muscle=muscle, side=side, device=device)
    return session, run


def _get_insights(client, user, session):
    response = client.get(_insights_url(session), **auth_headers(user))
    assert response.status_code == 200, response.data
    # Feature 07 : ``server_time`` est injecté dans toute réponse JSON dict.
    body = response.json()
    body.pop("server_time", None)
    return body


def _by_type(body: dict) -> dict[str, dict]:
    return {insight["type"]: insight for insight in body["insights"]}


class TestInsightsAccess:
    def test_anonymous_refused(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, _run_ = _analyzed_session(profile, days_ago=1)
        response = client.get(_insights_url(session))
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "authentication_required"

    def test_unknown_session_404(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        _analyzed_session(profile, days_ago=1)
        other = SessionFactory(athlete=AthleteProfileFactory())
        response = client.get(_insights_url(other), **auth_headers(owner))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_user_without_access_404(self, client):
        profile = AthleteProfileFactory()
        session, _run_ = _analyzed_session(profile, days_ago=1)
        stranger = UserFactory()
        response = client.get(_insights_url(session), **auth_headers(stranger))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_owner_reads_and_is_not_audited(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, _run_ = _analyzed_session(profile, days_ago=1)
        response = client.get(_insights_url(session), **auth_headers(owner))
        assert response.status_code == 200
        assert not AuditEvent.objects.filter(action="session.insights_viewed").exists()

    def test_coach_with_active_grant_reads_and_is_audited(self, client):
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        profile = AthleteProfileFactory()
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE])
        session, run = _analyzed_session(profile, days_ago=1)

        response = client.get(_insights_url(session), **auth_headers(coach_user))
        assert response.status_code == 200
        event = AuditEvent.objects.get(action="session.insights_viewed")
        assert event.actor_id == coach_user.pk
        assert event.athlete_id == profile.pk


class TestInsightsErrors:
    def test_session_not_completed_409(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = SessionFactory(athlete=profile, status=Session.Status.RECORDING)
        _run(session)  # un run n'y change rien : la séance n'est pas terminée

        response = client.get(_insights_url(session), **auth_headers(owner))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "session_not_completed"

    def test_no_succeeded_run_404(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=1)  # terminée, aucun run

        response = client.get(_insights_url(session), **auth_headers(owner))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "no_run"

    def test_only_failed_runs_404(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=1)
        AnalysisRun.objects.create(
            session=session,
            status=AnalysisRun.Status.FAILED,
            algorithm_version="0.1.0",
            params={},
            input_summary={},
            triggered_by=AnalysisRun.TriggeredBy.AUTO,
        )

        response = client.get(_insights_url(session), **auth_headers(owner))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "no_run"

    def test_pinned_run_displayed(self, client):
        """Run affiché : le plus récent ÉPINGLÉ (même règle que l'analytics)."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=1)
        old = _run(session, is_pinned=True, days_ago=5)
        new = _run(session, days_ago=1)  # plus récent mais non épinglé
        _result(old, channel_id=1, value=1.0)

        body = _get_insights(client, owner, session)
        assert body["run_id"] == str(old.pk)
        assert body["algorithm_version"] == "0.1.0"
        # le run épinglé a un résultat rms sans canal déclaré : muscle mesuré
        # sans placement → limited (le run non épinglé n'apporte rien ici)
        muscle = _by_type(body)["muscle"]
        assert muscle["sufficiency"] == "limited"
        assert muscle["data"]["channels"][0]["channel_id"] == 1
        assert new.pk is not None


class TestInsightsE2E:
    """Séances simulées analysées par le VRAI moteur (chaîne Celery EAGER)."""

    def test_five_types_fixed_order_and_shape(self, client):
        from apps.analytics.tests.helpers import completed_emg_session

        user, session = completed_emg_session(client)
        body = _get_insights(client, user, session)

        assert set(body) == {"run_id", "algorithm_version", "insights"}
        run = session.analysis_runs.get()
        assert body["run_id"] == str(run.pk)
        assert [i["type"] for i in body["insights"]] == [
            "muscle",
            "movement",
            "fatigue",
            "balance",
            "progress",
        ]
        for insight in body["insights"]:
            assert set(insight) == {"type", "sufficiency", "caveats", "data"}
            assert insight["sufficiency"] in ("sufficient", "limited", "insufficient")
            assert isinstance(insight["caveats"], list)

    def test_muscle_top_channels_sorted_with_shares(self, client):
        from apps.analytics.tests.helpers import completed_emg_session

        user, session = completed_emg_session(client)  # canaux 1 et 2 (muscle seedé aléatoire)
        body = _get_insights(client, user, session)
        muscle = _by_type(body)["muscle"]

        channels = muscle["data"]["channels"]
        assert len(channels) == 2
        # tri décroissant par rms moyen ; parts sur la somme du top (100 %)
        values = [c["mean_rms"] for c in channels]
        assert values == sorted(values, reverse=True)
        assert round(sum(c["share_pct"] for c in channels), 1) == 100.0
        # placement déclaré au niveau canal (setup_session rattache un muscle)
        assert all(c["muscle_code"] is not None and c["side"] == "na" for c in channels)
        # caveats du run propagés (pas de setup de séance, pas de calibration)
        assert "setup_not_declared" in muscle["caveats"]
        assert "no_applicable_calibration" in muscle["caveats"]
        # suffisance cohérente avec les scores qualité persistés par le moteur
        run = session.analysis_runs.get()
        qualities = [
            r.value
            for r in AnalyticsResult.objects.filter(
                run=run, metric="quality_score", scope=AnalyticsResult.Scope.SESSION
            )
        ]
        expected = (
            "sufficient" if any(q is not None and q >= 80.0 for q in qualities) else "limited"
        )
        assert muscle["sufficiency"] == expected

    def test_movement_insufficient_without_imu(self, client):
        """Séance EMG seule : ni répétitions ni séries IMU → insuffisant, null."""
        from apps.analytics.tests.helpers import completed_emg_session

        user, session = completed_emg_session(client)
        movement = _by_type(_get_insights(client, user, session))["movement"]

        assert movement["sufficiency"] == "insufficient"
        assert movement["data"] == {
            "repetition_count": None,
            "angular_speed_mean": None,
            "accel_norm_mean": None,
            "duration_s": None,
        }

    def test_fatigue_limited_with_default_session(self, client):
        """2 s à 500 Hz → 15 fenêtres/canal : ``limited`` + ``insufficient_windows``."""
        from apps.analytics.tests.helpers import completed_emg_session

        user, session = completed_emg_session(client)
        fatigue = _by_type(_get_insights(client, user, session))["fatigue"]

        assert fatigue["sufficiency"] == "limited"
        assert "insufficient_windows" in fatigue["caveats"]
        data = fatigue["data"]
        assert data["drift_pct"] is not None  # séries finies → dérive calculable
        assert data["direction"] in ("increase", "decrease", "stable")
        assert data["windows_used"] == 7  # 15 fenêtres // 2

    def test_fatigue_sufficient_with_longer_session(self, client):
        from apps.analytics.tests.helpers import completed_emg_session

        user, session = completed_emg_session(client, n_blocks=3)  # 3 s → 23 fenêtres
        fatigue = _by_type(_get_insights(client, user, session))["fatigue"]

        assert fatigue["sufficiency"] == "sufficient"
        assert "insufficient_windows" not in fatigue["caveats"]
        assert fatigue["data"]["windows_used"] == 11  # 23 // 2

    def test_balance_insufficient_without_setup(self, client):
        from apps.analytics.tests.helpers import completed_emg_session

        user, session = completed_emg_session(client)  # sans setup déclaré
        balance = _by_type(_get_insights(client, user, session))["balance"]

        assert balance["sufficiency"] == "insufficient"
        assert balance["data"] == {"pairs": [], "comparable": False}
        assert "setup_not_declared" in balance["caveats"]

    def test_progress_no_previous_session(self, client):
        from apps.analytics.tests.helpers import completed_emg_session

        user, session = completed_emg_session(client)  # première séance du profil
        progress = _by_type(_get_insights(client, user, session))["progress"]

        assert progress["sufficiency"] == "insufficient"
        assert "no_previous_session" in progress["caveats"]
        assert progress["data"] == {
            "previous_session_id": None,
            "level": None,
            "reasons": [],
        }

    def test_artifact_annotation_flags_all_insights(self, client):
        from apps.analytics.tests.helpers import completed_emg_session

        user, session = completed_emg_session(client)
        SessionAnnotation.objects.create(
            session=session, kind=SessionAnnotation.Kind.ARTIFACT, offset_ms=1000, author=user
        )

        body = _get_insights(client, user, session)
        for insight in body["insights"]:
            assert "artifact_sessions_present" in insight["caveats"], insight["type"]


class TestInsightsMuscle:
    """Canal le plus sollicité : top 3 par rms moyen (résultats seedés)."""

    def test_top3_ranking_shares_and_limited_without_placement(self, client):
        """Résultats sans canaux déclarés : mesuré sans placement → limited.

        ``SessionChannel.muscle`` est requis (NOT NULL) : « sans placement »,
        c'est un résultat dont le canal n'existe pas dans la séance.
        """
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, run = _analyzed_session(profile, days_ago=1)
        for channel_id, value in ((1, 10.0), (2, 20.0), (3, 30.0), (4, 40.0)):
            _result(run, channel_id=channel_id, value=value)

        muscle = _by_type(_get_insights(client, owner, session))["muscle"]
        channels = muscle["data"]["channels"]
        assert [c["channel_id"] for c in channels] == [4, 3, 2]  # top 3, décroissant
        assert [c["mean_rms"] for c in channels] == [40.0, 30.0, 20.0]
        assert [c["share_pct"] for c in channels] == [44.4, 33.3, 22.2]
        assert all(c["muscle_code"] is None and c["side"] is None for c in channels)
        assert muscle["sufficiency"] == "limited"
        # pas de placement ET aucun score qualité persisté → les deux réserves
        assert muscle["caveats"] == ["setup_not_declared", "low_signal_quality"]

    def test_sufficient_with_placement_and_good_quality(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        session, run = _analyzed_session(profile, days_ago=1)
        _channel(session, 1, muscle=biceps)
        _result(run, channel_id=1, value=10.0)
        _result(
            run,
            channel_id=1,
            metric="quality_score",
            value=90.0,
            scope=AnalyticsResult.Scope.SESSION,
        )

        muscle = _by_type(_get_insights(client, owner, session))["muscle"]
        assert muscle["sufficiency"] == "sufficient"
        assert muscle["caveats"] == []
        assert muscle["data"]["channels"][0]["muscle_code"] == "biceps_brachii"

    def test_low_signal_quality_caveat(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        session, run = _analyzed_session(profile, days_ago=1)
        _channel(session, 1, muscle=biceps)
        _result(run, channel_id=1, value=10.0)
        _result(
            run,
            channel_id=1,
            metric="quality_score",
            value=50.0,  # < MIN_QUALITY_SCORE (80)
            scope=AnalyticsResult.Scope.SESSION,
        )

        muscle = _by_type(_get_insights(client, owner, session))["muscle"]
        assert muscle["sufficiency"] == "limited"
        assert "low_signal_quality" in muscle["caveats"]

    def test_insufficient_without_emg_results(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, run = _analyzed_session(profile, days_ago=1)  # run sans résultats

        muscle = _by_type(_get_insights(client, owner, session))["muscle"]
        assert muscle["sufficiency"] == "insufficient"
        assert muscle["data"] == {"channels": []}


class TestInsightsMovement:
    """Activité : répétitions + normes IMU + durée (résultats seedés)."""

    def test_sufficient_with_repetitions_and_imu(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, run = _analyzed_session(profile, days_ago=1)
        _result(
            run,
            metric="repetition_count",
            value=12.0,
            scope=AnalyticsResult.Scope.SESSION,
        )
        _result(run, channel_id=1, metric="angular_speed", value=1.0, window_end=1.0)
        _result(run, channel_id=2, metric="angular_speed", value=3.0, window_end=5.5)
        _result(run, channel_id=1, metric="accel_norm", value=2.0, window_end=1.0)
        _result(run, channel_id=2, metric="accel_norm", value=4.0, window_end=5.5)

        movement = _by_type(_get_insights(client, owner, session))["movement"]
        assert movement["sufficiency"] == "sufficient"
        assert movement["data"] == {
            "repetition_count": 12,
            "angular_speed_mean": 2.0,
            "accel_norm_mean": 3.0,
            "duration_s": 5.5,  # max des window_end
        }

    def test_limited_with_repetitions_only(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, run = _analyzed_session(profile, days_ago=1)
        _result(
            run,
            metric="repetition_count",
            value=7.0,
            scope=AnalyticsResult.Scope.SESSION,
        )

        movement = _by_type(_get_insights(client, owner, session))["movement"]
        assert movement["sufficiency"] == "limited"
        assert movement["data"]["repetition_count"] == 7
        assert movement["data"]["angular_speed_mean"] is None
        assert movement["data"]["accel_norm_mean"] is None


class TestInsightsFatigue:
    """Dérive ``median_freq`` première → deuxième moitié (indicateur INDIRECT)."""

    @staticmethod
    def _fatigue_session(owner, profile, series):
        session, run = _analyzed_session(profile, days_ago=1)
        for channel_id, values in series.items():
            _result(
                run,
                channel_id=channel_id,
                metric="median_freq",
                value=sum(v for v in values if v is not None) / len(values),
                result={"series": list(values)},
            )
        return session

    def test_increase_drift_sufficient(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        # 16 fenêtres : première moitié 100 Hz, deuxième 120 Hz → +20 %
        session = self._fatigue_session(owner, profile, {1: [100.0] * 8 + [120.0] * 8})

        fatigue = _by_type(_get_insights(client, owner, session))["fatigue"]
        assert fatigue["sufficiency"] == "sufficient"
        assert fatigue["caveats"] == []
        assert fatigue["data"] == {"drift_pct": 20.0, "direction": "increase", "windows_used": 8}

    def test_decrease_drift(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = self._fatigue_session(owner, profile, {1: [120.0] * 8 + [100.0] * 8})

        fatigue = _by_type(_get_insights(client, owner, session))["fatigue"]
        assert fatigue["data"]["drift_pct"] == -16.7
        assert fatigue["data"]["direction"] == "decrease"

    def test_stable_below_threshold(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        # dérive +2 % (< 5 %) → stable
        session = self._fatigue_session(owner, profile, {1: [100.0] * 8 + [102.0] * 8})

        fatigue = _by_type(_get_insights(client, owner, session))["fatigue"]
        assert fatigue["data"]["drift_pct"] == 2.0
        assert fatigue["data"]["direction"] == "stable"

    def test_limited_windows(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = self._fatigue_session(owner, profile, {1: [100.0] * 5 + [130.0] * 5})

        fatigue = _by_type(_get_insights(client, owner, session))["fatigue"]
        assert fatigue["sufficiency"] == "limited"
        assert "insufficient_windows" in fatigue["caveats"]
        assert fatigue["data"]["drift_pct"] == 30.0
        assert fatigue["data"]["windows_used"] == 5

    def test_insufficient_windows_nulls(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = self._fatigue_session(owner, profile, {1: [100.0] * 4})

        fatigue = _by_type(_get_insights(client, owner, session))["fatigue"]
        assert fatigue["sufficiency"] == "insufficient"
        assert "insufficient_windows" in fatigue["caveats"]
        assert fatigue["data"] == {"drift_pct": None, "direction": None, "windows_used": None}

    def test_non_finite_positions_kept(self, client):
        """Positions non finies conservées : deuxième moitié vide → null."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = self._fatigue_session(owner, profile, {1: [100.0] * 8 + [None] * 8})

        fatigue = _by_type(_get_insights(client, owner, session))["fatigue"]
        assert fatigue["sufficiency"] == "limited"  # 8 valeurs finies seulement
        assert fatigue["data"]["drift_pct"] is None
        assert fatigue["data"]["direction"] is None

    def test_multi_channel_average(self, client):
        """Deux canaux : moyenne des moyennes par canal (10 % et 30 % → 20 %)."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = self._fatigue_session(
            owner, profile, {1: [100.0] * 8 + [110.0] * 8, 2: [100.0] * 8 + [130.0] * 8}
        )

        fatigue = _by_type(_get_insights(client, owner, session))["fatigue"]
        assert fatigue["data"]["drift_pct"] == 20.0
        assert fatigue["data"]["direction"] == "increase"


class TestInsightsBalance:
    """Équilibre G/D des paires du placement déclaré (résultats seedés)."""

    def test_comparable_pair_sufficient(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        session, run = _analyzed_session(profile, days_ago=1, setup=setup)
        _channel(session, 1, muscle=biceps, side="left")
        _channel(session, 2, muscle=biceps, side="right")
        _result(run, channel_id=1, value=10.0)
        _result(run, channel_id=2, value=20.0)

        balance = _by_type(_get_insights(client, owner, session))["balance"]
        assert balance["sufficiency"] == "sufficient"
        assert balance["caveats"] == []
        assert balance["data"] == {
            "pairs": [
                {"muscle_code": "biceps_brachii", "left": 10.0, "right": 20.0, "diff_pct": 50.0}
            ],
            "comparable": True,
        }

    def test_one_side_only_limited(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        session, run = _analyzed_session(profile, days_ago=1, setup=setup)
        _channel(session, 1, muscle=biceps, side="left")  # gauche seule mesurée
        _result(run, channel_id=1, value=10.0)

        balance = _by_type(_get_insights(client, owner, session))["balance"]
        assert balance["sufficiency"] == "limited"
        assert "one_side_only" in balance["caveats"]
        pair = balance["data"]["pairs"][0]
        assert pair["left"] == 10.0 and pair["right"] is None and pair["diff_pct"] is None
        assert balance["data"]["comparable"] is False

    def test_insufficient_without_setup(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        session, run = _analyzed_session(profile, days_ago=1)  # sans setup
        _channel(session, 1, muscle=biceps, side="left")
        _result(run, channel_id=1, value=10.0)

        balance = _by_type(_get_insights(client, owner, session))["balance"]
        assert balance["sufficiency"] == "insufficient"
        assert "setup_not_declared" in balance["caveats"]
        assert balance["data"] == {"pairs": [], "comparable": False}

    def test_simple_setup_caveat_but_comparable(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = SensorSetupFactory(
            athlete=profile, name="Bras simple", detail_level=SensorSetup.DetailLevel.SIMPLE
        )
        SetupChannel.objects.create(setup=setup, channel_id=1, muscle=biceps, side="left")
        SetupChannel.objects.create(setup=setup, channel_id=2, muscle=biceps, side="right")
        session, run = _analyzed_session(profile, days_ago=1, setup=setup)
        _channel(session, 1, muscle=biceps, side="left")
        _channel(session, 2, muscle=biceps, side="right")
        _result(run, channel_id=1, value=10.0)
        _result(run, channel_id=2, value=20.0)

        balance = _by_type(_get_insights(client, owner, session))["balance"]
        assert "setup_not_detailed" in balance["caveats"]
        assert balance["data"]["comparable"] is True  # les deux côtés sont mesurés


class TestInsightsProgress:
    """Comparaison avec la séance analysée précédente (``compare_sessions``)."""

    def test_identical_setup_sufficient(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        device = DeviceFactory()  # même modèle d'appareil des deux côtés
        prev, _prev_run = _analyzed_session(profile, days_ago=5, setup=setup, device=device)
        current, _run = _analyzed_session(profile, days_ago=1, setup=setup, device=device)
        for s in (prev, current):
            SessionDevice.objects.create(session=s, device=device, role=SessionDevice.Role.PRIMARY)

        progress = _by_type(_get_insights(client, owner, current))["progress"]
        assert progress["sufficiency"] == "sufficient"
        assert progress["data"]["previous_session_id"] == str(prev.pk)
        assert progress["data"]["level"] == "identical"
        # pas de calibration MVC → caveats de comparabilité fusionnés
        assert "no_applicable_calibration_a" in progress["caveats"]
        assert "no_applicable_calibration_b" in progress["caveats"]
        assert "device_model_mismatch" not in progress["caveats"]

    def test_different_setup_limited(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        quad = _seed_muscle("rectus_femoris")
        setup_a = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left")])
        setup_b = _detailed_setup(profile, name="Cuisse", pairs=[(quad, "right")])
        prev, _prev_run = _analyzed_session(profile, days_ago=5, setup=setup_a)
        current, _run = _analyzed_session(profile, days_ago=1, setup=setup_b)

        progress = _by_type(_get_insights(client, owner, current))["progress"]
        assert progress["sufficiency"] == "limited"
        assert progress["data"]["level"] == "different"

    def test_unknown_level_insufficient(self, client):
        """Séance précédente sans setup → niveau ``unknown`` → insuffisant."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left")])
        prev, _prev_run = _analyzed_session(profile, days_ago=5)  # sans setup
        current, _run = _analyzed_session(profile, days_ago=1, setup=setup)

        progress = _by_type(_get_insights(client, owner, current))["progress"]
        assert progress["sufficiency"] == "insufficient"
        assert progress["data"]["level"] == "unknown"
        assert "setup_not_declared_a" in progress["caveats"]

    def test_exercise_filter_on_previous_session(self, client):
        """Exercice déclaré : seule une séance du MÊME exercice compte."""
        from apps.exercises.tests.factories import ExerciseFactory

        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        cycling = ExerciseFactory(name="Cyclisme")
        running = ExerciseFactory(name="Course")
        prev, _prev_run = _analyzed_session(profile, days_ago=5, exercise=cycling)
        current, _run = _analyzed_session(profile, days_ago=1, exercise=running)

        progress = _by_type(_get_insights(client, owner, current))["progress"]
        assert progress["sufficiency"] == "insufficient"
        assert "no_previous_session" in progress["caveats"]
