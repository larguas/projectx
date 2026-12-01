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
- dont 15 séances ANALYSÉES sur le vrai pipeline (3 par sportif, réparties sur
  ~28 jours : capteur + canaux L/R déclarés, blocs du protocole v1.0 ingérés,
  finalisation et run d'analyse réussi) — les données qui alimentent le
  tableau de bord F13 (tendance, activité quotidienne, carte musculaire avec
  asymétries gauche/droite). La séance Bench Press de Camille est celle exigée
  par le critère E2E de la feature 11.

Idempotent : relancer la commande ne duplique rien (recherche sur les clés
métier avant création ; une séance déjà analysée — run ``succeeded`` présent —
n'est jamais rejouée). Le mot de passe est ``larguas`` pour TOUS les comptes
de démo — il est réappliqué à chaque exécution. À n'utiliser que dans un
environnement de test, jamais en production.

Lancement : ``make seed`` ou ``uv run python manage.py seed_demo_data``.
"""

import zlib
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
from apps.subscriptions.services import SubscriptionsServiceError, ensure_coach_subscription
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
# Les séances ANALYSÉES figurent ici (statut completed) ET dans ``ANALYZED_SESSIONS``
# ci-dessous avec le même (email, exercice, plan) et les mêmes ``days_ago``.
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
    (
        "camille.dubois@example.com",
        "Lateral Raise",
        "Renforcement haut du corps",
        "completed",
        10,
        35,
        "mobile",
        "",
    ),
    # Accessoire hors plan : force de préhension (raquette) — avant-bras.
    (
        "camille.dubois@example.com",
        "Bicep Curl",
        None,
        "completed",
        18,
        25,
        "pc",
        "Accessoire avant-bras : force de préhension raquette.",
    ),
    ("marcus.weber@example.com", "Squat", "Jambes & fessiers", "completed", 3, 55, "mobile", ""),
    (
        "marcus.weber@example.com",
        "Leg Press",
        "Jambes & fessiers",
        "completed",
        17,
        45,
        "mobile",
        "",
    ),
    # Séance vélo hors plan : efforts courts répétés (exercice global de cyclisme).
    (
        "marcus.weber@example.com",
        "Cycling Sprint",
        None,
        "completed",
        9,
        30,
        "mobile",
        "Efforts répétés sur vélo : surveillance du tibial antérieur (flexion dorsale).",
    ),
    ("thomas.leclerc@example.com", "Deadlift", "Full body force", "completed", 5, 60, "pc", ""),
    (
        "thomas.leclerc@example.com",
        "Push-Up",
        "Full body force",
        "completed",
        11,
        30,
        "mobile",
        "",
    ),
    ("thomas.leclerc@example.com", "Leg Curl", "Full body force", "completed", 21, 40, "pc", ""),
    ("amina.toure@example.com", "Plank", None, "completed", 2, 30, "mobile", ""),
    # Amina n'a pas de plan seedé : séances ponctuelles hors plan (natation).
    ("amina.toure@example.com", "Pull-Up", None, "completed", 7, 35, "pc", ""),
    ("amina.toure@example.com", "Shoulder Press", None, "completed", 15, 40, "mobile", ""),
    (
        "sofia.rossi@example.com",
        "Plank",
        "Gainage & jambes",
        "completed",
        6,
        25,
        "mobile",
        "",
    ),
    (
        "sofia.rossi@example.com",
        "Deadlift",
        "Gainage & jambes",
        "completed",
        13,
        40,
        "pc",
        "Renforcement chaîne postérieure : prévention genou.",
    ),
    (
        "sofia.rossi@example.com",
        "Calf Raise",
        "Gainage & jambes",
        "completed",
        2,
        20,
        "mobile",
        "",
    ),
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

# --- Séances analysées (pipeline d'acquisition rejoué en synchrone) ---------------------
# Chaque spec est rejouée sur le VRAI pipeline : capteur + canaux déclarés, blocs du
# protocole v1.0 ingérés via ``ingest_block``, finalisation (fichiers bruts consolidés)
# et run d'analyse réussi — dont la séance Bench Press de Camille, exigée par le critère
# E2E de la feature 11. Ensemble : 3 séances analysées PAR SPORTIF réparties sur ~28
# jours (fenêtre 30 j du bloc muscles + 14 jours de ``daily_activity``), couvrant les
# 10 groupes musculaires au global, avec des exercices cohérents avec le sport et les
# plans d'entraînement seedés ci-dessus.
#
# (email sportif, exercice, plan ou None, muscle principal, il y a N jours, n_blocks,
#  profil d'enveloppe, amplitude pic en unités brutes)
#
# Profils d'enveloppe (voir ``_activation``) :
# - ``bursts:a-b,c-d`` : bursts explicites en secondes — la Bench Press de Camille est
#   alignée sur ses annotations (séries 0–45 s et 60–105 s, 12 blocs = 120 s) ;
# - ``sets:N`` : N séries réparties uniformément sur la fenêtre d'acquisition ;
# - ``hold`` : tenue isométrique soutenue (Plank), avec léger déclin de fatigue ;
# - ``sprints`` : efforts courts répétés (Cycling Sprint : 3 × ~15 s).
#
# Le muscle principal est celui déclaré sur les canaux de la séance. Tous sont
# latéralisés → 2 canaux L/R par séance (aliments ``muscles[].sides`` et l'asymétrie
# du bloc muscles du dashboard). Choix documenté : ``SessionChannel.side`` n'accepte
# PAS null (défaut ``"na"``) — pour un muscle médian (ex. rectus_abdominis), on
# déclarerait donc UN seul canal avec ``side="na"`` (sides {left: null, right: null}
# dans le dashboard) ou, plus parlant, un muscle latéralisé pertinent de l'exercice
# (ex. external_oblique pour Plank — c'est le choix retenu ici).
ANALYZED_SESSIONS = [
    # Camille Dubois — tennis, droite dominante.
    (
        "camille.dubois@example.com",
        "Bench Press",
        "Renforcement haut du corps",
        "pectoralis_major",
        4,
        12,
        "bursts:0-45,60-105",
        4800,
    ),
    (
        "camille.dubois@example.com",
        "Lateral Raise",
        "Renforcement haut du corps",
        "deltoid",
        10,
        8,
        "sets:3",
        3000,
    ),
    # Accessoire hors plan : force de préhension (raquette) — avant-bras.
    ("camille.dubois@example.com", "Bicep Curl", None, "forearm_flexors", 18, 8, "sets:3", 2600),
    # Marcus Weber — cyclisme, droite dominante.
    (
        "marcus.weber@example.com",
        "Squat",
        "Jambes & fessiers",
        "gluteus_maximus",
        3,
        8,
        "sets:5",
        5200,
    ),
    # Le tibial antérieur n'est lié à aucun exercice de la bibliothèque (migration
    # exercises 0003 : « utilisés par les setups/canaux qui référencent Muscle
    # directement ») — le canal référence donc le muscle directement, ce qui est le
    # chemin prévu. Surveillance du compartiment antérieur du tibia en pédalage.
    (
        "marcus.weber@example.com",
        "Cycling Sprint",
        None,
        "tibialis_anterior",
        9,
        8,
        "sprints",
        2400,
    ),
    (
        "marcus.weber@example.com",
        "Leg Press",
        "Jambes & fessiers",
        "vastus_lateralis",
        17,
        8,
        "sets:3",
        4600,
    ),
    # Sofia Rossi — course à pied, GAUCHE dominante.
    (
        "sofia.rossi@example.com",
        "Plank",
        "Gainage & jambes",
        "external_oblique",
        6,
        8,
        "hold",
        3000,
    ),
    (
        "sofia.rossi@example.com",
        "Deadlift",
        "Gainage & jambes",
        "gluteus_maximus",
        13,
        8,
        "sets:3",
        4200,
    ),
    (
        "sofia.rossi@example.com",
        "Calf Raise",
        "Gainage & jambes",
        "gastrocnemius",
        2,
        8,
        "sets:4",
        2800,
    ),
    # Thomas Leclerc — rugby, droite dominante.
    (
        "thomas.leclerc@example.com",
        "Deadlift",
        "Full body force",
        "erector_spinae",
        5,
        8,
        "sets:4",
        5600,
    ),
    (
        "thomas.leclerc@example.com",
        "Push-Up",
        "Full body force",
        "triceps_brachii",
        11,
        8,
        "sets:4",
        3400,
    ),
    (
        "thomas.leclerc@example.com",
        "Leg Curl",
        "Full body force",
        "biceps_femoris",
        21,
        8,
        "sets:3",
        3600,
    ),
    # Amina Touré — natation, GAUCHE dominante (pas de plan seedé : séances hors plan).
    ("amina.toure@example.com", "Pull-Up", None, "latissimus_dorsi", 7, 8, "sets:3", 4200),
    ("amina.toure@example.com", "Shoulder Press", None, "deltoid", 15, 8, "sets:3", 3600),
    ("amina.toure@example.com", "Plank", None, "external_oblique", 2, 8, "hold", 2800),
]

#: Blocs du protocole v1.0 : 5 000 échantillons à 500 Hz (10 s) par bloc.
#: 5 000 = ``INGEST_MAX_SAMPLES_PER_BLOCK`` ; n_blocks ≤ 20 (blocs/requête).
DEMO_SAMPLE_RATE = 500.0
DEMO_SAMPLES_PER_BLOCK = 5_000

# Capteur démo PAR SPORTIF analysé : même modèle partagé (« FlexiPatch 8 », 8 canaux —
# 2 canaux/séance), numéros de série STABLES et distincts (idempotence du re-seed).
# ``FP8-000142`` est conservé : c'est le capteur créé par la première version du seed.
DEMO_DEVICE_SERIALS = {
    "camille.dubois@example.com": "FP8-000142",
    "marcus.weber@example.com": "FP8-000217",
    "sofia.rossi@example.com": "FP8-000356",
    "thomas.leclerc@example.com": "FP8-000489",
    "amina.toure@example.com": "FP8-000523",
}

# Atténuation de l'amplitude du côté NON dominant (5–20 %) — constante stable par
# sportif (jamais l'horloge murale) : c'est elle qui rend les cartes d'équilibre
# parlantes (asymétrie gauche/droite en faveur du côté dominant du profil).
SIDE_ASYMMETRY = {
    "camille.dubois@example.com": 0.15,
    "marcus.weber@example.com": 0.08,
    "sofia.rossi@example.com": 0.18,
    "thomas.leclerc@example.com": 0.06,
    "amina.toure@example.com": 0.12,
}


def _iso(value: datetime) -> str:
    """Instant → ISO-8601 UTC à la milliseconde (format des blocs du protocole)."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _burst_list(profile: str, total_s: float) -> list[tuple[float, float]]:
    """Bursts d'activation ``(début, fin)`` en secondes sur ``[0, total_s]``.

    - ``bursts:a-b,c-d`` : bursts explicites (alignés sur les annotations de la
      séance Bench Press de Camille — séries 0–45 s et 60–105 s) ;
    - ``hold`` : une seule tenue isométrique (marges de repos aux deux bouts) ;
    - ``sprints`` : 3 efforts courts (~15 s) avec récupération entre chaque ;
    - ``sets:N`` (défaut ``sets:3``) : N séries réparties uniformément, repos
      plus court quand les séries se multiplient (ex. 5 × 5 au squat).
    """
    if profile.startswith("bursts:"):
        bursts = []
        for part in profile[len("bursts:") :].split(","):
            start_s, end_s = part.split("-")
            bursts.append((float(start_s), float(end_s)))
        return bursts
    if profile == "hold":
        return [(5.0, total_s - 6.0)]
    if profile == "sprints":
        n_sprints, sprint_s, warmup_s = 3, 15.0, 5.0
        rest_s = (total_s - 2 * warmup_s - n_sprints * sprint_s) / (n_sprints - 1)
        return [
            (warmup_s + i * (sprint_s + rest_s), warmup_s + i * (sprint_s + rest_s) + sprint_s)
            for i in range(n_sprints)
        ]
    n_sets = int(profile.split(":", 1)[1]) if ":" in profile else 3
    margin_s = 4.0
    usable = total_s - 2 * margin_s
    rest_s = max(6.0, usable * (0.15 if n_sets <= 3 else 0.12))
    set_s = (usable - (n_sets - 1) * rest_s) / n_sets
    return [
        (margin_s + i * (set_s + rest_s), margin_s + i * (set_s + rest_s) + set_s)
        for i in range(n_sets)
    ]


def _activation(t: float, total_s: float, profile: str) -> float:
    """Enveloppe d'activation à l'instant ``t`` : niveau dans ``[0, 1]``.

    Rampes de 1 s aux bornes de chaque burst (même forme que l'enveloppe Bench
    Press d'origine). ``hold`` ajoute un léger déclin de fatigue (1.0 → 0.85)
    sur la durée de la tenue. Fonction PURE — mêmes entrées, même sortie.
    """
    bursts = _burst_list(profile, total_s)
    value = 0.0
    for start, end in bursts:
        if t < start or t > end:
            continue
        if t < start + 1.0:
            level = t - start
        elif t > end - 1.0:
            level = max(end - t, 0.0)
        else:
            level = 1.0
        value = max(value, level)
    if profile == "hold" and value > 0.0:
        start, end = bursts[0]
        progress = min(max((t - start) / max(end - start, 1e-9), 0.0), 1.0)
        value *= 1.0 - 0.15 * progress
    return value


def _lcg_seed(athlete_index: int, exercise_name: str, channel_id: int) -> int:
    """Graine LCG dérivée d'entrées STABLES : index du sportif dans ``ATHLETES``,
    nom d'exercice et numéro de canal (``zlib.crc32`` — déterministe entre
    processus et machines, contrairement au ``hash()`` salé de Python). Jamais
    l'horloge murale : mêmes entrées → mêmes échantillons → même checksum.
    """
    key = f"{athlete_index}:{exercise_name}:ch{channel_id}".encode()
    return zlib.crc32(key) % 2**32


def _emg_samples(
    seq: int, seed_base: int, total_s: float, profile: str, amplitude: float
) -> list[float]:
    """Signal EMG DÉTERMINISTE du bloc ``seq`` (10 s à 500 Hz).

    Bruit LCG filtré passe-bas du premier ordre (forme d'un EMG de surface) :
    repos bas (~±120 unités brutes) et activation pendant les bursts
    (~±``amplitude`` — loin de la pleine échelle ADC ±32 768, donc pas de
    saturation). ``amplitude`` est déjà ajustée par côté (asymétrie du profil
    sportif) : le signal de chaque canal en est la seule variable.
    """
    t0 = seq * (DEMO_SAMPLES_PER_BLOCK / DEMO_SAMPLE_RATE)
    state = (seed_base + 7919 * seq) % 2**32
    filtered = 0.0
    samples = []
    for i in range(DEMO_SAMPLES_PER_BLOCK):
        t = t0 + i / DEMO_SAMPLE_RATE
        state = (state * 1664525 + 1013904223) % 2**32
        noise = (state & 0x7FFFFFFF) / 2**30 - 1.0
        filtered += 0.25 * (noise - filtered)
        level = _activation(t, total_s, profile)
        samples.append(round((120.0 + level * amplitude) * filtered, 3))
    return samples


class Command(BaseCommand):
    help = (
        "Seed de données démo : utilisateurs, profils, équipe, partages, plans et séances, "
        "dont 15 séances analysées sur le vrai pipeline (ingestion → finalisation → "
        "run d'analyse) — 3 par sportif pour alimenter le tableau de bord."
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
        # Un coach n'a accès à son espace Coach que s'il est abonné : on
        # garantit l'abonnement Coach actif de chaque coach démo.
        for email in coaches:
            try:
                ensure_coach_subscription(users[email], now)
            except SubscriptionsServiceError as exc:
                raise CommandError(exc.message) from exc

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

        # Séances analysées : à exécuter APRÈS le seed des séances (chaque spec
        # reprend la séance correspondante créée ci-dessus). L'index du sportif
        # dans ``ATHLETES`` est une entrée STABLE de la graine LCG du signal.
        athlete_index = {row[0]: i for i, row in enumerate(ATHLETES)}
        for spec in ANALYZED_SESSIONS:
            self._ensure_analyzed(spec, users, athletes, workouts, athlete_index, now)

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
            # ``created_at`` (auto_now_add) est décalé pour coller à la séance :
            # les fenêtres du dashboard (compteurs 7/30/90 j, tendance,
            # comparaison période sur période) comptent les séances par date de
            # CRÉATION — sans ce décalage, toutes les séances seedées tomberaient
            # dans chaque fenêtre et ``daily_activity`` (calculée sur
            # ``started_at``) ne collerait plus au graphique de tendance.
            if status == "cancelled":
                created_at = now - timedelta(days=days_ago)
            else:
                created_at = started_at - timedelta(minutes=5)
            Session.objects.filter(pk=session.pk).update(created_at=created_at)
        if not session.annotations.exists():
            markers = ANNOTATIONS.get((email, exercise.name), [])
            SessionAnnotation.objects.bulk_create(
                SessionAnnotation(
                    session=session, kind=kind, offset_ms=offset_ms, text=text, author=users[email]
                )
                for kind, offset_ms, text in markers
            )

    def _ensure_analyzed(
        self,
        spec: tuple[str, str, str | None, str, int, int, str, float],
        users: dict[str, User],
        athletes: dict[str, AthleteProfile],
        workouts: dict[tuple[str, str], Workout],
        athlete_index: dict[str, int],
        now,
    ) -> None:
        """Rejoue une spec de ``ANALYZED_SESSIONS`` sur le vrai pipeline :
        ingestion → finalisation → run d'analyse réussi.

        Idempotent : si un run réussi existe déjà, rien n'est refait (un seed
        partiel — blocs ingérés sans run, run en échec… — est complété).

        Les transitions de statut passent par des mises à jour ciblées (le seed
        ne passe pas par les endpoints) ; l'ingestion, la finalisation et
        l'exécution du run utilisent les SERVICES RÉELS — mêmes règles qu'en
        production — exécutés SYNCHRONEMENT pour que les données de démo ne
        dépendent pas d'un worker Celery en marche (en production, le hook
        ``on_session_completed`` chaîne finalisation → run automatique via
        Celery). La séance est retrouvée par sa clé métier EXACTE (athlète +
        exercice + plan) pour ne jamais reprendre une séance étrangère.
        """
        email, exercise_name, workout_name, muscle_code, _, n_blocks, profile, amplitude = spec
        athlete = athletes[email]
        qs = Session.objects.filter(athlete=athlete, exercise__name=exercise_name)
        if workout_name is None:
            qs = qs.filter(workout__isnull=True)
        else:
            qs = qs.filter(workout=workouts[(email, workout_name)])
        session = qs.first()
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
            muscle = Muscle.objects.filter(code=muscle_code).first()
            if muscle is None:
                raise CommandError(
                    f"Muscle « {muscle_code} » absent de la bibliothèque seedée "
                    "(migration exercises 0003) — analyse démo impossible."
                )
            # Muscle latéralisé → 2 canaux : ch1 = côté dominant (amplitude
            # pleine), ch2 = l'autre côté (atténué par ``SIDE_ASYMMETRY``).
            dominant = athlete.dominant_side
            sides = [dominant, "left" if dominant == "right" else "right"]
            for channel_id, side in enumerate(sides, start=1):
                SessionChannel.objects.get_or_create(
                    session=session,
                    device=device,
                    channel_id=channel_id,
                    defaults={
                        "data_type": SessionChannel.DataType.EMG_RAW,
                        "muscle": muscle,
                        "side": side,
                    },
                )
            # L'ingestion exige le statut « recording » (pas d'auto-démarrage —
            # même règle que l'API) ; la séance seedée est créée terminée, on la
            # ramène donc en enregistrement pour rejouer l'acquisition.
            if session.status != Session.Status.RECORDING:
                Session.objects.filter(pk=session.pk).update(status=Session.Status.RECORDING)
                session.refresh_from_db()
            report = ingest_block(
                session,
                self._demo_blocks(
                    session,
                    device,
                    athlete_index[email],
                    exercise_name,
                    n_blocks,
                    profile,
                    amplitude,
                    now,
                ),
                users[email],
            )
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
        """Capteur démo du sportif : modèle partagé « FlexiPatch 8 » (8 canaux),
        numéro de série STABLE par propriétaire (``DEMO_DEVICE_SERIALS``)."""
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
            serial_number=DEMO_DEVICE_SERIALS[owner.email],
            defaults={
                "owner": owner,
                "name": f"FlexiPatch {owner.first_name}",
                "firmware_version": "1.4.2",
            },
        )
        return device

    def _demo_blocks(
        self,
        session: Session,
        device: Device,
        athlete_index: int,
        exercise_name: str,
        n_blocks: int,
        profile: str,
        amplitude: float,
        now,
    ) -> list[dict]:
        """Blocs du protocole v1.0 DÉTERMINISTES (mêmes entrées → même checksum).

        ``acquisition_timestamp`` suit le démarrage de la séance (les annotations
        sont indexées sur ce repère) ; ``client_sent_at`` est l'instant du seed —
        le seed joue le rôle d'un client qui rejoue une ancienne séance, et
        l'estimation du décalage d'horloge en sort avec une valeur réaliste.

        Chaque canal a sa propre graine LCG (index sportif + exercice + canal)
        et son amplitude ajustée par côté : pleine sur le côté dominant,
        atténuée par ``SIDE_ASYMMETRY`` sur l'autre — c'est ce qui crée
        l'asymétrie gauche/droite de la carte musculaire du dashboard F13.
        """
        email = session.athlete.user.email
        started_at = session.started_at or now
        total_s = n_blocks * DEMO_SAMPLES_PER_BLOCK / DEMO_SAMPLE_RATE
        dominant = session.athlete.dominant_side
        asymmetry = SIDE_ASYMMETRY[email]
        channel_specs: list[tuple[int, float]] = []
        for channel in session.channels.all():
            level = amplitude if channel.side == dominant else amplitude * (1.0 - asymmetry)
            channel_specs.append((channel.channel_id, level))
        blocks = []
        for seq in range(n_blocks):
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
                            "samples": _emg_samples(
                                seq,
                                _lcg_seed(athlete_index, exercise_name, channel_id),
                                total_s,
                                profile,
                                channel_amplitude,
                            ),
                        }
                        for channel_id, channel_amplitude in channel_specs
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
