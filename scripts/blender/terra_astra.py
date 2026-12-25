"""Terra | blender -b --factory-startup -P scripts/blender/terra_astra.py"""

import os
import sys
import bpy, bmesh, math, json, struct
from math import sin, cos, pi, radians
from mathutils import Vector as V
from pathlib import Path

BASE = Path(__file__).resolve().parents[2]
OUT = BASE / "public/models"

if not bpy.app.background:
    raise RuntimeError("Run in background Blender. HeroRig resets the scene.")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = "CYCLES"


def obj(name, data=None, parent=None, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, data)
    scene.collection.objects.link(o)
    o["astra"] = True
    o.parent = parent
    o.location = loc
    if not data:
        o.empty_display_size = 0.025
    return o


mats = []


def mat(name, c, m=0.0, r=0.45, fire=False):
    a = bpy.data.materials.new(name)
    a.use_nodes = True
    a.diffuse_color = (*c, 1)
    p = a.node_tree.nodes.get("Principled BSDF").inputs
    for k, v in [("Base Color", (*c, 1)), ("Metallic", m), ("Roughness", r)]:
        p[k].default_value = v
    if fire:
        p["Emission Color"].default_value = (1, 0.32, 0.04, 1)
        p["Emission Strength"].default_value = 5
    tree = a.node_tree
    color = tree.nodes.new("ShaderNodeVertexColor")
    color.layer_name = "Color"
    color.location = (-680, 200)
    mix = tree.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs[0].default_value = 1
    mix.inputs[6].default_value = (*c, 1)
    mix.location = (-420, 240)
    tree.links.new(color.outputs["Color"], mix.inputs[7])
    tree.links.new(mix.outputs[2], p["Base Color"])
    mats.append(a)
    return len(mats) - 1


S = mat("Volcanic granite", (0.092, 0.111, 0.129), 0.21, 0.55)
G = mat("Burnished gold", (0.89, 0.525, 0.146), 0.91, 0.28)
E = mat("Solar amber", (1, 0.38, 0.012), 0.1, 0.28, True)
D = mat("Obsidian", (0.014, 0.013, 0.019), 0.34, 0.53)
H = mat("Split granite", (0.207, 0.227, 0.236), 0.33, 0.42)
B = mat("Ancient bronze", (0.42, 0.194, 0.063), 0.84, 0.36)
R = mat("Black basalt", (0.045, 0.048, 0.056), 0.19, 0.7)
OUTER = mat("Ochre mantle", (0.392, 0.127, 0.017), 0, 0.85)
INNER = mat("Charcoal lining", (0.023, 0.019, 0.018), 0, 0.92)
hero = obj("hero_terra_root")
base = obj("pedestal_ring", None, hero)
legs = obj("legs_group", None, hero, (0, 0, 0.1))
body = obj("torso_group", None, hero, (0, 0, 0.96))
mount = obj("socket_armor", None, body, (0, 0.42, 0))
obj("socket_back", None, body, (0, 0.22, 0.44))
cape = obj("cape_group", None, body, (0, 0.22, 0.46))
head = obj("head_group", None, body, (0, 0, 0.58))
obj("socket_helm", None, head, (0, 0, 0.26))

weapon = obj("weapon_terra_root")
bpy.context.view_layer.update()


# Each sculpt is batched by articulated node. All patterns in metres.
def begin(parent, offset=None):
    global bm, group, origin, detail, fabric
    group = parent
    origin = V(offset) if offset is not None else parent.matrix_world.translation.copy()
    bm = bmesh.new()
    detail = bmesh.new()
    fabric = bmesh.new()


def face(v, m):
    f = bm.faces.new(v)
    f.material_index = m


def row(points):
    return [bm.verts.new(V(p) - origin) for p in points]


def bridge(a, b, m, closed=True):
    for i in range(len(a) if closed else len(a) - 1):
        j = (i + 1) % len(a)
        face([a[i], a[j], b[j], b[i]], m)


