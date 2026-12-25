"""Umbra | blender -b --factory-startup -P scripts/blender/umbra_astra.py"""

import sys
import os
import bpy
import bmesh
import math
import json
import struct
from math import sin, cos, pi, radians
from mathutils import Vector as V
from pathlib import Path

BASE = Path(__file__).resolve().parents[2]
OUT = BASE / "public/models"
if not bpy.app.background:
    raise RuntimeError("Run in background Blender. The animator resets its scene.")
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


def fabric(name,c,r=.93,s=.1):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    m.diffuse_color=(*c,1)
    p=m.node_tree.nodes.get("Principled BSDF").inputs
    for k,v in {"Base Color":(*c,1),"Metallic":0,"Roughness":r,"Specular IOR Level":s}.items():
        p[k].default_value=v
    mats.append(m)
    return m

coal=fabric("Charcoal | brushed wool",(.022,.019,.030))
night=fabric("Soot | underrobe",(.009,.008,.015),.95)
iris=fabric("Dusty violet | lining",(.094,.049,.135),.94)
edge=fabric("Heather | rolled seam",(.048,.036,.066),.91)
void=fabric("Void",(.002,.002,.003),1,0)
light=fabric("Witchlight",(.002,.002,.003),1,0)
pins=light.node_tree.nodes.get("Principled BSDF").inputs
pins["Emission Color"].default_value=(.68,.18,1,1)
pins["Emission Strength"].default_value=7

hero=obj("hero_umbra_root")
base=obj("pedestal_ring",None,hero)
legs=obj("legs_group",None,hero,(0,0,.10))
body=obj("torso_group",None,hero,(0,0,.96))
head=obj("head_group",None,hero,(0,0,1.50))
cape=obj("cape_group",None,hero,(0,.17,1.40))
obj("socket_armor",None,body,(0,.42,0))
obj("socket_back",None,body,(0,.20,.44))
obj("socket_helm",None,head,(0,0,.26))

# Loft in world coordinates, storing every surface in its pivot's local space.
def weave(name,parent,rows,mat,closed=True,bands=None,flip=False,thick=0):
    n=len(rows[0])
    faces=[]
    for i in range(len(rows)-1):
        for j in range(n if closed else n-1):
            a=i*n+j
            b=i*n+(j+1)%n
            f=(a,b,b+n,a+n)
            faces.append(f[::-1] if flip else f)
    me=bpy.data.meshes.new(name)
    me.from_pydata([V(p)-parent.location for row in rows for p in row],[],faces)
    o=obj(name,me,parent)
    me.materials.append(mat)
    if bands:
        for m in dict.fromkeys(bands.values()):
            me.materials.append(m)
    for p in me.polygons:
        p.use_smooth=True
        i=p.index//(n if closed else n-1)
        if bands and i in bands:
            p.material_index=me.materials.find(bands[i].name)
    if thick:
        me.materials.append(iris)
        mod=o.modifiers.new("Turned lining","SOLIDIFY")
        mod.thickness=thick
        mod.material_offset=len(me.materials)-1
        mod.material_offset_rim=len(me.materials)-1
        bpy.context.view_layer.objects.active=o
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return o

def angles(n):
    return [2*pi*i/n for i in range(n)]

def tear(a):
    return .055*sin(7*a+1)+.032*sin(17*a)+.015*cos(39*a)+.13*max(0,cos(13*a+.7*sin(5*a)))**9

def robe(name,parent,profile,mat,split=False):
    rows=[]
    for z,w,d,y,opening in profile:
        t=max(0,1-z/1.5)
        row=[]
        for j in range(129 if split else 96):
            u=j/(128 if split else 96)
            a=opening+u*(2*pi-2*opening)+.12*sin(5*t)+.08*t
            wave=.064*sin(12*a+3*t+sin(4*a))+.029*cos(22*a-4*t)+.042*cos(7*a+t)
            r=1+wave*(.5+t)
            hem=max(0,1-z/.62)**2
            fall=z+hem*tear(u*2*pi)*1.65+.035*sin(3*a+t)*t
            if parent==body:
                fall-=max(0,(1.12-z)/.33)**2*(.24*max(0,cos(a+.12))**14+.035*sin(14*a)+.03*cos(9*a))
            row.append((w*r*sin(a)+.068*t**4,y-d*r*cos(a),fall))
        rows.append(row)
    weave(name,parent,rows,mat,not split,thick=.005 if split else 0)

robe("Trailing underdress",legs,[(z,w,d,y,0) for z,w,d,y in [
    (.135,.272,.209,.058),(.27,.248,.196,.055),(.49,.197,.164,.026),(.72,.161,.13,0),(.94,.137,.109,0),(1.08,.139,.11,0)]],night)
