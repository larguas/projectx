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

import asyncio
import re
import shutil
from collections.abc import AsyncIterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from emg_agent.adapters.types import ChannelSpec, SampleFrame
from emg_agent.collector.events import QualityReport
from emg_agent.collector.validator import Validator
from emg_agent.logging import get_logger
from emg_agent.transport.client import (
    AccessGrant,
    Athlete,
    AuthRequired,
    BackendClient,
    BackendError,
    Device,
    DeviceModelInfo,
    ProtocolTooOld,
    SetupChannel,
    SetupReference,
)
from emg_agent.transport.protocol_check import check_protocol

WRITE_SCOPE = "sessions:write"


class PreparationError(Exception):
    """Erreur de préparation avec un message destiné à l'affichage."""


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


def _normalize_model_key(text: str) -> str:
    """Normalisation pour la comparaison : minuscules, alphanumériques seulement."""
    return re.sub(r"[^a-z0-9]+", "", text.lower())


async def resolve_device_model(client: BackendClient, model_code: str) -> DeviceModelInfo | None:
    """Résout le modèle du catalogue correspondant au capteur (P08).

    Correspondance exacte puis normalisée (casse et séparateurs ignorés) sur
    ``id`` et ``name`` du catalogue ``device-models``. Retourne ``None`` si
    aucun modèle ne correspond : P08 exige le modèle via ``device-models`` —
    le code n'en invente jamais un.
    """
    code = (model_code or "").strip()
    if not code:
        return None
    normalized = _normalize_model_key(code)
    page = 1
    while True:
        batch = await client.list_device_models(page=page, page_size=100)
        for model in batch.results:
            for candidate in (model.id, model.name):
                if candidate is None:
                    continue
                if candidate == code or _normalize_model_key(candidate) == normalized:
                    return model
        if batch.next is None:
            break
        page += 1
    return None


# --- Mappage canaux ----------------------------------------------------------


@dataclass(frozen=True)
class ChannelMapping:
    """Mappage validé : ``(channel_id du setup, id du canal capteur)``."""

    pairs: tuple[tuple[int, str], ...]


def map_channels(
    setup_channels: Sequence[SetupChannel],
    sensor_channels: Sequence[ChannelSpec],
    assignment: Mapping[int, str],
) -> ChannelMapping:
    """Valide le mappage canaux du setup ↔ canaux du capteur.

    Règles : chaque canal du setup est mappé exactement une fois, vers un
    canal capteur existant et non partagé. Lève ``PreparationError`` avec un
    message lisible (affiché tel quel par l'UI) sinon.
    """
    problems: list[str] = []
    known_ids = {channel.id for channel in sensor_channels}
    setup_ids = {channel.channel_id for channel in setup_channels}
    used: dict[str, int] = {}

    for channel in setup_channels:
        target = assignment.get(channel.channel_id)
        if target is None:
            label = channel.muscle or str(channel.channel_id)
            problems.append(f"canal {label} non mappé")
            continue
        if target not in known_ids:
            problems.append(f"canal capteur inconnu : {target}")
            continue
        if target in used:
            problems.append(
                f"canal capteur {target} partagé entre les canaux {used[target]} et "
                f"{channel.channel_id}"
            )
            continue
        used[target] = channel.channel_id

    for key in assignment:
        if key not in setup_ids:
            problems.append(f"canal de setup inconnu : {key}")

    if problems:
        raise PreparationError("Mappage canaux invalide : " + "; ".join(problems))
    pairs = tuple(sorted((setup_id, sensor_id) for sensor_id, setup_id in used.items()))
    return ChannelMapping(pairs=pairs)


# --- Contrôle préalable -------------------------------------------------------


@dataclass(frozen=True)
class Precheck:
    """Résultat d'un contrôle préalable (nom stable, ``ok``, détail affiché)."""

    name: str
    ok: bool
    detail: str = ""


