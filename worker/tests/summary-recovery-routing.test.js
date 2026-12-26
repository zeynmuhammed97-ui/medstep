import test from "node:test";
import assert from "node:assert/strict";
import { runStudyGenerator, COMPARE_MODEL, withModelDeadline } from "../../auth-preview/study-model-pool.mjs";
import { DEFAULT_AI_MODEL } from "../src/ai/provider.js";

const audit = {
  question: "مراجعة علمية مستقلة: راجع كل صفحة. اختم بـ [[MEDSTEP_END]].",
  context: "— الصفحة 1 —\nشرح الخلايا ونشاطها."
};
const valid = "[[page:1]]\nشرح الخلايا ونشاطها.\n[[verified:1]]\n[[MEDSTEP_END]]";
function run(body, bind) {
  return runStudyGenerator("assistant", new TextEncoder().encode(JSON.stringify(body)), {AI: {run:bind}});
}
test("audit prefers a second existing model and rejects a missing verification marker", async () => {
  const models=[];
  const response=await run(audit, async model => {
    models.push(model);
    return {response: model === COMPARE_MODEL ? valid.replace("\n[[verified:1]]","") : valid};
  });
  assert.deepEqual(models,[COMPARE_MODEL,DEFAULT_AI_MODEL]);
  assert.equal(response.headers.get("X-MedStep-AI-Model"),DEFAULT_AI_MODEL);
  assert.match((await response.json()).answer,/\[\[verified:1\]\]/);
});
test("audit retains a useful explicitly unverified draft if neither model certifies it", async () => {
  const response=await run(audit,async()=>({response:valid.replace("\n[[verified:1]]","")}));
  assert.equal(response.ok,true);
  assert.doesNotMatch((await response.json()).answer,/\[\[verified:1\]\]/);
});
test("a retired model switches to the configured alternate rather than failing the task", async () => {
  const models=[];
  const response=await run(audit,async model=>{
    models.push(model);
    if(model===COMPARE_MODEL)throw new Error("model not found");
    return {response:valid};
  });
  assert.deepEqual(models,[COMPARE_MODEL,DEFAULT_AI_MODEL]);
  assert.equal(response.ok,true);
});

test("provider deadline releases the caller when a model never finishes", async () => {
  await assert.rejects(withModelDeadline(() => new Promise(() => {}), 20), error => error.code === "MODEL_DEADLINE");
  assert.equal(await withModelDeadline(() => Promise.resolve("alternate result"), 100), "alternate result");
});

import { runLecturePreparation, PREPARATION_MODEL, ANALYSIS_MODEL } from "../../auth-preview/study-model-pool.mjs";
const prepPayload = {lecturePreparation:1, units:[{id:1,text:"تبلغ النسبة المعتادة 12.5% عند بعض الحالات، ولا تشمل جميع الحالات."}]};
const validPreparation = {units:[{id:1,heading:"النسبة المعتادة",category:"للحفظ",terms:["النسبة","مصطلح مستحدث"],draft:"للحفظ: في حالات محددة تصل القيمة إلى 12.5%، وليست قاعدة عامة."}]};
const providerResult = data => ({choices:[{message:{content:JSON.stringify(data)}}]});

test("dedicated Groq 20B prepares one grounded draft and excludes invented terms", async t => {
  const models=[];
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    assert.equal(new URL(url).hostname,"api.groq.com");
    models.push(JSON.parse(options.body).model);
    return Response.json(providerResult(validPreparation));
  });
  const response=await runLecturePreparation(prepPayload,{GROQ_API_KEY:"test",AI:{run:()=>assert.fail("unexpected fallback")}});
  assert.equal(response.ok,true);
  assert.deepEqual(models,[PREPARATION_MODEL]);
  assert.equal(response.headers.get("X-MedStep-AI-Model"), PREPARATION_MODEL);
  assert.deepEqual((await response.json()).units[0].terms,["النسبة"]);
});

