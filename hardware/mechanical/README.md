# `mechanical/` — gabarit et boîtier « MyoX »

- **Date** : 2026-12-15
- **Statut** : phase 1 — mockup OpenSCAD synchronisé sur le re-layout KiCad D20
  + mid-edge électrodes (outline 41 × 22 coins R3, électrodes J1/J2 au milieu des
  deux bords courts, U2 antenne vers le bord haut) ; boîtier définitif en phase 6
- **Périmètre** : enveloppe 41 × 23 × 14 mm, pile verticale, blocs-out composants,
  rendus produit Blender

## Fichiers

| Fichier | Rôle |
|---|---|
| `mockup.scad` | source paramétrique de la géométrie (cotes composants = datasheets ; blocs synchronisés sur `sensor-emg-imu.kicad_pcb`) |
| `vue_iso.png` | vue isométrique : coque translucide + pile complète |
| `vue_dessus.png` | vue de dessus du footprint (coque et LiPo masqués) |
| `vue_desous.png` | vue de dessous : pastilles gel Ø9 + pastilles pogo P1–P4 |
| `vue_cote.png` | coupe latérale orthographique (hauteurs de la pile) |
| `rendu_blender.py` | rendus produit EEVEE depuis les STL (3 vues studio) |
| `apercu_blender.py` | ouvre la scène dans la GUI Blender sans rendu (exploration libre) |
| `video_blender.py` | animation 3D : assemblage depuis la vue explosée + turntable 360° (96 frames à 24 fps) |
| `rendus/` | `myox_hero.png`, `myox_dessous.png`, `myox_explose.png`, `myox_video.mp4` |
| `stl/` | STL intermédiaires `myox_{case,pcb,comps,electrodes,lipo}.stl` — **non versionnés** (régénérables) |

## Géométrie (validée 2026-12-15)

- **Coque** : hull de 8 sphères r3,5 → arêtes et coins arrondis (style PicoX) ;
  ouvertures Ø10 dans la face inférieure pour l'accès aux pastilles gel.
- **Électrodes** : pastilles gel Ag/AgCl Ø9 — J1 et J2 au **milieu des deux
  bords courts** : J1 mockup (1,5 ; 11,5), J2 mockup (39,5 ; 11,5)
  (= J1 KiCad (1,5 ; 11) et J2 KiCad (39,5 ; 11) via
  `mockup_y = 22,5 − kicad_y`) ; les pastilles Ø9 débordent du contour (collet
  adhésif, phase 6) ; au milieu du bord court, l'ouverture Ø10 de la face
  inférieure ne chevauche plus les coins arrondis → géométrie à trancher
  phase 2.
- **Pogo de charge** : P1–P4 en F.Cu sous la cellule (voir tensions ci-dessous).
- **Pile verticale** : boîtier bas 1,5 + PCB 1,0 + composants 2,2 (module MDBT50Q) +
  LiPo 4,0 + boîtier haut 1,5 = **10,2 mm** → marge 3,8 mm sous 14 mm.
  Variante « 14 mm incluent les électrodes gel 2,5 mm » : **12,7 mm**, marge 1,3 mm
  → arbitrage phase 6 (cf. `docs/ARCHITECTURE.md` §5.2 « Réserve électrodes »).
- Passives 0402/0805 omis du gabarit (inutiles pour une enveloppe) ; hauteurs des
  blocs = estimations datasheet **à valider** au layout.

## Tensions mécaniques relevées (phase 6)

1. **PCB tangent aux flancs** : le PCB 41 × 22 remplit l'enveloppe 41 × 23 en
   longueur → pas de paroi latérale possible sans dépasser la cible (marge 0 en X,
   0,5 mm en Y).
2. **Pogo sous la LiPo** : P1–P4 en F.Cu, donc le berceau de charge doit
   s'insérer sous la cellule (ou passer en B.Cu / connecteur latéral en phase 6).
3. **LiPo chevauche le module U2** : la cellule 402030 posée au-dessus des
   composants empiète sur l'emprise du MDBT50Q (2,2 mm) → contre-empreinte ou
   collage structurel à trancher au layout.
4. **`boitier()` = hull plein** : le mockup n'a pas de cavité interne — un rendu
   produit opaque ne peut donc jamais montrer l'intérieur (d'où la vue explosée).

## Régénérer les vues OpenSCAD

```sh
# nécessite xvfb (OpenGL headless) ; les -D garde les guillemets internes
xvfb-run -a openscad -o vue_iso.png --imgsize=1600,1200 \
  --camera=20.5,11.5,6,62,0,28,150 --colorscheme=Tomorrow mockup.scad
xvfb-run -a openscad -D 'VUE="cartes"' -o vue_dessus.png --imgsize=1600,1000 \
  --projection=o --camera=20.5,11.5,6,0,0,0,100 --colorscheme=Tomorrow mockup.scad
xvfb-run -a openscad -D 'VUE="cartes"' -o vue_desous.png --imgsize=1600,1000 \
  --projection=o --camera=20.5,11.5,6,180,0,0,100 --colorscheme=Tomorrow mockup.scad
xvfb-run -a openscad -D 'VUE="interieur"' -o vue_cote.png --imgsize=1600,1000 \
  --projection=o --camera=20.5,11.5,5,90,0,0,100 --colorscheme=Tomorrow mockup.scad

# STL intermédiaires pour Blender (non versionnés) — guillemets internes OBLIGATOIRES
for p in case pcb comps electrodes lipo; do
  xvfb-run -a openscad -D "EXPORT=\"$p\"" -o "stl/myox_$p.stl" mockup.scad
done
```

## Régénérer les rendus produit (Blender)

```sh
xvfb-run -a blender -b -P rendu_blender.py   # → rendus/myox_{hero,dessous,explose}.png
```

## Régénérer la vidéo 3D

```sh
xvfb-run -a blender -b -P video_blender.py   # → /tmp/opencode/video/frames/frame_%04d.png
ffmpeg -y -framerate 24 -i frame_%04d.png -c:v libx264 \
    -pix_fmt yuv420p -crf 18 -movflags +faststart rendus/myox_video.mp4
```

Assemblage depuis la vue explosée (40 % premières frames, smoothstep) puis tour
complet avec dolly-in ; les lumières suivent l'azimut de la caméra. Sur cette
machine l'encodage embarqué de Blender est filtré en mode headless (enum
« FFMPEG » inaccessible hors GUI) → ffmpeg externe requis (binaire statique ou
paquetage système) ; `MYOX_N=6` rend 6 frames pour tester le cadrage.

Notes environnement (Blender 5.0.1 headless, testé) :

- **EEVEE uniquement** : Cycles CPU produit des faces noires dans cet environnement
  (llvmpipe) ; Workbench ignore les matériaux.
- **Piège `clip_start`** : la caméra est à ~100 mm du modèle ; le `clip_start` par
  défaut (0,1 m) recoupe la face avant de la coque et la fait « disparaître »
  (symptôme : intérieur visible à travers la coque, dans tous les moteurs).
  Le script pose `clip_start = 0.001`. Si un rendu montre l'intérieur de la
  coque, vérifier ça **en premier**.

## Phase 6 (boîtier)

Parois ~1 mm (shell creux, contrairement au hull plein du mockup), snap électrodes
dans le boîtier bas, berceau pogo de charge, sleeve adhésif ; réutiliser les points
de design Cometa (boîtier fermé, charge inductive en rev B). Trancher les 4 tensions
ci-dessus avant tout outil usiné.
