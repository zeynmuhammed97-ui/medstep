import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {sourceRegistry,unitCrosswalk,conceptRecords,knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {createSchoolKnowledge} from "./knowledge-engine.mjs";

test("all seven provided PDF identities and all 14 units have bounded textbook and guide references",()=>{
  assert.equal(sourceRegistry.length,7);
  assert.equal(new Set(sourceRegistry.map(s=>s.sha256)).size,7);
  for(const s of sourceRegistry)assert.match(s.sha256,/^[0-9a-f]{64}$/);
  assert.equal(unitCrosswalk.length,14);
  assert.equal(unitCrosswalk.flatMap(u=>u.lessons).length,63);
  for(const u of unitCrosswalk)for(const ref of [u.textbook,u.guide]){
    const s=sourceRegistry.find(s=>s.id===ref.sourceId);
    assert.ok(ref.from>0&&ref.to>=ref.from&&ref.to<=s.pages);
  }
  assert.deepEqual(unitCrosswalk[0].guide,{sourceId:"guide-1",from:2,to:21,scope:"unit-reference"});
  assert.equal(sourceRegistry.find(s=>s.id==="exam-2026").answerKind,"ministry-attributed-unverified");
  assert.equal(sourceRegistry.find(s=>s.id==="exam-2025").answerKind,"teacher-worked");
});
test("only two lessons and seven concepts have explicitly unreviewed teaching content",()=>{
  assert.equal(unitCrosswalk.flatMap(u=>u.lessons).filter(l=>l.status==="review-draft").length,2);
  assert.equal(conceptRecords.length,7);
  assert.ok(conceptRecords.every(c=>c.status==="review-draft"&&c.origin==="original-medstep-draft"&&c.blocks.length>0));
  const e=createSchoolKnowledge(knowledgeSnapshot());
  for(const c of conceptRecords){
    const result=e.ask("اشرح "+c.title);
    assert.equal(result.kind,"draft-knowledge");
    assert.equal(result.conceptId,c.id);
    assert.match(result.text,/قيد مراجعة/);
  }
  assert.equal(e.ask("اشرح التكامل المحدد وخواصه").kind,"reference-only");
  assert.equal(e.ask("فهرس الرياضيات").kind,"catalog");
});
test("exact supported arithmetic parameters survive normalization and share a cache without student data",()=>{
  const cache=new Map(),a=createSchoolKnowledge(knowledgeSnapshot(),cache),b=createSchoolKnowledge(knowledgeSnapshot(),cache);
  const first=a.ask("متتالية حسابية: u1=2، r=3، احسب u5");
  assert.equal(first.kind,"verified-calculation");assert.equal(first.value,"14");
  const again=b.ask("متتالية حسابية: u₁=٢؛ r=٣، أوجد u₅؟");
  assert.equal(again.kind,"cache-hit");assert.equal(again.key,first.key);
  assert.deepEqual([...cache.values()],["14"]);assert.equal(cache.size,1);
  assert.equal(b.ask("متتالية حسابية: u1=2، r=-3، احسب u5").value,"-10");
  assert.equal(b.ask("متتالية حسابية: u1=2، r=3، احسب u6").value,"17");
  assert.equal(cache.size,3);
});
test("geometric negative and zero ratio, inclusive starting index, no division or 0^0 ambiguity",()=>{
  const e=createSchoolKnowledge(knowledgeSnapshot());
  assert.equal(e.ask("متتالية هندسية: u0=3، q=-2، احسب u3").value,"-24");
  assert.equal(e.ask("متتالية هندسية: u2=7، q=0، احسب u2").value,"7");
  assert.equal(e.ask("متتالية هندسية: u2=7، q=0، احسب u3").value,"0");
  assert.equal(e.ask("متتالية هندسية: u2=7، q=1، احسب u30").value,"7");
});
test("never reuse a similar but unsupported problem or store identifying/free-text questions",()=>{
  const cache=new Map(),e=createSchoolKnowledge(knowledgeSnapshot(),cache);
  for(const q of ["ما حل مسألة المتتالية الحسابية؟","متتالية حسابية: u1=2، r=3، احسب المجموع","متتالية حسابية: u1=2، q=3، احسب u5","متتالية حسابية: u5=2، r=3، احسب u1","متتالية حسابية: u1=2، r=3، احسب u99","متتالية حسابية: u1=2، r=3، احسب u5، اسمي طالب","أثبت أن المتتالية الحسابية تنتهي عند 5","<script>","أوجد 1/0"]){
    assert.equal(e.ask(q).kind,"unavailable",q);
  }
  assert.equal(cache.size,0);
});
test("incorrect, version-mismatched or arbitrary cached content never becomes trusted output",()=>{
  const cache=new Map(),snapshot=knowledgeSnapshot(),e=createSchoolKnowledge(snapshot,cache);
  const q="متتالية حسابية: u1=2، r=3، احسب u5";
  const result=e.ask(q);cache.set(result.key,"<script>");
  const corrected=e.ask(q);assert.equal(corrected.kind,"verified-calculation");assert.equal(corrected.value,"14");
  assert.equal(cache.get(result.key),"14");assert.ok(!corrected.text.includes("<script>"));
  assert.equal(createSchoolKnowledge({...snapshot,version:"new"},cache).ask(q).kind,"verified-calculation");
});
test("exportable browser function is self-contained, bounded and preserves source status",()=>{
  const engine=vm.runInNewContext("("+createSchoolKnowledge.toString()+")("+JSON.stringify(knowledgeSnapshot())+")");
  assert.equal(engine.ask("المتتالية الحسابية").kind,"draft-knowledge");
  assert.equal(engine.ask("متتالية حسابية: u1=1، r=5، احسب u3").value,"11");
  assert.equal(engine.ask("متتالية حسابية: u1=1، r=5، احسب u3").kind,"cache-hit");
});
test("cache is bounded at 256 canonical entries",()=>{
  const cache=new Map(),e=createSchoolKnowledge(knowledgeSnapshot(),cache);
  for(let i=0;i<300;i++)assert.equal(e.ask("متتالية حسابية: u1="+i+"، r=1، احسب u5").kind,"verified-calculation");
  assert.equal(cache.size,256);
});
