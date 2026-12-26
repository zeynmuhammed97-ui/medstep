import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const app = readFileSync(new URL("../../app.js", import.meta.url), "utf8");
const source = [
  app.slice(app.indexOf("function medStepAISplitLongText("), app.indexOf("const MEDSTEP_AI_QUOTA_COOLDOWN_KEY")),
  app.slice(app.indexOf("function medStepAIOrganizationSignature("), app.indexOf("async function medStepAIReadOrganization(")),
  app.slice(app.indexOf("function medStepStudyText("), app.indexOf("function medStepAIFormatEvidenceSource(")),
  app.slice(app.indexOf("function medStepAITextCoverage("), app.indexOf("async function medStepAISearchLecture(")),
  app.slice(app.indexOf("async function prepareSmartQuizSource("), app.indexOf("function normalizeSmartQuizQuestions("))
].join("\n");
const first = "تتألف الخلية من غشاء خلوي، نواة. يبلغ القياس التجريبي 12.5% في هذه الظروف فقط. " +
  "تتعلق النتيجة بالمادة المدروسة ولا يجوز تغيير شروط التجربة.";
const fixture = () => ({
  lectureId: "L", indexedAt: "A", pageCount: 4, pages: [
    {pageNumber: 1, text: first},
    {pageNumber: 2, text: "النسيج الضام له أنواع متعددة وتبدو قراءة هذه الصفحة غير مؤكدة.", extractionUncertain: true},
    {pageNumber: 3, text: "", imageOnly: true},
    {pageNumber: 4, text: ""}
  ]
});
function harness(overrides = {}) {
  const full = fixture();
  const ctx = {
    medStepAISummaryCacheHash: s => s,
    medStepAIReadingScope: () => "student",
    medStepAIReadOrganization: async () => [],
    window: { MedStepAIEngine: {
      getLectureContent: async () => full,
      getLectureStatus: async () => ({indexedAt: full.indexedAt}),
      searchLectureByParts: async () => [{pageNumber:1,text:first}]
    }},
    isLecturePdf: () => true,
    medStepAIAutoIndexLecture: async () => ({reused:true,failedOcrPages:[]}),
    SMART_QUIZ_BATCH_SIZE: 10,
    medStepAIExtractSummaryPoints: s => s.split("\n").slice(0,6),
    ...overrides
  };
  new Script(source).runInNewContext(ctx);
  return {ctx,full};
}
const plain = x => JSON.parse(JSON.stringify(x));

