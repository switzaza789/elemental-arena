"""Aero | Storm Ranger. Run with Blender 5.1 -b --factory-startup -P scripts/blender/aero_astra.py."""
import sys
import bpy, bmesh, math, json, struct
from math import sin, cos, pi, radians
from mathutils import Vector as V
from pathlib import Path
BASE = Path(__file__).resolve().parents[2]
OUT = BASE / 'public/models'
scene = bpy.context.scene
if not bpy.app.background:
    raise RuntimeError("The rig pass resets Blender. Run in background mode.")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
def obj(name, data=None, parent=None, loc=(0,0,0)):
    o=bpy.data.objects.new(name,data)
    scene.collection.objects.link(o)
    o['astra']=True
    o.parent=parent
    o.location=loc
    if not data: o.empty_display_size=.025
    return o

mats=[]
def mat(name,c,m=.0,r=.89,fire=False):
    a=bpy.data.materials.new(name)
    a.use_nodes=True
    a.diffuse_color=(*c,1)
    p=a.node_tree.nodes.get('Principled BSDF').inputs
    for k,v in [('Base Color',(*c,1)),('Metallic',m),('Roughness',r)]:
        p[k].default_value=v
    p['Specular IOR Level'].default_value=.12 if r>=.9 else .2
    if fire:
        p['Emission Color'].default_value=(.01,1,.31,1)
        p['Emission Strength'].default_value=5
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

D=mat('Ebony hide',(.032,.016,.012))
B=mat('Walnut leather',(.147,.056,.023))
T=mat('Saddle piping',(.33,.151,.058))
F=mat('Fir leather',(.016,.098,.062))
G=mat('Brushed brass',(.54,.31,.09),.64,.68)
R=mat('Basalt',(.042,.062,.069),0,.91)
def cloth(name,c): return mat(name,c,0,.93)
P=cloth('Charcoal twill',(.033,.048,.054))
C=cloth('Spruce hood',(.009,.089,.075))
A=cloth('Jade wool',(.012,.208,.147))
L=cloth('Seafoam thread',(.22,.54,.35))
M=cloth('Night veil',(.009,.026,.029))
U=cloth('Deep teal folds',(.006,.117,.099))
E=mat('Stormlight eyes',(.02,.92,.36),0,.86,True)

hero=obj('hero_aero_root')
base=obj('pedestal_ring',None,hero)
legs=obj('legs_group',None,hero,(0,0,.1))
body=obj('torso_group',None,hero,(0,0,.96))
obj('socket_armor',None,body,(0,.42,0))
obj('socket_back',None,body,(0,.18,.44))
cape=obj('cape_group',None,hero,(0,.16,1.39))
head=obj('head_group',None,hero,(0,0,1.5))
obj('socket_helm',None,head,(0,0,.26))
arms={}
for s,side in [(-1,'r'),(1,'l')]:
    arms[s]=obj('arm_'+side+'_group',None,hero,(s*.27,0,1.38))
    obj('socket_weapon_'+side,None,arms[s],(.07*s,-.20,-.48))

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
            e[crease]=.72 if e.calc_face_angle()>radians(52) else 0
    mesh=bpy.data.meshes.new('Control cage')
    cage.to_mesh(mesh)
    cage.free()
    for m in mats: mesh.materials.append(m)
    part=obj('Control cage',mesh)
    sub=part.modifiers.new('Sculpt','SUBSURF')
    sub.subdivision_type='CATMULL_CLARK'
    sub.levels=sub.render_levels=2 if cloth else 1
    if cloth:
        lining=part.modifiers.new('Lined hem','SOLIDIFY')
        lining.thickness=.007
        lining.offset=0
        lining.material_offset=0
        bevel=part.modifiers.new('Rolled hem','BEVEL')
        bevel.limit_method='ANGLE'
        bevel.angle_limit=radians(65)
        bevel.width=.003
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
    if max(r if isinstance(r,list) else [r])<.03 and not group.name.startswith('arm_'):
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


begin(base)
loft(R,[(z,r,r) for z,r in [(0,.38),(.014,.408),(.035,.405),(.043,.39),(.072,.39),(.084,.397),(.1,.38)]],48,{3:C,4:A})
finish('Windstone')

