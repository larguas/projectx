"""Tests de niveau service — apply/undo/péremètre (au-delà du fixture)."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.coach_ai.errors import CoachAiError
from apps.coach_ai.models import AiProposal
from apps.coach_ai.services import (
    apply_proposal,
    dismiss_proposal,
    get_proposal,
    undo_proposal,
)
from apps.coach_ai.tests.factories import AiProposalFactory
from apps.exercises.tests.factories import ExerciseFactory
from apps.workouts.tests.factories import WorkoutExerciseFactory, WorkoutFactory


class TestReviewApplyUndo:
    def test_swap_then_undo_restores(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        original = ExerciseFactory()
        replacement = ExerciseFactory()
        workout = WorkoutFactory(owner=user)
        WorkoutExerciseFactory(
            workout=workout, exercise=original, order=1, target_sets=3, target_reps=10
        )
        proposal = AiProposalFactory(
            user=user,
            athlete=_athlete_of(user),
            kind=AiProposal.Kind.REVIEW,
            payload={
                "coach_contract": 1,
                "summary": "revue",
                "changes": [
                    {
                        "type": "swap_exercise",
                        "workout_id": str(workout.pk),
                        "exercise_id": str(original.pk),
                        "replacement_exercise_id": str(replacement.pk),
                        "why": "variété",
                    }
                ],
            },
        )

        applied = apply_proposal(user, proposal.pk)
        assert applied.status == "accepted"
        row = workout.exercises.first()
        assert row.exercise_id == replacement.pk

        undone = undo_proposal(user, proposal.pk)
        assert undone.status == "pending"
        # L'annulation recrée les lignes depuis l'instantané (nouveaux PK).
        restored = workout.exercises.get()
        assert restored.exercise_id == original.pk
        assert restored.target_sets == 3
        assert restored.target_reps == 10

    def test_second_undo_refused(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        proposal = AiProposalFactory(
            user=user,
            athlete=_athlete_of(user),
            kind=AiProposal.Kind.REVIEW,
            payload={"coach_contract": 1, "summary": "s", "changes": []},
        )
        apply_proposal(user, proposal.pk)
        undo_proposal(user, proposal.pk)
        with pytest.raises(CoachAiError) as excinfo:
            undo_proposal(user, proposal.pk)
        assert excinfo.value.code == "not_undoable"


class TestOwnerOnly:
    def test_coach_cannot_apply_for_athlete(self):
        from apps.accounts.tests.factories import UserFactory
        from apps.athletes.tests.factories import AthleteProfileFactory

        coach = UserFactory()
        athlete = AthleteProfileFactory()
        proposal = AiProposalFactory(
            user=coach,
            athlete=athlete,
            kind=AiProposal.Kind.PLAN,
            payload={"coach_contract": 1, "name": "n", "summary": "s", "routines": []},
        )
        with pytest.raises(CoachAiError) as excinfo:
            apply_proposal(coach, proposal.pk)
        assert excinfo.value.code == "owner_only"


class TestStaleness:
    def test_review_fingerprint_workout_modified(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        workout = WorkoutFactory(owner=user)
        proposal = AiProposalFactory(
            user=user,
            athlete=_athlete_of(user),
            kind=AiProposal.Kind.REVIEW,
            payload={
                "coach_contract": 1,
                "summary": "s",
                "changes": [
                    {
                        "type": "set_notes",
                        "workout_id": str(workout.pk),
                        "notes": "x",
                        "why": "ok",
                    }
                ],
            },
        )
        # La routine visée est modifiée après création → périmée.
        workout.notes = "modifiée entre-temps"
        workout.save()
        refreshed = get_proposal(user, proposal.pk)
        assert refreshed.status == "stale"

    def test_plan_stale_when_exercise_archived(self):
        from apps.accounts.tests.factories import UserFactory
        from apps.exercises.models import Exercise

        user = UserFactory()
        exercise = ExerciseFactory()
        proposal = AiProposalFactory(
            user=user,
            athlete=_athlete_of(user),
            kind=AiProposal.Kind.PLAN,
            payload={
                "coach_contract": 1,
                "name": "n",
                "summary": "s",
                "routines": [
                    {
                        "name": "A",
                        "why": "w",
                        "exercises": [
                            {
                                "exercise_id": str(exercise.pk),
                                "sets": 3,
                                "reps": 10,
                                "why": "w",
                            }
                        ],
                    }
                ],
            },
        )
        Exercise.objects.filter(pk=exercise.pk).update(is_archived=True)
        refreshed = get_proposal(user, proposal.pk)
        assert refreshed.status == "stale"

    def test_expiry_marks_stale(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        proposal = AiProposalFactory(
            user=user,
            athlete=_athlete_of(user),
            expires_at=timezone.now() - timedelta(minutes=1),
        )
        refreshed = get_proposal(user, proposal.pk)
        assert refreshed.status == "stale"


class TestDismiss:
    def test_dismiss_pending(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        proposal = AiProposalFactory(
            user=user,
            athlete=_athlete_of(user),
            kind=AiProposal.Kind.PLAN,
            payload={"coach_contract": 1, "name": "n", "summary": "s", "routines": []},
        )
        dismissed = dismiss_proposal(user, proposal.pk)
        assert dismissed.status == "dismissed"
        with pytest.raises(CoachAiError) as excinfo:
            dismiss_proposal(user, proposal.pk)
        assert excinfo.value.code == "not_pending"

    def test_profile_owner_can_dismiss_coach_proposal(self):
        from apps.accounts.tests.factories import UserFactory
        from apps.athletes.tests.factories import AthleteProfileFactory

        coach = UserFactory()
        athlete = AthleteProfileFactory()  # athlete.user == owner
        proposal = AiProposalFactory(
            user=coach,
            athlete=athlete,
            kind=AiProposal.Kind.PLAN,
            payload={"coach_contract": 1, "name": "n", "summary": "s", "routines": []},
        )
        dismissed = dismiss_proposal(athlete.user, proposal.pk)
        assert dismissed.status == "dismissed"


def _athlete_of(user):
    """Profil sportif rattaché à ``user`` (créé à la demande)."""
    from apps.athletes.tests.factories import AthleteProfileFactory

    return AthleteProfileFactory(user=user)
