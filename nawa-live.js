(()=>{
const T=window.THREE,V=(...a)=>new T.Vector3(...a),pi=Math.PI,cl=x=>Math.max(0,Math.min(1,x)),ease=x=>cl(x)**2*(3-2*cl(x));
window.createNawaLive=function(host){
const r=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'}),s=new T.Scene(),cam=new T.PerspectiveCamera(34,1,.1,60);
r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;
const mat=(color,opts={})=>new T.MeshStandardMaterial({color,roughness:.7,...opts}),fog=mat(0xbfc3c6),white=mat(0xe8eef4),green=mat(0x166961),ink=mat(0x172535),brass=mat(0xc79146,{metalness:.36,roughness:.3}),silver=mat(0x95abb3,{metalness:.42}),cream=mat(0xfff0d2),wine=mat(0x763727),oak=mat(0x713920),glow=new T.MeshBasicMaterial({color:0xfffdf5});
function add(o,p,a=s){a.add(o);o.position.set(...p);return o}
function group(p,a){return add(new T.Group(),p,a)}
function mesh(g,c,p,a){let o=add(new T.Mesh(g,c),p,a);o.castShadow=o.receiveShadow=true;return o}
const sphere=new T.SphereGeometry(1,32,22),cube=new T.BoxGeometry(),cyl=new T.CylinderGeometry(1,1,1,24),up=V(0,1,0);
function ball(p,d,c,a){let o=mesh(sphere,c,p,a);o.scale.set(...d);return o}
function box(p,d,c,a){let o=mesh(cube,c,p,a);o.scale.set(...d);return o}
function move(o,p,q,r){const v=q.clone().sub(p);o.position.copy(p).lerp(q,.5);o.scale.set(r,v.length(),r);o.quaternion.setFromUnitVectors(up,v.normalize());return o}
function rod(p,q,d,c,a){return move(mesh(cyl,c,[0,0,0],a),V(...p),V(...q),d)}
function curve(pts,d,c,a){return mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p=>V(...p))),32,d,10),c,[0,0,0],a)}
function map(w,h,draw){let e=document.createElement("canvas");e.width=w;e.height=h;let ctx=e.getContext("2d",{willReadFrequently:true});draw(ctx);let tex=new T.CanvasTexture(e);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=2;return tex}

let seed=501;
const random=()=>((seed=seed*16807%2147483647)/2147483647);
const weave=map(128,128,c=>{
 for(let i=0;i<128;i++)for(let j=0;j<128;j++){
 let v=Math.floor(233+random()*15+7*((i+j)%2));c.fillStyle='rgb('+v+','+v+','+v+')';c.fillRect(i,j,1,1)
 }
});
weave.wrapS=weave.wrapT=T.RepeatWrapping;weave.repeat.set(3,3);
const scrubs=mat(0x192f40),piping=mat(0x45caa3),thread=mat(0xb1bbc4);
weave.anisotropy=1;white.map=scrubs.map=weave;
const sleeve=new T.LatheGeometry(Array.from({length:25},(_,i)=>{
 let t=i/24;
 return new T.Vector2(1.07-.13*t+.045*Math.sin(t*32)*Math.exp(-5*t)+.047*Math.sin(t*44)*t**3,t-.5)
}),32);
const grain=map(1024,512,c=>{c.fillStyle="#713f27";c.fillRect(0,0,1024,512);for(let i=0;i<1700;i++){let y=random()*512;c.strokeStyle=i%2?'#31190714':'#ffce9214';c.lineWidth=random()*2;c.beginPath();c.moveTo(0,y);c.bezierCurveTo(320,y+12,760,y-11,1024,y+1);c.stroke()}});
grain.wrapS=T.RepeatWrapping;grain.repeat.set(5,1);
box([0,1.16,2.6],[26,.17,4.57],mat(0xffffff,{map:grain,roughness:.49}));

