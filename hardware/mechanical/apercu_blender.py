#!/usr/bin/env python3
"""apercu_blender.py — ouvre la scène MyoX dans la GUI Blender (sans rendu).

Construit la même scène que rendu_blender.py (STL + matériaux + lumières +
caméra) mais ne rend pas : la fenêtre Blender s'ouvre dessus, on orbite
(molette / clic central), vue caméra = pavé numérique 0.

Usage (avec affichage) :
    blender -P hardware/mechanical/apercu_blender.py

Prérequis : les STL doivent exister — les régénérer avec :
    cd hardware/mechanical && for p in case pcb comps electrodes lipo; do
      xvfb-run -a openscad -D EXPORT="$p" -o "stl/myox_$p.stl" mockup.scad; done

Note technique : en GUI lancé en ligne de commande, les opérateurs bpy.ops
d'édition (mode édition, transform_apply…) segfaultent ou échouent (poll /
contexte). Ce script n'utilise donc QUE l'import STL via opérateur (avec
override fenêtre/scène/view_layer) et fait tout le reste au niveau des
données (mathutils / bmesh), sans opérateur.
"""

import math
import os

import bmesh
import bpy
from mathutils import Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
STL_DIR = os.path.join(HERE, "stl")


def construire():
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

    # ------------------------------------------------------------ matériaux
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

    # ------------------------------------------------------------ import STL
    def import_stl(nom, materiau, lissage=True):
        path = os.path.join(STL_DIR, f"myox_{nom}.stl")
        if not os.path.exists(path):
            raise FileNotFoundError(
                f"{path} manquant — voir le docstring pour la régénération STL")

        # seul opérateur utilisé ; en GUI il exige fenêtre + scène + view
        # layer dans le contexte (poll() sinon échoue) → override complet
        win = bpy.context.window_manager.windows
        if win:
            w = win[0]
            with bpy.context.temp_override(window=w, scene=w.scene,
                                           view_layer=w.view_layer):
                try:
                    bpy.ops.wm.stl_import(filepath=path)    # Blender ≥ 4.x
                except AttributeError:
                    bpy.ops.import_mesh.stl(filepath=path)  # Blender ≤ 3.x
            obj = w.view_layer.objects.active
        else:
            try:
                bpy.ops.wm.stl_import(filepath=path)
            except AttributeError:
                bpy.ops.import_mesh.stl(filepath=path)
            obj = bpy.context.view_layer.objects.active

        obj.name = nom
        # échelle mm → m au niveau des données (pas d'opérateur transform_apply)
        obj.data.transform(Matrix.Scale(0.001, 4))
        # normales recalculées vers l'extérieur via bmesh (pas d'opérateur)
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.materials.append(materiau)
        if lissage:
            for poly in obj.data.polygons:
                poly.use_smooth = True
            try:
                # arêtes « sharp » au-delà de 35° = équivalent shade auto smooth
                obj.data.set_sharp_from_angle(math.radians(35))
            except Exception:
                pass
        return obj

    import_stl("case", M_CASE)
    import_stl("pcb", M_PCB, lissage=False)
    import_stl("comps", M_COMP, lissage=False)
    import_stl("electrodes", M_METAL)
    import_stl("lipo", M_LIPO, lissage=False)

    # ------------------------------------------------------------ sol (mesh direct)
    me_sol = bpy.data.meshes.new("sol")
    me_sol.from_pydata([(-1, -1, 0), (1, -1, 0), (1, 1, 0), (-1, 1, 0)],
                       [], [(0, 1, 2, 3)])
    sol = bpy.data.objects.new("sol", me_sol)
    scene.collection.objects.link(sol)
    sol.location = (0.0205, 0.0115, -0.0025)
    sol.data.materials.append(M_SOL)

    # ------------------------------------------------------------ lumières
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

    # ------------------------------------------------------------ caméra
    cam_data = bpy.data.cameras.new("cam")
    cam_data.lens = 85
    cam_data.clip_start = 0.001  # défaut 0,1 m : recouperait la coque à ~100 mm
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (0.082, -0.058, 0.048)
    viser(cam)
    scene.camera = cam

    # vue caméra par défaut dans la viewport
    screen = bpy.context.screen
    if screen:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                area.spaces.active.region_3d.view_perspective = "CAMERA"
                area.spaces.active.shading.type = "MATERIAL"

    print("[apercu] scène MyoX chargée — 0 = vue caméra, F12 = rendu, "
          "clic central + glisser = orbite", flush=True)


# GUI : l'import STL exige une interface initialisée — on diffère la
# construction d'un tick après le démarrage, sous override fenêtre.
# Headless (-b) : le contexte existe déjà, on construit directement.
def _retarde():
    win = bpy.context.window_manager.windows
    if win:
        w = win[0]
        with bpy.context.temp_override(window=w, scene=w.scene,
                                       view_layer=w.view_layer):
            construire()
    else:
        construire()
    return None  # ne pas rejouer


if bpy.app.background:
    construire()
else:
    bpy.app.timers.register(_retarde, first_interval=0.5)