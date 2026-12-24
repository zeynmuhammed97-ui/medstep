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
 // Local occlusion along the cuff, folded elbow, knuckles and finger roots.
 const tint=new Float32Array((n+1)*m*3);
 for(let i=0;i<=n;i++)for(let j=0;j<m;j++){
   const t=i/n,angle=2*pi*j/m;
   const band=(u,f)=>Math.exp(-(((t-u)/f)**2));
   const shade=n===62?1-.06*band(.42+.033*Math.cos(angle),.036)-.09*band(.864,.018)-.12*band(.99,.024)
    :n===26?.64+.36*ease((t-.24)/.38):.68+.32*ease(t/.56)-.08*band(.57,.044);
   tint.fill(n===24?.91+.09*ease(t/.45):shade,(i*m+j)*3,(i*m+j)*3+3);
 }
 geo.setAttribute('color',new T.BufferAttribute(tint,3));
 material=material.clone();material.vertexColors=true;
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

const nailMaterial=mat(0xced0d1,{roughness:.42});
// Sculpt a continuous bind surface from tapered bones once. Each vertex is
// weighted to the nearest four bones. Only the bone matrices change at runtime.
function sculptHand(parent,writing,rest){
 const radii=[.028,.028,.026,.022,.033],boneData=[];
 const addBone=(a,b,r,q)=>boneData.push({a,b,r,q,delta:b.clone().sub(a)});
 const origin=V(0,0,0);
 addBone(V(0,.058,-.134),origin,.071,.064);
 addBone(origin,writing?V(.038,.004,.055):V(-.01,-.004,.071),.063,.058);
 rest.forEach((path,i)=>{
   const radius=writing?[.029,.032,.023,.021,.019][i]:radii[i];
   const sizes=[1.24,1.04,.92,.78,.68];
   for(let j=0;j<4;j++)addBone(path[j],path[j+1],radius*sizes[j],radius*sizes[j+1]);
 });
 const N=61,D=N*N,step=.0086,lo=[-.246,-.215,-.222],field=new Float32Array(N*D).fill(1);
 function distance(b,x,y,z){
   const u=x-b.a.x,v=y-b.a.y,w=z-b.a.z,d=b.delta;
   const t=cl((u*d.x+v*d.y+w*d.z)*b.inv);
   return Math.sqrt((u-t*d.x)**2+(v-t*d.y)**2+(w-t*d.z)**2)-b.r-t*(b.q-b.r)
 }
 for(const [index,b] of boneData.entries()){
   b.inv=1/b.delta.lengthSq();
   const min=[],max=[],blend=index<2?.03:index%4===2?.016:.0045;
   for(let j=0;j<3;j++){
     const x=b.a.getComponent(j),y=b.b.getComponent(j),pad=Math.max(b.r,b.q)+.045;
     min[j]=Math.max(0,Math.floor((Math.min(x,y)-pad-lo[j])/step));
     max[j]=Math.min(N-1,Math.ceil((Math.max(x,y)+pad-lo[j])/step))
   }
   for(let z=min[2];z<=max[2];z++)for(let y=min[1];y<=max[1];y++)for(let x=min[0];x<=max[0];x++){
     const i=x+N*y+D*z,a=field[i],d=distance(b,lo[0]+x*step,lo[1]+y*step,lo[2]+z*step);
     field[i]=Math.min(a,d)-Math.max(0,blend-Math.abs(a-d))**2/(4*blend)
   }
 }
 const vertices=[],triangles=[],ids=new Int32Array(field.length).fill(-1),stride=[1,N,D];
 const corners=[0,1,N,N+1,D,D+1,D+N,D+N+1];
 // Resolve diagonally touching regions on a grid face before joining cells.
 // Otherwise a single edge at a knuckle can be shared by four triangles.
 for(let pass=0;pass<8;pass++){
   let edits=0;
   for(let i=0;i<field.length-D-N-1;i++){
     if(Math.abs(field[i])>step*2)continue;
     for(let j=0;j<3;j++){
       const x=i+stride[j],y=i+stride[(j+1)%3],z=x+y-i;
       if((field[i]<0)!==(field[z]<0)||(field[x]<0)!==(field[y]<0)||(field[i]<0)===(field[x]<0))continue;
       const p=field[i]<0?(field[x]<field[y]?x:y):(field[i]<field[z]?i:z);
       field[p]=-step*.08;edits++
     }
   }
   if(!edits)break
 }
 for(let z=0;z<N-1;z++)for(let y=0;y<N-1;y++)for(let x=0;x<N-1;x++){
   const i=x+y*N+z*D;
   let mask=0;
   for(let c=0;c<8;c++)if(field[i+corners[c]]<0)mask|=1<<c;
   if(mask===0||mask===255)continue;
   const p=[0,0,0];let count=0;
   for(let c=0;c<8;c++)for(let j=0;j<3;j++){
     if(c&(1<<j))continue;
     const a=field[i+corners[c]],b=field[i+corners[c]+stride[j]];
     if((a<0)===(b<0))continue;
     for(let k=0;k<3;k++)p[k]+=(c>>k)&1;
     p[j]+=a/(a-b);count++
   }
   const id=ids[i]=vertices.length/3;
   vertices.push(lo[0]+step*(x+p[0]/count),lo[1]+step*(y+p[1]/count),lo[2]+step*(z+p[2]/count));
   for(let j=0;j<3;j++){
     if((field[i]<0)===(field[i+stride[j]]<0))continue;
     const a=stride[(j+1)%3],b=stride[(j+2)%3],u=ids[i-a],v=ids[i-a-b],w=ids[i-b];
     if(field[i]<0)triangles.push(id,u,v,id,v,w);else triangles.push(id,w,v,id,v,u)
   }
 }
 // Smooth only sub-voxel contour noise; keep the thumb/fingers and nails individually articulated.
 const neighbours=Array.from({length:vertices.length/3},()=>new Set());
 for(let i=0;i<triangles.length;i+=3){const a=triangles[i],b=triangles[i+1],c=triangles[i+2];neighbours[a].add(b).add(c);neighbours[b].add(a).add(c);neighbours[c].add(a).add(b);}
 for(const factor of [.36,-.33,.28,-.25]){
   const next=vertices.slice();
   for(let i=0;i<neighbours.length;i++){
     const list=neighbours[i];if(!list.size)continue;
     for(let axis=0;axis<3;axis++){let sum=0;for(const j of list)sum+=vertices[j*3+axis];next[i*3+axis]+=factor*(sum/list.size-vertices[i*3+axis]);}
   }
   for(let j=0;j<vertices.length;j++)vertices[j]=next[j];
 }
 const weights=[],indices=[];
 for(let i=0;i<vertices.length;i+=3){
   let near=boneData.map((b,j)=>[j,distance(b,vertices[i],vertices[i+1],vertices[i+2])]).sort((a,b)=>a[1]-b[1]);
   const digit=Math.floor((near[0][0]-2)/4);
   if(digit>=0)near=near.filter(([j])=>j<2||Math.floor((j-2)/4)===digit);
   near=near.slice(0,4);
   const w=near.map(pair=>Math.exp((near[0][1]-pair[1])/.009)),total=w.reduce((a,b)=>a+b,0);
   for(let k=0;k<4;k++){indices.push(near[k][0]);weights.push(w[k]/total)}
 }
 const geo=new T.BufferGeometry();
 geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
 geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));
 geo.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
 geo.setIndex(triangles);geo.computeVertexNormals();
 const skin=new T.SkinnedMesh(geo,fog);
 skin.castShadow=skin.receiveShadow=true;skin.frustumCulled=false;
 const bones=boneData.map(b=>{
   const bone=new T.Bone();skin.add(bone);bone.matrixAutoUpdate=false;
   b.unit=b.delta.clone().normalize();return bone
 });
 skin.bind(new T.Skeleton(bones),new T.Matrix4());
 parent.add(skin);
 const nails=rest.map(()=>{const o=ball([0,0,0],[1,1,1],nailMaterial,parent);o.castShadow=false;return o});
 const rot=new T.Quaternion(),d=V(),offset=V();
 function pose(index,a,b){
   const ref=boneData[index],m=bones[index].matrix,u=ref.unit;

   d.subVectors(b,a);
   rot.setFromUnitVectors(u,d.normalize());
   m.makeRotationFromQuaternion(rot);

   m.setPosition(offset.copy(ref.a).applyMatrix4(m).negate().add(a));
   bones[index].matrixWorldNeedsUpdate=true
 }
 function setFinger(i,path){
   for(let j=0;j<4;j++)pose(2+i*4+j,path[j],path[j+1]);
   const nail=nails[i],end=path[4],axis=end.clone().sub(path[3]).normalize();
   const normal=writing?(i===0?V(.46,.36,1):V(1,0,.36)):V(0,1,.32);
   const side=axis.clone().cross(normal).normalize();normal.crossVectors(side,axis).normalize();
   const r=writing?[.029,.032,.023,.021,.019][i]:radii[i];
   nail.position.copy(end).addScaledVector(axis,-r*.52).addScaledVector(normal,r*.703);
   nail.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(side,axis,normal));
   nail.scale.set(.44*r,.57*r,.087*r)
 }
 rest.forEach((path,i)=>setFinger(i,path));
 return {setFinger,wrist(axis){
   const joint=axis.clone().applyQuaternion(parent.quaternion.clone().invert()).multiplyScalar(-.145);
   pose(0,joint,origin)
 }}
}

