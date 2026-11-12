"""Faux backend d'authentification (FastAPI) — double de test du backend réel.

Miroir du contrat réel (feature 02) sous ``/api/v1/`` :

- ``POST /auth/device/code/``, ``POST /auth/device/token/`` (flux device code,
  mêmes codes d'erreur stables : ``authorization_pending``, ``slow_down``,
  ``access_denied``, ``expired_token``, ``invalid_grant``) ;
- ``POST /auth/refresh/`` (rotation + blacklist de l'ancien refresh,
  ``client_revoked`` si le client a été révoqué) ;
- ``POST /auth/logout/`` (blacklist du refresh transmis) ;
- ``GET /users/me/``, ``GET /auth/clients/``, ``DELETE /auth/clients/<id>/``.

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
import hashlib
import hmac
import json
import secrets
import time
import uuid
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from typing import Literal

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
        self._now = clock if clock is not None else time.time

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

    app = FastAPI(title="EMG fake backend (P06)")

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
