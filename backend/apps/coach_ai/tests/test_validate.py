"""Tests des validateurs par kind — la frontière de sécurité (``validate.py``)."""

import pytest

from apps.coach_ai.validate import ValidationContext, validate_output

CTX = ValidationContext(
    exercise_ids=frozenset({"ex-1", "ex-2", "ex-3"}),
    workout_exercises={"wo-1": {"ex-1", "ex-2"}},
)


def _errors(kind, data, context=CTX):
    return validate_output(kind, data, context)


def _exercise(exercise_id="ex-1", **extra):
    item = {"exercise_id": exercise_id, "sets": 3, "reps": 10, "why": "parce que"}
    item.update(extra)
    return item


def _plan(exercise_id="ex-1"):
    return {
        "coach_contract": 1,
        "name": "Plan",
        "summary": "résumé du plan",
        "routines": [{"name": "A", "why": "pourquoi", "exercises": [_exercise(exercise_id)]}],
    }


# --- contrat --------------------------------------------------------------------------------


class TestContract:
    def test_missing_contract(self):
        errors = _errors("ask", {"answer": "bonjour"})
        assert errors and "coach_contract" in errors[0]

    def test_wrong_contract(self):
        assert _errors("ask", {"coach_contract": 2, "answer": "x"})

    def test_non_dict(self):
        assert _errors("ask", ["pas", "un", "objet"])

    def test_unknown_kind(self):
        assert validate_output("inconnu", {"coach_contract": 1}, CTX)

    def test_refine_uses_plan_validator(self):
        assert _errors("refine", _plan()) == []


# --- ask ------------------------------------------------------------------------------------


class TestAsk:
    def test_valid(self):
        data = {"coach_contract": 1, "answer": "Voici…", "follow_ups": ["a", "b"]}
        assert _errors("ask", data) == []

    def test_missing_answer(self):
        assert _errors("ask", {"coach_contract": 1})

    def test_empty_answer(self):
        assert _errors("ask", {"coach_contract": 1, "answer": "   "})

    def test_answer_not_string(self):
        assert _errors("ask", {"coach_contract": 1, "answer": 42})

    def test_follow_ups_wrong_type(self):
        data = {"coach_contract": 1, "answer": "x", "follow_ups": "non"}
        assert _errors("ask", data)

    def test_follow_ups_too_many(self):
        data = {"coach_contract": 1, "answer": "x", "follow_ups": ["a"] * 5}
        assert _errors("ask", data)


# --- debrief --------------------------------------------------------------------------------


def _debrief(**extra):
    data = {
        "coach_contract": 1,
        "score": 7,
        "summary": "résumé",
        "highlights": ["h"],
        "watch_items": [],
        "next_time": ["n"],
    }
    data.update(extra)
    return data


class TestDebrief:
    def test_valid(self):
        assert _errors("debrief", _debrief()) == []

    def test_score_out_of_range(self):
        assert _errors("debrief", _debrief(score=11))

    def test_missing_summary(self):
        data = _debrief()
        del data["summary"]
        assert _errors("debrief", data)

    def test_missing_next_time(self):
        data = _debrief()
        del data["next_time"]
        assert _errors("debrief", data)

    def test_list_too_long(self):
        assert _errors("debrief", _debrief(highlights=["x"] * 7))


# --- plan -------------------------------------------------------------------------------------