const grain=map(1024,512,c=>{c.fillStyle="#713f27";c.fillRect(0,0,1024,512);for(let i=0;i<1700;i++){let y=random()*512;c.strokeStyle=i%2?'#31190714':'#ffce9214';c.lineWidth=random()*2;c.beginPath();c.moveTo(0,y);c.bezierCurveTo(320,y+12,760,y-11,1024,y+1);c.stroke()}});
grain.wrapS=T.RepeatWrapping;grain.repeat.set(5,1);
box([0,1.16,2.6],[26,.17,4.19],mat(0xffffff,{map:grain,roughness:.49}));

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
const plant=group([-1.67,1.245,1.14]);
const ceramic=mat(0xc5a27d,{roughness:.69}),rimMat=mat(0xdbc4a5);
mesh(new T.LatheGeometry([[.125,0],[.164,.025],[.178,.10],[.195,.255],[.205,.277],[.203,.304],[.188,.309],[.172,.28],[.154,.075],[.122,.06]].map(p=>new T.Vector2(...p)),48),ceramic,[0,0,0],plant);
const lip=mesh(new T.TorusGeometry(.193,.014,12,48),rimMat,[0,.292,0],plant);lip.rotation.x=pi/2;
mesh(new T.CylinderGeometry(.177,.167,.021,40),mat(0x54402e,{roughness:1}),[0,.265,0],plant);
// Leaves are shaped surfaces with a raised midrib and shaded margins.
// Each branch emerges independently from the same soil level.
const leafGreen=mat(0x4c843b,{side:T.DoubleSide,roughness:.57,vertexColors:true});
const stemGreen=mat(0x507339);
function blade(length,breadth){
 const g=new T.BufferGeometry(),v=[],colors=[],index=[],N=20,M=8;
 for(let i=0;i<=N;i++)for(let j=0;j<=M;j++){
   const t=i/N,u=2*j/M-1;
   const width=breadth*Math.sin(pi*t)**.83*(1-.25*t);
   v.push(u*width,t*length,.055*Math.sin(pi*t)*(1-.65*u*u)-.085*t*t);
   const shade=.78+.22*(1-Math.abs(u))+.08*Math.sin(t*8);colors.push(shade,shade,shade*.95);
   if(i<N&&j<M){const a=i*(M+1)+j;index.push(a,a+1,a+M+1,a+1,a+M+2,a+M+1);}
 }
 g.setAttribute("position",new T.Float32BufferAttribute(v,3));g.setAttribute("color",new T.Float32BufferAttribute(colors,3));g.setIndex(index);g.computeVertexNormals();return g;
}
const shoots=[];
for(let i=0;i<9;i++){
 const angle=i*2.39996,radial=V(Math.cos(angle),0,Math.sin(angle));
 const height=[.26,.34,.40,.48,.54,.63,.72,.78,.84][i];
 const spread=[.13,.22,.23,.29,.31,.24,.24,.14,.1][i];
 const shoot=group([radial.x*.023,.271,radial.z*.023],plant);
 const end=radial.clone().multiplyScalar(spread);end.y=height*.69;
 const mid=radial.clone().multiplyScalar(spread*.36);mid.y=end.y*.59;
 curve([[0,0,0],mid.toArray(),end.toArray()],.009-i*.00032,stemGreen,shoot);
 const frond=group(end.toArray(),shoot);
 const leafLength=.23+.026*(i%4),breadth=.086+.008*(i%3);
 const dir=radial.clone().multiplyScalar(.74-.035*i).add(V(0,.79+.04*i,0)).normalize();
 frond.quaternion.setFromUnitVectors(up,dir);
 mesh(blade(leafLength,breadth),leafGreen,[0,0,0],frond);
 curve([[0,0,0],[0,leafLength*.45,.04],[0,leafLength*.9,-.04]],.0025,stemGreen,frond);
 shoots.push({shoot,start:i<2?0:(i-1)/9,span:i<2?.56:.30,seed:i<2?.35:0});
}
function growPlant(progress){
 plant.position.x=potShadow.position.x;
 for(const {shoot,start,span,seed} of shoots){const amount=seed+(1-seed)*ease((progress-start)/span);shoot.visible=amount>.01;shoot.scale.setScalar(Math.max(.001,amount));}
}
growPlant(0);
ball([0,1.65,-.47],[.79,.8,.18],oak);ball([0,1.76,-.34],[.74,.68,.17],mat(0x45534b));


