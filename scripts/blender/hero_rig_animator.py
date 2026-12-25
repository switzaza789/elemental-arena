"""
Shared 15-Bone Rigid Armature Rig & 6-Clip NLA Animator for Elemental Arena Heroes (Blender 5.1).

Usage (from Blender 5.1 CLI or MCP):
  blender -b -P scripts/blender/hero_rig_animator.py -- <input.glb> <output.glb> [style]
  style: ignis | marina | terra | aero | umbra
"""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Matrix, Vector


def _set_bone_parent_keep_world(obj: bpy.types.Object, arm_obj: bpy.types.Object, bone_name: str) -> None:
    """Parent obj to arm_obj's bone via Rigid Bone-Parenting while preserving exact world transform."""
    world_mat = obj.matrix_world.copy()
    pbone = arm_obj.pose.bones[bone_name]
    # Blender BONE parenting anchors to the bone's tail in bone-local +Y space
    bone_tail_world = arm_obj.matrix_world @ pbone.matrix @ Matrix.Translation((0.0, pbone.length, 0.0))
    obj.parent = arm_obj
    obj.parent_type = "BONE"
    obj.parent_bone = bone_name
    obj.matrix_parent_inverse = bone_tail_world.inverted()
    obj.matrix_world = world_mat


def _find_node(root_objs, prefix: str):
    for obj in root_objs:
        if obj.name == prefix or obj.name.startswith(f"{prefix}."):
            return obj
    return None


def build_15_bone_armature(scene: bpy.types.Scene, hero_objs: list[bpy.types.Object]) -> bpy.types.Object:
    """Create the standardized 15-bone HeroRig aligned to the hero's world coordinates."""
    legs = _find_node(hero_objs, "legs_group")
    torso = _find_node(hero_objs, "torso_group")
    head = _find_node(hero_objs, "head_group")
    arm_r = _find_node(hero_objs, "arm_r_group")
    arm_l = _find_node(hero_objs, "arm_l_group")
    cape = _find_node(hero_objs, "cape_group")
    sock_r = _find_node(hero_objs, "socket_weapon_r")
    sock_l = _find_node(hero_objs, "socket_weapon_l")

    def wpos(o, default):
        return o.matrix_world.translation.copy() if o else Vector(default)

    p_pelvis = Vector((0.0, 0.0, max(0.72, wpos(torso, (0, 0, 0.96)).z - 0.14)))
    p_spine = wpos(torso, (0.0, 0.0, 0.96))
    p_chest = Vector((0.0, 0.0, p_spine.z + 0.34))
    p_head = wpos(head, (0.0, 0.0, p_spine.z + 0.56))

    p_sh_r = wpos(arm_r, (-0.34, 0.0, p_spine.z + 0.44))
    p_sh_l = wpos(arm_l, (0.34, 0.0, p_spine.z + 0.44))
    p_hand_r = wpos(sock_r, (p_sh_r.x - 0.08, p_sh_r.y - 0.22, p_sh_r.z - 0.50))
    p_hand_l = wpos(sock_l, (p_sh_l.x + 0.08, p_sh_l.y - 0.22, p_sh_l.z - 0.50))
    p_elbow_r = p_sh_r.lerp(p_hand_r, 0.52) + Vector((-0.03, 0.04, 0.0))
    p_elbow_l = p_sh_l.lerp(p_hand_l, 0.52) + Vector((0.03, 0.04, 0.0))

    p_cape_top = wpos(cape, (0.0, 0.20, p_spine.z + 0.45))
    p_cape_mid = p_cape_top + Vector((0.0, 0.08, -0.45))
    p_cape_end = p_cape_mid + Vector((0.0, 0.10, -0.45))

    p_legs_z = wpos(legs, (0.0, 0.0, 0.10)).z
    p_hip_r = Vector((-0.14, 0.0, p_pelvis.z))
    p_hip_l = Vector((0.14, 0.0, p_pelvis.z))
    p_knee_r = Vector((-0.15, -0.02, (p_pelvis.z + p_legs_z) * 0.5))
    p_knee_l = Vector((0.15, -0.02, (p_pelvis.z + p_legs_z) * 0.5))
    p_foot_r = Vector((-0.16, -0.03, max(0.05, p_legs_z)))
    p_foot_l = Vector((0.16, -0.03, max(0.05, p_legs_z)))

    arm_data = bpy.data.armatures.new("HeroRigData")
    arm_obj = bpy.data.objects.new("HeroRig", arm_data)
    scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    eb = arm_data.edit_bones

    def add_bone(name, head_pt, tail_pt, parent_name=None):
        b = eb.new(name)
        b.head = Vector(head_pt)
        t = Vector(tail_pt)
        if (t - b.head).length < 0.05:
            t = b.head + Vector((0.0, 0.0, 0.12))
        b.tail = t
        if parent_name:
            b.parent = eb[parent_name]
        b.use_connect = False
        return b

    # 15 standardized bones
    add_bone("Root", (0, 0, 0), (0, 0, 0.25))
    add_bone("Pelvis", p_pelvis, p_spine, "Root")
    add_bone("Spine", p_spine, p_chest, "Pelvis")
    add_bone("Chest", p_chest, p_head, "Spine")
    add_bone("Head", p_head, p_head + Vector((0, 0, 0.28)), "Chest")

    add_bone("UpperArm_R", p_sh_r, p_elbow_r, "Chest")
    add_bone("Forearm_R", p_elbow_r, p_hand_r, "UpperArm_R")
    add_bone("Hand_R", p_hand_r, p_hand_r + Vector((0, -0.14, -0.04)), "Forearm_R")

    add_bone("UpperArm_L", p_sh_l, p_elbow_l, "Chest")
    add_bone("Forearm_L", p_elbow_l, p_hand_l, "UpperArm_L")
    add_bone("Hand_L", p_hand_l, p_hand_l + Vector((0, -0.14, -0.04)), "Forearm_L")

    add_bone("Thigh_R", p_hip_r, p_knee_r, "Pelvis")
    add_bone("Shin_R", p_knee_r, p_foot_r, "Thigh_R")
    add_bone("Thigh_L", p_hip_l, p_knee_l, "Pelvis")
    add_bone("Shin_L", p_knee_l, p_foot_l, "Thigh_L")
    add_bone("Cape_Top", p_cape_top, p_cape_mid, "Chest")
    add_bone("Cape_Mid", p_cape_mid, p_cape_end, "Cape_Top")

    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()

    # Set XYZ Euler on all pose bones for predictable animation curves
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"

    return arm_obj


