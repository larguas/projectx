"""Tests de ``POST /api/v1/sessions/simulate/`` (route dev-only).

Génère des séances démo TERMINÉES ET ANALYSÉES pour le profil sportif du compte
appelant, rejouées sur le VRAI pipeline d'acquisition/analyse (mêmes services
que la production, en synchrone). Comportement attendu :

- DEV-ONLY : 404 si ``settings.DEBUG`` est faux (la route n'est pas révélée) ;
- non authentifié → 401 (le contrôle de permission précède le corps de la vue) ;
- compte sans profil sportif → 404 (aucune cible) ;
- valeurs hors bornes (``count`` / ``span_days``) ou ``exercise_names`` invalides
  → 400 (validation avant génération — aucun pipeline ne tourne) ;
- sinon : exactement ``count`` séances ``completed``, chacune portant un run
  d'analyse ``succeeded`` avec des résultats non vides, horodatées dans la
  fenêtre ``[now - span_days jours, now - 1 h]``.

Options : ``setup_id`` (canaux dérivés du placement déclaré — muscle/côté par
canal — et séance rattachée au setup, qui est marqué utilisé à la première
utilisation ; 404 si le setup n'existe pas pour ce sportif), ``exercise_names``
(rotation d'exercices globaux sur les séances) et ``notes`` (posés sur chaque
séance). La variation d'amplitude par séance du simulateur (intensité,
progression, asymétrie du côté gauche) est DÉTERMINISTE par index de séance :
mêmes entrées → mêmes échantillons, mais des profils distincts entre séances.

Les tests de génération tournent le pipeline complet (ingestion de 12 blocs ×
5 000 échantillons + finalisation + analyse) : les compteurs y sont volontairement
petits (2–3 séances) pour garder la durée raisonnable.
"""

from datetime import timedelta
from uuid import uuid4

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.exercises.models import Muscle
from apps.exercises.tests.factories import ExerciseFactory
from apps.sessions.models import Session, SessionChannel
from apps.sessions.simulator import _session_variation, _sim_emg_samples
from apps.setups.tests.factories import SensorSetupFactory, SetupChannelFactory

URL = "/api/v1/sessions/simulate/"


def _rms_by_channel(run) -> dict[int, float]:
    """RMS par canal d'un run (portée ``window`` — mêmes valeurs que la synthèse)."""
    return {
        result.channel_id: result.value
        for result in AnalyticsResult.objects.filter(
            run=run,
            metric="rms",
            scope=AnalyticsResult.Scope.WINDOW,
            channel_id__isnull=False,
        )
    }


class TestSimulateAccess:
    """Contrôle d'accès : dev-only, authentification, profil de l'appelant."""

    def test_debug_false_returns_404(self, client, settings):
        """La route n'est pas révélée en production (``DEBUG=False``) — même pour un propriétaire."""
        settings.DEBUG = False
        owner = UserFactory()
        AthleteProfileFactory(user=owner)
        response = post_json(client, URL, {"count": 1}, **auth_headers(owner))
        assert response.status_code == 404

    def test_anonymous_refused(self, client, settings):
        """Requête non authentifiée → 401 (permission avant le corps de la vue)."""
        settings.DEBUG = True
        assert post_json(client, URL, {"count": 1}).status_code == 401

    def test_no_profile_404(self, client, settings):
        """Compte authentifié SANS profil sportif → 404 (aucune cible autorisée)."""
        settings.DEBUG = True
        user = UserFactory()  # volontairement sans AthleteProfile
        response = post_json(client, URL, {"count": 1}, **auth_headers(user))
        assert response.status_code == 404


class TestSimulateValidation:
    """Valeurs hors bornes → 400 (le sérialiseur refuse avant toute génération)."""

    def test_count_zero_400(self, client, settings):
        settings.DEBUG = True
        owner = UserFactory()
        AthleteProfileFactory(user=owner)
        response = post_json(client, URL, {"count": 0}, **auth_headers(owner))
        assert response.status_code == 400

    def test_count_too_large_400(self, client, settings):
        settings.DEBUG = True
        owner = UserFactory()
        AthleteProfileFactory(user=owner)
        response = post_json(client, URL, {"count": 21}, **auth_headers(owner))
        assert response.status_code == 400

    def test_span_days_zero_400(self, client, settings):
        settings.DEBUG = True
        owner = UserFactory()
        AthleteProfileFactory(user=owner)
        response = post_json(client, URL, {"span_days": 0}, **auth_headers(owner))
        assert response.status_code == 400


