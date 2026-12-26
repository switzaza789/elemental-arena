import json
import math
import os
import sys
import bpy
from mathutils import Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SPEC_PATH = os.path.join(REPO_ROOT, "scripts", "blender", "arena_layout_spec.json")
PROPS_DIR = os.path.join(REPO_ROOT, "assets", "props")
OUT_GLB = os.path.join(REPO_ROOT, "public", "models", "arena_diorama.glb")
PREVIEW_PNG = os.path.join(
    os.path.expanduser("~"),
    ".gemini",
    "antigravity",
    "brain",
    "1e49eaa3-326e-4693-8650-f46e0982a53c",
    "scratch",
    "diorama_preview.png",
)

with open(SPEC_PATH, "r", encoding="utf-8") as f:
    SPEC = json.load(f)

GROUND_Y = SPEC["coordinateSystem"]["courtyardGroundY"]  # -1.12 in Three.js Y-up
SAFE = SPEC["noSpawnSafeZone"]["boardAndPedestalsAabb"]


def three_to_blender(x, y, z):
    """Convert Three.js Y-up (x, y, z) to Blender Z-up (x, -z, y)."""
    return Vector((x, -z, y))


def blender_to_three(v):
    """Convert Blender Z-up Vector to Three.js Y-up (x, y, z)."""
    return (v.x, v.z, -v.y)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_hierarchy_world_aabb(objs):
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in objs:
        if obj.type != "MESH":
            continue
        eval_obj = obj.evaluated_get(depsgraph)
        for corner in eval_obj.bound_box:
            wc = eval_obj.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, wc.x)
            min_v.y = min(min_v.y, wc.y)
            min_v.z = min(min_v.z, wc.z)
            max_v.x = max(max_v.x, wc.x)
            max_v.y = max(max_v.y, wc.y)
            max_v.z = max(max_v.z, wc.z)
    return min_v, max_v


def import_and_place(prop_file, name, three_pos, rot_y_deg=0.0, target_height=None, uniform_scale=None):
    filepath = os.path.join(PROPS_DIR, prop_file)
    if not os.path.exists(filepath):
        raise FileNotFoundError(f"Missing CC0 prop: {filepath}")

    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=filepath)
    imported = [o for o in bpy.data.objects if o not in before]

    # Create parent empty so we can normalize pivot to bottom-center cleanly
    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)

    top_level = [o for o in imported if o.parent is None]
    for o in top_level:
        o.parent = root

    bpy.context.view_layer.update()
    min_v, max_v = get_hierarchy_world_aabb(imported)
    size = max_v - min_v
    center_xy = Vector(((min_v.x + max_v.x) * 0.5, (min_v.y + max_v.y) * 0.5, min_v.z))

    # Shift children so bottom-center sits at local (0, 0, 0)
    for o in top_level:
        o.location -= center_xy

    scale = 1.0
    if target_height is not None and size.z > 1e-4:
        scale = target_height / size.z
    elif uniform_scale is not None:
        scale = uniform_scale

    root.scale = (scale, scale, scale)
    root.rotation_euler = (0.0, 0.0, math.radians(rot_y_deg))
    root.location = three_to_blender(three_pos[0], three_pos[1], three_pos[2])

    bpy.context.view_layer.update()
    return root, imported


