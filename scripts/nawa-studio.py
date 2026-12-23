# Run in a fresh Blender background process: blender -b -P nawa-studio.py
# The script resets the scene and renders 112 frames at 15 fps to studio/.
import bpy
if not bpy.app.background: raise RuntimeError("Use Blender background mode to protect your open scene.")
import bpy as b,math as m,os
from mathutils import Vector as V
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene;s.render.engine='CYCLES';s.cycles.samples=3 if os.getenv("CHECK") else 6;s.cycles.use_denoising=False;s.render.use_persistent_data=True;s.render.resolution_x=640;s.render.resolution_y=540;s.render.resolution_percentage=100
s.cycles.max_bounces=2;s.world=b.data.worlds.new('Studio');s.world.color=(.22,.25,.32)
def mat(c,glow=0):
 a=b.data.materials.new(str(c));a.use_nodes=True;p=a.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*c,1);p.inputs['Emission Color'].default_value=(*c,1);p.inputs['Emission Strength'].default_value=glow;return a
skin=mat((.54,.52,.49));white=mat((.78,.82,.84));eye=mat((1,1,1),3);teal=mat((.014,.17,.16));dark=mat((.014,.026,.046));wood=mat((.31,.123,.052));gold=mat((.96,.46,.046));paper=mat((.96,.84,.65));metal=mat((.27,.35,.4));bg=mat((.009,.034,.05));red=mat((.38,.05,.024))
def finish(c,rough,metallic=0,sheen=0):
 p=c.node_tree.nodes.get("Principled BSDF")
 for k,v in [("Roughness",rough),("Metallic",metallic),("Sheen Weight",sheen)]:p.inputs[k].default_value=v
finish(metal,.24,.78);finish(gold,.35,.25);finish(white,.77,0,.22);finish(teal,.73,0,.18);finish(skin,.58)
def texture(c,scale,amount,dist):
 n=c.node_tree.nodes;l=c.node_tree.links;noise=n.new("ShaderNodeTexNoise");noise.inputs["Scale"].default_value=scale;noise.inputs["Detail"].default_value=2
 bump=n.new("ShaderNodeBump");bump.inputs["Strength"].default_value=amount;bump.inputs["Distance"].default_value=dist
 l.new(noise.outputs["Fac"],bump.inputs["Height"]);l.new(bump.outputs["Normal"],n.get("Principled BSDF").inputs["Normal"])
texture(white,105,.16,.0016);texture(teal,84,.18,.002)
n=wood.node_tree.nodes;l=wood.node_tree.links;mapping=n.new("ShaderNodeVectorMath");mapping.operation='MULTIPLY';mapping.inputs[1].default_value=(2,49,22)
l.new(n.new("ShaderNodeTexCoord").outputs["Generated"],mapping.inputs[0]);grain=n.new("ShaderNodeTexNoise");grain.inputs["Scale"].default_value=2.4;l.new(mapping.outputs[0],grain.inputs[0]);ramp=n.new("ShaderNodeValToRGB");ramp.color_ramp.elements[0].color=(.085,.026,.012,1);ramp.color_ramp.elements[1].color=(.47,.215,.083,1);l.new(grain.outputs[0],ramp.inputs[0]);l.new(ramp.outputs[0],n.get("Principled BSDF").inputs[0])
def obj(a,c):
 o=b.context.object;o.scale=a;o.data.materials.append(c);return o
def ball(p,a,c):
 b.ops.mesh.primitive_uv_sphere_add(segments=36,ring_count=24,location=p);o=obj(a,c);b.ops.object.shade_smooth();return o
def box(p,a,c,r=.025):
 b.ops.mesh.primitive_cube_add(location=p);o=obj(a,c);b.ops.object.transform_apply(location=False,rotation=False,scale=True);q=o.modifiers.new('edge','BEVEL');q.width=r;q.segments=4;return o
def rod(a,d,r,c):
 v=V(d)-V(a);b.ops.mesh.primitive_cylinder_add(vertices=32,radius=r,depth=v.length,location=(V(a)+V(d))/2);o=obj((1,1,1),c);o.rotation_euler=v.to_track_quat('Z','Y').to_euler();return o
