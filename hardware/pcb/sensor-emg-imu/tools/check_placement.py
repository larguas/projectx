#!/usr/bin/env python3
"""check_placement.py — vérification géométrique du placement MyoX.

Complète le DRC KiCad (qui ne voit que les clearances cuivre et les pads
« unconnected ») en contrôlant ce que le DRC ne couvre pas :

  1. contour    : chaque pad est-il à l'intérieur du board (rect arrondi) ?
  2. keep-outs  : aucun pad d'un AUTRE composant dans les zones interdites
                  (les zones imbriquées dans un footprint sont exemptées pour
                  les pads de CE footprint — comportement KiCad) ;
  3. accès pogo : tout pad d'un AUTRE composant à ≥ 0,5 mm des pastilles
                  P1–P4 (MyoX_PogoPad_D1.6) — un corps posé sur une pastille
                  rend la broche du berceau inaccessible, MÊME sur le même net
                  (cas réel corrigé le 2026-12-15 : C27↔P4.1, tous deux GND) ;
  4. clearance  : distance mini entre pads de nets DIFFÉRENTS (paramétrable) ;
  5. courtyards : pas de chevauchement entre courtyards (F/B.CrtYd), comme le
                  DRC KiCad « courtyards_overlap » ; bbox exactes ici car tous
                  les CrtYd de cette carte sont des rectangles axe-aligned ;
  6. corps      : chevauchement approximatif des empreintes (avertissement) ;
  7. résumé     : contour Edge.Cuts (rectangle vs rect arrondi) + zones.

La règle pogo est un PROXY sur les pads (le corps physique au-dessus d'une
pastille est à juger visuellement) ; marge réglable via --pogo-margin.

Tout se lit dans le .kicad_pcb seul (pads inline, pas besoin des libs).
Convention de rotation KiCad vérifiée contre les zones du footprint Raytac
(wx = lx·cosθ + ly·sinθ ; wy = −lx·sinθ + ly·cosθ, θ en degrés).

Usage :
  python3 tools/check_placement.py [--pcb CHEMIN] [--length 41] [--width 22]
                                   [--radius 3] [--clearance 0.2] [--edge-min 0.3]
                                   [--pogo-margin 0.5] [--propose REF X Y]

Codes retour : 0 = aucune erreur, 1 = erreurs présentes.
"""

from __future__ import annotations

import argparse
import math
import re
import sys
from pathlib import Path

# --------------------------------------------------------------------------
# Parsing du .kicad_pcb (s-expressions ; pads en coords locales, zones en
# coords monde déjà transformées par KiCad)
# --------------------------------------------------------------------------

RE_QUOTED = re.compile(r'"[^"]*"')
RE_FOOTPRINT = re.compile(r'^\(footprint "([^"]+)"')
RE_ZONE = re.compile(r'^\(zone\b')
RE_AT = re.compile(r'^\(at ([-\d.]+) ([-\d.]+)(?: ([-\d.]+))?\)$')
RE_LAYER = re.compile(r'^\(layer "([^"]+)"\)$')
RE_PROP_REF = re.compile(r'^\(property "Reference" "([^"]+)"')
RE_PROP_VAL = re.compile(r'^\(property "Value" "([^"]+)"')
RE_PAD_OPEN = re.compile(r'^\(pad "([^"]*)" (smd|thru_hole|np_thru_hole|edge) (\w+)')
RE_PAD_AT = re.compile(r'^\(at ([-\d.]+) ([-\d.]+)(?: ([-\d.]+))?\)$')
RE_PAD_SIZE = re.compile(r'^\(size ([-\d.]+) ([-\d.]+)\)$')
RE_PAD_NET = re.compile(r'^\(net "([^"]+)"\)')
RE_GR = re.compile(r'^\(gr_(line|arc)\b')
RE_PT = re.compile(r'^\((start|mid|end) ([-\d.]+) ([-\d.]+)\)')
RE_EDGECUTS = re.compile(r'^\(layer "Edge\.Cuts"\)')
RE_XY = re.compile(r'\(xy ([-\d.]+) ([-\d.]+)\)')
RE_KO_ITEM = re.compile(r'^\((tracks|vias|pads|copperpour|footprint_patterns) (\w+)\)')
# primitives graphiques d'empreinte (courtyards) — variantes non ancrées pour
# analyser les items KiCad 10 tenus sur une seule ligne
RE_FP_PRIM = re.compile(r'^\((fp_rect|fp_line|fp_circle|fp_arc)\b')
RE_PT_ANY = re.compile(r'\((start|mid|end) ([-\d.]+) ([-\d.]+)\)')
RE_CENTER = re.compile(r'\(center ([-\d.]+) ([-\d.]+)\)')
RE_RADIUS = re.compile(r'\(radius ([-\d.]+)\)')
RE_LAYER_ANY = re.compile(r'\(layer "([^"]+)"\)')


