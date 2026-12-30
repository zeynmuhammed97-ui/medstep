export const frameNonceMarker="__MEDSTEP_SCHOOL_BRIDGE_NONCE__";
const keys=(v,expected)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
// Deliver the same original UI in bounded, revision-scoped pieces rather than
// one multi-megabyte response. Never fetch a manifest-supplied URL or accept a
// partial frame. Verify the reconstructed document before sandbox initialization.
export async function loadChunkedFrame(fetcher=fetch,onProgress=()=>{},signal){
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

// Prefer a compact single-request package. The authenticated endpoint uses
// the same verified student API as enrollment, not the per-part asset URLs.
// A static package and the checked revision parts remain independent fallbacks.
export async function decodeSchoolPackage(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length<68||bytes.length>15000000||bytes[64]!==10)throw Error("pack-size");
  const revision=new TextDecoder().decode(bytes.subarray(0,64));
  if(!/^[a-f0-9]{64}$/.test(revision))throw Error("pack-revision");
  const stream=new Blob([bytes.subarray(65)]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader=stream.getReader();const chunks=[];let length=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>24000000){await reader.cancel();throw Error("pack-limit");}chunks.push(value);}}finally{reader.releaseLock();}
  const content=new Uint8Array(length);let offset=0;for(const c of chunks){content.set(c,offset);offset+=c.length;}
  const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",content))].map(v=>v.toString(16).padStart(2,"0")).join("");
  const source=new TextDecoder("utf-8",{fatal:true}).decode(content);
  if(hash!==revision||source.length>19000000||source.split(frameNonceMarker).length!==2||!/^<!doctype html>/i.test(source.trimStart()))throw Error("pack-integrity");
  return source;
}
export async function loadOriginalFrame(fetcher=fetch,onProgress=()=>{},signal,getToken){
  const failures=[];
  const options={method:"GET",cache:"no-store",credentials:"same-origin",redirect:"error"};
  async function pack(path,token){
    if(signal?.aborted)throw Error("aborted");
    const controller=new AbortController();
    const stop=()=>controller.abort();
    const timer=setTimeout(stop,30000);
    signal?.addEventListener("abort",stop,{once:true});
    try{
      const r=await fetcher(path,{...options,...(token?{headers:{Authorization:"Bearer "+token}}:{}),signal:controller.signal});
      if(!r.ok)throw Error("HTTP-"+r.status);
      const count=Number(r.headers.get("Content-Length")||0);
      if(count>15000000)throw Error("pack-size");
      const bytes=new Uint8Array(await r.arrayBuffer());
      const source=await decodeSchoolPackage(bytes);
      if(controller.signal.aborted||signal?.aborted)throw Error("aborted");
      onProgress(1,1);return source;
    }finally{clearTimeout(timer);controller.abort();signal?.removeEventListener("abort",stop);}
  }
  function reason(error){
    const msg=error?.message||"",http=/HTTP[- ]([1-5][0-9][0-9])/.exec(msg);
    return http?"HTTP-"+http[1]:msg.startsWith("pack-")?msg:/invalid frame|invalid manifest|JSON/.test(msg)?"integrity":error?.name==="AbortError"?"timeout":"network";
  }
  function failed(){const error=Error("school-frame-unavailable");error.diagnostic=failures.join(" / ");return error;}
  if(typeof DecompressionStream==="function"){
    if(getToken){
      try{const token=await getToken();if(!token)throw Error("missing-token");return await pack("/api/student/school/frame-package",token);}
      catch(e){failures.push("A-"+reason(e));if(signal?.aborted)throw e;if(["HTTP-401","HTTP-403"].includes(reason(e)))throw failed();}
    }
    try{return await pack("/school-original-preview/frame-package.bin");}
    catch(e){failures.push("B-"+reason(e));if(signal?.aborted)throw e;}
  }
  try{return await loadChunkedFrame(fetcher,onProgress,signal);}
  catch(e){failures.push("C-"+reason(e));throw failed();}
}