// One chest profile for the shirt, coat, lapels, stitches and pocket.
const torso=group([0,1.28,0]),bodyRoot=group([0,-1.28,0],torso);
const upperStart=s.children.length;
function width(y){return .494+.102*ease((y-1.36)/.68)-.391*ease((y-2.17)/.31)}
function radius(y){return .354+.071*Math.exp(-(((y-1.99)/.36)**2))-.203*ease((y-2.17)/.31)}
function front(x,y){
 const u=x/width(y);
 return .02+radius(y)*Math.sqrt(Math.max(0,1-u*u))
}
function opening(y){return .033+.148*ease((y-1.46)/.785)}
function clothZ(x,y){
 const along=(Math.abs(x)-opening(y))/Math.max(.001,width(y)-opening(y));
 const wrinkle=.006*Math.sin(31*x+6*y)+.003*Math.sin(61*x-9*y)+.011*Math.sin(19*y+12*Math.abs(x))*Math.exp(-((y-1.52)**2)/.14);
 return front(x,y)+.014+wrinkle*Math.sin(pi*cl(along))+.006*Math.exp(-(((along-.06)/.05)**2));
}
const coat=white.clone();coat.side=T.DoubleSide;
function panel(cols,rows,point,material){
 const g=new T.PlaneGeometry(1,1,cols,rows),v=g.attributes.position;
 for(let i=0;i<v.count;i++)v.setXYZ(i,...point(v.getX(i)+.5,.5-v.getY(i)));
 g.computeVertexNormals();return mesh(g,material,[0,0,0])
}
const under=scrubs.clone();under.side=T.DoubleSide;
panel(80,54,(u,t)=>{
 const y=2.47-1.52*t,a=(u-.5)*2*pi;
 return [width(y)*Math.sin(a),y,.02+radius(y)*Math.cos(a)]
},under);
for(const k of [-1,1]){
 const point=(u,t)=>{
   const y=2.462-1.496*t,half=width(y);
   const start=Math.asin(opening(y)/half);
   const a=start+u*(pi-start);
   const x=k*half*Math.sin(a),z=.02+radius(y)*Math.cos(a);
   const relief=clothZ(x,y)-front(x,y);
   return [x+.014*k*Math.sin(a)*ease(u*6),y,z+relief*Math.cos(a)]
 };
 panel(64,60,point,coat);
 curve(Array.from({length:33},(_,i)=>point(.005,.04+i*.024)),.0032,thread);
 const edge=[[.137,2.454],[.309,2.318],[.258,2.228],[.332,2.176],[.096,1.56]];
 function lapel(u,t){
  const j=Math.min(3,Math.floor(t*4)),q=t*4-j;
  const [x0,y0]=edge[j],[x1,y1]=edge[j+1],y=y0+(y1-y0)*q;
  const left=opening(y)-.012,right=x0+(x1-x0)*q;
  const x=k*(left+u*(right-left));
  return [x,y,clothZ(x,y)+.012+.022*Math.sin(u*pi)*(1-t)]
 }
 panel(12,48,lapel,coat);
 for(let i=0;i<4;i++){
  const outline=Array.from({length:9},(_,j)=>lapel(1,(i+j/8)/4));
  curve(outline,.006,white);
  curve(outline.map(([x,y,z])=>[x-k*.007,y,z+.003]),.002,thread)
 }
}

