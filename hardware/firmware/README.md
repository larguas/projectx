# firmware — code embarqué du capteur MyoX

**État : compile et link proprement (2026-12-15)** sur les deux cibles —
`nrf52840dk/nrf52840` (carte de développement) et `myox_nrf52840/nrf52840`
(carte custom, voir § « Carte custom ») — avec Zephyr 4.5.0 mainline,
**0 avertissement** :

| Cible | FLASH (1 Mo) | RAM (256 Ko) |
| --- | --- | --- |
| `nrf52840dk/nrf52840` | 180 084 o (17,2 %) | 45 940 o (17,5 %) |
| `myox_nrf52840/nrf52840` | 175 880 o (16,8 %) | 45 748 o (17,4 %) |

Tests unitaires du codec wire (hôte) : **87 tests, 0 échec**
(`make -C tests`).

**La validation physique (phase 2) reste à faire** : mesures de
consommation, de débit BLE et de signal sur maquette dev avant tout PCB
(voir [`../docs/SENSOR-WIRE.md`](../docs/SENSOR-WIRE.md)). L'architecture de
référence est dans [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) §6 ;
les ouvertures O1–O6 du projet y sont listées (§12).

## Stack réelle

- **RTOS** : Zephyr **4.5.0** (mainline, API 4.x — pas de nRF Connect SDK).
- **Toolchain** : `arm-none-eabi-gcc` 14.2.1 (installation système `/usr`),
  variante Zephyr `gnuarmemb`.
- **Workspace west** : clone shallow de `zephyr` v4.5.0 + `west init -l`
  (manifeste local) + update **ciblé** des modules
  `hal_nordic cmsis cmsis_6 hal_st littlefs` (pas de `west update` complet :
  les autres modules HAL sont inutiles ici et volumineux).
- **Cible dev** : `nrf52840dk/nrf52840`. **Cible produit** : module BLE
  pré-certifié Raytac MDBT50Q-1MV2 (D12) — définition de carte minimale
  dans `boards/myox_nrf52840/` (pinmap définitif = PCB MyoX, phase 3).

### Recréer le workspace (reproductibilité)

```bash
# Workspace hors du dépôt projet (répertoire scratch) :
WS=~/zephyr-workspace            # ou /tmp/opencode/zephyr-workspace
mkdir -p $WS && cd $WS
git clone --depth 1 -b v4.5.0 https://github.com/zephyrproject-rtos/zephyr
west init -l zephyr
west update hal_nordic cmsis cmsis_6 hal_st littlefs
```

`hal_st` est **requis** : le driver in-tree `st,lsm6dso` dépend de
`ZEPHYR_HAL_ST_MODULE` (voir § « Dépendance ST »). `littlefs` est requis par
`CONFIG_FILE_SYSTEM_LITTLEFS`.

## Build

```bash
export PATH=$HOME/.local/bin:$PATH        # west / cmake / ninja
export ZEPHYR_TOOLCHAIN_VARIANT=gnuarmemb
export GNUARMEMB_TOOLCHAIN_PATH=/usr      # gcc-arm-none-eabi système

cd $WS   # workspace west ci-dessus

# Carte de développement (DK) :
west build -b nrf52840dk/nrf52840 ~/projectx/hardware/firmware -d build-dk

# Carte custom MyoX (nécessite BOARD_ROOT pointant vers le répertoire
# contenant boards/ — le répertoire de l'application n'y est pas inclus
# automatiquement) :
west build -b myox_nrf52840/nrf52840 ~/projectx/hardware/firmware \
  -d build-myox -DBOARD_ROOT=~/projectx/hardware/firmware
```

Les deux builds utilisent le **même** `app.overlay` (pinmap DK en
placeholder) ; la carte custom n'en diffère que par le `boards/`
(démarrage, DCDC, pinctrl — voir § « Carte custom »).

## Tests unitaires (hôte)

```bash
make -C tests run    # compile et exécute tests/test_wire.c contre src/wire.c
```

