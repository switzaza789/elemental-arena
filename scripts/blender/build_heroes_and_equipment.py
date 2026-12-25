"""
Elemental Arena — Headless Blender 5.3 Modular Character & Equipment Builder
Builds and exports:
  - 5 Hero Base Bodies with named Marketplace attachment sockets (public/models/heroes/*.glb)
  - 5 Signature Weapons (public/models/equipment/weapon-*.glb)
  - 5 Signature Armor/Pauldron sets (public/models/equipment/armor-*.glb)
  - 1 Preview render sheet (scripts/blender/heroes_preview.png) for visual QA

Coordinate convention: Blender Z-up, Front faces -Y (exports to Three.js Y-up, Front +Z).
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
HEROES_DIR = os.path.join(PROJECT_ROOT, "public", "models", "heroes")
EQUIP_DIR = os.path.join(PROJECT_ROOT, "public", "models", "equipment")
PREVIEW_PATH = os.path.join(os.path.dirname(__file__), "heroes_preview.png")

os.makedirs(HEROES_DIR, exist_ok=True)
os.makedirs(EQUIP_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, base_color, metallic=0.0, roughness=0.5, emission=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if emission is not None and emission_strength > 0:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_empty(name, location=(0, 0, 0), rotation=(0, 0, 0), parent=None):
    empty = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(empty)
    empty.location = location
    empty.rotation_euler = tuple(math.radians(a) for a in rotation)
    empty.empty_display_size = 0.12
    if parent:
        empty.parent = parent
    return empty


def finish_mesh(obj, bevel_width=0.008, segments=2):
    if bevel_width > 0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel_width
        mod.segments = segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()


def add_box(name, size, location=(0, 0, 0), rotation=(0, 0, 0), mat=None, parent=None, bevel=0.008):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = tuple(math.radians(a) for a in rotation)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    finish_mesh(obj, bevel_width=bevel)
    return obj


def add_tapered_cylinder(
    name, r_bottom, r_top, height, segments=16, location=(0, 0, 0), rotation=(0, 0, 0), mat=None, parent=None, bevel=0.005
):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=r_bottom,
        radius2=r_top,
        depth=height,
    )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = tuple(math.radians(a) for a in rotation)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    finish_mesh(obj, bevel_width=bevel)
    return obj


def add_sphere(name, radius, scale=(1, 1, 1), location=(0, 0, 0), mat=None, parent=None, segments=18):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=max(10, segments // 2), radius=radius)
    bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()
    return obj


def add_lathe(name, profile, segments=16, location=(0, 0, 0), rotation=(0, 0, 0), mat=None, parent=None):
    """profile: list of (radius, z) from bottom to top."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-5:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for i in range(segments):
                a = (i / segments) * math.tau
                ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z)))
            rings.append(ring)

    for idx in range(len(rings) - 1):
        r0 = rings[idx]
        r1 = rings[idx + 1]
        if len(r0) == 1 and len(r1) > 1:
            for i in range(segments):
                bm.faces.new((r0[0], r1[(i + 1) % segments], r1[i]))
        elif len(r0) > 1 and len(r1) == 1:
            for i in range(segments):
                bm.faces.new((r0[i], r0[(i + 1) % segments], r1[0]))
        elif len(r0) > 1 and len(r1) > 1:
            for i in range(segments):
                ni = (i + 1) % segments
                bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = tuple(math.radians(a) for a in rotation)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
    obj.data.update()
    return obj


# Hero palette specs (linear RGB)
HERO_SPECS = {
    "ignis": {
        "obsidian": (0.04, 0.03, 0.035),
        "cloth": (0.18, 0.03, 0.025),
        "metal": (0.76, 0.50, 0.18),
        "glow": (1.0, 0.28, 0.05),
        "build": "broad",
        "robe": False,
        "crown": "spiked_war_crown",
    },
    "marina": {
        "obsidian": (0.035, 0.06, 0.095),
        "cloth": (0.04, 0.11, 0.18),
        "metal": (0.68, 0.74, 0.80),
        "glow": (0.12, 0.78, 1.0),
        "build": "slender",
        "robe": True,
        "crown": "tidal_diadem",
    },
    "terra": {
        "obsidian": (0.07, 0.065, 0.058),
        "cloth": (0.12, 0.09, 0.05),
        "metal": (0.72, 0.52, 0.20),
        "glow": (1.0, 0.68, 0.14),
        "build": "colossal",
        "robe": False,
        "crown": "bastion_helm",
    },
    "aero": {
        "obsidian": (0.035, 0.06, 0.05),
        "cloth": (0.03, 0.15, 0.10),
        "metal": (0.75, 0.62, 0.30),
        "glow": (0.10, 0.92, 0.55),
        "build": "agile",
        "robe": False,
        "crown": "wind_hood",
    },
    "umbra": {
        "obsidian": (0.04, 0.025, 0.065),
        "cloth": (0.08, 0.03, 0.14),
        "metal": (0.62, 0.48, 0.24),
        "glow": (0.68, 0.20, 1.0),
        "build": "slender",
        "robe": True,
        "crown": "shadow_hood",
    },
}


