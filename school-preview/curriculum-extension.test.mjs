import test from "node:test";
import assert from "node:assert/strict";
import {mathCatalog} from "./math-catalog.mjs";
import {draftUnits,sourceRegistry,conceptRecords,unitCrosswalk,knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {createSchoolKnowledge} from "./knowledge-engine.mjs";
import {examTopicIndex} from "./exam-topic-index.mjs";

test("every syllabus lesson is covered exactly once, with two examples and actionable practice, and valid references",()=>{
  const expected=mathCatalog.books.flatMap(b=>b.units.flatMap(u=>u.lessons.map(l=>l.id)));
  const all=draftUnits.flatMap(u=>u.lessons);
  assert.deepEqual(all.map(l=>l.id),expected);
  const allQuestions=all.flatMap(l=>l.concepts.flatMap(c=>c.questions));
  assert.equal(allQuestions.length,148);
  assert.equal(new Set(allQuestions.map(q=>q.id)).size,allQuestions.length);
  assert.equal(new Set(conceptRecords.map(c=>c.id)).size,70);
  for(const q of allQuestions){
    assert.equal(q.options.length,4,q.id);
    assert.equal(new Set(q.options).size,4,q.id);
    assert.ok(q.prompt?.length&&q.options[q.correct]&&q.hint?.length&&q.feedback?.length,q.id);
    assert.ok(Number.isInteger(q.correct)&&q.correct>=0&&q.correct<4,q.id);
  }
  for(const c of conceptRecords){
    assert.ok(c.blocks.some(b=>b.type==="text")&&c.blocks.some(b=>b.type==="example"&&b.steps.length>=2),c.id);
    assert.deepEqual(c.cards.map(x=>x.id).slice().sort(),["example","rule","trap"],c.id);
    assert.ok(c.cards.every(card=>card.text?.length),c.id);
    assert.ok(c.aliases.length>0,c.id);
    const unit=unitCrosswalk.find(u=>u.id===c.unitId);
    assert.ok(unit.lessons.some(l=>l.id===c.lessonId&&l.start===c.reference.lessonStart));
    assert.equal(c.reference.guideSourceId,unit.guide.sourceId);
    assert.deepEqual(c.reference.guideRange,[unit.guide.from,unit.guide.to]);
  }
});
test("all 66 exam groups map to real lessons and their exact question-page ranges without copying question text",()=>{
  const known=new Set(unitCrosswalk.flatMap(u=>u.lessons.map(l=>l.id)));
  assert.deepEqual(examTopicIndex.map(x=>x.items.length),[18,18,30]);
  for(const e of examTopicIndex){
    const ref=sourceRegistry.find(s=>s.id===e.sourceId);
    assert.equal(ref.role,"exam");
    assert.equal(new Set(e.items.map(i=>i.label)).size,e.items.length);
    for(const i of e.items){
      assert.ok(i.page>=ref.questions[0]&&i.page<=ref.questions[1]);
      assert.ok(i.lessons.length&&i.lessons.every(id=>known.has(id)),i.label+":"+i.lessons);
      assert.deepEqual(Object.keys(i).sort(),["kind","label","lessons","page"]);
    }
    const mc=e.items.filter(i=>i.kind==="mcq");
    assert.equal(mc.length,e.sourceId==="exam-2025"?30:10);
  }
});
test("all 70 concept titles yield a useful answer in Syrian dialect, with contextual follow-ups and private guide locators",()=>{
  const e=createSchoolKnowledge(knowledgeSnapshot());
  for(const c of conceptRecords){
    const a=e.ask("طيب شو يعني "+c.title+"؟");
    assert.equal(a.conceptId,c.id,c.title);
    assert.match(a.text,/دليل المعلم/);
    for(const [request,mode] of [["ما فهمت","simple"],["عطيني مثال","example"],["شو قانونها","rule"]]){
      const response=e.ask(request);assert.equal(response.conceptId,c.id,c.title);assert.equal(response.mode,mode);assert.doesNotMatch(response.text,/undefined/);
    }
  }
});
test("exam retrieval is topic-only, in Arabic-Indic digits and dialect, and unrelated questions never return a guessed exam",()=>{
  const e=createSchoolKnowledge(knowledgeSnapshot());
  assert.match(e.ask("دورة ٢٠٢٦").text,/مسألة 2/);
  assert.match(e.ask("الدورة الاستثنائية").text,/السويداء/);
  assert.match(e.ask("دورة 2025").text,/اختيار 30/);
  const related=e.ask("دورات التكامل المحدد");assert.equal(related.kind,"catalog");assert.match(related.text,/اختيار 30/);
  assert.match(e.ask("أسئلة وزارية عن المتتالية الحسابية").text,/دورة/);
  assert.equal(e.ask("اعطيني الحل الرسمي الكامل للدورة 2026").kind,"unavailable");
  assert.equal(e.ask("دورات الكيمياء").kind,"unavailable");
});
test("every unit has a scope-specific written-solution checklist, with no official grading claim",()=>{
  const e=createSchoolKnowledge(knowledgeSnapshot());
  for(const u of unitCrosswalk){
    const c=conceptRecords.find(c=>c.unitId===u.id);
    e.ask(c.title);
    const r=e.ask("كيف بدي اكتب الحل بالامتحان");
    assert.equal(r.mode,"method");assert.equal(r.conceptId,c.id);
    assert.match(r.text,/مو سلم تصحيح وزاري معتمد/);
    assert.ok(knowledgeSnapshot().solutionMethods[u.id].length===4);
  }
});