class Pad:
    __slots__ = ("ref", "num", "net", "x", "y", "w", "h")

    def __init__(self, ref, num, net, x, y, w, h):
        self.ref, self.num, self.net = ref, num, net
        self.x, self.y, self.w, self.h = x, y, w, h

    def corners(self):
        return [(self.x - self.w / 2, self.y - self.h / 2),
                (self.x + self.w / 2, self.y - self.h / 2),
                (self.x + self.w / 2, self.y + self.h / 2),
                (self.x - self.w / 2, self.y + self.h / 2)]

    def bbox(self):
        return (self.x - self.w / 2, self.y - self.h / 2,
                self.x + self.w / 2, self.y + self.h / 2)


class Footprint:
    def __init__(self, name, x, y, rot, layer):
        self.name, self.x, self.y, self.rot, self.layer = name, x, y, rot, layer
        self.ref = self.value = "?"
        self.pads: list[Pad] = []
        self.crt_pts: list[tuple] = []   # points CrtYd en coords LOCALES

    def crt_bbox(self):
        """bbox monde du courtyard ; None si le footprint n'a pas de CrtYd."""
        if not self.crt_pts:
            return None
        a = math.radians(self.rot)
        ca, sa = math.cos(a), math.sin(a)
        xs, ys = [], []
        for lx, ly in self.crt_pts:
            xs.append(lx * ca + ly * sa + self.x)
            ys.append(-lx * sa + ly * ca + self.y)
        return (min(xs), min(ys), max(xs), max(ys))

    def crt_bbox_at(self, x, y, rot):
        """idem pour un placement (x, y, rot) donné — utilisé par --propose."""
        if not self.crt_pts:
            return None
        a = math.radians(rot)
        ca, sa = math.cos(a), math.sin(a)
        xs, ys = [], []
        for lx, ly in self.crt_pts:
            xs.append(lx * ca + ly * sa + x)
            ys.append(-lx * sa + ly * ca + y)
        return (min(xs), min(ys), max(xs), max(ys))


class Zone:
    def __init__(self, parent, disallowed, poly):
        self.parent = parent          # Footprint ou None (niveau carte)
        self.disallowed = disallowed  # ex. {"tracks", "vias", "pads", ...}
        self.poly = poly              # [(x, y), ...] en coords monde


def _depth_delta(line: str) -> int:
    """Nombre d'ouvertures nettes de parenthèses (chaînes ignorées)."""
    s = RE_QUOTED.sub('""', line)
    return s.count("(") - s.count(")")


