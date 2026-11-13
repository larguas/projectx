"""P13 — chien de garde : règles pures + veille/réveil (horloge injectable)."""

from __future__ import annotations

import asyncio

from emg_agent.monitoring.watchdog import HealthSnapshot, Watchdog, WatchdogConfig


class Clock:
    """Horloges pilotables : monotone + murale (la mono se fige en veille)."""

    def __init__(self) -> None:
        self.mono = 0.0
        self.wall = 1_000_000.0

    def advance(self, s: float) -> None:
        self.mono += s
        self.wall += s

    def sleep(self, s: float) -> None:
        """Veille : l'heure murale avance, la monotone non."""
        self.wall += s


class Holder:
    def __init__(self, s: HealthSnapshot) -> None:
        self.s = s


def snap(
    *,
    connected: bool = True,
    frames: int | None = 0,
    pending: int = 0,
    inflight: int = 0,
    acked: int = 0,
    disk_mb: float = 100_000.0,
    skew: float | None = None,
) -> HealthSnapshot:
    return HealthSnapshot(
        sensor_connected=connected,
        frames_received=frames,
        pending_blocks=pending,
        inflight_blocks=inflight,
        blocks_acked=acked,
        disk_free_mb=disk_mb,
        clock_skew_ms=skew,
    )


def make_wd(clock: Clock, alerts: list[str], resumes: list[float], holder: Holder) -> Watchdog:
    # Comme dans le core : ``on_resume`` consigne le trou (alerte « resume »).
    async def on_resume(gap: float) -> None:
        resumes.append(gap)
        alerts.append("resume")

    return Watchdog(
        WatchdogConfig(tick_interval_s=0.0),
        snapshot_provider=lambda: _snap(holder.s),
        on_alert=lambda code, msg: alerts.append(code),
        on_resume=on_resume,
        now=lambda: clock.mono,
        wall=lambda: clock.wall,
    )


async def _snap(s: HealthSnapshot) -> HealthSnapshot:
    return s


def test_no_frames_alerte_une_seule_fois() -> None:
    clock = Clock()
    alerts: list[str] = []
    holder = Holder(snap(frames=10))

    async def scenario() -> None:
        wd = make_wd(clock, alerts, [], holder)
        await wd.tick()  # t=0 : référence
        clock.advance(5.0)
        await wd.tick()
        assert alerts == []
        clock.advance(6.0)  # 11 s sans trame > seuil 10 s
        await wd.tick()
        assert "no_frames" in alerts
        await wd.tick()  # pas de spam par tick
        assert alerts.count("no_frames") == 1
        holder.s = snap(frames=11)  # reprise : l'alerte se referme
        clock.advance(5.0)
        await wd.tick()
        assert "no_frames" not in wd.active_alerts

    asyncio.run(scenario())


def test_uploader_bloque() -> None:
    clock = Clock()
    alerts: list[str] = []
    holder = Holder(snap(pending=3, inflight=1))

    async def scenario() -> None:
        wd = make_wd(clock, alerts, [], holder)
        await wd.tick()
        clock.advance(61.0)  # aucun accusé depuis 61 s
        await wd.tick()
        assert "uploader_blocked" in alerts
        holder.s = snap(pending=3, inflight=1, acked=2)  # un accusé arrive
        clock.advance(5.0)
        await wd.tick()
        assert "uploader_blocked" not in wd.active_alerts

    asyncio.run(scenario())


def test_disque_plein_et_horloge_decalee() -> None:
    clock = Clock()
    alerts: list[str] = []
    holder = Holder(snap(disk_mb=500.0, skew=-9_000.0))

    async def scenario() -> None:
        wd = make_wd(clock, alerts, [], holder)
        await wd.tick()
        assert "disk_low" in alerts and "clock_skew" in alerts

    asyncio.run(scenario())


def test_veille_detectee_et_trou_consigne() -> None:
    clock = Clock()
    alerts: list[str] = []
    resumes: list[float] = []
    holder = Holder(snap(frames=1))

    async def scenario() -> None:
        wd = make_wd(clock, alerts, resumes, holder)
        await wd.tick()
        clock.advance(5.0)  # machine éveillée : pas de faux positif
        await wd.tick()
        assert resumes == []
        clock.sleep(300.0)  # 5 min de veille
        await wd.tick()
        assert resumes == [300.0]
        assert "resume" in alerts

    asyncio.run(scenario())


def test_au_repos_aucune_alerte() -> None:
    clock = Clock()
    alerts: list[str] = []
    holder = Holder(snap(frames=1))

    async def scenario() -> None:
        wd = make_wd(clock, alerts, [], holder)
        for _ in range(3):
            clock.advance(5.0)
            await wd.tick()
        assert alerts == []

    asyncio.run(scenario())
