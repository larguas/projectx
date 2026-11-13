"""Tests de la couche plateforme Windows (P15).

Logique pure testable partout (hors Windows) : commande d'autostart, parsing
Bluetooth, autostart via ``RunKey`` injecté, no-ops documentés. L'exécution
Win32 réelle (registre, ctypes, pystray) est marquée ``windows`` / sautée si
les extras ne sont pas installés — à valider sur un PC Windows propre
(documentation/desktop/release-windows.md).
"""

from __future__ import annotations

import sys
from dataclasses import dataclass, field

import pytest

from emg_agent.platform.base import BluetoothStatus
from emg_agent.platform.windows import (
    WindowsPlatform,
    bluetooth_status_from_output,
    render_autostart_command,
)


@dataclass
class FakeRunKey:
    """Façade de la clé Run en mémoire (injectée dans ``WindowsPlatform``)."""

    value: str | None = None
    writes: list[str] = field(default_factory=list)
    clears: int = 0

    def set(self, command: str) -> None:
        self.value = command
        self.writes.append(command)

    def clear(self) -> None:
        self.value = None
        self.clears += 1

    def get(self) -> str | None:
        return self.value


class TestRenderAutostartCommand:
    def test_app_empaquetee_lance_le_daemon(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setattr(sys, "frozen", True, raising=False)
        monkeypatch.setattr(sys, "executable", r"C:\EMG Agent\emg-agent.exe")
        assert render_autostart_command() == '"C:\\EMG Agent\\emg-agent.exe" daemon'

    def test_developpement_interprete_plus_cli(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.delattr(sys, "frozen", raising=False)
        command = render_autostart_command()
        assert command.endswith('cli.py" daemon')
        assert sys.executable in command


class TestBluetoothStatusFromOutput:
    @pytest.mark.parametrize(
        ("output", "expected"),
        [
            ("OK", BluetoothStatus.AVAILABLE),
            ("OK\nDisabled", BluetoothStatus.AVAILABLE),  # un adaptateur suffit
            ("Disabled", BluetoothStatus.UNAVAILABLE),
            ("Not Present\nAbsent", BluetoothStatus.UNAVAILABLE),
            ("", BluetoothStatus.UNKNOWN),
            ("\n  \n", BluetoothStatus.UNKNOWN),
            ("état inattendu", BluetoothStatus.UNKNOWN),
        ],
    )
    def test_parsing(self, output: str, expected: BluetoothStatus) -> None:
        assert bluetooth_status_from_output(output) is expected


class TestWindowsPlatformAutostart:
    """Clé Run injectée : la logique est identique à celle du registre."""

    def test_enable_ecrit_la_commande_daemon(self) -> None:
        from emg_agent.platform.windows import RunKey

        key = FakeRunKey()
        assert isinstance(key, RunKey)  # protocole respecté (runtime_checkable)
        platform = WindowsPlatform(run_key=key)
        platform.autostart_enable()
        assert key.get() == render_autostart_command()
        assert key.writes == [render_autostart_command()]

    def test_disable_supprime_la_valeur(self) -> None:
        key = FakeRunKey(value='"C:\\x\\emg-agent.exe" daemon')
        platform = WindowsPlatform(run_key=key)
        assert platform.autostart_is_enabled() is True
        platform.autostart_disable()
        assert platform.autostart_is_enabled() is False
        assert key.clears == 1

    def test_is_enabled_reflete_la_cle(self) -> None:
        key = FakeRunKey()
        platform = WindowsPlatform(run_key=key)
        assert platform.autostart_is_enabled() is False
        key.set('"C:\\x\\emg-agent.exe" daemon')
        assert platform.autostart_is_enabled() is True


class TestNoopsHorsWindows:
    """Construire et appeler la plateforme hors Windows ne doit jamais lever."""

    def test_appels_systeme_sans_effet(self) -> None:
        if sys.platform == "win32":
            pytest.skip("test réservé aux plateformes non-Windows")
        platform = WindowsPlatform(run_key=FakeRunKey())
        platform.prevent_sleep()
        platform.allow_sleep()
        platform.open_url("http://127.0.0.1/ui/")
        platform.notify("titre", "corps")
        assert platform.bluetooth_status() is BluetoothStatus.UNKNOWN


class TestTrayStateImage:
    """Pastille d'état (fonction pure Pillow) — toutes plateformes."""

    def test_taille_et_couleur_par_etat(self) -> None:
        from emg_agent.platform.tray import TrayState
        from emg_agent.platform.windows import state_image

        for state, pixel in {
            TrayState.OFFLINE: (128, 128, 128),
            TrayState.OK: (46, 125, 50),
            TrayState.WARNING: (245, 124, 0),
            TrayState.ERROR: (211, 47, 47),
        }.items():
            img = state_image(state)
            assert img.size == (16, 16)
            assert img.getpixel((8, 8)) == (*pixel, 255)

    def test_conversion_menu_pystray(self) -> None:
        pytest.importorskip("pystray")  # extra « windows » (absent en CI Linux/macOS)
        from emg_agent.platform.tray import TrayItem
        from emg_agent.platform.windows import _to_pystray_menu

        clicked: list[str] = []
        menu = _to_pystray_menu(
            [
                TrayItem(title="État", enabled=False),
                TrayItem(title=""),
                TrayItem(title="Ouvrir", action=lambda: clicked.append("open")),
            ]
        )
        assert len(menu.items) == 3
        assert menu.items[1] is None  # séparateur
        menu.items[2].callback(None, None)
        assert clicked == ["open"]
