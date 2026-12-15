# Architecture — capteur sEMG + IMU maison

- **Date** : 2026-12-14
- **Statut** : ✅ Phase 0 livrée — architecture validée par le porteur du projet ;
  les choix composants restants (références exactes) sont tranchés en phase 1.
- **Périmètre** : capteur portable sEMG (2 canaux) + IMU, Bluetooth Low Energy,
  enregistrement local, intégration à la stack existante (relay, backend, mobile,
  frontend). Hors périmètre : algorithmes d'analyse (backend/mobile), boîtier de
  production (rev B).
- **Modèle de référence** : Cometa **PicoX** (spécifications recopiées en annexe A).
- **Documents liés** : [`SENSOR-WIRE.md`](./SENSOR-WIRE.md) (wire spec capteur ↔ client),
  [`../shared/protocol/PROTOCOL.md`](../shared/protocol/PROTOCOL.md) (format des blocs,
  inchangé), `../documentation/acquisition-protocol/SENSOR_FINDINGS.md` (lacunes du
  capteur temporaire MyoWare que ce projet corrige).

## 1. Objectif et contexte

Remplacer le capteur temporaire **MyoWare 2.0** (shield ESP32-WROOM + module MyoWare,
annoncé `MyoWare*`, ~331 trames/s ASCII, sans série ni batterie exposées) par un capteur
maison qui :

1. tient les specs produit de `../specs/product.md` (sportif, quotidien, analyse EMG +
   IMU + IA) ;
2. s'intègre **sans modification du format de blocs** à la stack existante : relay Rust
   (`../desktop/sensor-relay/`), backend Django (feature 07), mobile, frontend web ;
3. corrige les lacunes constatées du MyoWare (DEVICE FINDINGS) : identification réelle
   (série/modèle/firmware via DIS), batterie réelle (BAS), compteur de séquence et
   timestamp capteur par trame, débit et pertes mesurés et documentés.

**Positionnement vs PicoX** : même gabarit et mêmes performances de mesure (2 kHz, 16 bits
effectifs ≥, bruit < 3 µV visé), mais **100 % BLE** (pas de radio propriétaire ni de WiFi)
et ouvert sur notre stack logicielle. Le WiFi (download rapide des logs) est écarté en v1
et reste une option rev B.

## 2. Décisions structurantes

Validées le 2026-12-14 :

| # | Décision | Choix | Justification |
|---|---|---|---|
| D1 | SoC / connectivité | **Module BLE Nordic nRF52840** (ex. Raytac MDBT50Q, Ebyte E73-2M40S — référence exacte en phase 1) | BLE 5 (PHY 2M), meilleure consommation de la catégorie, module à radio **pré-certifiée** (antenne intégrée → allège la certification CE/FCC), SDK mature (Zephyr / nRF Connect SDK), 256 kB RAM pour le buffering. ESP32-C6 écarté en v1 (WiFi non requis par la spec, consommation supérieure) ; nRF52833 écarté (128 kB RAM trop juste pour logging + streaming). |
| D2 | Chaîne analogique EMG | **TI ADS1299** — AFE biopotentiel 3 canaux, ADC 24 bits ΔΣ, PGA intégré, référence interne | Une seule puce fait amplification + conversion → surface réduite, signal propre plus vite, RLD disponible. Alternative « discrète » (INA333 + filtres + ADC externe) documentée en §10 comme plan B coût/réduction. |
| D3 | Canaux EMG | **2** (+ 1 canal libre : température ou aux) | Deux muscles simultanés ou 1 + réserve ; l'ADS1299 a 3 canaux de toute façon. Débit et logging recalculés en conséquence (§5.4). |
| D4 | Mémoire embarquée | **NAND SPI 512 Mo (4 Gb)** | Équivalent PicoX : ~8–9 h d'enregistrement local (§5.4). 256 Mo (~4 h) écarté, « aucune » écarté (spec : enregistrement local). |
| D5 | Dossier | `hardware/` à la racine | Cohérent avec `backend/`, `frontend/`, `mobile/`, `desktop/`. |

Décisions prises en phase 0 sans vote (rationale ci-dessous) :

