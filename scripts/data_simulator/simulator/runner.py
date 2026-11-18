"""Orchestration d'une run de simulation (feature 07).

Cycle : compte → catalogues → appareils → séance → canaux → démarrage →
boucle d'envoi en temps réel (pertes / doublons / hors ordre) → terminaison →
vérification a posteriori (stats d'ingestion, fichiers bruts consolidés).

Le rapport JSON produit contient les latences BRUTES par requête (la
percentile p50/p95 globale est calculée par ``aggregate.py`` sur l'ensemble
des runs du test de charge).
"""

from __future__ import annotations

import json
import secrets
import time
from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import numpy as np

from simulator import signals
from simulator.api import Account, ApiClient, ApiError


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _iso(dt: datetime) -> str:
    return dt.isoformat(timespec="milliseconds")


@dataclass
class SimConfig:
    """Paramètres d'une run (tous exposés en CLI — cf. ``simulate.py``)."""

    base_url: str = "http://localhost:8000"
    email: str | None = None  # None → compte auto-inscrit par run
    password: str | None = None
    duration_s: float = 30.0
    emg_rate_hz: float = 500.0
    emg_channels: int = 4
    imu: bool = True
    imu_rate_hz: float = 100.0
    rep_period_s: float = 2.0
    window_s: float = 0.2  # fenêtre d'un bloc (tous flux confondus)
    batch_size: int = 10  # blocs max par requête POST /data/
    loss_rate: float = 0.0  # proba qu'un bloc soit perdu (non envoyé)
    duplicate_rate: float = 0.0  # proba de renvoi du dernier bloc d'un flux
    out_of_order_rate: float = 0.0  # proba qu'un bloc arrive après son successeur
    encoding: str = "json"  # "json" | "gzip" (Content-Encoding)
    protocol_version: str = "1.0"
    seed: int | None = None
    finalize_wait_s: float = 15.0  # attente de la consolidation après ``complete``


@dataclass
class _Stream:
    """Un flux ``(device, data_type)`` : file de blocs + état d'envoi."""

    device_id: str
    data_type: str
    rate_hz: float
    channels: list[tuple[str, str]]  # (channel_id, units)
    matrix: np.ndarray  # (n_channels, n_samples)
    seq: int = 0
    late: dict | None = None  # bloc retardé (hors ordre), à envoyer après le suivant
    last_sent: dict | None = None


