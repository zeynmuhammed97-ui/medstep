// Parent-only brokerage for the original opaque school UI. The parent owns the
// existing Firebase account; no identity, token, storage or arbitrary fetch
// access is handed to the sandboxed original application.
import {createStudentAccountClient} from "./student-account-client.mjs";
import {createSchoolKnowledge} from "./knowledge-engine.mjs";
import {knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {validOpenMathRequest,validOpenMathResponse} from "./open-math-assistant.mjs";
const kernel=createSchoolKnowledge(knowledgeSnapshot());
export const originalPilotOrigin="https://medstep-staging.zeynmuhammed97.workers.dev";
import {frameNonceMarker,loadOriginalFrame,schoolDeadline,loadSchoolFocusResources} from "./school-frame-loader.mjs";
export {frameNonceMarker,loadOriginalFrame};
const keys=(v,expected)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const errorCodes=new Set(["school_unavailable","school_busy","session_changed","connection_unavailable","authentication_unavailable","invalid_response","invalid_open_question","invalid_memory_request","open_ai_limited","open_ai_unavailable","memory_unavailable","memory_storage_unavailable","school_test_not_allowed"]);
export function createSchoolBroker({port,client,features,isCurrent,focusRevision=null,loadFocus=loadSchoolFocusResources}){
  let last=0,busy=false,closed=false,focusRequest=null,focusAttempts=0;
  const current=()=>!closed&&isCurrent();
  const respond=(id,ok,data)=>{if(current())try{port.postMessage({type:"response",id,ok,data});}catch{close();}};
  function close(){if(closed)return;closed=true;focusRequest?.abort();try{port.postMessage({type:"closed"});}catch{}port.close();port.onmessage=null;}
  port.onmessage=async({data:m})=>{
    if(!current()){close();return;}
    if(keys(m,["type"])&&m.type==="focus-request"){
      if(focusRequest)return;
      const reply=(ok,data)=>{if(current())try{port.postMessage({type:"focus-response",ok,data});}catch{close();}};
      if(!focusRevision||focusAttempts++>=2){reply(false,"school_unavailable");return;}
      focusRequest=new AbortController();
      try{reply(true,await loadFocus(focusRevision,undefined,focusRequest.signal));}
      catch{reply(false,"school_unavailable");}
      finally{focusRequest=null;}
      return;
    }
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

export function connectOriginalSchoolPilot({auth,subscribe,features,client=createStudentAccountClient(auth),doc=document,win=window,loadFrame=loadOriginalFrame,preloadPublicFrame=false,expectedRevision,signOutAccount,makeNonce=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(v=>v.toString(16).padStart(2,"0")).join("")}){
  const gate=doc.getElementById("schoolPilotGate"),status=doc.getElementById("schoolPilotStatus"),enroll=doc.getElementById("schoolPilotEnroll"),mount=doc.getElementById("schoolPilotMount");
  const retry=doc.getElementById("schoolPilotRetry"),switchBar=doc.getElementById("schoolPilotSwitch");
  const spinner=doc.getElementById("schoolPilotSpinner"),signIn=doc.getElementById("schoolPilotSignIn"),logout=doc.getElementById("schoolPilotLogout"),headerLogout=doc.getElementById("schoolPilotHeaderLogout");
  if(!gate||!status||!enroll||!mount)throw Error("school pilot shell missing");
  let epoch=0,frame=null,broker=null,ready=null,loader=null,enrollAction=null,disposed=false,download=null,checking=null,preload=null,preloadRequest=null;
  const isCurrent=(ticket,user)=>!disposed&&epoch===ticket&&auth.currentUser===user&&user?.emailVerified===true;
  function revoke(){
    preloadRequest?.abort();preloadRequest=null;preload=null;download?.abort();download=null;checking?.abort();checking=null;
    broker?.close();broker=null;
    if(ready)win.removeEventListener("message",ready);ready=null;
    if(loader){clearTimeout(loader);loader=null;}
    if(frame){frame.remove();frame=null;}
    mount.replaceChildren();mount.hidden=true;
    enrollAction=null;enroll.hidden=true;enroll.disabled=false;gate.hidden=false;if(retry)retry.hidden=true;if(switchBar)switchBar.hidden=true;if(spinner)spinner.hidden=false;if(signIn)signIn.hidden=true;
  }
  function say(text){status.textContent=text;}
  function fail(text){say(text);if(retry)retry.hidden=false;if(spinner)spinner.hidden=true;}
  async function mountFrame(ticket,user){
    say("جارٍ تحميل واجهة القسم المدرسي…");
    let source;
    const request=new AbortController();download=request;
    try{
      const speculative=preload,controller=preloadRequest;
      if(speculative)source=await speculative;
      if(preloadRequest===controller){preload=null;preloadRequest=null;}
      if(!source&&isCurrent(ticket,user))source=await loadFrame(undefined,(_done,_total,phase)=>{
      if(!isCurrent(ticket,user))return;
      say(phase==="verify"||phase==="cached"||phase==="verified"?"جارٍ التحقق من ملفات الواجهة…":phase==="backup"?"جارٍ التحميل من المسار البديل…":"جارٍ تحميل واجهة القسم المدرسي…");
    },request.signal,async()=>{if(!isCurrent(ticket,user))throw Error("session changed");const token=await user.getIdToken();if(!isCurrent(ticket,user))throw Error("session changed");return token;},{authorizedStatic:true,expectedRevision});}
    catch(error){if(isCurrent(ticket,user))fail("تعذّر فتح القسم المدرسي. حاول مجدداً."+ (error?.diagnostic?" ("+error.diagnostic+")":""));return;}
    finally{if(download===request)download=null;}
    if(!isCurrent(ticket,user))return;
    if(typeof source!=="string"||source.split(frameNonceMarker).length!==2){fail("تعذّر تهيئة الواجهة المعزولة.");return;}
    const nonce=makeNonce();
    if(!/^[a-f0-9]{32}$/.test(nonce)){fail("تعذّر تهيئة الاتصال المعزول.");return;}
    say("جارٍ تجهيز مساحة الدراسة…");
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
        const focusRevision=source.match(/<meta name="medstep-school-focus-revision" content="([a-f0-9]{64})">/)?.[1]??null;
        broker=createSchoolBroker({port,client,features:caps,isCurrent:alive,focusRevision});
        port.postMessage({type:"connected",nonce,capabilities:caps});
      }catch{try{port.close();}catch{}revoke();fail("تعذّر الاتصال بالواجهة المعزولة.");return;}
      mount.hidden=false;gate.hidden=true;if(switchBar)switchBar.hidden=false;
    };
    win.addEventListener("message",ready);
    mounted.srcdoc=source.replace(frameNonceMarker,nonce);
    mount.replaceChildren(mounted);
    loader=setTimeout(()=>{if(alive()&&!broker){revoke();fail("تعذّر تشغيل الواجهة المعزولة. حاول مجدداً. (H-timeout)");}},45000);
  }
  async function sync(user){
    const ticket=++epoch;revoke();
    if(logout)logout.hidden=!user;
    if(!user?.emailVerified||auth.currentUser!==user){say("سجّل الدخول إلى حساب MedStep لمتابعة الدراسة.");if(spinner)spinner.hidden=true;if(signIn)signIn.hidden=false;return;}
    say("جارٍ التحقق من حسابك…");
    const stateCheck=new AbortController();checking=stateCheck;
    // Prefetch only the Access-protected static curriculum bundle while the
    // server independently verifies enrollment. Never mount it before approval.
    if(preloadPublicFrame){
      const controller=new AbortController();preloadRequest=controller;
      preload=loadFrame(undefined,()=>{},controller.signal,undefined,{authorizedStatic:true,staticOnly:true,expectedRevision}).catch(()=>null);
    }
    try{
      let data;
      try{data=await schoolDeadline(active=>client.state(active),18000,stateCheck.signal);}
      catch(error){
        // One automatic retry for a transient read/timeout only, never for
        // an explicit account denial or a switched/signed-out session.
        if(!isCurrent(ticket,user)||stateCheck.signal.aborted||[401,403,404].includes(error?.status)||error?.code==="session_changed")throw error;
        say("جارٍ إعادة التحقق من الاتصال…");
        data=await schoolDeadline(active=>client.state(active),18000,stateCheck.signal);
      }
      if(!isCurrent(ticket,user))return;
      if(data.enrolled===true){await mountFrame(ticket,user);return;}
      preloadRequest?.abort();preloadRequest=null;preload=null;
      say("هيّئ مساحة الطالب التجريبية أولاً. لن تظهر البيانات الجامعية داخلها.");
      enroll.hidden=false;if(spinner)spinner.hidden=true;
      enrollAction=async()=>{
        if(!isCurrent(ticket,user)||enroll.disabled)return;
        enroll.disabled=true;
        try{const result=await client.enroll();if(!isCurrent(ticket,user))return;
          if(result.enrolled!==true)throw Error("enrollment failed");enroll.hidden=true;if(spinner)spinner.hidden=false;await mountFrame(ticket,user);
        }catch{if(isCurrent(ticket,user)){say("تعذّرت تهيئة المساحة المدرسية.");enroll.disabled=false;}}
      };
    }catch(error){
      if(isCurrent(ticket,user)){
        preloadRequest?.abort();preloadRequest=null;preload=null;
        const status=error?.status;
        const code=error?.name==="AbortError"?"S-timeout":Number.isInteger(status)&&status>=400&&status<=599?"S-HTTP-"+status:"S-network";
        fail([401,403,404].includes(status)?"هذا الحساب غير مفعّل للتجربة المدرسية. ("+code+")":"تعذّر التحقق من اتصال الحساب. حاول مجدداً. ("+code+")");
      }
    }finally{if(checking===stateCheck)checking=null;}
  }
  enroll.addEventListener("click",()=>void enrollAction?.());
  retry?.addEventListener("click",()=>void sync(auth.currentUser));
  async function logoutNow(){
    if(!signOutAccount)return;
    ++epoch;revoke();say("جارٍ تسجيل الخروج…");
    try{await signOutAccount();win.location?.replace?.("/");}catch{void sync(auth.currentUser);}
  }
  logout?.addEventListener("click",logoutNow);headerLogout?.addEventListener("click",logoutNow);
  const unsubscribe=subscribe(auth,sync);
  const close=()=>{if(disposed)return;disposed=true;++epoch;revoke();unsubscribe?.();};
  win.addEventListener("pagehide",close,{once:true});
  win.addEventListener("pageshow",event=>{if(event.persisted&&disposed)win.location?.reload?.();});
  return {close};
}
