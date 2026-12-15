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
  opposés comme sur les dispositifs Cometa (courant de mesure diagonal) —
  *remplacées au re-layout D20, puis J1 restauré au coin bas-gauche par
  l'arbitrage électrodes D25 (le coin haut-droite de J2 est devenu la bande
  du keep-out antenne U2 ; voir « Re-layout D20 »)*.
- **C27 (bulk +AVDD 10 µF)** déplacée en (12,75 ; 20,15) : son ancienne position
  chevauchait la marge d'accès des pastilles pogo P1–P4 (cas capturé par la
  règle pogo de `check_placement.py`, même sur le même net GND).
- **H2 supprimé** (PCB + schéma) : le redesign ne retient qu'un seul trou de
  montage, H1 (comptage 79 composants au lieu de 80).
- **Règle pogo intégrée à `check_placement.py`** : tout pad d'un autre
  composant doit rester à ≥ 0,5 mm des pastilles P1–P4 (`--pogo-margin`,
  0 désactive ; sévérité error, appliquée aussi en `--propose`).

## Re-layout D20 (2026-12-15)

Refonte complète du placement des composants (validée par l'utilisateur) :
21 déplacements + redessin des zones de keep-out antenne, validés par
`check_placement.py` et le DRC (aucune catégorie nouvelle vs baseline Cometa
— cf. Résultat DRC ci-dessous) :

- **U2 (MDBT50Q) → (32,95 ; 8,05), rot 0** : antenne chip vers le bord haut
  (y=0), en bord de carte comme requis (auparavant rot 270°, vers le bord
  x=41).
- **Électrodes (arbitrage D25, validé empiriquement)** : J1 → (5 ; 20,2),
  rot 0, au **coin bas-gauche** (position Cometa restaurée, paire
  horizontale) ; J2 → (39,5 ; 11), rot 90, au **milieu du bord droit** (paire
  verticale). Le placement initial D20 « milieu des deux bords courts » est
  abandonné : les pastilles de J1 tombaient sous le corps du TQFP-64 de U1
  (impossible à dégager — bande libre 6,7 mm < 7 mm requis, toute
  orientation) ; les coins diagonaux Cometa purs sont impossibles car le
  coin haut-droite (36,5 ; 2,75) est dans la bande du keep-out antenne U2
  (contrainte RF dure) et la diagonale inversée bloque les broches pogo +
  U9 + H1. Pour libérer les pastilles de J1 au coin : C1 → (6,2 ; 21,3) et
  C31 → (9,5 ; 20,4) (décales de ~1 mm, carte non routée sans impact).
  *— remplacé : le mandat PicoX a rétabli le mid-edge (voir section
  « Mid-edge électrodes + réseau BIAS » ci-dessus).*
- **Redistribution de 18 passifs** : colonne droite x=39,9 (C4, R5, R6, C24),
  rangée sous U1 (C21, C18, R23), chaîne CH1 en bas à gauche (C1) + rangée
  C31 (découplage SYS), couloir central (C20, C25, C12, C13, R7, R9),
  pull-up CHG R21 près de U7, diviseur FB R24/R25 sous U5 (D21 — marge
  contour 0,23 mm assumée, voir À valider).
- **Zones de keep-out antenne redessinées** (voir ci-dessous) + drapeau
  `pads allowed` sur les 2 zones embarquées du footprint Raytac (KiCad 10
  signalait les pastilles 1/55 de U2 dans leur propre keep-out).
- `../mechanical/mockup.scad` resynchronisé (électrodes, U2, keep-out
  antenne, interférence LiPo) ; vues OpenSCAD et rendus Blender régénérés.

## Mid-edge électrodes + réseau BIAS (2026-12-15)

Mandat PicoX — électrodes au milieu de chaque bord court du PCB — et
achèvement du réseau BIAS de l'ADS1299. Mid-edge : commit `cc2e926` ; réseau
BIAS : commit courant.

- **J1 → (1,5 ; 11) rot 90 et J2 → (39,5 ; 11) rot 90** : miroir l'un de
  l'autre, au milieu de chaque bord court (remplace le placement au coin
  bas-gauche de D25) ; pastilles S1P/S1N Ø1 mm, pas 5 mm. L'obstacle « J1
  impossible » de D20 (pastilles sous U1) est levé par le recul de +0,95 mm
  de U1.
- **U1 → (8,95 ; 11,7)** : +0,95 mm seulement — limite géométrique (pastilles
  J1 Ø1 mm + jeu 0,2 mm + CrtYd de U3 à x=15,65).
