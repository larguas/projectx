"""Seed de données de démonstration (environnement de test UNIQUEMENT).

Crée un jeu de comptes réalistes pour alimenter le frontend :

- 5 sportifs, chacun avec un ``AthleteProfile`` ;
- 2 coachs, chacun avec un ``CoachProfile`` ;
- 1 équipe avec des appartenances (dont une invitation en attente) ;
- des ``AccessGrant`` actifs / en attente / révoqués entre sportifs,
  coachs et l'équipe ;
- des plans d'entraînement (``Workout`` + lignes issues de la bibliothèque
  globale d'exercices) ;
- des séances terminées / annulées avec quelques annotations ;
- dont UNE séance de démonstration ANALYSÉE (capteur + canaux déclarés, blocs
  du protocole v1.0 ingérés, finalisation et run d'analyse réussi — la séance
  analysée exigée par le critère E2E de la feature 11).

Idempotent : relancer la commande ne duplique rien (recherche sur les clés
métier avant création). Le mot de passe est ``larguas`` pour TOUS les comptes
de démo — il est réappliqué à chaque exécution. À n'utiliser que dans un
environnement de test, jamais en production.

Lancement : ``make seed`` ou ``uv run python manage.py seed_demo_data``.
"""

from datetime import UTC, date, datetime, timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.analytics.models import AnalysisRun
from apps.analytics.services import execute_run, record_run_completion
from apps.athletes.models import AthleteProfile
from apps.coaches.models import CoachProfile
from apps.devices.models import Device, DeviceModel
from apps.exercises.models import Exercise, Muscle
from apps.measurements.services import finalize_session, ingest_block
from apps.sessions.models import Session, SessionAnnotation, SessionChannel, SessionDevice
from apps.signal_processing.engine.types import ALGORITHM_VERSION
from apps.teams.models import AccessGrant, Team, TeamMembership
from apps.workouts.models import Workout, WorkoutExercise

User = get_user_model()

DEMO_PASSWORD = "larguas"

# --- Sportifs ------------------------------------------------------------------
# (email, prénom, nom, naissance, sexe, taille cm, poids kg, côté dominant, sport)
ATHLETES = [
    (
        "camille.dubois@example.com",
        "Camille",
        "Dubois",
        "1997-03-12",
        "female",
        168,
        60,
        "right",
        "Tennis",
    ),
    (
        "marcus.weber@example.com",
        "Marcus",
        "Weber",
        "1992-08-25",
        "male",
        185,
        78,
        "right",
        "Cyclisme",
    ),
    (
        "sofia.rossi@example.com",
        "Sofia",
        "Rossi",
        "1999-11-02",
        "female",
        163,
        55,
        "left",
        "Course à pied",
    ),
    (
        "thomas.leclerc@example.com",
        "Thomas",
        "Leclerc",
        "1994-06-17",
        "male",
        190,
        95,
        "right",
        "Rugby",
    ),
    (
        "amina.toure@example.com",
        "Amina",
        "Touré",
        "1998-01-30",
        "female",
        172,
        62,
        "left",
        "Natation",
    ),
]

# --- Coachs ----------------------------------------------------------------------
# (email, prénom, nom, organisation, bio)
COACHES = [
    (
        "julien.martin@example.com",
        "Julien",
        "Martin",
        "Performance Lab",
        "Coach sportif spécialisé en analyse EMG et prévention des blessures. "
        "10 ans d'expérience en endurance et renforcement fonctionnel.",
    ),
    (
        "elena.garcia@example.com",
        "Elena",
        "García",
        "Cabinet EMG Pro",
        "Préparation physique et suivi de la charge d'entraînement par EMG. "
        "Accompagnement de sportifs de compétition et de reprise après blessure.",
    ),
]

