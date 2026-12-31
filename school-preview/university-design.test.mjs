import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { renderUniversitySchoolDesign, schoolFixture, memoryBootstrap } from "./university-design.mjs";

test("school fixtures are original draft content, no saved scores or real student data",()=>{
  const f=schoolFixture(),lectures=JSON.parse(f.medstep_lectures),cards=JSON.parse(f.medstep_cards),quizzes=JSON.parse(f.medstep_manual_quizzes);
  assert.equal(lectures.length,65);
  assert.ok(lectures.every(l=>l.subject==="الرياضيات"&&l.dataUrl.startsWith("data:text/plain")));
  assert.equal(cards.length,70);assert.equal(quizzes.length,64);
  for(const q of quizzes.flatMap(x=>x.questions))assert.ok(["a","b","c","d"].includes(q.correctOption)&&q.options[q.correctOption]);
  assert.equal(quizzes.find(q=>q.lectureId==="school-continuity").questions.length,2);
  assert.equal(Object.keys(f).some(k=>/result|account|token|email/i.test(k)),false);
});

test("memory storage cannot read or mutate real storage, and fetch allows only local data/blob",async()=>{
  let calls=0;
  const real={getItem:()=>{throw Error("read real storage");}};
  const window={localStorage:real,sessionStorage:real,fetch:async()=>{calls++;return "local"}};
  vm.runInNewContext("("+memoryBootstrap.toString()+")({medstep_cards:'[]'})",{window});
  assert.notEqual(window.localStorage,real);
  assert.equal(window.localStorage.getItem("medstep_cards"),"[]");
  window.localStorage.setItem("new","yes");assert.equal(window.localStorage.getItem("new"),"yes");
  window.localStorage.removeItem("new");assert.equal(window.localStorage.getItem("new"),null);
  await assert.rejects(window.fetch("https://medstep.zeynmuhammed97.workers.dev/api/student/anything"));
  await assert.rejects(window.fetch("/api/student/anything"));
  assert.equal(calls,0);
  assert.equal(await window.fetch("data:text/plain,test"),"local");assert.equal(calls,1);
});