// Tapered neck and inset V under the scrub neckline.


mesh(new T.CylinderGeometry(.147,.19,.32,48),fog,[0,2.442,.055]);
function neckline(u){
 const x=.167*u,y=2.143+.174*Math.abs(u);
 return [x,y,front(x,y)+.007]
}
panel(32,12,(u,t)=>{
 const [x,y,z]=neckline(u*2-1);
 return [x,y+(2.49-y)*t,Math.max(front(x,y+(2.49-y)*t)+.005,z*(1-t)+.11*t)]
},mat(0xaeb3b7,{side:T.DoubleSide}));
for(const k of [-1,1]){
 const border=Array.from({length:12},(_,i)=>neckline(i*k/11));
 curve(border,.015,scrubs);
 curve(border.map(([x,y])=>[x,y-.025,front(x,y-.025)+.01]),.007,piping)
}
bodyRoot.add(...s.children.slice(upperStart));

const steel=mat(0xc7d2d6,{metalness:.32,roughness:.22});

// A separate instrument lying flat on the left side of the desk.
const scope=group([-1.42,1.276,1.706]);scope.rotation.y=.18;
shadow(-1.49,1.71,.62,.84).material.opacity=.36;
const tubing=mat(0x102e3c,{roughness:.36});
curve([[.03,0,.08],[.01,0,.29],[-.17,0,.344],[-.3,0,.23],[-.31,0,-.09],[-.27,0,-.27],[-.18,0,-.329],[-.082,0,-.261]],.023,tubing,scope);
for(const k of [-1,1]){
 curve([[.03,0,.087],[.03+k*.106,0,.027],[.03+k*.151,0,-.08]],.021,tubing,scope);
 curve([[.03+k*.151,0,-.08],[.03+k*.153,0,-.187],[.03+k*.108,0,-.241],[.03+k*.066,0,-.228]],.012,steel,scope);
 ball([.03+k*.06,0,-.224],[.034,.024,.021],ink,scope);
}

const bell=group([-.19,.019,-.16],scope);
rod([.107,-.019,-.10],[.026,-.01,-.025],.021,steel,bell);
rod([0,-.036,0],[0,.004,0],.099,tubing,bell);
rod([0,.004,0],[0,.017,0],.093,steel,bell);
rod([0,.017,0],[0,.021,0],.076,mat(0xc9d2d7,{metalness:.14,roughness:.33}),bell);
for(const [r,d,c] of [[.092,.008,steel],[.077,.004,ink],[.054,.0018,silver]]){
 const rim=mesh(new T.TorusGeometry(r,d,8,52),c,[0,.022,0],bell);rim.rotation.x=pi/2
}