# --- Équipe ----------------------------------------------------------------------
TEAM_NAME = "Performance Lab"
# (email du membre, rôle, statut) — le propriétaire est julien.martin.
MEMBERSHIPS = [
    ("julien.martin@example.com", TeamMembership.Role.OWNER, TeamMembership.Status.ACTIVE),
    ("camille.dubois@example.com", TeamMembership.Role.ATHLETE, TeamMembership.Status.ACTIVE),
    ("marcus.weber@example.com", TeamMembership.Role.ATHLETE, TeamMembership.Status.ACTIVE),
    # Invitation en attente : visible côté frontend dans les invitations.
    ("sofia.rossi@example.com", TeamMembership.Role.ATHLETE, TeamMembership.Status.PENDING),
]

# --- Partages (AccessGrant) --------------------------------------------------------
# (email sportif, type bénéficiaire, email coach ou nom d'équipe, scopes, statut,
#  accordé il y a N jours, révoqué il y a N jours ou None)
FULL_SCOPES = ["sessions:read", "analytics:read", "reports:read", "devices:read", "setups:read"]
GRANTS = [
    (
        "camille.dubois@example.com",
        "coach",
        "julien.martin@example.com",
        FULL_SCOPES,
        "active",
        30,
        None,
    ),
    (
        "marcus.weber@example.com",
        "coach",
        "julien.martin@example.com",
        ["sessions:read", "analytics:read"],
        "active",
        14,
        None,
    ),
    # En attente d'acceptation (cohérent avec l'invitation équipe de sofia).
    ("sofia.rossi@example.com", "team", TEAM_NAME, ["sessions:read"], "pending", 5, None),
    (
        "thomas.leclerc@example.com",
        "coach",
        "elena.garcia@example.com",
        ["sessions:read", "analytics:read", "reports:read"],
        "active",
        7,
        None,
    ),
    (
        "amina.toure@example.com",
        "coach",
        "elena.garcia@example.com",
        FULL_SCOPES,
        "active",
        3,
        None,
    ),
    # Historique : grant révoqué (ne donne aucun accès).
    ("camille.dubois@example.com", "team", TEAM_NAME, ["sessions:read"], "revoked", 60, 20),
]

# --- Plans d'entraînement -------------------------------------------------------------
# (email propriétaire, nom du plan, [(exercice bibliothèque, séries, reps, paramètres)])
WORKOUTS = [
    (
        "camille.dubois@example.com",
        "Renforcement haut du corps",
        [
            ("Bench Press", 4, 8, {"rest_seconds": 120}),
            ("Shoulder Press", 3, 10, {"rest_seconds": 90}),
            ("Pull-Up", 3, 8, {"rest_seconds": 90}),
            ("Lateral Raise", 3, 12, {"rest_seconds": 60}),
            ("Plank", 3, 45, {"note": "Tenue en secondes"}),
        ],
    ),
    (
        "marcus.weber@example.com",
        "Jambes & fessiers",
        [
            ("Squat", 5, 5, {"rest_seconds": 180}),
            ("Romanian Deadlift", 4, 8, {"rest_seconds": 120}),
            ("Leg Press", 3, 12, {"rest_seconds": 90}),
            ("Calf Raise", 4, 15, {"rest_seconds": 60}),
        ],
    ),
    (
        "thomas.leclerc@example.com",
        "Full body force",
        [
            ("Deadlift", 4, 6, {"rest_seconds": 180}),
            ("Push-Up", 4, 15, {"rest_seconds": 60}),
            ("Pull-Up", 4, 8, {"rest_seconds": 90}),
            ("Leg Curl", 3, 12, {"rest_seconds": 60}),
            ("Triceps Extension", 3, 12, {"rest_seconds": 60}),
        ],
    ),
    (
        "sofia.rossi@example.com",
        "Gainage & jambes",
        [
            ("Plank", 4, 45, {"note": "Tenue en secondes"}),
            ("Leg Extension", 3, 12, {"rest_seconds": 60}),
            ("Deadlift", 3, 10, {"rest_seconds": 90}),
            ("Calf Raise", 4, 15, {"rest_seconds": 60}),
        ],
    ),
]

