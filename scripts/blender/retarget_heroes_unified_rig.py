import math
import os
import sys
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CHARS_DIR = os.path.join(REPO_ROOT, "assets", "characters")
EQUIP_DIR = os.path.join(REPO_ROOT, "public", "models", "equipment")
OUT_DIR = os.path.join(REPO_ROOT, "public", "models", "heroes")
PREVIEW_PNG = os.path.join(
    os.path.expanduser("~"),
    ".gemini",
    "antigravity",
    "brain",
    "1e49eaa3-326e-4693-8650-f46e0982a53c",
    "scratch",
    "heroes_grip_preview.png",
)

HERO_CONFIGS = [
    {
        "id": "ignis",
        "base": "king.glb",
        "weapon_r": "weapon-ignis.glb",
        "weapon_l": None,
        "target_height": 1.92,
        "primary": (0.14, 0.11, 0.13, 1.0),
        "secondary": (0.28, 0.10, 0.08, 1.0),
        "accent": (0.85, 0.42, 0.14, 1.0),
        "emissive": (1.0, 0.34, 0.06, 1.0),
        "emissive_strength": 2.4,
    },
    {
        "id": "marina",
        "base": "witch.glb",
        "weapon_r": "weapon-marina.glb",
        "weapon_l": None,
        "target_height": 1.84,
        "primary": (0.08, 0.16, 0.32, 1.0),
        "secondary": (0.12, 0.32, 0.56, 1.0),
        "accent": (0.48, 0.80, 0.96, 1.0),
        "emissive": (0.22, 0.74, 1.0, 1.0),
        "emissive_strength": 2.2,
    },
    {
        "id": "terra",
        "base": "king.glb",
        "weapon_r": None,
        "weapon_l": "weapon-terra.glb",
        "target_height": 1.94,
        "primary": (0.18, 0.16, 0.14, 1.0),
        "secondary": (0.36, 0.28, 0.16, 1.0),
        "accent": (0.86, 0.68, 0.28, 1.0),
        "emissive": (0.95, 0.70, 0.18, 1.0),
        "emissive_strength": 2.0,
    },
    {
        "id": "aero",
        "base": "adventurer.glb",
        "weapon_r": "weapon-aero.glb",
        "weapon_l": "weapon-aero.glb",
        "target_height": 1.86,
        "primary": (0.08, 0.18, 0.16, 1.0),
        "secondary": (0.12, 0.34, 0.26, 1.0),
        "accent": (0.34, 0.82, 0.62, 1.0),
        "emissive": (0.12, 0.88, 0.56, 1.0),
        "emissive_strength": 2.2,
    },
    {
        "id": "umbra",
        "base": "soldier_w.glb",
        "weapon_r": "weapon-umbra.glb",
        "weapon_l": "weapon-umbra.glb",
        "target_height": 1.84,
        "primary": (0.09, 0.07, 0.13, 1.0),
        "secondary": (0.22, 0.10, 0.34, 1.0),
        "accent": (0.64, 0.34, 0.88, 1.0),
        "emissive": (0.68, 0.24, 1.0, 1.0),
        "emissive_strength": 2.4,
    },
]


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def cleanup_helper_meshes():
    """Remove unused glTF bone-shape icospheres if imported as loose meshes."""
    for obj in list(bpy.data.objects):
        if obj.type == "MESH" and obj.name.lower().startswith("icosphere"):
            bpy.data.objects.remove(obj, do_unlink=True)


def normalize_character_scale(arm, meshes, target_height):
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    min_z = 1e9
    max_z = -1e9
    for obj in meshes:
        ev = obj.evaluated_get(depsgraph)
        me = ev.to_mesh()
        mw = ev.matrix_world
        for v in me.vertices:
            wz = (mw @ v.co).z
            if wz < min_z:
                min_z = wz
            if wz > max_z:
                max_z = wz
        ev.to_mesh_clear()

    raw_h = max(0.01, max_z - min_z)
    scale_factor = target_height / raw_h
    arm.scale = (arm.scale.x * scale_factor, arm.scale.y * scale_factor, arm.scale.z * scale_factor)
    arm.location.z -= min_z * scale_factor
    bpy.context.view_layer.update()

    # Apply scale & location cleanly so sockets and animations work in 1:1 meters
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=True)
    bpy.context.view_layer.update()