class TestPlan:
    def test_valid(self):
        assert _errors("plan", _plan()) == []

    def test_missing_name(self):
        data = _plan()
        del data["name"]
        assert _errors("plan", data)

    def test_empty_routines(self):
        data = _plan()
        data["routines"] = []
        assert _errors("plan", data)

    def test_missing_why_on_routine(self):
        data = _plan()
        del data["routines"][0]["why"]
        assert _errors("plan", data)

    def test_exercise_outside_slice(self):
        assert _errors("plan", _plan(exercise_id="ex-404"))

    def test_missing_why_in_exercise(self):
        data = _plan()
        del data["routines"][0]["exercises"][0]["why"]
        assert _errors("plan", data)

    def test_reps_and_seconds_both(self):
        data = _plan()
        exercise = data["routines"][0]["exercises"][0]
        exercise["seconds"] = 60
        assert _errors("plan", data)

    def test_seconds_only_ok(self):
        data = _plan()
        exercise = data["routines"][0]["exercises"][0]
        del exercise["reps"]
        exercise["seconds"] = 45
        assert _errors("plan", data) == []

    def test_sets_out_of_range(self):
        data = _plan()
        data["routines"][0]["exercises"][0]["sets"] = 99
        assert _errors("plan", data)

    def test_too_many_routines(self):
        data = _plan()
        data["routines"] = [
            {"name": f"R{i}", "why": "w", "exercises": [_exercise()]} for i in range(7)
        ]
        assert _errors("plan", data)

    def test_too_many_exercises_in_routine(self):
        data = _plan()
        data["routines"][0]["exercises"] = [_exercise()] * 13
        assert _errors("plan", data)

    def test_week_template_unknown_day(self):
        data = _plan()
        data["week_template"] = [{"day": "sundayy", "routine": "A"}]
        assert _errors("plan", data)

    def test_week_template_ok(self):
        data = _plan()
        data["week_template"] = [{"day": "monday", "routine": "A", "focus": "haut du corps"}]
        assert _errors("plan", data) == []

    def test_empty_context_no_slice_ok(self):
        # Sans tranche fournie, un exercice hors catalogue est refusé ; la
        # validation reste fonctionnelle (aucune exception).
        context = ValidationContext()
        assert _errors("plan", _plan(exercise_id="ex-1"), context)


# --- review -------------------------------------------------------------------------------------


def _review(changes=None):
    return {"coach_contract": 1, "summary": "revue", "changes": changes or []}


def _change(**extra):
    change = {
        "type": "remove_exercise",
        "workout_id": "wo-1",
        "exercise_id": "ex-1",
        "why": "parce que",
    }
    change.update(extra)
    return change


class TestReview:
    def test_valid_empty(self):
        assert _errors("review", _review()) == []

    def test_missing_summary(self):
        data = _review()
        del data["summary"]
        assert _errors("review", data)

    def test_unknown_change_type(self):
        assert _errors("review", _review([_change(type="fly_to_moon")]))

    def test_change_unknown_workout(self):
        assert _errors("review", _review([_change(workout_id="wo-9")]))

    def test_change_missing_why(self):
        change = _change()
        del change["why"]
        assert _errors("review", _review([change]))

    def test_change_exercise_not_in_workout(self):
        # ex-3 existe dans la tranche mais pas dans la routine wo-1.
        assert _errors("review", _review([_change(exercise_id="ex-3")]))

    def test_change_exercise_outside_slice(self):
        assert _errors("review", _review([_change(exercise_id="ex-404")]))

    def test_set_reps_out_of_range(self):
        change = _change(type="set_reps", reps=999)
        assert _errors("review", _review([change]))

    def test_set_reps_ok(self):
        change = _change(type="set_reps", reps=8)
        assert _errors("review", _review([change])) == []

    def test_swap_replacement_outside_slice(self):
        change = _change(type="swap_exercise", replacement_exercise_id="ex-404")
        assert _errors("review", _review([change]))

    def test_swap_valid(self):
        change = _change(type="swap_exercise", replacement_exercise_id="ex-2")
        assert _errors("review", _review([change])) == []

    def test_set_notes_missing(self):
        change = _change(type="set_notes")
        assert _errors("review", _review([change]))

    def test_too_many_changes(self):
        changes = [_change()] * 13
        assert _errors("review", _review(changes))

    # --- parité de modification (cœur complet) ------------------------------------------

    def test_set_seconds_ok(self):
        change = _change(type="set_seconds", seconds=30)
        assert _errors("review", _review([change])) == []

    def test_set_seconds_out_of_range(self):
        # Borne basse API : 5 s (mode isométrique).
        assert _errors("review", _review([_change(type="set_seconds", seconds=4)]))
        assert _errors("review", _review([_change(type="set_seconds", seconds=3601)]))

    def test_reorder_valid_permutation(self):
        change = _change(type="reorder_exercises", orders=["ex-2", "ex-1"])
        assert _errors("review", _review([change])) == []

    def test_reorder_incomplete_permutation(self):
        # ex-2 manque : la liste doit couvrir TOUS les exercices de la routine.
        change = _change(type="reorder_exercises", orders=["ex-1"])
        assert _errors("review", _review([change]))

    def test_reorder_duplicate(self):
        change = _change(type="reorder_exercises", orders=["ex-1", "ex-1"])
        assert _errors("review", _review([change]))

    def test_reorder_exercise_outside_workout(self):
        # ex-3 est dans la tranche mais pas dans la routine wo-1.
        change = _change(type="reorder_exercises", orders=["ex-1", "ex-3"])
        assert _errors("review", _review([change]))

    def test_reorder_missing_orders(self):
        change = _change(type="reorder_exercises")
        assert _errors("review", _review([change]))

    def test_rename_workout_ok(self):
        change = _change(type="rename_workout", name="Haut du corps revisité")
        assert _errors("review", _review([change])) == []

    def test_rename_workout_missing_name(self):
        assert _errors("review", _review([_change(type="rename_workout")]))

    def test_rename_workout_name_too_long(self):
        change = _change(type="rename_workout", name="x" * 81)
        assert _errors("review", _review([change]))

    def test_delete_workout_ok(self):
        assert _errors("review", _review([_change(type="delete_workout")])) == []

    def test_delete_conflicts_with_other_change_on_same_workout(self):
        changes = [_change(type="delete_workout"), _change(type="set_reps", reps=8)]
        assert _errors("review", _review(changes))

    def test_delete_duplicated_on_same_workout(self):
        changes = [_change(type="delete_workout"), _change(type="delete_workout")]
        assert _errors("review", _review(changes))


