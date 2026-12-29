import math
import os
import sys
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SCRATCH = r"C:\Users\ADMIN\.gemini\antigravity\brain\1e49eaa3-326e-4693-8650-f46e0982a53c\scratch"
GCD_DIR = os.path.join(SCRATCH, "gcd_assets")
ANIM_DIR = os.path.join(GCD_DIR, "anims")
EQUIP_DIR = os.path.join(REPO_ROOT, "public", "models", "equipment")
OUT_DIR = os.path.join(REPO_ROOT, "public", "models", "heroes")
PREVIEW_1 = os.path.join(SCRATCH, "gcd_preview_marina_ignis.png")
PREVIEW_2 = os.path.join(SCRATCH, "gcd_preview_terra_aero_umbra.png")

TARGET_TRIS = 20000

HERO_SPECS = [
    {
        "id": "ignis",
        "height": 1.92,
        "weapon_r": "weapon-ignis.glb",
        "weapon_l": None,
        "grip_r_mode": "polearm",
        "grip_l_mode": None,
        "clips": {
            "Idle": "sword_and_shield_idle.glb",
            "Showcase": "taunt.glb",
            "CastSkill": "sword_and_shield_attack.glb",
            "Hit": "hit_reaction.glb",
            "Victory": "victory_idle.glb",
            "Defeat": "defeat_idle.glb",
        },
    },
    {
        "id": "marina",
        "height": 1.80,
        "weapon_r": "weapon-marina.glb",
        "weapon_l": None,
        "grip_r_mode": "polearm",
        "grip_l_mode": None,
        "clips": {
            "Idle": "sword_and_shield_idle.glb",
            "Showcase": "taunt.glb",
            "CastSkill": "magic_1h_forward.glb",
            "Hit": "hit_reaction.glb",
            "Victory": "victory_idle.glb",
            "Defeat": "defeat_idle.glb",
        },
    },
    {
        "id": "terra",
        "height": 1.86,
        "weapon_r": None,
        "weapon_l": "weapon-terra.glb",
        "grip_r_mode": None,
        "grip_l_mode": "shield",
        "clips": {
            "Idle": "fight_idle.glb",
            "Showcase": "taunt.glb",
            "CastSkill": "sword_and_shield_attack.glb",
            "Hit": "hit_reaction.glb",
            "Victory": "victory_idle.glb",
            "Defeat": "defeat_idle.glb",
        },
    },
    {
        "id": "aero",
        "height": 1.84,
        "weapon_r": "weapon-aero.glb",
        "weapon_l": "weapon-aero.glb",
        "grip_r_mode": "blade",
        "grip_l_mode": "blade",
        "clips": {
            "Idle": "fight_idle.glb",
            "Showcase": "taunt.glb",
            "CastSkill": "sword_and_shield_attack.glb",
            "Hit": "hit_reaction.glb",
            "Victory": "victory_idle.glb",
            "Defeat": "defeat_idle.glb",
        },
    },
    {
        "id": "umbra",
        "height": 1.85,
        "weapon_r": "weapon-umbra.glb",
        "weapon_l": "weapon-umbra.glb",
        "grip_r_mode": "blade",
        "grip_l_mode": "blade",
        "clips": {
            "Idle": "fight_idle.glb",
            "Showcase": "taunt.glb",
            "CastSkill": "magic_1h_forward.glb",
            "Hit": "hit_reaction.glb",
            "Victory": "victory_idle.glb",
            "Defeat": "defeat_idle.glb",
        },
    },
]


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def remove_icospheres():
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name.lower().startswith("icosphere"):
            bpy.data.objects.remove(o, do_unlink=True)


def optimize_images(max_size=1024):
    """Resize embedded 4K/2K PBR textures down to 1024px JPEG/PNG for fast web loading."""
    for img in bpy.data.images:
        if img.source != "FILE" or img.size[0] == 0:
            continue
        w, h = img.size[0], img.size[1]
        if max(w, h) > max_size:
            scale = max_size / max(w, h)
            nw, nh = max(64, int(w * scale)), max(64, int(h * scale))
            img.scale(nw, nh)
            img.pack()