class TestSimulateGeneration:
    """Chemin nominal : ``count`` séances terminées ET analysées, dans la fenêtre."""

    def test_generates_exactly_count_completed_analyzed_sessions(self, client, settings):
        settings.DEBUG = True
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        count, span_days = 3, 90
        # Instant de référence capté JUSTE AVANT la requête : le ``now`` du service
        # est postérieur à celui-ci (il tourne pendant la requête) → la dernière
        # séance peut dépasser la borne HAUTE d'un petit écart : tolérance dessus.
        now = timezone.now()

        response = post_json(
            client, URL, {"count": count, "span_days": span_days}, **auth_headers(owner)
        )

        assert response.status_code == 201, response.data
        body = {k: v for k, v in response.json().items() if k != "server_time"}

        # --- Forme de la réponse : {"sessions": [{"id", "created_at", "status"}, …]}.
        assert set(body) == {"sessions"}
        payload = body["sessions"]
        assert len(payload) == count
        for item in payload:
            assert set(item) == {"id", "created_at", "status"}
            assert item["status"] == Session.Status.COMPLETED

        # --- En base : exactement ``count`` séances du profil, terminées, dans la
        # fenêtre, chacune avec un run ``succeeded`` et des résultats non vides.
        created_ids = [item["id"] for item in payload]
        sessions = list(Session.objects.filter(pk__in=created_ids, athlete=profile))
        assert len(sessions) == count

        lower = now - timedelta(days=span_days)
        upper = now - timedelta(hours=1)
        tolerance = timedelta(minutes=1)  # couvre l'écart entre les deux ``now``
        for session in sessions:
            session.refresh_from_db()
            assert session.status == Session.Status.COMPLETED
            assert session.created_at >= lower
            assert session.created_at <= upper + tolerance
            run = AnalysisRun.objects.get(session=session)
            assert run.status == AnalysisRun.Status.SUCCEEDED
            assert AnalyticsResult.objects.filter(run=run).exists()

    def test_only_targets_caller_profile(self, client, settings):
        """La génération ne touche QUE le profil de l'appelant (pas d'autre cible)."""
        settings.DEBUG = True
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        other = AthleteProfileFactory()  # profil d'un autre compte, non concerné

        response = post_json(client, URL, {"count": 2, "span_days": 30}, **auth_headers(owner))
        assert response.status_code == 201
        assert Session.objects.filter(athlete=profile).count() == 2
        assert not Session.objects.filter(athlete=other).exists()


class TestSimulatorDeterminism:
    """Niveau unitaire du simulateur : détermination et variation par séance (sans pipeline)."""

    def test_same_inputs_same_samples(self):
        """Mêmes ``(session_index, amplitude_scale, seq, canal)`` → mêmes échantillons."""
        first = _sim_emg_samples(3, 2, session_index=5, amplitude_scale=1.1)
        second = _sim_emg_samples(3, 2, session_index=5, amplitude_scale=1.1)
        assert first == second

    def test_samples_vary_with_session_index(self):
        """Index de séance différent → forme d'onde différente (LCG salée par l'index)."""
        first = _sim_emg_samples(0, 1, session_index=0, amplitude_scale=1.0)
        second = _sim_emg_samples(0, 1, session_index=1, amplitude_scale=1.0)
        assert first != second

    def test_session_variation_within_ranges(self):
        """Intensité ~[0,85–1,20] et asymétrie gauche ~[0,78–1,02], distinctes par index."""
        variations = []
        for index in range(10):
            intensity, left_factor = _session_variation(index)
            assert 0.85 <= intensity <= 1.20
            assert 0.78 <= left_factor <= 1.02
            variations.append((intensity, left_factor))
        # Des séances distinctes n'ont pas le même profil (pas de 0,85 fixe).
        assert len(set(variations)) > 1


class TestSimulateVariation:
    """Variation par séance bout-en-bout : des profils d'activation distincts."""

    def test_sessions_have_distinct_profiles(self, client, settings):
        """Deux séances générées ont des RMS différents ET des ratios gauche/droite différents."""
        settings.DEBUG = True
        owner = UserFactory()
        AthleteProfileFactory(user=owner)

        response = post_json(client, URL, {"count": 2, "span_days": 30}, **auth_headers(owner))
        assert response.status_code == 201, response.data
        ids = [item["id"] for item in response.json()["sessions"]]

        rms_sets = []
        ratios = []
        for session_id in ids:
            run = AnalysisRun.objects.get(session__pk=session_id)
            rms = _rms_by_channel(run)
            assert set(rms) == {1, 2}
            rms_sets.append(tuple(sorted(rms.values())))
            # Placement par défaut : canal 1 = biceps droit, canal 2 = biceps gauche.
            ratios.append(rms[2] / rms[1])

        assert rms_sets[0] != rms_sets[1]
        assert ratios[0] != ratios[1]