# --- select (stage 1 de plan/review) ------------------------------------------------------


CATALOG_CTX = ValidationContext(catalog_count=100)


class TestSelection:
    def test_valid(self):
        errors = _errors("select", {"coach_contract": 1, "selected": [0, 1, 2, 3, 4]}, CATALOG_CTX)
        assert errors == []

    def test_duplicates_tolerated(self):
        # La déduplication est tolérée : 5 occurrences d'un index valide = 1 seul.
        errors = _errors("select", {"coach_contract": 1, "selected": [7, 7, 7, 7, 7]}, CATALOG_CTX)
        assert any("insuffisante" in error for error in errors)

    def test_missing_selected(self):
        assert _errors("select", {"coach_contract": 1}, CATALOG_CTX)

    def test_not_a_list(self):
        errors = _errors("select", {"coach_contract": 1, "selected": "0,1,2"}, CATALOG_CTX)
        assert errors and "liste" in errors[0]

    def test_non_integer_rejected(self):
        errors = _errors(
            "select", {"coach_contract": 1, "selected": [0, 1, 2, 3, "4"]}, CATALOG_CTX
        )
        assert any("entier" in error for error in errors)

    def test_index_out_of_range(self):
        errors = _errors(
            "select", {"coach_contract": 1, "selected": [0, 1, 2, 3, 100]}, CATALOG_CTX
        )
        assert any("hors catalogue" in error for error in errors)

    def test_negative_index_rejected(self):
        errors = _errors("select", {"coach_contract": 1, "selected": [-1, 1, 2, 3, 4]}, CATALOG_CTX)
        assert any("hors catalogue" in error for error in errors)

    def test_below_minimum(self):
        errors = _errors("select", {"coach_contract": 1, "selected": [0, 1, 2, 3]}, CATALOG_CTX)
        assert any("insuffisante" in error for error in errors)

    def test_above_maximum(self):
        errors = _errors(
            "select",
            {"coach_contract": 1, "selected": list(range(301))},
            ValidationContext(catalog_count=1000),
        )
        assert any("dépasse" in error for error in errors)

    def test_max_boundary_ok(self):
        errors = _errors(
            "select",
            {"coach_contract": 1, "selected": list(range(300))},
            ValidationContext(catalog_count=1000),
        )
        assert errors == []

    def test_empty_catalog_context_rejects_anything(self):
        # catalog_count = 0 (contexte absent) : aucun index n'est valide.
        errors = _errors("select", {"coach_contract": 1, "selected": [0, 1, 2, 3, 4]})
        assert errors


@pytest.mark.parametrize("kind", ["ask", "debrief", "plan", "review", "select"])
def test_contract_checked_before_kind(kind):
    # Un kind connu mais sans contrat échoue sur le contrat, pas sur le kind.
    assert _errors(kind, {})
