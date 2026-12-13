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


class TestReviewModifyApplyUndo:
    """Parité de modification : ``set_seconds``, ``reorder_exercises``,
    ``rename_workout``, ``delete_workout`` — application puis annulation."""

    @staticmethod
    def _proposal(user, changes):
        return AiProposalFactory(
            user=user,
            athlete=_athlete_of(user),
            kind=AiProposal.Kind.REVIEW,
            payload={"coach_contract": 1, "summary": "revue", "changes": changes},
        )

    def test_set_seconds_applied_and_undone(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        exercise = ExerciseFactory()
        workout = WorkoutFactory(owner=user)
        WorkoutExerciseFactory(
            workout=workout, exercise=exercise, order=1, target_sets=3, target_reps=10
        )
        proposal = self._proposal(
            user,
            [
                {
                    "type": "set_seconds",
                    "workout_id": str(workout.pk),
                    "exercise_id": str(exercise.pk),
                    "seconds": 45,
                    "why": "mode isométrique demandé",
                }
            ],
        )

        apply_proposal(user, proposal.pk)
        row = workout.exercises.get()
        assert row.target_seconds == 45
        assert row.target_reps == 10  # inchangé

        undo_proposal(user, proposal.pk)
        # L'annulation recrée les lignes depuis l'instantané (nouveaux PK).
        restored = workout.exercises.get()
        assert restored.target_seconds is None
        assert restored.target_reps == 10

    def test_reorder_applied_and_undone(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        first, second, third = ExerciseFactory.create_batch(3)
        workout = WorkoutFactory(owner=user)
        for order, exercise in enumerate((first, second, third), start=1):
            WorkoutExerciseFactory(
                workout=workout, exercise=exercise, order=order, target_sets=3, target_reps=10
            )
        proposal = self._proposal(
            user,
            [
                {
                    "type": "reorder_exercises",
                    "workout_id": str(workout.pk),
                    "orders": [str(third.pk), str(first.pk), str(second.pk)],
                    "why": "ordre demandé",
                }
            ],
        )

        apply_proposal(user, proposal.pk)
        orders = list(workout.exercises.order_by("order").values_list("exercise_id", flat=True))
        assert orders == [third.pk, first.pk, second.pk]

        undo_proposal(user, proposal.pk)
        orders = list(workout.exercises.order_by("order").values_list("exercise_id", flat=True))
        assert orders == [first.pk, second.pk, third.pk]

    def test_reorder_after_add_puts_added_exercise_last(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        first, second, added = ExerciseFactory.create_batch(3)
        workout = WorkoutFactory(owner=user)
        WorkoutExerciseFactory(
            workout=workout, exercise=first, order=1, target_sets=3, target_reps=10
        )
        WorkoutExerciseFactory(
            workout=workout, exercise=second, order=2, target_sets=3, target_reps=10
        )
        proposal = self._proposal(
            user,
            [
                {
                    "type": "add_exercise",
                    "workout_id": str(workout.pk),
                    "exercise_id": str(added.pk),
                    "sets": 3,
                    "reps": 10,
                    "why": "ajout demandé",
                },
                {
                    "type": "reorder_exercises",
                    "workout_id": str(workout.pk),
                    # Permutation des exercices ACTUELS de la routine : l'ajout
                    # (créé juste avant) se retrouve en fin de liste.
                    "orders": [str(second.pk), str(first.pk)],
                    "why": "ordre demandé",
                },
            ],
        )

        apply_proposal(user, proposal.pk)
        orders = list(workout.exercises.order_by("order").values_list("exercise_id", flat=True))
        assert orders == [second.pk, first.pk, added.pk]

    def test_rename_applied_and_undone(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        workout = WorkoutFactory(owner=user, name="Ancien nom")
        proposal = self._proposal(
            user,
            [
                {
                    "type": "rename_workout",
                    "workout_id": str(workout.pk),
                    "name": "Nouveau nom",
                    "why": "renommé sur demande",
                }
            ],
        )

        apply_proposal(user, proposal.pk)
        workout.refresh_from_db()
        assert workout.name == "Nouveau nom"

        undo_proposal(user, proposal.pk)
        workout.refresh_from_db()
        assert workout.name == "Ancien nom"

    def test_delete_applied_and_undone_recreates_workout(self):
        from apps.accounts.tests.factories import UserFactory

        user = UserFactory()
        exercise = ExerciseFactory()
        workout = WorkoutFactory(owner=user, name="Plan à supprimer", notes="note d'origine")
        WorkoutExerciseFactory(
            workout=workout, exercise=exercise, order=1, target_sets=4, target_reps=8
        )
        proposal = self._proposal(
            user,
            [
                {
                    "type": "delete_workout",
                    "workout_id": str(workout.pk),
                    "why": "suppression explicitement demandée",
                }
            ],
        )

        apply_proposal(user, proposal.pk)
        from apps.workouts.models import Workout

        assert not Workout.objects.filter(pk=workout.pk).exists()

        undo_proposal(user, proposal.pk)
        restored = Workout.objects.get(pk=workout.pk)  # même identifiant
        assert restored.name == "Plan à supprimer"
        assert restored.notes == "note d'origine"
        assert restored.owner_id == user.pk
        row = restored.exercises.get()
        assert row.exercise_id == exercise.pk
        assert row.target_sets == 4
        assert row.order == 1

    def test_delete_blocked_when_sessions_reference_workout(self):
        from apps.accounts.tests.factories import UserFactory
        from apps.sessions.tests.factories import SessionFactory

        user = UserFactory()
        workout = WorkoutFactory(owner=user)
        SessionFactory(workout=workout)
        proposal = self._proposal(
            user,
            [
                {
                    "type": "delete_workout",
                    "workout_id": str(workout.pk),
                    "why": "suppression demandée",
                }
            ],
        )

        with pytest.raises(CoachAiError) as excinfo:
            apply_proposal(user, proposal.pk)
        # Session.workout est en PROTECT : refus propre (même règle que l'API).
        assert excinfo.value.code == "stale"
        from apps.workouts.models import Workout

        assert Workout.objects.filter(pk=workout.pk).exists()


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