| # | Décision | Choix | Justification |
|---|---|---|---|
| D6 | Transport | **BLE uniquement** en v1 | Spec produit ; pas de connecteur USB sur un produit étanche portable. Le pogo de dev (USB/SWD/charge) disparaît du produit final (charge inductive en rev B). |
| D7 | Charge (v1 prototype) | **Pogo pins** (VBUS, D+, D−, GND) + connecteur de debug | Flash + debug CDC + charge sans ouvrir le boîtier scellé ; l'inductif (comme Cometa) est la cible de la rev B étanche. |
| D8 | Électrodes | **2 connecteurs snap**, électrodes gel Ag/AgCl jetables, distance inter-électrodes fixe | Modèle PicoX : pose en secondes, sans étalonnage de distance ; consommable récurrent assumé. Sleeve adhésif pour le sport/quotidien. |
| D9 | Magnétomètre | **Non en v1** | Perturbé par le corps et l'électronique ; PicoX ne l'expose qu'en données brutes. Footprint réservé si besoin ultérieur. |
| D10 | Enveloppe EMG | Calculée **côté client** (relay/mobile), pas dans le firmware | Le firmware envoie du `emg_raw` ; le pipeline existant calcule rectification/enveloppe (`emg_rectified`, `emg_envelope` du schéma bloc). Plus simple, plus souple. |
| D11 | Wire spec | Trame binaire `A5 5A` + CRC16-CCITT, dérivée du protocole série hypothétique (P11) | Continuité avec `SENSOR_RELAY_BLE_NOTES.md` ; séquence + timestamp par trame. Détail : [`SENSOR-WIRE.md`](./SENSOR-WIRE.md). |

Décisions de phase 1 — références et circuits d'accompagnement (2026-12-14, choix
assumés par l'assistant ; détail prix/dispo dans [`BOM.md`](./BOM.md)) :

| # | Décision | Choix | Justification |
|---|---|---|---|
| D12 | Module nRF52840 (clôture O3) | **Raytac MDBT50Q-1MV2** — castellated 15,5 × 10,5 × 2,2 mm, 0,68 g, antenne intégrée | Module pré-certifié (FCC/CE/IC…), support Raytac/Zephyr éprouvé, cristal 32 MHz intégré. Alternative : Ebyte E73-2M40S (moins cher, shield plus épais). |
| D13 | IMU (clôture O4) | **LSM6DSO** (LGA-14 2,5 × 3 × 0,79 mm, ~0,9 mA en mode normal) | Driver Zephyr mainline (`st,lsm6dso`), 6 axes suffisent (D9), très bon rapport conso/prix/dispo. Alternatives : BMI270, ICM-42688-P (aussi supportés Zephyr). |
| D14 | Nom + préfixe BLE (clôture O1) | Modèle Device **MyoX**, préfixe **`MYOX`**, nom annoncé `MYOX-<6 hex>` | Court, unique, compatible contrainte 16 octets du GAP ; « emg-imu-v1 » réservé aux docs internes. |
| D15 | Arborescence alimentation | LiPo 3,0–4,2 V → **boost TPS61200** (5,0 V = AVDD ADS1299) + **LDO TPS7A02** 3,0 V (rail numérique : module, DVDD ADS1299, IMU, jauge) | TPS61200 : entrée 0,3–5,5 V, VSON-10 3 × 3 mm, Iq 55 µA — démarre même cellule à plat. Rail numérique unique à 3,0 V (nominal nRF52840, DVDD ADS1299 1,7–3,6 V, IMU 1,71–3,6 V). |
| D16 | Chargeur (remplace §4.5 « BQ25101 vs TP4054 ») | **BQ25101YFPR** — DSBGA-6 1,6 × 0,9 mm, 250 mA (ISET = 200 mA), standalone, OVP 6,5 V / abs 30 V, VINDPM, NTC JEITA, fuite batterie 75 nA | Plus compact que TP4054 (SOT23-5) et plus robuste en entrée (dock 5 V non régulé toléré). Limite assumée : pas de vrai power-path → charge au dock, appareil au repos. Alternative : BQ25170 (800 mA) si charge rapide nécessaire. |
| D17 | Jauge batterie | **MAX17048G+** — TDFN-8 2 × 2 mm, I²C 0x36, ModelGauge (tension seule, sans shunt), 3 µA hibernate / 23 µA actif | SOC fiable sans composant de mesure de courant ; repli documenté : diviseur résistif sur SAADC du nRF52840 (estimation tension brute). |
| D18 | Logging (clôture O5) | **littlefs** sur la NAND SPI (GD5F4GQ6UE) | Power-loss tolerant, natif Zephyr, plus simple qu'un journal append-only maison ; le journal CRC reste le plan B (R5). Écriture par chunks alignés sur les trames `LOG_CHUNK`. |
| D19 | Cellule LiPo | **format 402030** (4 × 20 × 30 mm, 200–250 mAh, ~4–5 g) | Contrainte largeur ≤ 20 mm (§5.2) ; capacité à l'arbitrage masse/autonomie (§5.1). Référence fournisseur/capacité exacte « à valider » phase 2 (échantillons). |