def evaluate(cage, cloth=False):
    # Preserve the control cage until Catmull-Clark has evaluated the quads.
    if not cloth:
        bmesh.ops.recalc_face_normals(cage, faces=list(cage.faces))
        cage.normal_update()
        crease = cage.edges.layers.float.new("crease_edge")
        for e in cage.edges:
            e[crease] = 0.72 if e.calc_face_angle() > radians(52) else 0
    mesh = bpy.data.meshes.new("Control cage")
    cage.to_mesh(mesh)
    cage.free()
    for m in mats:
        mesh.materials.append(m)
    part = obj("Control cage", mesh)
    sub = part.modifiers.new("Sculpt", "SUBSURF")
    sub.subdivision_type = "CATMULL_CLARK"
    sub.levels = sub.render_levels = 2 if cloth else 1
    if cloth:
        lining = part.modifiers.new("Lined hem", "SOLIDIFY")
        lining.thickness = 0.014
        lining.offset = 0
        lining.material_offset = 1 if group == cape else 0
        bevel = part.modifiers.new("Rolled hem", "BEVEL")
        bevel.limit_method = "ANGLE"
        bevel.angle_limit = radians(65)
        bevel.width = 0.003
        bevel.segments = 2
    # Collapse redundant samples on flatter spans before rejoining the small ornaments.
    reduce = part.modifiers.new("Web budget", "DECIMATE")
    reduce.ratio = 0.59 if cloth else 0.66 if group == weapon else 0.72
    deps = bpy.context.evaluated_depsgraph_get()
    evaluated = part.evaluated_get(deps)
    detail.from_mesh(evaluated.to_mesh())
    evaluated.to_mesh_clear()
    bpy.data.objects.remove(part, do_unlink=True)
    bpy.data.meshes.remove(mesh)


def finish(name):
    if len(bm.faces):
        evaluate(bm)
    else:
        bm.free()
    if len(fabric.faces):
        evaluate(fabric, True)
    else:
        fabric.free()
    bmesh.ops.recalc_face_normals(detail, faces=list(detail.faces))
    assert all(e.is_manifold for e in detail.edges), name
    me = bpy.data.meshes.new(name)
    detail.to_mesh(me)
    detail.free()
    for m in mats:
        me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
    me.update()
    part = obj(name, me, group)
    split = part.modifiers.new("Crisp arrises", "EDGE_SPLIT")
    split.split_angle = math.radians(52)
    split.use_edge_sharp = False
    return part


def textile(grid, m):
    global bm
    original, bm = bm, fabric
    rings = [row(line) for line in grid]
    for a, b in zip(rings, rings[1:]):
        bridge(a, b, m, False)
    bm = original


def drape(name):
    begin(cape)

    # Increasing pleat amplitude, swept centreline and a scalloped bias cut.
    def fold(u, t):
        phase = 4 * pi * u + 0.72 * sin(4 * t + u)
        return (
            0.29 * u + 0.33 * u * t + 0.105 * t * t + 0.033 * t * sin(6 * t + 2 * u),
            0.197
            + 0.32 * t
            + 0.078 * sin(2 * pi * t)
            - 0.126 * t * u * u
            + (0.034 + 0.073 * t) * sin(phase)
            + 0.019 * t * sin(2 * phase + 0.7)
            + 0.054 * (1 - u * u) ** 5 * (1 - t) ** 9,
            1.458 - 0.043 * u * u - t * (1.253 - 0.134 * u * u + 0.045 * sin(8 * u) + 0.023 * cos(14 * u)),
        )

    grid = []
    for t in (0, 0.11, 0.31, 0.55, 0.76, 0.91, 0.945, 0.958, 0.98, 1):
        line = []
        for i in range(33):
            u = i / 16 - 1
            x, y, z = fold(u, t)
            line.append((x, y, z + t**14 * (0.018 * sin(i * 13) + 0.031 * (i in (7, 19, 27)))))
        grid.append(line)
    textile(grid, OUTER)
    for f in fabric.faces:
        j, i = divmod(f.index, 32)
        if j == 6 or i in (1, 30):
            f.material_index = INNER
    finish(name)


def shell(rows, m, bands=None):
    rings = [row(a) for a in rows]
    face(rings[0], m)
    for i, (a, b) in enumerate(zip(rings, rings[1:])):
        bridge(a, b, (bands or {}).get(i, m))
    face(rings[-1], m)


# z, horizontal and sagittal radii, optional centre x/y, keel drop
def loft(m, profiles, n=12, bands=None, phase=0):
    rows = []
    for z, w, d, *args in profiles:
        x, y, k = (args + [0, 0, 0])[:3]
        rows.append(
            [
                (x + w * sin(t), y - d * cos(t), z - k * max(0, cos(t)) ** 5)
                for t in (2 * pi * i / n + phase for i in range(n))
            ]
        )
    shell(rows, m, bands)