def get_hero_materials(hero_id):
    s = HERO_SPECS[hero_id]
    return {
        "obsidian": make_material(f"{hero_id}_obsidian", s["obsidian"], metallic=0.25, roughness=0.45),
        "cloth": make_material(f"{hero_id}_cloth", s["cloth"], metallic=0.05, roughness=0.78),
        "metal": make_material(f"{hero_id}_metal", s["metal"], metallic=0.92, roughness=0.28),
        "glow": make_material(
            f"{hero_id}_glow", s["glow"], metallic=0.1, roughness=0.18, emission=s["glow"], emission_strength=4.5
        ),
        "skin_dark": make_material(f"{hero_id}_visor", (0.02, 0.02, 0.025), metallic=0.1, roughness=0.65),
    }


def build_hero_body(hero_id):
    """Builds the articulated Hero base body + Marketplace attachment sockets."""
    spec = HERO_SPECS[hero_id]
    mats = get_hero_materials(hero_id)
    w_scale = {"colossal": 1.18, "broad": 1.06, "agile": 0.94, "slender": 0.88}[spec["build"]]

    root = create_empty(f"hero_{hero_id}_root", (0, 0, 0))

    # Pedestal octagonal runic base ring
    pedestal = create_empty("pedestal_ring", (0, 0, 0), parent=root)
    add_tapered_cylinder("PedestalBase", 0.56, 0.50, 0.09, segments=8, location=(0, 0, 0.045), mat=mats["obsidian"], parent=pedestal)
    add_tapered_cylinder("PedestalTrim", 0.52, 0.52, 0.03, segments=8, location=(0, 0, 0.095), mat=mats["metal"], parent=pedestal, bevel=0.004)
    add_tapered_cylinder("PedestalRuneCore", 0.42, 0.42, 0.015, segments=16, location=(0, 0, 0.112), mat=mats["glow"], parent=pedestal, bevel=0.002)

    # Legs / Lower Robe
    legs = create_empty("legs_group", (0, 0, 0.11), parent=root)
    if spec["robe"]:
        # Flowing mystic ceremonial skirt + brass trim hem
        add_lathe(
            "RobeSkirt",
            [
                (0.36 * w_scale, 0.0),
                (0.38 * w_scale, 0.04),
                (0.30 * w_scale, 0.35),
                (0.22 * w_scale, 0.72),
                (0.18 * w_scale, 0.84),
            ],
            segments=12,
            mat=mats["cloth"],
            parent=legs,
        )
        add_lathe(
            "RobeBrassHem",
            [(0.385 * w_scale, 0.0), (0.39 * w_scale, 0.055), (0.37 * w_scale, 0.055)],
            segments=12,
            mat=mats["metal"],
            parent=legs,
        )
        # Front tabard strip with glowing rune
        add_box("FrontTabard", (0.14 * w_scale, 0.05, 0.68), location=(0, -0.25 * w_scale, 0.42), rotation=(8, 0, 0), mat=mats["obsidian"], parent=legs)
        add_box("TabardTrim", (0.04, 0.055, 0.56), location=(0, -0.26 * w_scale, 0.42), rotation=(8, 0, 0), mat=mats["metal"], parent=legs, bevel=0.004)
    else:
        for side, sx in (("L", 1), ("R", -1)):
            lx = sx * 0.145 * w_scale
            # Boot
            add_box(f"Boot_{side}", (0.13 * w_scale, 0.24, 0.11), location=(lx, -0.04, 0.055), mat=mats["obsidian"], parent=legs)
            add_box(f"BootCap_{side}", (0.135 * w_scale, 0.09, 0.08), location=(lx, -0.14, 0.045), mat=mats["metal"], parent=legs, bevel=0.005)
            # Greave (lower leg)
            add_tapered_cylinder(f"Greave_{side}", 0.072 * w_scale, 0.088 * w_scale, 0.38, segments=10, location=(lx, 0, 0.28), mat=mats["obsidian"], parent=legs)
            # Knee guard
            add_box(f"KneeGuard_{side}", (0.11 * w_scale, 0.09, 0.11), location=(lx, -0.065 * w_scale, 0.47), rotation=(14, 0, 0), mat=mats["metal"], parent=legs, bevel=0.006)
            # Thigh
            add_tapered_cylinder(f"Thigh_{side}", 0.085 * w_scale, 0.105 * w_scale, 0.36, segments=10, location=(lx, 0, 0.64), mat=mats["cloth"], parent=legs)
        # Waist belt + armored tassets
        add_tapered_cylinder("Pelvis", 0.20 * w_scale, 0.22 * w_scale, 0.16, segments=10, location=(0, 0, 0.82), mat=mats["obsidian"], parent=legs)
        add_box("FrontTasset", (0.16 * w_scale, 0.045, 0.30), location=(0, -0.19 * w_scale, 0.68), rotation=(10, 0, 0), mat=mats["cloth"], parent=legs)
        add_box("BeltBuckle", (0.11, 0.06, 0.09), location=(0, -0.21 * w_scale, 0.85), mat=mats["metal"], parent=legs)

    # Torso Group (pivots at waist z = 0.96)
    torso = create_empty("torso_group", (0, 0, 0.96), parent=root)
    add_lathe(
        "ChestCuirass",
        [
            (0.17 * w_scale, 0.0),
            (0.21 * w_scale, 0.12),
            (0.28 * w_scale, 0.34),
            (0.27 * w_scale, 0.48),
            (0.16 * w_scale, 0.56),
        ],
        segments=10,
        mat=mats["obsidian"],
        parent=torso,
    )
    # Sculpted chest breastplate accent + glowing elemental core
    add_box("BreastplateV", (0.34 * w_scale, 0.18 * w_scale, 0.26), location=(0, -0.11 * w_scale, 0.34), rotation=(-6, 0, 0), mat=mats["obsidian"], parent=torso, bevel=0.012)
    add_box("BrassSternum", (0.07, 0.19 * w_scale, 0.30), location=(0, -0.125 * w_scale, 0.33), mat=mats["metal"], parent=torso, bevel=0.005)
    add_sphere("ElementalHeartCore", 0.058, scale=(1.0, 0.55, 1.3), location=(0, -0.22 * w_scale, 0.34), mat=mats["glow"], parent=torso)

    # Marketplace Attachment Sockets on Torso
    create_empty("socket_armor", (0, 0, 0.42), parent=torso)
    create_empty("socket_back", (0, 0.20 * w_scale, 0.44), parent=torso)

    # Flowing Cape Group (pivots behind shoulders)
    cape = create_empty("cape_group", (0, 0.20 * w_scale, 0.45), parent=torso)
    add_box("CapeUpper", (0.46 * w_scale, 0.04, 0.52), location=(0, 0.06, -0.24), rotation=(-11, 0, 0), mat=mats["cloth"], parent=cape, bevel=0.008)
    add_box("CapeLower", (0.58 * w_scale, 0.035, 0.56), location=(0, 0.17, -0.70), rotation=(-16, 0, 0), mat=mats["cloth"], parent=cape, bevel=0.008)
    add_box("CapeBrassHem", (0.59 * w_scale, 0.042, 0.045), location=(0, 0.24, -0.96), rotation=(-16, 0, 0), mat=mats["metal"], parent=cape, bevel=0.004)

    # Head & Crown/Helm Group (pivots at neck z = 0.56 relative to torso)
    head = create_empty("head_group", (0, 0, 0.56), parent=torso)
    add_tapered_cylinder("NeckGorget", 0.13, 0.105, 0.10, segments=10, location=(0, 0, 0.04), mat=mats["metal"], parent=head)
    add_sphere("HeadBase", 0.125, scale=(0.94, 1.02, 1.12), location=(0, 0, 0.18), mat=mats["skin_dark"], parent=head)

    # Glowing Elemental Eyes (facing -Y -> Three.js +Z!)
    for sx in (-1, 1):
        add_sphere(f"EyeGlow_{sx}", 0.022, scale=(1.4, 0.6, 0.6), location=(sx * 0.044, -0.112, 0.195), mat=mats["glow"], parent=head, segments=10)

    create_empty("socket_helm", (0, 0, 0.26), parent=head)

    # Hero-specific signature headgear sculpted cleanly
    if spec["crown"] == "spiked_war_crown":
        add_tapered_cylinder("CrownBand", 0.135, 0.145, 0.075, segments=8, location=(0, 0, 0.25), mat=mats["metal"], parent=head)
        for i in range(5):
            ang = math.radians(-65 + i * 32.5)
            h_spike = 0.16 if i == 2 else 0.11
            add_tapered_cylinder(
                f"CrownSpike_{i}", 0.024, 0.004, h_spike, segments=6,
                location=(math.sin(ang) * 0.135, -math.cos(ang) * 0.135, 0.29 + h_spike * 0.4),
                rotation=(-12 * math.cos(ang), 12 * math.sin(ang), 0),
                mat=mats["metal"], parent=head, bevel=0.002,
            )
    elif spec["crown"] == "tidal_diadem":
        add_tapered_cylinder("DiademBand", 0.132, 0.138, 0.06, segments=12, location=(0, 0, 0.25), mat=mats["metal"], parent=head)
        add_sphere("DiademGem", 0.038, scale=(0.8, 0.5, 1.4), location=(0, -0.135, 0.29), mat=mats["glow"], parent=head)
        for sx in (-1, 1):
            add_box(f"TidalFin_{sx}", (0.025, 0.12, 0.18), location=(sx * 0.135, 0.02, 0.26), rotation=(25, sx * 18, 0), mat=mats["metal"], parent=head, bevel=0.004)
    elif spec["crown"] == "bastion_helm":
        add_tapered_cylinder("GreatHelm", 0.148, 0.138, 0.25, segments=8, location=(0, 0, 0.19), mat=mats["obsidian"], parent=head)
        add_box("HelmCrest", (0.055, 0.24, 0.11), location=(0, 0.0, 0.34), mat=mats["metal"], parent=head, bevel=0.006)
        add_box("HelmVisorBar", (0.20, 0.04, 0.03), location=(0, -0.14, 0.18), mat=mats["metal"], parent=head, bevel=0.003)
    else:
        # Dramatic pointed dark-fantasy hood (Aero / Umbra)
        add_lathe(
            "HoodCowl",
            [
                (0.165, 0.04),
                (0.175, 0.14),
                (0.165, 0.26),
                (0.11, 0.34),
                (0.02, 0.41),
            ],
            segments=10,
            location=(0, 0.03, 0.02),
            rotation=(-12, 0, 0),
            mat=mats["cloth"],
            parent=head,
        )
        add_tapered_cylinder("HoodBrassTrim", 0.16, 0.16, 0.025, segments=10, location=(0, -0.05, 0.20), rotation=(75, 0, 0), mat=mats["metal"], parent=head, bevel=0.003)

    # Articulated Arms (Right = -X in front-facing -Y view, Left = +X)
    # Right Arm (Main Weapon Hand)
    arm_r = create_empty("arm_r_group", (-0.32 * w_scale, 0, 0.44), parent=torso)
    add_sphere("ShoulderJoint_R", 0.082 * w_scale, location=(0, 0, 0), mat=mats["obsidian"], parent=arm_r)
    add_tapered_cylinder("UpperArm_R", 0.062 * w_scale, 0.072 * w_scale, 0.28, segments=10, location=(-0.03, -0.02, -0.15), rotation=(12, 10, 0), mat=mats["cloth"], parent=arm_r)
    add_tapered_cylinder("Forearm_R", 0.055 * w_scale, 0.068 * w_scale, 0.28, segments=10, location=(-0.06, -0.11, -0.37), rotation=(34, 6, 0), mat=mats["obsidian"], parent=arm_r)
    add_box("GauntletCuff_R", (0.11, 0.11, 0.12), location=(-0.07, -0.18, -0.48), rotation=(34, 0, 0), mat=mats["metal"], parent=arm_r, bevel=0.006)
    create_empty("socket_weapon_r", (-0.08, -0.22, -0.52), rotation=(25, 0, 0), parent=arm_r)

    # Left Arm (Off-hand Shield / Catalyst / Second Blade)
    arm_l = create_empty("arm_l_group", (0.32 * w_scale, 0, 0.44), parent=torso)
    add_sphere("ShoulderJoint_L", 0.082 * w_scale, location=(0, 0, 0), mat=mats["obsidian"], parent=arm_l)
    add_tapered_cylinder("UpperArm_L", 0.062 * w_scale, 0.072 * w_scale, 0.28, segments=10, location=(0.03, -0.02, -0.15), rotation=(12, -10, 0), mat=mats["cloth"], parent=arm_l)
    add_tapered_cylinder("Forearm_L", 0.055 * w_scale, 0.068 * w_scale, 0.28, segments=10, location=(0.06, -0.11, -0.37), rotation=(34, -6, 0), mat=mats["obsidian"], parent=arm_l)
    add_box("GauntletCuff_L", (0.11, 0.11, 0.12), location=(0.07, -0.18, -0.48), rotation=(34, 0, 0), mat=mats["metal"], parent=arm_l, bevel=0.006)
    create_empty("socket_weapon_l", (0.08, -0.22, -0.52), rotation=(25, 0, 0), parent=arm_l)

    return root


