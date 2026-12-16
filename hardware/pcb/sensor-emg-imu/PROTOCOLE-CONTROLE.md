# Protocole de contrôle indépendant — PCB MyoX (sensor-emg-imu)

Destiné à un **auditeur externe (IA ou humain)** qui doit vérifier le livrable
sans lui faire confiance. Principe : **ne rien croire sur parole** — chaque
affirmation du `RAPPORT_ROUTAGE.md` est recalculée depuis l'état commité du
repo, avec des commandes exactes et des critères de verdict binaires.

- **Livrable audité** : commit `60cf811` (**révision A.1**,
  `feat(hardware): révision A.1 du PCB MyoX — corridors I2C rouverts`) sur
  `main` de `larguas/projectx`. Les sections 1–3 du rapport décrivent l'état
  antérieur `e14a18e` ; l'état A.1 courant est en §9 du rapport.
- **Fichiers audités** : `hardware/pcb/sensor-emg-imu/sensor-emg-imu.kicad_pcb`,
  `…kicad_pro`, `RAPPORT_ROUTAGE.md`.
- **Règle absolue de l'audit** : lecture seule. Si une violation est trouvée,
  la **signaler**, jamais la corriger soi-même, jamais committer.

## 1. Prérequis environnement

```bash
export PATH="$HOME/.local/bin:$PATH"        # kicad-cli (KiCad 10.0.9)
export TMPDIR="$HOME/tmp-kicad"
PY311=/home/larguema/Applications/AppDir/bin/python3.11   # pcbnew (D101)
ROUTE=/tmp/opencode/route                    # environnement de travail du routage
```

Outils d'audit (dans `$ROUTE`, **non committés** au repo — règle d'hygiène
projet ; empreintes SHA-256 attendues, 16 premiers caractères) :