# --- Séances ---------------------------------------------------------------------------
# (email sportif, exercice, plan ou None, statut, il y a N jours, durée min, source, notes)
SESSIONS = [
    (
        "camille.dubois@example.com",
        "Bench Press",
        "Renforcement haut du corps",
        "completed",
        4,
        50,
        "mobile",
        "",
    ),
    (
        "camille.dubois@example.com",
        "Pull-Up",
        "Renforcement haut du corps",
        "completed",
        1,
        40,
        "pc",
        "",
    ),
    ("marcus.weber@example.com", "Squat", "Jambes & fessiers", "completed", 3, 55, "mobile", ""),
    (
        "marcus.weber@example.com",
        "Leg Press",
        "Jambes & fessiers",
        "completed",
        2,
        45,
        "mobile",
        "",
    ),
    ("thomas.leclerc@example.com", "Deadlift", "Full body force", "completed", 5, 60, "pc", ""),
    ("amina.toure@example.com", "Plank", None, "completed", 2, 30, "mobile", ""),
    (
        "sofia.rossi@example.com",
        "Leg Extension",
        "Gainage & jambes",
        "cancelled",
        1,
        0,
        "mobile",
        "Douleur genou droit — séance annulée.",
    ),
]

# --- Annotations (clé : email sportif + nom d'exercice) ---------------------------------
ANNOTATIONS = {
    ("camille.dubois@example.com", "Bench Press"): [
        ("set_start", 0, ""),
        ("set_end", 45_000, ""),
        ("set_start", 60_000, ""),
        ("set_end", 105_000, ""),
        ("note", 112_000, "Bonne séance : charge +2,5 kg sur les deux dernières séries."),
    ],
    ("marcus.weber@example.com", "Squat"): [
        ("set_start", 0, ""),
        ("set_end", 60_000, ""),
        ("artifact", 90_000, "Artéfact de mouvement (parler à voix haute)."),
        ("note", 120_000, "5x5 propres, barre stable."),
    ],
}

# --- Séance de démonstration analysée -------------------------------------------------
# La séance Bench Press de Camille est rejouée sur le VRAI pipeline d'acquisition :
# capteur + canaux déclarés, blocs du protocole v1.0 ingérés via ``ingest_block``,
# finalisation (fichiers bruts consolidés) et run d'analyse réussi — la séance de
# démo analysée exigée par le critère E2E de la feature 11.
ANALYZED_SESSION = ("camille.dubois@example.com", "Bench Press")

#: Blocs du protocole v1.0 : 5 000 échantillons à 500 Hz (10 s) par bloc, 12 blocs
#: → 120 s d'acquisition couvrant les annotations de la séance (séries 0–45 s et
#: 60–105 s). 5 000 = ``INGEST_MAX_SAMPLES_PER_BLOCK`` ; 12 ≤ 20 blocs/requête.
DEMO_SAMPLE_RATE = 500.0
DEMO_SAMPLES_PER_BLOCK = 5_000
DEMO_N_BLOCKS = 12

# (numéro de canal, code du muscle — bibliothèque seedée, côté) : bench press →
# grand pectoral bilatéral (muscle latéralisé).
DEMO_CHANNELS = (
    (1, "pectoralis_major", SessionChannel.Side.RIGHT),
    (2, "pectoralis_major", SessionChannel.Side.LEFT),
)


