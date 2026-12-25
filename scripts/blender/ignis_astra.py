# IGNIS | Run in Blender 5.1, or blender -b -P ignis_astra.py
import bpy, bmesh, math, json, struct
from math import sin, cos, pi, radians
from mathutils import Vector as V, Matrix
from pathlib import Path
BASE = Path(__file__).resolve().parents[2]
OUT = BASE / 'public/models'
scene = bpy.context.scene
# Keep unrelated scene content intact and exclude it from exports and studio.
for o in list(scene.objects):
    if o.get('astra'):
        bpy.data.objects.remove(o, do_unlink=True)
studio = bpy.data.scenes.get('Ignis Studio') or bpy.data.scenes.new('Ignis Studio')
bpy.context.window.scene = scene = studio
for o in list(scene.objects):
    if o.get('astra'):
        bpy.data.objects.remove(o, do_unlink=True)

def obj(name, data=None, parent=None, loc=(0,0,0)):
    o=bpy.data.objects.new(name,data)
    scene.collection.objects.link(o)
    o['astra']=True
    o.parent=parent
    o.location=loc
    if not data: o.empty_display_size=.025
    return o

mats=[]
def mat(name,c,m=.0,r=.45,fire=False):
    a=bpy.data.materials.new(name)
    a.use_nodes=True
    a.diffuse_color=(*c,1)
    p=a.node_tree.nodes.get('Principled BSDF').inputs
    for k,v in [('Base Color',(*c,1)),('Metallic',m),('Roughness',r)]:
        p[k].default_value=v
    if fire:
        p['Emission Color'].default_value=(1,.32,.04,1)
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
S=mat('Meteor iron',(.08,.075,.085),.65,.38)
G=mat('Antique brass',(.82,.58,.22),.95,.26)
C=mat('Oxblood velvet',(.24,.035,.03),0,.82)
E=mat('Furnace',(.9,.075,.005),.1,.32,True)
D=mat('Carbon recess',(.012,.008,.013),.32,.56)
H=mat('Honed steel',(.21,.205,.215),.84,.31)
B=mat('Patinated bronze',(.29,.115,.042),.83,.39)
R=mat('Black basalt',(.046,.042,.055),.18,.73)
L=mat('Burgundy lining',(.066,.006,.009),0,.88)

OUTER=mat('Wine velvet',(.24,.035,.03),0,.84)
INNER=mat('Shadow silk',(.066,.006,.009),0,.88)
hero=obj('hero_ignis_root')
base=obj('pedestal_ring',None,hero)
legs=obj('legs_group',None,hero,(0,0,.1))
body=obj('torso_group',None,hero,(0,0,.96))
mount=obj('socket_armor',None,body,(0,0,.42))
obj('socket_back',None,body,(0,.2,.44))
cape=obj('cape_group',None,body,(0,.2,.45))
head=obj('head_group',None,body,(0,0,.56))
obj('socket_helm',None,head,(0,0,.26))
armor=obj('armor_ignis_root')
weapon=obj('weapon_ignis_root')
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
            blade=group==weapon and min(v.co.z for v in e.verts)>.19
            e[crease]=.72 if e.calc_face_angle()>radians(28 if blade else 52) else 0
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
        lining.thickness=.014
        lining.offset=0
        lining.material_offset=1 if group==cape else 0
        bevel=part.modifiers.new('Rolled hem','BEVEL')
        bevel.limit_method='ANGLE'
        bevel.angle_limit=radians(65)
        bevel.width=.003
        bevel.segments=2
    # Collapse redundant samples on flatter spans before rejoining the small ornaments.
    reduce=part.modifiers.new('Web budget','DECIMATE')
    reduce.ratio=.59 if cloth else .66 if group==weapon else .72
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

