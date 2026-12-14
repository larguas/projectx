# `mechanical/` — gabarit et boîtier « MyoX »

- **Date** : 2026-12-14
- **Statut** : phase 1 — mockup OpenSCAD du gabarit ; boîtier définitif en phase 6
- **Périmètre** : enveloppe 41 × 23 × 14 mm, pile verticale, blocs-out composants

## Fichiers

| Fichier | Rôle |
|---|---|
| `mockup.scad` | source paramétrique (cotes composants = datasheets, cf. `docs/ARCHITECTURE.md` §5.2) |
| `vue_iso.png` | vue isométrique : pile complète + enveloppe |
| `vue_cote.png` | coupe latérale orthographique (hauteurs) |
| `vue_dessus.png` | vue de dessus du footprint 2D (boîtier haut et LiPo masqués) |

## Résultat (2026-12-14)

- Pile verticale : boîtier bas 1,5 + PCB 1,0 + composants 2,2 (module MDBT50Q) +
  LiPo 4,0 + boîtier haut 1,5 = **10,2 mm** → marge **3,8 mm** sous 14 mm.
- Variante « les 14 mm incluent les pastilles gel 2,5 mm » : **12,7 mm**, marge 1,3 mm
  → arbitrage phase 6 (cf. ARCHITECTURE.md §5.2 « Réserve électrodes »).
- Footprint 2D : ~60 % de la surface PCB occupée (cf. §5.2) ; antenne du module en
  bord de carte (zone keep-out marquée en rouge).
- Point soulevé par le mockup : la cellule (30 × 20) posée au-dessus des composants
  chevauche le module (2,2 mm) → **contre-empreinte ou collage structurel à trancher
  au layout** (zone rouge sous la cellule dans `vue_iso.png`).

## Rendu

```sh
# nécessite xvfb (OpenGL headless)
xvfb-run -a openscad -o vue_iso.png --imgsize=1600,1200 \
  --camera=20.5,11.5,6,62,0,28,150 --colorscheme=Tomorrow mockup.scad
xvfb-run -a openscad -D MASQUER_HAUT=true -D MASQUER_LIPO=true -o vue_dessus.png \
  --imgsize=1600,1000 --projection=o --camera=20.5,11.5,6,0,0,0,100 \
  --colorscheme=Tomorrow mockup.scad
```

## Phase 6 (boîtier)

Parois ~1 mm, snap électrodes dans le boîtier bas, pogo de charge, sleeve adhésif ;
réutiliser les points de design Cometa (boîtier fermé, charge inductive en rev B).
