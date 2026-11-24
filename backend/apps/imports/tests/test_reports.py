"""Tests de la feature 11 — rapports de séance (``SessionReport``).

- bout-en-bout (task Celery EAGER) : ``POST /sessions/{id}/reports/`` → 201
  ``pending`` → ``completed`` ; détail avec ``download_url`` ; téléchargement
  authentifié au nom ASCII lisible ``rapport-<slug>-<YYYYMMDD-HHMM>-<format>.<ext>``
  et contenu exact des trois formats (cf. ``report_generator``) ;
- ``no_analysis`` : séance sans run ``succeeded`` → 400 code stable ;
- permissions : scope ``reports:read`` sur l'athlète de la séance — coach sans
  le scope ou étranger → 404 indistinct (détail + téléchargement), propriétaire
  ou grant portant le scope → 200 ;
- liste paginée : ``athlete_id`` requis, 404 indistincts, forme exacte et tri
  décroissant par création.

La séance analysée est construite par l'aide de la feature 09
(``completed_emg_session`` : blocs → completed → run automatique ``succeeded``) ;
le démarrage est backdaté sur ``BASE_TIME`` pour un nom de fichier déterministe.
"""

from __future__ import annotations

import json
import re
import uuid
import zlib
from datetime import datetime, timedelta

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.analytics.models import AnalysisRun
from apps.analytics.tests.helpers import completed_emg_session
from apps.devices.tests.factories import DeviceFactory
from apps.imports.models import SessionReport
from apps.measurements.tests.helpers import BASE_TIME, setup_session
from apps.sessions.models import Session
from apps.teams.tests.factories import AccessGrantFactory

from .helpers import assert_error

#: Route de la liste des rapports.
REPORTS_URL = "/api/v1/reports/"

#: Nom du sportif porté par ``UserFactory`` (slug déterministe des fichiers).
ATHLETE_NAME = "Test User"


def _analyzed_session(client):
    """Séance ``completed`` analysée (run automatique ``succeeded``).

    Le démarrage est backdaté sur ``BASE_TIME`` (mise à jour ciblée — même
    pattern que les tests de grants) : le nom de fichier du rapport devient
    déterministe. Retourne ``(propriétaire, session)``.
    """
    owner, session = completed_emg_session(client)
    run = session.analysis_runs.get()
    assert run.status == AnalysisRun.Status.SUCCEEDED
    Session.objects.filter(pk=session.pk).update(started_at=BASE_TIME)
    session.refresh_from_db()
    return owner, session


def _create_report(client, user, session, format_: str = "json") -> str:
    """``POST /sessions/{id}/reports/`` → 201 ``pending`` ; task EAGER : completed."""
    response = post_json(
        client,
        f"/api/v1/sessions/{session.pk}/reports/",
        {"format": format_},
        **auth_headers(user),
    )
    assert response.status_code == 201, response.data
    body = response.json()
    assert body["status"] == SessionReport.Status.PENDING

    report = SessionReport.objects.get(pk=body["id"])
    report.refresh_from_db()
    assert report.status == SessionReport.Status.COMPLETED, report.error
    assert report.started_at is not None and report.finished_at is not None
    return str(body["id"])


def _expected_filename(format_: str) -> str:
    """Nom ASCII lisible attendu (doc 11) : slug du sportif + démarrage en UTC."""
    stamp = BASE_TIME.strftime("%Y%m%d-%H%M")
    return f"rapport-test-user-{stamp}-{format_}.{format_}"


def _assert_download(response, format_: str) -> bytes:
    """200 + ``Content-Disposition: attachment`` au nom lisible attendu."""
    assert response.status_code == 200
    disposition = response["Content-Disposition"]
    assert disposition == f'attachment; filename="{_expected_filename(format_)}"', disposition
    return b"".join(response.streaming_content)  # FileResponse


def _inflate(chunk: bytes) -> bytes | None:
    """Décompresse un stream PDF (zlib/FlateDecode) ; ``None`` si non compressé."""
    for candidate in (chunk, chunk[:-1] if chunk.endswith(b"\n") else b""):
        if not candidate:
            continue
        try:
            decompressor = zlib.decompressobj()
            return decompressor.decompress(candidate) + decompressor.flush()
        except zlib.error:
            continue
    return None


def _pdf_visible_text(blob: bytes) -> str:
    """Texte des streams du PDF (décompressés si besoin), concaténé par espaces.

    fpdf2 écrit chaque ligne de texte dans un stream ``FlateDecode`` sous forme
    de chaînes littérales entre parenthèses (évasions ``\\(`` / ``\\)`` /
    ``\\\\`` incluses) : on les extrait toutes pour pouvoir chercher le pied
    de page scientifique, même s'il est compressé ou coupé sur plusieurs lignes.
    """
    candidates = [blob]
    for match in re.finditer(rb"stream\r?\n(.*?)endstream", blob, flags=re.DOTALL):
        data = _inflate(match.group(1))
        if data is not None:
            candidates.append(data)
    parts = []
    for data in candidates:
        for string in re.findall(rb"\((?:\\.|[^()\\])*\)", data):
            parts.append(re.sub(rb"\\([()\\])", rb"\1", string[1:-1]).decode("latin-1"))
    return " ".join(parts)