test("full university HTML, CSS and scripts retained; no second school page or Nuwa nav",async()=>{
  const source=await readFile(new URL("../index.html",import.meta.url),"utf8");
  const {html,outer,used}=await renderUniversitySchoolDesign();
  assert.equal(used.length,17);
  for(const id of ["homeView","lecturesView","cardsView","quizzesView","statsView","plannerView","focusView","settingsView","medstepAIModal","medstepGuideToggle","medstepAIQuestion","smartPlanCreateForm","focusPageTitle"]){
    assert.match(html,new RegExp('id="'+id+'"'));
  }
  const home=source.slice(source.indexOf('<div id="homeView"'),source.indexOf('<div id="statsView"')).replaceAll("<span>المحاضرات</span>","<span>المقررات</span>");
  assert.ok(html.includes(home),"university home must not be recreated");
  const nav=html.slice(html.indexOf('<nav class="main-navigation"'),html.indexOf('<main class="workspace-main">'));
  assert.deepEqual([...nav.matchAll(/data-view="([^"]+)"/g)].map(x=>x[1]),["home","focus","lectures","cards","quizzes","stats","planner"]);
  assert.match(html,/<style data-university-source="style.css">/);
  assert.match(html,/<style data-university-source="medstep-nuwa-map.css">/);
  assert.match(html,/<script data-university-source="app.js" src="data:text\/javascript/);
  assert.match(html,/<script data-university-source="smart-planner.js" src="data:text\/javascript/);
  assert.match(html,/<script data-university-source="three-studio.js" src="data:text\/javascript/);
  assert.match(html,/<script data-university-source="medstep-site-guide.js" src="data:text\/javascript/);
  assert.doesNotMatch(html,/<script\b[^>]*src="(?!data:)/);
  assert.doesNotMatch(html,/<link[^>]*rel="manifest"|student\.mjs|student\.css/);
  assert.match(outer,/sandbox="allow-scripts allow-downloads"/);
  assert.doesNotMatch(outer,/sandbox="[^"]*allow-same-origin/);
  assert.match(outer,/script-src 'unsafe-inline' data: blob:/);
  assert.match(outer,/connect-src data: blob:/);
  let parsed=Buffer.from(outer.match(/atob\("([A-Za-z0-9+/=]+)"\)/)[1],"base64").toString();
  assert.equal(parsed,html);
  // Verify every original embedded script parses as JavaScript. Source content,
  // not the school's previous imitation, is the code this preview executes.
  const scripts=[...html.matchAll(/<script data-university-source="([^"]+)" src="data:text\/javascript;charset=utf-8;base64,([^"]+)"><\/script>/g)];
  assert.equal(scripts.length,19);
  for(const [,file,encoded] of scripts)new vm.Script(Buffer.from(encoded,"base64").toString(),{filename:file});
});

test("embedded local knowledge drives the original conversation and preserves its offline boundary",async()=>{
  const {html}=await renderUniversitySchoolDesign();
  const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
  assert.match(script,/createSchoolKnowledge/);
  const handlers={};
  const input={value:"",addEventListener:(name,fn)=>handlers[name]=fn};
  const button={addEventListener:(name,fn)=>handlers[name]=fn};
  let renders=0,syncs=0;
  const env={
    window:null,document:{readyState:"complete",getElementById:id=>id==="medstepAIQuestion"?input:id==="medstepAISearchButton"?button:null,querySelectorAll:()=>[],addEventListener:()=>{}},
    medStepAIConversation:[],medStepAIConversationsByLecture:{},medStepAICurrentLectureId:"school",
    medStepAIRenderConversation:()=>renders++,medStepAISyncSendButton:()=>syncs++,
    medStepAISearchLecture:()=>{throw Error("original network call must not run")}
  };
  env.window=env;
  vm.runInNewContext(script,env);
  input.value="اشرح المتتالية الحسابية";handlers.click({preventDefault(){},stopImmediatePropagation(){}});
  assert.match(env.medStepAIConversation.at(-1).sourceNote,/قيد مراجعة/);
  assert.equal(input.value,"");
  input.value="متتالية حسابية: u1=2، r=3، احسب u5";handlers.keydown({key:"Enter",preventDefault(){},stopImmediatePropagation(){}});
  assert.match(env.medStepAIConversation.at(-1).text,/= 14/);
  input.value="متتالية حسابية: u₁=٢، r=٣، أوجد u₅";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).sourceNote,/استُرجعت النتيجة/);
  input.value="تكامل sin(x)";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/لا يوجد جواب موثوق/);
  assert.equal(renders,4);assert.equal(syncs,4);
  assert.equal(env.medStepAIConversationsByLecture.school.length,8);
  input.value="شو يعني المتتاليه الحسابيه؟";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).sourceNote,/قيد مراجعة/);
  input.value="ما فهمت";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/خلينا نبسطها/);
  env.medStepAICurrentLectureId="other-school-chat";env.medStepAIConversation=[];
  input.value="عطيني مثال";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/أي درس/);
  input.value="شو يعني المتتالية الهندسية";await env.medStepAISearchLecture();
  env.medStepAIConversation=[]; // cleared same conversation
  input.value="ما فهمت";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/أي درس/);
  input.value="احسب نهاية (x^2-4)/(x-2) عند x=2";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/النهاية = 4/);
  input.value="صحح حلي: البسط=(x-2)(x+2)؛ المقام=x+2؛ النهاية=4";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/البسط: صحيحة حسابياً/);
  assert.match(env.medStepAIConversation.at(-1).text,/المقام: فيها خطأ/);
  env.medStepAIConversation=[];
  input.value="صحح حلي: النهاية=4";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/ابعتلي المسألة أول شي/);
});