def sweep(m, pts, r, n=7, bands=None):
    global bm
    original = bm
    if (
        group != weapon
        and max(r if isinstance(r, list) else [r]) < 0.03
        and not group.name.startswith("arm_")
    ):
        bm = detail
    pts = list(map(V, pts))
    rs = r if isinstance(r, list) else [r] * len(pts)
    rows = []
    u = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(0, i - 1)]).normalized()
        if u is None:
            u = V((0, 1, 0)) if abs(t.y) < 0.9 else V((1, 0, 0))
        v = t.cross(u).normalized()
        u = v.cross(t).normalized()
        rows.append([p + rs[i] * (u * cos(j * 2 * pi / n) + v * sin(j * 2 * pi / n)) for j in range(n)])
    shell(rows, m, bands)
    bm = original


# Raised repoussé plate with folded edge and a hand-placed high point.
def plate(m, p, peak, edge=H, depth=0.025, lip=0.09):
    global bm
    original = bm
    if group != weapon and (len(p) == 4 or m == E):
        bm = detail
    c = V(peak)
    a = row([V(q) + V((0, depth, 0)) for q in p])
    b = row(p)
    d = row([V(q).lerp(c, lip) - V((0, 0.003, 0)) for q in p])
    face(a, m)
    bridge(a, b, m)
    bridge(b, d, edge)
    tip = row([peak])[0]
    for i in range(len(p)):
        face([d[i - 1], d[i], tip], m)
    bm = original


def mirror(s, p):
    return [(s * x, y, z) for x, y, z in p]


def kite(m, x, y, z, w, h, edge=G):
    plate(
        m,
        [(x - w, y, z), (x, y, z + h), (x + w, y, z), (x, y, z - h)],
        (x, y - w * 0.53, z),
        edge,
        0.015 if m == E else max(0.024, w * 0.69),
        0.16,
    )


begin(base)
loft(
    R,
    [
        (0, 0.505, 0.505),
        (0.012, 0.53, 0.53),
        (0.027, 0.53, 0.53),
        (0.034, 0.5, 0.5),
        (0.069, 0.5, 0.5),
        (0.077, 0.518, 0.518),
        (0.089, 0.515, 0.515),
        (0.10, 0.485, 0.485),
    ],
    8,
    {1: B, 2: G, 4: B, 5: G},
    pi / 8,
)
for rad in [0.422, 0.438]:
    path = [(rad * sin(i * pi / 4 + pi / 8), -rad * cos(i * pi / 4 + pi / 8), 0.098) for i in range(9)]
    sweep(G, path, 0.003, 5)
for i in range(8):
    t = i * pi / 4

    def stone(x, y, z):
        return (x * cos(t) - y * sin(t), x * sin(t) + y * cos(t), z)

    for j in range(-3, 4):
        sweep(B, [stone(j * 0.047 - 0.01, -0.462, 0.035), stone(j * 0.047 + 0.01, -0.462, 0.068)], 0.003, 5)
finish("Eight seals • basalt")


# Patterns use world coordinates. The arm shells and their ramparts move together.
sides = (-1, 1)
arms = {}
for s, side in [(-1, "r"), (1, "l")]:
    arms[s] = obj(f"arm_{side}_group", None, body, (s * 0.40, 0, 0.44))
    obj(f"socket_weapon_{side}", None, arms[s], (s * 0.08, -0.22, -0.50))
bpy.context.view_layer.update()


def collar(x, y, z, w, d, h, m=S, drop=0, n=10):
    """Flared ashlar course with a recessed foot and two polished arrises."""
    loft(
        m,
        [
            (z, w * 0.91, d * 0.91, x, y, drop),
            (z + 0.009, w, d, x, y, drop),
            (z + 0.023, w, d, x, y, drop),
            (z + h - 0.014, w * 0.94, d * 0.95, x, y, drop * 0.65),
            (z + h, w * 0.86, d * 0.87, x, y, drop * 0.65),
        ],
        n,
        {0: G, 1: B, 3: H},
    )


def inlay(path, width=0.006, metal=E):
    sweep(D, path, width * 1.85, 7)
    sweep(metal, [(x, y - width * 1.34, z) for x, y, z in path], width, 7)


