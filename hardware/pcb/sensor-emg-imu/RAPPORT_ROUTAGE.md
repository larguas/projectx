# Rapport de routage — PCB MyoX (sensor-emg-imu)

État final de la mission de routage (A → Z), décisions D25 à D106.
Remplace `RAPPORT_ROUTAGE_draft.md` (périmé, arrêtait à D43).

> **Révision A.1 (décembre 2026)** : les sections 1–3 décrivent l'état commité
> `e14a18e`. La carte a depuis fait l'objet d'une révision de layout (corridors
> I2C rouverts, IN2N et pont SDA routés) — décisions D107 → D132, état final et
> chiffres mis à jour en **§9**. La carte commitée est désormais la carte A.1.

## 1. État final de la carte

| Élément | Valeur |
|---|---|
| Contour | 41 × 22 mm, coins arrondis r = 3 mm |
| Couches cuivre | 4 : F.Cu / In1.Cu / In2.Cu / B.Cu |
| Empilement | F.Cu 0,035 / prepreg 0,211 / In1.Cu 0,035 / core 0,438 / In2.Cu 0,035 / prepreg 0,211 / B.Cu 0,035 → **1,0 mm** |
| Routage | **1 240 pistes** (signaux 0,20 mm, alimentation 0,25 mm), **179 vias** (pad 0,6 / foret 0,4), 314 pastilles analysées |
| Plan GND | pour 4 couches recréé (D99), zone uuid `93f6d2bd` (pour1), rempli — 54 polygones (F.Cu 30 / B.Cu 6 / In1 8 / In2 10) |
| Netclass Default | clearance **0,127 mm** (JLCPCB 4 couches, D90/D100), largeur 0,25 mm, via 0,6/0,4 |
| Override local | U7 BQ25101 : `(clearance 0.1)` au niveau footprint (D91 — DSBGA pas 0,4 mm, pads 0,25 mm) |
| Keep-out antenne U2 | zone `08b8a531` (4 couches, tout `not_allowed`, encoches de traversée pour pistes, D46) + 2 zones RF imbriquées dans le footprint U2 (`ea652e34`, `3733a02a`) |

Base historique du routage : `board_nudge3` (D67–D79) → réparations chirurgicales → `board_fix4` (D94) → `board_final` (pour GND + commit).

## 2. Vérification — trois oracles indépendants

| Oracle | Résultat |
|---|---|
| `clearance_check.py` (oracle maison, validé au micron, D86–D89) | **0 violation < 0,127** ; minimum global **0,1386 mm** ; 0 chevauchement |
| Mesure de clearance du remplissage GND (bord des polygones vs cuivre non-GND) | minimum **0,2005 mm** ≥ 0,127 requis (marge +0,073) |
| DRC KiCad 10 (`kicad-cli pcb drc --severity-all`, projet clearance 0,127) | **0 clearance / 0 track_width / 0 dangling / 0 hole_clearance / 0 copper_edge** ; 3 unconnected (trous documentés §3) ; 316 silk ; 2 `items_not_allowed` ; 1 `starved_thermal` |

Rappels méthodologiques essentiels :

- **KiCad 10 ne reporte JAMAIS les shorts/chevauchements** (D89, prouvé par oracles) → les shorts sont vérifiés uniquement par `clearance_check.py`.
- **Le DRC KiCad sous-reporte sur carte dense** (D83) → aucun run DRC unique n'est fiable seul ; il est recoupé avec l'oracle maison.
- Identité de géométrie vérifiée entre `board_fix4` et `board_final` : 1 240 pistes + 179 vias strictement identiques (le `SaveBoard` pcbnew ne change que le format, pas la géométrie).

Détail des 319 violations DRC (toutes préexistantes ou documentées, aucune liée au routage lui-même) :

