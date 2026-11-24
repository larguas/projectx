# Feature 11 — Import CSV, rapports et exports

## Objectif
Alimenter la plateforme sans capteur (import de fichiers CSV d'échantillons) et produire des
rapports de séance téléchargeables (JSON/CSV/PDF) + exports CSV (indicateurs, signaux décimés).

## Périmètre
- App Django `apps/imports` (label `imports`) : jobs d'import + rapports.
- Endpoints `/api/v1/imports/`, `/api/v1/reports/`, exports sous `/sessions/{id}/exports/`.
- Pipeline d'import qui réutilise la voie d'ingestion existante (`ingest_block`) et le hook de
  fin de séance (finalisation + analyse automatique).
- Génération asynchrone des rapports (Celery) avec téléchargement authentifié.

## Hors périmètre
- Import multi-fichiers / fusion de séances ; formats autres que CSV v1 ; annulation d'un job en
  cours (le job court jusqu'au bout — l'« annulation » côté frontend est l'arrêt du suivi).

## Modèle de données (app `apps/imports`)

```python
class ImportJob(TimestampedModel, UUIDModel):
    class Status(models.TextChoices):
        PENDING = "pending"      # créé, en file
        PROCESSING = "processing"  # task en cours
        COMPLETED = "completed"  # séance créée + analysée (ou sans run si échec analyse)
        FAILED = "failed"

    created_by = FK(User, PROTECT)
    athlete = FK(AthleteProfile, PROTECT, related_name="import_jobs")
    file = FileField(upload_to="imports/%Y/%m/")          # CSV d'origine
    status = CharField(choices, default=PENDING)
    session = FK(Session, null=True, PROTECT, related_name="import_jobs")
    error_report = FileField(null=True, blank=True, upload_to="imports/errors/")  # CSV ligne par ligne
    stats = JSONField(default=dict)   # {total_lines, valid_samples, rejected_blocks, line_errors, duration_s}
    file_size = PositiveBigIntegerField()
    message = TextField(blank=True)   # erreur lisible si FAILED
    started_at / finished_at = DateTimeField(null=True)

class SessionReport(TimestampedModel, UUIDModel):
    class Format(models.TextChoices):
        JSON_ = "json"; CSV = "csv"; PDF = "pdf"
    class Status(models.TextChoices):
        PENDING = "pending"; PROCESSING = "processing"; COMPLETED = "completed"; FAILED = "failed"

    session = FK(Session, PROTECT, related_name="reports")
    format = CharField(choices)
    status = CharField(default=PENDING)
    file = FileField(null=True, blank=True, upload_to="reports/%Y/%m/")
    created_by = FK(User, PROTECT)
    error = TextField(blank=True)
    started_at / finished_at = DateTimeField(null=True)
```

## Format CSV d'import (v1 — documenté dans `GET /imports/format/`)

- Encodage UTF-8 (BOM toléré) ; séparateur `,` ou `;` détecté sur la ligne d'en-tête ; `\n` ou `\r\n`.
- Ligne 1 = en-tête : **première colonne = timestamp** (acceptés : `timestamp`, `time`, `t`,
  insensible à la casse). Colonnes suivantes = canaux (noms arbitraires, uniques).
- Timestamps : ISO-8601 UTC (`2026-11-24T10:00:00Z`, offset accepté) OU nombre = secondes depuis le
  début de l'enregistrement (base : `timestamp_base` fourni, sinon maintenant UTC — documenté).
- Une ligne = un instant d'échantillonnage : timestamp + une valeur numérique par canal.
  Cellule vide/illisible → **ligne rejetée** et consignée dans le rapport d'erreurs (jamais de
  devinette) ; les lignes valides continuent.
- `sample_rate` déclaré dans la requête ; si l'intervalle médian des timestamps valides s'écarte de
  `1/sample_rate` de plus de 20 % → avertissement dans `stats.warnings`.
- Limites : taille max `IMPORT_MAX_FILE_BYTES` (setting, défaut 50 Mo), extension `.csv` exigée.

## Endpoints

Toutes les routes exigent le JWT (`permissions.IsAuthenticated`) sauf mention. Convention d'erreur
existante : séance/ressource inconnue OU non lisible → **404** (jamais de 403 qui révèle
l'existence) ; scope insuffisant sur ressource connue → **403** avec code stable `forbidden`.

### Imports
| Méthode | Route | Permissions | Réponse |
|---|---|---|---|
| GET | `/api/v1/imports/format/` | auth | Spec du format v1 : description, contraintes, exemple CSV minimal (body JSON) |
| POST | `/api/v1/imports/` | `sessions:write` sur l'athlète cible (propriétaire ou grant — `core.access`) | **202** `{id, status:"pending"}` |
| GET | `/api/v1/imports/{id}/` | créateur OU `sessions:read` sur l'athlète du job | `{id, status, session_id?, stats, error_report_url?, message, created_at, started_at, finished_at}` |
| GET | `/api/v1/imports/{id}/errors/` | idem | téléchargement CSV du rapport d'erreurs (404 si absent) |

`POST /imports/` — multipart/form-data :
- `file` (requis, `.csv`) ;
- `athlete_id` (uuid requis) ; `device_id` (uuid optionnel) ; `setup_id` (uuid optionnel) ;
- `sample_rate` (float > 0 requis) ; `data_type` (enum protocole : `emg_raw`, `emg_rectified`,
  `emg_envelope`, `imu_accel`, `imu_gyro`) ; `units` (string, défaut `"raw"` — même unité pour tous
  les canaux du fichier, un seul `data_type` par job) ;
- `channel_mapping` (JSON string requis : `[{"column": "<nom colonne>", "channel_id": <int>}]`,
  doit couvrir TOUTES les colonnes de données de l'en-tête — vérifié après lecture de l'en-tête) ;
- `timestamp_base` (ISO-8601 optionnel) ; `notes` (string optionnel).

Règles :
- Athlète inconnu/inaccessible → 404. `device_id` fourni : doit appartenir à l'utilisateur et être
  accessible (mêmes règles que la création de séance). **Aucun device fourni** : un capteur
  « Import CSV » est créé (DeviceModel singleton — fabriquant `Import`, modèle `CSV import` — créé
  à la volée si absent ; owner = utilisateur, serial généré `imp-<uuid8>`).
- `setup_id` fourni : doit appartenir à l'athlète (sinon 404) ; les `channel_id` du mapping doivent
  exister dans le setup (sinon 400 `unknown_channel`). Sans setup : device requis pour créer les
  canaux (auto-créé ci-dessus si absent).
- En-tête du fichier lu AVANT l'acceptation (première ligne seulement) : colonnes inconnues ou
  mapping incomplet → 400 `mapping_mismatch` avec la liste des colonnes attendues.

### Rapports
| Méthode | Route | Permissions | Réponse |
|---|---|---|---|
| POST | `/api/v1/sessions/{id}/reports/` | `reports:read` sur l'athlète de la séance | **201** `{id, status:"pending"}` ; 400 `no_analysis` si aucun run `succeeded` |
| GET | `/api/v1/reports/?athlete_id={uuid}` | `reports:read` sur cet athlète | liste paginée (conventions existantes) — date, séance, format, état |
| GET | `/api/v1/reports/{id}/` | `reports:read` sur l'athlète de la séance | `{id, session_id, format, status, download_url?, error?, created_at, started_at, finished_at}` |
| GET | `/api/v1/reports/{id}/download/` | idem | `FileResponse` (404 si non terminé) ; `Content-Disposition: attachment` avec nom lisible ASCII : `rapport-<slug athlete>-<YYYYMMDD-HHMM>-<format>.<ext>` |

### Exports (sous la séance, permission `analytics:read`)
| Méthode | Route | Contenu |
|---|---|---|
| GET | `/api/v1/sessions/{id}/exports/metrics.csv/` | CSV des indicateurs du dernier run réussi (épinglé s'il y en a un) : lignes de méta `#` en tête (`# algorithm_version=…`, `# params=<json compact>`, `# run_id=…`, `# generated_at=…`) puis colonnes `metric,scope,channel_id,window_start,window_end,value` |
| GET | `/api/v1/sessions/{id}/exports/signals.csv/?channel=&start=&end=` | Séries **décimées min/max** (réutilise le service de `GET /sessions/{id}/signals/`, jamais le brut) avec les mêmes lignes de méta ; colonnes `t_s,min,max` par canal demandé (défaut : tous les canaux, préfixe `ch_<n>_`) |

## Pipeline d'import (task Celery `imports.process_import`)

1. `status=processing`, `started_at`. Séance créée via le service existant
   `apps.sessions.services.create_session` (`session_type=training`, `source=import`,
   `protocol_version` courant, setup ou canaux manuels d'après le mapping — un
   `SessionChannel` par colonne de données, `data_type`/`units` du job, device primaire), puis
   transition vers `recording` (l'ingestion l'exige).
2. Lecture **en streaming** du fichier depuis le storage (jamais tout en mémoire) ; regroupement
   des échantillons valides en blocs du protocole v1.0 (`sequence_number` croissant par flux,
   `acquisition_timestamp` = timestamp de la première ligne du bloc, `client_sent_at` idem,
   `metadata.source="import"`) et ingestion par lots via `apps.measurements.services.ingest_block`
   (lot ≤ `INGEST_MAX_BLOCKS_PER_REQUEST`, bloc ≤ `INGEST_MAX_SAMPLES_PER_BLOCK` échantillons).
3. Lignes rejetées → rapport d'erreurs CSV (`line,column,value,reason`) écrit dans le storage ;
   compteurs dans `stats`.
4. Aucun échantillon valide → `FAILED` (« aucune donnée valide »), séance annulée (transition vers
   `cancelled` si possible).
5. Sinon transition `completed` — le hook existant `on_session_completed` enchaîne finalisation +
   analyse automatique (Celery, EAGER en test) ; `session` rattaché au job, `status=completed`.
6. Toute exception → `FAILED` + `message` lisible ; la séance est marquée `failed` si elle existe.

## Rapports : contenu de génération

- **Base** : dernier run `succeeded` de la séance (ou épinglé) ; session + run + indicateurs
  (`AnalyticsResult`) ; version d'algorithme et paramètres TOUJOURS présents (traçabilité,
  décision n°6).
- **JSON** : objet structuré `{session: {...}, run: {algorithm_version, params, ...},
  indicators: [...], generated_at}`.
- **CSV** : lignes de méta `#` + colonnes `metric,scope,channel_id,window_start,window_end,value`.
- **PDF** (librairie `fpdf2`, à ajouter via `uv add fpdf2`) : page titre (nom du sportif, date,
  durée, source), bloc séance (setup déclaré ou « placement non déclaré », canaux), tableau des
  indicateurs clés, pied de page scientifique obligatoire : la fatigue est un **indicateur
  indirect**, aucune interprétation médicale.

## Tâches
- [ ] App `apps/imports` : modèles + migration + admin basique.
- [ ] Service CSV (parser en streaming, rapport d'erreurs) + service de création du job.
- [ ] Task `process_import` + task `generate_session_report` (+ wiring Celery, queue par défaut).
- [ ] Vues/sérialiseurs/URLs imports (format, create, detail, errors download).
- [ ] Vues/sérialiseurs/URLs rapports (create, list, detail, download) + exports CSV séance.
- [ ] `GET /imports/format/` avec exemple ; setting `IMPORT_MAX_FILE_BYTES`.
- [ ] Tests : import valide (bout en bout, EAGER), invalide (mapping incohérent, lignes corrompues →
      rapport d'erreurs), gros fichier (streaming), 403/404 permissions, génération + téléchargement
      des 3 formats de rapport, accès refusé sans scope `reports:read`, exports avec méta en tête.
- [ ] `make schema` régénéré et committé ; `make check` vert.

## Critères d'acceptation
- Un CSV d'exemple importé via l'API apparaît comme séance `completed` analysée (run `succeeded`).
- Un rapport JSON/CSV/PDF se télécharge avec un nom de fichier lisible et le bon scope exigé.
- Les exports CSV portent la version d'algorithme et les paramètres dans l'en-tête.
- `make check` passe (lint, format, check Django, schéma, tests).
