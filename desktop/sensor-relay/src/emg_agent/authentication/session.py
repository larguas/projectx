"""Session d'authentification (P06) : jetons en mémoire, refresh avant expiration.

L'agent ne saisit jamais de mot de passe : la session naît du flux « device code »
(voir ``device_flow``) et vit ensuite par **rotation** des jetons.

Règles implémentées ici (spec P06, tâche 3) :

- **Rafraîchissement avant expiration** : l'access token porte sa date d'expiration
  dans le claim ``exp`` ; on renouvelle quand il reste moins de
  ``refresh_margin_seconds`` de validité (pas de vérification de signature locale —
  la confiance vient du backend, comme pour tout JWT consommé par un client).
- **Rotation persistée immédiatement et de façon atomique** : à chaque renouvellement,
  l'ancien refresh est blacklisté côté serveur ; la nouvelle paire est donc écrite
  dans le trousseau (``TokenStore.save``, écriture atomique) avant toute autre chose.
- **Un seul rafraîchissement à la fois** : verrou asyncio + double vérification —
  dix requêtes parallèles sur un jeton expiré produisent UN appel ``/auth/refresh/``.
- **Sur 401** : un rafraîchissement forcé puis un nouvel essai de la requête ; si le
  refresh est refusé (client révoqué, refresh blacklisté/expiré…) ou impossible,
  la session passe en état ``reauth_required`` (événement à observer) — jamais de
  boucle infinie.
- **Déconnexion** : ``logout()`` blackliste le refresh côté serveur puis supprime
  l'entrée locale (l'ordre compte : si le réseau échoue, la session locale est
  conservée pour pouvoir réessayer).

Le client httpx des endpoints de jetons est un client « nu » (sans ``Auth``) fourni
par l'appelant : les appels refresh/logout ne doivent pas repasser par le flux
d'authentification, sinon boucle. Le ``httpx.Auth`` partagé par tout le reste du
client (P07) est :class:`SessionAuth`, en bas de module.

Aucun jeton n'apparaît dans les logs (règle absolue du module).
"""

from __future__ import annotations

import asyncio
import base64
import json
import time
from collections.abc import AsyncGenerator, Callable
from typing import Any

import httpx

from emg_agent.authentication.token_store import TokenStore, TokenStoreError
from emg_agent.authentication.types import TokenPair
from emg_agent.logging import get_logger

#: Chemins du contrat d'authentification (feature 02).
REFRESH_PATH: str = "/api/v1/auth/refresh/"
LOGOUT_PATH: str = "/api/v1/auth/logout/"

#: Marge de sécurité avant expiration de l'access token (renouvellement anticipé).
DEFAULT_REFRESH_MARGIN_SECONDS: float = 30.0


def _decode_claims(token: str) -> dict[str, Any] | None:
    """Charge utile d'un JWT sans vérification de signature (``None`` si illisible).

    La session n'a besoin que du claim ``exp`` pour le renouvellement anticipé ;
    la validité réelle est tranchée par le backend à chaque requête.
    """
    parts = token.split(".")
    if len(parts) != 3:
        return None
    payload_b64 = parts[1]
    padding = "=" * (-len(payload_b64) % 4)
    try:
        raw = json.loads(base64.urlsafe_b64decode(payload_b64 + padding))
    except (ValueError, UnicodeDecodeError):
        return None
    return raw if isinstance(raw, dict) else None


def _access_expiry(token: str) -> float | None:
    """Instant d'expiration (epoch) de l'access token, ou ``None`` si inconnu."""
    claims = _decode_claims(token)
    if claims is None:
        return None
    exp = claims.get("exp")
    return float(exp) if isinstance(exp, (int, float)) else None