def drape(name):
    begin(cape)
    # Increasing pleat amplitude, swept centreline and a scalloped bias cut.
    def fold(u,t):
        phase=4*pi*u+.72*sin(4*t+u)
        return (.29*u+.33*u*t+.105*t*t+.033*t*sin(6*t+2*u),
                .127+.32*t+.078*sin(2*pi*t)-.126*t*u*u+
                (.034+.073*t)*sin(phase)+.019*t*sin(2*phase+.7)
                +.054*(1-u*u)**5*(1-t)**9,
                1.467-.043*u*u-t*(1.253-.134*u*u+.045*sin(8*u)+.023*cos(14*u)))
    textile([[fold(i/8-1,t) for i in range(17)]
             for t in (0,.11,.31,.55,.76,.94,1)],OUTER)
    finish(name)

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
    if group!=weapon and max(r if isinstance(r,list) else [r])<.03 and not group.name.startswith('arm_'):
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
# Raised repoussé plate with folded edge and a hand-placed high point.
def plate(m,p,peak,edge=H,depth=.025,lip=.09):
    global bm
    original=bm
    if group!=weapon and (len(p)==4 or m==E): bm=detail
    c=V(peak)
    a=row([V(q)+V((0,depth,0)) for q in p])
    b=row(p)
    d=row([V(q).lerp(c,lip)-V((0,.003,0)) for q in p])
    face(a,m)
    bridge(a,b,m)
    bridge(b,d,edge)
    tip=row([peak])[0]
    for i in range(len(p)): face([d[i-1],d[i],tip],m)
    bm=original
def mirror(s,p):
    return [(s*x,y,z) for x,y,z in p]
def kite(m,x,y,z,w,h,edge=G):
    plate(m,[(x-w,y,z),(x,y,z+h),(x+w,y,z),(x,y,z-h)],
          (x,y-w*.53,z),edge,.012,.16)

begin(base)
loft(R,[(0,.505,.505),(.012,.53,.53),(.027,.53,.53),(.034,.5,.5),
        (.069,.5,.5),(.077,.518,.518),(.089,.515,.515),(.10,.485,.485)],
     8,{1:B,2:G,4:B,5:G},pi/8)
for rad in [.422,.438]:
    path=[(rad*sin(i*pi/4+pi/8),-rad*cos(i*pi/4+pi/8),.098) for i in range(9)]
    sweep(G,path,.003,5)
for i in range(8):
    t=i*pi/4
    def stone(x,y,z): return (x*cos(t)-y*sin(t),x*sin(t)+y*cos(t),z)
    for j in range(-3,4):
        sweep(B,[stone(j*.047-.01,-.462,.035),stone(j*.047+.01,-.462,.068)],.003,5)
finish('Eight seals • basalt')

