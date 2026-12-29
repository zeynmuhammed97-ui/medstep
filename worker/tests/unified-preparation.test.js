import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../../index.html",import.meta.url),"utf8");
const source=app.slice(app.indexOf("const medStepAIUnifiedJobs=new Map();"),app.indexOf("// Independent experimental page recovery;"));
function setup({indexed=true,steps=[],review,failRequest=false,indexing=false,existingPending=false,legacy=false}={}) {
  let record=indexed?{pageCount:8,chunkCount:7,indexedAt:"revision",pageTexts:["known"],uncertainPages:[2]}:null;
  let scope="student",calls=[],storage=new Map(),pending=existingPending?[{page:1,state:"queued",retryAt:Date.now()}]:[];
  if(legacy)record.engineVersion=46;
  const lecture={id:"lecture",type:"application/pdf"};
  const ctx={
    AbortController,DOMException,Date,Promise,JSON,Map,Set,
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    navigator:{onLine:true},document:{getElementById:()=>null},
    medStepAIReadingScope:()=>scope,medStepAIRecoveryView:id=>({id,scope,key:JSON.stringify([scope,id])}),
    medStepAICloudOcrEnabled:()=>true,medStepAIOcrCurrent:view=>view.scope===scope,
    isLecturePdf:()=>true,medStepAIReviewJobs:new Map(review?[[lecture.id,review]]:[]),
    medStepAISavedReading:()=>null,medStepAIIndexingByLecture:new Map(),
    medStepAICurrentLectureId:lecture.id,lectures:[lecture],
    medStepAIOrganizationJobs:new Map(),medStepAIOcrPlanning:new Set(),medStepAIOcrUploads:new Map(),
    medStepAIOcrView:null,medStepAIOcrVisible:()=>false,
    window:{MedStepAIEngine:{extractionVersion:47,getLectureStatus:async()=>record}},
    medStepAIAutoIndexLecture:async()=>{calls.push("index");record={pageCount:8,chunkCount:7,indexedAt:"revision",pageTexts:["known"],uncertainPages:[2]};},
    medStepAICloudOcrRequest:async(_view,_body,kind)=>{if(failRequest)throw Error("storage unavailable");return kind==="visual"?[]:pending;},
    medStepAICloudOcrSmart:async(_view,retry,scan)=>{calls.push(["recovery",retry,scan]);const result=steps.shift()||{sent:0};if(result.sent)pending=[{page:2,state:"queued",retryAt:Date.now()}];return result;},
    medStepAIOrganizationSupported:()=>true,medStepAIStartOrganization:async()=>{calls.push("organize");return{done:7};},
    medStepAIOrganizationDelay:async()=>{if(pending.length){if(pending[0].waits)pending=[];else pending[0].waits=1;}},
    medStepAIOcrPanelReset:()=>{},medStepAIRenderReviewJob:()=>{calls.push("review");}
  };
  if(indexing)ctx.medStepAIIndexingByLecture.set(lecture.id,{indexing:Promise.resolve().then(()=>{calls.push("existing-index");record={pageCount:8,chunkCount:7,indexedAt:"revision",pageTexts:["known"]};})});
  new Script(source).runInNewContext(ctx);
  return {ctx,lecture,calls,storage,scope:()=>scope,changeScope:()=>{scope="changed";}};
}
test("one toolbar preparation button replaces the three legacy controls; manual review stays available",()=>{
  const toolbar=html.slice(html.indexOf('<section class="medstep-ai-lecturebar"'),html.indexOf('<section id="medstepAIReviewPanel"'));
  assert.equal((toolbar.match(/medstep-ai-ocr-button/g)||[]).length,1);
  assert.match(toolbar,/onclick="medStepAIUnifiedPrepareLecture\(\)"/);
  assert.doesNotMatch(toolbar,/medstepAIOcrButton|medstepAIOrganizeButton/);
  assert.match(html,/خيارات المراجعة والقراءة اليدوية/);
  assert.match(html,/onclick="medStepAIApproveReview\(\)"/);
});
test("an indexed lecture never re-extracts; one click reuses the index, submits recovery and organizes once",async()=>{
  const h=setup({steps:[{sent:2},{sent:3},{sent:0}]});
  await h.ctx.medStepAIUnifiedRun(h.lecture,{explicit:true});
  assert.deepEqual(h.calls,[["recovery",true,false],"organize",["recovery",false,false],["recovery",false,false]]);
  const saved=h.ctx.medStepAIUnifiedSaved("student","lecture");assert.equal(saved.state,"done");assert.equal(saved.revision,"revision");
});
test("new lecture is indexed before invoking the recovery and organization stages",async()=>{
  const h=setup({indexed:false});
  await h.ctx.medStepAIUnifiedRun(h.lecture,{explicit:true});
  assert.deepEqual(h.calls,["index",["recovery",true,false],"organize"]);
});
test("already-running extraction is joined, and rapid duplicate clicks do not queue another job",async()=>{
  const h=setup({indexed:false,indexing:true});
  await Promise.all([h.ctx.medStepAIUnifiedRun(h.lecture,{explicit:true}),h.ctx.medStepAIUnifiedRun(h.lecture,{explicit:true})]);
  assert.deepEqual(h.calls,["existing-index",["recovery",true,false],"organize"]);
});
test("a recovery failure preserves the index and leaves organization usable",async()=>{
  const h=setup({steps:[{sent:0,error:"quota or failed upload"}]});
  await h.ctx.medStepAIUnifiedRun(h.lecture,{explicit:true});
  assert.deepEqual(h.calls,[["recovery",true,false],"organize"]);
  assert.equal(h.ctx.medStepAIUnifiedSaved("student","lecture").state,"error");
  const unavailable=setup({failRequest:true});
  await unavailable.ctx.medStepAIUnifiedRun(unavailable.lecture,{explicit:true});
  assert.deepEqual(unavailable.calls,["organize"]);
  assert.equal(unavailable.ctx.medStepAIUnifiedSaved("student","lecture").state,"error");
});
test("pending manual review takes precedence over any automatic reindexing",async()=>{
  const h=setup({review:{state:"review"}});
  await h.ctx.medStepAIUnifiedRun(h.lecture,{explicit:true});
  assert.deepEqual(h.calls,["review"]);
});
test("account change during index prevents recovery and organization",async()=>{
  const h=setup({indexed:false});
  h.ctx.medStepAIAutoIndexLecture=async()=>{h.calls.push("index");h.changeScope();};
  await h.ctx.medStepAIUnifiedRun(h.lecture,{explicit:true});
  assert.deepEqual(h.calls,["index"]);
});

