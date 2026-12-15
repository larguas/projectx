# Comment vérifier le PCB sans être électronicien

Guide de vérification du layout `sensor-emg-imu` destiné à un développeur
**sans compétence électronique**. Principe : on ne « juge » pas le design à
l'œil — on s'appuie sur des **outils qui rendent un verdict binaire**
(niveau 1), sur un **audit de traçabilité** des données du schéma (niveau 2),
et sur un **gate physique** avant fabrication (niveau 3). Chaque niveau a des
limites assumées, énoncées explicitement.

- **Date** : 2026-12-15 — état validé : ERC 0 erreur, DRC 0 erreur,
  `check_placement.py` 0 erreur.
- Prérequis environnement (voir `README.md` §Environnement) :

  ```bash
  export PATH="$HOME/.local/bin:$PATH"
  export TMPDIR="$HOME/tmp-kicad"
  cd hardware/pcb/sensor-emg-imu
  ```

## Niveau 1 — Les outils automatisés (verdict binaire, ~5 min)

Ce sont les trois commandes à rejouer après **chaque** modification. Toutes
rendent un verdict : 0 erreur ou N erreurs. Pas d'interprétation nécessaire.

### 1.1 ERC — règles électriques du schéma

```bash
kicad-cli sch erc --severity-all sensor-emg-imu.kicad_sch -o "$TMPDIR/erc.rpt"
grep -E "ERC messages" "$TMPDIR/erc.rpt"
```

- **Attendu** : `3 Errors 0 ... Warnings 3` — les 3 warnings `pin_to_pin`
  viennent du drapeau `PWR_FLAG` sur +3V0 (structurel, bénin ; justification
  complète dans `README.md` §Résultat ERC).
- **Échec** : toute `Error` = le schéma est électriquement faux (broche de
  sortie sur sortie, entrée non alimentée…). Ne pas continuer.
- **Limite** : l'ERC ne connaît que les *types de broches déclarés dans les
  symboles*. Si le symbole est mal dessiné, l'ERC est aveugle — d'où le niveau 2.

### 1.2 DRC — règles de conception de la carte

```bash
kicad-cli pcb drc sensor-emg-imu.kicad_pcb --format report \
    --severity-all --units mm -o "$TMPDIR/drc.rpt"
grep -E "Found" "$TMPDIR/drc.rpt"
```

- **Attendu aujourd'hui** (carte non routée) :

  ```
  ** Found 347 DRC violations **      ← silk uniquement (voir tableau README)
  ** Found 209 unconnected pads **    ← carte non routée
  ** Found 0 Footprint errors **
  ```

  tous en `warning`, justifiés par la densité 41 × 22 mm et l'absence de
  routage (détail par type dans `README.md` §Résultat DRC).
- **Ce qui compte** : aucune violation en `error`. Toute erreur d'espacement
  cuivre (shorts, pads qui se touchent, marqueurs violets dans la GUI)
  remonte en `error`. **0 erreur DRC = aucun short possible entre nets
  différents.**
- **Limite** : le DRC ne voit **que le cuivre** (pads/pistes/vias/zones). Il
  ignore les corps physiques des composants, l'accessibilité des pastilles de
  charge, et tout ce qui est mécanique. D'où 1.3.

### 1.3 check_placement.py — ce que le DRC ne voit pas

```bash
python3 tools/check_placement.py
```

- **Attendu** : `Bilan : 0 erreur(s), 36 avertissement(s)` — les 36
  avertissements sont des « corps approximatifs » (bounding boxes
  silkscreen/fab qui se chevauchent) à juger visuellement, pas des erreurs.
- Vérifie : pads dans le contour, keep-outs d'antenne, **accès pogo P1–P4**
  (≥ 0,5 mm), clearances inter-pads, courtyards, chevauchement de corps.
- Code retour 0/1 → scriptable en pré-commit.
- **Limite** : proxy géométrique sur les *pads* ; le corps physique d'un
  composant posé au-dessus d'une pastille reste à juger visuellement.

### 1.4 Test fil de fer (wire test) de la netlist

Le dernier contrôle « gratuit » : comparer la netlist exportée à ce qu'on
croit. Utile pour attraper un fil oublié entre deux révisions du schéma.

```bash
kicad-cli sch export netlist sensor-emg-imu.kicad_sch -o "$TMPDIR/myox.net"
# ex. : lister les nets d'alimentation et leurs pads
grep -A6 '(net ' "$TMPDIR/myox.net" | head -40
```