robe("Gathered tunic",body,[(z,w,d,0,0) for z,w,d in [
    (.79,.164,.162),(.88,.155,.138),(.97,.15,.12),(1.08,.154,.125),(1.26,.191,.141),(1.39,.204,.131),(1.48,.116,.10)]],coal)
robe("Wind torn mantle",cape,[
    (.135,.387,.346,.095,.85),(.28,.345,.31,.076,.79),(.38,.318,.291,.067,.74),
    (.57,.272,.235,.039,.68),(.8,.221,.196,.023,.53),(1,.183,.163,.015,.33),
    (1.14,.19,.166,.008,.16),(1.31,.245,.184,0,.06),(1.39,.273,.167,0,.015),
    (1.445,.215,.151,0,.01),(1.51,.121,.109,0,.01)],coal,True)

# A bias-cut collar, sagging across the breast and gathered at the nape.
rows=[]
for i in range(24):
    t=i/23
    row=[]
    for a in angles(80):
        f=max(0,cos(a))
        fold=.012*sin(15*t+2*sin(a)+.6*cos(4*a))+.005*sin(9*a+5*t)
        w=.145+.125*(1-t)**.67+fold
        d=.143+.053*sin(pi*(.17+.74*t))+fold
        row.append((w*sin(a),-d*cos(a)-.012,1.345+.206*t-(.183-.143*t)*f**2+.052*sin(2*a+3*t)))
    rows.append(row)
weave("Draped cowl",body,rows,coal,bands={0:edge,1:edge,21:edge},thick=.004)

# Hood sections run from the recessed opening over the folded brim to the trailing peak.
rows=[]
for y,w,h,z,peak in [
    (-.128,.101,.125,1.618,0),(-.176,.117,.136,1.62,.01),(-.211,.128,.14,1.62,.026),
    (-.217,.135,.145,1.62,.03),(-.21,.146,.15,1.62,.034),(-.177,.164,.161,1.628,.04),
    (-.108,.176,.177,1.64,.04),(-.024,.17,.188,1.647,.025),(.066,.152,.174,1.656,.018),
    (.147,.119,.136,1.673,.022),(.202,.08,.092,1.701,.022),(.251,.041,.052,1.711,.014),
    (.303,.002,.003,1.682,0)]:
    row=[]
    for a in angles(64):
        c=cos(a)
        r=1+.032*sin(7*a+8*y)+.012*cos(13*a)
        row.append((w*sin(a)*r*(1-.24*c),y-.039*c,z+h*c+peak*max(c,0)**18+.004*sin(5*a)))
    rows.append(row)
weave("Raven hood",head,rows,coal,bands={0:night,1:iris,2:iris,3:edge,4:edge})
# Dark inset behind the brim, with no facial geometry.
weave("Hollow",head,[[(.137*r*sin(a),-.166-.039*cos(a)*r+.024*r*r,1.618+.157*r*cos(a)) for a in angles(64)] for r in (1,.84,.62,.4,.2,.001)],void,flip=True)

def tube(name,parent,pts,radii,mat,n=10):
    rows=[]
    for i,p in enumerate(pts):
        axis=(V(pts[min(i+1,len(pts)-1)])-V(pts[max(0,i-1)])).normalized()
        x=axis.cross(V((0,1,0))).normalized()
        y=axis.cross(x)
        rows.append([V(p)+radii[i]*(cos(a)*x+sin(a)*y) for a in angles(n)])
    weave(name,parent,rows,mat)