def style_hero_materials(cfg):
    """Apply cohesive dark-fantasy PBR palette + emissive accents per hero."""
    for mat in bpy.data.materials:
        if not mat.node_tree:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        n = mat.name.lower()

        if "skin" in n:
            if "Roughness" in bsdf.inputs:
                bsdf.inputs["Roughness"].default_value = 0.56
            continue
        if "eye" in n:
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = cfg["emissive"]
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = cfg["emissive_strength"] * 0.9
            continue
        if "hair" in n or "eyebrow" in n:
            if "Roughness" in bsdf.inputs:
                bsdf.inputs["Roughness"].default_value = 0.52
            continue

        if any(k in n for k in ("gold", "trim", "accent", "light")):
            bsdf.inputs["Base Color"].default_value = cfg["accent"]
            bsdf.inputs["Metallic"].default_value = 0.85
            bsdf.inputs["Roughness"].default_value = 0.28
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = cfg["emissive"]
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = cfg["emissive_strength"] * 0.55
        elif any(k in n for k in ("metal", "armor", "grey")):
            bsdf.inputs["Base Color"].default_value = cfg["primary"]
            bsdf.inputs["Metallic"].default_value = 0.72
            bsdf.inputs["Roughness"].default_value = 0.36
        elif any(k in n for k in ("blue", "purple", "green", "red", "beige", "brown")):
            bsdf.inputs["Base Color"].default_value = cfg["secondary"]
            bsdf.inputs["Metallic"].default_value = 0.18
            bsdf.inputs["Roughness"].default_value = 0.62
        else:
            bsdf.inputs["Base Color"].default_value = cfg["primary"]
            bsdf.inputs["Roughness"].default_value = 0.55


def rotate_bone_world(arm, bone_name, euler_xyz_rad):
    """Apply an additive world-space rotation to a pose bone cleanly."""
    pb = arm.pose.bones.get(bone_name)
    if not pb:
        return
    pb.rotation_mode = "QUATERNION"
    world_delta = Euler(euler_xyz_rad, "XYZ").to_matrix()
    # Convert world delta into bone-local space via current posed orientation
    pose_rot_w = (arm.matrix_world @ pb.matrix).to_3x3().normalized()
    local_delta = (pose_rot_w.inverted() @ world_delta @ pose_rot_w).to_quaternion()
    pb.rotation_quaternion = (pb.rotation_quaternion @ local_delta).normalized()
    bpy.context.view_layer.update()


def aim_bone_dir_world(arm, child_name, parent_name, target_dir_world):
    """Rotate parent_name so vector(parent -> child) points along target_dir_world."""
    pb_p = arm.pose.bones.get(parent_name)
    pb_c = arm.pose.bones.get(child_name)
    if not pb_p or not pb_c:
        return
    bpy.context.view_layer.update()
    p_head = arm.matrix_world @ pb_p.head
    c_head = arm.matrix_world @ pb_c.head
    cur_dir = (c_head - p_head).normalized()
    tgt_dir = target_dir_world.normalized()
    if cur_dir.length < 1e-4 or tgt_dir.length < 1e-4:
        return
    q_world = cur_dir.rotation_difference(tgt_dir)
    pose_rot_w = (arm.matrix_world @ pb_p.matrix).to_3x3().normalized()
    local_delta = (pose_rot_w.inverted() @ q_world.to_matrix() @ pose_rot_w).to_quaternion()
    pb_p.rotation_mode = "QUATERNION"
    pb_p.rotation_quaternion = (pb_p.rotation_quaternion @ local_delta).normalized()
    bpy.context.view_layer.update()


def curl_fingers(arm, side, amount=1.0):
    """Curl all 4 fingers + thumb into a closed weapon-gripping fist."""
    # In character forward = -Y (glTF facing +Z in Three.js), palm faces inward/down after arm pose
    sgn = 1.0 if side == "L" else -1.0
    for f in ("Index", "Middle", "Ring", "Pinky"):
        for idx, ang in ((1, 68), (2, 82), (3, 52)):
            bn = f"{f}{idx}.{side}"
            if arm.pose.bones.get(bn):
                rotate_bone_world(arm, bn, (0.0, sgn * math.radians(ang * amount), 0.0))
    for idx, ang in ((1, 38), (2, 48), (3, 30)):
        bn = f"Thumb{idx}.{side}"
        if arm.pose.bones.get(bn):
            rotate_bone_world(arm, bn, (math.radians(-ang * amount), 0.0, sgn * math.radians(-22 * amount)))