const trimStart=s.children.length;
const pocketPoint=(u,t)=>{
 const x=.328+.19*(u-.5),y=1.887-.217*t-.018*(1-(2*u-1)**2)*t;
 return [x,y,clothZ(x,y)+.005+Math.sin(pi*u)*(.03-.024*t)]
};
const embroidery=map(512,576,c=>{
 c.fillStyle='#eff1f4';c.fillRect(0,0,512,576);
 c.fillStyle='#dce0e4';c.fillRect(0,0,512,65);
 c.strokeStyle='#9daeb9';c.lineWidth=3;c.setLineDash([8,6]);c.strokeRect(21,53,470,498);
 c.fillStyle='#196869';c.font='bold 97px sans-serif';c.textAlign='center';c.fillText('MedStep',256,285)
});
const pocketGeo=new T.PlaneGeometry(1,1,24,18),pv=pocketGeo.attributes.position;
for(let i=0;i<pv.count;i++)pv.setXYZ(i,...pocketPoint(pv.getX(i)+.5,.5-pv.getY(i)));
pocketGeo.computeVertexNormals();
mesh(pocketGeo,mat(0xffffff,{map:embroidery,side:T.DoubleSide}),[0,0,0]);
curve(Array.from({length:13},(_,i)=>pocketPoint(i/12,0)),.006,white);
for(const k of [-1,1]){
 const [x,y,z]=pocketPoint(.69+k*.108,0),top=y+.105-k*.018;
 rod([x,y-.03,z-.014],[x,top,z-.014],.012,k<0?green:steel);
 rod([x,top-.012,z-.014],[x,top,z-.014],.013,brass);
 curve([[x,top-.02,z-.004],[x,top-.033,z+.009],[x,y-.03,z+.009]],.004,steel)
}

for(const y of [1.34,1.565,1.79]){
 const x=-opening(y)-.044;
 const button=group([x,y,clothZ(x,y)+.01]);
 rod([0,0,-.014],[0,0,0],.021,thread,button);
 mesh(new T.TorusGeometry(.018,.003,8,20),white,[0,0,.002],button);
 for(const k of [-1,1])ball([k*.006,0,.002],[.003,.003,.002],ink,button)
}

bodyRoot.add(...s.children.slice(trimStart));
add(new T.DirectionalLight(0x7efad3,1.25),[-4,1,-3]);

const neck=group([0,2.39,.044]),head=group([0,.647,0],neck);
bodyRoot.add(neck);head.scale.setScalar(.81);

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
add(new T.PointLight(0xffb66a,.54,4),[-1.48,2.52,1.35]);
add(new T.HemisphereLight(0xe1edff,0xb0a499,1.09),[0,0,0]);
let sun=add(new T.DirectionalLight(0xffeee0,1.67),[-3,6,3]);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
Object.assign(sun.shadow.camera,{left:-2.25,right:2.25,bottom:-1.55,top:3.55,near:.5,far:13});sun.shadow.camera.updateProjectionMatrix();
sun.shadow.normalBias=.004;sun.shadow.bias=-.00026;
add(new T.DirectionalLight(0xa7d5ff,2.25),[2,4,-3]);
add(new T.DirectionalLight(0xe7f1ff,.44),[1,1,4]);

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