for s,side in [(-1,"r"),(1,"l")]:
    tube("Violet gaze "+side,head,[(s*x,-.182,1.627+dz) for x,dz in
        [(.019,0),(.03,.001),(.046,.006),(.061,.013),(.077,.023)]],
        [.0006,.008,.010,.007,.0004],light,12)
    arm=obj("arm_"+side+"_group",None,hero,(s*.27,0,1.38))
    obj("socket_weapon_"+side,None,arm,(s*.07,-.2,-.48))
    rows=[]
    for z,x,y,w,d in [(.938,.34,-.158,.060,.073),(.964,.34,-.144,.068,.089),
        (1.04,.337,-.098,.067,.092),(1.128,.33,-.042,.076,.098),
        (1.165,.324,-.032,.071,.09),(1.21,.313,-.022,.082,.105),
        (1.31,.286,-.007,.088,.109),(1.375,.249,0,.095,.11),
        (1.426,.226,0,.071,.078),(1.45,.212,0,.004,.004)]:
        row=[]
        for a in angles(40):
            r=1+.082*sin(7*a+11*z)+.028*cos(12*a-5*z)
            row.append((s*x+w*r*sin(a),y-d*r*cos(a),z-max(0,1.09-z)*(.64*(1-cos(a))+.18*sin(7*a))))
        rows.append(row)
    weave("Hanging sleeve "+side,arm,rows,coal,bands={0:edge},thick=.004)
    tube("Palm "+side,arm,[(s*.34,y,z) for y,z in [(-.133,1.02),(-.18,.947),(-.204,.906),(-.208,.879),(-.21,.866)]],[.032,.032,.042,.037,.005],night)
    for i in range(4):
        y=-.237+.019*i
        tube("Curled finger",arm,[(s*x,y,z+.004*abs(i-1)) for x,z in [(.36,.906),(.366,.874),(.352,.854),(.328,.859),(.32,.872)]],[.011,.011,.01,.009,.002],coal,8)
    tube("Thumb",arm,[(s*.324,-.22,.921),(s*.303,-.235,.9),(s*.31,-.241,.878),(s*.325,-.24,.873)],[.015,.014,.012,.003],coal)
    for k in range(4):
        weave("Linen wrap",arm,[[(s*.34+.035*sin(a),-.183-.036*cos(a)+.006*k,.923+.012*k+b+.007*sin(a+k)) for a in angles(20)] for b in (0,.014)],edge if k%2 else coal)
def bake(root):
    from mathutils.bvhtree import BVHTree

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
    hero_id, rig_id = ids["hero_umbra_root"], ids["HeroRig"]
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
    # Umbra's single rigid leg group follows Pelvis. The shin tips have no
    # attachments or pose keys, so omit those two leaves before NLA baking.
    original = animator.build_15_bone_armature

    def umbra_rig(scene, objects):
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
    animator.build_15_bone_armature = umbra_rig
    try:
        export(hero, "heroes/umbra.glb")
        report = rig_and_export_glb(
            "public/models/heroes/umbra.glb", "public/models/heroes/umbra.glb", "umbra"
        )
    finally:
        animator.build_15_bone_armature = original
    assert report["bones"] == 15 and len(report["clips"]) == 6
    path = OUT / "heroes/umbra.glb"
    nest_rig(path)
    print(report["clips"], path.stat().st_size)


def preview():
    sc=bpy.context.scene
    sc.render.engine="CYCLES"
    sc.cycles.device="CPU"
    sc.cycles.samples=5
    sc.cycles.use_denoising=True
    sc.render.resolution_x=560
    sc.render.resolution_y=800
    sc.render.resolution_percentage=100
    sc.world=bpy.data.worlds.new("Ash")
    sc.world.color=(.19,.205,.245)
    def aim(o,pos):
        sc.collection.objects.link(o)
        o.location=pos
        o.rotation_euler=(V((0,0,.94))-V(pos)).to_track_quat("-Z","Y").to_euler()
        return o
    cam=bpy.data.cameras.new("Portrait")
    cam.type="ORTHO"
    cam.ortho_scale=2.04
    sc.camera=aim(bpy.data.objects.new("View",cam),(0,-5,1.04))
    for pos,power,color in [((-2,-3,3.6),350,(1,.91,.85)),((2,-2,2),145,(.61,.68,1)),((1,1.3,2.5),360,(.72,.48,1))]:
        l=bpy.data.lights.new("Softbox","AREA")
        l.energy,l.color,l.shape,l.size=power,color,"DISK",2
        aim(bpy.data.objects.new("Softbox",l),pos)
    bpy.context.view_layer.update()
    # Blender's glTF importer also creates a hidden Icosphere bone display helper.
    points=[o.matrix_world @ v.co for o in sc.objects if o.type=="MESH" and o.parent for v in o.data.vertices]
    print("Bounds",[(min(p[i] for p in points),max(p[i] for p in points)) for i in range(3)])
    sc.render.filepath=os.path.join(os.environ["TEMP"],"umbra_v2.png")
    bpy.ops.render.render(write_still=True)
    if "--study" in sys.argv:
        sc.camera.location=(4,-1.8,1.3)
        sc.camera.rotation_euler=(V((0,0,.94))-sc.camera.location).to_track_quat("-Z","Y").to_euler()
        sc.render.filepath=os.path.join(os.environ["TEMP"],"umbra_side.png")
        bpy.ops.render.render(write_still=True)


if __name__=="__main__":
    sys.path.insert(0,str(Path(__file__).parent))
    if "--study" not in sys.argv:
        build()
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(OUT/"heroes/umbra.glb"))
    preview()