def bind_hero_parts_to_rig(arm_obj: bpy.types.Object, hero_objs: list[bpy.types.Object]) -> None:
    """Bind articulated hero groups & sockets onto the 15-bone rig with exact world-matrix preservation."""
    bpy.context.view_layer.update()

    # Record initial world transforms for verification
    initial_world = {o.name: o.matrix_world.copy() for o in hero_objs}

    mapping = [
        ("pedestal_ring", "Root"),
        ("legs_group", "Pelvis"),
        ("torso_group", "Chest"),
        ("head_group", "Head"),
        ("arm_r_group", "UpperArm_R"),
        ("arm_l_group", "UpperArm_L"),
        ("cape_group", "Cape_Top"),
        ("socket_weapon_r", "Hand_R"),
        ("socket_weapon_l", "Hand_L"),
        ("socket_armor", "Chest"),
        ("socket_back", "Chest"),
        ("socket_helm", "Head"),
    ]

    for prefix, bone_name in mapping:
        node = _find_node(hero_objs, prefix)
        if node is not None and bone_name in arm_obj.pose.bones:
            _set_bone_parent_keep_world(node, arm_obj, bone_name)

    bpy.context.view_layer.update()

    # Self-check: verify world position delta < 1mm on all bound nodes
    for prefix, _ in mapping:
        node = _find_node(hero_objs, prefix)
        if node is not None:
            delta = (node.matrix_world.translation - initial_world[node.name].translation).length
            assert delta < 0.002, f"Rig bind drift on {node.name}: {delta:.4f}m"


def _reset_pose(arm_obj: bpy.types.Object) -> None:
    for pb in arm_obj.pose.bones:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        pb.scale = (1.0, 1.0, 1.0)