def _iso(value: datetime) -> str:
    """Instant → ISO-8601 UTC à la milliseconde (format des blocs du protocole)."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _bench_press_envelope(t: float, channel_id: int) -> float:
    """Enveloppe d'activation : séries [0–45 s] et [60–105 s], transitions 1 s.

    Alignée sur les annotations de la séance (``ANNOTATIONS``). Le canal gauche
    (2) est ~15 % plus faible que le droit (côté dominant de Camille).
    """

    def burst(start: float, end: float) -> float:
        if t < start or t > end:
            return 0.0
        if t < start + 1.0:
            return t - start
        if t > end - 1.0:
            return end - t
        return 1.0

    value = max(burst(0.0, 45.0), burst(60.0, 105.0))
    return value * (0.85 if channel_id == 2 else 1.0)


def _demo_emg_samples(seq: int, channel_id: int) -> list[float]:
    """Signal EMG DÉTERMINISTE du bloc ``seq`` (10 s à 500 Hz).

    Bruit LCG filtré passe-bas du premier ordre (forme d'un EMG de surface) :
    repos bas (~±120 unités brutes) et bursts pendant les séries (~±4 800 —
    loin de la pleine échelle ADC ±32 768, donc pas de saturation). Mêmes
    entrées → mêmes échantillons → même checksum (idempotence du re-seed).
    """
    t0 = seq * (DEMO_SAMPLES_PER_BLOCK / DEMO_SAMPLE_RATE)
    state = (0x9E3779B9 + 7919 * seq + 104729 * channel_id) % 2**32
    filtered = 0.0
    samples = []
    for i in range(DEMO_SAMPLES_PER_BLOCK):
        t = t0 + i / DEMO_SAMPLE_RATE
        state = (state * 1664525 + 1013904223) % 2**32
        noise = (state & 0x7FFFFFFF) / 2**30 - 1.0
        filtered += 0.25 * (noise - filtered)
        amplitude = 120.0 + _bench_press_envelope(t, channel_id) * 4800.0
        samples.append(round(amplitude * filtered, 3))
    return samples


class Command(BaseCommand):
    help = (
        "Seed de données démo : utilisateurs, profils, équipe, partages, plans et séances, "
        "dont une séance analysée (ingestion → finalisation → run d'analyse)."
    )

    @transaction.atomic
    def handle(self, *args, **options) -> None:  # noqa: ARG002 - signature Django
        now = timezone.now()

        users: dict[str, User] = {}
        for email, first_name, last_name, *_ in [*ATHLETES, *COACHES]:
            users[email] = self._ensure_user(email, first_name, last_name)

        athletes = {row[0]: self._ensure_athlete(users[row[0]], *row[3:]) for row in ATHLETES}
        coaches = {
            email: self._ensure_coach(users[email], org, bio) for email, *_rest, org, bio in COACHES
        }

        team, _created = Team.objects.get_or_create(
            name=TEAM_NAME, owner=users["julien.martin@example.com"]
        )
        for email, role, status in MEMBERSHIPS:
            TeamMembership.objects.get_or_create(
                team=team, user=users[email], defaults={"role": role, "status": status}
            )

        for (
            athlete_email,
            grantee_type,
            grantee_ref,
            scopes,
            status,
            granted_ago,
            revoked_ago,
        ) in GRANTS:
            self._ensure_grant(
                users,
                athletes,
                team,
                athlete_email,
                grantee_type,
                grantee_ref,
                scopes,
                status,
                granted_ago,
                revoked_ago,
            )

        exercises = {e.name: e for e in Exercise.objects.filter(is_global=True)}
        workouts: dict[tuple[str, str], Workout] = {}
        for owner_email, name, lines in WORKOUTS:
            workouts[(owner_email, name)] = self._ensure_workout(
                users, athletes, owner_email, name, lines, exercises
            )

        for (
            email,
            exercise_name,
            workout_name,
            status,
            days_ago,
            duration_min,
            source,
            notes,
        ) in SESSIONS:
            workout = workouts.get((email, workout_name)) if workout_name else None
            self._ensure_session(
                users,
                athletes,
                email,
                exercises[exercise_name],
                workout,
                status,
                now,
                days_ago,
                duration_min,
                source,
                notes,
            )

        # Séance de démo analysée : à exécuter APRÈS le seed des séances (elle
        # reprend la séance Bench Press créée ci-dessus).
        self._ensure_analyzed_session(users, athletes, now)

        self._print_summary(users, athletes, coaches, team)

    # --- Utilitaires ----------------------------------------------------------------

    def _ensure_user(self, email: str, first_name: str, last_name: str) -> User:
        """Crée (ou met à jour) un compte démo : mdp ``larguas``, email vérifié."""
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
        user.set_password(DEMO_PASSWORD)
        user.email_verified_at = timezone.now()
        user.save()
        return user

    def _ensure_athlete(
        self,
        user: User,
        date_of_birth: str,
        sex: str,
        height_cm: int,
        weight_kg: int,
        dominant_side: str,
        sport: str,
    ) -> AthleteProfile:
        profile, _created = AthleteProfile.objects.get_or_create(
            user=user,
            defaults={
                "date_of_birth": date.fromisoformat(date_of_birth),
                "sex": sex,
                "height_cm": height_cm,
                "weight_kg": weight_kg,
                "dominant_side": dominant_side,
                "sport": sport,
            },
        )
        return profile

    def _ensure_coach(self, user: User, organization_name: str, bio: str) -> CoachProfile:
        profile, _created = CoachProfile.objects.get_or_create(
            user=user,
            defaults={"organization_name": organization_name, "bio": bio},
        )
        return profile

    def _ensure_grant(
        self,
        users: dict[str, User],
        athletes: dict[str, AthleteProfile],
        team: Team,
        athlete_email: str,
        grantee_type: str,
        grantee_ref: str,
        scopes: list[str],
        status: str,
        granted_ago: int,
        revoked_ago: int | None,
    ) -> None:
        """Crée le grant s'il n'existe pas déjà (sportif + bénéficiaire + statut)."""
        athlete = athletes[athlete_email]
        if grantee_type == "coach":
            coach = CoachProfile.objects.get(user=users[grantee_ref])
            qs = AccessGrant.objects.filter(athlete=athlete, grantee_coach=coach, status=status)
            grantee_team = None
        else:
            qs = AccessGrant.objects.filter(athlete=athlete, grantee_team=team, status=status)
            coach = None
            grantee_team = team
        if qs.exists():
            return
        granted_at = (
            timezone.now() - timedelta(days=granted_ago)
            if status in ("active", "revoked")
            else None
        )
        AccessGrant.objects.create(
            athlete=athlete,
            granted_by=athlete.user,
            grantee_type=grantee_type,
            grantee_coach=coach,
            grantee_team=grantee_team,
            scopes=scopes,
            status=status,
            granted_at=granted_at,
            revoked_at=(
                timezone.now() - timedelta(days=revoked_ago) if revoked_ago is not None else None
            ),
        )

    def _ensure_workout(
        self,
        users: dict[str, User],
        athletes: dict[str, AthleteProfile],
        owner_email: str,
        name: str,
        lines: list[tuple[str, int, int, dict]],
        exercises: dict[str, Exercise],
    ) -> Workout:
        workout, created = Workout.objects.get_or_create(
            owner=users[owner_email],
            athlete=athletes.get(owner_email),
            name=name,
        )
        if created:
            WorkoutExercise.objects.bulk_create(
                WorkoutExercise(
                    workout=workout,
                    exercise=exercises[exercise_name],
                    order=index + 1,
                    target_sets=target_sets,
                    target_reps=target_reps,
                    parameters=parameters,
                )
                for index, (exercise_name, target_sets, target_reps, parameters) in enumerate(lines)
            )
        return workout

    def _ensure_session(
        self,
        users: dict[str, User],
        athletes: dict[str, AthleteProfile],
        email: str,
        exercise: Exercise,
        workout: Workout | None,
        status: str,
        now,
        days_ago: int,
        duration_min: int,
        source: str,
        notes: str,
    ) -> None:
        athlete = athletes[email]
        qs = Session.objects.filter(athlete=athlete, exercise=exercise)
        if workout is None:
            qs = qs.filter(workout__isnull=True)
        else:
            qs = qs.filter(workout=workout)
        session = qs.first()
        started_at = now - timedelta(days=days_ago, hours=9)
        if session is None:
            session = Session.objects.create(
                athlete=athlete,
                created_by=users[email],
                session_type="training",
                setup_declared=False,
                exercise=exercise,
                workout=workout,
                status=status,
                source=source,
                started_at=None if status == "cancelled" else started_at,
                ended_at=None
                if status == "cancelled"
                else started_at + timedelta(minutes=duration_min),
                notes=notes,
            )
        if not session.annotations.exists():
            markers = ANNOTATIONS.get((email, exercise.name), [])
            SessionAnnotation.objects.bulk_create(
                SessionAnnotation(
                    session=session, kind=kind, offset_ms=offset_ms, text=text, author=users[email]
                )
                for kind, offset_ms, text in markers
            )

    def _ensure_analyzed_session(self, users: dict[str, User], athletes, now) -> None:
        """Rejoue la séance démo sur le vrai pipeline : ingestion → finalisation → analyse.

        Idempotent : si un run réussi existe déjà, rien n'est refait (un seed
        partiel — blocs ingérés sans run, run en échec… — est complété).

        Les transitions de statut passent par des mises à jour ciblées (le seed
        ne passe pas par les endpoints) ; l'ingestion, la finalisation et
        l'exécution du run utilisent les SERVICES RÉELS — mêmes règles qu'en
        production — exécutés SYNCHRONEMENT pour que les données de démo ne
        dépendent pas d'un worker Celery en marche (en production, le hook
        ``on_session_completed`` chaîne finalisation → run automatique via
        Celery).
        """
        email, exercise_name = ANALYZED_SESSION
        session = Session.objects.filter(
            athlete=athletes[email], exercise__name=exercise_name
        ).first()
        if session is None:
            self.stderr.write(
                self.style.WARNING(
                    f"Séance « {exercise_name} » de {email} introuvable — analyse démo ignorée."
                )
            )
            return
        if AnalysisRun.objects.filter(
            session=session, status=AnalysisRun.Status.SUCCEEDED
        ).exists():
            return

        device = self._ensure_demo_device(users[email])

        if not session.data_blocks.exists():
            # Appareil + canaux déclarés (invariant « appareils == canaux »).
            SessionDevice.objects.get_or_create(
                session=session, device=device, defaults={"role": SessionDevice.Role.PRIMARY}
            )
            muscles = {
                m.code: m for m in Muscle.objects.filter(code__in=[c for _, c, _ in DEMO_CHANNELS])
            }
            missing = [code for _, code, _ in DEMO_CHANNELS if code not in muscles]
            if missing:
                raise CommandError(
                    f"Muscles « {', '.join(missing)} » absents de la bibliothèque "
                    "seedée (migration exercises 0003) — analyse démo impossible."
                )
            for channel_id, muscle_code, side in DEMO_CHANNELS:
                SessionChannel.objects.get_or_create(
                    session=session,
                    device=device,
                    channel_id=channel_id,
                    defaults={
                        "data_type": SessionChannel.DataType.EMG_RAW,
                        "muscle": muscles[muscle_code],
                        "side": side,
                    },
                )
            # L'ingestion exige le statut « recording » (pas d'auto-démarrage —
            # même règle que l'API) ; la séance seedée est créée terminée, on la
            # ramène donc en enregistrement pour rejouer l'acquisition.
            if session.status != Session.Status.RECORDING:
                Session.objects.filter(pk=session.pk).update(status=Session.Status.RECORDING)
                session.refresh_from_db()
            report = ingest_block(session, self._demo_blocks(session, device, now), users[email])
            if report["rejected"]:
                raise CommandError(f"Ingestion démo rejetée : {report['rejected']}")

        # Retour au statut « completed » (en production : POST /complete/ + chaîne
        # Celery — rejouée ci-dessous en synchrone). ``ended_at`` est déjà posé
        # par ``_ensure_session`` ; on le recalcule seulement s'il est manquant.
        if session.status != Session.Status.COMPLETED:
            ended_at = session.ended_at or (session.started_at + timedelta(minutes=50))
            Session.objects.filter(pk=session.pk).update(
                status=Session.Status.COMPLETED, ended_at=ended_at
            )
            session.refresh_from_db()

        # Finalisation + run automatique : mêmes services que la tâche Celery.
        finalize_session(session)
        run = AnalysisRun.objects.create(
            session=session,
            status=AnalysisRun.Status.PENDING,
            algorithm_version=ALGORITHM_VERSION,
            params={},
            triggered_by=AnalysisRun.TriggeredBy.AUTO,
        )
        execute_run(run)
        record_run_completion(run)
        if run.status != AnalysisRun.Status.SUCCEEDED:
            raise CommandError(f"Analyse démo en échec sur la séance {session.pk} : {run.error}")

    def _ensure_demo_device(self, owner: User) -> Device:
        """Capteur démo : modèle du catalogue (capacités EMG) + numéro de série stable."""
        model, _created = DeviceModel.objects.get_or_create(
            manufacturer="EMG Labs",
            name="FlexiPatch 8",
            defaults={
                "protocol_version": 1,
                "connection_types": ["ble"],
                "capabilities": {
                    "emg_channels_max": 8,
                    "imu": False,
                    "sample_rates": [250, 500, 1000],
                    "resolution_bits": 16,
                },
            },
        )
        device, _created = Device.objects.get_or_create(
            device_model=model,
            serial_number="FP8-000142",
            defaults={
                "owner": owner,
                "name": "FlexiPatch Camille",
                "firmware_version": "1.4.2",
            },
        )
        return device

    def _demo_blocks(self, session: Session, device: Device, now) -> list[dict]:
        """Blocs du protocole v1.0 DÉTERMINISTES (mêmes entrées → même checksum).

        ``acquisition_timestamp`` suit le démarrage de la séance (les annotations
        sont indexées sur ce repère) ; ``client_sent_at`` est l'instant du seed —
        le seed joue le rôle d'un client qui rejoue une ancienne séance, et
        l'estimation du décalage d'horloge en sort avec une valeur réaliste.
        """
        started_at = session.started_at or now
        blocks = []
        for seq in range(DEMO_N_BLOCKS):
            blocks.append(
                {
                    "protocol_version": "1.0",
                    "session_id": str(session.pk),
                    "device_id": str(device.pk),
                    "sequence_number": seq,
                    "acquisition_timestamp": _iso(
                        started_at
                        + timedelta(seconds=seq * DEMO_SAMPLES_PER_BLOCK / DEMO_SAMPLE_RATE)
                    ),
                    "client_sent_at": _iso(now),
                    "sample_rate": DEMO_SAMPLE_RATE,
                    "data_type": SessionChannel.DataType.EMG_RAW,
                    "channels": [
                        {
                            "channel_id": f"ch_{channel_id:02d}",
                            "units": "raw",
                            "samples": _demo_emg_samples(seq, channel_id),
                        }
                        for channel_id, _code, _side in DEMO_CHANNELS
                    ],
                }
            )
        return blocks

    # --- Résumé -----------------------------------------------------------------------

    def _print_summary(
        self,
        users: dict[str, User],
        athletes: dict[str, AthleteProfile],
        coaches: dict[str, CoachProfile],
        team: Team,
    ) -> None:
        out = self.stdout.write
        out("")
        out(self.style.SUCCESS(f"Seed démo terminé — mot de passe commun : {DEMO_PASSWORD}"))
        out("")
        out(f"{'EMAIL':<32} {'NOM':<18} PROFILS")
        out("-" * 100)
        for email, user in users.items():
            profiles: list[str] = []
            if email in athletes:
                profiles.append(f"Sportif — {athletes[email].sport}")
            if email in coaches:
                profiles.append(f"Coach — {coaches[email].organization_name}")
            for membership in TeamMembership.objects.filter(
                user=user, status__in=("active", "pending")
            ):
                suffix = ", invitation en attente" if membership.status == "pending" else ""
                profiles.append(f"{membership.team.name} ({membership.role}{suffix})")
            full_name = f"{user.first_name} {user.last_name}".strip() or "—"
            out(f"{email:<32} {full_name:<18} {' ; '.join(profiles) or '—'}")
        out("")
        out(
            f"Équipe : {team.name} — {TeamMembership.objects.filter(team=team, status='active').count()} membres actifs"
        )
        out(
            f"Partages actifs : {AccessGrant.objects.filter(status='active').count()} | "
            f"Plans d'entraînement : {Workout.objects.count()} | Séances : {Session.objects.count()}"
        )
        out(
            "Séances analysées : "
            f"{AnalysisRun.objects.filter(status=AnalysisRun.Status.SUCCEEDED).count()}"
        )
