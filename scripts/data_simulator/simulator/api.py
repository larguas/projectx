"""Client de l'API publique du backend EMG (aucune connaissance interne).

Couvre le cycle complet d'une séance simulée :

1. compte : inscription (``POST /auth/register/``) ou connexion existante ;
2. catalogue : muscles (``GET /muscles/``), modèles de capteurs
   (``GET /device-models/``) — lecture seule, donc découverts à l'exécution ;
3. matériel : création des appareils (``POST /devices/``) ;
4. séance : profil sportif (``POST /athletes/``), création
   (``POST /sessions/``), déclaration manuelle des canaux
   (``PUT /sessions/{id}/channels/``), démarrage, ingestion
   (``POST /sessions/{id}/data/``), terminaison ;
5. vérification a posteriori : stats d'ingestion et fichiers bruts consolidés.

Seuls les chemins ``/api/v1/...`` documentés dans l'OpenAPI sont utilisés —
le simulateur doit continuer à fonctionner si le backend est déployé ailleurs.
"""

from __future__ import annotations

import gzip
from dataclasses import dataclass, field
from typing import Any

import httpx


class ApiError(RuntimeError):
    """Erreur HTTP de l'API (statut + corps, pour le rapport du simulateur)."""

    def __init__(self, status: int, body: Any, url: str) -> None:
        super().__init__(f"HTTP {status} sur {url}")
        self.status = status
        self.body = body
        self.url = url


@dataclass
class Account:
    """Compte utilisé pour la run (inscrit à la volée ou existant)."""

    email: str
    password: str
    registered: bool = False


