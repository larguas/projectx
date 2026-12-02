"""Faux backend d'authentification (FastAPI) — double de test du backend réel.

Miroir du contrat réel (feature 02) sous ``/api/v1/`` :

- ``POST /auth/device/code/``, ``POST /auth/device/token/`` (flux device code,
  mêmes codes d'erreur stables : ``authorization_pending``, ``slow_down``,
  ``access_denied``, ``expired_token``, ``invalid_grant``) ;
- ``POST /auth/refresh/`` (rotation + blacklist de l'ancien refresh,
  ``client_revoked`` si le client a été révoqué) ;
- ``POST /auth/logout/`` (blacklist du refresh transmis) ;
- ``GET /users/me/``, ``GET /auth/clients/``, ``DELETE /auth/clients/<id>/`` ;
- endpoints métier P07 : ``/protocol/``, ``/health/``, athlètes, device-models,
  appareils, setups, séances (CRUD + start/complete/cancel, canaux, appareils,
  annotations) et ingestion ``POST /sessions/{id}/data/`` (reçus idempotents)
  + ``GET /sessions/{id}/ingestion/``.

Injection de pannes via les endpoints ``/admin/`` (hors contrat, réservés aux
tests) : inspection de l'état, création d'utilisateurs, réglage des durées
(TTL code, TTL access, intervalle de polling…).

Écarts assumés par rapport au backend réel (double de test) :

- ``POST /auth/device/approve/`` et ``DELETE /auth/clients/<id>/`` n'exigent
  pas de session utilisateur : l'approbation est pilotée par les tests ;
- le ``user_code`` est conservé en clair en mémoire (le backend réel ne le
  stocke que haché) pour permettre l'approbation côté tests ;
- les JWT sont signés en HS256 avec la stdlib (pas de dépendance PyJWT).

Usage :

- in-process (tests) : ``create_app()`` + ``httpx.ASGITransport`` ;
- standalone : ``python -m tests.fake_backend`` (port 8100, cible
  ``make fake-backend``).
"""

from __future__ import annotations

import base64
import gzip
import hashlib
import hmac
import json
import random
import secrets
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel

# --- Helpers JWT (HS256, stdlib uniquement) ------------------------------------


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def sign_jwt(payload: dict[str, object], secret: str) -> str:
    """Signe un JWT HS256 (header ``{"alg": "HS256", "typ": "JWT"}``)."""
    header = _b64url_encode(
        json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode()
    )
    body = _b64url_encode(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode())
    signing_input = f"{header}.{body}"
    signature = hmac.new(
        secret.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256
    ).digest()
    return f"{signing_input}.{_b64url_encode(signature)}"


def decode_jwt(token: str, secret: str, now: float | None = None) -> dict[str, object] | None:
    """Vérifie signature et expiration ; retourne la charge ou ``None``.

    ``now`` (optionnel) : instant utilisé pour l'expiration — les tests passent
    leur horloge pilotable pour rester synchronisés avec l'émission des jetons.
    """
    try:
        header_b64, payload_b64, signature_b64 = token.split(".")
        signing_input = f"{header_b64}.{payload_b64}"
        expected = hmac.new(
            secret.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256
        ).digest()
        if not hmac.compare_digest(expected, _b64url_decode(signature_b64)):
            return None
        raw = json.loads(_b64url_decode(payload_b64))
    except (ValueError, UnicodeDecodeError):
        return None
    if not isinstance(raw, dict):
        return None
    payload: dict[str, object] = raw
    exp = payload.get("exp")
    now_value = time.time() if now is None else now
    if isinstance(exp, (int, float)) and now_value >= exp:
        return None
    return payload


def hash_code(value: str) -> str:
    """Empreinte SHA-256 (miroir de ``models.hash_code`` du backend)."""
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


_USER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def generate_user_code() -> str:
    """Code utilisateur lisible ``XXXX-XXXX`` (alphabet sans I/L/O/0/1)."""
    groups = ("".join(secrets.choice(_USER_CODE_ALPHABET) for _ in range(4)) for _ in range(2))
    return "-".join(groups)


