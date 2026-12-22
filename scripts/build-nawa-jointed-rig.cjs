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
const accessories={
 study:{
  steth:[["M76 122Q69 133 71 159",5.5],["M66 175Q64 156 76 156Q88 155 86 174",5.5],["M67 174Q67 190 72 196Q77 200 85 197",2.8],["M86 174Q87 187 82 196",2.6],["M68 196L64 195",5.0],["M124 130Q137 143 142 171",5.5]],
  supportUpperArm:"M131 137Q146 140 157 153L175 184Q181 196 176 207L162 215Q151 205 147 188L139 159Z",
  supportForearm:"M162 188Q179 185 196 201Q207 206 211 218L199 230Q185 230 171 222Q160 212 158 200Z",
  supportHand:"M179 212Q187 205 197 209Q209 213 214 222Q218 230 210 231L182 226Q175 222 179 212Z",
  supportThumb:"M179 216Q182 210 188 211L191 216Q188 222 183 224Q177 222 179 216Z",
  supportFingers:"M194 215Q204 215 212 222Q216 233 208 231L192 228Q190 224 194 215Z"
 },
 forest:{
  steth:[["M78 133Q71 145 73 165",6.0],["M64 182Q61 164 73 164Q87 163 86 182",6.0],["M64 182Q65 198 73 207Q79 211 85 205",2.9],["M86 182Q87 198 79 207",2.7],["M84 206L89 204",5.2],["M132 133Q148 148 157 178",5.9]],
  supportUpperArm:"M139 139Q154 143 169 159Q188 178 202 204Q209 217 199 230L183 234Q173 214 165 193L152 165Z",
  supportForearm:"M180 211Q194 205 207 216Q214 235 200 248Q194 257 180 257L166 244Q166 226 180 211Z",
  supportHand:"M164 236Q174 229 184 236Q198 244 193 255Q189 265 178 269Q166 271 160 262L166 253Q158 254 153 250Q153 242 164 236Z",
  supportThumb:"M155 244Q159 235 169 234Q176 236 177 243Q173 251 162 251Q155 250 155 244Z",
  supportFingers:"M182 249Q192 248 192 256Q189 265 179 268Q170 270 164 265L171 259Q179 257 182 249Z"
 },
 mountains:{
  steth:[["M69 121Q62 133 63 151",5.2],["M56 166Q53 150 64 150Q75 149 75 166",5.6],["M56 166Q57 177 63 185Q67 188 72 183",2.6],["M75 166Q74 178 69 185",2.7],["M116 123Q127 136 132 160",5.3]],
  supportUpperArm:"M119 125Q134 129 148 145Q163 164 175 188Q181 202 170 213L156 218Q149 198 139 179L128 147Z",
  supportForearm:"M151 195Q165 189 175 199Q182 214 171 230Q165 240 151 237L138 224Q141 205 151 195Z",
  supportHand:"M137 211Q147 207 156 212Q169 220 164 231Q160 242 150 245Q140 246 136 240L143 233Q135 234 130 229Q129 219 137 211Z",
  supportThumb:"M131 221Q135 212 143 211Q151 211 151 219Q148 227 138 230Q130 230 131 221Z",
  supportFingers:"M153 226Q161 224 164 231Q159 242 150 245Q141 246 137 241L145 236Q151 233 153 226Z"
 },
 coast:{
  steth:[["M66 118Q60 131 61 149",5.3],["M53 162Q50 147 61 147Q72 146 73 161",5.5],["M54 161Q52 174 60 181Q65 184 71 181",2.6],["M73 161Q74 174 69 181",2.6],["M69 181L73 180",4.8],["M111 119Q123 133 127 160",5.2]],
  supportUpperArm:"M116 126Q129 132 143 146Q157 167 170 187Q177 201 167 211L154 216Q144 199 135 178L125 148Z",
  supportForearm:"M146 192Q160 187 171 199Q179 215 165 229Q156 238 143 236L132 223Q137 205 146 192Z",
  supportHand:"M130 209Q139 205 149 212Q160 219 155 230Q150 241 140 244Q130 245 125 238L134 232Q126 234 123 229Q120 219 130 209Z",
  supportThumb:"M123 220Q127 211 136 209Q144 211 144 219Q141 227 132 230Q123 230 123 220Z",
  supportFingers:"M143 225Q153 223 155 230Q151 241 141 244Q130 245 125 239L134 234Q141 232 143 225Z"
 },
 classic:{
  steth:[["M197 153Q183 170 183 200",8.4],["M171 229Q166 201 184 200Q203 197 204 226",9.0],["M172 226Q173 250 186 272Q195 284 208 278",4.5],["M203 225Q204 256 193 273Q184 283 173 284",4.5],["M172 285L176 284",7.5],["M207 279L211 277",7.1],["M271 154Q288 179 291 213L292 253",8.8],["M292 255L292 266",24.5]],
  supportUpperArm:"M164 166Q141 171 124 198L103 252Q91 275 93 298Q95 315 112 327L132 312Q143 287 150 262L158 212L176 175Z",
  supportForearm:"M99 277Q109 274 124 292L147 307Q153 324 140 342Q124 350 108 338Q89 325 91 306Z",
  supportHand:"M116 317Q128 310 143 309Q160 313 175 325Q190 338 184 349Q175 355 161 350Q146 358 133 350Q116 347 114 335Z",
  supportThumb:"M122 320Q132 311 143 311Q156 314 151 324Q144 335 132 337Q119 334 122 320Z",
  supportFingers:"M149 328Q164 321 176 329Q190 341 182 350Q174 355 158 353Q144 355 138 347Q141 339 149 328Z"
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
async function strokeMask(lines,w,h){
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">'+lines.map(([d,width])=>'<path d="'+d+'" stroke="white" fill="none" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round"/>').join("")+'</svg>');
 const buff=await sharp(svg).ensureAlpha().blur(.45).raw().toBuffer();
 return Uint8Array.from({length:w*h},(_,i)=>buff[i*4+3]);
}
function subtractMask(a,b){for(let i=0;i<a.length;i++)a[i]=Math.round(a[i]*(1-b[i]/255));return a;}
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
// Preserve the original photographed outline, eye highlights and neck alignment.
function renderHead(texture,s,w,h,pitch,yaw){
 const [bx,by,bw,bh]=s.headBox,[cx,cy,rx,ry]=s.head;
 const head=Buffer.alloc(bw*bh*4),eyes=Buffer.alloc(head.length);
 const rest=cl(1-pitch/25),angle=rest*.045,cs=Math.cos(angle),sn=Math.sin(angle);
 for(let y=0;y<bh;y++)for(let x=0;x<bw;x++){
  const dx=x+bx-cx,dy=y+by-cy-ry;
  const xx=cx+dx*cs+dy*sn,yy=cy+ry-dx*sn+dy*cs;
  const i=off(x,y,bw),mask=sample(texture.cut,w,h,xx,yy)[3];
  if(mask<1)continue;
  const q=sample(texture.clean,w,h,xx,yy);
  for(let k=0;k<3;k++)head[i+k]=q[k];
  head[i+3]=mask;
  const eye=sample(texture.eye,w,h,xx-yaw*.22,yy+rest*ry*.15);
  for(let k=0;k<4;k++)eyes[i+k]=eye[k];
 }
 return {head,eyes};
}
function rigid(dst,w,h,src,bone){
 const [ox,oy]=bone.origin,[tx,ty]=bone.translation,c=Math.cos(bone.angle),s=Math.sin(bone.angle);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dx=x-ox-tx,dy=y-oy-ty,px=ox+c*dx+s*dy,py=oy-s*dx+c*dy;
  if(px<0||px>=w-1||py<0||py>=h-1)continue;
  const q=sample(src,w,h,px,py);if(q[3]>.1)over(dst,off(x,y,w),q);
 }
}
// Photographic paper flap projected around its stationary spine. Texture is
// sampled from the book itself. The same geometric coordinates define every
// frame, so the sheet does not scale or drag anything on the chest.
const PAGE_COLS=8,PAGE_ROWS=6,PAGE_FRAMES=PAGE_COLS*PAGE_ROWS;
function pageFlap(source,s,w,h,progress){
 const patch=Buffer.alloc(w*h*4);
 if(progress<=.001||progress>=.999)return patch;
 const [a,b,c,d,e,f]=s.page;
 const theta=Math.PI*smooth((progress-.065)/.87),co=Math.cos(theta),si=Math.sin(theta);
 const fade=smooth(progress/.085)*smooth((1-progress)/.12);
 const side=Math.sign(c[0]-a[0])||1;
 // The page keeps its fixed hinge edge and curls towards the viewer.
 const span=Math.hypot(c[0]-a[0],c[1]-a[1]),rise=Math.min(18,span*.25);
 const bilinear=(u,v)=>[(a[0]*(1-v)+b[0]*v)*(1-u)+(c[0]*(1-v)+d[0]*v)*u,(a[1]*(1-v)+b[1]*v)*(1-u)+(c[1]*(1-v)+d[1]*v)*u];
 const project=(u,v)=>{
  const h0=[a[0]*(1-v)+b[0]*v,a[1]*(1-v)+b[1]*v],q=bilinear(u,v);
  // The outer corner leads the bound edge, retaining curvature edge-on.
  const phi=theta+si*(.40*(u-.52)+.13*(.5-v));
  const c0=Math.cos(phi),s0=Math.sin(phi);
  const to=c0>=0?[q[0],q[1]]:h0.map((p,k)=>p+u*(e[k]*(1-v)+f[k]*v-p));
  return {x:h0[0]+(to[0]-h0[0])*Math.abs(c0)+side*s0*u*(1-u)*3,y:h0[1]+(to[1]-h0[1])*Math.abs(c0)-rise*s0*u+1.5*Math.sin(u*Math.PI)*s0,u,v};
 };
 // Derive a single paper tone from the lit interior; discard pixels from
 // the hand, ink, book cover and surrounding environment. The ruled texture
 // remains attached to the sheet as it turns.
 const samples=[];
 for(let v=.30;v<.82;v+=.06)for(let u=.22;u<.72;u+=.06){
  const pos=bilinear(u,v),q=sample(source,w,h,pos[0],pos[1]);
  if(q[0]>155&&q[0]>=q[2]&&Math.abs(q[0]-q[1])<42&&q[3]>245)samples.push(q);
 }
 const paper=samples.length>3?[0,1,2].map(k=>samples.map(q=>q[k]).sort((a,b)=>a-b)[Math.floor(samples.length*.63)]):[222,211,188];
 function color(u,v){
  const shade=.89+.11*Math.abs(co)+.045*Math.sin(Math.PI*u)-.06*Math.exp(-u*15);
  const ruled=Math.abs(v*6-Math.round(v*6))<.09&&u>.09&&u<.92?.94:1;
  const edge=(u>.985||v>.986||v<.014)?.92:1;
  return [...paper.map(q=>Math.round(cl(q*shade*edge*ruled,0,255))),Math.round(255*fade)];
 }
 const G=12,SS=2,ww=w*SS,hh=h*SS,high=Buffer.alloc(ww*hh*4);
 function raster(A,B,C){
  const den=(B.y-C.y)*(A.x-C.x)+(C.x-B.x)*(A.y-C.y);if(Math.abs(den)<.0001)return;
  for(let y=Math.max(0,Math.floor(Math.min(A.y,B.y,C.y)*SS));y<Math.min(hh,Math.ceil(Math.max(A.y,B.y,C.y)*SS));y++)for(let x=Math.max(0,Math.floor(Math.min(A.x,B.x,C.x)*SS));x<Math.min(ww,Math.ceil(Math.max(A.x,B.x,C.x)*SS));x++){
   const xx=(x+.5)/SS,yy=(y+.5)/SS,u=((B.y-C.y)*(xx-C.x)+(C.x-B.x)*(yy-C.y))/den,v=((C.y-A.y)*(xx-C.x)+(A.x-C.x)*(yy-C.y))/den,z=1-u-v;
   if(u<-.0001||v<-.0001||z<-.0001)continue;const q=color(u*A.u+v*B.u+z*C.u,u*A.v+v*B.v+z*C.v),i=off(x,y,ww);for(let k=0;k<4;k++)high[i+k]=q[k];
  }
 }
 for(let v=0;v<G;v++)for(let u=0;u<G;u++){const A=project(u/G,v/G),B=project((u+1)/G,v/G),C=project((u+1)/G,(v+1)/G),D=project(u/G,(v+1)/G);raster(A,B,C);raster(A,C,D);}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  let alpha=0,colors=[0,0,0];
  for(let j=0;j<SS;j++)for(let i=0;i<SS;i++){const n=off(x*SS+i,y*SS+j,ww),a=high[n+3];alpha+=a;for(let k=0;k<3;k++)colors[k]+=high[n+k]*a;}
  if(alpha){const n=off(x,y,w);for(let k=0;k<3;k++)patch[n+k]=Math.round(colors[k]/alpha);patch[n+3]=Math.round(alpha/(SS*SS));}
 }
 return patch;
}
async function build(name,s){
 const [x,y,w,h]=s.crop,[bx,by,bw,bh]=s.headBox,classic=name==="classic";
 const source=await sharp(path.join(srcDir,classic?"photo-nawa-still.webp":name==="study"?"wide-study-medical.webp":"wide-"+name+".webp")).extract({left:x,top:y,width:w,height:h}).ensureAlpha().raw().toBuffer();
 const p=paths[name],headMask=await pathMask(p.oldHead,w,h,.85,5.7);
 const [upper,fore,hand]=await Promise.all(["upperArm","forearm","hand"].map(n=>pathMask(p[n],w,h,.6)));
 const ac=accessories[name];
 const [su,sf,sh,thumb,fingers]=await Promise.all(["supportUpperArm","supportForearm","supportHand","supportThumb","supportFingers"].map(n=>pathMask(ac[n],w,h,.55)));
 const pen=lineMask(w,h,s.pen,s.tip,classic?4:2.8);
 // The eraser is wider than the shaft; include its full photographic outline.
 for(let y=Math.max(0,Math.floor(s.pen[1]-6));y<Math.min(h,s.pen[1]+7);y++)for(let x=Math.max(0,Math.floor(s.pen[0]-6));x<Math.min(w,s.pen[0]+7);x++){
  const v=cl((classic?5:3.6)+.65-Math.hypot(x-s.pen[0],y-s.pen[1]));
  pen[y*w+x]=Math.max(pen[y*w+x],Math.round(v*255));
 }
 // The pencil occludes the bottom of the chestpiece in some photographs.
 // Subtract its visible silhouette from the independent prop so there can
 // never be a second eraser or shaft stuck to the stethoscope.
 const trace=await strokeMask(ac.steth,w,h);
 // Conservative edge guard ensures that a slim dark rim cannot survive
 // in a sleeve even if the photo's antialiased tube is slightly off-axis.
 const steth=expand(trace,w,h,classic?3:2);
 subtractMask(steth,expand(pen,w,h,1));subtractMask(steth,headMask);
 // Remove ALL stethoscope pixels from the photographic source BEFORE making
 // either arm. The complete fixed prop is rendered after the moving limbs.
 const clean=inpaint(source,w,h,expand(steth,w,h,1),60);
 const writingOcclusion=maxMasks([hand,pen]);subtractMask(upper,writingOcclusion);subtractMask(fore,writingOcclusion);subtractMask(hand,pen);
 // Preserve the notebook edge under the palm. Only the fingers sitting on
 // top of the paper can move over it, never the book cover or its trim.
 const [spine,foot,far,near]=s.page;
 const paperMask=await pathMask("M"+[spine,far,near,foot].map(pt=>pt.join(" ")).join("L")+"Z",w,h,.5,1);
 if(!classic&&name!=="study"){
  for(let i=0;i<paperMask.length;i++){
   const j=4*i;
   if(source[j]-source[j+2]>12&&source[j]>125){
    for(const m of [su,sf,sh,thumb,fingers])m[i]=Math.round(m[i]*(1-paperMask[i]/255));
   }
  }
 }
 const supportOcclusion=maxMasks([sh,thumb,fingers]);
 subtractMask(su,supportOcclusion);subtractMask(sf,supportOcclusion);
 subtractMask(sh,maxMasks([thumb,fingers]));
 subtractMask(thumb,fingers);
 // Keep the prop mask out of the photographic upper/fabric layers as an
 // extra guard, even though their pixels now come from the cleaned coat.
 const masks=[upper,fore,hand,pen,su,sf,sh,thumb,fingers];
 // Keep the shoulder and collar fixed. Blend the lower sleeve into the
 // rotating upper arm over a band of plain fabric.
 if(name==="study")for(let i=0;i<upper.length;i++){
  const y=Math.floor(i/w);
  upper[i]=Math.round(upper[i]*smooth((y-162)/28));
  su[i]=Math.round(su[i]*smooth((y-158)/25));
 }
 const moving=maxMasks(masks);
 let base=inpaint(clean,w,h,expand(moving,w,h,1),38);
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

 if(name==="study")for(let i=0;i<upper.length;i++){
  const y=Math.floor(i/w);
  if(y<146||y>190)continue;
  const a=1-smooth((y-165)/24);
  for(let k=0;k<4;k++)base[i*4+k]=Math.round(base[i*4+k]*(1-a)+clean[i*4+k]*a);
 }
 const layers=[base,...masks.map(m=>layer(clean,m)),layer(source,steth)];
 const cols=R.parts.length,sheet=Buffer.alloc(w*cols*h*4);
 for(let i=0;i<layers.length;i++)for(let j=0;j<h;j++)layers[i].copy(sheet,off(i*w,j,w*cols),off(0,j,w),off(0,j+1,w));
 await sharp(sheet,{raw:{width:w*cols,height:h,channels:4}}).webp({lossless:true,effort:4}).toFile(path.join(out,"joint-nawa-"+name+"-parts.webp"));
 const portrait=await pathMask(p.oldHead,w,h,.6);
 const outside=expand(portrait.map(a=>255-a),w,h,1);
 for(let i=0;i<portrait.length;i++)portrait[i]=255-outside[i];
 const eyeMask=new Uint8Array(w*h);
 for(const [cx,cy,rx,ry] of s.eyes)for(let yy=cy-ry-3;yy<=cy+ry+3;yy++)for(let xx=cx-rx-3;xx<=cx+rx+3;xx++){
  const i=yy*w+xx,brightness=Math.min(...source.subarray(i*4,i*4+3));
  if(Math.hypot((xx-cx)/rx,(yy-cy)/ry)<1.23)eyeMask[i]=Math.round(255*cl((brightness-200)/34));
 }
 const texture={cut:layer(source,portrait),clean:inpaint(source,w,h,expand(eyeMask,w,h,2),65),eye:layer(source,eyeMask)};
 const headAtlas=process.env.NAWA_PARTS_ONLY?null:Buffer.alloc(bw*13*bh*10*4);
 if(headAtlas){
 for(let yidx=0;yidx<5;yidx++)for(let pitch=0;pitch<13;pitch++){
  const res=renderHead(texture,s,w,h,pitch*2.5,yidx*2-4);
  for(const [data,row] of [[res.head,yidx],[res.eyes,yidx+5]])for(let j=0;j<bh;j++)data.copy(headAtlas,off(pitch*bw,row*bh+j,bw*13),off(0,j,bw),off(0,j+1,bw));
 }
 await sharp(headAtlas,{raw:{width:bw*13,height:bh*10,channels:4}}).webp({quality:96,alphaQuality:100,effort:4}).toFile(path.join(out,"joint-nawa-"+name+"-head.webp"));}
 await sharp(layers[layers.length-1],{raw:{width:w,height:h,channels:4}}).png().toFile("/tmp/nawa-v9-steth-"+name+".png");
 const pageAtlas=Buffer.alloc(w*PAGE_COLS*h*PAGE_ROWS*4);
 for(let k=0;k<PAGE_FRAMES;k++){
  const flap=pageFlap(source,s,w,h,k/(PAGE_FRAMES-1));
  for(let row=0;row<h;row++)flap.copy(pageAtlas,off(k%PAGE_COLS*w,Math.floor(k/PAGE_COLS)*h+row,w*PAGE_COLS),off(0,row,w),off(0,row+1,w));
 }
 await sharp(pageAtlas,{raw:{width:w*PAGE_COLS,height:h*PAGE_ROWS,channels:4}}).webp({quality:95,alphaQuality:100,effort:4}).toFile(path.join(out,"joint-nawa-"+name+"-page.webp"));
 // Visually inspect both ends of a line using exactly the separated pieces.
 for(const [label,t] of [["start",.1],["end",2.4],["page",10.05],["flip",10.72],["mid",10.525],["land",11.04]]){
  const pose=R.pose(name,t),img=Buffer.from(base);
  // Render the page over the book but underneath both independent hands.
  const flap=pageFlap(source,s,w,h,pose.pageProgress);
  for(let i=0;i<w*h;i++)over(img,i*4,flap.subarray(i*4,i*4+4));
  for(const [i,part] of R.parts.entries())if(i)rigid(img,w,h,layers[i],pose.bones[part]||{origin:[0,0],translation:[0,0],angle:0});
  const q=renderHead(texture,s,w,h,25,pose.yaw);
  for(let yy=0;yy<bh;yy++)for(let xx=0;xx<bw;xx++){const at=off(bx+xx,by+yy,w),si=off(xx,yy,bw);if(bx+xx>=w||by+yy>=h)continue;over(img,at,q.head.subarray(si,si+4));over(img,at,q.eyes.subarray(si,si+4));}
  await sharp(img,{raw:{width:w,height:h,channels:4}}).png().toFile("/tmp/nawa-jointed-"+name+"-"+label+".png");
 }
 console.log(name,"parts:",w*R.parts.length,h,"head:",bw*13,bh*10);
}
(async()=>{fs.mkdirSync(out,{recursive:true});for(const [name,s] of Object.entries(R.scenes))await build(name,s);})().catch(e=>{console.error(e);process.exit(1)});
