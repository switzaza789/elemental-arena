"""Marina | blender -b -P scripts/blender/marina_astra.py
Interactive runs build a separate studio. Background runs also rig and export.
"""
import bpy, bmesh, math, json, struct, os, sys, tempfile
from math import sin, cos, pi, radians
from mathutils import Vector as V
from pathlib import Path
BASE = Path(__file__).resolve().parents[2]
OUT = BASE / 'public/models'

scene = bpy.data.scenes.get('Marina Studio') or bpy.data.scenes.new('Marina Studio')
bpy.context.window.scene = scene
for o in list(scene.objects):
    if o.get('marina'):
        bpy.data.objects.remove(o, do_unlink=True)

def obj(name, data=None, parent=None, loc=(0,0,0)):
    o=bpy.data.objects.new(name,data)
    scene.collection.objects.link(o)
    o['marina']=True
    o.parent=parent
    o.location=loc
    if not data: o.empty_display_size=.025
    return o

mats=[]
def mat(name,c,m=.0,r=.91,glow=False):
    a=bpy.data.materials.new(name)
    a.use_nodes=True
    a.diffuse_color=(*c,1)
    p=a.node_tree.nodes.get('Principled BSDF').inputs
    for k,v in [('Base Color',(*c,1)),('Metallic',m),('Roughness',r)]:
        p[k].default_value=v
    p['Specular IOR Level'].default_value=.15
    if glow:
        p['Emission Color'].default_value=(0,.78,1,1)
        p['Emission Strength'].default_value=3.5
    tree=a.node_tree
    color=tree.nodes.new('ShaderNodeVertexColor')
    color.layer_name='Color'
    color.location=(-680,200)
    mix=tree.nodes.new('ShaderNodeMix')
    mix.data_type='RGBA'
    mix.blend_type='MULTIPLY'
    mix.inputs[0].default_value=1
    mix.inputs[6].default_value=(*c,1)
    mix.location=(-420,240)
    tree.links.new(color.outputs['Color'],mix.inputs[7])
    tree.links.new(mix.outputs[2],p['Base Color'])
    mats.append(a)
    return len(mats)-1

night=mat('Midnight sapphire',(.009,.028,.118))
blue=mat('Glacial blue',(.023,.112,.295))
deep=mat('Indigo lining',(.006,.012,.048))
ice=mat('Frost shawl',(.16,.47,.71),r=.90)
light=mat('Mist silk',(.32,.66,.84))
silver=mat('Silver thread',(.62,.82,.94),.28,.45)
skin=mat('Porcelain',(.83,.57,.48),r=.65)
hair=mat('Pearl hair',(.64,.79,.91),r=.72)
lip=mat('Rose',(.38,.09,.115),r=.65)
eye=mat('Aurora',(.025,.87,1),r=.65,glow=True)
stone=mat('Slate',(.021,.044,.082),r=.66)
hero=obj('hero_marina_root')
base=obj('pedestal_ring',None,hero)
legs=obj('legs_group',None,hero,(0,0,.1))
body=obj('torso_group',None,hero,(0,0,.96))
mount=obj('socket_armor',None,body,(0,0,.42))
obj('socket_back',None,body,(0,.2,.44))
cape=obj('cape_group',None,hero,(0,.16,1.39))
head=obj('head_group',None,hero,(0,0,1.50))
obj('socket_helm',None,head,(0,0,.26))
bpy.context.view_layer.update()

# Each sculpt is batched by articulated node. All patterns in metres.
def begin(parent,offset=None):
    global bm,group,origin,detail,fabric
    group=parent
    origin=V(offset) if offset is not None else parent.matrix_world.translation.copy()
    bm=bmesh.new()
    detail=bmesh.new()
    fabric=bmesh.new()
def face(v,m):
    f=bm.faces.new(v)
    f.material_index=m
def row(points):
    return [bm.verts.new(V(p)-origin) for p in points]
def bridge(a,b,m,closed=True):
    for i in range(len(a) if closed else len(a)-1):
        j=(i+1)%len(a)
        face([a[i],a[j],b[j],b[i]],m)