def normalize_character(arm, mesh, target_height):
    bpy.context.view_layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    ev = mesh.evaluated_get(depsgraph)
    me = ev.to_mesh()
    mw = ev.matrix_world
    min_z = min((mw @ v.co).z for v in me.vertices)
    max_z = max((mw @ v.co).z for v in me.vertices)
    ev.to_mesh_clear()

    raw_h = max(0.1, max_z - min_z)
    scale = target_height / raw_h
    root_empty = arm.parent
    target_obj = root_empty if root_empty else arm
    target_obj.scale = (
        target_obj.scale.x * scale,
        target_obj.scale.y * scale,
        target_obj.scale.z * scale,
    )
    target_obj.location.z -= min_z * scale
    bpy.context.view_layer.update()


def decimate_mesh(mesh, target_tris, hero_id=""):
    # Weld split glTF UV-seam vertices first (Blender stores UVs per face loop, so UVs stay intact!)
    # Use a tighter threshold for dense overlapping plate armor (ignis) so non-manifold plates don't collapse.
    bpy.ops.object.select_all(action="DESELECT")
    mesh.select_set(True)
    bpy.context.view_layer.objects.active = mesh
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    weld_thresh = 0.00015
    bpy.ops.mesh.remove_doubles(threshold=weld_thresh)
    bpy.ops.object.mode_set(mode="OBJECT")

    raw_polys = len(mesh.data.polygons)
    if raw_polys <= target_tris:
        for p in mesh.data.polygons:
            p.use_smooth = True
        return raw_polys
    if hero_id == "ignis":
        # Multi-layered armor needs higher decimate ratio (~55k tris -> ~2 MB Draco) to keep visor/plates crisp
        mod_c = mesh.modifiers.new(name="WebDecimate", type="DECIMATE")
        mod_c.decimate_type = "COLLAPSE"
        mod_c.ratio = min(1.0, 58000 / float(raw_polys))
        mod_c.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod_c.name)
    else:
        ratio = max(0.08, min(1.0, target_tris / float(raw_polys)))
        mod = mesh.modifiers.new(name="WebDecimate", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    for p in mesh.data.polygons:
        p.use_smooth = True
    return len(mesh.data.polygons)


def create_grip_socket(arm, side, socket_name, mode):
    """
    Create bone-parented Empty at the real Mixamo palm center (between Hand and Middle1),
    oriented perpendicular to the forearm so weapons/shields are gripped naturally in the fist!
    """
    hand_bn = f"mixamorig:{'Right' if side == 'R' else 'Left'}Hand"
    mid_bn = f"mixamorig:{'Right' if side == 'R' else 'Left'}HandMiddle1"
    idx_bn = f"mixamorig:{'Right' if side == 'R' else 'Left'}HandIndex1"
    pb_h = arm.data.bones.get(hand_bn)
    pb_m = arm.data.bones.get(mid_bn)
    pb_i = arm.data.bones.get(idx_bn)
    if not pb_h:
        return None

    # Compute world rest-pose palm center
    hw = arm.matrix_world @ pb_h.head_local
    mw = arm.matrix_world @ pb_m.head_local if pb_m else hw
    iw = arm.matrix_world @ pb_i.head_local if pb_i else mw
    palm_center = hw * 0.38 + mw * 0.42 + iw * 0.20

    # In T-pose facing -Y (glTF +Z), arm runs along -X (right) / +X (left), fingers extend along ±X,
    # palm faces down (-Z), thumb faces forward (-Y).
    # For a vertical polearm/blade held in a curled fist:
    # Weapon local +Z runs along forward (-Y) so when the arm swings down & forward in Idle it stands UP!
    # Weapon local +Y faces UP (+Z) / out so blade edge faces forward.
    if mode == "shield":
        # Shield mounts on outer forearm/back of left hand, lowered so Terra's face stays unobstructed
        rot_w = Euler((math.radians(-90.0), 0.0, math.radians(-85.0)), "XYZ").to_matrix().to_4x4()
        palm_center = palm_center + Vector((0.14, -0.06, -0.18))
        scale_val = 0.72
    else:
        # Polearm & blade: shaft lies across palm along world Y axis (from pinky to thumb/index)
        # Weapon +Z points forward (-Y) in T-pose so blade points straight up when fist rotates
        rot_w = Euler((math.radians(90.0), 0.0, 0.0), "XYZ").to_matrix().to_4x4()
        scale_val = 1.0

    empty = bpy.data.objects.new(socket_name, None)
    empty.empty_display_size = 0.08
    bpy.context.scene.collection.objects.link(empty)

    empty.parent = arm
    empty.parent_type = "BONE"
    empty.parent_bone = hand_bn

    # Blender bone parenting attaches at bone TAIL in rest pose
    tail_mat = Matrix.Translation((0.0, pb_h.length, 0.0))
    parent_rest_w = arm.matrix_world @ pb_h.matrix_local @ tail_mat
    empty.matrix_parent_inverse = parent_rest_w.inverted()
    empty.matrix_world = Matrix.Translation(palm_center) @ rot_w @ Matrix.Scale(scale_val, 4)
    bpy.context.view_layer.update()
    return empty


def load_mocap_clips_to_nla(arm, clip_map):
    """Import each Mixamo-compatible OpenGame GCD mocap .glb and push onto hero NLA tracks."""
    if not arm.animation_data:
        arm.animation_data_create()
    for tr in list(arm.animation_data.nla_tracks):
        arm.animation_data.nla_tracks.remove(tr)

    valid_bones = {b.name for b in arm.data.bones}
    idle_act = None

    for clip_name, anim_file in clip_map.items():
        path = os.path.join(ANIM_DIR, anim_file)
        before_objs = set(bpy.data.objects)
        before_acts = set(bpy.data.actions)
        bpy.ops.import_scene.gltf(filepath=path)
        new_objs = [o for o in bpy.data.objects if o not in before_objs]
        new_acts = [a for a in bpy.data.actions if a not in before_acts]

        if not new_acts:
            for o in new_objs:
                bpy.data.objects.remove(o, do_unlink=True)
            print(f"  WARN no action in {anim_file}")
            continue

        src_act = new_acts[0].copy()
        src_act.name = clip_name

        # Remove FCurves targeting bones not in the 52-bone rig (*_End) or Hips scale
        # Blender 5.x stores curves in layers/strips/channelbags; support both APIs safely
        if hasattr(src_act, "layers"):
            for layer in src_act.layers:
                for strip in layer.strips:
                    for bag in getattr(strip, "channelbags", []):
                        to_del = []
                        for fc in bag.fcurves:
                            dp = fc.data_path
                            if dp.startswith('pose.bones["'):
                                bname = dp.split('"')[1]
                                if bname not in valid_bones:
                                    to_del.append(fc)
                                elif dp.endswith(".location") and bname != "mixamorig:Hips":
                                    to_del.append(fc)
                            else:
                                to_del.append(fc)
                        for fc in to_del:
                            bag.fcurves.remove(fc)
        elif hasattr(src_act, "fcurves"):
            to_del = []
            for fc in src_act.fcurves:
                dp = fc.data_path
                if dp.startswith('pose.bones["'):
                    bname = dp.split('"')[1]
                    if bname not in valid_bones:
                        to_del.append(fc)
                    elif dp.endswith(".location") and bname != "mixamorig:Hips":
                        to_del.append(fc)
                else:
                    to_del.append(fc)
            for fc in to_del:
                src_act.fcurves.remove(fc)

        # Clean up imported helper armature/objects and original action
        for o in new_objs:
            bpy.data.objects.remove(o, do_unlink=True)
        for a in new_acts:
            if a != src_act:
                bpy.data.actions.remove(a)

        # Push onto NLA track
        f_start = int(max(0, src_act.frame_range[0]))
        f_end = int(max(f_start + 1, src_act.frame_range[1]))
        # Keep Idle short & responsive (first 48–72 frames), Hit snappy (first 24 frames)
        if clip_name == "Hit":
            f_end = min(f_end, f_start + 24)
        track = arm.animation_data.nla_tracks.new()
        track.name = clip_name
        strip = track.strips.new(clip_name, 1, src_act)
        strip.action_frame_start = f_start
        strip.action_frame_end = f_end
        if clip_name == "Idle":
            idle_act = src_act

    # Leave Idle as active frame 1 for static preview
    if idle_act:
        arm.animation_data.action = idle_act
        bpy.context.scene.frame_set(1)
        bpy.context.view_layer.update()


def build_one_hero(spec):
    clear_scene()
    src_glb = os.path.join(GCD_DIR, f"{spec['id']}.glb")
    bpy.ops.import_scene.gltf(filepath=src_glb)
    remove_icospheres()

    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if not arm or not meshes:
        raise RuntimeError(f"Missing armature/mesh in {src_glb}")
    mesh = meshes[0]

    normalize_character(arm, mesh, spec["height"])
    final_tris = decimate_mesh(mesh, TARGET_TRIS, spec["id"])
    optimize_images(max_size=1024)

    # Create bone-parented grip sockets in rest pose BEFORE applying mocap animations
    create_grip_socket(arm, "R", "socket_weapon_r", spec["grip_r_mode"] or "blade")
    create_grip_socket(arm, "L", "socket_weapon_l", spec["grip_l_mode"] or "blade")

    load_mocap_clips_to_nla(arm, spec["clips"])

    # Clear active action before glTF export so all 6 NLA tracks export cleanly
    arm.animation_data.action = None
    out_glb = os.path.join(OUT_DIR, f"{spec['id']}.glb")
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        export_yup=True,
        export_animations=True,
        export_nla_strips=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="JPEG",
        export_image_quality=85,
    )
    size_mb = os.path.getsize(out_glb) / (1024 * 1024)
    print(f"HERO_OK {spec['id']}.glb | tris={final_tris} | size={size_mb:.2f} MB")