Le codec wire (`src/wire.c`) est volontairement portable (stdlib C seul,
aucune dépendance Zephyr) : trames `A5 5A` + CRC16-CCITT-FALSE
(poly 0x1021, init 0xFFFF — vecteur « 123456789 » → 0x29B1, testé) de
[`shared/protocol/PROTOCOL.md`](../../shared/protocol/PROTOCOL.md) v1.0,
types 0x01/0x02/0x03/0x10/0x20/0xF0 (SENSOR-WIRE). Ne pas modifier
`src/wire.c` sans relancer les tests.

## UUIDs GATT figés (contrat gelé — SENSOR-WIRE §1.1)

Copiés **à l'identique** dans `src/gatt_server.h` (macros
`MYOX_UUID_*` via `BT_UUID_128_ENCODE`). Toute modification casserait les
clients — ne pas changer.

| Élément | UUID | Propriétés |
| --- | --- | --- |
| Service MyoX | `37129cba-cf19-43c7-b9d3-5e9447bec753` | — |
| EMG_NOTIFY | `8a4758ac-1402-4c06-89b7-7c6b3796ec29` | notify |
| IMU_NOTIFY | `0e25e2e1-8626-440c-b6ea-a55d4f8e4dec` | notify |
| LOG_NOTIFY | `58f0d856-75f3-4ba8-bd93-080a7a46ccc1` | notify |
| CTRL | `0bcda5bb-bb42-41de-9ab2-f5bfab65aeac` | write + indicate |

**Nom GAP** : `MYOX-<6 hex>` (préfixe configurable via
`CONFIG_MYOX_GAP_NAME_PREFIX`). Suffixe = `(DEVICEID[0] ^ DEVICEID[1]) &
0xFFFFFF` dérivé de l'identifiant série FICR du nRF52840
(`nrf_ficr_deviceid_get`, `src/main.c`) — **combinaison à figer phase 4**.
MTU cible 256 (`CONFIG_BT_L2CAP_TX_MTU`) pour les trames LOG_CHUNK.

Services SIG annexes : BAS (niveau batterie, `CONFIG_BT_BAS`) et DIS
(numéro de modèle / révision firmware, `CONFIG_BT_DIS`).

## Architecture des modules (`src/`)

| Module | Rôle |
| --- | --- |
| `main.c` | Boot : nom GAP `MYOX-<6 hex>` (ID FICR) → init subsystèmes → publicité. |
| `wire.c/h` | Codec trame binaire portable : seq, horodatage µs (wrap ~71,6 min), CRC16-CCITT-FALSE. Testé hôte (87 tests). |
| `stream.h` | File unique des trames à émettre (`struct stream_msg`, `K_MSGQ_DEFINE(myox_stream_q, …)` dans `gatt_server.c`). |
| `drivers/ads1299.c/h` | Driver AFE TI ADS1299 (application) : init WREG CONFIG1/2/3 + CHnSET (PGA ×6, 2 000 SPS, VREF interne 4,5 V), séquence RESET→SDATAC→WREG→RDATAC→START, lecture trame 27 o sur IRQ DRDY, conversion µV int16. Binding DT fourni par l'application (`dts/bindings/ads1299/ti,ads1299.yaml`). |
| `drivers/max17048.c/h` | Wrapper fin du driver mainline `maxim,max17048` (fuel gauge, I²C 0x36). |
| `emg_pipeline.c/h` | Acquisition EMG : IRQ DRDY → sémaphore, thread SPI (batch 40 éch × 2 ch = 160 o = 20 ms @ 2 000 SPS) → `myox_stream_q`. |
| `imu_stream.c/h` | Flux LSM6DSO (acc ±4 g + gyro ±500 dps, ODR 417 Hz — voir OC2), driver mainline `st,lsm6dso` + trigger GPIO (batch 4 éch ≈ 9,6 ms). Repli stub si le device n'est pas prêt au boot. |
| `logger.c/h` | Logging littlefs sur SPI NAND (`/log`, fstab `automount`) : thread d'écriture, trames LOG_CHUNK (download CTRL). |
| `battery.c/h` | Jauge MAX17048 : poll 10 s → `bt_bas_set_battery_level()`. |
| `gatt_server.c/h` | Service GATT custom : 4 caractéristiques + CCC, horloge (SET_TIME, seq par type), thread d'émission (notify + logger_push), publicité nom dynamique, FSM d'états d'abonnement. |
| `ctrl.c/h` | Décodage des commandes CTRL 0x01–0x0A (SENSOR-WIRE §5) + accusés (indicate) + FSM d'acquisition IDLE → ACQUIRING → LOGGING + download LOG_CHUNK. |