begin(legs)
for s in (-1,1):
    x=s*.16
    y=s*.033
    def leg(m,rows,bands=None):
        loft(m,[(z,w,d,s*cx,y+cy) for z,w,d,cx,cy in rows],14,bands)
    leg(P,[(.39,.06,.063,.157,0),(.476,.085,.084,.15,0),(.49,.066,.069,.15,0),
           (.519,.082,.081,.146,-.01),(.55,.069,.076,.143,-.02),(.602,.075,.082,.14,-.018),
           (.72,.094,.095,.118,-y*.35),(.805,.094,.09,.099,-y*.76),(.96,.077,.074,.08,-y)])
    loft(D,[(z,w,d,x,y+cy) for z,w,d,cy in [(.098,.078,.143,-.052),(.107,.085,.151,-.052),(.131,.085,.15,-.052),(.14,.08,.14,-.052)]],16)
    leg(B,[(.123,.084,.15,.16,-.052),(.169,.084,.146,.16,-.053),(.192,.079,.13,.16,-.045),
           (.216,.069,.089,.16,-.01),(.246,.062,.071,.16,.005),(.254,.071,.078,.16,.005),
           (.272,.059,.064,.16,.005),(.31,.063,.07,.16,.008),(.389,.079,.083,.157,.007),(.455,.074,.077,.154,0)])
    leg(D,[(.389,.086,.09,.157,.008),(.401,.087,.09,.157,.008),(.447,.082,.085,.154,0),(.46,.084,.087,.154,0)],{0:T,1:B})
    for z in (.28,.317,.354):
        sweep(D,[(x+s*u,y+v,z+h) for u,v,h in [(-.058,-.02,-.016),(-.037,-.065,-.009),(0,-.069-(z-.28)*.16,0),(.037,-.068,.009),(.059,-.024,.016)]],.006)
finish('Twill trousers and turned boots')

begin(body)
loft(F,[(.831,.229,.166,0,0,.054),(.85,.229,.167,0,0,.054),(.966,.181,.126),
        (1.035,.157,.109),(1.106,.163,.117),(1.245,.207,.14),(1.338,.236,.146),
        (1.405,.243,.119),(1.454,.143,.098),(1.477,.084,.074)],20,{0:B})
for s in (-1,1):
    sweep(B,[(s*x,y,z) for x,y,z in [(.154,-.117,.83),(.117,-.077,.99),(.104,-.079,1.08),(.146,-.098,1.24),(.185,-.089,1.345),(.166,-.052,1.424)]],.016)
    sweep(T,[(s*x,y,z) for x,y,z in [(.137,-.133,.83),(.10,-.09,.99),(.09,-.096,1.08),(.13,-.108,1.24),(.17,-.099,1.345)]],.003)
for z in (1.11,1.144,1.178,1.212):
    for s in (-1,1):
        sweep(B,[(-.026*s,-.118-(z-1.11)*.15,z),(.026*s,-.121-(z-1.11)*.15,z+.031)],.0045)
loft(B,[(.975,.187,.133),(.984,.189,.134),(1.036,.174,.123),(1.045,.172,.122)],24,{0:D,2:D})
def rounded(m,x,y,z,w,d,h):
    shell([[(x+w*u,y+d*v,z+h*t) for u,v in [(-1,-.72),(-.87,-1),(.87,-1),(1,-.72),(1,.72),(.87,1),(-.87,1),(-1,.72)]] for t in (-1,-.78,.78,1)],m)
for s in (-1,1):
    rounded(G,s*.035,-.136,1.01,.005,.007,.026)
    rounded(G,0,-.136,1.01+s*.023,.036,.007,.004)
rounded(G,-.012,-.14,1.01,.025,.005,.003)
rounded(B,.171,-.083,.943,.061,.047,.072)
rounded(T,.171,-.092,.977,.064,.047,.032)
rounded(D,.171,-.139,.949,.012,.006,.034)
finish('Laced jerkin and belt purse')