// A turned-back hem has a cloth outer wall, a rounded edge and a shaded
// lining. Its open centre follows the axis from the elbow to the wrist.
function openHem(){
 const ring=group([0,0,0]);
 const profile=[[.144,-.049],[.151,-.045],[.153,-.037],[.15,.028],[.148,.042],[.143,.049],[.135,.051],[.129,.047],[.126,.04],[.124,-.07],[.108,-.103],[.086,-.12]];
 const shell=new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),48);
 const colors=[];
 for(let i=0;i<shell.attributes.position.count;i++){
   const j=i%profile.length,v=[.72,.88,.97,1,1,.98,.85,.57,.33,.18,.13,.11][j];
   colors.push(v,v,v)
 }
 shell.setAttribute('color',new T.Float32BufferAttribute(colors,3));
 const fabric=white.clone();fabric.vertexColors=true;fabric.side=T.DoubleSide;
 mesh(shell,fabric,[0,0,0],ring);
 const stitch=mesh(new T.TorusGeometry(.15,.0017,6,48),thread,[0,.022,0],ring);
 stitch.rotation.x=pi/2;
 return ring
}
const arms=[-1,1].map(k=>{

 const shoulder=V(.494*k,2.205,.036),hand=group([0,0,0]),fabric=sweep(62,32,white),hem=openHem(),forearm=sweep(26,28,fog);

 return {hand,set(w){
 shoulder.set(.494*k,2.205,.036).applyMatrix4(bodyRoot.matrixWorld);
 const d=w.clone().sub(shoulder),l=d.length(),u=d.normalize(),pole=V(.69*k,-.89,-.19),h=k<0?.79:.715,b=k<0?.81:.785;
 const along=(h*h-b*b+l*l)/(2*l),e=shoulder.clone().addScaledVector(u,along).addScaledVector(pole.addScaledVector(u,-pole.dot(u)).normalize(),Math.sqrt(Math.max(0,h*h-along*along)));
 const axis=w.clone().sub(e).normalize(),at=t=>w.clone().addScaledVector(axis,-t);

 // Round the bend over a broad elbow arc to prevent a crease cutting across the sleeve.
 const inPoint=e.clone().lerp(shoulder,.38),outPoint=e.clone().lerp(w,.39);
 const bend=new T.QuadraticBezierCurve3(inPoint,e,outPoint);
 
 const cuff=.358;
 hem.position.copy(at(cuff));hem.quaternion.setFromUnitVectors(up,axis);
 forearm([at(.49),at(.402),at(.318),at(.21),at(.135),at(.078),at(.055)],(t,a)=>{
   const taper=.071+.043*(1-ease((t-.06)/.68));
   return (taper+.003*Math.cos(2*a+.36*k)*Math.sin(pi*t))*(1-.36*ease((t-.79)/.21))
 },.96);
 const sleevePath=[V(.244*k,2.278,.006).applyMatrix4(bodyRoot.matrixWorld),shoulder,shoulder.clone().lerp(inPoint,.52),inPoint,bend.getPoint(.32),bend.getPoint(.66),outPoint,at(.433),at(.394),at(.364)];
 const flex=1-cl(axis.dot(e.clone().sub(shoulder).normalize()));
 fabric(sleevePath,(t,a)=>{
  const fold=(x,width,slope=0)=>Math.exp(-(((t-x+slope*Math.sin(a+.6*k)+.009*Math.cos(2*a+12*t))/width)**2));

  const r=.162+.006*Math.sin(pi*t)-.025*t+.007*Math.cos(a*3+t*7)*Math.sin(pi*t);
  const bunch=(.43+flex*.46)*(.66+.34*Math.cos(a-2*k));
  return r+bunch*(.018*fold(.345,.041,.082)-.012*fold(.42,.032,.076)+.014*fold(.48,.043,.063)
   -.012*fold(.59,.024,-.072)+.014*fold(.642,.034,-.054)+.01*fold(.703,.038,.035))
   -.008*fold(.73,.026,.033)+.012*fold(.803,.035,-.016)-.006*fold(.896,.032)

 });

 hand.position.copy(w);hand.userData.skin.wrist(axis);

 }}
});

const grip=arms[0].hand,pen=group([.194,-.137,.106],grip);
const blue=mat(0x114dce,{roughness:.24,metalness:.16}),rubber=mat(0x112c6d);
const barrel=(a,b,r,c)=>rod([0,a,0],[0,b,0],r,c,pen);
barrel(0,.032,.005,ink);
mesh(new T.CylinderGeometry(.022,.006,.075,24),steel,[0,.069,0],pen);
barrel(.106,.285,.026,rubber);
for(let i=0;i<6;i++)barrel(.113+.02*i,.118+.02*i,.0268,blue);
barrel(.285,.302,.03,steel);
barrel(.302,.903,.032,blue);
barrel(.903,.925,.033,steel);
barrel(.925,.963,.026,rubber);
barrel(.963,.988,.019,steel);
curve([[-.015,.9,.024],[-.035,.865,.026],[-.042,.747,.025],[-.038,.692,.023]],.006,steel,pen);
const logo=map(512,112,c=>{c.fillStyle='#fff';c.font='bold 101px sans-serif';c.textAlign='center';c.fillText('MedStep',256,90)});
const print=mesh(new T.PlaneGeometry(.30,.055),new T.MeshBasicMaterial({map:logo,transparent:true}),[0,.578,.0324],pen);
print.rotation.z=-pi/2;print.castShadow=false;

pen.scale.set(.69,.72,.69);
// Index finger curls across the top of the barrel. Thumb opposes it from behind.

const writingPaths=[
 [V(-.035,.02,.023),V(.018,.057,.068),V(.083,.071,.094),V(.124,.044,.131),V(.147,.001,.125)],
 [V(-.012,.008,-.034),V(.048,.03,-.025),V(.109,.023,.009),V(.151,-.013,.041),V(.161,-.038,.06)]
];
for(let i=0;i<3;i++){
 const x=.158-.029*i,y=-.018-.039*i;
 writingPaths.push([V(-.031,y+.034,.018),V(.018,y+.01,.081),V(x*.58,y,.113-.004*i),V(x*.91,y-.014,.113-.013*i),V(x-.01,y-.029,.067-.008*i)])
}

grip.userData.skin=sculptHand(grip,true,writingPaths);
// Contact points are on the near and far sides of the pen. The supporting
// middle finger stays beneath it. The last two fingers curl on the upstroke.