async def probe_quality(
    stream: AsyncIterator[SampleFrame],
    *,
    duration_s: float = 3.0,
    declared_sample_rate: float | None = None,
) -> QualityReport:
    """Fait couler les trames pendant ~``duration_s`` et remplit le rapport qualité."""
    loop = asyncio.get_running_loop()
    quality = QualityReport()
    validator = Validator(declared_sample_rate=declared_sample_rate, quality=quality)
    deadline = loop.time() + duration_s
    async for frame in stream:
        validator.process(frame)
        quality.inc_frames(sum(len(values) for values in frame.values.values()))
        if loop.time() >= deadline:
            break
    return quality


def assess_quality(report: QualityReport, *, loss_budget: float = 0.05) -> Precheck:
    """Évalue la sonde ~3 s : pas de signal plat/saturé, pertes sous le seuil."""
    if report.samples_received <= 0:
        return Precheck("quality", False, "Aucun échantillon reçu pendant la sonde.")
    bad = sorted(cid for cid, q in report.channels.items() if q.flat or q.saturated)
    if bad:
        return Precheck("quality", False, f"Signal plat ou saturé : {', '.join(bad)}.")
    loss = report.loss_ratio
    if loss > loss_budget:
        return Precheck("quality", False, f"Pertes trop élevées pendant la sonde : {loss:.1%}.")
    return Precheck("quality", True)


async def run_preflight(
    *,
    client: BackendClient,
    clock_skew_ms: float | None,
    sensor_connected: bool,
    quality_report: QualityReport,
    data_dir: Path,
    spool_max_mb: int,
    max_clock_skew_ms: float = 5000.0,
) -> list[Precheck]:
    """Contrôles préalables à l'enregistrement (tous rapportés, pas de court-circuit).

    Ordre : jeton, réseau, protocole, horloge, capteur, qualité, disque.
    """
    log = get_logger()
    results: list[Precheck] = []

    try:
        await client.health()
        network = Precheck("network", True)
    except BackendError as exc:
        network = Precheck("network", False, f"Backend injoignable ({type(exc).__name__}).")
    results.append(network)

    if network.ok:
        try:
            await client.me()
            results.append(Precheck("token", True))
        except AuthRequired:
            results.append(Precheck("token", False, "Jeton invalide ou expiré : reconnexion."))
        except BackendError as exc:
            results.append(Precheck("token", False, f"Erreur backend ({type(exc).__name__})."))

        try:
            protocol = await check_protocol(client)
            detail = "; ".join(protocol.warnings) if protocol.deprecated else ""
            results.append(Precheck("protocol", True, detail))
        except ProtocolTooOld as exc:
            results.append(Precheck("protocol", False, str(exc)))
    else:
        results.append(Precheck("token", False, "Non vérifié (réseau indisponible)."))
        results.append(Precheck("protocol", False, "Non vérifié (réseau indisponible)."))

    if clock_skew_ms is None:
        results.append(Precheck("clock", True, "Décalage inconnu (aucune mesure encore)."))
    elif abs(clock_skew_ms) > max_clock_skew_ms:
        results.append(
            Precheck("clock", False, f"Décalage d'horloge trop important : {clock_skew_ms:.0f} ms.")
        )
    else:
        results.append(Precheck("clock", True))

    if sensor_connected:
        results.append(Precheck("sensor", True))
    else:
        results.append(Precheck("sensor", False, "Aucun capteur connecté."))

    results.append(assess_quality(quality_report))

    usage = await asyncio.to_thread(shutil.disk_usage, data_dir)
    free_mb = usage.free / (1024 * 1024)
    if free_mb >= spool_max_mb:
        results.append(Precheck("disk", True))
    else:
        results.append(
            Precheck("disk", False, f"Espace disque insuffisant : {free_mb:.0f} Mo libres.")
        )

    failed = [r.name for r in results if not r.ok]
    log.info("preparation.preflight", failed=failed)
    return results