Ordonnanceur : threads `emg` (prio 5), `imu` (trigger driver), `stream_tx`
(prio 6), `logger`, `batterie` — voir ARCHITECTURE.md §6.

## Configuration matérielle (DK, `app.overlay`)

Toutes les broches de **contrôle** sont des PLACEHOLDERS « à finaliser » en
attente du PCB MyoX (ouvertures O1/O3) ; seules les broches des bus suivent
le pinctrl officiel de la DK.

- **spi2** (SCK P0.19 / MOSI P0.20 / MISO P0.21, SPI mode 1, 4 MHz) →
  ADS1299 (CS P0.18, DRDY P0.22, START P0.23, RESET P0.09, PWDN P0.10).
- **spi3** (SCK P1.15 / MISO P1.14 / MOSI P1.13, 8 MHz — alias DK
  `arduino_spi`, CS = D10 = P1.12) → NAND GD5F4GQ6UE (`jedec,spi-nand`,
  driver mainline `CONFIG_SPI_NAND` + cache blocs défectueux).
- **i2c1** (SDA P0.30 / SCL P0.31, 100 kHz) → LSM6DSO @0x6A (INT1 P0.28) +
  MAX17048 @0x36.
- Contraintes DK résolues dans l'overlay : `spi1` désactivée (partage la
  périphérie matérielle 1 avec i2c1 — assert SoC), QSPI MX25R6435F
  désactivée (collision broches avec spi2), `lookahead-size` littlefs
  multiple de 8 (contrainte du glue `littlefs_fs.c`).
- À éviter sur la DK : LEDs P0.13–16, boutons P0.11/12/24/25, uart0
  P0.05–08 (console), i2c0 P0.26/27 (arduino), uart1 P1.01/02.

### Points à valider matériellement (série OC — locale au firmware)

- **OC1** : vitesses SPI (ADS1299 4 MHz, NAND 8 MHz — le SPIM nRF52840 est
  limité à 8 MHz alors que la puce accepte 104 MHz en x1).
- **OC2** : ODR IMU — la spec demande 500 Hz mais le LSM6DSO n'a pas d'ODR
  500 Hz exact ; retenu **417 Hz** (`LSM6DSO_DT_ODR_417Hz`), batch 4 éch
  ≈ 9,6 ms (spec ~10 ms).
- **OC5** : NAND — voir § « NAND » ci-dessous (2 LUN, ECC, block-cycles).

## Carte custom (`boards/myox_nrf52840/`)

Définition **minimaliste** de la carte produit (placeholder PCB — pinmap
définitif en phase 3, ouvertures O1/O3) :

- `board.yml` / `myox_nrf52840_defconfig` / `Kconfig.myox_nrf52840` /
  `Kconfig.defconfig` : squelette HWM v2 (le `select SOC_NRF52840_QIAA` se
  fait dans `Kconfig.myox_nrf52840`, les symboles `BOARD_*` sont
  auto-générés ; pas de `CONFIG_BOARD_ENABLE_DCDC` — inexistant en Zephyr
  4.x).
- `myox_nrf52840.dts` : SoC nRF52840 QIAA + partitions vendor
  (`nrf52840_partition.dtsi`, requis pour le chosen `zephyr,sram` du
  linker), console uart0 (broches DK en placeholder), **REG1 en mode DCDC**
  (`regulator-initial-mode`, lu par `soc_early_init_hook`) + REG0 activé
  (comme la DK), `gpiote`/`gpio0`/`gpio1` activés (désactivés par défaut
  dans `nrf52840.dtsi`), pinctrl spi2/spi3/i2c1 (mêmes broches que la DK).
- `pre_dt_board.cmake` : identique à la DK (avertissements
  `unique_unit_address` internes au SoC).
- Build : `-DBOARD_ROOT=<répertoire firmware>` (voir § « Build »).

## Dépendance ST (LSM6DSO)

