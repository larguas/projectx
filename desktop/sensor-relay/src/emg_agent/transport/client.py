"""P07 — Client HTTP typé vers le backend (httpx async).

- En-têtes de version sur chaque requête (``X-Protocol-Version``,
  ``X-Client-Version``, ``X-Client-Type``) + identifiant de requête
  (``X-Request-Id``) ;
- ``Content-Encoding: gzip`` sur l'envoi de blocs ;
- erreurs typées mappées depuis le format d'erreur du backend
  ``{"error": {code, message, details}}`` (corps particuliers pour 426/429).

L'authentification est portée par un ``httpx.Auth`` (``SessionAuth``, P06)
passé au constructeur : le client métier ne gère jamais les jetons.
"""

from __future__ import annotations

import email.utils
import gzip
import json
import uuid
from datetime import UTC, datetime
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from emg_agent.protocol.models import Block, iso_z
from emg_agent.protocol.versions import headers as _version_headers

T = TypeVar("T")

#: Timeout par défaut (lecture 10 s, connexion 5 s).
DEFAULT_TIMEOUT: httpx.Timeout = httpx.Timeout(10.0, connect=5.0)


# ---------------------------------------------------------------------------
# Erreurs typées
# ---------------------------------------------------------------------------


class BackendError(Exception):
    """Erreur de base : statut HTTP + code stable du backend + message."""

    status_code: int | None = None

    def __init__(self, message: str, *, code: str | None = None, details: Any = None) -> None:
        super().__init__(message)
        self.code = code
        self.details = details


class NetworkError(BackendError):
    """Échec réseau (connexion, timeout) — transitoire, à réessayer."""

    status_code = None


class ProtocolTooOld(BackendError):
    """426 — version de protocole sous le minimum supporté : arrêt bloquant."""

    status_code = 426

    def __init__(
        self,
        message: str,
        *,
        min_version: str | None = None,
        current_version: str | None = None,
        upgrade_url: str | None = None,
        code: str | None = None,
        details: Any = None,
    ) -> None:
        super().__init__(message, code=code or "protocol_too_old", details=details)
        self.min_version = min_version
        self.current_version = current_version
        self.upgrade_url = upgrade_url


class AuthRequired(BackendError):
    """401 — authentification requise (état ``reauth_required`` côté session)."""

    status_code = 401


class Forbidden(BackendError):
    """403 — droit manquant."""

    status_code = 403


class NotFound(BackendError):
    """404 — ressource inconnue."""

    status_code = 404


class Conflict(BackendError):
    """409 — conflit (état de séance, contenu différent à la même séquence…)."""

    status_code = 409


class ValidationFailed(BackendError):
    """400 — validation refusée (``details`` : champs → messages)."""

    status_code = 400


class RateLimited(BackendError):
    """429 — trop de requêtes ; ``retry_after`` en secondes (si fourni)."""

    status_code = 429

    def __init__(
        self,
        message: str,
        *,
        retry_after: float | None = None,
        code: str | None = None,
        details: Any = None,
    ) -> None:
        super().__init__(message, code=code or "rate_limited", details=details)
        self.retry_after = retry_after


class ServerError(BackendError):
    """5xx — erreur serveur, transitoire."""

    status_code = 500


# ---------------------------------------------------------------------------
# Helpers de validation (frontière réseau : jamais de fuite de pydantic)
# ----------------------------------------------------------------------------


def _parse[T: BaseModel](model_cls: type[T], response: httpx.Response, what: str) -> T:
    """Valide ``response.json()`` contre ``model_cls``.

    Un backend qui répond avec un JSON illisible ou hors schéma est en
    violation de contrat : on le surface comme ``BackendError`` (code
    ``incompatible_backend``) — jamais comme ``ValidationError`` brute qui
    remonterait hors du module vers le cœur du daemon, la CLI ou la boucle
    d'envoi, et ferait tomber le démarrage au premier incident.
    """
    try:
        return model_cls.model_validate(response.json())
    except (json.JSONDecodeError, ValidationError) as exc:
        raise BackendError(
            f"Réponse backend incompatible pour {what}",
            code="incompatible_backend",
        ) from exc


