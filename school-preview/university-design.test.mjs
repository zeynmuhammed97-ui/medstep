import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { renderUniversitySchoolDesign, schoolFixture, memoryBootstrap } from "./university-design.mjs";

test("school fixtures are original draft content, no saved scores or real student data",()=>{
  const f=schoolFixture(),lectures=JSON.parse(f.medstep_lectures),cards=JSON.parse(f.medstep_cards),quizzes=JSON.parse(f.medstep_manual_quizzes);
  assert.equal(lectures.length,12);
  assert.ok(lectures.every(l=>l.subject==="الرياضيات"&&l.dataUrl.startsWith("data:text/plain")));
  assert.equal(cards.length,15);assert.equal(quizzes.length,11);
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
  assert.match(env.medStepAIConversation.at(-1).text,/قيد مراجعة/);
  assert.equal(input.value,"");
  input.value="متتالية حسابية: u1=2، r=3، احسب u5";handlers.keydown({key:"Enter",preventDefault(){},stopImmediatePropagation(){}});
  assert.match(env.medStepAIConversation.at(-1).text,/= 14/);
  input.value="متتالية حسابية: u₁=٢، r=٣، أوجد u₅";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/استُرجعت النتيجة/);
  input.value="تكامل sin(x)";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/لا يوجد جواب موثوق/);
  assert.equal(renders,4);assert.equal(syncs,4);
  assert.equal(env.medStepAIConversationsByLecture.school.length,8);
  input.value="شو يعني المتتاليه الحسابيه؟";await env.medStepAISearchLecture();
  assert.match(env.medStepAIConversation.at(-1).text,/قيد مراجعة/);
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
