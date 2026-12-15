"""Tests de la feature 11 — exports CSV de séance (``/sessions/{id}/exports/``).

- ``metrics.csv`` : 200 ``text/csv``, les 4 lignes de méta exactes en tête
  (traçabilité n°6 : version d'algorithme, paramètres compacts, run, horodatage),
  en-tête ``metric,scope,channel_id,window_start,window_end,value`` puis une ligne
  par ``AnalyticsResult`` du run de référence ;
- ``signals.csv`` : séries décimées min/max (service ``get_session_signals``,
  jamais le brut) avec les mêmes lignes de méta — colonnes préfixées
  ``ch_<n>_t_s,min,max`` pour chaque canal de la séance, ou un seul canal via
  ``?channel=``, bornes ``start``/``end`` respectées ;
- permissions : scope ``analytics:read`` sur l'athlète de la séance — coach avec
  seulement ``sessions:read`` ou étranger → 404 indistinct, propriétaire → 200 ;
- séance inconnue/invisible → même 404 que pour une séance qui n'existe pas.

La séance analysée est construite par l'aide de la feature 09
(``completed_emg_session`` : blocs déterministes → completed → run automatique
``succeeded``, chaîne Celery EAGER).
"""

from __future__ import annotations

import csv
import io
import json
import re
import uuid

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.analytics.models import AnalysisRun
from apps.analytics.tests.helpers import completed_emg_session
from apps.measurements.models import RawFile
from apps.teams.tests.factories import AccessGrantFactory
from core.storage import get_raw_store

from .helpers import assert_error

#: Tolérance temporelle des bornes (s) — d'un bucket de décimation.
BOUND_TOLERANCE_S = 1e-9

#: Fenêtre testée (secondes), intérieures à la durée de la séance (≈ 2 s).
FILTER_START_S, FILTER_END_S = 0.5, 1.0


def _analyzed_session(client):
    """Séance ``completed`` analysée (run automatique ``succeeded``).

    Retourne ``(propriétaire, session)`` : 2 canaux EMG × 1000 points à 500 Hz
    (2 blocs de 500 échantillons), axe temps relatif 0 → ~2 s.
    """
    owner, session = completed_emg_session(client)
    run = session.analysis_runs.get()
    assert run.status == AnalysisRun.Status.SUCCEEDED
    return owner, session


def _export_url(kind: str, pk) -> str:
    """Route d'export CSV de séance : ``kind`` ∈ ``metrics`` / ``signals``."""
    return f"/api/v1/sessions/{pk}/exports/{kind}.csv/"


def _csv_text(response) -> str:
    """Contenu CSV d'une réponse 200 (``text/csv``, ``StreamingHttpResponse``)."""
    assert response.status_code == 200, getattr(response, "data", None)
    assert response["Content-Type"] == "text/csv; charset=utf-8"
    return b"".join(response.streaming_content).decode("utf-8")


def _assert_meta_lines(lines: list[str], run: AnalysisRun) -> None:
    """Les 4 lignes de méta exactes en tête (traçabilité n°6, doc 11 § Exports)."""
    assert len(lines) > 4
    assert lines[0] == f"# algorithm_version={run.algorithm_version}"
    assert lines[1] == "# params=" + json.dumps(run.params or {}, separators=(",", ":"))
    assert lines[2] == f"# run_id={run.pk}"
    assert re.fullmatch(r"# generated_at=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", lines[3])


def _data_rows(text: str) -> list[list[str]]:
    """Lignes de données CSV (après 4 méta + en-tête), parsees par le reader."""
    return list(csv.reader(io.StringIO("\n".join(text.splitlines()[5:]))))


def _expected_metric_row(result) -> list[str]:
    """Contenu CSV attendu d'un indicateur (mêmes règles que ``result_csv_row``)."""
    return [
        result.metric,
        result.scope,
        "" if result.channel_id is None else str(result.channel_id),
        "" if result.window_start is None else str(result.window_start),
        "" if result.window_end is None else str(result.window_end),
        "" if result.value is None else str(result.value),
    ]