const handPose=writingPaths.map(path=>path.map(p=>p.clone()));
// Solve the bent finger chain in the plane of its original knuckles.
// A backward/forward pass keeps every phalanx at its bind length.
function articulate(path,rest,goal){
 const lengths=rest.slice(1).map((p,i)=>p.distanceTo(rest[i]));
 for(let n=0;n<6;n++){
   path[4].copy(goal);
   for(let j=3;j>=1;j--)path[j].sub(path[j+1]).setLength(lengths[j]).add(path[j+1]);
   path[1].copy(rest[1]);
   for(let j=2;j<=4;j++)path[j].sub(path[j-1]).setLength(lengths[j-1]).add(path[j-1])
 }
}
const penBase=V(.194,-.137,.106),penRest=new T.Quaternion().setFromEuler(new T.Euler(-.15,0,.49)).invert();
const contacts=writingPaths.slice(0,3).map(path=>path[4].clone().sub(penBase).applyQuaternion(penRest));
function flexGrip(q,row,lift,away,height){
 const raised=cl((height-1.357)/.068);
 const phase=2*pi*(q*(10+row)+.22*Math.sin(q*19+row)+.095*Math.cos(q*29+row));
 const pressure=(1-away)*(1-raised)*ease(q/.035)*ease((1-q)/.035);
 const wave=Math.sin(phase)*pressure,roll=Math.cos(phase)*pressure;
 pen.position.copy(penBase).add(V(.005*wave-.004*raised,.004*roll+.006*raised,-.006*roll));
 pen.rotation.set(-.15+.033*roll+.034*raised,0,.49+.03*wave-.04*raised);
 for(let i=0;i<5;i++){
   const path=handPose[i],rest=writingPaths[i];
   path.forEach((p,j)=>p.copy(rest[j]));
   const goal=i<3?contacts[i].clone().applyQuaternion(pen.quaternion).add(pen.position):
      rest[4].clone().add(V(-.006*raised,.002*wave,-.005*raised));
   articulate(path,rest,goal);
   grip.userData.skin.setFinger(i,path)
 }
}

const pageHand=arms[1].hand;
const bindPaths=Array.from({length:5},(_,i)=>{
 const thumb=i===4;
 const start=thumb?V(-.061,.004,.012):V(-.085+i*.049,.015-.003*i,.073-.006*i);
 const end=V([-.144,-.065,.005,.069,-.187][i],-.051,[.232,.257,.219,.178,.115][i]);
 return [start.clone().multiplyScalar(.25),start,start.clone().lerp(end,.44).add(V(-.008,.012,.007)),start.clone().lerp(end,.74),end]
});
pageHand.userData.skin=sculptHand(pageHand,false,bindPaths);

const handShadows=[shadow(0,0,.43,.36),shadow(0,0,.44,.36)];
function contact(i,pos,strength){
 const o=handShadows[i];
 o.position.set(pos.x,1.354,pos.z+.047);
 o.material.opacity=.45*strength*ease((.864-Math.abs(pos.x))/.18);
 o.visible=o.material.opacity>.001;
}

// The stylus and ink use exactly the same path, including gaps between words.
const samples=240;
function mark(row,p){
 const phase=2*pi*(p*(10+row)+.22*Math.sin(p*19+row)+.095*Math.cos(p*29+row)),word=(p*3)%1;
 const gap=cl((word-.84)/.16);
 return V(-.64+.4455*p-.007*Math.sin(phase),1.357+.045*Math.sin(pi*gap)**2,
  1.433-.085*row-.011*Math.sin(phase)-.007*Math.sin(phase*2+row+.3*Math.cos(p*57))-.009*Math.cos(phase*.33));
}
const lines=[0,1,2].map(j=>{
 const vertices=[];
 for(let i=0;i<samples;i++)for(const q of [i,i+1]){
   const point=mark(j,q/samples);point.y=i%80>=67?1.30:1.357;
   vertices.push(point)
 }
 const g=new T.BufferGeometry().setFromPoints(vertices);
 s.add(new T.LineSegments(g,new T.LineBasicMaterial({color:0x173caa})));return g
});

