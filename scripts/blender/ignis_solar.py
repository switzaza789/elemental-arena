"""Solar Brass Sovereign and Sunfire Claymore. Run via Blender 5.1 in a temporary scene."""
import bpy,bmesh,math,json,struct
from math import sin,cos,pi,radians
from mathutils import Vector as V, Matrix
from pathlib import Path
src=Path(__file__).with_name('ignis_astra.py')
OUT=src.resolve().parents[2]/'public/models'
source=src.read_text(encoding='utf-8-sig')
def section(start,end):
    return source[source.index(start):source.index(end,source.index(start))]
def use(start,end):
    exec(section(start,end),globals())
# Reuse the original topology, transforms and exporter without running studio setup.
use('def obj(', 'S=mat(')
use('def bake(', 'stats={}')
def turn():
    bmesh.ops.rotate(bm,cent=(0,0,0),matrix=Matrix.Rotation(pi/2,3,'Z'),verts=list(bm.verts))
def disk(x,y,z,r,m,depth=.025):
    sweep(m,[(x,y+depth,z),(x,y,z),(x,y-.007,z)],[r*.87,r,r*.85],20,{1:G})
def ray(x,y,z,a,r,h,w,m):
    def p(u,v):
        return (x+u*sin(a)+v*cos(a),y,z+u*cos(a)-v*sin(a))
    plate(m,[p(r,0),p(r+.32*h,w),p(r+h,0),p(r+.32*h,-w)],
          V(p(r+.36*h,0))-V((0,.014,0)),G,.014,.13)
def sun(x,y,z,r,n=12):
    disk(x,y,z,r*.55,B,.054)
    for i in range(n):
        ray(x,y-.006,z,2*pi*i/n,.18*r,r*(.82 if i%2==0 else .52),.133*r,G)
    disk(x,y-.024,z,r*.285,G)
    disk(x,y-.034,z,r*.208,E)
def crown():
    for r,w in [(.192,.012),(.215,.005)]:
        sweep(G,[(r*sin(t),.061,1.704+r*cos(t)) for t in [j*pi/36 for j in range(-26,27)]],w,8)
    for j in range(-10,11):
        a=j*pi/14
        ray(0,.046,1.704,a,.163,.129 if not j else .108 if j%2==0 else .065,.019,G)
    for s in (-1,1):
        for j in range(3):
            ray(s*.102,-.052+j*.012,1.68-j*.023,s*(.39+j*.26),0,.183-j*.019,.025,G)
        disk(s*.134,-.062,1.665,.039,B,.108)
        kite(E,s*.134,-.072,1.665,.014,.026,G)
    kite(G,0,-.176,1.755,.036,.111,B)
    kite(E,0,-.198,1.762,.013,.047,G)
    finish('Heliac diadem')
def mantle():
    begin(body)
    for s in (-1,1):
        for i in range(3):
            x=.423-.032*i
            z=1.26+.066*i
            def rim(t,k,h):
                return (s*(x+(.133+.021*i)*sin(t)*k),-.01-(.15+.023*i)*cos(t)*k,
                        z+h+k*(.079*max(0,sin(t))**4-.06*cos(t)**6))
            shell([[rim(j*pi/10,k,h) for j in range(20)] for k,h in
                   [(.94,-.012),(1,0),(1,.016),(.86,.067),(.52,.112),(.22,.128)]],S,{0:B,1:G,4:G})
        for j in range(6):
            a=.19+.285*j
            ray(s*.36,-.074+.009*j,1.416,s*a,.051,.181+.046*sin(a*2)-.014*(j%2),.035,G)
        disk(s*.361,-.202,1.407,.087,B,.117)
        sun(s*.361,-.215,1.407,.122)
        for j in range(3):
            ray(s*.372,-.181+j*.013,1.38,s*(2.16+.29*j),.028,.151-j*.011,.026,G)
    finish('Imperial solar pauldrons')