begin(legs)
loft(D,[(.755,.165,.119),(.855,.212,.15),(.99,.17,.121)])
for s in [-1,1]:
    x=.195*s
    # Pointed, stepped toe and instep
    loft(D,[(.1,.09,.165,x,-.071),(.115,.101,.184,x,-.073),(.142,.097,.18,x,-.073)],10,{1:B})
    for i in range(4):
        y=-.135+.044*i
        w=.097-.005*i
        d=.126-.011*i
        z=.155+.023*i
        loft(S,[(.126,w,d,x,y),(z,w,d,x,y,.012),(z+.012,w*.92,d*.94,x,y,.012),
                (z+.032,w*.68,d*.68,x,y+.014)],8,{1:H if i else G})
    loft(D,[(.17,.067,.077,x),(.44,.085,.088,x),(.56,.087,.082,.177*s),(.82,.113,.114,.114*s)])
    loft(S,[(.211,.081,.09,x),(.232,.074,.083,x),(.31,.071,.078,x),
            (.438,.106,.108,x),(.498,.096,.103,.184*s),(.511,.09,.096,.184*s)],10,{0:B,4:G})
    plate(S,mirror(s,[(.195,-.108,.193),(.125,-.068,.328),(.107,-.069,.467),
           (.178,-.102,.528),(.273,-.066,.469),(.26,-.067,.34)]),
          (x,-.139,.432),H,.038)
    sweep(G,[(x,-.109,.201),(x,-.143,.432),(.178*s,-.106,.521)],[.001,.006,.002])
    loft(S,[(.533,.083,.092,s*.177),(.58,.098,.11,s*.166),(.715,.12,.122,s*.138),
            (.785,.113,.117,s*.121),(.837,.087,.099,s*.112)],10,{0:B,3:H})
    for i in range(2):
        z=.598+i*.079
        loft(S,[(z,.107+i*.011,.115,s*(.16-i*.016),0,.034),
                (z+.012,.11+i*.011,.12,s*(.16-i*.016),0,.034),
                (z+.076,.117,.121,s*(.144-i*.016))],10,{0:H})
    for j in range(2):
        sweep(B,mirror(s,[(.195,-.138+.009*j,.401-.051*j),
             (.237,-.113+.01*j,.424-.051*j),(.27,-.078,.46-.051*j)]),[.002,.005,.001],5)
    plate(S,mirror(s,[(.175,-.122,.439),(.084,-.079,.526),(.113,-.086,.591),
          (.175,-.112,.627),(.243,-.079,.581),(.29,-.041,.61),(.26,-.082,.502)]),
          (.18*s,-.163,.543),G,.053)
    kite(H,s*.18,-.163,.543,.026,.054,B)
    sweep(S,mirror(s,[(.244,-.021,.509),(.283,-.038,.537),(.32,-.044,.604)]),[.041,.029,.001],7,{0:B})
    for i in range(3):
        z=.693+.07*i
        a=.18-.012*i
        plate(S,mirror(s,[(a-.094,-.134,z+.09),(a+.046,-.099,z+.125),
           (a+.112,-.051,z+.022),(a+.055,-.123,z-.046),(a-.051,-.157,z-.013)]),
           (s*a,-.187,z+.039),G if i==0 else H,.057)
        sweep(B,mirror(s,[(a-.05,-.161,z-.012),(a+.006,-.176,z-.029),
              (a+.055,-.13,z-.045),(a+.106,-.062,z+.02)]),[.002,.005,.004,.001],5)
# A paired, pleated fall with a lifted outside hem.
for s in (-1,1):
    def fall(u,t):
        return (s*(.002+(.073+.035*t)*u),-.19-.026*sin(5*t)-.034*sin(7*u+.8*t)
                -.022*t, .91-t*(.403-.078*u+.018*sin(5*u)))
    textile([[fall(i/4,t) for i in range(5)] for t in (0,.28,.62,.89,1)],C)
loft(B,[(.878,.205,.166,0,0,.035),(.892,.216,.172,0,0,.035),
        (.955,.212,.166),(.969,.197,.154)],14,{0:G,1:D,2:G})
kite(B,0,-.186,.911,.104,.087,G)
kite(S,0,-.224,.915,.059,.064,G)
kite(E,0,-.253,.917,.013,.032,B)
finish('March of cinders')

begin(body)
loft(D,[(.925,.164,.124),(1.06,.168,.127),(1.28,.285,.164),(1.396,.314,.138),(1.47,.138,.106)])
for i in range(4):
    z=.991+i*.061
    w=.183+.017*i
    d=.151+.01*i
    loft(D,[(z,w-.021,d-.01,0,0,.063),(z+.011,w,d,0,0,.061),
            (z+.034,w+.003,d+.004,0,0,.044),(z+.083,w+.007,d-.008,0,0,.024)],
         12,{0:G if i==0 else H,1:D})
loft(S,[(1.194,.228,.15),(1.285,.298,.195),(1.368,.323,.181),
        (1.419,.289,.152),(1.465,.16,.128)],16,{3:B})