Vérifier à la main, net par net, que chaque rail (+3V0, +AVDD, SYS, VBUS)
contient bien **tous** les composants attendus (cf. `README.md` §Arbre
d'alimentation). Un net alim qui n'a qu'un seul pad = composant oublié.

## Niveau 2 — Audit de traçabilité (demi-journée, la vraie valeur)

Là où se cachent les bugs que **aucun** outil ne voit : données fausses mais
cohérentes entre elles. Méthode : pour chaque composant, repartir de la
**datasheet** (pas du schéma) et recroiser.

### 2.1 BOM ↔ datasheets

Pour chaque référence de `../docs/BOM.md` :

1. **Référence exacte** commandable (préfixe fabricant inclus) — une
   résistance « 10k » sans tolérance ni boîtier n'est pas commandable.
2. **Boîtier/empreinte** : la datasheet donne les cotes du *corps* ; le
   land pattern doit correspondre au boîtier **réel** commandé (pas à une
   variante du même silicium).
3. **Numérotation des broches** : symbole ↔ empreinte ↔ datasheet doivent
   coïncider. Piège classique : deux fournisseurs numérotent les broches
   différemment pour le même boîtier.

### 2.2 Cas réels capturés sur ce projet (à ne pas reproduire)

Ces trois bugs ont été **attrapés et corrigés** — ils illustrent ce que le
niveau 2 chasse :

| Bug | Symptôme | Attrapé par |
|---|---|---|
| Pads largeur/hauteur **inversés** sur un footprint | courts-circuits entre broches adjacentes | DRC : violations de clearance à 0,115 mm |
| **C27 posé sur les pastilles pogo** P4 (même net GND !) | broche du berceau de charge physiquement inaccessible | règle pogo de `check_placement.py` — *le DRC ne voyait rien, même net* |
| Symbole IMU ST vs empreinte Bosch | broches SDO/SA0 potentiellement permutées au routage | audit 2.1.3 (numérotation à recroiser — **encore ouvert**, cf. README §À valider) |

Le cas C27 est la leçon clé : **« pas de short au DRC » ne veut pas dire
« carte valide »**. Un corps physique peut rendre un contact inutilisable
sans qu'aucun net ne se courte.

### 2.3 Audit des nets (schéma ↔ attentes firmware)

- Chaque net nommé dans la « Map GPIO » du README (§À valider) existe-t-il
  dans la netlist, sur la bonne broche du module ?
- Les straps (CONFIG3, PD_REFBUF, PS…) sont-ils reliés à l'état logique
  voulu (0 ou 1), pas laissés flottants ?
- Les diviseurs de mesure (VBAT_SENS ÷2 via R27/R28) : rapport exact recalculé
  depuis les valeurs BOM, pas depuis le schéma.

### 2.4 Points ouverts connus (audit à faire avant routage)

Reprendre la liste `README.md` §À valider — en particulier : feedback
BIASOUT/BIASINV absent (R11+C9), numérotation broches U3, footprint BT1 sans
empreinte, `unconnected_items` à repasser en **error** avant libération.

## Niveau 3 — Gate physique (avant commande de PCB)

Quand le routage sera fait (phase ultérieure), trois gates non négociables :

1. **Revue par un tier compétent** (le « porteur » du projet) — le layout est
   relu avant commande (guard ring AFE, routage analogique µV).
2. **Prototype low-cost** : JLCPCB 4 couches ≈ quelques dizaines d'€. Un
   prototype raté coûte 30 € ; une erreur détectée après assemblage du
   premier lot coûte 10× plus.
3. **Banc de test instrumenté** au premier board reçu, dans l'ordre :
   continuités → tensions des rails (+3V0, +AVDD, SYS) → consommation au
   repos → signaux analogiques. Jamais « alimenter et voir ».

## Table de référence rapide

| Commande | Verdict attendu | Ce qu'elle attrape | Ce qu'elle N'attrape pas |
|---|---|---|---|
| `kicad-cli sch erc` | 0 erreur | shorts logiques broches, alim non pilotée | symboles mal dessinés, valeurs fausses |
| `kicad-cli pcb drc` | 0 erreur | shorts cuivre, pads hors carte | corps physiques, accessibilité |
| `tools/check_placement.py` | code retour 0 | keep-out antenne, accès pogo, courtyards | corps réels 3D au-dessus des pads |
| netlist grep | rails complets | net oublié, composant orphelin | routage |
| audit datasheets | — | erreurs de données | — (méthode humaine) |

## Red flags — arrêter et demander de l'aide

- Un outil rend « 0 erreur » mais **vous** avez un doute : le doute prime.
- Toute modification de footprint importé d'une lib externe (le DRC ne valide
  pas la fidélité du land pattern à la datasheet).
- Toute « solution » qui consiste à baisser une sévérité DRC/ERC au lieu de
  corriger — les sévérités du `.kicad_pro` sont documentées dans le README,
  chaque abaissement exige la même justification.
- Net d'alimentation avec un seul pad, ou net signal sans destinataire.