- **Cascade** (recherche avec courtyards — pads + crt + zones + pogo) :
  C23 → (1,8 ; 5,8), R26 → (2,6 ; 19,6), R3 → (1,8 ; 17,7), R20 →
  (19,4 ; 7,5), C5 → (39,9 ; 12,2).
- **Réseau BIAS** (SBAS499C §9.3.2.4.5, Fig. 38) : R11 (1 MΩ) ∥ C9 (1,5 nF)
  entre BIASINV (U1.61) et BIASOUT (U1.63) ; BIASREF (60) et BIASIN (62)
  tie-GND ; U1.64 RESERVED → no_connect. Schéma : R11 (154,94 ; 60,96), C9
  (154,94 ; 49,53) — colonne libre à droite de U1. PCB : R11 (1,3 ; 7,3), C9
  (1,3 ; 11,0) — bande gauche (broches 61/63 de U1 cernées par les courtyards
  U1/C22/H1, aucune position valide plus proche). Valeurs typiques TI —
  **à valider** en revue analogique. Firmware O6 : garder PD_BIAS=0 (aucune
  électrode de pilotage en v1).
- Validation : `check_placement.py` 0 erreur / 30 avertissements (+ 3 corps
  approximatifs J1↔R11/C9 et R11↔R12) ; DRC sans catégorie nouvelle (316
  violations silk + 213 unconnected — dont +4 attendus sur BIASINV/BIASOUT) ;
  ERC 0 erreur / 3 avertissements (baseline).
- **À faire** : resynchroniser `../mechanical/mockup.scad` (ELEC/ELEC_PINS
  mid-edge ; mapping mockup_y = 22,5 − kicad_y) + régénérer vues/STL/rendus.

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
ERC report (2026-12-15T19:01:52, Encoding UTF8)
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

## Résultat DRC — 0 erreur, 316 avertissements + 213 pads non connectés

État courant — mid-edge électrodes + réseau BIAS (2026-12-15), dans
l'environnement projet (`.kicad_pro` : `min_copper_edge_clearance` 0,075 mm) :

```
** Drc report for sensor-emg-imu.kicad_pcb **
** Created on 2026-12-15T18:59:52 **

** Found 316 DRC violations **
** Found 213 unconnected pads **
** Found 0 Footprint errors **
```

| Type | Nb | Sévérité | Justification |
|------|----|----------|---------------|
| `unconnected_items` | 213 | warning | carte **non routée** (phase suivante) — pads comptés séparément des 316 violations ; dont +4 attendus sur BIASINV/BIASOUT (réseau BIAS) |
| `silk_over_copper` | 169 | warning | ink sur cuivre nu (masque stripé) — bénin, lecture possible |
| `silk_overlap` | 138 | warning | densité : chevauchements d'ink silkscreen entre références voisines |
| `silk_edge_clearance` | 9 | warning | ink de référence tronqué par le bord de carte |

Soit 169 + 138 + 9 = 316 violations silk + 213 items unconnected.
**Aucune catégorie nouvelle vs le baseline Cometa** (347 violations silk) ;
historique : 285 (D20+D25) → 304 (mid-edge, +19 silk : ink J1/C1/C31/R3/R26
déplacés) → 316 (réseau BIAS, +12 silk : ink R11/C9 près de R12/C23/J1 —
bande gauche dense, sans solution propre) ; `items_not_allowed` : 0 grâce au
drapeau `pads allowed` des zones embarquées de U2.

`tools/check_placement.py` : **0 erreur, 30 avertissements** = 26 « corps
approximatifs » silkscreen/fab à juger visuellement (dont J1↔R11/C9 et
R11↔R12 du réseau BIAS — bande gauche dense) + 4 « marge contour faible »
R24/R25 (0,23 mm < 0,3 mm — arbitrage D21 assumé, voir À valider).