def build_equipment_weapon(hero_id):
    """Builds a standalone swappable Marketplace weapon .glb centered at grip (0,0,0)."""
    mats = get_hero_materials(hero_id)
    root = create_empty(f"weapon_{hero_id}_root", (0, 0, 0))

    if hero_id == "ignis":
        # Blazing Molten War-Halberd
        add_tapered_cylinder("Shaft", 0.022, 0.024, 1.95, segments=10, location=(0, 0, 0.45), mat=mats["obsidian"], parent=root, bevel=0.002)
        add_tapered_cylinder("ShaftPommel", 0.038, 0.02, 0.12, segments=8, location=(0, 0, -0.54), mat=mats["metal"], parent=root)
        add_tapered_cylinder("Collar", 0.042, 0.05, 0.14, segments=8, location=(0, 0, 1.24), mat=mats["metal"], parent=root)
        # Halberd Axe Blade + Molten Core + Spear Tip
        add_box("AxeBlade", (0.035, 0.34, 0.44), location=(0, -0.15, 1.38), rotation=(8, 0, 0), mat=mats["obsidian"], parent=root, bevel=0.006)
        add_box("AxeEdgeGlow", (0.02, 0.10, 0.42), location=(0, -0.28, 1.38), rotation=(8, 0, 0), mat=mats["glow"], parent=root, bevel=0.003)
        add_tapered_cylinder("SpearTip", 0.055, 0.005, 0.38, segments=4, location=(0, 0, 1.62), mat=mats["metal"], parent=root, bevel=0.003)
    elif hero_id == "marina":
        # Abyssal Glacial Trident-Staff
        add_tapered_cylinder("StaffShaft", 0.02, 0.024, 1.88, segments=10, location=(0, 0, 0.42), mat=mats["metal"], parent=root, bevel=0.002)
        add_lathe("StaffCradle", [(0.026, 0.0), (0.09, 0.10), (0.13, 0.24), (0.10, 0.30)], segments=8, location=(0, 0, 1.25), mat=mats["metal"], parent=root)
        add_sphere("GlacialOrb", 0.105, location=(0, 0, 1.50), mat=mats["glow"], parent=root, segments=16)
        for sx in (-1, 1):
            add_tapered_cylinder(f"TridentProng_{sx}", 0.026, 0.004, 0.36, segments=6, location=(sx * 0.13, 0, 1.54), rotation=(0, sx * -14, 0), mat=mats["metal"], parent=root, bevel=0.002)
    elif hero_id == "terra":
        # Monumental Runic Basalt Tower Shield + War-Mace
        add_box("ShieldSlab", (0.10, 0.62, 1.12), location=(0, -0.05, 0.12), mat=mats["obsidian"], parent=root, bevel=0.014)
        add_box("ShieldBrassBorder", (0.115, 0.66, 0.08), location=(0, -0.05, 0.66), mat=mats["metal"], parent=root, bevel=0.006)
        add_box("ShieldBrassBorderBot", (0.115, 0.66, 0.08), location=(0, -0.05, -0.42), mat=mats["metal"], parent=root, bevel=0.006)
        add_box("ShieldRuneV", (0.12, 0.07, 0.88), location=(0, -0.05, 0.12), mat=mats["glow"], parent=root, bevel=0.004)
        add_sphere("ShieldBoss", 0.13, scale=(0.65, 1.0, 1.0), location=(0.05, -0.05, 0.16), mat=mats["metal"], parent=root)
    elif hero_id == "aero":
        # Curved Emerald-Edged Tempest Saber
        add_tapered_cylinder("Grip", 0.02, 0.022, 0.22, segments=8, location=(0, 0, 0.0), mat=mats["obsidian"], parent=root, bevel=0.002)
        add_box("CrossGuard", (0.05, 0.20, 0.045), location=(0, 0, 0.12), mat=mats["metal"], parent=root, bevel=0.005)
        add_box("BladeCore", (0.018, 0.08, 0.96), location=(0, -0.02, 0.62), rotation=(-5, 0, 0), mat=mats["metal"], parent=root, bevel=0.003)
        add_box("WindEdge", (0.012, 0.032, 0.92), location=(0, -0.06, 0.62), rotation=(-5, 0, 0), mat=mats["glow"], parent=root, bevel=0.002)
    else:
        # Umbra Ritual Shadow Dagger
        add_tapered_cylinder("DaggerGrip", 0.018, 0.02, 0.18, segments=8, location=(0, 0, 0.0), mat=mats["obsidian"], parent=root, bevel=0.002)
        add_box("DaggerGuard", (0.045, 0.15, 0.035), location=(0, 0, 0.10), mat=mats["metal"], parent=root, bevel=0.004)
        add_tapered_cylinder("DaggerBlade", 0.046, 0.004, 0.56, segments=4, location=(0, -0.01, 0.39), mat=mats["glow"], parent=root, bevel=0.002)

    return root