test("invalid preparation number switches to GLM, and missing unit is never accepted", async t => {
  const models=[];
  t.mock.method(globalThis,"fetch",async()=>Response.json(providerResult({units:[{...validPreparation.units[0],draft:"للحفظ: القيمة 5.12%."}]})));
  const response=await runLecturePreparation(prepPayload,{GROQ_API_KEY:"test",AI:{async run(model){models.push(model);return providerResult(validPreparation)}}});
  assert.equal(response.ok,true);
  assert.deepEqual(models,[COMPARE_MODEL]);
  const missing=await runLecturePreparation({...prepPayload,units:[...prepPayload.units,{id:2,text:"شرح إضافي"}]},
    {AI:{run:async()=>providerResult(validPreparation)}});
  assert.equal(missing.ok,false);
  const badId=await runLecturePreparation({units:[{id:0,text:"مصدر"}]},{});
  assert.equal(badId.status,400);
});

test("deep summary prefers Groq 120B but independent audit still starts with GLM", async t => {
  const requested=[];
  const completed="[[page:1]]\nأساسي: شرح الخلايا ونشاطها.\n[[MEDSTEP_END]]";
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    requested.push(JSON.parse(options.body).model);
    return Response.json({choices:[{message:{content:completed}}]});
  });
  const env={GROQ_API_KEY:"test",AI:{run:async model=>{requested.push(model);return {response:valid}}}};
  const body={...audit,question:"لخّص المصدر. لكل صفحة متاحة ابدأ بسطر مستقل [[page:N]] واختم بـ [[MEDSTEP_END]]."};
  const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify(body)),env);
  assert.equal(response.ok,true);
  assert.deepEqual(requested,[ANALYSIS_MODEL]);
  const checked=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify(audit)),env);
  assert.equal(checked.ok,true);
  assert.deepEqual(requested,[ANALYSIS_MODEL,COMPARE_MODEL]);
});

test("source-coverage protocol falls back if the first auditor omits an evidence passage", async () => {
  const models=[];
  const body={question:audit.question+" لكل مقطع أعد [[evidence:1,2]].",
    context:"النص الأصلي:\n— الصفحة 1 —\n[دليل 1] الخلايا ونشاطها.\n[دليل 2] مصدر الطاقة.\n\nمسودة تعليمية غير موثوقة للتحقق والتصحيح:\n[[page:1]]\nالخلايا."};
  const response=await run(body,async model=>{
    models.push(model);
    return {response:valid.replace("[[verified:1]]", (model===COMPARE_MODEL?"[[evidence:1]]":"[[evidence:1,2]]")+"\n[[verified:1]]")};
  });
  assert.deepEqual(models,[COMPARE_MODEL,DEFAULT_AI_MODEL]);
  assert.match((await response.json()).answer,/\[\[evidence:1,2\]\]/);
});

test("ordinary assistant timeout advances to a configured alternate model", async t => {
  const timer=globalThis.setTimeout;
  t.mock.method(globalThis,"setTimeout",(callback,ms,...args)=>timer(callback,ms>=8000?5:ms,...args));
  const calls=[];
  const response=await run({question:"اشرح مفهوم الانتشار"},async model=>{
    calls.push(model);
    if(calls.length===1) return new Promise(()=>{});
    return {response:"الانتشار حركة الجزيئات وفق تدرج التركيز."};
  });
  assert.equal(response.ok,true);
  assert.deepEqual(calls,[DEFAULT_AI_MODEL,COMPARE_MODEL]);
  assert.equal(response.headers.get("X-MedStep-AI-Model"),COMPARE_MODEL);
});

test("an unknown model-specific error does not prevent alternate grounded explanation", async t => {
  const timers=[];
  const timer=globalThis.setTimeout;
  t.mock.method(globalThis,"setTimeout",(callback,ms,...args)=>{timers.push(ms);return timer(callback,ms,...args)});
  const calls=[];
  const response=await run({question:"اشرح هذه الصفحة",context:"— الصفحة 2 —\nشرح عن الخلايا."},async model=>{
    calls.push(model);
    if(calls.length===1) throw Object.assign(new Error("Unexpected inference failure"),{status:400});
    return {response:"شرح تعليمي اعتمادًا على النص المرفق."};
  });
  assert.equal(response.ok,true);
  assert.deepEqual(calls,[DEFAULT_AI_MODEL,COMPARE_MODEL]);
  assert.ok(timers.includes(22000));
  assert.ok(timers.includes(15000));
});

