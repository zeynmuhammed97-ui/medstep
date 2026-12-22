"""Render MedStep's original articulated study companion into transparent frame atlases.
Run: blender -b -t 8 --python scripts/render-nawa-study-rig.py -- outdoor|desk /output [preview]
All motion is 3-D rigid joint rotation/translation; no image-space warping.
"""
import bpy, math, sys, os
from mathutils import Vector, Quaternion
from math import sin,cos,pi,sqrt
args=sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
mode=args[0] if args else "outdoor"
dest=args[1] if len(args)>1 else "/tmp/nawa-render"
preview=len(args)>2 and args[2]=="preview"
os.makedirs(dest,exist_ok=True)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=40
scene.cycles.use_denoising=False
scene.render.resolution_x=340
scene.render.resolution_y=420
scene.render.resolution_percentage=100
scene.render.film_transparent=True
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGBA'
scene.view_settings.view_transform='AgX'
scene.world.color=(.22,.22,.22)
def material(name,color,rough=.5,emission=0,metal=0):
 m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True
 p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1);p.inputs['Roughness'].default_value=rough;p.inputs['Metallic'].default_value=metal
 if emission:p.inputs['Emission Color'].default_value=(*color,1);p.inputs['Emission Strength'].default_value=emission
 return m
coat=material("ivory lab coat",(.81,.80,.77),.64)
lapel=material("lapel",(.91,.90,.86),.6)
seam=material("warm seam",(.57,.56,.53),.84)
skin=material("pearl grey ceramic",(.48,.48,.47),.43)
handmat=material("grey glove-like hand",(.43,.44,.43),.58)
eye=material("light white eyes",(.95,.98,1),.22,2.3)
teal=material("deep teal scrubs",(.012,.105,.099),.76)
trim=material("teal piping",(.04,.31,.26),.68)
pants=material("charcoal fabric",(.055,.064,.081),.75)
shoe=material("off-white shoes",(.78,.78,.71),.62)
sole=material("rubber",(.29,.29,.25),.85)
tubing=material("stethoscope",(.035,.037,.043),.42)
metal=material("brushed steel",(.46,.48,.49),.28,0,.75)
paper=material("notebook ivory",(.89,.83,.69),.81)
cover=material("notebook green cloth",(.03,.13,.095),.72)
ink=material("printed page lines",(.28,.27,.23),.82)
penmat=material("warm pencil",(.94,.52,.075),.38)
eraser=material("pencil eraser",(.72,.18,.13),.59)
graphite=material("graphite",(.035,.032,.029),.56)
def empty(name,loc=(0,0,0),parent=None):
 o=bpy.data.objects.new(name,None);scene.collection.objects.link(o);o.parent=parent;o.location=loc;return o
def sphere(name,loc,scale,mat,parent=None):
 bpy.ops.mesh.primitive_uv_sphere_add(segments=32,ring_count=16,location=(0,0,0));o=bpy.context.object;o.name=name;o.parent=parent;o.location=loc;o.scale=scale;o.data.materials.append(mat)
 for p in o.data.polygons:p.use_smooth=True
 return o
def cube(name,loc,scale,mat,parent=None,bevel=.025):
 bpy.ops.mesh.primitive_cube_add(size=2,location=(0,0,0));o=bpy.context.object;o.name=name;o.parent=parent;o.location=loc;o.scale=scale
 # Apply dimensions before bevel, retain local parent coordinates.
 bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
 o.data.materials.append(mat)
 if bevel:
  b=o.modifiers.new("soft edges","BEVEL");b.width=bevel;b.segments=3;o.modifiers.new("normals","WEIGHTED_NORMAL")
 return o
def poly(name,verts,faces,mat,parent=None,solid=0):
 me=bpy.data.meshes.new(name);me.from_pydata(verts,[],faces);me.update();o=bpy.data.objects.new(name,me);scene.collection.objects.link(o);o.parent=parent;o.data.materials.append(mat)
 if solid: s=o.modifiers.new("fabric thickness","SOLIDIFY");s.thickness=solid
 b=o.modifiers.new("tailored edges","BEVEL");b.width=.012;b.segments=3
 return o
def tube(name,pts,r,mat,parent=None):
 cu=bpy.data.curves.new(name,"CURVE");cu.dimensions='3D';cu.resolution_u=16;cu.bevel_depth=r;cu.bevel_resolution=4
 sp=cu.splines.new("BEZIER");sp.bezier_points.add(len(pts)-1)
 for p,v in zip(sp.bezier_points,pts):p.co=v;p.handle_left_type='AUTO';p.handle_right_type='AUTO'
 o=bpy.data.objects.new(name,cu);scene.collection.objects.link(o);o.parent=parent;o.data.materials.append(mat);return o
