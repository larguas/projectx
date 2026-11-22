#!/usr/bin/env python3
"""Seed de données de démonstration (F02).

Crée, via l'**API publique** du backend et ``manage.py shell`` (uniquement
pour marquer les e-mails vérifiés en dev — sans modifier le code du
backend), un environnement de démo minimal et réaliste :

- un utilisateur sportif + son profil sportif ;
- un utilisateur coach + son profil coach ;
- une autorisation coach → sportif avec les scopes de lecture (acceptée) ;
- un capteur ``prototype_v1`` et un placement de cyclisme (6 canaux : rectus
  fémoral, grand fessier et gastrocnémien — gauche + droite) ;
- 14 séances terminées ET analysées (route dev-only du simulateur), notées
  « Séance de démonstration » avec rotation des exercices de cyclisme.

Garanties :
- **idempotent** : relancer ne duplique rien (recherche par e-mail, nom
  d'organisation, numéro de série, nom de setup) ; le lot de séances démo est
  **remplacé** (l'ancien lot est supprimé avant la nouvelle génération) ;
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
from pathlib import Path

# --- Constantes de démo --------------------------------------------------------

FRONTEND_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = FRONTEND_DIR.parent / "backend"

API_BASE = os.environ.get("SEED_API_BASE", "http://127.0.0.1:8000").rstrip("/")

DEMO_ATHLETE_EMAIL = "athlete@demo.local"
DEMO_ATHLETE_PASSWORD = "Demo-Sportif-2026"
DEMO_COACH_EMAIL = "coach@demo.local"
DEMO_COACH_PASSWORD = "Demo-Coach-2026"

COACH_ORGANIZATION = "Cabinet Démo EMG"
DEVICE_SERIAL = "EMG-DEMO-0001"
SETUP_NAME = "Placement démo"
# Placement de démo : 6 canaux sur les muscles principaux du cyclisme
# (gauche + droite). Les codes doivent exister dans le catalogue backend
# (migration ``exercises.0003_seed_library_v1``).
SETUP_CHANNELS = [
    (1, "rectus_femoris", "left"),
    (2, "rectus_femoris", "right"),
    (3, "gluteus_maximus", "left"),
    (4, "gluteus_maximus", "right"),
    (5, "gastrocnemius", "left"),
    (6, "gastrocnemius", "right"),
]
# Séances de démo (route dev-only du simulateur) : ``count`` séances terminées
# ET analysées sur les ``span_days`` derniers jours, rejouées sur le placement
# ci-dessus avec rotation des exercices de cyclisme — noms globaux seedés par
# la migration ``exercises.0004_seed_cycling_exercises`` (ils doivent rester
# IDENTIQUES entre les deux). La note sert à reconnaître le lot pour l'effacer
# au run suivant (idempotence : le lot est remplacé, pas dupliqué).
SIM_SESSION_COUNT = 14
SIM_SESSION_SPAN_DAYS = 90
SIM_SESSION_NOTES = "Séance de démonstration"
SIM_EXERCISE_NAMES = ["Cycling Endurance", "Cycling Sprint", "Hill Climb"]
# Scopes de lecture accordés au coach (feature 03 du backend).
GRANT_SCOPES = [
    "sessions:read",
    "analytics:read",
    "reports:read",
    "devices:read",
    "setups:read",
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

def ensure_athlete_profile(token: str) -> dict:
    """Profil sportif de l'utilisateur connecté (créé si absent)."""
    status, body = http("GET", "/api/v1/athletes/", token=token)
    expect(status, body, "liste des profils sportifs")
    for profile in list_items(body):
        if profile.get("email") == DEMO_ATHLETE_EMAIL:
            info("profil sportif : déjà présent.")
            return profile
    status, body = http(
        "POST",
        "/api/v1/athletes/",
        token=token,
        body={
            "date_of_birth": "1992-05-14",
            "sex": "male",
            "height_cm": 178,
            "weight_kg": 72,
            "dominant_side": "right",
            "sport": "cyclisme",
        },
    )
    expect(status, body, "création du profil sportif")
    info("profil sportif : créé.")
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