def _parse_list[T: BaseModel](model_cls: type[T], response: httpx.Response, what: str) -> list[T]:
    """Variante liste : ``response.json()`` doit être un tableau de ``model_cls``."""
    try:
        data = response.json()
        if not isinstance(data, list):
            raise TypeError("expected JSON list")
        return [model_cls.model_validate(item) for item in data]
    except (json.JSONDecodeError, ValidationError, TypeError) as exc:
        raise BackendError(
            f"Réponse backend incompatible pour {what}",
            code="incompatible_backend",
        ) from exc


# ---------------------------------------------------------------------------
# Modèles de réponse (sous-ensembles utiles au module ; ``extra="ignore"``)
# ---------------------------------------------------------------------------


class _WireModel(BaseModel):
    model_config = ConfigDict(extra="ignore")


class ProtocolLimits(_WireModel):
    """Limites d'ingestion configurables côté backend (``/protocol/``)."""

    max_blocks_per_request: int = 50
    max_block_bytes: int = 262_144
    max_samples_per_block: int = 8_192


class ProtocolInfo(_WireModel):
    current_version: str
    min_supported: str
    deprecated_versions: list[str] = Field(default_factory=list)
    upgrade_url: str | None = None
    limits: ProtocolLimits = Field(default_factory=ProtocolLimits)


class MeProfile(_WireModel):
    id: str
    email: str
    first_name: str | None = None
    last_name: str | None = None


class HealthStatus(_WireModel):
    status: str
    checks: dict[str, str] = Field(default_factory=dict)


class Paginated[T](BaseModel):
    """Page DRF standard (``count``/``next``/``previous``/``results``)."""

    count: int
    next: str | None = None
    previous: str | None = None
    results: list[T]


class Athlete(_WireModel):
    id: str
    email: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    sport: str | None = None


class DeviceModelRef(_WireModel):
    id: str
    manufacturer: str | None = None
    name: str | None = None


class DeviceModelInfo(DeviceModelRef):
    protocol_version: int | None = None
    connection_types: list[str] = Field(default_factory=list)
    capabilities: dict[str, Any] = Field(default_factory=dict)


class Device(_WireModel):
    id: str
    name: str | None = None
    device_model: DeviceModelRef | None = None
    serial_number: str | None = None
    firmware_version: str | None = None
    status: str | None = None


class SetupReference(_WireModel):
    """Référence compacte d'une version de setup (``id``, ``name``, ``version``)."""

    id: str
    name: str | None = None
    version: int | None = None


class SuggestedSetup(_WireModel):
    """Proposition « même placement que la dernière fois ? » (ou ``None``)."""

    setup: SetupReference | None = None


class AccessGrant(_WireModel):
    id: str
    athlete_id: str | None = None
    granted_by_id: str | None = None
    grantee_type: str | None = None
    grantee_coach_id: str | None = None
    grantee_team_id: str | None = None
    scopes: list[str] = Field(default_factory=list)
    status: str | None = None


class SetupChannel(_WireModel):
    channel_id: int
    units: str | None = None
    muscle: str | None = None
    side: str | None = None
    data_type: str | None = None
    calibration: dict[str, Any] | None = None


class SensorSetup(_WireModel):
    id: str
    name: str | None = None
    version: int = 1
    athlete: str | None = None
    is_current: bool = False
    channels: list[SetupChannel] = Field(default_factory=list)


class SessionInfo(_WireModel):
    id: str
    athlete: str | dict[str, Any] | None = None
    session_type: str | None = None
    setup: str | dict[str, Any] | None = None
    setup_declared: bool = False
    status: str | None = None
    source: str | None = None
    protocol_version: int | None = None
    calibration_type: str | None = None
    started_at: datetime | None = None
    ended_at: datetime | None = None
    warnings: list[str] = Field(default_factory=list)