def _error_body(response) -> dict:
    """Corps d'erreur sans ``server_time`` (horodatage non comparable)."""
    body = response.json()
    body.pop("server_time", None)
    return body


class TestMetricsCsv:
    """``GET /sessions/{id}/exports/metrics.csv/`` : méta en tête, un run de référence."""

    def test_meta_lines_header_and_one_row_per_result(self, client):
        owner, session = _analyzed_session(client)
        run = session.analysis_runs.get()

        response = client.get(_export_url("metrics", session.pk), **auth_headers(owner))
        text = _csv_text(response)
        lines = text.splitlines()

        # Traçabilité n°6 : les 4 lignes de méta exactes en tête.
        _assert_meta_lines(lines, run)
        assert lines[4] == "metric,scope,channel_id,window_start,window_end,value"

        # Une ligne par AnalyticsResult du run de référence (comptage en base).
        data_rows = _data_rows(text)
        assert len(data_rows) == run.results.count()

        # Contenu exact, dans l'ordre du modèle (metric / canal / fenêtre).
        expected = [_expected_metric_row(result) for result in run.results.all()]
        assert data_rows == expected


class TestSignalsCsvAllChannels:
    """``GET /sessions/{id}/exports/signals.csv/`` : tous les canaux de la séance."""

    def test_all_channels_prefixed_columns(self, client):
        owner, session = _analyzed_session(client)
        run = session.analysis_runs.get()

        response = client.get(_export_url("signals", session.pk), **auth_headers(owner))
        text = _csv_text(response)
        lines = text.splitlines()

        # Lignes de méta présentes (même traçabilité n°6 que metrics.csv).
        _assert_meta_lines(lines, run)
        # Colonnes t_s/min/max préfixées ch_<n>_ pour CHAQUE canal de la séance.
        assert lines[4] == "ch_1_t_s,ch_1_min,ch_1_max,ch_2_t_s,ch_2_min,ch_2_max"

        rows = _data_rows(text)
        # 2 blocs × 500 échantillons à 500 Hz : série complète (≤ plafond de décimation).
        assert len(rows) == 1000
        for row in rows:
            assert len(row) == 6
            # Les deux canaux sont alignés sur le même axe temps.
            assert row[0] == row[3]
            assert float(row[1]) <= float(row[2])
            assert float(row[4]) <= float(row[5])

        times = [float(row[0]) for row in rows]
        # Axe temps relatif du fichier consolidé : 0 → (n-1)/rate, strictement croissant.
        assert abs(times[0]) <= BOUND_TOLERANCE_S
        assert abs(times[-1] - 999 / 500) <= BOUND_TOLERANCE_S
        assert all(b > a for a, b in zip(times, times[1:], strict=False))


class TestSignalsCsvFiltered:
    """``?channel=&start=&end=`` : un seul canal, bornes intérieures respectées."""

    def test_channel_filter_and_bounds(self, client):
        owner, session = _analyzed_session(client)
        run = session.analysis_runs.get()

        response = client.get(
            f"{_export_url('signals', session.pk)}?channel=1"
            f"&start={FILTER_START_S}&end={FILTER_END_S}",
            **auth_headers(owner),
        )
        text = _csv_text(response)
        lines = text.splitlines()

        _assert_meta_lines(lines, run)
        # Uniquement les colonnes du canal demandé.
        assert lines[4] == "ch_1_t_s,ch_1_min,ch_1_max"

        rows = _data_rows(text)
        # Fenêtre [0.5 s ; 1 s] sur l'axe 500 Hz : échantillons i ∈ [250 ; 500].
        assert len(rows) == 251
        for row in rows:
            t = float(row[0])
            # Bornes respectées (tolérance d'un bucket).
            assert FILTER_START_S - BOUND_TOLERANCE_S <= t <= FILTER_END_S + BOUND_TOLERANCE_S
            assert float(row[1]) <= float(row[2])
        assert float(rows[0][0]) >= FILTER_START_S - BOUND_TOLERANCE_S
        assert float(rows[-1][0]) <= FILTER_END_S + BOUND_TOLERANCE_S