class TestReportJson:
    """Bout-en-bout JSON : 201 pending → completed, détail, téléchargement."""

    def test_json_report_end_to_end(self, client):
        owner, session = _analyzed_session(client)
        run = session.analysis_runs.get()
        report_id = _create_report(client, owner, session, "json")

        detail = client.get(f"{REPORTS_URL}{report_id}/", **auth_headers(owner))
        assert detail.status_code == 200, detail.data
        body = detail.json()
        # Feature 07 : ``server_time`` est injecté dans toute réponse JSON dict.
        body.pop("server_time", None)
        assert set(body) == {
            "id",
            "session_id",
            "format",
            "status",
            "download_url",
            "error",
            "created_at",
            "started_at",
            "finished_at",
        }
        assert body["id"] == report_id
        assert body["session_id"] == str(session.pk)
        assert body["format"] == "json"
        assert body["status"] == SessionReport.Status.COMPLETED
        assert body["download_url"] == f"{REPORTS_URL}{report_id}/download/"
        assert body["error"] is None

        response = client.get(f"{REPORTS_URL}{report_id}/download/", **auth_headers(owner))
        content = _assert_download(response, "json")
        assert response["Content-Type"] == "application/json"

        # Contenu exact (doc 11 § « Rapports : contenu de génération »).
        payload = json.loads(content)
        assert set(payload) == {"session", "run", "indicators", "generated_at"}

        # Traçabilité n°6 : version d'algorithme et paramètres TOUJOURS présents.
        assert payload["run"]["id"] == str(run.pk)
        assert payload["run"]["algorithm_version"] == run.algorithm_version
        assert payload["run"]["params"] == (run.params or {})

        assert payload["session"]["id"] == str(session.pk)
        assert payload["session"]["athlete_name"] == ATHLETE_NAME
        assert payload["session"]["started_at"] == "2026-11-09T10:00:00Z"

        indicators = payload["indicators"]
        assert len(indicators) >= 1
        for item in indicators:
            assert set(item) == {
                "metric",
                "scope",
                "channel_id",
                "window_start",
                "window_end",
                "value",
            }

        # ISO-8601 UTC (suffixe Z, secondes).
        assert re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", payload["generated_at"])


class TestReportCsv:
    """Rapport CSV : lignes de méta ``#`` + en-tête des indicateurs."""

    def test_csv_report_meta_lines_and_header(self, client):
        owner, session = _analyzed_session(client)
        run = session.analysis_runs.get()
        report_id = _create_report(client, owner, session, "csv")

        response = client.get(f"{REPORTS_URL}{report_id}/download/", **auth_headers(owner))
        content = _assert_download(response, "csv")
        assert response["Content-Type"] == "text/csv; charset=utf-8"

        lines = content.decode("utf-8").splitlines()
        # 4 lignes de méta + en-tête + une ligne par indicateur du run.
        assert len(lines) == 5 + run.results.count()
        assert lines[0] == f"# algorithm_version={run.algorithm_version}"
        assert lines[1] == "# params=" + json.dumps(run.params or {}, separators=(",", ":"))
        assert lines[2] == f"# run_id={run.pk}"
        assert lines[3].startswith("# generated_at=")
        assert lines[4] == "metric,scope,channel_id,window_start,window_end,value"


class TestReportPdf:
    """Rapport PDF : en-tête ``%PDF`` + pied de page scientifique obligatoire."""

    def test_pdf_report_header_and_scientific_footer(self, client):
        owner, session = _analyzed_session(client)
        report_id = _create_report(client, owner, session, "pdf")

        response = client.get(f"{REPORTS_URL}{report_id}/download/", **auth_headers(owner))
        content = _assert_download(response, "pdf")
        assert response["Content-Type"] == "application/pdf"
        assert content.startswith(b"%PDF")

        # Pied de page scientifique (doc 11) — les streams sont compressés.
        text = _pdf_visible_text(content)
        assert "indicateur indirect" in text


class TestNoAnalysis:
    """Séance sans run ``succeeded`` → 400 code stable ``no_analysis``."""

    def test_session_without_succeeded_run_returns_400(self, client):
        user = UserFactory()
        device = DeviceFactory()
        session = setup_session(
            devices_channels={device: [(1, "emg_raw")]},
            status=Session.Status.RECORDING,
            user=user,
        )

        response = post_json(
            client,
            f"/api/v1/sessions/{session.pk}/reports/",
            {"format": "json"},
            **auth_headers(user),
        )

        assert_error(response, 400, "no_analysis")
        assert not SessionReport.objects.exists()