class SessionChannelInfo(_WireModel):
    id: str
    device: str | dict[str, Any] | None = None
    channel_id: int
    muscle: str | dict[str, Any] | None = None
    side: str | None = None
    data_type: str | None = None
    units: str | None = None
    calibration: dict[str, Any] | None = None


class Annotation(_WireModel):
    id: str
    kind: str | None = None
    offset_ms: int | None = None
    text: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime | None = None


class RejectedBlock(_WireModel):
    """Bloc rejeté par le serveur.

    ``kind`` (``permanent``/``transient``) est optionnel : le contrat backend
    actuel n'envoie que ``{seq, reason}``, auquel cas c'est la raison qui
    sert à classer le rejet côté client.
    """

    seq: int
    reason: str
    kind: str | None = None


class IngestionReceipt(_WireModel):
    """Accusé de réception d'un lot de blocs (contrat feature 07 backend)."""

    received: list[int] = Field(default_factory=list)
    duplicates: list[int] = Field(default_factory=list)
    rejected: list[RejectedBlock] = Field(default_factory=list)
    next_expected: int | None = None
    server_time: datetime
    warnings: list[str] = Field(default_factory=list)


class IngestionDeviceStats(_WireModel):
    """Statistiques d'ingestion par (appareil, type de données)."""

    device_id: str
    data_type: str
    blocks_received: int = 0
    last_sequence: int | None = None
    missing_sequences: list[int] = Field(default_factory=list)
    dropped_samples: int = 0
    last_received_at: datetime | None = None


class IngestionStats(_WireModel):
    devices: list[IngestionDeviceStats] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Client
# ---------------------------------------------------------------------------


def _parse_retry_after(response: httpx.Response) -> float | None:
    """``Retry-After`` : secondes entières ou date HTTP."""
    raw = response.headers.get("retry-after")
    if raw is None:
        return None
    try:
        return max(0.0, float(raw))
    except ValueError:
        pass
    try:
        when = email.utils.parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        return None
    if when is None or when.tzinfo is None:
        return None
    delta = (when - datetime.now(UTC)).total_seconds()
    return max(0.0, delta)


def _error_from_response(response: httpx.Response) -> BackendError:
    """Construit l'erreur typée correspondant au statut de ``response``."""
    code: str | None = None
    message: str = f"Erreur HTTP {response.status_code}"
    details: Any = None
    try:
        body = response.json()
    except ValueError:
        body = None
    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict):
            code = err.get("code") if isinstance(err.get("code"), str) else None
            if isinstance(err.get("message"), str) and err["message"]:
                message = err["message"]
            details = err.get("details")

    status = response.status_code
    if status == 426:
        # Corps particulier (contrat feature 07) : pas le format d'erreur usuel.
        payload = body if isinstance(body, dict) else {}
        error: BackendError = ProtocolTooOld(
            message,
            min_version=payload.get("min_version") if isinstance(payload, dict) else None,
            current_version=payload.get("current_version") if isinstance(payload, dict) else None,
            upgrade_url=payload.get("upgrade_url") if isinstance(payload, dict) else None,
        )
    elif status == 429:
        error = RateLimited(
            message, retry_after=_parse_retry_after(response), code=code, details=details
        )
    elif status == 401:
        error = AuthRequired(message, code=code, details=details)
    elif status == 403:
        error = Forbidden(message, code=code, details=details)
    elif status == 404:
        error = NotFound(message, code=code, details=details)
    elif status == 409:
        error = Conflict(message, code=code, details=details)
    elif status == 400:
        error = ValidationFailed(message, code=code, details=details)
    elif status >= 500:
        error = ServerError(message, code=code, details=details)
    else:
        error = BackendError(message, code=code, details=details)
    error.status_code = status
    return error


