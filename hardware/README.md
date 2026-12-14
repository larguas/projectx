# hardware — capteur sEMG + IMU maison

Développement du capteur biométrique portable (**sEMG 2 canaux + IMU**, Bluetooth Low
Energy) qui remplacera le capteur temporaire MyoWare 2.0. Le projet couvre
l'électronique (PCB KiCad), le firmware embarqué et la mécanique (boîtier, électrodes).

## État

**Phase 0 livrée (2026-12-14)** : architecture validée — voir [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
**Phase 1 livrée (2026-12-14)** : références figées (décisions D12–D19, §2 d'`ARCHITECTURE.md`),
[`docs/BOM.md`](docs/BOM.md) v0, mockup OpenSCAD du gabarit 41 × 23 × 14 mm
([`mechanical/`](mechanical/README.md) — pile 10,2 mm, marge 3,8 mm).
Prochaine étape : **phase 2 — maquette dev** (gate signal + conso + débit, hardware à
commander) ; en parallèle : schéma/PCB KiCad (`pcb/`) et firmware (`firmware/`).

## Index

| Document / dossier | Rôle | Phase |
|---|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | architecture de référence : décisions, schéma bloc, budgets, risques, plan | 0 |
| [`docs/SENSOR-WIRE.md`](docs/SENSOR-WIRE.md) | wire spec capteur ↔ client (trames binaires + services GATT) — brouillon | 0 (validation en 2) |
| [`docs/BOM.md`](docs/BOM.md) | BOM v0 : références, prix approximatifs, alternatives, arborescence alimentation | 1 |
| `firmware/` | code embarqué (Zephyr / nRF52840) | 4 |
| `pcb/` | projet KiCad 10 (schéma, layout, Gerbers) | 3 |
| `mechanical/` | mockup gabarit + boîtier, électrodes, fixation (OpenSCAD/STL) | 1, 6 |

## Principes directeurs

- Le capteur parle **BLE uniquement** (v1). La wire spec binaire
  ([`docs/SENSOR-WIRE.md`](docs/SENSOR-WIRE.md)) est ensuite emballée en **blocs** par le
  relay ou le mobile au format [`shared/protocol/PROTOCOL.md`](../shared/protocol/PROTOCOL.md)
  v1.0 — le backend et le format des blocs ne changent pas.
- Les services BLE standard **DIS** (série/modèle/firmware) et **Battery Service (0x180F)**
  corrigent les lacunes constatées du MyoWare temporaire (aucune série, aucune batterie —
  voir `documentation/acquisition-protocol/SENSOR_FINDINGS.md`).
- Chaque trame porte un **compteur de séquence** et un **timestamp capteur** : pertes
  détectables, pas de reconstruction aveugle côté client (ferme Q6/Q7 du spike).
- Modèle de référence produit : **Cometa PicoX** (spécifications recopiées en annexe de
  `docs/ARCHITECTURE.md`).
- Aucune valeur non mesurée n'est présentée comme acquise : les chiffres de ce dossier
  sont des **estimations à valider** (phase 1 : datasheets ; phase 2 : mesures sur
  maquette de développement).

## Décisions validées (2026-12-14)

| # | Décision | Choix |
|---|---|---|
| D1 | SoC / connectivité | Module BLE **nRF52840** (radio pré-certifiée), Zephyr |
| D2 | Chaîne analogique EMG | **TI ADS1299** (AFE biopotentiel 3 ch, 24 bits, PGA intégré) |
| D3 | Canaux EMG par capteur | **2** (+ 1 canal libre pour température/aux) |
| D4 | Mémoire embarquée | **NAND SPI 512 Mo** (~8–9 h d'enregistrement local) |
| D5 | Dossier du projet | `hardware/` à la racine du repo |

Détail et justifications : `docs/ARCHITECTURE.md` §2. Les décisions de phase 1
(D12–D19 : module, IMU, nom BLE `MYOX`, alimentation, chargeur, jauge, logging, cellule)
sont dans le même §2 et détaillées dans [`docs/BOM.md`](docs/BOM.md).