def reset_pose(arm):
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.rotation_quaternion = Quaternion((1, 0, 0, 0))
        pb.location = Vector((0, 0, 0))
        pb.scale = Vector((1, 1, 1))
    bpy.context.view_layer.update()


def apply_stance_pose(arm, has_r, has_l, raise_r=0.0, raise_l=0.0, torso_pitch=0.0, torso_yaw=0.0, crouch=0.0, head_pitch=0.0):
    reset_pose(arm)

    # Subtle heroic lower/crouch via Hips
    hips = arm.pose.bones.get("Hips")
    if hips and abs(crouch) > 1e-4:
        # World Z offset converted into Hips parent space
        hips.location.y -= crouch

    if abs(torso_pitch) > 1e-4 or abs(torso_yaw) > 1e-4:
        rotate_bone_world(arm, "Torso", (math.radians(torso_pitch), 0.0, math.radians(torso_yaw)))
        rotate_bone_world(arm, "Chest", (math.radians(torso_pitch * 0.5), 0.0, math.radians(torso_yaw * 0.5)))

    if abs(head_pitch) > 1e-4:
        rotate_bone_world(arm, "Head", (math.radians(head_pitch), 0.0, 0.0))

    # Right arm (X- in Blender front=-Y): natural hero stance holding staff/halberd/blade upright forward
    if has_r:
        upper_dir_r = Vector((-0.44, -0.22 - raise_r * 0.25, -0.88 + raise_r * 0.72))
        lower_dir_r = Vector((-0.14, -0.84, 0.24 + raise_r * 0.65))
        aim_bone_dir_world(arm, "LowerArm.R", "UpperArm.R", upper_dir_r)
        aim_bone_dir_world(arm, "Hand.R", "LowerArm.R", lower_dir_r)
        # Keep hand palm vertical-inward so weapon shaft stands upright cleanly
        curl_fingers(arm, "R", amount=1.0)
    else:
        aim_bone_dir_world(arm, "LowerArm.R", "UpperArm.R", Vector((-0.26, -0.08, -0.96)))
        aim_bone_dir_world(arm, "Hand.R", "LowerArm.R", Vector((-0.14, -0.30, -0.94)))

    # Left arm (X+ in Blender front=-Y)
    if has_l:
        upper_dir_l = Vector((0.36, -0.24 - raise_l * 0.25, -0.90 + raise_l * 0.72))
        lower_dir_l = Vector((0.08, -0.86, 0.24 + raise_l * 0.62))
        aim_bone_dir_world(arm, "LowerArm.L", "UpperArm.L", upper_dir_l)
        aim_bone_dir_world(arm, "Hand.L", "LowerArm.L", lower_dir_l)
        curl_fingers(arm, "L", amount=1.0)
    else:
        aim_bone_dir_world(arm, "LowerArm.L", "UpperArm.L", Vector((0.26, -0.08, -0.96)))
        aim_bone_dir_world(arm, "Hand.L", "LowerArm.L", Vector((0.14, -0.30, -0.94)))

    bpy.context.view_layer.update()


def create_weapon_sockets(arm, has_r, has_l):
    """
    Create bone-parented socket_weapon_r / socket_weapon_l in the posed Idle grip stance,
    oriented upright along world +Z so vertical staffs/halberds/blades sit straight inside the fist.
    """
    apply_stance_pose(arm, has_r, has_l)
    bpy.context.view_layer.update()

    sockets = {}
    for side, sname in (("R", "socket_weapon_r"), ("L", "socket_weapon_l")):
        hand_bn = f"Hand.{side}"
        mid_bn = f"Middle1.{side}"
        pb_h = arm.pose.bones.get(hand_bn)
        pb_m = arm.pose.bones.get(mid_bn)
        if not pb_h:
            continue

        hand_w = arm.matrix_world @ pb_h.head
        palm_w = ((arm.matrix_world @ pb_m.head) * 0.62 + hand_w * 0.38) if pb_m else hand_w

        # Desired weapon world orientation: upright (+Z) with slight outward/forward hero tilt
        tilt_x = math.radians(-10)  # slight forward lean toward camera/enemy (-Y)
        tilt_y = math.radians(4 if side == "R" else -4)
        desired_rot_w = Euler((tilt_x, tilt_y, 0.0), "XYZ").to_matrix().to_4x4()
        desired_w = Matrix.Translation(palm_w) @ desired_rot_w

        empty = bpy.data.objects.new(sname, None)
        empty.empty_display_size = 0.12
        bpy.context.scene.collection.objects.link(empty)

        empty.parent = arm
        empty.parent_type = "BONE"
        empty.parent_bone = hand_bn

        # In Blender bone parenting, child attaches at bone TAIL
        bone_tail_mat = Matrix.Translation((0.0, pb_h.length, 0.0))
        parent_w = arm.matrix_world @ pb_h.matrix @ bone_tail_mat
        empty.matrix_parent_inverse = parent_w.inverted()
        empty.matrix_world = desired_w
        bpy.context.view_layer.update()
        sockets[sname] = empty

    return sockets