kite(D,0,-.201,1.309,.108,.137,B)
kite(E,0,-.234,1.302,.048,.095,G)
for s in [-1,1]:
    def panel(p,c,e=H,m=S,d=.034):
        plate(m,mirror(s,p),(s*c[0],*c[1:]),e,d)
    panel([(.018,-.163,1.412),(.139,-.127,1.482),(.311,-.069,1.446),
           (.29,-.116,1.333),(.166,-.195,1.257),(.073,-.233,1.294)],
          (.16,-.238,1.376),G)
    for i in range(3):
        z=1.16+i*.056
        panel([(.012,-.204,z-.052),(.105,-.197,z+.019),(.262+i*.016,-.081,z+.099),
              (.248+i*.016,-.105,z+.043),(.15,-.187,z-.023),(.047,-.212,z-.061)],
              (.126,-.226,z+.001),B if i==2 else H)
    sweep(G,mirror(s,[(0,-.221,1.17),(.057,-.249,1.262),(.07,-.244,1.316),
            (.032,-.213,1.385),(.141,-.139,1.478)]),[.005,.011,.009,.006,.002])
    sweep(E,mirror(s,[(.074,-.245,1.311),(.119,-.244,1.348),(.148,-.244,1.344),
                       (.17,-.242,1.369),(.207,-.209,1.391)]),[.002,.004,.002,.004,.0006],5)
    sweep(B,mirror(s,[(.02,-.198,1.402),(.139,-.178,1.448),(.268,-.124,1.43)]),[.004,.012,.003])
    for i in range(3):
        kite(G,s*(.115+.036*i),-.181+.013*i,1.44-.002*i,.007,.01,B)
finish('Furnace • articulated cuirass')

begin(head)
loft(D,[(1.414,.106,.11),(1.58,.104,.097),(1.72,.095,.099)])
loft(S,[(1.414,.161,.144,0,0,.044),(1.438,.167,.151,0,0,.04),
        (1.49,.129,.119),(1.518,.138,.132)],12,{0:B,2:G})
loft(S,[(1.521,.087,.097,0,.01),(1.609,.136,.132,0,.009),
        (1.718,.134,.139,0,.009),(1.788,.094,.101),(1.824,.032,.047)],12,{3:H})
# Mask void and split cheek blades
loft(D,[(1.487,.045,.116,0,-.021),(1.57,.106,.148,0,-.012),
        (1.674,.119,.144,0,-.014),(1.72,.086,.123,0,-.012)],12)
for s in [-1,1]:
    panel([(.011,-.161,1.615),(.084,-.127,1.654),(.129,-.067,1.697),
           (.13,-.048,1.584),(.094,-.089,1.526),(.024,-.151,1.476)],
          (.064,-.166,1.591),B)
    sweep(G,mirror(s,[(.023,-.154,1.478),(.016,-.169,1.611),(.086,-.135,1.653),(.132,-.072,1.7)]),
          [.001,.004,.004,.001],5)
    panel([(.009,-.163,1.637),(.027,-.161,1.655),(.095,-.126,1.68),
          (.071,-.147,1.649),(.032,-.164,1.63)],(.044,-.169,1.647),E,E,.012)
    panel([(0,-.177,1.652),(.105,-.135,1.693),(.145,-.064,1.74),
           (.096,-.084,1.795),(.045,-.106,1.802),(0,-.129,1.844)],
          (.049,-.172,1.731),H)
    sweep(G,mirror(s,[(0,-.18,1.652),(.104,-.14,1.694),(.142,-.07,1.743)]),[.006,.005,.001])
    panel([(.093,-.087,1.625),(.153,-.033,1.734),(.139,.029,1.577),
          (.158,.038,1.51),(.103,-.062,1.545)],(.134,-.08,1.609),H)
    horn=[(.096,.002,1.728),(.141,.001,1.742),(.187,.005,1.764),
          (.223,.011,1.8),(.229,.01,1.841),(.211,-.001,1.884),
          (.177,-.022,1.94),(.171,-.048,1.996)]
    radii=[.063,.058,.047,.036,.027,.019,.009,.0007]
    sweep(S,mirror(s,horn),radii,10,{0:B,1:G})
    for i in range(2,6):
        p,q=map(V,mirror(s,horn[i:i+2]))
        sweep(B if i==2 else H,[p,p.lerp(q,.18),p.lerp(q,.28)],
              [radii[i]*1.04,radii[i]*1.06,radii[i]*.94],10)
    sweep(S,mirror(s,[(.066,-.049,1.755),(.083,-.055,1.804),(.091,-.054,1.861)]),[.037,.022,.001],6,{0:B})