def limb(a,d,r,c):
 v=V(d)-V(a);o=ball((V(a)+V(d))/2,(r,r,v.length/2+r*.6),c);o.rotation_euler=v.to_track_quat('Z','Y').to_euler();return o
def tube(ps,r,c):
 a=b.data.curves.new('line','CURVE');a.dimensions='3D';a.bevel_depth=r;a.bevel_resolution=4;l=a.splines.new('BEZIER');l.bezier_points.add(len(ps)-1)
 for p,x in zip(l.bezier_points,ps):p.co=x;p.handle_left_type=p.handle_right_type='AUTO'
 o=b.data.objects.new('tube',a);s.collection.objects.link(o);a.materials.append(c)
box((0,3,2),(12,.2,9),bg);box((0,.39,1.56),(.83,.12,.87),wood,.11);box((0,.24,1.61),(.75,.11,.76),teal,.09)
box((0,-1.13,1.16),(2.28,.97,.085),wood,.055)
ball((0,0,1.65),(.67,.46,.92),white);ball((0,-.309,1.79),(.39,.187,.72),teal)
for k in [-1,1]:
 o=box((k*.31,-.456,1.92),(.083,.029,.485),white);o.rotation_euler.y=k*.31
 tube([(k*.28,0,2.44),(k*.41,-.38,2.27),(k*.45,-.49,1.86)],.026,dark)
 if k<0:continue
 box((k*.43,-1.24,1.267),(.435,.51,.018),teal)
 box((k*.43,-1.24,1.31),(.415,.49,.032),paper,.014)
 for j in range(10):box((k*.43,-1.64+j*.085,1.343),(.36,.002,.001),metal,.001)
for i in range(12):tube([(-.046,-1.68+i*.08,1.341),(0,-1.68+i*.08,1.38),(.046,-1.68+i*.08,1.341)],.008,gold)
ball((.45,-.52,1.86),(.098,.035,.098),metal);ball((.45,-.55,1.86),(.073,.017,.073),dark)
tube([(-.45,-.49,1.86),(-.58,-.49,1.72),(-.55,-.49,1.58)],.022,dark);tube([(-.45,-.49,1.86),(-.33,-.49,1.72),(-.36,-.49,1.58)],.022,dark)
for i,c in enumerate([dark,red,teal]):
 for z,h,col in [(0,.012,c),(.065,.052,paper),(.13,.012,c)]:box((1.57,-1.24,1.26+i*.15+z),(.43,.34,h),col,.009)
 box((1.57,-1.58,1.32+i*.15),(.435,.024,.07),c)
 b.ops.object.text_add(location=(1.57,-1.607,1.32+i*.15),rotation=(m.pi/2,0,0));o=b.context.object;o.data.body=['ANATOMY','PHYSIOLOGY','MEDICINE'][i];o.data.align_x='CENTER';o.data.align_y='CENTER';o.data.size=.077;o.data.materials.append(paper)
def panel(points,c):
 mesh=b.data.meshes.new("Tailoring");mesh.from_pydata(points,[],[list(range(len(points)))])
 ob=b.data.objects.new("Lapel",mesh);s.collection.objects.link(ob);mesh.materials.append(c)
 ob.modifiers.new('cloth','SOLIDIFY').thickness=.024
 edge=ob.modifiers.new('edge','BEVEL');edge.width=.012;edge.segments=3
for k in [-1,1]:
 panel([(k*x,y,z) for x,y,z in [(.21,-.37,2.38),(.47,-.42,2.19),(.36,-.5,2.10),(.45,-.5,2.02),(.13,-.53,1.44)]],white)
 tube([(k*.21,-.43,2.37),(k*.27,-.515,2.06),(k*.13,-.55,1.44)],.009,metal)
