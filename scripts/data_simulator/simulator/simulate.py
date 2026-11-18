"""Point d'entrée CLI du simulateur de données (feature 07).

Exemples :
    uv run python -m simulator.simulate --duration 30
    uv run python -m simulator.simulate --duration 60 --channels 8 --encoding gzip \
        --loss 0.02 --duplicate 0.01 --seed 42 --output rapport.json

Le simulateur ne parle qu'à l'API publique du backend (JWT, catalogues,
séance) et s'inscrit avec un compte dédié par run (``--email/--password``
pour réutiliser un compte existant). Le rapport JSON de la run est écrit
sur la sortie standard, ou dans ``--output`` — c'est ce que collecte
``aggregate.py`` pour le test de charge.
"""

from __future__ import annotations

import argparse
import json
import sys

from simulator.runner import Runner, SimConfig


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="simulate",
        description=(
            "Simule une séance d'acquisition EMG/IMU contre l'API publique du backend "
            "(compte → appareils → séance → canaux → ingestion temps réel → finalisation)."
        ),
    )
    parser.add_argument("--base-url", default="http://localhost:8000", help="Racine de l'API.")
    parser.add_argument(
        "--email", default=None, help="Compte existant (sinon inscription automatique par run)."
    )
    parser.add_argument("--password", default=None, help="Mot de passe du compte --email.")
    parser.add_argument("--duration", type=float, default=30.0, help="Durée de la séance (s).")
    parser.add_argument("--emg-rate", type=float, default=500.0, dest="emg_rate", help="Hz EMG.")
    parser.add_argument("--imu-rate", type=float, default=100.0, dest="imu_rate", help="Hz IMU.")
    parser.add_argument("--channels", type=int, default=4, help="Nombre de canaux EMG (1..8).")
    parser.add_argument("--no-imu", action="store_true", help="N'envoie pas le flux IMU.")
    parser.add_argument(
        "--window", type=float, default=0.2, help="Fenêtre d'un bloc (s) — tous flux confondus."
    )
    parser.add_argument(
        "--batch-size", type=int, default=10, dest="batch_size", help="Blocs max par requête."
    )
    parser.add_argument("--loss", type=float, default=0.0, help="Taux de perte de blocs (0..1).")
    parser.add_argument(
        "--duplicate", type=float, default=0.0, help="Taux de renvoi de doublons (0..1)."
    )
    parser.add_argument(
        "--out-of-order",
        type=float,
        default=0.0,
        dest="out_of_order",
        help="Taux d'envoi hors ordre (bloc retenu puis envoyé après son successeur).",
    )
    parser.add_argument(
        "--encoding", choices=["json", "gzip"], default="json", help="Encodage des corps."
    )
    parser.add_argument(
        "--protocol-version", default="1.0", dest="protocol_version", help="X-Protocol-Version."
    )
    parser.add_argument(
        "--seed", type=int, default=None, help="Graine déterministe (sinon aléatoire)."
    )
    parser.add_argument(
        "--finalize-wait",
        type=float,
        default=15.0,
        dest="finalize_wait",
        help="Attente max (s) de la consolidation Celery après la terminaison.",
    )
    parser.add_argument(
        "--output", default=None, help="Écrit le rapport JSON ici (défaut : sortie standard)."
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    rates = {"loss": args.loss, "duplicate": args.duplicate, "out-of-order": args.out_of_order}
    for name, value in rates.items():
        if not 0.0 <= value < 1.0:
            print(f"Erreur : --{name} doit être dans [0, 1) (reçu {value}).", file=sys.stderr)
            return 2
    if (args.email is None) != (args.password is None):
        print("Erreur : --email et --password doivent être fournis ensemble.", file=sys.stderr)
        return 2
    if args.duration <= 0 or args.window <= 0:
        print("Erreur : --duration et --window doivent être strictement positifs.", file=sys.stderr)
        return 2

    config = SimConfig(
        base_url=args.base_url,
        email=args.email,
        password=args.password,
        duration_s=args.duration,
        emg_rate_hz=args.emg_rate,
        imu_rate_hz=args.imu_rate,
        emg_channels=args.channels,
        imu=not args.no_imu,
        window_s=args.window,
        batch_size=args.batch_size,
        loss_rate=args.loss,
        duplicate_rate=args.duplicate,
        out_of_order_rate=args.out_of_order,
        encoding=args.encoding,
        protocol_version=args.protocol_version,
        seed=args.seed,
        finalize_wait_s=args.finalize_wait,
    )

    report = Runner(config).run()
    payload = json.dumps(report, indent=2, ensure_ascii=False)
    if args.output:
        with open(args.output, "w", encoding="utf-8") as handle:
            handle.write(payload + "\n")
        print(f"Rapport de la run {report['run_id']} écrit dans {args.output}.")
    else:
        print(payload)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
