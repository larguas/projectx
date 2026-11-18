"""Test de charge de l'ingestion (feature 07) : N simulateurs en parallèle.

Chaque run s'inscrit avec un compte dédié (le throttling d'ingestion est
par utilisateur, ce qui isole les runs), tourne contre l'API publique et
produit son rapport JSON. L'agrégat donne le débit soutenu (blocs/s, Mo/s)
et les percentiles de latence p50/p95/p99 sur l'ensemble des requêtes — la
base du seuil d'alerte du CI nocturne (cf. ``documentation/``).

Exemple :
    uv run python -m simulator.aggregate --runs 4 --duration 30 \
        --encoding gzip --output loadtest-report.json
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
import time
from datetime import UTC, datetime
from pathlib import Path

from simulator.runner import percentiles


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="aggregate",
        description=(
            "Lance N simulateurs en parallèle et produit un rapport de charge numérique "
            "(débit, latences p50/p95/p99, erreurs par statut)."
        ),
    )
    parser.add_argument("--base-url", default="http://localhost:8000")
    parser.add_argument("--runs", type=int, default=4, help="Nombre de simulateurs parallèles.")
    parser.add_argument("--duration", type=float, default=30.0, help="Durée de chaque séance (s).")
    parser.add_argument("--emg-rate", type=float, default=500.0, dest="emg_rate")
    parser.add_argument("--imu-rate", type=float, default=100.0, dest="imu_rate")
    parser.add_argument("--channels", type=int, default=4)
    parser.add_argument("--no-imu", action="store_true")
    parser.add_argument("--window", type=float, default=0.2)
    parser.add_argument("--batch-size", type=int, default=10, dest="batch_size")
    parser.add_argument("--loss", type=float, default=0.0)
    parser.add_argument("--duplicate", type=float, default=0.0)
    parser.add_argument("--out-of-order", type=float, default=0.0, dest="out_of_order")
    parser.add_argument("--encoding", choices=["json", "gzip"], default="json")
    parser.add_argument("--protocol-version", default="1.0", dest="protocol_version")
    parser.add_argument("--finalize-wait", type=float, default=15.0, dest="finalize_wait")
    parser.add_argument(
        "--output", default="loadtest-report.json", help="Chemin du rapport agrégé JSON."
    )
    return parser


def _simulate_args(args: argparse.Namespace) -> list[str]:
    """Options transmises à chaque ``simulator.simulate`` (hors --runs/--output)."""
    sim = [
        "--base-url",
        args.base_url,
        "--duration",
        str(args.duration),
        "--emg-rate",
        str(args.emg_rate),
        "--imu-rate",
        str(args.imu_rate),
        "--channels",
        str(args.channels),
        "--window",
        str(args.window),
        "--batch-size",
        str(args.batch_size),
        "--loss",
        str(args.loss),
        "--duplicate",
        str(args.duplicate),
        "--out-of-order",
        str(args.out_of_order),
        "--encoding",
        args.encoding,
        "--protocol-version",
        args.protocol_version,
        "--finalize-wait",
        str(args.finalize_wait),
    ]
    if args.no_imu:
        sim.append("--no-imu")
    return sim


def _load_report(path: Path) -> dict | None:
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return None


def aggregate(reports: list[dict], wall_s: float) -> dict:
    """Agrège les rapports de run en un rapport de charge numérique."""
    all_latencies: list[float] = []
    errors_by_status: dict[str, int] = {}
    totals = {"received": 0, "duplicates": 0, "rejected": 0}
    bytes_sent = 0
    requests_total = 0
    blocks_planned = 0
    raw_files: list[dict] = []
    per_run = []

    for report in reports:
        all_latencies.extend(report.get("latency_ms", []))
        for status, entry in (report.get("http_errors") or {}).items():
            errors_by_status[str(status)] = errors_by_status.get(str(status), 0) + entry["count"]
        totals["received"] += report.get("blocks_acked_received", 0)
        totals["duplicates"] += report.get("blocks_acked_duplicates", 0)
        totals["rejected"] += report.get("blocks_rejected", 0)
        bytes_sent += report.get("bytes_sent_json", 0)
        requests_total += report.get("requests_total", 0)
        blocks_planned += report.get("blocks_planned", 0)
        raw_files.extend(report.get("raw_files") or [])
        per_run.append(
            {
                "run_id": report.get("run_id"),
                "session_status": report.get("session_status"),
                "blocks_planned": report.get("blocks_planned"),
                "blocks_acked_received": report.get("blocks_acked_received"),
                "blocks_lost_estimate": report.get("blocks_lost_estimate"),
                "http_errors": {
                    status: entry["count"]
                    for status, entry in (report.get("http_errors") or {}).items()
                },
                "latency_ms": percentiles(report.get("latency_ms", [])),
            }
        )

    accepted = totals["received"]
    return {
        "wall_s": round(wall_s, 3),
        "runs": len(reports),
        "requests_total": requests_total,
        "blocks_planned": blocks_planned,
        "blocks_acked_received": accepted,
        "blocks_acked_duplicates": totals["duplicates"],
        "blocks_rejected": totals["rejected"],
        "throughput": {
            "blocks_per_s": round(accepted / wall_s, 3) if wall_s > 0 else 0.0,
            "mb_per_s": round(bytes_sent / 1_000_000 / wall_s, 3) if wall_s > 0 else 0.0,
        },
        "latency_ms": percentiles(all_latencies),
        "errors_by_status": errors_by_status,
        "bytes_sent_json": bytes_sent,
        "raw_files_count": len(raw_files),
        "raw_files_bytes": sum(int(f.get("size_bytes", 0)) for f in raw_files),
        "per_run": per_run,
    }


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if args.runs < 1:
        print("Erreur : --runs doit être ≥ 1.", file=sys.stderr)
        return 2

    with tempfile.TemporaryDirectory(prefix="loadtest-") as tmp:
        tmp_dir = Path(tmp)
        report_paths = [tmp_dir / f"run-{index}.json" for index in range(args.runs)]
        command = [sys.executable, "-m", "simulator.simulate", *_simulate_args(args)]

        print(f"Lancement de {args.runs} simulateur(s) contre {args.base_url} …")
        t0 = time.monotonic()
        processes = [
            subprocess.Popen(
                [*command, "--output", str(path)],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
            )
            for path in report_paths
        ]
        outputs = [proc.communicate()[0] for proc in processes]
        wall_s = time.monotonic() - t0
        # Les rapports sont lus AVANT la suppression du répertoire temporaire.
        raw_reports = [_load_report(path) for path in report_paths]

    reports: list[dict] = []
    failures: list[dict] = []
    for index, (report, output) in enumerate(zip(raw_reports, outputs, strict=True)):
        returncode = processes[index].returncode
        if report is not None and returncode == 0:
            reports.append(report)
        else:
            failures.append(
                {"run": index, "returncode": returncode, "output_tail": (output or "")[-800:]}
            )

    result = aggregate(reports, wall_s)
    result.update(
        {
            "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
            "base_url": args.base_url,
            "config": {k: v for k, v in vars(args).items() if k not in {"output"}},
            "failed_runs": failures,
        }
    )

    payload = json.dumps(result, indent=2, ensure_ascii=False)
    with open(args.output, "w", encoding="utf-8") as handle:
        handle.write(payload + "\n")

    # --- résumé lisible -----------------------------------------------------------
    print(f"Rapport de charge écrit dans {args.output}")
    print(f"  runs          : {len(reports)} OK / {len(failures)} échoué(s) sur {args.runs}")
    print(f"  durée totale  : {result['wall_s']} s")
    print(f"  requêtes      : {result['requests_total']}")
    print(
        f"  blocs         : {result['blocks_acked_received']} reçus / "
        f"{result['blocks_planned']} planifiés "
        f"(doublons {result['blocks_acked_duplicates']}, rejetés {result['blocks_rejected']})"
    )
    print(
        f"  débit         : {result['throughput']['blocks_per_s']} blocs/s — "
        f"{result['throughput']['mb_per_s']} Mo/s (corps JSON)"
    )
    lat = result["latency_ms"]
    print(f"  latence       : p50={lat['p50']} ms, p95={lat['p95']} ms, p99={lat['p99']} ms")
    errors = result["errors_by_status"]
    print(f"  erreurs HTTP  : {errors if errors else 'aucune'}")
    print(
        f"  fichiers bruts: {result['raw_files_count']} "
        f"({result['raw_files_bytes'] / 1_000:.1f} Ko consolidés)"
    )
    return 0 if not failures else 1


if __name__ == "__main__":
    raise SystemExit(main())
