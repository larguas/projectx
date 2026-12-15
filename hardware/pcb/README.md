# pcb — conception KiCad du capteur MyoX

**État : phase 3 — schéma validé (ERC propre) + placement composants complet
(79/79, redesign Cometa validé le 2026-12-15), routage à venir.** L'architecture
de référence est dans [`../docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md) (§4
électronique, §5 budgets, §10 risques) ; la nomenclature imposée est dans
[`../docs/BOM.md`](../docs/BOM.md). Comment faire vérifier la carte sans être
électricien : [`COMMENT-VERIFIER-LE-PCB.md`](./COMMENT-VERIFIER-LE-PCB.md).

## Contenu

```
hardware/pcb/
├── myox.kicad_sym            # symboles custom (TPS7A02, BQ25101, MAX17048,
│                             #   LSM6DSO, GD5F4GQ6UE, réseau +AVDD)
├── MyoX.pretty/              # footprints custom :
│   ├── MyoX_BQ25101_DSBGA-6_YFP0006   # DSBGA-6 1,6×0,9 mm (TI SLUSBV8C)
│   ├── MyoX_MAX17048G_TDFN-8-1EP_2x2mm
│   ├── MyoX_PogoPad_D1.6              # pastilles pogo P1–P4
│   └── MyoX_SnapPad_2pins_P5mm        # snaps électrodes J1/J2
└── sensor-emg-imu/
    ├── sensor-emg-imu.kicad_sch       # schéma hiérarchique 1 feuille
    ├── sensor-emg-imu.kicad_pcb       # carte 41×22 mm, 4 couches, placée, NON routée
    ├── sensor-emg-imu.kicad_pro       # règles/netclasses/sévérités DRC
    ├── fp-lib-table / sym-lib-table   # libs custom (relatives ${KIPRJMOD})
    │                                  #   + libs officielles (chemins absolus, voir §Portabilité)
    ├── sensor-emg-imu.kicad_prl       # état GUI local — ne pas committer
    └── tools/
        └── check_placement.py         # vérif géométrique complémentaire au DRC
                                       #   (contour, keep-outs, accès pogo, courtyards)
```

Références conformes BOM : U1=ADS1299, U2=MDBT50Q-1MV2 (nRF52840), U3=LSM6DSO,
U4=GD5F4GQ6UE (NAND), U5=TPS61200 (boost SYS→+AVDD, rail analogique ADS1299),
U6=TPS7A02 (LDO SYS→+3V0, rail numérique), U7=BQ25101 (charge LiPo,
VBUS→SYS), U8=MAX17048 (gauge), U9=NTC 103AT (TS), J1/J2=snaps électrodes,
P1–P4=pogo dock, H1=trou de montage M2 (H2 supprimé au redesign Cometa —
voir ci-dessous), BT1=LiPo (symbole seul, pas de footprint — pas de connecteur
à cette phase), D1=TVS, L1=2,2 µH, TP1–TP4/TP6=points de test Ø1,0 mm.

## Redesign Cometa (2026-12-15)

Reprise du layout au style Cometa PicoX, validée (DRC 0 erreur, ERC 0 erreur,
`check_placement.py` 0 erreur) :

- **Outline** : rectangle 41 × 22 mm avec coins arrondis R3 (4 traits + 4 arcs
  sur Edge.Cuts) ; le PCB reste tangent aux flancs du boîtier 41 × 23 (tension
  mécanique documentée dans `../mechanical/README.md`).
- **Électrodes diagonales** : J1 → (5 ; 20,2), J2 → (36,5 ; 2,75) — coins
  opposés comme sur les dispositifs Cometa (courant de mesure diagonal).
- **C27 (bulk +AVDD 10 µF)** déplacée en (12,75 ; 20,15) : son ancienne position
  chevauchait la marge d'accès des pastilles pogo P1–P4 (cas capturé par la
  règle pogo de `check_placement.py`, même sur le même net GND).
- **H2 supprimé** (PCB + schéma) : le redesign ne retient qu'un seul trou de
  montage, H1 (comptage 79 composants au lieu de 80).
- **Règle pogo intégrée à `check_placement.py`** : tout pad d'un autre
  composant doit rester à ≥ 0,5 mm des pastilles P1–P4 (`--pogo-margin`,
  0 désactive ; sévérité error, appliquée aussi en `--propose`).

## Environnement

`kicad-cli` (v10.0.9) n'est pas dans le PATH par défaut :

```bash
export PATH="$HOME/.local/bin:$PATH"
export TMPDIR="$HOME/tmp-kicad"   # /tmp saturé (quota) → sinon error 122
```

## Workflow CLI (validation à chaque itération)

```bash
cd hardware/pcb/sensor-emg-imu

# règles électriques du schéma (rapport hors du répertoire projet)
kicad-cli sch erc --severity-all sensor-emg-imu.kicad_sch \
    -o "$TMPDIR/erc.rpt"

# export netlist (référence : myox_v7.net)
kicad-cli sch export netlist sensor-emg-imu.kicad_sch -o "$TMPDIR/myox_v7.net"

# règles de conception de la carte
kicad-cli pcb drc sensor-emg-imu.kicad_pcb \
    --format report --severity-all --units mm -o "$TMPDIR/drc.rpt"

# vérification géométrique complémentaire au DRC (contour, keep-outs,
# accès pogo P1–P4, courtyards, corps) — 0 erreur attendu
python3 tools/check_placement.py

# plus tard : routage puis fabrication
kicad-cli pcb export gerbers ... && kicad-cli pcb export drill ...
```

Le générateur de placement (`build_pcb.py`, script de travail hors dépôt)
reconstruit la carte depuis la netlist : positions imposées du mockup
(`../mechanical/mockup.scad`), packeur « maximum empty rectangle » avec
restarts jitterés (600 seeds) + balayage grille 0,05 mm, injection du bloc
`(stackup)` en post-traitement texte (l'API Python n'expose pas
`BOARD_STACKUP`).

## Résultat ERC — 0 erreur, 3 avertissements

```
ERC report (2026-12-15T04:00:39, Encoding UTF8)
Report includes: Errors, Warnings, Exclusions

***** Sheet /
[pin_to_pin]: Pins of type Bidirectional and Power output are connected
    ; warning
    @(147.32 mm, 74.93 mm): Symbol U1 Pin 17 [SRB1, Bidirectional, Line]
    @(254.00 mm, 20.32 mm): Symbol #PWR05 Pin 1 [Power output, Line]
[pin_to_pin]: Pins of type Bidirectional and Power output are connected
    ; warning
    @(147.32 mm, 77.47 mm): Symbol U1 Pin 18 [SRB2, Bidirectional, Line]
    @(254.00 mm, 20.32 mm): Symbol #PWR05 Pin 1 [Power output, Line]
[pin_to_pin]: Pins of type Bidirectional and Power output are connected
    ; warning
    @(237.49 mm, 62.23 mm): Symbol U3 Pin 1 [SDO/SA0, Bidirectional, Line]
    @(254.00 mm, 20.32 mm): Symbol #PWR05 Pin 1 [Power output, Line]

 ** ERC messages: 3  Errors 0  Warnings 3

 ** Ignored checks:
    - Global label only appears once in the schematic
    - Four connection points are joined together
    - Assigned footprint doesn't match footprint filters
```

**Justification des 3 warnings `pin_to_pin`** : tous viennent du drapeau
`PWR_FLAG` (#PWR05) posé sur le net +3V0 pour déclarer « toute tension
alimentée » à l'ERC. Le drapeau est de type « Power output » et se connecte
donc à des broches bidirectionnelles (SRB1/SRB2 de l'ADS1299, SDO/SA0 de
l'IMU) — avertissement structurel attendu et bénin. **Ne pas retirer le
PWR_FLAG** : sans lui l'ERC signale « inputs not driven » sur tous les nets
d'alimentation.

Les warnings `footprint_link` vus dans certaines exécutions sont des artefacts
de `kicad-cli sch erc` (la CLI ne charge ni fp-lib-table ni sym-lib-table et
ne résout pas les footprints) ; ils disparaissent dans KiCad GUI où les
footprints sont résolus.

## Résultat DRC — 0 erreur, 347 avertissements + 209 pads non connectés

```
** Drc report for sensor-emg-imu.kicad_pcb **
** Created on 2026-12-15T09:48:29 **

** Found 347 DRC violations **
** Found 209 unconnected pads **
** Found 0 Footprint errors **
```

| Type | Nb | Sévérité | Justification |
|------|----|----------|---------------|
| `unconnected_items` | 209 | warning | carte **non routée** (phase suivante) — pads comptés séparément des 347 violations |
| `silk_over_copper` | 167 | warning | ink sur cuivre nu (masque stripé) — bénin, lecture possible |
| `silk_overlap` | 161 | warning | densité : chevauchements d'ink silkscreen entre références voisines |
| `silk_edge_clearance` | 19 | warning | ink de référence tronqué par le bord de carte |

Soit 167 + 161 + 19 = 347 violations silk + 209 items unconnected.
`tools/check_placement.py` : **0 erreur, 36 avertissements** (tous des
« corps approximatifs » silkscreen/fab à juger visuellement).

Sévérités réglées dans `sensor-emg-imu.kicad_pro` :
`silk_over_copper`, `silk_overlap`, `silk_edge_clearance` → warning (densité
incontournable en 41×22 mm avec ce BOM) ; `unconnected_items` → warning tant
que le routage n'existe pas. **Repasser `unconnected_items` en error avant
libération** : à ce stade toute net non connectée doit être une erreur.

## Choix de conception

### Stackup (post-traitement texte dans le `.kicad_pcb`)

4 couches, épaisseur totale **1,0 mm**, empilage standard JLCPCB :
F.Cu 0,035 / prepreg 0,211 / In1.Cu 0,035 / core 0,438 / In2.Cu 0,035 /
prepreg 0,211 / B.Cu 0,035 (+ masks 0,01, paste, silk, Edge.Cuts).
`(general (thickness 1))` cohérent. εr 4,5/4,6 et tan δ 0,02 : valeurs FR4
usuelles (à valider avec le fabricant si simulation d'impédance USB/RF).

### Clearance réduite U7 (BQ25101, DSBGA-6)

Le land pattern TI (SLUSBV8C) impose 6 billes Ø0,25 mm sur pas 0,4 mm → jeu
inter-broches 0,15 mm < clearance carte par défaut 0,2 mm. Solution : jeton
`(clearance 0.1)` dans le footprint `MyoX_BQ25101_DSBGA-6_YFP0006` (jeton
footprint #17 du format s-expr KiCad 10, vérifié sérialisé et effectif).
0,1 mm est fabriquable par JLCPCB 4 couches (mini 0,09 mm / 3,5 mil).
**Pas de zone-règle** : la clearance locale de zone n'est pas sérialisée en
10.0.9 et sa zone keep-out par défaut draguait les propres broches du
composant (6 `items_not_allowed`).

### Keep-out antenne (U2, MDBT50Q)

- Le footprint Raytac **embarque deux zones keep-out** : zone tout-couches
  globale x[36,95 ; 40,7] y[4,8 ; 17,2] (pistes/vias/pads/cuivre/footprints
  interdits — c'est LE keep-out officiel sous/autour de l'antenne chip,
  Raytac §2.3) + zone d'alimentation F.Cu x[35,7 ; 36,9] y[8,7 ; 10,3].
- Zone carte **redondante** (même polygone, verrouillée) :
  (36,5 ; 5,5)–(41 ; 16,5) avec **deux encoches** à gauche (x→37,05) aux
  ordonnées des pads coins antenne de U2 (pads 1/55, x[36,5 ; 36,9]) pour ne
  pas les draguer. Le packeur traite la bande comme occupée : aucun composant
  placé dedans.
- U2 orienté rot 270° : l'antenne chip (extrémité −Y locale) pointe vers le
  bord x=41, en bord de carte comme requis.

### Trous de montage

Un seul trou : **H1** (Ø2,1, kicad (2,5 ; 2,5)). H2 a été supprimé au redesign
Cometa (voir plus haut) ; le mockup ne contraint pas les trous de montage.

### Passives

Réduction de boîtier pour la densité : R en 0402 (sauf U9 NTC en 0805),
C ≤ 1 µF en 0402, 10 µF en 0805, C10 (100 µF, VCAP) reste 1206, L1 en 1206.

### Arbre d'alimentation

VBUS (USB/pogo P1) → D1 (TVS) → U7 BQ25101 (charge, TS via NTC U9 103AT,
ISET R26 680 Ω ≈ 200 mA) → **SYS** (LiPo BT1, gauge U8 MAX17048, mesure
divisée ÷2 R27/R28 sur VBAT_SENS) → U6 TPS7A02 → **+3V0** (numérique :
U2 module, U1 DVDD, U3, U4) et SYS → U5 TPS61200 (boost, L1 2,2 µH) →
**+AVDD** (analogique U1).

## Divergences avec la documentation

- **IMU en I²C** alors qu'ARCHITECTURE §4.3 décrit SPI — choix mission
  (broches GPIO disponibles sur le module), à réviser si le débit I²C 340 kHz
  s'avère juste (2,6 kHz × 6 axes ≈ 125 ko/s, tiennent mais marge faible).
- **PS (TPS61200, broche 8) → +3V0** : mode PWM forcé (pas de burst mode),
  la broche est reliée directement au rail numérique.
- **START / PWDN (ADS1299) pilotés par le nRF52840** (broches module 48/46,
  soit P0.24/P0.22) plutôt que par des commutateurs physiques.
- **TS (surveillance température BQ25101) : R22 supprimé** — la NTC U9 (103AT)
  est désormais connectée directement entre TS (U7.B1) et GND (bias interne
  du BQ25101, schéma typique de la fiche). La résistance série R22 de la
  première version est retirée de la BOM PCB.
- **USB sans résistances série 27 Ω** sur D+/D− (nRF52840 n'en a pas besoin
  en pleine vitesse ; tracés à courte longueur prévus au routage).
- **Reg0 du module** : le MDBT50Q embarque ses régulateurs internes ; son
  rail d'alimentation est relié directement au +3V0 de la carte (pas de
  LDO intermédiaire).
- **EP (plateau) de U4 (NAND, pin 9) → GND** : à confirmer sur la fiche
  GD5F4GQ6UE.
- **BT1 sans footprint** : symbole seul (la LiPo se soude/clipse directement,
  pas de connecteur à cette phase).
- **J1/J2 (snaps)** : positions diagonalisées au redesign Cometa — J1
  (5 ; 20,2), J2 (36,5 ; 2,75), validées par `check_placement.py` et
  synchronisées dans `../mechanical/mockup.scad` ; les pastilles réelles
  (SnapPad φ1,0 mm **provisoire**) seront validées contre la maquette
  mécanique en phase 6.
- **U1 décalé de +0,7 mm en Y** par rapport au bloc mockup pour libérer le
  courtyard du trou H1.

## À valider (phase routage / revue porteur)

- **C10 (VCAP1 100 µF 1206)** : diélectrique (X5R/X7R minimal) et disponibilité.
- **RFI O6** (paramètre oscillateur ADS1299) — à trancher avec la fiche.
- **Pogo P1–P4** : phase 3 mécanique (course, force, pastilles réelles).
- **TVS D1** : phase 3 (référence exacte USBLC-6 vs TVS unidirectionnel).
- **10 µF en 0805** : tenue en tension du rail AVDD (dérating).
- **L1 2,2 µH** : footprint LPS3015 (Wurth) envisagé vs footprint 1206 actuel.
- **Map GPIO nRF52840** (« à valider firmware ») : SCLK=P0.14, MOSI=P0.13,
  MISO=P0.15, CS_ADS=P0.16, CS_NAND=P0.11, DRDY=P0.12, PWDN=P0.22,
  RESET=P0.25, START=P0.24, UART_TX=P0.20, UART_RX=P0.21, ALRT=U2.13,
  VBAT_SENS=U2.12 (÷2 par R27/R28 100k), INT1_IMU=U2.45, SWDIO=U2.51,
  SWDCLK=U2.53.
- **CONFIG3 / PD_REFBUF** (straps ADS1299) — à figer avec le firmware.
- **Zephyr : GD5F4GQ6UE** — support du driver NAND à vérifier.
- **Grille DSBGA JLCPCB** — confirmer la grille exacte avec le fabricant.
- **SRB1/SRB2 (U1 broches 17/18)** : reliées au rail +3V0 (nets bidirectionnels
  sur +3V0, cf. warnings `pin_to_pin` ERC) — ce sont des entrées de diagnostic
  du multiplexeur d'entrée (bits BIAS_MEAS / SRB1, datasheet §9.3.1.1) ; à
  confirmer en revue analogique (potentiel de tie-op approprié : +3V0 vs +AVDD).
- **BIASOUT/BIASINV (U1 broches 63/61)** : nets présents (étiquettes) mais le
  réseau de feedback R11 (1 MΩ) + C9 (1,5 nF) de la première version validée
  ERC est absent — à confirmer en revue analogique, d'autant que le firmware
  (O6) prévoit BIAS actif.
- **Empreinte U3 (IMU)** : `Bosch_LGA-14_3x2.5mm_P0.5mm` (librairie officielle
  KiCad `Package_LGA`, référencée via le BMI160) retenue pour le LSM6DSO —
  même boîtier LGA-14 2,5×3 mm / pas 0,5 mm ; recouper la numérotation des
  broches (symbole ST vs empreinte Bosch) avant routage.
- **`unconnected_items` → error** avant libération (voir DRC ci-dessus).

## Portabilité

`sym-lib-table` et `fp-lib-table` référencent les symboles/footprints
**officiels** par chemins absolus (`/home/larguema/Applications/AppDir/usr/share/kicad/…`) :
copie faite depuis les libs officielles de l'AppImage KiCad 10.0.9. Sur un
autre poste, ajuster ces URI vers l'installation KiCad locale (ou utiliser
`${KICAD10_FOOTPRINT_DIR}` / `${KICAD10_SYMBOL_DIR}` si définis). Les libs
custom MyoX sont en chemins relatifs (`${KIPRJMOD}/..`) et portables.

## Règles

- Aucune route sans DRC propre ; ERC/DRC archivés à chaque release de carte.
- Le layout est relu par le porteur avant commande (point d'attention :
  analogique µV, guard ring entrées AFE au routage).