## 3. Spécifications cibles (vs PicoX)

| Critère | Cible (specs porteur) | PicoX (référence) | Faisabilité estimée |
|---|---|---|---|
| Technologie | sEMG + IMU | sEMG 1 ch + IMU 9 axes | ✅ 2 ch EMG + IMU 6 axes |
| Fréquence EMG | 2 000 Hz | 2 000 Hz | ✅ ADS1299 ≥ 2 kSPS avec marge |
| Résolution | 16 bits min | 16 bits | ✅ ADC 24 bits en interne (16 bits effectifs largement atteignables) |
| Bruit de base | — (visé < 3 µV) | < 3 µV | ⚠️ à mesurer en phase 2 (layout + électrodes) |
| CMRR / Zin | — (visé > 100 dB / > 100 MΩ) | > 100 dB / > 100 MΩ | ⚠️ à confirmer datasheet ADS1299 + layout soigné |
| Filtrage | — | HP 10 Hz / LP 500 Hz | ✅ chaîne passe-bande 10–500 Hz (§4.2) |
| IMU | — | 500 Hz (200 Hz si EMG simultané) | ✅ ≥ 500 Hz visé en SPI, même en EMG actif |
| Poids | 5–10 g | 9,5 g | ✅ ~9–10 g estimés (§5.1) — **5 g irréaliste** avec batterie + mémoire 8 h |
| Dimensions | < 41 × 23 × 14 mm | 41 × 23 × 14 mm | ✅ gabarit identique (§5.2) |
| Autonomie | 10–15 h | 10 h | ⚠️ ≥ 10 h visé si conso moyenne ≤ 15 mA (§5.3) ; 15 h = stretch |
| Connectivité | BLE | radiopropriétaire 2,4 GHz + WiFi | ✅ BLE 5 PHY 2M (§5.4) ; WiFi = option rev B |
| Capteurs synchronisés | 2–8 | jusqu'à 36 | ✅ sync par horloge distribuée (§9) |
| Mémoire | enregistrement local | 8 h | ✅ 512 Mo ≈ 8–9 h (§5.4) |
| Fixation | électrodes ou adhésif | électrodes snap à distance fixe | ✅ D8 |
| Transpiration / sport | — | option waterproof | ⚠️ v1 prototype non étanche ; rev B : IPX + charge inductive |

## 4. Architecture électronique

### 4.1 Schéma bloc

```text
┌──────────────────┐     ┌─────────────────────┐
│ Électrode snap 1 │──┬─▶│ Protection ESD/RFI  │──┐
└──────────────────┘  │  └─────────────────────┘  │   ┌────────────────────┐    SPI
┌──────────────────┐  │  ┌─────────────────────┐  ├──▶│      ADS1299       │◀──────▶┐
│ Électrode snap 2 │──┴─▶│ Protection ESD/RFI  │──┘   │  AFE biopotentiel  │        │
└──────────────────┘     └─────────────────────┘      │  3 ch × 24 bit, PGA│        │
                        (ch 3 libre : T° / aux)       └────────────────────┘        │
                                                                                    │
┌──────────────────┐     SPI     ┌────────────────────┐                             │
│ IMU 6 axes       │◀───────────▶│                    │                             ▼
│ (acc + gyro)     │             │                    │              ┌─────────────────────────┐
└──────────────────┘             │   Module BLE       │              │   NAND SPI 512 Mo       │
                                 │   nRF52840         │◀────────────▶│   (logging littlefs /   │
┌──────────────────┐   I²C       │   (Zephyr)         │   QSPI       │    journal binaire)     │
│ Jauge batterie   │◀───────────▶│                    │              └─────────────────────────┘
│ (MAX17048)       │             │  ┌──────────────┐  │
└──────────────────┘             │  │ GPIO sync IRQ│  │   ┌─────────────────────────────┐
                                 │  └──────────────┘  │   │ LiPo 3,7 V ~150 mAh         │
┌──────────────────┐   I²C/GPIO │  ┌──────────────┐  │   │ + charge (BQ25101/TP4054)   │
│ Charge (pogo USB)│◀───────────┤  │ USB (CDC/SWD)│  │   │ + protection                 │
│ VBUS/D+/D−/GND   │             │  └──────────────┘  │   └─────────────────────────────┘
└──────────────────┘             └─────────────────────────┘
                                             │
                                             ▼  BLE 5 (PHY 2M)
                                   téléphone / relay PC (central)
```