class AuthSession:
    """Session authentifiée : paire de jetons en mémoire + rotation persistée.

    - ``client`` : client httpx **sans** ``Auth`` dédié aux endpoints de jetons
      (refresh/logout) — jamais le client métier, sous peine de boucle ;
    - ``api_base_url`` : racine du backend (les chemins sont ajoutés ici) ;
    - ``store`` : stockage des jetons (trousseau OS ou fichier dev) ; la rotation
      y est persistée immédiatement (écriture atomique) ;
    - ``now`` : horloge injectable (tests) ; en production ``time.time``.

    État public : ``pair`` (``None`` si déconnecté), ``reauth_required`` +
    ``reauth_event`` (état « il faut refaire le flux device code »).
    """

    def __init__(
        self,
        client: httpx.AsyncClient,
        api_base_url: str,
        store: TokenStore,
        *,
        now: Callable[[], float] = time.time,
        refresh_margin_seconds: float = DEFAULT_REFRESH_MARGIN_SECONDS,
    ) -> None:
        self._client = client
        self._api_base_url = api_base_url.rstrip("/")
        self._store = store
        self._now = now
        self._margin = refresh_margin_seconds
        self._pair: TokenPair | None = None
        self._lock = asyncio.Lock()
        self._reauth_required = False
        self.reauth_event = asyncio.Event()

    # --- État -----------------------------------------------------------------

    @property
    def pair(self) -> TokenPair | None:
        """Paire de jetons courante (``None`` si jamais connecté ou après logout)."""
        return self._pair

    @property
    def reauth_required(self) -> bool:
        """Vrai quand une nouvelle connexion (flux device code) est nécessaire."""
        return self._reauth_required

    def _enter_reauth(self, reason: str) -> None:
        if not self._reauth_required:
            self._reauth_required = True
            self.reauth_event.set()
            get_logger().warning("session_reauth_necessaire", raison=reason)

    # --- Cycle de vie -----------------------------------------------------------

    async def login(self, pair: TokenPair) -> None:
        """Installe une paire fraîchement obtenue (flux device code).

        Persiste immédiatement dans le trousseau ; lève si l'écriture échoue
        (la session n'est pas installée : rien de silencieux).
        """
        await self._install(pair)
        get_logger().info("session_connectee")

    async def _install(self, pair: TokenPair) -> None:
        """Met à jour l'état mémoire + persistance atomique (login et rotation)."""
        self._pair = pair
        self._reauth_required = False
        self.reauth_event.clear()
        await self._store.save(pair)

    async def restore(self, pair: TokenPair) -> None:
        """Restaure une paire chargée depuis le trousseau (nouveau processus).

        Contrairement à :meth:`login`, ne réécrit pas le stockage : la paire vient
        d'être lue et n'a pas changé. C'est par ici que la session survit au
        redémarrage de l'agent (critère P06).
        """
        self._pair = pair
        self._reauth_required = False
        self.reauth_event.clear()
        get_logger().info("session_restaurée")

    # --- Rafraîchissement -------------------------------------------------------

    def _is_stale(self, pair: TokenPair) -> bool:
        """Vrai si l'access token est expiré ou arrive à expiration (marge incluse)."""
        expiry = _access_expiry(pair.access)
        if expiry is None:
            return False  # pas de claim ``exp`` : on laisse le backend trancher (401 → refresh)
        return self._now() >= expiry - self._margin

    async def prepare_request(self, request: httpx.Request) -> httpx.Request:
        """Prépare une requête sortante : injection du Bearer, refresh anticipé si besoin.

        Mutate ``request`` en place et le retourne (le flux httpx renvoie ensuite
        la réponse au point de suspension). Sans session ou en état
        ``reauth_required`` : la requête part sans en-tête d'autorisation — le 401
        éventuel remonte tel quel, sans tentative de refresh supplémentaire.
        """
        if self._reauth_required or self._pair is None:
            return request
        pair = await self._ensure_fresh_pair()
        if pair is None:
            # Relecture via la propriété : le refresh vient peut-être d'entrer la
            # session en ``reauth_required`` (mypy conserve le rétrécissement des
            # attributs au-delà des points de suspension).
            if self.reauth_required:
                # Session morte (refresh refusé : client révoqué, refresh blacklisté…) :
                # on n'envoie pas un jeton qu'on ne pourra pas renouveler — le 401
                # remonte tel quel, sans nouvel essai.
                return request
            # Échec transitoire (réseau) : on envoie quand même le jeton courant plutôt
            # que rien — s'il est mort, le 401 suivra la logique usuelle. ``self._pair``
            # n'est pas modifié par un refresh en échec (vérifié au début de méthode).
            pair = self._pair
        request.headers["Authorization"] = f"Bearer {pair.access}"
        return request

    async def _ensure_fresh_pair(self) -> TokenPair | None:
        """Retourne une paire valide, en rafraîchissant d'abord si elle est périmée."""
        pair = self._pair
        if pair is None or not self._is_stale(pair):
            return pair
        return await self._refresh_locked(force=False)

    async def refresh_on_401(self) -> TokenPair | None:
        """Appelé par le flux httpx après un 401 : UN refresh forcé, puis nouvel essai.

        Retourne la nouvelle paire à réinjecter, ou ``None`` si la session passe en
        état ``reauth_required`` (le 401 initial remonte alors tel quel).
        """
        if self._reauth_required:
            return None
        if self._pair is None:
            self._enter_reauth("aucune session active")
            return None
        return await self._refresh_locked(force=True)

    async def _refresh_locked(self, *, force: bool) -> TokenPair | None:
        """Verrou « un seul rafraîchissement à la fois » + double vérification.

        Les coroutines concurrentes s'empilent sur le verrou ; celle qui a réussi
        le refresh installe la nouvelle paire, les autres la constatent au
        réveil (double vérification) et ne rappellent pas ``/auth/refresh/``.
        """
        async with self._lock:
            pair = self._pair
            if pair is None:
                return None
            if not force and not self._is_stale(pair):
                return pair  # une autre coroutine a déjà rafraîchi pendant l'attente
            return await self._do_refresh()

    async def _do_refresh(self) -> TokenPair | None:
        """Appel ``POST /auth/refresh/`` + installation de la paire retournée.

        - réseau indisponible ou 5xx → avertissement, paire courante conservée (état
          inchangé : le refresh token est toujours valide, nouvelle tentative ensuite) ;
        - 4xx (``client_revoked``, refresh blacklisté…) → état ``reauth_required`` ;
        - succès → rotation : l'ancien refresh est mort côté serveur, la nouvelle
          paire est persistée immédiatement (atomique) avant de servir quoi que ce soit.
        """
        log = get_logger()
        pair = self._pair
        assert pair is not None  # appelé sous verrou après vérification
        try:
            response = await self._client.post(
                f"{self._api_base_url}{REFRESH_PATH}", json={"refresh": pair.refresh}
            )
        except httpx.HTTPError as exc:
            log.warning("refresh_echec_reseau", error=str(exc))
            return None  # état inchangé : la paire courante sera retentée à la prochaine requête
        if response.status_code != 200:
            code, _message = _parse_error(response)
            if response.status_code >= 500:
                # Panne serveur transitoire (P13) : le refresh token est toujours valide.
                # On conserve la paire courante et on retentera au prochain appel —
                # entrer en ``reauth_required`` ici serait irréversible sans nouveau
                # login (aucune requête ne peut plus lever cet état ensuite).
                log.warning("refresh_echec_serveur", status=response.status_code, error_code=code)
                return None
            self._enter_reauth(f"refresh refusé (code={code})")
            log.warning("refresh_refuse", status=response.status_code, error_code=code)
            return None
        body = response.json()
        new_pair = TokenPair(access=str(body["access"]), refresh=str(body["refresh"]))
        self._pair = new_pair
        try:
            await self._store.save(new_pair)  # rotation persistée immédiatement (atomique)
        except TokenStoreError as exc:  # on ne laisse pas l'erreur fuir hors du verrou
            log.critical(
                "rotation_persistance_echec",
                error=str(exc),
                detail="La paire en mémoire reste valable pour ce processus ; "
                "une reconnexion sera nécessaire au prochain démarrage.",
            )
        log.info("jetons_rotationnes")
        return new_pair

    async def logout(self) -> None:
        """Déconnexion : blacklist du refresh côté serveur, puis suppression locale.

        L'ordre est important — si le serveur est injoignable, l'erreur est levée
        et la session locale est **conservée** (l'utilisateur peut réessayer).
        Un 401 ``authentication_required`` est traité comme une déconnexion aboutie
        (le refresh était déjà mort côté serveur : la suppression locale suffit).
        """
        pair = self._pair
        if pair is None:
            return
        log = get_logger()
        try:
            response = await self._client.post(
                f"{self._api_base_url}{LOGOUT_PATH}",
                json={"refresh": pair.refresh},
                headers={"Authorization": f"Bearer {pair.access}"},
            )
        except httpx.HTTPError as exc:
            log.warning("logout_echec_reseau", error=str(exc))
            raise SessionLogoutError(
                "Impossible de joindre le serveur pour la déconnexion ; "
                "la session locale est conservée."
            ) from exc
        if response.status_code not in (204, 401):
            log.warning("logout_refuse", status=response.status_code)
            raise SessionLogoutError(
                f"Le serveur a refusé la déconnexion (HTTP {response.status_code})."
            )
        await self._store.delete()
        self._pair = None
        self._reauth_required = False
        self.reauth_event.clear()
        log.info("session_deconnectee")