class TestExportPermissions:
    """Scope ``analytics:read`` sur l'athlète de la séance (404 indistincts)."""

    def test_coach_without_analytics_scope_gets_404(self, client):
        owner, session = _analyzed_session(client)
        grant = AccessGrantFactory(athlete=session.athlete, scopes=["sessions:read"])
        coach_user = grant.grantee_coach.user

        for kind in ("metrics", "signals"):
            response = client.get(_export_url(kind, session.pk), **auth_headers(coach_user))
            assert_error(response, 404, "not_found")

    def test_stranger_gets_404(self, client):
        owner, session = _analyzed_session(client)
        stranger = UserFactory()

        for kind in ("metrics", "signals"):
            response = client.get(_export_url(kind, session.pk), **auth_headers(stranger))
            assert_error(response, 404, "not_found")

    def test_owner_reads_both_exports(self, client):
        owner, session = _analyzed_session(client)

        for kind in ("metrics", "signals"):
            response = client.get(_export_url(kind, session.pk), **auth_headers(owner))
            assert response.status_code == 200


class TestSignalsCsvRawDataUnavailable:
    """``signals.csv`` avec fichier brut consolidé absent : 500 STRUCTURÉ.

    Même service que ``GET /sessions/{id}/signals/`` (``get_session_signals``) :
    un ``SignalError`` non catché de ``load_npz`` remontait en 500 ``server_error``
    nu — l'export doit porter le code stable ``raw_data_unavailable`` et le
    chemin du fichier fautif dans le message.
    """

    def test_missing_raw_file_returns_structured_error(self, client):
        owner, session = _analyzed_session(client)
        rf = RawFile.objects.get(session=session)
        (get_raw_store().root / rf.storage_path).unlink()

        response = client.get(_export_url("signals", session.pk), **auth_headers(owner))

        assert response.status_code == 500, response.data
        body = response.json()
        assert body["error"]["code"] == "raw_data_unavailable", body
        assert rf.storage_path in body["error"]["message"], body

    def test_metrics_export_unaffected(self, client):
        """L'export ``metrics.csv`` ne lit PAS les fichiers bruts : inchangé."""
        owner, session = _analyzed_session(client)
        rf = RawFile.objects.get(session=session)
        (get_raw_store().root / rf.storage_path).unlink()

        response = client.get(_export_url("metrics", session.pk), **auth_headers(owner))

        assert response.status_code == 200


class TestUnknownOrInvisibleSession:
    """Séance inconnue/invisible : même 404 que pour une séance qui n'existe pas."""

    def test_invisible_session_same_404_as_unknown(self, client):
        owner, session = _analyzed_session(client)
        grant = AccessGrantFactory(athlete=session.athlete, scopes=["sessions:read"])
        coach_user = grant.grantee_coach.user
        stranger = UserFactory()
        unknown_pk = str(uuid.uuid4())

        for kind in ("metrics", "signals"):
            # Réponse de référence : séance qui n'existe pas (même propriétaire).
            reference = client.get(_export_url(kind, unknown_pk), **auth_headers(owner))
            assert_error(reference, 404, "not_found")

            # Coach sans ``analytics:read`` sur l'athlète → même 404 indistinct.
            invisible = client.get(_export_url(kind, session.pk), **auth_headers(coach_user))
            assert_error(invisible, 404, "not_found")
            assert _error_body(invisible) == _error_body(reference)

            # Étranger (aucun grant) → même 404 indistinct.
            stranger_response = client.get(_export_url(kind, session.pk), **auth_headers(stranger))
            assert_error(stranger_response, 404, "not_found")
            assert _error_body(stranger_response) == _error_body(reference)
