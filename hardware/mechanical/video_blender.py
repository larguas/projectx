#!/usr/bin/env python3
"""video_blender.py — animation 3D produit du capteur MyoX (EEVEE).

Même scène que rendu_blender.py (5 STL, matériaux, studio sombre) mais en
mouvement : les pièces s'assemblent depuis une vue explosée (smoothstep sur
les 40 % premières frames), puis la caméra décrit un tour complet (turntable)
avec un léger dolly-in ; les lumières suivent l'azimut pour un éclairage
constant. Les valeurs sont clés par frame : le rendu échantillonne des frames
entières, il y a une clé par frame → la trajectoire est exactement la calculée.

Usage :
    xvfb-run -a blender -b -P video_blender.py     # réseau d'images PNG
    MYOX_N=6 xvfb-run -a blender -b -P video_blender.py   # test de cadrage
    ffmpeg -y -framerate 24 -i frame_%04d.png -c:v libx264 \
        -pix_fmt yuv420p -crf 18 -movflags +faststart myox_video.mp4

Sorties : $MYOX_FRAMES/frame_%04d.png (défaut /tmp/opencode/video/frames),
assemblées ensuite en MP4 par ffmpeg. NB : sur cette machine l'encodage vidéo
embarqué de Blender est filtré en mode headless (l'enum « FFMPEG » est
inaccessible hors GUI) → l'encodage se fait hors Blender, avec un ffmpeg
(externe ou le binaire embarqué de imageio-ffmpeg).
Géométrie : source de vérité = mockup.scad (mm) ; STL dans stl/.
"""

import math
import os

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
STL_DIR = os.path.join(HERE, "stl")
FRAMES_DIR = os.environ.get("MYOX_FRAMES", "/tmp/opencode/video/frames")
os.makedirs(FRAMES_DIR, exist_ok=True)

N_FRAMES = int(os.environ.get("MYOX_N", "96"))     # 4 s à 24 fps
ASSEMBLEE = 0.40       # les 40 % premières frames : vue explosée → assemblé

# ---------------------------------------------------------------- scène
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
    scene.eevee.taa_render_samples = 16   # suffisant en mouvement (rapidité)
    scene.eevee.use_raytracing = True
except Exception:
    pass
scene.render.resolution_x = 1280
scene.render.resolution_y = 720
scene.render.image_settings.file_format = "PNG"
try:
    scene.view_settings.view_transform = "Filmic"
    scene.view_settings.look = "Medium High Contrast"
except Exception:
    pass

# ---------------------------------------------------------------- monde sombre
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
# z abaissé à -20 mm : les électrodes explosées descendent à -12,5 mm
bpy.ops.mesh.primitive_plane_add(size=2.0, location=(0.0205, 0.0115, -0.020))
sol = bpy.context.active_object
sol.name = "sol"
sol.data.materials.append(M_SOL)

# ---------------------------------------------------------------- lumières
CIBLE = (0.0205, 0.0115, 0.004)
cible = bpy.data.objects.new("cible", None)
scene.collection.objects.link(cible)
cible.location = CIBLE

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

# offsets xy/z relatifs à la cible (mêmes éclairages que les rendus fixes) ;
# l'azimut de chaque lampe tourne avec la caméra pendant le tour complet
LUMS = {
    "cle": lumiere("cle", (0.12, -0.10, 0.16), 0.8, 0.10),
    "remplissage": lumiere("remplissage", (-0.08, -0.08, 0.06), 0.25, 0.15),
    "contrejour": lumiere("contrejour", (0.00, 0.14, 0.10), 0.5, 0.08),
}
LUM_BASE = {nom: (o.location.x - CIBLE[0], o.location.y - CIBLE[1],
                  o.location.z - CIBLE[2]) for nom, o in LUMS.items()}

# ---------------------------------------------------------------- caméra
cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 85
cam_data.clip_start = 0.001     # piège connu : clip_start 0,1 m recoupe la coque
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
viser(cam)
scene.camera = cam

# ---------------------------------------------------------------- animation
# décalages de la vue explosée (m) : coque et LiPo vers le haut, électrodes
# vers le bas ; le PCB et les composants restent la référence
EXPLODE = {"case": 0.016, "lipo": 0.009, "electrodes": -0.010}

RAYON_0, RAYON_1 = 0.155, 0.115    # dolly-in : large à l'explosion, serré assemblé
HAUT_0, HAUT_1 = 0.085, 0.052
AZ0 = math.atan2(-0.058 - CIBLE[1], 0.082 - CIBLE[0])   # azimut de la vue hero

ANIM = [objets[cle] for cle in EXPLODE] + [cam] + list(LUMS.values())
for i in range(N_FRAMES):
    t = i / max(N_FRAMES - 1, 1)
    # assemblage : smoothstep sur les 40 % premières frames
    ta = min(t / ASSEMBLEE, 1.0)
    e = ta * ta * (3 - 2 * ta)
    # caméra : tour complet + dolly-in
    az = AZ0 + 2 * math.pi * t
    rayon = RAYON_0 + (RAYON_1 - RAYON_0) * e
    cam.location = (CIBLE[0] + rayon * math.cos(az),
                    CIBLE[1] + rayon * math.sin(az),
                    HAUT_0 + (HAUT_1 - HAUT_0) * e)
    # lumières : même azimut que la caméra → éclairage constant
    delta = az - AZ0
    for nom, (ox, oy, oz) in LUM_BASE.items():
        a0 = math.atan2(oy, ox)
        r = math.hypot(ox, oy)
        LUMS[nom].location = (CIBLE[0] + r * math.cos(a0 + delta),
                              CIBLE[1] + r * math.sin(a0 + delta),
                              CIBLE[2] + oz)
    for cle, dz in EXPLODE.items():
        objets[cle].location.z = dz * (1 - e)
    for obj in ANIM:
        obj.keyframe_insert("location", frame=i + 1)
    # frame_set évalue l'action à la frame courante : depuis les
    # keyframe_insert ci-dessus, les objets sont pilotés par les clés
    scene.frame_set(i + 1)
    scene.render.filepath = os.path.join(FRAMES_DIR, f"frame_{i:04d}.png")
    bpy.ops.render.render(write_still=True)
    print(f"[video_blender] frame {i + 1}/{N_FRAMES}", flush=True)

print("[video_blender] terminé :", FRAMES_DIR, flush=True)