### 4.2 Chaîne EMG (2 canaux)

- **Électrodes** : 2 snaps par canal, configuration **bipolaire**, distance inter-
  électrodes fixe (~10–20 mm, à trancher avec la mécanique en phase 1). Électrodes gel
  Ag/AgCl jetables + sleeve adhésif (D8).
- **Protection d'entrée** : résistances série + capacité diffuse/common (filtre RFI) +
  TVS faible capacité par entrée (valeurs en phase 1/2 — contrainte : fuite < nA pour ne
  pas dégrader l'impédance d'entrée).
- **ADS1299** (D2) : PGA (gain cible 6–12, à trancher phase 2 selon amplitude au repos vs
  contraction), taux ≥ 2 kSPS, référence interne 4,5 V (datasheet TI
  SBAS499C §9.3.1.3.4), filtre numérique SINC ;
  passe-bande cible **10–500 Hz** (HP anti-dérive/artefacts de mouvement, LP anti-repliement).
- **Canal 3** : réservé (température peau ou aux) — non peuplé en v1, footprint maintenu.
- **RLD** : disponible sur l'ADS1299, non requis en bipolaire 2 électrodes (réserve).

### 4.3 IMU

- **6 axes** (accéléromètre + gyroscope), bus **SPI**, ODR ≥ 1 kHz (500 Hz cible couverts
  avec marge, même en acquisition EMG simultanée — contrairement au PicoX limité à 200 Hz).
- Candidats (tranché phase 1 sur prix/dispo/driver Zephyr) : **LSM6DSO** (ST),
  **BMI270** (Bosch), **ICM-42688-P** (TDK) — tous LGA ~2,5 × 3 mm, consommation < 1 mA.
- Plages configurables : acc ±2/4/8/16 g, gyro ±250–2000 dps (profil TOML/struct côté client).
- Magnétomètre : écarté en v1 (D9).

### 4.4 Mémoire et stockage

- **NAND SPI 512 Mo (4 Gb)** connectée en QSPI au nRF52840 (familles candidates : GD5F4GQ…,
  MX35LF4G… — dispo JLCPCB à confirmer phase 1).
- ECC : gérée par la puce ou par le driver selon le composant retenu (à valider phase 4).
- Stratégie de logging (décision phase 4) : **littlefs** si le driver Zephyr NAND est
  mûr, sinon **journal binaire append-only + CRC** (plus robuste pour un data-logger
  purgé par sessions — recommandé).
- Contenu : flux EMG + IMU horodatés, pursgés après upload confirmé (outbox relay) ou
  export manuel.

### 4.5 Alimentation

- **LiPo 3,7 V ~150 mAh** (format type 301735/401230 — affiné phase 1 mécanique, masse
  cible ≤ 3,5 g), protection intégrée (surcharge/décharge/TCO).
- **Charge** : v1 prototype via **pogo** (VBUS 5 V) + IC de charge **BQ25101** (I²C,
  compact) ou **TP4054** (linéaire, USB) — tranché phase 1. Rev B : **charge inductive**
  (boîtier scellé, modèle Cometa).
- **Jauge** : **MAX17048** (I²C, SOT23-6, < 2 µA) → service BLE Battery Service (BAS).
- **Pogo (dev/prototype)** : VBUS, D+, D−, GND — USB-CDC (flash + debug) et charge.
  SWD : pads dédiés pour le gravage en production.
- Antenne : antenne du module (chip/PCB), **keep-out** en bord de carte ; la proximité du
  corps désaccorde l'antenne → à tester phase 2/6 (antenna vers le haut du boîtier,
  éloignée du côté peau).

### 4.6 Carte

- **4 couches**, séparation planes analogique/numérique, guard ring autour des entrées AFE,
  star ground analogique, découplage soigné (AVDD/DVDD).
- Dimensions PCB cible : **~41 × 22 mm** (marge boîtier), composant le plus haut :
  cellule LiPo (~4 mm) → hauteur totale empilée ≤ 14 mm (§5.2, cotes vérifiées).
