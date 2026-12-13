#!/usr/bin/env python3
"""Seed de données de démonstration (F02).

Crée, via l'**API publique** du backend et ``manage.py shell`` (uniquement
pour marquer les e-mails vérifiés en dev — sans modifier le code du
backend), un environnement de démo minimal et réaliste :

- un utilisateur sportif + son profil sportif ;
- un deuxième utilisateur sportif + son profil sportif (F16 : le coach démo a
  plusieurs sportifs — sport et placement différents pour montrer les écrans
  multi-sportifs) ;
- un utilisateur coach + son profil coach ;
- une autorisation coach → sportif par sportif, avec les scopes de lecture
  (acceptée) ;
- pour chaque sportif : un capteur ``prototype_v1`` et un placement
  (cyclisme : 6 canaux rectus fémoral / grand fessier / gastrocnémien gauche +
  droite ; haltérophilie : 4 canaux biceps / triceps gauche + droite) ;
- des séances terminées ET analysées (route dev-only du simulateur), notées
  « Séance de démonstration » / « Séance de démonstration 2 » avec rotation
  des exercices propres à chaque sport ;
- pour chaque sportif, le suivi du poids de corps (feature 15) : plan
  (objectif + fréquence) et pesées hebdomadaires/bimensuelles réalistes —
  Awa « perd vers 71 kg » (dernière pesée il y a 7 jours → check-in DÛ),
  Lucas « prend vers 86 kg » (dernière pesée il y a 2 jours → à jour) ;
- pour chaque sportif, les mensurations corporelles (feature 17) : séances
  datées (~toutes les 3 semaines) sur les 9 points du catalogue — Awa
  « resserre la taille » (87,5 → 84 cm), Lucas « prend du tour de volume »
  (biceps 38,5 → 40 cm).

Garanties :
- **idempotent** : relancer ne duplique rien (recherche par e-mail, nom
  d'organisation, numéro de série, nom de setup) ; les lots datés
  RELATIVEMENT à aujourd'hui (séances démo, pesées, mensurations) sont
  **remplacés** (l'ancien lot est supprimé avant la nouvelle génération —
  sinon un run la veille créait un lot décalé d'un jour) ;
- **refusé hors dev** : si les réglages du backend ne sont pas ceux de
  développement (``DEBUG`` + module ``config.settings.development``), le
  script s'arrête avant toute écriture ;
- chaque étape dont la feature backend manque est **ignorée avec un message
  explicite** (ex. séances via le simulateur, feature 07).

Les mots de passe de démo ne sont affichés qu'en fin d'exécution réussie
(environnement de développement uniquement — refusé sinon).

Usage : ``make demo-data`` depuis ``frontend/``.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, timedelta
from pathlib import Path

# --- Constantes de démo --------------------------------------------------------

FRONTEND_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = FRONTEND_DIR.parent / "backend"

API_BASE = os.environ.get("SEED_API_BASE", "http://127.0.0.1:8000").rstrip("/")

DEMO_COACH_EMAIL = "coach@demo.local"
DEMO_COACH_PASSWORD = "Demo-Coach-2026"
COACH_ORGANIZATION = "Cabinet Démo EMG"
# Scopes de lecture accordés au coach (feature 03 du backend) — identiques pour
# tous les sportifs de la démo.
GRANT_SCOPES = [
    "sessions:read",
    "analytics:read",
    "reports:read",
    "devices:read",
    "setups:read",
]

# Un sportif de démonstration : compte, profil, capteur, placement et lot de
# séances. Les codes musculaires doivent exister dans le catalogue backend
# (migration ``exercises.0003_seed_library_v1``) ; les noms d'exercices sont
# validés par la route du simulateur contre la bibliothèque globale (les
# exercices de cyclisme proviennent de ``exercises.0004_seed_cycling_exercises``).
DEMO_ATHLETES: list[dict] = [
    {
        "email": "athlete@demo.local",
        "password": "Demo-Sportif-2026",
        "first_name": "Awa",
        "last_name": "Sportive",
        "profile": {
            "date_of_birth": "1992-05-14",
            "sex": "male",
            "height_cm": 178,
            # Pas de weight_kg ici : le poids du profil est synchronisé depuis
            # les pesées (bloc « weight » ci-dessous) — une saisie du profil
            # créerait une pesée du jour et ferait disparaître le check-in dû.
            "dominant_side": "right",
            "sport": "cyclisme",
        },
        "device_serial": "EMG-DEMO-0001",
        "device_name": "Capteur de démo",
        # Placement de cyclisme : 6 canaux sur les muscles principaux (gauche + droite).
        "setup_name": "Placement démo",
        "channels": [
            (1, "rectus_femoris", "left"),
            (2, "rectus_femoris", "right"),
            (3, "gluteus_maximus", "left"),
            (4, "gluteus_maximus", "right"),
            (5, "gastrocnemius", "left"),
            (6, "gastrocnemius", "right"),
        ],
        # Lot de séances démo : la note sert à reconnaître le lot pour l'effacer
        # au run suivant (idempotence : le lot est remplacé, pas dupliqué).
        "sim": {
            "count": 14,
            "span_days": 90,
            "notes": "Séance de démonstration",
            "exercise_names": ["Cycling Endurance", "Cycling Sprint", "Hill Climb"],
        },
        # Suivi pondéral (feature 15) : perte vers l'objectif 71 kg, pesée
        # hebdomadaire — la dernière remonte à 7 jours : le check-in est DÛ
        # (état « invitation à peser » visible sur la démo).
        "weight": {
            "plan": {"target_weight_kg": "71.00", "frequency": "weekly"},
            "entries": [
                (70, "74.2", ""),
                (63, "74.0", ""),
                (56, "73.6", ""),
                (49, "73.8", "Rétention post-voyage"),
                (42, "73.1", ""),
                (35, "72.9", ""),
                (28, "72.6", ""),
                (21, "72.8", ""),
                (14, "72.3", ""),
                (7, "72.0", "Matin, à jeun"),
            ],
        },
        # Mensurations (feature 17) : relevés ~toutes les 3 semaines sur les
        # points du catalogue — la taille resserre avec la perte de poids
        # (87,5 → 84 cm), le reste se stabilise. Les points des MEMBRES sont
        # bilatéraux : une valeur PAR côté (clés `code:side`) ; Awa est droite
        # dominante → droite légèrement plus forte que gauche.
        "measurements": [
            (
                70,
                {
                    "neck": "39.0",
                    "chest": "101.5",
                    "waist": "87.5",
                    "biceps:right": "33.5",
                    "biceps:left": "33.0",
                    "forearm:right": "28.0",
                    "forearm:left": "27.5",
                    "thigh:right": "55.5",
                    "thigh:left": "55.0",
                    "wrist:right": "17.5",
                    "wrist:left": "17.0",
                    "hip": "97.0",
                    "calf:right": "37.5",
                    "calf:left": "37.0",
                },
                "Prise de mesures initiale",
            ),
            (
                49,
                {
                    "neck": "38.5",
                    "chest": "101.0",
                    "waist": "86.0",
                    "biceps:right": "33.0",
                    "biceps:left": "32.5",
                    "thigh:right": "55.0",
                    "thigh:left": "54.5",
                },
                "",
            ),
            (
                28,
                {
                    "neck": "38.5",
                    "chest": "101.5",
                    "waist": "85.0",
                    "biceps:right": "33.5",
                    "biceps:left": "33.0",
                    "forearm:right": "28.0",
                    "forearm:left": "27.5",
                    "thigh:right": "55.5",
                    "thigh:left": "55.0",
                    "wrist:right": "17.5",
                    "wrist:left": "17.0",
                    "hip": "96.5",
                    "calf:right": "37.5",
                    "calf:left": "37.0",
                },
                "",
            ),
            (
                7,
                {
                    "neck": "38.0",
                    "chest": "102.0",
                    "waist": "84.0",
                    "biceps:right": "34.0",
                    "biceps:left": "33.5",
                    "forearm:right": "28.5",
                    "forearm:left": "28.0",
                    "thigh:right": "56.0",
                    "thigh:left": "55.5",
                    "wrist:right": "17.5",
                    "wrist:left": "17.0",
                    "hip": "96.0",
                    "calf:right": "38.0",
                    "calf:left": "37.5",
                },
                "Après stage vélo",
            ),
        ],
    },
    {
        # F16 : deuxième sportif du même coach — sport et muscles différents
        # pour les écrans multi-sportifs (tableau de bord, comparaison).
        "email": "athlete2@demo.local",
        "password": "Demo-Sportif2-2026",
        "first_name": "Lucas",
        "last_name": "Haltérophile",
        "profile": {
            "date_of_birth": "1988-03-27",
            "sex": "male",
            "height_cm": 183,
            # Pas de weight_kg ici : synchronisé depuis les pesées (cf. Awa).
            "dominant_side": "left",
            "sport": "haltérophilie",
        },
        "device_serial": "EMG-DEMO-0002",
        "device_name": "Capteur de démo 2",
        # Placement d'haltérophilie : 4 canaux bras (gauche + droite).
        "setup_name": "Placement démo 2",
        "channels": [
            (1, "biceps_brachii", "left"),
            (2, "biceps_brachii", "right"),
            (3, "triceps_brachii", "left"),
            (4, "triceps_brachii", "right"),
        ],
        "sim": {
            "count": 10,
            "span_days": 60,
            "notes": "Séance de démonstration 2",
            "exercise_names": ["Squat", "Bench Press", "Deadlift"],
        },
        # Suivi pondéral (feature 15) : prise vers l'objectif 86 kg, pesée
        # bimensuelle — la dernière remonte à 2 jours : le check-in est À JOUR
        # (contre-état de la démo Awa).
        "weight": {
            "plan": {"target_weight_kg": "86.00", "frequency": "biweekly"},
            "entries": [
                (56, "82.5", ""),
                (42, "83.0", ""),
                (28, "83.6", ""),
                (14, "84.0", ""),
                (2, "84.3", ""),
            ],
        },
        # Mensurations (feature 17) : prise de volume régulière — biceps
        # 38,5 → 40 cm, poitrine 110 → 112,5 cm, taille stable. Membres
        # bilatéraux (clés `code:side`) : Lucas est GAUCHE dominante → gauche
        # légèrement plus forte que droite.
        "measurements": [
            (
                70,
                {
                    "neck": "40.5",
                    "chest": "110.0",
                    "waist": "84.5",
                    "biceps:left": "38.5",
                    "biceps:right": "38.0",
                    "forearm:left": "30.0",
                    "forearm:right": "29.5",
                    "thigh:left": "60.0",
                    "thigh:right": "59.5",
                    "wrist:left": "19.0",
                    "wrist:right": "18.5",
                    "hip": "99.0",
                    "calf:left": "40.0",
                    "calf:right": "39.5",
                },
                "Prise de mesures initiale",
            ),
            (
                42,
                {
                    "neck": "40.5",
                    "chest": "111.0",
                    "waist": "84.0",
                    "biceps:left": "39.0",
                    "biceps:right": "38.5",
                    "thigh:left": "60.5",
                    "thigh:right": "60.0",
                    "hip": "99.5",
                },
                "",
            ),
            (
                14,
                {
                    "neck": "41.0",
                    "chest": "112.0",
                    "waist": "83.5",
                    "biceps:left": "39.5",
                    "biceps:right": "39.0",
                    "forearm:left": "30.5",
                    "forearm:right": "30.0",
                    "thigh:left": "61.5",
                    "thigh:right": "61.0",
                    "wrist:left": "19.0",
                    "wrist:right": "18.5",
                    "hip": "100.0",
                    "calf:left": "41.0",
                    "calf:right": "40.5",
                },
                "",
            ),
            (
                2,
                {
                    "neck": "41.0",
                    "chest": "112.5",
                    "waist": "83.5",
                    "biceps:left": "40.0",
                    "biceps:right": "39.5",
                    "forearm:left": "30.5",
                    "forearm:right": "30.0",
                    "thigh:left": "62.0",
                    "thigh:right": "61.5",
                    "wrist:left": "19.0",
                    "wrist:right": "18.5",
                    "hip": "100.0",
                    "calf:left": "41.0",
                    "calf:right": "40.5",
                },
                "",
            ),
        ],
    },
]


class SeedError(RuntimeError):
    """Échec fatal du seed (message prêt à afficher)."""


# --- Journalisation -------------------------------------------------------------

def info(message: str) -> None:
    print(f"[seed] {message}", flush=True)


def die(message: str) -> None:
    print(f"[seed] ERREUR : {message}", file=sys.stderr, flush=True)
    sys.exit(1)


# --- Petit client HTTP (stdlib uniquement) ---------------------------------------

def http(
    method: str,
    path: str,
    token: str | None = None,
    body: dict | list | None = None,
    timeout: int = 30,
) -> tuple[int, object]:
    """Appel JSON vers l'API ; renvoie ``(statut, corps décodé ou None)``."""
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(API_BASE + path, data=data, method=method)
    request.add_header("Content-Type", "application/json")
    if token is not None:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read().decode("utf-8") or None
            return response.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8") or ""
        try:
            parsed: object = json.loads(raw)
        except ValueError:
            parsed = {"detail": raw}
        return exc.code, parsed
    except urllib.error.URLError as exc:
        raise SeedError(
            f"l'API ne répond pas sur {API_BASE} ({exc.reason}) — "
            "lancez d'abord 'make dev-bg'."
        ) from None


