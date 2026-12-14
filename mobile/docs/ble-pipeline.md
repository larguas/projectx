# Pipeline d'acquisition BLE

Le mobile se connecte **directement** au capteur Bluetooth (MyoWare 2.0
Wireless Shield), sans relais PC — c'est la différence structurante avec le
frontend web. Le pipeline reproduit celui du module PC (`desktop/sensor-relay/`,
`pipeline.rs`, `ble.rs`, `uploader.rs`, `outbox.rs`) adapté à React Native.

## Chaîne complète

```
Capteur MyoWare (notify, ~331 Hz, float ASCII)
  → BleSensorService        (src/ble/BleSensorService.ts)
  → parseSample             (src/ble/sampleParser.ts, logique pure)
  → BlockBuilder            (src/ingestion/blockBuilder.ts)
  → outbox SQLite           (src/ingestion/outbox.ts, write-before-send)
  → IngestionUploader       (src/ingestion/uploader.ts)
  → POST /api/v1/sessions/{id}/data/  (protocole v1.0, gzip)
```

L'orchestrateur (`src/ingestion/orchestrator.ts`) relie ces maillons pour une
séance en cours d'enregistrement ; `useAcquisition.ts` expose l'état à l'UI.

## Profils capteurs (`src/ble/profiles.ts`)

Architecture « profile-driven » reprise du module PC : un nouveau capteur =
un nouveau profil, rien d'autre.

Profil actuel : **MyoWare 2.0** (SparkFun DEV-23387)

- Découverte par **préfixe de nom BLE** (`MyoWare`), jamais par MAC (les
  identifiants CoreBluetooth sont par-hôte).
- Service GATT `ec3af789-…`, caractéristique notify `f3a56edf-…` ; repli :
  première caractéristique NOTIFY/INDICATE d'un service non standard.
- Flux `emg_raw`, canal `ch_01`, unités `mV`, **~331 Hz mesurés** (fenêtre
  10–45 s) — valeur nominale par défaut, jamais inventée.

## Parseur (`sampleParser.ts`)

Miroir exact de `parse_notification()` du relais : une notification BLE = un
échantillon, payload = float ASCII (ex. `12.34`). Pas de framing, pas de
compteur, pas de CRC.

- décodage UTF-8 lossy, trim des contrôles/espaces aux extrémités ;
- rejet : vide (`empty`), > 64 caractères (`too_long`), non-fini (`not_finite`) ;
- compteurs qualité (`QualityCounters`) : frames, samples, rejets par cause.

## Builder de blocs (`blockBuilder.ts`)

- Un bloc est émis quand le buffer atteint
  `ceil(sampleRate × blockDurationMs / 1000)` échantillons
  (331 Hz × 200 ms → **67 échantillons**, `DEFAULT_BLOCK_DURATION_MS = 200`).
- Un seul `data_type` par bloc (PROTOCOL.md §2) ; la numérotation de
  séquence par (device, data_type) est déléguée à `SequenceCounter`.
- Bloc partiel flushé à la pause/arrêt (§5.3) ; `discard()` sur annulation.
- Horodatage : le capteur n'expose ni compteur ni horloge → échantillons
  horodatés **à la réception** (horloge client) ; `acquisition_timestamp` =
  premier échantillon du bloc.

## Compteur de séquence (`sequenceCounter.ts`)

`sequence_number` strictement croissant par (device, data_type), généré
côté client (le capteur n'en expose pas). Persistance/reprise via l'outbox
(`resume()` après la dernière séquence acquittée).

## Outbox SQLite (`outbox.ts`)

Write-before-send, miroir du `outbox.rs` PC :

- **aucun bloc perdu** si l'app est tuée pendant une séance (transactionnel) ;
- **idempotence** : contrainte UNIQUE (session, device, data_type, séquence)
  + `INSERT OR IGNORE` ;
- payloads stockés **déjà gzippés** (format `Content-Encoding: gzip`) ;
- purgée dès accusé de réception (`markAcked` / `purgeSettledBlocks`).

Aucune donnée brute ne vit côté client au-delà de cette file non acquittée.

## Uploader (`uploader.ts`)

Boucle d'envoi vers `POST /api/v1/sessions/{id}/data/` :

- intervalle 1 s (défaut), jusqu'à `maxBlocksPerRequest` blocs (limite serveur
  lue via `GET /api/v1/protocol/`, défaut 20) ;
- recomposition : décompresse, rafraîchit `client_sent_at` (instant d'envoi
  réel), regroupe en tableau JSON, recompresse (`fflate`, gzip) ;
- en-têtes : `X-Protocol-Version`, `X-Client-Type: mobile`, `X-Client-Version` ;
- réponses : 200 (accusé → purge), 401 (refresh unique + relance),
  409 (conflit de contenu = rejet définitif ; séance pas encore `recording`
  = retry), 426 (protocole obsolète = arrêt), réseau/5xx (retry).

## Provisionnement (miroir du relais desktop)

- Le modèle de device côté backend utilise le code **`myoware_2_0`** ;
- un Device **temporaire** est créé pour le MyoWare (jamais de numéro de
  série inventé) ;
- les séances acquises depuis le mobile portent `source: 'mobile'`.

## Notes

- `updateSampleRate()` de l'orchestrateur est un placeholder : le
  BlockBuilder fige la taille de bloc depuis la fréquence **nominale**.
- Le BLE ne se teste pas en simulateur : appareil réel requis. La logique
  pure (parseur, builder, séquence) est couverte par jest sans device.