def aimed(o,a,b):
 a,b=Vector(a),Vector(b);o.location=(a+b)/2;o.rotation_mode='QUATERNION';o.rotation_quaternion=(b-a).to_track_quat('Z','Y')
# offset makes the same torso sit on a chair or cross-legged on a bench.
desk=mode=="desk";seat=.78 if desk else .38
root=empty("Nawa torso root",(0,0,seat))
# Actual seated pelvis, dark tailored trousers, lower legs.
sphere("pelvis",(0,.035,seat+.11),(.45,.36,.25),pants)
def capsule(name,a,b,rx,ry,mat):
 d=(Vector(b)-Vector(a)).length;o=sphere(name,(0,0,0),(rx,ry,d/2+.11),mat);aimed(o,a,b);return o
if desk:
 for sign in (-1,1):
  hip=(sign*.25,.04,.86);knee=(sign*.31,-.46,.70);ankle=(sign*.31,-.49,.14)
  capsule("thigh",hip,knee,.205,.205,pants);capsule("calf",knee,ankle,.145,.155,pants)
  sphere("shoe",(sign*.31,-.61,.10),(.18,.28,.115),shoe);sphere("sole",(sign*.31,-.61,.052),(.18,.28,.055),sole)
else:
 for sign in (-1,1):
  hip=(sign*.20,.04,.44);knee=(sign*.61,-.17,.28);ankle=(-sign*.19,-.52,.14)
  capsule("folded thigh",hip,knee,.235,.21,pants);capsule("crossed shin",knee,ankle,.17,.16,pants)
  sh=sphere("crocs shoe",(-sign*.26,-.61,.13),(.20,.26,.12),shoe);sh.rotation_euler.z=sign*.40
  so=sphere("sole",(-sign*.26,-.62,.07),(.20,.26,.05),sole);so.rotation_euler.z=sign*.40
  for xx in (-.075,0,.075):
   for yy in (-.06,.025):
    sphere("shoe vent",(-sign*.26+xx,-.63+yy,.229),(.022,.022,.012),sole)
# Smooth tailored torso shell, teal inset and soft lapels.
sphere("coat body",(0,.01,.68),(.47,.29,.61),coat,root)
sphere("shoulder line",(0,.025,1.04),(.50,.275,.31),coat,root)
sphere("teal scrub front",(0,-.254,.74),(.25,.072,.49),teal,root)
for sign in (-1,1):
 sphere("coat front panel",(sign*.305,-.185,.60),(.185,.17,.59),coat,root)
 poly("labeled lapel",[(sign*.11,-.313,1.18),(sign*.34,-.281,1.12),(sign*.24,-.33,.96),(sign*.37,-.30,.89),(sign*.10,-.32,.60)],[(0,1,2,3,4)],lapel,root,.018)
 tube("coat seam",[(sign*.25,-.29,.35),(sign*.27,-.325,.59),(sign*.26,-.32,.82)],.008,seam,root)
 # coat skirt flares across the lap rather than being a hard cylinder
 poly("coat hem",[(sign*.05,-.24,.40),(sign*.41,-.15,.43),(sign*.52,-.09,.02),(sign*.13,-.29,.03)],[(0,1,2,3)],coat,root,.035)
tube("V collar",[(-.16,-.317,1.16),(0,-.338,.91),(.16,-.317,1.16)],.018,trim,root)
cube("chest pocket",(.275,-.333,.78),(.103,.015,.103),coat,root,.012)
cube("pocket hem",(.275,-.354,.878),(.109,.012,.011),seam,root,.004)
cube("teal badge",(.266,-.349,.978),(.072,.012,.023),trim,root,.006)
cube("pen pocket",(.30,-.359,.89),(.015,.012,.066),tubing,root,.006)
# Stethoscope hangs under head; tubing stays on the torso independently.
tube("stethoscope U",[(-.12,-.14,1.26),(-.29,-.35,1.06),(-.33,-.39,.82),(-.27,-.39,.66),(-.13,-.39,.76),(-.15,-.37,.94)],.027,tubing,root)
tube("stethoscope chest tube",[(.12,-.14,1.26),(.27,-.35,1.11),(.32,-.39,.85),(.30,-.40,.68)],.023,tubing,root)
disc=sphere("chestpiece",(.30,-.416,.67),(.068,.025,.069),metal,root)
sphere("neck",(0,0,1.21),(.17,.18,.22),skin,root)
head=empty("head pivot",(0,0,1.31),root)
sphere("recognizable smooth round head",(0,-.016,.50),(.52,.47,.54),skin,head)
# White oval eyes sit on the curved front face, no mouth or other features.
eyes=[]
for sign in (-1,1):
 e=sphere("glowing eye",(sign*.176,-.432,.36),(.080,.032,.093),eye,head)
 e.rotation_euler.y=sign*.13;eyes.append(e)
