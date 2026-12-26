import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../../index.html",import.meta.url),"utf8");
const code=app.slice(app.indexOf("function medStepAIPreparationProgressLabel("),app.indexOf("// One coordinator for the existing extraction"));
const label=new Script(code+"\nmedStepAIPreparationProgressLabel").runInNewContext({});
test("single accessible progress row replaces duplicated toolbar statuses and legacy background heading",()=>{
  const toolbar=html.slice(html.indexOf('<section class="medstep-ai-lecturebar"'),html.indexOf('<section id="medstepAIReviewPanel"'));
  assert.equal((toolbar.match(/role="status"/g)||[]).length,1);
  assert.match(toolbar,/id="medstepAIPreparationProgress"[^>]+aria-live="polite"/);
  assert.match(toolbar,/id="medstepAIPreparationStatusSources" hidden aria-hidden="true"/);
  assert.match(toolbar,/<details id="medstepAIPreparationDetails"[^>]*hidden/);
  assert.match(toolbar,/id="medstepAIPreparationFullStatus"/);
  assert.match(toolbar,/<progress id="medstepAIPreparationTrack"[^>]*hidden/);
  assert.doesNotMatch(app,/استخراج PDF بالخلفية/);
});
test("review extraction replaces all other labels with actual page counts",()=>{
  const review={state:"pending",progress:"يقرأ نُوى صورة الصفحة 6 من 8…"};
  assert.equal(label({review,preparation:{state:"processing",label:review.progress},organization:{label:"تنظيم جزء"}}),review.progress);
  review.progress="يتعرّف OCR على الصفحة 7 من 8…";
  assert.equal(label({review}),review.progress);
});
test("unified extraction, recovery, and organization labels advance in one line",()=>{
  assert.equal(label({unified:{state:"pending",label:"المرحلة 1 · استخراج النص"},preparation:{state:"processing",label:"تجهيز النص · 4 من 8"}}),"تجهيز النص · 4 من 8");
  assert.equal(label({upload:{progress:"جارٍ تجهيز الصفحة 6 من 8…"},unified:{state:"pending",label:"المرحلة 2 · استعادة الصفحات"}}),"جارٍ تجهيز الصفحة 6 من 8…");
  assert.equal(label({unified:{state:"pending",label:"المرحلة 3 · تجهيز المعلومات"},organization:{label:"التجهيز الذكي · 5 من 7 جزء"}}),"التجهيز الذكي · 5 من 7 جزء");
});
test("completed progress retains page count, missing page notice and review requirements",()=>{
  assert.equal(label({saved:{state:"done",label:"اكتمل التجهيز · توجد مسودات استعادة للمراجعة"},meta:"8 صفحة · 7 مقطع",organizationMeta:"محفوظ محليًا · 1 صفحة غير قابلة للتجهيز"}),"اكتمل التجهيز · 8 صفحة · مراجعة مطلوبة · 1 صفحة غير قابلة للتجهيز");
});
test("errors and pending manual recovery remain visible instead of a false completion",()=>{
  assert.equal(label({review:{state:"error",error:"تعذّر استخراج النص"}}),"تعذّر استخراج النص");
  assert.equal(label({saved:{state:"error",label:"توقّف التجهيز"}}),"توقّف التجهيز");
  assert.equal(label({recoveryOpen:true,recoveryMeta:"4 منجزة · 1 قيد الانتظار · 0 متوقفة",saved:{state:"done",label:"اكتمل التجهيز"}}),"4 منجزة · 1 قيد الانتظار · 0 متوقفة");
});
test("progress row replaces previous text, clears when switching to general chat, and does not append duplicates",()=>{
  let current="a";
  const slot={textContent:""},meta={textContent:"8 صفحة · 7 مقطع"},details={hidden:true,dataset:{}},full={textContent:"",hidden:true},track={hidden:true};
  const jobs=new Map([["a",{state:"pending",progress:"قراءة الصفحة 1 من 8…"}]]);
  const ctx={document:{getElementById:id=>({medstepAIPreparationProgress:slot,medstepAIIndexMeta:meta,medstepAIPreparationDetails:details,medstepAIPreparationFullStatus:full,medstepAIPreparationTrack:track})[id]||null},lectures:[{id:"a"}],isLecturePdf:()=>true,medStepAIReadingScope:()=>"student",medStepAIReviewJobs:jobs,lecturePreparation:new Map(),medStepAIOcrUploads:new Map(),medStepAIOcrPlanning:new Set(),medStepAIUnifiedActive:()=>null,medStepAIOrganizationJobs:new Map(),medStepAIUnifiedSaved:()=>null,medStepAIOcrView:null};
  Object.defineProperty(ctx,"medStepAICurrentLectureId",{get:()=>current});
  new Script(code).runInNewContext(ctx);
  ctx.medStepAIRenderPreparationProgress();assert.equal(slot.textContent,"التجهيز مستمر · 1 من 8");assert.equal(full.textContent,"قراءة الصفحة 1 من 8…");assert.equal(track.value,1);
  jobs.get("a").progress="قراءة الصفحة 2 من 8…";ctx.medStepAIRenderPreparationProgress();
  assert.equal(slot.textContent,"التجهيز مستمر · 2 من 8");assert.equal(full.textContent,"قراءة الصفحة 2 من 8…");assert.equal(details.hidden,false);assert.equal(track.value,2);assert.equal(track.max,8);
  current="";ctx.medStepAIRenderPreparationProgress();assert.equal(slot.textContent,"");assert.equal(details.hidden,true);assert.equal(track.hidden,true);
});

test("an old or uncertain index cannot be presented as fully ready",()=>{
  assert.equal(label({meta:"7 صفحة · فهرس قديم يحتاج مراجعة · 20 مقطع",saved:{state:"done"}}),"فهرس قديم يحتاج مراجعة · 7 صفحة");
  assert.equal(label({meta:"7 صفحة · نص يحتاج مراجعة: 4 صفحة · 20 مقطع",preparation:{state:"ready",label:"جاهزة لنَوَى · 7 صفحة"}}),"نص يحتاج مراجعة: 4 صفحة · 7 صفحة");
});