begin(legs)
loft(D, [(0.71, 0.19, 0.14), (0.86, 0.248, 0.17), (1, 0.182, 0.136)])
for s in sides:
    x = s * 0.196
    collar(x, -0.068, 0.098, 0.145, 0.229, 0.067, D)
    for i in range(3):
        collar(
            x, -0.123 + i * 0.051, 0.143 + i * 0.034, 0.142 - 0.008 * i, 0.177 - 0.021 * i, 0.083, S, 0.014
        )
    loft(D, [(0.18, 0.096, 0.105, x), (0.5, 0.12, 0.117, x), (0.81, 0.149, 0.15, s * 0.13)])
    collar(x, 0, 0.239, 0.119, 0.124, 0.079, B)
    loft(
        S,
        [
            (0.266, 0.111, 0.115, x),
            (0.314, 0.106, 0.108, x),
            (0.454, 0.144, 0.136, x),
            (0.49, 0.142, 0.139, x),
            (0.51, 0.123, 0.123, x),
        ],
        10,
        {2: B, 3: G},
    )
    plate(
        S,
        mirror(
            s,
            [
                (0.196, -0.13, 0.228),
                (0.106, -0.086, 0.42),
                (0.12, -0.11, 0.49),
                (0.196, -0.146, 0.525),
                (0.273, -0.109, 0.49),
                (0.284, -0.09, 0.42),
            ],
        ),
        (x, -0.175, 0.43),
        H,
        0.048,
    )
    kite(B, x, -0.174, 0.415, 0.035, 0.105)
    kite(E, x, -0.193, 0.423, 0.009, 0.048)
    collar(s * 0.176, 0, 0.509, 0.137, 0.138, 0.106, S, 0.037)
    kite(S, s * 0.176, -0.146, 0.554, 0.099, 0.093, G)
    kite(B, s * 0.176, -0.193, 0.555, 0.04, 0.042)
    for i in range(3):
        collar(s * (0.164 - 0.014 * i), 0, 0.597 + 0.067 * i, 0.136 + i * 0.004, 0.14, 0.096, S, 0.025)
    for i in range(3):
        collar(s * (0.168 - 0.013 * i), -0.013, 0.694 + 0.066 * i, 0.154, 0.183, 0.103, S, 0.055)
    kite(B, s * 0.166, -0.197, 0.764, 0.042, 0.086)
for i in range(3):
    z = 0.625 + 0.074 * i
    w = 0.093 + 0.014 * i
    plate(
        S,
        [
            (-w, -0.181, z + 0.05),
            (0, -0.217, z),
            (w, -0.181, z + 0.05),
            (w, -0.179, z + 0.135),
            (-w, -0.179, z + 0.135),
        ],
        (0, -0.233, z + 0.077),
        B,
        0.06,
    )
kite(G, 0, -0.235, 0.77, 0.028, 0.076)
finish("Gatehouse | sabatons, pillar greaves and fauld")

begin(body)
loft(
    D,
    [
        (0.853, 0.21, 0.143),
        (0.976, 0.233, 0.164),
        (1.24, 0.319, 0.202),
        (1.402, 0.359, 0.201),
        (1.518, 0.244, 0.155),
    ],
)
for i in range(4):
    collar(0, 0, 0.924 + i * 0.075, 0.234 + i * 0.022, 0.175 + i * 0.013, 0.117, S, 0.056, 12)
collar(0, 0, 0.899, 0.266, 0.201, 0.094, B, 0, 16)
kite(B, 0, -0.211, 0.944, 0.107, 0.082)
kite(E, 0, -0.265, 0.944, 0.034, 0.044)
for s in sides:
    for j in range(1, 4):
        a = j * pi / 8
        sweep(
            G,
            [(s * 0.247 * sin(a), -0.185 * cos(a), 0.943), (s * 0.27 * sin(a), -0.207 * cos(a), 0.943)],
            [0.021, 0.014],
            8,
        )
    for i in range(2):
        z = 1.12 + i * 0.048
        sweep(
            B, mirror(s, [(0.018, -0.218, z - 0.032), (0.131, -0.202, z), (0.25, -0.129, z + 0.053)]), 0.009
        )
