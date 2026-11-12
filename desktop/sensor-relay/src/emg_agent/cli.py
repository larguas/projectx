"""CLI minimale (P01) : ``emg-agent version`` et ``emg-agent doctor``.

Étendue en P09 (API de contrôle locale, daemon) et P13 (diagnostics complets).
La CLI est un client du cœur headless : aucune logique métier ici.
"""

from __future__ import annotations

import asyncio
import importlib.metadata
import importlib.util
import os
import platform as python_platform
import sys

import httpx
import typer
from rich.console import Console
from rich.table import Table

from emg_agent import logging as app_logging
from emg_agent import paths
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


def _make_scan_adapter(name: str):  # type: ignore[no-untyped-def]
    if name == "synthetic":
        from emg_agent.adapters.synthetic import SyntheticAdapter

        return SyntheticAdapter()
    if name == "replay":
        from emg_agent.adapters.replay import ReplayAdapter

        return ReplayAdapter()
    raise typer.BadParameter(f"Adaptateur inconnu: {name!r} (attendu: synthetic, replay)")


@sensors_app.command("scan")
def sensors_scan(
    adapter: str = typer.Option("synthetic", "--adapter", help="Adaptateur à utiliser."),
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


def main() -> None:
    """Point d'entrée console (``emg-agent``)."""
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