def keyframe_pose(arm, frame):
    for pb in arm.pose.bones:
        pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
        if pb.name == "Hips":
            pb.keyframe_insert(data_path="location", frame=frame)


def build_nla_clips(arm, has_r, has_l):
    """Bake all 6 required Elemental Arena NLA clips onto the unified armature."""
    if not arm.animation_data:
        arm.animation_data_create()

    # Clear existing tracks/actions
    for tr in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(tr)

    clip_specs = [
        (
            "Idle",
            [
                (1, dict(raise_r=0.00, raise_l=0.00, torso_pitch=0, torso_yaw=0, crouch=0.00, head_pitch=0)),
                (24, dict(raise_r=0.04, raise_l=0.03, torso_pitch=-2, torso_yaw=2, crouch=0.015, head_pitch=2)),
                (48, dict(raise_r=0.00, raise_l=0.00, torso_pitch=0, torso_yaw=0, crouch=0.00, head_pitch=0)),
            ],
        ),
        (
            "Showcase",
            [
                (1, dict(raise_r=0.0, raise_l=0.0, torso_pitch=0, torso_yaw=0, crouch=0.0, head_pitch=0)),
                (18, dict(raise_r=0.55, raise_l=0.30, torso_pitch=-8, torso_yaw=-14, crouch=-0.02, head_pitch=-6)),
                (42, dict(raise_r=0.62, raise_l=0.34, torso_pitch=-6, torso_yaw=10, crouch=-0.02, head_pitch=-4)),
                (60, dict(raise_r=0.0, raise_l=0.0, torso_pitch=0, torso_yaw=0, crouch=0.0, head_pitch=0)),
            ],
        ),
        (
            "CastSkill",
            [
                (1, dict(raise_r=0.0, raise_l=0.0, torso_pitch=0, torso_yaw=0, crouch=0.0, head_pitch=0)),
                (14, dict(raise_r=0.25, raise_l=0.25, torso_pitch=10, torso_yaw=-10, crouch=0.08, head_pitch=8)),
                (26, dict(raise_r=0.88, raise_l=0.60, torso_pitch=-10, torso_yaw=8, crouch=-0.02, head_pitch=-8)),
                (40, dict(raise_r=0.0, raise_l=0.0, torso_pitch=0, torso_yaw=0, crouch=0.0, head_pitch=0)),
            ],
        ),
        (
            "Hit",
            [
                (1, dict(raise_r=0.0, raise_l=0.0, torso_pitch=0, torso_yaw=0, crouch=0.0, head_pitch=0)),
                (6, dict(raise_r=-0.12, raise_l=-0.12, torso_pitch=-16, torso_yaw=-10, crouch=0.04, head_pitch=-14)),
                (20, dict(raise_r=0.0, raise_l=0.0, torso_pitch=0, torso_yaw=0, crouch=0.0, head_pitch=0)),
            ],
        ),
        (
            "Victory",
            [
                (1, dict(raise_r=0.0, raise_l=0.0, torso_pitch=0, torso_yaw=0, crouch=0.0, head_pitch=0)),
                (20, dict(raise_r=1.05, raise_l=0.85, torso_pitch=-8, torso_yaw=0, crouch=-0.03, head_pitch=-10)),
                (60, dict(raise_r=1.00, raise_l=0.80, torso_pitch=-6, torso_yaw=0, crouch=-0.02, head_pitch=-8)),
            ],
        ),
        (
            "Defeat",
            [
                (1, dict(raise_r=0.0, raise_l=0.0, torso_pitch=0, torso_yaw=0, crouch=0.0, head_pitch=0)),
                (24, dict(raise_r=-0.35, raise_l=-0.30, torso_pitch=22, torso_yaw=0, crouch=0.14, head_pitch=24)),
                (48, dict(raise_r=-0.38, raise_l=-0.32, torso_pitch=26, torso_yaw=0, crouch=0.16, head_pitch=28)),
            ],
        ),
    ]

    for clip_name, keyframes in clip_specs:
        act = bpy.data.actions.new(name=clip_name)
        arm.animation_data.action = act
        for frame, kwargs in keyframes:
            apply_stance_pose(arm, has_r, has_l, **kwargs)
            keyframe_pose(arm, frame)
        # Push to NLA track
        track = arm.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, 1, act)
        strip.action_frame_start = keyframes[0][0]
        strip.action_frame_end = keyframes[-1][0]
        arm.animation_data.action = None

    # Restore Idle pose as default visual state
    apply_stance_pose(arm, has_r, has_l)


