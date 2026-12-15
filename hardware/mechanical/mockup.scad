// Mockup gabarit capteur « MyoX » — style Cometa PicoX / Callibri
//
// - Date    : 2026-12-15
// - Statut  : phase 1 — boîtier arrondi + blocs composants SYNCHRONISÉS sur le
//             re-layout KiCad D20 + mid-edge électrodes (cf. hardware/pcb/README.md :
//             check_placement 0 erreur ; DRC sans catégorie neuve vs baseline).
//             Boîtier définitif = phase 6.
// - Usage   : xvfb-run openscad -o vue.png --imgsize=1600,1200 --camera=... mockup.scad
//             -D VUE="complete"|"interieur"|"cartes"                    (scène affichée)
//             -D EXPORT="scene"|"case"|"pcb"|"comps"|"electrodes"|"lipo" (STL pour Blender)
//
// Repères : origine = coin inf.-gauche du boîtier ; X = longueur (41), Y = largeur (23).
// Mapping PCB → mockup : mockup_x = kicad_x ; mockup_y = 22,5 − kicad_y (vue côté
// peau) — J1 (1,5 ; 11) → (1,5 ; 11,5) et J2 (39,5 ; 11) → (39,5 ; 11,5), électrodes
// au milieu des deux bords courts (cf. hardware/pcb/README.md).
// Pile verticale : boîtier bas + électrodes → PCB + composants → LiPo → boîtier haut.

// ---- Paramètres gabarit (mm) ----
L = 41;            // longueur boîtier (cible PicoX)
W = 23;            // largeur boîtier
H_CIBLE = 14;      // hauteur cible (PicoX 41 × 23 × 14)
R_BOITIER = 3.5;   // rayon coins boîtier — le PCB (R3) reste tangent aux flancs
R_PCB = 3;         // rayon coins PCB (Edge.Cuts : 4 traits + 4 arcs)

// ---- Pile verticale (mm) — ARCHITECTURE.md §5.2 ----
H_BOITIER_BAS  = 1.5;   // boîtier bas + électrodes
H_PCB          = 1.0;   // PCB 4 couches (hypothèse)
H_COMP_MAX     = 2.2;   // composant le plus haut = module MDBT50Q
H_LIPO         = 4.0;   // cellule format 402030
H_BOITIER_HAUT = 1.5;   // boîtier haut

Z_PCB   = H_BOITIER_BAS;           // 1,5 — face inférieure du PCB
Z_COMP  = Z_PCB + H_PCB;           // 2,5 — surface haute du PCB
Z_LIPO  = Z_COMP + H_COMP_MAX;     // 4,7 — cellule posée au-dessus des composants
Z_TOP   = Z_LIPO + H_LIPO;         // 8,7
H_STACK = Z_TOP + H_BOITIER_HAUT;  // 10,2

// ---- PCB (Edge.Cuts : 41 × 22, coins R3) ----
PCB_L = 41; PCB_W = 22;
PCB_DX = 0; PCB_DY = 0.5;
// Marge 0,5 mm en Y mais 0 en X : le PCB 41 × 22 remplit l'enveloppe 41 × 23 →
// flancs tangents, boîtier à parois latérales impossible sans dépasser la cible
// (tension à trancher phase 6 — cf. README hardware/mechanical).

function KY(y) = 22.5 - y;   // kicad_y → mockup_y (vue côté peau)

