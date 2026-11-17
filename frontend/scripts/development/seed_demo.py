#!/usr/bin/env python3
"""Seed de données de démonstration (F02).

Crée, via l'**API publique** du backend et ``manage.py shell`` (uniquement
pour marquer les e-mails vérifiés en dev — sans modifier le code du
backend), un environnement de démo minimal et réaliste :

- un utilisateur sportif + son profil sportif ;
- un utilisateur coach + son profil coach ;
- une autorisation coach → sportif avec les scopes de lecture (acceptée) ;
- un capteur ``prototype_v1`` et un placement simple (2 canaux, biceps brachii).

Garanties :
- **idempotent** : relancer ne duplique rien (recherche par e-mail, nom
  d'organisation, numéro de série, nom de setup) ;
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
MUSCLE_CODE = "biceps_brachii"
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


def skip(message: str) -> None:
    print(f"[seed] IGNORÉ : {message}", flush=True)


def die(message: str) -> None:
    print(f"[seed] ERREUR : {message}", file=sys.stderr, flush=True)
    sys.exit(1)


# --- Petit client HTTP (stdlib uniquement) ---------------------------------------

def http(
    method: str, path: str, token: str | None = None, body: dict | list | None = None
) -> tuple[int, object]:
    """Appel JSON vers l'API ; renvoie ``(statut, corps décodé ou None)``."""
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(API_BASE + path, data=data, method=method)
    request.add_header("Content-Type", "application/json")
    if token is not None:
        request.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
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

    Usage autorisé par F02 : marquer les e-mails vérifiés et lire les réglages,
    sans modifier le code du backend.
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
    """Placement simple : 2 canaux sur le biceps brachii (gauche + droite)."""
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
    """Remplace les canaux du placement (idempotent : même liste à chaque run)."""
    status, body = http("GET", f"/api/v1/setups/{setup_id}/channels/", token=athlete_token)
    expect(status, body, "lecture des canaux du placement")
    current = list_items(body)
    device_id = device.get("id")
    if len(current) == 2 and all(
        (c.get("device") or {}).get("id") == device_id for c in current
    ):
        info("canaux : déjà configurés (2 canaux sur le capteur de démo).")
        return
    status, body = http("GET", "/api/v1/muscles/?search=" + MUSCLE_CODE, token=athlete_token)
    expect(status, body, "catalogue des muscles")
    muscle = next((m for m in list_items(body) if m.get("code") == MUSCLE_CODE), None)
    if muscle is None:
        raise SeedError(
            f"le muscle {MUSCLE_CODE!r} est absent du catalogue — "
            "les migrations du backend ont-elles été appliquées ?"
        )
    payload = {
        "channels": [
            {"device": device_id, "channel_id": 1, "muscle": muscle["id"], "side": "left"},
            {"device": device_id, "channel_id": 2, "muscle": muscle["id"], "side": "right"},
        ]
    }
    status, body = http(
        "PUT", f"/api/v1/setups/{setup_id}/channels/", token=athlete_token, body=payload
    )
    expect(status, body, "remplacement des canaux du placement")
    info("canaux : 2 canaux posés sur le biceps brachii (gauche + droite).")


# --- Séances (simulateur, feature 07) --------------------------------------------------

def step_simulator_sessions() -> None:
    """Séances de démonstration via le simulateur du backend (feature 07).

    Absence détectée sur le contrat OpenAPI : si aucune route « simulate »
    n'est exposée, l'étape est ignorée avec un message explicite.
    """
    status, body = http("GET", "/api/schema/?format=json")
    expect(status, body, "lecture du schéma OpenAPI (JSON)")
    paths = body.get("paths", {}) if isinstance(body, dict) else {}
    simulate_paths = [p for p in paths if "simulate" in str(p).lower()]
    if not simulate_paths:
        skip(
            "séances via le simulateur : aucune route « simulate » dans le contrat "
            "OpenAPI — feature 07 du backend pas encore implémentée. "
            "Relancez 'make demo-data' une fois la feature disponible."
        )
        return
    info(f"simulateur présent ({', '.join(sorted(simulate_paths))}) : lancement.")
    proc = subprocess.run(
        ["make", "-C", str(BACKEND_DIR), "simulate"],
        capture_output=True,
        text=True,
        timeout=900,
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip()
        raise SeedError(f"le simulateur a échoué :\n{detail}")
    info(
        "simulateur terminé — vérifiez la fin des analyses sur la page "
        "/_dev/status (features 08/09)."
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
    ensure_setup(athlete_token, athlete_id, device)
    step_simulator_sessions()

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