let w=0,h=0,prev=-1,previousGrowth=-1;
function draw(sec,active,motion,paused,remaining,growth=0){
 let W=host.clientWidth,H=host.clientHeight;if(!W||!H)return;
 const still=!motion||!active,frame=still?(active?-2:-3):Math.floor(sec*(W<850?24:30));
 const plantProgress=cl(Number(growth)||0);
 if(frame===prev&&W===w&&H===h&&previousGrowth===plantProgress)return;prev=frame;previousGrowth=plantProgress;
 if(W!==w||H!==h){
  w=W;h=H;r.setPixelRatio(Math.min(devicePixelRatio||1,W<850?1.35:1.8,Math.sqrt(1500000/(w*h))));r.setSize(w,h,false);
  const portrait=w/h<=.8,unit=portrait?Math.min(w/4.55,h/8.35):Math.min(w/8.3,h/4.33);
  const view=unit*4.88;
  cam.position.set(0,4.91,7.53);cam.lookAt(0,2.32,.6);
  cam.setViewOffset(view,view,view/2-w*(portrait?.46:.29),view/2-(portrait?h-unit*1.99:h*.55),w,h);
  cam.updateMatrixWorld();
  potShadow.position.x=portrait?-1.49:-1.67;
  
 }
 growPlant(plantProgress);
 // Allocate complete writing/page-turn cycles to the available time, so the
 // end of a session naturally meets the closing motion. Each cycle spends
 // most of its time on actual writing rather than repeatedly flipping.
 const duration=Math.max(4.01,sec+remaining),studySpan=duration-4;
 const loops=Math.max(1,Math.round(studySpan/24));
 const elapsed=Math.max(0,sec-2),raw=(elapsed*loops/studySpan*24)%24;
 const t=!active?0:!motion?3:remaining<2?remaining:sec;
 const open=ease((t-.17)/1.55),start=ease((t-1.56)/.44);
 const local=t<2?0:!motion?.6:raw<21?raw*9.1/21:9.1+(raw-21)*2.9/3;
 const flip=ease((local-9.55)/1.98),away=1-start+ease((local-9.10)/.45)-ease((local-11.53)/.47),z=Math.min(2.84,local/3.2),row=Math.floor(z),part=z-row,q=cl(part/.84),lift=cl((part-.84)/.16);
 const tip=mark(row,q).lerp(mark((row+1)%3,0),ease(lift));
 tip.y+=.085*Math.sin(pi*lift)**2;
 if(local>11.53)tip.copy(mark(0,0));
 tip.lerp(V(-.815,1.563,1.252),away);
 grip.rotation.set(-.06*away,.09*Math.sin(q*pi*2)*(1-away)+.12*away,-.13*away+.012*Math.sin(q*pi*6)*(1-away));
 flexGrip(q,row,lift,away,tip.y);
 const writing=ease(t/1.7),reach=Math.sin(flip*pi);
 torso.rotation.set(.049*writing+.017*reach,.057*reach-.043*(tip.x+.56)*writing,.017*writing+.014*reach);
 bodyRoot.updateWorldMatrix(true,false);
 arms[0].set(tip.clone().sub(pen.position.clone().applyQuaternion(grip.quaternion)));
 contact(0,grip.position,(1-away)*(1-lift));
 lines.forEach((g,j)=>g.setDrawRange(0,flip>.98||t<2?0:j<row?samples*2:j===row?2*Math.floor(q*samples):0));

 cover.rotation.z=pi*open;leaf.visible=open===1&&flip>0&&flip<1;
 const progress=t<2?open:flip,angle=progress*pi,normal=V(-Math.sin(angle),Math.cos(angle),0),edge=t<2?V(.85*Math.cos(angle),1.35+.85*Math.sin(angle),1.08).addScaledVector(normal,.095):turn(flip);
 const release=ease((progress-.32)/.26),rest=V(.85,1.35,1.08),target=edge.lerp(rest,release);

 // Hold the page flat during writing. Only the index and thumb reach the corner.
 const resting=ease((t-1.21)/.79)*(1-ease((local-9.02)/.53)+ease((local-11.22)/.78));
 const flat=cl(resting);
 target.x-=.273*flat;

 // Rotate the whole hand around the page contact instead of shrinking
 // the fingers to reach a fixed wrist.
 const pinch=1-flat;
 pageHand.rotation.set(.27*pinch+.24*Math.sin(pi*release),-.18*pinch,.20*pinch);
 const poses=bindPaths.map((rest,i)=>{
   const path=rest.map(p=>p.clone());
   const curl=[.08,.05,.12,.20,.16][i]*pinch;
   for(let j=2;j<=4;j++){
     const direction=rest[j].clone().sub(rest[j-1]);
     direction.applyAxisAngle(V(1,0,0),curl*(j-1));
     if(i===4)direction.applyAxisAngle(V(0,1,0),.36*pinch);
     path[j].copy(path[j-1]).add(direction)
   }
   return path
 });
 const contactPoint=poses[0][4].clone().applyQuaternion(pageHand.quaternion);
 const palm=target.clone().sub(contactPoint).add(V(.067*flat,.019+.045*Math.sin(pi*release),.085*flat));
 contact(1,target,flat);
 arms[1].set(palm);
 poses.forEach((path,i)=>pageHand.userData.skin.setFinger(i,path));

 const nod=ease(t/1.27),glance=still?0:Math.sin(pi*cl((local-8.7)/1.3))**2;
 neck.rotation.x=.065+.245*nod+.012*Math.sin(t*.75)-.09*glance;
 neck.rotation.y=.22*tip.x*nod+.09*Math.sin(progress*pi)+.022*Math.sin(t*.21)*nod;
 const blink=still?1:1-.95*Math.exp(-Math.pow(((t+1.2)%4.7-2.35)/.074,2));
 eyes.forEach(o=>o.scale.y=.135*blink);r.render(s,cam)
}
host.appendChild(r.domElement);
return {draw,dispose(){s.traverse(o=>{o.skeleton?.dispose();o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()});r.dispose();r.domElement.remove();if(!r.getContext().isContextLost())r.forceContextLoss()}}
};
})();