**Environnement** : ces chiffres utilisent le `.kicad_pro` projet (edge
clearance 0,075 mm). Avec les clearance par défaut de KiCad (0,5 mm), le DRC
ajoute des `copper_edge_clearance` préexistants (23 sur le re-layout :
composants non déplacés + R24/R25) — carte non routée, à revoir au routage.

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
  globale (LE keep-out officiel sous/autour de l'antenne chip, Raytac §2.3) +
  zone d'alimentation F.Cu. Au rot 0 (antenne vers le bord haut), leurs
  polygones monde : x[26,75 ; 39,15] y[0,3 ; 4,05] (tout-couches) et
  x[30,65 ; 32,25] y[4,1 ; 5,3] (F.Cu).
- Zone carte **redondante** (verrouillée) : bande haute x[27,45 ; 38,45]
  y[0 ; 4,5] avec **deux encoches** pour les pads coins de U2 (pads 1/55,
  x[28,0 ; 28,6] et x[37,3 ; 37,9], y[4,1 ; 4,5] + 0,15 mm de jeu). Le
  packeur traite la bande comme occupée : aucun composant placé dedans.
- U2 orienté rot 0° : l'antenne chip (extrémité −Y locale) pointe vers le
  bord y=0, en bord de carte comme requis.
- **`pads allowed` sur les 2 zones embarquées** : KiCad 10 signalait les
  pastilles GND 1/55 de U2 (à 0,05 mm de la zone tout-couches — géométrie
  propre au footprint Raytac) dans leur propre keep-out au rot 0
  (`items_not_allowed` ×2). Autoriser les pads sur ces 2 zones supprime les
  erreurs sans affaiblir la protection RF (pistes/vias/cuivre restent
  interdits).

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
- **J1/J2 (snaps)** : arbitrage électrodes D25 — J1 (5 ; 20,2), rot 0, au
  **coin bas-gauche** (paire horizontale) ; J2 (39,5 ; 11), rot 90, au
  **milieu du bord droit** (paire verticale), validés par `check_placement.py`
  et synchronisés dans `../mechanical/mockup.scad` ; les pastilles réelles
  (SnapPad φ1,0 mm **provisoire** — le cercle F.Fab r5 du footprint, guidon
  du snap réel 10 mm, déborde du contour au coin J1 et chevauche les corps
  R1/C1) seront validées contre la maquette mécanique en phase 2. Le
  placement intermédiaire D20 « milieu des bords courts » était impossible :
  les pastilles de J1 tombaient sous le TQFP-64 de U1 (bande libre 6,7 mm <
  7 mm requis, toute orientation).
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
- **BIASOUT/BIASINV (U1 broches 63/61) — résolu** : réseau de feedback
  R11 (1 MΩ) ∥ C9 (1,5 nF) ajouté entre BIASINV/BIASOUT (datasheet SBAS499C
  §9.3.2.4.5, Fig. 38 — valeurs typiques TI, **à valider** en revue
  analogique). La v1 n'a pas d'électrode de bias (4 pastilles d'électrode
  seulement) : l'amplificateur de bias reste OFF (CONFIG3 au reset →
  PD_BIAS=0), BIASREF (60) et BIASIN (62) tie-GND, BIASINV (61)/BIASOUT (63)
  terminés par R11∥C9 — état déterministe dans toutes les configurations
  registres. Réseau peuplé mais aucune électrode de pilotage en v1 ; le
  firmware O6 (« prévoit BIAS actif ») doit garder PD_BIAS=0 ou ajouter une
  électrode. Placement : R11 (1,3 ; 7,3) et C9 (1,3 ; 11,0) — bande gauche,
  positions valides les plus proches de U1 (broches 61/63 cernées par les
  courtyards U1/C22/H1).
- **Empreinte U3 (IMU)** : `Bosch_LGA-14_3x2.5mm_P0.5mm` (librairie officielle
  KiCad `Package_LGA`, référencée via le BMI160) retenue pour le LSM6DSO —
  même boîtier LGA-14 2,5×3 mm / pas 0,5 mm ; recouper la numérotation des
  broches (symbole ST vs empreinte Bosch) avant routage.
- **J1/J2 (snaps CH1/CH2) — milieu des bords courts (mandat PicoX)** : J1
  (1,5 ; 11) et J2 (39,5 ; 11), rot 90 — au milieu de chaque bord court,
  miroir l'un de l'autre (commit `cc2e926`) ; pastilles S1P/S1N Ø1 mm, pas
  5 mm. Vérifié : 0 erreur `check_placement.py`, DRC sans catégorie
  nouvelle (tout silkscreen). Reste phase 2 : géométrie de l'ouverture Ø10
  de la face inférieure du boîtier (pastille gel Ø9) et synchronisation du
  mockup (`mockup.scad`).
- **R24/R25 (diviseur FB, marge contour 0,23 mm)** : arbitrage assumé du
  re-layout D20 (pas d'alternative sous U5) ; passe le réglage projet
  (`min_copper_edge_clearance` 0,075 mm) mais sous le standard JLCPCB 0,3 mm
  → à valider fab ou à reculer en routage.
- **C31 (découplage SYS 0,1 µF)** : position (9,5 ; 20,4) héritée du
  re-layout ; à rapprocher de U5/U7 au routage.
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
