// Parent-only brokerage for the original opaque school UI. The parent owns the
// existing Firebase account; no identity, token, storage or arbitrary fetch
// access is handed to the sandboxed original application.
import {syncedPositions,validBookPosition} from "./book-position-sync.mjs";
import {createStudentAccountClient} from "./student-account-client.mjs";
import {createSchoolKnowledge} from "./knowledge-engine.mjs";
import {knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {foundationTopics} from "./math-foundations.mjs";
import {validOpenMathRequest,validOpenMathResponse} from "./open-math-assistant.mjs";
const kernel=createSchoolKnowledge(knowledgeSnapshot());
export const originalPilotOrigin="https://medstep-staging.zeynmuhammed97.workers.dev";
import {frameNonceMarker,loadOriginalFrame,schoolDeadline,loadSchoolFocusResources,loadSchoolEntryFrame,loadSchoolCurriculumResource} from "./school-frame-loader.mjs";
export {frameNonceMarker,loadOriginalFrame};
const keys=(v,expected)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===expected.length&&expected.every(k=>Object.hasOwn(v,k));
const errorCodes=new Set(["school_unavailable","school_busy","session_changed","connection_unavailable","authentication_unavailable","invalid_response","invalid_open_question","invalid_memory_request","open_ai_limited","open_ai_daily_limit","open_ai_cooldown","open_ai_unavailable","open_ai_timeout","open_ai_provider_quota","open_ai_truncated","open_ai_invalid_reply","open_ai_unconfigured","memory_unavailable","memory_storage_unavailable","school_test_not_allowed"]);
// Scoped by the verified parent account and curriculum version. No child-provided UID or storage key.
export function createBookPositions(win,uid,revision){
  if(!uid||!revision)return null;
  const key="medstep:book:v1:"+JSON.stringify([uid,revision]);
  const valid=s=>Array.isArray(s)&&s.length===6&&s.every(v=>Number.isInteger(v)&&v>=0&&v<=10000);
  return (id,value)=>{
    if(typeof id!=="string"||!/^[a-f0-9]{64}$/.test(id))return null;
    try{
      const storage=win.localStorage;
      const raw=storage.getItem(key);
      let rows=[];
      try{rows=JSON.parse(raw||"[]");}catch{}
      if(!Array.isArray(rows))rows=[];
      rows=rows.filter(x=>Array.isArray(x)&&x.length===2&&typeof x[0]==="string"&&/^[a-f0-9]{64}$/.test(x[0])&&valid(x[1])).slice(-24);
      if(value===undefined)return rows.find(x=>x[0]===id)?.[1]??null;
      if(value?.length===7&&validBookPosition({id,revision,state:value,version:0}))value=value.slice(0,6);
      if(value!==null&&!valid(value))return null;
      rows=rows.filter(x=>x[0]!==id);
      if(value)rows.push([id,value]);
      if(rows.length)storage.setItem(key,JSON.stringify(rows.slice(-24)));
      else storage.removeItem(key);
    }catch{} // Storage disabled or full: leave the active conversation usable.
    return null;
  };
}
export function createSchoolBroker({port,client,features,isCurrent,positions=null,focusRevision=null,loadFocus=loadSchoolFocusResources,curriculumRevision=null,loadCurriculum=loadSchoolCurriculumResource}){
  let last=0,busy=false,closed=false,focusRequest=null,focusAttempts=0,curriculumRequest=null,curriculumAttempts=0;
  const current=()=>!closed&&isCurrent();
  const respond=(id,ok,data)=>{if(current())try{port.postMessage({type:"response",id,ok,data});}catch{close();}};
  function close(){if(closed)return;closed=true;focusRequest?.abort();curriculumRequest?.abort();try{port.postMessage({type:"closed"});}catch{}port.close();port.onmessage=null;}
  port.onmessage=async({data:m})=>{
    if(!current()){close();return;}
    if(keys(m,["type","id"])&&m.type==="book-read"&&typeof m.id==="string"&&/^[a-f0-9]{64}$/.test(m.id)){
      const state=positions?.(m.id)??null;
      if(current())try{port.postMessage({type:"book-state",id:m.id,state});}catch{close();}
      return;
    }
    if(keys(m,["type","id","state"])&&m.type==="book-write"){
      positions?.(m.id,m.state);return;
    }
    if(keys(m,["type"])&&m.type==="curriculum-request"){
      if(curriculumRequest)return;
      const reply=(ok,data)=>{if(current())try{port.postMessage({type:"curriculum-response",ok,data});}catch{close();}};
      if(!curriculumRevision||curriculumAttempts++>=2){reply(false,"school_unavailable");return;}
      curriculumRequest=new AbortController();
      try{reply(true,await loadCurriculum(curriculumRevision,undefined,curriculumRequest.signal));}
      catch{reply(false,"school_unavailable");}
      finally{curriculumRequest=null;}
      return;
    }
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

export function connectOriginalSchoolPilot({auth,subscribe,features,client=createStudentAccountClient(auth),doc=document,win=window,loadFrame=loadOriginalFrame,loadEntryFrame=loadFrame===loadOriginalFrame?loadSchoolEntryFrame:loadFrame,preloadPublicFrame=false,expectedRevision,preparedFrame=null,entryStartedAt=Date.now(),authMilliseconds=0,signOutAccount,makeNonce=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(v=>v.toString(16).padStart(2,"0")).join("")}){
  const gate=doc.getElementById("schoolPilotGate"),status=doc.getElementById("schoolPilotStatus"),enroll=doc.getElementById("schoolPilotEnroll"),mount=doc.getElementById("schoolPilotMount");
  const timing=doc.getElementById("schoolPilotTiming"),elapsed=doc.getElementById("schoolPilotElapsed");
  const retry=doc.getElementById("schoolPilotRetry"),switchBar=doc.getElementById("schoolPilotSwitch");
  const spinner=doc.getElementById("schoolPilotSpinner"),signIn=doc.getElementById("schoolPilotSignIn"),logout=doc.getElementById("schoolPilotLogout"),headerLogout=doc.getElementById("schoolPilotHeaderLogout");
  if(!gate||!status||!enroll||!mount)throw Error("school pilot shell missing");
  let epoch=0,frame=null,broker=null,ready=null,loader=null,enrollAction=null,disposed=false,download=null,checking=null,preload=null,preloadRequest=null;
  let warm=preparedFrame,runStarted=entryStartedAt,accountMs=0,filesMs=0,frameMs=0,interval=null;
  const stopClock=()=>{if(interval!==null)clearInterval(interval);interval=null;};
  function startClock(){stopClock();if(!elapsed)return;elapsed.hidden=true;
    interval=setInterval(()=>{const seconds=Math.round((Date.now()-runStarted)/1000);elapsed.hidden=seconds<5;elapsed.textContent="الوقت المنقضي: "+seconds+" ثانية";},1000);}
  function reportTiming(){
    stopClock();if(!timing)return;
    const total=Math.max(0,Date.now()-runStarted),seconds=ms=>(Math.max(0,ms)/1000).toFixed(1);
    timing.hidden=false;timing.textContent="الفتح: "+seconds(total)+" ث";
    timing.title="تسجيل الدخول: "+seconds(authMilliseconds)+" ث · تحقق الحساب: "+seconds(accountMs)+" ث · انتظار الملفات: "+seconds(filesMs)+" ث · تشغيل الواجهة: "+seconds(frameMs)+" ث";
    for(const [key,ms] of Object.entries({totalMs:total,authMs:authMilliseconds,accountMs,filesMs,frameMs}))timing.dataset[key]=String(Math.round(ms));
  }
  const isCurrent=(ticket,user)=>!disposed&&epoch===ticket&&auth.currentUser===user&&user?.emailVerified===true;
  function revoke(){
    stopClock();if(timing)timing.hidden=true;if(elapsed)elapsed.hidden=true;
    preloadRequest?.abort();preloadRequest=null;preload=null;download?.abort();download=null;checking?.abort();checking=null;
    broker?.close();broker=null;
    if(ready)win.removeEventListener("message",ready);ready=null;
    if(loader){clearTimeout(loader);loader=null;}
    if(frame){frame.remove();frame=null;}
    mount.replaceChildren();mount.hidden=true;
    enrollAction=null;enroll.hidden=true;enroll.disabled=false;gate.hidden=false;if(retry)retry.hidden=true;if(switchBar)switchBar.hidden=true;if(spinner)spinner.hidden=false;if(signIn)signIn.hidden=true;
  }
  function say(text){status.textContent=text;}
  function fail(text){stopClock();if(elapsed){elapsed.hidden=false;elapsed.textContent="الوقت المنقضي: "+Math.round((Date.now()-runStarted)/1000)+" ثانية";}say(text);if(retry)retry.hidden=false;if(spinner)spinner.hidden=true;}
  async function mountFrame(ticket,user,rows){
    say("جارٍ تحميل واجهة القسم المدرسي…");
    let source;const requestedAt=Date.now();
    const request=new AbortController();download=request;
    try{
      const speculative=preload,controller=preloadRequest;
      let prefetchError;
      if(speculative)try{source=await speculative;}catch(e){prefetchError=e;}
      if(preloadRequest===controller){preload=null;preloadRequest=null;}
      if(!source&&isCurrent(ticket,user))source=await schoolDeadline(active=>loadFrame(undefined,(_done,_total,phase)=>{
      if(!isCurrent(ticket,user))return;
      say(phase==="verify"||phase==="cached"||phase==="verified"?"جارٍ التحقق من ملفات الواجهة…":phase==="backup"?"جارٍ التحميل من المسار البديل…":"جارٍ تحميل واجهة القسم المدرسي…");
    },active,async()=>{if(!isCurrent(ticket,user))throw Error("session changed");const token=await user.getIdToken();if(!isCurrent(ticket,user))throw Error("session changed");return token;},{authorizedStatic:true,expectedRevision,preferApi:!!speculative}),8000,request.signal).catch(error=>{const failure=Error("school-download-unavailable");failure.diagnostic=[prefetchError?.diagnostic,error?.diagnostic||"F-"+(error?.name==="AbortError"?"timeout":"network")].filter(Boolean).join(" / ");throw failure;});}
    catch(error){if(isCurrent(ticket,user))fail("تعذّر فتح القسم المدرسي. حاول مجدداً."+ (error?.diagnostic?" ("+error.diagnostic+")":""));return;}
    finally{if(download===request)download=null;}
    if(!isCurrent(ticket,user))return;
    if(typeof source!=="string"||source.split(frameNonceMarker).length!==2){fail("تعذّر تهيئة الواجهة المعزولة.");return;}
    const nonce=makeNonce();
    if(!/^[a-f0-9]{32}$/.test(nonce)){fail("تعذّر تهيئة الاتصال المعزول.");return;}
    filesMs=Date.now()-requestedAt;const renderingAt=Date.now();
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
        const curriculumRevision=source.match(/<meta name="medstep-school-curriculum-revision" content="([a-f0-9]{64})">/)?.[1]??null;
        broker=createSchoolBroker({port,client,features:caps,isCurrent:alive,focusRevision,curriculumRevision,positions:syncedPositions({local:createBookPositions(win,user.uid,curriculumRevision),revision:curriculumRevision,client,rows,current:alive})});
        // Static foundations are already in this parent bundle for model-context validation.
        // Deliver them once through the authenticated port, instead of embedding a
        // second copy in the frame and inflating the initial navigation.
        const includeFoundations=source.includes('<meta name="medstep-school-foundations" content="bridge">');
        port.postMessage({type:"connected",nonce,capabilities:caps,...(includeFoundations?{foundations:foundationTopics}:{})});
      }catch{try{port.close();}catch{}revoke();fail("تعذّر الاتصال بالواجهة المعزولة.");return;}
      frameMs=Date.now()-renderingAt;mount.hidden=false;gate.hidden=true;if(switchBar)switchBar.hidden=false;reportTiming();
    };
    win.addEventListener("message",ready);
    mounted.srcdoc=source.replace(frameNonceMarker,nonce);
    mount.replaceChildren(mounted);
    loader=setTimeout(()=>{if(alive()&&!broker){revoke();fail("تعذّر تشغيل الواجهة المعزولة. حاول مجدداً. (H-timeout)");}},15000);
  }
  async function sync(user){
    const ticket=++epoch;revoke();
    if(ticket>1){runStarted=Date.now();authMilliseconds=0;}
    accountMs=filesMs=frameMs=0;startClock();
    if(logout)logout.hidden=!user;
    if(!user?.emailVerified||auth.currentUser!==user){warm?.controller.abort();warm=null;stopClock();say("سجّل الدخول إلى حساب MedStep لمتابعة الدراسة.");if(spinner)spinner.hidden=true;if(signIn)signIn.hidden=false;return;}
    say("جارٍ التحقق من حسابك…");
    const stateCheck=new AbortController();checking=stateCheck;
    // Prefetch only the Access-protected static curriculum bundle while the
    // server independently verifies enrollment. Never mount it before approval.
    if(preloadPublicFrame){
      if(warm?.user===user){preloadRequest=warm.controller;preload=warm.promise;warm=null;}
      else {warm?.controller.abort();warm=null;
        const controller=new AbortController();preloadRequest=controller;
        preload=schoolDeadline(active=>loadEntryFrame(undefined,()=>{},active,undefined,{authorizedStatic:true,staticOnly:true,expectedRevision}),14000,controller.signal);
        // Avoid an unhandled rejection while the independent account check is pending.
        void preload.catch(()=>{});
      }
    }
    const checkingAt=Date.now();
    try{
      let data;
      try{data=await schoolDeadline(active=>client.state(active),10500,stateCheck.signal);}
      catch(error){
        // One automatic retry for a transient read/timeout only, never for
        // an explicit account denial or a switched/signed-out session.
        if(!isCurrent(ticket,user)||stateCheck.signal.aborted||Date.now()-checkingAt>3500||[401,403,404].includes(error?.status)||error?.code==="session_changed")throw error;
        say("جارٍ إعادة التحقق من الاتصال…");
        data=await schoolDeadline(active=>client.state(active),10500,stateCheck.signal);
      }
      if(!isCurrent(ticket,user))return;
      accountMs=Date.now()-checkingAt;
      if(data.enrolled===true){await mountFrame(ticket,user,data.bookPositions);return;}
      preloadRequest?.abort();preloadRequest=null;preload=null;
      say("هيّئ مساحة الطالب التجريبية أولاً. لن تظهر البيانات الجامعية داخلها.");
      stopClock();enroll.hidden=false;if(spinner)spinner.hidden=true;
      enrollAction=async()=>{
        if(!isCurrent(ticket,user)||enroll.disabled)return;
        enroll.disabled=true;runStarted=Date.now();startClock();
        try{const result=await client.enroll();if(!isCurrent(ticket,user))return;
          if(result.enrolled!==true)throw Error("enrollment failed");enroll.hidden=true;if(spinner)spinner.hidden=false;await mountFrame(ticket,user,result.bookPositions);
        }catch{if(isCurrent(ticket,user)){stopClock();say("تعذّرت تهيئة المساحة المدرسية.");enroll.disabled=false;}}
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
  const close=()=>{if(disposed)return;disposed=true;++epoch;warm?.controller.abort();warm=null;revoke();unsubscribe?.();};
  win.addEventListener("pagehide",close,{once:true});
  win.addEventListener("pageshow",event=>{if(event.persisted&&disposed)win.location?.reload?.();});
  return {close};
}