class FakeFlowError(Exception):
    """État invalide du flux ; ``code`` est le code stable de l'API."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


# 401 par défaut du backend (miroir de ``core.exceptions._STATUS_MESSAGES``).
_AUTH_REQUIRED = ("authentication_required", "Authentification requise ou jeton invalide.")


# --- État en mémoire -------------------------------------------------------------


@dataclass
class FakeUser:
    """Compte utilisateur du faux backend (sous-ensemble de ``UserSerializer``)."""

    email: str
    first_name: str = ""
    last_name: str = ""
    password: str = ""
    is_active: bool = True
    locale: str = "fr"
    timezone: str = "Europe/Paris"
    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    date_joined: datetime = field(default_factory=lambda: datetime.now(UTC))
    email_verified_at: datetime | None = None

    def profile(self) -> dict[str, object]:
        return {
            "id": self.id,
            "email": self.email,
            "first_name": self.first_name,
            "last_name": self.last_name,
            "is_active": self.is_active,
            "date_joined": self.date_joined.isoformat(),
            "email_verified_at": (
                self.email_verified_at.isoformat() if self.email_verified_at is not None else None
            ),
            "locale": self.locale,
            "timezone": self.timezone,
        }


@dataclass
class FakeAuthorization:
    """Autorisation device code ; mêmes statuts que ``DeviceAuthorization.Status``."""

    client_type: str
    user_code: str
    device_code_hash: str
    expires_at: float
    status: str = "pending"  # pending | approved | denied | expired | consumed
    last_polled_at: float | None = None
    poll_attempts: int = 0
    user_id: str | None = None
    client_name: str = ""
    client_version: str = ""
    id: str = field(default_factory=lambda: str(uuid.uuid4()))

    def to_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "client_type": self.client_type,
            "client_name": self.client_name,
            "client_version": self.client_version,
            "user_code": self.user_code,
            "status": self.status,
            "user_id": self.user_id,
            "expires_at": self.expires_at,
            "poll_attempts": self.poll_attempts,
        }


@dataclass
class FakeBackendConfig:
    """Réglages du faux backend (durées injectables pour les tests)."""

    secret: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    code_ttl_seconds: float = 300.0
    access_ttl_seconds: float = 300.0
    refresh_ttl_seconds: float = 7 * 86400.0
    poll_interval_seconds: float = 5.0
    max_poll_attempts: int = 100
    frontend_url: str = "http://localhost:5173"
    # Pannes simulables (réservées aux tests, hors contrat) :
    fault_426: bool = False  # toute requête API → 426 Upgrade Required
    fault_429: float | None = None  # si non None : Retry-After en secondes
    fault_5xx_rate: float = 0.0  # probabilité de 503 par requête API


class FakeBackendState:
    """État en mémoire du faux backend : chaque ``create_app()`` repart de zéro.

    ``clock`` (optionnel) : horloge pilotable partagée avec les tests — toutes
    les dates/terminaisons du flux s'appuient sur elle au lieu de ``time.time``.
    """

    def __init__(self, clock: Callable[[], float] | None = None) -> None:
        self.config = FakeBackendConfig()
        self.users: dict[str, FakeUser] = {}  # clé : email minuscule
        self.authorizations: dict[str, FakeAuthorization] = {}  # clé : id (uuid)
        self.blacklisted_jtis: set[str] = set()
        self.grants: dict[str, dict[str, Any]] = {}  # clé : id (P08, contrôle de scope)
        self._now = clock if clock is not None else time.time

    def add_grant(
        self,
        *,
        athlete_id: str,
        granted_by_id: str,
        grantee_type: str,
        grantee_coach_id: str | None = None,
        grantee_team_id: str | None = None,
        scopes: list[str] | None = None,
        status: str = "active",
    ) -> dict[str, Any]:
        """Injecte un access-grant (tests P08 : contrôle du scope ``sessions:write``)."""
        grant_id = uuid.uuid4().hex[:12]
        grant: dict[str, Any] = {
            "id": grant_id,
            "athlete_id": athlete_id,
            "granted_by_id": granted_by_id,
            "grantee_type": grantee_type,
            "grantee_coach_id": grantee_coach_id,
            "grantee_team_id": grantee_team_id,
            "scopes": list(scopes or []),
            "status": status,
            "granted_at": datetime.fromtimestamp(self._now(), UTC).isoformat(),
            "revoked_at": None,
            "expires_at": None,
        }
        self.grants[grant_id] = grant
        return grant

    # --- Utilisateurs -------------------------------------------------------

    def create_user(
        self,
        email: str,
        first_name: str = "",
        last_name: str = "",
        password: str = "",
    ) -> FakeUser:
        """Crée un compte ; ``ValueError`` si l'adresse existe déjà."""
        key = email.lower().strip()
        if key in self.users:
            raise ValueError(f"Compte existant : {key}")
        user = FakeUser(email=key, first_name=first_name, last_name=last_name, password=password)
        self.users[key] = user
        return user

    def get_user(self, user_id: str) -> FakeUser | None:
        return next((u for u in self.users.values() if u.id == user_id), None)

    # --- Jetons -------------------------------------------------------------

    def issue_pair(
        self,
        user: FakeUser,
        client_type: str | None = None,
        device_auth_id: str | None = None,
        access_ttl_seconds: float | None = None,
        refresh_ttl_seconds: float | None = None,
    ) -> tuple[str, str]:
        """Paire JWT (access + refresh) ; les claims de révocabilité sont portés."""
        now = self._now()
        common: dict[str, object] = {
            "sub": user.id,
            "email": user.email,
            "iat": int(now),
        }
        if client_type is not None:
            common["client_type"] = client_type
        if device_auth_id is not None:
            common["device_auth_id"] = device_auth_id
        access_payload = dict(common)
        access_payload.update(
            {
                "jti": uuid.uuid4().hex,
                "token_type": "access",
                "exp": now
                + (
                    self.config.access_ttl_seconds
                    if access_ttl_seconds is None
                    else access_ttl_seconds
                ),
            }
        )
        refresh_payload = dict(common)
        refresh_payload.update(
            {
                "jti": uuid.uuid4().hex,
                "token_type": "refresh",
                "exp": now
                + (
                    self.config.refresh_ttl_seconds
                    if refresh_ttl_seconds is None
                    else refresh_ttl_seconds
                ),
            }
        )
        return sign_jwt(access_payload, self.config.secret), sign_jwt(
            refresh_payload, self.config.secret
        )

    # --- Flux device code -----------------------------------------------------

    def create_authorization(
        self, client_type: str, client_name: str = "", client_version: str = ""
    ) -> tuple[FakeAuthorization, str, str]:
        """Crée une autorisation ``pending`` ; retourne l'autorisation et les codes bruts."""
        device_code = secrets.token_urlsafe(32)
        user_code = generate_user_code()
        authorization = FakeAuthorization(
            client_type=client_type,
            user_code=user_code,
            device_code_hash=hash_code(device_code),
            expires_at=self._now() + self.config.code_ttl_seconds,
            client_name=client_name,
            client_version=client_version,
        )
        self.authorizations[authorization.id] = authorization
        return authorization, device_code, user_code

    def approve(self, user_code: str, approve: bool) -> FakeAuthorization:
        """Approuve/refuse à partir du ``user_code`` (miroir de la service réelle).

        Lève ``FakeFlowError`` : ``invalid_request``, ``expired_token`` ou
        ``conflict``. L'autorisation est liée au premier utilisateur créé.
        """
        now = self._now()
        normalized = user_code.strip().upper()
        authorization = next(
            (a for a in self.authorizations.values() if a.user_code == normalized), None
        )
        if authorization is None:
            raise FakeFlowError("invalid_request", "Code invalide.")
        if authorization.expires_at <= now and authorization.status == "pending":
            authorization.status = "expired"
            raise FakeFlowError("expired_token", "Ce code est expiré.")
        if authorization.status != "pending":
            raise FakeFlowError("conflict", "Cette autorisation a déjà été traitée.")
        user = next(iter(self.users.values()))
        authorization.status = "approved" if approve else "denied"
        authorization.user_id = user.id
        return authorization

    def poll(self, device_code: str) -> tuple[str, dict[str, str] | None]:
        """Demande de jetons (miroir de ``services.poll_device_token``).

        Retourne ``(statut, paire JWT ou None)`` ; statuts : ``granted``,
        ``pending``, ``slow_down``, ``denied``, ``expired``, ``invalid_grant``.
        """
        now = self._now()
        authorization = next(
            (
                a
                for a in self.authorizations.values()
                if a.device_code_hash == hash_code(device_code)
            ),
            None,
        )
        if authorization is None or authorization.status == "consumed":
            return "invalid_grant", None

        # Expiration au vol : une autorisation pending hors délai est clôturée.
        if authorization.expires_at <= now and authorization.status == "pending":
            authorization.status = "expired"
            return "expired", None
        if authorization.status == "denied":
            return "denied", None
        if authorization.status == "expired":
            return "expired", None

        # Polling trop rapide : on demande d'attendre l'intervalle (non compté).
        if (
            authorization.last_polled_at is not None
            and now - authorization.last_polled_at < self.config.poll_interval_seconds
        ):
            return "slow_down", None

        if authorization.status == "approved":
            user = self.get_user(authorization.user_id or "")
            assert user is not None  # approuvée ⇒ utilisateur lié
            access, refresh = self.issue_pair(
                user, client_type=authorization.client_type, device_auth_id=authorization.id
            )
            authorization.status = "consumed"
            authorization.last_polled_at = now
            return "granted", {"access": access, "refresh": refresh}

        # pending : compte la tentative (usage unique garanti côté approved).
        authorization.poll_attempts += 1
        authorization.last_polled_at = now
        if authorization.poll_attempts > self.config.max_poll_attempts:
            authorization.status = "expired"
            return "expired", None
        return "pending", None

    def revoke(self, authorization_id: str) -> FakeAuthorization | None:
        """Révocation d'un client (statut → ``denied``) ; ``None`` si introuvable.

        Une autorisation consommée peut être révoquée : le refresh sera refusé.
        """
        authorization = self.authorizations.get(authorization_id)
        if authorization is None:
            return None
        if authorization.status != "denied":
            authorization.status = "denied"
        return authorization

    # --- Refresh / déconnexion -------------------------------------------------

    def refresh(self, refresh_token: str) -> tuple[str, str]:
        """Renouvellement avec rotation (miroir de ``RefreshSerializer``).

        Lève ``FakeFlowError`` : ``client_revoked`` si l'autorisation liée a été
        révoquée, sinon ``authentication_required`` (invalide / expiré / blacklisté).
        """
        payload = decode_jwt(refresh_token, self.config.secret, self._now())
        if payload is None or payload.get("token_type") != "refresh":
            raise FakeFlowError(*_AUTH_REQUIRED)
        jti = str(payload["jti"])
        if jti in self.blacklisted_jtis:
            raise FakeFlowError(*_AUTH_REQUIRED)
        device_auth_id = payload.get("device_auth_id")
        if device_auth_id is not None:
            authorization = self.authorizations.get(str(device_auth_id))
            if authorization is None or authorization.status == "denied":
                raise FakeFlowError("client_revoked", "Ce client a été révoqué.")
        user = self.get_user(str(payload["sub"]))
        if user is None or not user.is_active:
            raise FakeFlowError(*_AUTH_REQUIRED)
        # Rotation : l'ancien refresh est blacklisté, la paire porte les mêmes claims.
        self.blacklisted_jtis.add(jti)
        raw_client_type = payload.get("client_type")
        return self.issue_pair(
            user,
            client_type=raw_client_type if isinstance(raw_client_type, str) else None,
            device_auth_id=str(device_auth_id) if device_auth_id is not None else None,
        )

    def logout(self, refresh_token: str) -> None:
        """Blacklist du refresh transmis ; ``FakeFlowError`` s'il est invalide."""
        payload = decode_jwt(refresh_token, self.config.secret, self._now())
        if payload is None or payload.get("token_type") != "refresh":
            raise FakeFlowError(*_AUTH_REQUIRED)
        jti = str(payload["jti"])
        if jti in self.blacklisted_jtis:
            raise FakeFlowError(*_AUTH_REQUIRED)
        self.blacklisted_jtis.add(jti)


