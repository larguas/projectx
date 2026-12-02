"""CLI minimale (P01) : ``emg-agent version`` et ``emg-agent doctor``.

Étendue en P09 (API de contrôle locale, daemon) et P13 (diagnostics complets).
La CLI est un client du cœur headless : aucune logique métier ici.
"""

from __future__ import annotations

import asyncio
import importlib.metadata
import importlib.util
import json
import os
import platform as python_platform
import sys
import threading
import time
from collections.abc import Sequence
from pathlib import Path
from typing import Any, cast

import httpx
import typer
from rich.console import Console
from rich.progress import Progress
from rich.table import Table

from emg_agent import logging as app_logging
from emg_agent import paths
from emg_agent.adapters.base import SensorAdapter
from emg_agent.authentication.device_flow import (
    AccessDeniedError,
    CodeExpiredError,
    DeviceCodeInfo,
    DeviceFlowCancelled,
    DeviceFlowError,
    InvalidGrantError,
    run_device_flow,
)
from emg_agent.authentication.session import AuthSession, SessionAuth, SessionLogoutError
from emg_agent.authentication.token_store import (
    NoKeyringAvailableError,
    TokenStore,
    TokenStoreError,
)
from emg_agent.config import Settings, load_config
from emg_agent.control import runtime, security
from emg_agent.control.core import AgentCore
from emg_agent.control.daemon import DaemonAlreadyRunning, run_daemon
from emg_agent.monitoring.diagnostics import build_diagnostics_archive
from emg_agent.platform import get_platform
from emg_agent.storage.outbox import OutboxStore, default_db_path

app = typer.Typer(
    name="emg-agent",
    help="Agent PC de collecte EMG (module sensor-relay).",
    no_args_is_help=True,
    add_completion=False,
)
console = Console()
err_console = Console(stderr=True)

#: Chemin du contrat d'authentification (feature 02) : profil de l'utilisateur connecté.
ME_PATH: str = "/api/v1/users/me/"


def _client_factory(base_url: str, *, auth: httpx.Auth | None = None) -> httpx.AsyncClient:
    """Fabrique de client HTTP — point d'injection des tests (ASGITransport)."""
    return httpx.AsyncClient(base_url=base_url, timeout=10.0, auth=auth)


def _base_url_from(override: str | None) -> str:
    """URL de base effective : option ``--api-base-url`` sinon configuration."""
    if override is not None:
        return override.strip().rstrip("/")
    try:
        settings = load_config()
    except Exception as exc:  # ValidationError, TOML illisible…
        err_console.print(
            f"[red]✗ Configuration illisible ({exc.__class__.__name__}) : {exc}[/red]"
        )
        raise typer.Exit(code=1) from exc
    return str(settings.api_base_url).rstrip("/")


def _show_device_code(info: DeviceCodeInfo) -> None:
    """Affiche le code à saisir et l'URL d'approbation (le ``user_code`` n'est pas un secret)."""
    console.print("[bold]Pour vous connecter :[/bold]")
    console.print(f"  1. Ouvrez [link={info.verification_uri}]{info.verification_uri}[/link]")
    console.print(f"  2. Saisissez le code : [bold cyan]{info.user_code}[/bold cyan]")


#: Aides d'option partagées par ``login`` / ``logout`` / ``whoami``.
_API_BASE_URL_HELP = "URL de base du backend (défaut : configuration)."
_INSECURE_STORE_HELP = (
    "Développement uniquement : stocke les jetons dans un fichier 0600 au lieu du trousseau."
)


def _store_errors(code: int, exc: Exception) -> typer.Exit:
    """Message d'erreur clair pour les échecs de stockage des jetons."""
    if isinstance(exc, NoKeyringAvailableError):
        err_console.print(f"[red]✗ {exc}[/red]")
    else:
        err_console.print(f"[red]✗ Stockage des jetons impossible : {exc}[/red]")
    return typer.Exit(code=code)


#: Dépendances optionnelles : (module importable, feature qui les installe).
_OPTIONAL_MODULES: tuple[tuple[str, str], ...] = (
    ("bleak", "P10 — adaptateur BLE"),
    ("serial", "P11 — adaptateur USB/série"),
)


def _agent_version() -> str:
    try:
        return importlib.metadata.version("emg-agent")
    except importlib.metadata.PackageNotFoundError:  # exécution sans installation (dev)
        return "0.0.0+dev"


sensors_app = typer.Typer(help="Opérations sur les capteurs.", no_args_is_help=True)
app.add_typer(sensors_app, name="sensors")


#: Adaptateurs possibles (``--adapter``). ``myoware`` = BLE + profil
#: TEMPORAIRE MyoWare 2.0 (cf. ``adapters/profiles/myoware_2_0.toml``).
_ADAPTER_CHOICES = ("synthetic", "replay", "ble", "myoware", "serial")


def _make_scan_adapter(name: str):  # type: ignore[no-untyped-def]
    if name == "synthetic":
        from emg_agent.adapters.synthetic import SyntheticAdapter

        return SyntheticAdapter()
    if name == "replay":
        from emg_agent.adapters.replay import ReplayAdapter

        return ReplayAdapter()
    if name == "ble":
        from emg_agent.adapters.ble import BleAdapter

        return BleAdapter()
    if name == "myoware":
        from emg_agent.adapters.ble import BleAdapter
        from emg_agent.adapters.profiles import load_profile, profile_path

        return BleAdapter(profile=load_profile(profile_path("myoware_2_0")))
    if name == "serial":
        from emg_agent.adapters.serial import SerialAdapter

        return SerialAdapter()
    raise typer.BadParameter(
        f"Adaptateur inconnu: {name!r} (attendu: {', '.join(_ADAPTER_CHOICES)})"
    )


