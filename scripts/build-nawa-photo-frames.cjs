/* Produce the focus sprite from original visual references. The head is pitched through a curved-surface projection, and the grip/pen
   moves through a continuous elbow-to-wrist skinning field; the chair and desk are
   registered and locked to the first pose. The 4 source poses were rendered
   from the user's original reference (not a replacement primitive model).
   Usage: node scripts/build-nawa-photo-frames.cjs sheet.png original.png outdir */
const sharp=require('sharp');
const fs=require('fs');
const path=require('path');
const [sheet,original,out]=process.argv.slice(2);
const W=627,H=627,X=76,Y=4,CW=475,CH=619,UP=389,COLS=6,ROWS=6;
const clamp=(x,l=0,h=255)=>Math.max(l,Math.min(h,x));
const offset=(x,y,w=W)=>4*(y*w+x);
function blend(dst,di,src,si,amount=1){
 const sa=src[si+3]/255*amount;if(sa<=0)return;
 const da=dst[di+3]/255, a=sa+da*(1-sa);
 for(let c=0;c<3;c++)dst[di+c]=Math.round((src[si+c]*sa+dst[di+c]*da*(1-sa))/a);
 dst[di+3]=Math.round(a*255);
}
async function tile(i){
 const buf=await sharp(sheet).extract({left:(i%2)*W,top:Math.floor(i/2)*H,width:W,height:H}).ensureAlpha().raw().toBuffer();
 // Key only chromatic magenta. Decontaminate partially transparent edges.
 for(let j=0;j<buf.length;j+=4){
  const r=buf[j],g=buf[j+1],b=buf[j+2],mag=Math.min(r,b)-g;
  const a=1-clamp((mag-9)/246,0,1);
  if(a<=.16){buf.fill(0,j,j+4);continue;}
  if(a<.999){buf[j]=clamp((r-255*(1-a))/a);buf[j+1]=clamp(g/a);buf[j+2]=clamp((b-255*(1-a))/a);buf[j+1]=Math.min(buf[j+1],Math.max(buf[j],buf[j+2])+6);buf[j+3]=255*a;}
 }
 return buf;
}
async function shapeMask(d,w=W,h=H,feather=0){
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><path d="'+d+'" fill="white"/></svg>');
 const m=sharp(svg).ensureAlpha();return (feather?m.blur(feather):m).raw().toBuffer();
}
const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t);};
function segDist(x,y,x1,y1,x2,y2){
 const vx=x2-x1,vy=y2-y1,t=clamp(((x-x1)*vx+(y-y1)*vy)/(vx*vx+vy*vy),0,1);
 return Math.hypot(x-x1-t*vx,y-y1-t*vy);
}
function capsule(x,y,a,b,c,d,r,feather){
 return 1-smooth((segDist(x,y,a,b,c,d)-r)/feather);
}
function ellipseWeight(x,y,cx,cy,rx,ry,feather){
 return 1-smooth((Math.hypot((x-cx)/rx,(y-cy)/ry)-1)*Math.min(rx,ry)/feather);
}
// Pixel sampling in premultiplied alpha; transformed pixels replace, rather
// than overlap, the original. No ghost of a stationary pencil remains.
function sample(src,w,h,x,y){
 const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy,rgba=[0,0,0,0];
 for(let yy=0;yy<2;yy++)for(let xx=0;xx<2;xx++){
  if(ix+xx<0||ix+xx>=w||iy+yy<0||iy+yy>=h)continue;
  const p=offset(ix+xx,iy+yy,w),a=src[p+3]*(xx?fx:1-fx)*(yy?fy:1-fy);
  rgba[3]+=a;for(let k=0;k<3;k++)rgba[k]+=src[p+k]*a;
 }
 if(rgba[3]>.001)for(let k=0;k<3;k++)rgba[k]/=rgba[3];
 return rgba;
}
// A continuous local inverse skinning field. The core (including the pencil
// tip, shaft, eraser and entire grasp) is translated rigidly. Between the
// wrist and elbow it tapers smoothly to the fixed shoulder. There is no
// pasted rectangular/polygonal border, or second pose underneath the hand.
function motionWeight(i,x,y){
 if(i===3){
  const pencil=capsule(x,y,349,352,409,269,8,18);
  const hand=ellipseWeight(x,y,394,329,44,30,20);
  const sleeve=.65*capsule(x,y,420,326,446,300,14,20);
  return Math.max(pencil,hand,sleeve);
 }
 if(i===2)return Math.max(ellipseWeight(x,y,478,322,42,34,22),capsule(x,y,456,358,522,303,8,17),.7*capsule(x,y,447,275,481,314,18,22));
 if(i===1)return Math.max(ellipseWeight(x,y,398,282,43,35,21),capsule(x,y,330,365,405,274,12,18),.6*capsule(x,y,420,282,450,302,12,20));
 return Math.max(ellipseWeight(x,y,374,330,45,25,20),.6*capsule(x,y,407,326,442,303,15,17));
}
function deformArm(source,i,dx,dy){
 const dst=Buffer.from(source);
 if(Math.abs(dx)+Math.abs(dy)<.001)return dst;
 const ext=i===2?[365,223,557,388]:i===1?[290,220,487,388]:[306,225,484,388];
 for(let y=ext[1];y<ext[3];y++)for(let x=ext[0];x<ext[2];x++){
  let u=x,v=y;
  // Fixed point inversion avoids a discontinuity at the outer blend boundary.
  for(let n=0;n<6;n++){const weight=motionWeight(i,u,v);u=x-dx*weight;v=y-dy*weight;}
  if(Math.abs(u-x)+Math.abs(v-y)<.0001)continue;
  const color=sample(source,W,H,u,v),di=offset(x,y);
  for(let c=0;c<4;c++)dst[di+c]=Math.round(color[c]);
 }
 return dst;
}
// Reproject the original facial texture onto a normalized rounded head,
// with actual pitch around the horizontal axis and a small yaw toward the
// notebook. This moves both eyes downward in perspective rather than rolling
// the flat head sideways. Newly visible top-of-head uses nearby grey texture.
function projectHead(texture,pitch,yaw){
 const dst=Buffer.alloc(W*H*4);
 const px=pitch*Math.PI/180,py=yaw*Math.PI/180;
 const cp=Math.cos(px),sp=Math.sin(px),cy=Math.cos(py),sy=Math.sin(py);
 const cx=312+Math.sin(py)*4, centerY=89.5+Math.sin(px)*7,rx=63,ry=74.5;
 for(let y=9;y<178;y++)for(let x=238;x<387;x++){
  const sx=(x+.5-cx)/rx,sy0=(y+.5-centerY)/ry,rr=sx*sx+sy0*sy0;
  if(rr>1.025)continue;
  const alpha=clamp((1-Math.sqrt(rr))*Math.min(rx,ry)+.5,0,1);
  if(alpha<=0)continue;
  const nz=Math.sqrt(Math.max(0,1-rr)), x1=cy*sx-sy*nz,z1=sy*sx+cy*nz;
  let ty=cp*sy0-sp*z1,tz=sp*sy0+cp*z1,tx=x1;
  // Texture just inside the visible rim provides the missing back/top region.
  const norm=Math.hypot(tx,ty);if(norm>.955){tx*=.955/norm;ty*=.955/norm;}
  if(tz<0){const k=1-.12*clamp(-tz,0,1);tx*=k;ty*=k;}
  const color=sample(texture,268,317,134+tx*131,157+ty*153);
  // The original photo already holds the correct eyes and lighting.
  const di=offset(x,y);
  dst[di]=Math.round(color[0]);dst[di+1]=Math.round(color[1]);dst[di+2]=Math.round(color[2]);dst[di+3]=Math.round(alpha*255);
 }
 return dst;
}
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const poses=await Promise.all([0,1,2,3].map(tile));
 // Replace the facial artwork with the actual high-resolution original head,
 // rather than asking another model to invent the face. Mask the oval contour
 // and preserve the source's original light, silver-grey material and eyes.
 const originalHead=await sharp(original).extract({left:379,top:83,width:268,height:317}).ensureAlpha().raw().toBuffer();
 const origMask=await shapeMask("M134 3 C61 3 4 59 3 148 C1 229 56 311 135 314 C210 315 263 231 265 148 C266 66 217 4 134 3Z",268,317,.5);
 for(let i=3;i<originalHead.length;i+=4)originalHead[i]=origMask[i];
 // Remove previous head while preserving the neck under it.
 for(const p of poses)for(let y=0;y<161;y++)for(let x=239;x<384;x++){
   if(y<147 || (x<287||x>338))p.fill(0,offset(x,y),offset(x,y)+4);
 }
 // The original desk/chair/pants remain completely fixed between poses.
 for(let i=1;i<4;i++)poses[0].copy(poses[i],UP*W*4,UP*W*4);
 // All four reference poses are individually complete; never use an alternate
 // body pose as the backing underneath the writing hand.
 function frame(i,dx,dy,pitch,yaw=0){
  const dst=deformArm(poses[i],i,dx,dy);
  const face=projectHead(originalHead,pitch,yaw);
  for(let y=8;y<178;y++)for(let x=238;x<388;x++)blend(dst,offset(x,y),face,offset(x,y));
  return dst;
 }
 const crop=(buf,top=Y,height=CH)=>sharp(buf,{raw:{width:W,height:H,channels:4}}).extract({left:X,top,width:CW,height});
 const save=(buf,name)=>crop(buf).webp({quality:94,alphaQuality:100,effort:5}).toFile(path.join(out,name));
 const idle=frame(0,0,0,0),still=frame(3,0,0,30,5);
 await save(idle,"photo-nawa-idle.webp");await save(still,"photo-nawa-still.webp");
 // Quiet, continuous local motion within each rendered key pose: reach,
 // open the notebook, grasp the pencil, and write. Looking down starts with
 // the actual session and stays there for the full writing loop.
 const intro=[],loop=[];
 for(let k=0;k<36;k++){
  let pose,dx=0,dy=0;
  const pitch=31*smooth(k/16),yaw=5*smooth(k/16);
  if(k<6){pose=0;dx=1.5*smooth(k/5);dy=-2.3*smooth(k/5);}
  else if(k<16){pose=1;const t=(k-6)/9;dx=-2.2*(1-smooth(t));dy=2.5*(1-smooth(t));}
  else if(k<26){pose=2;const t=(k-16)/9;dx=3.1*(1-smooth(t));dy=-2.5*Math.sin(t*Math.PI);}
  else{pose=3;const t=(k-26)/9;dx=2.5*(1-smooth(t));dy=-1.8*(1-smooth(t));}
  intro.push(frame(pose,dx,dy,pitch,yaw));
 }
 for(let k=0;k<36;k++){
  const q=k/36*2*Math.PI;
  // Three small pen strokes, with the return lifted slightly. Every part of
  // the pencil shares exactly the same displacement as the fingers.
  const dx=6.5*Math.sin(q*2)+1.8*Math.sin(q);
  const dy=1.25*Math.sin(q*4)-.8*Math.max(0,Math.cos(q*2));
  loop.push(frame(3,dx,dy,30+1.7*Math.sin(q),5+1.2*Math.sin(q)));
 }
 // Store just the upper animated region (head, shoulders, hands and book).
 // The chair/desk frame below it is a single static image, and it never moves.
 const lower=Buffer.from(idle);lower.fill(0,0,UP*W*4);
 await save(lower,"photo-nawa-base.webp");
 const upperHeight=UP-Y;
 async function atlas(frames,name){
  const raw=Buffer.alloc(CW*COLS*upperHeight*ROWS*4);
  for(let k=0;k<frames.length;k++){
   const source=frames[k],x0=(k%COLS)*CW,y0=Math.floor(k/COLS)*upperHeight;
   for(let y=0;y<upperHeight;y++)source.copy(raw,offset(x0,y0+y,CW*COLS),offset(X,Y+y),offset(X,Y+y)+CW*4);
  }
  await sharp(raw,{raw:{width:CW*COLS,height:upperHeight*ROWS,channels:4}}).webp({quality:91,alphaQuality:100,effort:5}).toFile(path.join(out,name));
 }
 await Promise.all([atlas(intro,"photo-nawa-intro.webp"),atlas(loop,"photo-nawa-loop.webp")]);
 for(const [n,f] of [["idle",idle],["opening",intro[10]],["grab",intro[20]],["writing",loop[4]],["writing2",loop[20]]]){
  await crop(f).png().toFile("/tmp/nawa-"+n+"-preview.png");
 }
 console.log("HD focus asset generation done",CW,CH,upperHeight);
}
main().catch(e=>{console.error(e);process.exit(1)});