test("the shared catalog keeps original text and all coverage classes, even without AI preparation", () => {
  const {ctx,full} = harness();
  const result = ctx.medStepAIBuildSharedKnowledge(full);
  assert.equal(result.pages[0].text, first);
  assert.equal(result.pages[0].evidence[0].source.includes("12.5%"),true);
  assert.deepEqual(plain(result.coverage.imageOnlyPages),[3]);
  assert.deepEqual(plain(result.coverage.missingPages),[4]);
  assert.deepEqual(plain(result.coverage.uncertainPages),[2]);
  assert.deepEqual(plain(result.pages[0].studyTerms),[]);
  assert.equal(full.pages[0].evidence,undefined);
});
test("only literal, correctly scoped source terms are reused; draft and fabricated evidence are ignored", () => {
  const {ctx,full} = harness();
  const [unit, uncertain] = ctx.medStepAIOrganizationUnits(full);
  const records = [
    {...unit, terms:["غشاء خلوي","نواة","قياس 15%","غشاء","النسيج الضام","خل"], draft:"معلومة مخترعة",
      evidence:[{id:1,source:"قياس 15%"}]},
    {...uncertain, terms:["النسيج الضام"]},
    {...unit, id:999, terms:["القياس التجريبي"]},
    {...unit, originalPage:2, terms:["القياس التجريبي"]},
    {...unit, signature:"old", terms:["شروط التجربة"]}
  ];
  const result = ctx.medStepAIBuildSharedKnowledge(full,records);
  assert.deepEqual(plain(result.pages[0].studyTerms),["غشاء خلوي","نواة","غشاء"]);
  assert.deepEqual(plain(result.pages[1].studyTerms),[]);
  assert.doesNotMatch(JSON.stringify(result), /معلومة مخترعة|قياس 15%/);
  assert.equal(ctx.medStepAIContainsSourceTerm("NaCl is different from Cl","Na"),false);
  assert.equal(ctx.medStepAIContainsSourceTerm("غشاء\nخلوي","غشاء خلوي"),true);
  const text = ctx.medStepAISharedMatchText({pageNumber:1,text:"تتألف من غشاء خلوي"},result);
  assert.match(text,/غشاء خلوي/);
  assert.doesNotMatch(text,/نواة/);
});
test("account changes and revised original indexes reject the source snapshot", async () => {
  let account = "student";
  const {ctx,full} = harness({medStepAIReadingScope:()=>account,
    medStepAIReadOrganization:async (_id,rev,scope)=>{
      assert.equal(rev,"A"); assert.equal(scope,"student");
      account="different"; return [];
    }});
  await assert.rejects(ctx.medStepAIReadSharedKnowledge("L"),/تغيّر/);
  account="student";
  ctx.medStepAIReadOrganization = async ()=>{full.indexedAt="B"; return [];};
  // The mock must return distinct snapshots, just like IndexedDB.
  ctx.window.MedStepAIEngine.getLectureContent = async ()=>({...full});
  await assert.rejects(ctx.medStepAIReadSharedKnowledge("L"),/تغيّر/);
});
test("verbatim text can be read without organized draft availability", async () => {
  const {ctx} = harness({medStepAIReadOrganization:async()=>{throw Error("should not read");}});
  const result = await ctx.medStepAIReadSharedKnowledge("L",{includeTerms:false});
  assert.equal(result.pages[0].text,first);
});
test("search retries when a background OCR update changes the revision", async () => {
  const {ctx,full}=harness();
  let calls=0;
  ctx.window.MedStepAIEngine.searchLectureByParts=async ()=>{
    calls++;
    if(calls===1) {full.indexedAt="B";return [{pageNumber:1,text:"old"}];}
    return [{pageNumber:1,text:first}];
  };
  const result=await ctx.medStepAISearchSharedKnowledge("L","سؤال");
  assert.equal(calls,2);
  assert.equal(result.matches[0].text,first);
  assert.equal(result.knowledge.indexedAt,"B");
});
test("search still works using original text if the optional catalog cannot be loaded", async()=>{
  const {ctx}=harness({medStepAIReadOrganization:async()=>{throw Error("offline cache");}});
  const result=await ctx.medStepAISearchSharedKnowledge("L","سؤال");
  assert.equal(result.knowledge,null);
  assert.equal(ctx.medStepAISharedMatchText(result.matches[0],result.knowledge),first);
});
test("quiz skips repeat OCR for a confirmed image-only page and explains limited coverage", async()=>{
  const {ctx,full}=harness();
  full.pages.pop(); full.pageCount=3;
  let calls=0;
  ctx.medStepAIAutoIndexLecture=async()=>{calls++;return {reused:true,failedOcrPages:[3]};};
  const result=await ctx.prepareSmartQuizSource({id:"L"},false);
  assert.equal(calls,1);
  assert.equal(result.partial,true);
  assert.deepEqual(plain(result.coverage.imageOnlyPages),[3]);
  const [batch]=ctx.buildSmartQuizBatches(result.pages,5);
  assert.deepEqual(plain(batch.pages),[1,2]);
  assert.match(batch.text,/12\.5%/);
  assert.doesNotMatch(batch.text,/الصفحة 3/);
});
test("quiz still retries genuinely missing pages and preserves source text",async()=>{
  const {ctx,full}=harness();
  let calls=0;
  ctx.medStepAIAutoIndexLecture=async (_lecture,opts)=>{
    calls++;
    if(calls===2) {assert.equal(opts.retry,true);full.pages[3].text="استعيد النص الأصلي.";full.indexedAt="B";}
    return {reused:calls===1,failedOcrPages:[]};
  };
  const result=await ctx.prepareSmartQuizSource({id:"L"},false);
  assert.equal(calls,2);
  assert.deepEqual(plain(result.coverage.missingPages),[]);
  assert.equal(result.pages[2].text,"استعيد النص الأصلي.");
});
test("all existing lecture-grounded Nuwa routes and Smart Quiz use the shared source without replacing summary", ()=>{
  assert.match(app,/await medStepAISearchSharedKnowledge\(item.id, retrievalQuestion\)/);
  assert.match(app,/await medStepAIReadSharedKnowledge\(fullLecture.id, \{ includeTerms: false \}\)/);
  assert.match(app,/wantsFullSummary\s*\? await window\.MedStepAIEngine\.getLectureContent\(rangeLecture.id\)/);
  assert.match(app,/await medStepAIReadSharedKnowledge\(lecture.id\)/);
  assert.match(app,/requireEvidence: true/);
  assert.match(app,/source.coverage.imageOnlyPages.length/);
});