@sensors_app.command("scan")
def sensors_scan(
    adapter: str = typer.Option(
        "myoware",
        "--adapter",
        help=f"Adaptateur à utiliser (défaut : myoware — temporaire). "
        f"Choix : {', '.join(_ADAPTER_CHOICES)}.",
    ),
) -> None:
    """Détecte les capteurs disponibles via un adaptateur."""

    async def _run() -> None:
        ad = _make_scan_adapter(adapter)
        descriptors = await ad.discover()
        table = Table(title=f"Capteurs détectés ({adapter})")
        table.add_column("Identifiant")
        table.add_column("Nom")
        table.add_column("Transport")
        for desc in descriptors:
            table.add_row(desc.identifier, desc.name, desc.transport.value)
        console.print(table)
        if not descriptors:
            err_console.print("[yellow]Aucun capteur détecté.[/yellow]")

    asyncio.run(_run())


@sensors_app.command("info")
def sensors_info(
    adapter: str = typer.Option(
        "myoware",
        "--adapter",
        help=f"Adaptateur à utiliser (défaut : myoware — temporaire). "
        f"Choix : {', '.join(_ADAPTER_CHOICES)}.",
    ),
    identifier: str | None = typer.Option(None, help="Identifiant du capteur (sinon le 1er)."),
) -> None:
    """Connecte au capteur et affiche ses informations (modèle, série, firmware, canaux)."""

    async def _run() -> None:
        ad = _make_scan_adapter(adapter)
        descriptors = await ad.discover()
        if not descriptors:
            err_console.print("[yellow]Aucun capteur détecté.[/yellow]")
            raise typer.Exit(code=1)
        desc = next(
            (d for d in descriptors if d.identifier == identifier),
            descriptors[0],
        )
        info = await ad.connect(desc)
        table = Table(title=f"Capteur {desc.name} ({desc.identifier})")
        table.add_column("Champ")
        table.add_column("Valeur")
        table.add_row("modèle", info.model_code)
        table.add_row("numéro de série", info.serial_number or "—")
        table.add_row("firmware", info.firmware or "—")
        for ch in info.channels:
            rate = f"{ch.sample_rate:g} Hz" if ch.sample_rate else "—"
            table.add_row(f"canal {ch.id}", f"{ch.data_type.value} / {rate}")
        console.print(table)
        await ad.disconnect()

    asyncio.run(_run())


@sensors_app.command("dump")
def sensors_dump(
    adapter: str = typer.Option(
        "myoware",
        "--adapter",
        help=f"Adaptateur à utiliser (défaut : myoware — temporaire). "
        f"Choix : {', '.join(_ADAPTER_CHOICES)}.",
    ),
    seconds: float = typer.Option(30.0, "--seconds", min=1.0, help="Durée d'enregistrement."),
    out: str = typer.Option("dump.npz", "--out", help="Fichier .npz de sortie."),
) -> None:
    """Enregistre le flux brut localement (.npz), sans backend — remplace le script du spike."""

    async def _run() -> None:
        import numpy as np

        out_path = Path(out)

        ad = _make_scan_adapter(adapter)
        descriptors = await ad.discover()
        if not descriptors:
            err_console.print("[yellow]Aucun capteur détecté.[/yellow]")
            raise typer.Exit(code=1)
        info = await ad.connect(descriptors[0])
        console.print(f"Enregistrement de {seconds:g} s vers {out_path} …")

        stop_at = asyncio.get_running_loop().time() + seconds
        chunks: dict[str, list[float]] = {ch.id: [] for ch in info.channels}
        counters: list[int] = []
        host_ns: list[int] = []

        async def _drain() -> None:
            async for frame in ad.stream():
                for channel_id, values in frame.values.items():
                    chunks.setdefault(channel_id, []).extend(values)
                if frame.device_counter is not None:
                    counters.append(frame.device_counter)
                host_ns.append(frame.host_monotonic_ns)
                if asyncio.get_running_loop().time() >= stop_at:
                    return

        await _drain()
        await ad.disconnect()

        from numpy.typing import NDArray

        arrays: dict[str, NDArray[Any]] = {
            "device_counter": np.asarray(counters, dtype=np.int64),
            "host_monotonic_ns": np.asarray(host_ns, dtype=np.int64),
        }
        for channel_id, values in chunks.items():
            arrays[channel_id] = np.asarray(values, dtype=np.float64)
        info_payload = {
            "model_code": info.model_code,
            "serial_number": info.serial_number,
            "firmware": info.firmware,
            "channels": [
                {"id": ch.id, "data_type": ch.data_type.value, "units": ch.units}
                for ch in info.channels
            ],
        }
        arrays["metadata"] = np.array(
            json.dumps({"adapter": adapter, "info": info_payload}), dtype=object
        )
        out_path.parent.mkdir(parents=True, exist_ok=True)

        def _save() -> None:
            # cast : les stubs numpy ne modélisent pas ``**dict[str, NDArray]``.
            np.savez_compressed(out_path, **cast("dict[str, Any]", arrays))

        await asyncio.get_running_loop().run_in_executor(None, _save)
        total = sum(len(v) for v in chunks.values())
        console.print(f"✓ {total} échantillons écrits dans {out_path}")

    asyncio.run(_run())


@app.command()
def version() -> None:
    """Affiche la version de l'agent et du Python."""
    console.print(f"emg-agent {_agent_version()} — python {python_platform.python_version()}")


