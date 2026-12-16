# Protocole de contrôle indépendant — PCB MyoX (sensor-emg-imu)

Destiné à un **auditeur externe (IA ou humain)** qui doit vérifier le livrable
sans lui faire confiance. Principe : **ne rien croire sur parole** — chaque
affirmation du `RAPPORT_ROUTAGE.md` est recalculée depuis l'état commité du
repo, avec des commandes exactes et des critères de verdict binaires.

- **Livrable audité** : commit `e14a18e` (`feat(hardware): carte MyoX routée…`)
  sur `main` de `larguas/projectx`.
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
git show --stat e14a18e | head -8
git status --short
```

Attendu : `main` == `origin/main` == `e14a18e…` ; le commit contient exactement
3 fichiers (`RAPPORT_ROUTAGE.md` créé, `.kicad_pcb` et `.kicad_pro` modifiés) ;
`git status` ne montre que les résidus autorisés non commités
(`.kicad_prl` modifié, `RAPPORT.matin.md`, `stl/`, `*.rpt`, `*.lck`).
**Toute autre modification tracked = ÉCHEC.**

### C2 — Intégrité et comptages du fichier carte

```bash
cd hardware/pcb/sensor-emg-imu
grep -c "(segment" sensor-emg-imu.kicad_pcb                      # attendu : 1240
grep -cE '^[[:space:]]*\(via$' sensor-emg-imu.kicad_pcb          # attendu : 179
grep -c "(filled_polygon" sensor-emg-imu.kicad_pcb               # attendu : 54
for u in 93f6d2bd 08b8a531 ea652e34 3733a02a; do
  grep -c "$u" sensor-emg-imu.kicad_pcb; done                    # 4 × 1
```

Attendu : 1240 segments, 179 vias, 54 polygones remplis, les 4 UUID de zone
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

Attendu : `1240 179 1` (aucune erreur levée).

### C3 — Oracle clearance/shorts (le contrôle critique)

Le fichier commité est au format multi-lignes ; l'oracle attend du mono-ligne.
Normaliser d'abord (copie jetable, ne pas modifier le repo) :

```bash
mkdir -p /tmp/audit-myox
python3 $ROUTE/normalize_oneline.py \
  hardware/pcb/sensor-emg-imu/sensor-emg-imu.kicad_pcb /tmp/audit-myox/committed_1l.kicad_pcb
# attendu : « segments mono-ligne : 1240 », « vias mono-ligne : 179 »,
#           « restants multi-ligne : 0/0 »
python3 $ROUTE/clearance_check.py /tmp/audit-myox/committed_1l.kicad_pcb 0.13 0.127
```

Attendu (état de référence du livrable) :

```
tracks=1240 vias=179 pads=314
GLOBAL MIN clearance = 0.1386 mm
  Trk[DRDY](20.499,14.850)->(20.977,14.850) In1.Cu  ||  Trk[MISO](21.092,15.214)->(21.295,15.010) In1.Cu
MIN PAIRE VIOLEE (d < req) = 1000000000.0000 mm
  None
paires violant leur req : 0   (dont chevauchements <=0 : 0)
```

Critères binaires : `tracks=1240 vias=179 pads=314` ; **0 paire violant**
`req = 0,127` ; **0 chevauchement ≤ 0** ; minimum global ≥ 0,1386.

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
conservative ; décision D106). Critère binaire : minimum ≥ 0,127.

### C5 — DRC KiCad sur la paire commitée (carte + pro du repo)

Toujours dans un répertoire vierge, avec les fichiers **commités** :

```bash
mkdir -p /tmp/audit-myox/drc && cd /tmp/audit-myox/drc
git -C /home/larguema/projectx show e14a18e:hardware/pcb/sensor-emg-imu/sensor-emg-imu.kicad_pcb > sensor-emg-imu.kicad_pcb
git -C /home/larguema/projectx show e14a18e:hardware/pcb/sensor-emg-imu/sensor-emg-imu.kicad_pro > sensor-emg-imu.kicad_pro
kicad-cli pcb drc sensor-emg-imu.kicad_pcb --severity-all -o drc.rpt
grep -oE "\[[a-z_]+\]" drc.rpt | sort | uniq -c
```

Attendu (répartition exacte, 319 violations + 3 unconnected) :

```
169 [silk_over_copper]    138 [silk_overlap]      9 [silk_edge_clearance]
  2 [items_not_allowed]     1 [starved_thermal]     3 [unconnected_items]
