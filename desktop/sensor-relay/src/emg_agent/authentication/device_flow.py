"""Flux « device code » (P06) : demande de code, attente d'approbation, polling des jetons.

Le module ne connaît que le contrat HTTP du backend (feature 02) :

- ``POST /api/v1/auth/device/code/`` → code à afficher + URI d'approbation ;
- ``POST /api/v1/auth/device/token/`` → polling, codes d'erreur stables
  (``authorization_pending``, ``slow_down``, ``access_denied``, ``expired_token``,
  ``invalid_grant``).

Le ``device_code`` est un secret : il ne doit jamais apparaître dans les logs.
Seul le ``user_code`` est affiché — c'est lui que l'utilisateur lit dans le
navigateur pour approuver la connexion.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable, Coroutine
from dataclasses import dataclass
from typing import Any

import httpx

from emg_agent.authentication.types import TokenPair
from emg_agent.logging import get_logger
from emg_agent.platform import get_platform

#: Chemins du contrat d'authentification (feature 02).
DEVICE_CODE_PATH: str = "/api/v1/auth/device/code/"
DEVICE_TOKEN_PATH: str = "/api/v1/auth/device/token/"

#: Codes d'erreur stables du polling des jetons.
AUTHORIZATION_PENDING: str = "authorization_pending"
SLOW_DOWN: str = "slow_down"
ACCESS_DENIED: str = "access_denied"
EXPIRED_TOKEN: str = "expired_token"
INVALID_GRANT: str = "invalid_grant"

#: Pas d'augmentation de l'intervalle en cas de ``slow_down`` (plafond inclus).
SLOW_DOWN_STEP_SECONDS: float = 5.0
MAX_POLL_INTERVAL_SECONDS: float = 30.0

#: Garde-fou anti busy-loop si le serveur renvoie un intervalle < 1 s.
MIN_POLL_INTERVAL_SECONDS: float = 1.0


class DeviceFlowError(Exception):
    """Échec du flux device code ; ``code`` porte le code stable backend (ou None)."""

    def __init__(self, message: str, *, code: str | None = None) -> None:
        super().__init__(message)
        self.code = code


class AccessDeniedError(DeviceFlowError):
    """L'utilisateur a refusé l'autorisation."""


class CodeExpiredError(DeviceFlowError):
    """Code device expiré (backend) ou délai maximal d'attente atteint (client)."""


class InvalidGrantError(DeviceFlowError):
    """Code device inconnu ou déjà consommé."""


class DeviceFlowCancelled(Exception):
    """Annulation volontaire du flux par l'utilisateur (ce n'est pas une erreur)."""


@dataclass(frozen=True, slots=True)
class DeviceCodeInfo:
    """Réponse de ``POST /auth/device/code/`` (le ``device_code`` est un secret)."""

    device_code: str
    user_code: str
    verification_uri: str
    expires_in: int
    interval: int


def _parse_error(response: httpx.Response) -> tuple[str | None, str]:
    """Extrait ``(code stable, message)`` du format d'erreur ``{"error": {...}}``."""
    try:
        body = response.json()
    except ValueError:
        return None, f"Erreur HTTP {response.status_code}"
    error = body.get("error") if isinstance(body, dict) else None
    if not isinstance(error, dict):
        return None, f"Erreur HTTP {response.status_code}"
    code = error.get("code")
    message = error.get("message")
    if isinstance(message, str) and message:
        text = message
    else:
        text = f"Erreur HTTP {response.status_code}"
    return (str(code) if isinstance(code, str) else None), text


async def request_device_code(
    client: httpx.AsyncClient,
    api_base_url: str,
    *,
    client_type: str = "pc_agent",
    client_name: str | None = None,
    client_version: str | None = None,
) -> DeviceCodeInfo:
    """Demande un code device ; retourne le code à afficher et l'URI d'approbation.

    Lève :class:`DeviceFlowError` en cas d'erreur réseau ou de refus serveur.
    """
    log = get_logger()
    payload: dict[str, str] = {"client_type": client_type}
    if client_name is not None:
        payload["client_name"] = client_name
    if client_version is not None:
        payload["client_version"] = client_version
    try:
        response = await client.post(f"{api_base_url}{DEVICE_CODE_PATH}", json=payload)
    except httpx.HTTPError as exc:
        raise DeviceFlowError(f"Impossible de joindre le serveur : {exc}") from exc
    if response.status_code != 201:
        code, message = _parse_error(response)
        log.error("device_code_refuse", status=response.status_code, error_code=code)
        raise DeviceFlowError(message, code=code)
    body = response.json()
    info = DeviceCodeInfo(
        device_code=str(body["device_code"]),
        user_code=str(body["user_code"]),
        verification_uri=str(body["verification_uri"]),
        expires_in=int(body["expires_in"]),
        interval=int(body["interval"]),
    )
    log.info("device_code_obtenu", user_code=info.user_code, expires_in=info.expires_in)
    return info


async def _sleep_cancellable(
    seconds: float,
    cancel_event: asyncio.Event | None,
    sleep: Callable[[float], Coroutine[Any, Any, None]],
) -> None:
    """Dort ``seconds`` ; lève :class:`DeviceFlowCancelled` si l'annulation est demandée."""
    if cancel_event is None:
        await sleep(seconds)
        return
    sleeper = asyncio.create_task(sleep(seconds))
    canceller = asyncio.create_task(cancel_event.wait())
    try:
        await asyncio.wait({sleeper, canceller}, return_when=asyncio.FIRST_COMPLETED)
        if cancel_event.is_set():
            raise DeviceFlowCancelled("Flux device code annulé.")
    finally:
        sleeper.cancel()
        canceller.cancel()


