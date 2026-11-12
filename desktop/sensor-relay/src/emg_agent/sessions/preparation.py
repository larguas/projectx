"""P08 — Préparation d'une séance : scope, placement, rattachement capteurs.

Logique côté client exécutée AVANT l'enregistrement :

- vérification du scope ``sessions:write`` sur le sportif (propriétaire ou
  grant actif ; sinon message « demande l'autorisation au sportif ») ;
- proposition de placement via ``suggested-setup`` (« même placement que la
  dernière fois ? ») — ou ``None`` si rien à proposer ;
- rattachement de chaque capteur connecté à un ``Device`` du backend par
  numéro de série (création si absent).

Le module ne connaît ni le modèle de capteur, ni le transport : tout passe
par le ``BackendClient`` typé.
"""

from __future__ import annotations

from dataclasses import dataclass

from emg_agent.logging import get_logger
from emg_agent.transport.client import (
    AccessGrant,
    Athlete,
    BackendClient,
    Device,
    SetupReference,
)

WRITE_SCOPE = "sessions:write"


@dataclass(frozen=True)
class ScopeVerdict:
    """Résultat du contrôle du scope ``sessions:write`` sur un sportif."""

    ok: bool
    reason: str  # "owner" | "grant_active" | "no_write_scope" | "unknown_athlete"
    message: str = ""


@dataclass(frozen=True)
class DeviceLink:
    """Rattachement d'un capteur physique à un ``Device`` du backend."""

    device: Device
    created: bool  # True si le Device a été créé pendant la préparation


async def verify_write_scope(client: BackendClient, athlete: Athlete) -> ScopeVerdict:
    """Contrôle le scope ``sessions:write`` de l'utilisateur sur ``athlete``.

    Le propriétaire (même email) a toujours le droit ; sinon un grant actif
    portant le scope et désignant l'utilisateur comme coach est exigé.
    ``GET /athletes/`` ne suffit pas : il liste les sportifs couverts par
    n'importe quel grant actif, sans distinction de scope.
    """
    log = get_logger()
    me = await client.me()
    if athlete.email is not None and athlete.email.lower() == me.email.lower():
        return ScopeVerdict(ok=True, reason="owner", message="Propriétaire du profil.")

    grants: list[AccessGrant] = []
    page = 1
    while True:
        batch = await client.list_access_grants(status="active", page=page, page_size=100)
        grants.extend(batch.results)
        if batch.next is None:
            break
        page += 1

    for grant in grants:
        if (
            grant.athlete_id == athlete.id
            and WRITE_SCOPE in grant.scopes
            and grant.grantee_coach_id == me.id
        ):
            return ScopeVerdict(
                ok=True, reason="grant_active", message="Grant actif avec sessions:write."
            )

    log.warning("preparation.scope_refused", athlete_id=athlete.id)
    return ScopeVerdict(
        ok=False,
        reason="no_write_scope",
        message="Aucun droit d'écriture sur ce sportif : demande l'autorisation au sportif.",
    )


async def resolve_setup(client: BackendClient, athlete_id: str) -> SetupReference | None:
    """Placement proposé : celui de la dernière séance du sportif, ou ``None``.

    ``None`` ne bloque pas la séance : elle reste possible sans setup
    (avertissement ``setup_not_declared`` affiché par l'orchestrateur).
    """
    suggested = await client.suggested_setup(athlete_id)
    return suggested.setup


async def link_device_by_serial(
    client: BackendClient,
    *,
    name: str,
    device_model_id: str | None,
    serial_number: str,
) -> DeviceLink:
    """Rattache un capteur à son ``Device`` du backend par numéro de série.

    Recherche parmi les devices existants (même série et même modèle quand
    les deux sont connus) ; crée le device sinon (modèle via
    ``device-models``, cf. P08 « Capteurs »).
    """
    log = get_logger()
    page = 1
    while True:
        batch = await client.list_devices(page=page, page_size=100)
        for device in batch.results:
            if device.serial_number != serial_number:
                continue
            if device_model_id is None or (
                device.device_model is not None and device.device_model.id == device_model_id
            ):
                return DeviceLink(device=device, created=False)
        if batch.next is None:
            break
        page += 1

    payload: dict[str, object] = {"name": name, "serial_number": serial_number}
    if device_model_id is not None:
        payload["device_model"] = device_model_id
    device = await client.create_device(payload)
    log.info("preparation.device_created", device_id=device.id, serial=serial_number)
    return DeviceLink(device=device, created=True)
