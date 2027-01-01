export const frameNonceMarker="__MEDSTEP_SCHOOL_BRIDGE_NONCE__";
const keys=(v,expected)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const root="/school-original-preview/";
const packagePath=root+"frame-package.bin";
const manifestPath=root+"frame-manifest.json";
const cacheName="medstep-school-verified-frame-v1";
const maxPackageBytes=15000000;
const revisionPattern=/^[a-f0-9]{64}$/;
function validManifest(m){
  return keys(m,["version","revision","characters","count"])&&m.version===1&&revisionPattern.test(m.revision)&&
    Number.isInteger(m.characters)&&m.characters>=1&&m.characters<=19000000&&
    Number.isInteger(m.count)&&m.count===Math.ceil(m.characters/(512*1024))&&m.count<=40;
}
// Bound operations that may never resolve (including token retrieval/cache I/O).
// The native fetch receives the abort signal; no request continues after sign-out.
export async function schoolDeadline(task,ms,signal){
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  if(signal?.aborted)cancel();else signal?.addEventListener("abort",cancel,{once:true});
  let rejectAbort;
  const stopped=new Promise((_,reject)=>{rejectAbort=()=>reject(new DOMException("School request interrupted","AbortError"));
    if(controller.signal.aborted)rejectAbort();else controller.signal.addEventListener("abort",rejectAbort,{once:true});});
  const timer=setTimeout(cancel,ms);
  try{return await Promise.race([stopped,Promise.resolve().then(()=>{if(controller.signal.aborted)throw new DOMException("aborted","AbortError");return task(controller.signal);})]);}
  finally{clearTimeout(timer);controller.signal.removeEventListener("abort",rejectAbort);signal?.removeEventListener("abort",cancel);cancel();}
}
// Deliver the same original UI in bounded, revision-scoped pieces rather than
// one multi-megabyte response. Never fetch a manifest-supplied URL or accept a
// partial frame. Verify the reconstructed document before sandbox initialization.
export async function loadChunkedFrame(fetcher=fetch,onProgress=()=>{},signal,expectedRevision){
  const controller=new AbortController();
  const abort=()=>controller.abort();
  const timer=setTimeout(abort,65000);
  if(signal?.aborted)abort();else signal?.addEventListener("abort",abort,{once:true});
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
    if(!validManifest(m)||(revisionPattern.test(expectedRevision??"")&&m.revision!==expectedRevision))throw Error("invalid manifest");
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
export async function loadOriginalFrame(fetcher=fetch,onProgress=()=>{},signal,getToken,{authorizedStatic=false,cacheStorage,staticOnly=false,expectedRevision,preferApi=false}={}){
  const failures=[];
  const options={method:"GET",cache:"no-store",credentials:"same-origin",redirect:"error"};
  const note=(stage)=>onProgress(0,1,stage);
  // Only the static bytes can be prefetched while a verified account is checked;
  // the parent still requires fresh server enrollment before mounting.
  // The cached bytes contain the original static UI only (no token, user data,
  // messages or account records). Re-check the live release revision AND hash
  // before every reuse; inability to read storage is never a blocking error.
  let cache=null;
  if(authorizedStatic&&cacheStorage===undefined){try{cacheStorage=globalThis.caches;}catch{}}
  if(authorizedStatic&&cacheStorage&&typeof DecompressionStream==="function"){
    try{
      cache=await schoolDeadline(()=>cacheStorage.open(cacheName),1200,signal);
      const saved=await schoolDeadline(()=>cache.match(packagePath),1200,signal);
      if(saved){
        // The no-store entry document is emitted atomically with its frame.
        // Its pinned release hash eliminates a redundant network request on
        // warm entry. Unversioned clients still check the live manifest.
        const m=revisionPattern.test(expectedRevision??"")?{revision:expectedRevision}:await schoolDeadline(async active=>{
          const r=await fetcher(manifestPath,{...options,signal:active});
          if(!r.ok)throw Error("HTTP-"+r.status);
          const raw=await r.text();if(raw.length>2048)throw Error("invalid manifest");
          const value=JSON.parse(raw);if(!validManifest(value))throw Error("invalid manifest");
          return value;
        },4000,signal);
        if(saved.headers.get("X-MedStep-Frame-Revision")===m.revision){
          const bytes=new Uint8Array(await schoolDeadline(()=>saved.arrayBuffer(),3000,signal));
          const source=await decodeSchoolPackage(bytes);
          if(new TextDecoder().decode(bytes.subarray(0,64))!==m.revision||(m.characters!==undefined&&source.length!==m.characters))throw Error("pack-integrity");
          if(signal?.aborted)throw Error("aborted");
          onProgress(1,1,"cached");return source;
        }
      }
    }catch{if(signal?.aborted)throw Error("aborted");}
  }
  function remember(bytes){
    if(!cache||signal?.aborted)return;
    const revision=new TextDecoder().decode(bytes.subarray(0,64));
    // One fixed asset entry, replacing the old release. No unbounded cache.
    try{void cache.put(packagePath,new Response(bytes,{headers:{"Content-Type":"application/octet-stream","X-MedStep-Frame-Revision":revision}})).catch(()=>{});}catch{}
  }
  async function pack(path,token){
    if(signal?.aborted)throw Error("aborted");
    const controller=new AbortController();
    const stop=()=>controller.abort();
    const headerTimeout=setTimeout(stop,10000);
    const totalTimeout=setTimeout(stop,120000);
    let idleTimeout;
    signal?.addEventListener("abort",stop,{once:true});
    try{
      const r=await fetcher(path,{...options,...(token?{headers:{Authorization:"Bearer "+token}}:{}),signal:controller.signal});
      clearTimeout(headerTimeout);
      if(!r.ok)throw Error("HTTP-"+r.status);
      const count=Number(r.headers.get("Content-Length")||0);
      if(count>maxPackageBytes)throw Error("pack-size");
      const reader=r.body?.getReader();
      let bytes;
      if(reader){
        const chunks=[];let size=0;
        try{
          for(;;){
            // Slow but progressing downloads are allowed; stalled ones get
            // switched to the next transport rather than a long blank spinner.
            idleTimeout=setTimeout(stop,12000);
            const {value,done}=await reader.read();clearTimeout(idleTimeout);
            if(done)break;
            size+=value.byteLength;if(size>maxPackageBytes){void reader.cancel().catch(()=>{});throw Error("pack-size");}
            chunks.push(value);
          }
        }finally{reader.releaseLock();}
        bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
      }else bytes=new Uint8Array(await r.arrayBuffer());
      if(controller.signal.aborted||signal?.aborted)throw new DOMException("aborted","AbortError");
      note("verify");
      const source=await decodeSchoolPackage(bytes);
      if(revisionPattern.test(expectedRevision??"")&&new TextDecoder().decode(bytes.subarray(0,64))!==expectedRevision)throw Error("pack-revision");
      if(controller.signal.aborted||signal?.aborted)throw new DOMException("aborted","AbortError");
      remember(bytes);onProgress(1,1,"verified");return source;
    }finally{clearTimeout(headerTimeout);clearTimeout(totalTimeout);clearTimeout(idleTimeout);controller.abort();signal?.removeEventListener("abort",stop);}
  }
  function reason(error){
    const msg=error?.message||"",http=/HTTP[- ]([1-5][0-9][0-9])/.exec(msg);
    return http?"HTTP-"+http[1]:msg.startsWith("pack-")?msg:/invalid frame|invalid manifest|JSON/.test(msg)?"integrity":error?.name==="AbortError"?"timeout":"network";
  }
  function failed(){const error=Error("school-frame-unavailable");error.diagnostic=failures.join(" / ");return error;}
  const modes=authorizedStatic&&!preferApi?["B","A"]:["A","B"];
  if(typeof DecompressionStream==="function"){
    for(const mode of modes){
      if(mode==="A"&&!getToken)continue;
      if(signal?.aborted)throw Error("aborted");
      note(mode==="A"?"backup":"download");
      try{
        if(mode==="A"){
          const token=await schoolDeadline(()=>getToken(),10000,signal);
          if(!token)throw Error("missing-token");
          return await pack("/api/student/school/frame-package",token);
        }
        return await pack(packagePath);
      }catch(e){
        failures.push(mode+"-"+reason(e));if(signal?.aborted)throw e;
        // Explicit account denials are fatal on the authenticated transport;
        // the static route is not used to bypass a denied account.
        if(mode==="A"&&["HTTP-401","HTTP-403"].includes(reason(e)))throw failed();
      }
    }
  }
  if(staticOnly)throw failed();
  note("backup");
  try{return await loadChunkedFrame(fetcher,onProgress,signal,expectedRevision);}
  catch(e){failures.push("C-"+reason(e));throw failed();}
}


// Read the static boot document already delivered in the initial page. No
// fetch, CacheStorage, token retrieval, gzip stream, or auxiliary HTTP
// request is needed. Do not parse or mount it until authorization succeeds.
export async function readEmbeddedSchoolFrame(doc,revision,signal){
  const fail=code=>Object.assign(Error("school-embedded-unavailable"),{diagnostic:code});
  const node=doc.getElementById("medstepSchoolBoot");
  if(!node||node.tagName!=="SCRIPT"||node.getAttribute("type")!=="application/json")throw fail("E-missing");
  if(!revisionPattern.test(revision??"")||typeof node.textContent!=="string"||node.textContent.length>20000000)throw fail("E-invalid");
  if(signal?.aborted)throw fail("E-cancelled");
  let source;
  try{source=JSON.parse(node.textContent);}catch{throw fail("E-invalid");}
  if(typeof source!=="string"||source.length>19000000||source.split(frameNonceMarker).length!==2||!/^<!doctype html>/i.test(source.trimStart()))throw fail("E-invalid");
  const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(source)))].map(v=>v.toString(16).padStart(2,"0")).join("");
  if(signal?.aborted)throw fail("E-cancelled");
  if(hash!==revision)throw fail("E-integrity");
  return source;
}