class Runner:
    """Exécute une run complète et produit son rapport JSON."""

    def __init__(self, config: SimConfig) -> None:
        self.config = config
        self.run_id = secrets.token_hex(4)
        rng_seed = config.seed if config.seed is not None else secrets.randbits(32)
        self.rng = np.random.default_rng(rng_seed)
        self.latency_ms: list[float] = []
        self.http_errors: list[dict[str, Any]] = {}
        self.bytes_sent = 0

    # --- compte & matériel -----------------------------------------------------

    def _account(self) -> Account:
        if self.config.email and self.config.password:
            return Account(email=self.config.email, password=self.config.password)
        email = f"sim-{self.run_id}@example.com"
        password = "Simu-" + secrets.token_urlsafe(12)  # ≥ 10 caractères, politique OK
        return Account(email=email, password=password)

    @staticmethod
    def _pick_models(models: list[dict]) -> tuple[dict | None, dict | None]:
        """Découvre les modèles EMG et IMU-capables dans le catalogue (lecture seule)."""
        emg_model = imu_model = None
        for model in models:
            caps = model.get("capabilities") or {}
            if caps.get("imu") is True and imu_model is None:
                imu_model = model
            elif not caps.get("imu", False) and caps.get("emg_channels_max", 0) > 0:
                if emg_model is None:
                    emg_model = model
        return emg_model, imu_model

    # --- blocs --------------------------------------------------------------------

    def _build_block(self, stream: _Stream, t_acquire: datetime, client_sent_at: datetime) -> dict:
        cfg = self.config
        samples_per_block = max(int(round(cfg.window_s * stream.rate_hz)), 1)
        window = stream.matrix[
            :, stream.seq * samples_per_block : (stream.seq + 1) * samples_per_block
        ]
        channels = [
            {
                "channel_id": channel_id,
                "units": units,
                "samples": [float(value) for value in window[channel_index]],
            }
            for channel_index, (channel_id, units) in enumerate(stream.channels)
        ]
        return {
            "protocol_version": cfg.protocol_version,
            "session_id": self.session_id,
            "device_id": stream.device_id,
            "sequence_number": stream.seq,
            "acquisition_timestamp": _iso(t_acquire),
            "client_sent_at": _iso(client_sent_at),
            "sample_rate": stream.rate_hz,
            "data_type": stream.data_type,
            "channels": channels,
            "metadata": {
                "source": "pc_agent",
                "connection_type": "ble",
                "device_model": self.device_models.get(stream.device_id, ""),
                "client_version": "0.1.0",
            },
        }

    # --- boucle d'envoi ---------------------------------------------------------------

    def _post_batch(self, client: ApiClient, batch: list[dict]) -> None:
        started = time.perf_counter()
        try:
            response = client.ingest(self.session_id, batch, encoding=self.config.encoding)
        except ApiError as exc:
            entry = self.http_errors.setdefault(
                str(exc.status), {"count": 0, "sample": json.dumps(exc.body)[:300]}
            )
            entry["count"] += 1
            return
        elapsed_ms = (time.perf_counter() - started) * 1000.0
        self.latency_ms.append(elapsed_ms)
        self.bytes_sent += len(json.dumps(batch).encode("utf-8"))
        body = response.json()
        for key in ("received", "duplicates"):
            self.acks[key] += len(body.get(key, []))
        if body.get("rejected"):
            self.acks["rejected"] += len(body["rejected"])

    def _send_loop(self, client: ApiClient, streams: list[_Stream], *, t0_monotonic: float) -> None:
        """Envoie les blocs en TEMPS RÉEL : un bloc par flux toutes les ``window_s``.

        - pertes : le bloc n'est tout simplement pas envoyé (trou de séquence) ;
        - doublons : le dernier bloc du flux est renvoyé (accusé « duplicate ») ;
        - hors ordre : le bloc courant est retenu et envoyé au tick suivant, APRÈS
          son successeur (le serveur doit l'accepter sans conflit).
        """
        cfg = self.config
        ticks = int(cfg.duration_s / cfg.window_s)
        t0 = _utcnow()
        for tick in range(ticks):
            batch: list[dict] = []
            for stream in streams:
                if (
                    stream.seq * max(int(round(cfg.window_s * stream.rate_hz)), 1)
                    >= stream.matrix.shape[1]
                ):
                    continue  # échantillons épuisés (arrondi de durée/fréquence)
                t_acquire = t0 + timedelta(seconds=tick * cfg.window_s)
                block = self._build_block(stream, t_acquire, _utcnow())
                stream.seq += 1
                if self.rng.random() < cfg.loss_rate:
                    continue  # perte : trou non déclaré côté client
                sent_now = False
                if stream.late is not None:
                    # Hors ordre : le successeur PART D'ABORD, le bloc retenu
                    # (plus ancien) arrive APRÈS lui dans le lot.
                    batch.append(block)
                    batch.append(stream.late)
                    stream.late = None
                    sent_now = True
                elif self.rng.random() < cfg.out_of_order_rate:
                    stream.late = block  # retenu : partira au tick suivant, en retard
                else:
                    batch.append(block)
                    sent_now = True
                if sent_now:
                    stream.last_sent = block
                if (
                    self.rng.random() < cfg.duplicate_rate
                    and stream.last_sent is not None
                    and stream.last_sent is not block
                ):
                    batch.append(stream.last_sent)  # renvoi d'un bloc déjà reçu (doublon)
            if not batch:
                continue
            for start in range(0, len(batch), cfg.batch_size):
                self._post_batch(client, batch[start : start + cfg.batch_size])
            # Pace temps réel (pas de rattrapage : on mesure le débit soutenu).
            deadline = t0_monotonic + (tick + 1) * cfg.window_s
            delay = deadline - time.monotonic()
            if delay > 0:
                time.sleep(delay)

    # --- run complète -------------------------------------------------------------------

    def run(self) -> dict[str, Any]:
        cfg = self.config
        self.acks = {"received": 0, "duplicates": 0, "rejected": 0}
        account = self._account()
        client = ApiClient(
            base_url=cfg.base_url,
            account=account,
            protocol_version=cfg.protocol_version,
        )
        started_at = _utcnow()
        with client:
            client.authenticate(register=not (cfg.email and cfg.password))

            muscles = client.list_muscles()
            if not muscles:
                raise RuntimeError(
                    "Catalogue des muscles vide — impossible de déclarer des canaux."
                )
            models = client.list_device_models()
            emg_model, imu_model = self._pick_models(models)
            if emg_model is None:
                raise RuntimeError("Aucun modèle EMG-capable dans le catalogue /device-models/.")
            use_imu = cfg.imu and imu_model is not None

            run_suffix = self.run_id
            emg_device = client.create_device(
                emg_model["id"], f"SIM-EMG-{run_suffix}", f"Sim EMG {run_suffix}"
            )
            self.device_models: dict[str, str] = {emg_device["id"]: emg_model["name"]}
            streams_cfg: list[tuple[dict, bool]] = [(emg_device, True)]
            if use_imu:
                imu_device = client.create_device(
                    imu_model["id"], f"SIM-IMU-{run_suffix}", f"Sim IMU {run_suffix}"
                )
                self.device_models[imu_device["id"]] = imu_model["name"]
                streams_cfg.append((imu_device, False))

            athlete = client.create_athlete_profile()
            session = client.create_session(athlete["id"])
            self.session_id = session["id"]

            channels: list[dict] = []
            for device, is_emg in streams_cfg:
                if is_emg:
                    for channel_number in range(1, cfg.emg_channels + 1):
                        muscle = muscles[(channel_number - 1) % len(muscles)]
                        channels.append(
                            {
                                "device": device["id"],
                                "channel_id": channel_number,
                                "muscle": muscle["id"],
                                "data_type": "emg_raw",
                                "units": "raw",
                            }
                        )
                else:
                    for axis in range(3):  # x / y / z (mapping positionnel côté serveur)
                        channels.append(
                            {
                                "device": device["id"],
                                "channel_id": axis + 1,
                                "muscle": muscles[axis % len(muscles)]["id"],
                                "data_type": "imu_accel",
                                "units": "mg",
                            }
                        )
            client.replace_channels(self.session_id, channels)

            # --- signaux synthétiques ------------------------------------------------
            n_emg = int(cfg.duration_s * cfg.emg_rate_hz)
            emg_matrix = signals.generate_emg(n_emg, cfg.emg_rate_hz, cfg.emg_channels, self.rng)
            streams: list[_Stream] = [
                _Stream(
                    device_id=emg_device["id"],
                    data_type="emg_raw",
                    rate_hz=cfg.emg_rate_hz,
                    channels=[(f"ch_{n:02d}", "raw") for n in range(1, cfg.emg_channels + 1)],
                    matrix=emg_matrix,
                )
            ]
            if use_imu:
                n_imu = int(cfg.duration_s * cfg.imu_rate_hz)
                # Le gyroscope est généré mais PAS envoyé : ``SessionChannel``
                # impose ``(session, device, channel_id)`` unique, donc accel et
                # gyro ne peuvent pas partager les canaux 1-3 d'un même appareil.
                accel, _ = signals.generate_imu(n_imu, cfg.imu_rate_hz, self.rng)
                imu_device_id = streams_cfg[1][0]["id"]
                streams.append(
                    _Stream(
                        device_id=imu_device_id,
                        data_type="imu_accel",
                        rate_hz=cfg.imu_rate_hz,
                        channels=[("ch_01", "mg"), ("ch_02", "mg"), ("ch_03", "mg")],
                        matrix=accel,
                    )
                )

            client.start_session(self.session_id)
            self._send_loop(client, streams, t0_monotonic=time.monotonic())

            session_final = client.complete_session(self.session_id)

            # --- vérification a posteriori (finalisation = tâche Celery) -------------------
            return self._finalize_report(
                account, started_at, session_final, streams=streams, client=client
            )

    def _finalize_report(
        self,
        account: Account,
        started_at: datetime,
        session_final: dict,
        *,
        streams: list[_Stream],
        client: ApiClient,
    ) -> dict[str, Any]:
        cfg = self.config

        def planned_blocks(stream: _Stream) -> int:
            return max(
                stream.matrix.shape[1] // max(int(round(cfg.window_s * stream.rate_hz)), 1), 0
            )

        stats = raw_files = None
        deadline = time.monotonic() + cfg.finalize_wait_s
        expected = {
            (stream.device_id, stream.data_type) for stream in streams if planned_blocks(stream) > 0
        }
        # La consolidation est asynchrone (tâche Celery) : on attend un fichier
        # brut par flux (appareil, type de données), sans bloquer indéfiniment.
        while time.monotonic() < deadline:
            try:
                raw_files = client.raw_files(self.session_id)
            except ApiError:
                raw_files = None
            if (
                raw_files
                and {(file_.get("device_id"), file_.get("data_type")) for file_ in raw_files}
                >= expected
            ):
                break
            time.sleep(1.0)
        try:
            stats = client.ingestion_stats(self.session_id)
        except ApiError:
            stats = None

        planned = sum(planned_blocks(stream) for stream in streams)
        sent = self.acks["received"] + self.acks["duplicates"]
        report = {
            "run_id": self.run_id,
            "started_at": _iso(started_at),
            "ended_at": _iso(_utcnow()),
            "base_url": cfg.base_url,
            "account": {"email": account.email, "registered": account.registered},
            "config": asdict(cfg),
            "session_id": self.session_id,
            "session_status": session_final.get("status"),
            "streams": [
                {
                    "device_id": stream.device_id,
                    "data_type": stream.data_type,
                    "blocks_planned": planned_blocks(stream),
                }
                for stream in streams
            ],
            "blocks_planned": planned,
            "blocks_acked_received": self.acks["received"],
            "blocks_acked_duplicates": self.acks["duplicates"],
            "blocks_rejected": self.acks["rejected"],
            "blocks_lost_estimate": max(planned - sent, 0),
            "http_errors": dict(self.http_errors),
            "requests_total": len(self.latency_ms)
            + sum(e["count"] for e in self.http_errors.values()),
            "latency_ms": [round(v, 3) for v in self.latency_ms],
            "bytes_sent_json": self.bytes_sent,
            "ingestion_stats": stats,
            "raw_files": raw_files or [],
        }
        return report


def percentiles(values: list[float]) -> dict[str, float]:
    """p50/p95/p99 (et min/max) d'une liste de latences — utilisée par aggregate.py."""
    if not values:
        return {"p50": 0.0, "p95": 0.0, "p99": 0.0, "min": 0.0, "max": 0.0}
    arr = np.asarray(values, dtype=np.float64)
    return {
        "p50": round(float(np.percentile(arr, 50)), 3),
        "p95": round(float(np.percentile(arr, 95)), 3),
        "p99": round(float(np.percentile(arr, 99)), 3),
        "min": round(float(arr.min()), 3),
        "max": round(float(arr.max()), 3),
    }
