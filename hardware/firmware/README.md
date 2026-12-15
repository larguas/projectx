# firmware — code embarqué du capteur MyoX

**État : compile et link proprement (2026-12-15)** sur la carte de
développement `nrf52840dk/nrf52840` — Zephyr 4.5.0 mainline, 0 warning,
FLASH 180 kB (17 %), RAM 46 kB (17,5 %). Tests unitaires du codec wire :
87 tests, 0 échec (`make -C tests`).

**La validation physique (phase 2) reste à faire** : mesures de
consommation, de débit BLE et de signal sur maquette dev avant tout PCB
(voir [`../docs/SENSOR-WIRE.md`](../docs/SENSOR-WIRE.md) §8). L'architecture
de référence est dans [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) §6.

## Stack réelle

- **RTOS** : Zephyr 4.5.0 (mainline, API 4.x — pas de nRF Connect SDK).
  Workspace west : `~/zephyr-workspace` (manifeste : zephyr + modules HAL
  nordic/st + littlefs).
- **Toolchain** : `arm-none-eabi-gcc` 14.2.1 (`/usr/bin`), variante
  `cross-compile` (`-DTOOLCHAIN_HOME=/usr/bin`).
- **Cible dev** : `nrf52840dk/nrf52840`. **Cible produit** : module BLE
  pré-certifié Raytac MDBT50Q-1MV2 (D12) — définition de carte minimale
  dans `boards/myox_nrf52840/` (pinmap définitif = PCB MyoX, phase 3).

## Build

```bash
cd ~/zephyr-workspace
TMPDIR=~/tmp ZEPHYR_TOOLCHAIN_VARIANT=cross-compile CROSS_COMPILE=arm-none-eabi- \
  west build -b nrf52840dk/nrf52840 ~/projectx/hardware/firmware -d build-myox \
  -- -DTOOLCHAIN_HOME=/usr/bin
```

Carte custom (quand le pinmap PCB existera) :
`west build -b myox_nrf52840 …`.

## Tests unitaires (hôte)

```bash
make -C tests        # compile et exécute tests/test_wire.c contre src/wire.c
```

Le codec wire (`src/wire.c`) est volontairement portable (stdlib C seul,
aucune dépendance Zephyr) : trames `A5 5A` + CRC16-CCITT-FALSE de
[`shared/protocol/PROTOCOL.md`](../../shared/protocol/PROTOCOL.md) v1.0,
types 0x01/0x02/0x03/0x10/0x20/0xF0 (SENSOR-WIRE).

## Architecture des modules (`src/`)

| Module | Rôle |
| --- | --- |
| `wire.c/h` | Codec trame binaire (seq, horodatage µs, CRC16-CCITT-FALSE). |
| `drivers/ads1299.c` | Driver AFE TI ADS1299 (application) : WREG/RREG 3 octets, START/STOP/RSET/PWDN, lecture trame 27 o. Binding DT fourni par l'application (`dts/bindings/ads1299/ti,ads1299.yaml`). |
| `drivers/max17048.c` | Wrapper du driver mainline `max17048` (fuel gauge, I²C 0x36). |
| `emg_pipeline.c` | Acquisition EMG : IRQ DRDY → sémaphore, thread SPI, 2 000 SPS × 2 ch (PGA ×6). |
| `imu_stream.c` | Flux LSM6DSO (acc + gyro, ~417 Hz), driver mainline `st,lsm6dso`. |
| `logger.c` | Logging littlefs sur SPI NAND (`/log`, fstab `automount`, formatage automatique au 1er boot). |
| `battery.c` | Jauge MAX17048 (SoC, tension). |
| `gatt_server.c` | Service GATT custom `37129cba-…` : EMG_NOTIFY / IMU_NOTIFY / LOG_NOTIFY (indicate), CTRL (write + indicate), publicité nom dynamique `MYOX-<6 hex>`. |
| `ctrl.c` | Décodage des commandes CTRL (§5 SENSOR-WIRE) + accusés. |
| `main.c` | Ordre de boot : nom GAP `MYOX-<6 hex>` (ID FICR) → `bt_enable` → pipeline EMG → IMU → logger → batterie → callback CTRL → publicité. |

## Configuration matérielle (DK, `app.overlay`)

- **spi2** (P0.19/20/21, mode 1) → ADS1299 (DRDY P0.22, START P0.23,
  RSET P0.09, PWDN P0.10) — placeholder, pinmap final = PCB MyoX.
- **spi3** (`arduino_spi`, P1.13/14/15, CS D10=P1.12) → NAND GD5F4GQ6UE
  (512 Mo, `jedec,spi-nand`, driver générique mainline `CONFIG_SPI_NAND`).
- **i2c1** (P0.30/31) → LSM6DSO @0x6A + MAX17048 @0x36.
- Contraintes DK résolues : `spi1` désactivée (partage la périphérie 1
  avec i2c1, assert SoC), QSPI MX25R6435F désactivée (collision broches
  spi2), `lookahead-size` littlefs multiple de 8 (contrainte du glue).

## Dépendance ST

Le driver mainline `st,lsm6dso` exige le module `ZEPHYR_HAL_ST_MODULE`
(en-têtes `stmemsc.h` / `lsm6dso_reg.h`) — présent dans le manifeste west
du workspace. Sans ce module, `CONFIG_LSM6DSO` reste désactivé, le nœud
DT est absent et `imu_stream_active()` vaut false (dégradation
gracieuse, pas de crash).

## Limites connues / à valider (phase 2+)

- **O6** : séquence d'init ADS1299 (PGA ×6, 2 000 SPS, HP ON, RLD actif)
  figée depuis la datasheet SBAS499C ; déviation assumée vs procédure TI
  pour BIAS actif — à confirmer sur maquette.
- **Étendues « à valider »** : `emg_uv_per_lsb`, échelles acc/gyro
  (0,061 mg/LSB @±2 g, 0,00875 dps/LSB @±250 dps supposés) — voir
  limites documentées du relay.
- **NAND** : échantillonnage ECC / blocs défectueux du driver générique
  `jedec,spi-nand` à valider sur matériel ; `block-cycles = 10 000`
  (valeur typique NAND, OC5).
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