// A single inert JSON document is served with normal HTTP compression, so
// Firefox/Chromium can decode it in their network stack instead of using the
// JavaScript gzip stream. Its URL and contents must match the pinned release.
export async function loadSchoolDocument(revision,fetcher=fetch,signal){
  if(!revisionPattern.test(revision??""))throw Error("document-revision");
  const r=await fetcher(root+"frame-document/"+revision+".json",{method:"GET",cache:"no-store",credentials:"same-origin",redirect:"error",signal});
  if(!r.ok)throw Error("HTTP-"+r.status);
  if(Number(r.headers.get("Content-Length")||0)>20000000)throw Error("document-size");
  const bytes=new Uint8Array(await r.arrayBuffer());
  if(bytes.length>20000000||signal?.aborted)throw Error("document-size");
  const source=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  if(typeof source!=="string"||source.length>19000000||source.split(frameNonceMarker).length!==2||!/^<!doctype html>/i.test(source.trimStart()))throw Error("document-integrity");
  const sha=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(source)))].map(v=>v.toString(16).padStart(2,"0")).join("");
  if(sha!==revision||signal?.aborted)throw Error("document-integrity");
  return source;
}

// Keep the already-running verified static load alive while enrollment is
// checked. A slowly responding binary/cache path must not block native JSON,
// and a stalled native path must not block a healthy cached/binary response.
// Neither request receives a Firebase token; authorization is checked by the
// parent separately before mounting. Abort the loser and never retry a whole
// prior transfer just because the speculative phase took longer than 6.5s.
export async function loadSchoolEntryFrame(fetcher=fetch,onProgress=()=>{},signal,_getToken,{expectedRevision,cacheStorage,hedgeMs=700,timeoutMs=12000,...rest}={}){
  if(!revisionPattern.test(expectedRevision??""))return loadOriginalFrame(fetcher,onProgress,signal,undefined,{...rest,authorizedStatic:true,staticOnly:true,cacheStorage});
  const controller=new AbortController();
  const stop=()=>controller.abort();if(signal?.aborted)stop();else signal?.addEventListener("abort",stop,{once:true});
  let delay,advance;const codes=[];
  const safeCode=e=>{const message=e?.message??"";return e?.diagnostic?.replace(/[^A-Za-z0-9 /-]/g,"").slice(0,120)||(/HTTP-[1-5][0-9][0-9]/.exec(message)?.[0])||(message.startsWith("document-")?message:e?.name==="AbortError"?"timeout":"network");};
  const startNative=new Promise(resolve=>{advance=resolve;delay=setTimeout(resolve,hedgeMs);});
  const binary=schoolDeadline(active=>loadOriginalFrame(fetcher,onProgress,active,undefined,{authorizedStatic:true,staticOnly:true,expectedRevision,cacheStorage}),timeoutMs,controller.signal)
    .catch(e=>{codes.push("B-"+safeCode(e));advance();throw e;});
  const native=startNative.then(()=>schoolDeadline(active=>loadSchoolDocument(expectedRevision,fetcher,active),timeoutMs,controller.signal))
    .catch(e=>{codes.push("D-"+safeCode(e));throw e;});
  try{
    const source=await schoolDeadline(()=>Promise.any([binary,native]),timeoutMs+hedgeMs,controller.signal);
    onProgress(1,1,"verified");return source;
  }catch(e){const error=Error("school-entry-unavailable");error.diagnostic=codes.join(" / ")||"D-B-timeout";throw error;}
  finally{clearTimeout(delay);stop();advance();signal?.removeEventListener("abort",stop);}
}

