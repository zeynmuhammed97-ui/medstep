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

// Sweep one continuous surface along the moving skeleton. Parallel transport
// keeps the cuff and fabric folds aligned as the elbow changes direction.
function sweep(n,m,material,parent){
 const geo=new T.BufferGeometry(),pos=new T.BufferAttribute(new Float32Array((n+1)*m*3),3),uv=[],indices=[];
 for(let i=0;i<=n;i++)for(let j=0;j<m;j++){
   const a=i*m+j,b=i*m+(j+1)%m;uv.push(j/m,i/n);
   if(i<n)indices.push(a,b,a+m,b,b+m,a+m)
 }
 geo.setIndex(indices);geo.setAttribute('position',pos);geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
 const body=mesh(geo,material,[0,0,0],parent);body.frustumCulled=false;
 return (points,radius,aspect=1)=>{
  const path=new T.CatmullRomCurve3(points),axis=V(1,0,0);
  for(let i=0;i<=n;i++){
   const t=i/n,p=path.getPoint(t),d=path.getTangent(t);
   if(i===0&&Math.abs(axis.dot(d))>.92)axis.set(0,1,0);
   axis.addScaledVector(d,-axis.dot(d)).normalize();
   const side=d.clone().cross(axis);
   for(let j=0;j<m;j++){
    const a=2*pi*j/m,r=radius(t,a),u=r*Math.cos(a),v=r*Math.sin(a)*aspect;
    pos.setXYZ(i*m+j,p.x+axis.x*u+side.x*v,p.y+axis.y*u+side.y*v,p.z+axis.z*u+side.z*v)
   }
  }
  pos.needsUpdate=true;geo.computeVertexNormals()
 }
}
function finger(parent){
 const build=sweep(20,12,fog,parent);
 return (points,r)=>build(points,t=>r*(1.09-.29*t+.034*Math.cos(4*pi*t))*Math.sqrt(1-cl((t-.8)/.2)**2),.92)
}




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

ball([0,1.57,-.06],[.678,.99,.46],white);
ball([0,1.67,.292],[.335,.86,.214],scrubs);
const coat=white.clone();coat.side=T.DoubleSide;
for(const k of [-1,1]){
 const cloth=new T.PlaneGeometry(1,1,32,44),v=cloth.attributes.position;
 for(let i=0;i<v.count;i++){
  let u=v.getX(i)+.5,t=.5-v.getY(i),y=2.42-t*1.45;
  const inner=.255-.115*t,outer=.63+.06*t-.28*Math.exp(-t*16);
  let x=inner+(outer-inner)*u;
  let z=.518-.27*u**2-.09*Math.exp(-t*13)+.012*Math.sin(15*u+4*t)*Math.sin(pi*t);
  v.setXYZ(i,x*k,y,z);
 }
 cloth.computeVertexNormals();mesh(cloth,coat,[0,0,0]);
 curve([[.25*k,2.36,.512],[.218*k,1.84,.525],[.186*k,1.25,.523]],.004,thread);
}


ball([0,2.39,.11],[.227,.303,.34],fog);
for(let k of [-1,1]){

 const vs=[[.21,2.4,.45],[.39,2.27,.465],[.336,2.12,.52],[.405,2.09,.505],[.194,1.49,.54],[.22,1.94,.573]];
 const g=new T.BufferGeometry();
 g.setAttribute('position',new T.Float32BufferAttribute(vs.flatMap(([x,y,z])=>[x*k,y,z]),3));
 g.setIndex([0,1,2,0,2,5,2,3,5,5,3,4]);g.computeVertexNormals();mesh(g,coat,[0,0,0]);
 curve([[k*.21,2.4,.456],[k*.39,2.27,.471],[k*.336,2.12,.526],[k*.405,2.09,.511],[k*.194,1.49,.546]],.004,thread);
 curve([[k*.24,2.42,.462],[k*.344,2.29,.558],[k*.407,2.11,.572],[k*.425,1.91,.581]],.022,ink);





}
curve([[-.205,2.33,.498],[0,1.94,.521],[.205,2.33,.498]],.013,piping);

const steel=mat(0xc7d2d6,{metalness:.32,roughness:.22});
curve([[-.543,1.71,.59],[-.532,1.86,.59],[-.425,1.926,.59],[-.311,1.86,.59],[-.307,1.71,.59]],.018,ink);
for(const k of [-1,1]){
 const x=-.425+k*.118;
 curve([[x,1.73,.59],[x-k*.009,1.575,.59],[-.425+k*.057,1.505,.59],[-.425+k*.036,1.513,.59]],.013,steel);
 rod([x,1.73,.59],[x,1.682,.59],.021,steel);
 ball([-.425+k*.035,1.512,.59],[.029,.021,.024],ink)
}
const badge=group([.426,1.793,.575]);
rod([0,.137,0],[0,.076,0],.024,steel,badge);
ball([0,0,0],[.101,.101,.045],ink,badge);
for(const [r,z,c] of [[.091,.028,steel],[.067,.049,ink],[.047,.055,steel]])
 mesh(new T.TorusGeometry(r,.009,12,40),c,[0,0,z],badge);