test("authenticated original export runs the same chat, with verified memory and consented AI through only a private port",async()=>{
  const {MessageChannel}=await import("node:worker_threads");
  const {createSchoolBroker,originalPilotOrigin,frameNonceMarker}=await import("./original-school-pilot.mjs");
  const {createSchoolKnowledge}=await import("./knowledge-engine.mjs");
  const {knowledgeSnapshot}=await import("./knowledge-catalog.mjs");
  const {relatedDrafts}=await import("./open-math-assistant.mjs");
  const {html}=await renderUniversitySchoolDesign({authenticated:true});
  assert.equal(html.split(frameNonceMarker).length,2);
  assert.doesNotMatch(html,/<script\b[^>]*src="(?!data:)/);
  assert.match(html,/connect-src data: blob:/);
  const original=await readFile(new URL("../index.html",import.meta.url),"utf8");
  assert.ok(html.includes(original.slice(original.indexOf('<div id="homeView"'),original.indexOf('<div id="statsView"')).replaceAll("<span>المحاضرات</span>","<span>المقررات</span>")));
  const nonce="ffffffffffffffffffffffffffffffff",script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1].replace(frameNonceMarker,nonce);
  const handlers={},listeners=new Map(),ready=[];
  const input={value:"",setAttribute(){},addEventListener:(name,fn)=>handlers[name]=fn};
  const button={addEventListener:(name,fn)=>handlers[name]=fn};
  let consent=false,confirmCalls=0,memoryCalls=0,openCalls=0,heldMemory,heldOpen,holdMemory=false,holdOpen=false;
  const question="المتتالية الحسابية تبدأ عند الرتبة 1 وقيمتها 2 وأساسها 3، قديش الحد الخامس؟";
  const candidate="متتالية حسابية: u1=2، r=3، احسب u5";
  const modelDraft={source:"ai-draft",kind:"draft",text:"مسودة الحل المبني على صيغة الحد العام.",contextIds:relatedDrafts(question).map(c=>c.id),candidate};
  let childPort;
  class ObservedChannel extends MessageChannel {
    constructor(){super();childPort=this.port1;}
  }
  const env={
    window:null,parent:{postMessage:(m,target,ports)=>ready.push({m,target,ports})},MessageChannel:ObservedChannel,setTimeout,clearTimeout,
    addEventListener:(n,fn)=>{if(!listeners.has(n))listeners.set(n,new Set());listeners.get(n).add(fn);},
    removeEventListener:(n,fn)=>listeners.get(n)?.delete(fn),
    document:{readyState:"complete",getElementById:id=>id==="medstepAIQuestion"?input:id==="medstepAISearchButton"?button:null,querySelectorAll:()=>[],addEventListener:()=>{}},
    medStepAIConversation:[],medStepAIConversationsByLecture:{},medStepAICurrentLectureId:"first",medStepAIConversationLoadToken:0,
    medStepAIRenderConversation(){},medStepAISyncSendButton(){},medStepAISetThinkingState(){},
    medStepConfirm:async()=>{confirmCalls++;return consent;},medStepAISearchLecture:()=>{throw Error("original network call must not run")}
  };
  env.window=env;
  const kernel=createSchoolKnowledge(knowledgeSnapshot());
  let broker,port;
  const client={
    knowledgeMemory:async problem=>{memoryCalls++;const result={...kernel.verifyProblem(problem),source:memoryCalls===1?"central-saved":"central-hit"};return holdMemory?new Promise(resolve=>{heldMemory=()=>resolve(result);}):result;},
    openMath:async(q,yes)=>{openCalls++;assert.equal(q,question);assert.equal(yes,true);return holdOpen?new Promise(resolve=>{heldOpen=()=>resolve(modelDraft);}):modelDraft;}
  };
  const ask=async q=>{input.value=q;await env.medStepAISearchLecture();};
  const spin=async condition=>{for(let i=0;i<50&&!condition();i++)await new Promise(resolve=>setImmediate(resolve));assert.ok(condition());};
  try{
    vm.runInNewContext(script,env);
    assert.deepEqual(JSON.parse(JSON.stringify(ready.map(({m,target})=>({m,target})))),[{m:{type:"medstep-school-ready",nonce},target:originalPilotOrigin}]);
    assert.equal(ready[0].ports.length,1);port=ready[0].ports[0];
    broker=createSchoolBroker({port,features:{memory:true,openMath:true},isCurrent:()=>true,client});
    // Observe delivery on the real child port, after its onmessage handler,
    // rather than guessing that a fixed sleep is long enough under CI load.
    const acknowledged=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("private-channel acknowledgement timed out")),5000);
      childPort.addEventListener("message",function received(event){
        if(event.data?.type!=="connected"||event.data.nonce!==nonce)return;
        childPort.removeEventListener("message",received);clearTimeout(timer);resolve();
      });
    });
    port.postMessage({type:"connected",nonce,capabilities:{memory:true,openMath:true}});
    await acknowledged;
    await ask("اشرحلي الكسور");assert.match(env.medStepAIConversation.at(-1).text,/المقامات/);
    await ask("ارسم التابع الاسي");assert.equal(env.medStepAIConversation.at(-1).schoolGraphs[0].expression,"exp(x)");
    await ask("شو يعني المتتالية الحسابية");assert.equal(memoryCalls,0);assert.equal(openCalls,0);
    await ask(candidate);assert.equal(memoryCalls,1);assert.match(env.medStepAIConversation.at(-1).sourceNote,/تم حفظ النتيجة الموثوقة في ذاكرة نُوى المركزية/);
    await ask(candidate);assert.equal(memoryCalls,2);assert.match(env.medStepAIConversation.at(-1).sourceNote,/استُرجعت النتيجة الموثوقة/);
    await ask("صحح حلي: الناتج=14");assert.equal(memoryCalls,2);assert.match(env.medStepAIConversation.at(-1).text,/صحيحة حسابياً/);
    await ask("حل معادلة اسمي طالب");assert.equal(confirmCalls,0);
    await ask(question);assert.equal(confirmCalls,1);assert.equal(openCalls,0);
    consent=true;await ask(question);assert.equal(openCalls,1);assert.equal(memoryCalls,2);
    assert.match(env.medStepAIConversation.at(-1).sourceNote,/لم تُتحقق صحتها آلياً أو من مدرس/);
    assert.match(env.medStepAIConversation.at(-1).sourceNote,/لم تُحفظ هذه الإجابة في الذاكرة المركزية/);
    assert.match(env.medStepAIConversation.at(-1).text,/صياغة مقترحة/);
    await ask(candidate);assert.equal(memoryCalls,3);assert.equal(openCalls,1);
    // Clear while a central response is in flight. The original clear control
    // uses session-only clearing, without invoking university IndexedDB/sync.
    holdMemory=true;input.value=candidate;
    const inflight=env.medStepAISearchLecture();await spin(()=>!!heldMemory);
    await env.medStepAIClearConversation();assert.equal(env.medStepAIConversation.length,0);
    heldMemory();await inflight;assert.equal(env.medStepAIConversation.length,0);
    holdMemory=false;
    // Changing to a different original conversation also discards open drafts.
    holdOpen=true;input.value=question;const pendingDraft=env.medStepAISearchLecture();await spin(()=>!!heldOpen);
    env.medStepAICurrentLectureId="second";env.medStepAIConversation=[];env.medStepAIConversationLoadToken++;
    heldOpen();await pendingDraft;assert.equal(env.medStepAIConversation.length,0);
    await ask("عطيني مثال");assert.match(env.medStepAIConversation.at(-1).text,/أي درس/);
  }finally{
    for(const fn of listeners.get("pagehide")??[])fn({});
    broker?.close();port?.close();
  }
});

