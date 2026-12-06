/* MedStep 3D guide avatar — Three.js procedural character with idle and interaction animations. */
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
(() => {
  const button=document.getElementById('medstepGuideToggle');
  const canvas=button?.querySelector('.medstep-guide-3d-canvas');
  if(!canvas)return;
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(29,1,.1,40); camera.position.set(0,1.62,7.2); camera.lookAt(0,1.52,0);
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.6)); renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.12;
  scene.add(new THREE.HemisphereLight(0xffffff,0x8b91bd,2.0));
  const key=new THREE.DirectionalLight(0xffffff,2.7);key.position.set(-3,5,6);scene.add(key);
  const rim=new THREE.DirectionalLight(0x8c83ff,1.6);rim.position.set(4,2,-4);scene.add(rim);
  const mat=(color,roughness=.55,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
  const skin=mat(0xe9bea8,.58), skinShadow=mat(0xb97967), coat=mat(0xf8faff,.34), coatShade=mat(0xd9e2f0), purple=mat(0x5942ad,.38), purpleLight=mat(0x8a73dc), dark=mat(0x26334b,.3), eyeWhite=mat(0xffffff,.2), iris=mat(0x59463c,.25), teal=mat(0x35b9b0,.3), sole=mat(0x30384c,.55), brow=mat(0x59443b,.7);
  const root=new THREE.Group();scene.add(root);
  const sphere=(parent,material,pos,scale,segments=32)=>{const m=new THREE.Mesh(new THREE.SphereGeometry(1,segments,Math.max(16,segments/2)),material);m.position.set(...pos);m.scale.set(...scale);parent.add(m);return m;};
  const cylinder=(parent,material,top,bottom,height,pos)=>{const m=new THREE.Mesh(new THREE.CylinderGeometry(top,bottom,height,32),material);m.position.set(...pos);parent.add(m);return m;};
  // Tailored trousers and shoes, with a more natural human silhouette.
  for(const x of [-.25,.25]){cylinder(root,dark,.135,.16,.83,[x,.52,0]);sphere(root,sole,[x,.13,.14],[.19,.095,.31]);}
  // Tapered chest/waist form beneath the open lab coat.
  const torsoPts=[new THREE.Vector2(.31,0),new THREE.Vector2(.38,.16),new THREE.Vector2(.39,.38),new THREE.Vector2(.49,.67),new THREE.Vector2(.62,.91),new THREE.Vector2(.57,1.08),new THREE.Vector2(.34,1.13)];
  const torsoGeo=new THREE.LatheGeometry(torsoPts,48);torsoGeo.rotateX(Math.PI/2);
  const torso=new THREE.Mesh(torsoGeo,coat);torso.position.set(0,.98,0);root.add(torso);
  sphere(root,purple,[0,1.52,.315],[.245,.57,.075]);
  // Structured shoulders and open coat fronts.
  for(const side of [-1,1]){
    sphere(root,coat,[side*.52,1.88,0],[.22,.22,.27]);
    const panel=sphere(root,coat,[side*.32,1.48,.245],[.22,.66,.12]);panel.rotation.z=side*-.08;
  }
  // Clean lapels with subtle dimensional edges.
  const lapelL=new THREE.Mesh(new THREE.ConeGeometry(.19,.78,3),coatShade);lapelL.position.set(-.19,1.69,.37);lapelL.rotation.z=-.18;root.add(lapelL);
  const lapelR=new THREE.Mesh(new THREE.ConeGeometry(.19,.78,3),coat);lapelR.position.set(.19,1.69,.37);lapelR.rotation.z=.18;root.add(lapelR);
  cylinder(root,skin,.14,.16,.28,[0,2.1,0]);
  const head=new THREE.Group();head.position.set(0,2.57,0);root.add(head);
  // Smooth bald head, softly tapered jaw and cheek structure.
  sphere(head,skin,[0,0,0],[.405,.52,.375],48);
  for(const x of [-.405,.405]){sphere(head,skin,[x,-.035,0],[.075,.135,.085]);sphere(head,skinShadow,[x,-.04,.055],[.025,.07,.025]);}
  sphere(head,skin,[0,-.24,.18],[.29,.22,.22]);
  const eyes=[];
  for(const x of [-.15,.15]){
    sphere(head,eyeWhite,[x,.055,.335],[.083,.091,.045]);
    sphere(head,iris,[x,.052,.371],[.039,.052,.02]);
    sphere(head,eyeWhite,[x-.012,.071,.388],[.013,.016,.008]);
    const browLine=new THREE.Mesh(new THREE.TorusGeometry(.075,.012,6,20,Math.PI),brow);browLine.position.set(x,.17,.34);browLine.rotation.z=Math.PI;head.add(browLine);
    const lid=sphere(head,skin,[x,.065,.37],[.088,.002,.035]);eyes.push(lid);
  }
  // Defined nose bridge and a subtle friendly smile.
  sphere(head,skinShadow,[0,-.045,.365],[.032,.082,.035]);
  sphere(head,skin,[0,-.105,.375],[.052,.032,.035]);
  const smile=new THREE.Mesh(new THREE.TorusGeometry(.072,.009,8,24,Math.PI),skinShadow);smile.position.set(0,-.205,.345);smile.rotation.z=Math.PI;head.add(smile);
  const arms=[];
  for(const side of [-1,1]){
    const pivot=new THREE.Group();pivot.position.set(side*.64,1.84,0);root.add(pivot);
    const sleeve=cylinder(pivot,coat,.145,.115,.62,[side*.07,-.31,0]);sleeve.rotation.z=side*-.13;
    sphere(pivot,coat,[side*.14,-.61,0],[.125,.13,.13]);
    const fore=cylinder(pivot,coat,.105,.12,.48,[side*.19,-.83,.06]);fore.rotation.z=side*-.22;
    sphere(pivot,skin,[side*.2,-1.1,.09],[.105,.12,.105]);
    arms.push({pivot,side});
  }
  const tube=new THREE.Mesh(new THREE.TorusGeometry(.11,.018,8,28,Math.PI),teal);tube.position.set(.31,1.65,.36);tube.rotation.z=Math.PI/2;root.add(tube);sphere(root,teal,[.31,1.48,.37],[.045,.045,.025]);
  const badge=new THREE.Mesh(new THREE.CircleGeometry(.075,32),purpleLight);badge.position.set(-.39,1.57,.34);root.add(badge);
  const shadow=new THREE.Mesh(new THREE.CircleGeometry(.8,48),new THREE.MeshBasicMaterial({color:0x555c88,transparent:true,opacity:.12,depthWrite:false}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.02;root.add(shadow);
  let raf=0,last=0,blinkAt=2.2,gestureUntil=0,targetLook=0;
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function resize(){const r=canvas.getBoundingClientRect();renderer.setSize(Math.max(1,r.width),Math.max(1,r.height),false);camera.aspect=Math.max(1,r.width)/Math.max(1,r.height);camera.updateProjectionMatrix();}
  new ResizeObserver(resize).observe(canvas);resize();
  function animate(ms){raf=requestAnimationFrame(animate);if(reduced&&ms-last<180)return;if(ms-last<30)return;const t=ms/1000,dt=Math.min(.06,(ms-last)/1000||.03);last=ms;root.position.y=.045+Math.sin(t*1.7)*.045;root.rotation.y=Math.sin(t*.55)*.055;head.rotation.y+=(targetLook-head.rotation.y)*Math.min(1,dt*3);head.rotation.z=Math.sin(t*.8)*.018;const blink=t>blinkAt&&t<blinkAt+.13;eyes.forEach(lid=>{lid.scale.y=blink?.12:1;});if(t>blinkAt+.13)blinkAt=t+2.3+Math.random()*3.2;arms.forEach(({pivot,side})=>{const idle=Math.sin(t*1.1+side)*.035;pivot.rotation.z=side*(.05+idle);if(t<gestureUntil&&side===-1)pivot.rotation.z=-.58+Math.sin(t*10)*.13;});renderer.render(scene,camera);}
  if(!reduced)raf=requestAnimationFrame(animate);else renderer.render(scene,camera);
  button.addEventListener('pointerenter',()=>{targetLook=.22;gestureUntil=performance.now()/1000+1.3;});button.addEventListener('pointerleave',()=>{targetLook=0;});button.addEventListener('click',()=>{gestureUntil=performance.now()/1000+1.2;});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelAnimationFrame(raf);else if(!reduced){last=0;raf=requestAnimationFrame(animate);}});
  window.addEventListener('pagehide',()=>{cancelAnimationFrame(raf);renderer.dispose();},{once:true});
  window.MedStepGuideAvatar3D={gesture:()=>{gestureUntil=performance.now()/1000+1.5;},lookAt:(x=0)=>{targetLook=Math.max(-.25,Math.min(.25,x));}};
})();