kite(S,0,-.177,1.729,.027,.128,G)
finish('Crown of the caldera')

drape('The torn standard')

for s,side in [(-1,'r'),(1,'l')]:
    arm=obj('arm_'+side+'_group',None,body,(s*.34,0,.44))
    socket=obj('socket_weapon_'+side,None,arm,(s*.08,-.22,-.50))
    socket.rotation_euler.x=radians(25)
    if s<0: grip=socket
    begin(arm,(s*.34,0,1.4))
    loft(D,[(1.066,.071,.075,s*.434,-.072),(1.158,.083,.083,s*.44,-.03),
            (1.32,.104,.098,s*.368),(1.43,.083,.095,s*.332)],10)
    loft(D,[(1.235,.106,.111,s*.41),(1.342,.133,.136,s*.364),
            (1.43,.109,.118,s*.32)],10)
    for i in range(3):
        z=1.162+i*.068
        x=s*(.427-.023*i)
        loft(S,[(z,.092,.097,x,-.029,.028),(z+.014,.099,.1,x,-.029,.028),
                (z+.085,.093,.092,x-s*.029,-.009)],10,{0:B if i==0 else H})
    sweep(S,mirror(s,[(.437,-.061,1.112),(.512,-.045,1.126),(.58,.008,1.2)]),[.083,.049,.001],8,{0:B})
    loft(S,[(.945,.064,.059,s*.422,-.19),(.976,.068,.067,s*.429,-.162),
            (1.046,.096,.094,s*.443,-.121),(1.117,.099,.092,s*.445,-.071),
            (1.14,.085,.083,s*.439,-.058)],10,{0:G,3:B})
    panel([(.367,-.208,.974),(.365,-.167,1.098),(.457,-.15,1.178),
           (.525,-.115,1.104),(.486,-.204,.973),(.427,-.244,.932)],
          (.453,-.245,1.048),G)
    for i in range(2):
        sweep(S,mirror(s,[(.49,-.132,1.01+i*.063),(.534,-.116,1.035+i*.063),
               (.567,-.089,1.09+i*.069)]),[.032,.022,.001],6,{0:H})
    loft(D,[(.825,.049,.043,s*.42,-.19),(.859,.075,.068,s*.42,-.21),
            (.932,.08,.067,s*.42,-.22),(.975,.059,.052,s*.42,-.19)],9)
    for i in range(4):
        z=.853+i*.028
        y=-.262-.012*i
        sweep(S,mirror(s,[(.475,y+.047,z),(.469,y+.004,z+.005),(.426,y-.008,z+.004),
            (.393,y+.003,z),(.378,y+.034,z-.007)]),[.017,.019,.018,.016,.012],6,{1:H,2:B if i==3 else S})
    sweep(S,mirror(s,[(.364,-.207,.942),(.347,-.254,.928),(.37,-.287,.901),(.404,-.288,.898)]),
          [.024,.026,.023,.013],7,{1:H})
    finish('Clenched gauntlet • '+side)