Le driver mainline `st,lsm6dso` (in-tree) exige le module **hal_st**
(`ZEPHYR_HAL_ST_MODULE`, fourni par `west update hal_st` — le module a un
`zephyr/module.yml` avec `kconfig-ext`, le symbole est donc défini
automatiquement). Le driver sélectionne `USE_STDC_LSM6DSO` : les registres
ST standard C (`lsm6dso_reg.c`) sont compilés depuis le module
(`modules/hal/st/sensor/stmemsc/`), l'abstraction I²C/SPI
(`stmemsc_i2c.c`) vient de l'arborescence in-tree.

Sans hal_st : `CONFIG_LSM6DSO` reste désactivé, le nœud DT n'a pas de
binding, et `imu_stream.c` retombe sur un stub (check runtime
`device_is_ready()` — dégradation gracieuse, pas de crash).

## NAND GD5F4GQ6UE (logging)

- JEDEC `C8 55`, page 2 Ko (+64 o spare, ECC interne), bloc 128 Ko, 4 096
  blocs. **OC5 — à valider matériel** : la puce semble avoir
  **2 LUN × 1 plan** (256 Mo chacun) ; le driver `jedec,spi-nand` ne gère
  pas les LUN → déclaration **conservative 256 Mo (LUN0 seul,
  `size-bytes` = `plane-bytes` = 0x10000000)** pour éviter tout aliasage
  d'adresses. Si la validation matériel montre une puce mono-LUN/mono-plan
  de 512 Mo, doubler les deux valeurs dans `app.overlay`.
- littlefs : `read-size`/`prog-size`/`cache-size` = 2 048 (page NAND),
  `lookahead-size` = 64 (multiple de 8 imposé), `block-cycles` = 10 000
  (valeur typique NAND — à valider). Partition `log_partition` couvrant
  toute la capacité déclarée, montée sur `/log` (fstab `automount`).

## Limites connues / à valider (phase 2+)

- **Plage payload EMG (lié O6)** : le payload wire est en **int16 µV** →
  ±32,767 mV, alors que la pleine échelle ADC (VREF 4,5 V, PGA ×6) est
  ±750 mV. Conversion : µV = code × 4 500 000 / (6 × 2²³) ≈ 0,0894 µV/o,
  clamp int16 (±366 545 codes ≈ ±4,4 % de pleine échelle). Suffisant pour
  du sEMG de surface (typ. 50 µV–5 mV) mais sature sur les forts
  artefacts de mouvement — à trancher avec le gain PGA (O6, phase 2).
- **VREF ADS1299** : référence interne **4,5 V** (datasheet TI SBAS499C,
  §9.3.1.3.4) — `ARCHITECTURE.md` §4.2 indiquait à tort « 2,4 V »,
  corrigé le 2026-12-15.
- **O6** : séquence d'init ADS1299 (PGA ×6, 2 000 SPS, HP ON, RLD actif)
  figée depuis la datasheet SBAS499C ; déviation assumée vs procédure TI
  pour BIAS actif — à confirmer sur maquette. Multiple readback
  (CONFIG1 + 0x40) à valider.
- **NAND** : voir OC5 ci-dessus (LUN, échantillonnage ECC / blocs
  défectueux du driver générique à valider sur matériel).
- **Horloge** : ts µs = `k_uptime_get_32() × 1000 + offset` (résolution
  1 ms — à affiner phase 5/Q8) ; SET_TIME pose l'offset UTC.
- **Relay** : indication CTRL non souscrite (limite btleplug 0.13.5,
  documentée) ; `LOG_CHUNK`/`STATUS`/`EVENT` non décodés côté relay.
- **Masse** : ~9,8–11,8 g estimée vs cible 5–10 g (tension assumée,
  gate phase 2) ; empreinte 41×23×14 mm respectée.

## Règles

- Toute valeur protocole vient de `../docs/SENSOR-WIRE.md` et
  `shared/protocol/PROTOCOL.md` — pas de format inventé côté firmware.
- Les valeurs non mesurées sont marquées « à valider » (culture du dépôt :
  pas de valeur inventée).
- LF + saut de ligne final (`.editorconfig`).