def evaluate(cage,cloth=False):
    # Preserve the control cage until Catmull-Clark has evaluated the quads.
    if not cloth:
        bmesh.ops.recalc_face_normals(cage,faces=list(cage.faces))
        cage.normal_update()
        crease=cage.edges.layers.float.new('crease_edge')
        for e in cage.edges:
            e[crease]=.72 if e.calc_face_angle()>radians(65) else 0
    mesh=bpy.data.meshes.new('Control cage')
    cage.to_mesh(mesh)
    cage.free()
    for m in mats: mesh.materials.append(m)
    part=obj('Control cage',mesh)
    sub=part.modifiers.new('Sculpt','SUBSURF')
    sub.subdivision_type='CATMULL_CLARK'
    sub.levels=sub.render_levels=1
    if cloth:
        lining=part.modifiers.new('Lined hem','SOLIDIFY')
        lining.thickness=.005
        lining.offset=0
        lining.material_offset=0
        bevel=part.modifiers.new('Rolled hem','BEVEL')
        bevel.limit_method='ANGLE'
        bevel.angle_limit=radians(65)
        bevel.width=.002
        bevel.segments=2
    deps=bpy.context.evaluated_depsgraph_get()
    evaluated=part.evaluated_get(deps)
    detail.from_mesh(evaluated.to_mesh())
    evaluated.to_mesh_clear()
    bpy.data.objects.remove(part,do_unlink=True)
    bpy.data.meshes.remove(mesh)

def finish(name):
    if len(bm.faces): evaluate(bm)
    else: bm.free()
    if len(fabric.faces): evaluate(fabric,True)
    else: fabric.free()
    bmesh.ops.recalc_face_normals(detail,faces=list(detail.faces))
    assert all(e.is_manifold for e in detail.edges),name
    me=bpy.data.meshes.new(name)
    detail.to_mesh(me)
    detail.free()
    for m in mats: me.materials.append(m)
    for p in me.polygons: p.use_smooth=True
    me.update()
    part=obj(name,me,group)
    split=part.modifiers.new('Crisp arrises','EDGE_SPLIT')
    split.split_angle=math.radians(52)
    split.use_edge_sharp=False
    return part

def textile(grid,m):
    global bm
    original,bm=bm,fabric
    rings=[row(line) for line in grid]
    for a,b in zip(rings,rings[1:]): bridge(a,b,m,False)
    bm=original

def shell(rows,m,bands=None):
    rings=[row(a) for a in rows]
    face(rings[0],m)
    for i,(a,b) in enumerate(zip(rings,rings[1:])):
        bridge(a,b,(bands or {}).get(i,m))
    face(rings[-1],m)
# z, horizontal and sagittal radii, optional centre x/y, keel drop
def loft(m,profiles,n=12,bands=None,phase=0):
    rows=[]
    for z,w,d,*args in profiles:
        x,y,k=(args+[0,0,0])[:3]
        rows.append([(x+w*sin(t),y-d*cos(t),z-k*max(0,cos(t))**5)
                     for t in (2*pi*i/n+phase for i in range(n))])
    shell(rows,m,bands)
def sweep(m,pts,r,n=7,bands=None):
    global bm
    original=bm
    if max(r if isinstance(r,list) else [r])<.03:
        bm=detail
    pts=list(map(V,pts))
    rs=r if isinstance(r,list) else [r]*len(pts)
    rows=[]
    u=None
    for i,p in enumerate(pts):
        t=(pts[min(i+1,len(pts)-1)]-pts[max(0,i-1)]).normalized()
        if u is None: u=V((0,1,0)) if abs(t.y)<.9 else V((1,0,0))
        v=t.cross(u).normalized()
        u=v.cross(t).normalized()
        rows.append([p+rs[i]*(u*cos(j*2*pi/n)+v*sin(j*2*pi/n)) for j in range(n)])
    shell(rows,m,bands)
    bm=original