- 316 silk : 169 `silk_over_copper` + 138 `silk_overlap` + 9 `silk_edge_clearance` — identiques à `board_fix4`, cosmétiques (serigraphie), à revoir dans la GUI avant fabrication.
- 2 `items_not_allowed` : deux segments GND F.Cu en x = 39,2 effleurent de 0,05 mm la zone RF imbriquée `3733a02a` (x ≤ 39,15) — préexistant à fix4, net GND, à 0,75 mm du keep-out antenne réel (`08b8a531`, x ≤ 38,45). Laissé tel quel (discipline D80).
- 1 `starved_thermal` : U1.51 (GND, QFN) — 1 spoke au lieu de ≥ 2, car le remplissage est fragmenté près de U1. Précédent assumé : pour1 = 3, pour2 = 3, pour4 = 4 `starved_thermal`.

## 3. Les 3 pastilles unconnected — trous scellés (analyse définitive)

Le net SCL forme **3 îlots** : A = {U2.16 + R19.1} (reliés, piste F.Cu), B = {U3.13}, C = {U8.7}. Aucun via SCL nulle part ; tous les pads SCL sont F.Cu uniquement.

| Trou | Net / pad | Preuve de scellement | Décision |
|---|---|---|---|
| #1/#2 | SCL — U8.7 (20,55 ; 5,8125) | flood-fill exhaustif (queue vide) : poche **216 nœuds F.Cu uniquement** (bbox x[18,45–22,05] y[4,35–6,15]), **0 via légal** (scan complet), U3.13 à 0 nœud < 2 mm ; aucun cuivre SCL à < 3 mm du pad sauf le pad lui-même | **D102 — scellé, définitif** |
| #2 bis | SCL — U3.13 (17,5 ; 9,7375) | BFS complet : poche **86 nœuds F.Cu uniquement** (bbox x[16,95–18,15] y[8,85–10,75]), **0 via légal** à proximité, îlot A inatteignable | **D105 — scellé** |
| #3 | GPIO3 — U1.45 (14,6125 ; 9,45) | poche BFS 78 nœuds ; **borne supérieure rip-up** : même en supprimant complètement la piste GPIO4 bloquante (écart 3,1 µm : d = 0,2239 vs 0,2270 requis), la poche ne s'étend que de 78 → 80 nœuds — scellage structurel (pads QFN pas 0,5, gaps 0,2 < 0,454 requis, via GPIO2 immobile) | **D104 — scellé** |

**Conséquence** : le bus I2C SCL (maître U2 + esclaves U3 IMU LSM6DSO et U8 jauge MAX17048) est **structurellement inconnectable** dans cette géométrie, et GPIO3 (U1.45 ↔ R15.1) aussi. Ces 3 pastilles restent unconnected. *(Correction D122 : les rôles étaient inversés dans une version précédente — la schématique `sensor-emg-imu.kicad_sch` fait de U3 le LSM6DSO (IMU, LGA-14) et de U8 le MAX17048G+ (jauge batterie, TDFN-8).)*

**Pourquoi aucune chirurgie ne peut les fermer** :

- pastilles et vias **immuables** (D80 — seuls les segments sont déplaçables) ;
- les poches sont des labyrinthes F.Cu à gaps < clearance requise, scellés par la géométrie des pads QFN/BGA, pas par une unique piste ;
- la preuve rip-up (borne supérieure théorique) montre que même en libérant toutes les pistes, les poches ne se connectent pas.

**Recommandation de révision** (futur layout, hors périmètre de cette mission) :

- déplacer **L1 / C6 / R10** (réseau autour de U8.7) pour ouvrir le corridor SCL vers U8.7 (D102) ;
- rerouter le corridor GPIO3 U1.45 ↔ R15.1 en plaçant R15 plus tôt dans le flux (la poche est murée par la chaîne GPIO4 + via GPIO2 + labyrinthe U3) ;
- vérifier au DRC + `clearance_check.py` après tout déplacement de pastille.

## 4. Méthodologie de routage (vulgarisée)

