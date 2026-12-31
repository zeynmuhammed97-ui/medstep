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
test("mixed grade practice matches source topics and retains solutions",()=>{
  for(const grade of ["الخامس","السادس","السابع","الثامن","التاسع","العاشر","الحادي عشر"]){
    const p=setup(),r=p.reply("عطيني 10 تمارين عن أساسيات الصف "+grade);
    assert.equal(r.kind,"practice");assert.match(r.text,new RegExp("10 تمارين تأسيسية — الصف "+grade));
    assert.equal((r.text.match(/^\d+\. /gm)||[]).length,10);
    const answers=p.reply("الحلول",r.contextIds);assert.equal(answers.kind,"practice");
    assert.equal((answers.text.match(/^\d+\. /gm)||[]).length,10);
  }
  const p=setup(),r=p.reply("عطيني 10 تمارين صعبة عن خواص الجذور والكسور معا");
  assert.equal(r.kind,"practice");assert.equal(r.contextIds[0],"foundation-root-fraction");
  assert.match(r.text,/\\frac/);assert.match(r.text,/\\sqrt/);
});

test("advanced foundation practice produces varied questions and exact answer keys",()=>{
  for(const [q,id,answer] of [
    ["عطيني 5 تمارين صعبة عن نظرية طاليس","thales",/1\. 5/],
    ["عطيني 5 تمارين صعبة عن الاحتمال المشروط","conditional-probability",/\\frac\{1\}\{6\}/],
    ["عطيني 5 تمارين صعبة عن المتتالية الهندسية","geometric-sequence",/S_4=170/],
    ["عطيني 5 تمارين صعبة عن القسمة الإقليدية","polynomial-division",/P\(2\)=13/],
    ["عطيني 5 تمارين صعبة عن التحاكي","homothety",/\(-6,-15\)/]
  ]){
    const p=setup(),r=p.reply(q);assert.equal(r?.kind,"practice",q);
    assert.deepEqual(r.contextIds,["foundation-"+id]);
    assert.equal(new Set(r.text.split("\n").filter(x=>/^\d+\. /.test(x)).map(x=>x.replace(/^\d+\. /,""))).size,5);
    assert.match(p.reply("الحلول").text,answer,q);
  }
  assert.ok(relatedDrafts("رياضيات؛ سياق: foundation-barycenter؛ سؤال الطالب: اشرحلي بطريقة ثانية").some(x=>x.id==="foundation-barycenter"));
});

test("new foundation lessons and generated practice render without raw TeX fallback",()=>{
  const formatter=createSchoolMathFormatter();
  for(const t of foundationTopics.slice(51)){
    assert.doesNotMatch(formatter.format(t.slice(3,7).join("\n")),/school-math-fallback/,t[0]);
    for(const level of ["سهلة","متوسطة","صعبة"]){
      const p=setup(),q=p.reply("عطيني 3 تمارين "+level,["foundation-"+t[0]]),a=p.reply("الحلول");
      assert.doesNotMatch(formatter.format(q.text+"\n"+a.text),/school-math-fallback/,t[0]+" "+level);
    }
  }
});

const numbered=r=>r.text.split("\n").filter(x=>/^\d+\. /.test(x)).map(x=>x.replace(/^\d+\. /,""));
test("ten fraction tasks span distinct operations; Syrian follow-up preserves count, level and scope",()=>{
  const p=setup(),a=p.reply("عطيني 10 تمارين صعبة عن الكسور");
  assert.equal(a.kind,"practice");assert.equal(numbered(a).length,10);
  for(const idea of [/اجمع/,/اطرح/,/اضرب/,/اقسم/,/العدد الكسري/,/قارن/,/الكسر المركب/,/المعادلة/,/مصروفه/])assert.match(a.text,idea);
  const initialKeys=numbered(p.reply("الحلول"));
  assert.equal(initialKeys.length,10);assert.equal(initialKeys[3],"$\\frac{3}{2}$");
  const b=p.reply("نوع الافكار",a.contextIds);
  assert.match(b.text,/10 تمارين بأفكار جديدة — الكسور/);assert.match(b.text,/المستوى: متقدم/);
  assert.equal(numbered(b).length,10);assert.deepEqual(b.contextIds,a.contextIds);
  assert.equal(numbered(b).filter(q=>numbered(a).includes(q)).length,0);
  assert.equal(numbered(p.reply("الحلول")).length,10);
  assert.equal(schoolThinkingLabel("نوع الافكار"),"جاري إعداد الأسئلة");
  const c=p.reply("نوّع الأسئلة وخليها سهلة",b.contextIds);
  assert.match(c.text,/المستوى: سهل/);assert.equal(numbered(c).length,10);
  assert.equal(p.reply("غير الأفكار عن التفاضل الجزئي",c.contextIds),null);
  p.reset();assert.equal(p.reply("نوع الافكار").kind,"clarify");
});
test("diverse combined radicals/fractions and calculus drills keep solutions and render math",()=>{
  const formatter=createSchoolMathFormatter();
  for(const id of ["fractions","radicals","root-fraction","powers","rational","continuity","limits","derivative","quadratic","linear"]){
    for(const level of ["سهلة","متوسطة","صعبة"]){
      const p=setup(),a=p.reply("عطيني 20 تمارين "+level,["foundation-"+id]),b=p.reply("غير نمط الأسئلة",a.contextIds),answers=p.reply("الحلول");
      assert.equal(numbered(a).length,20,id);assert.equal(numbered(b).length,20,id);
      assert.equal(numbered(answers).length,20,id);
      assert.doesNotMatch(formatter.format(a.text+"\n"+b.text+"\n"+answers.text),/school-math-fallback/,id+" "+level);
    }
  }
});
test("mixed grade diversity remains scoped to the same grade",()=>{
 const p=setup(),a=p.reply("عطيني 10 تمارين صعبة عن أساسيات الصف التاسع");
 const b=p.reply("غير الأفكار",a.contextIds);
 assert.match(b.text,/10 تمارين تأسيسية بأفكار جديدة — الصف التاسع/);
 assert.equal(numbered(b).length,10);assert.equal(numbered(p.reply("الحلول")).length,10);
});