# Closed circular loom. Row spacing controls the woven borders.
def weave(grid, material, cloth=False):
    global bm
    original=bm
    if cloth: bm=fabric
    rings=[row(points) for points in grid]
    if not cloth:
        face(rings[0],deep)
        face(rings[-1],deep)
    for i,(a,b) in enumerate(zip(rings,rings[1:])):
        for j in range(len(a)):
            k=(j+1)%len(a)
            face([a[j],a[k],b[k],b[j]],material(i,j))
    bm=original

def angles(n):
    return [2*pi*j/n for j in range(n)]

begin(base)
loft(stone,[(0,.46,.46),(.009,.49,.49),(.024,.49,.49),(.032,.475,.475),
    (.069,.475,.475),(.078,.486,.486),(.093,.484,.484),(.10,.46,.46)],64,
    {2:silver,4:blue,5:ice})
finish('Frozen tide')

begin(legs)
for s in (-1,1):
    loft(deep,[(.098,.064,.121,.103*s,-.066),(.12,.074,.132,.103*s,-.068),
        (.161,.071,.128,.103*s,-.06),(.19,.056,.077,.103*s),(.31,.055,.06,.103*s)])
# Spiralling gores, with a higher break over the toes and a trailing back.
grid=[]
for z,w,d in [(.136,.369,.325),(.145,.37,.326),(.152,.37,.326),(.176,.364,.32),
              (.18,.363,.319),(.216,.352,.31),(.31,.32,.28),(.51,.258,.227),
              (.72,.213,.18),(.87,.195,.157),(.97,.157,.123),(1.016,.14,.112)]:
    f=max(0,(1-z)/.864)
    ring=[]
    for t in angles(80):
        a=t+.17*f*sin(t)+.055*sin(f*pi)
        pleat=(.004+.022*f)*(sin(12*t+.65*f)+.34*sin(20*t-.9*f))
        ring.append(((w+pleat)*sin(a),.061*f*f-(d+pleat)*cos(a),
                     z+f**3*(.087*max(0,cos(t))**8+.009*sin(6*t+.5))))
    grid.append(ring)
def gown(i,j):
    k=min(j,79-j)
    if i in (1,3): return silver
    if k==4 or i==2: return ice
    if k<4 or k in (12,13,26,27): return blue
    return night
weave(grid,gown,True)

# Lay a branch of frost embroidery directly on the rippled centre gore.
def stitch(x,z):
    i=next(i for i in range(5,10) if grid[i+1][0][2]>=z)
    def sample(r):
        a=[V(grid[r][j]) for j in range(-5,6)]
        for p,q in zip(a,a[1:]):
            if p.x<=x<=q.x:
                return p.lerp(q,(x-p.x)/(q.x-p.x))
        raise ValueError(x)
    p,q=sample(i),sample(i+1)
    return p.lerp(q,(z-p.z)/(q.z-p.z))+V((0,-.004,0))
def frost(a,b,r):
    sweep(silver,[stitch(a[0]+(b[0]-a[0])*i/8,a[1]+(b[1]-a[1])*i/8)
                  for i in range(9)],r,5)
for t in angles(6):
    def spoke(l,v=0):
        return (.009+l*sin(t)+v*cos(t),.453+l*cos(t)-v*sin(t))
    frost(spoke(0),spoke(.088 if abs(sin(t))<.1 else .062),.0026)
    for sign in (-1,1):
        frost(spoke(.033),spoke(.049,sign*.015),.002)
finish('Twelve fold gown')

begin(body)
loft(night,[(.93,.158,.119),(.96,.15,.119),(1.042,.141,.112),
    (1.14,.159,.126),(1.26,.216,.156,0,-.012),(1.341,.217,.152),
    (1.405,.23,.122),(1.45,.128,.104),(1.485,.076,.075)],32)