begin(armor,(0,0,1.38))
for s in [-1,1]:
    # Mantle lames, swept up at the outside and pointed at the front
    for i in range(3):
        x=.425-.038*i
        z=1.268+.068*i
        w=.131+.018*i
        d=.147+.02*i
        def wing(t,a=1,h=0):
            return (s*(x+w*sin(t)*a),-.008-d*cos(t)*a,z+h+
                    .088*max(0,sin(t))**5*a-.066*abs(cos(t))**7*a+.022*sin(t))
        shell([[wing(j*pi/8,a,h) for j in range(16)] for a,h in
               [(.93,-.012),(1,0),(1,.012),(.89,.05),(.54,.096),(.19,.118)]],
               S,{0:D,1:G if i==2 else H,4:H})
        sweep(B,[wing(j*pi/8,1,.012) for j in range(-3,5)],.005,6)
        for j in [0,2]:
            sweep(G if i==2 else H,[wing(j*pi/8,a,h) for a,h in
                  [(1,.009),(.9,.054),(.54,.1),(.19,.12)]],[.002,.007,.005,.001],5)
        if i!=2:
            sweep(D,[wing(t,1.012,.021) for t in [.03,.25,.48,.69]],.01,6)
            sweep(E,[wing(t,1.06,.021) for t in [.04,.25,.48,.68]],[.001,.004,.004,.001],5)
    for j in range(3 if s>0 else 2):
        y=-.065+.094*j
        h=(.172 if s>0 else .124)-.042*j
        sweep(S,mirror(s,[(.403,y,1.475),(.465,y,1.502),(.508,y+.01,1.54),
              (.539+.02*j,y+.018,1.556+h*.43),(.548+.053*j,y+.022,1.558+h)]),
              [.064,.053,.036,.022,.0008],8,{0:B,1:G})
    panel([(.101,.065,1.423),(.165,.046,1.573),(.263,.071,1.637),(.254,.093,1.511),
          (.383,.044,1.426),(.282,-.015,1.391)],(.215,-.045,1.491),G,S,.084)
    kite(B,s*.298,-.179,1.409,.059,.07,G)
    kite(S,s*.298,-.208,1.409,.038,.046,H)
    kite(E,s*.298,-.23,1.409,.01,.024,B)
finish('Wyrm mantle')

begin(weapon)
loft(S,[(-.734,.019,.019),(-.658,.028,.028),(-.594,.022,.022),
        (-.21,.021,.021),(-.17,.026,.026),(.166,.026,.026),(.2,.022,.022),
        (.73,.023,.023),(.812,.039,.039),(1.029,.035,.035),(1.11,.024,.024)],10,
     {0:B,3:G,4:D,5:G,7:B,9:G})
for z in [-.658,-.605,-.204,-.164,.156,.19,.481,.515,.718,.764,1.038,1.094]:
    a=.035 if z<.7 else .046
    loft(B,[(z-.013,a*.75,a*.75),(z-.007,a,a),(z+.007,a,a),(z+.012,a*.78,a*.78)],10,{1:G})
for i in range(9):
    sweep(B,[(.026*sin(t),-.026*cos(t),-.155+.034*i+.033*t/(2*pi)) for t in
             [j*pi/6 for j in range(13)]],.0025,5)
loft(S,[(-.817,.001,.001),(-.731,.048,.048),(-.701,.056,.056),(-.664,.029,.029)],8,{1:G})
# Continuous crescent between the spine and incandescent cutting arris
blade=[(-.315,1.204,-.316,1.207),(-.246,1.096,-.338,1.147),
       (-.161,1.042,-.365,1.071),(-.063,1.023,-.38,.978),
       (.012,.98,-.375,.89),(.012,.85,-.35,.799),
       (-.081,.85,-.302,.709),(-.156,.813,-.23,.63),
       (-.184,.749,-.139,.565),(-.103,.521,-.105,.517)]
def crescent(i,f,y):
    a,b,c,d=blade[i]
    return (a+(c-a)*f,y*(.08 if i in [0,9] else .6 if i in [1,8] else 1),b+(d-b)*f)
shell([[crescent(i,f,y) for f,y in [(0,-.017),(.07,-.028),(.39,-.049),(.75,-.031),
       (.86,-.019),(.953,-.012),(1,0),(.953,.012),(.86,.019),(.75,.031),(.39,.049),
       (.07,.028),(0,.017)]] for i in range(len(blade))],S)