class TestReportPermissions:
    """Scope ``reports:read`` sur l'athlète de la séance (404 indistincts)."""

    def test_coach_without_reports_scope_gets_404(self, client):
        owner, session = _analyzed_session(client)
        report_id = _create_report(client, owner, session)
        grant = AccessGrantFactory(athlete=session.athlete, scopes=["sessions:read"])
        coach_user = grant.grantee_coach.user

        detail = client.get(f"{REPORTS_URL}{report_id}/", **auth_headers(coach_user))
        assert detail.status_code == 404
        download = client.get(f"{REPORTS_URL}{report_id}/download/", **auth_headers(coach_user))
        assert download.status_code == 404

    def test_stranger_gets_404(self, client):
        owner, session = _analyzed_session(client)
        report_id = _create_report(client, owner, session)
        stranger = UserFactory()

        detail = client.get(f"{REPORTS_URL}{report_id}/", **auth_headers(stranger))
        assert detail.status_code == 404
        download = client.get(f"{REPORTS_URL}{report_id}/download/", **auth_headers(stranger))
        assert download.status_code == 404

    def test_grant_with_reports_scope_reads_and_downloads(self, client):
        owner, session = _analyzed_session(client)
        report_id = _create_report(client, owner, session)
        grant = AccessGrantFactory(athlete=session.athlete, scopes=["reports:read"])
        coach_user = grant.grantee_coach.user

        detail = client.get(f"{REPORTS_URL}{report_id}/", **auth_headers(coach_user))
        assert detail.status_code == 200, detail.data
        assert detail.json()["download_url"] == f"{REPORTS_URL}{report_id}/download/"

        download = client.get(f"{REPORTS_URL}{report_id}/download/", **auth_headers(coach_user))
        _assert_download(download, "json")

    def test_owner_reads_and_downloads(self, client):
        owner, session = _analyzed_session(client)
        report_id = _create_report(client, owner, session)

        detail = client.get(f"{REPORTS_URL}{report_id}/", **auth_headers(owner))
        assert detail.status_code == 200, detail.data
        assert detail.json()["download_url"] == f"{REPORTS_URL}{report_id}/download/"

        download = client.get(f"{REPORTS_URL}{report_id}/download/", **auth_headers(owner))
        _assert_download(download, "json")


class TestReportList:
    """``GET /reports/?athlete_id=`` : param requis, 404 indistincts, forme et tri."""

    def test_athlete_id_required(self, client):
        user = UserFactory()

        response = client.get(REPORTS_URL, **auth_headers(user))

        assert_error(response, 400, "validation_error")

    def test_unknown_or_inaccessible_athlete_gets_404(self, client):
        owner, session = _analyzed_session(client)

        # Athlète inconnu → 404 indistinct.
        response = client.get(REPORTS_URL, {"athlete_id": str(uuid.uuid4())}, **auth_headers(owner))
        assert response.status_code == 404

        # Coach sans ``reports:read`` sur l'athlète → même 404 indistinct.
        grant = AccessGrantFactory(athlete=session.athlete, scopes=["sessions:read"])
        coach_user = grant.grantee_coach.user
        response = client.get(
            REPORTS_URL, {"athlete_id": str(session.athlete.pk)}, **auth_headers(coach_user)
        )
        assert response.status_code == 404

    def test_list_shape_and_descending_order(self, client):
        owner, session = _analyzed_session(client)
        first = _create_report(client, owner, session, "json")
        second = _create_report(client, owner, session, "pdf")
        # Horodatages déterministes (``auto_now_add``) : premier < second.
        SessionReport.objects.filter(pk=first).update(created_at=BASE_TIME)
        SessionReport.objects.filter(pk=second).update(created_at=BASE_TIME + timedelta(hours=1))

        response = client.get(
            REPORTS_URL, {"athlete_id": str(session.athlete.pk)}, **auth_headers(owner)
        )

        assert response.status_code == 200, response.data
        body = response.json()
        # Feature 07 : ``server_time`` est injecté dans toute réponse JSON dict.
        body.pop("server_time", None)
        assert set(body) == {"count", "next", "previous", "results"}
        assert body["count"] == 2
        assert body["next"] is None and body["previous"] is None

        # Le plus récent d'abord.
        items = body["results"]
        assert [item["id"] for item in items] == [second, first]
        for item in items:
            assert set(item) == {
                "id",
                "session_id",
                "session_started_at",
                "athlete_name",
                "format",
                "status",
                "created_at",
            }
            assert item["session_id"] == str(session.pk)
            assert item["athlete_name"] == ATHLETE_NAME
            assert item["status"] == SessionReport.Status.COMPLETED
        assert [item["format"] for item in items] == ["pdf", "json"]
        assert datetime.fromisoformat(items[0]["session_started_at"]) == BASE_TIME
        assert datetime.fromisoformat(items[1]["created_at"]) == BASE_TIME