def ensure_device(athlete_token: str) -> dict:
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
        if device.get("serial_number") == DEVICE_SERIAL:
            info(f"capteur : déjà présent (n° {DEVICE_SERIAL}).")
            return device
    status, body = http(
        "POST",
        "/api/v1/devices/",
        token=athlete_token,
        body={
            "device_model": model["id"],
            "serial_number": DEVICE_SERIAL,
            "name": "Capteur de démo",
        },
    )
    expect(status, body, "création du capteur")
    info(f"capteur : créé (prototype_v1, n° {DEVICE_SERIAL}).")
    return body if isinstance(body, dict) else {}


def ensure_setup(athlete_token: str, athlete_id: str, device: dict) -> dict:
    """Placement de démo : 6 canaux sur les muscles du cyclisme (``SETUP_CHANNELS``)."""
    status, body = http("GET", "/api/v1/setups/", token=athlete_token)
    expect(status, body, "liste des placements")
    setup = next(
        (
            s
            for s in list_items(body)
            if (s.get("athlete") or {}).get("id") == athlete_id
            and s.get("name") == SETUP_NAME
        ),
        None,
    )
    if setup is None:
        status, body = http(
            "POST",
            "/api/v1/setups/",
            token=athlete_token,
            body={"name": SETUP_NAME, "athlete": athlete_id},
        )
        expect(status, body, "création du placement")
        info("placement : créé.")
        setup = body if isinstance(body, dict) else {}
    else:
        info("placement : déjà présent.")
    setup_id = setup.get("id")
    if not setup_id:
        raise SeedError(f"identifiant de placement manquant : {setup!r}")
    ensure_channels(athlete_token, str(setup_id), device)
    return setup


def ensure_channels(athlete_token: str, setup_id: str, device: dict) -> None:
    """Remplace les canaux du placement (idempotent : même liste à chaque run).

    La comparaison porte sur le trio ``(channel_id, code muscle, côté)`` de
    CHAQUE canal : un placement antérieur (ex. l'ancien lot 2 canaux biceps)
    est donc remplacé au premier run avec la nouvelle configuration.
    """
    status, body = http("GET", f"/api/v1/setups/{setup_id}/channels/", token=athlete_token)
    expect(status, body, "lecture des canaux du placement")
    current = list_items(body)
    device_id = device.get("id")
    expected = {(n, code, side) for n, code, side in SETUP_CHANNELS}
    actual = {
        (c.get("channel_id"), (c.get("muscle") or {}).get("code"), c.get("side"))
        for c in current
    }
    if len(current) == len(SETUP_CHANNELS) and actual == expected and all(
        (c.get("device") or {}).get("id") == device_id for c in current
    ):
        info(f"canaux : déjà configurés ({len(SETUP_CHANNELS)} canaux sur le capteur de démo).")
        return
    muscles: dict[str, dict] = {}
    for _channel_id, muscle_code, _side in SETUP_CHANNELS:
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
            for channel_id, muscle_code, side in SETUP_CHANNELS
        ]
    }
    status, body = http(
        "PUT", f"/api/v1/setups/{setup_id}/channels/", token=athlete_token, body=payload
    )
    expect(status, body, "remplacement des canaux du placement")
    info(f"canaux : {len(SETUP_CHANNELS)} canaux posés sur les muscles du cyclisme (gauche + droite).")


# --- Séances (simulateur, feature 07) --------------------------------------------------