def expect(status: int, body: object, action: str) -> object:
    """Lève SeedError si la réponse est une erreur ; sinon renvoie le corps."""
    if status >= 400:
        raise SeedError(f"{action} a échoué (HTTP {status}) : {body!r}")
    return body


def list_items(payload: object) -> list[dict]:
    """Dépalettise une liste paginée DRF (``results``) ou une liste brute."""
    if isinstance(payload, dict) and "results" in payload:
        return [item for item in payload["results"] if isinstance(item, dict)]
    if isinstance(payload, list):
        return [item for item in payload if isinstance(item, dict)]
    return []


def django_shell(code: str) -> str:
    """Exécute un bout de Python dans le shell Django du backend (dev).

    Usage autorisé par F02 : marquer les e-mails vérifiés, lire les réglages et
    nettoyer l'ancien lot de séances démo (les séances analysées refusent la
    suppression API — 409 ``has_analysis_runs``), sans modifier le code du
    backend.
    """
    if not BACKEND_DIR.is_dir():
        raise SeedError(f"backend introuvable : {BACKEND_DIR}")
    proc = subprocess.run(
        ["uv", "run", "python", "manage.py", "shell", "-c", code],
        cwd=BACKEND_DIR,
        capture_output=True,
        text=True,
        timeout=180,
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip()
        raise SeedError(f"manage.py shell a échoué :\n{detail}")
    return proc.stdout


# --- Garde-fou configuration de développement ------------------------------------

def require_dev_config() -> None:
    """Refuse de tourner si le backend n'est pas en configuration de dev."""
    code = (
        "import os\n"
        "from django.conf import settings\n"
        "print('DEBUG=' + str(settings.DEBUG))\n"
        "print('MODULE=' + os.environ.get('DJANGO_SETTINGS_MODULE', ''))\n"
    )
    try:
        out = django_shell(code)
    except SeedError as exc:
        die(str(exc))
    values = dict(
        line.split("=", 1)
        for line in out.strip().splitlines()
        if line.startswith(("DEBUG=", "MODULE="))
    )
    is_dev = (
        values.get("DEBUG") == "True"
        and values.get("MODULE", "").endswith(".development")
    )
    if not is_dev:
        die(
            "les réglages du backend ne sont pas ceux de développement "
            f"(DEBUG={values.get('DEBUG')!r}, "
            f"settings={values.get('MODULE')!r}) — seed refusé."
        )
    info(f"configuration de dev confirmée (module {values['MODULE']}).")


# --- Utilisateurs -----------------------------------------------------------------

def login(email: str, password: str) -> str | None:
    """Renvoie le jeton d'accès, ou None si l'authentification échoue."""
    status, body = http(
        "POST", "/api/v1/auth/login/", body={"email": email, "password": password}
    )
    if status == 200 and isinstance(body, dict) and "access" in body:
        return str(body["access"])
    return None


def ensure_user(email: str, password: str, first_name: str, last_name: str) -> str:
    """S'assure que l'utilisateur existe (inscription si besoin) ; renvoie le jeton."""
    token = login(email, password)
    if token is not None:
        info(f"utilisateur {email} : déjà présent.")
        return token
    status, body = http(
        "POST",
        "/api/v1/auth/register/",
        body={
            "email": email,
            "password": password,
            "first_name": first_name,
            "last_name": last_name,
        },
    )
    expect(status, body, f"inscription de {email}")
    info(f"utilisateur {email} : inscrit (e-mail de vérification en attente).")
    token = login(email, password)
    if token is None:
        raise SeedError(f"connexion impossible après l'inscription de {email}.")
    return token


def verify_emails(emails: list[str]) -> None:
    """Marque les e-mails comme vérifiés via ``manage.py shell`` (dev uniquement).

    En dev le backend d'email est la console : au lieu de copier les liens des
    logs, on pose directement ``email_verified_at`` (usage autorisé par F02).
    Idempotent — n'écrit que si le champ est vide.
    """
    code = (
        "from django.utils import timezone\n"
        "from apps.accounts.models import User\n"
        f"emails = {emails!r}\n"
        "for email in emails:\n"
        "    user = User.objects.filter(email=email).first()\n"
        "    if user is None:\n"
        "        print('manquant ' + email)\n"
        "    elif user.email_verified_at is None:\n"
        "        user.email_verified_at = timezone.now()\n"
        "        user.save(update_fields=['email_verified_at'])\n"
        "        print('vérifié ' + email)\n"
        "    else:\n"
        "        print('déjà vérifié ' + email)\n"
    )
    try:
        out = django_shell(code)
    except SeedError as exc:
        die(str(exc))
    # Le shell Django imprime un bandeau de démarrage : on ne garde que les
    # lignes produites par le script.
    lines = [
        line.strip()
        for line in out.splitlines()
        if line.startswith(("vérifié ", "déjà vérifié ", "manquant "))
    ]
    if any(line.startswith("manquant") for line in lines):
        raise SeedError("un compte n'a pas été trouvé en base :\n" + "\n".join(lines))
    for line in lines:
        info(f"email : {line}")


# --- Profils ----------------------------------------------------------------------

def ensure_athlete_profile(token: str, email: str, profile_payload: dict) -> dict:
    """Profil sportif de l'utilisateur connecté (créé si absent)."""
    status, body = http("GET", "/api/v1/athletes/", token=token)
    expect(status, body, "liste des profils sportifs")
    for profile in list_items(body):
        if profile.get("email") == email:
            info(f"profil sportif {email} : déjà présent.")
            return profile
    status, body = http(
        "POST", "/api/v1/athletes/", token=token, body=profile_payload
    )
    expect(status, body, f"création du profil sportif ({email})")
    info(f"profil sportif {email} : créé.")
    return body if isinstance(body, dict) else {}


def ensure_coach_profile(token: str) -> dict:
    """Profil coach de l'utilisateur connecté (recherche par organisation)."""
    status, body = http(
        "GET",
        "/api/v1/coaches/?organization_name=" + urllib.parse.quote(COACH_ORGANIZATION),
        token=token,
    )
    expect(status, body, "annuaire des coachs")
    existing = list_items(body)
    if existing:
        info("profil coach : déjà présent.")
        return existing[0]
    status, body = http(
        "POST",
        "/api/v1/coaches/",
        token=token,
        body={"organization_name": COACH_ORGANIZATION, "bio": "Coach de démo (F02)."},
    )
    expect(status, body, "création du profil coach")
    info("profil coach : créé.")
    return body if isinstance(body, dict) else {}


# --- Partage -----------------------------------------------------------------------

def ensure_grant(athlete_token: str, coach_token: str, athlete_id: str, coach_profile: dict) -> None:
    """Autorisation coach → sportif (scopes de lecture), acceptée par le coach."""
    coach_id = coach_profile.get("id")
    if not athlete_id or not coach_id:
        raise SeedError(
            "impossible d'identifier les profils pour le grant "
            f"(athlete={athlete_id!r}, coach={coach_id!r})."
        )
    status, body = http("GET", "/api/v1/access-grants/", token=athlete_token)
    expect(status, body, "liste des autorisations")
    # Un grant révoqué ne compte pas comme « déjà présent » : le backend
    # autorise la création d'un nouveau grant pour ce bénéficiaire (le conflit
    # n'est levé que par les grants non révoqués).
    grant = next(
        (
            g
            for g in list_items(body)
            if g.get("grantee_type") == "coach"
            and g.get("grantee_coach_id") == coach_id
            and g.get("status") != "revoked"
        ),
        None,
    )
    if grant is None:
        status, body = http(
            "POST",
            "/api/v1/access-grants/",
            token=athlete_token,
            body={
                "athlete": athlete_id,
                "grantee_type": "coach",
                "grantee_id": coach_id,
                "scopes": GRANT_SCOPES,
            },
        )
        expect(status, body, "création de l'autorisation coach")
        info(f"autorisation : créée (scopes {', '.join(GRANT_SCOPES)}).")
        grant = body if isinstance(body, dict) else {}
    else:
        info("autorisation : déjà présente.")
    if grant.get("status") == "pending":
        status, body = http(
            "POST", f"/api/v1/access-grants/{grant['id']}/accept/", token=coach_token
        )
        expect(status, body, "acceptation de l'autorisation par le coach")
        info("autorisation : acceptée par le coach (statut actif).")
    elif grant.get("status") == "active":
        info("autorisation : déjà active.")
    else:
        raise SeedError(f"statut inattendu de l'autorisation : {grant.get('status')!r}.")


# --- Capteur et placement -----------------------------------------------------------

def ensure_device(athlete_token: str, serial: str, name: str) -> dict:
    """Capteur ``prototype_v1`` (modèle seedé par les migrations du backend)."""
    status, body = http("GET", "/api/v1/device-models/?manufacturer=EMG", token=athlete_token)
    expect(status, body, "catalogue des modèles de capteurs")
    model = next(
        (m for m in list_items(body) if m.get("name") == "prototype_v1"), None
    )
    if model is None:
        raise SeedError(
            "le modèle 'prototype_v1' (fabricant EMG) est absent du catalogue — "
            "les migrations du backend ont-elles été appliquées ?"
        )
    status, body = http("GET", "/api/v1/devices/", token=athlete_token)
    expect(status, body, "liste des capteurs")
    for device in list_items(body):
        if device.get("serial_number") == serial:
            info(f"capteur : déjà présent (n° {serial}).")
            return device
    status, body = http(
        "POST",
        "/api/v1/devices/",
        token=athlete_token,
        body={
            "device_model": model["id"],
            "serial_number": serial,
            "name": name,
        },
    )
    expect(status, body, "création du capteur")
    info(f"capteur : créé (prototype_v1, n° {serial}).")
    return body if isinstance(body, dict) else {}


def ensure_setup(athlete_token: str, athlete_id: str, device: dict, setup_name: str, channels: list[tuple[int, str, str]]) -> dict:
    """Placement de démo : canaux sur les muscles du sport (``channels``)."""
    status, body = http("GET", "/api/v1/setups/", token=athlete_token)
    expect(status, body, "liste des placements")
    setup = next(
        (
            s
            for s in list_items(body)
            if (s.get("athlete") or {}).get("id") == athlete_id
            and s.get("name") == setup_name
        ),
        None,
    )
    if setup is None:
        status, body = http(
            "POST",
            "/api/v1/setups/",
            token=athlete_token,
            body={"name": setup_name, "athlete": athlete_id},
        )
        expect(status, body, "création du placement")
        info("placement : créé.")
        setup = body if isinstance(body, dict) else {}
    else:
        info("placement : déjà présent.")
    setup_id = setup.get("id")
    if not setup_id:
        raise SeedError(f"identifiant de placement manquant : {setup!r}")
    ensure_channels(athlete_token, str(setup_id), device, channels)
    return setup


def ensure_channels(athlete_token: str, setup_id: str, device: dict, channels: list[tuple[int, str, str]]) -> None:
    """Remplace les canaux du placement (idempotent : même liste à chaque run).

    La comparaison porte sur le trio ``(channel_id, code muscle, côté)`` de
    CHAQUE canal : un placement antérieur (ex. l'ancien lot 2 canaux biceps)
    est donc remplacé au premier run avec la nouvelle configuration.
    """
    status, body = http("GET", f"/api/v1/setups/{setup_id}/channels/", token=athlete_token)
    expect(status, body, "lecture des canaux du placement")
    current = list_items(body)
    device_id = device.get("id")
    expected = {(n, code, side) for n, code, side in channels}
    actual = {
        (c.get("channel_id"), (c.get("muscle") or {}).get("code"), c.get("side"))
        for c in current
    }
    if len(current) == len(channels) and actual == expected and all(
        (c.get("device") or {}).get("id") == device_id for c in current
    ):
        info(f"canaux : déjà configurés ({len(channels)} canaux sur le capteur).")
        return
    muscles: dict[str, dict] = {}
    for _channel_id, muscle_code, _side in channels:
        if muscle_code in muscles:
            continue
        status, body = http("GET", "/api/v1/muscles/?search=" + muscle_code, token=athlete_token)
        expect(status, body, "catalogue des muscles")
        muscle = next((m for m in list_items(body) if m.get("code") == muscle_code), None)
        if muscle is None:
            raise SeedError(
                f"le muscle {muscle_code!r} est absent du catalogue — "
                "les migrations du backend ont-elles été appliquées ?"
            )
        muscles[muscle_code] = muscle
    payload = {
        "channels": [
            {
                "device": device_id,
                "channel_id": channel_id,
                "muscle": muscles[muscle_code]["id"],
                "side": side,
            }
            for channel_id, muscle_code, side in channels
        ]
    }
    status, body = http(
        "PUT", f"/api/v1/setups/{setup_id}/channels/", token=athlete_token, body=payload
    )
    expect(status, body, "remplacement des canaux du placement")
    info(f"canaux : {len(channels)} canaux posés sur les muscles du sport (gauche + droite).")


# --- Séances (simulateur, feature 07) --------------------------------------------------

def _purge_demo_sessions(athlete_id: str, notes: str) -> int:
    """Supprime l'ancien lot de séances démo (reconnu à sa note) ; renvoie le nombre.

    Les séances simulées sont analysées : la route ``DELETE /sessions/{id}/``
    les refuse en 409 (``has_analysis_runs``) — la suppression API passe par un
    second temps : ``DELETE /api/v1/analytics/{run_id}/`` sur chaque run, puis
    celle de la séance. Le nettoyage passe toutefois par ``manage.py shell``
    (dev uniquement, comme la vérification des e-mails), avec la même sémantique
    que la suppression API : rapports de séance d'abord (``SessionReport.session``
    est PROTECT et l'API n'offre aucune suppression de rapport), runs d'analyse
    ensuite (leurs résultats suivent en CASCADE), signaux bruts du store,
    métadonnées de mesure (blocs puis segments, car ``DataBlock.segment`` est
    PROTECT), séances en cascade, puis défige du placement si plus AUCUNE séance
    ne le référence.
    """
    code = (
        "from apps.analytics.models import AnalysisRun\n"
        "from apps.imports.models import SessionReport\n"
        "from apps.measurements.models import DataBlock, RawSegment\n"
        "from apps.sessions.models import Session\n"
        "from apps.setups.models import SensorSetup\n"
        "from core.storage import get_raw_store\n"
        f"athlete_id = {athlete_id!r}\n"
        f"notes = {notes!r}\n"
        "sessions = list(Session.objects.filter(athlete_id=athlete_id, notes=notes))\n"
        "if sessions:\n"
        "    pks = [s.pk for s in sessions]\n"
        # Rapports de séance : FK PROTECT vers la séance, fichiers à effacer
        # aussi (l'API ne supprime jamais un rapport — nettoyage dev only).
        "    for report in SessionReport.objects.filter(session_id__in=pks):\n"
        "        if report.file and report.file.name:\n"
        "            try:\n"
        "                report.file.delete(save=False)\n"
        "            except OSError:\n"
        "                pass\n"
        "    SessionReport.objects.filter(session_id__in=pks).delete()\n"
        "    AnalysisRun.objects.filter(session_id__in=pks).delete()\n"
        "    store = get_raw_store()\n"
        "    for pk in pks:\n"
        "        store.delete(str(pk))\n"
        # DataBlock.segment est PROTECT : les blocs puis les segments doivent
        # disparaître AVANT la séance, sinon la cascade lève une ProtectedError.
        "    DataBlock.objects.filter(session_id__in=pks).delete()\n"
        "    RawSegment.objects.filter(session_id__in=pks).delete()\n"
        "    setup_pks = {s.setup_id for s in sessions if s.setup_id}\n"
        "    Session.objects.filter(athlete_id=athlete_id, notes=notes).delete()\n"
        "    for setup_pk in setup_pks:\n"
        "        if not Session.objects.filter(setup_id=setup_pk).exists():\n"
        "            SensorSetup.objects.filter(pk=setup_pk, used_at__isnull=False).update(used_at=None)\n"
        "    print('purge ' + str(len(sessions)))\n"
        "else:\n"
        "    print('purge 0')\n"
    )
    try:
        out = django_shell(code)
    except SeedError as exc:
        die(str(exc))
    lines = [line.strip() for line in out.splitlines() if line.startswith("purge ")]
    return int(lines[-1].split()[1]) if lines else 0


def step_simulator_sessions(athlete_token: str, athlete_id: str, setup_id: str, sim: dict) -> None:
    """Séances de démonstration via la route dev-only du backend (feature 07).

    ``POST /api/v1/sessions/simulate/`` génère des séances démo terminées ET
    analysées pour le profil sportif du compte appelant, rejouées sur le VRAI
    pipeline d'acquisition/analyse (mêmes services que la production), avec le
    placement de démo et rotation des exercices du sport. La route n'existe
    que quand ``DEBUG`` est vrai : une 404 signale un backend à mettre à jour
    (route absente) ou non lancé en mode dev.

    Idempotence : l'ancien lot (reconnu à sa note) est supprimé AVANT la
    nouvelle génération — relancer remplace le lot de démo, ne l'ajoute pas.

    Le pipeline tourne SYNCHRONEMENT dans la requête (~6 s par séance en local) :
    le timeout HTTP doit couvrir toutes les séances, d'où la valeur allongée.
    """
    purged = _purge_demo_sessions(athlete_id, str(sim["notes"]))
    if purged:
        info(f"séances démo précédentes : {purged} supprimées (lot remplacé).")
    status, body = http(
        "POST",
        "/api/v1/sessions/simulate/",
        token=athlete_token,
        body={
            "count": sim["count"],
            "span_days": sim["span_days"],
            "setup_id": setup_id,
            "exercise_names": sim["exercise_names"],
            "notes": sim["notes"],
        },
        timeout=600,
    )
    if status == 404:
        raise SeedError("route /sessions/simulate/ absente — backend à mettre à jour")
    expect(status, body, "génération des séances démo (POST /sessions/simulate/)")
    sessions = body.get("sessions", []) if isinstance(body, dict) else []
    info(f"{len(sessions)} séances démo terminées et analysées générées.")


def _purge_body_entries(authed, base_path: str, routes_missing: str) -> int:
    """Supprime TOUTES les entrées d'un suivi corporel ; renvoie le nombre.

    Le seed POSSÈDE les données corporelles des comptes de démo : le lot est
    daté RELATIVEMENT à aujourd'hui, donc un run la veille créait un lot
    décalé d'un jour que l'unicité par jour (409) ne rattrapait pas — les
    deux lots cohabitaient et dupliquaient valeurs et notes (dérive
    observée en dev : deux « Matin, à jeun » chez Awa, pesées doublées).
    Remplacer le lot à chaque run rend le seed convergent, quelle que soit
    la journée du run (même sémantique que le lot de séances : « remplacé,
    pas dupliqué »).
    """
    deleted = 0
    page = 1
    while True:
        status, body = authed("GET", f"{base_path}/?page={page}&page_size=200", None)
        if status == 404:
            raise SeedError(routes_missing)
        expect(status, body, f"liste des entrées {base_path} (GET)")
        for row in list_items(body):
            entry_id = row.get("id")
            if entry_id is None:
                continue
            del_status, del_body = authed("DELETE", f"{base_path}/{entry_id}/", None)
            expect(del_status, del_body, f"suppression de l'entrée {entry_id} (DELETE)")
            deleted += 1
        if isinstance(body, dict) and body.get("next"):
            page += 1
            continue
        break
    return deleted


def ensure_body_weight(athlete: dict, athlete_id: str, spec: dict, token: str) -> None:
    """Suivi du poids de corps de la démo (feature 15) : plan + pesées.

    Idempotence : le plan est un PUT (remplacement, toujours le même) ; les
    pesées précédentes sont SUPPRIMÉES avant la création du lot (dates
    relatives à aujourd'hui — un run la veille créait un lot décalé que
    l'unicité par jour ne rattrapait pas) : relancer le seed remplace le lot,
    ne le duplique pas, quelle que soit la journée du run.

    Le jeton d'accès peut avoir expiré pendant la génération longue des
    séances démo (``simulate`` ≈ 6 s par séance) : reconnexion unique en
    cas de 401, plutôt que d'échouer le seed en fin de parcours.
    """
    session = {"token": token}

    def authed(method: str, path: str, body: dict) -> tuple[int, object]:
        status, resp = http(method, path, token=session["token"], body=body)
        if status != 401:
            return status, resp
        fresh = login(athlete["email"], athlete["password"])
        if fresh is None:
            raise SeedError(
                f"jeton expiré et reconnexion refusée pour {athlete['email']} "
                "(throttle de login ? — réessayer dans une minute)."
            )
        session["token"] = fresh
        return http(method, path, token=session["token"], body=body)

    status, body = authed(
        "PUT",
        f"/api/v1/athletes/{athlete_id}/body-weight/plan/",
        spec["plan"],
    )
    if status == 404:
        raise SeedError("routes /body-weight/ absentes — backend à mettre à jour")
    expect(status, body, "plan de suivi pondéral démo (PUT /body-weight/plan/)")

    purged = _purge_body_entries(
        authed,
        f"/api/v1/athletes/{athlete_id}/body-weight",
        "routes /body-weight/ absentes — backend à mettre à jour",
    )
    if purged:
        info(f"suivi pondéral : {purged} pesée(s) précédente(s) supprimée(s) (lot remplacé).")

    today = date.today()
    created = 0
    for days_ago, weight, notes in spec["entries"]:
        measured_on = (today - timedelta(days=days_ago)).isoformat()
        status, body = authed(
            "POST",
            f"/api/v1/athletes/{athlete_id}/body-weight/",
            {"measured_on": measured_on, "weight_kg": weight, "notes": notes},
        )
        if status == 409:
            continue  # pesée déjà présente pour ce jour (défensif : lot purgé)
        expect(
            status, body, f"pesée démo du {measured_on} (POST /body-weight/)"
        )
        created += 1
    info(f"suivi pondéral : plan mis à jour, {created} pesée(s) ajoutée(s).")


def _measurement_value(key: str, value: str) -> dict:
    """Clé du bloc « measurements » → valeur API.

    ``code`` (points du tronc) ou ``code:side`` (points bilatéraux des
    membres, ex. ``biceps:left``) → ``{site_code, side?, value_cm}``.
    """
    code, _, side = key.partition(":")
    item: dict = {"site_code": code}
    if side:
        item["side"] = side
    item["value_cm"] = value
    return item


def ensure_body_measurements(athlete: dict, athlete_id: str, sessions: list, token: str) -> None:
    """Mensurations corporelles de la démo (feature 17) : relevés datés.

    Idempotence : les relevés précédents sont SUPPRIMÉES avant la création
    du lot (même motif que ``ensure_body_weight`` : dates relatives à
    aujourd'hui, un run la veille créait un lot décalé que l'unicité par
    jour ne rattrapait pas) — relancer le seed remplace le lot, ne le
    duplique pas, quelle que soit la journée du run. Pas de « plan » à
    remplacer pour les mensurations.

    Les codes de points viennent du catalogue serveur (``sites/``) ; les
    points des membres portent une valeur PAR côté (clés ``code:side``,
    voir ``_measurement_value``) ; une 404 signale un backend à mettre à
    jour, comme pour le suivi pondéral.
    """
    session = {"token": token}

    def authed(method: str, path: str, body: dict) -> tuple[int, object]:
        status, resp = http(method, path, token=session["token"], body=body)
        if status != 401:
            return status, resp
        fresh = login(athlete["email"], athlete["password"])
        if fresh is None:
            raise SeedError(
                f"jeton expiré et reconnexion refusée pour {athlete['email']} "
                "(throttle de login ? — réessayer dans une minute)."
            )
        session["token"] = fresh
        return http(method, path, token=session["token"], body=body)

    purged = _purge_body_entries(
        authed,
        f"/api/v1/athletes/{athlete_id}/body-measurements",
        "routes /body-measurements/ absentes — backend à mettre à jour",
    )
    if purged:
        info(f"mensurations : {purged} relevé(s) précédent(s) supprimé(s) (lot remplacé).")

    today = date.today()
    created = 0
    for days_ago, values_by_key, notes in sessions:
        measured_on = (today - timedelta(days=days_ago)).isoformat()
        status, body = authed(
            "POST",
            f"/api/v1/athletes/{athlete_id}/body-measurements/",
            {
                "measured_on": measured_on,
                "notes": notes,
                "values": [
                    _measurement_value(key, value) for key, value in values_by_key.items()
                ],
            },
        )
        if status == 404:
            raise SeedError("routes /body-measurements/ absentes — backend à mettre à jour")
        if status == 409:
            continue  # relevé déjà présent pour ce jour (défensif : lot purgé)
        expect(
            status, body, f"relevé de mensurations démo du {measured_on} (POST /body-measurements/)"
        )
        created += 1
    info(f"mensurations : {created} relevé(s) ajoutée(s).")


# --- Orchestration ---------------------------------------------------------------------

def main() -> None:
    info(f"API : {API_BASE}")
    require_dev_config()

    coach_token = ensure_user(
        DEMO_COACH_EMAIL, DEMO_COACH_PASSWORD, "Camille", "Coach"
    )
    athlete_tokens = {
        athlete["email"]: ensure_user(
            athlete["email"], athlete["password"],
            athlete["first_name"], athlete["last_name"],
        )
        for athlete in DEMO_ATHLETES
    }
    verify_emails([DEMO_COACH_EMAIL] + list(athlete_tokens))
    coach_profile = ensure_coach_profile(coach_token)

    accounts: list[tuple[str, str]] = []
    for athlete in DEMO_ATHLETES:
        label = athlete["email"]
        info(f"--- sportif {label} ---")
        token = athlete_tokens[label]
        profile = ensure_athlete_profile(token, athlete["email"], athlete["profile"])
        athlete_id = str(profile.get("id") or "")
        if not athlete_id:
            raise SeedError(f"identifiant du profil sportif manquant : {profile!r}")
        ensure_grant(token, coach_token, athlete_id, coach_profile)

        device = ensure_device(token, athlete["device_serial"], athlete["device_name"])
        setup = ensure_setup(
            token, athlete_id, device, athlete["setup_name"], athlete["channels"]
        )
        step_simulator_sessions(token, athlete_id, str(setup["id"]), athlete["sim"])
        ensure_body_weight(athlete, athlete_id, athlete["weight"], token)
        ensure_body_measurements(athlete, athlete_id, athlete["measurements"], token)
        accounts.append((label, athlete["password"]))

    print(
        "\n[seed] Terminé. Comptes de démonstration (dev uniquement) :\n"
        + "".join(f"  Sportif : {email} / {password}\n" for email, password in accounts)
        + f"  Coach   : {DEMO_COACH_EMAIL} / {DEMO_COACH_PASSWORD}\n",
        flush=True,
    )


if __name__ == "__main__":
    try:
        main()
    except SeedError as exc:
        die(str(exc))