@app.command()
def doctor() -> None:
    """Diagnostique l'installation : version, OS, chemins, configuration, dépendances.

    Code de retour 0 si tout est opérationnel, 1 sinon (les problèmes sont listés).
    """
    issues: list[str] = []
    warnings: list[str] = []

    settings: Settings | None = None
    try:
        settings = load_config()
    except Exception as exc:  # ValidationError, TOML invalide…
        issues.append(f"configuration illisible : {exc.__class__.__name__} : {exc}")

    if settings is not None:
        try:
            app_logging.setup_logging(settings.log_level)
        except Exception as exc:  # dossier de logs non créable, niveau inconnu…
            issues.append(f"initialisation des logs impossible : {exc.__class__.__name__} : {exc}")

    sys_table = _system_table()
    console.print(sys_table)

    paths_table = Table(title="Chemins (platformdirs)")
    paths_table.add_column("Dossier")
    paths_table.add_column("Chemin")
    paths_table.add_column("OK", justify="center")
    for name, path in paths.ensure_dirs().items():
        ok = os.access(path, os.R_OK | os.W_OK)
        if not ok:
            issues.append(f"dossier non accessible en lecture/écriture : {path}")
        paths_table.add_row(name, str(path), "✓" if ok else "✗")
    console.print(paths_table)

    if settings is not None:
        config_table = Table(title="Configuration")
        config_table.add_column("Champ")
        config_table.add_column("Valeur")
        config_table.add_row("api_base_url", str(settings.api_base_url).rstrip("/"))
        config_table.add_row(
            "web_base_url",
            str(settings.web_base_url).rstrip("/") if settings.web_base_url else "—",
        )
        config_table.add_row("block_duration_ms", str(settings.block_duration_ms))
        config_table.add_row("spool_max_mb", str(settings.spool_max_mb))
        config_table.add_row("log_level", settings.log_level)
        config_table.add_row("control_port", str(settings.control_port))
        toml_file = paths.config_file_path()
        config_table.add_row(
            "fichier TOML", f"{toml_file} ({'présent' if toml_file.is_file() else 'absent'})"
        )
        console.print(config_table)

    optional_table = Table(title="Dépendances optionnelles")
    optional_table.add_column("Module")
    optional_table.add_column("Statut")
    optional_table.add_column("Nécessaire en")
    for module_name, feature in _OPTIONAL_MODULES:
        installed = importlib.util.find_spec(module_name) is not None
        if not installed:
            warnings.append(f"{module_name} non installé (requis en {feature})")
        optional_table.add_row(module_name, "installé" if installed else "absent", feature)
    console.print(optional_table)

    # Bluetooth (P10) : état du contrôleur + rappel de permission macOS.
    from emg_agent.platform.base import BluetoothStatus

    bt = get_platform().bluetooth_status()
    bt_labels = {"available": "✓ allumé", "unavailable": "✗ éteint", "unknown": "? inconnu"}
    bt_table = Table(title="Bluetooth")
    bt_table.add_column("État")
    bt_table.add_row(bt_labels[bt.value])
    console.print(bt_table)
    if sys.platform == "darwin" and bt is not BluetoothStatus.AVAILABLE:
        warnings.append(
            "Bluetooth indisponible ou inconnu : le scan BLE ne trouvera rien. "
            "Sous macOS, autoriser aussi la permission Bluetooth de l'application "
            "qui lance Python (Réglages Système → Confidentialité et sécurité → Bluetooth)."
        )

    for warning in warnings:
        err_console.print(f"[yellow]⚠[/yellow] {warning}")
    if issues:
        for issue in issues:
            err_console.print(f"[red]✗[/red] {issue}")
        raise typer.Exit(code=1)
    err_console.print("[green]✓ installation opérationnelle[/green]")


def _system_table() -> Table:
    table = Table(title=f"emg-agent {_agent_version()} — diagnostic")
    table.add_column("Champ")
    table.add_column("Valeur")
    table.add_row("version", _agent_version())
    table.add_row("python", python_platform.python_version())
    table.add_row("OS", f"{sys.platform} ({python_platform.system()})")
    table.add_row("plateforme", type(get_platform()).__name__)
    return table


# ---------------------------------------------------------------------------
# P09 — daemon + client de l'API locale
# ---------------------------------------------------------------------------


def _local_api() -> tuple[str, str]:
    """``(base_url, jeton)`` du daemon local (fichier d'exécution)."""
    info = runtime.read_runtime()
    if info is None or not runtime.pid_alive(info.pid):
        err_console.print("[red]✗ Daemon local non détecté. Lancez `emg-agent daemon`.[/red]")
        raise typer.Exit(code=1)
    return f"http://127.0.0.1:{info.port}", security.load_or_create_token()


async def _api_request(
    method: str,
    path: str,
    *,
    base: str,
    token: str,
    json_body: dict[str, object] | None = None,
) -> dict[str, Any]:
    """Requête simple vers l'API locale (erreur → message clair + sortie 1)."""
    headers = {"Authorization": f"Bearer {token}"}
    async with httpx.AsyncClient(base_url=base, timeout=15.0) as client:
        resp = await client.request(method, path, headers=headers, json=json_body)
    if resp.status_code >= 400:
        try:
            detail: object = resp.json().get("detail", resp.text)
        except Exception:
            detail = resp.text
        err_console.print(f"[red]✗ API locale {resp.status_code} : {detail}[/red]")
        raise typer.Exit(code=1)
    if not resp.content:
        return {}
    data: dict[str, Any] = resp.json()
    return data


def _daemon_args(
    fake: bool,
    sensor_adapter: str = "myoware",
) -> tuple[Settings, Sequence[SensorAdapter]]:
    """Configuration + adaptateurs du daemon.

    ``--fake`` : capteur simulé + faux backend (port 8100). Sinon, adaptateur
    ``--adapter`` (défaut : ``myoware`` — capteur TEMPORAIRE MyoWare 2.0 ; à
    remplacer par le profil du capteur maison quand il sera disponible).
    """
    overrides: dict[str, object] = {}
    if fake:
        overrides["api_base_url"] = "http://127.0.0.1:8100"
    settings = load_config(**overrides)
    if fake:
        from emg_agent.adapters.synthetic import SyntheticAdapter

        # Flux infini : le capteur simulé « tourne » comme un vrai capteur.
        return settings, (SyntheticAdapter(num_frames=None),)
    return settings, (_make_scan_adapter(sensor_adapter),)


