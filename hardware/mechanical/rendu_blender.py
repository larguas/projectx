#!/usr/bin/env python3
"""rendu_blender.py — rendus produit réalistes du capteur MyoX (EEVEE).

Importe les 5 STL exportés par mockup.scad (EXPORT="case|pcb|comps|electrodes|lipo"),
assigne les matériaux (plastique noir brillant, PCB, métal, LiPo), éclaire la scène
(3 area lights + sol) et rend 3 vues : hero, dessous (électrodes), explosé.

Usage :
    xvfb-run -a blender -b -P rendu_blender.py   # OpenGL logiciel nécessaire en headless
    (Cycles CPU produit des faces noires dans cet environnement headless → EEVEE)

Sorties : rendus/myox_hero.png, myox_dessous.png, myox_explose.png
Géométrie : source de vérité = mockup.scad (mm) ; STL dans stl/ (non versionnés).
"""

import math
import os

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
STL_DIR = os.path.join(HERE, "stl")
OUT_DIR = os.path.join(HERE, "rendus")
os.makedirs(OUT_DIR, exist_ok=True)

# ---------------------------------------------------------------- scène vide
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
# Cycles CPU est cassé dans cet environnement headless (faces noires) → EEVEE
for _eng in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
    try:
        scene.render.engine = _eng
        break
    except TypeError:
        continue
try:
    scene.eevee.taa_render_samples = 64
    scene.eevee.use_raytracing = True     # ombres portées / réflexions soigneuses
except Exception:
    pass
scene.render.resolution_x = 1600
scene.render.resolution_y = 1200
scene.render.image_settings.file_format = "PNG"
try:
    scene.view_settings.view_transform = "Filmic"
    scene.view_settings.look = "Medium High Contrast"
except Exception:
    pass  # noms de « look » variables selon la version de Blender

# ---------------------------------------------------------------- monde sombre
# (studio produit : fond gris très sombre, pas de world par défaut sinon blanc)
world = bpy.data.worlds.new("monde")
scene.world = world
world.use_nodes = True
fond = world.node_tree.nodes["Background"]
fond.inputs["Color"].default_value = (0.012, 0.012, 0.014, 1.0)
fond.inputs["Strength"].default_value = 1.0

# ---------------------------------------------------------------- matériaux
def mat(name, color, metallic=0.0, rough=0.4, coat=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = rough
    # « Coat Weight » (4.x) ou « Clearcoat » (anciens) selon la version
    for key in ("Coat Weight", "Clearcoat"):
        if key in bsdf.inputs:
            bsdf.inputs[key].default_value = coat
            break
    return m

M_CASE = mat("plastique_noir", (0.015, 0.015, 0.018), 0.0, 0.45, 0.15)
M_PCB = mat("pcb_vert", (0.010, 0.090, 0.035), 0.0, 0.42)
M_COMP = mat("composants", (0.020, 0.020, 0.022), 0.0, 0.55)
M_METAL = mat("metal", (0.72, 0.73, 0.75), 1.0, 0.30)
M_LIPO = mat("lipo", (0.35, 0.36, 0.38), 0.2, 0.60)
M_SOL = mat("sol", (0.015, 0.015, 0.018), 0.0, 0.35)

# ---------------------------------------------------------------- import STL
def import_stl(nom, materiau, lissage=True):
    path = os.path.join(STL_DIR, f"myox_{nom}.stl")
    try:
        bpy.ops.wm.stl_import(filepath=path)          # Blender ≥ 4.x
    except AttributeError:
        bpy.ops.import_mesh.stl(filepath=path)        # Blender ≤ 3.x
    obj = bpy.context.active_object
    obj.name = nom
    obj.scale = (0.001, 0.001, 0.001)          # STL en mm → scène en m
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    # STL OpenSCAD : quelques maillages arrivent avec les normales inversées
    # (rendu « noir » sous Cycles) → on les recalcule vers l'extérieur
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.data.materials.append(materiau)
    if lissage:
        try:
            bpy.ops.object.shade_auto_smooth(angle=math.radians(35))
        except Exception:
            bpy.ops.object.shade_smooth()
    return obj

objets = {
    "case": import_stl("case", M_CASE),
    "pcb": import_stl("pcb", M_PCB, lissage=False),
    "comps": import_stl("comps", M_COMP, lissage=False),
    "electrodes": import_stl("electrodes", M_METAL),
    "lipo": import_stl("lipo", M_LIPO, lissage=False),
}

# ---------------------------------------------------------------- sol
bpy.ops.mesh.primitive_plane_add(size=2.0, location=(0.0205, 0.0115, -0.0025))
sol = bpy.context.active_object
sol.name = "sol"
sol.data.materials.append(M_SOL)

# ---------------------------------------------------------------- lumières
cible = bpy.data.objects.new("cible", None)
scene.collection.objects.link(cible)
cible.location = (0.0205, 0.0115, 0.004)

def viser(obj):
    c = obj.constraints.new("TRACK_TO")
    c.target = cible
    c.track_axis = "TRACK_NEGATIVE_Z"
    c.up_axis = "UP_Y"

def lumiere(nom, loc, energie, taille):
    data = bpy.data.lights.new(nom, "AREA")
    data.energy = energie
    data.size = taille
    obj = bpy.data.objects.new(nom, data)
    scene.collection.objects.link(obj)
    obj.location = loc
    viser(obj)
    return obj

# échelle : scène en mètres, appareil 41 mm → lumières à 10–20 cm, énergies ~1 W
# (sources petites et moins puissantes : reflets localisés, plastique noir lisible)
lumiere("cle", (0.12, -0.10, 0.16), 0.8, 0.10)      # clé haut-droite
lumiere("remplissage", (-0.08, -0.08, 0.06), 0.25, 0.15)
lumiere("contrejour", (0.00, 0.14, 0.10), 0.5, 0.08)

# ---------------------------------------------------------------- caméra
cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 85
# La caméra est à ~100 mm du modèle : le clip_start par défaut (0,1 m)
# recoupe la face avant de la coque et la rend « transparente ».
cam_data.clip_start = 0.001
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
viser(cam)
scene.camera = cam

# ---------------------------------------------------------------- vues
# dz : décalage vertical (vue explosée) ; sol : False → masqué (vue dessous)
VUES = [
    ("myox_hero", (0.082, -0.058, 0.048), {}, True),
    ("myox_dessous", (0.098, -0.072, -0.068), {}, False),
    ("myox_explose", (0.112, -0.080, 0.088), {"case": 0.020, "lipo": 0.010}, True),
]

# lampe dédiée à la vue dessous (sinon la coque fait ombre et tout est noir)
lampe_dessous = lumiere("dessous", (0.02, -0.05, -0.11), 0.6, 0.12)
lampe_dessous.hide_render = True

for nom, cam_loc, decalages, avec_sol in VUES:
    for cle, dz in decalages.items():
        objets[cle].location.z = dz
    sol.hide_render = not avec_sol
    lampe_dessous.hide_render = avec_sol
    cam.location = cam_loc
    scene.render.filepath = os.path.join(OUT_DIR, f"{nom}.png")
    print(f"[rendu_blender] rendu {nom} …")
    bpy.ops.render.render(write_still=True)

print("[rendu_blender] terminé :", OUT_DIR)
