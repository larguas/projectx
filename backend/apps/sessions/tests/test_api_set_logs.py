"""Tests de la séance guidée : plan résolu, journal de séries, récapitulatif.

- ``GET /api/v1/sessions/{id}/workout-plan/`` : lignes du plan avec cibles
  PAR série (pyramide replie — convention openGym ``pyramidWeightAt`` :
  cellule 0/vide = repli sur la valeur uniforme), repos par défaut 90 s résolu ;
- ``POST/GET/DELETE /api/v1/sessions/{id}/set-logs/`` : validation d'une série
  pendant ``recording`` uniquement, snapshot des cibles figé à la validation,
  unicité par position, plan rattaché obligatoire ;
- ``GET /api/v1/sessions/{id}/workout-summary/`` : « déclaré vs fait » —
  conformité par métrique (``above`` / ``met`` / ``below``) + totaux, et
  segments mesurés (analyse du temps : travail / repos par série ou tour).

Séances SANS capteur : ces tests utilisent des séances sans appareil (le
démarrage sensorless est couvert par ``test_api_transitions``).
"""

import json
from decimal import Decimal

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.coaches.tests.factories import CoachProfileFactory
from apps.exercises.tests.factories import ExerciseFactory
from apps.sessions.tests.factories import make_session
from apps.teams.tests.factories import AccessGrantFactory
from apps.workouts.tests.factories import WorkoutExerciseFactory, WorkoutFactory


def _coach_with_grant(athlete, scopes):
    coach_user = UserFactory()
    coach = CoachProfileFactory(user=coach_user)
    AccessGrantFactory(athlete=athlete, grantee_coach=coach, scopes=scopes)
    return coach_user


def _json(response):
    """Corps JSON sans ``server_time`` (injecté dans toute réponse dict — feature 07)."""
    return {k: v for k, v in response.json().items() if k != "server_time"}


def _guided_session(profile, *, workout=None, status="recording", **line_kwargs):
    """Séance guidée (sans capteur) rattachée à un plan avec une ligne."""
    workout = workout or WorkoutFactory(owner=profile.user)
    WorkoutExerciseFactory(workout=workout, order=1, **line_kwargs)
    return make_session(athlete=profile, workout=workout, status=status)


