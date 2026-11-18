# Capacité d'ingestion — mesure sur la machine de dev (feature 07)

- **Date** : 2026-11-18
- **Périmètre** : endpoint `POST /api/v1/sessions/{id}/data/` (blocs EMG/IMU, protocole v1.0),
  stockage par segments (`core.storage.LocalRawStore`), finalisation Celery — sur la machine de dev.
- **Machine** : QEMU VM — Intel Celeron J4125 @ 2 GHz, 3 vCPU, 9 Go RAM, Linux 5.15 ;
  Postgres + Redis en Docker (volumes persistants), backend Django `runserver` (dev, mono-processus),
  worker Celery dédié.

## Méthode

Le simulateur (`scripts/data_simulator/`, client Python utilisant **uniquement l'API publique** —
JWT, setup, création/démarrage/fin de séance) envoie des blocs synthétiques en **temps réel**
(un bloc par flux toutes les `window` secondes, sans rattrapage) :

```bash
# depuis backend/ (serveur + worker démarrés)
make simulate ARGS="--duration 30 --encoding gzip"
make loadtest RUNS=4 DURATION=30 EXTRA="--encoding gzip"
```

Charge de référence par séance : **EMG 4 canaux @ 500 Hz + IMU 3 axes @ 100 Hz**, fenêtre de bloc
200 ms (100 échantillons/canal EMG, 20 IMU), transport JSON `Content-Encoding: gzip`, lot de 2 blocs
par requête (EMG+IMU de la même fenêtre). Une séance temps réel exige donc **10 blocs/s**
(≈ 5 req/s) par appareil-paire.

## Résultats mesurés (2026-11-18, reproductibles — écart < 3 % avec la session précédente)

| Scénario | `RAW_STORE_FSYNC` | Durée murale (séance de 30 s) | Latence req p50 / p95 | Débit soutenu | Intégrité |
|---|---|---|---|---|---|
| 1 séance | `true` (défaut) | **100,8 s** | 583 ms / 904 ms | 2,98 blocs/s | 300/300 blocs, 0 erreur |
| 1 séance | `false` | **65,2 s** | 378 ms / 589 ms | 4,60 blocs/s | 300/300 blocs, 0 erreur |
| 4 séances parallèles | `true` (défaut) | **199,4 s** (les 4) | 1243 ms / 1775 ms | 6,02 blocs/s au total | 1200/1200 blocs, 0 erreur |

Toutes les séances arrivent `completed` ; la finalisation produit bien les fichiers consolidés
`.npz` (2 par séance : EMG + IMU), segments scellés, aucune séquence manquante.

## Lecture — capacité atteinte

- **Aucune séance en temps réel à la charge de référence sur cette machine** : le débit délivré
  (3–6 blocs/s) est inférieur au besoin temps réel (10 blocs/s par paire d'appareils), et la latence
  p50 (378–1243 ms) dépasse la fenêtre de bloc (200 ms). Le simulateur, fidèle à un agent sans
  rattrapage, dégrade alors le pace : la séance dure ~3× plus longtemps que sa durée nominale.
- **L'intégrité n'est jamais compromise** : 0 bloc perdu, 0 doublon non accusé, 0 erreur HTTP sur
  les 4 runs (1500 blocs au total). C'est le rôle du protocole — séquences + idempotence par
  `(session, device, data_type, sequence_number)` : un client réel (module PC) dispose d'une outbox
  locale qui absorbe la latence et rejoue les blocs ; le backend accuse sans jamais dupliquer ni
  perdre. Le débit mesuré ici est donc une **borne basse** de ce que le protocole tolère en pratique.
- **Le `fsync` par append pèse ~⅓ de la latence** sur cette VM (p50 583 → 378 ms avec
  `RAW_STORE_FSYNC=0`). Réglage volontairement configurable (durabilité vs débit) ; en production
  sur disque NVMe l'écart sera moindre, et S3/MinIO (écriture d'un objet par segment scellé)
  changera la donne.

### Goulets observés (mesurés, non corrigés — hors périmètre de la feature 07)

1. **`fsync` par append de segment** (ci-dessus).
2. **Serveur dev mono-processus** (`runserver`) : en production, Gunicorn/uWSGI multi-workers +
   proxy inversé changera les ordres de grandeur (les mesures ci-contre sont indicatives du coût
   *par requête*, pas d'une capacité de production).
3. **Réestimation de `clock_offset_ms` à chaque bloc** : requête SQL sur tous les blocs de
   l'appareil (coût croissant avec la durée de séance) — à optimiser en feature 09 si nécessaire
   (fenêtre glissante ou incrémental).

## Seuils d'alerte — CI nocturne éventuelle

Référence de base : **1 séance × 30 s, gzip, `RAW_STORE_FSYNC` par défaut** sur la machine de dev.

| Métrique | Valeur de référence (2026-11-18) | Alerte si |
|---|---|---|
| Blocs reçus / planifiés | 300/300 | `< 100 %` (tout bloc perdu ou rejeté) |
| Erreurs HTTP | 0 | `> 0` (quel que soit le statut) |
| Latence requête p95 | ≈ 900 ms | `> 1800 ms` (2× la référence) |
| Durée murale de la run | ≈ 100 s | `> 150 s` (1,5× la référence) |
| Fichiers consolidés | 2 (EMG + IMU), lisibles en `.npz` | nombre différent ou fichier illisible |

Le test de charge **léger** déjà présent dans la suite pytest
(`apps/measurements/tests/test_concurrency.py::TestConcurrentIngest::test_light_load_hundreds_of_blocks`
— centaines de blocs via le service, aucun doublon, aucun trou non déclaré) couvre la CI quotidienne ;
la run HTTP ci-dessus (≈ 2 min) est réservée à une CI nocturne sur la machine de dev.

## Reproduction

```bash
# backend/ — prérequis : make up, make run, make worker
make loadtest RUNS=1 DURATION=30 EXTRA="--encoding gzip --output /tmp/loadtest-1run.json"
# variante sans fsync (mesure du goulet 1) :
RAW_STORE_FSYNC=0 make run   # dans un second terminal
```

Le rapport agrégé (`loadtest-report.json`, gitignored) porte les percentiles complets
(p50/p95/p99, min/max), le débit en blocs/s et Mo/s, les erreurs par statut et le détail par run.