// Rounded leather desk pad with an inset stitched border.
const leather=map(1024,768,c=>{
 c.fillStyle='#1d3435';c.beginPath();c.roundRect(3,3,1018,762,56);c.fill();
 c.lineWidth=2;c.strokeStyle='#aa9268';c.setLineDash([8,6]);c.beginPath();c.roundRect(18,18,988,732,45);c.stroke();
 for(let i=0;i<12000;i++){c.fillStyle=i%2?'#fff1':'#0002';c.fillRect(random()*1024,random()*768,1,1)}
});
const deskPad=mesh(new T.PlaneGeometry(2.43,1.62),mat(0xffffff,{map:leather,alphaTest:.45}),[0,1.247,1.26]);deskPad.rotation.x=-pi/2;deskPad.castShadow=false;
const shadeTex=map(128,128,c=>{let g=c.createRadialGradient(64,64,3,64,64,64);g.addColorStop(0,'#120d09cc');g.addColorStop(.65,'#120d0988');g.addColorStop(1,'#120d0900');c.fillStyle=g;c.fillRect(0,0,128,128)});
function shadow(x,z,w,d){let o=mesh(new T.PlaneGeometry(w,d),new T.MeshBasicMaterial({map:shadeTex,transparent:true,depthWrite:false}),[x,1.249,z]);o.rotation.x=-pi/2;o.castShadow=false;return o}
shadow(1.66,1.24,1.55,1.13);shadow(0,1.25,2.46,1.58);
const potShadow=shadow(-1.56,1.14,.58,.36);
ball([0,1.65,-.47],[.79,.8,.18],oak);ball([0,1.76,-.34],[.74,.68,.17],mat(0x45534b));
ball([0,1.54,0],[.69,1.05,.46],white);ball([0,1.67,.292],[.32,.84,.204],scrubs);

ball([0,2.39,.11],[.227,.303,.34],fog);
for(let k of [-1,1]){
 const g=new T.BufferGeometry(),vs=[[.2,2.41,.36],[.48,2.2,.42],[.36,2.1,.51],[.465,2.02,.49],[.124,1.32,.536]];
 g.setAttribute('position',new T.Float32BufferAttribute(vs.flatMap(([x,y,z])=>[x*k,y,z]),3));g.setIndex([0,1,2,0,2,4,2,3,4]);g.computeVertexNormals();mesh(g,mat(0xf9faf7,{side:T.DoubleSide}),[0,0,0]);
 
 curve([[k*.2,2.41,.37],[k*.36,2.1,.517],[k*.465,2.02,.50],[k*.126,1.33,.54]],.005,thread);
 curve([[k*.27,2.4,.13],[k*.37,2.31,.445],[k*.46,2.09,.55],[k*.46,1.87,.56]],.026,ink)
}
curve([[-.205,2.33,.498],[0,1.94,.521],[.205,2.33,.498]],.013,piping);
curve([[-.56,1.65,.57],[-.58,1.81,.57],[-.46,1.89,.57],[-.34,1.81,.57],[-.36,1.65,.57]],.022,ink);
for(let k of [-1,1]){curve([[-.46+k*.1,1.65,.57],[-.46+k*.075,1.56,.57],[-.46+k*.04,1.57,.57]],.012,silver);ball([-.46+k*.04,1.57,.57],[.023,.023,.023],ink)}
ball([.46,1.85,.56],[.103,.103,.042],silver);ball([.46,1.85,.598],[.077,.077,.015],ink);
box([.46,1.6,.45],[.25,.22,.053],white);box([.46,1.7,.48],[.25,.019,.014],green);
for(let i=0;i<2;i++)rod([.51+i*.045,1.71,.46],[.51+i*.045,1.795,.46],.014,i?brass:green);

for(const y of [1.44,1.64])ball([-.143,y,.547],[.024,.024,.012],thread);
mesh(new T.TorusGeometry(.085,.012,10,32),silver,[.46,1.85,.61]);
ball([.46,1.85,.62],[.058,.058,.014],thread);
for(let k of [-1,1])rod([-.46+k*.103,1.63,.57],[-.46+k*.103,1.69,.57],.024,silver);
add(new T.DirectionalLight(0x7efad3,1.25),[-4,1,-3]);

const neck=group([0,2.38,0]),head=group([0,.77,0],neck);

