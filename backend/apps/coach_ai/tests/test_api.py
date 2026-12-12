"""Tests REST de la feature 16 — ``/api/v1/coach-ai/`` (mode fixture).

Celery est exécuté en mode ``eager`` (réglages de test) : une mise en file
exécute le travail de façon synchrone — les tests voient directement le
résultat final via ``GET jobs/{id}/``.
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.helpers import auth_headers, post_json
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.coach_ai.context import DISCLOSURE_VERSION
from apps.coach_ai.models import AiJob, AiProposal
from apps.coach_ai.services import record_consent
from apps.coach_ai.tests.factories import AiConversationFactory, AiJobFactory
from apps.sessions.tests.factories import SessionFactory

PREFIX = "/api/v1/coach-ai"


def _consent(user):
    record_consent(user, DISCLOSURE_VERSION)


def _enqueue(client, user, url, payload):
    return post_json(client, f"{PREFIX}/{url}/", payload, **auth_headers(user))


class TestGating:
    def test_anonymous_refused(self, client):
        assert client.get(f"{PREFIX}/status/").status_code == 401

    def test_disabled_feature_404(self, client, settings):
        settings.AI_COACH_ENABLED = False
        response = client.get(f"{PREFIX}/status/", **auth_headers(AthleteProfileFactory().user))
        assert response.status_code == 404

    def test_disabled_enqueue_404(self, client, settings):
        settings.AI_COACH_ENABLED = False
        profile = AthleteProfileFactory()
        response = _enqueue(client, profile.user, "ask", {"athlete": str(profile.pk), "text": "x"})
        assert response.status_code == 404


class TestStatusDisclosureConsent:
    def test_status_shape(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        response = client.get(f"{PREFIX}/status/", **auth_headers(profile.user))
        assert response.status_code == 200
        data = response.json()
        assert data["configured"] is True
        assert data["fixture"] is True
        assert data["consent_required"] is False
        assert data["job"] is None
        assert data["pending_proposal"] is None
        assert data["cap"]["limit"] == 30
        assert set(data["kinds"]) == {"ask", "debrief", "plan", "review"}

    def test_status_consent_required(self, client):
        profile = AthleteProfileFactory()
        response = client.get(f"{PREFIX}/status/", **auth_headers(profile.user))
        assert response.status_code == 200
        assert response.json()["consent_required"] is True

    def test_disclosure_lists_categories(self, client):
        profile = AthleteProfileFactory()
        response = client.get(f"{PREFIX}/disclosure/", **auth_headers(profile.user))
        assert response.status_code == 200
        data = response.json()
        assert data["version"] == DISCLOSURE_VERSION
        ids = {category["id"] for category in data["categories"]}
        assert {"profile", "training", "exercises", "bodyweight"} <= ids

    def test_consent_accept_current_version(self, client):
        profile = AthleteProfileFactory()
        response = post_json(
            client,
            f"{PREFIX}/consent/",
            {"version": DISCLOSURE_VERSION},
            **auth_headers(profile.user),
        )
        assert response.status_code == 201

    def test_consent_unknown_version_400(self, client):
        profile = AthleteProfileFactory()
        response = post_json(
            client, f"{PREFIX}/consent/", {"version": "coach-ai-v0"}, **auth_headers(profile.user)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "consent_version"


class TestEnqueueGuards:
    def test_consent_required_403(self, client):
        profile = AthleteProfileFactory()
        response = _enqueue(client, profile.user, "ask", {"athlete": str(profile.pk), "text": "x"})
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "consent_required"

    def test_unknown_athlete_404(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        import uuid

        response = _enqueue(
            client, profile.user, "ask", {"athlete": str(uuid.uuid4()), "text": "x"}
        )
        assert response.status_code == 404

    def test_busy_409(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        AiJobFactory(user=profile.user, athlete=profile)  # travail déjà en file
        response = _enqueue(client, profile.user, "ask", {"athlete": str(profile.pk), "text": "x"})
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "busy"

    def test_cap_reached_429(self, client, settings):
        settings.AI_COACH_DAILY_CAP_PER_USER = 1
        profile = AthleteProfileFactory()
        _consent(profile.user)
        AiJobFactory(user=profile.user, athlete=profile, state=AiJob.State.SUCCEEDED)
        response = _enqueue(client, profile.user, "ask", {"athlete": str(profile.pk), "text": "x"})
        assert response.status_code == 429
        assert response.json()["error"]["code"] == "cap_reached"

    def test_message_too_long_400(self, client, settings):
        settings.AI_COACH_MAX_MESSAGE_CHARS = 10
        profile = AthleteProfileFactory()
        _consent(profile.user)
        response = _enqueue(
            client, profile.user, "ask", {"athlete": str(profile.pk), "text": "x" * 50}
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "message_too_long"


class TestAskFlow:
    def test_question_succeeds_with_answer(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        response = _enqueue(
            client,
            profile.user,
            "ask",
            {"athlete": str(profile.pk), "text": "Quel est mon volume ?"},
        )
        assert response.status_code == 202
        job_id = response.json()["job"]["id"]
        conversation_id = response.json()["conversation_id"]

        job = client.get(f"{PREFIX}/jobs/{job_id}/", **auth_headers(profile.user)).json()
        assert job["state"] == "succeeded"
        assert job["result"]["answer"]
        assert job["error"] is None

        detail = client.get(
            f"{PREFIX}/conversations/{conversation_id}/", **auth_headers(profile.user)
        ).json()
        assert len(detail["messages"]) == 2
        assert detail["messages"][0]["role"] == "user"
        assert detail["messages"][1]["role"] == "assistant"
        assert detail["messages"][1]["meta"]["model"] == "fixture"

    def test_medical_refusal_before_llm(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        response = _enqueue(
            client,
            profile.user,
            "ask",
            {"athlete": str(profile.pk), "text": "J'ai une douleur au genou"},
        )
        assert response.status_code == 202
        job = client.get(
            f"{PREFIX}/jobs/{response.json()['job']['id']}/", **auth_headers(profile.user)
        ).json()
        assert job["state"] == "succeeded"
        assert job["result"]["refusal"]["code"] == "medical"

    def test_job_of_another_user_404(self, client):
        profile = AthleteProfileFactory()
        stranger = AthleteProfileFactory()
        _consent(profile.user)
        response = _enqueue(client, profile.user, "ask", {"athlete": str(profile.pk), "text": "x"})
        job_id = response.json()["job"]["id"]
        assert (
            client.get(f"{PREFIX}/jobs/{job_id}/", **auth_headers(stranger.user)).status_code == 404
        )

    def test_follow_up_conversation(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        first = _enqueue(
            client, profile.user, "ask", {"athlete": str(profile.pk), "text": "Première question"}
        )
        conversation_id = first.json()["conversation_id"]
        second = _enqueue(
            client,
            profile.user,
            "ask",
            {"athlete": str(profile.pk), "text": "Suite", "conversation_id": conversation_id},
        )
        assert second.status_code == 202
        assert second.json()["conversation_id"] == conversation_id
        detail = client.get(
            f"{PREFIX}/conversations/{conversation_id}/", **auth_headers(profile.user)
        ).json()
        assert len(detail["messages"]) == 4


class TestConversations:
    def test_list_and_create(self, client):
        profile = AthleteProfileFactory()
        AiConversationFactory(user=profile.user, athlete=profile, title="Existant")
        response = client.get(f"{PREFIX}/conversations/", **auth_headers(profile.user))
        assert response.status_code == 200
        assert len(response.json()) == 1

        created = post_json(
            client,
            f"{PREFIX}/conversations/",
            {"athlete": str(profile.pk)},
            **auth_headers(profile.user),
        )
        assert created.status_code == 201
        assert (
            client.get(f"{PREFIX}/conversations/", **auth_headers(profile.user)).json().__len__()
            == 2
        )

    def test_create_for_inaccessible_athlete_404(self, client):
        stranger = AthleteProfileFactory()
        other = AthleteProfileFactory()
        response = post_json(
            client,
            f"{PREFIX}/conversations/",
            {"athlete": str(other.pk)},
            **auth_headers(stranger.user),
        )
        assert response.status_code == 404

    def test_delete_audits_and_removes(self, client):
        profile = AthleteProfileFactory()
        conversation = AiConversationFactory(user=profile.user, athlete=profile)
        response = client.delete(
            f"{PREFIX}/conversations/{conversation.pk}/", **auth_headers(profile.user)
        )
        assert response.status_code == 204
        assert (
            client.get(
                f"{PREFIX}/conversations/{conversation.pk}/", **auth_headers(profile.user)
            ).status_code
            == 404
        )

    def test_filter_by_athlete(self, client):
        profile = AthleteProfileFactory()
        other = AthleteProfileFactory()
        AiConversationFactory(user=profile.user, athlete=profile)
        AiConversationFactory(user=profile.user, athlete=other)
        response = client.get(
            f"{PREFIX}/conversations/?athlete={profile.pk}", **auth_headers(profile.user)
        )
        assert len(response.json()) == 1


class TestDebriefFlow:
    def test_no_session_404(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        response = _enqueue(client, profile.user, "debrief", {"athlete": str(profile.pk)})
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "no_session"

    def test_debrief_latest_completed_session(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        SessionFactory(
            athlete=profile,
            status="completed",
            started_at=timezone.now() - timedelta(hours=2),
        )
        response = _enqueue(client, profile.user, "debrief", {"athlete": str(profile.pk)})
        assert response.status_code == 202
        job = client.get(
            f"{PREFIX}/jobs/{response.json()['job']['id']}/", **auth_headers(profile.user)
        ).json()
        assert job["state"] == "succeeded"
        assert 0 <= job["result"]["score"] <= 10

    def test_debrief_unknown_session_404(self, client):
        import uuid

        profile = AthleteProfileFactory()
        _consent(profile.user)
        response = _enqueue(
            client,
            profile.user,
            "debrief",
            {"athlete": str(profile.pk), "session_id": str(uuid.uuid4())},
        )
        assert response.status_code == 404


class TestPlanFlow:
    def test_intake_then_apply_then_undo(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        from apps.workouts.models import Workout, WorkoutExercise

        response = _enqueue(
            client,
            profile.user,
            "plan",
            {
                "athlete": str(profile.pk),
                "intake": {
                    "goal": "Renforcer le haut du corps",
                    "experience": "beginner",
                    "days_per_week": 3,
                    "session_minutes": 45,
                },
            },
        )
        assert response.status_code == 202
        job = client.get(
            f"{PREFIX}/jobs/{response.json()['job']['id']}/", **auth_headers(profile.user)
        ).json()
        assert job["state"] == "succeeded"
        proposal_id = job["result"]["proposal_id"]

        proposal = client.get(
            f"{PREFIX}/proposals/{proposal_id}/", **auth_headers(profile.user)
        ).json()
        assert proposal["status"] == "pending"
        assert proposal["payload"]["routines"]

        applied = client.post(
            f"{PREFIX}/proposals/{proposal_id}/apply/", **auth_headers(profile.user)
        )
        assert applied.status_code == 200
        assert applied.json()["status"] == "accepted"
        workouts = Workout.objects.filter(athlete=profile)
        assert workouts.count() == 1
        assert WorkoutExercise.objects.filter(workout=workouts.first()).count() == 2

        undone = client.post(
            f"{PREFIX}/proposals/{proposal_id}/undo/", **auth_headers(profile.user)
        )
        assert undone.status_code == 200
        assert not Workout.objects.filter(athlete=profile).exists()

        second = client.post(
            f"{PREFIX}/proposals/{proposal_id}/undo/", **auth_headers(profile.user)
        )
        assert second.status_code == 409
        assert second.json()["error"]["code"] == "not_undoable"

    def test_dismiss_then_apply_409(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        response = _enqueue(
            client,
            profile.user,
            "plan",
            {
                "athlete": str(profile.pk),
                "intake": {
                    "goal": "Endurance",
                    "experience": "intermediate",
                    "days_per_week": 2,
                    "session_minutes": 60,
                },
            },
        )
        proposal_id = client.get(
            f"{PREFIX}/jobs/{response.json()['job']['id']}/", **auth_headers(profile.user)
        ).json()["result"]["proposal_id"]
        dismissed = client.post(
            f"{PREFIX}/proposals/{proposal_id}/dismiss/", **auth_headers(profile.user)
        )
        assert dismissed.status_code == 200
        assert dismissed.json()["status"] == "dismissed"
        applied = client.post(
            f"{PREFIX}/proposals/{proposal_id}/apply/", **auth_headers(profile.user)
        )
        assert applied.status_code == 409
        assert applied.json()["error"]["code"] == "not_pending"

    def test_refine_supersedes_pending_proposal(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        first = _enqueue(
            client,
            profile.user,
            "plan",
            {
                "athlete": str(profile.pk),
                "intake": {
                    "goal": "Force",
                    "experience": "advanced",
                    "days_per_week": 4,
                    "session_minutes": 60,
                },
            },
        )
        first_id = client.get(
            f"{PREFIX}/jobs/{first.json()['job']['id']}/", **auth_headers(profile.user)
        ).json()["result"]["proposal_id"]
        second = _enqueue(
            client,
            profile.user,
            "plan",
            {
                "athlete": str(profile.pk),
                "refine": {"proposal_id": first_id, "text": "Moins de volume, plus d'intensité"},
            },
        )
        assert second.status_code == 202
        second_id = client.get(
            f"{PREFIX}/jobs/{second.json()['job']['id']}/", **auth_headers(profile.user)
        ).json()["result"]["proposal_id"]
        assert AiProposal.objects.filter(pk=first_id, status="dismissed").exists()
        assert AiProposal.objects.filter(pk=second_id, status="pending").exists()

    def test_refine_unknown_proposal_404(self, client):
        import uuid

        profile = AthleteProfileFactory()
        _consent(profile.user)
        response = _enqueue(
            client,
            profile.user,
            "plan",
            {
                "athlete": str(profile.pk),
                "refine": {"proposal_id": str(uuid.uuid4()), "text": "x"},
            },
        )
        assert response.status_code == 404


class TestReviewFlow:
    def test_no_workouts_409(self, client):
        profile = AthleteProfileFactory()
        _consent(profile.user)
        response = _enqueue(client, profile.user, "review", {"athlete": str(profile.pk)})
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "no_workouts"

    def test_review_with_workout_succeeds(self, client):
        from apps.workouts.tests.factories import WorkoutFactory

        profile = AthleteProfileFactory()
        _consent(profile.user)
        WorkoutFactory(owner=profile.user, athlete=profile)
        response = _enqueue(client, profile.user, "review", {"athlete": str(profile.pk)})
        assert response.status_code == 202
        job = client.get(
            f"{PREFIX}/jobs/{response.json()['job']['id']}/", **auth_headers(profile.user)
        ).json()
        assert job["state"] == "succeeded"
        proposal = client.get(
            f"{PREFIX}/proposals/{job['result']['proposal_id']}/", **auth_headers(profile.user)
        ).json()
        assert proposal["kind"] == "review"
        assert proposal["payload"]["changes"] == []


class TestProposalStaleness:
    def test_expired_proposal_stale(self, client):
        from django.utils import timezone

        from apps.coach_ai.tests.factories import AiProposalFactory

        profile = AthleteProfileFactory()
        _consent(profile.user)
        proposal = AiProposalFactory(
            user=profile.user,
            athlete=profile,
            expires_at=timezone.now() - timedelta(days=1),
        )
        response = client.get(f"{PREFIX}/proposals/{proposal.pk}/", **auth_headers(profile.user))
        assert response.json()["status"] == "stale"
        applied = client.post(
            f"{PREFIX}/proposals/{proposal.pk}/apply/", **auth_headers(profile.user)
        )
        assert applied.status_code == 409
        assert applied.json()["error"]["code"] == "stale"
