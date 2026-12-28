// Bounded dark connected components. Look for minus and equals anchors,
// then keep the complete following label, never just the first digit.
export function numericRegions(rgba,w,h){
  if(w*h>1800000||w<80||h<32||rgba.length!==4*w*h)return [];
  const mask=new Uint8Array(w*h),queue=new Int32Array(w*h),boxes=[];
  for(let i=0;i<mask.length;i++){
    const j=i*4;
    mask[i]=rgba[j+3]>180&&Math.max(rgba[j],rgba[j+1],rgba[j+2])<110?1:0;
  }
  for(let i=0;i<mask.length;i++)if(mask[i]){
    let x=i%w,y=Math.floor(i/w),r=x,b=y,k=1;
    mask[i]=0;queue[0]=i;
    for(let j=0;j<k;j++){
      const at=queue[j],cx=at%w,cy=Math.floor(at/w);
      x=Math.min(x,cx);r=Math.max(r,cx);y=Math.min(y,cy);b=Math.max(b,cy);
      for(let v=Math.max(0,cy-1);v<=Math.min(h-1,cy+1);v++)
        for(let u=Math.max(0,cx-1);u<=Math.min(w-1,cx+1);u++){
          const pos=v*w+u;if(mask[pos]){mask[pos]=0;queue[k++]=pos;}
        }
    }
    if(k>=4&&r-x<120&&b-y<100)boxes.push({x,y,r:r+1,b:b+1,w:r-x+1,h:b-y+1});
    if(boxes.length>2500)return [];
  }
  boxes.sort((a,b)=>a.x-b.x);
  const bars=boxes.filter(a=>a.w>=6&&a.w<=52&&a.w>=3*a.h);
  const out=[];
  for(const a of bars){
    const pair=bars.find(b=>b!==a&&Math.abs(b.x-a.x)<=2&&Math.abs(b.w-a.w)<=2&&Math.abs(a.y-b.y)<a.w*.7);
    if(pair&&pair.y<a.y)continue;
    const mid=a.y+a.h/2;
    const first=boxes.find(t=>t.x>=a.r&&t.x-a.r<=a.w*(pair?1.4:.65)&&t.y<mid&&t.b>mid&&
      t.h>=Math.max(9,a.w*.85)&&t.h<=a.w*3&&t.w<t.h*1.2);
    if(!first)continue;
    let right=first.r,top=first.y,bottom=first.b;
    for(const t of boxes){
      if(t===first||t.x<first.x||t.y>=first.b||t.b<=first.y||t.h>first.h*1.5)continue;
      if(t.x-right>first.h*.4)break;
      right=Math.max(right,t.r);top=Math.min(top,t.y);bottom=Math.max(bottom,t.b);
    }
    if(top<2||bottom>=h-1||right>=w-1||a.x<2||right-a.x>first.h*7)continue;
    out.push({x:a.x-2,y:top-2,w:right-a.x+4,h:bottom-top+4,pair:Boolean(pair)});
    if(out.length>=12)break;
  }
  return out.sort((a,b)=>a.y-b.y||a.x-b.x);
}

let worker,serial=Promise.resolve(),timer;
function release(){worker?.terminate();worker=null;}
async function infer(crops){
  clearTimeout(timer);
  try{
    worker ||= new Worker(new URL("./figure-worker.mjs",import.meta.url),{type:"module"});
    return await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error("figure timeout")),25000);
      worker.onerror=reject;
      worker.onmessage=({data})=>Array.isArray(data)?resolve(data):reject(Error("figure OCR unavailable"));
      worker.postMessage(crops,crops.map(c=>c.data.buffer));
    });
  }catch{release();return [];}
  finally{clearTimeout(timer);timer=setTimeout(release,3000);}
}
export function inspectFigure(canvas,kind,current=()=>true){
  const job=async()=>{
    if(!["diagram","table"].includes(kind)||!current()||canvas.width*canvas.height>1800000)return [];
    const ctx=canvas.getContext("2d"),w=canvas.width,h=canvas.height;
    const regions=numericRegions(ctx.getImageData(0,0,w,h).data,w,h);
    if(!regions.length||!current())return [];
    const values=await infer(regions.map(r=>({...r,data:ctx.getImageData(r.x,r.y,r.w,r.h).data})));
    return current()?values:[];
  };
  serial=serial.then(job,job).catch(()=>[]);
  return serial;
}