def _core_for(
    settings: Settings,
    adapters: Sequence[SensorAdapter],
    *,
    insecure_file_store: bool,
) -> AgentCore:
    """Cœur du daemon ; ``--insecure-file-store`` : jetons en fichier 0600 (développement)."""
    store = TokenStore(str(settings.api_base_url), insecure_file_store=insecure_file_store)
    return AgentCore(settings, adapters=adapters, token_store=store)


@app.command()
def daemon(
    fake: bool = typer.Option(False, "--fake", help="Capteur simulé + faux backend (port 8100)."),
    adapter: str = typer.Option(
        "myoware",
        "--adapter",
        help="Adaptateur du capteur (défaut : myoware — temporaire).",
    ),
    port: int | None = typer.Option(
        None, "--port", help="Port de l'API locale (défaut : configuration)."
    ),
    insecure_file_store: bool = typer.Option(
        False,
        "--insecure-file-store",
        help="Jetons en fichier 0600 au lieu du trousseau (dev. sans keyring).",
    ),
) -> None:
    """Démarre le daemon (cœur asyncio + API locale sur 127.0.0.1)."""
    settings, adapters = _daemon_args(fake, adapter)
    core = _core_for(settings, adapters, insecure_file_store=insecure_file_store)

    async def _run() -> None:
        await run_daemon(settings, core=core, preferred_port=port)

    try:
        asyncio.run(_run())
    except DaemonAlreadyRunning as exc:
        err_console.print(f"[red]✗ {exc}[/red]")
        raise typer.Exit(code=1) from exc


def _run_app(
    settings: Settings,
    adapters: Sequence[SensorAdapter],
    *,
    preferred_port: int | None,
    insecure_file_store: bool,
) -> int:
    """P12 — barre de menus (thread principal) + cœur asyncio (thread d'arrière-plan)."""
    from emg_agent.platform.tray import build_menu, create_tray
    from emg_agent.ui.app import MenuController, label_for, session_active, tray_state_for

    platform = get_platform()
    token = security.load_or_create_token()  # pré-créé : évite la course avec le daemon
    core = _core_for(settings, adapters, insecure_file_store=insecure_file_store)

    quit_event = threading.Event()
    latest: dict[str, Any] = {"status": None}

    async def _daemon() -> None:
        loop = asyncio.get_running_loop()
        stop = asyncio.Event()

        async def _bridge() -> None:
            await loop.run_in_executor(None, quit_event.wait)  # thread pool, pas le loop
            stop.set()

        bridge = asyncio.create_task(_bridge(), name="emg-quit")
        try:
            await run_daemon(settings, core=core, preferred_port=preferred_port, stop_event=stop)
        finally:
            bridge.cancel()

    core_thread = threading.Thread(
        target=lambda: asyncio.run(_daemon()), name="emg-core", daemon=True
    )
    core_thread.start()

    # Port réel (le daemon bascule sur un port libre si le préféré est occupé).
    rt_file = paths.data_dir() / runtime.RUNTIME_FILE_NAME
    base_url: str | None = None
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        info = runtime.read_runtime(rt_file)
        if info is not None and info.pid == os.getpid():
            base_url = f"http://127.0.0.1:{info.port}"
            break
        time.sleep(0.2)
    if base_url is None:
        err_console.print("[red]✗ Le daemon n'a pas démarré (voir les logs).[/red]")
        quit_event.set()
        core_thread.join(timeout=5)
        return 1

    tray = create_tray()
    controller = MenuController(platform.notify)

    def _open_ui() -> None:
        platform.open_url(f"{base_url}/ui/")

    def _start_stop() -> None:
        status_now = latest["status"] or {}
        if session_active(status_now):
            with httpx.Client(timeout=10.0) as client:
                client.post(
                    f"{base_url}/v1/session/stop",
                    headers={"Authorization": f"Bearer {token}"},
                )
        else:  # démarrer exige une préparation → ouvrir l'assistant
            platform.open_url(f"{base_url}/ui/new-session")

    def _watch() -> None:
        with httpx.Client(timeout=5.0) as client:
            while not quit_event.is_set():
                try:
                    resp = client.get(
                        f"{base_url}/v1/status",
                        headers={"Authorization": f"Bearer {token}"},
                    )
                    status_now = cast("dict[str, Any]", resp.json())
                except httpx.HTTPError:
                    status_now = {"connection": "offline"}  # daemon pas encore prêt
                latest["status"] = status_now
                tray.set_state(tray_state_for(status_now))
                tray.set_menu(
                    build_menu(
                        state_label=label_for(status_now),
                        session_active=session_active(status_now),
                        open_action=_open_ui,
                        start_stop_action=_start_stop,
                        quit_action=quit_event.set,
                    )
                )
                controller.on_status(status_now)
                time.sleep(1.0)

    watch_thread = threading.Thread(target=_watch, name="emg-tray-watch", daemon=True)
    watch_thread.start()
    try:
        tray.run()  # thread principal (boucle Cocoa sous macOS)
    finally:
        quit_event.set()
        core_thread.join(timeout=15.0)
        if core_thread.is_alive():
            err_console.print("[yellow]! Le cœur n'a pas terminé son arrêt propre.[/yellow]")
    return 0


