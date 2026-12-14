# Wire spec capteur ↔ client — brouillon v0.1

- **Date** : 2026-12-14
- **Statut** : 🚧 **BROUILLON phase 0** — à valider en phase 2 (maquette dev + relay).
  Après validation, ce document est promu dans `shared/protocol/` (avec un schéma
  machine-readable) car partagé par le firmware, le relay et le mobile.
- **Périmètre** : format des trames binaires capteur → client et services GATT BLE.
  En aval, le client emballe ces trames en **blocs** au format
  [`PROTOCOL.md`](../../shared/protocol/PROTOCOL.md) v1.0 (inchangé).
- **Contexte** : dérivée du protocole série/USB hypothétique P11
  (`documentation/acquisition-protocol/SENSOR_RELAY_BLE_NOTES.md` : synchro `A5 5A`,
  CRC16-CCITT, entiers little-endian) — enrichie d'un type de trame, d'un compteur de
  séquence et d'un timestamp capteur pour fermer Q6/Q7 du spike
  (`SENSOR_FINDINGS.md`).

## 1. Transport

### 1.1 BLE (cible produit)

Chaque **notification GATT = une trame** complète (pas de fragmentation applicative).

| Élément | Valeur |
|---|---|
| PHY | 2M préférée (négociée), 1M en repli |
| MTU | ≥ 185 octets (trames ≤ 175 B — compatible iOS par défaut) |
| Intervalle de connexion | 7,5–15 ms (préférence périphérique), latence 0 |
| Timeout supervision | 4–6 s (reconnexion automatique gérée par le client) |
| Multi-capteurs | Un capteur = un périphérique BLE ; le central (relay/mobile) se connecte à N capteurs (2–8) |

**Services GATT :**

| Service | Caractéristique | Propriétés | Rôle |
|---|---|---|---|
| Custom `37129cba-cf19-43c7-b9d3-5e9447bec753` | `EMG_NOTIFY` `8a4758ac-1402-4c06-89b7-7c6b3796ec29` | notify | trames `EMG_RAW` |
| " | `IMU_NOTIFY` `0e25e2e1-8626-440c-b6ea-a55d4f8e4dec` | notify | trames `IMU_ACC` / `IMU_GYRO` |
| " | `LOG_NOTIFY` `58f0d856-75f3-4ba8-bd93-080a7a46ccc1` | notify | chunks de download (`LOG_CHUNK`) |
| " | `CTRL` `0bcda5bb-bb42-41de-9ab2-f5bfab65aeac` | write + indicate | commandes (§5) + accusés |
| Standard **DIS** (0x180A) | n° de série (0x29), modèle (0x2A24), révision firmware (0x2A26), fabricant (0x2A29) | read | identification réelle (corrige la lacune MyoWare) |
| Standard **BAS** (0x180F) | niveau batterie (0x2A19) | read + notify | batterie réelle (corrige la lacune MyoWare) |

Nom GAP annoncé : `MYOX-<6 hex>` (préfixe = décision D14 d'`ARCHITECTURE.md` ; suffixe
dérivé de la série ou de l'adresse MAC). UUIDs custom figés le 2026-12-14 (v4 aléatoires,
table ci-dessus) — à recopier à l'identique dans le firmware et le relay.

### 1.2 Repli dev (phase 2) — Nordic UART Service (NUS)

Pour valider la chaîne sur carte de dev sans finaliser le GATT : les **mêmes trames**
sont émis sur la caractéristique TX du NUS (`6E400001-B5A3-F393-E0A9-E50E24DCCA9E`).
L'adaptateur relay porte un champ profil `transport: gatt | nus`.

## 2. Trame

Tous les entiers en **little-endian**. CRC en fin de trame.

| Offset | Taille | Champ | Description |
|---|---|---|---|
| 0 | 2 | `sync` | `0xA5 0x5A` (synchro, comme P11) |
| 2 | 1 | `type` | type de trame (§3) |
| 3 | 4 | `seq` | compteur **par type**, u32, incrémenté à chaque trame de ce type (débordement géré) |
| 7 | 4 | `ts` | horloge capteur en **µs**, u32 — voir §4.3 (rebouclage ≈ 71,6 min) |
| 11 | 2 | `len` | longueur du payload, u16 |
| 13 | `len` | `payload` | données brutes (§3) |
| 13+`len` | 2 | `crc` | CRC16/CCITT-FALSE (poly 0x1021, init 0xFFFF, sans réflexion) calculé **sur `type` → fin de `payload`** |