test("compact summary tries the independent existing Groq text models on temporary rate limit",async t=>{
  const requested=[];
  const complete="[[page:1]]\nأساسي: الخلايا ونشاطها.\n[[MEDSTEP_END]]";
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    requested.push(JSON.parse(options.body).model);
    if(requested.length===1)return Response.json({error:{message:"rate limit"}},{status:429,headers:{"retry-after":"60"}});
    return Response.json({choices:[{message:{content:complete},finish_reason:"stop"}]});
  });
  const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify({
    question:"تلخيص دراسي موجز للمقاطع المحددة: لكل صفحة [[page:N]] واختم [[MEDSTEP_END]].",
    context:"— الصفحة 1 —\nالخلايا ونشاطها."
  })),{GROQ_API_KEY:"test",AI:{run:()=>assert.fail("unexpected CF fallback")}});
  assert.equal(response.status,200);
  assert.deepEqual(requested,["qwen/qwen3.8-27b",PREPARATION_MODEL]);
});

test("compact text rate limits return a temporary retry hint rather than a false all-day lock",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({error:{message:"rate limit"}},{status:429,headers:{"retry-after":"45"}}));
  const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify({
    question:"تلخيص دراسي موجز للمقاطع المحددة: لكل صفحة [[page:N]] واختم [[MEDSTEP_END]].",
    context:"— الصفحة 1 —\nالخلايا ونشاطها."
  })),{GROQ_API_KEY:"test",AI:{run:()=>{throw Error("4006 daily free allocation");}}});
  const result=await response.json();assert.equal(response.status,429);assert.equal(result.code,"rate_limit");
  assert.ok(result.retryMs>0&&result.retryMs<=60000);
});

test("compact router canonicalizes malformed tags, salvages only closed pages of truncated output, and avoids replaying valid portions",async t=>{
  const now=Date.now();
  t.mock.method(Date,"now",()=>now+120000);
  const calls=[];
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    calls.push(JSON.parse(options.body).model);
    return Response.json({choices:[{message:{content:"**[[page: ١]]**\n### الخلايا\nأساسي: الخلايا تقوم بوظائف عديدة.\n[[page:2]]\nنص مقطوع"},finish_reason:"length"}]});
  });
  const body={question:"تلخيص دراسي موجز للمقاطع المحددة: لكل صفحة [[page:N]] واختم [[MEDSTEP_END]].",context:"— الصفحة 1 —\nالخلايا ووظائفها.\n\n— الصفحة 2 —\nالتنفس الخلوي."};
  const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify(body)),{GROQ_API_KEY:"test",AI:{run:()=>assert.fail("unnecessary fallback")}});
  assert.equal(response.status,200);
  const result=await response.json();
  assert.match(result.answer,/\[\[page:1\]\]/);
  assert.doesNotMatch(result.answer,/page:2|نص مقطوع/);
  assert.match(result.answer,/\[\[MEDSTEP_END\]\]$/);
  assert.equal(calls.length,1);
});

test("compact malformed output has a typed batch-specific failure instead of a fake quota error",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({choices:[{message:{content:"لا يوجد وسم صالح"},finish_reason:"stop"}]}));
  const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify({
    question:"تلخيص دراسي موجز للمقاطع المحددة: لكل صفحة [[page:N]] واختم [[MEDSTEP_END]].",
    context:"— الصفحة 1 —\nالخلايا ونشاطها."
  })),{GROQ_API_KEY:"test",AI:{run:()=>({response:"رد بلا وسوم"})}});
  assert.equal(response.status,502);
  assert.equal((await response.json()).code,"summary_format");
});