@app.command(name="app")
def application(
    fake: bool = typer.Option(False, "--fake", help="Capteur simulé + faux backend (port 8100)."),
    adapter: str = typer.Option(
        "myoware",
        "--adapter",
        help="Adaptateur du capteur (défaut : myoware — temporaire).",
    ),
    port: int | None = typer.Option(
        None, "--port", help="Port de l'API locale (défaut : configuration)."
    ),
    insecure_file_store: bool = typer.Option(
        False,
        "--insecure-file-store",
        help="Jetons en fichier 0600 au lieu du trousseau (dev. sans keyring).",
    ),
) -> None:
    """Lance la barre de menus + le daemon (P12 ; « emg-agent app ») — DEV ONLY.

    Ce chemin ouvre la page web dans le navigateur : il est conservé pour le
    développement. Le mode produit est la coque Tauri de P17 (fenêtre native,
    aucun localhost).
    """
    os.environ["EMGAGENT_DEV_MODE"] = "1"  # P17 — ne sert /ui/ qu'en dev
    settings, adapters = _daemon_args(fake, adapter)
    code = _run_app(
        settings, adapters, preferred_port=port, insecure_file_store=insecure_file_store
    )
    raise typer.Exit(code=code)


@app.command()
def status() -> None:
    """Affiche le statut agrégé du daemon (connexion, capteurs, séance, outbox)."""

    async def _run() -> None:
        base, token = _local_api()
        data = await _api_request("GET", "/v1/status", base=base, token=token)
        table = Table(title="emg-agent — statut")
        table.add_column("Champ")
        table.add_column("Valeur")
        skew = data.get("clock_skew_ms")
        auth = data.get("auth") or {}
        sess = data.get("session")
        outbox = data.get("outbox") or {}
        quality = data.get("quality")
        table.add_row("Connexion", str(data.get("connection", "?")))
        table.add_row(
            "Décalage horloge", f"{skew:.0f} ms" if isinstance(skew, (int, float)) else "—"
        )
        table.add_row("Authentifié", "oui" if auth.get("logged_in") else "non")
        if sess:
            table.add_row("Séance", f"{sess.get('local_id')} ({sess.get('state')})")
        else:
            table.add_row("Séance", "aucune")
        for sensor in data.get("sensors") or []:
            state = "connecté" if sensor.get("connected") else "déconnecté"
            table.add_row(f"Capteur {sensor.get('identifier')}", state)
        table.add_row(
            "Outbox",
            f"{outbox.get('pending_blocks', 0)} en attente · {outbox.get('inflight_blocks', 0)} "
            f"en cours · {outbox.get('rejected_blocks', 0)} rejetés",
        )
        if quality:
            dropped = quality.get("dropped_samples") or {}
            loss = ", ".join(f"{k}: {v}" for k, v in dropped.items()) or "aucune perte"
            table.add_row("Qualité", f"{quality.get('samples_emitted', 0)} échantillons — {loss}")
        console.print(table)

    asyncio.run(_run())


@app.command()
def athletes() -> None:
    """Liste les athlètes du backend (via le daemon)."""

    async def _run() -> None:
        base, token = _local_api()
        data = await _api_request("GET", "/v1/athletes", base=base, token=token)
        table = Table(title="Athlètes")
        table.add_column("ID")
        table.add_column("Nom")
        for athlete in data.get("athletes") or []:
            table.add_row(str(athlete.get("id")), str(athlete.get("name", "—")))
        console.print(table)

    asyncio.run(_run())


@app.command()
def setups() -> None:
    """Liste les configurations capteur du backend (via le daemon)."""

    async def _run() -> None:
        base, token = _local_api()
        data = await _api_request("GET", "/v1/setups", base=base, token=token)
        table = Table(title="Configurations")
        table.add_column("ID")
        table.add_column("Nom")
        for setup in data.get("setups") or []:
            table.add_row(str(setup.get("id")), str(setup.get("name", "—")))
        console.print(table)

    asyncio.run(_run())


record_app = typer.Typer(help="Enregistrement d'une séance.", no_args_is_help=True)
app.add_typer(record_app, name="record")


@record_app.command("start")
def record_start(
    athlete: str = typer.Option(..., "--athlete", help="ID de l'athlète."),
    setup: str | None = typer.Option(
        None, "--setup", help="ID de la configuration (défaut : suggestion du backend)."
    ),
    sensor: str | None = typer.Option(
        None, "--sensor", help="Identifiant du capteur connecté (défaut : le seul)."
    ),
    calibration: str | None = typer.Option(
        None, "--type", help="Type de calibration (sinon séance d'entraînement)."
    ),
) -> None:
    """Démarre l'enregistrement via le daemon."""

    async def _run() -> None:
        base, token = _local_api()
        data = await _api_request(
            "POST",
            "/v1/session/start",
            base=base,
            token=token,
            json_body={
                "athlete_id": athlete,
                "setup_id": setup,
                "calibration_type": calibration,
                "sensor": sensor,
            },
        )
        console.print(
            f"[green]✓ Séance démarrée : {data.get('local_id')} ({data.get('state')}).[/green]"
        )

    asyncio.run(_run())


@record_app.command("stop")
def record_stop(
    wait: float = typer.Option(300.0, "--wait", help="Délai maximal d'attente du vidage (s)."),
) -> None:
    """Arrête l'enregistrement puis vide l'outbox (barre de progression)."""

    async def _run() -> None:
        base, token = _local_api()
        await _api_request("POST", "/v1/session/stop", base=base, token=token)
        console.print("[bold]Arrêt demandé — vidage de l'outbox…[/bold]")
        deadline = time.monotonic() + wait
        remaining = 0
        with Progress(console=console, transient=True) as progress:
            task = progress.add_task("Vidage…", total=None)
            while True:
                data = await _api_request("GET", "/v1/outbox", base=base, token=token)
                remaining = int(data.get("pending_blocks", 0)) + int(data.get("inflight_blocks", 0))
                progress.update(task, description=f"Vidage… ({remaining} blocs restants)")
                if remaining == 0 or time.monotonic() >= deadline:
                    break
                await asyncio.sleep(0.5)
        final = await _api_request("GET", "/v1/status", base=base, token=token)
        sess = final.get("session")
        state = str(sess.get("state")) if sess else "aucune"
        if remaining > 0:
            err_console.print(
                f"[yellow]⚠ Vidage incomplet après {wait:.0f} s "
                f"({remaining} blocs restants).[/yellow]"
            )
        console.print(f"[green]✓ Séance arrêtée (état final : {state}).[/green]")

    asyncio.run(_run())