for s,arm in arms.items():
    def sleeve(m,rows,bands=None):
        loft(m,[(z,r,r*1.08,s*x,y) for z,r,x,y in rows],12,bands)
    begin(arm)
    sleeve(P,[(1.085,.055,.333,-.067),(1.116,.07,.331,-.06),(1.15,.059,.326,-.052),
              (1.172,.078,.32,-.05),(1.19,.065,.316,-.04),(1.274,.082,.29,-.016),
              (1.373,.087,.247,0),(1.427,.073,.233,0),(1.447,.044,.219,0)])
    sleeve(F,[(1.24,.084,.302,-.027),(1.257,.085,.299,-.024),(1.35,.095,.258,0),(1.415,.082,.231,0),(1.442,.061,.215,0)],{0:B})
    finish('Sleeve | gathered '+arm.name)
    begin(arm)
    sleeve(D,[(.922,.043,.34,-.182),(.969,.05,.338,-.16),(1.055,.066,.336,-.103),(1.132,.057,.333,-.054),(1.154,.041,.328,-.05)])
    for j in range(5):
        z=.94+.033*j
        r=.051+.004*j
        sleeve(B if j%2 else T,[(z,r,.34,-.18+.64*(z-.94)),(z+.009,r+.002,.34,-.174+.64*(z-.94)),(z+.036,r+.002,.337,-.157+.64*(z-.94))],{1:B})
    sleeve(D,[(.837,.036,.34,-.207),(.853,.051,.34,-.21),(.904,.052,.34,-.198),(.945,.041,.34,-.178)])
    for i in range(4):
        z=.85+i*.021
        sweep(B,[(s*x,y,z) for x,y in [(.369,-.208),(.367,-.239),(.337,-.255),(.313,-.232)]],[.013,.014,.013,.008])
    sweep(B,[(s*.316,-.195,.917),(s*.295,-.221,.901),(s*.309,-.242,.884)],[.021,.018,.012])
    finish('Wrapped grip '+arm.name)


# The cowl is a continuous series of oval sections from brow to nape.
begin(head)
loft(M,[(1.477,.075,.075),(1.565,.11,.11),(1.694,.127,.131),(1.804,.112,.11),(1.865,.062,.077)],20)
angles=[2*pi*i/32 for i in range(32)]
rows=[]
for w,h,y,z,peak in [(.112,.136,-.079,1.674,.034),(.121,.15,-.103,1.674,.052),
                      (.131,.16,-.105,1.674,.054),(.15,.19,-.065,1.686,.037),
                      (.165,.195,.009,1.705,.016),(.151,.184,.092,1.725,0),
                      (.121,.152,.151,1.743,0),(.067,.081,.186,1.778,0),(.012,.018,.196,1.82,0)]:
    rows.append([(w*sin(t)*(1+.035*cos(7*t)),y-peak*cos(t)-.025*max(0,cos(t))**12,
                  z+h*cos(t)+.031*max(0,cos(t))**18) for t in angles])
# Leave the hood open at the face, closing it only at the rear.
rings=[row(a) for a in rows]
for i,(a,b) in enumerate(zip(rings,rings[1:])): bridge(a,b,[M,U,A,C,C,C,C,C][i])
face(rings[-1],C)
face(rings[0],M)
for s in (-1,1):
    sweep(E,[(s*x,y,z) for x,y,z in [(.015,-.135,1.704),(.038,-.135,1.709),(.067,-.121,1.717),(.091,-.103,1.73)]],[.001,.011,.009,.0008],9)
    sweep(M,[(s*x,y,z) for x,y,z in [(.012,-.134,1.715),(.05,-.131,1.727),(.094,-.101,1.741)]],[.004,.011,.002])
loft(P,[(1.51,.083,.091),(1.57,.107,.132),(1.593,.116,.146,0,0,.017),
        (1.619,.113,.14),(1.64,.127,.147,0,0,.016),(1.68,.126,.152,0,0,-.018)],24,{2:M,4:M})
finish('Storm hood and folded veil')

begin(cape)
# Bias cut. Ease the cloth around the left arm, then gather it at the neck.
def mantle(u,t):
    a=sin(t)
    b=cos(t)
    fold=sin(9*t+u)+.47*sin(15*t-u)
    x=.095*a+u*(.291*a+.035)
    d=.11+.091*sin(u*pi*.73)+.013*u*fold
    z=1.513-.105*u-(.137+.119*a+.055*cos(3*t-1))*u**3+.011*u*fold
    return (x,-d*b+.012*u-.065*u*max(a,0)**3,z)
grid=[ [mantle(u,2*pi*i/48) for i in range(48)] for u in (0,.27,.54,.72,.875,.894,.926,.965,1)]
original,bm=bm,fabric
rings=[row(line) for line in grid]
for i,(a,b) in enumerate(zip(rings,rings[1:])): bridge(a,b,[U,A,A,A,L,A,U,A][i])
bm=original
finish('Bias cut storm poncho')
begin(body)
for i in range(3):
    rows=[]
    for dz,r in [(-.041,.148),(-.018,.177),(.015,.174),(.043,.142)]:
        rows.append([(r*sin(t),-.94*r*cos(t),1.469+.04*i+dz+.023*sin(t+i*2)-.028*cos(t)) for t in angles])
    shell(rows,[C,U,A][i])