test("a full account queue is transient; preparation retries without another click",async()=>{
  const h=setup({steps:[{sent:0,error:"queue full",queueFull:true},{sent:3},{sent:0}]});
  await h.ctx.medStepAIUnifiedRun(h.lecture,{explicit:true});
  assert.deepEqual(h.calls,[["recovery",true,false],"organize",["recovery",false,false],["recovery",false,false]]);
  assert.equal(h.ctx.medStepAIUnifiedSaved("student","lecture").state,"done");
});

test("reopen admits remaining pages even while an earlier batch is queued",async()=>{
  const h=setup({existingPending:true,steps:[{sent:2},{sent:0}]});
  await h.ctx.medStepAIUnifiedRun(h.lecture);
  assert.deepEqual(h.calls[0],["recovery",false,false]);
  assert.equal(h.ctx.medStepAIUnifiedSaved("student","lecture").state,"done");
});
test("old incomplete native index is upgraded once before cloud recovery",async()=>{
  const h=setup({legacy:true});await h.ctx.medStepAIUnifiedRun(h.lecture,{explicit:true});
  assert.equal(h.calls[0],"index");
});

test("details on completed preparation never restarts document conversion or OCR for uncertain pages",async()=>{
  const {ctx,calls,lecture}=setup();
  await ctx.medStepAIUnifiedRun(lecture);
  const record=await ctx.window.MedStepAIEngine.getLectureStatus(lecture.id);
  record.engineVersion=47;
  record.indexedAt="later-merged-draft";
  ctx.document.documentElement={hasAttribute:()=>true};
  ctx.medStepAICloudOcrOpen=()=>calls.push("details");
  ctx.showDocumentReading=(_,start)=>calls.push(start?"POST":"GET");
  calls.length=0;
  await ctx.medStepAIUnifiedPrepareLecture();
  assert.deepEqual(calls,["details","GET"]);
  assert.equal(ctx.medStepAIUnifiedActive(lecture.id),undefined);
});

