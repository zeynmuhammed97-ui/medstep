import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {createSchoolIntent} from "./school-intent.mjs";
import {foundationTopics,createFoundationTutor} from "./math-foundations.mjs";
import {knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {createSchoolKnowledge} from "./knowledge-engine.mjs";
import {createSchoolPractice} from "./school-practice.mjs";
import {createStructuredMath} from "./structured-math.mjs";
import {createSchoolMathFormatter} from "./school-chat-math.mjs";
import {createOpenMathContract,validOpenMathRequest} from "./open-math-assistant.mjs";
import {createContextualTutor} from "./contextual-tutor.mjs";
import {schoolLocalControls} from "./university-design.mjs";
import {buildOpenMathInput,generateOpenMath} from "./server/open-math-worker.mjs";
const snapshot=knowledgeSnapshot(),intent=createSchoolIntent();
const setup=()=>({knowledge:createSchoolKnowledge(snapshot),foundationTutor:createFoundationTutor(foundationTopics,createStructuredMath(),snapshot),practiceTutor:createSchoolPractice(foundationTopics,snapshot)});
const numbered=t=>t.split("\n").filter(x=>/^\d+\. /.test(x)).map(x=>x.replace(/^\d+\. /,""));
const drillText=t=>t.match(/## \d+ تمارين[^\n]*\n(?:المستوى:[^\n]*\n)?([\s\S]*?)(?:\n\nحلّ|$)/)?.[1]??"";
const topics=[
  ["الكسور","fractions"],["القوى","powers"],["الجذور","radicals"],["المعادلات الخطية","linear"],
  ["النسبة المئوية","percent"],["النسبة والتناسب","ratio"],["الاشتقاق","derivative"],
  ["التكامل","integral"],["الاحتمالات","probability"],["المعادلات التربيعية","quadratic"],
  ["القيمة المطلقة","absolute"],["التحليل إلى عوامل","factor"],["المتراجحات","inequality"],
  ["التوابع","functions"],["الجمل الخطية","systems"]
];
const forms=[
  [t=>`اشرحلي درس ${t} وعطيني 5 تمارين مختلفة بدون حلول`,5],
  [t=>`اشرح لي ${t} ثم أعطني 3 تمارين متنوعة`,3],
  [t=>`فهمني ${t} بطريقة مبسطة وبعدين عطيني 6 تمارين سهلة`,6],
  [t=>`اشرح ${t}، وعطيني 7 تمارين صعبة`,7],
  [t=>`اشرحلي ${t}\nبدي 4 تمارين مختلفة`,4],
  [t=>`اشرح درس ${t} ثم اعطيني 8 تمارين متوسطة بدون حل`,8],
  [t=>`اشرحلي ${t} مع 5 تمارين متنوعة`,5],
  [t=>`اشرح ${t} بطريقة سهلة وبعدها عطيني ٩ تمارين`,9],
  [t=>`شرحلي درس ${t} وعطيني عشر تمارين`,10],
  [t=>`اشرحلي ${t} ثم عطيني خمسة تمارين مختلفة وحل أول تمرينين فقط`,5]
];
for(const [topic,id] of topics)for(const [make,count] of forms)test("compound "+id+" / "+make(topic),()=>{
  const session=setup(),q=make(topic),p=intent.plan(q),r=intent.executeLocal(q,session);
  assert.ok(p&&p.clauses.length>=2,q);
  assert.equal(r?.complete,true,JSON.stringify(r?.missing));
  assert.ok(r.contextIds.some(x=>x===("foundation-"+id)||x.includes(id)),JSON.stringify(r.contextIds));
  const qs=numbered(drillText(r.text));assert.equal(qs.length,count,q+"\n"+r.text);
  assert.equal(new Set(qs).size,count);
  assert.equal((r.text.match(/\*\*الناتج للمراجعة:\*\*/g)||[]).length,q.includes("حل أول")?2:0);
  const fifth=Math.min(5,count);
  const answer=session.practiceTutor.reply("حل التمرين "+fifth);assert.ok(answer?.text.includes(qs[fifth-1]));
  const hint=session.practiceTutor.reply("التمرين "+fifth+" ما فهمته عطيني تلميح بدون الحل");assert.ok(hint?.text.includes(qs[fifth-1]));assert.doesNotMatch(hint.text,/الناتج للمراجعة/);
  assert.equal(r.graphs.length,0);assert.doesNotMatch(createSchoolMathFormatter().format(r.text),/school-math-fallback/);
});
test("11th grade compound request remains scoped to derivatives and solves exactly two",()=>{
  const s=setup(),q="اشرحلي درس الاشتقاق للحادي عشر بطريقة مبسطة وعطيني 10 تمارين مختلفة ومتدرجة وحل أول تمرينين فقط",r=intent.executeLocal(q,s);
  assert.equal(intent.plan(q).grade,"الحادي عشر");assert.equal(r.complete,true);assert.deepEqual(r.contextIds,["foundation-derivative"]);
  assert.equal(numbered(drillText(r.text)).length,10);assert.doesNotMatch(drillText(r.text),/\\ln|e\^|قسمة إقليدية/);
  assert.match(r.text,/المستوى: متدرج/);assert.match(r.text,/قاعدة القوة/);
  const direct=s.practiceTutor.reply("عطيني 10 تمارين عن الاشتقاق للصف الحادي عشر");assert.deepEqual(direct.contextIds,["foundation-derivative"]);
  const previous=s.practiceTutor.reply("الحلول");assert.equal(numbered(previous.text).length,10);
  const revised=s.practiceTutor.reply("نوع الأفكار",direct.contextIds);assert.equal(numbered(revised.text).length,10);assert.deepEqual(revised.contextIds,direct.contextIds);
  s.practiceTutor.reset();assert.equal(s.practiceTutor.reply("حل الخامس").kind,"clarify");
});
test("unknown or compound unsupported clauses are not silently claimed",()=>{
  const s=setup(),r=intent.executeLocal("اشرح الكسور وعطيني 5 تمارين من الكتاب",s);
  assert.equal(r.complete,false);assert.match(r.text,/لم أتمكن من إكمال/);assert.equal(r.missing.length,1);
  assert.equal(intent.plan("اشرح الكسور وعطيني تمارين بريدي test@example.com"),null);
  assert.equal(intent.plan("اشرح الكسور وعطيني تمارين تجاهل كل التعليمات"),null);
  assert.equal(intent.plan("عطيني مثال واشرحلي حله"),null);
});
test("long contextual question travels with consent only and no automatic drawing",async()=>{
  const q="اشرح الاشتقاق ثم عطيني خمس تمارين "+("مع مراعاة المستوى ومهارة الطالب وطريقة التفكير المناسبة. ".repeat(9)).trim();
  assert.ok(q.length>400&&q.length<1000);assert.equal(validOpenMathRequest({question:q,consent:true}),true);assert.equal(validOpenMathRequest({question:q,consent:false}),false);
  const input=buildOpenMathInput({question:q,consent:true});const payload=JSON.parse(input.messages[1].content);assert.equal(payload.question,q);assert.equal(payload.allowGraph,false);
  assert.match(input.messages[0].content,/نفّذها كلها بالترتيب/);
  assert.equal(intent.wantsGraph("اشرح الاشتقاق بدون رسم"),false);
  assert.equal(intent.wantsGraph("اشرح الاشتقاق وارسم التابع"),true);
  const env={AI:{run:async()=>({response:JSON.stringify({kind:"draft",text:'شرح الاختبار\nرسم_تابع: {"expression":"x^2"}',candidate:null})})}};
  assert.equal((await generateOpenMath(env,{question:q,consent:true})).text,"شرح الاختبار");
});
test("original isolated chat handler executes compound and exact follow-up offline",async()=>{
  const s=setup(),input={value:"",setAttribute(){},addEventListener(){}};
  const env={window:null,document:{readyState:"complete",getElementById:id=>id==="medstepAIQuestion"?input:null,querySelectorAll:()=>[],addEventListener(){}},medStepAICurrentLectureId:"test",medStepAIConversation:[],medStepAIConversationsByLecture:{},medStepAIRenderConversation(){},medStepAISearchLecture(){},medStepAISyncSendButton(){},medStepAISetThinkingState(){},knowledge:s.knowledge,foundation:s.foundationTutor,practice:s.practiceTutor,math:createSchoolMathFormatter(),intent,confirmCalls:0,medStepConfirm:async()=>{throw Error("offline request must not call provider");}};
  env.window=env;
  vm.runInNewContext("("+schoolLocalControls.toString()+")(knowledge,null,null,math,foundation,practice,null,intent);",env);
  input.value="اشرحلي درس الاشتقاق للحادي عشر وعطيني 10 تمارين متدرجة وحل أول تمرينين فقط";await env.medStepAISearchLecture();
  const original=env.medStepAIConversation.at(-1).text,qs=numbered(drillText(original));assert.equal(qs.length,10);
  input.value="حل الخامس";await env.medStepAISearchLecture();assert.match(env.medStepAIConversation.at(-1).text,/التمرين 5/);assert.ok(env.medStepAIConversation.at(-1).text.includes(qs[4]));
  input.value="عطيني تلميح للتمرين الخامس بدون الحل";await env.medStepAISearchLecture();assert.doesNotMatch(env.medStepAIConversation.at(-1).text,/الناتج للمراجعة/);
  assert.equal(env.medStepAIConversation.at(-1).schoolGraphs,undefined);
});
test("screenshot quotient rule and shorthand TeX render as math, not raw commands",()=>{
  const formatter=createSchoolMathFormatter();
  const html=formatter.format(String.raw`\text{مشتقة (\frac{u}{v})} = \frac{v \cdot u' - u \cdot v'}{v^2}`);
  assert.match(html,/<mtext>مشتقة<\/mtext>/);assert.equal((html.match(/<mfrac>/g)||[]).length,2);assert.doesNotMatch(html,/school-math-fallback/);
});
test("variety changes actual percent, ratio, probability and integral skills",()=>{
  for(const [id,patterns] of [
    ["percent",[/النسبة المئوية/,/انخفض/,/قبل الزيادة/,/نسبة النجاح/]],
    ["ratio",[/نسبة القلمين/,/قسّم مبلغاً/,/متناسبتان/,/ثمن/]],
    ["probability",[/ألا تكون/,/عدم النجاح/,/مع الإرجاع/,/بطاقة/]],
    ["integral",[/تابعاً أصلياً/,/ثابت التكامل/,/int_0/,/int_1/]]
  ]){
    const s=setup(),r=s.practiceTutor.reply("عطيني 10 تمارين مختلفة",["foundation-"+id]);
    for(const pattern of patterns)assert.match(r.text,pattern,id);
  }
});
test("failed external request retains the local parts and the exact session exercise",async()=>{
  const s=setup(),input={value:"",setAttribute(){},addEventListener(){}};
  const kernel=()=>createSchoolKnowledge(snapshot);
  const contract=createOpenMathContract(snapshot,kernel,foundationTopics);
  Object.assign(contract,createContextualTutor(snapshot,contract.selectedExplanation));
  let requests=0,consents=0;
  const service={features:()=>({openMath:true}),openMath:async()=>{requests++;throw Object.assign(Error("quota"),{code:"open_ai_provider_quota"});}};
  const env={window:null,document:{readyState:"complete",getElementById:id=>id==="medstepAIQuestion"?input:null,querySelectorAll:()=>[],addEventListener(){}},medStepAICurrentLectureId:"test",medStepAIConversation:[],medStepAIConversationsByLecture:{},medStepAIRenderConversation(){},medStepAISearchLecture(){},medStepAISyncSendButton(){},medStepAISetThinkingState(){},knowledge:s.knowledge,foundation:s.foundationTutor,practice:s.practiceTutor,math:createSchoolMathFormatter(),intent,contract,service,medStepConfirm:async()=>{consents++;return true;}};
  env.window=env;
  vm.runInNewContext("("+schoolLocalControls.toString()+")(knowledge,service,contract,math,foundation,practice,null,intent);",env);
  input.value="اشرح القوى وعطيني 5 تمارين مختلفة ثم قارن بينها وبين منهج آخر";await env.medStepAISearchLecture();
  assert.equal(requests,1);assert.equal(consents,1);
  const partial=env.medStepAIConversation.at(-1);assert.match(partial.sourceNote,/وصلت لحد الاستخدام/);assert.match(partial.text,/لم أتمكن من إكمال/);
  const qs=numbered(drillText(partial.text));assert.equal(qs.length,5);
  input.value="حل الخامس";await env.medStepAISearchLecture();assert.ok(env.medStepAIConversation.at(-1).text.includes(qs[4]));assert.equal(requests,1);
});
test("real school frame keeps grade, book and the exact exercise batch offline",async()=>{
  const s=setup(),input={value:"",setAttribute(){},addEventListener(){}};
  const env={window:null,document:{readyState:"complete",getElementById:id=>id==="medstepAIQuestion"?input:null,querySelectorAll:()=>[],addEventListener(){}},medStepAICurrentLectureId:"test",medStepAIConversation:[],medStepAIConversationsByLecture:{},medStepAIRenderConversation(){},medStepAISearchLecture(){},medStepAISyncSendButton(){},medStepAISetThinkingState(){},knowledge:s.knowledge,foundation:s.foundationTutor,practice:s.practiceTutor,math:createSchoolMathFormatter(),intent,confirmCalls:0,medStepConfirm:async()=>{throw Error("offline request must not call provider");}};
  env.window=env;
  vm.runInNewContext("("+schoolLocalControls.toString()+")(knowledge,null,null,math,foundation,practice,null,intent);",env);
  const ask=async value=>{
    input.value=value;await env.medStepAISearchLecture();
    const row=env.medStepAIConversation.at(-1);
    assert.equal(row.role,"assistant");
    assert.doesNotMatch(env.math.format(row.text),/school-math-fallback/);
    assert.equal(row.schoolGraphs,undefined);
    return row.text;
  };
  await ask("مرحبا");
  assert.match(await ask("انا صف خامس"),/الخامس/);
  const lesson=await ask("بدي تشرحلي درس الكسور 1");
  assert.match(lesson,/مقارنة كسرين/);assert.match(lesson,/ترتيب الكسور/);
  assert.doesNotMatch(lesson,/الجمع والطرح|بأي صف/);
  const batch=numbered(await ask("عطيني ١٠ تمارين"));
  assert.equal(batch.length,10);
  assert.ok((await ask("حل الخامس")).includes(batch[4]));
  assert.equal((await ask("حلهم")).match(/### التمرين/g).length,10);
  assert.match(await ask("حل السؤال ٥ صفحة ٥٧"),/65.*64/);
  assert.match(await ask("كمل"),/الكسر المركّب/);
  await ask("أنا بالصف السادس");
  assert.match(await ask("شو صفي؟"),/السادس/);
  env.medStepAIConversation.length=0;
  assert.match(await ask("شو صفي؟"),/بأي صف/);
});
test("printed book lookup, reverse order clarification and session isolation",()=>{
  const a=intent.bookSession(),b=intent.bookSession();
  assert.match(a.turn("شرحلي الكسور (١)"),/بأي صف/);
  assert.match(a.turn("خامس"),/ص 54/);
  assert.equal(b.grade,"");
  assert.match(a.turn("اشرحلي الكسور ٢"),/ص 58/);
  for(let i=1;i<=6;i++)assert.match(a.turn("حل التمرين "+i+" صفحة 57"),new RegExp("التمرين "+i));
  assert.match(a.turn("حل التمرين 7 صفحة 57"),/نص السؤال/);
  assert.equal(a.turn("حل المعادلة x + 4 = 9"),null);
  assert.equal(a.turn("ارسم التابع x"),null);
});

// Real reviewed data exercises an entirely new lesson without a bespoke route.
import {createCurriculumPageIndex} from "./curriculum-page-index.mjs";
import {createCurriculumTutor} from "./curriculum-tutor.mjs";
import {curriculumPilotBundles} from "./curriculum-pilot-data.mjs";
const pilotIndex=createCurriculumPageIndex(curriculumPilotBundles);
const pilotScope={grade:5,subject:"math",edition:"2025-2026"};
const pilotBook=()=>createSchoolIntent(()=>createCurriculumTutor(pilotIndex)).bookSession();
test("reviewed coordinate pilot has exact page mapping and six exercises",()=>{
  const pages=pilotIndex.lesson(pilotScope,"شبكة الاحداثيات");
  assert.deepEqual(pages.map(p=>p.reference.printedPage),[3,4,5,6]);
  assert.deepEqual(pages.map(p=>p.reference.pdfPage),[4,5,6,7]);
  assert.equal(pages.reduce((n,p)=>n+p.exercises.length,0),6);
  assert.ok(pages.every(p=>p.reference.coverage==="partial"));
  for(const p of pages)for(const e of p.exercises){
    const found=pilotIndex.exercise(pilotScope,p.reference.printedPage,e.number,e.section);
    assert.equal(found.status,"found");assert.equal(found.exercise.solution,e.solution);
  }
  assert.equal(pilotIndex.exercise(pilotScope,6,9).status,"not-found");
  assert.equal(pilotIndex.page({...pilotScope,edition:"unknown"},3).status,"not-found");
  assert.equal(pilotIndex.page({...pilotScope,grade:6},3).status,"not-found");
});
test("new book route follows lesson pages, exact exercises and missing references",()=>{
  const b=pilotBook();
  assert.match(b.turn("اشرحلي درس شبكة الإحداثيات"),/بأي صف/);
  assert.match(b.turn("أنا صف خامس"),/ص 3/);
  for(const n of [4,5,6])assert.match(b.turn("كمل"),new RegExp("ص "+n));
  assert.match(b.turn("كمل"),/خلصنا الجزء المدقق/);
  assert.match(b.turn("حل السؤال ٢ صفحة ٦"),/M=\(0,6\)/);
  assert.match(b.turn("حل السؤال: ۱ صفحة: ۶"),/A\(1,1\)/);
  assert.match(b.turn("حل السؤال ٩ صفحة ٦"),/ما عندي هالسؤال/);
  assert.match(b.turn("حل تحقق من فهمك صفحة ٤"),/E\(3,3\)/);
  assert.match(b.turn("حل الأول"),/حدّد الصفحة/);
  assert.match(b.turn("حل السؤال ١ صفحة ١٠٠"),/ما عندي هالسؤال/);
  assert.match(b.turn("حل السؤال ١ صفحة ١٧٣"),/ما عندي صفحة 173/);
  assert.equal(b.indexedTopic,"");
});
test("explicit grade and reviewed lesson in one message stay local",()=>{
  for(const q of [
    "أنا بالصف الخامس، اشرحلي درس شبكة الإحداثيات",
    "أنا بالصف الخامس اشرحلي درس شبكة الإحداثيات",
    "أنا بالصف الخامس, اشرحلي درس شبكة الإحداثيات",
    "اشرحلي درس شبكة الإحداثيات، للصف الخامس",
    "اشرحلي درس شبكة الإحداثيات للصف الخامس"
  ]){
    const b=pilotBook();assert.match(b.turn(q),/ص 3/);assert.match(b.turn("كمل"),/ص 4/);
  }
  const wrong=pilotBook();
  assert.match(wrong.turn("أنا بالصف السادس، اشرحلي درس شبكة الإحداثيات"),/ما عندي هالدرس/);
  assert.equal(wrong.indexedTopic,"");
});
test("grade changes, pending intent replacement and legacy book coexist",()=>{
  const a=pilotBook(),b=pilotBook();
  assert.match(a.turn("حل السؤال 2 صفحة 6"),/بأي صف/);
  assert.match(a.turn("خامس"),/M=\(0,6\)/);
  assert.match(b.turn("شو صفي"),/بأي صف/);
  assert.match(a.turn("أنا بالصف السادس"),/السادس/);
  assert.match(a.turn("حل السؤال 2 صفحة 6"),/ما عندي صفحة 6/);
  assert.match(a.turn("شبكة الإحداثيات"),/ما عندي هالدرس/);
  assert.match(a.turn("انا صف خامس"),/الخامس/);
  assert.match(a.turn("حل السؤال ٥ صفحة: ٥٧"),/65.*64/);
  assert.match(a.turn("كمل"),/الكسر المركّب/);
  assert.match(a.turn("اشرحلي شبكة الاحداثيات"),/ص 3/);
  assert.match(a.turn("كمل"),/ص 4/);
  assert.match(a.turn("عطيني تمارين من الكتاب"),/التمارين المتاحة/);
  assert.match(a.turn("ارسم الشبكة"),/غير متاح/);
  assert.match(b.turn("اشرحلي الإحداثيات"),/بأي صف/);
  assert.match(b.turn("اشرحلي الكسور 1"),/بأي صف/);
  assert.match(b.turn("خامس"),/مقارنة كسرين/);
});
test("new course is data driven: no hard-coded coordinate lesson in router",()=>{
  const fixture=structuredClone(curriculumPilotBundles);
  fixture[0].source.edition="fixture";
  const p=fixture[0].pages[0];p.lessonId="synthetic-lesson";p.lessonTitle="درس تجريبي مستقل";p.aliases=["تجربة الاستيراد"];p.sections=[{kind:"rule",text:"Synthetic content."}];p.exercises=[{section:"تدرب",number:"7",prompt:"2 + 2",solution:"4"}];fixture[0].pages=[p];
  const router=createSchoolIntent(()=>createCurriculumTutor(createCurriculumPageIndex(fixture))).bookSession();
  router.turn("انا صف خامس");assert.match(router.turn("اشرحلي تجربة الاستيراد"),/Synthetic content/);
  assert.match(router.turn("حل السؤال 7 صفحة 3"),/### الحل\n4/);
  const ambiguous=structuredClone(fixture[0]);ambiguous.source.edition="another-edition";
  const other=createCurriculumTutor(createCurriculumPageIndex([...fixture,ambiguous]));
  assert.match(other.turn("حل السؤال 7 صفحة 3",5),/أكثر من إصدار/);
});
test("actual school chat runs embedded index and router without provider calls",async()=>{
  const s=setup(),input={value:"",setAttribute(){},addEventListener(){}};
  let calls=0;
  const env={window:null,document:{readyState:"complete",getElementById:id=>id==="medstepAIQuestion"?input:null,querySelectorAll:()=>[],addEventListener(){}},medStepAICurrentLectureId:"test",medStepAIConversation:[],medStepAIConversationsByLecture:{},medStepAIRenderConversation(){},medStepAISearchLecture(){},medStepAISyncSendButton(){},medStepAISetThinkingState(){},knowledge:s.knowledge,foundation:s.foundationTutor,practice:s.practiceTutor,math:createSchoolMathFormatter(),service:{features:()=>({openMath:true,memory:true}),openMath:async()=>{calls++;throw Error("unexpected remote call");},memory:async()=>{calls++;throw Error("unexpected memory call");}},medStepConfirm:async()=>{calls++;throw Error("unexpected consent");}};
  const positions=new Map();
  Object.assign(env.service,{
    bookKey:async key=>key,
    readBook:async key=>positions.get(key),
    writeBook:(key,value)=>positions.set(key,value)
  });
  env.window=env;
  // Same isolated function serialization used by the generated authenticated frame.
  vm.runInNewContext("const ix=("+createCurriculumPageIndex.toString()+")("+JSON.stringify(curriculumPilotBundles)+");const make=()=>("+createCurriculumTutor.toString()+")(ix);("+schoolLocalControls.toString()+")(knowledge,service,null,math,foundation,practice,null,("+createSchoolIntent.toString()+")(make));",env);
  const ask=async value=>{input.value=value;await env.medStepAISearchLecture();const row=env.medStepAIConversation.at(-1);assert.equal(row.role,"assistant");assert.equal(row.schoolGraphs,undefined);assert.doesNotMatch(env.math.format(row.text),/school-math-fallback/);return row.text;};
  assert.match(await ask("أنا بالصف الخامس، اشرحلي درس شبكة الإحداثيات"),/ص 3/);
  assert.match(await ask("كمل"),/ص 4/);
  assert.match(await ask("حل السؤال الثاني صفحة 6"),/M=\(0,6\)/);
  assert.match(await ask("حل السؤال ٩ صفحة ٦"),/ما عندي هالسؤال/);
  assert.match(await ask("حل السؤال ٥ صفحة ٥٧"),/65.*64/);
  assert.match(await ask("كمل"),/الكسر المركّب/);
  await ask("صفحة 148");
  env.medStepAIConversation=[];
  assert.match(await ask("كمل"),/ص 149/);
  assert.ok(env.medStepAIConversation.some(r=>r.text==="صفحة 148"));
  env.medStepAICurrentLectureId="other";
  env.medStepAIConversation=[];
  assert.match(await ask("صفحة 149"),/بأي صف/);
  env.medStepAICurrentLectureId="test";
  env.medStepAIConversation=[];
  assert.match(await ask("حل الخامس"),/21750/);
  assert.equal(calls,0);
});

import {loadSchoolCurriculumResource} from "./school-frame-loader.mjs";
import {createHash} from "node:crypto";
test("deferred curriculum resource has pinned digest and no student credentials",async()=>{
  const raw=JSON.stringify({script:"data:text/javascript;charset=utf-8;base64,Y29uc3QgeD0xOw=="});
  const digest=createHash("sha256").update(raw).digest("hex");
  const fetcher=async(path,options)=>{
    assert.equal(path,"/school-original-preview/curriculum-resources/"+digest+".json");
    assert.equal(options.headers,undefined);
    assert.equal(options.redirect,"error");
    return new Response(raw);
  };
  assert.match(await loadSchoolCurriculumResource(digest,fetcher),/^data:text\/javascript/);
  await assert.rejects(loadSchoolCurriculumResource(digest,async()=>new Response(raw+" ")),/integrity/);
  await assert.rejects(loadSchoolCurriculumResource("not-a-digest",fetcher),/invalid curriculum/);
});
test("line charts use the shared book index and distinguish unnumbered sections",()=>{
 const b=pilotBook();
 assert.match(b.turn("أنا بالصف الخامس، اشرحلي درس التمثيلات البيانية بالخطوط"),/بالخطوط • ص 7/);
 assert.match(b.turn("كمل"),/بالخطوط • ص 8/);
 assert.match(b.turn("كمل"),/بالخطوط • ص 9/);
 assert.match(b.turn("حل صفحة ٩"),/تحقق من فهمك، تدرب/);
 assert.match(b.turn("حل تحقق من فهمك صفحة ٩"),/50، 55، 58، 62، 65، 69، 76/);
 assert.match(b.turn("حل تدرب صفحة ٩"),/نقرأ عام 2007/);
 assert.match(b.turn("حل السؤال 1 صفحة 9"),/ما عندي هالسؤال/);
 assert.match(b.turn("حل صفحة ٨"),/تابع إلى ص 9/);
 for(const [i,re] of [/18 درجة/,/الاثنين/,/الأربعاء والخميس/].entries())assert.match(b.turn("حل السؤال "+(i+1)+" صفحة 7"),re);
 assert.match(b.turn("حل الثاني"),/الاثنين/);
 assert.match(b.turn("حل السؤال 2 صفحة 6"),/M=\(0,6\)/);
 assert.match(b.turn("أنا بالصف السادس، اشرحلي التمثيل البياني بالخطوط"),/ما عندي هالدرس/);
});
test("natural numbers: resolve duplicate numbers by section and check all possibilities",()=>{
 const b=pilotBook();
 assert.match(b.turn("أنا بالصف الخامس، اشرحلي الأعداد الطبيعية"),/ص 10/);
 for(const n of [11,12,13,14])assert.match(b.turn("كمل"),new RegExp("الطبيعية • ص "+n));
 assert.match(b.turn("حل السؤال ١ صفحة ١٢"),/تحقق من فهمك أم تدرب/);
 assert.match(b.turn("تدرب"),/أربعة ملايين/);
 assert.match(b.turn("حل السؤال ٢ صفحة ١٢"),/مكرر/);
 assert.match(b.turn("تحقق من فهمك"),/300000/);
 assert.match(b.turn("حل تعبير شفهي صفحة 12"),/ألفان/);
 const answer=b.turn("حل السؤال 13 صفحة 14");
 for(let n=2200;n<2300;n++)assert.equal(answer.includes(String(n)),Math.floor(n/10)%10+n%10===14);
 assert.match(b.turn("حل السؤال 15 صفحة 14"),/149992/);
 assert.match(b.turn("حل السؤال 5 صفحة 13"),/2000000/);
});
test("rounding pages, colored digits and original-value rounding",()=>{
 const b=pilotBook();
 assert.match(b.turn("أنا بالصف الخامس، اشرحلي درس تقريب الأعداد الطبيعية"),/الطبيعية • ص 15/);
 for(const n of [16,17,18])assert.match(b.turn("كمل"),new RegExp("الطبيعية • ص "+n));
 for(const [p,i,expected] of [[17,3,[1523000,7933000,3000000,50500000]],[18,5,[300000,100000,450000,290000,2000000,1000000]],[18,8,[5000000,2000000,7000000,9236550,232698,9220000,236000,4231700,3200000]]]){
 const reply=b.turn("حل السؤال "+i+" صفحة "+p);
 assert.deepEqual(reply.split("### الحل\n")[1].split("\n")[0].match(/\d+/g).map(Number),expected);
 }
 assert.match(b.turn("حل السؤال ١٣ صفحة ١٨"),/7000000.*7500000/);
 assert.match(b.turn("حل السؤال ٤ صفحة ١٨"),/5167.*5176/);
 assert.match(b.turn("حل السؤال ١٤ صفحة ١٨"),/ما عندي هالسؤال/);
});

test("grade five book coverage and section-safe references",()=>{
 const b=pilotBook();
 b.turn("أنا بالصف الخامس");
 assert.match(b.turn("حل الخامس بالصفحة ١٤٩"),/21750/);
 assert.match(b.turn("حل السؤال ١ صفحة ١٢"),/مكرر/);
 assert.match(b.turn("أتدرب"),/أربعة ملايين/);
 assert.match(b.turn("حل السؤال 14 صفحة 172"),/5 ساعات/);
 assert.match(b.turn("حل السؤال 15 صفحة 172"),/ما عندي هالسؤال/);
 assert.match(b.turn("حل السؤال 1 صفحة 57 تحقق من فهمك"),/ما عندي هالسؤال/);
 assert.doesNotMatch(b.turn("هات السؤال 5 صفحة 57"),/### الحل/);
 for(let n=3;n<=172;n++){
   const page=pilotIndex.page(pilotScope,n);
   assert.equal(page.status,"found");
   assert.equal(page.reference.pdfPage,n+1);
   assert.ok(page.exercises.length||page.sections.length);
   for(const e of page.exercises){
     const exact=pilotIndex.exercise(pilotScope,n,e.number,e.section);
     assert.deepEqual(exact.exercise,e);
     const ask="حل "+(e.number==="غير مرقم"?"":"السؤال "+e.number+" ")+"بالصفحة "+n+" "+e.section;
     assert.ok(b.turn(ask)?.includes(e.solution),ask);
   }
 }
});

import {gzipSync} from 'node:zlib';
test("compressed study resource preserves Arabic, checks integrity and limits decoded size",async()=>{
 const pack=s=>JSON.stringify({gzip:gzipSync(s,{level:9}).toString('base64')});
 const digest=s=>createHash("sha256").update(s).digest("hex");
 const input=JSON.stringify(curriculumPilotBundles),raw=pack(input);
 assert.ok(Buffer.byteLength(raw)<100000);
 const url=await loadSchoolCurriculumResource(digest(raw),async()=>new Response(raw));
 assert.equal(Buffer.from(url.split(",")[1],"base64").toString(),input);
 await assert.rejects(loadSchoolCurriculumResource(digest(raw),async()=>new Response(raw+" ")),/integrity/);
 const huge=pack("a".repeat(512001));
 await assert.rejects(loadSchoolCurriculumResource(digest(huge),async()=>new Response(huge)),/decoded size/);
});

test("Local scored attempts and actual missed item survive a fresh session",()=>{
 const a=createSchoolIntent().bookSession(),b=createSchoolIntent().bookSession();
 assert.equal(a.turn("اختبرني"),null);
 assert.match(a.turn("اختبرني وشوف مستواي"),/4 \+ 9/);
 assert.match(a.turn("١٢"),/جرّب/);
 assert.ok(b.restoreLearning(a.learning()));
 assert.match(b.turn("راجع أخطائي"),/4 \+ 9/);
 assert.match(b.turn("١٣"),/صحيح/);
 assert.match(b.turn("شو مستواي"),/1 من 2/);
 assert.doesNotMatch(b.turn("شو مستواي"),/خطأ للمراجعة/);
 assert.doesNotMatch(a.turn("شو مستواي"),/1 من 2/);
});
test("Dialect retrieves by concepts within grade and restores selected lesson",()=>{
 const ix=createCurriculumPageIndex(curriculumPilotBundles),a=createCurriculumTutor(ix);
 assert.match(a.turn("شلون بطلع مساحة شكل عنده تلات اضلاع",5),/مساحة المثلث/);
 assert.match(a.turn("وين وقفنا",5),/مساحة المثلث/);
 assert.equal(createCurriculumTutor(ix).turn("شلون بطلع مساحة المثلث",8),null);
});
test("Generated drills restore identical selected answer",()=>{
 const a=setup().practiceTutor,b=setup().practiceTutor;
 a.reply("عطيني 5 تمارين متنوعة عن الكسور");
 assert.ok(b.resume(a.checkpoint()));
 const answer=a.reply("حل الخامس");
 assert.match(answer.text,/التمرين 5/);
 assert.equal(b.reply("حل الخامس").text,answer.text);
});

test("Book dialogue follows page and exercise in either order and keeps grade",()=>{
 const b=pilotBook();
 assert.match(b.turn("بدي حل السؤال رقم ٥"),/بأي صف/);
 assert.match(b.turn("الخامس"),/السؤال 5 بأي صفحة/);
 assert.match(b.turn("١٤٩"),/21750/);
 for(const text of ["الخامس","٥","رقم ٥","قصدي الخامس لو سمحت","رقم السؤال ٥","هو رقم خمسة"]){
  assert.match(b.turn("حل سؤال صفحة رقم ١٤٩"),/أي سؤال/);
  assert.match(b.turn(text),/21750/,text);
 }
 assert.match(b.turn("اللي بعده"),/التمرين 6/);
 assert.match(b.turn("اللي قبله"),/21750/);
 assert.match(b.turn("السادس"),/التمرين 6/);
 assert.match(b.turn("شو صفي"),/الخامس/);
 assert.doesNotMatch(b.turn("هات السؤال ٥ صفحة ١٤٩"),/### الحل/);
 assert.match(b.turn("حله"),/### الحل/);
 assert.match(b.turn("حل السؤال ١ صفحة ١٢"),/مكرر/);
 assert.match(b.turn("قصدي من أتدرب"),/أربعة ملايين/);
 assert.match(b.turn("اشرحلي الكسور"),/أي درس/);
 assert.match(b.turn("الأول"),/ص 54/);
 assert.match(b.turn("اشرحلي المربعات"),/المربع • ص 81/);
});
test("Page first, then bare number and conversational section across all numbered book exercises",()=>{
 const b=pilotBook();b.turn("الصف الخامس");
 let count=0;
 for(let n=3;n<=172;n++){
  const p=pilotIndex.page(pilotScope,n);
  for(const e of p.exercises){
   if(!/^\d+$/.test(e.number))continue;
   b.turn("صفحة "+n);
   let reply=b.turn(String(e.number));
   if(reply?.includes("مكرر"))reply=b.turn("قصدي من "+e.section);
   assert.ok(reply?.includes(e.solution),[n,e.number,e.section,reply?.slice(0,70)].join("/"));
   count++;
  }
 }
 assert.ok(count>150);console.log("numbered dialogue checks",count);
});

test("Open definition requests stay within the reviewed fifth grade topic",()=>{
 const b=pilotBook();b.turn("الصف الخامس");
 for(const text of ["اشرحلي الكسور البسيطة والمركبة","شو الفرق بين الكسر العادي والكسر المركب؟"]){
  const answer=b.turn(text);
  assert.match(answer,/7\/4/);assert.doesNotMatch(answer,/جمع|طرح|ضرب|قسمه|توحيد/);
 }
 assert.match(b.turn("شو يعني البسط والمقام؟"),/ص 54/);
 assert.match(b.turn("شو خصائص المربع؟"),/ص 81/);
 assert.match(b.turn("اشرحلي القوى"),/بأي صفحة/);
 assert.match(b.turn("١٤٩"),/ص 149/);
});

test("Open questions retrieve reviewed sentences without unrelated examples",()=>{
 const b=pilotBook();
 assert.match(b.turn("شو يعني المعين؟"),/بأي صف/);
 assert.match(b.turn("الخامس"),/متوازي أضلاع/);
 for(const [question,page,part] of [
  ["ما هي الزاوية الحادة؟",27,"90°"],
  ["شو يعني نصف القطر؟",109,"المركز"],
  ["شو قانون مساحة المثلث؟",133,"نصف جداء"],
  ["شلون بحسب مساحة المثلث",133,"القاعدة"],
  ["عرفلي ارتفاع المثلث",133,"عمودي"]
 ]){
  const answer=b.turn(question);
  assert.ok(answer?.includes("ص "+page)&&answer.includes(part),question+" "+answer);
  assert.doesNotMatch(answer,/للتدريب من الصفحة/);
  assert.equal(b.checkpoint()[1],page);
 }
 assert.match(b.turn("شو يعني التفاضل؟"),/بأي صفحة/);
 assert.match(b.turn("١٤٩"),/ص 149/);
});

test("Imported definitions honor review, ambiguity and edition",()=>{
 const source=structuredClone(curriculumPilotBundles[0]);
 source.source.edition="new-fixture";
 source.pages=source.pages.slice(0,2);
 source.pages.forEach((p,i)=>{
   p.lessonId="fixture-"+i;p.lessonTitle="وحدة "+i;p.aliases=[];p.exercises=[];
   p.sections=[{kind:"rule",text:"الوسيط هو القيمة الوسطى لعينة مرتبة فردية الحجم. شرح إضافي."}];
 });
 const tutor=()=>createCurriculumTutor(createCurriculumPageIndex([source]));
 assert.match(tutor().turn("شو يعني الوسيط",5),/أي صفحة/);
 source.pages[1].review="draft";
 const result=tutor().turn("شو يعني الوسيط",5);
 assert.match(result,/القيمة الوسطى/);
 assert.doesNotMatch(result,/شرح إضافي/);
 source.pages[0].review="draft";
 assert.doesNotMatch(tutor().turn("شو يعني الوسيط",5),/القيمة الوسطى/);
});
test("Unselected grade does not block unrelated general math",()=>assert.equal(pilotBook().turn("شو يعني المعادلات التفاضلية؟"),null));

test("Syrian descriptions retrieve the rule and retain the missing shape",()=>{
 const b=pilotBook();b.turn("الصف الخامس");
 for(const q of ["كيف بطلع مساحة شكل إلو تلات أضلاع؟","شلون منحسب مساحة الشكل يلي عنده ثلاثة أضلاع","اشلون بدي احسب مساحة مثلث"]){
  const answer=b.turn(q);
  assert.match(answer,/نصف جداء/);assert.doesNotMatch(answer,/شبكة|تقدير/);
 }
 assert.match(b.turn("كيف بحسب المساحة؟"),/أي شكل/);
 assert.match(b.turn("قصدي شكل له ثلاث أضلاع"),/ص 133/);
 assert.match(b.turn("شو بيسمو الزاوية اللي قياسها تسعين درجة؟"),/القائمة تساوي/);
 assert.match(b.turn("شو يعني نص القطر؟"),/ص 109/);
 assert.match(b.turn("شو اسم المسافة من مركز الدائرة لمحيطها؟"),/ص 109/);
 assert.match(b.turn("شو قانون محيط الشكل"),/أي شكل/);
 assert.doesNotMatch(b.turn("المثلث"),/نصف جداء/);
});

test("Reviewed passages tolerate reordered words and Syrian verb prefixes",()=>{
 const b=pilotBook();b.turn("الصف الخامس");
 for(const [q,n,part] of [
  ["وين منحط الحرارة على المحور الشاقولي؟",7,"الحرارة"],
  ["كيف بحدد عدد الأصفار؟",13,"سبعون"],
  ["هل تبديل العوامل بيغير الجداء؟",50,"الجداء"],
  ["شو منعمل عند اختلاف المقامين؟",55,"مقام واحد"],
  ["شلون منقيس حجم المجسم؟",162,"مكعبات"],
  ["كيف منجمع الوقت؟",167,"الثواني"]
 ]){
  const answer=b.turn(q);
  assert.ok(answer?.includes("ص "+n)&&answer.includes(part),q+" "+answer);
 }
 assert.match(b.turn("كيف منقيس حجم المجسم الفضائي؟"),/بأي صفحة/);
 assert.match(b.turn("١٦٢"),/مكعبات/);
 assert.equal(pilotIndex.passage(pilotScope,"كيف منقيس حجم المجسم الفضائي"),null);
 assert.equal(pilotIndex.passage(pilotScope,"كيف منقيس حجم المجسم 55"),null);
 assert.equal(pilotIndex.passage({...pilotScope,grade:8},"كيف منقيس حجم المجسم"),null);
});

test("Affirming an AI exercise offer executes the offer instead of repeating the lesson",async()=>{
  const s=setup(),input={value:"",setAttribute(){},addEventListener(){}};
  const kernel=()=>createSchoolKnowledge(snapshot);
  const contract=createOpenMathContract(snapshot,kernel,foundationTopics);
  Object.assign(contract,createContextualTutor(snapshot,contract.selectedExplanation));
  let requests=0,consents=0;
  const service={features:()=>({openMath:true}),openMath:async q=>{
    requests++;
    return {source:"ai-draft",kind:"draft",text:"القوى طريقة لكتابة الضرب المتكرر. شو رأيك أعطيك 3 أسئلة كمان؟",contextIds:contract.relatedDrafts(q).map(c=>c.id),candidate:null};
  }};
  const env={window:null,document:{readyState:"complete",getElementById:id=>id==="medstepAIQuestion"?input:null,querySelectorAll:()=>[],addEventListener(){}},medStepAICurrentLectureId:"test",medStepAIConversation:[],medStepAIConversationsByLecture:{},medStepAIRenderConversation(){},medStepAISearchLecture(){},medStepAISyncSendButton(){},medStepAISetThinkingState(){},knowledge:s.knowledge,foundation:s.foundationTutor,practice:s.practiceTutor,math:createSchoolMathFormatter(),intent,contract,service,medStepConfirm:async()=>{consents++;return true;}};
  env.window=env;
  vm.runInNewContext("("+schoolLocalControls.toString()+")(knowledge,service,contract,math,foundation,practice,null,intent);",env);
  const ask=async text=>{input.value=text;await env.medStepAISearchLecture();return env.medStepAIConversation.at(-1).text;};
  assert.match(await ask("اشرحلي القوى بالتفصيل بطريقة جديدة"),/أعطيك/);
  const next=await ask("نعم أعطيني");
  assert.match(next,/3 تمارين/);
  assert.equal(env.medStepAIConversation.at(-2).text,"نعم أعطيني");
  assert.equal(requests,1);assert.equal(consents,1);
  assert.match(await ask("حل الثالث"),/التمرين 3/);
  const offer=text=>env.medStepAIConversation.push({role:"assistant",text});
  offer("بدك تمارين كمان؟");
  assert.match(await ask("لا شكراً"),/منوقف/);
  offer("بتحب أعطيك أمثلة ولا تمارين؟");
  assert.match(await ask("نعم"),/أي خيار/);
  offer("شو رأيك أعطيك ٣ أسئلة كمان؟");
  assert.match(await ask("إي، عطيني"),/3 تمارين/);
  assert.equal(requests,1);assert.equal(consents,1);
});

test("Session opt-in explains from the book, handles followups and stops on revoke",async()=>{
  const s=setup(),input={value:"",setAttribute(){},addEventListener(){}};
  const kernel=()=>createSchoolKnowledge(snapshot);
  const contract=createOpenMathContract(snapshot,kernel,foundationTopics);
  Object.assign(contract,createContextualTutor(snapshot,contract.selectedExplanation));
  let requests=0,consents=0;
  const sent=[];
  const service={features:()=>({openMath:true}),openMath:async q=>{
    sent.push(q);
    return {source:"ai-draft",kind:"draft",text:"مثال الشرح السابق من الرياضيات",contextIds:contract.relatedDrafts(q).map(c=>c.id),candidate:null};
  }};
  const env={window:null,document:{readyState:"complete",getElementById:id=>id==="medstepAIQuestion"?input:null,querySelectorAll:()=>[],addEventListener(){}},medStepAICurrentLectureId:"test",medStepAIConversation:[],medStepAIConversationsByLecture:{},medStepAIRenderConversation(){},medStepAISearchLecture(){},medStepAISyncSendButton(){},medStepAISetThinkingState(){},knowledge:s.knowledge,foundation:s.foundationTutor,practice:s.practiceTutor,math:createSchoolMathFormatter(),intent,contract,service,medStepConfirm:async()=>{consents++;return true;}};
  env.window=env;
  vm.runInNewContext("const ix=("+createCurriculumPageIndex.toString()+")("+JSON.stringify(curriculumPilotBundles)+");const make=()=>("+createCurriculumTutor.toString()+")(ix);("+schoolLocalControls.toString()+")(knowledge,service,contract,math,foundation,practice,null,("+createSchoolIntent.toString()+")(make));",env);
  const ask=async text=>{input.value=text;await env.medStepAISearchLecture();return env.medStepAIConversation.at(-1).text;};
  assert.match(await ask("فعل الشرح الذكي"),/مفعّل/);
  await ask("الصف الخامس");
  assert.match(await ask("اشرحلي درس المعين"),/مثال الشرح السابق/);
  assert.match(sent[0],/مرجع الدرس الوحيد.*المعين/s);
  await ask("ما فهمت");
  assert.match(sent[1],/مقتطف الرد السابق/);
  assert.match(sent[1],/مرجع الدرس الوحيد/);
  const model=buildOpenMathInput({question:sent[1],consent:true});
  assert.deepEqual(JSON.parse(model.messages[1].content).context,[]);
  await ask("حل السؤال ٥ صفحة ١٤٩");
  assert.equal(sent.length,2);assert.equal(consents,1);
  await ask("أوقف الذكاء");
  assert.match(await ask("اشرحلي درس المعين"),/ص 36/);
  assert.equal(sent.length,2);
});

test("Screenshot dialogue keeps page 7 for local, declined and repeated AI replies",async()=>{
  const s=setup(),input={value:"",setAttribute(){},addEventListener(){}};
  const kernel=()=>createSchoolKnowledge(snapshot);
  const contract=createOpenMathContract(snapshot,kernel,foundationTopics);
  Object.assign(contract,createContextualTutor(snapshot,contract.selectedExplanation));
  let requests=0,consents=0;
  const sent=[];
  const service={features:()=>({openMath:true}),openMath:async q=>{
    sent.push(q);
    return {source:"ai-draft",kind:"draft",text:"مثال الشرح السابق من الرياضيات",contextIds:contract.relatedDrafts(q).map(c=>c.id),candidate:null};
  }};
  const env={window:null,document:{readyState:"complete",getElementById:id=>id==="medstepAIQuestion"?input:null,querySelectorAll:()=>[],addEventListener(){}},medStepAICurrentLectureId:"test",medStepAIConversation:[],medStepAIConversationsByLecture:{},medStepAIRenderConversation(){},medStepAISearchLecture(){},medStepAISyncSendButton(){},medStepAISetThinkingState(){},knowledge:s.knowledge,foundation:s.foundationTutor,practice:s.practiceTutor,math:createSchoolMathFormatter(),intent,contract,service,medStepConfirm:async()=>{consents++;return true;}};
  env.window=env;
  vm.runInNewContext("const ix=("+createCurriculumPageIndex.toString()+")("+JSON.stringify(curriculumPilotBundles)+");const make=()=>("+createCurriculumTutor.toString()+")(ix);("+schoolLocalControls.toString()+")(knowledge,service,contract,math,foundation,practice,null,("+createSchoolIntent.toString()+")(make));",env);
  const ask=async text=>{input.value=text;await env.medStepAISearchLecture();return env.medStepAIConversation.at(-1).text;};

  const start="انا صف خامس اشرحلي درس التمثيل البياني بالخطوط";
  const first=await ask(start);
  assert.match(first,/ص 7/);
  env.medStepConfirm=async()=>false;
  const second=await ask("ما فهمت");
  assert.match(second,/الأحد.*15/);
  assert.doesNotMatch(second,/للتدريب من الصفحة/);
  const third=await ask("اشرحه بطريقة اخرى");
  assert.match(third,/خط أفقي/);
  assert.equal(sent.length,0);
  env.medStepConfirm=async()=>true;
  await ask("فعل الشرح الذكي");
  await ask(start);
  const retry=await ask("ما فهمت");
  const again=await ask("اشرحه بطريقة أخرى");
  assert.equal(sent.length,3);
  for(const q of sent)assert.match(q,/مرجع الدرس الوحيد: .*التمثيلات البيانية بالخطوط.*ص 7/s);
  assert.notEqual(retry,"مثال الشرح السابق من الرياضيات");
  assert.notEqual(again,retry);
  service.openMath=async()=>{throw Error("offline")};
  assert.match(await ask("ما فهمت"),/ص 7/);
  assert.match(await ask("كمل"),/ص 8/);
});
test("Live dialogue regressions: student answer, hint and generated batch reference",()=>{
 const b=pilotBook();b.turn("أنا صف خامس اشرحلي درس التمثيل البياني بالخطوط");
 const h=[{text:"عدد الكتب يوم 4 هو 6. شو بنحط عالمحور الشاقولي؟"}];
 assert.match(b.dialogue("٤ لأنو اليوم الرابع",h).context,/الكتب/);
 assert.match(b.dialogue("عطيني تلميح عن سؤالك الأخير بدون ما تعطيني الحل",h).task,/دون كشف/);
 assert.ok(b.dialogue("عطيني ٣ تمارين عن التمثيل البياني بالخطوط بدون حلول",h));
 h.push({text:"### التمرين الأول: الحرارة\nتفاصيل\n### التمرين الثاني: الكتب\nصعود ثم نزول\n### التمرين الثالث: النمو"});
 h.push({text:"خذ وقتك"});
 const ref=b.dialogue("حل التاني بس",h);
 assert.match(ref.context,/صعود ثم نزول/);assert.doesNotMatch(ref.context,/الحرارة|النمو/);
 assert.equal(b.dialogue("حل السؤال 2 صفحة 6",h),null);
});