```

Et **0** des catégories : `clearance`, `track_width`, `dangling`,
`hole_clearance`, `copper_edge`, `shorting_items`, `unconnected` hors les
3 ci-dessous. Les 3 unconnected doivent être exactement :

- U8.7 [SCL] ↔ U3.13 [SCL] — poche scellée (D102/D105)
- piste SCL U2.16 ↔ U8.7 [SCL] — idem
- R15.1 [GPIO3] ↔ U1.45 [GPIO3] — poche scellée (D104)

⚠️ Ces 3 éléments sont des **limites de layout documentées et assumées**
(rapport §3), pas des régressions : ne pas les signaler comme « à corriger »
sans révision de placement (recommandation : déplacer L1/C6/R10).

### C6 — Règles du projet (.kicad_pro)

```bash
python3 -c "
import json; d = json.load(open('sensor-emg-imu.kicad_pro'))
c = d['net_settings']['classes'][0]
print(c['clearance'], c['track_width'], c['via_diameter'], c['via_drill'])"
```

Attendu : `0.127 0.25 0.6 0.4` (clearance JLCPCB 4 couches, D90/D100).

### C7 — Cohérence rapport ↔ réalité

Vérifier dans `RAPPORT_ROUTAGE.md` que les chiffres cités correspondent aux
mesures C2–C6 : 1 240 pistes / 179 vias / 314 pastilles ; min 0,1386 ; fill
0,2005 ; 319+3 DRC avec la répartition C5 ; empilement 1,0 mm
(`0.035×4 + 0.211×2 + 0.438`) ; contour 41 × 22 mm ; clearance 0,127.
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
| C1 git | main == origin == e14a18e ; rien d'autre de tracked-modifié |
| C2 carte | 1240 / 179 / 54 / 4 UUID ; LoadBoard `1240 179 1` |
| C3 oracle | 0 violation < 0,127 ; 0 chevauchement ; min 0,1386 |
| C4 fill | min ≥ 0,127 (référence 0,2005) |
| C5 DRC | 319+3 avec la répartition exacte ; 0 clearance/width/dangling |
| C6 pro | 0.127 / 0.25 / 0.6 / 0.4 |
| C7 rapport | chiffres du rapport == mesures |
| C8 géométrie | 1.0 mm ; 41 × 22 mm |

**Les 8 PASS = livrable conforme**, dans les limites documentées du §4.
Un seul FAIL = livrable non conforme, signaler avec la sortie brute.

## 4. Limites assumées du design (ne pas confondre avec des bugs)

1. **3 pastilles unconnected** (SCL U8.7/U3.13, GPIO3 U1.45) — poches F.Cu
   scellées structurellement, preuves flood-fill/BFS + borne supérieure rip-up
   dans le rapport §3 (D102/D104/D105). Révision de layout requise pour le
   bus I2C ; ce n'est pas une erreur de routage corrigeable par nudging.
2. **316 avertissements sériagraphie** — cosmétiques, existants avant routage.
3. **2 `items_not_allowed`** — segments GND effleurant de 0,05 mm une zone RF
   imbriquée (x = 39,2 vs 39,15), préexistants, net GND, hors antenne réelle.
4. **1 `starved_thermal`** (U1.51) — précédent : 3 à 4 sur les états de pour
   antérieurs acceptés (pour1/pour2/pour4).
5. **Remplissage GND fragmenté** — conséquence directe de la densité
   (1 240 pistes) sous clearance 0,2 mm ; îlots conservés
   (`island_removal_mode 0`, choix pour1, D106).

## 5. Ce que l'auditeur ne doit PAS faire

- Modifier `sensor-emg-imu.kicad_pcb` / `.kicad_pro` / le rapport (lecture seule).
- Commiter ou pusher quoi que ce soit.
- « Réparer » les 3 unconnected en nudging des pistes : les poches sont
  scellées structurellement (D80 : pastilles/vias immuables ; preuves D102/D104/D105).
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
  D25→D106, preuves de scellement, limites.
- `../COMMENT-VERIFIER-LE-PCB.md` : guide de vérification pour développeur
  non électronicien (niveaux 1–3).
- Décisions citées : D80 (pads/vias immuables), D83 (DRC sous-report),
  D89 (KiCad 10 ne reporte pas les shorts), D90/D100 (clearance 0,127),
  D99/D106 (pour GND), D101 (pcbnew AppDir), D102/D104/D105 (trous scellés).
