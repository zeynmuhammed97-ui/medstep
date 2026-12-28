import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Script} from "node:vm";
const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
const runCode=app.slice(app.indexOf("async function medStepAIRunAutoIndexLecture("),app.indexOf("async function deletePreparedLecture("));
const autoCode=app.slice(app.indexOf("function medStepAIAutoIndexLecture("),app.indexOf("function retryLecturePreparation("));
const errorCode=app.slice(app.indexOf("function medStepAIReadingErrorLabel("),app.indexOf("function medStepAIReadingFailureState("));
const meta={pageCount:58,chunkCount:71,readablePages:49,failedOcrPages:[28,29],uncertainPages:[28,29],sourceDigest:"a".repeat(64),engineVersion:50};
const lecture={id:"lecture",name:"Section.pdf",type:"application/pdf"};
function setup({previous=null,failOcr=false,interrupted=false}={}) {
  let record=previous,active=true,events=[];
  const engine={extractionVersion:50,getLectureStatus:async()=>record,indexPdf:async(id,source,metadata,settings)=>{
    events.push(["index",settings.localRecoveryBudgetMs,settings.retryUncertain]);
    if(settings.localRecoveryBudgetMs===0){record={...meta};return record;}
    // The old durable index must be visible before allocating the OCR worker.
    assert.equal(record?.chunkCount,71);
    if(failOcr)throw new Error("OCR process failed");
    record={...meta,chunkCount:74,readablePages:58,failedOcrPages:[],uncertainPages:[]};return record;
  }};
  const ctx={AbortController,window:{MedStepAIEngine:engine},document:{documentElement:{hasAttribute:()=>true}},getLectureSourceUrl:async()=>"blob:fixture",
    medStepAICloudOcrEnabled:()=>true,medStepAIReadingCheckpoint:()=> "checkpoint",medStepAIStoreReading:(job,state)=>events.push(["phase",job.phase,state]),
    medStepAIReadingCurrent:()=>active,resolveLectureSubject:x=>x,readyLecturePreparation:(id,r)=>events.push(["ready",r.chunkCount]),
    medStepAIRefreshLectureStatus:async()=>events.push(["refresh"]),medStepAICurrentLectureId:"lecture",
    medStepAIUnifiedActive:()=>true,setLecturePreparation:(...args)=>{if(interrupted&&args[2]?.startsWith("النص الرقمي محفوظ"))active=false;},
    medStepAICloudOcrSmart:()=>assert.fail("not part of local test")};
  new Script(runCode).runInNewContext(ctx);
  const controller=new AbortController();
  const job={id:lecture.id,scope:"student",phase:previous?"ocr":"native",retry:Boolean(previous)};
  return {ctx,run:()=>ctx.medStepAIRunAutoIndexLecture(lecture,controller.signal,false,job),record:()=>record,events};
}
test("native index is visible and durable before expensive local OCR starts",async()=>{
  const h=setup();
  await h.run();
  assert.deepEqual(h.events.filter(e=>e[0]==="index"),[["index",0,false],["index",75000,true]]);
  assert(h.events.findIndex(e=>e[0]==="ready")<h.events.findIndex(e=>e[0]==="index"&&e[1]>0));
  assert.equal(h.record().readablePages,58);
});
test("an interrupted image pass leaves the completed digital index available",async()=>{
  const h=setup({failOcr:true});
  await assert.rejects(h.run(),/OCR process failed/);
  assert.equal(h.record().pageCount,58);assert.equal(h.record().chunkCount,71);
  assert.deepEqual(h.record().uncertainPages,[28,29]);
});
test("reopening a saved OCR phase reuses the native index rather than reading all pages again",async()=>{
  const h=setup({previous:meta});
  await h.run();
  assert.deepEqual(h.events.filter(e=>e[0]==="index"),[["index",75000,true]]);
  assert.equal(h.record().readablePages,58);
});
test("a failed explicit retry retains the earlier checkpoint token and shows a bounded storage error",async()=>{
  const prior={token:"saved-token",scope:"student",id:"lecture",kind:"index",phase:"ocr",retry:false,state:"error"};
  const saved=[],forgotten=[];
  const updated=[];
  const ctx={AbortController,Promise,console:{warn(){}},window:{MedStepAIEngine:{getLectureStatus:async()=>meta,extractionVersion:50}},
    medStepAICurrentLectureId:"lecture",medStepAIUpdateUnifiedButton:id=>updated.push(id),medStepAIRefreshLectureStatus:()=>{},
    medStepAIReadingScope:()=>"student",lectureDeleteRequests:new Set(),isLecturePdf:()=>true,medStepAIIndexingByLecture:new Map(),
    medStepAISavedReading:()=>prior,medStepAINewReading:()=>assert.fail("must retain old checkpoint"),
    medStepAIForgetReading:job=>forgotten.push(job.token),medStepAIStoreReading:(job,state)=>{job.state=state;saved.push([job.token,state,job.phase]);},
    medStepAIReadingCurrent:()=>true,medStepAIReadingFailureState:()=>"error",setLecturePreparation(){},
    medStepAIQueueReading:async(id,signal,work)=>work(),medStepAIRunAutoIndexLecture:async(lecture,signal,vision,job)=>{
      assert.equal(job.token,"saved-token");assert.equal(job.retry,true);
      throw Object.assign(new Error("Storage limit"),{name:"QuotaExceededError"});
    }};
  new Script(errorCode+"\n"+autoCode).runInNewContext(ctx);
  const result=await ctx.medStepAIAutoIndexLecture(lecture,{retry:true});
  assert.equal(result.error,true);assert.match(result.message,/مساحة تخزين المتصفح غير كافية/);
  assert.deepEqual(updated,["lecture"]);
  assert.deepEqual(forgotten,[]);assert.deepEqual(saved,[["saved-token","pending","ocr"],["saved-token","error","ocr"]]);
});

test("a suspended tab does not recreate an expired reading or repeat completed local OCR",async()=>{
  const restoreJob={token:"resume",scope:"student",id:"lecture",kind:"index",state:"pending",phase:"ocr",retry:true};
  const events=[];
  let prior=null;
  const ctx={AbortController,Promise,window:{MedStepAIEngine:{getLectureStatus:async()=>({...meta,localPassDone:true}),extractionVersion:50}},
    medStepAIReadingScope:()=>"student",lectureDeleteRequests:new Set(),isLecturePdf:()=>true,medStepAIIndexingByLecture:new Map(),
    medStepAISavedReading:()=>prior,medStepAIStoreReading:()=>assert.fail("must not republish a stale checkpoint"),
    medStepAIForgetReading:()=>events.push("finish"),medStepAIReadingCurrent:()=>true,readyLecturePreparation:()=>events.push("ready"),
    setLecturePreparation(){},medStepAICurrentLectureId:"other",medStepAIQueueReading:async(id,signal,work)=>work(),
    medStepAIRunAutoIndexLecture:()=>assert.fail("must not run OCR")};
  new Script(autoCode).runInNewContext(ctx);
  assert.equal((await ctx.medStepAIAutoIndexLecture(lecture,{restoreJob})).skipped,true);
  prior={...restoreJob,token:"newer"};
  assert.equal((await ctx.medStepAIAutoIndexLecture(lecture,{restoreJob})).skipped,true);
  prior={...restoreJob};
  assert.equal((await ctx.medStepAIAutoIndexLecture(lecture,{restoreJob})).reused,true);
  assert.deepEqual(events,["ready","finish"]);
});