loft(
    S,
    [
        (1.214, 0.271, 0.195, 0, 0, 0.082),
        (1.265, 0.329, 0.215, 0, 0, 0.073),
        (1.404, 0.385, 0.238),
        (1.48, 0.324, 0.19),
        (1.512, 0.215, 0.16),
    ],
    12,
    {0: B, 3: G},
)
for s in sides:
    plate(
        S,
        mirror(
            s,
            [
                (0.008, -0.24, 1.174),
                (0.245, -0.169, 1.265),
                (0.339, -0.114, 1.411),
                (0.246, -0.165, 1.496),
                (0.096, -0.219, 1.449),
                (0.012, -0.231, 1.409),
            ],
        ),
        (s * 0.148, -0.302, 1.38),
        B,
        0.074,
    )
    for i in range(2):
        inlay(
            mirror(
                s,
                [
                    (0.068, -0.272, 1.266 + 0.052 * i),
                    (0.162, -0.282, 1.317 + 0.046 * i),
                    (0.225, -0.234, 1.386 + 0.045 * i),
                    (0.264, -0.202, 1.405 + 0.043 * i),
                ],
            ),
            0.006,
            G if i else E,
        )
    sweep(
        G,
        mirror(s, [(0.025, -0.244, 1.41), (0.14, -0.254, 1.457), (0.25, -0.179, 1.486)]),
        [0.012, 0.023, 0.009],
    )
collar(0, 0, 1.427, 0.244, 0.201, 0.119, B, 0.045, 14)
collar(0, 0, 1.506, 0.212, 0.19, 0.076, S, 0.035, 14)
kite(B, 0, -0.264, 1.331, 0.124, 0.179)
kite(D, 0, -0.316, 1.335, 0.082, 0.117)
kite(E, 0, -0.356, 1.335, 0.044, 0.079)
kite(G, 0, -0.379, 1.335, 0.017, 0.04)
finish("Citadel | split breastplate and heartstone")

for s in sides:
    begin(arms[s])
    x = 0.48 * s
    loft(
        D,
        [
            (0.901, 0.086, 0.084, x, -0.183),
            (1.117, 0.112, 0.118, x, -0.043),
            (1.31, 0.129, 0.13, s * 0.448),
            (1.46, 0.146, 0.145, s * 0.39),
        ],
    )
    for i in range(3):
        collar(s * (0.462 - 0.015 * i), 0, 1.142 + 0.079 * i, 0.139, 0.147, 0.107, S, 0.036)
    collar(x, -0.042, 1.057, 0.145, 0.156, 0.101, B, 0.04)
    loft(
        S,
        [
            (0.922, 0.113, 0.11, x, -0.186),
            (0.95, 0.126, 0.125, x, -0.168),
            (1.065, 0.158, 0.144, x, -0.105),
            (1.104, 0.151, 0.136, x, -0.081),
        ],
        10,
        {0: G, 2: B},
    )
    kite(S, x, -0.283, 1.022, 0.112, 0.132)
    collar(x, -0.008, 1.159, 0.132, 0.142, 0.103, S, 0.014)
    kite(E, x, -0.341, 1.027, 0.019, 0.06)
    collar(x, -0.202, 0.86, 0.113, 0.107, 0.113, D)
    for i in range(4):
        u = (i - 1.5) * 0.049
        z = 0.843 + 0.013 * abs(i - 1)
        sweep(
            S,
            [
                (x + u, -0.209, z + 0.103),
                (x + u, -0.285, z + 0.086),
                (x + u, -0.30, z + 0.051),
                (x + u, -0.283, z),
                (x + u, -0.232, z - 0.008),
            ],
            [0.032, 0.036, 0.034, 0.03, 0.025],
            8,
            {1: B},
        )
    sweep(
        B,
        [(x - s * 0.066, -0.187, 0.939), (x - s * 0.111, -0.249, 0.91), (x - s * 0.087, -0.296, 0.867)],
        [0.054, 0.045, 0.036],
        8,
    )
    # Overlapping battlements rise towards the outer shoulder.
    for i in range(3):
        z = 1.279 + 0.098 * i
        w = 0.202 - 0.012 * i
        d = 0.238 - 0.012 * i
        cx = s * (0.437 - 0.009 * i)
        collar(cx, 0, z, w, d, 0.144, S, 0.062, 10)
        for j in (-1, 1):
            kite(B, cx + j * 0.088, -d * 0.82, z + 0.025, 0.02, 0.031)
    for j in range(3):
        cx = s * (0.309 + j * 0.112)
        h = 0.066 + 0.033 * j
        collar(cx, 0, 1.586, 0.065, 0.154 - j * 0.014, h, B, 0, 8)
        loft(
            S,
            [
                (1.613, 0.061, 0.127, cx),
                (1.579 + h, 0.059, 0.121, cx),
                (1.596 + h, 0.047, 0.099, cx + s * 0.018),
            ],
            8,
            {1: H},
        )
    kite(B, s * 0.42, -0.235, 1.46, 0.115, 0.148)
    kite(S, s * 0.42, -0.291, 1.46, 0.078, 0.106, H)
    kite(E, s * 0.42, -0.33, 1.46, 0.025, 0.063)
    finish("Bastion | rampart and crusher " + ("L" if s > 0 else "R"))

