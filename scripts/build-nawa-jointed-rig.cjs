/* Build the photographic skeletal rig as separate rigid artwork layers and
   an independently projected, shared 3-D head/eye surface. All coordinates
   are from the original approved scene. No body image is resized in motion.
   Run: node scripts/build-nawa-jointed-rig.cjs [assets/focus-scenes] [out] */
const sharp=require("sharp"),fs=require("node:fs"),path=require("node:path");
const R=require("../medstep-nawa-joints.js");
const srcDir=process.argv[2]||"assets/focus-scenes",out=process.argv[3]||srcDir;
const paths={
 study:{
  oldHead:"M108 31C78 31 57 56 56 82C55 111 76 134 105 138C134 142 157 117 160 89C164 59 140 32 108 31Z",
  upperArm:"M78 136C65 137 49 143 38 157C27 174 15 193 14 210C12 222 23 233 36 234L50 230C53 221 56 212 59 201L68 177Q78 152 85 141Z",
  forearm:"M18 203C29 194 42 201 54 205L72 211L70 232Q58 237 42 237Q24 235 16 223Q12 216 18 203Z",
  hand:"M66 217Q75 209 88 210Q101 211 108 221Q116 230 105 237Q97 241 84 240Q72 240 65 233Q59 226 66 217Z"
 },
 forest:{
  oldHead:"M101 28C70 28 46 51 46 82C45 115 68 141 100 144C131 147 155 122 155 88C157 55 133 28 101 28Z",
  upperArm:"M74 138Q56 141 43 153C31 169 17 194 12 214Q10 231 24 243L44 248L60 228Q62 208 67 188L83 148Z",
  forearm:"M14 220Q28 213 42 220L68 229Q73 239 64 252Q51 259 37 255Q18 249 13 235Z",
  hand:"M59 236Q69 227 82 231Q95 235 103 245Q109 253 99 258Q89 264 76 260Q61 257 56 248Q53 241 59 236Z"
 },
 mountains:{
  oldHead:"M94 24C65 24 43 46 43 78C43 108 62 131 92 133C124 136 145 111 146 79C147 48 123 24 94 24Z",
  upperArm:"M60 124Q45 127 33 142Q18 158 13 183Q8 205 21 217L37 223L52 203Q54 185 56 168L68 134Z",
  forearm:"M15 193Q26 188 39 195L59 201Q64 211 56 222L36 225Q21 222 15 212Z",
  hand:"M52 207Q61 200 72 201Q81 204 88 215Q91 222 84 227Q76 231 63 227Q52 225 49 218Q47 212 52 207Z"
 },
 coast:{
  oldHead:"M88 34C60 32 43 53 43 81C43 108 61 129 87 130C116 131 134 110 135 83C136 55 116 34 88 34Z",
  upperArm:"M64 125Q45 130 34 147Q22 165 15 185Q9 203 23 216L39 221L55 200Q58 179 64 159L72 132Z",
  forearm:"M18 193Q30 189 44 197L60 201Q64 213 56 222Q40 229 24 220Q13 214 18 193Z",
  hand:"M52 206Q60 199 70 201Q82 204 88 214Q93 224 84 228Q77 231 65 228Q54 224 50 217Q47 211 52 206Z"
 },
 classic:{
  oldHead:"M237 12C201 12 171 42 171 86C171 129 199 163 236 165C274 167 304 130 304 87C304 43 274 12 237 12Z",
  upperArm:"M303 164Q324 172 339 194Q353 217 364 254Q380 282 380 305Q380 324 363 337L344 328L331 293L317 247L302 207L290 176Z",
  forearm:"M347 273Q369 277 380 301Q385 320 368 337Q354 346 335 342L318 319L328 303Z",
  hand:"M339 308Q327 301 313 305Q299 309 290 319Q277 328 277 338Q276 346 286 349Q301 352 316 346Q334 344 345 332Q350 320 339 308Z"
 }
};
const off=(x,y,w)=>4*(y*w+x),cl=(v,a=0,b=1)=>Math.max(a,Math.min(b,v)),smooth=t=>{t=cl(t);return t*t*(3-2*t);};
function sample(src,w,h,x,y){
 x=cl(x,0,w-1.001);y=cl(y,0,h-1.001);const ix=Math.floor(x),iy=Math.floor(y),u=x-ix,v=y-iy;const q=[0,0,0,0];
 for(let j=0;j<2;j++)for(let i=0;i<2;i++){const p=off(ix+i,iy+j,w),a=src[p+3]/255*(i?u:1-u)*(j?v:1-v);q[3]+=a;for(let k=0;k<3;k++)q[k]+=src[p+k]*a;}
 if(q[3]>.00001)for(let k=0;k<3;k++)q[k]/=q[3];q[3]*=255;return q;
}
function over(dst,di,q,alpha=1){
 const a=q[3]/255*alpha;if(a<=0)return;const da=dst[di+3]/255,oa=a+da*(1-a);
 for(let k=0;k<3;k++)dst[di+k]=Math.round((q[k]*a+dst[di+k]*da*(1-a))/oa);dst[di+3]=Math.round(oa*255);
}
async function pathMask(d,w,h,blur=0.5,stroke=0){
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><path d="'+d+'" fill="white" stroke="white" stroke-width="'+stroke+'" stroke-linejoin="round"/></svg>');
 const m=sharp(svg).ensureAlpha();const buff=await (blur?m.blur(blur):m).raw().toBuffer();return Uint8Array.from({length:w*h},(_,i)=>buff[i*4+3]);
}
function lineMask(w,h,a,b,r){
 const out=new Uint8Array(w*h),d=[b[0]-a[0],b[1]-a[1]],l=d[0]**2+d[1]**2;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const t=cl(((x-a[0])*d[0]+(y-a[1])*d[1])/l),dist=Math.hypot(x-a[0]-t*d[0],y-a[1]-t*d[1]);out[y*w+x]=Math.round(255*cl(r+.65-dist));
 }return out;
}
function layer(src,mask){const out=Buffer.from(src);for(let i=0;i<mask.length;i++)out[i*4+3]=Math.round(out[i*4+3]*mask[i]/255);return out;}
// Inpaint only hidden pixels under the detached photographic limb pieces.
// Nearest front propagates natural local material, then harmonic smoothing
// removes seams. The upper body, table, shoulders and background stay intact.
function inpaint(src,w,h,mask,passes=35){
 const a=Buffer.from(src),m=new Uint8Array(w*h),queue=new Int32Array(w*h);let tail=0,head=0;
 for(let i=0;i<m.length;i++)if(mask[i]>18)m[i]=1;
 for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const j=y*w+x;if(!m[j]&&(m[j-1]||m[j+1]||m[j-w]||m[j+w]))queue[tail++]=j;}
 while(head<tail){const j=queue[head++],x=j%w,y=Math.floor(j/w);for(const n of [x?j-1:-1,x<w-1?j+1:-1,y?j-w:-1,y<h-1?j+w:-1])if(n>=0&&m[n]===1){m[n]=2;a.copy(a,4*n,4*j,4*j+4);queue[tail++]=n;}}
 const edit=[];for(let i=0;i<m.length;i++)if(m[i])edit.push(i);
 for(let t=0;t<passes;t++)for(const j of edit){const x=j%w,y=Math.floor(j/w);if(x<1||x>=w-1||y<1||y>=h-1)continue;for(let k=0;k<4;k++)a[4*j+k]=Math.round((a[4*(j-1)+k]+a[4*(j+1)+k]+a[4*(j-w)+k]+a[4*(j+w)+k])*.25);}
 const result=Buffer.from(src);
 for(const j of edit){const f=cl(mask[j]/180);for(let k=0;k<4;k++)result[4*j+k]=Math.round(src[4*j+k]*(1-f)+a[4*j+k]*f);}
 return result;
}
function maxMasks(ms){const r=new Uint8Array(ms[0].length);for(const m of ms)for(let i=0;i<r.length;i++)r[i]=Math.max(r[i],m[i]);return r;}
function expand(m,w,h,r=1){const out=Uint8Array.from(m);for(let y=r;y<h-r;y++)for(let x=r;x<w-r;x++){let v=0;for(let a=-r;a<=r;a++)for(let b=-r;b<=r;b++)v=Math.max(v,m[(y+a)*w+x+b]);out[y*w+x]=v;}return out;}
function eraseEyes(src,s,w,h){
 const m=new Uint8Array(w*h);
 for(const [cx,cy,rx,ry] of s.eyes)for(let y=Math.max(0,Math.floor(cy-ry-2));y<Math.min(h,cy+ry+2);y++)for(let x=Math.max(0,Math.floor(cx-rx-2));x<Math.min(w,cx+rx+2);x++){
  const r=Math.hypot((x-cx)/rx,(y-cy)/ry);m[y*w+x]=Math.max(m[y*w+x],Math.round(255*(1-smooth((r-.91)/.19))));
 }
 return inpaint(src,w,h,m,80);
}
// Inverse ray/ellipsoid intersection. One shared tapered, three-dimensional
// head silhouette (reference proportions: broader forehead, narrow chin).
// Eye geometry is attached in local 3-D coordinates, not warped photo pixels.
function renderHead(texture,s,w,h,pitch,yaw){
 const [bx,by,bw,bh]=s.headBox,[cx,cy0,orx,ory]=s.head;
 const cy=cy0+ory*.054,rx=ory*.86,ry=ory*1.035,p=pitch*Math.PI/180,a=yaw*Math.PI/180,cp=Math.cos(p),sp=Math.sin(p),ca=Math.cos(a),sa=Math.sin(a);
 const result=Buffer.alloc(bw*bh*4),eyes=Buffer.alloc(bw*bh*4);
 function inverse(X,Y,Z){const x1=ca*X-sa*Z,z1=sa*X+ca*Z;return [x1,cp*Y+sp*z1,-sp*Y+cp*z1];}
 const field=(X,Y,Z)=>{const [x,y,z]=inverse(X,Y,Z),r=1+.18*y;return (x/r)**2+y*y+(z/r)**2-1;};
 function ray(X,Y){
  let z=-2,prev=1;for(let q=1.28;q>=-1.15;q-=.08){const f=field(X,Y,q);if(f<=0&&prev>0){let lo=q,hi=q+.08;for(let j=0;j<7;j++){const mid=(lo+hi)/2;if(field(X,Y,mid)<=0)lo=mid;else hi=mid;}z=lo;break;}prev=f;}if(z<-1.5)return null;
  const [lx,ly,lz]=inverse(X,Y,z);
  // Lighting remains fixed relative to the scene. Pull samples inward at
  // the silhouette to avoid ever sampling the surrounding scenery.
  const norm=Math.hypot(X,Y),k=norm>.92?.92/norm:1;
  const q=sample(texture,w,h,cx+X*k*orx*.97,cy0-Y*k*ory*.97);
  let aa=0;
  if(lz>.25){let d=4;for(const ex of [-.33,.33])d=Math.min(d,Math.hypot((lx-ex)/.137,(ly+.12)/.205));aa=cl(1-smooth((d-.93)/.15));}
  return {color:q,eye:aa};
 }
 for(let y=0;y<bh;y++)for(let x=0;x<bw;x++){
  let n=0,e=0,r=0,g=0,b=0;
  for(const v of [.25,.75])for(const u of [.25,.75]){
   const q=ray((bx+x+u-cx)/rx,(cy-by-y-v)/ry);if(!q)continue;n++;r+=q.color[0];g+=q.color[1];b+=q.color[2];e+=q.eye;
  }if(!n)continue;
  const i=off(x,y,bw);result[i]=Math.round(r/n);result[i+1]=Math.round(g/n);result[i+2]=Math.round(b/n);result[i+3]=Math.round(n*255/4);
  if(e){eyes[i]=248;eyes[i+1]=250;eyes[i+2]=250;eyes[i+3]=Math.round(e*255/4);}
 }return {head:result,eyes};
}
function rigid(dst,w,h,src,bone){
 const [ox,oy]=bone.origin,[tx,ty]=bone.translation,c=Math.cos(bone.angle),s=Math.sin(bone.angle);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dx=x-ox-tx,dy=y-oy-ty,px=ox+c*dx+s*dy,py=oy-s*dx+c*dy;
  if(px<0||px>=w-1||py<0||py>=h-1)continue;
  const q=sample(src,w,h,px,py);if(q[3]>.1)over(dst,off(x,y,w),q);
 }
}
async function build(name,s){
 const [x,y,w,h]=s.crop,[bx,by,bw,bh]=s.headBox,classic=name==="classic";
 const source=await sharp(path.join(srcDir,classic?"photo-nawa-still.webp":name==="study"?"wide-study-medical.webp":"wide-"+name+".webp")).extract({left:x,top:y,width:w,height:h}).ensureAlpha().raw().toBuffer();
 const p=paths[name],headMask=await pathMask(p.oldHead,w,h,.85,5.7);
 const [upper,fore,hand]=await Promise.all(["upperArm","forearm","hand"].map(n=>pathMask(p[n],w,h,.6)));
 // The actual pencil is a separate rigid part, attached to the hand's wrist.
 const pen=lineMask(w,h,s.pen,s.tip,classic?3.7:2.4);
 // Occluding pencil and glove pixels belong exclusively to their own
 // rigid wrist layers; do not leave a second copy in the fabric.
 for(let i=0;i<upper.length;i++){const keep=1-Math.max(hand[i],pen[i])/255;upper[i]=Math.round(upper[i]*keep);fore[i]=Math.round(fore[i]*keep);}
 // The upper/fabric masks never include the torso; their small overlap helps
 // the elbow/cuff maintain continuity when it bends.
 const masks=[upper,fore,hand,pen],moving=maxMasks(masks);
 let base=inpaint(source,w,h,expand(moving,w,h,1),38);
 let plate=null;if(!classic)plate=await sharp(path.join(srcDir,"rig-"+name+"-plate.webp")).extract({left:x,top:y,width:w,height:h}).ensureAlpha().raw().toBuffer();
 for(let i=0;i<headMask.length;i++){
  const a=headMask[i]/255;if(a<=0)continue;const di=i*4;
  if(classic){base[di+3]=Math.round(base[di+3]*(1-a));}
  else for(let k=0;k<4;k++)base[di+k]=Math.round(base[di+k]*(1-a)+plate[di+k]*a);
 }
 // A separate neck bridge preserves contact with the collar throughout a
 // nod. Use the original neck texture, not surrounding landscape pixels.
 const [hx,hy,hrx,hry]=s.head,chin=hy+hry;
 for(let yy=Math.floor(chin-10);yy<Math.min(h,chin+10);yy++)for(let xx=Math.floor(hx-hrx*.30);xx<=hx+hrx*.30;xx++){
  const dx=(xx-hx)/(hrx*.30),dy=(yy-(chin-1))/11,aa=1-smooth((Math.hypot(dx,dy)-.72)/.28);
  if(aa<=0)continue;
  const tex=sample(source,w,h,hx+(xx-hx)*.72,Math.min(h-2,chin+5+Math.max(0,yy-chin)*.6));
  if(tex[3]>180)over(base,off(xx,yy,w),tex,aa);
 }

 const layers=[base,...masks.map(m=>layer(source,m))];
 const sheet=Buffer.alloc(w*5*h*4);
 for(let i=0;i<layers.length;i++)for(let j=0;j<h;j++)layers[i].copy(sheet,off(i*w,j,w*5),off(0,j,w),off(0,j+1,w));
 await sharp(sheet,{raw:{width:w*5,height:h,channels:4}}).webp({lossless:true,effort:4}).toFile(path.join(out,"joint-nawa-"+name+"-parts.webp"));
 const texture=eraseEyes(source,s,w,h),headAtlas=Buffer.alloc(bw*13*bh*10*4);
 for(let yidx=0;yidx<5;yidx++)for(let pitch=0;pitch<13;pitch++){
  const res=renderHead(texture,s,w,h,pitch*2.5,yidx*2-4);
  for(const [data,row] of [[res.head,yidx],[res.eyes,yidx+5]])for(let j=0;j<bh;j++)data.copy(headAtlas,off(pitch*bw,row*bh+j,bw*13),off(0,j,bw),off(0,j+1,bw));
 }
 await sharp(headAtlas,{raw:{width:bw*13,height:bh*10,channels:4}}).webp({quality:96,alphaQuality:100,effort:4}).toFile(path.join(out,"joint-nawa-"+name+"-head.webp"));
 // Visually inspect both ends of a line using exactly the separated pieces.
 for(const [label,t] of [["start",.1],["end",2.4],["next",3.4]]){
  const pose=R.pose(name,t),img=Buffer.from(base);
  for(const [i,part] of R.parts.entries())if(i)rigid(img,w,h,layers[i],pose.bones[part]);
  const q=renderHead(texture,s,w,h,25,pose.yaw);
  for(let yy=0;yy<bh;yy++)for(let xx=0;xx<bw;xx++){const at=off(bx+xx,by+yy,w),si=off(xx,yy,bw);if(bx+xx>=w||by+yy>=h)continue;over(img,at,q.head.subarray(si,si+4));over(img,at,q.eyes.subarray(si,si+4));}
  await sharp(img,{raw:{width:w,height:h,channels:4}}).png().toFile("/tmp/nawa-jointed-"+name+"-"+label+".png");
 }
 console.log(name,"parts:",w*5,h,"head:",bw*13,bh*10);
}
(async()=>{fs.mkdirSync(out,{recursive:true});for(const [name,s] of Object.entries(R.scenes))await build(name,s);})().catch(e=>{console.error(e);process.exit(1)});