test("complete native page snapshots skip the redundant full catalog and preserve uncertain-page flags",async()=>{
  const {ctx,full}=harness();
  ctx.window.MedStepAIEngine.getLectureStatus=async()=>({indexedAt:"A",pageCount:4,pageTexts:full.pages.map(p=>p.text),uncertainPages:[2],failedOcrPages:[],sourceSize:3});
  ctx.window.MedStepAIEngine.getLectureContent=async()=>assert.fail("must not rebuild full catalog");
  ctx.medStepAIReadOrganization=async()=>assert.fail("must not read literal terms again");
  ctx.window.MedStepAIEngine.searchLectureByParts=async(_id,_question,opts)=>{
    assert.deepEqual(plain(opts.pageTexts),full.pages.map(p=>p.text));assert.equal(opts.pageCount,4);
    assert.equal(opts.cleanText("جامعة إدلب\nالنص العلمي"),"النص العلمي");return[{pageNumber:1,text:first}];
  };
  const result=await ctx.medStepAISearchSharedKnowledge("L","ما وظيفة الخلية؟");
  assert.equal(result.knowledge,null);assert.deepEqual(plain(result.uncertainPages),[2]);assert.equal(result.matches[0].text,first);
});

test("only an explicit overview permits initial excerpts and scoped followups reuse the preceding topic",()=>{
  const {ctx}=harness();
  assert.equal(ctx.medStepAIBroadLectureOverview("ما موضوع المحاضرة؟"),true);
  assert.equal(ctx.medStepAIBroadLectureOverview("ما وظيفة الريبوسومات في المحاضرة؟"),false);
  assert.equal(ctx.medStepAIBroadLectureOverview("ما سبب فقر الدم؟"),false);
  const history=[{role:"user",content:"ما وظيفة الريبوسومات؟"},{role:"assistant",content:"جواب"},{role:"user",content:"كمل"}];
  assert.equal(ctx.medStepAITopicForRetrieval("وضح أكثر",history),"ما وظيفة الريبوسومات؟");
  assert.equal(ctx.medStepAITopicForRetrieval("ما وظيفة النواة؟",history),"ما وظيفة النواة؟");
  assert.equal(ctx.medStepAITopicForRetrieval("كمل",[]),"كمل");
  assert.equal(ctx.medStepAITopicForRetrieval("وفق هذه المحاضرة فقط، ما وظيفة العامل السطحي؟ اذكر رقم الصفحة.",[]),"ما وظيفة العامل السطحي؟");
  assert.match(app,/retrievalNoMatch&&|retrievalNoMatch &&/);
  assert.match(app,/!medStepAIBroadLectureOverview\(question\)\) retrievalNoMatch = true/);
});