begin(head)
loft(
    D,
    [
        (1.492, 0.118, 0.124),
        (1.576, 0.149, 0.15),
        (1.741, 0.161, 0.168),
        (1.824, 0.14, 0.152),
        (1.851, 0.109, 0.112),
    ],
    12,
)
collar(0, 0, 1.731, 0.168, 0.178, 0.115, S, 0.029, 12)
for s in sides:
    plate(
        S,
        mirror(
            s,
            [
                (0.011, -0.172, 1.493),
                (0.126, -0.119, 1.552),
                (0.16, -0.067, 1.731),
                (0.117, -0.143, 1.711),
                (0.015, -0.184, 1.67),
            ],
        ),
        (s * 0.071, -0.196, 1.627),
        B,
        0.068,
    )
    for i in range(3):
        x = 0.031 + i * 0.023
        sweep(D, mirror(s, [(x, -0.192, 1.552 + i * 0.011), (x + 0.009, -0.2, 1.641 + i * 0.008)]), 0.005)
    sweep(
        G,
        mirror(s, [(0, -0.193, 1.689), (0.077, -0.186, 1.71), (0.146, -0.123, 1.737)]),
        [0.021, 0.024, 0.015],
        8,
    )
    sweep(
        E,
        mirror(s, [(0.014, -0.207, 1.688), (0.066, -0.205, 1.703), (0.125, -0.165, 1.722)]),
        [0.004, 0.014, 0.003],
        8,
    )
    sweep(
        B,
        mirror(
            s,
            [(0.125, -0.077, 1.624), (0.158, -0.059, 1.778), (0.169, -0.032, 1.865), (0.194, -0.004, 1.923)],
        ),
        [0.038, 0.045, 0.03, 0.005],
        7,
        {1: G},
    )
    plate(
        S,
        mirror(
            s, [(0.008, -0.201, 1.717), (0.14, -0.129, 1.758), (0.117, -0.117, 1.859), (0.048, -0.173, 1.818)]
        ),
        (s * 0.068, -0.195, 1.779),
        G,
        0.05,
    )
kite(B, 0, -0.2, 1.79, 0.056, 0.174)
kite(E, 0, -0.229, 1.802, 0.015, 0.054)
finish("Warden | crowned barbute")
drape("Mantle | windworn ochre")

begin(weapon)
# Sample each straight run near both corners so the curved perimeter keeps its facets.
outline = [(0, 0.591), (0.36, 0.408), (0.36, -0.349), (0, -0.592), (-0.36, -0.349), (-0.36, 0.408)]
rim = []
for i, (x, z) in enumerate(outline):
    u, v = outline[(i + 1) % 6]
    for t in (0, 0.055, 0.25, 0.5, 0.75, 0.945):
        rim.append((x + (u - x) * t, z + (v - z) * t))


def bow(x):
    return -0.223 + 0.54 * x * x


def course(scale, offset):
    return row([(x * scale, bow(x * scale) + offset, z * scale) for x, z in rim])


# Continuous cross section, from the concave inner back to the carved front.
layers = [
    (0.012, 0.076, D),
    (0.48, 0.076, S),
    (0.86, 0.076, S),
    (0.89, 0.086, B),
    (0.97, 0.086, B),
    (1, 0.069, G),
    (1, -0.012, B),
    (0.981, -0.029, G),
    (0.934, -0.032, B),
    (0.92, -0.035, G),
    (0.883, -0.035, B),
    (0.867, -0.013, G),
    (0.847, -0.011, D),
    (0.839, -0.017, G),
    (0.825, -0.017, B),
    (0.814, 0, D),
    (0.72, 0, S),
    (0.704, 0.006, D),
    (0.69, 0, H),
    (0.45, 0, S),
    (0.012, 0, S),
]
last = None
for scale, offset, m in layers:
    ring = course(scale, offset)
    if last is None:
        face(ring, m)
    else:
        bridge(last, ring, m)
    last = ring
