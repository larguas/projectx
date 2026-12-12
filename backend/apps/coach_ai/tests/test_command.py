"""Tests de la commande de diagnostic ``ai_coach_status`` (feature 16)."""

from io import StringIO

from django.core.management import call_command


def _run(*args) -> str:
    out = StringIO()
    call_command("ai_coach_status", *args, stdout=out)
    return out.getvalue()


class TestStatusCommand:
    def test_shows_config_without_secret(self, settings):
        settings.AI_COACH_ENABLED = True
        settings.AI_COACH_BASE_URL = "http://llm.test/v1"
        settings.AI_COACH_API_KEY = "sk-super-secret"
        settings.AI_COACH_MODEL = "test-model"
        output = _run()
        assert "test-model" in output
        assert "sk-super-secret" not in output  # la clé n'est jamais affichée
        assert "********" in output

    def test_inactive_warning_when_unconfigured(self, settings):
        settings.AI_COACH_ENABLED = False
        settings.AI_COACH_FIXTURE = False
        settings.AI_COACH_BASE_URL = ""
        settings.AI_COACH_MODEL = ""
        output = _run()
        assert "INACTIF" in output

    def test_ping_fixture_skips_network(self, settings):
        settings.AI_COACH_FIXTURE = True
        output = _run("--ping")
        assert "aucun appel réseau" in output