// Focus is optional and fetched only when opened. The verified boot document
// pins its digest; no URL, identity, or credentials can be supplied by the frame.
export async function loadSchoolFocusResources(revision,fetcher=fetch,signal){
  if(!revisionPattern.test(revision))throw Error("invalid focus revision");
  return schoolDeadline(async active=>{
    const r=await fetcher(root+"focus-resources/"+revision+".json",{credentials:"same-origin",redirect:"error",cache:"force-cache",signal:active});
    if(!r.ok||Number(r.headers.get("Content-Length")||0)>maxPackageBytes)throw Error("focus unavailable");
    const bytes=new Uint8Array(await r.arrayBuffer());
    if(bytes.length>maxPackageBytes)throw Error("focus size");
    const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(v=>v.toString(16).padStart(2,"0")).join("");
    if(hash!==revision)throw Error("focus integrity");
    const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    if(!keys(data,["images","scripts"])||!data.images||typeof data.images!=="object"||Array.isArray(data.images)||Object.keys(data.images).length>80||
      !Object.entries(data.images).every(([id,url])=>/^asset-[0-9]+$/.test(id)&&typeof url==="string"&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url))||
      !keys(data.scripts,["three-studio","nawa-live"])||!Object.values(data.scripts).every(url=>typeof url==="string"&&/^data:text\/javascript;charset=utf-8;base64,[A-Za-z0-9+/=]+$/.test(url)))throw Error("focus invalid");
    return data;
  },90000,signal);
}