loft(skin,[(1.39,.075,.07),(1.55,.068,.074),(1.6,.079,.076)])
# Cross-wrapped sash
for s in (-1,1):
    weave([[((w+.005*s)*sin(t),-(d+.005*s)*cos(t),z+s*.033*sin(t)-.025*cos(t)) for t in angles(40)]
        for z,w,d in [(1.001,.174,.147),(1.008,.174,.147),(1.038,.168,.142),
                      (1.062,.166,.139),(1.068,.165,.138)]],
        lambda i,j: silver if i in (0,3) else (blue if s==1 else ice),True)
# A scalloped mantle drawn down into a soft cowl at the front.
grid=[]
for z,w,d,drop in [(1.29,.334,.188,.115),(1.298,.335,.19,.115),
        (1.319,.334,.194,.115),(1.324,.333,.194,.115),(1.36,.33,.194,.116),
        (1.4,.308,.187,.117),(1.444,.266,.169,.102),(1.462,.183,.155,.075),
        (1.482,.151,.155,.068),(1.502,.147,.142,.046),(1.49,.107,.113,.04)]:
    ring=[]
    for t in angles(56):
        ripple=.008*sin(10*t+z*22)
        ring.append(((w+ripple)*sin(t),-(d+ripple)*cos(t),
                     z-drop*max(0,cos(t))**6+.009*sin(5*t)))
    grid.append(ring)
weave(grid,lambda i,j: silver if i in (0,2,8) else light if i in (1,7) else ice,True)
finish('Wrap and snow shawl')

begin(cape)
def train(u,f):
    return ((.145+.207*f)*u+.055*f*f,.122+.311*f+.033*cos(4*pi*u+.8*f)-.052*u*u,
            1.437-f*(1.266-.144*u*u+.028*cos(3*pi*u)))
textile([[train(j/12-1,f) for j in range(25)] for f in (0,.1,.29,.54,.8,.96,1)],blue)
finish('Windborne train')

for s,side in [(-1,'r'),(1,'l')]:
    arm=obj('arm_'+side+'_group',None,hero,(s*.27,0,1.38))
    obj('socket_weapon_'+side,None,arm,(s*.07,-.20,-.48))
    bpy.context.view_layer.update()
    begin(arm)
    grid=[]
    for z,x,y,w,d,fall in [(1.403,.218,0,.041,.054,0),(1.34,.235,0,.071,.084,0),
         (1.23,.267,-.006,.072,.086,0),(1.14,.301,-.024,.079,.092,.01),
         (1.085,.318,-.056,.095,.117,.036),(1.026,.333,-.087,.112,.139,.083),
         (1.019,.334,-.092,.113,.14,.084),(.996,.336,-.103,.113,.143,.086),
         (.989,.336,-.106,.112,.141,.086),(.982,.336,-.108,.108,.137,.086)]:
        grid.append([(s*x+(w+.008*sin(8*t))*sin(t),y-(d+.009*sin(8*t))*cos(t),
                      z+fall*cos(t)) for t in angles(32)])
    weave(grid,lambda i,j: silver if i in (5,7) else ice if i==6 else blue if i==8 else night,True)
    loft(deep,[(.889,.045,.036,s*.34,-.198),(.93,.047,.043,s*.34,-.194),
        (.969,.038,.041,s*.34,-.18),(1.04,.054,.054,s*.33,-.137),(1.12,.061,.067,s*.309,-.066)],16,{2:blue})
    for j in range(4):
        x=s*(.311+j*.019)
        sweep(deep,[(x,-.213,.912),(x,-.215,.884),(x,-.204,.861+j*.003),
                    (x,-.181,.866+j*.003)],[.011,.011,.01,.007])
    sweep(deep,[(s*.306,-.197,.928),(s*.294,-.214,.9),(s*.31,-.229,.888)],[.017,.014,.01])
    finish('Bell sleeve '+side)

begin(head)
# Recessed face and tapered jaw
loft(skin,[(1.501,.02,.028,0,-.077),(1.517,.05,.056,0,-.065),
    (1.557,.083,.085,0,-.044),(1.604,.102,.096,0,-.039),
    (1.677,.101,.098,0,-.034),(1.742,.085,.078),(1.77,.035,.042)],28)
