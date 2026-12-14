# Phase 2 — maquette de développement (gate avant PCB)

- **Date** : 2026-12-14
- **Statut** : à exécuter dès commande du hardware ; **gate** de la phase 3 (PCB)
  d'après `ARCHITECTURE.md` §11
- **Périmètre** : chaîne EMG + IMU + BLE sur cartes dev, sans PCB custom

## 1. Hardware à commander

| Réf. | Composant | Rôle | Prix approx. (à confirmer commande) |
|---|---|---|---|
| DK1 | **nRF52840 DK** (PCA10056, Nordic) | SoC de dev : flash Zephyr, debug SWD/CDC, sniffage BLE | ~120–150 € |
| AFE1 | **Éval ADS1299** (TI ADS1299EVM) ou breakout ADS1299 chez distributeur — référence à confirmer au moment de la commande | Chaîne analogique EMG 2 ch | ~100 € (eval TI) |
| IMU1 | **Breakout/eval LSM6DSO** (ST ou distributeur) — alternative BMI270 si le breakout LSM6DSO n'est pas disponible | IMU de dev | ~15–30 € |
| BAT1 | Cellule LiPo **402030** (4 × 20 × 30 mm, 200–250 mAh) avec fiches de test | Alim dev | ~5 € |
| ELC1 | Électrodes snap + pastilles gel Ag/AgCl jetables (≥ 2 paires) | Pose signal | ~10–20 € |
| DIVERS | Breadboard, câbles, résistances RC (réseau RFI initial), USB-C | Câblage | — |

Optionnel : jauge MAX17048 breakout (sinon tension batterie via SAADC du DK en phase 2).

## 2. Câblage (mapping broches DK)

Le mapping définitif des broches DK est celui documenté dans `hardware/firmware/README.md`
(section « phase 2 »). Schéma de principe :

| Signal | Périphérique | Bus |
|---|---|---|
| SPI (SCK/MOSI/MISO) + DRDY + START/RESET/PWDN | ADS1299 | SPI1 + 4 GPIO |
| I²C (SDA/SCL) + INT1 | LSM6DSO | I²C (addr 0x6A) |
| I²C | MAX17048 (option) | I²C (addr 0x36, partagé) |
| UART CDC | debug log DK | USB |
| SWD | flash/debug | USB (DK intégré) |
| BAT+ / BAT− | LiPo via rail 3V0 externe (buck/LDO de labo ou module) | — |

**Alim dev** : la DK alimente le rail 3V0 ; l'AVDD 5 V de l'ADS1299 est prise sur le
boost de l'eval TI (ou un module boost USB), pas sur la cellule en phase 2.

## 3. Mesures du gate (critères d'arrêt)

| # | Mesure | Critère gate | Outil |
|---|---|---|---|
| M1 | **Qualité signal EMG** : repos vs contraction biceps, comparaison MyoWare 2.0 sur le même sujet | amplitude et rapport signal/bruit exploitables pour enveloppe/AI ; pas de saturation ; 50/60 Hz filtrable | relay `--adapter myox` + frontend |
| M2 | **Bruité de base** (entrée court-circuitée) | ≤ ~3 µV entrée-réporté (réf. PicoX) — à mesurer, pas supposé | enregistrement 60 s + FFT |
| M3 | **Consommation streaming** (EMG 2 kSPS 2 ch + IMU 500 Hz + BLE 2M) | ≤ 20–24 mA moyens → autonomie ≥ 10 h avec 250 mAh | DK : mesure sur rail (ponette/jauge) ou INA219 |
| M4 | **Consommation logging** (IMU arrêtée, NAND active) | ≤ M3 − marge IMU ; documenter | idem |
| M5 | **Débit BLE** : 2 capteurs simultanés 10 min | zéro perte de trame (compteurs seq), RSSI stable | relay + sniff nRF52840 DK en slave |
| M6 | **Wire spec bout en bout** | trames décodées, seq sans trou, SET_TIME resynchronise l'horloge, DIS/BAS remplis | relay `--adapter myox`, puis NUS en repli |
| M7 | **Impédances électrode-peau** | documenter (impact RFI/CMRR, O6) | impédancemètre ou mesure ADS1299 |

## 4. Sorties attendues

1. Réponses **Q1–Q11** de `documentation/acquisition-protocol/SENSOR_FINDINGS.md`
   (au moins M1/M2/M6).
2. Valeurs **O6** (gain PGA + réseau RFI) figées → mise à jour `ARCHITECTURE.md` §12
   et du firmware.
3. Consommation réelle → recalage du budget `ARCHITECTURE.md` §5.3 et de la capacité
   cellule D19.
4. Go/no-go phase 3 (PCB) écrit dans `ARCHITECTURE.md` §11.

## 5. Rappel des ouvertures non bloquantes

- NAND GD5F4GQ6UE : support Zephyr `spinand` à valider (R5) — tester le driver sur
  eval NAND si disponible, sinon valider en phase 4 sur rev A.
- Indicate CTRL non souscrit côté relay (limite btleplug) — à reprendre en phase 5.