@app.command()
def mark(
    kind: str = typer.Argument(..., help="Type de marqueur (ex. note, set_start)."),
    text: str | None = typer.Argument(None, help="Texte libre optionnel."),
) -> None:
    """Ajoute un marqueur à la séance en cours."""

    async def _run() -> None:
        base, token = _local_api()
        data = await _api_request(
            "POST", "/v1/markers", base=base, token=token, json_body={"kind": kind, "text": text}
        )
        console.print(f"[green]✓ Marqueur « {data.get('id', kind)} » ajouté.[/green]")

    asyncio.run(_run())


@app.command()
def logs(
    lines: int = typer.Option(50, "--lines", "-n", help="Nombre de lignes à afficher."),
) -> None:
    """Affiche les dernières lignes du journal JSON."""
    log_file = paths.log_dir() / app_logging.LOG_FILE_NAME
    if not log_file.exists():
        err_console.print("[yellow]Aucun journal pour le moment.[/yellow]")
        return
    raw_lines = log_file.read_text(encoding="utf-8").splitlines()
    for line in raw_lines[-lines:]:
        console.print(line, highlight=False)


diagnostics_app = typer.Typer(help="Paquet de diagnostic.", no_args_is_help=True)
app.add_typer(diagnostics_app, name="diagnostics")


@diagnostics_app.command("export")
def diagnostics_export(
    out: Path | None = typer.Option(None, "--out", help="Dossier de destination."),
) -> None:
    """Crée une archive ZIP de diagnostic (sans jetons ni échantillons).

    Inclut : version, configuration sans secrets, statut et événements du
    daemon (si actif), sortie de ``doctor`` et derniers journaux tronqués.
    L'outbox n'est jamais copiée (statistiques seulement).
    """

    async def _run() -> None:
        try:
            settings = load_config()
            config_view: dict[str, Any] = {
                "api_base_url": str(settings.api_base_url).rstrip("/"),
                "web_base_url": (
                    str(settings.web_base_url).rstrip("/") if settings.web_base_url else None
                ),
                "block_duration_ms": settings.block_duration_ms,
                "spool_max_mb": settings.spool_max_mb,
                "log_level": settings.log_level,
                "control_port": settings.control_port,
            }
        except Exception as exc:  # configuration illisible : le paquet reste utile
            config_view = {"erreur_lecture": f"{exc.__class__.__name__} : {exc}"}

        status: dict[str, Any] | None = None
        events: list[dict[str, Any]] | None = None
        info = runtime.read_runtime()
        if info is not None and runtime.pid_alive(info.pid):
            try:
                data = await _api_request(
                    "GET",
                    "/v1/diagnostics/export",
                    base=f"http://127.0.0.1:{info.port}",
                    token=security.load_or_create_token(),
                )
                status = data.get("status")
                events = data.get("events")
            except typer.Exit:
                pass  # daemon vivant mais API injoignable : paquet local seulement

        archive = build_diagnostics_archive(
            version=_agent_version(),
            config_view=config_view,
            status=status,
            events=events,
            out_dir=out,
        )
        console.print(f"[green]✓[/green] Paquet de diagnostic : {archive}")

    asyncio.run(_run())


@app.command()
def run(
    fake: bool = typer.Option(False, "--fake", help="Capteur simulé + faux backend (port 8100)."),
    adapter: str = typer.Option(
        "myoware",
        "--adapter",
        help="Adaptateur du capteur (défaut : myoware — temporaire).",
    ),
    port: int | None = typer.Option(None, "--port", help="Port de l'API locale."),
    athlete: str | None = typer.Option(
        None, "--athlete", help="Démarre l'enregistrement immédiatement (ID athlète)."
    ),
    setup: str | None = typer.Option(None, "--setup", help="ID de la configuration."),
    sensor: str | None = typer.Option(None, "--sensor", help="Identifiant du capteur connecté."),
    calibration: str | None = typer.Option(None, "--type", help="Type de calibration."),
) -> None:
    """Daemon + séance d'essai en un seul processus.

    Démarre le daemon et, si ``--athlete`` est fourni, lance immédiatement
    l'enregistrement (connexion requise au préalable :
    ``emg-agent login --api-base-url …``). Ctrl+C pour arrêter proprement.
    """
    settings, adapters = _daemon_args(fake, adapter)
    core = AgentCore(settings, adapters=adapters)

    async def _run() -> None:
        task = run_daemon(settings, core=core, preferred_port=port)
        base_url: str | None = None
        for _ in range(100):  # le fichier d'exécution apparaît dès l'écoute
            info = runtime.read_runtime()
            if info is not None:
                base_url = f"http://127.0.0.1:{info.port}"
                break
            await asyncio.sleep(0.1)
        console.print(f"[green]✓ Daemon démarré (API locale : {base_url}).[/green]")
        if athlete is not None and base_url is not None:
            try:
                data = await _api_request(
                    "POST",
                    "/v1/session/start",
                    base=base_url,
                    token=security.load_or_create_token(),
                    json_body={
                        "athlete_id": athlete,
                        "setup_id": setup,
                        "calibration_type": calibration,
                        "sensor": sensor,
                    },
                )
                console.print(
                    f"[green]✓ Séance démarrée : {data.get('local_id')} — "
                    "arrêtez-la avec `emg-agent record stop`.[/green]"
                )
            except typer.Exit:
                pass  # erreur déjà affichée ; le daemon reste en service.
        await task

    try:
        asyncio.run(_run())
    except DaemonAlreadyRunning as exc:
        err_console.print(f"[red]✗ {exc}[/red]")
        raise typer.Exit(code=1) from exc