| Outil | sha256 (16) | Rôle |
|---|---|---|
| `clearance_check.py` | `78bfc7078d052575` | oracle clearance/shorts (seule vérité, D89) |
| `normalize_oneline.py` | `884e9c67abd88fda` | convertit le format multi-lignes commité en mono-ligne (format attendu par l'oracle) |
| `fill_clearance.py` | `38982d4011e81b53` | mesure la distance min entre le remplissage GND et le cuivre non-GND |

Vérifier les empreintes avant usage : `sha256sum $ROUTE/clearance_check.py …`.
Si un outil est absent → voir §6 (repli).

## 2. Contrôles

Chaque contrôle : commande → résultat attendu → verdict. Un contrôle échoue
dès que le résultat diffère de l'attendu.

### C1 — Intégrité git

```bash
cd /home/larguema/projectx
git fetch origin main && git rev-parse main origin/main
git merge-base --is-ancestor 60cf811 HEAD && echo ancestor-OK
git show --stat 60cf811 | head -8
git status --short
```

Attendu : `main` == `origin/main` ; `60cf811` (révision A.1) est ancêtre de
HEAD et contient exactement 2 fichiers (`sensor-emg-imu.kicad_pcb` et
`RAPPORT_ROUTAGE.md`) ; `git status` ne montre que les résidus autorisés non
commités (`.kicad_prl` modifié, `RAPPORT.matin.md`, `stl/`, `*.rpt`, `*.lck`).
**Toute autre modification tracked = ÉCHEC.**

### C2 — Intégrité et comptages du fichier carte

```bash
cd hardware/pcb/sensor-emg-imu
grep -c "(segment" sensor-emg-imu.kicad_pcb                      # attendu : 1310
grep -cE '^[[:space:]]*\(via$' sensor-emg-imu.kicad_pcb          # attendu : 183
grep -c "(filled_polygon" sensor-emg-imu.kicad_pcb               # attendu : 54
for u in 93f6d2bd 08b8a531 ea652e34 3733a02a; do
  grep -c "$u" sensor-emg-imu.kicad_pcb; done                    # 4 × 1
```

Attendu : 1310 segments, 183 vias, 54 polygones remplis, les 4 UUID de zone
(présents une fois chacun) : `93f6d2bd` = pour GND, `08b8a531` = keep-out
antenne, `ea652e34`/`3733a02a` = keep-outs RF imbriqués dans U2.

Chargement par le vrai parseur KiCad (fichier non corrompu pour la GUI) :

```bash
$PY311 -c "
import pcbnew
b = pcbnew.LoadBoard('sensor-emg-imu.kicad_pcb')
t = list(b.GetTracks())
print(sum(1 for x in t if x.GetClass()=='PCB_TRACK'),
      sum(1 for x in t if x.GetClass()=='PCB_VIA'),
      sum(1 for z in b.Zones() if z.GetNetname()=='GND'))"
```

Attendu : `1310 183 1` (aucune erreur levée).

### C3 — Oracle clearance/shorts (le contrôle critique)

Le fichier commité est au format multi-lignes ; l'oracle attend du mono-ligne.
Normaliser d'abord (copie jetable, ne pas modifier le repo) :

```bash
mkdir -p /tmp/audit-myox
python3 $ROUTE/normalize_oneline.py \
  hardware/pcb/sensor-emg-imu/sensor-emg-imu.kicad_pcb /tmp/audit-myox/committed_1l.kicad_pcb
# attendu : « segments mono-ligne : 1310 », « vias mono-ligne : 183 »,
#           « restants multi-ligne : 0/0 »
python3 $ROUTE/clearance_check.py /tmp/audit-myox/committed_1l.kicad_pcb 0.13 0.127
```

Attendu (état de référence du livrable — révision A.1) :

```
tracks=1310 vias=183 pads=314
GLOBAL MIN clearance = 0.1287 mm
  Trk[DRDY](28.779,15.146)->(34.104,15.146) In1.Cu  ||  Via[SCL](29.025,15.675)
MIN PAIRE VIOLEE (d < req) = 1000000000.0000 mm
  None
paires violant leur req : 0   (dont chevauchements <=0 : 0)
  nb paires < 0.127: 0
```

Critères binaires : `tracks=1310 vias=183 pads=314` ; **0 paire violant**
`req = 0,127` ; **0 chevauchement ≤ 0** ; minimum global ≥ 0,1287 (paire
existante du pass 1 : piste DRDY In1 ↔ via SCL — marge +0,0017 mm, D129).

⚠️ **Ce contrôle est obligatoire et non substituable** : KiCad 10 ne reporte
JAMAIS les shorts/chevauchements (décision D89, prouvée par oracles) et son DRC
sous-report en zone dense (D83). Un audit limité au DRC ne peut PAS exclure
des shorts.

### C4 — Clearance du remplissage GND

```bash
python3 $ROUTE/fill_clearance.py hardware/pcb/sensor-emg-imu/sensor-emg-imu.kicad_pcb
```

Attendu : `DISTANCE MIN fill -> cuivre non-GND = 0.2005 mm` (valeur ≥ 0,127
requise — le remplissage utilise la clearance par défaut 0,2 mm de pcbnew,
conservative ; décisions D106/D132 : le fill A.1 a été refait en répertoire
isolé, sans `.kicad_pro` sibling, pour garantir cette valeur). Critère
binaire : minimum ≥ 0,127.

### C5 — DRC KiCad sur la paire commitée (carte + pro du repo)

Toujours dans un répertoire vierge, avec les fichiers **commités** :

```bash
mkdir -p /tmp/audit-myox/drc && cd /tmp/audit-myox/drc
git -C /home/larguema/projectx show 60cf811:hardware/pcb/sensor-emg-imu/sensor-emg-imu.kicad_pcb > sensor-emg-imu.kicad_pcb
git -C /home/larguema/projectx show HEAD:hardware/pcb/sensor-emg-imu/sensor-emg-imu.kicad_pro > sensor-emg-imu.kicad_pro
kicad-cli pcb drc sensor-emg-imu.kicad_pcb --severity-all -o drc.rpt
grep -oE "\[[a-z_]+\]" drc.rpt | sort | uniq -c
```

Attendu (répartition exacte, 318 violations + 2 unconnected — révision A.1) :

```
168 [silk_over_copper]    138 [silk_overlap]      9 [silk_edge_clearance]
  2 [items_not_allowed]     1 [starved_thermal]     2 [unconnected_items]
```

Et **0** des catégories : `clearance`, `track_width`, `track_dangling`,
`hole_clearance`, `copper_edge`, `shorting_items`, `unconnected` hors les
2 ci-dessous. Les 2 unconnected doivent être exactement :

- U8.7 [SCL] (20,55 ; 5,8125) ↔ U3.13 [SCL] (17,5 ; 9,7375) — D130 :
  inaccessible, triple preuve (A* complet 658 775 expansions tas vidé +
  flood D105 + scan vias D123). **L'IMU U3 est sans horloge → inopérante
  sur cette révision** (limite fonctionnelle assumée, pas un bug corrigeable).
- R15.1 [GPIO3] (9,11 ; 4,58) ↔ U1.45 [GPIO3] (14,6125 ; 9,45) — D120 :
  preuves flood (intersection nœuds 0) + scan 9 072 vias (0 légal).

⚠️ Ces 2 éléments sont des **limites de layout documentées et assumées**
(rapport §9.8/§9.10), pas des régressions : ne pas les signaler comme
« à corriger » sans révision de placement. Les trous SCL U8.7 / SDA IMU de
l'état e14a18e sont, eux, **refermés** par la révision A.1 (rapport §9).

### C6 — Règles du projet (.kicad_pro)

```bash
python3 -c "
import json; d = json.load(open('sensor-emg-imu.kicad_pro'))
c = d['net_settings']['classes'][0]
print(c['clearance'], c['track_width'], c['via_diameter'], c['via_drill'])"
```

Attendu : `0.127 0.25 0.6 0.4` (clearance JLCPCB 4 couches, D90/D100).

### C7 — Cohérence rapport ↔ réalité

Vérifier dans `RAPPORT_ROUTAGE.md` que les chiffres cités (§9, état final A.1)
correspondent aux mesures C2–C6 : 1 310 pistes / 183 vias / 314 pastilles ;
min 0,1287 ; fill 0,2005 ; 318+2 DRC avec la répartition C5 ; empilement
1,0 mm (`0.035×4 + 0.211×2 + 0.438`) ; contour 41 × 22 mm ; clearance 0,127.
Tout écart entre le rapport et les mesures = ÉCHEC (le rapport ment ou la
carte a changé).

### C8 — Empilement et contour (recalcul indépendant)

```bash
python3 - << 'EOF'
import re
txt = open('sensor-emg-imu.kicad_pcb', encoding='utf-8').read()
st = re.search(r'\(stackup(.*?)\n\t\t\)', txt, re.S).group(1)
th = [float(t) for t in re.findall(r'\(type "(?:copper|prepreg|core)"\)\s*\(thickness ([-\d.]+)\)', st)]
print('couches:', th, 'total:', round(sum(th), 3))
lines = re.findall(r'\(gr_line[^)]*\(start ([-\d.]+) ([-\d.]+)\)[^)]*\(end ([-\d.]+) ([-\d.]+)\)', txt)
xs = [float(v) for l in lines for v in (l[0], l[2])]
ys = [float(v) for l in lines for v in (l[1], l[3])]
print('contour x:', min(xs), max(xs), ' y:', min(ys), max(ys))
EOF
```

Attendu : 7 entrées diélectrique/cuivre, total **1.0 mm** ; contour
x ∈ [0, 41], y ∈ [0, 22] (coins arrondis r = 3 hors `gr_line`).

## 3. Verdict global

| Contrôle | Critère binaire |
|---|---|
| C1 git | main == origin ; 60cf811 ancêtre de HEAD ; rien d'autre de tracked-modifié |
| C2 carte | 1310 / 183 / 54 / 4 UUID ; LoadBoard `1310 183 1` |
| C3 oracle | 0 violation < 0,127 ; 0 chevauchement ; min 0,1287 |
| C4 fill | min ≥ 0,127 (référence 0,2005) |
| C5 DRC | 318+2 avec la répartition exacte ; 0 clearance/width/dangling |
| C6 pro | 0.127 / 0.25 / 0.6 / 0.4 |
| C7 rapport | chiffres du rapport == mesures |
| C8 géométrie | 1.0 mm ; 41 × 22 mm |

**Les 8 PASS = livrable conforme**, dans les limites documentées du §4.
Un seul FAIL = livrable non conforme, signaler avec la sortie brute.

## 4. Limites assumées du design (ne pas confondre avec des bugs)

1. **2 pastilles unconnected** (révision A.1) — SCL U8.7↔U3.13 et GPIO3
   U1.45↔R15.1 — poches F.Cu scellées structurellement. Preuves : D130
   (A* complet 658 775 expansions, tas vidé ; flood D105 ; scan vias D123)
   et D120 (flood + 9 072 vias scannés). **L'IMU U3 (LSM6DSO) est sans
   horloge SCL → inopérante sur cette révision** : limite fonctionnelle
   assumée, à revalider au banc. Les trous SCL U8.7 et SDA IMU de l'état
   e14a18e sont refermés par le routage A.1 (rapport §9). Ce n'est pas une
   erreur de routage corrigeable par nudging (D80 : pastilles/vias immuables).
2. **315 avertissements sériagraphie** — cosmétiques, existants avant routage.
3. **2 `items_not_allowed`** — segments GND effleurant de 0,05 mm une zone RF
   imbriquée (x = 39,2 vs 39,15), préexistants, net GND, hors antenne réelle.
4. **1 `starved_thermal`** (U1.51) — précédent : 3 à 4 sur les états de pour
   antérieurs acceptés (pour1/pour2/pour4).
5. **Remplissage GND fragmenté** — conséquence directe de la densité
   (1 310 pistes) sous clearance 0,2 mm ; îlots conservés
   (`island_removal_mode 0`, choix pour1, D106/D132).

## 5. Ce que l'auditeur ne doit PAS faire

- Modifier `sensor-emg-imu.kicad_pcb` / `.kicad_pro` / le rapport (lecture seule).
- Commiter ou pusher quoi que ce soit.
- « Réparer » les 2 unconnected en nudging des pistes : les poches sont
  scellées structurellement (D80 : pastilles/vias immuables ; preuves
  D120/D130, triple preuve pour U3.13).
- Conclure « pas de shorts » sur la seule base du DRC (D89).

## 6. Repli si l'environnement de routage est absent

Si `$ROUTE` n'existe pas (machine différente, `/tmp` vidé) :

1. **C3 dégradable** : `normalize_oneline.py` est reconstruisable — c'est une
   regex qui replie chaque bloc `(segment\n\t\t(start …)…\n\t)` et
   `(via\n\t\t(at …)…\n\t)` en une ligne mono-ligne avec les attributs
   `(start) (end) (width) (layer) (net) (uuid)` dans cet ordre. Sans
   `clearance_check.py`, l'audit **ne peut pas exclure les shorts** : le
   verdict doit alors être « CONFORME (partiel) — shorts non vérifiables,
   oracle indisponible ».
2. **C4 dégradable** : sonder le remplissage via pcbnew
   (`ZONE.HitTestFilledArea`) autour d'échantillons de pistes non-GND ; ou
   déclarer le contrôle non exécutable.
3. C1, C2, C5, C6, C7, C8 restent exécutable partout (git + kicad-cli + python3).

## 7. Références

- `RAPPORT_ROUTAGE.md` (même dossier) : historique complet des décisions
  D25→D106 (état e14a18e) puis **D107→D132 (révision A.1, §9)** — preuves,
  limites, état final.
- `../COMMENT-VERIFIER-LE-PCB.md` : guide de vérification pour développeur
  non électronicien (niveaux 1–3).
- Décisions citées : D80 (pads/vias immuables), D83 (DRC sous-report),
  D89 (KiCad 10 ne reporte pas les shorts), D90/D100 (clearance 0,127),
  D99/D106 (pour GND), D101 (pcbnew AppDir), D102/D104/D105 (trous scellés
  de l'état e14a18e), D120 (GPIO3 mort), D128 (piège multi-lignes),
  D130 (SCL U3.13 flottant), D132 (fill en répertoire isolé).