def build_equipment_armor(hero_id):
    """Builds a standalone swappable Marketplace armor/pauldron set centered at socket_armor (0,0,0)."""
    mats = get_hero_materials(hero_id)
    w_scale = {"colossal": 1.18, "broad": 1.06, "agile": 0.94, "slender": 0.88}[HERO_SPECS[hero_id]["build"]]
    root = create_empty(f"armor_{hero_id}_root", (0, 0, 0))

    for side, sx in (("L", 1), ("R", -1)):
        px = sx * 0.34 * w_scale
        if hero_id == "ignis":
            add_sphere(f"Pauldron_{side}", 0.16, scale=(1.1, 1.0, 0.85), location=(px, 0, 0.04), mat=mats["obsidian"], parent=root)
            add_tapered_cylinder(f"Spike_{side}", 0.042, 0.005, 0.24, segments=6, location=(px + sx * 0.07, 0, 0.18), rotation=(0, sx * -28, 0), mat=mats["metal"], parent=root)
            add_sphere(f"EmberStud_{side}", 0.035, location=(px + sx * 0.08, -0.09, 0.06), mat=mats["glow"], parent=root)
        elif hero_id == "marina":
            add_sphere(f"Mantle_{side}", 0.135, scale=(1.15, 0.95, 0.72), location=(px, 0, 0.03), mat=mats["metal"], parent=root)
            add_box(f"SeaFin_{side}", (0.16, 0.04, 0.22), location=(px + sx * 0.06, 0.04, 0.12), rotation=(15, sx * -22, 0), mat=mats["glow"], parent=root, bevel=0.005)
        elif hero_id == "terra":
            add_box(f"BastionPauldron_{side}", (0.24, 0.28, 0.24), location=(px + sx * 0.04, 0, 0.06), rotation=(0, sx * -10, 0), mat=mats["obsidian"], parent=root, bevel=0.012)
            add_box(f"BastionTrim_{side}", (0.25, 0.29, 0.05), location=(px + sx * 0.04, 0, 0.17), rotation=(0, sx * -10, 0), mat=mats["metal"], parent=root, bevel=0.005)
        elif hero_id == "aero":
            add_box(f"WingPauldron_{side}", (0.22, 0.16, 0.08), location=(px + sx * 0.04, 0, 0.05), rotation=(0, sx * -22, -10 * sx), mat=mats["metal"], parent=root, bevel=0.006)
            add_box(f"WingPlume_{side}", (0.26, 0.04, 0.16), location=(px + sx * 0.10, 0.09, 0.14), rotation=(18, sx * -32, 0), mat=mats["glow"], parent=root, bevel=0.004)
        else:
            add_tapered_cylinder(f"ShroudCollar_{side}", 0.15, 0.10, 0.22, segments=8, location=(px, 0.02, 0.06), rotation=(10, sx * -20, 0), mat=mats["obsidian"], parent=root)
            add_sphere(f"RuneOrb_{side}", 0.04, location=(px + sx * 0.08, -0.06, 0.14), mat=mats["glow"], parent=root)

    return root


