"""P13 — Sentry optionnel : désactivé par défaut, masquage des champs sensibles."""

from __future__ import annotations

from typing import Any

import pytest

from emg_agent.monitoring.sentry import SENSITIVE_KEYS, init_sentry, mask_sensitive_event


def test_desactive_par_defaut() -> None:
    assert init_sentry(None) is False
    assert init_sentry("") is False


def test_masquage_cles_sensibles_en_profondeur() -> None:
    event: dict[str, Any] = {
        "message": "envoi",
        "extra": {"token": "secret-abc", "user": "coach"},
        "breadcrumbs": [
            {"category": "http", "data": {"Authorization": "Bearer secret-xyz"}}
        ],
        "request": {"headers": {"authorization": "Bearer t", "host": "x"}},
    }
    masked = mask_sensitive_event(event)
    assert masked["extra"]["token"] == "***masked***"
    assert masked["extra"]["user"] == "coach"  # les autres champs passent
    assert masked["breadcrumbs"][0]["data"]["Authorization"] == "***masked***"
    assert masked["request"]["headers"]["authorization"] == "***masked***"
    # L'original n'est pas modifié.
    assert event["extra"]["token"] == "secret-abc"


def test_masquage_listes_et_insensibilite_casse() -> None:
    event = {"items": [{"Password": "p", "ok": 1}], "API_KEY": "k"}
    masked = mask_sensitive_event(event)
    assert masked["items"][0]["Password"] == "***masked***"
    assert masked["items"][0]["ok"] == 1
    assert masked["API_KEY"] == "***masked***"


def test_toutes_les_cles_sensibles_sont_recouvertes() -> None:
    for key in SENSITIVE_KEYS:
        masked = mask_sensitive_event({key: "v", "autre": "a"})
        assert masked[key] == "***masked***"
        assert masked["autre"] == "a"


def test_init_sans_sdk_journalise_une_alerte(monkeypatch: pytest.MonkeyPatch) -> None:
    """DSN défini mais sentry-sdk absent : pas d'exception, télémétrie inactive."""
    import builtins

    real_import = builtins.__import__

    def guarded(name: str, *args: object, **kwargs: object) -> Any:
        if name == "sentry_sdk":
            raise ImportError("No module named 'sentry_sdk'")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", guarded)
    assert init_sentry("https://k@sentry.example/1") is False
