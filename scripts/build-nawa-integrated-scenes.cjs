/* Generate registered local animation patches from the original, complete
   photoreal focus scenes. The image itself stays fixed: only the face texture
   and the writing wrist/pen are reprojected. A continuous inverse skinning
   field moves the complete grip and pencil together, without a pasted hand.
   Each scene has its own measured joint geometry and real seating position. */
const sharp=require('sharp');
const path=require('node:path');
const fs=require('node:fs');
const dir=process.argv[2]||'assets/focus-scenes';
const out=process.argv[3]||dir;
const scenes={
 // crop x,y,w,h; head cx,cy,rx,ry; eraser x,y; tip x,y; grip cx,cy,rx,ry; elbow x,y
 study:{crop:[346,465,220,278], head:[108,69,49,51],pen:[82,190,113,235],grip:[87,223,22,15],elbow:[44,211]},
 forest:{crop:[345,450,230,295],head:[101,69,52,55],pen:[65,204,107,260],grip:[81,243,23,17],elbow:[39,228]},
 mountains:{crop:[316,475,210,270],head:[94,67,48,52],pen:[61,183,91,226],grip:[69,215,21,14],elbow:[37,195]},
 coast:{crop:[335,482,205,265],head:[88,83,41,46],pen:[57,182,90,225],grip:[68,213,21,14],elbow:[36,195]},
};
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const smooth=v=>{v=clamp(v);return v*v*(3-2*v)};
const off=(x,y,w)=>4*(y*w+x);
function capsule(x,y,x1,y1,x2,y2,r,f){
 const vx=x2-x1,vy=y2-y1,t=clamp(((x-x1)*vx+(y-y1)*vy)/(vx*vx+vy*vy));
 return 1-smooth((Math.hypot(x-x1-t*vx,y-y1-t*vy)-r)/f);
}
function ellipse(x,y,cx,cy,rx,ry,f){
 return 1-smooth((Math.hypot((x-cx)/rx,(y-cy)/ry)-1)*Math.min(rx,ry)/f);
}
function sample(src,w,h,x,y){
 x=clamp(x,0,w-1.001);y=clamp(y,0,h-1.001);
 const a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b,px=[0,0,0];
 for(let j=0;j<2;j++)for(let i=0;i<2;i++)for(let k=0;k<3;k++)px[k]+=src[off(a+i,b+j,w)+k]*(i?u:1-u)*(j?v:1-v);
 return px;
}
function armWeight(s,x,y){
 const [ex,ey,tx,ty]=s.pen,[cx,cy,rx,ry]=s.grip,[elx,ely]=s.elbow;
 return Math.max(capsule(x,y,ex,ey,tx,ty,5,10),ellipse(x,y,cx,cy,rx,ry,12),.55*capsule(x,y,cx-6,cy,elx,ely,8,12));
}
function frame(src,s,dx,dy,pitch,yaw){
 const [, ,w,h]=s.crop,[cx,cy,rx,ry]=s.head,patch=Buffer.alloc(w*h*4);
 const p=pitch*Math.PI/180,a=yaw*Math.PI/180;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   let u=x,v=y,weight=armWeight(s,x,y);
   if(weight>0){
     // Iteratively solve for the source skin coordinates. Rigid inner region
     // includes the entire pencil, from eraser to its writing tip.
     for(let i=0;i<7;i++){const k=armWeight(s,u,v);u=x-dx*k;v=y-dy*k;}
   }
   const nx=(x-cx)/rx,ny=(y-cy)/ry,r=Math.hypot(nx,ny);
   if(r<.96){
     // Pitch and yaw on a rounded head, preserving exact contour and lighting.
     // The fade at the inside rim prevents any background pixels being pulled.
     const z=Math.sqrt(Math.max(0,1-r*r)),rim=1-smooth((r-.68)/.28);
     const sx=Math.cos(a)*nx-Math.sin(a)*z;
     const sy=Math.cos(p)*ny-Math.sin(p)*(Math.sin(a)*nx+Math.cos(a)*z);
     u=x+(sx-nx)*rx*rim;v=y+(sy-ny)*ry*rim;
   }
   const d=Math.hypot(u-x,v-y);
   if(d<.025)continue;
   const q=sample(src,w,h,u,v),at=off(x,y,w);
   for(let k=0;k<3;k++)patch[at+k]=Math.round(q[k]);
   // These are replacement pixels sampled from the *same* scene; only the
   // outermost subpixel displacement is softened, no edge from another pose.
   patch[at+3]=Math.round(255*smooth(d/.7));
 }
 return patch;
}
async function build(name,s){
 const [x,y,w,h]=s.crop;
 const source=await sharp(path.join(dir,'wide-'+name+'.webp')).extract({left:x,top:y,width:w,height:h}).ensureAlpha().raw().toBuffer();
 const idle=frame(source,s,0,-6,-11,0),still=frame(source,s,0,0,4,-1);
 const save=(buf,p)=>sharp(buf,{raw:{width:w,height:h,channels:4}}).webp({quality:94,alphaQuality:100,effort:5}).toFile(path.join(out,'scene-nawa-'+name+'-'+p+'.webp'));
 await Promise.all([save(idle,'idle'),save(still,'still')]);
 const atlas=async(phase)=>{
  const raw=Buffer.alloc(w*6*h*6*4);
  for(let k=0;k<36;k++){
   let dx,dy,pitch,yaw;
   if(phase==='intro'){
    const t=smooth(k/35);dx=-1.4*Math.sin(Math.PI*t);dy=-6*(1-t);pitch=-11+15*t;yaw=-t;
   }else{
    const q=2*Math.PI*k/36;dx=4.9*Math.sin(2*q)+1.1*Math.sin(q);dy=1.1*Math.sin(q*4)-.6*Math.max(0,Math.cos(q*2));pitch=4+1.8*Math.sin(q);yaw=-1+.8*Math.sin(q);
   }
   const patch=frame(source,s,dx,dy,pitch,yaw);
   for(let row=0;row<h;row++){const dest=off(k%6*w,Math.floor(k/6)*h+row,w*6);patch.copy(raw,dest,off(0,row,w),off(0,row+1,w));}
   if(k===8&&phase==='loop'){
    await sharp(source,{raw:{width:w,height:h,channels:4}}).composite([{input:patch,raw:{width:w,height:h,channels:4}}]).png().toFile('/tmp/nawa-integrated-'+name+'.png');
   }
  }
  await sharp(raw,{raw:{width:w*6,height:h*6,channels:4}}).webp({quality:94,alphaQuality:100,effort:5}).toFile(path.join(out,'scene-nawa-'+name+'-'+phase+'.webp'));
 };
 await Promise.all([atlas('intro'),atlas('loop')]);
 console.log(name,s.crop);
}
(async()=>{fs.mkdirSync(out,{recursive:true});await Promise.all(Object.entries(scenes).map(([n,s])=>build(n,s)));})().catch(e=>{console.error(e);process.exit(1)});