def export_glb(filepath):
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
    )


def main():
    # 1. Export all 5 Hero Base Bodies + 5 Weapons + 5 Armors individually
    for hero_id in HERO_SPECS:
        # Hero base body
        clear_scene()
        build_hero_body(hero_id)
        export_glb(os.path.join(HEROES_DIR, f"{hero_id}.glb"))

        # Modular weapon
        clear_scene()
        build_equipment_weapon(hero_id)
        export_glb(os.path.join(EQUIP_DIR, f"weapon-{hero_id}.glb"))

        # Modular armor/pauldrons
        clear_scene()
        build_equipment_armor(hero_id)
        export_glb(os.path.join(EQUIP_DIR, f"armor-{hero_id}.glb"))

    # 2. Build a single assembled lineup render sheet to visually QA all 5 Heroes + Gear
    clear_scene()
    hero_ids = list(HERO_SPECS.keys())
    for idx, hero_id in enumerate(hero_ids):
        x_off = (idx - 2) * 1.65
        hero_root = build_hero_body(hero_id)
        hero_root.location = (x_off, 0, 0)

        # Attach modular armor & weapon onto sockets just like Three.js will at runtime!
        socket_armor = bpy.data.objects.get("socket_armor")
        # Find exact child sockets under this hero_root
        def find_descendant(obj, target_name):
            for ch in obj.children:
                if ch.name == target_name or ch.name.startswith(target_name + "."):
                    return ch
                found = find_descendant(ch, target_name)
                if found:
                    return found
            return None

        sa = find_descendant(hero_root, "socket_armor")
        sw_r = find_descendant(hero_root, "socket_weapon_r")
        sw_l = find_descendant(hero_root, "socket_weapon_l")

        armor_root = build_equipment_armor(hero_id)
        if sa:
            armor_root.parent = sa
        weapon_root = build_equipment_weapon(hero_id)
        if hero_id == "terra" and sw_l:
            weapon_root.parent = sw_l
        elif sw_r:
            weapon_root.parent = sw_r

        # Dual-wield second blade for Aero & Umbra
        if hero_id in ("aero", "umbra") and sw_l:
            off_weapon = build_equipment_weapon(hero_id)
            off_weapon.parent = sw_l

    # Studio floor & lighting for lineup preview
    floor_mat = make_material("StudioFloor", (0.03, 0.028, 0.032), metallic=0.1, roughness=0.75)
    add_box("Floor", (14, 10, 0.2), location=(0, 0, -0.1), mat=floor_mat, bevel=0.0)

    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 45
    cam = bpy.data.objects.new("Cam", cam_data)
    bpy.context.collection.objects.link(cam)
    cam.location = (0, -7.2, 2.05)
    direction = Vector((0, 0, 1.0)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    for name, loc, energy, col in [
        ("KeyLight", (3.5, -5.5, 5.5), 420, (1.0, 0.92, 0.80)),
        ("FillLight", (-4.5, -4.0, 3.0), 160, (0.72, 0.85, 1.0)),
        ("RimLight", (0.0, 4.5, 4.5), 280, (1.0, 0.84, 0.58)),
    ]:
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.color = col
        ldata.size = 3.2
        lobj = bpy.data.objects.new(name, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = (Vector((0, 0, 1.0)) - lobj.location).to_track_quat("-Z", "Y").to_euler()

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 640
    scene.render.filepath = PREVIEW_PATH
    scene.world = bpy.data.worlds.new("DarkWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.015, 0.013, 0.018, 1.0)
        bg.inputs[1].default_value = 0.4

    bpy.ops.render.render(write_still=True)
    print("EXPORT_COMPLETE: 15 modular .glb files + preview render saved.")


if __name__ == "__main__":
    main()