test("study requests reuse prepared pages without repairing the entire lecture",()=>{
  const {ctx}=setup();
  ctx.medStepAIRequestedPageNumbers=r=>[r.from];
  const record={chunkCount:2,pageCount:2,sourceDigest:"abc",engineVersion:47,pageTexts:["نص سليم",""],uncertainPages:[2]};
  const use=ctx.medStepAIUsePreparedReading;
  assert.equal(use(record,{pageRange:{from:1}}),true);
  assert.equal(use(record,{wholeLecture:true}),true);
  assert.equal(use(record,{reindex:true}),false);
  assert.equal(use({...record,chunkCount:0},{}),false);
  ctx.medStepAICloudOcrEnabled=()=>false;
  assert.equal(use(record,{pageRange:{from:1}}),true);
  assert.equal(use(record,{pageRange:{from:2}}),false);
  assert.match(app,/if \(medStepAIUsePreparedReading\(record,request\)\) continue;/);
});

test("opening details is read-only even if an older tab wrote an older extraction version",async()=>{
  const {ctx,calls,lecture}=setup();
  await ctx.medStepAIUnifiedRun(lecture);
  (await ctx.window.MedStepAIEngine.getLectureStatus(lecture.id)).engineVersion=46;
  ctx.medStepAICloudOcrOpen=()=>calls.push("details");
  ctx.showDocumentReading=(_,start)=>calls.push(start?"POST":"GET");
  calls.length=0;
  await ctx.medStepAIUnifiedPrepareLecture();
  assert.deepEqual(calls,["details","GET"]);
  assert.equal(ctx.medStepAIUnifiedActive(lecture.id),undefined);
});

test("signed-in study view and main entry point use the same reading scripts",()=>{
  const view=readFileSync(new URL("../../auth-preview/study-view.mjs",import.meta.url),"utf8");
  for(const name of ["app.js","medstep-ai-engine.js"]){
    const current=html.split('src="'+name+'?v=')[1].split('"')[0];
    assert.ok(current && view.includes('/'+name+'?v='+current+'"'));
  }
});

test("a stopped page opens details read-only and reconciles with late OCR results",async()=>{
  const {ctx,lecture,calls}=setup(),view=ctx.medStepAIRecoveryView(lecture.id);
  ctx.document.documentElement={hasAttribute:()=>true};
  ctx.medStepAICloudOcrOpen=()=>calls.push("details");
  ctx.showDocumentReading=(_,start)=>calls.push(start?"POST":"GET");
  ctx.medStepAIUnifiedStore(view,"error","توقفت 1 مهمة استعادة؛ النتائج السليمة محفوظة.");
  await ctx.medStepAIUnifiedPrepareLecture();
  assert.deepEqual(calls,["details","GET"]);
  ctx.medStepAIOcrVisible=()=>true;
  const saved=()=>ctx.medStepAIUnifiedSaved(view.scope,view.id);
  const refresh=(state,digest="a")=>ctx.medStepAIRefreshRecoveryState(view,[{state,pdfDigest:digest}],{sourceDigest:"a",indexedAt:"r2"},[3]);
  refresh("done","other");assert.equal(saved().state,"error");
  refresh("queued");assert.match(saved().label,/بالخلفية/);
  refresh("done");assert.match(saved().label,/تحتاج مراجعة/);
  assert.doesNotMatch(saved().label,/توقفت|اكتمل/);
  ctx.medStepAIUnifiedStore(view,"error","تعذّر الاتصال");
  refresh("done");assert.equal(saved().state,"error");
});