def _add_crt(fp, kind, pts, center, radius, layer):
    """Ajoute les points locaux d'une primitive CrtYd au footprint `fp`."""
    if fp is None or layer not in ("F.CrtYd", "B.CrtYd"):
        return
    if kind == "fp_circle" and center:
        # KiCad 10 : cercle = (center x y) + (end x y), le point final est sur
        # la circonférence ; il n'y a PAS de champ rayon explicite → on le
        # déduit du point final (sinon seul ce point était retenu : bug
        # corrigé 2026-12-15, verified sur TP1 et H1).
        cx, cy = float(center.group(1)), float(center.group(2))
        if pts:
            rr = math.hypot(pts[-1][0] - cx, pts[-1][1] - cy)
        elif radius:
            rr = float(radius.group(1))
        else:
            rr = 0.0
        pts = pts + [(cx - rr, cy - rr), (cx + rr, cy + rr)]
    elif kind == "fp_arc":
        # bbox approché par start/mid/end : sous-estime légèrement le bbox réel.
        # Aucun CrtYd à arc sur cette carte (vérifié 2026-12-15) — à revalider
        # si un footprint à courtyard arrondi est ajouté.
        pass
    fp.crt_pts += pts


def parse_pcb(path: Path):
    """Parse le .kicad_pcb.

    Profondeur : le fichier est encapsulé dans (kicad_pcb …), donc les items
    de carte (footprint, zone, gr_line…) sont à depth 1, leur contenu à 2.
    Pads en coords locales (transformées ici, convention KiCad vérifiée sur
    les zones du footprint Raytac) ; zones déjà en coords monde.
    """
    footprints: list[Footprint] = []
    zones: list[Zone] = []
    edge_lines: list[tuple] = []
    edge_arcs: list[tuple] = []

    cur: Footprint | None = None
    at_done = layer_done = False
    pad: dict | None = None
    crt: dict | None = None   # primitive CrtYd multi-lignes en cours
    depth = 0
    z: dict | None = None      # zone en cours : {"parent", "ko", "xy"}
    z_depth = 0
    gr: dict | None = None

    for raw in path.read_text(encoding="utf-8").splitlines():
        s = raw.strip()
        if not s or s.startswith(";"):
            continue
        delta = _depth_delta(raw)

        # --- ouvertures d'items de carte (depth 1) ---
        if depth == 1 and s.startswith("(footprint "):
            m = re.match(r'\(footprint "([^"]+)"', s)
            cur = Footprint(m.group(1) if m else "?", 0.0, 0.0, 0.0, "F.Cu")
            footprints.append(cur)
            at_done = layer_done = False
            pad = None
            depth += delta
            continue
        if s.startswith("(zone"):
            if depth == 1:
                z, z_depth = {"parent": None, "ko": set(), "xy": []}, 2
            elif depth == 2 and cur is not None:
                z, z_depth = {"parent": cur, "ko": set(), "xy": []}, 3
            else:
                depth += delta
                continue
            depth += delta
            continue
        if depth == 1 and (s.startswith("(gr_line") or s.startswith("(gr_arc")):
            gr = {"kind": "arc" if s.startswith("(gr_arc") else "line"}
            depth += delta
            continue

        # --- contenu de zone ---
        if z is not None:
            m = RE_KO_ITEM.match(s)
            if m and m.group(2) == "not_allowed":
                z["ko"].add(m.group(1))
            z["xy"] += [(float(a), float(b)) for a, b in RE_XY.findall(s)]
            depth += delta
            if depth < z_depth:
                zones.append(Zone(z["parent"], z["ko"], z["xy"]))
                z = None
            continue

        # --- contenu Edge.Cuts ---
        if gr is not None:
            m = RE_PT.match(s)
            if m:
                gr[m.group(1)] = (float(m.group(2)), float(m.group(3)))
            elif RE_EDGECUTS.match(s):
                if gr["kind"] == "line":
                    edge_lines.append((gr.get("start"), gr.get("end")))
                else:
                    edge_arcs.append((gr.get("start"), gr.get("mid"),
                                    gr.get("end")))
                gr = None
            depth += delta
            if depth <= 1:
                gr = None
            continue

        # --- contenu de footprint (depth >= 2) ---
        if cur is not None and depth >= 2:
            if pad is not None:                       # dans un pad (depth 3)
                m = RE_PAD_AT.match(s)
                if m and pad["x"] is None:
                    pad["x"], pad["y"] = float(m.group(1)), float(m.group(2))
                    pad["rot"] = float(m.group(3)) if m.group(3) else 0.0
                m = RE_PAD_SIZE.match(s)
                if m:
                    pad["w"], pad["h"] = float(m.group(1)), float(m.group(2))
                m = RE_PAD_NET.match(s)
                if m:
                    pad["net"] = m.group(1)
                depth += delta
                if depth < 3:                         # pad fermé
                    if pad["x"] is not None:
                        a = math.radians(cur.rot)
                        ca, sa = math.cos(a), math.sin(a)
                        wx = pad["x"] * ca + pad["y"] * sa + cur.x
                        wy = -pad["x"] * sa + pad["y"] * ca + cur.y
                        # bbox monde du pad : KiCad tourne la taille (w×h) avec la
                        # rotation du FOOTPRINT uniquement — la rotation propre du pad
                        # n'est PAS additionnée. Vérifié sur deux vérités terrain DRC
                        # (2026-12-15) : C19.2↔R10.1 = 0,115 mm et U9.1↔C27.1 en
                        # court-circuit, tous deux impossibles avec la somme des
                        # rotations. Sur cette carte tous les pads tournés ont
                        # pad_rot == fp_rot (90/90 ou 270/270), donc « rotation du
                        # footprint seule » et « rotation du pad seule » donnent le
                        # même résultat ici.
                        a = math.radians(cur.rot)
                        ca, sa = abs(math.cos(a)), abs(math.sin(a))
                        w, h = (pad["w"] * ca + pad["h"] * sa,
                                pad["w"] * sa + pad["h"] * ca)
                        cur.pads.append(Pad(cur.ref, pad["num"],
                                            pad["net"] or "?", wx, wy, w, h))
                    pad = None
                continue
            if crt is not None:                       # primitive multi-lignes
                pts = [(float(a), float(b))
                       for _, a, b in RE_PT_ANY.findall(s)]
                if pts:
                    crt["pts"] += pts
                c = RE_CENTER.search(s)
                if c:
                    crt["c"] = c
                r = RE_RADIUS.search(s)
                if r:
                    crt["r"] = r
                lay = RE_LAYER_ANY.search(s)
                if lay:
                    crt["layer"] = lay.group(1)
                depth += delta
                if depth < 3:                         # primitive fermée
                    _add_crt(cur, crt["kind"], crt["pts"], crt["c"], crt["r"],
                             crt["layer"])
                    crt = None
                continue
            if depth == 2:
                if not at_done:
                    m = RE_AT.match(s)
                    if m:
                        cur.x, cur.y = float(m.group(1)), float(m.group(2))
                        cur.rot = float(m.group(3)) if m.group(3) else 0.0
                        at_done = True
                        depth += delta
                        continue
                if not layer_done:
                    m = RE_LAYER.match(s)
                    if m:
                        cur.layer = m.group(1)
                        layer_done = True
                        depth += delta
                        continue
                m = RE_PROP_REF.match(s)
                if m:
                    cur.ref = m.group(1)
                    depth += delta
                    continue
                m = RE_PROP_VAL.match(s)
                if m:
                    cur.value = m.group(1)
                    depth += delta
                    continue
                if s.startswith("(pad "):
                    m = RE_PAD_OPEN.match(s)
                    pad = {"num": m.group(1) if m else "", "net": None,
                           "x": None, "y": None, "rot": 0.0, "w": 0.0, "h": 0.0}
                    depth += delta
                    continue
                m = RE_FP_PRIM.match(s)
                if m:                                 # primitive graphique
                    pts = [(float(a), float(b))
                           for _, a, b in RE_PT_ANY.findall(s)]
                    c = RE_CENTER.search(s)
                    r = RE_RADIUS.search(s)
                    lay = RE_LAYER_ANY.search(s)
                    depth += delta
                    if delta == 0:                    # item sur une seule ligne
                        _add_crt(cur, m.group(1), pts, c, r,
                                 lay.group(1) if lay else None)
                    else:
                        crt = {"kind": m.group(1), "pts": pts, "c": c, "r": r,
                               "layer": lay.group(1) if lay else None}
                    continue
            depth += delta
            if depth <= 1:                            # footprint fermé
                cur = None
                pad = None
                crt = None
            continue

        # --- tout le reste (items de carte, fermeture du wrapper…) ---
        depth += delta
        if depth <= 1:
            cur = None
            pad = None

    return footprints, zones, edge_lines, edge_arcs