face(last, S)
# Wrapped handle, deep stand-offs and forged rear rosettes.
for s in sides:
    sweep(
        B,
        [(0, -0.169, s * 0.142), (0, -0.125, s * 0.142), (0, -0.023, s * 0.142), (0, 0, s * 0.11)],
        [0.07, 0.054, 0.029, 0.024],
        10,
        {1: G},
    )
sweep(D, [(0, 0, -0.127), (0, 0, 0.127)], 0.025, 12)
for j in range(-5, 6):
    sweep(B, [(0, 0, j * 0.02 - 0.004), (0, 0, j * 0.02 + 0.004)], 0.027, 10)
for s in sides:
    for i in range(9):
        x = 0.341 * s
        z = -0.313 + 0.086 * i
        sweep(G, [(x, bow(x) - 0.021, z), (x, bow(x) - 0.045, z)], [0.016, 0.009], 8)
    for j in (-1, 1):
        # Split spearheads framing the solar dial.
        inlay(
            [
                (s * x, bow(x) - 0.006, j * z)
                for x, z in [(0.271, 0.115), (0.27, 0.293), (0.117, 0.391), (0.117, 0.336), (0.184, 0.287)]
            ],
            0.007,
            G,
        )
        kite(B, s * 0.204, bow(0.204) - 0.006, j * 0.235, 0.045, 0.058)
        kite(E, s * 0.204, bow(0.204) - 0.031, j * 0.235, 0.013, 0.029)
    kite(B, 0, -0.231, s * 0.36, 0.079, 0.183)
    kite(D, 0, -0.272, s * 0.36, 0.048, 0.123)
    kite(E, 0, -0.296, s * 0.36, 0.018, 0.084)
# Bronze gnomons and a nested, luminous solar seal.
for i in range(16):
    a = i * pi / 8

    def polar(r, w, y):
        x = r * sin(a) + w * cos(a)
        return (x, bow(x) + y, r * cos(a) - w * sin(a))

    length = 0.291 if i % 4 == 0 else 0.254 if i % 2 == 0 else 0.224
    plate(
        B,
        [
            polar(0.126, 0, -0.024),
            polar(0.179, 0.034, -0.019),
            polar(length, 0, -0.014),
            polar(0.179, -0.034, -0.019),
        ],
        polar(0.187, 0, -0.057),
        G,
        0.033,
    )
    if i % 2 == 0:
        sweep(
            E,
            [polar(0.164, 0, -0.055), polar(0.195, 0, -0.056), polar(length - 0.014, 0, -0.023)],
            [0.006, 0.011, 0.002],
            7,
        )
for r, y, m in [
    (0.172, -0.253, B),
    (0.155, -0.268, G),
    (0.144, -0.275, D),
    (0.126, -0.278, E),
    (0.115, -0.285, B),
    (0.101, -0.293, S),
]:
    sweep(m, [(0, y + 0.041, 0), (0, y + 0.008, 0), (0, y, 0)], [r, r, r - 0.006], 32)
kite(G, 0, -0.296, 0, 0.085, 0.119)
kite(E, 0, -0.336, 0, 0.053, 0.08)
finish("Runic Bastion | solar tower shield")


def bake(root):
    from mathutils.bvhtree import BVHTree
    from mathutils.noise import noise

    bpy.context.view_layer.update()
    parts = [o for o in root.children_recursive if o.type == "MESH"]
    verts, faces = [], []
    for o in parts:
        start = len(verts)
        verts.extend(o.matrix_world @ v.co for v in o.data.vertices)
        faces.extend([start + i for i in p.vertices] for p in o.data.polygons)
    tree = BVHTree.FromPolygons(verts, faces)
    # Cosine-weighted local visibility. Short rays retain highlights on open surfaces.
    rays = []
    for i in range(12):
        r = math.sqrt((i + 0.5) / 12)
        rays.append(V((r * cos(i * 2.4), r * sin(i * 2.4), math.sqrt(1 - r * r))))
    for o in parts:
        me = o.data
        attr = me.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="POINT")
        me.color_attributes.active_color = attr
        stone = {i for p in me.polygons if p.material_index in (S, H, R) for i in p.vertices}
        for v in me.vertices:
            n = (o.matrix_world.to_3x3() @ v.normal).normalized()
            pos = o.matrix_world @ v.co + n * 0.0006
            rot = n.to_track_quat("Z", "Y")
            shade = 0
            for ray in rays:
                dist = tree.ray_cast(pos, rot @ ray, 0.104)[3]
                if dist is not None:
                    shade += 1 - dist / 0.104
            value = 1 - 0.78 * shade / len(rays) - 0.065 * max(0, -n.z)
            if v.index in stone:
                value *= 0.91 + 0.16 * noise(pos * 23) + 0.09 * noise(pos * 119)
                value = min(1, value)
            attr.data[v.index].color = (value, value, value, 1)