def darken_and_style_materials():
    """Subtly harmonize bright Quaternius materials to Elemental Arena dark-fantasy twilight palette."""
    for mat in bpy.data.materials:
        if not mat.use_nodes or not mat.node_tree:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        lname = mat.name.lower()
        # Add subtle warm emissive glow to flame/fire/gold materials (no extra PointLights!)
        if any(k in lname for k in ("fire", "flame", "ember", "glow")):
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (1.0, 0.45, 0.12, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = 3.5
        else:
            # Slightly deepen roughness so low-poly stone looks grounded under twilight HDRI
            if "Roughness" in bsdf.inputs and not bsdf.inputs["Roughness"].is_linked:
                bsdf.inputs["Roughness"].default_value = max(0.62, bsdf.inputs["Roughness"].default_value)


def verify_safe_zone(all_placed):
    violations = []
    total_tris = 0
    depsgraph = bpy.context.evaluated_depsgraph_get()

    for name, objs in all_placed:
        min_b, max_b = get_hierarchy_world_aabb(objs)
        # Convert corners to Three.js Y-up
        min_x, max_x = min_b.x, max_b.x
        min_y, max_y = min_b.z, max_b.z
        min_z, max_z = -max_b.y, -min_b.y

        # Check boardAndPedestalsAabb overlap
        overlap_x = (max_x > SAFE["minX"]) and (min_x < SAFE["maxX"])
        overlap_z = (max_z > SAFE["minZ"]) and (min_z < SAFE["maxZ"])
        if overlap_x and overlap_z:
            violations.append(
                f"{name} overlaps noSpawnSafeZone: X=[{min_x:.2f},{max_x:.2f}] Z=[{min_z:.2f},{max_z:.2f}]"
            )

        # Check foreground height limit for z > 6.2
        if max_z > 6.2 and max_y > 0.85:
            violations.append(
                f"{name} exceeds foreground maxY=0.8: maxY={max_y:.2f} at Z=[{min_z:.2f},{max_z:.2f}]"
            )

        for o in objs:
            if o.type == "MESH":
                eval_o = o.evaluated_get(depsgraph)
                mesh = eval_o.to_mesh()
                mesh.calc_loop_triangles()
                total_tris += len(mesh.loop_triangles)
                eval_o.to_mesh_clear()

    return total_tris, violations


def render_preview(diorama_objects):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 960
    scene.render.resolution_y = 540
    scene.render.filepath = PREVIEW_PNG

    # Dark twilight background
    world = bpy.data.worlds.new("PreviewWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.04, 0.05, 0.08, 1.0)
        bg.inputs[1].default_value = 0.9

    # Add temporary board footprint reference (deleted/ignored — preview only)
    bpy.ops.mesh.primitive_cube_add(size=1, location=three_to_blender(0, -0.24, 0))
    board_ref = bpy.context.active_object
    board_ref.scale = (13.6, 8.2, 0.48)
    mat = bpy.data.materials.new("BoardRefMat")
    mat.use_nodes = True
    mat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.14, 0.16, 0.22, 1.0)
    board_ref.data.materials.append(mat)

    # Key sun light
    light_data = bpy.data.lights.new(name="Sun", type="SUN")
    light_data.energy = 2.8
    light_obj = bpy.data.objects.new(name="Sun", object_data=light_data)
    scene.collection.objects.link(light_obj)
    light_obj.rotation_euler = (math.radians(48), math.radians(15), math.radians(-28))

    # Desktop camera from arena_layout_spec.json
    cam_data = bpy.data.cameras.new("DesktopCam")
    cam_data.lens = 30.0
    cam_obj = bpy.data.objects.new("DesktopCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_pos = three_to_blender(*SPEC["noSpawnSafeZone"]["cameraSightlineCorridor"]["desktopCameraPos"])
    look_at = three_to_blender(*SPEC["noSpawnSafeZone"]["cameraSightlineCorridor"]["desktopLookAt"])
    cam_obj.location = cam_pos
    direction = look_at - cam_pos
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    os.makedirs(os.path.dirname(PREVIEW_PNG), exist_ok=True)
    bpy.ops.render.render(write_still=True)


def main():
    clear_scene()

    # Curated dark-fantasy arena courtyard layout strictly inside recommendedDioramaZones
    # All coordinates in Three.js Y-up (x, y, z)
    placements = [
        # --- North Backdrop (z in [-14, -7.8]) ---
        ("arch.glb", "North_GrandArch", (0.0, GROUND_Y, -10.8), 0.0, 6.2),
        ("decorative_wall.glb", "North_Wall_W1", (-6.2, GROUND_Y, -10.6), 0.0, 3.8),
        ("decorative_wall.glb", "North_Wall_E1", (6.2, GROUND_Y, -10.6), 0.0, 3.8),
        ("column.glb", "North_Col_W", (-9.4, GROUND_Y, -9.8), 15.0, 5.2),
        ("column.glb", "North_Col_E", (9.4, GROUND_Y, -9.8), -15.0, 5.2),
        ("banner.glb", "North_Banner_W", (-4.2, GROUND_Y, -9.2), 12.0, 3.6),
        ("banner.glb", "North_Banner_E", (4.2, GROUND_Y, -9.2), -12.0, 3.6),
        ("torch.glb", "North_Torch_W", (-2.6, GROUND_Y, -8.8), 0.0, 2.5),
        ("torch.glb", "North_Torch_E", (2.6, GROUND_Y, -8.8), 0.0, 2.5),
        ("statue_horse.glb", "North_Statue_W", (-11.8, GROUND_Y, -9.2), 28.0, 3.8),
        ("statue_horse.glb", "North_Statue_E", (11.6, GROUND_Y, -9.2), -28.0, 3.8),
        ("dead_tree.glb", "North_Tree_W", (-14.2, GROUND_Y, -11.5), 35.0, 6.5),
        ("dead_tree.glb", "North_Tree_E", (14.0, GROUND_Y, -11.5), -40.0, 6.2),

        # --- West Flank (x in [-16, -10.8], z in [-8, 6]) ---
        ("column.glb", "West_Col_Mid", (-13.2, GROUND_Y, -3.4), 90.0, 4.8),
        ("column_broken.glb", "West_Col_Broken", (-13.6, GROUND_Y, 2.6), 40.0, 2.6),
        ("fence_straight.glb", "West_Fence_1", (-12.4, GROUND_Y, -6.0), 90.0, 1.8),
        ("fence_straight.glb", "West_Fence_2", (-12.4, GROUND_Y, -0.5), 90.0, 1.8),
        ("torch.glb", "West_Torch", (-11.8, GROUND_Y, -1.6), 90.0, 2.3),
        ("rock1.glb", "West_Rock_1", (-14.0, GROUND_Y, 4.2), 25.0, 1.4),

        # --- East Flank (x in [9.0, 16], z in [-8, 6]) ---
        ("column.glb", "East_Col_Mid", (11.8, GROUND_Y, -3.4), -90.0, 4.8),
        ("column_broken.glb", "East_Col_Broken", (11.6, GROUND_Y, 2.4), -35.0, 2.5),
        ("fence_straight.glb", "East_Fence_1", (11.0, GROUND_Y, -6.0), -90.0, 1.8),
        ("fence_straight.glb", "East_Fence_2", (11.0, GROUND_Y, -0.5), -90.0, 1.8),
        ("torch.glb", "East_Torch", (10.5, GROUND_Y, -1.6), -90.0, 2.3),
        ("banner.glb", "East_Banner", (11.8, GROUND_Y, 0.6), -80.0, 3.3),
        ("rock3.glb", "East_Rock_1", (12.8, GROUND_Y, 4.2), -20.0, 1.3),

        # --- South Corners Only (low rocks, maxY <= 0.8) ---
        ("rock1.glb", "South_Rock_W", (-12.6, GROUND_Y, 8.2), 15.0, 1.2),
        ("rock3.glb", "South_Rock_E", (11.4, GROUND_Y, 7.6), -45.0, 1.2),
    ]

    all_placed = []
    for prop_file, name, pos, rot_y, target_h in placements:
        _, objs = import_and_place(prop_file, name, pos, rot_y_deg=rot_y, target_height=target_h)
        all_placed.append((name, objs))

    darken_and_style_materials()
    total_tris, violations = verify_safe_zone(all_placed)

    print(f"DIORAMA_TRIS={total_tris}")
    if violations:
        for v in violations:
            print(f"VIOLATION: {v}")
        sys.exit(2)

    if total_tris > 35000:
        print(f"ERROR: Triangle budget exceeded ({total_tris} > 35000)")
        sys.exit(3)

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_apply=True,
    )

    file_size = os.path.getsize(OUT_GLB)
    print(f"EXPORTED={OUT_GLB} SIZE_BYTES={file_size} ({file_size / (1024*1024):.2f} MB)")
    if file_size > 5 * 1024 * 1024:
        print("ERROR: File size exceeds 5 MB")
        sys.exit(4)

    render_preview(all_placed)
    print(f"PREVIEW={PREVIEW_PNG}")


if __name__ == "__main__":
    main()