def render_preview_group(entries, out_png, cam_loc, cam_target):
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 1080
    scene.render.resolution_y = 600
    scene.render.filepath = out_png

    world = bpy.data.worlds.new("PrevW")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.08, 0.09, 0.13, 1.0)
    world.node_tree.nodes["Background"].inputs[1].default_value = 1.2

    for hero_id, w_r, w_l, x_off in entries:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_DIR, f"{hero_id}.glb"))
        imp = [o for o in bpy.data.objects if o not in before]
        arm = next((o for o in imp if o.type == "ARMATURE"), None)
        for o in imp:
            if o.parent is None:
                o.location.x += x_off
        if arm and arm.animation_data and arm.animation_data.nla_tracks:
            idle_tr = next((t for t in arm.animation_data.nla_tracks if "Idle" in t.name), None)
            if idle_tr and idle_tr.strips:
                arm.animation_data.action = idle_tr.strips[0].action
        bpy.context.scene.frame_set(10)
        bpy.context.view_layer.update()

        for sname, wfile in (("socket_weapon_r", w_r), ("socket_weapon_l", w_l)):
            if not wfile:
                continue
            sock = next((o for o in imp if o.name.startswith(sname)), None)
            if not sock:
                continue
            wb = set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=os.path.join(EQUIP_DIR, wfile))
            for wo in [o for o in bpy.data.objects if o not in wb and o.parent is None]:
                wo.parent = sock
                wo.matrix_parent_inverse = Matrix.Identity(4)
                wo.location = (0, 0, 0)
                wo.rotation_euler = (0, 0, 0)
        bpy.context.view_layer.update()

    key = bpy.data.lights.new("Key", "SUN")
    key.energy = 3.6
    ko = bpy.data.objects.new("Key", key)
    scene.collection.objects.link(ko)
    ko.rotation_euler = (math.radians(52), math.radians(12), math.radians(-22))

    cam = bpy.data.cameras.new("Cam")
    cam.lens = 42.0
    co = bpy.data.objects.new("Cam", cam)
    scene.collection.objects.link(co)
    co.location = cam_loc
    co.rotation_euler = (Vector(cam_target) - co.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = co

    bpy.ops.render.render(write_still=True)
    print(f"PREVIEW_OK {out_png}")


def main():
    only = set(os.environ.get("ONLY_HEROES", "").split(",")) - {""}
    for spec in HERO_SPECS:
        if only and spec["id"] not in only:
            continue
        build_one_hero(spec)
    render_preview_group(
        [("marina", "weapon-marina.glb", None, -0.85), ("ignis", "weapon-ignis.glb", None, 0.85)],
        PREVIEW_1,
        (0.0, -3.5, 1.3),
        (0.0, 0.0, 1.0),
    )
    render_preview_group(
        [
            ("terra", None, "weapon-terra.glb", -1.4),
            ("aero", "weapon-aero.glb", "weapon-aero.glb", 0.0),
            ("umbra", "weapon-umbra.glb", "weapon-umbra.glb", 1.4),
        ],
        PREVIEW_2,
        (0.0, -4.3, 1.35),
        (0.0, 0.0, 0.98),
    )


if __name__ == "__main__":
    main()