- Fabrication visée : **JLCPCB** (assemblage CMS ; ADS1299 en TQFP-64 10 × 10 mm —
  assemblage standard pour le fabricant).

## 5. Budgets (dimensions vérifiées déc. 2026 — masses/conso à valider phases 1–2)

### 5.1 Masse

| Sous-ensemble | Estimé |
|---|---|
| PCB 4 couches 41 × 22 mm | ~2,0 g |
| Module BLE nRF52840 | ~0,7 g |
| ADS1299 + IMU + NAND + passifs | ~0,6 g |
| LiPo 150–250 mAh (formats §5.2) | ~3,0–5,0 g |
| Boîtier (2 parties + clips/sleeve) | ~2,5 g |
| Électrodes (snap + gel jetables) | ~1,0 g |
| **Total** | **~9,8–11,8 g** selon la capacité |

Cible 5–10 g : **atteignable en haut de fourchette** (PicoX = 9,5 g). 5 g avec mémoire
8 h + batterie n'est pas réaliste — arbitrage assumé. **Tension capacité ↔ masse** :
pour ≥ 10 h en pire cas (~25 mA) il faut ≥ 200–250 mAh → total ~10,5–11,8 g, au-dessus
des 10 g. Options : cellule ≤ 200 mAh + optimisations conso (mode low-power AFE,
duty-cycling), ou accepter ~11 g. **Gate phase 2 : mesure réelle de la conso** pour
trancher la capacité définitive.

### 5.2 Dimensions

Gabarit cible **< 41 × 23 × 14 mm** (identique PicoX). **Cotes composants vérifiées
sur datasheets/fiches constructeur (déc. 2026)** :

| Composant | Référence | Dimensions (L × l × H) | Source |
|---|---|---|---|
| Module BLE | Raytac MDBT50Q-1MV2 (nRF52840) | 15,5 × 10,5 × 2,05–2,2 mm | fiche d'agrément Raytac |
| AFE | TI ADS1299 (TQFP-64) | corps 10 × 10 mm, emprise 12 × 12 mm, H ~1,4 mm | datasheet TI |
| NAND | GigaDevice GD5F4GQ6UE (WSON-8) | 8 × 6 mm, H ~0,75 mm | GigaDevice |
| IMU | LSM6DSO / BMI270 (LGA) | 2,5 × 3 × 0,83 mm | datasheets fabricants |
| Cellule LiPo | formats 302035 / 401730 / 402030 | 3–4 × 17–20 × 30–35 mm, 200–250 mAh, ~3,5–5 g | catalogues cellules |

**Emprise 2D** (PCB 41 × 22 mm ≈ 900 mm²) : module 163 mm² + ADS1299 144 mm² + NAND
48 mm² + IMU/chargeurs/passifs/connecteurs ~150 mm² → **~500–550 mm², soit ~60 % de
la surface** ✅ (antenne du module en bord de carte, zone keep-out respectée).

**Empilement hauteur** (axe critique : 14 mm) :

| Couche | Épaisseur |
|---|---|
| Boîtier bas + électrodes | ~1,5–2 mm |
| PCB + composants (module 2,2 mm = composant le plus haut) | ~3,2 mm |
| LiPo 4 mm (formats 4017xx/4020xx) | ~4 mm |
| Boîtier haut | ~1,5–2 mm |
| **Total** | **~10,2–11,2 mm** → marge 2,8–3,8 mm sous 14 mm ✅ |

Variante : si la cellule est logée dans le boîtier bas (côté peau, à côté des
électrodes) ou si les composants regardent du côté cellule, total ~9–9,5 mm.

**Contrainte largeur** : cellule ≤ 20 mm de large (20 + 2 parois ~1 mm = 22 ≤ 23 ✅).
Les cellules 23 mm de large (ex. 302326) sont écartées d'office.

**Réserve électrodes** : si les 14 mm doivent *inclure* les pastilles gel (~2–3 mm),
la marge fond à ~0–1,5 mm → trancher en phase 6 (mockup 3D) ; sinon boîtier à 1 mm
ou cellule 3 mm (format 302035, gagne 1 mm et ~1 g).

### 5.3 Puissance / autonomie

