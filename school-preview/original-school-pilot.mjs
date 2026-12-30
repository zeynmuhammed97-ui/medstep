// Parent-only brokerage for the original opaque school UI. The parent owns the
// existing Firebase account; no identity, token, storage or arbitrary fetch
// access is handed to the sandboxed original application.
import {createStudentAccountClient} from "./student-account-client.mjs";
import {createSchoolKnowledge} from "./knowledge-engine.mjs";
import {knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {validOpenMathRequest,validOpenMathResponse} from "./open-math-assistant.mjs";
const kernel=createSchoolKnowledge(knowledgeSnapshot());
export const originalPilotOrigin="https://medstep-staging.zeynmuhammed97.workers.dev";
export const frameNonceMarker="__MEDSTEP_SCHOOL_BRIDGE_NONCE__";
const keys=(v,expected)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const errorCodes=new Set(["school_unavailable","school_busy","session_changed","connection_unavailable","authentication_unavailable","invalid_response","invalid_open_question","invalid_memory_request","open_ai_limited","open_ai_unavailable","memory_unavailable","memory_storage_unavailable","school_test_not_allowed"]);
export function createSchoolBroker({port,client,features,isCurrent}){
  let last=0,busy=false,closed=false;
  const current=()=>!closed&&isCurrent();
  const respond=(id,ok,data)=>{if(current())try{port.postMessage({type:"response",id,ok,data});}catch{close();}};
  function close(){if(closed)return;closed=true;try{port.postMessage({type:"closed"});}catch{}port.close();port.onmessage=null;}
  port.onmessage=async({data:m})=>{
    if(!current()){close();return;}
    if(!keys(m,["type","id","action","payload"])||m.type!=="request"||!Number.isSafeInteger(m.id)||m.id<=last||m.id>1000000)return;
    last=m.id;
    if(busy){respond(m.id,false,"school_busy");return;}
    const memory=m.action==="memory"&&features.memory===true;
    const open=m.action==="open-math"&&features.openMath===true;
    if(!memory&&!open){respond(m.id,false,"school_unavailable");return;}
    let p;
    if(memory){p=kernel.canonicalProblem(m.payload);if(!p||!kernel.verifyProblem(p)){respond(m.id,false,"invalid_memory_request");return;}}
    else {if(!validOpenMathRequest(m.payload)){respond(m.id,false,"invalid_open_question");return;}p={question:m.payload.question,consent:true};}
    busy=true;
    try{
      const data=memory?await client.knowledgeMemory(p):await client.openMath(p.question,p.consent);
      if(memory?!kernel.validMemoryResult(p,data):!validOpenMathResponse(data,p.question)){respond(m.id,false,"invalid_response");return;}
      respond(m.id,true,data);
    }catch(e){respond(m.id,false,errorCodes.has(e?.code)?e.code:"school_unavailable");}
    finally{busy=false;}
  };
  port.onmessageerror=close;port.start?.();
  return {close};
}
export function acceptSchoolReady(event,frame,nonce){
  return !!frame.contentWindow&&event.source===frame.contentWindow&&event.origin==="null"&&keys(event.data,["type","nonce"])&&
    event.data.type==="medstep-school-ready"&&event.data.nonce===nonce&&event.ports?.length===1;
}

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
    const r=await fetcher(root+path,{method:"GET",cache:"no-store",credentials:"omit",redirect:"error",signal:controller.signal});
    if(!r.ok)throw Error("frame unavailable");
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
export function connectOriginalSchoolPilot({auth,subscribe,features,client=createStudentAccountClient(auth),doc=document,win=window,loadFrame=loadOriginalFrame,makeNonce=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(v=>v.toString(16).padStart(2,"0")).join("")}){
  const gate=doc.getElementById("schoolPilotGate"),status=doc.getElementById("schoolPilotStatus"),enroll=doc.getElementById("schoolPilotEnroll"),mount=doc.getElementById("schoolPilotMount");
  const retry=doc.getElementById("schoolPilotRetry"),switchBar=doc.getElementById("schoolPilotSwitch");
  if(!gate||!status||!enroll||!mount)throw Error("school pilot shell missing");
  let epoch=0,frame=null,broker=null,ready=null,loader=null,enrollAction=null,disposed=false,download=null;
  const isCurrent=(ticket,user)=>!disposed&&epoch===ticket&&auth.currentUser===user&&user?.emailVerified===true;
  function revoke(){
    download?.abort();download=null;
    broker?.close();broker=null;
    if(ready)win.removeEventListener("message",ready);ready=null;
    if(loader){clearTimeout(loader);loader=null;}
    if(frame){frame.remove();frame=null;}
    mount.replaceChildren();mount.hidden=true;
    enrollAction=null;enroll.hidden=true;enroll.disabled=false;gate.hidden=false;if(retry)retry.hidden=true;if(switchBar)switchBar.hidden=true;
  }
  function say(text){status.textContent=text;}
  function fail(text){say(text);if(retry)retry.hidden=false;}
  async function mountFrame(ticket,user){
    say("جارٍ تحميل واجهة MedStep المدرسية الأصلية…");
    let source;
    const request=new AbortController();download=request;
    try{source=await loadFrame(undefined,(done,total)=>{if(isCurrent(ticket,user))say("جارٍ تحميل الواجهة المدرسية… "+done+" / "+total);},request.signal);}
    catch{if(isCurrent(ticket,user))fail("تعذّر تحميل الواجهة المدرسية. حاول مجدداً أو عد إلى اختيار القسم.");return;}
    finally{if(download===request)download=null;}
    if(!isCurrent(ticket,user))return;
    if(typeof source!=="string"||source.split(frameNonceMarker).length!==2){fail("تعذّر تهيئة الواجهة المعزولة.");return;}
    const nonce=makeNonce();
    if(!/^[a-f0-9]{32}$/.test(nonce)){fail("تعذّر تهيئة الاتصال المعزول.");return;}
    frame=doc.createElement("iframe");
    frame.setAttribute("sandbox","allow-scripts allow-downloads"); // never allow-same-origin or top-navigation
    frame.setAttribute("allow","fullscreen");
    frame.setAttribute("title","واجهة MedStep المدرسية الأصلية");
    frame.setAttribute("referrerpolicy","no-referrer");
    const mounted=frame;
    let loads=0;
    const alive=()=>isCurrent(ticket,user)&&frame===mounted;
    mounted.addEventListener("load",()=>{if(alive()&&++loads>1){revoke();fail("انتهت جلسة المعاينة. حاول مجدداً.");}});
    ready=event=>{
      if(!alive()||!acceptSchoolReady(event,mounted,nonce))return;
      win.removeEventListener("message",ready);ready=null;
      if(loader){clearTimeout(loader);loader=null;}
      const port=event.ports[0],caps={memory:features.memory===true,openMath:features.openMath===true};
      // The nonce-scoped ready event transfers a child-created port. Reply
      // only through it, never a wildcard WindowProxy after navigation.
      try{
        broker=createSchoolBroker({port,client,features:caps,isCurrent:alive});
        port.postMessage({type:"connected",nonce,capabilities:caps});
      }catch{try{port.close();}catch{}revoke();fail("تعذّر الاتصال بالواجهة المعزولة.");return;}
      mount.hidden=false;gate.hidden=true;if(switchBar)switchBar.hidden=false;
    };
    win.addEventListener("message",ready);
    mounted.srcdoc=source.replace(frameNonceMarker,nonce);
    mount.replaceChildren(mounted);
    loader=setTimeout(()=>{if(alive()&&!broker){revoke();fail("تعذّر الاتصال بالواجهة المعزولة. حاول مجدداً.");}},45000);
  }
  async function sync(user){
    const ticket=++epoch;revoke();
    if(!user?.emailVerified||auth.currentUser!==user){say("سجّل الدخول إلى حساب MedStep التجريبي المؤكد، ثم أعد فتح هذه الصفحة.");return;}
    say("جارٍ التحقق من صلاحية المساحة المدرسية…");
    try{
      const data=await client.state();
      if(!isCurrent(ticket,user))return;
      if(data.enrolled===true){await mountFrame(ticket,user);return;}
      say("هيّئ مساحة الطالب التجريبية أولاً. لن تظهر البيانات الجامعية داخلها.");
      enroll.hidden=false;
      enrollAction=async()=>{
        if(!isCurrent(ticket,user)||enroll.disabled)return;
        enroll.disabled=true;
        try{const result=await client.enroll();if(!isCurrent(ticket,user))return;
          if(result.enrolled!==true)throw Error("enrollment failed");enroll.hidden=true;await mountFrame(ticket,user);
        }catch{if(isCurrent(ticket,user)){say("تعذّرت تهيئة المساحة المدرسية.");enroll.disabled=false;}}
      };
    }catch{if(isCurrent(ticket,user))fail("هذا الحساب غير مفعّل للتجربة المدرسية أو تعذّر التحقق منه.");}
  }
  enroll.addEventListener("click",()=>void enrollAction?.());
  retry?.addEventListener("click",()=>void sync(auth.currentUser));
  const unsubscribe=subscribe(auth,sync);
  const close=()=>{if(disposed)return;disposed=true;++epoch;revoke();unsubscribe?.();};
  win.addEventListener("pagehide",close,{once:true});
  win.addEventListener("pageshow",event=>{if(event.persisted&&disposed)win.location?.reload?.();});
  return {close};
}