// ---- Blocs composants — extrait du .kicad_pcb le 2026-12-15 ----
// [ref, x_kicad, y_kicad, sx, sy, h, couleur] — sx/sy = emprise monde après
// rotation du footprint ; h = estimation datasheet À VALIDER. Les passives
// 0402/0805 sont omis (trop petits pour un gabarit d'enveloppe). Si le
// placement KiCad change, resynchroniser (dump des empreintes via
// hardware/pcb/sensor-emg-imu/tools/check_placement.py).
BLOCS = [
    ["U1",   8.95, 11.70, 10.0, 10.0, 1.40, "gray"],      // ADS1299 LQFP-64 (AFE)
    ["U2",  32.95,  8.05, 10.2, 11.3, 2.20, "silver"],    // MDBT50Q-1MV2 nRF52840 rot 0, antenne vers le bord haut (emprise pads)
    ["U3",  17.50, 10.75,  3.0,  2.5, 0.83, "#333333"],   // LSM6DSO LGA-14 (IMU)
    ["U4",  20.00, 17.00,  8.0,  6.0, 0.75, "black"],     // GD5F4GQ6UE WSON-8 (NAND 256 Mo)
    ["U5",  17.00,  2.80,  3.0,  3.0, 0.90, "black"],     // TPS61200 VSON-10 (boost +AVDD)
    ["U6",  24.00,  2.80,  2.9,  1.6, 1.10, "black"],     // TPS7A02 SOT-23-5 (LDO +3V0)
    ["U7",  37.52, 17.55,  0.9,  1.6, 0.60, "black"],     // BQ25101 DSBGA-6 (chargeur, rot 90)
    ["U8",  20.80,  6.80,  2.0,  2.0, 0.75, "black"],     // MAX17048 TDFN-8 (gauge)
    ["U9",  38.90, 20.00, 1.25,  2.0, 0.90, "#2244aa"],   // NTC 103AT 0805 (TS, rot 90)
    ["L1",  20.68,  2.67,  1.6,  3.2, 1.20, "#b87333"],   // inductance boost 2,2 µH 1206 (rot 90)
    ["C10", 23.18, 11.40, 1.6,  3.2, 1.60, "#c8a165"],    // VCAP 100 µF 1206 (rot 90)
    ["C27", 12.75, 20.15, 2.0, 1.25, 1.25, "#c8a165"],    // bulk +AVDD 10 µF 0805 (déplacé des coins pogo)
    ["D1",  16.47, 21.07, 1.6,  1.2, 0.60, "black"],      // TVS SOD-882
];

// ---- Électrodes et contacts (coords mockup) ----
GEL_D = 9;      // Ø pastille gel Ag/AgCl — déborde du contour (collet adhésif, phase 6)
GEL_H = 2.5;    // épaisseur gel
ELEC = [[1.5, 11.5], [39.5, 11.5]];  // J1 / J2 — milieu des deux bords courts
ELEC_PINS = [[1.5, 9.0], [1.5, 14.0],  // snaps J1 bord gauche (paire verticale pas 5,0)
             [39.5, 9.0], [39.5, 14.0]]; // et J2 bord droit (paire verticale pas 5,0)
POGO = [[26.5, 2.3], [29.5, 2.3], [32.5, 2.3], [35.5, 2.3]];  // P1–P4 — F.Cu !
// → accès berceau de charge sous la cellule : à trancher phase 6 (README).

LIPO_S   = [30, 20, 4];                          // cellule 402030 (L × l × H)
LIPO_POS = [(L - LIPO_S[0]) / 2, (W - LIPO_S[1]) / 2, Z_LIPO];

$fn = 32;

// VUE   : "complete" = tout (boîtier translucide) ; "interieur" = sans boîtier ;
//         "cartes"   = sans boîtier ni cellule (lecture du placement).
// EXPORT : "scene" pour l'affichage/rendu OpenSCAD ; sinon STL d'une pièce
//          (case / pcb / comps / electrodes / lipo) pour le rendu Blender
//          (rendu_blender.py).
VUE = "complete";
EXPORT = "scene";

module pcb_shape() {
    hull() for (p = [[R_PCB, R_PCB], [PCB_L - R_PCB, R_PCB],
                     [R_PCB, PCB_W - R_PCB], [PCB_L - R_PCB, PCB_W - R_PCB]])
        translate(p) circle(r = R_PCB);
}

module pcb() {
    color("darkgreen")
        translate([PCB_DX, PCB_DY, Z_PCB])
            difference() {
                linear_extrude(H_PCB) pcb_shape();
                // trou de montage H1 : kicad (2,5 ; 2,5) → mockup (2,5 ; 20,0)
                translate([2.5 - PCB_DX, 20.0 - PCB_DY, -1])
                    cylinder(d = 2.1, h = H_PCB + 2);
            }
}

