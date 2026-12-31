import test from "node:test";
import assert from "node:assert/strict";
import {MessageChannel} from "node:worker_threads";
import {loadChunkedFrame,decodeSchoolPackage,schoolDeadline} from "./school-frame-loader.mjs";
import {bundleSchoolFrame,packSchoolFrame} from "../auth-preview/school-frame-assets.mjs";
import {createSchoolBroker,acceptSchoolReady,connectOriginalSchoolPilot,loadOriginalFrame,frameNonceMarker,originalPilotOrigin} from "./original-school-pilot.mjs";
import {connectSchoolFrame} from "./school-frame-services.mjs";
import {createSchoolKnowledge} from "./knowledge-engine.mjs";
import {knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {relatedDrafts} from "./open-math-assistant.mjs";
import {foundationTopics} from "./math-foundations.mjs";
import {originalPilotCsp,originalPilotHtml} from "./original-pilot-page.mjs";
import {createStudentAccountClient} from "./student-account-client.mjs";

const wait=()=>new Promise(resolve=>setImmediate(resolve));
const nonce="0123456789abcdef0123456789abcdef";
const p={type:"arithmetic",from:1,first:2,step:3,to:5};
const q="المتتالية الحسابية تبدأ عند الرتبة 1 وقيمتها 2 وأساسها 3، قديش الحد الخامس؟";
const kernel=createSchoolKnowledge(knowledgeSnapshot());
const draft={source:"ai-draft",kind:"draft",text:"مسودة شرح",contextIds:relatedDrafts(q).map(c=>c.id),candidate:"متتالية حسابية: u1=2، r=3، احسب u5"};
const memory={...kernel.verifyProblem(p),source:"central-hit"};
const caps={memory:true,openMath:true};

function events(){
  const map=new Map();
  return {addEventListener:(type,cb)=>{if(!map.has(type))map.set(type,new Set());map.get(type).add(cb);},removeEventListener:(type,cb)=>map.get(type)?.delete(cb),emit:(type,event)=>{for(const fn of [...(map.get(type)??[])])fn(event);}};
}
async function spin(condition){for(let i=0;i<60&&!condition();i++)await wait();assert.ok(condition());}
test("opaque child transfers its own private port only to the exact parent origin and only scoped math crosses it",async()=>{
  const win=events(),ready=[];
  win.parent={postMessage:(m,target,ports)=>ready.push({m,target,ports})};
  const services=connectSchoolFrame(nonce,win,originalPilotOrigin,()=>new MessageChannel());
  assert.deepEqual(ready.map(({m,target})=>({m,target})),[{m:{type:"medstep-school-ready",nonce},target:originalPilotOrigin}]);
  assert.equal(ready[0].ports.length,1);
  assert.deepEqual(services.features(),{memory:false,openMath:false});
  await assert.rejects(services.memory(p),{code:"school_unavailable"});
  const port=ready[0].ports[0];
  port.postMessage({type:"connected",nonce:"wrong",capabilities:caps});
  await wait();assert.equal(services.features().memory,false);
  let calls=[],delivered=null;
  services.whenFoundations(value=>{delivered=value;});
  const broker=createSchoolBroker({port,features:caps,isCurrent:()=>true,client:{
    knowledgeMemory:async value=>{calls.push(value);return memory;},
    openMath:async(question,consent)=>{calls.push({question,consent});return draft;}
  }});
  port.postMessage({type:"connected",nonce,capabilities:caps,foundations:foundationTopics});
  try{
    await spin(()=>services.features().memory);
    assert.deepEqual(services.features(),caps);
    assert.deepEqual(delivered,foundationTopics);
    assert.deepEqual(await services.memory(p),memory);
    await assert.rejects(services.memory({...p,uid:"student"}),{code:"invalid_memory_request"});
    await assert.rejects(services.openMath(q,false),{code:"invalid_open_question"});
    assert.deepEqual(await services.openMath(q,true),draft);
    assert.deepEqual(calls,[p,{question:q,consent:true}]);
  }finally{services.close();broker.close();}
});

test("broker fails closed for arbitrary actions, extra fields, replay, feature denial and pending/account switch",async()=>{
  const link=new MessageChannel(),received=[];
  link.port2.onmessage=({data})=>received.push(data);
  let active=true,resolve,called=0;
  const broker=createSchoolBroker({port:link.port1,features:{memory:true,openMath:false},isCurrent:()=>active,client:{
    knowledgeMemory:async()=>{called++;return new Promise(r=>resolve=r);},openMath:()=>{throw Error("forbidden");}
  }});
  const send=(id,action,payload)=>link.port2.postMessage({type:"request",id,action,payload});
  const spin=async f=>{for(let i=0;i<30&&!f();i++)await wait();assert.ok(f());};
  try{
    send(1,"fetch",{url:"/api/student/files/anything"});await spin(()=>received.length===1);
    assert.equal(received[0].data,"school_unavailable");
    send(2,"open-math",{question:q,consent:true});await spin(()=>received.length===2);
    assert.equal(received[1].data,"school_unavailable");
    send(3,"memory",{...p,raw:q});await spin(()=>received.length===3);assert.equal(received[2].data,"invalid_memory_request");
    send(4,"memory",p);await spin(()=>called===1);
    send(5,"memory",p);await spin(()=>received.length===4);assert.equal(received[3].data,"school_busy");
    send(4,"memory",p);await wait();assert.equal(called,1);
    active=false;resolve(memory);await wait();await wait();
    assert.equal(received.some(x=>x.ok===true),false);
  }finally{broker.close();link.port2.close();}
});

test("parent authenticates first; explicit enrollment, nonce-scoped ready, and sign-out destroy the frame",async()=>{
  const win=events(),gate={hidden:false},status={textContent:""},enroll={...events(),hidden:true,disabled:false};
  const mount={hidden:true,children:[],replaceChildren(...nodes){this.children=nodes;}};
  let frame,handshake;const handshakePort=new MessageChannel();
  handshakePort.port1.onmessage=({data})=>{handshake=data;};
  const doc={getElementById:id=>({schoolPilotGate:gate,schoolPilotStatus:status,schoolPilotEnroll:enroll,schoolPilotMount:mount}[id]),
    createElement:()=>frame={...events(),attrs:{},setAttribute(k,v){this.attrs[k]=v;},remove(){this.removed=true;},contentWindow:{postMessage(){throw Error("no wildcard window messaging");}}}};
  let listener,loads=0,states=0,enrolls=0;
  const user={uid:"private-user",emailVerified:true,getIdToken:async()=>"private-token"},auth={currentUser:null};
  const app=connectOriginalSchoolPilot({auth,subscribe:(_a,fn)=>{listener=fn;return ()=>{};},features:caps,
    client:{state:async()=>{states++;return {enrolled:false};},enroll:async()=>{enrolls++;return{enrolled:true};}},
    doc,win,makeNonce:()=>nonce,loadFrame:async()=>{loads++;return "<!DOCTYPE html><meta name=\"medstep-school-foundations\" content=\"bridge\"><script>const nonce='"+frameNonceMarker+"'</script>";}});
  try{
    await listener(null);assert.equal(states,0);assert.equal(loads,0);
    auth.currentUser=user;await listener(user);assert.equal(states,1);assert.equal(loads,0);assert.equal(enroll.hidden,false);
    enroll.emit("click",{});await wait();assert.equal(enrolls,1);assert.equal(loads,1);assert.equal(mount.hidden,true);
    assert.equal(frame.attrs.sandbox,"allow-scripts allow-downloads");assert.doesNotMatch(frame.srcdoc,/private-user|private-token/);
    assert.match(frame.srcdoc,new RegExp(nonce));assert.equal(gate.hidden,false);
    const evt={source:frame.contentWindow,origin:"null",data:{type:"medstep-school-ready",nonce},ports:[handshakePort.port2]};
    assert.equal(acceptSchoolReady(evt,frame,nonce),true);
    win.emit("message",{...evt,origin:originalPilotOrigin});assert.equal(handshake,undefined);
    win.emit("message",{...evt,source:{}});assert.equal(handshake,undefined);
    win.emit("message",{...evt,data:{...evt.data,nonce:"wrong"}});assert.equal(handshake,undefined);
    win.emit("message",evt);await spin(()=>!!handshake);
    assert.deepEqual(handshake,{type:"connected",nonce,capabilities:caps,foundations:foundationTopics});assert.equal(gate.hidden,true);assert.equal(mount.hidden,false);
    auth.currentUser=null;await listener(null);
    assert.equal(frame.removed,true);assert.equal(gate.hidden,false);assert.equal(mount.hidden,true);assert.equal(mount.children.length,0);
  }finally{app.close();handshakePort.port1.close();handshakePort.port2.close();}
});

test("integrated gate files and broker transport are narrow, no iframe loads before account approval",async()=>{
  assert.match(originalPilotHtml,/schoolPilotGate/);assert.doesNotMatch(originalPilotHtml,/<iframe|<script(?! type="module")/);
  assert.match(originalPilotCsp,/frame-ancestors 'none'/);
  assert.doesNotMatch(originalPilotCsp,/firestore|groq|medstep-quiz/);
  const requested=[];
  const src="\n<!DOCTYPE html><script>const marker='"+frameNonceMarker+"';</script>";
  const {manifest,parts}=bundleSchoolFrame(src);
  const fetcher=async(path,opts)=>{requested.push({path,opts});return Response.json(path.endsWith("frame-manifest.json")?manifest:parts[0]);};
  assert.equal(await loadChunkedFrame(fetcher),src);
  assert.equal(requested[0].path,"/school-original-preview/frame-manifest.json");
  assert.equal(requested[1].path,"/school-original-preview/frame-parts/"+manifest.revision+"/0.json");
  assert.ok(requested.every(r=>r.opts.credentials==="same-origin"&&r.opts.redirect==="error"&&!r.opts.headers));
  // A protected Staging asset must get the existing Access cookie, without
  // sending a Firebase bearer or accepting a redirect to a login domain.
  await assert.rejects(loadChunkedFrame(async()=>new Response("",{status:302,headers:{Location:"https://example.com/login"}})));
  await assert.rejects(loadChunkedFrame(async(path)=>Response.json(path.endsWith("frame-manifest.json")?manifest:parts[0].replace("const","xxxxx"))));
  await assert.rejects(loadChunkedFrame(async(path)=>path.endsWith("frame-manifest.json")?Response.json(manifest):new Response("",{status:404})));
  await assert.rejects(loadChunkedFrame(async()=>new Response("bad source")));
  // The only authenticated HTTP methods come from the existing narrow client.
  const auth={currentUser:{emailVerified:true,getIdToken:async()=>"private-token"}};
  const calls=[];
  const client=createStudentAccountClient(auth,async(path,opts)=>{
    calls.push({path,body:JSON.parse(opts.body),auth:opts.headers.Authorization});
    return Response.json(path.endsWith("/knowledge-memory")?memory:draft);
  });
  const link=new MessageChannel(),win=events();win.parent={postMessage(){}};
  const services=connectSchoolFrame(nonce,win,originalPilotOrigin,()=>link);
  const broker=createSchoolBroker({port:link.port2,features:caps,isCurrent:()=>true,client});
  link.port2.postMessage({type:"connected",nonce,capabilities:caps});
  await spin(()=>services.features().memory);
  try{
    await services.memory(p);await services.openMath(q,true);
    assert.deepEqual(calls.map(c=>c.path),["/api/student/school/knowledge-memory","/api/student/school/open-math"]);
    assert.deepEqual(calls.map(c=>c.body),[p,{question:q,consent:true}]);
    assert.ok(calls.every(c=>c.auth==="Bearer private-token"));
  }finally{broker.close();services.close();}
});

test("account revocation during original-frame download never mounts a stale user's frame",async()=>{
  const win=events(),gate={hidden:false},status={textContent:""},enroll={...events(),hidden:true};
  const mount={hidden:true,children:[],replaceChildren(...nodes){this.children=nodes;}};
  let created=0,listener,finish;
  const doc={getElementById:id=>({schoolPilotGate:gate,schoolPilotStatus:status,schoolPilotEnroll:enroll,schoolPilotMount:mount}[id]),createElement(){created++;throw Error("stale mount");}};
  const user={uid:"operator",emailVerified:true},auth={currentUser:user};
  const app=connectOriginalSchoolPilot({auth,subscribe:(_a,fn)=>{listener=fn;return ()=>{};},features:caps,client:{state:async()=>({enrolled:true})},doc,win,
    makeNonce:()=>nonce,loadFrame:()=>new Promise(resolve=>{finish=resolve;})});
  try{
    const pending=listener(user);await spin(()=>!!finish);
    auth.currentUser=null;await listener(null);finish("<!DOCTYPE html>"+frameNonceMarker);await pending;
    assert.equal(created,0);assert.equal(mount.children.length,0);assert.equal(gate.hidden,false);
  }finally{app.close();}
});

test("compressed package uses authorized endpoint first, validates bytes, and falls back to a static package with no token",async()=>{
  const source="<!doctype html><html>"+frameNonceMarker+"</html>";
  const bytes=packSchoolFrame(source);assert.equal(await decodeSchoolPackage(bytes),source);
  const bad=Buffer.from(bytes);bad[0]=bad[0]===97?98:97;await assert.rejects(decodeSchoolPackage(bad));
  const calls=[];
  const receive=async(path,opts)=>{calls.push({path,opts});return new Response(bytes);};
  assert.equal(await loadOriginalFrame(receive,()=>{},undefined,async()=>"synthetic-token"),source);
  assert.equal(calls[0].path,"/api/student/school/frame-package");assert.equal(calls[0].opts.headers.Authorization,"Bearer synthetic-token");
  calls.length=0;
  assert.equal(await loadOriginalFrame(async(path,opts)=>{calls.push({path,opts});return path.startsWith("/api/")?new Response("",{status:503}):new Response(bytes);},()=>{},undefined,async()=>"synthetic-token"),source);
  assert.equal(calls[1].path,"/school-original-preview/frame-package.bin");assert.equal(calls[1].opts.headers,undefined);
  calls.length=0;
  await assert.rejects(loadOriginalFrame(async(path)=>{calls.push(path);return new Response("",{status:403});},()=>{},undefined,async()=>"synthetic-token"),/school-frame-unavailable/);
  assert.equal(calls.length,1);
});

test("verified enrolled parent uses the faster static transport; API remains a fallback and denial remains fatal",async()=>{
  const source="<!doctype html><html>"+frameNonceMarker+"</html>",packed=packSchoolFrame(source);
  const calls=[];
  const token=async()=>"test-token";
  const options={authorizedStatic:true,cacheStorage:null};
  let failStatic=false,denyApi=false;
  const fetcher=async(path,request)=>{
    calls.push({path,auth:request.headers?.Authorization});
    if(path.includes("frame-package.bin"))return failStatic?new Response("",{status:503}):new Response(packed);
    if(path==="/api/student/school/frame-package")return denyApi?new Response("",{status:403}):new Response(packed);
    throw Error("unexpected fallback");
  };
  assert.equal(await loadOriginalFrame(fetcher,()=>{},undefined,token,options),source);
  assert.deepEqual(calls,[{path:"/school-original-preview/frame-package.bin",auth:undefined}]);
  calls.length=0;failStatic=true;
  assert.equal(await loadOriginalFrame(fetcher,()=>{},undefined,token,options),source);
  assert.deepEqual(calls,[{path:"/school-original-preview/frame-package.bin",auth:undefined},{path:"/api/student/school/frame-package",auth:"Bearer test-token"}]);
  calls.length=0;denyApi=true;
  await assert.rejects(loadOriginalFrame(fetcher,()=>{},undefined,token,options),/school-frame-unavailable/);
  assert.equal(calls.length,2);
});

test("repeat authorized entry reuses static bytes only after current manifest and digest validation",async()=>{
  let saved=null,source="<!doctype html><html>"+frameNonceMarker+"</html>";
  const first=source;
  const cacheStorage={open:async()=>({
    match:async()=>saved?.clone(),
    put:async(path,response)=>{assert.equal(path,"/school-original-preview/frame-package.bin");saved=response.clone();}
  })};
  const requests=[];
  const fetcher=async(path,opts)=>{
    requests.push({path,opts});
    if(path.endsWith("frame-manifest.json"))return Response.json(bundleSchoolFrame(source).manifest);
    assert.equal(path,"/school-original-preview/frame-package.bin");
    return new Response(packSchoolFrame(source));
  };
  const opt={authorizedStatic:true,cacheStorage};
  const load=()=>loadOriginalFrame(fetcher,()=>{},undefined,async()=>"not-needed",opt);
  assert.equal(await load(),first);
  assert.equal(requests.length,1);
  assert.ok(saved);
  requests.length=0;
  assert.equal(await load(),first);
  assert.deepEqual(requests.map(x=>x.path),["/school-original-preview/frame-manifest.json"]);
  assert.ok(requests.every(x=>!x.opts.headers&&x.opts.credentials==="same-origin"&&x.opts.cache==="no-store"));
  // A new deployment cannot reuse the old bytes.
  source=first.replace("</html>","new-release</html>");requests.length=0;
  assert.equal(await load(),source);
  assert.deepEqual(requests.map(x=>x.path),["/school-original-preview/frame-manifest.json","/school-original-preview/frame-package.bin"]);
  const corrupted=packSchoolFrame(source);corrupted[corrupted.length-1]^=255;
  saved=new Response(corrupted,{headers:{"X-MedStep-Frame-Revision":bundleSchoolFrame(source).manifest.revision}});
  requests.length=0;assert.equal(await load(),source);
  assert.equal(requests.length,2,"corrupt cached content must be fetched again");
  requests.length=0;
  const unauthorised=await loadOriginalFrame(async(path)=>{requests.push({path});return new Response(packSchoolFrame(source));},()=>{},undefined,undefined,{cacheStorage});
  assert.equal(unauthorised,source);assert.deepEqual(requests.map(x=>x.path),["/school-original-preview/frame-package.bin"]);
});

test("cache unavailable or live manifest unavailable never prevents a checked new network package",async()=>{
  const source="<!doctype html>"+frameNonceMarker;
  const bytes=packSchoolFrame(source);
  let calls=0;
  const result=await loadOriginalFrame(async path=>{calls++;return new Response(bytes);},()=>{},undefined,undefined,{
    authorizedStatic:true,cacheStorage:{open:async()=>{throw Error("storage unavailable");}}
  });
  assert.equal(result,source);assert.equal(calls,1);
  const store={open:async()=>({match:async()=>new Response(bytes,{headers:{"X-MedStep-Frame-Revision":bundleSchoolFrame(source).manifest.revision}}),put:async()=>{}})};
  const paths=[];
  assert.equal(await loadOriginalFrame(async path=>{paths.push(path);return path.endsWith(".json")?new Response("",{status:503}):new Response(bytes);},()=>{},undefined,undefined,{authorizedStatic:true,cacheStorage:store}),source);
  assert.deepEqual(paths,["/school-original-preview/frame-manifest.json","/school-original-preview/frame-package.bin"]);
});

test("deadline rejects hanging operations and cancellation promptly",async()=>{
  await assert.rejects(schoolDeadline(()=>new Promise(()=>{}),10),{name:"AbortError"});
  const c=new AbortController();
  const pending=schoolDeadline(()=>new Promise(()=>{}),10000,c.signal);c.abort();
  await assert.rejects(pending,{name:"AbortError"});
});

test("optional Focus bytes are digest-pinned, scoped to the parent and independent of math",async()=>{
  const {loadSchoolFocusResources}=await import("./school-frame-loader.mjs");
  const {createHash}=await import("node:crypto");
  const data={images:{"asset-1":"data:image/webp;base64,AAAA"},scripts:{"three-studio":"data:text/javascript;charset=utf-8;base64,AAAA","nawa-live":"data:text/javascript;charset=utf-8;base64,AAAA"}};
  const raw=JSON.stringify(data),revision=createHash("sha256").update(raw).digest("hex");
  let calls=0,finish;
  const fetcher=async(path,opts)=>{calls++;assert.equal(path,"/school-original-preview/focus-resources/"+revision+".json");assert.equal(opts.headers,undefined);return new Response(raw);};
  assert.deepEqual(await loadSchoolFocusResources(revision,fetcher),data);
  await assert.rejects(loadSchoolFocusResources(revision,async()=>new Response(raw+" ")),/focus integrity/);
  await assert.rejects(loadSchoolFocusResources("../other",fetcher),/invalid focus revision/);
  assert.equal(calls,1);
  const link=new MessageChannel(),win=events();win.parent={postMessage(){}};
  const services=connectSchoolFrame(nonce,win,originalPilotOrigin,()=>link);
  const broker=createSchoolBroker({port:link.port2,features:caps,isCurrent:()=>true,client:{knowledgeMemory:async()=>memory},focusRevision:revision,
    loadFocus:(hash,_fetch,signal)=>{assert.equal(hash,revision);return new Promise((resolve,reject)=>{finish=()=>resolve(data);signal.addEventListener("abort",()=>reject(Error("closed")),{once:true});});}});
  link.port2.postMessage({type:"connected",nonce,capabilities:caps});
  try{
    await spin(()=>services.features().memory);
    assert.equal(finish,undefined);
    const loading=services.focus();await spin(()=>!!finish);
    assert.deepEqual(await services.memory(p),memory);
    finish();assert.deepEqual(await loading,data);
  }finally{broker.close();services.close();}
});

test("current entry revision unlocks verified cached boot without a second network round trip",async()=>{
  const source="<!doctype html><html>"+frameNonceMarker+"</html>",raw=packSchoolFrame(source);
  const revision=bundleSchoolFrame(source).manifest.revision;
  const cacheStorage={open:async()=>({match:async()=>new Response(raw,{headers:{"X-MedStep-Frame-Revision":revision}})})};
  let calls=0;
  const result=await loadOriginalFrame(async()=>{calls++;throw Error("unexpected network");},()=>{},undefined,undefined,{authorizedStatic:true,cacheStorage,expectedRevision:revision});
  assert.equal(result,source);assert.equal(calls,0);
});

test("static prefetch cannot mount before server enrollment or survive account rejection",async()=>{
  const win=events(),gate={hidden:false},status={textContent:""},enroll={...events(),hidden:true};
  const mount={hidden:true,children:[],replaceChildren(...nodes){this.children=nodes;}};
  let listener,resolveState,created=0,prefetchSignal,receivedToken;
  const doc={getElementById:id=>({schoolPilotGate:gate,schoolPilotStatus:status,schoolPilotEnroll:enroll,schoolPilotMount:mount}[id]),createElement(){created++;throw Error("unauthorized mount");}};
  const user={uid:"operator",emailVerified:true},auth={currentUser:user};
  const app=connectOriginalSchoolPilot({auth,subscribe:(_a,fn)=>{listener=fn;return ()=>{};},features:caps,
    preloadPublicFrame:true,doc,win,client:{state:()=>new Promise(resolve=>{resolveState=resolve;})},
    loadFrame:async(_fetch,_progress,signal,getToken,options)=>{prefetchSignal=signal;receivedToken=getToken;assert.equal(options.staticOnly,true);return "<!doctype html>"+frameNonceMarker;}});
  try{
    const checking=listener(user);await spin(()=>!!resolveState&&!!prefetchSignal);
    assert.equal(created,0);assert.equal(gate.hidden,false);assert.equal(receivedToken,undefined);
    resolveState({enrolled:false});await checking;
    assert.equal(created,0);assert.equal(prefetchSignal.aborted,true);assert.equal(enroll.hidden,false);
  }finally{app.close();}
});

test("a stalled binary/cache download is rescued by one native revision-pinned document without bearer or another enrollment",async()=>{
  const {loadSchoolEntryFrame}=await import("./school-frame-loader.mjs");
  const source="<!doctype html><html>"+frameNonceMarker+"</html>",revision=bundleSchoolFrame(source).manifest.revision;
  const calls=[];let stopped=false;
  const fetcher=async(path,request)=>{
    calls.push(path);assert.equal(request.headers?.Authorization,undefined);
    if(path.endsWith(".bin"))return new Promise((_,reject)=>request.signal.addEventListener("abort",()=>{stopped=true;reject(new DOMException("aborted","AbortError"));},{once:true}));
    assert.equal(path,"/school-original-preview/frame-document/"+revision+".json");
    assert.equal(request.credentials,"same-origin");
    return Response.json(source);
  };
  const start=Date.now();
  const value=await loadSchoolEntryFrame(fetcher,()=>{},undefined,undefined,{expectedRevision:revision,cacheStorage:null,hedgeMs:20,timeoutMs:1000});
  assert.equal(value,source);assert.ok(Date.now()-start<700);assert.equal(stopped,true);assert.equal(calls.length,2);
});

test("native document rejects stale/corrupted content and never accesses an unpinned path",async()=>{
  const {loadSchoolDocument}=await import("./school-frame-loader.mjs");
  const source="<!doctype html><html>"+frameNonceMarker+"</html>",revision=bundleSchoolFrame(source).manifest.revision;
  let calls=0;
  assert.equal(await loadSchoolDocument(revision,async()=>{calls++;return Response.json(source);}),source);
  await assert.rejects(loadSchoolDocument(revision,async()=>Response.json(source+"changed")),/document-integrity/);
  await assert.rejects(loadSchoolDocument("../account",async()=>{calls++;return Response.json(source);}),/document-revision/);
  assert.equal(calls,1);
  await assert.rejects(loadOriginalFrame(async()=>new Response(packSchoolFrame(source)),()=>{},undefined,undefined,{authorizedStatic:true,staticOnly:true,expectedRevision:"a".repeat(64),cacheStorage:null}),/school-frame-unavailable/);
});

test("native document and binary hang together; adaptive loader reports bounded safe transport diagnostics",async()=>{
  const {loadSchoolEntryFrame}=await import("./school-frame-loader.mjs");
  const revision="a".repeat(64);
  let seen=0;
  await assert.rejects(loadSchoolEntryFrame(async(_path,request)=>{seen++;return new Promise((_,reject)=>request.signal.addEventListener("abort",()=>reject(new DOMException("aborted","AbortError")),{once:true}));},()=>{},undefined,undefined,{expectedRevision:revision,cacheStorage:null,hedgeMs:10,timeoutMs:50}),e=>e.message==="school-entry-unavailable"&&/timeout/.test(e.diagnostic));
  assert.equal(seen,2);
});

test("the initial school document is inert and verified without a separate network request",async()=>{
  const {readEmbeddedSchoolFrame}=await import("./school-frame-loader.mjs");
  const {embedSchoolBoot}=await import("../auth-preview/school-frame-assets.mjs");
  const source='<!doctype html><script>const marker="'+frameNonceMarker+'";</script><div>hello</div>';
  const revision=bundleSchoolFrame(source).manifest.revision;
  const html=embedSchoolBoot(originalPilotHtml,source);
  const payload=html.match(/<script id="medstepSchoolBoot" type="application\/json">([\s\S]*?)<\/script>/)[1];
  assert.equal(payload.includes("<"),false);
  assert.equal(JSON.parse(payload),source);
  const node={tagName:"SCRIPT",getAttribute:()=> "application/json",textContent:payload};
  const doc={getElementById:id=>id==="medstepSchoolBoot"?node:null};
  assert.equal(await readEmbeddedSchoolFrame(doc,revision),source);
  await assert.rejects(readEmbeddedSchoolFrame(doc,"a".repeat(64)),{diagnostic:"E-integrity"});
  const controller=new AbortController();controller.abort();
  await assert.rejects(readEmbeddedSchoolFrame(doc,revision,controller.signal),{diagnostic:"E-cancelled"});
  await assert.rejects(readEmbeddedSchoolFrame({getElementById:()=>null},revision),{diagnostic:"E-missing"});
  node.textContent="corrupted";
  await assert.rejects(readEmbeddedSchoolFrame(doc,revision),{diagnostic:"E-invalid"});
});
test("embedded navigation caches one static source and rejects an older or tampered release",async()=>{
  const {rememberEmbeddedSchoolFrame,readCachedEmbeddedSchoolFrame}=await import("./school-frame-loader.mjs");
  const source="<!doctype html><html>"+frameNonceMarker+"</html>",revision=bundleSchoolFrame(source).manifest.revision;
  let saved=null;
  const store={open:async()=>({put:async(_path,response)=>{saved=response;},match:async()=>saved?.clone()})};
  assert.equal(await readCachedEmbeddedSchoolFrame(revision,store),null);
  assert.equal(await rememberEmbeddedSchoolFrame(source,revision,store),true);
  assert.equal(await readCachedEmbeddedSchoolFrame(revision,store),source);
  assert.equal(await readCachedEmbeddedSchoolFrame("0".repeat(64),store),null);
  saved=new Response(source+"tampered",{headers:{"X-MedStep-Frame-Revision":revision}});
  assert.equal(await readCachedEmbeddedSchoolFrame(revision,store),null);
  assert.equal(await rememberEmbeddedSchoolFrame(source+"corrupt",revision,store),false);
});
