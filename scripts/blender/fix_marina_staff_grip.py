import math
import os
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MARINA_GLB = os.path.join(REPO_ROOT, "public", "models", "heroes", "marina.glb")
WEAPON_GLB = os.path.join(REPO_ROOT, "public", "models", "equipment", "weapon-marina.glb")
PREVIEW_PNG = os.path.join(
    os.path.expanduser("~"),
    ".gemini",
    "antigravity",
    "brain",
    "1e49eaa3-326e-4693-8650-f46e0982a53c",
    "scratch",
    "marina_grip_fixed.png",
)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=MARINA_GLB)

    # Remove loose glTF bone-shape icosphere if imported
    for o in list(bpy.data.objects):
        if o.type == "MESH" and o.name.lower().startswith("icosphere"):
            bpy.data.objects.remove(o, do_unlink=True)

    arm = bpy.data.objects.get("HeroRig")
    sock = bpy.data.objects.get("socket_weapon_r")
    if not arm or not sock:
        raise RuntimeError("Missing HeroRig or socket_weapon_r in marina.glb")

    bpy.context.view_layer.update()
    cur_w = sock.matrix_world.copy()

    # Offset slightly outward (-X) and forward (-Y) from palm center + slight heroic tilt
    # so the trident staff clears the snow shawl, hood, and bell sleeve cleanly.
    new_pos = cur_w.translation + Vector((-0.055, -0.075, -0.01))
    new_rot = Euler((math.radians(-7.0), math.radians(-6.0), 0.0), "XYZ").to_matrix().to_4x4()
    sock.matrix_world = Matrix.Translation(new_pos) @ new_rot
    bpy.context.view_layer.update()

    # Verify tri count & animations
    depsgraph = bpy.context.evaluated_depsgraph_get()
    tris = 0
    for o in bpy.data.objects:
        if o.type == "MESH":
            ev = o.evaluated_get(depsgraph)
            me = ev.to_mesh()
            me.calc_loop_triangles()
            tris += len(me.loop_triangles)
            ev.to_mesh_clear()

    actions = sorted(a.name for a in bpy.data.actions)
    print(f"MARINA_TRIS={tris} ACTIONS={actions}")

    # Export updated marina.glb preserving HeroRig + all 6 NLA clips + Draco
    bpy.ops.export_scene.gltf(
        filepath=MARINA_GLB,
        export_format="GLB",
        export_yup=True,
        export_animations=True,
        export_nla_strips=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )
    print(f"EXPORTED={MARINA_GLB} SIZE_KB={os.path.getsize(MARINA_GLB) / 1024:.1f}")

    # Attach weapon-marina.glb temporarily for Cycles CPU verification preview
    w_before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=WEAPON_GLB)
    for wo in [o for o in bpy.data.objects if o not in w_before and o.parent is None]:
        wo.parent = sock
        wo.matrix_parent_inverse = Matrix.Identity(4)
        wo.location = (0, 0, 0)
        wo.rotation_euler = (0, 0, 0)
    bpy.context.view_layer.update()

    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.render.filepath = PREVIEW_PNG

    world = bpy.data.worlds.new("PreviewW")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.08, 0.1, 0.14, 1.0)

    key = bpy.data.lights.new("Key", "SUN")
    key.energy = 3.5
    ko = bpy.data.objects.new("Key", key)
    scene.collection.objects.link(ko)
    ko.rotation_euler = (math.radians(55), 0, math.radians(-30))

    cam = bpy.data.cameras.new("Cam")
    cam.lens = 50.0
    co = bpy.data.objects.new("Cam", cam)
    scene.collection.objects.link(co)
    co.location = (-1.15, -2.5, 1.25)
    co.rotation_euler = (Vector((-0.22, -0.1, 1.05)) - co.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = co

    os.makedirs(os.path.dirname(PREVIEW_PNG), exist_ok=True)
    bpy.ops.render.render(write_still=True)
    print(f"PREVIEW={PREVIEW_PNG}")


if __name__ == "__main__":
    main()