@dataclass
class ApiClient:
    """Client HTTP minimal, synchronisé (une run = un thread)."""

    base_url: str
    account: Account
    protocol_version: str = "1.0"
    client_type: str = "simulator"
    client_version: str = "0.1.0"
    timeout: float = 30.0
    _access_token: str | None = field(default=None, repr=False)

    def __post_init__(self) -> None:
        self.base_url = self.base_url.rstrip("/")
        self._http = httpx.Client(
            base_url=self.base_url,
            timeout=self.timeout,
            headers={
                "X-Protocol-Version": self.protocol_version,
                "X-Client-Type": self.client_type,
                "X-Client-Version": self.client_version,
            },
        )

    # --- cycle de vie ---------------------------------------------------------

    def __enter__(self) -> ApiClient:
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.close()

    def close(self) -> None:
        self._http.close()

    # --- bas niveau ------------------------------------------------------------

    def _request(
        self,
        method: str,
        path: str,
        *,
        json_body: Any = None,
        raw_body: bytes | None = None,
        content_type: str = "application/json",
        content_encoding: str | None = None,
        auth: bool = True,
    ) -> httpx.Response:
        headers: dict[str, str] = {}
        if auth and self._access_token is not None:
            headers["Authorization"] = f"Bearer {self._access_token}"
        if raw_body is not None:
            headers["Content-Type"] = content_type
            if content_encoding is not None:
                headers["Content-Encoding"] = content_encoding
            response = self._http.request(method, path, content=raw_body, headers=headers)
        else:
            response = self._http.request(method, path, json=json_body, headers=headers)
        if response.status_code >= 400:
            try:
                body: Any = response.json()
            except ValueError:
                body = response.text[:500]
            raise ApiError(response.status_code, body, str(response.url)) from None
        return response

    @staticmethod
    def _json_or_list(response: httpx.Response) -> Any:
        data = response.json()
        # Pagination DRF : {"results": [...]} si paginé, liste sinon.
        if isinstance(data, dict) and "results" in data:
            return data["results"]
        return data

    # --- authentification -------------------------------------------------------

    def register(self) -> None:
        """Inscrit un compte neuf (email unique par run)."""
        self._request(
            "POST",
            "/api/v1/auth/register/",
            json_body={
                "email": self.account.email,
                "password": self.account.password,
                "first_name": "Simu",
                "last_name": "Loadtest",
            },
            auth=False,
        )
        self.account.registered = True

    def login(self) -> None:
        response = self._request(
            "POST",
            "/api/v1/auth/login/",
            json_body={"email": self.account.email, "password": self.account.password},
            auth=False,
        )
        self._access_token = response.json()["access"]

    def authenticate(self, register: bool = False) -> None:
        """Inscrit un compte neuf (``register=True``, défaut des runs) puis se connecte.

        L'inscription ne renvoie pas de jeton (corps ``UserSerializer``) : la
        connexion suit dans tous les cas pour obtenir la paire JWT.
        """
        if register:
            self.register()
        self.login()

    # --- catalogues ---------------------------------------------------------------

    def list_muscles(self) -> list[dict]:
        return self._json_or_list(self._request("GET", "/api/v1/muscles/"))

    def list_device_models(self) -> list[dict]:
        return self._json_or_list(self._request("GET", "/api/v1/device-models/"))

    # --- matériel -------------------------------------------------------------------

    def create_device(self, device_model_id: str, serial_number: str, name: str) -> dict:
        response = self._request(
            "POST",
            "/api/v1/devices/",
            json_body={
                "device_model": device_model_id,
                "serial_number": serial_number,
                "name": name,
            },
        )
        return response.json()

    # --- séance -----------------------------------------------------------------------

    def create_athlete_profile(self) -> dict:
        """Profil sportif du compte (créé une fois ; idempotent côté client)."""
        existing = self._json_or_list(self._request("GET", "/api/v1/athletes/"))
        for profile in existing:
            if profile.get("email") == self.account.email:
                return profile
        response = self._request(
            "POST",
            "/api/v1/athletes/",
            json_body={
                "date_of_birth": "1995-06-01",
                "sex": "male",
                "height_cm": 180,
                "weight_kg": 75,
                "dominant_side": "right",
                "sport": "Simulateur",
            },
        )
        return response.json()

    def create_session(self, athlete_id: str) -> dict:
        """Séance d'entraînement SANS setup : canaux déclarés manuellement ensuite."""
        response = self._request(
            "POST",
            "/api/v1/sessions/",
            json_body={"athlete": athlete_id, "session_type": "training"},
        )
        return response.json()

    def replace_channels(self, session_id: str, channels: list[dict]) -> list[dict]:
        """Déclaration manuelle COMPLÈTE des canaux (``PUT``, atomique)."""
        response = self._request(
            "PUT", f"/api/v1/sessions/{session_id}/channels/", json_body={"channels": channels}
        )
        return self._json_or_list(response)

    def start_session(self, session_id: str) -> dict:
        response = self._request("POST", f"/api/v1/sessions/{session_id}/start/")
        return response.json()

    def complete_session(self, session_id: str) -> dict:
        response = self._request("POST", f"/api/v1/sessions/{session_id}/complete/")
        return response.json()

    # --- ingestion ---------------------------------------------------------------------

    def ingest(
        self,
        session_id: str,
        payload: Any,
        *,
        encoding: str = "json",
    ) -> httpx.Response:
        """Envoie un bloc ou une liste de blocs (``POST /sessions/{id}/data/``).

        ``encoding`` : ``"json"`` (corps clair) ou ``"gzip"`` (JSON compressé,
        ``Content-Encoding: gzip`` — accepté et recommandé par le protocole 1.0).
        """
        import json as _json

        body = _json.dumps(payload, separators=(",", ":")).encode("utf-8")
        if encoding == "gzip":
            body = gzip.compress(body)
        return self._request(
            "POST",
            f"/api/v1/sessions/{session_id}/data/",
            raw_body=body,
            content_encoding="gzip" if encoding == "gzip" else None,
        )

    # --- vérification a posteriori ---------------------------------------------------------

    def get_session(self, session_id: str) -> dict:
        return self._request("GET", f"/api/v1/sessions/{session_id}/").json()

    def ingestion_stats(self, session_id: str) -> Any:
        return self._json_or_list(self._request("GET", f"/api/v1/sessions/{session_id}/ingestion/"))

    def raw_files(self, session_id: str) -> list[dict]:
        return self._json_or_list(self._request("GET", f"/api/v1/sessions/{session_id}/raw-files/"))
