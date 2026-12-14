# BOM v0 — capteur sEMG + IMU « MyoX »

- **Date** : 2026-12-14
- **Statut** : v0 — références figées par les décisions D12–D19 d'`ARCHITECTURE.md` ; prix et disponibilités = ordres de grandeur **à confirmer** à la commande (phase 2)
- **Périmètre** : carte électronique rev A (validation) + consommables ; hors boîtier (phase 6)

## 1. Composants principaux

| Rép. | Composant | Référence | Package | Qté | Prix unit. (approx.) | Rôle |
|---|---|---|---|---|---|---|
| U1 | AFE biopotentiel 3 ch, ADC 24 bits | **TI ADS1299IPNP** | TQFP-64 (10 × 10 mm) | 1 | ~20 € (R3) | 2 canaux EMG @ 2 kSPS + 1 canal libre |
| U2 | Module BLE nRF52840 | **Raytac MDBT50Q-1MV2** | castellated 15,5 × 10,5 × 2,2 mm | 1 | ~6–9 € (à confirmer) | SoC + radio pré-certifiée, antenne intégrée (D12) |
| U3 | IMU 6 axes | **ST LSM6DSO** (LSM6DSOTR) | LGA-14 (2,5 × 3 × 0,79 mm) | 1 | ~3–4 € (à confirmer) | Accéléromètre + gyroscope, driver Zephyr `st,lsm6dso` (D13) |
| U4 | NAND SPI 4 Gb (512 Mo) | **GigaDevice GD5F4GQ6UE4G** | WSON-8 (8 × 6 mm) | 1 | ~2–3 € (à confirmer) | Logging local ~8,7 h (D4/D18) |
| U5 | Boost 5 V (AVDD) | **TI TPS61200DRCR** | VSON-10 (3 × 3 mm) | 1 | ~1–1,5 € | LiPo → 5,0 V pour AVDD ADS1299 (D15) |
| U6 | LDO 3,0 V rail numérique | **TI TPS7A023000** | SOT23-5 (DBV) | 1 | ~1 € | Rail 3,0 V : module, DVDD, IMU, jauge (D15) |
| U7 | Chargeur Li-Ion 250 mA | **TI BQ25101YFPR** | DSBGA-6 (1,6 × 0,9 mm) | 1 | ~1 € | Charge au dock pogo, standalone ISET = 200 mA (D16) |
| U8 | Jauge batterie ModelGauge | **Maxim MAX17048G+** | TDFN-8 (2 × 2 mm) | 1 | ~1,8 $ (liste 1ku) | SOC par tension seule, I²C 0x36 (D17) |
| BT1 | Cellule LiPo | format **402030** (4 × 20 × 30 mm), 200–250 mAh | — | 1 | ~2–4 € | Autonomie 8–25 h selon conso mesurée (D19, §5.1) |
| J1, J2 | Connecteurs snap électrodes | snap 10 mm + électrodes gel Ag/AgCl jetables | — | 2 | consommable | Pose sans étalonnage, modèle PicoX (D8) |
| P1 | Contacts pogo | ressorts dorés (pas + course à définir phase 3) | — | 4 | ~0,5 €/unité | VBUS, D+, D−, GND — flash/debug/charge (D7) |
| U9 | NTC batterie | 103AT (10 kΩ) intégré au pack ou collé sur cellule | 0805 | 1 | ~0,1 € | Surveillance température JEITA via BQ25101 (D16) |
| D1 | Protection TVS VBUS | TVS bidirectionnel 5 V (réf. à choisir phase 3) | SOD-882 / DFN1006 | 1 | ~0,1 € | Entrée dock non régulée (BQ25101 tolère 6,5 V OVP / 30 V abs) |

### Alternatives documentées

| Rép. | CHOIX | Alternative | Condition de bascule |
|---|---|---|---|
| U1 | ADS1299 | INA333 + filtres + ADC 16–24 bits (plan B discret, R3) | Coût/dispo ADS1299 bloquant |
| U2 | MDBT50Q-1MV2 | Ebyte E73-2M40S | Prix/dispo Raytac dégradés |
| U3 | LSM6DSO | BMI270 ou ICM-42688-P (drivers Zephyr aussi mainline) | Conso ou dispo LSM6DSO dégradées |
| U4 | GD5F4GQ6UE | MX35LF4GE24I / autre NAND 4 Gb 3,3 V (support Zephyr `spinand` à vérifier) | Support Zephyr du GD5F4GQ6UE non avéré → **à valider phase 2/4** (R5) |
| U7 | BQ25101 | BQ25170 (800 mA) | Besoin de charge rapide au dock |

## 2. Arborescence alimentation (D15)

```
LiPo 3,0–4,2 V ──┬── BQ25101 (charge dock 5 V via pogo, ISET 200 mA, NTC)
                 │      └─ OUT ── rail SYS (parallèle batterie, limite assumée D16)
                 ├── TPS61200 boost → 5,0 V ── AVDD ADS1299 (+ Rails-out optionnels)
                 └── TPS7A02 LDO  → 3,0 V ── rail numérique :
                        MDBT50Q (VDD), ADS1299 DVDD, LSM6DSO, MAX17048, pull-ups I²C/SPI
```

- Repli jauge : diviseur résistif sur SAADC nRF52840 (estimation tension seule).
- Budget consommation cible : ~8–25 mA tout compris (§5.3) — **la mesure sur maquette
  dev (phase 2) est le gate** ; modes low-power du firmware à valider contre ce budget.

## 3. Hors BOM carte (rappel phases)

| Poste | Phase | Note |
|---|---|---|
| Maquette dev : nRF52840-DK + eval ADS1299 + breakout IMU LSM6DSO + LiPo | 2 | **Gate** signal/conso/débit avant PCB ; références eval « à choisir » au moment de la commande |
| Boîtier imprimé 3D + sleeve + électrodes gel | 6 | Mockup gabarit 41 × 23 × 14 mm déjà produit (phase 1) |
| Dock de charge pogo (USB) | 3–6 | Simple PCA + connecteur magnetic/cradle ; sync matérielle optionnelle (§9) |

## 4. Coût indicatif carte rev A (10 pcs)

Somme des prix unitaires ≈ **40–45 €/unité** en petite série (ADS1299 ≈ la moitié),
hors assemblage, panneau 4 couches, passifs et connecteurs. À affiner avec devis
JLCPCB réels en phase 3. Positionnement produit : sport/bien-être, pas médical (R6).
