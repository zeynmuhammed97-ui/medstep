import {test} from "node:test";
import assert from "node:assert/strict";
import {createSchoolPractice,schoolThinkingLabel} from "./school-practice.mjs";
import {foundationTopics} from "./math-foundations.mjs";
import {knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {createSchoolMathFormatter} from "./school-chat-math.mjs";
import {relatedDrafts,validOpenMathRequest} from "./open-math-assistant.mjs";
const setup=()=>createSchoolPractice(foundationTopics,knowledgeSnapshot());
test("practice understands Syrian requests, remembers subject, and generates ten unique difficult rational drills without AI",()=>{
  const p=setup(),r=p.reply("عطيني 10 تمارين صعبة",["foundation-rational"],{expression:"1/(x-2)"});
  assert.equal(r.kind,"practice");assert.match(r.text,/10 تمارين.*العبارات الكسرية/);
  const qs=r.text.split("\n").filter(x=>/^\d+\./.test(x));assert.equal(qs.length,10);assert.equal(new Set(qs.map(x=>x.replace(/^\d+\. /,""))).size,10);
  assert.match(qs[0],/الثقب والمقارب/);
  const solutions=p.reply("الحلول",r.contextIds);assert.equal(solutions.text.split("\n").filter(x=>/^\d+\./.test(x)).length,10);
  assert.match(solutions.text,/المقارب/);
  p.reset();assert.equal(p.reply("الحلول"),null);
});
test("practice asks for topic, supports spoken count, and does not claim unrelated questions",()=>{
  const p=setup();assert.equal(p.reply("عدلي عشر أسئلة").kind,"clarify");
  const r=p.reply("الكسور");assert.match(r.text,/10 تمارين/);assert.deepEqual(r.contextIds,["foundation-fractions"]);
  assert.equal(p.reply("عطيني تمارين عن التفاضل الجزئي",["foundation-fractions"]),null);
  assert.equal(p.reply("اشرحلي كتاب"),null);
  assert.equal(p.reply("اختبرني",["foundation-fractions"]),null);
});
test("all prerequisite topics can generate a drill and key; thinking copy follows intent",()=>{
  for(const t of foundationTopics){const p=setup(),id="foundation-"+t[0],r=p.reply("عطيني 3 تمارين صعبة",[id]);assert.equal(r?.kind,"practice",id);assert.equal(p.reply("الحلول",[id]).kind,"practice");}
  for(const [q,label] of [["عدلي عشر أسئلة","جاري إعداد الأسئلة"],["ارسم التابع","جاري رسم التابع"],["عطيني مثال","جاري إعداد مثال"],["صحح حلي","جاري مراجعة الحل"],["اشرحلي الاشتقاق","جاري تبسيط الفكرة"]])assert.equal(schoolThinkingLabel(q),label);
});
test("foundation context can be passed to AI with consent; raw derivative newline does not escape rendering",()=>{
  const q="رياضيات؛ سياق: foundation-fractions؛ سؤال الطالب: عطيني شرح بطريقة ثانية";
  assert.equal(validOpenMathRequest({question:q,consent:true}),true);
  assert.ok(relatedDrafts(q).some(x=>x.id==="foundation-fractions"));
  const math=createSchoolMathFormatter();
  const html=math.format(String.raw`f'(a) = \lim_{h \to 0} \frac{f(a+h) - f(a)}{h}\n`);
  assert.match(html,/<mfrac>/);assert.doesNotMatch(html,/school-math-fallback/);
});