for side in [-1,1]:
    for f,y,m,r in [(.075,.029,G,.006),(.76,.031,B,.008),(.94,.013,E,.009)]:
        sweep(m,[crescent(i,f,y*side) for i in range(10)],[.0007,r*.63]+[r]*6+[r*.63,.0007],6)
    for i in [2,4,6]:
        sweep(E,[crescent(i,.93,.016*side),crescent(i,.71,.036*side),
              crescent(i+1,.63,.042*side),crescent(i+1,.39,.051*side)],
              [.004,.005,.003,.0005],5)
plate(S,[(-.02,-.022,1.023),(.102,-.02,1.055),(.197,-.014,1.046),
         (.292,-.002,.995),(.195,-.012,.999),(.126,-.02,.963),
         (.066,-.025,.879),(-.024,-.024,.855)],(.088,-.058,.999),G,.044)
for s in [-1,1]:
    sweep(S,mirror(s,[(.009,0,.721),(.048,-.016,.802),(.092,-.033,.858),
         (.102,-.047,.939),(.071,-.052,.998)]),[.029,.032,.024,.015,.001],7,{1:G,2:B})
    sweep(G,mirror(s,[(0,-.046,.821),(.054,-.058,.89),(.041,-.058,.96),(0,-.045,1.029)]),
          [.004,.011,.008,.002])
kite(S,0,-.053,.919,.067,.123,G)
kite(E,0,-.089,.919,.023,.059,B)
loft(S,[(1.085,.026,.026),(1.129,.064,.035),(1.168,.046,.031),(1.283,.001,.001)],6,{0:G,1:H})
sweep(E,[(0,-.029,1.097),(0,-.036,1.132),(0,-.032,1.168),(0,-.003,1.275)],
      [.001,.005,.004,.0004],5)
# Cant the blade away from the silhouette, keeping its grip at the origin.
bmesh.ops.rotate(bm,cent=(0,0,0),matrix=Matrix.Rotation(pi/2,3,'Z') @ Matrix.Rotation(radians(-5),3,'Y'),verts=list(bm.verts))
finish('Ashreaver')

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
stats={}
if globals().get('EXPORT',True):
    for root,rel in [(hero,'heroes/ignis.glb'),(weapon,'equipment/weapon-ignis.glb'),(armor,'equipment/armor-ignis.glb')]:
        stats[rel]=export(root,rel)
    print(stats)
armor.parent=mount
weapon.parent=grip
bpy.context.view_layer.update()

def aim(o,target):
    o.rotation_euler=(V(target)-o.location).to_track_quat('-Z','Y').to_euler()
cam=obj('Portrait',bpy.data.cameras.new('Portrait'),loc=(2.46,-6.8,2.54))
aim(cam,(-.105,0,.963))
cam.data.type='ORTHO'
cam.data.ortho_scale=3.12
scene.camera=cam
for name,pos,power,size,color in [('Key',(-3,-4,5),490,3.1,(1,.79,.62)),
    ('Fill',(3,-2,2.9),300,2.5,(.61,.75,1)),('Rim',(.4,2.4,3.2),650,2,(1,.29,.085))]:
    light=bpy.data.lights.new(name,'AREA')
    light.energy=power
    light.shape='DISK'
    light.size=size
    light.color=color
    aim(obj(name,light,loc=pos),(0,0,1))
scene.world=bpy.data.worlds.new('Charcoal')
scene.world.color=(.17,.16,.19)
floor=bpy.data.meshes.new('Ground')
floor.from_pydata([(-100,-100,-.001),(100,-100,-.001),(100,100,-.001),(-100,100,-.001)],[],[(0,1,2,3)])
floor.materials.append(mats[R])
obj('Ground',floor)
scene.render.engine='CYCLES'
scene.cycles.device='CPU'
scene.cycles.samples=24
scene.cycles.use_denoising=True
scene.cycles.max_bounces=5
scene.render.resolution_x=960
scene.render.resolution_y=720
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.render.filepath=str(Path(__file__).with_name('ignis_astra_preview.png'))
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
if globals().get('RENDER',True):
    bpy.ops.render.render(write_still=True)

