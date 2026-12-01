"""Seed des deux comptes de test de la plateforme (environnement de test UNIQUEMENT).

Crée/met à jour :

- ``simple@example.com`` — simple utilisateur sportif : profil sportif activé,
  aucun profil coach, aucun abonnement (offre gratuite effective ``essential``) ;
- ``coach@example.com`` — coach : profil coach activé + abonnement Coach actif
  (offre seedée ``coach``, période courante en cours, statut ``active``).

Les deux comptes sont idempotents : relancer la commande ne duplique rien et
réapplique le mot de passe ``emg``. Le mot de passe est ``emg`` (à des fins de
test uniquement) — réappliqué à chaque exécution, comme le seeder de démonstration.

Lancement : ``uv run python manage.py seed_test_accounts``.
"""

from datetime import date

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.accounts.models import User
from apps.athletes.models import AthleteProfile
from apps.coaches.models import CoachProfile
from apps.subscriptions.models import Subscription
from apps.subscriptions.services import SubscriptionsServiceError, ensure_coach_subscription

TEST_ACCOUNTS_PASSWORD = "emg"

SIMPLE_EMAIL = "simple@example.com"
COACH_EMAIL = "coach@example.com"

# (prénom, nom) des deux comptes — comptes de test, noms fictifs.
SIMPLE_NAMES = ("Simple", "Utilisateur")
COACH_NAMES = ("Coach", "Test")

# Calendrier du profil sportif du simple utilisateur (données fictives).
SIMPLE_ATHLETE = {
    "date_of_birth": date(1993, 5, 20),
    "sex": AthleteProfile.Sex.MALE,
    "height_cm": 178,
    "weight_kg": 74,
    "dominant_side": AthleteProfile.DominantSide.RIGHT,
    "sport": "Course à pied",
}

# Coach de test : fiche fictive.
COACH_PROFILE = {
    "organization_name": "Studio Performance",
    "bio": "Coach de démonstration — espace coach réservé aux abonnés Coach.",
}


class Command(BaseCommand):
    help = "Crée (ou réinitialise) les comptes de test simple@example.com et coach@example.com (mdp emg)."

    def handle(self, *args, **options):
        now = timezone.now()
        simple = self._ensure_user(SIMPLE_EMAIL, *SIMPLE_NAMES, now)
        self._ensure_athlete_profile(simple)
        coach = self._ensure_user(COACH_EMAIL, *COACH_NAMES, now)
        self._ensure_coach_profile(coach)
        try:
            self._ensure_coach_subscription(coach, now)
        except SubscriptionsServiceError as exc:
            raise CommandError(exc.message) from exc
        self.stdout.write(
            self.style.SUCCESS(
                f"Comptes de test prêts : {SIMPLE_EMAIL} (athlète, sans abonnement) et "
                f"{COACH_EMAIL} (coach, abonnement Coach actif). MDP : '{TEST_ACCOUNTS_PASSWORD}'."
            )
        )

    # --- Utilitaires ----------------------------------------------------------

    def _ensure_user(self, email: str, first_name: str, last_name: str, now) -> User:
        """Crée (ou met à jour) un compte de test : mdp ``emg``, email vérifié."""
        user, _created = User.objects.update_or_create(
            email=email,
            defaults={
                "first_name": first_name,
                "last_name": last_name,
                "locale": "fr",
                "timezone": "Europe/Paris",
                "is_active": True,
            },
        )
        user.set_password(TEST_ACCOUNTS_PASSWORD)
        user.email_verified_at = now
        user.save()
        return user

    def _ensure_athlete_profile(self, user: User) -> AthleteProfile:
        # Profil sportif du simple utilisateur : créé s'il n'existe pas, sinon
        # conservé tel quel (les saisies du test ne sont jamais écrasees).
        profile, _created = AthleteProfile.objects.get_or_create(user=user, defaults=SIMPLE_ATHLETE)
        return profile

    def _ensure_coach_profile(self, user: User) -> CoachProfile:
        # Fiche coach du compte coach : créé s'il n'existe pas, sinon conservé.
        profile, _created = CoachProfile.objects.get_or_create(user=user, defaults=COACH_PROFILE)
        return profile

    def _ensure_coach_subscription(self, user: User, now) -> Subscription:
        """Abonnement Coach actif (offre seedée ``coach``), période courante en cours."""
        return ensure_coach_subscription(user, now)
