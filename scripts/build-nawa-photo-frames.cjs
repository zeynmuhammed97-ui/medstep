/* Produce the focus sprite from original visual references. No whole-image
   scaling, squash, or optical flow. The head and the forearm/hand/book regions
   are transformed independently around fixed pivots; the chair and desk are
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
function drawRigid(dst,src,px,py,deg,dx=0,dy=0,bounds=[0,0,W,H]){
 const a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
 const [x0,y0,x1,y1]=bounds;
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
  const tx=x-px-dx,ty=y-py-dy;
  const u=px+c*tx+s*ty,v=py-s*tx+c*ty;
  const ux=Math.floor(u),vy=Math.floor(v),fx=u-ux,fy=v-vy;
  if(ux<0||ux>=W-1||vy<0||vy>=H-1)continue;
  const rgb=[0,0,0,0];
  // Bilinear sampling in premultiplied alpha avoids dark edges on cutouts.
  for(let yy=0;yy<2;yy++)for(let xx=0;xx<2;xx++){
   const q=offset(ux+xx,vy+yy),weight=(xx?fx:1-fx)*(yy?fy:1-fy),alpha=src[q+3]*weight;
   rgb[3]+=alpha;for(let k=0;k<3;k++)rgb[k]+=src[q+k]*alpha;
  }
  if(rgb[3]<.25)continue;
  for(let k=0;k<3;k++)rgb[k]/=rgb[3];
  blend(dst,offset(x,y),rgb,0);
 }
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
 const headSmall=await sharp(originalHead,{raw:{width:268,height:317,channels:4}}).resize(126,149,{fit:"fill"}).raw().toBuffer();
 const head=Buffer.alloc(W*H*4);
 for(let y=0;y<149;y++)for(let x=0;x<126;x++)headSmall.copy(head,offset(x+249,y+15),offset(x,y,126),offset(x,y,126)+4);
 // Remove previous head while preserving the neck under it.
 for(const p of poses)for(let y=0;y<161;y++)for(let x=239;x<384;x++){
   if(y<147 || (x<287||x>338))p.fill(0,offset(x,y),offset(x,y)+4);
 }
 // The original desk/chair/pants remain completely fixed between poses.
 for(let i=1;i<4;i++)poses[0].copy(poses[i],UP*W*4,UP*W*4);
 // Forearm, hand and, in the opening pose, gripped cover are separate cutout
 // layers. The other pose provides the small revealed area behind the limb.
 const masks=[
  "M421 280 Q454 288 456 312 Q454 341 425 348 L391 353 L336 355 L324 342 L327 323 L358 309 L398 294 Z",
  "M425 252 Q451 258 466 283 L460 314 L435 331 L409 342 L363 371 L283 373 L278 356 L342 341 L366 309 L376 272 Z",
  "M416 244 Q444 242 457 264 L479 282 L510 296 L527 296 L528 321 L520 346 L495 362 L455 369 L446 349 L416 318 L400 291 Z",
  "M416 273 L443 285 Q458 296 457 317 Q453 336 435 344 L414 348 L389 353 L361 350 L350 343 L351 329 L367 312 L380 296 L403 267 L414 269 Z"
 ];
 const pivot=[[438,306],[328,364],[426,275],[440,307]];
 const alts=[3,0,3,2],parts=[],bases=[];
 for(let i=0;i<4;i++){
  const mask=await shapeMask(masks[i],W,H,.7);
  const part=Buffer.from(poses[i]),base=Buffer.from(poses[i]);
  for(let j=0;j<part.length;j+=4){
   const a=mask[j+3]/255;
   part[j+3]=Math.round(part[j+3]*a);
   if(a>0){
    const alt=poses[alts[i]];
    // A layer's backing is taken from an actual different pose. Preserve the
    // lower furniture and only replace pixels inside the articulated region.
    for(let k=0;k<4;k++)base[j+k]=Math.round(base[j+k]*(1-a)+alt[j+k]*a);
   }
  }
  parts.push(part);bases.push(base);
 }
 function frame(i,angle,headAngle,dx=0,dy=0){
  const dst=Buffer.from(Math.abs(angle)<.01&&!dx&&!dy?poses[i]:bases[i]);
  if(Math.abs(angle)>=.01||dx||dy)drawRigid(dst,parts[i],...pivot[i],angle,dx,dy,[245,225,555,389]);
  drawRigid(dst,head,312,154,headAngle,0,0,[230,0,395,180]);
  return dst;
 }
 const crop=(buf,top=Y,height=CH)=>sharp(buf,{raw:{width:W,height:H,channels:4}}).extract({left:X,top,width:CW,height});
 const save=(buf,name)=>crop(buf).webp({quality:94,alphaQuality:100,effort:5}).toFile(path.join(out,name));
 const idle=frame(0,0,0),still=frame(3,0,0);
 await save(idle,"photo-nawa-idle.webp");await save(still,"photo-nawa-still.webp");
 // The first six frames lift the resting hand, the next ten articulate the
 // open cover, the next eight reach and grasp the pencil, then writing begins.
 const intro=[],loop=[];
 for(let k=0;k<36;k++){
  let pose,angle,headAngle,dx=0;
  if(k<6){pose=0;angle=-3*Math.sin(k/5*Math.PI/2);headAngle=-1.5*k/5;}
  else if(k<16){pose=1;const t=(k-6)/9;angle=-2.4*Math.cos(t*Math.PI/2);headAngle=-1.5+2*t;}
  else if(k<26){pose=2;const t=(k-16)/9;angle=2.6*Math.cos(t*Math.PI/2);headAngle=.5-2*t;dx=2*Math.sin(t*Math.PI);}
  else{pose=3;const t=(k-26)/9;angle=-3*(1-t);headAngle=-1.5*(1-t);}
  intro.push(frame(pose,angle,headAngle,dx));
 }
 for(let k=0;k<36;k++){
  const q=k/36*2*Math.PI,stroke=3.4*Math.sin(q*3)+.85*Math.sin(q);
  loop.push(frame(3,stroke,-1.8*Math.sin(q),1.2*Math.sin(q*3)));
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