test("fast school startup retains every original study script and receives static foundations through the private bridge",async()=>{
  const {packSchoolFrame}=await import("../auth-preview/school-frame-assets.mjs");
  const {createHash}=await import("node:crypto");
  const {html,focusPayload,focusRevision,used}=await renderUniversitySchoolDesign({authenticated:true,fast:true});
  const legacy=await renderUniversitySchoolDesign({authenticated:true});
  assert.equal(used.length,17);
  assert.match(html,/<meta name="medstep-school-foundations" content="bridge">/);
  assert.doesNotMatch(html,/مركز الابعاد المتناسبة لنقطتين/);
  assert.match(legacy.html,/مركز الابعاد المتناسبة لنقطتين/);
  assert.ok(packSchoolFrame(html).length<1024*1024);
  assert.ok(packSchoolFrame(html).length<packSchoolFrame(legacy.html).length*.2);
  assert.equal(createHash("sha256").update(focusPayload).digest("hex"),focusRevision);
  assert.ok(html.includes('content="'+focusRevision+'"'));
  const focus=JSON.parse(focusPayload);
  assert.ok(Object.keys(focus.images).length>10);
  assert.ok(Object.values(focus.images).every(v=>!html.includes(v)));
  assert.ok(!html.includes('data-university-source="three-studio.js"'));
  assert.ok(!html.includes('data-university-source="nawa-live.js"'));
  const scripts=[...html.matchAll(/<script data-university-source="([^"]+)">([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,17);
  for(const [,file,source] of scripts)new vm.Script(source,{filename:file});
  for(const [file,url] of Object.entries(focus.scripts))new vm.Script(Buffer.from(url.split(",")[1],"base64").toString(),{filename:file});
  assert.ok(html.includes('id="medstepGuideToggle"'));
});
