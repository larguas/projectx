"""Tests de la synthèse du tableau de bord : ``GET /api/v1/athletes/{id}/summary/`` (F13).

La visibilité suit ``core.access.can_see_athlete`` (404 sinon — l'existence n'est
pas révélée) ; une lecture par un non-propriétaire émet un événement d'audit
(``athlete.viewed``). Les agrégations reproduisent à l'identique la sémantique
frontend (``aggregate.ts``) : compteurs des fenêtres glissantes 7/30/90 jours,
durée cumulée (début ET fin présents, durée ≥ 0), séances à examiner (échouées
ou avec avertissements) et tendance par séance terminée de la fenêtre — un point
par séance ayant un run réussi ET une valeur calculable, sans point à 0 ni null.
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.sessions.models import Session
from apps.sessions.tests.factories import SessionFactory
from apps.teams.tests.factories import AccessGrantFactory

SCOPE = "sessions:read"


def _summary_url(profile) -> str:
    return f"/api/v1/athletes/{profile.pk}/summary/"


def _backdate(obj, when):
    """Recale ``created_at`` (``auto_now_add`` — mise à jour par queryset)."""
    type(obj).objects.filter(pk=obj.pk).update(created_at=when)
    obj.refresh_from_db()


def _session(profile, *, days_ago, status=Session.Status.COMPLETED, setup_declared=True, **kwargs):
    """Séance du profil avec ``created_at`` à ``days_ago`` jours de maintenant."""
    session = SessionFactory(
        athlete=profile, status=status, setup_declared=setup_declared, **kwargs
    )
    _backdate(session, timezone.now() - timedelta(days=days_ago))
    return session


def _run(session, *, is_pinned=False, caveats=None, days_ago=0):
    """Run réussi de la séance (``created_at`` à ``days_ago`` jours)."""
    run = AnalysisRun.objects.create(
        session=session,
        status=AnalysisRun.Status.SUCCEEDED,
        algorithm_version="0.1.0",
        params={},
        input_summary={"caveats": list(caveats or [])},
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


class TestSummaryAccess:
    def test_anonymous_refused(self, client):
        profile = AthleteProfileFactory()
        response = client.get(_summary_url(profile))
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "authentication_required"

    def test_owner_reads_summary(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(_summary_url(profile), **auth_headers(owner))
        assert response.status_code == 200
        body = response.json()
        assert body["athlete"] == {"id": str(profile.pk), "sport": "Tennis"}
        # lecture du propriétaire : pas d'événement d'audit
        assert not AuditEvent.objects.filter(action="athlete.viewed").exists()

    def test_coach_with_active_grant_reads_and_is_audited(self, client):
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        profile = AthleteProfileFactory()
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE])
        response = client.get(_summary_url(profile), **auth_headers(coach_user))
        assert response.status_code == 200
        event = AuditEvent.objects.get(action="athlete.viewed")
        assert event.actor_id == coach_user.pk
        assert event.athlete_id == profile.pk

    def test_user_without_access_gets_404(self, client):
        profile = AthleteProfileFactory()
        stranger = UserFactory()
        response = client.get(_summary_url(profile), **auth_headers(stranger))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_unknown_id_gets_404(self, client):
        owner = UserFactory()
        response = client.get(
            f"/api/v1/athletes/{UserFactory().pk}/summary/", **auth_headers(owner)
        )
        assert response.status_code == 404


class TestSummaryEmptyProfile:
    def test_no_sessions_returns_nulls_zeros_and_empty_lists(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(_summary_url(profile), **auth_headers(owner))
        assert response.status_code == 200
        # Feature 07 : ``server_time`` est ajouté à toute réponse JSON dict.
        body = {k: v for k, v in response.json().items() if k != "server_time"}
        assert body == {
            "athlete": {"id": str(profile.pk), "sport": "Tennis"},
            "sessions": {
                "count_7d": 0,
                "count_30d": 0,
                "count_90d": 0,
                "total_duration_s": None,
                "last_session": None,
                "attention_count": 0,
                "completed_count": 0,
                "attention": [],
            },
            # défauts : month (30 j) / rms
            "trend": {"period_days": 30, "metric": "rms", "points": [], "caveats": []},
        }


class TestSummaryStats:
    def test_window_counters_all_statuses(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        _session(profile, days_ago=3)  # dans les 3 fenêtres
        _session(profile, days_ago=8, status=Session.Status.FAILED)  # 30 + 90
        _session(profile, days_ago=40)  # 90 seulement
        _session(profile, days_ago=120, status=Session.Status.CREATED)  # aucune

        response = client.get(_summary_url(profile), **auth_headers(owner))
        sessions = response.json()["sessions"]
        assert (sessions["count_7d"], sessions["count_30d"], sessions["count_90d"]) == (1, 2, 3)

    def test_total_duration_cumulative_ignores_dateless(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        now = timezone.now()
        _session(profile, days_ago=3, started_at=now - timedelta(hours=1), ended_at=now)  # 3600 s
        _session(
            profile,
            days_ago=5,
            started_at=now - timedelta(hours=2),
            ended_at=now - timedelta(hours=1),
        )  # 3600 s
        _session(profile, days_ago=1)  # sans dates : ignorée

        response = client.get(_summary_url(profile), **auth_headers(owner))
        assert response.json()["sessions"]["total_duration_s"] == 7200.0

    def test_last_session_is_most_recent_list_row(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        older = _session(profile, days_ago=5, status=Session.Status.FAILED)
        newer = _session(profile, days_ago=1)

        response = client.get(_summary_url(profile), **auth_headers(owner))
        last = response.json()["sessions"]["last_session"]
        assert last["id"] == str(newer.pk)
        # ligne de liste : mêmes clés que ``GET /api/v1/sessions/`` (ex. warnings)
        assert "warnings" in last and "status" in last
        assert older.pk != newer.pk

    def test_attention_failed_and_warnings_descending(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        failed = _session(profile, days_ago=8, status=Session.Status.FAILED)
        warned = _session(profile, days_ago=2, setup_declared=False)  # avertissement
        ok = _session(profile, days_ago=1)  # terminée sans avertissement : non retenue

        response = client.get(_summary_url(profile), **auth_headers(owner))
        sessions = response.json()["sessions"]
        assert [row["id"] for row in sessions["attention"]] == [str(warned.pk), str(failed.pk)]
        assert sessions["attention_count"] == 2
        by_id = {row["id"]: row for row in sessions["attention"]}
        assert by_id[str(warned.pk)]["warnings"] == ["setup_not_declared"]
        assert by_id[str(failed.pk)]["warnings"] == []
        assert str(ok.pk) not in by_id

    def test_completed_count_only(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        for _ in range(3):
            _session(profile, days_ago=1)
        _session(profile, days_ago=2, status=Session.Status.FAILED)
        _session(profile, days_ago=3, status=Session.Status.CREATED)

        response = client.get(_summary_url(profile), **auth_headers(owner))
        sessions = response.json()["sessions"]
        assert sessions["completed_count"] == 3
        assert sessions["count_7d"] == 5  # tous statuts confondus


class TestSummaryTrend:
    def test_window_on_created_at(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        old = _session(profile, days_ago=40)
        new = _session(profile, days_ago=5)
        for session in (old, new):
            run = _run(session)
            _result(run, channel_id=1, value=5.0)

        # défaut month (30 j) : la séance de 40 j est hors fenêtre
        response = client.get(_summary_url(profile), **auth_headers(owner))
        trend = response.json()["trend"]
        assert trend["period_days"] == 30
        assert [p["session_id"] for p in trend["points"]] == [str(new.pk)]

        # quarter (90 j) : les deux, triées croissantes
        response = client.get(f"{_summary_url(profile)}?period=quarter", **auth_headers(owner))
        trend = response.json()["trend"]
        assert trend["period_days"] == 90
        assert [p["session_id"] for p in trend["points"]] == [str(old.pk), str(new.pk)]

    def test_point_value_is_mean_over_channels(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=2)
        run = _run(session)
        _result(run, channel_id=1, value=10.0)
        _result(run, channel_id=2, value=20.0)

        response = client.get(_summary_url(profile), **auth_headers(owner))
        points = response.json()["trend"]["points"]
        assert len(points) == 1
        assert points[0]["session_id"] == str(session.pk)
        assert points[0]["value"] == 15.0

    def test_non_finite_and_null_values_ignored(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=2)
        run = _run(session)
        _result(run, channel_id=1, value=None)  # nan/inf stockés null par le pipeline
        _result(run, channel_id=2, value=float("inf"))  # garde-fou isfinite
        _result(run, channel_id=3, value=4.0)

        response = client.get(_summary_url(profile), **auth_headers(owner))
        points = response.json()["trend"]["points"]
        assert len(points) == 1
        assert points[0]["value"] == 4.0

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

        response = client.get(_summary_url(profile), **auth_headers(owner))
        trend = response.json()["trend"]
        assert [p["session_id"] for p in trend["points"]] == [str(with_run.pk)]
        # les séances restent comptées dans les fenêtres (tendance ≠ compteurs)
        assert response.json()["sessions"]["count_7d"] == 3

    def test_failed_session_excluded_from_trend(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        failed = _session(profile, days_ago=2, status=Session.Status.FAILED)
        _result(_run(failed), channel_id=1, value=9.0)

        response = client.get(_summary_url(profile), **auth_headers(owner))
        trend = response.json()["trend"]
        assert trend["points"] == []
        # mais elle reste une séance à examiner
        assert response.json()["sessions"]["attention_count"] == 1

    def test_points_sorted_chronologically(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        sessions = [_session(profile, days_ago=days) for days in (10, 3, 6)]
        for session, value in zip(sessions, (1.0, 2.0, 3.0), strict=True):
            _result(_run(session), channel_id=1, value=value)

        response = client.get(_summary_url(profile), **auth_headers(owner))
        points = response.json()["trend"]["points"]
        # création : 10 j, 3 j, 6 j → tri croissant des dates : 10 j, 6 j, 3 j
        assert [p["value"] for p in points] == [1.0, 3.0, 2.0]
        dates = [p["date"] for p in points]
        assert dates == sorted(dates)

    def test_caveats_union_deduped(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        recent = _session(profile, days_ago=2)
        older = _session(profile, days_ago=5)
        _result(_run(recent, caveats=["low_snr", "short_window"]), channel_id=1, value=1.0)
        _result(_run(older, caveats=["short_window", "drift"]), channel_id=1, value=2.0)

        response = client.get(_summary_url(profile), **auth_headers(owner))
        # union dédoublonnée, ordre d'apparition (séances les plus récentes d'abord)
        assert response.json()["trend"]["caveats"] == ["low_snr", "short_window", "drift"]

    def test_pinned_run_preferred_over_newer(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=2)
        pinned = _run(session, is_pinned=True, days_ago=4)  # plus ancien mais épinglé
        _result(pinned, channel_id=1, value=9.0)
        newer = _run(session, days_ago=1)  # plus récent, sans résultat
        assert newer.pk != pinned.pk

        response = client.get(_summary_url(profile), **auth_headers(owner))
        points = response.json()["trend"]["points"]
        assert len(points) == 1
        assert points[0]["value"] == 9.0

    def test_only_window_scope_and_requested_metric_count(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _session(profile, days_ago=2)
        run = _run(session)
        _result(run, channel_id=1, value=1.0, scope=AnalyticsResult.Scope.SESSION)  # autre portée
        _result(run, channel_id=2, metric="mav", value=2.0)  # autre indicateur
        _result(run, channel_id=None, value=3.0)  # sans canal : ignoré

        response = client.get(_summary_url(profile), **auth_headers(owner))
        assert response.json()["trend"]["points"] == []  # pas de rms window avec canal

        response = client.get(f"{_summary_url(profile)}?metric=mav", **auth_headers(owner))
        trend = response.json()["trend"]
        assert trend["metric"] == "mav"
        assert [p["value"] for p in trend["points"]] == [2.0]


class TestSummaryValidation:
    def test_invalid_period_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(f"{_summary_url(profile)}?period=xyz", **auth_headers(owner))
        assert response.status_code == 400
        body = response.json()["error"]
        assert body["code"] == "validation_error"

    def test_unknown_metric_400(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        response = client.get(f"{_summary_url(profile)}?metric=bogus", **auth_headers(owner))
        assert response.status_code == 400
        body = response.json()["error"]
        assert body["code"] == "validation_error"