loft(skin,[(1.562,.008,.007,0,-.131),(1.572,.015,.016,0,-.132),
    (1.59,.009,.009,0,-.132),(1.621,.008,.007,0,-.125)])
sweep(lip,[(-.023,-.125,1.548),(-.009,-.131,1.545),(0,-.132,1.546),
           (.009,-.131,1.545),(.023,-.125,1.548)],[.001,.003,.003,.003,.001])
for s in (-1,1):
    def line(m,points,r):
        sweep(m,[(s*x,y,z) for x,y,z in points],r,10)
    line(deep,[(.013,-.134,1.602),(.032,-.132,1.608),(.054,-.122,1.611),
               (.076,-.108,1.621)],[.002,.014,.014,.001])
    line(eye,[(.016,-.138,1.602),(.033,-.138,1.604),(.052,-.129,1.606),
              (.067,-.118,1.613)],[.001,.009,.009,.001])
    line(deep,[(.018,-.134,1.633),(.046,-.126,1.642),(.069,-.113,1.639)],[.002,.005,.001])
    sweep(hair,[(s*.002,-.107,1.734),(s*.071,-.124,1.687),(s*.099,-.106,1.646),
        (s*.103,-.097,1.565),(s*.081,-.135,1.503),(s*.107,-.159,1.444),
        (s*.119,-.161,1.41)],[.034,.031,.024,.026,.019,.014,.001],12)
# Hood is lofted front to back around an oval aperture. A swept peak
# shelters the brow while the lower edge pools around the neck.
grid=[]
for y,w,h,cz,bill in [(-.114,.119,.161,1.613,.065),(-.12,.125,.17,1.614,.065),
    (-.119,.132,.177,1.614,.065),(-.113,.14,.18,1.614,.065),
    (-.089,.153,.191,1.615,.057),(-.037,.161,.196,1.619,.043),
    (.06,.169,.197,1.63,.022),(.147,.144,.163,1.65,0),
    (.205,.098,.115,1.67,0),(.248,.038,.064,1.659,0),(.25,.0004,.0004,1.63,0)]:
    grid.append([((w+.007*cos(6*t))*sin(t)*(1-.16*cos(t)),
                  y-bill*max(0,cos(t))**3,cz+h*cos(t)+.017*max(0,cos(t))**12)
                 for t in angles(40)])
weave(grid,lambda i,j: silver if i==1 else ice if i in (0,2,3) else night,True)
finish('Snowdrift hood and portrait')

def bake(root):
    from mathutils.bvhtree import BVHTree
    bpy.context.view_layer.update()
    parts=[o for o in root.children_recursive if o.type=='MESH']
    verts,faces=[],[]
    for o in parts:
        start=len(verts)
        verts.extend(o.matrix_world @ v.co for v in o.data.vertices)
        faces.extend([start+i for i in p.vertices] for p in o.data.polygons)
    tree=BVHTree.FromPolygons(verts,faces)
    # Cosine-weighted local visibility. Short rays retain highlights on open surfaces.
    rays=[]
    for i in range(12):
        r=math.sqrt((i+.5)/12)
        rays.append(V((r*cos(i*2.4),r*sin(i*2.4),math.sqrt(1-r*r))))
    for o in parts:
        me=o.data
        attr=me.color_attributes.new(name='Color',type='FLOAT_COLOR',domain='POINT')
        me.color_attributes.active_color=attr
        for v in me.vertices:
            n=(o.matrix_world.to_3x3() @ v.normal).normalized()
            pos=o.matrix_world @ v.co+n*.0006
            rot=n.to_track_quat('Z','Y')
            shade=0
            for ray in rays:
                dist=tree.ray_cast(pos,rot @ ray,.104)[3]
                if dist is not None: shade+=1-dist/.104
            value=1-.78*shade/len(rays)-.065*max(0,-n.z)
            attr.data[v.index].color=(value,value,value,1)