# Fixed-length limbs, driven by joint IK. Each part is modeled once.
upper_len=.49;fore_len=.49
arms=[]
for sign in (-1,1):
 shoulder=Vector((sign*.43,.015,seat+1.01))
 up=sphere("upper arm",(0,0,0),(.155,.16,upper_len/2+.10),coat)
 elbow=sphere("elbow fabric joint",(0,0,0),(.151,.145,.15),coat)
 fore=sphere("forearm",(0,0,0),(.134,.145,fore_len/2+.09),coat)
 cuff=sphere("cuff",(0,0,0),(.125,.132,.075),lapel)
 hand=empty("wrist joint")
 sphere("palm",(0,-.036,.065),(.123,.086,.123),handmat,hand)
 for n in range(4):
  f=sphere("finger",((n-1.5)*.045,-.068,.142),(.029,.048,.072),handmat,hand);f.rotation_euler.x=-.30
 thumb=sphere("thumb",(-sign*.098,-.094,.07),(.047,.057,.085),handmat,hand);thumb.rotation_euler.y=sign*.38
 arms.append((sign,shoulder,up,elbow,fore,cuff,hand))
def pose_arm(arm,target,hdir):
 sign,shoulder,up,joint,fore,cuff,hand=arm
 target=Vector(target);delta=target-shoulder;dist=delta.length
 if dist>upper_len+fore_len-.012:target=shoulder+delta.normalized()*(upper_len+fore_len-.012);delta=target-shoulder;dist=delta.length
 axis=delta.normalized()
 # Project a natural outward/downward elbow direction onto the bend plane.
 pole=Vector((sign*.85,.13,-.62));pole-=axis*pole.dot(axis);pole.normalize()
 d=(upper_len**2-fore_len**2+dist**2)/(2*dist)
 h=sqrt(max(0,upper_len**2-d*d));el=shoulder+axis*d+pole*h
 aimed(up,shoulder,el);joint.location=el;aimed(fore,el,target)
 aimed(cuff, target-(target-el).normalized()*.065,target+(target-el).normalized()*.015)
 hand.location=target;hand.rotation_mode='QUATERNION';hand.rotation_quaternion=Vector(hdir).normalized().to_track_quat('Z','Y')
 return target
# Notebook on the lap or at the desk surface. The cover and left page have a
# true hinge at the spine. Pencil is a separate 3-D object.
bz=seat+.23 if not desk else seat+.75
by=-.46 if not desk else -.53
book=empty("book spine",(0,by,bz))
cube("right cover",(.215,0,-.019),(.225,.274,.019),cover,book,.014)
cube("right page block",(.214,0,.006),(.213,.258,.018),paper,book,.010)
for n in range(7):
 cube("right page line",(.215,-.19+n*.055,.026),(.17,.003,.002),ink,book,.001)
hinge=empty("book cover hinge",(0,0,.035),book)
cube("opening cover",(.215,0,.011),(.225,.274,.018),cover,hinge,.012)
cube("left pages on inside",(.21,0,-.014),(.207,.258,.014),paper,hinge,.009)
for n in range(7):
 cube("left page line",(.215,-.19+n*.055,-.030),(.167,.003,.002),ink,hinge,.001)
pencil=empty("pencil")
cube("pencil shaft",(0,0,.18),(.016,.016,.171),penmat,pencil,.006)
sphere("eraser",(0,0,.358),(.016,.016,.027),eraser,pencil)
# sharpened tip as a tapered cone oriented toward the bottom
bpy.ops.mesh.primitive_cone_add(vertices=24,radius1=0,radius2=.017,depth=.037,location=(0,0,0));tip=bpy.context.object;tip.name="graphite point";tip.parent=pencil;tip.location=(0,0,-.006);tip.data.materials.append(graphite)
def set_pencil(tip,tail):
 pencil.location=tip;pencil.rotation_mode='QUATERNION';pencil.rotation_quaternion=(Vector(tail)-Vector(tip)).normalized().to_track_quat('Z','Y')