def _purge_demo_sessions(athlete_id: str) -> int:
    """Supprime l'ancien lot de séances démo (reconnu à sa note) ; renvoie le nombre.

    Les séances simulées sont analysées : la route ``DELETE /sessions/{id}/``
    les refuse en 409 (``has_analysis_runs`` — aucun endpoint ne supprime un run
    d'analyse). Le nettoyage passe donc par ``manage.py shell`` (dev uniquement,
    comme la vérification des e-mails), avec la même sémantique que la
    suppression API : runs d'analyse d'abord (leurs résultats suivent en
    CASCADE), signaux bruts du store, métadonnées de mesure (blocs puis
    segments, car ``DataBlock.segment`` est PROTECT), séances en cascade,
    puis défige du placement si plus AUCUNE séance ne le référence.
    """
    code = (
        "from apps.analytics.models import AnalysisRun\n"
        "from apps.measurements.models import DataBlock, RawSegment\n"
        "from apps.sessions.models import Session\n"
        "from apps.setups.models import SensorSetup\n"
        "from core.storage import get_raw_store\n"
        f"athlete_id = {athlete_id!r}\n"
        f"notes = {SIM_SESSION_NOTES!r}\n"
        "sessions = list(Session.objects.filter(athlete_id=athlete_id, notes=notes))\n"
        "if sessions:\n"
        "    pks = [s.pk for s in sessions]\n"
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


def step_simulator_sessions(athlete_token: str, athlete_id: str, setup_id: str) -> None:
    """Séances de démonstration via la route dev-only du backend (feature 07).

    ``POST /api/v1/sessions/simulate/`` génère des séances démo terminées ET
    analysées pour le profil sportif du compte appelant, rejouées sur le VRAI
    pipeline d'acquisition/analyse (mêmes services que la production), avec le
    placement de démo et rotation des exercices de cyclisme. La route n'existe
    que quand ``DEBUG`` est vrai : une 404 signale un backend à mettre à jour
    (route absente) ou non lancé en mode dev.

    Idempotence : l'ancien lot (reconnu à sa note) est supprimé AVANT la
    nouvelle génération — relancer remplace le lot de démo, ne l'ajoute pas.

    Le pipeline tourne SYNCHRONEMENT dans la requête (~6 s par séance en local) :
    le timeout HTTP doit couvrir les 14 séances, d'où la valeur allongée.
    """
    purged = _purge_demo_sessions(athlete_id)
    if purged:
        info(f"séances démo précédentes : {purged} supprimées (lot remplacé).")
    status, body = http(
        "POST",
        "/api/v1/sessions/simulate/",
        token=athlete_token,
        body={
            "count": SIM_SESSION_COUNT,
            "span_days": SIM_SESSION_SPAN_DAYS,
            "setup_id": setup_id,
            "exercise_names": SIM_EXERCISE_NAMES,
            "notes": SIM_SESSION_NOTES,
        },
        timeout=600,
    )
    if status == 404:
        raise SeedError("route /sessions/simulate/ absente — backend à mettre à jour")
    expect(status, body, "génération des séances démo (POST /sessions/simulate/)")
    sessions = body.get("sessions", []) if isinstance(body, dict) else []
    info(
        f"{len(sessions)} séances démo terminées et analysées générées — "
        "vérifiez les résultats sur la page /_dev/status (features 08/09)."
    )


# --- Orchestration ---------------------------------------------------------------------

def main() -> None:
    info(f"API : {API_BASE}")
    require_dev_config()

    athlete_token = ensure_user(
        DEMO_ATHLETE_EMAIL, DEMO_ATHLETE_PASSWORD, "Awa", "Sportive"
    )
    coach_token = ensure_user(
        DEMO_COACH_EMAIL, DEMO_COACH_PASSWORD, "Camille", "Coach"
    )
    verify_emails([DEMO_ATHLETE_EMAIL, DEMO_COACH_EMAIL])

    athlete_profile = ensure_athlete_profile(athlete_token)
    athlete_id = str(athlete_profile.get("id") or "")
    if not athlete_id:
        raise SeedError(f"identifiant du profil sportif manquant : {athlete_profile!r}")
    coach_profile = ensure_coach_profile(coach_token)
    ensure_grant(athlete_token, coach_token, athlete_id, coach_profile)

    device = ensure_device(athlete_token)
    setup = ensure_setup(athlete_token, athlete_id, device)
    step_simulator_sessions(athlete_token, athlete_id, str(setup["id"]))

    print(
        f"""
[seed] Terminé. Comptes de démonstration (dev uniquement) :
  Sportif : {DEMO_ATHLETE_EMAIL} / {DEMO_ATHLETE_PASSWORD}
  Coach   : {DEMO_COACH_EMAIL} / {DEMO_COACH_PASSWORD}
""",
        flush=True,
    )


if __name__ == "__main__":
    try:
        main()
    except SeedError as exc:
        die(str(exc))