def build_hero(cfg):
    clear_scene()
    base_path = os.path.join(CHARS_DIR, cfg["base"])
    bpy.ops.import_scene.gltf(filepath=base_path)
    cleanup_helper_meshes()

    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not arm or not meshes:
        raise RuntimeError(f"Invalid rigged base: {base_path}")

    normalize_character_scale(arm, meshes, cfg["target_height"])
    for m in meshes:
        if m.data and hasattr(m.data, "polygons"):
            for p in m.data.polygons:
                p.use_smooth = True
    style_hero_materials(cfg)

    has_r = cfg["weapon_r"] is not None
    has_l = cfg["weapon_l"] is not None
    create_weapon_sockets(arm, has_r, has_l)
    build_nla_clips(arm, has_r, has_l)

    # Count tris
    depsgraph = bpy.context.evaluated_depsgraph_get()
    tris = 0
    for m in meshes:
        ev = m.evaluated_get(depsgraph)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        ev.to_mesh_clear()

    out_path = os.path.join(OUT_DIR, f"{cfg['id']}.glb")
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_animations=True,
        export_nla_strips=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    size_kb = os.path.getsize(out_path) / 1024
    print(f"HERO_OK {cfg['id']}.glb | base={cfg['base']} | tris={tris} | size={size_kb:.1f} KB")
    if tris > 20000:
        print(f"WARNING: {cfg['id']} tris={tris} exceeds 20k budget")


def render_grip_preview():
    """Render Cycles CPU side-by-side preview of Marina holding staff + Ignis holding halberd."""
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 960
    scene.render.resolution_y = 600
    scene.render.filepath = PREVIEW_PNG

    world = bpy.data.worlds.new("GripWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.06, 0.08, 0.12, 1.0)
        bg.inputs[1].default_value = 1.1

    for hero_id, weapon_file, x_offset in (
        ("marina", "weapon-marina.glb", -0.85),
        ("ignis", "weapon-ignis.glb", 0.85),
    ):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_DIR, f"{hero_id}.glb"))
        imported = [o for o in bpy.data.objects if o not in before]
        arm = next((o for o in imported if o.type == "ARMATURE"), None)
        sock = next((o for o in imported if o.name.startswith("socket_weapon_r")), None)
        for o in imported:
            if o.parent is None:
                o.location.x += x_offset
        bpy.context.view_layer.update()

        if sock and weapon_file:
            w_before = set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=os.path.join(EQUIP_DIR, weapon_file))
            w_objs = [o for o in bpy.data.objects if o not in w_before and o.parent is None]
            for wo in w_objs:
                wo.parent = sock
                wo.matrix_parent_inverse = Matrix.Identity(4)
                wo.location = (0, 0, 0)
                wo.rotation_euler = (0, 0, 0)
        bpy.context.view_layer.update()

    # Key + fill lights
    key_d = bpy.data.lights.new("Key", type="SUN")
    key_d.energy = 3.2
    key_o = bpy.data.objects.new("Key", key_d)
    scene.collection.objects.link(key_o)
    key_o.rotation_euler = (math.radians(52), math.radians(10), math.radians(-25))

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 45.0
    cam_o = bpy.data.objects.new("Cam", cam_d)
    scene.collection.objects.link(cam_o)
    cam_o.location = (0.0, -3.55, 1.38)
    direction = Vector((0.0, 0.0, 1.05)) - cam_o.location
    cam_o.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_o

    os.makedirs(os.path.dirname(PREVIEW_PNG), exist_ok=True)
    bpy.ops.render.render(write_still=True)
    print(f"PREVIEW_OK {PREVIEW_PNG}")


def main():
    for cfg in HERO_CONFIGS:
        build_hero(cfg)
    render_grip_preview()


if __name__ == "__main__":
    main()