ball([0,0,.051],[.052,.052,.012],silver,badge);
const pocket=group([.421,1.746,.49]);pocket.rotation.y=.42;
box([0,0,0],[.246,.231,.018],white,pocket);
curve([[-.11,.11,.012],[-.105,-.086,.012],[0,-.107,.012],[.105,-.086,.012],[.11,.11,.012]],.004,thread,pocket);
for(const k of [-1,1]){
 const x=k*.078;rod([x,.09,0],[x,.2,0],.014,k<0?green:silver,pocket);
 rod([x,.083,.02],[x,.163,.02],.006,steel,pocket)
}
for(const y of [1.36,1.57])ball([-.237,y,.535],[.022,.022,.01],thread);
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

 const shoulder=V(.535*k,2.123,0),hand=group([0,0,0]),fabric=sweep(62,32,white),wrist=sweep(26,24,fog);


 return {hand,set(w){
 const d=w.clone().sub(shoulder),l=d.length(),u=d.normalize(),pole=V(.86*k,-.78,-.25),h=k<0?.79:.715,b=k<0?.81:.785;
 const along=(h*h-b*b+l*l)/(2*l),e=shoulder.clone().addScaledVector(u,along).addScaledVector(pole.addScaledVector(u,-pole.dot(u)).normalize(),Math.sqrt(Math.max(0,h*h-along*along)));
 const axis=w.clone().sub(e).normalize(),at=t=>w.clone().addScaledVector(axis,-t);

 const sleevePath=[V(.31*k,2.205,0),shoulder,shoulder.clone().lerp(e,.52),e.clone().lerp(shoulder,.18),e.clone().lerp(shoulder,.05).lerp(w,.047),e.clone().lerp(w,.2),e.clone().lerp(w,.48),at(.195),at(.106),at(.079)];
 fabric(sleevePath,(t,a)=>{
  const fold=(x,width)=>Math.exp(-1*((t-x+.012*Math.cos(a*2+13*t))/width)**2);
  const r=.196+.038*Math.sin(pi*t)-.044*t+.012*Math.cos(a*3+t*7)*Math.sin(pi*t);
  return r+.014*fold(.36,.035)-.013*fold(.415,.023)+.016*fold(.476,.04)+.011*fold(.596,.028)-.009*fold(.751,.025)+.014*fold(.802,.033)-.009*fold(.867,.013)+.007*fold(.958,.015)-.083*ease((t-.964)/.036)
 });
 const end=k<0?V(.084,-.012,.064):V(0,-.018,.116);
 wrist([at(.195),at(.108),at(.051),w,w.clone().addScaledVector(end,.63),w.clone().add(end)],t=>
   (.107+.031*ease((t-.23)/.47))*Math.sqrt(1-cl((t-.735)/.265)**2),k<0?.78:.65);
 hand.position.copy(w)

 }}
});
const grip=arms[0].hand,pencil=group([.233,-.15,.11],grip);
rod([0,0,0],[0,.059,0],.012,ink,pencil);mesh(new T.CylinderGeometry(.032,.012,.08),cream,[0,.076,0],pencil);rod([0,.116,0],[0,.84,0],.032,mat(0xf4ac2e),pencil);rod([0,.84,0],[0,.89,0],.034,silver,pencil);rod([0,.89,0],[0,.95,0],.033,wine,pencil);

finger(grip)([V(-.043,.052,.035),V(.035,.105,.092),V(.104,.101,.132),V(.162,.042,.143),V(.183,.005,.119)],.041);
finger(grip)([V(.007,.008,-.058),V(.082,.047,-.035),V(.148,.008,.022),V(.183,-.022,.068)],.05);
for(let i=0;i<3;i++){
 const x=.167-.025*i,y=-.022-.035*i;
 finger(grip)([V(-.042,y+.03,.05),V(.027,y+.016,.105),V(x*.67,y,.141),V(x,y-.016,.112),V(x-.01,y-.023,.078)],.034-.002*i)
}
const digits=Array.from({length:5},()=>finger());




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
 const release=ease((progress-.32)/.26),rest=V(.85,1.35,1.08),target=edge.lerp(rest,release);
 const resting=ease(local/.82)*(1-ease((local-8.7)/.85));
 target.x-=.237*resting;
 const palm=target.clone().add(V(.094,.128+.085*Math.sin(release*pi),-.13));
 arms[1].set(palm);
 digits.forEach((shape,i)=>{
 let a=palm.clone().add(i===4?V(-.115,0,-.027):V(-.095+i*.062,.009,.056)),b=target.clone().add(i===4?V(-.048,.055,-.052):V(i*.062+.014*i,.012,[.10,.125,.09,.038][i]*resting+(.086-i*.018)*(1-resting)));
 if(i===0)b.copy(target).addScaledVector(normal,.041*(1-release)*(1-resting)).add(V(-.015,.016*(release+resting),.02+.058*release+.074*resting));

 const c=a.clone().lerp(b,.47).add(V(0,.028,.022));
 const start=palm.clone().lerp(a,.38);
 shape([start,a,c,c.clone().lerp(b,.63).add(V(0,.004,.009)),b],i===4?.043:i===3?.029:.033);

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
