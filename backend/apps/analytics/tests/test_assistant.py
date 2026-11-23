"""Assistant structuré : ``GET /api/v1/assistant/`` + ``POST .../query/`` (F12).

Derrière ``AI_ASSISTANT_ENABLED`` (désactivé → 404 sur les deux routes). La
réponse ne contient JAMAIS de texte libre : refus médical prioritaire,
classification d'intention par mots-clés FR/EN, réponses construites depuis les
services existants (progression, balance, bloc muscles du tableau de bord,
insights des séances) avec caveats stables fusionnés.
"""

from datetime import timedelta

from django.test import override_settings
from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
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
STATUS_URL = "/api/v1/assistant/"
QUERY_URL = "/api/v1/assistant/query/"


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


def _mvc_calibration(setup, *, side, muscle=None, next_channel_id=100):
    """Calibration MVC d'un côté du ``setup`` (canal dédié à la calibration)."""
    if muscle is None:
        muscle = _seed_muscle("biceps_brachii")
    channel = SetupChannel.objects.create(
        setup=setup, channel_id=next_channel_id, muscle=muscle, side=side
    )
    return CalibrationFactory(setup=setup, setup_channel=channel)


def _analyzed_session(profile, *, days_ago, setup=None, device=None, channels=None):
    """Séance terminée + run réussi (+ canaux ``(id, muscle, side)`` si donnés)."""
    session = _session(profile, days_ago=days_ago, setup=setup)
    run = _run(session)
    for channel_id, muscle, side in channels or []:
        _channel(session, channel_id, muscle=muscle, side=side, device=device)
    return session, run


def _query(client, user, *, athlete_id, question, **extra):
    payload = {"athlete_id": str(athlete_id), "question": question, **extra}
    response = post_json(client, QUERY_URL, payload, **auth_headers(user))
    assert response.status_code == 200, response.data
    # Feature 07 : ``server_time`` est injecté dans toute réponse JSON dict.
    body = response.json()
    body.pop("server_time", None)
    return body