def export(root, rel):
    bake(root)
    # ACTIVE supplies COLOR_0 independently. Export the constant PBR factor once.
    links = []
    for material in mats:
        tree = material.node_tree
        socket = tree.nodes["Principled BSDF"].inputs["Base Color"]
        for link in list(socket.links):
            links.append((tree, link.from_socket, socket))
            tree.links.remove(link)
    try:
        return write_glb(root, rel)
    finally:
        for tree, out, inp in links:
            tree.links.new(out, inp)


def write_glb(root, rel):
    path = OUT / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in [root, *root.children_recursive]:
        o.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        use_active_scene=True,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
        export_vertex_color="ACTIVE",
        export_cameras=False,
    )
    raw = path.read_bytes()
    assert raw[:4] == b"glTF" and len(raw) == struct.unpack_from("<I", raw, 8)[0]
    doc = json.loads(raw[20 : 20 + struct.unpack_from("<I", raw, 12)[0]])
    nodes = {n["name"]: n for n in doc["nodes"]}
    assert set(nodes) == {o.name for o in [root, *root.children_recursive]}
    assert len(doc["scenes"]) == 1 and len(doc["scenes"][0]["nodes"]) == 1
    assert all("COLOR_0" in p["attributes"] for mesh in doc["meshes"] for p in mesh["primitives"])
    return (
        len(raw),
        sum(
            doc["accessors"][p["indices"]]["count"] // 3 for mesh in doc["meshes"] for p in mesh["primitives"]
        ),
    )


def nest_rig(path):
    """The animator binds groups to bones and leaves two sibling roots.

    Restore the identity hero parent without re-encoding compressed geometry.
    """
    raw = path.read_bytes()
    end = 20 + struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:end])
    nodes = doc["nodes"]
    ids = {node["name"]: i for i, node in enumerate(nodes)}
    hero_id, rig_id = ids["hero_terra_root"], ids["HeroRig"]
    roots = doc["scenes"][doc.get("scene", 0)]["nodes"]
    assert set(roots) == {hero_id, rig_id} and set(nodes[hero_id]) == {"name"}
    assert len(doc["animations"]) == 6
    assert all(
        "COLOR_0" in p["attributes"] and "KHR_draco_mesh_compression" in p["extensions"]
        for mesh in doc["meshes"]
        for p in mesh["primitives"]
    )
    roots.remove(rig_id)
    nodes[hero_id]["children"] = [rig_id]
    chunk = json.dumps(doc, separators=(",", ":")).encode()
    chunk += b" " * (-len(chunk) % 4)
    total = 20 + len(chunk) + len(raw) - end
    path.write_bytes(raw[:8] + struct.pack("<II", total, len(chunk)) + b"JSON" + chunk + raw[end:])


def build():
    import hero_rig_animator as animator
    from hero_rig_animator import rig_and_export_glb

    # The shared builder creates 17 bones including the two cape controls.
    # Terra's single rigid leg group follows Pelvis. The shin tips have no
    # attachments or pose keys, so omit those two leaves before NLA baking.
    original = animator.build_15_bone_armature

    def terra_rig(scene, objects):
        rig = original(scene, objects)
        if len(rig.data.bones) == 17:
            bpy.ops.object.mode_set(mode="EDIT")
            bones = rig.data.edit_bones
            for name in ("Shin_R", "Shin_L"):
                assert not bones[name].children
                bones.remove(bones[name])
            bpy.ops.object.mode_set(mode="OBJECT")
        return rig

    os.chdir(BASE)
    export(weapon, "equipment/weapon-terra.glb")
    animator.build_15_bone_armature = terra_rig
    try:
        export(hero, "heroes/terra.glb")
        report = rig_and_export_glb("public/models/heroes/terra.glb", "public/models/heroes/terra.glb", "terra")
    finally:
        animator.build_15_bone_armature = original
    assert report["bones"] == 15 and len(report["clips"]) == 6
    path = OUT / "heroes/terra.glb"
    nest_rig(path)
    print(report["clips"], path.stat().st_size)


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).parent))
    build()
