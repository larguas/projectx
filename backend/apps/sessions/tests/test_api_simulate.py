"""Tests de ``POST /api/v1/sessions/simulate/`` (route dev-only).

Génère des séances démo TERMINÉES ET ANALYSÉES pour le profil sportif du compte
appelant, rejouées sur le VRAI pipeline d'acquisition/analyse (mêmes services
que la production, en synchrone). Comportement attendu :

- DEV-ONLY : 404 si ``settings.DEBUG`` est faux (la route n'est pas révélée) ;
- non authentifié → 401 (le contrôle de permission précède le corps de la vue) ;
- compte sans profil sportif → 404 (aucune cible) ;
- valeurs hors bornes (``count`` / ``span_days``) → 400 (validation avant
  génération — aucun pipeline ne tourne) ;
- sinon : exactement ``count`` séances ``completed``, chacune portant un run
  d'analyse ``succeeded`` avec des résultats non vides, horodatées dans la
  fenêtre ``[now - span_days jours, now - 1 h]``.

Les tests de génération tournent le pipeline complet (ingestion de 12 blocs ×
5 000 échantillons + finalisation + analyse) : les compteurs y sont volontairement
petits (2–3 séances) pour garder la durée raisonnable.
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.sessions.models import Session

URL = "/api/v1/sessions/simulate/"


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