class TestAssistantFlagOff:
    @override_settings(AI_ASSISTANT_ENABLED=False)
    def test_status_404(self, client):
        user = UserFactory()
        response = client.get(STATUS_URL, **auth_headers(user))
        assert response.status_code == 404

    @override_settings(AI_ASSISTANT_ENABLED=False)
    def test_query_404(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        response = post_json(
            client,
            QUERY_URL,
            {"athlete_id": str(profile.pk), "question": "résume ma séance"},
            **auth_headers(user),
        )
        assert response.status_code == 404


class TestAssistantStatus:
    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_anonymous_refused(self, client):
        response = client.get(STATUS_URL)
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "authentication_required"

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_enabled_and_suggested_questions(self, client):
        user = UserFactory()
        response = client.get(STATUS_URL, **auth_headers(user))
        assert response.status_code == 200
        body = {k: v for k, v in response.json().items() if k != "server_time"}
        assert body == {
            "enabled": True,
            "suggested_questions": [
                "muscle_load",
                "activity_evolution",
                "fatigue_trend",
                "left_right_balance",
            ],
        }


class TestAssistantValidation:
    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_missing_athlete_id_400(self, client):
        user = UserFactory()
        response = post_json(
            client, QUERY_URL, {"question": "résume ma séance"}, **auth_headers(user)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_question_too_long_400(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        response = post_json(
            client,
            QUERY_URL,
            {"athlete_id": str(profile.pk), "question": "a" * 501},
            **auth_headers(user),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_session_and_period_mutually_exclusive_400(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        session, _run = _analyzed_session(profile, days_ago=1)
        response = post_json(
            client,
            QUERY_URL,
            {
                "athlete_id": str(profile.pk),
                "question": "quel muscle est le plus sollicité ?",
                "session_id": str(session.pk),
                "period": {"from": "2026-10-01"},
            },
            **auth_headers(user),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_context"

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_unknown_athlete_404(self, client):
        user = UserFactory()
        response = post_json(
            client,
            QUERY_URL,
            {"athlete_id": str(UserFactory().pk), "question": "résume ma séance"},
            **auth_headers(user),
        )
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_athlete_without_access_404(self, client):
        profile = AthleteProfileFactory()
        stranger = UserFactory()
        response = post_json(
            client,
            QUERY_URL,
            {"athlete_id": str(profile.pk), "question": "résume ma séance"},
            **auth_headers(stranger),
        )
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"


class TestAssistantMedicalRefusal:
    """Refus médical testé AVANT la classification d'intention."""

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_medical_question_with_precise_intent_keeps_intent(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)

        body = _query(
            client,
            user,
            athlete_id=profile.pk,
            question="ma fatigue est-elle un signe de maladie ?",
        )
        assert body["intent"] == "fatigue_trend"
        assert body["refusal"] == {"code": "medical"}
        assert body["answer"] is None
        assert body["caveats"] == []

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_medical_question_without_intent_becomes_general(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)

        body = _query(
            client,
            user,
            athlete_id=profile.pk,
            question="est-ce normal d'avoir une douleur au genou ?",
        )
        assert body["intent"] == "general"
        assert body["refusal"] == {"code": "medical"}
        assert body["answer"] is None


class TestAssistantUnsupported:
    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_out_of_domain_question(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)

        body = _query(client, user, athlete_id=profile.pk, question="quelle est la météo demain ?")
        assert body["intent"] == "unsupported"
        assert body["refusal"] is None
        assert body["answer"] is None


class TestAssistantPeriodAnswers:
    """Réponses en contexte période (défaut : 30 derniers jours)."""

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_activity_evolution_summarized(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        s1, run1 = _analyzed_session(profile, days_ago=5)
        _result(run1, channel_id=1, value=10.0)
        s2, run2 = _analyzed_session(profile, days_ago=2)
        _result(run2, channel_id=1, value=15.0)

        body = _query(
            client, user, athlete_id=profile.pk, question="quelle évolution de mon activité ?"
        )
        assert body["intent"] == "activity_evolution"
        assert body["answer"] == {
            "metric": "rms",
            "points_count": 2,
            "first_value": 10.0,
            "last_value": 15.0,
            "delta_pct": 50.0,
        }
        assert body["sources"] == ["progress"]
        # séances sans setup → réserve de la progression fusionnée
        assert "baseline_setup_not_declared" in body["caveats"]

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_left_right_balance_same_shape_as_endpoint(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        # calibrations MVC des deux côtés → conditions de mesure réunies
        _mvc_calibration(setup, side="left", muscle=biceps, next_channel_id=100)
        _mvc_calibration(setup, side="right", muscle=biceps, next_channel_id=101)
        session, run = _analyzed_session(profile, days_ago=2, setup=setup)
        _channel(session, 1, muscle=biceps, side="left")
        _channel(session, 2, muscle=biceps, side="right")
        _result(run, channel_id=1, value=10.0)
        _result(run, channel_id=2, value=20.0)

        body = _query(
            client, user, athlete_id=profile.pk, question="quel est mon équilibre gauche droite ?"
        )
        assert body["intent"] == "left_right_balance"
        answer = body["answer"]
        assert answer["comparable"] is True
        assert answer["session_count"] == 1
        row = answer["muscles"][0]
        assert row["code"] == "biceps_brachii"
        assert row["asymmetry_pct"] == 50.0
        assert body["caveats"] == []
        assert body["sources"] == ["balance"]
        # même payload que l'endpoint balance (aucun recalcul)
        endpoint = client.get(
            f"/api/v1/athletes/{profile.pk}/balance/", **auth_headers(user)
        ).json()
        endpoint.pop("server_time", None)
        assert answer == endpoint

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_muscle_load_from_dashboard_logic(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        biceps = _seed_muscle("biceps_brachii")
        quad = _seed_muscle("rectus_femoris")
        session, run = _analyzed_session(profile, days_ago=2)
        _channel(session, 1, muscle=biceps, side="left")
        _channel(session, 2, muscle=quad, side="right")
        _result(run, channel_id=1, value=10.0)
        _result(run, channel_id=2, value=40.0)

        body = _query(
            client, user, athlete_id=profile.pk, question="quel muscle est le plus sollicité ?"
        )
        assert body["intent"] == "muscle_load"
        assert body["answer"] == {
            "metric": "rms",
            "muscles": [
                {"muscle_code": "rectus_femoris", "value": 40.0},
                {"muscle_code": "biceps_brachii", "value": 10.0},
            ],
        }
        assert body["sources"] == ["muscles"]

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_fatigue_trend_insufficient_below_two_sessions(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        session, run = _analyzed_session(profile, days_ago=2)
        _result(run, channel_id=1, value=10.0)  # point de progression
        _result(
            run,
            channel_id=1,
            metric="median_freq",
            value=100.0,
            result={"series": [100.0] * 8 + [120.0] * 8},
        )

        body = _query(client, user, athlete_id=profile.pk, question="comment évolue ma fatigue ?")
        assert body["intent"] == "fatigue_trend"
        assert body["answer"] == {"drift_pct": None, "direction": None, "windows_used": None}
        assert body["caveats"] == ["insufficient_windows"]

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_fatigue_trend_aggregated_over_period(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        s1, run1 = _analyzed_session(profile, days_ago=5)
        _result(run1, channel_id=1, value=10.0)
        _result(
            run1,
            channel_id=1,
            metric="median_freq",
            value=110.0,
            result={"series": [100.0] * 8 + [120.0] * 8},  # dérive +20 %
        )
        s2, run2 = _analyzed_session(profile, days_ago=2)
        _result(run2, channel_id=1, value=15.0)
        _result(
            run2,
            channel_id=1,
            metric="median_freq",
            value=95.0,
            result={"series": [100.0] * 8 + [90.0] * 8},  # dérive −10 %
        )

        body = _query(client, user, athlete_id=profile.pk, question="comment évolue ma fatigue ?")
        assert body["answer"] == {
            "drift_pct": 5.0,  # moyenne des dérives par séance
            "direction": "increase",
            "windows_used": 32,
        }
        assert body["caveats"] == []
        assert body["sources"] == ["fatigue"]

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_explicit_period_restricts_sessions(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        old, run_old = _analyzed_session(profile, days_ago=60)  # hors fenêtre explicite
        _result(run_old, channel_id=1, value=99.0)
        recent, run_recent = _analyzed_session(profile, days_ago=2)
        _result(run_recent, channel_id=1, value=10.0)

        start = (timezone.now() - timedelta(days=30)).date().isoformat()
        body = _query(
            client,
            user,
            athlete_id=profile.pk,
            question="quelle évolution de mon activité ?",
            period={"from": start},
        )
        assert body["answer"]["points_count"] == 1
        assert body["answer"]["first_value"] == 10.0


class TestAssistantSessionContext:
    """Réponse en contexte séance : payloads de l'insight correspondant."""

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_muscle_load_answer_matches_insights_endpoint(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        biceps = _seed_muscle("biceps_brachii")
        setup = _detailed_setup(profile, name="Bras", pairs=[(biceps, "left"), (biceps, "right")])
        session, run = _analyzed_session(profile, days_ago=1, setup=setup)
        _channel(session, 1, muscle=biceps, side="left")
        _result(run, channel_id=1, value=10.0)

        body = _query(
            client,
            user,
            athlete_id=profile.pk,
            question="quel muscle est le plus sollicité ?",
            session_id=str(session.pk),
        )
        assert body["intent"] == "muscle_load"
        # même payload que l'insight ``muscle`` de la séance (pas de recalcul)
        insights = client.get(
            f"/api/v1/sessions/{session.pk}/insights/", **auth_headers(user)
        ).json()
        muscle_insight = next(i for i in insights["insights"] if i["type"] == "muscle")
        assert body["answer"] == muscle_insight["data"]
        assert body["caveats"] == muscle_insight["caveats"]
        assert body["sources"] == ["session", "insights"]

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_general_in_session_context_returns_all_insights(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        session, _run = _analyzed_session(profile, days_ago=1)

        body = _query(
            client,
            user,
            athlete_id=profile.pk,
            question="résume ma séance",
            session_id=str(session.pk),
        )
        assert body["intent"] == "general"
        assert body["answer"]["session_id"] == str(session.pk)
        assert [i["type"] for i in body["answer"]["insights"]] == [
            "muscle",
            "movement",
            "fatigue",
            "balance",
            "progress",
        ]

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_session_of_another_athlete_404(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        other_profile = AthleteProfileFactory()
        other_session, _run = _analyzed_session(other_profile, days_ago=1)

        response = post_json(
            client,
            QUERY_URL,
            {
                "athlete_id": str(profile.pk),
                "question": "résume ma séance",
                "session_id": str(other_session.pk),
            },
            **auth_headers(user),
        )
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_not_completed_session_409(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        session = _session(profile, days_ago=1, status=Session.Status.RECORDING)

        response = post_json(
            client,
            QUERY_URL,
            {
                "athlete_id": str(profile.pk),
                "question": "résume ma séance",
                "session_id": str(session.pk),
            },
            **auth_headers(user),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "session_not_completed"


class TestAssistantGeneralNoContext:
    """Intention ``general`` sans contexte : dernière séance analysée."""

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_last_analyzed_session_insights(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)
        older, _run1 = _analyzed_session(profile, days_ago=5)
        latest, _run2 = _analyzed_session(profile, days_ago=1)

        body = _query(client, user, athlete_id=profile.pk, question="résume ma dernière séance")
        assert body["intent"] == "general"
        assert body["answer"]["session_id"] == str(latest.pk)
        assert len(body["answer"]["insights"]) == 5
        assert body["sources"] == ["insights"]

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_no_analyzed_session_null_answer(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)  # aucune séance analysée

        body = _query(client, user, athlete_id=profile.pk, question="résume ma dernière séance")
        assert body["answer"] is None
        assert body["caveats"] == ["no_analyzed_session"]
        assert body["sources"] == []


class TestAssistantAudit:
    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_owner_query_not_audited(self, client):
        user = UserFactory()
        profile = AthleteProfileFactory(user=user)

        _query(client, user, athlete_id=profile.pk, question="quelle évolution de mon activité ?")
        assert not AuditEvent.objects.filter(action="assistant.query").exists()

    @override_settings(AI_ASSISTANT_ENABLED=True)
    def test_coach_query_audited(self, client):
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        profile = AthleteProfileFactory()
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE])

        _query(
            client, coach_user, athlete_id=profile.pk, question="quelle évolution de mon activité ?"
        )
        event = AuditEvent.objects.get(action="assistant.query")
        assert event.actor_id == coach_user.pk
        assert event.athlete_id == profile.pk