Overhead : **15 o/trame**. Exemple — trame EMG avec 2 échantillons par canal (batch
défaut 20 ms → 80 échantillons, voir §3.1) : `len = 160`, trame totale = 175 o.

Règles :

- `seq` et `ts` sont ceux de la **première** échantillon du payload ; les suivants sont
  déduits de `ts + k/rate` (rate connu par le profil) — pas de timestamp par échantillon
  sur le fil (comme prévu par PROTOCOL.md : reconstruction côté client).
- Un trou de `seq` = perte détectable → le client déclare `dropped_samples` dans le bloc
  (Q7 fermé).
- Trame rejetée si CRC invalide ou `sync` absent : le client compte les erreurs
  (`invalid_frames`, comme l'adaptateur série P11).

## 3. Types de trames et payloads

| `type` | Nom | Payload |
|---|---|---|
| `0x01` | `EMG_RAW` | §3.1 |
| `0x02` | `IMU_ACC` | §3.2 |
| `0x03` | `IMU_GYRO` | §3.2 |
| `0x10` | `LOG_CHUNK` | chunk binaire du download (format §6) |
| `0x20` | `STATUS` | réponse `GET_STATUS` (§5) |
| `0xF0` | `EVENT` | alertes capteur (électrode décollée, batterie critique, erreur logging…) — codes à définir phase 4 |
| autres | réservés | extensible sans casser (les clients ignorent les types inconnus **mais les comptent**) |

### 3.1 `EMG_RAW` (0x01)

- `int16` LE, **entrelacés canal par canal, dans l'ordre temporel** :
  `[ch0_s0, ch1_s0, ch0_s1, ch1_s1, …]`.
- Valeurs = codes ADC convertis en **µV** via l'échelle du profil (gain PGA connu —
  décision O6 phase 2) ; le bloc PROTOCOL portera `calibration: { gain, offset_uV }`.
- **Batching par défaut : 20 ms** → 40 échantillons/canal × 2 canaux × 2 o = 160 o de
  payload (50 notifications/s). Batch configurable via `SET_RATES`.

### 3.2 `IMU_ACC` / `IMU_GYRO` (0x02 / 0x03)

- `int16` LE par échantillon : `[ax, ay, az]` pour `IMU_ACC`, `[gx, gy, gz]` pour
  `IMU_GYRO` ; échantillons concaténés dans l'ordre temporel.
- Échelles dans le profil : accéléro en **mg/LSB** (plages ±2/4/8/16 g), gyro en
  **dps/LSB** ( ±250–2000 dps ) — unités des blocs PROTOCOL : décision ouverte O2
  (proposition `g` + `dps`).
- **Batching par défaut : 10 ms** → 5 échantillons @ 500 Hz × 3 axes × 2 o = 30 o par
  trame (100 notifications/s par flux ; les deux flux peuvent être combinés dans une
  notification si le MTU le permet — optimisation phase 2, non requise).

## 4. Horodatage, séquence, pertes

### 4.1 Séquence

`seq` u32 par type de trame, monotone, démarré à 0 à la mise sous tension (ou à la
première acquisition — à figer phase 4). Le client dérive `sequence_number` des blocs
PROTOCOL par `(device, data_type)` depuis ce compteur.

### 4.2 Perte et doublons

Trous de `seq` → pertes entre capteur et client → `dropped_samples` déclaré. Doublons
(`seq` déjà vu) → ignorés et comptés. Reconnexion : reprise du flux sans doublon grâce
au `seq` (teste Q11).

### 4.3 Horloge capteur

`ts` = µs depuis la mise sous tension **ou** depuis le dernier `SET_TIME` (l'horloge
capteur est recalée par le central — §5, commande 0x05). Rebouclage u32 ≈ **71,6 min** :
le client détecte la reprise (diminution de `ts`) et rebase ; pour les séances longues,
`SET_TIME` périodique (toutes les 30 min par exemple) bornent la dérive **et** évitent
les ambigüités. Dérive réelle à mesurer (Q8, phase 5).

