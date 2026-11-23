"""Équilibre gauche/droite : ``GET /api/v1/athletes/{id}/balance/`` (feature 12).

Moyennes par muscle et par côté sur la période (défaut : 30 derniers jours),
mêmes règles d'agrégation que le bloc ``muscles`` du tableau de bord. Les
CONDITIONS de mesure sont toujours renvoyées ; ``comparable`` est vrai
uniquement si toutes sont réunies — sinon les caveats stables s'empilent et le
frontend ne formule aucune conclusion. Période sans séance : agrégats vides,
conditions fausses, aucun caveat (l'état « pas assez de données » est porté par
``session_count``).
"""

from datetime import UTC, timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.devices.tests.factories import DeviceFactory
from apps.exercises.models import Muscle
from apps.sessions.models import Session, SessionChannel
from apps.sessions.tests.factories import SessionFactory
from apps.setups.models import SensorSetup, SetupChannel
from apps.setups.tests.factories import CalibrationFactory, SensorSetupFactory
from apps.teams.tests.factories import AccessGrantFactory

SCOPE = "analytics:read"


def _balance_url(profile) -> str:
    return f"/api/v1/athletes/{profile.pk}/balance/"


def _backdate(obj, when):
    """Recale ``created_at`` (``auto_now_add`` — mise à jour par queryset)."""
    type(obj).objects.filter(pk=obj.pk).update(created_at=when)
    obj.refresh_from_db()


def _session(profile, *, days_ago, status=Session.Status.COMPLETED, **kwargs):
    """Séance du profil avec ``created_at`` à ``days_ago`` jours de maintenant."""
    session = SessionFactory(athlete=profile, status=status, **kwargs)
    _backdate(session, timezone.now() - timedelta(days=days_ago))
    return session


def _run(session, *, is_pinned=False, days_ago=0):
    """Run réussi de la séance (``created_at`` à ``days_ago`` jours)."""
    run = AnalysisRun.objects.create(
        session=session,
        status=AnalysisRun.Status.SUCCEEDED,
        algorithm_version="0.1.0",
        params={},
        input_summary={},
        is_pinned=is_pinned,
        triggered_by=AnalysisRun.TriggeredBy.AUTO,
    )
    _backdate(run, timezone.now() - timedelta(days=days_ago))
    return run


def _result(run, *, channel_id, metric="rms", value, scope=AnalyticsResult.Scope.WINDOW):
    """Résultat d'analyse du run (portée ``window`` par défaut)."""
    return AnalyticsResult.objects.create(
        run=run, channel_id=channel_id, metric=metric, scope=scope, value=value
    )


def _seed_muscle(code):
    """Muscle du catalogue seedé (migration 0003 — codes stables, base de tests)."""
    return Muscle.objects.get(code=code)


def _channel(session, channel_id, *, muscle, side="right", device=None):
    """Canal de séance lié à un muscle (méta pour l'agrégation musculaire).

    Un appareil distinct par canal : la contrainte d'unicité est
    ``(session, device, channel_id)``.
    """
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


def _mvc_calibration(setup, *, side, muscle=None, next_channel_id=100):
    """Calibration MVC d'un côté du ``setup`` (canal dédié à la calibration)."""
    if muscle is None:
        muscle = _seed_muscle("biceps_brachii")  # groupe upper_arm (« Bras »)
    channel = SetupChannel.objects.create(
        setup=setup, channel_id=next_channel_id, muscle=muscle, side=side
    )
    return CalibrationFactory(setup=setup, setup_channel=channel)


def _comparable_session(profile, *, days_ago, setup, values):
    """Séance « propre » : channels L/R du biceps + run avec résultats."""
    biceps = _seed_muscle("biceps_brachii")
    session = _session(profile, days_ago=days_ago, setup=setup)
    run = _run(session)
    _channel(session, 1, muscle=biceps, side="left")
    _channel(session, 2, muscle=biceps, side="right")
    for channel_id, value in values.items():
        _result(run, channel_id=channel_id, value=value)
    return session


