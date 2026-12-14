// Mockup gabarit capteur « MyoX » — enveloppe 41 × 23 × 14 mm
//
// - Date    : 2026-12-14
// - Statut  : phase 1 — blocs-out des composants (cotes datasheets, voir
//             ARCHITECTURE.md §5.2). Le boîtier définitif est la phase 6.
// - Usage   : openscad -o vue.png --imgsize=1600,1200 --camera=... mockup.scad
//
// Origine : coin inférieur-gauche. X = longueur (41), Y = largeur (23), Z = hauteur (14).
// Pile depuis le bas : boîtier bas + électrodes → PCB + composants → LiPo → boîtier haut.

// ---- Paramètres gabarit (mm) ----
L = 41;      // longueur
W = 23;      // largeur
H = 14;      // hauteur cible
PAROI = 1.0; // paroi boîtier (hypothèse, à valider phase 6)

// ---- Pile verticale (mm) — ARCHITECTURE.md §5.2 ----
H_BOITIER_BAS = 1.5;   // boîtier bas + électrodes
H_PCB         = 1.0;   // PCB 4 couches (hypothèse)
H_COMP_MAX    = 2.2;   // composant le plus haut = module MDBT50Q
H_LIPO        = 4.0;   // cellule format 402030
H_BOITIER_HAUT = 1.5;  // boîtier haut

Z_PCB      = H_BOITIER_BAS;
Z_COMP     = Z_PCB + H_PCB;              // surface haute du PCB
Z_COMP_TOP = Z_COMP + H_COMP_MAX;        // sommet des composants
Z_LIPO     = Z_COMP_TOP;                 // cellule posée au-dessus des composants
Z_TOP      = Z_LIPO + H_LIPO;            // sommet du boîtier haut
HAUTEUR_STACK = Z_TOP + H_BOITIER_HAUT;  // ~10,2–11,2 mm

// ---- Composants (L × l × H, cotes §5.2) ----
MOD   = [15.5, 10.5, 2.2];  // Raytac MDBT50Q-1MV2
ADS   = [12.0, 12.0, 1.4];  // ADS1299 emprise TQFP-64
NAND  = [8.0,  6.0,  0.75]; // GD5F4GQ6UE WSON-8
IMU   = [3.0,  2.5,  0.83]; // LSM6DSO LGA-14
PWR   = [10.0, 8.0,  1.2];  // boost + LDO + chargeur + jauge + passifs (estimation)
LIPO  = [30.0, 20.0, 4.0];  // format 402030 (L × l × H)

PCB_L = 41; PCB_W = 22;     // PCB 41 × 22 (marge 0,5 mm par côté dans le boîtier)

// Positions 2D (coin inférieur-gauche de chaque bloc, sur le PCB) — esquisse
// phase 1, l'layout KiCad tranchera. Antenne du module en bord haut (X = L).
POS_MOD  = [25.2,                  (PCB_W - MOD[1]) / 2];  // antenne en bord X = 41
POS_ADS  = [2,                     (PCB_W - ADS[1]) / 2];
POS_NAND = [16, 2];
POS_IMU  = [16, 10];
POS_PWR  = [15, 13];

$fn = 48;

// Vues partielles : openscad -D MASQUER_HAUT=true -D MASQUER_LIPO=true ...
MASQUER_HAUT = false;
MASQUER_LIPO = false;

module envelope(alpha = 0.15) {
    color("gray", alpha)
    difference() {
        cube([L, W, H]);
        translate([PAROI, PAROI, PAROI])
            cube([L - 2*PAROI, W - 2*PAROI, H]); // creux (aperçu only)
    }
}

module boitiers_bas() {
    color("lightblue", 0.35) cube([L, W, H_BOITIER_BAS]);                 // bas
}

module boitiers_haut() {
    color("lightblue", 0.30)
        translate([0, 0, Z_TOP]) cube([L, W, H_BOITIER_HAUT]);            // haut
}

module electrodes() {
    // 2 pastilles gel Ag/AgCl (~Ø10 mm, 2,5 mm) sous le boîtier bas — variante
    // « les 14 mm incluent le gel » : total 13,7 mm, marge 0,3 mm (phase 6).
    for (y = [6, 17])
        color("silver", 0.8)
            translate([10, y, -2.5]) cylinder(d = 10, h = 2.5);
}

module pcb() {
    color("darkgreen")
        translate([0, (W - PCB_W) / 2, Z_PCB]) cube([PCB_L, PCB_W, H_PCB]);
}

module composants() {
    color("goldenrod") translate([POS_MOD[0],  POS_MOD[1]  + (W-PCB_W)/2, Z_COMP]) cube(MOD);
    color("gray")      translate([POS_ADS[0],  POS_ADS[1]  + (W-PCB_W)/2, Z_COMP]) cube(ADS);
    color("black")     translate([POS_NAND[0], POS_NAND[1] + (W-PCB_W)/2, Z_COMP]) cube(NAND);
    color("blue")      translate([POS_IMU[0],  POS_IMU[1]  + (W-PCB_W)/2, Z_COMP]) cube(IMU);
    color("orange")    translate([POS_PWR[0],  POS_PWR[1]  + (W-PCB_W)/2, Z_COMP]) cube(PWR);
}

module lipo() {
    // Cellule au-dessus des composants : la zone module (2,2 mm) est sous la
    // cellule → contre-empreinte/collage à trancher au layout (interférence
    // signalée en rouge sous la cellule).
    color("gray", 0.9)
        translate([(L - LIPO[0]) / 2, (W - LIPO[1]) / 2, Z_LIPO]) cube(LIPO);
    // zone d'interférence potentielle : module sous la cellule
    intersection() {
        translate([POS_MOD[0], POS_MOD[1] + (W-PCB_W)/2, Z_LIPO - 0.01]) cube(MOD);
        translate([(L - LIPO[0]) / 2, (W - LIPO[1]) / 2, Z_LIPO - 0.02]) cube([LIPO[0], LIPO[1], 0.05]);
    }
    color("red")
        translate([POS_MOD[0], POS_MOD[1] + (W-PCB_W)/2, Z_LIPO])
            cube([MOD[0], MOD[1], 0.05]);
}

module antenne_keepout() {
    // Zone keep-out antenne : bord droit de la carte (module en bord haut)
    color("red", 0.25)
        translate([L - 6, 0, Z_COMP]) cube([6, W, H_COMP_MAX]);
}

module stack() {
    if (!MASQUER_HAUT) boitiers_haut();
    boitiers_bas();
    electrodes();
    pcb();
    composants();
    if (!MASQUER_LIPO) lipo();
    antenne_keepout();
    if (!MASQUER_HAUT) envelope();
}

stack();

echo(str("Hauteur pile = ", HAUTEUR_STACK, " mm  (cible ", H, " mm, marge ", H - HAUTEUR_STACK, " mm)"));
echo(str("Avec pastilles gel 2,5 mm : ", HAUTEUR_STACK + 2.5, " mm (marge ", H - HAUTEUR_STACK - 2.5, " mm)"));
