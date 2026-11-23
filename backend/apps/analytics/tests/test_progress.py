"""Progression d'un indicateur : ``GET /api/v1/athletes/{id}/progress/`` (feature 12).

Un point par séance TERMINÉE de la période ayant un run réussi courant ET une
valeur calculable (moyenne des résultats de portée ``window`` pour l'indicateur,
tri chronologique croissant) — pas de point à 0 ni null. Chaque point porte son
niveau de comparabilité avec la baseline (par défaut la plus ancienne séance
analysée), sa calibration applicable et son drapeau ``artifact`` : le backend
MARQUE, n'exclut pas (l'exclusion de la courbe est une règle d'affichage).
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.exercises.models import Muscle
from apps.exercises.tests.factories import ExerciseFactory, ExerciseMuscleFactory
from apps.sessions.models import Session, SessionAnnotation
from apps.sessions.tests.factories import SessionAnnotationFactory, SessionFactory
from apps.setups.models import SetupChannel
from apps.setups.tests.factories import CalibrationFactory, SensorSetupFactory
from apps.teams.tests.factories import AccessGrantFactory

SCOPE = "analytics:read"


def _progress_url(profile) -> str:
    return f"/api/v1/athletes/{profile.pk}/progress/"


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


class TestProgressAccess:
    def test_anonymous_refused(self, client):
        profile = AthleteProfileFactory()
        response = client.get(_progress_url(profile))
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "authentication_required"

    def test_owner_reads_and_is_not_audited(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(_progress_url(profile), **auth_headers(owner))
        assert response.status_code == 200
        assert not AuditEvent.objects.filter(action="athlete.viewed").exists()

    def test_coach_with_active_grant_reads_and_is_audited(self, client):
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        profile = AthleteProfileFactory()
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE])
        response = client.get(_progress_url(profile), **auth_headers(coach_user))
        assert response.status_code == 200
        event = AuditEvent.objects.get(action="athlete.viewed")
        assert event.actor_id == coach_user.pk
        assert event.athlete_id == profile.pk

    def test_user_without_access_gets_404(self, client):
        profile = AthleteProfileFactory()
        stranger = UserFactory()
        response = client.get(_progress_url(profile), **auth_headers(stranger))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_unknown_id_gets_404(self, client):
        owner = UserFactory()
        response = client.get(
            f"/api/v1/athletes/{UserFactory().pk}/progress/", **auth_headers(owner)
        )
        assert response.status_code == 404


class TestProgressPoints:
    def test_points_chronological_and_mean_value(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        sessions = [_session(profile, days_ago=days) for days in (10, 3, 6)]
        for session, value in zip(sessions, (1.0, 2.0, 3.0), strict=True):
            _result(_run(session), channel_id=1, value=value)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        assert response.status_code == 200
        body = {k: v for k, v in response.json().items() if k != "server_time"}
        # création : 10 j, 3 j, 6 j → tri croissant des dates : 10 j, 6 j, 3 j
        assert [p["value"] for p in body["points"]] == [1.0, 3.0, 2.0]
        dates = [p["date"] for p in body["points"]]
        assert dates == sorted(dates)
        assert body["metric"] == "rms"
        assert body["exercise"] is None
        assert body["period"] == {"start": None, "end": None}

    def test_point_value_is_mean_over_channels(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=2)
        run = _run(session)
        _result(run, channel_id=1, value=10.0)
        _result(run, channel_id=2, value=20.0)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        points = response.json()["points"]
        assert len(points) == 1
        assert points[0]["session_id"] == str(session.pk)
        assert points[0]["value"] == 15.0

    def test_completed_without_succeeded_run_excluded(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        _session(profile, days_ago=3)  # terminée sans aucun run : exclue
        failed_run = _session(profile, days_ago=4)
        AnalysisRun.objects.create(
            session=failed_run,
            status=AnalysisRun.Status.FAILED,
            algorithm_version="0.1.0",
            params={},
            input_summary={},
            triggered_by=AnalysisRun.TriggeredBy.AUTO,
        )
        with_run = _session(profile, days_ago=5)
        _result(_run(with_run), channel_id=1, value=7.0)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        assert [p["session_id"] for p in response.json()["points"]] == [str(with_run.pk)]

    def test_non_finite_and_null_values_excluded(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=2)
        run = _run(session)
        _result(run, channel_id=1, value=None)  # nan/inf stockés null par le pipeline
        _result(run, channel_id=2, value=float("inf"))  # garde-fou isfinite

        response = client.get(_progress_url(profile), **auth_headers(owner))
        assert response.json()["points"] == []  # aucune valeur calculable : pas de point

    def test_pinned_run_preferred_over_newer(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=2)
        pinned = _run(session, is_pinned=True, days_ago=4)  # plus ancien mais épinglé
        _result(pinned, channel_id=1, value=9.0)
        newer = _run(session, days_ago=1)  # plus récent, sans résultat
        assert newer.pk != pinned.pk

        response = client.get(_progress_url(profile), **auth_headers(owner))
        points = response.json()["points"]
        assert len(points) == 1
        assert points[0]["value"] == 9.0

    def test_only_window_scope_and_requested_metric_count(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=2)
        run = _run(session)
        _result(run, channel_id=1, value=1.0, scope=AnalyticsResult.Scope.SESSION)  # autre portée
        _result(run, channel_id=2, metric="mav", value=2.0)  # autre indicateur

        response = client.get(_progress_url(profile), **auth_headers(owner))
        assert response.json()["points"] == []  # pas de rms window : pas de point

        response = client.get(f"{_progress_url(profile)}?metric=mav", **auth_headers(owner))
        body = response.json()
        assert body["metric"] == "mav"
        assert [p["value"] for p in body["points"]] == [2.0]

    def test_period_bounds_filter_sessions(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        old = _session(profile, days_ago=40)
        new = _session(profile, days_ago=5)
        for session in (old, new):
            _result(_run(session), channel_id=1, value=1.0)

        start = (timezone.now() - timedelta(days=30)).date().isoformat()
        response = client.get(f"{_progress_url(profile)}?from={start}", **auth_headers(owner))
        body = response.json()
        assert [p["session_id"] for p in body["points"]] == [str(new.pk)]
        assert body["period"]["start"] == start

        end = (timezone.now() - timedelta(days=30)).date().isoformat()
        response = client.get(f"{_progress_url(profile)}?to={end}", **auth_headers(owner))
        body = response.json()
        assert [p["session_id"] for p in body["points"]] == [str(old.pk)]
        assert body["period"]["end"] == end


class TestProgressExerciseFilter:
    def test_points_restricted_to_exercise(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        quad = _seed_muscle("rectus_femoris")
        ex_biceps = ExerciseFactory(name="Curl bras")
        ex_quad = ExerciseFactory(name="Extension jambe")
        ExerciseMuscleFactory(exercise=ex_biceps, muscle=biceps)
        ExerciseMuscleFactory(exercise=ex_quad, muscle=quad)

        s1 = _session(profile, days_ago=5, exercise=ex_biceps)
        _result(_run(s1), channel_id=1, value=10.0)
        s2 = _session(profile, days_ago=3, exercise=ex_quad)
        _result(_run(s2), channel_id=1, value=20.0)

        response = client.get(
            f"{_progress_url(profile)}?exercise={ex_biceps.pk}", **auth_headers(owner)
        )
        body = response.json()
        assert body["exercise"] == str(ex_biceps.pk)
        assert [p["session_id"] for p in body["points"]] == [str(s1.pk)]
        assert body["points"][0]["exercise_name"] == "Curl bras"

    def test_unknown_exercise_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(
            f"{_progress_url(profile)}?exercise={UserFactory().pk}", **auth_headers(owner)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"

    def test_malformed_exercise_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(f"{_progress_url(profile)}?exercise=bogus", **auth_headers(owner))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"


class TestProgressBaseline:
    def test_default_baseline_is_oldest_session_with_point(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        older = _session(profile, days_ago=10)
        newer = _session(profile, days_ago=3)
        no_value = _session(profile, days_ago=7)  # sans run : pas de point, jamais baseline
        for session in (older, newer):
            _result(_run(session), channel_id=1, value=1.0)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        body = response.json()
        assert body["baseline"] == {
            "session_id": str(older.pk),
            "date": older.created_at.date().isoformat(),
        }
        assert no_value.pk not in {p["session_id"] for p in body["points"]}

    def test_explicit_baseline_pins_levels(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        quad = _seed_muscle("rectus_femoris")
        setup_biceps = SensorSetupFactory(athlete=profile, name="Bras X")
        SetupChannel.objects.create(setup=setup_biceps, channel_id=1, muscle=biceps, side="left")
        setup_quad = SensorSetupFactory(athlete=profile, name="Cuisse Y")
        SetupChannel.objects.create(setup=setup_quad, channel_id=1, muscle=quad, side="left")

        s_biceps = _session(profile, days_ago=10, setup=setup_biceps)
        s_quad = _session(profile, days_ago=3, setup=setup_quad)
        for session in (s_biceps, s_quad):
            _result(_run(session), channel_id=1, value=1.0)

        # défaut : baseline = la plus ancienne (bras) → cuisse « different »
        response = client.get(_progress_url(profile), **auth_headers(owner))
        levels = {p["session_id"]: p["comparability_level"] for p in response.json()["points"]}
        assert levels[str(s_quad.pk)] == "different"

        # baseline épinglée sur la cuisse : le niveau est relatif à elle
        response = client.get(
            f"{_progress_url(profile)}?baseline={s_quad.pk}", **auth_headers(owner)
        )
        body = response.json()
        assert body["baseline"]["session_id"] == str(s_quad.pk)
        levels = {p["session_id"]: p["comparability_level"] for p in body["points"]}
        assert levels[str(s_biceps.pk)] == "different"

    def test_foreign_baseline_404(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        other_profile = AthleteProfileFactory(user=UserFactory())
        foreign = SessionFactory(athlete=other_profile, created_by=other_profile.user)

        response = client.get(
            f"{_progress_url(profile)}?baseline={foreign.pk}", **auth_headers(owner)
        )
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_malformed_baseline_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(f"{_progress_url(profile)}?baseline=bogus", **auth_headers(owner))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"


class TestProgressLevelsAndCaveats:
    def test_identical_levels_no_mixed_caveat(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        setup = SensorSetupFactory(athlete=profile)
        for days in (10, 3):
            session = _session(profile, days_ago=days, setup=setup)
            _result(_run(session), channel_id=1, value=1.0)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        body = response.json()
        assert {p["comparability_level"] for p in body["points"]} == {"identical"}
        assert "mixed_comparability_levels" not in body["caveats"]

    def test_mixed_levels_caveat(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        biceps = _seed_muscle("biceps_brachii")
        quad = _seed_muscle("rectus_femoris")
        setup_a = SensorSetupFactory(athlete=profile, name="Bras A")
        SetupChannel.objects.create(setup=setup_a, channel_id=1, muscle=biceps, side="left")
        setup_b = SensorSetupFactory(athlete=profile, name="Cuisse B")
        SetupChannel.objects.create(setup=setup_b, channel_id=1, muscle=quad, side="left")

        s_a = _session(profile, days_ago=10, setup=setup_a)
        s_b = _session(profile, days_ago=3, setup=setup_b)
        for session in (s_a, s_b):
            _result(_run(session), channel_id=1, value=1.0)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        body = response.json()
        assert "mixed_comparability_levels" in body["caveats"]
        levels = {p["session_id"]: p["comparability_level"] for p in body["points"]}
        # baseline = s_a (la plus ancienne) : elle-même « identical », l'autre « different »
        assert levels[str(s_a.pk)] == "identical"
        assert levels[str(s_b.pk)] == "different"

    def test_baseline_without_setup_unknown_and_caveat(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        setup = SensorSetupFactory(athlete=profile)
        base = _session(profile, days_ago=10)  # sans setup déclaré
        other = _session(profile, days_ago=3, setup=setup)
        for session in (base, other):
            _result(_run(session), channel_id=1, value=1.0)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        body = response.json()
        levels = {p["session_id"]: p["comparability_level"] for p in body["points"]}
        assert set(levels.values()) == {"unknown"}
        assert "baseline_setup_not_declared" in body["caveats"]

    def test_artifact_annotation_flagged(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        clean = _session(profile, days_ago=10)
        artifact = _session(profile, days_ago=3)
        for session in (clean, artifact):
            _result(_run(session), channel_id=1, value=1.0)
        SessionAnnotationFactory(
            session=artifact, author=profile.user, kind=SessionAnnotation.Kind.ARTIFACT
        )

        response = client.get(_progress_url(profile), **auth_headers(owner))
        body = response.json()
        by_id = {p["session_id"]: p for p in body["points"]}
        assert by_id[str(artifact.pk)]["artifact"] is True
        assert by_id[str(clean.pk)]["artifact"] is False
        assert "artifact_sessions_present" in body["caveats"]

    def test_no_caveats_when_clean(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        setup = SensorSetupFactory(athlete=profile)
        session = _session(profile, days_ago=3, setup=setup)
        _result(_run(session), channel_id=1, value=1.0)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        assert response.json()["caveats"] == []


class TestProgressCalibration:
    def test_calibration_applicable_flag(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        calibrated = SensorSetupFactory(athlete=profile, name="Calibré")
        uncalibrated = SensorSetupFactory(athlete=profile, name="Sans calibration")
        CalibrationFactory(setup=calibrated)

        s_cal = _session(profile, days_ago=10, setup=calibrated)
        s_uncal = _session(profile, days_ago=3, setup=uncalibrated)
        for session in (s_cal, s_uncal):
            _result(_run(session), channel_id=1, value=1.0)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        by_id = {p["session_id"]: p for p in response.json()["points"]}
        assert by_id[str(s_cal.pk)]["calibration_applicable"] is True
        assert by_id[str(s_uncal.pk)]["calibration_applicable"] is False

    def test_point_carries_setup_metadata(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        setup = SensorSetupFactory(athlete=profile, name="Placement X", version=3)
        session = _session(profile, days_ago=3, setup=setup)
        _result(_run(session), channel_id=1, value=1.0)

        response = client.get(_progress_url(profile), **auth_headers(owner))
        point = response.json()["points"][0]
        assert point["setup_declared"] is True
        assert point["setup_name"] == "Placement X"
        assert point["setup_version"] == 3


class TestProgressValidation:
    def test_invalid_metric_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(f"{_progress_url(profile)}?metric=bogus", **auth_headers(owner))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"

    def test_start_after_end_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(
            f"{_progress_url(profile)}?from=2026-11-01&to=2026-10-01", **auth_headers(owner)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"

    def test_malformed_bound_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(f"{_progress_url(profile)}?from=bogus", **auth_headers(owner))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_criteria"
