"""
Headless Blender 5.1 GLB Decimator for Elemental Arena Heroes.
Reduces mesh triangle count to 15,000-20,000 tris while preserving
HeroRig bones, weapon sockets, PBR materials, and all 6 NLA clips.

Usage:
  blender -b -P scripts/blender/decimate_heroes.py -- <glb_path> [target_tris]
"""

import sys
from pathlib import Path
import bpy


REQUIRED_CLIPS = {"Idle", "Showcase", "CastSkill", "Hit", "Victory", "Defeat"}
MIN_MESH_TRIS = 250  # Keep small detail meshes (eyes, jewels, trims) untouched


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mesh_tri_count(obj: bpy.types.Object) -> int:
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    mesh = eval_obj.to_mesh()
    try:
        mesh.calc_loop_triangles()
        return len(mesh.loop_triangles)
    finally:
        eval_obj.to_mesh_clear()


def total_tri_count() -> int:
    return sum(mesh_tri_count(o) for o in bpy.data.objects if o.type == "MESH")


def decimate_glb(glb_path: Path, target_tris: int = 17500) -> None:
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    bpy.context.view_layer.update()

    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    counts = {o.name: mesh_tri_count(o) for o in meshes}
    before_total = sum(counts.values())
    fixed_tris = sum(c for c in counts.values() if c < MIN_MESH_TRIS)
    reducible_tris = before_total - fixed_tris

    if before_total <= 20000:
        print(f"[SKIP] {glb_path.name} already at {before_total} tris (<= 20,000)")
        return

    desired_reducible = max(1000, target_tris - fixed_tris)
    ratio = max(0.05, min(0.95, desired_reducible / max(1, reducible_tris)))

    print(
        f"[DECIMATE] {glb_path.name}: before={before_total} tris "
        f"(fixed={fixed_tris}, reducible={reducible_tris}), ratio={ratio:.4f}"
    )

    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        if counts[obj.name] < MIN_MESH_TRIS:
            continue
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        mod = obj.modifiers.new(name="DecimateOpt", type="DECIMATE")
        mod.decimate_type = "COLLAPSE"
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        obj.select_set(False)

    bpy.context.view_layer.update()
    after_total = total_tri_count()
    print(f"[RESULT] {glb_path.name}: after={after_total} tris")

    # Export with Draco compression & NLA_TRACKS
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_apply=False,
    )

    # Round-trip audit in fresh scene
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    bpy.context.view_layer.update()

    audit_tris = total_tri_count()
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    assert arm is not None, f"Missing Armature in {glb_path.name}"
    bone_count = len(arm.data.bones)
    assert bone_count >= 15, f"Expected >= 15 bones, got {bone_count}"

    names = {o.name for o in bpy.data.objects}
    assert any(n.startswith("socket_weapon_r") for n in names), "Missing socket_weapon_r"
    assert any(n.startswith("socket_weapon_l") for n in names), "Missing socket_weapon_l"

    clips = set()
    if arm.animation_data:
        for tr in arm.animation_data.nla_tracks:
            clips.add(tr.name)
            for st in tr.strips:
                if st.action:
                    clips.add(st.action.name)
    for act in bpy.data.actions:
        clips.add(act.name)

    missing = REQUIRED_CLIPS - clips
    assert not missing, f"Missing clips in {glb_path.name}: {missing}"
    assert 15000 <= audit_tris <= 20000, (
        f"Triangle count {audit_tris} out of [15000, 20000] for {glb_path.name}"
    )

    size_kb = glb_path.stat().st_size / 1024
    print(
        f"[AUDIT PASS] {glb_path.name}: {audit_tris} tris, {size_kb:.1f} KB, "
        f"{bone_count} bones, clips={sorted(REQUIRED_CLIPS & clips)}"
    )


def main() -> None:
    argv = sys.argv
    if "--" not in argv:
        raise SystemExit("Pass GLB path after --")
    args = argv[argv.index("--") + 1 :]
    glb_path = Path(args[0]).resolve()
    target_tris = int(args[1]) if len(args) > 1 else 17500
    decimate_glb(glb_path, target_tris)


if __name__ == "__main__":
    main()