const skull=new T.SphereGeometry(1,80,64),coords=skull.attributes.position;
for(let i=0;i<coords.count;i++){
 const y=coords.getY(i), taper=1+.078*y-.066*Math.min(y,0)**2;
 coords.setXYZ(i,coords.getX(i)*.758*taper,y*.86,coords.getZ(i)*.752*taper);
}
skull.computeVertexNormals();
mesh(skull,fog,[0,0,0],head);
const aura=map(128,128,c=>{const g=c.createRadialGradient(64,64,22,64,64,64);g.addColorStop(0,'#ffffffe0');g.addColorStop(.43,'#ffffff36');g.addColorStop(1,'#ffffff00');c.fillStyle=g;c.fillRect(0,0,128,128)});

const eyes=[-1,1].map(k=>{let o=ball([k*.295,.094,.691],[.106,.135,.046],glow,head);
 o.rotation.y=k*.40;o.rotation.x=-.06;
 let light=new T.Sprite(new T.SpriteMaterial({map:aura,transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity:.19}));
 add(light,[0,0,2.1],o);light.scale.set(4.2,4.3,1);
o.castShadow=false;return o});
for(let i=0;i<3;i++){
 let book=group([1.73,1.33+i*.159,1.24]);book.rotation.y=[-.08,.08,-.035][i];let c=[ink,wine,green][i];
 box([0,0,0],[.94,.129,.69],cream,book);
 for(let k of [-1,1])box([0,k*.07,0],[.97,.015,.72],c,book);
 box([0,0,.352],[.968,.148,.026],c,book);
 if(i===2){
  const gilt=map(768,512,c=>{
   c.strokeStyle=c.fillStyle='#edcd90';c.lineWidth=4;c.strokeRect(30,28,708,456);c.lineWidth=2;c.strokeRect(42,40,684,432);
   c.textAlign='center';c.font='bold 65px serif';c.fillText('MEDICINE',384,198);c.font='26px serif';c.fillText('CLINICAL  •  HANDBOOK',384,253);
   c.beginPath();c.arc(384,358,58,0,pi*2);c.stroke();c.fillRect(372,322,24,72);c.fillRect(348,346,72,24)
  });
  let title=mesh(new T.PlaneGeometry(.95,.7),new T.MeshBasicMaterial({map:gilt,transparent:true}),[0,.079,0],book);
  title.rotation.x=-pi/2;title.castShadow=false;
 }
 let label=map(512,80,x=>{x.fillStyle='#ffdfa2';x.font='bold 43px serif';x.textAlign='center';x.fillText(['ANATOMY','PHYSIOLOGY','MEDICINE'][i],256,56);for(let j of [16,25,484,493])x.fillRect(j,3,3,74)});
 mesh(new T.PlaneGeometry(.95,.145),new T.MeshBasicMaterial({map:label,transparent:true}),[0,0,.367],book).castShadow=false
}
add(new T.PointLight(0xffbf78,.76,4),[-1.28,2.32,1.19]);
add(new T.HemisphereLight(0xedf5ff,0x988881,1.25),[0,0,0]);
let sun=add(new T.DirectionalLight(0xfff0e3,1.85),[-3,6,3]);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-3,right:3,bottom:-3,top:3});sun.shadow.normalBias=.009;sun.shadow.bias=-.0003;
add(new T.DirectionalLight(0xa2cfff,3.1),[2,4,-3]);
const pad=map(512,512,c=>{c.fillStyle="#fff1d6";c.fillRect(0,0,512,512);c.fillStyle="#afbac3";for(let i=1;i<12;i++)c.fillRect(22,i*42,470,2)});
const ruled=mat(0xffffff,{map:pad,side:T.DoubleSide});
box([.43,1.26,1.24],[.87,.03,1.02],green);box([.43,1.306,1.24],[.85,.062,.98],ruled);
const cover=group([0,1.35,1.24]);box([.43,.032,0],[.85,.061,.98],ruled,cover);box([.43,.079,0],[.88,.032,1.02],green,cover);box([.65,.096,0],[.016,.004,.97],brass,cover);
for(let j=0;j<12;j++)mesh(new T.TorusGeometry(.049,.007,8,20),brass,[0,1.341,.798+j*.08]);
const sheet=new T.PlaneGeometry(.85,.97,32,1),leaf=mesh(sheet,ruled,[0,1.355,1.24]);
function turn(p){
 let x=0,y=0,a=p*pi,attr=sheet.attributes.position;
 for(let j=0;j<=32;j++){
  let angle=a+Math.sin(a)*.65*(j/32-.39);
  if(j){x+=.85/32*Math.cos(angle);y+=.85/32*Math.sin(angle)}
  attr.setXYZ(j,x,y,-.485);attr.setXYZ(j+33,x,y,.485)
 }
 attr.needsUpdate=true;sheet.computeVertexNormals();leaf.frustumCulled=false;
 return V(x,1.355+y,1.08)
}
const arms=[-1,1].map(k=>{
 let shoulder=V(.58*k,2.1,0),hand=group([0,0,0]),upper=mesh(sleeve,white,[0,0,0]),lower=mesh(sleeve,white,[0,0,0]),joint=ball([0,0,0],[.198,.198,.198],white),cuff=mesh(cyl,white,[0,0,0]),seam=mesh(cyl,silver,[0,0,0]);
 ball(shoulder.toArray(),[.207,.203,.204],white);ball([0,0,0],[.172,.133,.16],fog,hand);
 return {hand,set(w){
 const d=w.clone().sub(shoulder),l=d.length(),u=d.normalize(),pole=V(.86*k,-.78,-.25),h=k<0?.79:.715,b=k<0?.81:.785;
 const along=(h*h-b*b+l*l)/(2*l),e=shoulder.clone().addScaledVector(u,along).addScaledVector(pole.addScaledVector(u,-pole.dot(u)).normalize(),Math.sqrt(Math.max(0,h*h-along*along)));
 const axis=w.clone().sub(e).normalize(),at=t=>w.clone().addScaledVector(axis,-t);
 move(upper,shoulder,e,.193);move(lower,e,at(.097),.172);joint.position.copy(e);move(cuff,at(.194),at(.093),.18);move(seam,at(.115),at(.105),.181);hand.position.copy(w)
 }}
});
const grip=arms[0].hand,pencil=group([.233,-.15,.11],grip);
rod([0,0,0],[0,.059,0],.012,ink,pencil);mesh(new T.CylinderGeometry(.032,.012,.08),cream,[0,.076,0],pencil);rod([0,.116,0],[0,.84,0],.032,mat(0xf4ac2e),pencil);rod([0,.84,0],[0,.89,0],.034,silver,pencil);rod([0,.89,0],[0,.95,0],.033,wine,pencil);
curve([[0,.068,.073],[.075,.128,.129],[.15,.09,.154],[.178,.029,.13]],.045,fog,grip);
curve([[.014,.07,-.048],[.131,.064,.011],[.186,.017,.049]],.051,fog,grip);
for(let i=0;i<3;i++)curve([[0,.008-.035*i,.094],[.078-.018*i,-.014-.032*i,.14],[.132-.025*i,-.043-.028*i,.113]],.036,fog,grip);
const digits=Array.from({length:5},()=>({start:mesh(cyl,fog,[0,0,0]),end:mesh(cyl,fog,[0,0,0]),joint:ball([0,0,0],[.041,.041,.041],fog),tip:ball([0,0,0],[.041,.041,.041],fog)}));
function stroke(i){return .012*Math.sin(i*42)+.006*Math.sin(i*81)+.004*Math.sin(i*24)}
const lines=[0,1,2].map(j=>{let g=new T.BufferGeometry().setFromPoints(Array.from({length:100},(_,i)=>V(-.64+i*.0045,1.358,1.433-.085*j-stroke(i/99))));let o=new T.Line(g,new T.LineBasicMaterial({color:0x483526}));s.add(o);return g});
let px=0,py=0,w=0,h=0,prev=-1,held=false;
function pointer(e){if(!held){px=cl(e.clientX/innerWidth)*2-1;py=cl(e.clientY/innerHeight)*2-1}}
window.addEventListener('pointermove',pointer,{passive:true});
function draw(sec,active,motion,paused,remaining){
 let W=host.clientWidth,H=host.clientHeight;if(!W||!H)return;
 const still=!motion||!active,frame=still?(active?-2:-3):Math.floor(sec*30);
 held=paused||still;
 if(frame===prev&&W===w&&H===h)return;prev=frame;
 if(W!==w||H!==h){
  w=W;h=H;r.setPixelRatio(Math.min(devicePixelRatio,2,Math.sqrt(2100000/(w*h))));r.setSize(w,h,false);
  const portrait=w/h<=.8,unit=portrait?Math.min(w/4.55,h/8.35):Math.min(w/8.3,h/4.33);
  const view=unit*4.88;
  cam.position.set(0,4.91,7.53);cam.lookAt(0,2.32,.6);
  cam.setViewOffset(view,view,view/2-w*(portrait?.46:.29),view/2-(portrait?h-unit*1.99:h*.55),w,h);
  cam.updateMatrixWorld();
  potShadow.position.x=portrait?-1.49:-1.67;
  const pot=potShadow.position.clone().project(cam),root=host.closest('#focusView')||host;
  root.style.setProperty('--pot-x',((pot.x+1)*w/2)+'px');
  root.style.setProperty('--pot-y',((1+pot.y)*h/2-3)+'px');
  root.style.setProperty('--pot-size',(unit*.72)+'px');
 }
 const t=!active?0:!motion?3:remaining<2?remaining:sec,open=ease((t-.17)/1.55),start=ease((t-1.56)/.44),cycle=Math.floor(Math.max(0,t-2)/12),local=Math.max(0,t-2)%12;
 const flip=ease((local-9.55)/1.98),away=1-start+ease((local-9.10)/.45)-ease((local-11.53)/.47),z=Math.min(2.84,local/3.2),row=Math.floor(z),part=z-row,q=cl(part/.84),lift=cl((part-.84)/.16);
 const x=(-.64+.4455*(q-ease(lift)))*(1-away)-.947*away,y=1.358+.168*away+.09*Math.sin(pi*lift)**2,depth=1.433-(.085*(row+ease(lift))+stroke(q)*(1-ease(lift)))*(1-away);
 const tip=V(x,y,depth);
 arms[0].set(tip.clone().sub(pencil.position));pencil.rotation.z=.49+.035*Math.sin(q*42);pencil.rotation.x=-.15;
 lines.forEach((g,j)=>g.setDrawRange(0,flip>.64||t<2?0:j<row?100:j===row?1+Math.floor(q*99):0));
 cover.rotation.z=pi*open;leaf.visible=open===1&&flip>0&&flip<1;
 const progress=t<2?open:flip,angle=progress*pi,normal=V(-Math.sin(angle),Math.cos(angle),0),edge=t<2?V(.85*Math.cos(angle),1.35+.85*Math.sin(angle),1.08).addScaledVector(normal,.095):turn(flip);
 const release=ease((progress-.32)/.26),rest=V(.85,1.35,1.08),target=edge.lerp(rest,release),palm=target.clone().add(V(.094,.14+.085*Math.sin(release*pi),-.13));
 arms[1].set(palm);
 digits.forEach(({start,end,joint,tip},i)=>{
 let a=palm.clone().add(i===4?V(-.115,0,-.027):V(-.095+i*.062,-.012,.077)),b=target.clone().add(i===4?V(-.048,.055,-.052):V(i*.062,.042,.025-i*.015));
 if(i===0)b.copy(target).addScaledVector(normal,.041*(1-release)).add(V(-.015,.041*release,.02));
 let c=a.clone().lerp(b,.55).add(V(0,.025,.028));move(start,a,c,.041);move(end,c,b,.04);joint.position.copy(c);tip.position.copy(b)
 });
 const nod=ease(t/1.27),glance=still?0:Math.sin(pi*cl((local-8.7)/1.3))**2;
 neck.rotation.x=.045+.185*nod+.02*Math.sin(t*1.9)-.12*glance+.035*py;
 neck.rotation.y=.20*x*nod+.09*Math.sin(progress*pi)+.07*px+.032*Math.sin(cycle*2.3)*nod;
 const blink=still?1:1-.95*Math.exp(-Math.pow(((t+1.2)%4.7-2.35)/.074,2));
 eyes.forEach(o=>o.scale.y=.135*blink);r.render(s,cam)
}
host.appendChild(r.domElement);
return {draw,dispose(){window.removeEventListener('pointermove',pointer);s.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()});r.dispose();r.domElement.remove();if(!r.getContext().isContextLost())r.forceContextLoss()}}
};
})();