tube([(-.19,-.49,2.26),(0,-.52,2.06),(.19,-.49,2.26)],.021,teal)
box((.46,-.467,1.611),(.135,.021,.111),white)
box((.46,-.493,1.71),(.14,.013,.012),metal)
for i in range(2):rod((.51+i*.05,-.48,1.7),(.51+i*.05,-.48,1.81),.014,[teal,gold][i])
for k in [-1,1]:
 tube([(-.45+k*.10,-.49,1.58),(-.45+k*.07,-.50,1.51),(-.45+k*.038,-.5,1.53)],.013,metal)
 ball((-.45+k*.038,-.50,1.53),(.02,)*3,dark)
def light(p,power,c):
 b.ops.object.light_add(type='AREA',location=p);o=b.context.object;o.data.energy=power;o.data.color=c;o.data.size=4;o.rotation_euler=(V((0,0,2))-V(p)).to_track_quat('-Z','Y').to_euler()
light((-4,-4,6),520,(1,.78,.56));light((4,-3,4),310,(.65,.85,1));light((1,2,5),580,(1,.75,.46))
b.ops.object.camera_add();cam=s.camera=b.context.object;cam.data.lens=55
def ease(x):
 x=min(1,max(0,x));return x*x*(3-2*x)
def sheet(phi,cover):
 verts=[];faces=[];cols=32
 for j in range(13):
  y=-1.73+.98*j/12
  x=0;z=1.349 if cover else 1.357
  for i in range(cols+1):
   if i:
    a=phi+m.sin(phi)*(.035 if cover else .68)*((i-.5)/cols-.38+.21*(j/12-.5))
    x+=.85/cols*m.cos(a);z+=.85/cols*m.sin(a)
   verts.append((x,y,z))
   n=len(verts)-1
   if i and j:faces.append((n-cols-2,n-cols-1,n,n-1))
 mesh=b.data.meshes.new("Turning page");mesh.from_pydata(verts,[],faces)
 ob=b.data.objects.new("Leaf",mesh);s.collection.objects.link(ob);mesh.materials.append(paper)
 ob.modifiers.new("Thickness","SOLIDIFY").thickness=.005
 for j in range(1,12):
  tube([(x,y,z+(.002 if phi<m.pi/2 else -.002)) for x,y,z in verts[j*33+2:j*33+32:3]],.0015,metal)
 return V(verts[8*33+32])
def elbow(side,hand):
 shoulder=V((side*.58,0,2.1 if side>0 else 2.09))
 upper,lower=(.715,.785) if side>0 else (.79,.81)
 axis=hand-shoulder; dist=axis.length;axis.normalize()
 assert abs(upper-lower)<dist<upper+lower, (side,dist)
 pole=V((side*.86,.25,-.78))
 bend=(pole-axis*pole.dot(axis)).normalized()
 along=(upper**2-lower**2+dist**2)/(2*dist)
 joint=shoulder+axis*along+bend*m.sqrt(upper**2-along**2)
 assert abs((joint-shoulder).length-upper)<.00001 and abs((joint-hand).length-lower)<.00001
 return joint
def stroke(v):
 return .012*m.sin(v*42)+.006*m.sin(v*81)+.004*m.sin(v*24)
def sleeve(a,e,w):
 a=V(a);u=(e-a).normalized();v=(w-e).normalized();p=e-u*.17;q=e+v*.17
 pts=[a.lerp(p,i/13) for i in range(13)]
 for i in range(11):
  t=i/10;pts.append(p*(1-t)**2+e*(2*t*(1-t))+q*t*t)
 pts.extend(q.lerp(w-v*.135,i/21) for i in range(1,22))
 verts=[];faces=[];axis=V((0,0,1));N=32
 for j,c in enumerate(pts):
  tangent=(pts[min(len(pts)-1,j+1)]-pts[max(0,j-1)]).normalized()
  axis=(axis-tangent*axis.dot(tangent)).normalized();side=tangent.cross(axis)
  for k in range(N):
   d=k*m.tau/N
   r=.215-.052*j/44+.008*m.cos(3*d+j*.075)
   for at,amt in [(12,.014),(16,-.012),(21,.014),(28,.009),(34,-.011),(38,.013),(41,-.009)]:
    r+=amt*m.exp(-((j-at-1.8*m.sin(d+.14*at))/1.35)**2)
   verts.append(c+r*(axis*m.cos(d)+side*m.sin(d)))
   if j:
    i=j*N+k;z=j*N+(k+1)%N;faces.append((i-N,z-N,z,i))
 mesh=b.data.meshes.new("Cotton");mesh.from_pydata(verts,[],faces);mesh.materials.append(white)
 for f in mesh.polygons:f.use_smooth=True
 ob=b.data.objects.new("Sleeve",mesh);s.collection.objects.link(ob)
 ball(a,(.212,)*3,white)
 rod(w-v*.195,w-v*.092,.165,white);rod(w-v*.11,w-v*.101,.166,trim)
 ball(w-v*.152+V((0,-.145,.064)),(.025,)*3,white)
