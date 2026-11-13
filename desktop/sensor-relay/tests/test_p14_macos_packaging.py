"""P14 — Packaging macOS : autostart LaunchAgent (unitaire) + réglages API.

Le plist est une fonction pure ; les appels ``launchctl`` sont isolés dans
``_run_launchctl`` (avertit sans lever si l'outil est absent) : les tests
tournent donc sur toute plateforme. Le comportement réel de ``launchctl``
est couvert par la checklist manuelle (documentation/desktop/release.md).
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI

from emg_agent.adapters.synthetic import SyntheticAdapter
from emg_agent.authentication.token_store import TokenStore
from emg_agent.config import load_config
from emg_agent.control.api import create_app
from emg_agent.control.core import AgentCore
from emg_agent.platform.macos import MacosPlatform, render_launch_agent_plist
from emg_agent.sessions.events import SessionEventKind
from emg_agent.transport.client import BackendError, ProtocolInfo, ProtocolTooOld
from fake_backend.app import FakeBackendState
from fake_backend.app import create_app as create_fake

TOKEN = "test-control-token"
BASE = "http://fake-backend"


class TestRenderLaunchAgentPlist:
    def test_contient_label_programme_et_chemins(self) -> None:
        xml = render_launch_agent_plist(
            label="com.emgagent.desktop",
            program="/Applications/EMG Agent.app/Contents/MacOS/emg-agent",
            stdout_path="/logs/out.log",
            stderr_path="/logs/err.log",
        )
        assert "<string>com.emgagent.desktop</string>" in xml
        assert "<string>/Applications/EMG Agent.app/Contents/MacOS/emg-agent</string>" in xml
        assert "<string>daemon</string>" in xml  # sous-commande : le LaunchAgent lance le daemon
        assert "<key>RunAtLoad</key>" in xml and "<true/>" in xml
        assert "<string>/logs/out.log</string>" in xml
        assert "<string>/logs/err.log</string>" in xml


class TestMacosAutostart:
    """``launchctl`` absent hors macOS : averti, jamais bloquant (voir doc)."""

    @pytest.fixture()
    def platform(self, tmp_path: Path) -> MacosPlatform:
        return MacosPlatform(home=tmp_path)

    def test_enable_ecrit_le_plist_et_signale_active(self, platform: MacosPlatform) -> None:
        platform.autostart_enable()
        plist = platform._launch_agent_path()
        assert plist.is_file()
        content = plist.read_text(encoding="utf-8")
        assert "<key>RunAtLoad</key>" in content
        assert "<string>daemon</string>" in content
        assert platform.autostart_is_enabled() is True

    def test_disable_supprime_le_plist(self, platform: MacosPlatform) -> None:
        platform.autostart_enable()
        platform.autostart_disable()
        assert platform.autostart_is_enabled() is False
        assert not platform._launch_agent_path().is_file()


@pytest.fixture()
async def core(fake_state: FakeBackendState) -> AsyncIterator[AgentCore]:
    """Cœur branché sur le faux backend in-process (même dispositif que P12)."""
    settings = load_config(api_base_url=BASE)
    agent = AgentCore(
        settings,
        adapters=(SyntheticAdapter(num_frames=None),),
        http_transport=httpx.ASGITransport(app=create_fake(state=fake_state)),
        token_store=TokenStore(BASE, insecure_file_store=True),
    )
    await agent.start()
    try:
        yield agent
    finally:
        await agent.shutdown()


@pytest.fixture()
async def api(core: AgentCore) -> AsyncIterator[httpx.AsyncClient]:
    """API locale testée par ASGITransport (pas de lifespan)."""
    app: FastAPI = create_app(core, token=TOKEN)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport,
        base_url="http://127.0.0.1",  # contrôle de Host : loopback uniquement (P09)
        headers={"Authorization": f"Bearer {TOKEN}"},
        timeout=15.0,
    ) as client:
        yield client


class TestSettingsAutostartAPI:
    async def test_put_autostart_accepte_le_champ(self, api: httpx.AsyncClient) -> None:
        """Le champ est accepté ; sur plateforme non macOS c'est un no-op sans erreur."""
        resp = await api.put("/v1/settings", json={"autostart_enabled": True})
        assert resp.status_code == 200
        view = resp.json()["settings"]
        assert "autostart_enabled" in view

    async def test_get_settings_expose_autostart(self, api: httpx.AsyncClient) -> None:
        resp = await api.get("/v1/settings")
        assert resp.status_code == 200
        assert "autostart_enabled" in resp.json()


class TestUpdateInfo:
    """P14 — « mise à jour disponible/requise » avec ``upgrade_url``, sans auto-install."""

    async def test_disponible_si_le_backend_signale_upgrade_url(self, core: AgentCore) -> None:
        info = ProtocolInfo(
            current_version="2.0", min_supported="1.0", upgrade_url="https://ex.fr/update"
        )
        core._apply_protocol_info(info)
        status = await core.status()
        assert status["update"] == {
            "state": "available",
            "upgrade_url": "https://ex.fr/update",
        }

    async def test_requise_sur_426_avec_alerte(self, core: AgentCore) -> None:
        queue = core.bus.subscribe()
        try:
            core._mark_update_required(
                ProtocolTooOld("trop ancien", upgrade_url="https://ex.fr/update")
            )
            status = await core.status()
            assert status["update"]["state"] == "required"
            event = await asyncio.wait_for(queue.get(), timeout=1.0)
            assert event.kind is SessionEventKind.ALERT
            assert event.payload.get("code") == "update_required"
        finally:
            core.bus.unsubscribe(queue)

    async def test_probe_silencieuse_si_backend_absent(
        self, core: AgentCore, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        async def boom() -> ProtocolInfo:
            raise BackendError("backend absent")

        monkeypatch.setattr(core.uploader, "refresh_limits", boom)
        await core._probe_update_info()  # ne doit pas lever
        assert (await core.status())["update"]["state"] == "unknown"

    async def test_statut_expose_le_bloc_update(self, api: httpx.AsyncClient) -> None:
        resp = await api.get("/v1/status")
        assert resp.status_code == 200
        assert "update" in resp.json()