module blocs() {
    for (b = BLOCS)
        color(b[6])
            translate([b[1] - b[3] / 2, KY(b[2]) - b[4] / 2, Z_COMP])
                cube([b[3], b[4], b[5]]);
}

module contacts() {
    // snaps électrodes J1/J2 + pastilles pogo P1–P4 (côté composants, F.Cu)
    color("silver") for (p = ELEC_PINS)
        translate([p[0], p[1], Z_COMP]) cylinder(d = 1.0, h = 0.4);
    color("gold") for (p = POGO)
        translate([p[0], p[1], Z_COMP]) cylinder(d = 1.6, h = 0.5);
}

module electrodes() {
    // pastilles gel Ag/AgCl sous le boîtier bas — milieu des deux bords courts
    color("silver") for (p = ELEC)
        translate([p[0], p[1], -GEL_H]) cylinder(d = GEL_D, h = GEL_H);
}

module lipo() {
    // cellule au-dessus des composants : la zone module (2,2 mm) est sous la
    // cellule → contre-empreinte/collage à trancher phase 6 (interférence en rouge)
    color("gainsboro", 0.95) translate(LIPO_POS) cube(LIPO_S);
    // module U2 : mockup x[27,85 ; 38,05] y[8,8 ; 20,1] ∩ cellule x[5,5 ; 35,5] y[1,5 ; 21,5]
    color("red", 0.55)
        translate([27.85, 8.8, Z_LIPO - 0.05]) cube([35.5 - 27.85, 20.1 - 8.8, 0.1]);
}

module keepout_antenne() {
    // zone carte kicad x[27,45 ; 38,45] y[0 ; 4,5] → mockup x[27,45 ; 38,45] y[18 ; 22,5]
    color("red", 0.22)
        translate([27.45, 18, Z_COMP]) cube([11, 4.5, H_COMP_MAX]);
}

module boitier(alpha) {
    // coque enveloppe : hull de 8 sphères → arêtes entièrement arrondies R3,5
    // (style Callibri) ; ouvertures Ø10 pour les électrodes dans le bas
    color([0.93, 0.93, 0.95], alpha)
        difference() {
            hull() for (x = [R_BOITIER, L - R_BOITIER],
                        y = [R_BOITIER, W - R_BOITIER],
                        z = [R_BOITIER, H_STACK - R_BOITIER])
                translate([x, y, z]) sphere(r = R_BOITIER);
            for (p = ELEC)
                translate([p[0], p[1], -1]) cylinder(d = GEL_D + 1, h = 6);
        }
}

module marquage() {
    // marquage quasi affleurant (relief 0,04 mm : lisible de dessus, invisible
    // de profil — pas de trait flottant dans les vues orthographiques)
    color("#555555")
        translate([L / 2, W / 2, H_STACK - 0.01])
            linear_extrude(0.05)
                text("MyoX", size = 4, halign = "center", valign = "center");
}

// ---- Scène ----
if (EXPORT == "scene") {
    if (VUE == "complete") boitier(0.15);
    pcb();
    blocs();
    contacts();
    if (VUE == "cartes") {
        electrodes();
    } else {
        lipo();
        keepout_antenne();
        electrodes();
    }
    if (VUE == "complete") marquage();
} else if (EXPORT == "case") {
    boitier(1);
} else if (EXPORT == "pcb") {
    pcb();
} else if (EXPORT == "comps") {
    blocs();
} else if (EXPORT == "electrodes") {
    electrodes();
    contacts();
} else if (EXPORT == "lipo") {
    lipo();
}

echo(str("Hauteur pile = ", H_STACK, " mm  (cible ", H_CIBLE, " mm, marge ", H_CIBLE - H_STACK, " mm)"));
echo(str("Avec pastilles gel ", GEL_H, " mm : ", H_STACK + GEL_H, " mm (marge ", H_CIBLE - H_STACK - GEL_H, " mm)"));
echo(str("Tension parois : PCB ", PCB_L, " × ", PCB_W, " dans boîtier ", L, " × ", W, " → flancs tangents (phase 6)"));