trim=mat((.38,.48,.48));lightstrip=mat((1,.39,.11),2.5)
before=set(s.objects)
for z in [1.04,2.34,3.64,5.24]:
 box((0,2.62,z),(5,.31,.048),wood)
 box((0,2.36,z-.056),(5,.018,.013),lightstrip)
 for j in range(29):
  x=(j-14)*.244
  if abs(x)<1.30:continue
  height=.34+.17*(.5+.5*m.sin(j*9+z))
  box((x,2.61,z+.05+height),(.112,.22,height),[teal,dark,red,wood,dark][(j+int(z*4))%5])
  for y in [.16,.22]:box((x,2.386,z+y),(.102,.005,.008),gold)
for x in [-1.31,1.31]:box((x,2.64,2.4),(.055,.32,3),wood)
b.ops.object.select_all(action="DESELECT")
for item in set(s.objects)-before:
 item.select_set(True);b.context.view_layer.objects.active=item
b.ops.object.join()
cam.data.dof.use_dof=True;cam.data.dof.aperture_fstop=.65
fixed=set(s.objects)
os.makedirs("studio",exist_ok=True)
for f in ([0,15,48,84,89,96,122] if os.getenv("CHECK") else range(int(os.getenv("START","0")),int(os.getenv("END","112")))):
 for o in set(s.objects)-fixed:b.data.objects.remove(o,do_unlink=True)
 t=f/15;u=ease(t/1.3);a=-.095
 opening=ease((t-.25)/1.55);turn=ease((t-5.32)/1.75)
 phi=opening*m.pi
 mid=V((.43*m.cos(phi),-1.24,1.35+.43*m.sin(phi)))
 normal=V((-m.sin(phi),0,m.cos(phi)))
 for offset,thickness,col in [(.032,.031,paper),(.081,.017,teal)]:
  o=box(mid+normal*offset,(.431,.505,thickness),col,.009);o.rotation_euler.y=-phi
 for off in [.11,.145]:
  o=box(mid+normal*.099+V((off*m.cos(phi),0,off*m.sin(phi))),(.006,.46,.002),gold,.001);o.rotation_euler.y=-phi
 edge=sheet(phi,True)
 if t>2:edge=sheet(turn*m.pi,False)
 progress=opening if t<3 else turn
 reach=ease((progress-.32)/.27)
 grab=ease((progress-.035)/.21)*(1-reach)
 rest=V((.86,-1.076,1.387))
 norm=V((-m.sin(progress*m.pi),0,m.cos(progress*m.pi)))
 point=edge+norm*(.099 if t<3 else .005)+V((.002,0,.031))
 target=point.lerp(rest,reach)
 palm=target+V((.105,.13,.105+.09*m.sin(reach*m.pi)))
 el=elbow(1,palm);sleeve((.58,0,2.1),el,palm)
 ball(palm,(.172,.16,.123),skin)
 for j in range(4):
  kn=palm+V((-.09+.069*j,-.086,-.015))
  end=target+V((.066*j,-.034+.013*j,.012+.024*grab*j))
  if j==0:end=target+V((-.012,-.025,-.031))+norm*.041*(1-reach)+V((0,0,.04*reach))
  bend=kn.lerp(end,.52)+V((0,-.03,.027))
  limb(kn,bend,.042,skin);limb(bend,end,.039,skin);ball(bend,(.042,)*3,skin)
 thumb=target+V((.019,.036,.019))-norm*(.087 if t<3 else .052)*grab
 base=palm+V((-.076,.023,0));knuckle=base.lerp(thumb,.48)+V((.026,0,-.017))
 limb(base,knuckle,.049,skin);limb(knuckle,thumb,.043,skin);ball(thumb,(.042,)*3,skin)
 cam.location=(6.85*m.sin(a),-6.85*m.cos(a)-.55,4.85);cam.rotation_euler=(V((0,-.52,2.31))-cam.location).to_track_quat('-Z','Y').to_euler()
 h=V((0,-.09-.09*u,3.15-.075*u));ball(h,(.86,.815,.87),skin)
 for k in [-1,1]:
  angle=.18+.31*u+.027*m.sin((t-2)*m.tau/5.46667)*u;xx=k*.273+u*(-.063+.042*m.sin((t-2)*m.tau*2/5.46667));rr=m.sqrt(1-(xx/.86)**2);v=V((xx,-.819*rr*m.cos(angle),-.877*rr*m.sin(angle)));o=ball(h+v,(.105,.043,.151*(1-.92*m.exp(-((t-4.99)/.069)**2))),eye);o.rotation_euler=v.to_track_quat('-Y','Z').to_euler()
 z=min(1.80,max(0,t-2)/1.6) if t<7.0 else max(0,t-7.46)/1.8;row=int(z);p=z-row;q=min(1,p/.8);lift=max(0,(p-.8)*5);x=-.61+.42*(q-lift*lift*(3-2*lift));y=-1.38+.085*(row+lift)+stroke(q)*(1-ease(lift))
 away=1-ease((t-1.59)/.41)+ease((t-4.89)/.47)-ease((t-7.04)/.42)
 y=y*(1-away)-1.38*away; x=x*(1-away)-.95*away
 tip=V((x,y,1.352+.008*ease((t-6)/.5)+.18*away+.085*m.sin(m.pi*lift)**2));d=V((-.44+.025*m.sin(q*42),.13,.77));w=tip+V((-.233,.11,.15));e=elbow(-1,w);sleeve((-.58,0,2.09),e,w)
 ball(w,(.19,.175,.145),skin)
 axis=(w-e).normalized()
 cam.data.dof.focus_distance=(cam.location-V((0,-.98,2.1))).length
 rod(tip,tip+d*.048,.013,dark);rod(tip+d*.048,tip+d*.13,.023,wood)
 rod(tip+d*.13,tip+d*.98,.032,gold);rod(tip+d*.98,tip+d*1.04,.034,metal);rod(tip+d*1.04,tip+d*1.11,.033,red)
 def finger(points,r):
  points=[(x+.025*m.sin(q*42)*z/.77,y,z) for x,y,z in points]
  for a1,a2 in zip(points,points[1:]):limb(tip+V(a1),tip+V(a2),r,skin)
  for point in points[1:]:ball(tip+V(point),(r,)*3,skin)
 finger([(-.24,.035,.23),(-.16,-.023,.278),(-.079,-.04,.242),(-.058,-.024,.185)],.043)
 finger([(-.20,.135,.22),(-.066,.099,.206),(-.054,.062,.157)],.052)
 for i in range(3):
  finger([(-.235,.008,.158-.038*i),(-.155-.023*i,-.028,.136-.035*i),(-.096-.032*i,.005,.105-.03*i)],.037)
 for j in range(row+1):
  n=int(60*(q if j==row else 1))
  if n:tube([(-.61+.42*i/60,-1.38+.085*j+stroke(i/60),1.351 if t<7.0 else 1.36) for i in range(n+1)],.005,dark)
 if os.getenv("VERIFY"):continue
 s.render.filepath=os.path.abspath('studio/%03d.png'%f);b.ops.render.render(write_still=True)