class TestBalanceAccess:
    def test_anonymous_refused(self, client):
        profile = AthleteProfileFactory()
        response = client.get(_balance_url(profile))
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "authentication_required"

    def test_owner_reads_and_is_not_audited(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(_balance_url(profile), **auth_headers(owner))
        assert response.status_code == 200
        assert not AuditEvent.objects.filter(action="athlete.viewed").exists()

    def test_coach_with_active_grant_reads_and_is_audited(self, client):
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        profile = AthleteProfileFactory()
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE])
        response = client.get(_balance_url(profile), **auth_headers(coach_user))
        assert response.status_code == 200
        event = AuditEvent.objects.get(action="athlete.viewed")
        assert event.actor_id == coach_user.pk
        assert event.athlete_id == profile.pk

    def test_user_without_access_gets_404(self, client):
        profile = AthleteProfileFactory()
        stranger = UserFactory()
        response = client.get(_balance_url(profile), **auth_headers(stranger))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_unknown_id_gets_404(self, client):
        owner = UserFactory()
        response = client.get(
            f"/api/v1/athletes/{UserFactory().pk}/balance/", **auth_headers(owner)
        )
        assert response.status_code == 404


class TestBalanceEmpty:
    def test_no_sessions(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)

        response = client.get(_balance_url(profile), **auth_headers(owner))
        assert response.status_code == 200
        body = {k: v for k, v in response.json().items() if k != "server_time"}
        today = timezone.now().astimezone(UTC).date()
        assert body["session_count"] == 0
        assert body["muscles"] == []
        assert body["conditions"] == {
            "setup_declared": False,
            "setup_detailed": False,
            "mvc_calibration_applicable": False,
            "sides_covered": {"left": False, "right": False},
        }
        assert body["comparable"] is False
        assert body["caveats"] == []
        # défaut : 30 derniers jours
        assert body["period"]["end"] == today.isoformat()
        assert body["period"]["start"] == (today - timedelta(days=30)).isoformat()

    def test_sessions_outside_default_window(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        session = _session(profile, days_ago=45, setup=setup)  # hors des 30 j
        run = _run(session)
        _channel(session, 1, muscle=biceps, side="left")
        _result(run, channel_id=1, value=10.0)

        response = client.get(_balance_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["session_count"] == 0
        assert body["muscles"] == []
        assert body["comparable"] is False
        assert body["caveats"] == []

    def test_explicit_period_includes_old_session(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        session = _session(profile, days_ago=45, setup=setup)
        run = _run(session)
        _channel(session, 1, muscle=biceps, side="left")
        _result(run, channel_id=1, value=10.0)

        start = (timezone.now() - timedelta(days=60)).date().isoformat()
        response = client.get(f"{_balance_url(profile)}?from={start}", **auth_headers(owner))
        body = response.json()
        assert body["session_count"] == 1
        assert body["period"]["start"] == start


class TestBalanceAggregation:
    def test_muscle_value_sides_asymmetry_and_sort(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")  # groupe upper_arm (« Bras »)
        quad = _seed_muscle("rectus_femoris")  # groupe thigh (« Cuisse »)
        setup = _detailed_setup(
            profile,
            name="Bras + cuisse",
            pairs=[(biceps, "left"), (biceps, "right"), (quad, "na")],
        )

        s1 = _session(profile, days_ago=5, setup=setup)
        run1 = _run(s1)
        _channel(s1, 1, muscle=biceps, side="left")
        _channel(s1, 2, muscle=biceps, side="right")
        _channel(s1, 3, muscle=quad, side="na")
        _result(run1, channel_id=1, value=10.0)
        _result(run1, channel_id=2, value=20.0)
        _result(run1, channel_id=3, value=40.0)

        s2 = _session(profile, days_ago=2, setup=setup)
        run2 = _run(s2)
        _channel(s2, 1, muscle=biceps, side="left")
        _channel(s2, 2, muscle=biceps, side="right")
        _channel(s2, 3, muscle=quad, side="na")
        _result(run2, channel_id=1, value=14.0)
        _result(run2, channel_id=2, value=6.0)
        _result(run2, channel_id=3, value=20.0)

        response = client.get(_balance_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["session_count"] == 2
        # Cuisse (40+20)/2 = 30 > Bras (10+20+14+6)/4 = 12.5 → tri décroissant
        assert [m["code"] for m in body["muscles"]] == ["rectus_femoris", "biceps_brachii"]

        biceps_row = body["muscles"][1]
        assert (
            biceps_row["name"],
            biceps_row["group_code"],
            biceps_row["group_name"],
        ) == ("Biceps brachial", "upper_arm", "Bras")
        assert biceps_row["value"] == 12.5
        # moyennes par côté : gauche (10+14)/2 = 12 ; droite (20+6)/2 = 13
        assert biceps_row["sides"] == {"left": 12.0, "right": 13.0}
        # |12−13|/13*100 = 7.69… → 7.7
        assert biceps_row["asymmetry_pct"] == 7.7
        assert biceps_row["session_count"] == 2

        quad_row = body["muscles"][0]
        # muscle médian (côté « na ») : côtés null mais value renseignée
        assert quad_row["sides"] == {"left": None, "right": None}
        assert quad_row["asymmetry_pct"] is None

    def test_both_sides_zero_asymmetry_is_zero(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        session = _session(profile, days_ago=2, setup=setup)
        run = _run(session)
        _channel(session, 1, muscle=biceps, side="left")
        _channel(session, 2, muscle=biceps, side="right")
        _result(run, channel_id=1, value=0.0)
        _result(run, channel_id=2, value=0.0)

        response = client.get(_balance_url(profile), **auth_headers(owner))
        row = response.json()["muscles"][0]
        assert row["sides"] == {"left": 0.0, "right": 0.0}
        assert row["asymmetry_pct"] == 0.0

    def test_undeclared_channel_not_attributable(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        session = _session(profile, days_ago=2, setup=setup)
        run = _run(session)
        _channel(session, 1, muscle=biceps, side="left")
        _result(run, channel_id=1, value=10.0)
        _result(run, channel_id=9, value=99.0)  # sans SessionChannel : non attribuable

        response = client.get(_balance_url(profile), **auth_headers(owner))
        row = response.json()["muscles"][0]
        assert row["value"] == 10.0
        assert row["sides"] == {"left": 10.0, "right": None}
        assert row["asymmetry_pct"] is None

    def test_session_without_succeeded_run_excluded(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        _comparable_session(profile, days_ago=5, setup=setup, values={1: 10.0, 2: 20.0})
        no_run = _session(profile, days_ago=2, setup=setup)  # terminée sans run

        response = client.get(_balance_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["session_count"] == 1
        row = body["muscles"][0]
        assert row["value"] == 15.0
        assert row["session_count"] == 1
        assert no_run.pk is not None


class TestBalanceGroupFilter:
    def test_group_filters_muscles(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")  # upper_arm
        quad = _seed_muscle("rectus_femoris")  # thigh
        setup = _detailed_setup(
            profile,
            name="Bras + cuisse",
            pairs=[(biceps, "left"), (biceps, "right"), (quad, "na")],
        )
        session = _session(profile, days_ago=2, setup=setup)
        run = _run(session)
        _channel(session, 1, muscle=biceps, side="left")
        _channel(session, 2, muscle=biceps, side="right")
        _channel(session, 3, muscle=quad, side="na")
        _result(run, channel_id=1, value=10.0)
        _result(run, channel_id=2, value=20.0)
        _result(run, channel_id=3, value=40.0)

        response = client.get(f"{_balance_url(profile)}?group=upper_arm", **auth_headers(owner))
        body = response.json()
        assert body["group"] == "upper_arm"
        assert [m["code"] for m in body["muscles"]] == ["biceps_brachii"]
        # la cuisse (na, hors groupe) ne compte plus pour les côtés couverts
        assert body["conditions"]["sides_covered"] == {"left": True, "right": True}

    def test_group_restricts_mvc_calibrations(self, client):
        """Une MVC d'un autre muscle ne normalise pas le groupe demandé."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")  # upper_arm
        quad = _seed_muscle("rectus_femoris")  # thigh
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        _comparable_session(profile, days_ago=2, setup=setup, values={1: 10.0, 2: 20.0})
        # calibrations MVC des DEUX côtés — mais sur le muscle de la CUISSE
        _mvc_calibration(setup, side="left", muscle=quad, next_channel_id=100)
        _mvc_calibration(setup, side="right", muscle=quad, next_channel_id=101)

        # sans groupe : les calibrations comptent → comparable
        response = client.get(_balance_url(profile), **auth_headers(owner))
        assert response.json()["comparable"] is True

        # groupe upper_arm : la MVC de la cuisse ne normalise pas le bras
        response = client.get(f"{_balance_url(profile)}?group=upper_arm", **auth_headers(owner))
        body = response.json()
        assert body["conditions"]["mvc_calibration_applicable"] is False
        assert "no_mvc_calibration" in body["caveats"]
        assert body["comparable"] is False

    def test_unknown_group_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(f"{_balance_url(profile)}?group=bogus", **auth_headers(owner))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"


class TestBalanceConditionsMatrix:
    def test_comparable_when_all_conditions_met(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        _mvc_calibration(setup, side="left", next_channel_id=100)
        _mvc_calibration(setup, side="right", next_channel_id=101)
        _comparable_session(profile, days_ago=5, setup=setup, values={1: 10.0, 2: 20.0})
        _comparable_session(profile, days_ago=2, setup=setup, values={1: 14.0, 2: 6.0})

        response = client.get(_balance_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["conditions"] == {
            "setup_declared": True,
            "setup_detailed": True,
            "mvc_calibration_applicable": True,
            "sides_covered": {"left": True, "right": True},
        }
        assert body["comparable"] is True
        assert body["caveats"] == []

    def test_undeclared_setup_caveats_stack(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        session = _session(profile, days_ago=2)  # sans setup déclaré
        run = _run(session)
        _channel(session, 1, muscle=biceps, side="left")
        _channel(session, 2, muscle=biceps, side="right")
        _result(run, channel_id=1, value=10.0)
        _result(run, channel_id=2, value=20.0)

        response = client.get(_balance_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["session_count"] == 1
        assert body["conditions"]["setup_declared"] is False
        assert "no_setup_declared" in body["caveats"]
        assert "setup_not_detailed" in body["caveats"]
        assert "no_mvc_calibration" in body["caveats"]
        assert body["comparable"] is False

    def test_simple_setup_not_detailed(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = SensorSetupFactory(
            athlete=profile, name="Bras simple", detail_level=SensorSetup.DetailLevel.SIMPLE
        )
        SetupChannel.objects.create(setup=setup, channel_id=1, muscle=biceps, side="left")
        SetupChannel.objects.create(setup=setup, channel_id=2, muscle=biceps, side="right")
        _comparable_session(profile, days_ago=2, setup=setup, values={1: 10.0, 2: 20.0})

        response = client.get(_balance_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["conditions"]["setup_declared"] is True
        assert body["conditions"]["setup_detailed"] is False
        assert "setup_not_detailed" in body["caveats"]
        assert "no_mvc_calibration" in body["caveats"]
        assert body["comparable"] is False

    def test_no_calibration(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        _comparable_session(profile, days_ago=2, setup=setup, values={1: 10.0, 2: 20.0})

        response = client.get(_balance_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["conditions"]["mvc_calibration_applicable"] is False
        assert "no_mvc_calibration" in body["caveats"]
        assert body["comparable"] is False

    def test_one_side_calibration_not_enough(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        _mvc_calibration(setup, side="left", next_channel_id=100)  # gauche seule
        _comparable_session(profile, days_ago=2, setup=setup, values={1: 10.0, 2: 20.0})

        response = client.get(_balance_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["conditions"]["mvc_calibration_applicable"] is False
        assert "no_mvc_calibration" in body["caveats"]
        assert body["comparable"] is False

    def test_one_side_only_measurements(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        _mvc_calibration(setup, side="left", next_channel_id=100)
        _mvc_calibration(setup, side="right", next_channel_id=101)
        session = _session(profile, days_ago=2, setup=setup)
        run = _run(session)
        _channel(session, 1, muscle=biceps, side="left")  # gauche seule mesurée
        _result(run, channel_id=1, value=10.0)

        response = client.get(_balance_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["conditions"]["sides_covered"] == {"left": True, "right": False}
        assert "one_side_only" in body["caveats"]
        assert body["comparable"] is False


class TestBalanceValidation:
    def test_invalid_metric_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(f"{_balance_url(profile)}?metric=bogus", **auth_headers(owner))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"

    def test_start_after_end_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(
            f"{_balance_url(profile)}?from=2026-11-01&to=2026-10-01", **auth_headers(owner)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"

    def test_malformed_bound_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(f"{_balance_url(profile)}?to=bogus", **auth_headers(owner))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"