| Sous-ensemble | Courant moyen (à mesurer) |
|---|---|
| nRF52840 — BLE streaming, PHY 2M, intervalle connexion 7,5–15 ms | 5–10 mA |
| ADS1299 — 2 canaux actifs @ 2 kSPS | 2–14 mA **selon mode** (chiffre clé datasheet, à confirmer phase 1, mesure phase 2) |
| IMU — ODR 500 Hz–1 kHz | 0,3–1 mA |
| Jauge + quiescence charge | < 0,1 mA |
| **Total streaming** | **~8–25 mA** |

- Cellule 150–250 mAh (§5.2) → **~8–25 h** selon capacité et mode de l'AFE.
  **Objectif : ≥ 10 h** si consommation moyenne ≤ 20–24 mA. Leviers : mode low-power
  de l'AFE, intervalle de connexion adaptatif, PHY 2M, arrêt IMU en logging pur.
- **15 h = stretch** : cellule plus grosse (masse, §5.1) ou duty-cycling (acquisitions
  par fenêtres). **Gate phase 2 : mesure réelle de la consommation sur maquette dev.**

### 5.4 Débit et stockage

| Flux | Calcul | Débit |
|---|---|---|
| EMG | 2 000 Hz × 2 B × 2 ch | 8,0 kB/s |
| IMU | 500 Hz × 6 axes × 2 B | 6,0 kB/s |
| Overhead trames (~15 %) | — | ~2,4 kB/s |
| **Total streaming** | — | **~16,4 kB/s ≈ 130 kbit/s** |

- BLE 5 PHY 2M : débit applicatif > 400 kbit/s avec MTU/DLE → **marge confortable**
  (le MyoWare temporaire tournait à ~331 trames/s ASCII ≈ 3 kbit/s : on est 40× plus
  riche, BLE le supporte).
