import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {sourceRegistry,unitCrosswalk,conceptRecords,knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {createStructuredMath} from "./structured-math.mjs";
import {createVerifiedLimits} from "./verified-limits.mjs";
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
test("all 63 lessons and 70 concepts have explicitly unreviewed teaching content",()=>{
  assert.equal(unitCrosswalk.flatMap(u=>u.lessons).filter(l=>l.status==="review-draft").length,63);
  assert.equal(conceptRecords.length,70);
  assert.ok(conceptRecords.every(c=>c.status==="review-draft"&&c.origin==="original-medstep-draft"&&c.blocks.length>0));
  const e=createSchoolKnowledge(knowledgeSnapshot());
  for(const c of conceptRecords){
    const result=e.ask("اشرح "+c.title);
    assert.equal(result.kind,"draft-knowledge");
    assert.equal(result.conceptId,c.id);
    assert.match(result.text,/قيد مراجعة/);
  }
  assert.equal(e.ask("اشرح التكامل المحدد وخواصه").kind,"draft-knowledge");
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
  const engine=vm.runInNewContext("("+createSchoolKnowledge.toString()+")("+JSON.stringify(knowledgeSnapshot())+",undefined,("+createVerifiedLimits.toString()+")(("+createStructuredMath.toString()+")()))");
  assert.equal(engine.ask("المتتالية الحسابية").kind,"draft-knowledge");
  assert.equal(engine.ask("متتالية حسابية: u1=1، r=5، احسب u3").value,"11");
  assert.equal(engine.ask("متتالية حسابية: u1=1، r=5، احسب u3").kind,"cache-hit");
});
test("cache is bounded at 256 canonical entries",()=>{
  const cache=new Map(),e=createSchoolKnowledge(knowledgeSnapshot(),cache);
  for(let i=0;i<300;i++)assert.equal(e.ask("متتالية حسابية: u1="+i+"، r=1، احسب u5").kind,"verified-calculation");
  assert.equal(cache.size,256);
});

test("natural Syrian topic phrases select the exact concept, including common spelling and polite vocatives",()=>{
  const e=createSchoolKnowledge(knowledgeSnapshot());
  for(const [q,id] of [
    ["شو يعني المتتاليه الحسابيه؟","sequence-arithmetic"],
    ["بدي افهم شو يعني المتتاليه الحسابيه","sequence-arithmetic"],
    ["شلون بدي احسب الحد العام للمتتالية الحسابية","sequence-arithmetic"],
    ["يا نوى، فهمني عن المتتالية الهندسية","sequence-geometric"],
    ["طيب ممكن تشرحلي المتتالية الحسابية","sequence-arithmetic"],
    ["هلق شو هو البرهان بالتدريج؟","induction-principle"],
    ["شلون بعرف اذا المتتالية متزايدة أو متناقصة","sequence-monotonicity"],
    ["ماني فاهم القابلية للقسمة","induction-divisibility"],
    ["شو قانون المتتالية الحسابية","sequence-arithmetic"],
    ["شو يعني الحصر بالتدريج","induction-bounds"]
  ]) {
    const result=e.ask(q);assert.equal(result.kind,"draft-knowledge",q);assert.equal(result.conceptId,id,q);
  }
});
test("topic follow-ups use a session-local last concept and distinct teaching cards",()=>{
  const e=createSchoolKnowledge(knowledgeSnapshot());
  assert.equal(e.ask("ما فهمت").kind,"clarify");
  const original=e.ask("شو يعني المتتالية الحسابية");
  assert.equal(original.mode,"full");
  const simple=e.ask("ما فهمت");assert.equal(simple.conceptId,original.conceptId);assert.equal(simple.mode,"simple");assert.match(simple.text,/خلينا نبسطها/);assert.notEqual(simple.text,original.text);
  const example=e.ask("طيب عطيني مثال");assert.equal(example.mode,"example");assert.match(example.text,/مثال مختلف/);
  const rule=e.ask("شو قانونها");assert.equal(rule.mode,"rule");assert.match(rule.text,/هاي القاعدة/);
  e.ask("يعطيك العافية");assert.equal(e.ask("عطيني مثال").conceptId,original.conceptId);
  e.resetContext();assert.equal(e.ask("عطيني مثال").kind,"clarify");
  e.ask("شو يعني المتتالية الهندسية");
  assert.equal(e.ask("مو فاهم التكامل المحدد وخواصه").kind,"draft-knowledge");
  assert.equal(e.ask("عطيني مثال").conceptId,"school-definite-integrals");
  assert.equal(e.ask("اشرح موضوع غير موجود").kind,"unavailable");
  assert.equal(e.ask("عطيني مثال").kind,"clarify");
});
test("colloquial structured calculation preserves all signs, indices, types and cache equivalence",()=>{
  const cache=new Map(),e=createSchoolKnowledge(knowledgeSnapshot(),cache);
  const formal=e.ask("متتالية حسابية: u1=2، r=3، احسب u5");
  const dialect=e.ask("عندي متتاليه حسابيه فيها u₁=٢، r=٣، قديش u₅؟");
  assert.equal(dialect.kind,"cache-hit");assert.equal(dialect.key,formal.key);
  assert.equal(e.ask("طيب عندي متتالية حسابية: u1=2، r=-3، بدي احسب u5").value,"-10");
  assert.equal(e.ask("عندي متتالية هندسية فيها u0=3، q=-2، قديش u3؟").value,"-24");
  assert.equal(e.ask("عندي متتالية هندسية: u0=3، q=2، شلون بدي احسب u3").value,"24");
  assert.equal(cache.size,4);
});
test("dialect grammar refuses ambiguous/negated/unsupported questions without caching or carrying wrong context",()=>{
  const cache=new Map(),e=createSchoolKnowledge(knowledgeSnapshot(),cache);
  for(const q of ["ما بدي شرح المتتالية الحسابية","مو متتالية حسابية: u1=2، r=3، قديش u5","متتالية حسابية فيها u1=2، r=3، قديش المجموع","عندي متتالية هندسية فيها u0=3، r=-2، قديش u3","عندي متتالية حسابية فيها u1=2، r=3، قديش u5 إذا كان r=4","طيب حللي مسألة المتتالية الحسابية","عندي متتالية حسابية فيها u1=2، r=3، قديش u5، انا محمد"]){
    assert.equal(e.ask(q).kind,"unavailable",q);
  }
  assert.equal(cache.size,0);
  assert.equal(e.ask("شو الفرق بين الحسابية والهندسية").kind,"draft-comparison");
  assert.equal(e.ask("شو القانون").kind,"clarify");
  assert.equal(e.ask("مرحبا نوى").kind,"greeting");
});

test("second unit draft includes all eight lessons, distinct references, original questions, and tutor follow-ups",async()=>{
  const {limitsUnit}=await import("./limits-unit.mjs");
  const lessonIds=unitCrosswalk.find(u=>u.id==="limits-continuity").lessons.map(l=>l.id);
  assert.deepEqual(limitsUnit.lessons.map(l=>l.id),lessonIds);
  const engine=createSchoolKnowledge(knowledgeSnapshot());
  const questions=limitsUnit.lessons.flatMap(l=>l.concepts.flatMap(c=>c.questions));
  assert.equal(questions.length,16);
  assert.equal(new Set(questions.map(q=>q.id)).size,16);
  for(const q of questions){
    assert.equal(q.options.length,4);assert.equal(new Set(q.options).size,4);
    assert.ok(q.options[q.correct]&&q.hint&&q.feedback);
  }
  for(const c of conceptRecords.filter(c=>c.unitId===limitsUnit.id)){
    assert.deepEqual(c.reference.unitRange,[19,66]);assert.deepEqual(c.reference.guideRange,[22,73]);
    assert.equal(engine.ask("هلق شو يعني "+c.aliases[0]+"؟").conceptId,c.id);
    for(const [p,mode] of [["ما فهمت","simple"],["عطيني مثال","example"],["شو قانونها","rule"]]){
      const result=engine.ask(p);assert.equal(result.conceptId,c.id);assert.equal(result.mode,mode);assert.ok(!result.text.includes("undefined"));
    }
  }
  assert.equal(engine.ask("النهايات").kind,"catalog");
});
test("verified sums use exact rank, independently checked integer arithmetic and distinct cache keys",()=>{
  const e=createSchoolKnowledge(knowledgeSnapshot());
  const term=e.ask("متتالية حسابية: u1=2، r=3، احسب u5");
  const sum=e.ask("عندي متتالية حسابية فيها u₁=٢، r=٣، قديش مجموع الحدود من u₁ إلى u₅؟");
  assert.equal(sum.value,"40");assert.notEqual(sum.key,term.key);assert.match(sum.key,/:sum$/);
  assert.match(sum.text,/الجمع المباشر/);
  assert.equal(e.ask("متتالية حسابية: u1=2، r=3، احسب مجموع الحدود من u1 إلى u5").kind,"cache-hit");
  for(const [type,first,step,from,to,value] of [
    ["arithmetic",2,-3,1,5,"-20"],["arithmetic",-2,0,1,5,"-10"],
    ["geometric",3,2,1,4,"45"],["geometric",3,-2,1,4,"-15"],
    ["geometric",7,0,2,5,"7"],["geometric",7,1,2,5,"28"],["geometric",-7,0,2,2,"-7"]
  ])assert.equal(e.verifyProblem({type,first,step,from,to,operation:"sum"}).value,value);
  assert.equal(e.ask("متتالية حسابية: u1=2، r=3، احسب مجموع الحدود من u2 إلى u5").kind,"unavailable");
  assert.equal(e.verifyProblem({type:"arithmetic",first:2,step:3,from:1,to:5,operation:"term"}),null);
  assert.equal(e.verifyProblem({type:"arithmetic",first:2,step:3,from:1,to:5,operation:"sum",raw:"private"}),null);
});