// Retrieve only the small, digest-pinned curriculum resource; no student data.
export async function loadSchoolCurriculumResource(revision,fetcher=fetch,signal){
  if(!revisionPattern.test(revision))throw Error("invalid curriculum revision");
  return schoolDeadline(async active=>{
    const r=await fetcher(root+"curriculum-resources/"+revision+".json",{credentials:"same-origin",redirect:"error",cache:"force-cache",signal:active});
    if(!r.ok||Number(r.headers.get("Content-Length")||0)>100000)throw Error("curriculum unavailable");
    const bytes=new Uint8Array(await r.arrayBuffer());
    if(bytes.length>100000)throw Error("curriculum size");
    const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(v=>v.toString(16).padStart(2,"0")).join("");
    if(hash!==revision)throw Error("curriculum integrity");
    const data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    // Only unpack bytes authenticated by the frame revision. Old frames still use script.
    if(keys(data,["gzip"])&&typeof data.gzip==="string"&&/^[A-Za-z0-9+/=]+$/.test(data.gzip)){
      const compressed=Uint8Array.from(atob(data.gzip),c=>c.charCodeAt(0));
      const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
      let binary="";
      try{
        for(;;){
          const {done,value}=await reader.read();
          if(done)break;
          if(active?.aborted||binary.length+value.byteLength>512000)throw Error("curriculum decoded size");
          for(let i=0;i<value.length;i+=8192)binary+=String.fromCharCode(...value.subarray(i,i+8192));
        }
      }finally{await reader.cancel().catch(()=>{});}
      if(!binary)throw Error("curriculum empty");
      return "data:text/javascript;charset=utf-8;base64,"+btoa(binary);
    }
    if(!keys(data,["script"])||typeof data.script!=="string"||!/^data:text\/javascript;charset=utf-8;base64,[A-Za-z0-9+/=]+$/.test(data.script))throw Error("curriculum invalid");
    return data.script;
  },6000,signal);
}

// The direct embedded navigation already has a verified frame. Remember only
// those static bytes, never the response HTML, Firebase config, identity,
// conversation or enrollment. A fresh build digest and fresh server account
// check are required for every use, including a school switch.
const embeddedCacheName="medstep-school-embedded-v2",embeddedCacheKey=root+"static-verified-frame";
async function validCachedSource(source,revision){
  if(!revisionPattern.test(revision??"")||typeof source!=="string"||source.length>19000000||source.split(frameNonceMarker).length!==2||!/^<!doctype html>/i.test(source.trimStart()))return false;
  const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(source)))].map(v=>v.toString(16).padStart(2,"0")).join("");
  return hash===revision;
}
export async function rememberEmbeddedSchoolFrame(source,revision,storage=globalThis.caches){
  if(!storage||!await validCachedSource(source,revision))return false;
  try{
    const cache=await schoolDeadline(()=>storage.open(embeddedCacheName),1200);
    await schoolDeadline(()=>cache.put(embeddedCacheKey,new Response(source,{headers:{"Content-Type":"text/plain;charset=utf-8","X-MedStep-Frame-Revision":revision}})),2500);
    return true;
  }catch{return false;}
}
export async function readCachedEmbeddedSchoolFrame(revision,storage=globalThis.caches){
  if(!storage||!revisionPattern.test(revision??""))return null;
  try{
    return await schoolDeadline(async signal=>{
      const cache=await storage.open(embeddedCacheName),response=await cache.match(embeddedCacheKey);
      if(!response||response.headers.get("X-MedStep-Frame-Revision")!==revision)return null;
      const source=await response.text();
      return !signal.aborted&&await validCachedSource(source,revision)?source:null;
    },1800);
  }catch{return null;}
}