finish('Wrapped scarf')
begin(cape)
for j in range(2):
    path=[(-.08,.066,1.53),(-.183,.124,1.511),(-.31,.169,1.55),(-.427,.197,1.624),(-.544,.234,1.622),(-.66,.251,1.68)]
    textile([[(x*(1-.19*j),y+.039*sin(v*3+i),z-.079*j*i/5+v*(.054-.015*j)+(.043*v if i==5 else 0)) for v in (-1,-.5,0,.5,1)] for i,(x,y,z) in enumerate(path)],A if not j else U)
finish('Windward scarf ends')


def publish():
    sys.path.insert(0,str(BASE/'scripts/blender'))
    import hero_rig_animator as animator
    build=animator.build_15_bone_armature

    def ranger_rig(scene, objects):
        # The stock builder adds two unbound shin tips beyond its 15-bone contract.
        rig=build(scene,objects)
        if len(rig.data.bones)==17:
            bpy.context.view_layer.objects.active=rig
            bpy.ops.object.mode_set(mode='EDIT')
            bones=rig.data.edit_bones
            for side in ('R','L'):
                shin=bones['Shin_'+side]
                shin.parent.tail=shin.tail.copy()
                bones.remove(shin)
            bpy.ops.object.mode_set(mode='OBJECT')
        assert len(rig.data.bones)==15
        rig.parent=bpy.data.objects['hero_aero_root']
        return rig

    bind=animator.bind_hero_parts_to_rig

    def bind_ranger(rig,objects):
        # Keep socket transforms local to their authored empties. Each sleeve
        # pivots at the shoulder, with a separate rigid forearm and glove.
        sockets=[o for o in objects if o.name.startswith('socket_')]
        bind(rig,[o for o in objects if o not in sockets])
        for side in ('r','l'):
            arm=bpy.data.objects['arm_'+side+'_group']
            for child in list(arm.children):
                if child.name.startswith('Sleeve'):
                    animator._set_bone_parent_keep_world(child,rig,'UpperArm_'+side.upper())
            animator._set_bone_parent_keep_world(arm,rig,'Forearm_'+side.upper())
        bpy.context.view_layer.update()

    animator.bind_hero_parts_to_rig=bind_ranger

    animator.build_15_bone_armature=ranger_rig
    path=str(OUT/'heroes/aero.glb')
    try:
        export(hero,'heroes/aero.glb')
        stats=animator.rig_and_export_glb(path,path,'aero')
        print(stats)
    finally:
        animator.bind_hero_parts_to_rig=bind
        animator.build_15_bone_armature=build
        sys.path.pop(0)

publish()




def preview():
    import tempfile
    global scene
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.device='CPU'
    scene.render.threads_mode="FIXED"
    scene.render.threads=6
    scene.cycles.samples=5
    scene.cycles.use_denoising=True
    bpy.data.objects['HeroRig'].data.pose_position='REST'
    scene.world=bpy.data.worlds.new('Studio')
    scene.world.color=(.16,.19,.22)
    def aim(o,pos):
        o.rotation_euler=(V(pos)-o.location).to_track_quat('-Z','Y').to_euler()
    for i,(pos,power,tint) in enumerate([((-2,-3,3.7),230,(1,.9,.77)),((2,-2,2),100,(.72,.89,1)),((1,2,3),320,(.65,1,.91))]):
        light=bpy.data.lights.new(str(i),'AREA')
        light.energy=power
        light.color=tint
        light.size=2
        aim(obj('Softbox',light,None,pos),(0,0,1))
    camera=bpy.data.cameras.new('Front')
    camera.type='ORTHO'
    camera.ortho_scale=2.17
    scene.camera=obj('Preview',camera,None,(-.06,-5,1.32))
    aim(scene.camera,(-.06,0,.97))
    scene.render.resolution_x=680
    scene.render.resolution_y=900
    scene.render.resolution_percentage=100
    scene.render.filepath=str(Path(tempfile.gettempdir())/'aero_v2.png')
    bpy.ops.render.render(write_still=True)
preview()