- **Logging** : ~59 Mo/h (2 ch EMG + IMU) → **512 Mo ≈ 8,7 h** (équivalent PicoX 8 h).
- **Download** des logs via BLE : ~1 h pour 512 Mo en PHY 2M — acceptable hors séance
  (le WiFi du PicoX sert exactement à ça ; option rev B si l'usage le justifie).
- Taille de bloc PROTOCOL conseillée : 100–200 ms (§7).

## 6. Firmware (vue d'ensemble — détail phase 4)

- **Stack** : Zephyr RTOS via **nRF Connect SDK** (target `nrf52840`, module retenu
  phase 1). Alternative écartée : SDK Nordic propre (plus lourd à maintenir).
- **Boucle temps dur** : ADC ADS1299 en DRDY (interruption) + IMU en ODR/SPI → buffers
  DMA → task BLE (notifications par trames agrégées, [`SENSOR-WIRE.md`](./SENSOR-WIRE.md))
  + task logging (NAND).
- **Serveur GATT** : service custom (notify EMG/IMU/LOG, write CTRL) + DIS + BAS.
  Repli dev phase 2 : **Nordic UART Service (NUS)** pour valider la chaîne sans
  finaliser le GATT — trames identiques.
- **Logging** : voir §4.4 (littlefs ou journal append-only, décision phase 4).
- **Sync** : commande SET_TIME + ping périodique (dérive), GPIO sync IRQ exposé (§9).
- **États** : idle / acquisition streaming / logging seul / streaming+logging / download.

## 7. Protocole capteur (wire spec)

Détail complet : [`SENSOR-WIRE.md`](./SENSOR-WIRE.md) (brouillon v0.1, validation phase 2).

Résumé :

- **Trame binaire** : `[A5 5A][type u8][seq u32][ts µs u32][len u16][payload][CRC16-CCITT]`
  — dérivée du protocole série hypothétique P11 (`SENSOR_RELAY_BLE_NOTES.md`), avec
  séquence **par type** et timestamp capteur → détection de pertes native (Q7) et
  horodatage capteur natif (Q6).
- **Transport BLE** : une trame par notification ; batching par défaut 20 ms (EMG) /
  10 ms (IMU) → ~150 notifications/s, trames ≤ 175 B (compatibles MTU 185 iOS).
- **Mapping vers PROTOCOL.md v1.0** (inchangé) :
  - trames EMG → blocs `emg_raw` (2 000 Hz, unités µV via calibration/gain) ;
  - trames IMU → blocs `imu_accel` / `imu_gyro` (500 Hz ; unités à confirmer avec le
    pipeline feature 08 — ouvert §12) ;
  - `sequence_number` du bloc dérivé du compteur capteur par `(device, data_type)` ;
  - `acquisition_timestamp` = horodatage capteur + correction d'offset (feature 07) ;
  - `dropped_samples` déclaré depuis les trous de séquence ;
  - `sample_timestamps` absent (reconstruction côté client, comme prévu par PROTOCOL.md).

## 8. Intégration à la stack existante

| Composant | Ce qui change | Effort estimé |
|---|---|---|
| `shared/protocol/` | Ajout `SENSOR-WIRE.md` (+ schéma machine-readable) après validation phase 2. PROTOCOL.md **inchangé** | faible |
| `desktop/sensor-relay/` (Rust) | Nouvel adaptateur dans `src/adapters.rs` (ex. `EmgImuBleAdapter`) : scan filtré par préfixe de nom, souscription aux caractéristiques EMG/IMU, parsing wire → `SampleFrame`. Profil dans `src/ble.rs` (struct type `MyowareProfile` → profil capteur maison : préfixe, UUIDs, échelles). `MyowareBleAdapter` conservé tant que la bascule n'est pas validée. DIS/BAS → série et batterie réelles (fin du badge « capteur temporaire »). L'adaptateur replay (P03) permet de tester le pipeline **avant** que le hardware existe | moyen |
| `backend/` | Vrai `DeviceModel` (remplace l'exception temporaire `MyoWare 2.0`, migrations 0006/0007) ; enregistrement avec série via DIS. Ingestion/protocole : inchangés | faible |
| `mobile/` | Acquisition BLE sur la même wire spec → blocs → API (déjà prévu par `specs/software.md`) | moyen |
| `frontend/` | Rien de structurel : qualité signal et batterie deviennent réelles | nul |
| `documentation/acquisition-protocol/` | Les mesures du capteur maison (phase 2/5) remplissent Q1–Q11 de `SENSOR_FINDINGS.md` | faible |

## 9. Synchronisation multi-capteurs (2–8)

- **Horloge distribuée** : le central (relay ou mobile) envoie `SET_TIME` (UTC µs) à chaque
  capteur ; ping périodique pour borner la dérive. Le backend (feature 07) calcule
  `clock_offset_ms` à partir des blocs — la synchronisation EMG↔IMU multi-appareils
  s'appuie sur `acquisition_timestamp` + cet offset (déjà prévu par PROTOCOL.md).
- **Assurance hardware** : GPIO **sync IRQ** exposé sur pogo — sync matérielle possible
  via un dock de charge (modèle « synch data logger » Cometa) si la sync logicielle
  montre ses limites en phase 6.
- Ordre de grandeur visé : alignement inter-capteurs ≤ 1 ms après correction (à mesurer
  phase 6 avec 2+ capteurs).

## 10. Risques et mitigations

| # | Risque | Impact | Mitigation |
|---|---|---|---|
| R1 | Autonomie < 10 h (conso AFE/SoC supérieure aux estimations) | spec non tenue | Gate phase 2 : mesure conso sur maquette ; modes low-power ; intervalle connexion adaptatif ; cellule plus grosse en dernier recours |
| R2 | Qualité signal µV (bruit, CMRR, artefacts de mouvement) | données inexploitables | Gate phase 2 **avant PCB** : maquette dev + comparaison MyoWare sur biceps ; layout 4 couches avec guard ring ; mesures d'impédance électrode-peau |
| R3 | ADS1299 : coût (~20 €), dispo, consommation réelle | coût/délai | Plan B discret (INA333 + filtres + ADC 16–24 bits) documenté ; double sourcing phase 1 |
| R4 | Antenne désaccordée par le corps | portée/pertes BLE | Antenne en bord haut de carte ; tests RSSI portés phase 2/6 ; U.FL + antenne externe en dépannage |
| R5 | Driver SPI NAND / littlefs sous Zephyr | logging non fiable | Journal append-only + CRC en repli (§4.4) ; validation phase 4 sur eval board |
| R6 | Certification RF (CE/FCC) | mise sur le marché | Module pré-certifié (D1) ; produit positionné sport/bien-être (pas médical → pas IEC 60601 en v1) |
| R7 | Transpiration / IP | durabilité | Prototype ventilé ; rev B : boîtier scellé + charge inductive (D7) |
| R8 | Masse/surface > cible | ergonomie | Mockup 3D phase 1 avant layout ; budget §5.1 revu à chaque choix composant |

## 11. Plan de développement

| Phase | Contenu | Livrable / gate |
|---|---|---|
| **0. Architecture** ✅ | Ce document + wire spec brouillon + structure `hardware/` | **Livré 2026-12-14** |
| **1. Faisabilité électronique** | Schéma bloc détaillé, références définitives (module, IMU, NAND, cellule, charge), BOM v0, budgets consolidés (§5), mockup 3D du gabarit, double-sourcing ADS1299 | BOM v0 + budgets validés + mockup |
| **2. Maquette dev (sans PCB custom)** | nRF52840-DK + breakout/eval ADS1299 + breakout IMU + LiPo : qualité signal biceps (vs MyoWare), chaîne 2 kHz, conso mesurée, débit BLE, wire spec testée bout en bout avec le relay (adaptateur replay d'abord, puis adaptateur réel) | **GATE : signal + conso + débit OK avant PCB** |
| **3. Schéma + PCB (KiCad 10)** | Conception 4 couches (`hardware/pcb/`), ERC/DRC via `kicad-cli`, Gerbers + BOM, assemblage JLCPCB — **rev A = carte de validation** (5–10 pcs) | Gerbers + cartes rev A |
| **4. Firmware v1** (parallèle 2–3) | Zephyr : FSM acquisition, serveur GATT, logging, jauge, sync — `hardware/firmware/` | Firmware flashé et testé sur rev A |
| **5. Intégration E2E** | Adaptateur relay définitif + DeviceModel backend + mobile ; capteur → relay → backend → frontend ; mesures réelles → Q1–Q11 `SENSOR_FINDINGS.md` | Séance complète avec le capteur maison |
| **6. Validation produit** | Autonomie ≥ 10 h, sync 2–8 capteurs, transpiration/mouvement, dérive 10/30 min, boîtier v1 (impression 3D), comparaison MyoWare/PicoX | Rapport de validation |
| **Rev B** (ultérieur) | Étanchéité IPX, charge inductive, électrodes intégrées, réduction coût, WiFi optionnel | — |

## 12. Décisions ouvertes

| # | Question | Statut | Décision / suite |
|---|---|---|---|
| O1 | Nom du modèle Device + préfixe BLE | ✅ clos 2026-12-14 | **MyoX / `MYOX-<6 hex>`** (D14) |
| O2 | Unités IMU dans les blocs | ✅ tranché (validation reportée) | Wire = raw int16 + échelle via profil appareil ; blocs en **`g` / `dps`** (cohérent PicoX). Le schéma bloc accepte toute chaîne d'unité ; à re-vérifier avec le pipeline feature 08 en phase 5 |
| O3 | Référence module nRF52840 | ✅ clos 2026-12-14 | **Raytac MDBT50Q-1MV2** (D12) |
| O4 | Référence IMU | ✅ clos 2026-12-14 | **LSM6DSO** (D13) |
| O5 | Stratégie logging | ✅ clos 2026-12-14 | **littlefs** sur NAND SPI (D18), journal append-only en plan B (R5) |
| O6 | Gain PGA + valeurs RFI | ⏳ ouvert — phase 2 | Valeurs initiales : PGA ×6, 2 000 SPS, HP ON, RLD actif. Affinement après mesures d'amplitude repos/contraction max sur maquette dev |

## Annexe A — Spécifications Cometa PicoX (référence produit)

Source : cometasystems.com/picox (consulté 2026-12-14) + fiche biometrics.fr.

| Caractéristique | PicoX |
|---|---|
| Fréquence d'échantillonnage EMG | 2 000 Hz |
| Résolution EMG | 16 bits |
| Bruit de base EMG | < 3 µV |
| CMRR EMG | > 100 dB |
| Impédance d'entrée EMG | > 100 MΩ |
| Filtre passe-haut EMG | 10 Hz |
| Filtre passe-bas EMG | 500 Hz |
| IMU | 9 axes, jusqu'à 500 Hz (200 Hz si EMG simultané), raw uniquement |
| Mémoire interne | 8 heures de données (option) |
| Dimensions | 41 × 23 × 14 mm |
| Poids | 9,5 g |
| Autonomie | 10 heures |
| Portée | 40 m en intérieur |
| Canaux synchronisés | jusqu'à 36 (système WaveX) |
| Radio | propriétaire 2,4 GHz (2400–2524 MHz) + WiFi pour download rapide |
| Charge | inductive |
| Électrodes | snap sur le boîtier, distance inter-électrodes fixe, jetables |

Points de design Cometa à réutiliser : délai fixe acquisition→sortie, récepteur à
diversité, charge inductive, data-logger synchronisé (« synch data logger »), boîtier
totalement fermé.