class TestWorkoutPlan:
    def test_plan_resolves_uniform_targets_and_default_rest(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(
            profile, target_sets=3, target_reps=10, target_weight=60, rest_seconds=None
        )
        response = client.get(f"/api/v1/sessions/{session.pk}/workout-plan/", **auth_headers(owner))
        assert response.status_code == 200
        body = response.json()
        assert body["workout"]["id"] == str(session.workout_id)
        row = body["rows"][0]
        assert row["order"] == 1
        assert row["exercise"]["name"]
        assert row["target_sets"] == 3
        assert row["circuit"] is None
        assert len(row["sets"]) == 3
        for set_entry in row["sets"]:
            assert set_entry["target_reps"] == 10
            assert float(set_entry["target_weight"]) == 60.0
            # repos NULL de plan → défaut plateforme 90 s résolu par le backend
            assert set_entry["rest_seconds"] == 90
            assert set_entry["log"] is None

    def test_plan_folds_pyramid_with_uniform_fallback(self, client):
        """Pyramide openGym : cellule 0/vide = repli, « max » = pas de nombre."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(
            profile,
            target_sets=3,
            target_reps=None,
            pyramid=[5, 10, "max"],
            pyramid_weight=[0, 80, 0],
            pyramid_rest=[0],
            target_weight=60,
            rest_seconds=120,
        )
        response = client.get(f"/api/v1/sessions/{session.pk}/workout-plan/", **auth_headers(owner))
        assert response.status_code == 200
        sets = response.json()["rows"][0]["sets"]
        assert [s["target_reps"] for s in sets] == [5, 10, None]
        assert [s["target_reps_max"] for s in sets] == [False, False, True]
        # poids : cellule 0 → repli sur target_weight ; cellule 80 → 80
        assert [float(s["target_weight"]) for s in sets] == [60.0, 80.0, 60.0]
        # repos : pyramid_rest [0] → repli sur rest_seconds de la ligne
        assert [s["rest_seconds"] for s in sets] == [120, 120, 120]

    def test_plan_without_workout_is_free_tracking(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile, status="recording")
        response = client.get(f"/api/v1/sessions/{session.pk}/workout-plan/", **auth_headers(owner))
        assert response.status_code == 200
        assert _json(response) == {"workout": None, "rows": []}

    def test_plan_includes_validated_logs(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10)
        client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {
                "line_order": 1,
                "set_number": 1,
                "actual_reps": 12,
                "actual_weight": "60",
                "duration_seconds": 75,
            },
            **auth_headers(owner),
        )
        response = client.get(f"/api/v1/sessions/{session.pk}/workout-plan/", **auth_headers(owner))
        sets = response.json()["rows"][0]["sets"]
        assert sets[0]["log"]["actual_reps"] == 12
        # Chrono série/tour du lecteur guidé : exposé dans le plan résolu.
        assert sets[0]["log"]["duration_seconds"] == 75
        assert sets[1]["log"] is None

    def test_plan_inaccessible_404(self, client):
        owner = UserFactory()
        foreign = make_session()  # d'un autre sportif : invisible
        response = client.get(f"/api/v1/sessions/{foreign.pk}/workout-plan/", **auth_headers(owner))
        assert response.status_code == 404


class TestSetLogCreate:
    def test_log_set_freezes_target_snapshot(self, client):
        """La validation fige les cibles résolues (pyramide + repos défaut)."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(
            profile,
            target_sets=3,
            target_reps=None,
            pyramid=[5, 10, "max"],
            target_weight=60,
            rest_seconds=None,
        )
        response = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 2, "actual_reps": 9, "actual_weight": "82.5"},
            **auth_headers(owner),
        )
        assert response.status_code == 201
        body = response.json()
        assert body["line_order"] == 1
        assert body["set_number"] == 2
        assert body["actual_reps"] == 9
        assert str(Decimal(body["actual_weight"])) == "82.50"
        # snapshot : cible de la série 2 (pyramide) + repos défaut résolu
        assert body["target_reps"] == 10
        assert str(Decimal(body["target_weight"])) == "60.00"
        assert body["rest_seconds"] == 90
        assert body["target_reps_max"] is False
        assert body["exercise"]["id"]  # référence compacte présente

    def test_log_set_seconds_mode(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_seconds=30, target_reps=None)
        response = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_seconds": 45},
            **auth_headers(owner),
        )
        assert response.status_code == 201
        assert response.json()["actual_seconds"] == 45
        assert response.json()["actual_reps"] is None

    def test_log_set_stores_duration_seconds(self, client):
        """Chrono série/tour (hors repos) : journalisé tel quel, optionnel."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10)
        timed = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 10, "duration_seconds": 93},
            **auth_headers(owner),
        )
        assert timed.status_code == 201
        assert timed.json()["duration_seconds"] == 93
        # Absent de l'entrée → NULL (non mesuré : rechargement, correction).
        untimed = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 2, "actual_reps": 8},
            **auth_headers(owner),
        )
        assert untimed.status_code == 201
        assert untimed.json()["duration_seconds"] is None
        # Hors plage → 400 (miroir du plafond `actual_seconds`).
        invalid = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 8, "duration_seconds": 86401},
            **auth_headers(owner),
        )
        assert invalid.status_code == 400

    def test_log_set_stores_rest_taken_seconds(self, client):
        """Repos réellement pris AVANT la série : journalisé tel quel, optionnel.

        Donnée d'analyse (demande utilisateur) : le lecteur guidé mesure le
        repos écoulé entre la validation précédente et le démarrage de la
        série (pauses du minuteur exclues) et l'attache à la série validée.
        """
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10)
        rested = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 10, "rest_taken_seconds": 75},
            **auth_headers(owner),
        )
        assert rested.status_code == 201
        assert rested.json()["rest_taken_seconds"] == 75
        # Exposée dans le plan résolu (journal rattaché à la série).
        plan = client.get(f"/api/v1/sessions/{session.pk}/workout-plan/", **auth_headers(owner))
        assert plan.json()["rows"][0]["sets"][0]["log"]["rest_taken_seconds"] == 75
        # Absent de l'entrée → NULL (pas de repos prescrit, rechargement).
        untimed = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 2, "actual_reps": 8},
            **auth_headers(owner),
        )
        assert untimed.status_code == 201
        assert untimed.json()["rest_taken_seconds"] is None
        # Hors plage → 400 (miroir du plafond `duration_seconds`).
        invalid = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 8, "rest_taken_seconds": 86401},
            **auth_headers(owner),
        )
        assert invalid.status_code == 400

    def test_log_set_accepts_zero_for_abandoned_sets(self, client):
        """Fin anticipée : séries restantes journalisées à 0 (abandonnées).

        L'athlète arrête l'exercice / le circuit en avance : les séries non
        réalisées sont validées à 0 (modifiables avant validation). Le mode
        secondes accepte 0 aussi ; une valeur négative reste refusée.
        """
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=4, target_reps=10)
        base = f"/api/v1/sessions/{session.pk}/set-logs/"
        for set_number in (3, 4):
            response = client.post(
                base,
                {"line_order": 1, "set_number": set_number, "actual_reps": 0},
                **auth_headers(owner),
            )
            assert response.status_code == 201
            assert response.json()["actual_reps"] == 0
        negative = client.post(
            base,
            {"line_order": 1, "set_number": 2, "actual_reps": -1},
            **auth_headers(owner),
        )
        assert negative.status_code == 400

    def test_log_set_requires_exactly_reps_or_seconds(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_reps=10)
        base = f"/api/v1/sessions/{session.pk}/set-logs/"
        both = client.post(
            base,
            {"line_order": 1, "set_number": 1, "actual_reps": 5, "actual_seconds": 10},
            **auth_headers(owner),
        )
        assert both.status_code == 400
        neither = client.post(
            base, {"line_order": 1, "set_number": 1, "actual_weight": "10"}, **auth_headers(owner)
        )
        assert neither.status_code == 400

    def test_log_set_blocked_outside_recording(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        created = _guided_session(profile, status="created", target_sets=1, target_reps=10)
        response = client.post(
            f"/api/v1/sessions/{created.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 5},
            **auth_headers(owner),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "setlog_blocked"

        completed = _guided_session(profile, status="completed", target_sets=1, target_reps=10)
        response = client.post(
            f"/api/v1/sessions/{completed.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 5},
            **auth_headers(owner),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "setlog_blocked"

    def test_log_set_requires_linked_workout(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile, status="recording")  # sans plan
        response = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 5},
            **auth_headers(owner),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "plan_required"

    def test_log_set_index_invalid(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10)
        base = f"/api/v1/sessions/{session.pk}/set-logs/"
        unknown_line = client.post(
            base,
            {"line_order": 99, "set_number": 1, "actual_reps": 5},
            **auth_headers(owner),
        )
        assert unknown_line.status_code == 409
        assert unknown_line.json()["error"]["code"] == "set_index_invalid"
        beyond = client.post(
            base,
            {"line_order": 1, "set_number": 3, "actual_reps": 5},
            **auth_headers(owner),
        )
        assert beyond.status_code == 409
        assert beyond.json()["error"]["code"] == "set_index_invalid"

    def test_log_set_duplicate_refused(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_reps=10)
        base = f"/api/v1/sessions/{session.pk}/set-logs/"
        payload = {"line_order": 1, "set_number": 1, "actual_reps": 5}
        assert client.post(base, payload, **auth_headers(owner)).status_code == 201
        again = client.post(base, payload, **auth_headers(owner))
        assert again.status_code == 409
        assert again.json()["error"]["code"] == "duplicate_set_log"

    def test_log_set_read_only_grant_refused(self, client):
        profile = AthleteProfileFactory()
        session = _guided_session(profile, target_sets=1, target_reps=10)
        coach_user = _coach_with_grant(profile, ["sessions:read"])
        response = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 5},
            **auth_headers(coach_user),
        )
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "forbidden"

    def test_log_set_unknown_session_404(self, client):
        owner = UserFactory()
        foreign = make_session()
        response = client.post(
            f"/api/v1/sessions/{foreign.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 5},
            **auth_headers(owner),
        )
        assert response.status_code == 404


class TestSetLogListDelete:
    def test_list_ordered_by_position(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10)
        base = f"/api/v1/sessions/{session.pk}/set-logs/"
        client.post(
            base,
            {"line_order": 1, "set_number": 2, "actual_reps": 8},
            **auth_headers(owner),
        )
        client.post(
            base,
            {"line_order": 1, "set_number": 1, "actual_reps": 10},
            **auth_headers(owner),
        )
        response = client.get(base, **auth_headers(owner))
        assert response.status_code == 200
        # liste paginée (convention plateforme) — tri par position du modèle
        body = response.json()
        assert body["count"] == 2
        assert [entry["set_number"] for entry in body["results"]] == [1, 2]

    def test_list_inaccessible_404(self, client):
        owner = UserFactory()
        foreign = make_session()
        response = client.get(f"/api/v1/sessions/{foreign.pk}/set-logs/", **auth_headers(owner))
        assert response.status_code == 404

    def test_delete_success(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_reps=10)
        created = client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 5},
            **auth_headers(owner),
        ).json()
        response = client.delete(
            f"/api/v1/sessions/{session.pk}/set-logs/{created['id']}/", **auth_headers(owner)
        )
        assert response.status_code == 204
        remaining = client.get(
            f"/api/v1/sessions/{session.pk}/set-logs/", **auth_headers(owner)
        ).json()
        assert remaining["results"] == []

    def test_delete_unknown_log_404(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_reps=10)
        response = client.delete(
            f"/api/v1/sessions/{session.pk}/set-logs/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/",
            **auth_headers(owner),
        )
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_delete_blocked_when_completed(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, status="completed", target_sets=1, target_reps=10)
        response = client.delete(
            f"/api/v1/sessions/{session.pk}/set-logs/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/",
            **auth_headers(owner),
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "setlog_blocked"


class TestWorkoutSummary:
    def test_summary_declared_vs_actual_with_compliance(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(
            profile, target_sets=2, target_reps=10, target_weight=60, rest_seconds=90
        )
        base = f"/api/v1/sessions/{session.pk}/"
        client.post(
            base + "set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 12, "actual_weight": "60"},
            **auth_headers(owner),
        )
        client.post(
            base + "set-logs/",
            {"line_order": 1, "set_number": 2, "actual_reps": 8, "actual_weight": "50"},
            **auth_headers(owner),
        )
        response = client.get(base + "workout-summary/", **auth_headers(owner))
        assert response.status_code == 200
        body = response.json()
        assert body["workout"]["id"] == str(session.workout_id)
        sets = body["rows"][0]["sets"]
        # série 1 : 12 reps ≥ 10 → above ; poids à la cible → met ; le global
        # est la conformité la moins favorable (met prime sur above)
        assert sets[0]["compliance"] == {
            "reps": "above",
            "seconds": None,
            "weight": "met",
            "overall": "met",
        }
        assert float(sets[0]["actual"]["weight"]) == 60.0
        # série 2 : 8 < 10 → below ; 50 < 60 → below ; global below
        assert sets[1]["compliance"]["overall"] == "below"
        totals = body["totals"]
        assert totals["declared_sets"] == 2
        assert totals["logged_sets"] == 2
        assert totals["declared_reps"] == 20
        assert totals["actual_reps"] == 20
        # volume : (60×12) + (50×8) = 1120 vs déclaré (60×10)×2 = 1200 —
        # chaîne décimale (contrat du schéma : ``DecimalField`` sérialisé).
        assert totals["declared_volume_kg"] == "1200.00"
        assert totals["actual_volume_kg"] == "1120.00"
        assert body["extra_logs"] == []

    def test_summary_met_compliance(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_reps=10, target_weight=60)
        client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 10, "actual_weight": "60"},
            **auth_headers(owner),
        )
        body = client.get(
            f"/api/v1/sessions/{session.pk}/workout-summary/", **auth_headers(owner)
        ).json()
        compliance = body["rows"][0]["sets"][0]["compliance"]
        assert compliance == {"reps": "met", "seconds": None, "weight": "met", "overall": "met"}

    def test_summary_seconds_mode(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_seconds=30, target_reps=None)
        client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_seconds": 40},
            **auth_headers(owner),
        )
        body = client.get(
            f"/api/v1/sessions/{session.pk}/workout-summary/", **auth_headers(owner)
        ).json()
        set_entry = body["rows"][0]["sets"][0]
        assert set_entry["compliance"]["seconds"] == "above"
        assert body["totals"]["declared_seconds"] == 30
        assert body["totals"]["actual_seconds"] == 40
        # Segment « temps » : mode isométrique → secondes réelles vs cibles,
        # pas de reps à comparer.
        segment = body["segments"][0]
        assert segment["seconds_actual"] == 40
        assert segment["seconds_target"] == 30
        assert segment["reps_actual"] is None
        assert segment["reps_target"] is None

    def test_summary_segments_isolated_exercise(self, client):
        """Segments d'un exercice isolé : UN par série, travail/repos + tolérance ±15 s."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(
            profile, target_sets=2, target_reps=10, target_weight=60, rest_seconds=90
        )
        base = f"/api/v1/sessions/{session.pk}/"
        client.post(
            base + "set-logs/",
            {
                "line_order": 1,
                "set_number": 1,
                "actual_reps": 12,
                "duration_seconds": 75,
                "rest_taken_seconds": 90,
            },
            **auth_headers(owner),
        )
        client.post(
            base + "set-logs/",
            {
                "line_order": 1,
                "set_number": 2,
                "actual_reps": 8,
                "duration_seconds": 60,
                "rest_taken_seconds": 60,
            },
            **auth_headers(owner),
        )
        body = client.get(base + "workout-summary/", **auth_headers(owner)).json()
        segments = body["segments"]
        assert [s["kind"] for s in segments] == ["set", "set"]
        assert [s["number"] for s in segments] == [1, 2]
        assert segments[0]["work_seconds"] == 75
        assert segments[0]["rest_prescribed_seconds"] == 90
        assert segments[0]["reps_actual"] == 12
        assert segments[0]["reps_target"] == 10
        # Série 1 : repos à la cible (écart 0) ; série 2 : 30 s en dessous →
        # hors tolérance ±15 s.
        assert segments[0]["rest_gap_seconds"] == 0
        assert segments[0]["rest_on_target"] is True
        assert segments[1]["rest_gap_seconds"] == -30
        assert segments[1]["rest_on_target"] is False
        totals = body["totals"]
        assert totals["work_seconds_total"] == 135
        assert totals["rest_seconds_total"] == 150
        assert totals["work_rest_ratio"] == 0.9
        assert totals["rest_measured_segments"] == 2
        assert totals["rest_on_target_segments"] == 1

    def test_summary_segments_circuit_deduplicated_per_round(self, client):
        """Circuit : UN segment par tour — les stations partagent le chrono du tour.

        Sans déduplication, les graphes compteraient N fois le temps d'un
        tour (une fois par station). Convention du lecteur guidé : le chrono
        mesuré et le repos ENTRE TOURS s'attachent à toutes les stations.
        """
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        workout = WorkoutFactory(owner=profile.user)
        for order in (1, 2):
            WorkoutExerciseFactory(
                workout=workout,
                order=order,
                target_sets=2,
                target_reps=10,
                rest_seconds=60,
                circuit="c1",
                circuit_mode="circuit",
                circuit_rounds=2,
            )
        session = make_session(athlete=profile, workout=workout, status="recording")
        base = f"/api/v1/sessions/{session.pk}/"
        # Tour 1 : les deux stations validées avec le MÊME chrono (100 s) et
        # le même repos entre tours (60 s, à la cible).
        for line_order in (1, 2):
            client.post(
                base + "set-logs/",
                {
                    "line_order": line_order,
                    "set_number": 1,
                    "actual_reps": 10,
                    "duration_seconds": 100,
                    "rest_taken_seconds": 60,
                },
                **auth_headers(owner),
            )
        # Tour 2 : 90 s de travail, 90 s de repos → 30 s AU-DESSUS des 60 s
        # prescrits (hors tolérance ±15 s).
        for line_order in (1, 2):
            client.post(
                base + "set-logs/",
                {
                    "line_order": line_order,
                    "set_number": 2,
                    "actual_reps": 10,
                    "duration_seconds": 90,
                    "rest_taken_seconds": 90,
                },
                **auth_headers(owner),
            )
        body = client.get(base + "workout-summary/", **auth_headers(owner)).json()
        segments = body["segments"]
        # Dédoublonnage : 2 segments (tour 1, tour 2) — pas 4 (une par station).
        assert [s["kind"] for s in segments] == ["round", "round"]
        assert [s["number"] for s in segments] == [1, 2]
        assert segments[0]["work_seconds"] == 100
        assert segments[1]["work_seconds"] == 90
        assert segments[1]["rest_gap_seconds"] == 30
        assert segments[1]["rest_on_target"] is False
        totals = body["totals"]
        # Les totaux temps comptent chaque tour UNE fois (190, pas 380).
        assert totals["work_seconds_total"] == 190
        assert totals["rest_seconds_total"] == 150
        assert totals["work_rest_ratio"] == 1.27
        # Les journaux, eux, restent par station (4 séries journalisées).
        assert totals["logged_sets"] == 4

    def test_summary_segments_unmeasured_are_null(self, client):
        """Série validée sans chrono ni repos : segment présent, champs temps NULL.

        Le frontend affiche « non mesuré » — jamais de zéro inventé. Totaux :
        ratio NULL (aucun chrono mesuré), aucun segment à repos mesuré.
        """
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_reps=10)
        client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 10},
            **auth_headers(owner),
        )
        body = client.get(
            f"/api/v1/sessions/{session.pk}/workout-summary/", **auth_headers(owner)
        ).json()
        segment = body["segments"][0]
        assert segment["work_seconds"] is None
        assert segment["rest_taken_seconds"] is None
        assert segment["rest_gap_seconds"] is None
        assert segment["rest_on_target"] is None
        # Repos prescrit : défaut plateforme résolu (90 s) même sans plan de repos.
        assert segment["rest_prescribed_seconds"] == 90
        totals = body["totals"]
        assert totals["work_seconds_total"] == 0
        assert totals["rest_seconds_total"] == 0
        assert totals["work_rest_ratio"] is None
        assert totals["rest_measured_segments"] == 0
        assert totals["rest_on_target_segments"] == 0

    def test_summary_without_logs_shows_declared_only(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10, target_weight=60)
        body = client.get(
            f"/api/v1/sessions/{session.pk}/workout-summary/", **auth_headers(owner)
        ).json()
        sets = body["rows"][0]["sets"]
        assert all(s["actual"] is None and s["compliance"] is None for s in sets)
        assert body["totals"]["logged_sets"] == 0
        assert body["totals"]["declared_volume_kg"] == "1200.00"

    def test_summary_orphan_logs_after_plan_edit(self, client):
        """Plan édité en cours de séance : le journal orphelin remonte dans extra_logs."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_reps=10)
        line = session.workout.exercises.get()
        client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 10},
            **auth_headers(owner),
        )
        # édition du plan : la ligne pointe désormais vers un AUTRE exercice
        line.exercise = ExerciseFactory()
        line.save(update_fields=["exercise", "updated_at"])
        body = client.get(
            f"/api/v1/sessions/{session.pk}/workout-summary/", **auth_headers(owner)
        ).json()
        assert body["rows"][0]["sets"][0]["actual"] is None
        assert len(body["extra_logs"]) == 1
        assert body["extra_logs"][0]["actual_reps"] == 10

    def test_summary_without_workout_is_empty(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile, status="recording")
        response = client.get(
            f"/api/v1/sessions/{session.pk}/workout-summary/", **auth_headers(owner)
        )
        assert _json(response) == {
            "workout": None,
            "rows": [],
            "extra_logs": [],
            "segments": [],
            "totals": {
                "declared_sets": 0,
                "logged_sets": 0,
                "declared_reps": 0,
                "actual_reps": 0,
                "declared_seconds": 0,
                "actual_seconds": 0,
                "declared_volume_kg": "0.00",
                "actual_volume_kg": "0.00",
                "work_seconds_total": 0,
                "rest_seconds_total": 0,
                "work_rest_ratio": None,
                "rest_measured_segments": 0,
                "rest_on_target_segments": 0,
            },
        }

    def test_summary_inaccessible_404(self, client):
        owner = UserFactory()
        foreign = make_session()
        response = client.get(
            f"/api/v1/sessions/{foreign.pk}/workout-summary/", **auth_headers(owner)
        )
        assert response.status_code == 404


class TestSetLogBulk:
    """Validation groupée (`POST .../set-logs/bulk/`) : fin d'exercice / circuit.

    Contrat tout-ou-rien : une entrée invalide annule TOUT le lot (aucun
    journal partiel), et ``replace`` remplace les journaux des positions
    données (correction d'une validation).
    """

    def _two_line_workout(self, profile):
        workout = WorkoutFactory(owner=profile.user)
        WorkoutExerciseFactory(
            workout=workout, order=1, target_sets=2, target_reps=10, target_weight=60
        )
        WorkoutExerciseFactory(
            workout=workout, order=2, target_sets=1, target_reps=8, target_weight=80
        )
        return workout

    def _bulk(self, client, session, owner, logs, **extra):
        # Corps JSON explicite : le client de test encoderait un tableau imbriqué
        # en form-urlencoded (illisible pour le parser DRF).
        return client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/bulk/",
            data=json.dumps({"logs": logs, **extra}),
            content_type="application/json",
            **auth_headers(owner),
        )

    def test_bulk_creates_all_logs_with_snapshots(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(
            athlete=profile, workout=self._two_line_workout(profile), status="recording"
        )
        response = self._bulk(
            client,
            session,
            owner,
            [
                {"line_order": 1, "set_number": 1, "actual_reps": 12, "actual_weight": "60"},
                {"line_order": 1, "set_number": 2, "actual_reps": 9, "actual_weight": "60"},
                {"line_order": 2, "set_number": 1, "actual_reps": 8, "actual_weight": "80"},
            ],
        )
        assert response.status_code == 201
        logs = _json(response)["logs"]
        assert [entry["set_number"] for entry in logs] == [1, 2, 1]
        assert logs[0]["actual_reps"] == 12
        # Snapshot figé à la validation (cibles résolues, Decimal en chaîne).
        assert logs[0]["target_reps"] == 10
        assert logs[0]["target_weight"] == "60.00"
        assert logs[0]["rest_seconds"] == 90
        listed = client.get(f"/api/v1/sessions/{session.pk}/set-logs/", **auth_headers(owner))
        assert len(listed.json()["results"]) == 3

    def test_bulk_stores_per_entry_duration(self, client):
        """Chaque entrée porte SON chrono (série ou tour) — indépendants.

        Le repos réellement pris (`rest_taken_seconds`) voyage pareillement
        par entrée : absent d'une entrée → NULL (pas de repos capturable).
        """
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10, target_weight=60)
        response = self._bulk(
            client,
            session,
            owner,
            [
                {
                    "line_order": 1,
                    "set_number": 1,
                    "actual_reps": 12,
                    "duration_seconds": 65,
                    "rest_taken_seconds": 40,
                },
                {"line_order": 1, "set_number": 2, "actual_reps": 9, "duration_seconds": 0},
            ],
        )
        assert response.status_code == 201
        logs = _json(response)["logs"]
        assert [entry["duration_seconds"] for entry in logs] == [65, 0]
        assert [entry["rest_taken_seconds"] for entry in logs] == [40, None]

    def test_bulk_replaces_existing_logs(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10, target_weight=60)
        client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 10, "actual_weight": "60"},
            **auth_headers(owner),
        )
        response = self._bulk(
            client,
            session,
            owner,
            [
                {"line_order": 1, "set_number": 1, "actual_reps": 12, "actual_weight": "62.5"},
                {"line_order": 1, "set_number": 2, "actual_reps": 8, "actual_weight": "60"},
            ],
            replace=True,
        )
        assert response.status_code == 201
        listed = client.get(f"/api/v1/sessions/{session.pk}/set-logs/", **auth_headers(owner))
        results = listed.json()["results"]
        # Correction : la position 1-1 porte la nouvelle valeur, pas de doublon.
        assert len(results) == 2
        first = next(entry for entry in results if entry["set_number"] == 1)
        assert first["actual_reps"] == 12
        assert first["actual_weight"] == "62.50"

    def test_bulk_duplicate_rolls_back_whole_batch(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10)
        client.post(
            f"/api/v1/sessions/{session.pk}/set-logs/",
            {"line_order": 1, "set_number": 1, "actual_reps": 10},
            **auth_headers(owner),
        )
        response = self._bulk(
            client,
            session,
            owner,
            [
                {"line_order": 1, "set_number": 2, "actual_reps": 8},
                {"line_order": 1, "set_number": 1, "actual_reps": 10},
            ],
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "duplicate_set_log"
        # Tout-ou-rien : la série 2 (valide) n'a PAS été journalisée.
        listed = client.get(f"/api/v1/sessions/{session.pk}/set-logs/", **auth_headers(owner))
        assert len(listed.json()["results"]) == 1

    def test_bulk_invalid_index_rolls_back_whole_batch(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=2, target_reps=10)
        response = self._bulk(
            client,
            session,
            owner,
            [
                {"line_order": 1, "set_number": 1, "actual_reps": 10},
                {"line_order": 1, "set_number": 9, "actual_reps": 10},
            ],
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "set_index_invalid"
        listed = client.get(f"/api/v1/sessions/{session.pk}/set-logs/", **auth_headers(owner))
        assert listed.json()["results"] == []

    def test_bulk_blocked_outside_recording(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, status="created")
        response = self._bulk(
            client, session, owner, [{"line_order": 1, "set_number": 1, "actual_reps": 10}]
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "setlog_blocked"

    def test_bulk_empty_logs_rejected(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_reps=10)
        response = self._bulk(client, session, owner, [])
        assert response.status_code == 400

    def test_bulk_too_many_logs_rejected(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=50, target_reps=10)
        logs = [
            {"line_order": 1, "set_number": (index % 50) + 1, "actual_reps": 10}
            for index in range(51)
        ]
        response = self._bulk(client, session, owner, logs)
        assert response.status_code == 400

    def test_bulk_xor_violation_rejected(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = _guided_session(profile, target_sets=1, target_reps=10)
        response = self._bulk(
            client,
            session,
            owner,
            [{"line_order": 1, "set_number": 1, "actual_reps": 10, "actual_seconds": 30}],
        )
        assert response.status_code == 400

    def test_bulk_inaccessible_404(self, client):
        owner = UserFactory()
        foreign = make_session()
        response = self._bulk(
            client, foreign, owner, [{"line_order": 1, "set_number": 1, "actual_reps": 10}]
        )
        assert response.status_code == 404