class TestSimulateWithSetup:
    """``setup_id`` optionnel : les canaux suivent le placement déclaré."""

    def _make_setup(self, owner):
        profile = AthleteProfileFactory(user=owner)
        biceps = Muscle.objects.get(code="biceps_brachii")
        quad = Muscle.objects.get(code="rectus_femoris")
        setup = SensorSetupFactory(athlete=profile)
        SetupChannelFactory(
            setup=setup, channel_id=1, muscle=biceps, side=SessionChannel.Side.RIGHT
        )
        SetupChannelFactory(setup=setup, channel_id=2, muscle=biceps, side=SessionChannel.Side.LEFT)
        SetupChannelFactory(setup=setup, channel_id=3, muscle=quad, side=SessionChannel.Side.RIGHT)
        SetupChannelFactory(setup=setup, channel_id=4, muscle=quad, side=SessionChannel.Side.LEFT)
        return profile, setup

    def test_setup_channels_copied_session_linked_and_setup_frozen(self, client, settings):
        """Les séances rejouent les canaux du setup (muscle/côté/numéro), y sont
        rattachées (``setup_declared=True``) et le setup est marqué utilisé."""
        settings.DEBUG = True
        owner = UserFactory()
        profile, setup = self._make_setup(owner)

        response = post_json(
            client,
            URL,
            {"count": 1, "span_days": 30, "setup_id": str(setup.pk)},
            **auth_headers(owner),
        )
        assert response.status_code == 201, response.data
        session = Session.objects.get(pk=response.json()["sessions"][0]["id"])

        assert session.athlete == profile
        assert session.setup == setup
        assert session.setup_declared is True

        channels = {channel.channel_id: channel for channel in session.channels.all()}
        assert set(channels) == {1, 2, 3, 4}
        assert (channels[1].muscle.code, channels[1].side) == ("biceps_brachii", "right")
        assert (channels[2].muscle.code, channels[2].side) == ("biceps_brachii", "left")
        assert (channels[3].muscle.code, channels[3].side) == ("rectus_femoris", "right")
        assert (channels[4].muscle.code, channels[4].side) == ("rectus_femoris", "left")

        setup.refresh_from_db()
        assert setup.used_at is not None

    def test_unknown_setup_404(self, client, settings):
        """``setup_id`` inexistant → 404 (aucune génération)."""
        settings.DEBUG = True
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)

        response = post_json(
            client, URL, {"count": 1, "setup_id": str(uuid4())}, **auth_headers(owner)
        )
        assert response.status_code == 404
        assert not Session.objects.filter(athlete=profile).exists()

    def test_setup_from_other_athlete_404(self, client, settings):
        """Setup rattaché à un AUTRE sportif → 404 (pas de fuite d'existence, rien n'est généré)."""
        settings.DEBUG = True
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        foreign_setup = SensorSetupFactory()  # profil d'un autre compte

        response = post_json(
            client, URL, {"count": 1, "setup_id": str(foreign_setup.pk)}, **auth_headers(owner)
        )
        assert response.status_code == 404
        assert not Session.objects.filter(athlete=profile).exists()


class TestSimulateExerciseNames:
    """``exercise_names`` optionnel : rotation d'exercices globaux sur les séances."""

    def test_exercise_names_rotated_and_notes_attached(self, client, settings):
        """Les exercices sont ROTÉS dans l'ordre (en boucle) et ``notes`` posé sur chaque séance."""
        settings.DEBUG = True
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        names = [f"Exercice global {i}" for i in range(2)]
        for name in names:
            ExerciseFactory(name=name, is_global=True, created_by=owner)

        response = post_json(
            client,
            URL,
            {
                "count": 3,
                "span_days": 30,
                "exercise_names": names,
                "notes": "Séance de démonstration",
            },
            **auth_headers(owner),
        )
        assert response.status_code == 201, response.data

        sessions = list(Session.objects.filter(athlete=profile).order_by("created_at"))
        assert len(sessions) == 3
        for index, session in enumerate(sessions):
            assert session.exercise.name == names[index % 2]
            assert session.notes == "Séance de démonstration"

    def test_non_global_exercise_400(self, client, settings):
        """Nom d'exercice PERSONNEL (non global) → 400 (validation avant génération)."""
        settings.DEBUG = True
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        personal = ExerciseFactory(is_global=False, created_by=owner)

        response = post_json(
            client, URL, {"count": 1, "exercise_names": [personal.name]}, **auth_headers(owner)
        )
        assert response.status_code == 400
        assert not Session.objects.filter(athlete=profile).exists()

    def test_unknown_exercise_400(self, client, settings):
        """Nom absent de la bibliothèque → 400."""
        settings.DEBUG = True
        owner = UserFactory()
        AthleteProfileFactory(user=owner)

        response = post_json(
            client,
            URL,
            {"count": 1, "exercise_names": ["Exercice inexistant"]},
            **auth_headers(owner),
        )
        assert response.status_code == 400
