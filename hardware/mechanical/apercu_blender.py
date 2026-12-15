#!/usr/bin/env python3
"""apercu_blender.py — ouvre la scène MyoX dans la GUI Blender (sans rendu).

Construit la même scène que rendu_blender.py (STL + matériaux + lumières +
caméra) mais ne rend pas : la fenêtre Blender s'ouvre dessus, on orbite
(molette / clic central), vue caméra = pavé numérique 0.

Usage (avec affichage) :
    blender hardware/mechanical/apercu_blender.py

Prérequis : les STL doivent exister — les régénérer avec :
    cd hardware/mechanical && for p in case pcb comps electrodes lipo; do
      xvfb-run -a openscad -D EXPORT="$p" -o "stl/myox_$p.stl" mockup.scad; done
"""

import math
import os

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
STL_DIR = os.path.join(HERE, "stl")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x = 1600
scene.render.resolution_y = 1200

world = bpy.data.worlds.new("monde")
scene.world = world
world.use_nodes = True
fond = world.node_tree.nodes["Background"]
fond.inputs["Color"].default_value = (0.012, 0.012, 0.014, 1.0)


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


def import_stl(nom, materiau, lissage=True):
    path = os.path.join(STL_DIR, f"myox_{nom}.stl")
    if not os.path.exists(path):
        raise FileNotFoundError(
            f"{path} manquant — voir le docstring pour la régénération STL")
    try:
        bpy.ops.wm.stl_import(filepath=path)
    except AttributeError:
        bpy.ops.import_mesh.stl(filepath=path)
    obj = bpy.context.active_object
    obj.name = nom
    obj.scale = (0.001, 0.001, 0.001)  # STL mm → scène m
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


import_stl("case", M_CASE)
import_stl("pcb", M_PCB, lissage=False)
import_stl("comps", M_COMP, lissage=False)
import_stl("electrodes", M_METAL)
import_stl("lipo", M_LIPO, lissage=False)

bpy.ops.mesh.primitive_plane_add(size=2.0, location=(0.0205, 0.0115, -0.0025))
bpy.context.active_object.name = "sol"
bpy.context.active_object.data.materials.append(M_SOL)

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


lumiere("cle", (0.12, -0.10, 0.16), 0.8, 0.10)
lumiere("remplissage", (-0.08, -0.08, 0.06), 0.25, 0.15)
lumiere("contrejour", (0.00, 0.14, 0.10), 0.5, 0.08)

cam_data = bpy.data.cameras.new("cam")
cam_data.lens = 85
cam_data.clip_start = 0.001  # défaut 0,1 m : recouperait la coque à ~100 mm
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
cam.location = (0.082, -0.058, 0.048)
viser(cam)
scene.camera = cam

# vue caméra par défaut dans la viewport
for area in bpy.context.screen.areas if bpy.context.screen else []:
    if area.type == "VIEW_3D":
        area.spaces.active.region_3d.view_perspective = "CAMERA"
        area.spaces.active.shading.type = "MATERIAL"

print("[apercu] scène MyoX chargée — 0 = vue caméra, F12 = rendu, "
      "clic central + glisser = orbite")