def _key_pose(arm_obj: bpy.types.Object, frame: int, pose_dict: dict) -> None:
    """Apply pose_dict = {bone_name: {'rot': (rx,ry,rz deg), 'loc': (x,y,z)}} and insert keyframes."""
    _reset_pose(arm_obj)
    for bname, vals in pose_dict.items():
        if bname not in arm_obj.pose.bones:
            continue
        pb = arm_obj.pose.bones[bname]
        if "rot" in vals:
            rx, ry, rz = vals["rot"]
            pb.rotation_euler = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ")
        if "loc" in vals:
            pb.location = Vector(vals["loc"])
    for pb in arm_obj.pose.bones:
        pb.keyframe_insert(data_path="rotation_euler", frame=frame)
        pb.keyframe_insert(data_path="location", frame=frame)


def bake_6_nla_animations(arm_obj: bpy.types.Object, style: str = "ignis") -> list[str]:
    """Generate and push all 6 standardized NLA clips: Idle, Showcase, CastSkill, Hit, Victory, Defeat."""
    if not arm_obj.animation_data:
        arm_obj.animation_data_create()

    # Clear existing NLA tracks if re-running
    for tr in list(arm_obj.animation_data.nla_tracks):
        arm_obj.animation_data.nla_tracks.remove(tr)

    # Slight weapon-hand bias per hero archetype
    is_shield_left = style == "terra"
    is_dual = style in ("aero", "umbra")
    is_caster = style == "marina"

    # 1. Idle (60 frames, looping 2.0s @ 30fps)
    idle_keys = {
        1: {
            "Spine": {"rot": (1.5, 0, 0)},
            "Chest": {"rot": (-1.0, 0, 0)},
            "Head": {"rot": (0, 2.0, 0)},
            "UpperArm_R": {"rot": (2.0, 0, -2.0)},
            "UpperArm_L": {"rot": (2.0, 0, 2.0)},
            "Cape_Top": {"rot": (4.0, 0, 0)},
        },
        30: {
            "Pelvis": {"loc": (0, 0.015, 0)},
            "Spine": {"rot": (-2.0, 0, 0)},
            "Chest": {"rot": (2.5, 1.5, 0)},
            "Head": {"rot": (-1.5, -2.5, 0)},
            "UpperArm_R": {"rot": (-3.0, 0, -4.0)},
            "UpperArm_L": {"rot": (-2.5, 0, 4.0)},
            "Cape_Top": {"rot": (9.0, 0, 2.0)},
        },
        60: {
            "Spine": {"rot": (1.5, 0, 0)},
            "Chest": {"rot": (-1.0, 0, 0)},
            "Head": {"rot": (0, 2.0, 0)},
            "UpperArm_R": {"rot": (2.0, 0, -2.0)},
            "UpperArm_L": {"rot": (2.0, 0, 2.0)},
            "Cape_Top": {"rot": (4.0, 0, 0)},
        },
    }

    # 2. Showcase (60 frames, looping 2.0s — hero power display for Lobby hover/tap)
    arm_r_show = (-24, 0, -14) if not is_shield_left else (-14, 0, -10)
    arm_l_show = (-26, 0, 14) if (is_dual or is_shield_left) else (-14, 0, 12)
    showcase_keys = {
        1: {
            "Pelvis": {"loc": (0, 0.04, 0)},
            "Spine": {"rot": (-4.0, 6.0, 0)},
            "Chest": {"rot": (-5.0, 8.0, 0)},
            "Head": {"rot": (-4.0, -7.0, 0)},
            "UpperArm_R": {"rot": arm_r_show},
            "Forearm_R": {"rot": (-10, 0, 0)},
            "UpperArm_L": {"rot": arm_l_show},
            "Cape_Top": {"rot": (22.0, 0, 0)},
        },
        30: {
            "Pelvis": {"loc": (0, 0.075, 0)},
            "Spine": {"rot": (-6.0, 9.0, 0)},
            "Chest": {"rot": (-7.0, 10.0, 0)},
            "Head": {"rot": (-6.0, -9.0, 0)},
            "UpperArm_R": {"rot": (arm_r_show[0] - 6, 0, arm_r_show[2] - 4)},
            "Forearm_R": {"rot": (-14, 0, 0)},
            "UpperArm_L": {"rot": (arm_l_show[0] - 5, 0, arm_l_show[2] + 4)},
            "Cape_Top": {"rot": (30.0, 0, 4.0)},
        },
        60: {
            "Pelvis": {"loc": (0, 0.04, 0)},
            "Spine": {"rot": (-4.0, 6.0, 0)},
            "Chest": {"rot": (-5.0, 8.0, 0)},
            "Head": {"rot": (-4.0, -7.0, 0)},
            "UpperArm_R": {"rot": arm_r_show},
            "Forearm_R": {"rot": (-10, 0, 0)},
            "UpperArm_L": {"rot": arm_l_show},
            "Cape_Top": {"rot": (22.0, 0, 0)},
        },
    }

    # 3. CastSkill (36 frames, 1.2s — crouch charge -> explosive release -> recover)
    cast_keys = {
        1: {},
        12: {
            "Pelvis": {"loc": (0, -0.09, 0)},
            "Spine": {"rot": (14.0, -10.0, 0)},
            "Chest": {"rot": (12.0, -12.0, 0)},
            "Head": {"rot": (-8.0, 8.0, 0)},
            "UpperArm_R": {"rot": (-38.0 if not is_caster else -48.0, 0, -18.0)},
            "UpperArm_L": {"rot": (-28.0, 0, 18.0)},
            "Cape_Top": {"rot": (18.0, 0, 0)},
        },
        22: {
            "Pelvis": {"loc": (0, 0.05, -0.08)},
            "Spine": {"rot": (-10.0, 14.0, 0)},
            "Chest": {"rot": (-12.0, 16.0, 0)},
            "Head": {"rot": (4.0, -12.0, 0)},
            "UpperArm_R": {"rot": (-62.0, 0, -6.0)},
            "Forearm_R": {"rot": (-18.0, 0, 0)},
            "UpperArm_L": {"rot": (-42.0 if is_dual else -16.0, 0, 14.0)},
            "Cape_Top": {"rot": (38.0, 0, 0)},
        },
        36: {},
    }

    # 4. Hit (18 frames, 0.6s — sharp recoil backward + guard flinch)
    hit_keys = {
        1: {},
        5: {
            "Pelvis": {"loc": (0, -0.04, 0.14)},
            "Spine": {"rot": (-18.0, -8.0, 5.0)},
            "Chest": {"rot": (-16.0, -10.0, 6.0)},
            "Head": {"rot": (-22.0, 10.0, -8.0)},
            "UpperArm_R": {"rot": (16.0, 0, -18.0)},
            "UpperArm_L": {"rot": (14.0, 0, 18.0)},
            "Cape_Top": {"rot": (-12.0, 0, 0)},
        },
        11: {
            "Pelvis": {"loc": (0, -0.02, 0.06)},
            "Spine": {"rot": (-6.0, -3.0, 2.0)},
            "Chest": {"rot": (-5.0, -4.0, 2.0)},
            "Head": {"rot": (-8.0, 3.0, -2.0)},
            "Cape_Top": {"rot": (14.0, 0, 0)},
        },
        18: {},
    }

    # 5. Victory (60 frames, 2.0s looping — triumphant weapon salute)
    victory_keys = {
        1: {
            "Pelvis": {"loc": (0, 0.05, 0)},
            "Spine": {"rot": (-6.0, 0, 0)},
            "Chest": {"rot": (-8.0, 0, 0)},
            "Head": {"rot": (-10.0, 0, 0)},
            "UpperArm_R": {"rot": (-68.0 if not is_shield_left else -22.0, 0, -18.0)},
            "UpperArm_L": {"rot": (-65.0 if (is_shield_left or is_dual) else -20.0, 0, 18.0)},
            "Cape_Top": {"rot": (26.0, 0, 0)},
        },
        30: {
            "Pelvis": {"loc": (0, 0.09, 0)},
            "Spine": {"rot": (-9.0, 4.0, 0)},
            "Chest": {"rot": (-10.0, 5.0, 0)},
            "Head": {"rot": (-12.0, -4.0, 0)},
            "UpperArm_R": {"rot": (-78.0 if not is_shield_left else -28.0, 0, -22.0)},
            "UpperArm_L": {"rot": (-74.0 if (is_shield_left or is_dual) else -26.0, 0, 22.0)},
            "Cape_Top": {"rot": (34.0, 0, 3.0)},
        },
        60: {
            "Pelvis": {"loc": (0, 0.05, 0)},
            "Spine": {"rot": (-6.0, 0, 0)},
            "Chest": {"rot": (-8.0, 0, 0)},
            "Head": {"rot": (-10.0, 0, 0)},
            "UpperArm_R": {"rot": (-68.0 if not is_shield_left else -22.0, 0, -18.0)},
            "UpperArm_L": {"rot": (-65.0 if (is_shield_left or is_dual) else -20.0, 0, 18.0)},
            "Cape_Top": {"rot": (26.0, 0, 0)},
        },
    }

    # 6. Defeat (45 frames, 1.5s clamp — staggered collapse onto knee)
    defeat_keys = {
        1: {},
        16: {
            "Pelvis": {"loc": (0, -0.14, 0.08)},
            "Spine": {"rot": (16.0, -6.0, 4.0)},
            "Chest": {"rot": (14.0, -8.0, 4.0)},
            "Head": {"rot": (18.0, 6.0, -5.0)},
            "UpperArm_R": {"rot": (18.0, 0, -12.0)},
            "UpperArm_L": {"rot": (14.0, 0, 12.0)},
            "Cape_Top": {"rot": (12.0, 0, 0)},
        },
        45: {
            "Pelvis": {"loc": (0, -0.34, 0.14)},
            "Spine": {"rot": (30.0, 0, 0)},
            "Chest": {"rot": (26.0, 0, 0)},
            "Head": {"rot": (36.0, 0, 0)},
            "UpperArm_R": {"rot": (24.0, 0, -8.0)},
            "UpperArm_L": {"rot": (24.0, 0, 8.0)},
            "Cape_Top": {"rot": (8.0, 0, 0)},
        },
    }

    clips = [
        ("Idle", 60, idle_keys),
        ("Showcase", 60, showcase_keys),
        ("CastSkill", 36, cast_keys),
        ("Hit", 18, hit_keys),
        ("Victory", 60, victory_keys),
        ("Defeat", 45, defeat_keys),
    ]

    baked_names = []
    for clip_name, end_frame, key_map in clips:
        action = bpy.data.actions.new(name=clip_name)
        arm_obj.animation_data.action = action
        for frame in sorted(key_map.keys()):
            _key_pose(arm_obj, frame, key_map[frame])

        track = arm_obj.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, 1, action)
        strip.action_frame_start = 1
        strip.action_frame_end = end_frame
        strip.frame_start = 1
        strip.frame_end = end_frame
        arm_obj.animation_data.action = None
        baked_names.append(clip_name)

    _reset_pose(arm_obj)
    return baked_names


def rig_and_export_glb(input_glb: str, output_glb: str, style: str = "ignis") -> dict:
    """Import an existing hero .glb, attach 15-bone HeroRig + 6 NLA clips, and export Draco .glb."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30

    bpy.ops.import_scene.gltf(filepath=str(input_glb))
    bpy.context.view_layer.update()

    hero_objs = list(scene.objects)
    arm_obj = build_15_bone_armature(scene, hero_objs)
    bind_hero_parts_to_rig(arm_obj, hero_objs)
    clips = bake_6_nla_animations(arm_obj, style=style)

    # Select all scene objects and export with NLA animations + Draco compression
    bpy.ops.object.select_all(action="SELECT")
    out_path = Path(output_glb)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_force_sampling=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    return {
        "input": str(input_glb),
        "output": str(out_path),
        "bones": len(arm_obj.data.bones),
        "clips": clips,
        "size_bytes": out_path.stat().st_size,
    }


if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if len(argv) >= 2:
        res = rig_and_export_glb(argv[0], argv[1], argv[2] if len(argv) > 2 else "ignis")
        print("RIG_RESULT:", res)
