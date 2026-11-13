"""P09 — Daemon : cœur asyncio + API locale, **instance unique**.

Arrêt propre sur SIGTERM/SIGINT (capturés par uvicorn dans le thread
principal) et via ``stop_event`` (tests) : l'agent est arrêté (outbox vidée
autant que possible, état de séance conservé), puis le verrou d'instance et
le fichier d'exécution sont libérés. Le daemon ne termine **jamais**
automatiquement une séance — la reprise se fait au prochain démarrage.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import socket
from pathlib import Path

import structlog
import uvicorn
from fastapi import FastAPI
from filelock import FileLock, Timeout

from emg_agent import paths
from emg_agent.config import Settings
from emg_agent.control import runtime
from emg_agent.control.api import create_app
from emg_agent.control.core import AgentCore, _agent_version
from emg_agent.monitoring.sentry import init_sentry


class DaemonAlreadyRunning(RuntimeError):
    """Un autre daemon détient déjà le verrou d'instance unique."""


def run_daemon(
    config: Settings,
    *,
    core: AgentCore | None = None,
    preferred_port: int | None = None,
    stop_event: asyncio.Event | None = None,
    state_dir: Path | None = None,
) -> asyncio.Task[int]:
    """Lance le daemon comme tâche asyncio ; à ``await`` pour l'arrêt propre.

    :param core: cœur injectable (tests) ; par défaut construit depuis ``config``.
    :param preferred_port: port souhaité (défaut ``config.control_port``) ; s'il
        est occupé, un port libre est choisi — le port réel est écrit dans le
        fichier d'exécution dès que l'écoute démarre.
    :param stop_event: événement qui déclenche l'arrêt (tests) ; en production
        ce sont SIGTERM/SIGINT, capturés par uvicorn.
    :param state_dir: dossier du verrou + fichier d'exécution (tests).
    """
    return asyncio.get_running_loop().create_task(
        _run(
            config,
            core=core,
            preferred_port=preferred_port,
            stop_event=stop_event,
            state_dir=state_dir,
        ),
        name="emg-daemon",
    )


async def _run(
    config: Settings,
    *,
    core: AgentCore | None,
    preferred_port: int | None,
    stop_event: asyncio.Event | None,
    state_dir: Path | None,
) -> int:
    log = structlog.get_logger()
    base = state_dir if state_dir is not None else paths.data_dir()
    rt_file = base / runtime.RUNTIME_FILE_NAME
    lock = FileLock(str(base / "daemon.lock"), timeout=2.0)
    try:
        lock.acquire()
    except Timeout as err:
        existing = runtime.read_runtime(rt_file)
        if existing is not None and runtime.pid_alive(existing.pid):
            raise DaemonAlreadyRunning(
                f"Un daemon est déjà en cours (pid {existing.pid}, port {existing.port})."
            ) from err
        raise DaemonAlreadyRunning(
            "Le verrou du daemon est détenu par un autre processus."
        ) from err

    init_sentry(config.sentry_dsn, release=_agent_version())
    agent = core if core is not None else AgentCore(config)
    stop = stop_event if stop_event is not None else asyncio.Event()
    try:
        sock, port = _bind(preferred_port if preferred_port is not None else config.control_port)
        runtime.write_runtime(port, os.getpid(), rt_file)
        log.info("daemon.started", port=port, pid=os.getpid())
        app = create_app(agent)
        try:
            await _serve(app, sock, stop)  # le lifespan démarre/arrête le cœur
        finally:
            with contextlib.suppress(OSError):
                sock.close()
    finally:
        runtime.remove_runtime(rt_file)
        lock.release()
        log.info("daemon.stopped")
    return 0


def _bind(preferred_port: int) -> tuple[socket.socket, int]:
    """Écoute sur 127.0.0.1 : port préféré, sinon un port libre (fallback)."""
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(("127.0.0.1", preferred_port))
    except OSError:
        port = runtime.find_free_port(0)
        sock.bind(("127.0.0.1", port))
    return sock, int(sock.getsockname()[1])


async def _serve(app: FastAPI, sock: socket.socket, stop: asyncio.Event) -> None:
    """Sert l'application jusqu'à ``stop`` (ou SIGTERM/SIGINT via uvicorn)."""
    port = int(sock.getsockname()[1])  # informatif : uvicorn sert le socket fourni
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning"))
    serve_task = asyncio.create_task(server.serve(sockets=[sock]), name="emg-serve")
    stop_task = asyncio.create_task(stop.wait(), name="emg-stop")
    try:
        done, _pending = await asyncio.wait(
            {serve_task, stop_task}, return_when=asyncio.FIRST_COMPLETED
        )
        if serve_task in done and not stop.is_set():
            exc = serve_task.exception()
            if exc is not None:
                raise exc
    finally:
        server.should_exit = True
        await asyncio.gather(serve_task, stop_task, return_exceptions=True)