# --------------------------------------------------------------------------
# Géométrie
# --------------------------------------------------------------------------

def inside_rounded_rect(x, y, length, width, radius):
    """Vrai si le point est dans le rectangle arrondi [0,L]×[0,W] de rayon R."""
    qx = min(max(x, radius), length - radius)
    qy = min(max(y, radius), width - radius)
    return (x - qx) ** 2 + (y - qy) ** 2 <= radius * radius + 1e-9


def point_in_polygon(x, y, poly):
    inside = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xin = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < xin:
                inside = not inside
    return inside


def bbox_gap(a, b):
    """Distance minimale entre deux AABB (0 si chevauchement)."""
    dx = max(a[0] - b[2], b[0] - a[2], 0.0)
    dy = max(a[1] - b[3], b[1] - a[3], 0.0)
    return math.hypot(dx, dy)


def pad_problems(pad, L, W, R, zones, others, clearance, edge_min,
                 pogo_pads=(), pogo_margin=0.0, seen=None):
    """Problèmes pour un pad donné ; retourne [(msg, sévérité), ...].

    `seen` : ensemble optionnel de paires (ref, num) triées déjà rapportées —
    permet de ne citer chaque paire de pads qu'une seule fois dans le bilan.
    """
    problems = []
    bb = pad.bbox()
    # 1. contenu dans le rect arrondi (convexe → les 4 coins suffisent)
    for cx, cy in [(bb[0], bb[1]), (bb[2], bb[1]), (bb[2], bb[3]), (bb[0], bb[3])]:
        if not inside_rounded_rect(cx, cy, L, W, R):
            problems.append((f"pad HORS CONTOUR : {pad.ref}.{pad.num} "
                             f"(net {pad.net}) coin ({cx:.2f} ; {cy:.2f})", "error"))
            break
    else:
        d = min(bb[0], bb[1], L - bb[2], W - bb[3])
        if d < edge_min:
            problems.append((f"marge contour faible : {pad.ref}.{pad.num} à "
                             f"{d:.2f} mm du bord (< {edge_min} mm)", "warning"))
    # 2. keep-outs (zones avec « pads not_allowed » ; le footprint propriétaire
    #    de la zone est exempté, comme dans KiCad)
    for zone in zones:
        if "pads" not in zone.disallowed or zone.parent is not None \
                and zone.parent.ref == pad.ref:
            continue
        if any(point_in_polygon(sx, sy, zone.poly)
               for sx, sy in [(pad.x, pad.y)] + pad.corners()):
            owner = zone.parent.ref if zone.parent else "carte"
            problems.append((f"pad {pad.ref}.{pad.num} (net {pad.net}) DANS UN "
                             f"KEEP-OUT (zone {owner})", "error"))
            break
    # 3. accès pogo : pastilles P1–P4 accessibles aux broches du berceau.
    #    Même net ne protège pas : un corps posé sur la pastille = broche
    #    inaccessible (cf. C27↔P4.1, tous deux GND, gap 0,000 — corrigé).
    if pogo_margin > 0:
        for ref, opad in pogo_pads:
            if ref == pad.ref:
                continue
            g = bbox_gap(bb, opad.bbox())
            if g < pogo_margin:
                problems.append((f"accès pogo bloqué : {pad.ref}.{pad.num} "
                                 f"({pad.net}) à {g:.2f} mm de {ref}.{opad.num} "
                                 f"(< {pogo_margin:.2f} mm)", "error"))
                break
    # 4. clearance avec les pads d'autres composants (nets différents)
    for opad in others:
        if opad.net == pad.net or opad.ref == pad.ref:
            continue
        g = bbox_gap(bb, opad.bbox())
        if g < clearance:
            if seen is not None:
                key = tuple(sorted(((pad.ref, pad.num), (opad.ref, opad.num))))
                if key in seen:
                    continue
                seen.add(key)
            problems.append((f"clearance {g:.3f} mm < {clearance} : "
                             f"{pad.ref}.{pad.num}({pad.net}) ↔ "
                             f"{opad.ref}.{opad.num}({opad.net})", "error"))
    return problems