def _block_to_wire(block: Block) -> dict[str, Any]:
    """Sérialisation fil d'un bloc (timestamps ISO-8601 ``Z``, PROTOCOL.md).

    Les champs optionnels nuls sont absents du fil (``block.schema.json`` ne
    tolère pas ``null`` : « sinon absent »).
    """
    data = block.model_dump(mode="json")
    data["acquisition_timestamp"] = iso_z(block.acquisition_timestamp)
    data["client_sent_at"] = iso_z(block.client_sent_at)
    return {key: value for key, value in data.items() if value is not None}


class BackendClient:
    """Client typé de l'API backend (une instance par processus).

    :param base_url: racine de l'API (ex. ``https://api.example.com/api/v1``) ;
    :param auth: ``httpx.Auth`` portant les jetons (``SessionAuth``, P06) ;
    :param timeout: timeouts httpx (défaut 10 s / connexion 5 s).
    """

    def __init__(
        self,
        base_url: str,
        *,
        auth: httpx.Auth | None = None,
        timeout: httpx.Timeout | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        if client is not None:
            self._client = client
        else:
            self._client = httpx.AsyncClient(
                base_url=self._base_url,
                auth=auth,
                timeout=timeout or DEFAULT_TIMEOUT,
            )

    async def aclose(self) -> None:
        await self._client.aclose()

    # -- interne ------------------------------------------------------------

    async def _request(
        self,
        method: str,
        path: str,
        *,
        json_body: Any = None,
        raw_body: bytes | None = None,
        extra_headers: dict[str, str] | None = None,
    ) -> httpx.Response:
        headers = {
            **_version_headers(),
            "X-Request-Id": str(uuid.uuid4()),
            **(extra_headers or {}),
        }
        try:
            response = await self._client.request(
                method, path, json=json_body, content=raw_body, headers=headers
            )
        except httpx.TransportError as exc:
            raise NetworkError(f"Échec réseau vers le backend : {exc.__class__.__name__}") from exc
        if response.status_code >= 400:
            raise _error_from_response(response)
        return response

    async def _get(self, path: str) -> httpx.Response:
        return await self._request("GET", path)

    # -- protocole / identité ----------------------------------------------

    async def protocol(self) -> ProtocolInfo:
        """``GET /protocol/`` — versions et limites (public)."""
        info, _ = await self.protocol_with_headers()
        return info

    async def protocol_with_headers(self) -> tuple[ProtocolInfo, dict[str, str]]:
        """``GET /protocol/`` + en-têtes de réponse (clés normalisées en minuscules)."""
        response = await self._get("/protocol/")
        headers = {key.lower(): value for key, value in response.headers.items()}
        return _parse(ProtocolInfo, response, "/protocol/"), headers

    async def me(self) -> MeProfile:
        response = await self._get("/users/me/")
        return _parse(MeProfile, response, "MeProfile")

    async def health(self) -> HealthStatus:
        """Sonde légère d'état du backend (Connection Manager)."""
        response = await self._get("/health/")
        return _parse(HealthStatus, response, "HealthStatus")

    # -- athlètes -------------------------------------------------------------

    async def list_athletes(self, *, page: int = 1, page_size: int = 50) -> Paginated[Athlete]:
        response = await self._get(f"/athletes/?page={page}&page_size={page_size}")
        return _parse(Paginated[Athlete], response, "Paginated[Athlete]")

    async def get_athlete(self, athlete_id: str) -> Athlete:
        response = await self._get(f"/athletes/{athlete_id}/")
        return _parse(Athlete, response, "Athlete")

    async def create_athlete(self, data: dict[str, Any]) -> Athlete:
        response = await self._request("POST", "/athletes/", json_body=data)
        return _parse(Athlete, response, "Athlete")

    async def suggested_setup(self, athlete_id: str) -> SuggestedSetup:
        """Placement de la dernière séance du sportif (ou ``setup=None``)."""
        response = await self._get(f"/athletes/{athlete_id}/sessions/suggested-setup/")
        return _parse(SuggestedSetup, response, "SuggestedSetup")

    # -- accès accordés ----------------------------------------------------------

    async def list_access_grants(
        self,
        *,
        status: str | None = None,
        grantee_type: str | None = None,
        page: int = 1,
        page_size: int = 50,
    ) -> Paginated[AccessGrant]:
        params = f"page={page}&page_size={page_size}"
        if status is not None:
            params = f"status={status}&{params}"
        if grantee_type is not None:
            params = f"grantee_type={grantee_type}&{params}"
        response = await self._get(f"/access-grants/?{params}")
        return _parse(Paginated[AccessGrant], response, "Paginated[AccessGrant]")

    # -- appareils et modèles --------------------------------------------------

    async def list_device_models(
        self, *, page: int = 1, page_size: int = 50
    ) -> Paginated[DeviceModelInfo]:
        response = await self._get(f"/device-models/?page={page}&page_size={page_size}")
        return _parse(Paginated[DeviceModelInfo], response, "Paginated[DeviceModelInfo]")

    async def list_devices(self, *, page: int = 1, page_size: int = 50) -> Paginated[Device]:
        response = await self._get(f"/devices/?page={page}&page_size={page_size}")
        return _parse(Paginated[Device], response, "Paginated[Device]")

    async def create_device(self, data: dict[str, Any]) -> Device:
        response = await self._request("POST", "/devices/", json_body=data)
        return _parse(Device, response, "Device")

    async def get_device(self, device_id: str) -> Device:
        response = await self._get(f"/devices/{device_id}/")
        return _parse(Device, response, "Device")

    async def patch_device(self, device_id: str, data: dict[str, Any]) -> Device:
        response = await self._request("PATCH", f"/devices/{device_id}/", json_body=data)
        return _parse(Device, response, "Device")

    async def delete_device(self, device_id: str) -> None:
        await self._request("DELETE", f"/devices/{device_id}/")

    # -- setups -----------------------------------------------------------------

    async def list_setups(self, *, page: int = 1, page_size: int = 50) -> Paginated[SensorSetup]:
        response = await self._get(f"/setups/?page={page}&page_size={page_size}")
        return _parse(Paginated[SensorSetup], response, "Paginated[SensorSetup]")

    async def get_setup(self, setup_id: str) -> SensorSetup:
        response = await self._get(f"/setups/{setup_id}/")
        return _parse(SensorSetup, response, "SensorSetup")

    async def create_setup(self, data: dict[str, Any]) -> SensorSetup:
        response = await self._request("POST", "/setups/", json_body=data)
        return _parse(SensorSetup, response, "SensorSetup")

    async def patch_setup(self, setup_id: str, data: dict[str, Any]) -> SensorSetup:
        response = await self._request("PATCH", f"/setups/{setup_id}/", json_body=data)
        return _parse(SensorSetup, response, "SensorSetup")

    async def delete_setup(self, setup_id: str) -> None:
        await self._request("DELETE", f"/setups/{setup_id}/")

    async def get_setup_channels(self, setup_id: str) -> list[SetupChannel]:
        response = await self._get(f"/setups/{setup_id}/channels/")
        return _parse_list(SetupChannel, response, "SetupChannel")

    async def replace_setup_channels(self, setup_id: str, channels: list[dict[str, Any]]) -> None:
        await self._request(
            "PUT", f"/setups/{setup_id}/channels/", json_body={"channels": channels}
        )

    # -- séances -------------------------------------------------------------------

    async def list_sessions(self, *, page: int = 1, page_size: int = 50) -> Paginated[SessionInfo]:
        response = await self._get(f"/sessions/?page={page}&page_size={page_size}")
        return _parse(Paginated[SessionInfo], response, "Paginated[SessionInfo]")

    async def create_session(self, data: dict[str, Any]) -> SessionInfo:
        response = await self._request("POST", "/sessions/", json_body=data)
        return _parse(SessionInfo, response, "SessionInfo")

    async def get_session(self, session_id: str) -> SessionInfo:
        response = await self._get(f"/sessions/{session_id}/")
        return _parse(SessionInfo, response, "SessionInfo")

    async def patch_session(self, session_id: str, data: dict[str, Any]) -> SessionInfo:
        response = await self._request("PATCH", f"/sessions/{session_id}/", json_body=data)
        return _parse(SessionInfo, response, "SessionInfo")

    async def start_session(self, session_id: str) -> SessionInfo:
        response = await self._request("POST", f"/sessions/{session_id}/start/")
        return _parse(SessionInfo, response, "SessionInfo")

    async def complete_session(self, session_id: str) -> SessionInfo:
        response = await self._request("POST", f"/sessions/{session_id}/complete/")
        return _parse(SessionInfo, response, "SessionInfo")

    async def cancel_session(self, session_id: str) -> SessionInfo:
        response = await self._request("POST", f"/sessions/{session_id}/cancel/")
        return _parse(SessionInfo, response, "SessionInfo")

    async def get_session_channels(self, session_id: str) -> list[SessionChannelInfo]:
        response = await self._get(f"/sessions/{session_id}/channels/")
        return _parse_list(SessionChannelInfo, response, "SessionChannelInfo")

    async def replace_session_channels(
        self, session_id: str, channels: list[dict[str, Any]]
    ) -> None:
        await self._request(
            "PUT", f"/sessions/{session_id}/channels/", json_body={"channels": channels}
        )

    async def get_session_devices(self, session_id: str) -> list[Device]:
        response = await self._get(f"/sessions/{session_id}/devices/")
        return _parse_list(Device, response, "Device")

    async def replace_session_devices(self, session_id: str, device_ids: list[str]) -> None:
        await self._request(
            "PUT", f"/sessions/{session_id}/devices/", json_body={"devices": device_ids}
        )

    # -- annotations ------------------------------------------------------------------

    async def list_annotations(
        self, session_id: str, *, page: int = 1, page_size: int = 50
    ) -> Paginated[Annotation]:
        response = await self._get(
            f"/sessions/{session_id}/annotations/?page={page}&page_size={page_size}"
        )
        return _parse(Paginated[Annotation], response, "Paginated[Annotation]")

    async def create_annotation(self, session_id: str, data: dict[str, Any]) -> Annotation:
        response = await self._request(
            "POST", f"/sessions/{session_id}/annotations/", json_body=data
        )
        return _parse(Annotation, response, "Annotation")

    async def get_annotation(self, session_id: str, annotation_id: str) -> Annotation:
        response = await self._get(f"/sessions/{session_id}/annotations/{annotation_id}/")
        return _parse(Annotation, response, "Annotation")

    async def patch_annotation(
        self, session_id: str, annotation_id: str, data: dict[str, Any]
    ) -> Annotation:
        response = await self._request(
            "PATCH", f"/sessions/{session_id}/annotations/{annotation_id}/", json_body=data
        )
        return _parse(Annotation, response, "Annotation")

    async def delete_annotation(self, session_id: str, annotation_id: str) -> None:
        await self._request("DELETE", f"/sessions/{session_id}/annotations/{annotation_id}/")

    # -- ingestion -----------------------------------------------------------------------

    async def send_blocks(self, session_id: str, blocks: list[Block]) -> IngestionReceipt:
        """``POST /sessions/{id}/data/`` — un lot de blocs (JSON gzippé)."""
        body = json.dumps(
            [_block_to_wire(block) for block in blocks], separators=(",", ":")
        ).encode("utf-8")
        response = await self._request(
            "POST",
            f"/sessions/{session_id}/data/",
            raw_body=gzip.compress(body),
            extra_headers={"Content-Type": "application/json", "Content-Encoding": "gzip"},
        )
        return _parse(IngestionReceipt, response, "IngestionReceipt")

    async def ingestion_stats(self, session_id: str) -> IngestionStats:
        """``GET /sessions/{id}/ingestion/`` — statistiques et trous de séquence."""
        response = await self._get(f"/sessions/{session_id}/ingestion/")
        return _parse(IngestionStats, response, "IngestionStats")