class SessionLogoutError(Exception):
    """Échec de la déconnexion (réseau ou refus serveur) ; session locale conservée."""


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


class SessionAuth(httpx.Auth):
    """``httpx.Auth`` partagé par tout le client métier (P07).

    Protocole du flux httpx : chaque ``yield`` renvoie une requête à envoyer, la
    réponse revient par le point de suspension. Ici :

    1. premier yield — requête avec Bearer injecté (refresh anticipé si besoin) ;
    2. si la réponse est un 401 — UN refresh forcé ; succès → second yield (nouvel
       essai, même requête avec le nouveau jeton), échec → fin du flux (le 401
       remonte tel quel, état ``reauth_required``) ;
    3. jamais plus d'un nouvel essai : un deuxième 401 clôt le flux sans refresh.

    À attacher au client métier — **jamais** au client des endpoints de jetons
    (les appels refresh/logout passeraient par ce flux : boucle).
    """

    def __init__(self, session: AuthSession) -> None:
        super().__init__()
        self._session = session

    async def async_auth_flow(
        self, request: httpx.Request
    ) -> AsyncGenerator[httpx.Request, httpx.Response]:
        prepared = await self._session.prepare_request(request)
        response = yield prepared
        if response.status_code != 401:
            return
        pair = await self._session.refresh_on_401()
        if pair is None:
            return  # reauth_required (ou pas de session) : le 401 remonte tel quel
        prepared.headers["Authorization"] = f"Bearer {pair.access}"
        yield prepared