async def await_authorization(
    client: httpx.AsyncClient,
    api_base_url: str,
    code: DeviceCodeInfo,
    *,
    cancel_event: asyncio.Event | None = None,
    sleep: Callable[[float], Coroutine[Any, Any, None]] = asyncio.sleep,
    now: Callable[[], float] = time.monotonic,
) -> TokenPair:
    """Poll ``/auth/device/token/`` jusqu'à l'approbation (ou une erreur terminale).

    - ``authorization_pending`` → on attend l'intervalle ;
    - ``slow_down`` → on augmente l'intervalle (pas de 5 s, plafond 30 s) ;
    - ``access_denied`` / ``expired_token`` / ``invalid_grant`` → erreur terminale ;
    - délai maximal : ``code.expires_in`` — le flux s'arrête de lui-même.

    Annulation : via ``cancel_event`` (→ :class:`DeviceFlowCancelled`) ou par
    annulation du task appelant (``asyncio.CancelledError`` se propage). Le flux
    n'a aucun état local à remonter : l'interruption est toujours propre.

    ``sleep`` et ``now`` sont des points d'injection pour les tests ; en
    production ce sont le temps réel et l'horloge monotone de la boucle.
    """
    log = get_logger()
    url = f"{api_base_url}{DEVICE_TOKEN_PATH}"
    interval = max(float(code.interval), MIN_POLL_INTERVAL_SECONDS)
    deadline = now() + code.expires_in
    log.info(
        "device_flow_attente",
        user_code=code.user_code,
        interval=interval,
        expires_in=code.expires_in,
    )
    while True:
        if cancel_event is not None and cancel_event.is_set():
            raise DeviceFlowCancelled("Flux device code annulé.")
        if now() >= deadline:
            log.warning("device_flow_delai_maximal", user_code=code.user_code)
            raise CodeExpiredError("Délai maximal atteint sans approbation.", code=EXPIRED_TOKEN)
        try:
            response = await client.post(url, json={"device_code": code.device_code})
        except httpx.HTTPError as exc:
            # Panne réseau transitoire : on journalise et on retente jusqu'au délai maximal.
            log.warning("device_flow_polling_erreur_reseau", error=str(exc))
            await _sleep_cancellable(interval, cancel_event, sleep)
            continue
        if response.status_code == 200:
            body = response.json()
            log.info("device_flow_autorise", user_code=code.user_code)
            return TokenPair(access=str(body["access"]), refresh=str(body["refresh"]))
        error_code, message = _parse_error(response)
        if response.status_code != 400 or error_code is None:
            raise DeviceFlowError(
                f"Réponse inattendue du serveur (HTTP {response.status_code}).",
                code=error_code,
            )
        # NB : en pattern ``match``, seuls les littéraux comparent par valeur —
        # les constantes ci-dessus servent de référence (et à l'API publique).
        match error_code:
            case "authorization_pending":
                pass  # État normal : on attend l'intervalle.
            case "slow_down":
                interval = min(interval + SLOW_DOWN_STEP_SECONDS, MAX_POLL_INTERVAL_SECONDS)
                log.info("device_flow_slow_down", new_interval=interval)
            case "access_denied":
                raise AccessDeniedError(message, code=ACCESS_DENIED)
            case "expired_token":
                raise CodeExpiredError(message, code=EXPIRED_TOKEN)
            case "invalid_grant":
                raise InvalidGrantError(message, code=INVALID_GRANT)
            case _:
                raise DeviceFlowError(f"Code d'erreur inconnu : {error_code}.", code=error_code)
        await _sleep_cancellable(interval, cancel_event, sleep)


async def run_device_flow(
    client: httpx.AsyncClient,
    api_base_url: str,
    *,
    open_url: Callable[[str], None] | None = None,
    on_code: Callable[[DeviceCodeInfo], None] | None = None,
    cancel_event: asyncio.Event | None = None,
    sleep: Callable[[float], Coroutine[Any, Any, None]] = asyncio.sleep,
    now: Callable[[], float] = time.monotonic,
) -> TokenPair:
    """Flux complet : code → affichage + ouverture du lien d'approbation → polling.

    ``open_url`` par défaut : ``get_platform().open_url`` (méthode synchrone,
    exécutée dans un exécuteur). Si le navigateur ne peut pas être ouvert, le
    flux n'est pas cassé — l'URI a été affichée, l'utilisateur peut saisir le
    code manuellement. ``on_code`` (optionnel) reçoit le code dès son obtention
    (la CLI s'en sert pour afficher un message formaté).
    """
    log = get_logger()
    info = await request_device_code(client, api_base_url)
    if on_code is not None:
        on_code(info)
    else:
        log.info(
            "device_flow_affichage",
            user_code=info.user_code,
            verification_uri=info.verification_uri,
        )
    opener = open_url if open_url is not None else get_platform().open_url
    try:
        await asyncio.to_thread(opener, info.verification_uri)
    except Exception as exc:  # le navigateur n'est pas critique pour le flux
        log.warning("device_flow_open_url_echec", error=str(exc))
    return await await_authorization(
        client, api_base_url, info, cancel_event=cancel_event, sleep=sleep, now=now
    )