# --- Modèles de requêtes (miroir des serializers du backend) ----------------------


class DeviceCodeRequest(BaseModel):
    client_type: Literal["pc_agent", "mobile"]
    client_name: str | None = None
    client_version: str | None = None


class DeviceTokenRequest(BaseModel):
    device_code: str


class RefreshRequest(BaseModel):
    refresh: str


class LogoutRequest(BaseModel):
    refresh: str


class ApproveRequest(BaseModel):
    user_code: str
    approve: bool


class AdminUserRequest(BaseModel):
    email: str
    first_name: str = ""
    last_name: str = ""
    password: str = ""


class AdminConfigRequest(BaseModel):
    code_ttl_seconds: float | None = None
    access_ttl_seconds: float | None = None
    refresh_ttl_seconds: float | None = None
    poll_interval_seconds: float | None = None
    max_poll_attempts: int | None = None
    frontend_url: str | None = None
    fault_426: bool | None = None
    fault_429: float | None = None
    fault_5xx_rate: float | None = None


# --- Fabrique d'application ----------------------------------------------------------

# Statut de polling -> (HTTP, code stable, message) : miroir de ``DeviceTokenView``.
_POLL_ERRORS: dict[str, tuple[int, str, str]] = {
    "pending": (400, "authorization_pending", "Autorisation en attente."),
    "slow_down": (400, "slow_down", "Polling trop rapide, attendez l'intervalle."),
    "denied": (400, "access_denied", "Autorisation refusée."),
    "expired": (400, "expired_token", "Code expiré."),
    "invalid_grant": (400, "invalid_grant", "Code device inconnu ou déjà utilisé."),
}