def translate_pads(fp, x, y):
    """Copie les pads de fp en déplaçant l'empreinte vers (x, y)."""
    return [Pad(fp.ref, p.num, p.net, p.x - fp.x + x, p.y - fp.y + y, p.w, p.h)
            for p in fp.pads]


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description="Vérification géométrique du placement")
    default_pcb = Path(__file__).resolve().parent.parent / "sensor-emg-imu.kicad_pcb"
    ap.add_argument("--pcb", type=Path, default=default_pcb)
    ap.add_argument("--length", type=float, default=41.0)
    ap.add_argument("--width", type=float, default=22.0)
    ap.add_argument("--radius", type=float, default=3.0)
    ap.add_argument("--clearance", type=float, default=0.2)
    ap.add_argument("--edge-min", type=float, default=0.3)
    ap.add_argument("--pogo-margin", type=float, default=0.5,
                    help="marge mini (mm) entre tout pad et les pastilles P1–P4")
    ap.add_argument("--propose", nargs=3, metavar=("REF", "X", "Y"),
                    help="positions valides les plus proches pour REF")
    args = ap.parse_args()

    footprints, zones, edge_lines, edge_arcs = parse_pcb(args.pcb)
    L, W, R = args.length, args.width, args.radius
    n_pads = sum(len(f.pads) for f in footprints)
    # pastilles pogo (berceau de charge) : pads des footprints MyoX_PogoPad_*
    pogo_pads = [(f.ref, p) for f in footprints
                 if "PogoPad" in f.name for p in f.pads]

    print(f"Fichier     : {args.pcb}")
    print(f"Composants  : {len(footprints)}   pads : {n_pads}   zones : {len(zones)}")
    if pogo_pads:
        print(f"Pogo        : {len(pogo_pads)} pastilles, marge d'accès "
              f"{args.pogo_margin:.2f} mm (0 pour désactiver)")
    if edge_arcs:
        print(f"Contour     : rect arrondi ({len(edge_arcs)} arcs, "
              f"{len(edge_lines)} traits) — contrôlé avec R = {R} mm")
    elif edge_lines:
        print(f"Contour     : RECTANGLE à coins vifs ({len(edge_lines)} traits) — "
              f"le contrôle utilise quand même R = {R} mm")
    for i, zone in enumerate(zones):
        owner = zone.parent.ref if zone.parent else "carte"
        if zone.poly:
            xs = [p[0] for p in zone.poly]
            ys = [p[1] for p in zone.poly]
            rules = ",".join(sorted(zone.disallowed)) or "—"
            print(f"Zone {i} ({owner}) : x {min(xs):.2f}→{max(xs):.2f}, "
                  f"y {min(ys):.2f}→{max(ys):.2f} ({len(zone.poly)} pts) "
                  f"[interdits : {rules}]")
        else:
            print(f"Zone {i} ({owner}) : vide")

    # --- mode proposition ---
    if args.propose:
        ref, tx, ty = args.propose[0], float(args.propose[1]), float(args.propose[2])
        fp = next((f for f in footprints if f.ref == ref), None)
        if fp is None:
            print(f"Réf {ref} introuvable")
            return 1
        others = [p for f in footprints if f.ref != ref for p in f.pads]
        best = []
        for i in range(-60, 61):          # ±6 mm, pas 0,1 mm
            for j in range(-60, 61):
                x, y = round(tx + i * 0.1, 2), round(ty + j * 0.1, 2)
                if not (0 <= x <= L and 0 <= y <= W):
                    continue
                ok = True
                for trial in translate_pads(fp, x, y):
                    if pad_problems(trial, L, W, R, zones, others,
                                    args.clearance, args.edge_min,
                                    pogo_pads=pogo_pads,
                                    pogo_margin=args.pogo_margin):
                        ok = False
                        break
                if ok:
                    best.append((math.hypot(x - tx, y - ty), x, y))
        best.sort()
        print(f"\nPositions valides les plus proches pour {ref} (cible {tx} ; {ty}) :")
        for d, x, y in best[:6]:
            print(f"  ({x:.1f} ; {y:.1f})  — décalage {d:.2f} mm")
        return 0 if best else 1

    # --- vérification complète ---
    errors = warnings = 0
    reported = set()
    seen_pairs = set()
    for f in footprints:
        others = [p for g in footprints if g is not f for p in g.pads]
        for p in f.pads:
            for msg, sev in pad_problems(p, L, W, R, zones, others,
                                         args.clearance, args.edge_min,
                                         pogo_pads=pogo_pads,
                                         pogo_margin=args.pogo_margin,
                                         seen=seen_pairs):
                if sev == "error":
                    errors += 1
                    print(f"ERREUR     : {msg}")
                elif msg not in reported:
                    reported.add(msg)
                    warnings += 1
                    print(f"attention  : {msg}")

    # --- chevauchements de courtyards (cf. DRC KiCad « courtyards_overlap ») ---
    crt_items = [(f.ref, f.crt_bbox()) for f in footprints]
    n_crt = sum(1 for _, b in crt_items if b is not None)
    print(f"Courtyards : {n_crt}/{len(footprints)} empreintes avec CrtYd")
    for i in range(len(crt_items)):
        if crt_items[i][1] is None:
            continue
        for j in range(i + 1, len(crt_items)):
            if crt_items[j][1] is None:
                continue
            A, B = crt_items[i][1], crt_items[j][1]
            ox = min(A[2], B[2]) - max(A[0], B[0])
            oy = min(A[3], B[3]) - max(A[1], B[1])
            if ox > 1e-9 and oy > 1e-9:
                errors += 1
                print(f"ERREUR     : courtyards overlap : {crt_items[i][0]} ↔ "
                      f"{crt_items[j][0]} (chevauchement {ox:.3f} × "
                      f"{oy:.3f} mm)")

    # --- chevauchements de corps approximatifs (bbox pads + marge 0,2) ---
    margin = 0.2
    for i, a in enumerate(footprints):
        if not a.pads:
            continue
        aba = (min(p.bbox()[0] for p in a.pads) - margin,
               min(p.bbox()[1] for p in a.pads) - margin,
               max(p.bbox()[2] for p in a.pads) + margin,
               max(p.bbox()[3] for p in a.pads) + margin)
        for b in footprints[i + 1:]:
            if not b.pads:
                continue
            bbb = (min(p.bbox()[0] for p in b.pads) - margin,
                   min(p.bbox()[1] for p in b.pads) - margin,
                   max(p.bbox()[2] for p in b.pads) + margin,
                   max(p.bbox()[3] for p in b.pads) + margin)
            if bbox_gap(aba, bbb) == 0.0:
                warnings += 1
                print(f"attention  : corps approximatifs {a.ref} ↔ {b.ref} "
                      f"chevauchent (silkscreen/fab — à juger visuellement)")

    print(f"\nBilan : {errors} erreur(s), {warnings} avertissement(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())