def export(root,rel):
    bake(root)
    # ACTIVE supplies COLOR_0 independently. Export the constant PBR factor once.
    links=[]
    for material in mats:
        tree=material.node_tree
        socket=tree.nodes['Principled BSDF'].inputs['Base Color']
        for link in list(socket.links):
            links.append((tree,link.from_socket,socket))
            tree.links.remove(link)
    try:
        return write_glb(root,rel)
    finally:
        for tree,out,inp in links: tree.links.new(out,inp)

def write_glb(root,rel):
    path=OUT/rel
    path.parent.mkdir(parents=True,exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    for o in [root,*root.children_recursive]: o.select_set(True)
    bpy.context.view_layer.objects.active=root
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,use_active_scene=True,
        export_apply=True,export_yup=True,export_materials='EXPORT',export_vertex_color='ACTIVE',export_cameras=False)
    raw=path.read_bytes()
    assert raw[:4]==b'glTF' and len(raw)==struct.unpack_from('<I',raw,8)[0]
    doc=json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
    nodes={n['name']:n for n in doc['nodes']}
    assert set(nodes)=={o.name for o in [root,*root.children_recursive]}
    assert len(doc['scenes'])==1 and len(doc['scenes'][0]['nodes'])==1
    assert all('COLOR_0' in p['attributes'] for mesh in doc['meshes'] for p in mesh['primitives'])
    return (len(raw),sum(doc['accessors'][p['indices']]['count']//3 for mesh in doc['meshes'] for p in mesh['primitives']))


def preview():
    scene.render.engine='CYCLES'
    scene.cycles.device='CPU'
    scene.cycles.samples=8
    scene.cycles.use_denoising=True
    scene.cycles.max_bounces=4
    scene.render.resolution_x=640
    scene.render.resolution_y=760
    scene.render.resolution_percentage=100
    scene.world=bpy.data.worlds.new('Twilight')
    scene.world.color=(.14,.17,.23)
    def aim(o):
        o.rotation_euler=(V((0,0,.93))-o.location).to_track_quat('-Z','Y').to_euler()
    for name,pos,power,color in [('Moon',(-3,-4,4),540,(1,.91,.83)),
                                 ('Sky',(3,-2,2),225,(.47,.72,1)),
                                 ('Rim',(.4,2.4,3),660,(.39,.72,1))]:
        light=bpy.data.lights.new(name,'AREA')
        light.energy=power
        light.size=2.6
        light.color=color
        aim(obj(name,light,loc=pos))
    cam=obj('Court portrait',bpy.data.cameras.new('Portrait'))
    cam.data.type='ORTHO'
    cam.data.ortho_scale=2.06
    scene.camera=cam

    cam.location=(0,-7,1.32)
    aim(cam)
    if '--preview' in sys.argv:
        scene.render.filepath=str(Path(tempfile.gettempdir())/'marina_v2.png')
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__" and bpy.app.background and '--preview' not in sys.argv:
    sys.path.insert(0,str(BASE/'scripts/blender'))
    import hero_rig_animator as animator
    from hero_rig_animator import rig_and_export_glb

    # The shared builder currently creates 17 bones. The robe and both
    # boots follow Pelvis as one rigid mesh. Neither shin has a binding.
    build_rig=animator.build_15_bone_armature
    def build_marina_rig(scene,objects):
        rig=build_rig(scene,objects)
        if len(rig.data.bones)==17:
            bpy.ops.object.mode_set(mode='EDIT')
            for name in ('Shin_R','Shin_L'):
                rig.data.edit_bones.remove(rig.data.edit_bones[name])
            bpy.ops.object.mode_set(mode='OBJECT')
        assert len(rig.data.bones)==15
        rig.parent=next(o for o in objects if o.name=='hero_marina_root')
        return rig

    animator.build_15_bone_armature=build_marina_rig
    os.chdir(BASE)
    export(hero,'heroes/marina.glb')
    print(rig_and_export_glb('public/models/heroes/marina.glb',
                             'public/models/heroes/marina.glb','marina'))
else:
    bake(hero)
    preview()