def sword():
    begin(weapon)
    leather=mat('Cordovan leather',(.087,.016,.011),0,.64)
    obs=mat('Volcanic glass',(.028,.019,.041),.66,.23)
    brass=mat('Chased antique brass',(.62,.336,.083),.9,.31)
    lava=mat('Molten vein',(1,.084,.003),.2,.26,True)
    loft(leather,[(-.19,.027,.027),(-.143,.025,.025),(0,.022,.022),(.15,.026,.026),(.19,.03,.03)],12)
    sweep(leather,[((.024+.003*abs(i/108-1))*sin(i*pi/9),(.024+.003*abs(i/108-1))*cos(i*pi/9),-.158+.316*i/216) for i in range(217)],.0045,5)
    for z in [-.173,-.148,.148,.173]:
        loft(brass,[(z+h,r,r) for h,r in [(-.011,.027),(-.007,.034),(.006,.034),(.012,.028)]],12,{1:G})
    loft(obs,[(-.31,.001,.001),(-.249,.048,.04),(-.217,.056,.048),(-.18,.028,.028)],10,{0:brass,2:G})
    for s in (-1,1):
        ray(s*.019,-.009,-.198,s*2.61,0,.095,.014,brass)
    # Profile across both faces, with distinct arris, bevel, inlay, fuller and spine.
    stations=[(.194,.064,.028),(.295,.109,.036),(.353,.118,.035),(.397,.091,.032),
              (.451,.099,.031),(.517,.083,.03),(1.163,.066,.023),(1.265,.054,.019),(1.44,.0006,.0004)]
    half=[(-1,0),(-.81,-.54),(-.75,-.61),(-.29,-1),(-.19,-.88),(-.115,-.91),(0,-1.09)]
    front=half+[(-x,y) for x,y in half[-2::-1]]
    profile=front+[(x,-y) for x,y in front[-2:0:-1]]
    rings=[row([(x*w,y*d,z) for x,y in profile]) for z,w,d in stations]
    face(rings[0],obs); face(rings[-1],obs)
    for a,b in zip(rings,rings[1:]):
        for j in range(24):
            k=(j+1)%24
            face([a[j],a[k],b[k],b[j]],[H,G,obs,brass,D,lava][min(j%12,11-j%12)])
    for s in (-1,1):
        for j in range(3):
            x=.292-j*.044
            z=.352-j*.061
            plate(brass,mirror(s,[(.021,-.033,.23-j*.018),(.127,-.028,.241-j*.033),
                (x-.063,-.019,z-.072),(x,-.009,z),(x-.02,-.014,z-.081),
                (.151,-.03,.193-j*.031),(.055,-.035,.162-j*.012)]),
                (s*.131,-.055,.219-j*.03),G,.066,.14)
        sweep(G,mirror(s,[(.036,-.058,.176),(.123,-.053,.213),(.222,-.036,.267),(.292,-.01,.352)]),[.004,.01,.006,.0006])
        for side in (-1,1):
            sweep(G,[(s*x,side*y,z) for x,y,z in [(.017,.039,.273),(.065,.03,.346),(.032,.032,.418),(.015,.031,.534)]],[.005,.009,.005,.0005])
    sweep(brass,[(0,.067,.215),(0,-.064,.215)],.079,12)
    sun(0,-.073,.215,.11)
    turn()
    # Repeat the sun seal on the reverse face.
    bmesh.ops.rotate(bm,cent=(0,0,0),matrix=Matrix.Rotation(pi/2,3,'Z'),verts=list(bm.verts))
    sun(0,-.073,.215,.11)
    bmesh.ops.rotate(bm,cent=(0,0,0),matrix=Matrix.Rotation(-pi/2,3,'Z'),verts=list(bm.verts))
    finish('Sunfire Claymore')
def build():
    global S,G,H,E,C,weapon,D,B,OUTER,INNER
    use('S=mat(', 'begin(base)')
    # Original halberd, rotated in mesh space only.
    use('begin(weapon)',"finish('Ashreaver')")
    finish('Ashreaver')
    stats={'axe':export(weapon,'equipment/weapon-ignis.glb')}
    S=mat('Champagne Pearl',(.48,.43,.36),.22,.34)
    mats[S].node_tree.nodes['Principled BSDF'].inputs['Coat Weight'].default_value=.35
    G=H=mat('Antique Burnished Gold',(.82,.58,.19),.94,.26)
    B=D=mat('Dark Aged Bronze',(.13,.095,.065),.78,.42)
    OUTER=mat('Warm Cream-Parchment',(.52,.46,.38),0,.84)
    INNER=C=mat('Deep Burgundy',(.26,.035,.04),0,.84)
    use('def begin(', 'begin(base)')
    E=mat('White amber',(1,.63,.17),.1,.23,True)
    mats[E].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value=1.35
    mats[E].node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value=(1,.57,.176,1)
    use('begin(base)',"finish('Furnace")
    sun(0,-.263,1.307,.144,16)
    finish('Dawnstar cuirass')
    use('begin(head)','    horn=')
    crown()
    drape('Twin standards of noon')
    use("for s,side in [(-1,'r')",'begin(armor')
    mantle()
    stats['hero']=export(hero,'heroes/ignis-solar.glb')
    weapon=obj('weapon_ignis_greatsword_root')
    sword()
    stats['sword']=export(weapon,'equipment/weapon-ignis-greatsword.glb')
    return stats
window=bpy.context.window
old=window.scene
scene=bpy.data.scenes.new('Solar export')
before=set(bpy.data.objects)
saved={}
try:
    window.scene=scene
    for o in before:
        if o.name in source or o.name.startswith(('arm_','socket_','Clenched gauntlet','weapon_ignis_greatsword_root')):
            saved[o]=o.name
            o.name='TEMP '+o.name
    result=build()
finally:
    window.scene=old
    for o in list(scene.objects):
        if o not in before:
            mesh=o.data
            bpy.data.objects.remove(o,do_unlink=True)
            if mesh and not mesh.users: bpy.data.meshes.remove(mesh)
    bpy.data.scenes.remove(scene)
    for o,name in saved.items(): o.name=name
    for m in mats:
        if not m.users: bpy.data.materials.remove(m)