## 5. Commandes (`CTRL`, write → indicate)

| Code | Commande | Payload (write) | Réponse (indicate) |
|---|---|---|---|
| `0x01` | `START_ACQ` | masque u8 (bit0 = EMG ch1, bit1 = EMG ch2, bit2 = IMU) | ack + état |
| `0x02` | `STOP_ACQ` | — | ack + compteurs finaux |
| `0x03` | `SET_RATES` | `emg_hz` u16, `imu_hz` u16, `emg_batch_ms` u16, `imu_batch_ms` u16 | ack |
| `0x04` | `SET_RANGE` | plage acc u8, plage gyro u8 | ack |
| `0x05` | `SET_TIME` | `utc_seconds` u32 (epoch), `utc_us` u16 (< 1 s) | écho + `ts` capteur courant → le central estime le décalage aller-retour et l'offset d'horloge |
| `0x06` | `START_LOG` | — | ack + espace libre |
| `0x07` | `STOP_LOG` | — | ack + taille écrite + compteurs |
| `0x08` | `START_DOWNLOAD` | offset u32, longueur u32 | flux `LOG_CHUNK` sur `LOG_NOTIFY` jusqu'à `STOP_DOWNLOAD` (code `0x09`) |
| `0x09` | `STOP_DOWNLOAD` | — | ack |
| `0x0A` | `GET_STATUS` | — | `STATUS` (§3) : batterie %, compteurs seq, espace log, état acquisition, drapeaux erreur |
| autres | réservés | — | — |

Accusés : même format de trame avec `type` = code de la commande et payload = statut
(`0x00` OK, sinon code erreur) — un seul mécanisme de parsing côté client.

## 6. Download des logs

`LOG_CHUNK` transporte les enregistrements au format du logging interne (décision O5
phase 4 : littlefs ou journal). En-tête de chunk proposé : `magic u16`, `flags u8`,
`seq_log u32`, `len u32`, payload = données brutes horodatées (même encodage que le
streaming), CRC trame en fin comme §2. Le client réassemble et rejoue dans le même
pipeline blocs que le streaming (import hors ligne).

## 7. Mapping vers les blocs PROTOCOL v1.0

| Élément wire | Champ bloc PROTOCOL |
|---|---|
| trames `EMG_RAW` | `data_type: emg_raw`, `sample_rate: 2000`, `channels[].units: µV` |
| trames `IMU_ACC` / `IMU_GYRO` | `data_type: imu_accel` / `imu_gyro`, `sample_rate: 500` |
| `seq` par type | `sequence_number` (par `(device, data_type)`) |
| `ts` + offset horloge (feature 07) | `acquisition_timestamp` |
| trous de `seq` | `dropped_samples` |
| calibration/gain du profil | `calibration` |
| — | `sample_timestamps` absent (reconstruction client, prévu par PROTOCOL.md) |

Fenêtre de bloc conseillée : **100–200 ms** (cohérent avec PROTOCOL.md et la capacité
d'ingestion mesurée — `documentation/ingestion-capacity.md`).

## 8. Checklist de validation (phase 2)

- [ ] Parsing des trames dans le relay (tests unitaires + adaptateur replay) — les deux
      transports (`gatt`, `nus`)
- [ ] Débit soutenu : EMG 2 kHz (2 ch) + IMU 500 Hz simultanés, sans pertes, sur macOS
      (btleplug) puis Android/iOS
- [ ] Pertes en mouvement (Q9) : trous de `seq` mesurés sur capture 10 min
- [ ] Dérive d'horloge 10/30 min (Q8) : `ts` capteur vs hôte
- [ ] Rebouclage u32 µs géré côté client
- [ ] Reconnexion sans doublon (Q11) : coupure volontaire 10 s en plein flux
- [ ] BAS : niveau batterie cohérent avec la jauge ; DIS : série/modèle/firmware lus
- [ ] `SET_TIME` : offset d'horloge estimé et stabilisé sur 2 capteurs (préparation sync §9)
- [ ] Trames ≤ 175 o acceptées sur MTU 185 (iOS) et MTU Android