1. **Freerouting en mode « rip-up »** : on donne la carte avec tout le cuivre existant *sans* le marquer « intouchable » (`(type protect)` retiré du DSN, D42) — le routeur a le droit de gommer et redessiner. Optimizer désactivé, `-mp 24` (D44–D45).
2. **Itération DRC** : après chaque run, import + DRC KiCad (la vérité terrain, recoupée avec l'oracle maison, D83) ; on ne garde que ce qui améliore le nombre de trous sans créer de violation.
3. **Routeur A* manuel 4 couches** (`exact_router.py`, D96) : modèle Minkowski exact des pads + checks exacts (obstacles gonflés du demi-largeur de clearance, D38) — efficace sur les trous ouverts, en impasse démontrée sur les pads scellés.
4. **Chirurgie manuelle** : déplacement de pistes bloquantes (jamais de vias/pads, D80), vérification par boucle oracle (`clearance_check.py` + DRC).
5. **Fermetures manuelles de trous** (D94–D98) : routage manuel des trous fermés par boucle oracle ; les 3 trous restants ont été caractérisés comme scellés structurellement (§3).
6. **Pour GND après routage** (D25/D99) : recréation de la zone pour1 + remplissage pcbnew ; les keep-outs (antenne U2) sont soustraits automatiquement.

## 5. Historique des décisions (D25 → D106)

### Géométrie et outils (D25–D36)

- **D25** : carte physiquement 4 couches cuivre ; plans GND = pours ajoutés après routage.
- **D26** : rotations de pads absolues (`ROT = lib_rot + fp_rot`), convention `(x cosθ + y sinθ, −x sinθ + y cosθ)` ; géométrie des pads calibrée.
- **D31** : syntaxe KiCad 10 validée pour les importations : via = exactement deux couches, segments avec couche cotée, pas de déclarations globales `(net N …)` ; le parseur KiCad 10 n'accepte qu'une paire de couches par via.
- **D32–D36** : Freerouting conservé pour le routage en masse, abandonné pour les trous restants ; **DRC KiCad seule vérité** ; les « violations » internes de Freerouting sont des faux positifs (override clearance BQ25101 absent du DSN, D36).

### Routeur A* et rip-up (D38–D45)

- **D38/D40/D41/D43** : routeur A* manuel avec obstacles gonflés (modèle DRC exact, D38) ; but = tout cuivre même-net hors îlot (D40) ; Freerouting rip-up reste la voie principale sur pads scellés (D43).
- **D44/D45** : optimizer Freerouting désactivé ; `-mp 24`.

### Keep-out antenne et zones RF (D46–D58)

- **D46** : bande haute keep-out antenne U2 (zone `08b8a531`, 4 couches, tout `not_allowed`) ; traversée par les pistes autorisée uniquement via les encoches du contour.
- **D48–D49** : exclusion de vias 0,625 mm dans la zone RF.
- **D57/D58** : encoche droite élargie puis déclassée ; F.Cu partitionné par doubles colonnes U2.

### Regularisation du routage (D59–D66)

- **D59–D61** : regex de parsing en `\s+` (formats mono ET multi-ligne) ; routeur paramétrable ; import intégral de `board_ripup6.ses`.
- **D62** : 198 pistes élargies de 0,15 → 0,20 mm.
- **D63–D66** : nudges successifs → `board_nudge3` (**0 dangling**).

### Sagas abandonnées et base historique (D67–D79)

- **D67–D79** : rip-up de la zone A abandonné (divergence) ; **base historique = `board_nudge3`**.

### Réparations chirurgicales (D80–D89)

- **D80–D82** : réparation chirurgicale de clearance ; **jamais bouger vias/pads — uniquement pistes** ; modèle distance centreline.
- **D83** : le DRC KiCad sous-reporte sur carte dense — aucun run unique fiable.
- **D84–D88** : pièges Python 3.14 (`re.escape` échappe les `-`) ; rotation horaire positive ; via = cercle r = size/2 sur toutes couches (D86) ; `clearance_check.py` = référence validée au micron ; orientation de pad = `prot` seule (D88).
- **D89** : KiCad 10 ne reporte JAMAIS les shorts → oracle maison obligatoire pour les chevauchements.

### Règles de clearance (D90–D93)

- **D90** : netclass Default clearance 0,2 → **0,127 mm** (JLCPCB 4 couches).
- **D91** : `(clearance X)` au niveau footprint remplace la netclass pour ses pads — U7 BQ25101 DSBGA (pas 0,4 mm, pads 0,25 mm) en clearance 0,1 par design.
- **D92** : epsilon 1e-6 dans l'oracle (les écarts exactement à la règle ne sont pas des violations, comme KiCad).
- **D93** : micro-segments laissés tels quels (dont le stub CHG U7 de 0,0001 mm, inoffensif).

### Fermetures manuelles et carte finale (D94–D101)

- **D94** : trous zone B #1/#2 fermés manuellement → `board_fix4` : 0 violation < 0,127 (min 0,1386), DRC 0 clearance/width/dangling, 3 unconnected, 316 silk.
- **D95** : les 3 trous restants (SCL ×2, GPIO3) = impasses A* confirmées → routage manuel uniquement, boucle oracle.
- **D96–D98** : `exact_router.py` (Minkowski exact + checks exacts) → 0/3 trous routés par A* ; `validate()` sous-report → `diag_path.py` = diagnostic complet ; chemins loose `failpath_*.txt` invalides.
- **D99** : `board_fix4` n'a aucun pour GND → zone `93f6d2bd` (pour1) recréée + re-fill sur la carte finale.
- **D100** : commit final = `.kicad_pro` working avec clearance 0,127.
- **D101** : pcbnew uniquement via `/home/larguema/Applications/AppDir/bin/python3.11` (KiCad 10.0.9) ; le python3 système (3.14) n'a ni pcbnew ni numpy.

### Scellements caractérisés (D102–D106)

- **D102 (définitif)** : trous #1/#2 SCL/U8.7 scellés — flood-fill exhaustif : poche 216 nœuds F.Cu uniquement, 0 via valide, U8.7 infrachable (pads/vias immuables D80). Documentation = limite de layout + recommandation de révision.
- **D104** : trou #3 GPIO3/U1.45 scellé — la borne supérieure rip-up (suppression complète de la piste GPIO4) ne fait passer la poche que de 78 à 80 nœuds : scellage structurel, aucune chirurgie une-piste ne suffit.
- **D105** : U3.13 SCL scellé à son tour — poche 86 nœuds F.Cu uniquement, 0 via légal, îlot A inatteignable. Le bus I2C SCL est inconnectable dans cette géométrie (3 îlots).
- **D106** : pour GND re-fillé avec la clearance par défaut **0,2 mm** de pcbnew (le fichier carte ne porte pas les netclasses — elles vivent dans le `.kicad_pro`) ; conservatif vs 0,127 requis (mesure : 0,2005 mm) ; caractère fragmenté identique à pour1 = limite physique d'une carte aussi dense. `starved_thermal` U1.51 accepté (précédent pour1/2/4).

## 6. Valeurs « à valider »

- **R11 (1 MΩ) ∥ C9 (1,5 nF)** réseau BIAS : valeurs typiques, à valider par mesures sEMG.
- **BIAS v1 sans électrode** : `PD_BIAS = 0` au firmware.
- **U7 BQ25101 DSBGA** : grille du footprint « à valider JLCPCB » (note du footprint, D91).
- **316 avertissements sériagraphie** : à revoir dans la GUI KiCad avant lancement de fabrication (impact électrique nul).
- **Empilement 1,0 mm** : à confronter au choix fabricant (4 couches).

## 7. Limites connues (résumé exécutif)

1. **3 pastilles unconnected** (SCL U8.7, SCL U3.13, GPIO3 U1.45) — scellées structurellement (D102/D104/D105), révision future requise pour le bus I2C et GPIO3. *(Révision A.1, §9 : SCL U8.7 et SDA IMU refermés au routage ; il reste 2 pastilles flottantes documentées — SCL U3.13 (D130, IMU sans horloge → inopérante) et GPIO3 (D120).)*
2. **Remplissage GND fragmenté** — conséquence directe de la densité du routage (1 240 pistes) sous clearance 0,2 mm ; les plans In1/In2 restent les plus continus ; îlots de cuivre conservés (`island_removal_mode 0`, choix pour1).
3. **KiCad 10 ne signale pas les shorts** et son DRC sous-reporte en zone dense — toute validation de cette carte doit passer par `clearance_check.py` (oracle micron) + DRC, jamais l'un seul.
4. **1 `starved_thermal`** (U1.51) et **2 `items_not_allowed`** (0,05 mm, GND, préexistants) — documentés, assumés.

## 8. Reproduire les vérifications

```bash
# DRC KiCad (le projet porte la clearance 0.127 — D100)
cd hardware/pcb/sensor-emg-imu
kicad-cli pcb drc sensor-emg-imu.kicad_pcb --severity-all -o drc.rpt

# remplissage des zones (KiCad 10 uniquement — D101)
/home/larguema/Applications/AppDir/bin/python3.11 -c "
import pcbnew
b = pcbnew.LoadBoard('sensor-emg-imu.kicad_pcb')
pcbnew.ZONE_FILLER(b).Fill([z for z in b.Zones() if z.GetNetname() == 'GND'])
pcbnew.SaveBoard('sensor-emg-imu.kicad_pcb', b)"
```

**Oracle maison (non committé, règle d'hygiène projet)** : `clearance_check.py` vit dans l'environnement de travail du routage. C'est le seul outil qui détecte les **courts-circuits** (KiCad 10 ne les reporte jamais, D89) et le seul fiable en zone dense (le DRC sous-report, D83) : il recalcule toutes les distances piste/via/pastille au micron, avec le modèle Minkowski des pads et l'override `(clearance X)` par footprint. État de référence de cette carte : **minimum global 0,1386 mm ≥ 0,127 requis, 0 violation, 0 chevauchement**. Toute modification de la carte doit être re-vérifiée par DRC **et** oracle avant fabrication.

## 9. Révision A.1 (décembre 2026) — D107 → D132

### 9.1 Contexte

La carte commitée `e14a18e` laissait 3 pastilles unconnected (SCL U8.7↔U3.13,
SDA îlot IMU, GPIO3). Le §3 les qualifiait de scellées structurellement et
recommandait une « révision de layout ». La révision A.1 applique cette
recommandation : déplacement de L1, rip-ups ciblés, re-routage des corridors
ouverts, puis fermeture des trous restants un par un.

### 9.2 Déplacement et rip-ups (D107–D116)

- D107–D115 : stratégie de révision — move L1 (0 ; −0,2), rip-ups O1/O2 SDA,
  IN2N1 In2 ; SANS move C30 (testé, rejeté).
- D116 : recette v3 verrouillée et validée au DRC réel — `board_a1_v3` :
  0 violation clearance/short/courtyard/mask-bridge, 7 trous unconnected.

### 9.3 Pass 1 et fix SYS (D117–D119)

- D117/D118 : pass 1 (exact_router depuis les trous DRC) → 3/4 nets routés
  (SYS×2, îlot A↔U8.7 34 seg + 3 vias) → `board_a1_v3_r1` (5 trous) ;
  IN2N échoué (« start bloqué ») ; `route_a1_p2.sx` REJETÉ (bug routeur
  inter-couches — jamais importé).
- D119 : fix résidu SYS = via-in-pad (21,115 ; 3,765) size 0,6/foret 0,4 net
  SYS dans le pad L1.1 → `board_a1_sysfix` : DRC = 4 unconnected, 0 nouvelle
  violation. Nouvelle base de travail.

### 9.4 GPIO3 déclaré mort (D120)

- D120 : preuve d'infaisabilité GPIO3 (`r15/R15_RESULT.md`) — flood 258 nœuds
  U1.45 vs 975 821 nœuds R15.1, intersection 0 ; scan 9 072 vias = 0 légal ;
  kicad-cli best effort = +2 shorts GPIO3↔SDA. GPIO3 reste flottant, documenté.

### 9.5 Diagnostics et topologie (D121–D124)

- D121 : diagnostics Round 5 (r5a/r5b, fineflood custom) NON fiables —
  oracle kicad-cli à chaque étape.
- D122 : étiquettes U3/U8 inversées dans les docs — la schématique (source de
  vérité) donne U3 = LSM6DSO (IMU, LGA-14), U8 = MAX17048G+ (jauge batterie,
  TDFN-8). §3 corrigé.
- D123 : SCL IMU (U3.13) présumée scellée — scan vias 0 légal, A* épuisé
  400 001 expansions. (Révisée par D126/D130 — voir ci-dessous.)
- D124 : topologie I2C cartographiée (`net_dump`) — SDA îlot E complet
  (U2.19 maître + U8.8 jauge + R20.1 pull-up) ; seul U3.14 (IMU SDA) isolé.
  L'IMU U3 était déconnectée des deux lignes I2C.

### 9.6 IN2N — recette T2b (D125–D127)

- D125 : recette T2b appliquée — 17 segments In2 w=0,25 depuis le stub libre
  (13,9668 ; 8,3866) jusqu'au via E existant (17,892 ; 4,461), ~6,3 mm,
  générés par `gen_in2n_sx.py` → `board_a1_in2n`.
- D126 : découverte — le couloir x=17,60 est LIBRE (le routage SCL du pass 1
  contourne par la droite : via (21,825 ; 3,225) → In1 → (29,025 ; 15,675)) ;
  le via obstacle « projeté (15,05 ; 6,95) » de la recette n'existait pas.
- D127 : DRC `board_a1_in2n` (v1) = IN2N connecté mais 1 violation clearance
  0,1155 < 0,127 (segment (17,30 ; 5,20)→(17,65 ; 5,05) In2 vs nœud ALRT
  (17,6373 ; 5,4531)). Redessin du tracé sous le nœud ALRT
  ((17,30 ; 5,05)→(17,60 ; 4,80)→(17,85 ; 4,58)→via E), pré-contrôle
  géométrique = marge 0,1397 mm → `board_a1_in2n_v2` : DRC = 3 unconnected
  (SCL IMU, SDA IMU, GPIO3), 0 violation clearance/courtyard/short.

### 9.7 Pont SDA (D129) et piège multi-lignes (D128)

- D129 : pont SDA îlot O (U3.14 IMU) ↔ îlot E (bus U2.19+U8.8+R20.1) routé
  par exact_router (A*, 12 segments F.Cu w=0,2, 0 via) entre les extrémités
  libres (15,6464 ; 7,7742) et (17,6346 ; 7,12) → `board_a1_sda` :
  DRC = 2 unconnected (SCL U3.13, GPIO3), 0 violation ; oracle micron
  `clearance_check` = 0 paire < 0,127, minimum global 0,1287 (paire existante
  pass 1 DRDY↔via SCL). `track_dangling` 4 → 2.
- D128 : **piège majeur** — exact_router (et `clearance_check`) parsent
  segments/vias avec des regex mono-ligne ; sur une carte au format canonique
  multi-lignes (sortie pcbnew `SaveBoard`), ils ignorent SILENCIEusement
  pistes et vias (seuls les pads sont chargés). Tout routage exact_router doit
  partir d'une carte normalisée mono-ligne (`normalize_oneline.py`) ; sinon
  faux positifs (chemins traversant le cuivre existant). Détecté via expansion
  counts identiques sur deux boards différents ; le pont SDA a survécu car sa
  fenêtre était réellement libre (validé au DRC + oracle).

### 9.8 SCL IMU U3.13 — verdict final : flottant (D130)

Triple preuve indépendante :

1. A* complet (exact_router, EX_MAXEXP=2 000 000) sur `board_a1_sda_filled_1l`
   normalisée (314 pads / 1 312 pistes / 183 vias chargés — source mono-ligne
   conforme D128) : le tas A* est vidé à **658 775 expansions** (pas le cap) —
   la composante connexe libre entière a été explorée, U3.13 jamais atteinte ;
2. flood cuivre (D105) : U3.13 dans une poche de 86 nœuds scellée ;
3. scan vias (D123) : 0 position légale.

Les fichiers `scl_a1.sx` / v2 (27 segments) = rebut D128 (faux « succès » du
routeur sur carte multi-lignes), jamais importés.

**Conséquence fonctionnelle** : l'IMU U3 (LSM6DSO) n'a pas d'horloge SCL →
**inopérante sur cette révision** (note banc + « à valider » §9.10).
Précédent documenté : GPIO3 (D120).

### 9.9 Restauration `.kicad_pro`, fill et rip-ups finaux (D131–D132)

- D131 : le `.kicad_pro` du repo avait été rétrogradé 0,127 → 0,2 dans
  l'arbre de travail (session GUI périmée, fichier verrouillé `.lck`) —
  restauration à HEAD (0,127, D90). Tous les DRC de la révision ont utilisé
  `board.kicad_pro` == HEAD.
- D132 : le fill de `board_a1_sda_filled` donnait une marge GND→cuivre non-GND
  de 0,1275 mm (vs 0,2005 commité). Enquête : re-fill de la carte COMMITÉE avec
  le même outil dans le répertoire de travail → 0,1275 ; dans un répertoire
  isolé (sans `.kicad_pro`) → 0,2005 exactement. Mécanisme : le filler KiCad
  hérite du clearance netclass du `.kicad_pro` sibling (0,127, D90) et retombe
  sur le défaut 0,2 sans projet. Ni dégradation de la carte ni bug de routage.
  **Décision** : le fill final A.1 est refait en répertoire isolé → marge
  **0,2005 mm**, cohérente avec la référence D106.
- Rip-ups finaux : les 2 `track_dangling` SYS restants
  ((22,3625 ; 4,25)→(22,8625 ; 3,75) et (18,4375 ; 3,8)→(18,8875 ; 4,25),
  F.Cu) sont des stubs d'un segment chacun, bout libre ↔ via SYS
  (22,8625 ; 3,75, déjà relié au cuivre In2) / pad U5.6. Rip-up chirurgical
  des 2 segments (1 312 → 1 310 pistes) ; DRC confirme : `track_dangling`
  2 → 0, aucune nouvelle violation.

### 9.10 État final A.1

| Élément | Valeur |
|---|---|
| Carte livrée | `sensor-emg-imu.kicad_pcb` (= `board_a1_final` : recette v3 + pass 1 + fix SYS via-in-pad + IN2N T2b v2 + pont SDA + rip-ups stubs, fill isolé D132) |
| Comptages | **1 310 pistes / 183 vias** / 314 pastilles ; zone GND 4 couches re-fillée |
| Oracle micron | minimum global **0,1287 mm** ≥ 0,127 requis ; **0 paire < 0,127** ; 0 chevauchement |
| Fill GND | marge GND→cuivre non-GND = **0,2005 mm** (référence D106 restaurée) |
| DRC kicad-cli | 318 violations = 168 `silk_over_copper` + 138 `silk_overlap` + 9 `silk_edge_clearance` + 2 `items_not_allowed` + 1 `starved_thermal` (U1.51, accepté) + 2 `unconnected_items` ; **`track_dangling` 0** ; 0 violation clearance/courtyard/short/mask-bridge |
| Identity géométrique | pistes/vias identiques avant/après fill (1 310/183) — le `SaveBoard` pcbnew ne change que le format |

Les 2 unconnected assumés (pastilles flottantes documentées) :

1. **SCL** : U8.7 (20,55 ; 5,8125) ↔ U3.13 (17,5 ; 9,7375) — D130 ; IMU sans
   horloge → inopérante sur cette révision ;
2. **GPIO3** : R15.1 (9,11 ; 4,58) ↔ U1.45 (14,6125 ; 9,45) — D120.

À valider au banc (ajouts à §6) : impact du move L1 (0 ; −0,2) et de IN2N1
rerouté sur les mesures sEMG ; comportement IMU inopérante (pas d'horloge) ;
pastilles flottantes SCL U3.13 / GPIO3 (préuves D120/D130).