def main() -> None:
    """Point d'entrée console (``emg-agent``)."""
    # App empaquetée (PyInstaller, .app) lancée SANS argument : démarre le mode
    # barre de menus (``emg-agent app``) au lieu d'afficher l'aide — c'est ce
    # qu'implique ``LSUIElement`` + l'install via DMG (P14).
    if getattr(sys, "frozen", False) and len(sys.argv) == 1:
        sys.argv.append("app")
    app()


@app.command()
def outbox() -> None:
    """Affiche l'état de l'outbox locale (stats, séances à synchroniser)."""
    db_path = default_db_path()
    if not db_path.exists():
        console.print(f"[yellow]Aucune base outbox trouvée ({db_path}).[/yellow]")
        return

    async def _run() -> None:
        store = OutboxStore(db_path)
        try:
            await store.startup_recover()
            stats = await store.pending_stats()
            size = await store.size_bytes()
            table = Table(title=f"Outbox — {db_path}")
            table.add_column("Métrique")
            table.add_column("Valeur", justify="right")
            table.add_row("Blocs pending", str(stats.pending_blocks))
            table.add_row("Échantillons pending", str(stats.pending_samples))
            table.add_row("Octets pending", str(stats.pending_bytes))
            table.add_row("Blocs inflight", str(stats.inflight_blocks))
            table.add_row("Blocs acked", str(stats.acked_blocks))
            table.add_row("Blocs rejected", str(stats.rejected_blocks))
            table.add_row("Taille spool (hors acked)", str(size))
            console.print(table)
            if stats.sessions_with_unsent:
                console.print("[bold]Séances à synchroniser :[/bold]")
                for sid in stats.sessions_with_unsent:
                    console.print(f"  - {sid}")
            else:
                console.print("[green]Aucune séance à synchroniser.[/green]")
        finally:
            await store.aclose()

    asyncio.run(_run())


@app.command(name="setup")
def setup(
    api_base_url: str | None = typer.Option(
        None, "--api-base-url", help="URL de base du backend à configurer."
    ),
    web_base_url: str | None = typer.Option(
        None, "--web-base-url", help="URL du frontend web (liens partagés avec l'utilisateur)."
    ),
    block_duration_ms: int | None = typer.Option(
        None, "--block-duration-ms", help="Durée d'un bloc (défaut : 200 ms)."
    ),
    spool_max_mb: int | None = typer.Option(
        None, "--spool-max-mb", help="Taille max du spool (défaut : 2048 Mo)."
    ),
    yes: bool = typer.Option(
        False, "--yes", help="Pas d'interaction (CI/scripts) : utilise les options."
    ),
    check: bool = typer.Option(
        True, "--check/--no-check", help="Sonde GET /protocol/ du backend avant d'écrire la config."
    ),
) -> None:
    """Installe/configure le relay au premier démarrage (install → config → login).

    Écrit le fichier TOML de configuration (``paths.config_file_path()``) avec
    les paramètres demandés et vérifie le backend (optionnel). Sans ``--yes``,
    lance un mini-assistant interactif. Aucun secret n'y est stocké (les jetons
    restent dans le trousseau OS — voir ``emg-agent login``).
    """
    from emg_agent.config import save_config

    settings = load_config()
    console.print("[bold]Configuration actuelle :[/bold]")
    console.print(f"  backend API  : {settings.api_base_url}")
    console.print(f"  frontend web : {settings.web_base_url or '—'}")
    console.print(f"  bloc         : {settings.block_duration_ms} ms")
    console.print(f"  spool max    : {settings.spool_max_mb} Mo")

    if not yes:
        api_base_url = typer.prompt(
            "URL du backend (laisser vide pour garder l'actuelle)",
            default=str(settings.api_base_url).rstrip("/"),
            show_default=False,
        )
        web_base_url = typer.prompt(
            "URL du frontend web (optionnel — vide = désactivé)",
            default=str(settings.web_base_url or ""),
            show_default=False,
        )
        if not web_base_url.strip():
            web_base_url = None

    api_base_url = (api_base_url or "").strip().rstrip("/")
    if not api_base_url:
        err_console.print("[red]✗ URL du backend requise (option --api-base-url).[/red]")
        raise typer.Exit(code=1)

    if check:

        async def _probe() -> str:
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(f"{api_base_url}/protocol/")
                return f"HTTP {resp.status_code}"

        try:
            result = asyncio.run(_probe())
            console.print(f"[green]✓ Backend joignable : {api_base_url} ({result})[/green]")
        except Exception as exc:
            console.print(
                f"[yellow]⚠ Backend injoignable ({api_base_url}) : {exc!r} — "
                "la configuration sera quand même écrite ; vérifiez la connexion "
                "plus tard.[/yellow]"
            )

    try:
        new_settings = settings.model_copy(
            update={
                "api_base_url": api_base_url,
                "web_base_url": web_base_url if web_base_url else None,
                "block_duration_ms": block_duration_ms
                if block_duration_ms
                else settings.block_duration_ms,
                "spool_max_mb": spool_max_mb if spool_max_mb else settings.spool_max_mb,
            }
        )
        out = save_config(new_settings)
    except Exception as exc:
        err_console.print(f"[red]✗ Écriture impossible : {exc}[/red]")
        raise typer.Exit(code=1) from exc

    console.print(f"[green]✓ Configuration écrite : {out}[/green]")
    console.print("\nProchaines étapes :")
    console.print("  1. `emg-agent login`            — connexion au backend (device code)")
    console.print("  2. `emg-agent sensors scan`     — détection du capteur MyoWare")
    console.print("  3. `emg-agent app`              — barre de menus + daemon + UI locale")


