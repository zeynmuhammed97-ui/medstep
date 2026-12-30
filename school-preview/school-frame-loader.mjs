export const frameNonceMarker="__MEDSTEP_SCHOOL_BRIDGE_NONCE__";
const keys=(v,expected)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
// Deliver the same original UI in bounded, revision-scoped pieces rather than
// one multi-megabyte response. Never fetch a manifest-supplied URL or accept a
// partial frame. Verify the reconstructed document before sandbox initialization.
export async function loadOriginalFrame(fetcher=fetch,onProgress=()=>{},signal){
  const controller=new AbortController();
  const abort=()=>controller.abort();
  const timer=setTimeout(abort,65000);
  if(signal?.aborted)abort();else signal?.addEventListener("abort",abort,{once:true});
  const root="/school-original-preview/";
  async function read(path,limit){
    // Staging is protected by Cloudflare Access. Keep its existing same-origin
    // HttpOnly session cookie on static asset requests; no Firebase bearer
    // token is sent here. Never follow a redirect to the Access login page.
    const r=await fetcher(root+path,{method:"GET",cache:"no-store",credentials:"same-origin",redirect:"error",signal:controller.signal});
    if(!r.ok)throw Error("frame unavailable (HTTP "+r.status+")");
    const raw=await r.text();if(raw.length>limit)throw Error("frame part too large");
    return JSON.parse(raw);
  }
  try{
    const m=await read("frame-manifest.json",2048);
    if(!keys(m,["version","revision","characters","count"])||m.version!==1||!/^[a-f0-9]{64}$/.test(m.revision)||
      !Number.isInteger(m.characters)||m.characters<1||m.characters>19000000||
      !Number.isInteger(m.count)||m.count!==Math.ceil(m.characters/(512*1024))||m.count>40)throw Error("invalid manifest");
    const parts=new Array(m.count);let next=0,done=0;
    onProgress(0,m.count);
    async function load(){
      while(next<m.count){
        const i=next++;
        const path="frame-parts/"+m.revision+"/"+i+".json";
        let part;
        try{part=await read(path,3200000);}catch(e){if(controller.signal.aborted)throw e;part=await read(path,3200000);}
        if(typeof part!=="string"||part.length!==Math.min(512*1024,m.characters-i*512*1024))throw Error("invalid frame part");
        parts[i]=part;onProgress(++done,m.count);
      }
    }
    await Promise.all(Array.from({length:Math.min(6,m.count)},load));
    const source=parts.join("");
    const actual=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(source)))].map(v=>v.toString(16).padStart(2,"0")).join("");
    if(controller.signal.aborted||actual!==m.revision||source.length!==m.characters||source.split(frameNonceMarker).length!==2||!/^<!doctype html>/i.test(source.trimStart()))throw Error("invalid frame");
    return source;
  }finally{clearTimeout(timer);controller.abort();signal?.removeEventListener("abort",abort);}
}