# camera and soft physically based lighting.
def area(name,loc,energy,color,size):
 bpy.ops.object.light_add(type='AREA',location=loc);o=bpy.context.object;o.name=name;o.data.energy=energy;o.data.color=color;o.data.shape='DISK';o.data.size=size;o.rotation_euler=(Vector((0,0,1.25))-o.location).to_track_quat('-Z','Y').to_euler()
area('warm soft key',(-3,-4,5),410,(1,.91,.79),4.0)
area('cool window fill',(3,-3,3),230,(.82,.91,1),4)
area('soft rim',(1,3,5),280,(1,.96,.86),3)
bpy.ops.object.camera_add(location=(.17,-6.1,3.05 if not desk else 3.30))
camera=bpy.context.object;camera.rotation_euler=(Vector((0,-.04,1.40 if not desk else 1.60))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO';camera.data.ortho_scale=3.08 if not desk else 3.46;scene.camera=camera
def smooth(x):
 x=max(0,min(1,x));return x*x*(3-2*x)
def mix(a,b,t):return Vector(a).lerp(Vector(b),smooth(t))
def sequence(t,loop=False):
 # Intro: hand reaches the CLOSED cover, follows the hinge as it opens,
 # then the writing hand reaches the loose pencil and lifts it to the page.
 restR=(-.34,by+.20,bz+.19);restL=(.45,by+.10,bz+.13)
 edge=.36
 coverAngle=0 if t<.52 and not loop else -pi*smooth((t-.52)/1.28) if not loop else -pi
 hinge.rotation_euler.y=coverAngle
 openGrip=(edge*cos(coverAngle),by-.015,bz+.075-edge*sin(coverAngle))
 leftHold=(.38,by-.065,bz+.075)
 if loop or t>=2.12:left=Vector(leftHold)
 elif t<.52:left=mix(restL,(edge,by-.015,bz+.075),t/.52)
 elif t<1.8:left=Vector(openGrip)
 else:left=mix(openGrip,leftHold,(t-1.8)/.32)
 pose_arm(arms[1],left,(0,-.75,-.65))
 # nib touches the paper while writing. Move arm/hand as solid pieces.
 penRestTip=Vector((-.49,by-.185,bz+.04));penRestTail=Vector((-.72,by+.10,bz+.06))
 loopT=t if loop else max(0,t-3.25)
 u=loopT*2*pi/(10/3)
 writeTip=Vector((-.19+.063*sin(u*2)+.028*sin(6*u),by-.055+.040*sin(3*u),bz+.065))
 writeTail=writeTip+Vector((-.14,.12,.29))
 restGrip=penRestTip.lerp(penRestTail,.46)
 writeGrip=writeTip.lerp(writeTail,.46)
 if loop or t>=3.25:
  pt,tail=writeTip,writeTail;grip=writeGrip
 elif t<2.05:
  pt,tail=penRestTip,penRestTail;grip=Vector(restR)
 elif t<2.52:
  pt,tail=penRestTip,penRestTail;grip=mix(restR,restGrip,(t-2.05)/.47)
 else:
  p=smooth((t-2.52)/.73);pt=penRestTip.lerp(writeTip,p);tail=penRestTail.lerp(writeTail,p)
  lift=sin(p*pi)*.12;pt.z+=lift;tail.z+=lift;grip=pt.lerp(tail,.46)
 set_pencil(pt,tail)
 # Hand group pivot is at wrist; fingers point toward the pen grip.
 handdir=Vector((.30,-.68,-.56)).normalized()
 wrist=Vector(grip)-handdir*.15
 pose_arm(arms[0],wrist,handdir)
 # Head moves around neck, not around image center. Blink only the eyes.
 if loop or t>=3.25:pitch=.13+.085*sin(u-.6);yaw=.07*sin(u)
 else:pitch=.02+.14*smooth(t/2.4);yaw=.07*sin(t*pi/3.25)
 head.rotation_euler=(pitch,0,yaw)
 blink=(max(0,1-abs((loopT%(10/3))-2.35)/.15) if loop else 0)
 for e in eyes:e.scale.z=.093*(1-.91*blink)
FPS=12
if preview:
 frames=[("idle",0,False),("open",1.07,False),("grab",2.55,False),("write",.40,True)]
else:
 frames=[("intro-%03d"%i,i/FPS,False) for i in range(39)]+[("loop-%03d"%i,i/FPS,True) for i in range(40)]
for name,t,loop in frames:
 sequence(t,loop)
 scene.render.filepath=os.path.join(dest,name+".png")
 bpy.ops.render.render(write_still=True)
 print("NAWA FRAME",name,flush=True)