def _error_json(status_code: int, code: str, message: str, details: object = None) -> JSONResponse:
    """Format d'erreur unique du backend : ``{"error": {code, message, details}}``."""
    return JSONResponse(
        {"error": {"code": code, "message": message, "details": details}},
        status_code=status_code,
    )


def _current_user(request: Request, state: FakeBackendState) -> FakeUser | None:
    """Utilisateur porté par l'en-tête ``Authorization: Bearer <access>`` (ou None)."""
    header = request.headers.get("authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return None
    payload = decode_jwt(token, state.config.secret, state._now())
    if payload is None or payload.get("token_type") != "access":
        return None
    user = state.get_user(str(payload.get("sub", "")))
    if user is None or not user.is_active:
        return None
    return user


def create_app(state: FakeBackendState | None = None) -> FastAPI:
    """Crée l'application du faux backend (état neuf par défaut, un utilisateur)."""
    state = state if state is not None else FakeBackendState()
    if not state.users:
        state.create_user("user@example.com", first_name="Ada", last_name="Lovelace")

    app = FastAPI(title="EMG fake backend (P06 + P07)")

    @app.middleware("http")
    async def _fault_injection(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        """Pannes simulables sur l'API (réservées aux tests)."""
        if request.url.path.startswith("/api/v1/"):
            config = state.config
            if config.fault_426:
                return JSONResponse(
                    status_code=426,
                    content={
                        "min_version": "9.9",
                        "current_version": "1.0",
                        "upgrade_url": "https://example.com/upgrade",
                    },
                )
            if config.fault_5xx_rate > 0 and random.random() < config.fault_5xx_rate:
                return JSONResponse(
                    status_code=503,
                    content={
                        "error": {
                            "code": "server_error",
                            "message": "Panne simulée.",
                            "details": None,
                        }
                    },
                )
            if config.fault_429 is not None:
                return JSONResponse(
                    status_code=429,
                    headers={"Retry-After": str(config.fault_429)},
                    content={
                        "error": {
                            "code": "rate_limited",
                            "message": "Trop de requêtes.",
                            "details": None,
                        }
                    },
                )
        return await call_next(request)

    @app.exception_handler(RequestValidationError)
    async def _validation_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        # Miroir du 400 ``validation_error`` du backend (FastAPI renvoie du 422).
        details: dict[str, list[str]] = {}
        for err in exc.errors():
            loc = [str(part) for part in err.get("loc", ()) if part != "body"]
            key = ".".join(loc) or "body"
            message = str(err.get("msg", "Champ invalide."))
            details.setdefault(key, []).append(message)
        return _error_json(400, "validation_error", "La demande est invalide.", details)

    @app.post("/api/v1/auth/device/code/")
    async def device_code(body: DeviceCodeRequest) -> JSONResponse:
        _, device_code, user_code = state.create_authorization(
            body.client_type, body.client_name or "", body.client_version or ""
        )
        verification_uri = f"{state.config.frontend_url}/auth/device?user_code={user_code}"
        return JSONResponse(
            status_code=201,
            content={
                "device_code": device_code,
                "user_code": user_code,
                "verification_uri": verification_uri,
                "expires_in": int(state.config.code_ttl_seconds),
                "interval": int(state.config.poll_interval_seconds),
            },
        )

    @app.post("/api/v1/auth/device/token/")
    async def device_token(body: DeviceTokenRequest) -> JSONResponse:
        status, tokens = state.poll(body.device_code)
        if status == "granted" and tokens is not None:
            return JSONResponse(content={"access": tokens["access"], "refresh": tokens["refresh"]})
        http_status, code, message = _POLL_ERRORS[status]
        return _error_json(http_status, code, message)

    @app.post("/api/v1/auth/device/approve/")
    async def device_approve(body: ApproveRequest) -> JSONResponse:
        # Écart assumé : sans session utilisateur (l'approbation est pilotée par les tests).
        try:
            authorization = state.approve(body.user_code, approve=body.approve)
        except FakeFlowError as exc:
            http_status = 409 if exc.code == "conflict" else 400
            return _error_json(http_status, exc.code, exc.message)
        return JSONResponse(content={"status": authorization.status})

    @app.post("/api/v1/auth/refresh/")
    async def refresh(body: RefreshRequest) -> JSONResponse:
        try:
            access, new_refresh = state.refresh(body.refresh)
        except FakeFlowError as exc:
            return _error_json(401, exc.code, exc.message)
        return JSONResponse(content={"access": access, "refresh": new_refresh})

    @app.post("/api/v1/auth/logout/")
    async def logout(request: Request, body: LogoutRequest) -> Response:
        user = _current_user(request, state)
        if user is None:
            return _error_json(401, *_AUTH_REQUIRED)
        try:
            state.logout(body.refresh)
        except FakeFlowError as exc:
            return _error_json(401, exc.code, exc.message)
        return Response(status_code=204)

    @app.get("/api/v1/users/me/")
    async def me(request: Request) -> JSONResponse:
        user = _current_user(request, state)
        if user is None:
            return _error_json(401, *_AUTH_REQUIRED)
        return JSONResponse(content=user.profile())

    @app.get("/api/v1/auth/clients/")
    async def clients_list(request: Request) -> JSONResponse:
        user = _current_user(request, state)
        if user is None:
            return _error_json(401, *_AUTH_REQUIRED)
        items = [a.to_dict() for a in state.authorizations.values() if a.user_id == user.id]
        return JSONResponse(content=items)

    @app.delete("/api/v1/auth/clients/{authorization_id}/")
    async def clients_revoke(authorization_id: str) -> Response:
        # Écart assumé : sans session utilisateur (la révocation est pilotée par les tests).
        authorization = state.revoke(authorization_id)
        if authorization is None:
            return _error_json(404, "not_found", "Ressource introuvable.")
        return Response(status_code=204)

    # --- Endpoints métier (miroir P07 : protocole, catalogue, séances, ingestion)

    athletes: dict[str, Any] = {}
    devices: dict[str, Any] = {}
    setups: dict[str, Any] = {}
    sessions: dict[str, Any] = {}
    session_channels: dict[str, list[dict[str, Any]]] = {}
    session_devices: dict[str, list[dict[str, Any]]] = {}
    annotations: dict[str, Any] = {}
    blocks: dict[tuple[str, str, str, int], dict[str, Any]] = {}
    # Agrégats incrémentaux par flux (session, device, type) : réponses O(1)
    # de /data/ et /ingestion/, même pour des sessions très longues (soak).
    stream_next: dict[tuple[str, str, str], int] = {}
    stream_agg: dict[tuple[str, str, str], dict[str, Any]] = {}

    device_models = [
        {
            "id": "dm-flexemg-8",
            "manufacturer": "FlexEMG",
            "name": "FlexEMG 8ch",
            "protocol_version": 1,
            "connection_types": ["ble"],
            "capabilities": {"channels": 8},
        },
        {
            "id": "dm-synthetic",
            "manufacturer": "Test",
            "name": "synthetic",
            "protocol_version": 1,
            "connection_types": ["synthetic"],
            "capabilities": {"channels": 2},
        },
        {
            "id": "dm-myoware-2-0",
            "manufacturer": "SparkFun",
            "name": "Myoware 2.0",
            "protocol_version": 1,
            "connection_types": ["ble"],
            "capabilities": {"channels": 1},
        },
    ]

    session_types = {"training", "calibration", "test"}

    def _utcnow() -> datetime:
        return datetime.fromtimestamp(state._now(), UTC)

    def _paginate(items: list[Any], page: int, page_size: int) -> dict[str, Any]:
        start = (page - 1) * page_size
        chunk = items[start : start + page_size]
        return {
            "count": len(items),
            "next": f"?page={page + 1}&page_size={page_size}"
            if start + page_size < len(items)
            else None,
            "previous": f"?page={page - 1}&page_size={page_size}" if page > 1 else None,
            "results": chunk,
        }

    @app.get("/api/v1/protocol/")
    async def protocol_endpoint() -> JSONResponse:
        return JSONResponse(
            content={
                "current_version": "1.0",
                "min_supported": "1.0",
                "deprecated_versions": [],
                "upgrade_url": None,
                "limits": {
                    "max_blocks_per_request": 50,
                    "max_block_bytes": 262_144,
                    "max_samples_per_block": 8_192,
                },
            }
        )

    @app.get("/api/v1/health/")
    async def health_endpoint() -> JSONResponse:
        return JSONResponse(content={"status": "ok", "checks": {}})

    # --- Athlètes -------------------------------------------------------------

    @app.get("/api/v1/athletes/")
    async def list_athletes(page: int = 1, page_size: int = 50) -> JSONResponse:
        return JSONResponse(content=_paginate(list(athletes.values()), page, page_size))

    @app.post("/api/v1/athletes/")
    async def create_athlete(request: Request) -> JSONResponse:
        body = await request.json()
        athlete_id = uuid.uuid4().hex[:12]
        athletes[athlete_id] = {
            "id": athlete_id,
            "email": body.get("email"),
            "first_name": body.get("first_name"),
            "last_name": body.get("last_name"),
            "sport": body.get("sport"),
        }
        return JSONResponse(status_code=201, content=athletes[athlete_id])

    @app.get("/api/v1/athletes/{athlete_id}/")
    async def get_athlete(athlete_id: str) -> JSONResponse:
        athlete = athletes.get(athlete_id)
        if athlete is None:
            return _error_json(404, "not_found", "Athlète introuvable.")
        return JSONResponse(content=athlete)

    @app.get("/api/v1/athletes/{athlete_id}/sessions/suggested-setup/")
    async def suggested_setup(athlete_id: str) -> JSONResponse:
        athlete = athletes.get(athlete_id)
        if athlete is None:
            return _error_json(404, "not_found", "Athlète introuvable.")
        # Dernière séance insérée en cas d'ex-æquo sur ``created_at``.
        last = None
        for session in sessions.values():
            if session.get("athlete") != athlete_id:
                continue
            if last is None or (session.get("created_at") or "") >= (last.get("created_at") or ""):
                last = session
        if last is None or last.get("setup") is None:
            return JSONResponse(content={"setup": None})
        setup = setups.get(last["setup"])
        reference = (
            {"id": setup["id"], "name": setup.get("name"), "version": setup.get("version")}
            if setup is not None
            else {"id": last["setup"], "name": None, "version": None}
        )
        return JSONResponse(content={"setup": reference})

    # --- Accès accordés (P08 : contrôle du scope sessions:write) ---------------

    @app.get("/api/v1/access-grants/")
    async def list_access_grants(
        request: Request,
        status: str | None = None,
        grantee_type: str | None = None,
        page: int = 1,
        page_size: int = 50,
    ) -> JSONResponse:
        if _current_user(request, state) is None:
            return _error_json(401, *_AUTH_REQUIRED)
        items = list(state.grants.values())
        if status is not None:
            items = [g for g in items if g["status"] == status]
        if grantee_type is not None:
            items = [g for g in items if g["grantee_type"] == grantee_type]
        return JSONResponse(content=_paginate(items, page, page_size))

    # --- Appareils ------------------------------------------------------------

    @app.get("/api/v1/device-models/")
    async def list_device_models(page: int = 1, page_size: int = 50) -> JSONResponse:
        # Paginé comme le vrai backend (DEFAULT_PAGINATION_CLASS global).
        return JSONResponse(content=_paginate(device_models, page, page_size))

    @app.get("/api/v1/devices/")
    async def list_devices(page: int = 1, page_size: int = 50) -> JSONResponse:
        return JSONResponse(content=_paginate(list(devices.values()), page, page_size))

    @app.post("/api/v1/devices/")
    async def create_device(request: Request) -> JSONResponse:
        body = await request.json()
        device_id = uuid.uuid4().hex[:12]
        model_id = body.get("device_model")
        if isinstance(model_id, str):
            # Miroir du serializer réel : ``device_model`` est imbriqué en lecture.
            model_id = next((m for m in device_models if m["id"] == model_id), None)
        devices[device_id] = {
            "id": device_id,
            "name": body.get("name"),
            "device_model": model_id,
            "serial_number": body.get("serial_number"),
            "firmware_version": body.get("firmware_version"),
            "status": body.get("status", "idle"),
        }
        return JSONResponse(status_code=201, content=devices[device_id])

    @app.get("/api/v1/devices/{device_id}/")
    async def get_device(device_id: str) -> JSONResponse:
        device = devices.get(device_id)
        if device is None:
            return _error_json(404, "not_found", "Appareil introuvable.")
        return JSONResponse(content=device)

    @app.patch("/api/v1/devices/{device_id}/")
    async def patch_device(device_id: str, request: Request) -> JSONResponse:
        device = devices.get(device_id)
        if device is None:
            return _error_json(404, "not_found", "Appareil introuvable.")
        device.update(await request.json())
        return JSONResponse(content=device)

    @app.delete("/api/v1/devices/{device_id}/")
    async def delete_device(device_id: str) -> Response:
        if device_id not in devices:
            return _error_json(404, "not_found", "Appareil introuvable.")
        del devices[device_id]
        return Response(status_code=204)

    # --- Setups ---------------------------------------------------------------

    @app.get("/api/v1/setups/")
    async def list_setups(page: int = 1, page_size: int = 50) -> JSONResponse:
        return JSONResponse(content=_paginate(list(setups.values()), page, page_size))

    @app.post("/api/v1/setups/")
    async def create_setup(request: Request) -> JSONResponse:
        body = await request.json()
        setup_id = uuid.uuid4().hex[:12]
        setups[setup_id] = {
            "id": setup_id,
            "name": body.get("name"),
            "version": 1,
            "athlete": body.get("athlete"),
            "is_current": False,
            "channels": [dict(c) for c in body.get("channels", [])],
        }
        return JSONResponse(status_code=201, content=setups[setup_id])

    @app.get("/api/v1/setups/{setup_id}/")
    async def get_setup(setup_id: str) -> JSONResponse:
        setup = setups.get(setup_id)
        if setup is None:
            return _error_json(404, "not_found", "Setup introuvable.")
        return JSONResponse(content=setup)

    @app.patch("/api/v1/setups/{setup_id}/")
    async def patch_setup(setup_id: str, request: Request) -> JSONResponse:
        setup = setups.get(setup_id)
        if setup is None:
            return _error_json(404, "not_found", "Setup introuvable.")
        setup.update(await request.json())
        return JSONResponse(content=setup)

    @app.delete("/api/v1/setups/{setup_id}/")
    async def delete_setup(setup_id: str) -> Response:
        if setup_id not in setups:
            return _error_json(404, "not_found", "Setup introuvable.")
        del setups[setup_id]
        return Response(status_code=204)

    # --- Séances ---------------------------------------------------------------

    @app.get("/api/v1/sessions/")
    async def list_sessions(page: int = 1, page_size: int = 50) -> JSONResponse:
        return JSONResponse(content=_paginate(list(sessions.values()), page, page_size))

    @app.post("/api/v1/sessions/")
    async def create_session(request: Request) -> JSONResponse:
        body = await request.json()
        errors: dict[str, list[str]] = {}
        session_type = body.get("session_type")
        if session_type is not None and session_type not in session_types:
            errors["session_type"] = [f"Type de séance invalide : {session_type}."]
        if body.get("setup") is not None and body.get("channels") is not None:
            errors["channels"] = ["Préciser `setup` ou `channels`, pas les deux."]
        if session_type == "calibration":
            if body.get("setup") is None:
                errors["setup"] = ["Une séance de calibration exige un setup."]
            if not body.get("calibration_type"):
                errors["calibration_type"] = [
                    "Type de calibration requis pour une séance de calibration."
                ]
        protocol_version = body.get("protocol_version", 1)
        if not isinstance(protocol_version, int) or protocol_version < 1:
            errors["protocol_version"] = ["Doit être un entier positif."]
        if errors:
            return _error_json(400, "validation_error", "La demande est invalide.", errors)
        session_id = f"ses-{uuid.uuid4().hex[:10]}"
        channels = [dict(c) for c in body.get("channels", [])]
        for index, channel in enumerate(channels):
            channel.setdefault("id", f"ch-{index}")
        sessions[session_id] = {
            "id": session_id,
            "athlete": body.get("athlete"),
            "session_type": session_type,
            "setup": body.get("setup"),
            "setup_declared": body.get("setup") is not None,
            "status": "created",
            "source": body.get("source"),
            "protocol_version": protocol_version,
            "calibration_type": body.get("calibration_type"),
            "created_at": _utcnow().isoformat(),
            "started_at": None,
            "ended_at": None,
            "warnings": [],
        }
        session_channels[session_id] = channels
        return JSONResponse(status_code=201, content=sessions[session_id])

    @app.get("/api/v1/sessions/{session_id}/")
    async def get_session(session_id: str) -> JSONResponse:
        session = sessions.get(session_id)
        if session is None:
            return _error_json(404, "not_found", "Séance introuvable.")
        return JSONResponse(content=session)

    @app.patch("/api/v1/sessions/{session_id}/")
    async def patch_session(session_id: str, request: Request) -> JSONResponse:
        session = sessions.get(session_id)
        if session is None:
            return _error_json(404, "not_found", "Séance introuvable.")
        updates = await request.json()
        for name in ("athlete", "session_type", "setup", "source", "calibration_type"):
            if name in updates:
                session[name] = updates[name]
        return JSONResponse(content=session)

    def _transition(session_id: str, target: str, allowed: set[str]) -> JSONResponse:
        session = sessions.get(session_id)
        if session is None:
            return _error_json(404, "not_found", "Séance introuvable.")
        if session["status"] not in allowed:
            return _error_json(
                409, "conflict", f"Impossible de passer à {target} depuis {session['status']}."
            )
        session["status"] = target
        if target == "recording":
            session["started_at"] = _utcnow().isoformat()
        else:
            session["ended_at"] = _utcnow().isoformat()
        return JSONResponse(content=session)

    @app.post("/api/v1/sessions/{session_id}/start/")
    async def start_session(session_id: str) -> JSONResponse:
        return _transition(session_id, "recording", {"created"})

    @app.post("/api/v1/sessions/{session_id}/complete/")
    async def complete_session(session_id: str) -> JSONResponse:
        return _transition(session_id, "completed", {"recording"})

    @app.post("/api/v1/sessions/{session_id}/cancel/")
    async def cancel_session(session_id: str) -> JSONResponse:
        return _transition(session_id, "cancelled", {"created", "recording"})

    @app.get("/api/v1/sessions/{session_id}/channels/")
    async def get_session_channels(session_id: str) -> JSONResponse:
        if session_id not in sessions:
            return _error_json(404, "not_found", "Séance introuvable.")
        return JSONResponse(content=session_channels.get(session_id, []))

    @app.put("/api/v1/sessions/{session_id}/channels/")
    async def replace_session_channels(session_id: str, request: Request) -> Response:
        if session_id not in sessions:
            return _error_json(404, "not_found", "Séance introuvable.")
        body = await request.json()
        channels = [dict(c) for c in body.get("channels", [])]
        for index, channel in enumerate(channels):
            channel.setdefault("id", f"ch-{index}")
        session_channels[session_id] = channels
        return Response(status_code=204)

    @app.get("/api/v1/sessions/{session_id}/devices/")
    async def get_session_devices(session_id: str) -> JSONResponse:
        if session_id not in sessions:
            return _error_json(404, "not_found", "Séance introuvable.")
        return JSONResponse(content=session_devices.get(session_id, []))

    @app.put("/api/v1/sessions/{session_id}/devices/")
    async def replace_session_devices(session_id: str, request: Request) -> Response:
        if session_id not in sessions:
            return _error_json(404, "not_found", "Séance introuvable.")
        body = await request.json()
        ids = body.get("devices", [])
        unknown = [d for d in ids if d not in devices]
        if unknown:
            details = {"devices": [f"Appareil inconnu : {d}." for d in unknown]}
            return _error_json(400, "validation_error", "La demande est invalide.", details)
        session_devices[session_id] = [devices[d] for d in ids]
        return Response(status_code=204)

    # --- Annotations -------------------------------------------------------------

    @app.get("/api/v1/sessions/{session_id}/annotations/")
    async def list_annotations(session_id: str, page: int = 1, page_size: int = 50) -> JSONResponse:
        if session_id not in sessions:
            return _error_json(404, "not_found", "Séance introuvable.")
        items = [a for key, a in annotations.items() if key.startswith(f"{session_id}:")]
        return JSONResponse(content=_paginate(items, page, page_size))

    @app.post("/api/v1/sessions/{session_id}/annotations/")
    async def create_annotation(session_id: str, request: Request) -> JSONResponse:
        if session_id not in sessions:
            return _error_json(404, "not_found", "Séance introuvable.")
        body = await request.json()
        annotation_id = uuid.uuid4().hex[:12]
        annotations[f"{session_id}:{annotation_id}"] = {
            "id": annotation_id,
            "kind": body.get("kind"),
            "offset_ms": body.get("offset_ms"),
            "text": body.get("text"),
            "metadata": body.get("metadata", {}),
            "created_at": _utcnow().isoformat(),
        }
        return JSONResponse(status_code=201, content=annotations[f"{session_id}:{annotation_id}"])

    @app.get("/api/v1/sessions/{session_id}/annotations/{annotation_id}/")
    async def get_annotation(session_id: str, annotation_id: str) -> JSONResponse:
        annotation = annotations.get(f"{session_id}:{annotation_id}")
        if annotation is None:
            return _error_json(404, "not_found", "Annotation introuvable.")
        return JSONResponse(content=annotation)

    @app.patch("/api/v1/sessions/{session_id}/annotations/{annotation_id}/")
    async def patch_annotation(
        session_id: str, annotation_id: str, request: Request
    ) -> JSONResponse:
        key = f"{session_id}:{annotation_id}"
        annotation = annotations.get(key)
        if annotation is None:
            return _error_json(404, "not_found", "Annotation introuvable.")
        body = await request.json()
        for name in ("kind", "offset_ms", "text"):
            if name in body:
                annotation[name] = body[name]
        if "metadata" in body:
            annotation["metadata"] = body["metadata"]
        return JSONResponse(content=annotation)

    @app.delete("/api/v1/sessions/{session_id}/annotations/{annotation_id}/")
    async def delete_annotation(session_id: str, annotation_id: str) -> Response:
        key = f"{session_id}:{annotation_id}"
        if key not in annotations:
            return _error_json(404, "not_found", "Annotation introuvable.")
        del annotations[key]
        return Response(status_code=204)

    # --- Ingestion -----------------------------------------------------------------

    @app.post("/api/v1/sessions/{session_id}/data/")
    async def send_data(session_id: str, request: Request) -> JSONResponse:
        if _current_user(request, state) is None:
            return _error_json(401, "authentication_required", "Authentification requise.")
        session = sessions.get(session_id)
        if session is None:
            return _error_json(404, "not_found", "Séance introuvable.")
        if session["status"] != "recording":
            return _error_json(
                409, "conflict", f"Séance non en cours d'enregistrement ({session['status']})."
            )
        raw = await request.body()
        if request.headers.get("content-encoding", "").lower() == "gzip":
            raw = gzip.decompress(raw)
        payload = json.loads(raw)
        items = payload if isinstance(payload, list) else [payload]
        received: list[int] = []
        duplicates: list[int] = []
        rejected: list[dict[str, Any]] = []
        streams: set[tuple[str, str]] = set()
        for item in items:
            device_id = str(item.get("device_id", ""))
            data_type = str(item.get("data_type", ""))
            sequence_number = item.get("sequence_number")
            streams.add((device_id, data_type))
            if (
                not device_id
                or not data_type
                or not isinstance(sequence_number, int)
                or sequence_number < 0
            ):
                rejected.append({"seq": sequence_number, "reason": "invalid_content"})
                continue
            key = (session_id, device_id, data_type, sequence_number)
            signature = json.dumps(
                {k: v for k, v in item.items() if k != "client_sent_at"},
                sort_keys=True,
                default=str,
            )
            existing = blocks.get(key)
            if existing is not None:
                if existing["signature"] == signature:
                    duplicates.append(sequence_number)
                else:
                    return _error_json(
                        409,
                        "conflict",
                        f"Contenu différent à la séquence {sequence_number} "
                        f"({device_id}, {data_type}).",
                    )
                continue
            received_at = _utcnow().isoformat()
            blocks[key] = {
                "signature": signature,
                "received_at": received_at,
                "dropped_samples": int(item.get("dropped_samples") or 0),
            }
            agg = stream_agg.setdefault(
                (session_id, device_id, data_type),
                {"count": 0, "max_seq": -1, "missing": set(), "dropped": 0, "last_at": ""},
            )
            agg["count"] += 1
            agg["dropped"] += int(item.get("dropped_samples") or 0)
            if sequence_number > agg["max_seq"]:
                agg["missing"].update(range(agg["max_seq"] + 1, sequence_number))
                agg["max_seq"] = sequence_number
            else:
                agg["missing"].discard(sequence_number)
            if received_at > agg["last_at"]:
                agg["last_at"] = received_at
            received.append(sequence_number)
        next_expected = None
        if len(streams) == 1:
            stream_device, stream_type = next(iter(streams))
            pointer_key = (session_id, stream_device, stream_type)
            pointer = stream_next.get(pointer_key, 0)
            while (session_id, stream_device, stream_type, pointer) in blocks:
                pointer += 1
            stream_next[pointer_key] = pointer
            next_expected = pointer
        return JSONResponse(
            content={
                "received": sorted(received),
                "duplicates": sorted(duplicates),
                "rejected": rejected,
                "next_expected": next_expected,
                "server_time": _utcnow().isoformat(),
                "warnings": [],
            }
        )

    @app.get("/api/v1/sessions/{session_id}/ingestion/")
    async def ingestion_stats(session_id: str) -> JSONResponse:
        if session_id not in sessions:
            return _error_json(404, "not_found", "Séance introuvable.")
        stats = []
        for device_id, data_type in sorted(
            (key[1], key[2]) for key in stream_agg if key[0] == session_id
        ):
            agg = stream_agg[(session_id, device_id, data_type)]
            stats.append(
                {
                    "device_id": device_id,
                    "data_type": data_type,
                    "blocks_received": agg["count"],
                    "last_sequence": agg["max_seq"],
                    "missing_sequences": sorted(agg["missing"]),
                    "dropped_samples": agg["dropped"],
                    "last_received_at": agg["last_at"],
                }
            )
        return JSONResponse(content={"devices": stats})

    # --- Injection de pannes (hors contrat, réservés aux tests) -----------------

    @app.get("/admin/state/")
    async def admin_state() -> JSONResponse:
        return JSONResponse(
            content={
                "users": {u.email: u.id for u in state.users.values()},
                "authorizations": [a.to_dict() for a in state.authorizations.values()],
                "blacklisted_jtis": len(state.blacklisted_jtis),
                "config": asdict(state.config),
            }
        )

    @app.post("/admin/users/")
    async def admin_users(body: AdminUserRequest) -> JSONResponse:
        try:
            user = state.create_user(body.email, body.first_name, body.last_name, body.password)
        except ValueError:
            return _error_json(409, "conflict", "Compte existant.")
        return JSONResponse(status_code=201, content={"id": user.id, "email": user.email})

    @app.post("/admin/config/")
    async def admin_config(body: AdminConfigRequest) -> JSONResponse:
        for name, value in body.model_dump(exclude_none=True).items():
            setattr(state.config, name, value)
        return JSONResponse(content=asdict(state.config))

    return app
