/* MedStep 3D guide avatar — Three.js procedural character with idle and interaction animations. */
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
(() => {
  const button=document.getElementById('medstepGuideToggle');
  const canvas=button?.querySelector('.medstep-guide-3d-canvas');
  if(!canvas)return;
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(29,1,.1,40); camera.position.set(0,1.65,8.8); camera.lookAt(0,1.42,0);
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.6)); renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.12;
  scene.add(new THREE.HemisphereLight(0xffffff,0x8b91bd,2.0));
  const key=new THREE.DirectionalLight(0xffffff,2.7);key.position.set(-3,5,6);scene.add(key);
  const rim=new THREE.DirectionalLight(0x8c83ff,1.6);rim.position.set(4,2,-4);scene.add(rim);
  const mat=(color,roughness=.55,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
  const skin=mat(0xe7b99e,.66), skinShadow=mat(0xc98e76), coat=mat(0xf4f7ff,.38), coatShade=mat(0xdce5f3), purple=mat(0x6248bd,.42), purpleLight=mat(0x8a73dc), dark=mat(0x26334b,.28), eyeWhite=mat(0xffffff,.22), iris=mat(0x644a3d,.28), teal=mat(0x35b9b0,.3), sole=mat(0x59637b,.7);
  const root=new THREE.Group();scene.add(root);
  const sphere=(parent,material,pos,scale,segments=32)=>{const m=new THREE.Mesh(new THREE.SphereGeometry(1,segments,Math.max(16,segments/2)),material);m.position.set(...pos);m.scale.set(...scale);parent.add(m);return m;};
  const cylinder=(parent,material,top,bottom,height,pos)=>{const m=new THREE.Mesh(new THREE.CylinderGeometry(top,bottom,height,32),material);m.position.set(...pos);parent.add(m);return m;};
  for(const x of [-.29,.29]){cylinder(root,dark,.14,.17,.78,[x,.52,0]);sphere(root,sole,[x,.13,.12],[.2,.1,.34]);}
  sphere(root,coat,[0,1.43,0],[.66,.77,.34]);sphere(root,purple,[0,1.48,.30],[.28,.59,.09]);
  const lapelL=new THREE.Mesh(new THREE.ConeGeometry(.2,.72,4),coatShade);lapelL.position.set(-.2,1.68,.33);lapelL.rotation.z=-.18;root.add(lapelL);
  const lapelR=new THREE.Mesh(new THREE.ConeGeometry(.2,.72,4),coat);lapelR.position.set(.2,1.68,.33);lapelR.rotation.z=.18;root.add(lapelR);
  cylinder(root,skin,.16,.18,.25,[0,2.08,0]);
  const head=new THREE.Group();head.position.set(0,2.55,0);root.add(head);
  sphere(head,skin,[0,0,0],[.48,.59,.43],48);
  for(const x of [-.48,.48])sphere(head,skinShadow,[x,-.03,0],[.09,.16,.09]);
  const eyes=[];
  for(const x of [-.18,.18]){sphere(head,eyeWhite,[x,.07,.376],[.105,.125,.055]);sphere(head,iris,[x,.065,.424],[.047,.065,.025]);sphere(head,eyeWhite,[x-.014,.09,.446],[.016,.02,.01]);const lid=sphere(head,skin,[x,.09,.43],[.11,.002,.052]);eyes.push(lid);}
  sphere(head,skinShadow,[0,-.065,.415],[.045,.075,.04]);
  const smile=new THREE.Mesh(new THREE.TorusGeometry(.09,.012,8,24,Math.PI),skinShadow);smile.position.set(0,-.22,.385);smile.rotation.z=Math.PI;head.add(smile);
  const arms=[];
  for(const side of [-1,1]){const pivot=new THREE.Group();pivot.position.set(side*.59,1.83,0);root.add(pivot);const upper=cylinder(pivot,coat,.16,.14,.56,[side*.07,-.27,0]);upper.rotation.z=side*-.2;sphere(pivot,coat,[side*.14,-.53,0],[.15,.16,.15]);const fore=cylinder(pivot,coat,.12,.14,.48,[side*.19,-.75,.08]);fore.rotation.z=side*-.28;sphere(pivot,skin,[side*.2,-1.02,.1],[.13,.14,.13]);arms.push({pivot,side});}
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