@app.command()
def login(
    api_base_url: str | None = typer.Option(None, "--api-base-url", help=_API_BASE_URL_HELP),
    insecure_file_store: bool = typer.Option(
        False, "--insecure-file-store", help=_INSECURE_STORE_HELP
    ),
) -> None:
    """Se connecter au compte (flux « device code » : code affiché + navigateur).

    Aucun mot de passe n'est saisi dans l'agent : l'utilisateur approuve le code
    dans l'application web, les jetons partent ensuite dans le trousseau de l'OS.
    """
    base_url = _base_url_from(api_base_url)

    async def _run() -> None:
        store = TokenStore(base_url, insecure_file_store=insecure_file_store)
        # Sonde du trousseau AVANT le flux : jamais d'échec de stockage à la fin.
        if await store.load() is not None:
            err_console.print(
                "[yellow]⚠ Déjà connecté : cette commande remplacera la session existante.[/yellow]"
            )
        client = _client_factory(base_url)
        try:
            pair = await run_device_flow(client, base_url, on_code=_show_device_code)
        finally:
            await client.aclose()
        token_client = _client_factory(base_url)
        session = AuthSession(token_client, base_url, store)
        try:
            await session.login(pair)
        finally:
            await token_client.aclose()

    try:
        asyncio.run(_run())
    except DeviceFlowCancelled:
        # Annulation volontaire (pas une erreur) : le contexte d'exception est du bruit.
        err_console.print("[yellow]Connexion annulée par l'utilisateur.[/yellow]")
        raise typer.Exit(code=1) from None
    except AccessDeniedError as exc:
        err_console.print(f"[red]✗ Accès refusé : {exc}[/red]")
        raise typer.Exit(code=1) from exc
    except CodeExpiredError as exc:
        err_console.print(f"[red]✗ Code expiré : {exc}[/red] Relancez `emg-agent login`.")
        raise typer.Exit(code=1) from exc
    except InvalidGrantError as exc:
        err_console.print(f"[red]✗ Code invalide (déjà consommé ?) : {exc}[/red]")
        raise typer.Exit(code=1) from exc
    except DeviceFlowError as exc:
        err_console.print(f"[red]✗ Échec de la connexion : {exc}[/red]")
        raise typer.Exit(code=1) from exc
    except TokenStoreError as exc:  # inclut NoKeyringAvailableError
        raise _store_errors(1, exc) from exc

    console.print("[green]✓ Connecté.[/green]")
    console.print("Vérifiez avec `emg-agent whoami`.")


@app.command()
def logout(
    api_base_url: str | None = typer.Option(None, "--api-base-url", help=_API_BASE_URL_HELP),
    insecure_file_store: bool = typer.Option(
        False, "--insecure-file-store", help=_INSECURE_STORE_HELP
    ),
) -> None:
    """Se déconnecter : blacklist du refresh côté serveur + suppression locale.

    Si le serveur est injoignable, la session locale est conservée (code de retour 1) :
    l'utilisateur peut réessayer plus tard.
    """
    base_url = _base_url_from(api_base_url)

    async def _run() -> int:
        store = TokenStore(base_url, insecure_file_store=insecure_file_store)
        pair = await store.load()
        if pair is None:
            err_console.print("[yellow]Non connecté : rien à déconnecter.[/yellow]")
            return 1
        token_client = _client_factory(base_url)
        session = AuthSession(token_client, base_url, store)
        try:
            await session.restore(pair)
            await session.logout()
        finally:
            await token_client.aclose()
        return 0

    try:
        code = asyncio.run(_run())
    except SessionLogoutError as exc:
        err_console.print(f"[red]✗ {exc}[/red]")
        raise typer.Exit(code=1) from exc
    except TokenStoreError as exc:  # inclut NoKeyringAvailableError
        raise _store_errors(1, exc) from exc
    if code != 0:
        raise typer.Exit(code=code)
    console.print("[green]✓ Déconnecté.[/green]")


@app.command()
def whoami(
    api_base_url: str | None = typer.Option(None, "--api-base-url", help=_API_BASE_URL_HELP),
    insecure_file_store: bool = typer.Option(
        False, "--insecure-file-store", help=_INSECURE_STORE_HELP
    ),
) -> None:
    """Affiche le profil de l'utilisateur connecté (``GET /users/me/``).

    Code de retour 0 si connecté, 1 sinon (non connecté, session révoquée…).
    Un jeton périmé est renouvelé transparentement avant l'appel.
    """
    base_url = _base_url_from(api_base_url)

    async def _run() -> int:
        store = TokenStore(base_url, insecure_file_store=insecure_file_store)
        pair = await store.load()
        if pair is None:
            err_console.print("[yellow]Non connecté. Utilisez `emg-agent login`.[/yellow]")
            return 1
        token_client = _client_factory(base_url)
        session = AuthSession(token_client, base_url, store)
        try:
            await session.restore(pair)
            async with _client_factory(base_url, auth=SessionAuth(session)) as client:
                response = await client.get(f"{base_url}{ME_PATH}")
        finally:
            await token_client.aclose()
        if response.status_code == 401:
            err_console.print(
                "[red]✗ Session invalide ou révoquée. Utilisez `emg-agent login`.[/red]"
            )
            return 1
        if response.status_code != 200:
            err_console.print(
                f"[red]✗ Erreur inattendue du serveur (HTTP {response.status_code}).[/red]"
            )
            return 1
        profile = response.json()
        name = " ".join(
            part for part in (profile.get("first_name"), profile.get("last_name")) if part
        )
        email = str(profile.get("email", "?"))
        console.print(
            f"[green]✓[/green] Connecté en tant que [bold]{name or email}[/bold] <{email}>"
        )
        return 0

    try:
        code = asyncio.run(_run())
    except TokenStoreError as exc:  # inclut NoKeyringAvailableError
        raise _store_errors(1, exc) from exc
    if code != 0:
        raise typer.Exit(code=code)


if __name__ == "__main__":
    main()
