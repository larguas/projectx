# Simulateur de données d'acquisition (feature 07)

Client de charge / simulation qui ne parle qu'à l'**API publique** du backend
(`/api/v1/...`) : inscription JWT, catalogues (muscles, modèles de capteurs),
création d'appareils et de séance, déclaration des canaux, ingestion de blocs
EMG/IMU synthétiques en **temps réel**, terminaison, puis vérification a
posteriori (stats d'ingestion + fichiers bruts consolidés).

## Pourquoi un mini-projet uv autonome ?

Le simulateur est volontairement **indépendant du backend Django** :

- c'est le contrat qui doit être testé, pas l'intérieur — il doit continuer à
  fonctionner contre n'importe quel déploiement de l'API (dev, CI, staging) ;
- ses dépendances d'exécution (`httpx`, `numpy`) ne sont ni des dépendances du
  backend, ni des dépendances de test : en faire un *dev dependency* de
  `backend/` aurait pollué l'environnement Django et créé une fausse
  co-localisation ;
- le projet s'isole donc dans son propre `pyproject.toml` (comme
  `scripts/sensor_spike/`) : `uv sync` ici n'a aucun effet sur le backend, et
  inversement.

```
data_simulator/
├── pyproject.toml          # uv mini-projet (httpx + numpy ; ruff en dev)
└── simulator/
    ├── api.py              # ApiClient — API publique uniquement (JSON + gzip)
    ├── signals.py          # signaux synthétiques EMG (bruit+bursts) et IMU (reps)
    ├── runner.py           # une run complète + rapport JSON (latences brutes)
    ├── simulate.py         # CLI d'une run : python -m simulator.simulate
    └── aggregate.py        # test de charge : N runs parallèles + rapport agrégé
```

## Prérequis

- backend démarré : `make run` (depuis `backend/`) ;
- **worker Celery** : `make worker` — la consolidation des fichiers bruts est
  une tâche asynchrone déclenchée à la terminaison de la séance ; sans worker,
  le simulateur attendra vainement `raw-files/` et le rapport indiquera 0
  fichier consolidé (le reste de la run fonctionne) ;
- Postgres + Redis : `make up`.

```bash
cd scripts/data_simulator
uv sync
```

## Simuler une séance

```bash
uv run python -m simulator.simulate --duration 30
```

Options principales :

| Option | Défaut | Rôle |
| --- | --- | --- |
| `--base-url` | `http://localhost:8000` | Racine de l'API. |
| `--email` / `--password` | — | Compte existant. Sans eux, un compte **dédié est inscrit par run** (`sim-<run_id>@example.com`) : le throttling d'ingestion étant par utilisateur, chaque run du test de charge reste isolée. |
| `--duration` | `30` | Durée de la séance (s). |
| `--emg-rate` / `--imu-rate` | `500` / `100` | Fréquences d'échantillonnage (Hz). |
| `--channels` | `4` | Nombre de canaux EMG (le modèle `prototype_v1` en autorise 8). |
| `--no-imu` | — | N'envoie pas le flux IMU. |
| `--window` | `0.2` | Fenêtre d'un bloc (s) : un bloc par flux toutes les `window`. |
| `--batch-size` | `10` | Blocs max par requête `POST /sessions/{id}/data/` (limite serveur : 20). |
| `--loss` | `0.0` | Taux de perte de blocs (trous de séquence non déclarés). |
| `--duplicate` | `0.0` | Taux de renvoi de doublons (accusé « duplicate », pas de duplication). |
| `--out-of-order` | `0.0` | Taux d'envoi hors ordre (bloc retenu, envoyé après son successeur). |
| `--encoding` | `json` | `gzip` : corps JSON compressés (`Content-Encoding: gzip`, recommandé par le protocole 1.0). |
| `--protocol-version` | `1.0` | En-tête `X-Protocol-Version`. |
| `--seed` | aléatoire | Graine déterministe des signaux et des pannes. |
| `--finalize-wait` | `15` | Attente max (s) de la consolidation après `complete`. |
| `--output` | stdout | Chemin du rapport JSON de la run. |

Le rapport JSON contient : compte utilisé, config, statut final de la séance,
blocs planifiés / accusés reçus / doublons / rejetés, estimation des pertes,
erreurs HTTP par statut (avec échantillon du corps), **latences brutes par
requête** (`latency_ms`), octets JSON envoyés, `ingestion_stats` et
`raw_files` renvoyés par l'API.

> Le gyroscope n'est **pas** envoyé : `SessionChannel` impose
> `(session, device, channel_id)` unique, donc accéléromètre et gyroscope ne
> peuvent pas partager les canaux 1-3 d'un même appareil (le fichier de
> référence `backend/tests/data/sample_emg_imu.npz` ne contient que
> `emg_raw` + `imu_accel`).

## Test de charge

```bash
uv run python -m simulator.aggregate --runs 4 --duration 30 --encoding gzip \
    --output loadtest-report.json
```

Lance N simulateurs **en parallèle** (chaque run = un compte dédié, donc le
throttling par utilisateur n'interfère pas entre runs), puis produit :

- débit soutenu : `blocks_per_s` et `mb_per_s` (corps JSON non compressés) ;
- latences **p50/p95/p99** (min/max) sur l'ensemble des requêtes de toutes les
  runs ;
- erreurs HTTP agrégées par statut ;
- blocs planifiés / reçus / doublons / rejetés, octets envoyés ;
- nombre et taille des fichiers bruts consolidés ;
- détail par run (statut de séance, pertes estimées, percentiles).

Code retour : `0` si toutes les runs ont réussi, `1` sinon. Le rapport agrégé
est la base du seuil d'alerte du CI nocturne (cf. `documentation/`).

## Notes de comportement

- **Pace temps réel** : un bloc par flux toutes les `window` secondes, sans
  rattrapage — on mesure le débit *soutenu*, pas le pic ;
- chaque run crée ses propres appareils (`SIM-EMG-*`, `SIM-IMU-*`) et séance,
  donc les runs sont totalement indépendantes (aucun état partagé) ;
- les pannes (`--loss/--duplicate/--out-of-order`) sont pilotées par la même
  graine que les signaux : une run est reproductible avec `--seed`.
