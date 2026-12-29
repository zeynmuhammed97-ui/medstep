import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { studentOcrOperation, runStudentOcrAlarm, routeStudentOcr } from "../../auth-preview/student-ocr-worker.mjs";
import { studentPreparationOperation,runStudentPreparationAlarm } from "../../auth-preview/student-preparation-worker.mjs";
import { nextLectureWork } from "../../auth-preview/student-lecture-alarm.mjs";
import { studentFileOperation } from "../../auth-preview/student-files-worker.mjs";
const revision="2026-12-19T00:00:00.000Z";
const url="https://staging.example/api/student/ocr/lecture";
const image="data:image/jpeg;base64,/9j/AAAA";
const digest="a".repeat(64);
const readBody=async req=>new Uint8Array(await req.arrayBuffer());
function setup(t) {
  const db=new DatabaseSync(":memory:");t.after(()=>db.close());
  let time=Date.parse(revision),alarm=null;
  const storage={
    sql:{exec(statement,...args){
      if(statement.startsWith("CREATE TABLE")){db.exec(statement);return {toArray:()=>[]};}
      const stmt=db.prepare(statement);
      if(!stmt.columns().length){stmt.run(...args);return {toArray:()=>[]};}
      return {toArray:()=>stmt.all(...args)};
    }},
    transactionSync(fn){db.exec("BEGIN IMMEDIATE");try{const out=fn();db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}},
    async getAlarm(){return alarm;},async setAlarm(value){alarm=value;}
  };
  db.exec("CREATE TABLE student_pdfs(id TEXT PRIMARY KEY, bytes INTEGER NOT NULL,digest TEXT NOT NULL) STRICT; INSERT INTO student_pdfs VALUES ('lecture',10,'"+digest+"')");
  const get=(target=url)=>studentOcrOperation(new Request(target),storage,readBody,()=>time);
  const post=(page,extras={},target=url)=>studentOcrOperation(new Request(target,{method:"POST",body:JSON.stringify({page,image,pdfDigest:digest,...extras})}),storage,readBody,()=>time);
  const tick=async(read,generate)=>{assert.notEqual(alarm,null);time=alarm;alarm=null;
    const work=nextLectureWork(storage);
    assert.ok(work&&work.due<=time);
    return ["student_ocr_pages","student_ocr_visuals"].includes(work.table)?runStudentOcrAlarm(storage,{}, {now:()=>time,read,table:work.table}):
      runStudentPreparationAlarm(storage,{}, {now:()=>time,generate});
  };
  return {storage,db,get,post,tick,now:()=>time,alarm:()=>alarm};
}
function answer(body,status="complete") {
  const page=JSON.parse(body).page;
  return Response.json({success:true,page,status,text:status==="image_only"?"":"محتوى الصفحة "+page,warnings:status==="partial"?["صورة غير واضحة"]:[]});
}
test("stored page images read asynchronously without a browser; results remain uncertain and snapshots omit images",async t=>{
  const h=setup(t);
  assert.equal((await h.post(2)).status,202);
  assert.equal((await h.post(4)).status,202);
  assert.equal((await h.post(2)).status,202); // lost acknowledgement
  const calls=[];
  await h.tick(b=>{calls.push(JSON.parse(b).page);return answer(b);});
  await h.tick(b=>{calls.push(JSON.parse(b).page);return answer(b,"partial");});
  const data=await (await h.get()).json();
  assert.deepEqual(calls,[2,4]);
  assert.deepEqual(data.pages.map(p=>p.state),["done","done"]);
  assert.ok(data.pages.every(p=>p.result.extractionUncertain));
  assert.equal(data.pages[1].result.warnings[0],"صورة غير واضحة");
  assert.ok(!JSON.stringify(data).includes(image));
  assert.equal(h.db.prepare("SELECT SUM(length(image)) AS n FROM student_ocr_pages").get().n,0);
});
test("wrong PDF digest, missing PDF, malformed image and queue limit are rejected",async t=>{
  const h=setup(t);
  assert.equal((await h.post(1,{pdfDigest:"wrong"})).status,422);
  assert.equal((await h.post(1,{image:"data:image/png;base64,AAAA"})).status,422);
  assert.equal((await h.post(1,{},url.replace("lecture","missing"))).status,404);
  for(let i=1;i<=64;i++)assert.equal((await h.post(i)).status,202);
  const full=await h.post(65);assert.equal(full.status,409);assert.equal((await full.json()).code,"queue_full");
  // A completed job frees queue capacity without changing the stored results.
  await h.tick(b=>answer(b));assert.equal((await h.post(65)).status,202);
});
test("quota delays every pending OCR page and preserves existing organization alarm",async t=>{
  const h=setup(t);
  await h.post(2);await h.post(4);
  const prep=await studentPreparationOperation(new Request("https://staging.example/api/student/preparation/lecture?revision="+encodeURIComponent(revision),{method:"POST",body:JSON.stringify({units:[{id:1,originalPage:1,signature:"one",uncertain:false,text:"النص الأصلي"}]})}),h.storage,readBody,h.now);
  assert.equal(prep.status,202);
  let organized=0;
  const generator=async p=>{organized++;return Response.json({success:true,units:p.units.map(u=>({id:u.id,draft:"مسودة",heading:"عنوان",category:"أساسي",terms:[]}))});};
  const quota=()=>Response.json({success:false,code:"daily_quota"},{status:429});
  // Tie resolves to the pre-existing organization queue, then OCR is eligible.
  await h.tick(quota,generator);assert.equal(organized,1);
  await h.tick(quota,generator);
  const data=await (await h.get()).json();
  assert.ok(data.pages.every(p=>p.retryAt-h.now()>1000));
  await h.post(6);
  assert.ok((await (await h.get()).json()).pages.every(p=>p.retryAt-h.now()>1000));
});
test("transient OCR failures stop after three attempts and an explicit retry resumes",async t=>{
  const h=setup(t);await h.post(3);
  const fail=()=>Response.json({success:false},{status:502});
  for(let i=0;i<3;i++)await h.tick(fail);
  assert.equal((await (await h.get()).json()).pages[0].state,"error");
  assert.equal((await h.post(3,{retry:true,image:undefined})).status,202);
  await h.tick(b=>answer(b,"image_only"));
  const result=(await (await h.get()).json()).pages[0].result;
  assert.equal(result.status,"image_only");assert.equal(result.text,"");
});
test("PDF deletion atomically erases OCR inputs and late model responses cannot resurrect them",async t=>{
  const h=setup(t);await h.post(2);
  let start,release;const started=new Promise(r=>start=r);
  const active=h.tick(async b=>{start();await new Promise(r=>release=r);return answer(b);});
  await started;
  const deleted=await studentFileOperation(new Request("https://staging.example/api/student/files/lecture",{method:"DELETE",headers:{"X-MedStep-PDF-Operation":"67947a72-68fe-4a1f-8e6a-79d3a5908ce1"}}),h.storage,readBody);
  assert.equal(deleted.status,200);release();await active;
  assert.equal((await h.get()).status,404);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM student_ocr_pages").get().n,0);
});
test("OCR route authenticates private account and strips authentication header before storage",async()=>{
  const now=Math.floor(Date.now()/1000),project="demo-student";
  const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
  const token=enc({alg:"RS256"})+"."+enc({aud:project,iss:"https://securetoken.google.com/"+project,sub:"student-a",exp:now+300,auth_time:now})+".signature";
  const objects=[];
  const env={MEDSTEP_FIREBASE_PROJECT_ID:project,MEDSTEP_FIREBASE_WEB_KEY:"mock",MEDSTEP_LIBRARY:{getByName(name){objects.push(name);return {fetch:async req=>{assert.equal(req.headers.has("Authorization"),false);return Response.json({success:true});}}}}};
  const remote=async()=>Response.json({users:[{localId:"student-a",emailVerified:true}]});
  assert.equal((await routeStudentOcr(new Request(url),env,remote)).status,401);
  assert.equal((await routeStudentOcr(new Request(url,{headers:{Authorization:"Bearer "+token}}),env,remote)).status,200);
  assert.deepEqual(objects,["student-pdfs:student-a"]);
});
test("client accepts Arabic page numbers, caps batch size, and rejects ambiguous ranges",()=>{
  const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
  const code=app.slice(app.indexOf("function medStepAICloudOcrPageNumbers("),app.indexOf("async function medStepAICloudOcrStart("));
  const ctx={};new Script(code).runInNewContext(ctx);
  assert.equal(JSON.stringify(ctx.medStepAICloudOcrPageNumbers("٤، 2، ۶، ٨، ٤")),"[2,4,6,8]");
  assert.throws(()=>ctx.medStepAICloudOcrPageNumbers("2-8"));
  assert.throws(()=>ctx.medStepAICloudOcrPageNumbers("1,2,3,4,5,6,7,8,9"));
});


test("classification has independent durable results; text and image queues coexist without re-reading text",async t=>{
  const h=setup(t);
  await h.post(2);
  await h.post(2,{context:"موضوع المحاضرة"},url+"?kind=visual");
  await h.post(8,{context:"موضوع المحاضرة"},url+"?kind=visual");
  const calls=[];
  const read=b=>{
    const input=JSON.parse(b);calls.push([input.page,input.purpose||"text"]);
    if(!input.purpose)return answer(b);
    return Response.json({success:true,page:input.page,purpose:"classify",
      classification:input.page===2?"educational":"irrelevant",regions:input.page===2?[{box:[100,100,900,900],kind:"image",caption:"رسم",observation:"صورة",relevance:"موضوع"}]:[],limitations:[]});
  };
  for(let i=0;i<3;i++)await h.tick(read);
  assert.deepEqual(calls,[[2,"text"],[2,"classify"],[8,"classify"]]);
  const visuals=await (await h.get(url+"?kind=visual")).json();
  assert.equal(visuals.pdfDigest,digest);
  assert.equal(visuals.pages[0].result.classification,"educational");
  assert.equal(visuals.pages[1].result.regions.length,0);
  assert.equal((await (await h.get()).json()).pages[0].result.text,"محتوى الصفحة 2");
  assert.equal(h.db.prepare("SELECT SUM(length(image)) AS n FROM student_ocr_visuals").get().n,0);
});

test("deleting the source also erases classified visual drafts",async t=>{
  const h=setup(t);await h.post(8,{context:"محاضرة"},url+"?kind=visual");
  await studentFileOperation(new Request("https://staging.example/api/student/files/lecture",{method:"DELETE",headers:{"X-MedStep-PDF-Operation":"67947a72-68fe-4a1f-8e6a-79d3a5908ce1"}}),h.storage,readBody);
  assert.equal(h.db.prepare("SELECT COUNT(*) AS n FROM student_ocr_visuals").get().n,0);
  assert.equal((await h.get(url+"?kind=visual")).status,404);
});

test("smart plan skips good text and prior completed work, classifies image-only pages, bounds retry",()=>{
  const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
  const code=app.slice(app.indexOf("function medStepAIRecoveryPlan("),app.indexOf("function medStepAIRecoveryView("));
  const ctx={};new Script(code).runInNewContext(ctx);
  const record={pageCount:5,pageTexts:["good","","partial","","good"],uncertainPages:[3],imageOnlyPages:[4]};
  const jobs=[{page:2,state:"done",result:{status:"complete"}}];
  assert.equal(JSON.stringify(ctx.medStepAIRecoveryPlan(record,jobs,[])),JSON.stringify([{page:3,kind:"text"},{page:4,kind:"visual"}]));
  assert.equal(ctx.medStepAIRecoveryPlan({pageCount:34,pageTexts:[]},[],[]).length,34);
  assert.equal(ctx.medStepAIRecoveryPlan({pageCount:100,pageTexts:[]},[],[]).length,48);
});

test("draft import cannot replace any existing or image-only page; imported text stays uncertain",()=>{
  const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
  const code=app.slice(app.indexOf("function medStepAIApplyRecoveredDrafts("),app.indexOf("async function medStepAIReviewRecoveredDrafts("));
  const ctx={};new Script(code).runInNewContext(ctx);
  const pages=[{pageNumber:1,text:"original"},{pageNumber:2,text:""},{pageNumber:3,text:"",imageOnly:true}];
  const rows=pages.map(p=>({page:p.pageNumber,state:"done",result:{status:"complete",text:"draft"}}));
  const merged=ctx.medStepAIApplyRecoveredDrafts(pages,rows);
  assert.equal(merged[0],pages[0]);assert.equal(merged[2],pages[2]);assert.equal(merged[1].text,"draft");assert.equal(merged[1].extractionUncertain,true);
});

test("only educational visual crops with an exact PDF digest and safe coordinates can render",()=>{
  const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
  const code=app.slice(app.indexOf("function medStepAIClassifiedRegions("),app.indexOf("async function medStepAIRenderClassifiedRegions("));
  const ctx={};new Script(code).runInNewContext(ctx);
  const row={page:8,state:"done",pdfDigest:digest,result:{classification:"educational",regions:[{box:[100,200,800,900],caption:"صورة",observation:"وصف",kind:"image"}]}};
  assert.equal(ctx.medStepAIClassifiedRegions([row]).length,1);
  assert.equal(ctx.medStepAIClassifiedRegions([{...row,result:{...row.result,classification:"irrelevant"}}]).length,0);
  assert.equal(ctx.medStepAIClassifiedRegions([{...row,result:{...row.result,classification:"uncertain"}}]).length,0);
  assert.equal(ctx.medStepAIClassifiedRegions([{...row,pdfDigest:"wrong"}]).length,0);
});

test("smart recovery automatically classifies an image-only result using the already uploaded image after browser departure",async t=>{
  const h=setup(t);await h.post(8,{context:"علم الأنسجة",autoClassify:true});
  await h.tick(body=>answer(body,"image_only"));
  const visual=await (await h.get(url+"?kind=visual")).json();
  assert.equal(visual.pages[0].state,"queued");
  await h.tick(body=>{
    const input=JSON.parse(body);assert.equal(input.image,image);assert.equal(input.context,"علم الأنسجة");assert.equal(input.purpose,"classify");
    return Response.json({success:true,page:8,purpose:"classify",classification:"uncertain",regions:[],limitations:["غير واضح"]});
  });
  assert.equal((await (await h.get(url+"?kind=visual")).json()).pages[0].result.classification,"uncertain");
});

test("combined recovery stores text and a validated visual draft with one request even when a visual job was queued earlier",async t=>{
  const h=setup(t);
  await h.post(2,{context:"علم الأحياء",autoClassify:true});
  await h.post(2,{context:"علم الأحياء"},url+"?kind=visual");
  let calls=0;
  await h.tick(body=>{
    calls++;const input=JSON.parse(body);assert.equal(input.autoClassify,true);assert.equal(input.context,"علم الأحياء");
    return Response.json({success:true,page:2,status:"partial",text:"النص العلمي",warnings:["غير واضح"],
      visual:{page:2,classification:"educational",regions:[{box:[100,120,800,700],kind:"diagram",caption:"رسم خلية",observation:"السهم يظهر بوضوح",relevance:"علم الأحياء"}],limitations:[]}});
  });
  const text=await(await h.get()).json(),visual=await(await h.get(url+"?kind=visual")).json();
  assert.equal(calls,1);assert.equal(text.pages[0].result.text,"النص العلمي");assert.equal(text.pages[0].result.extractionUncertain,true);
  assert.equal(visual.pages[0].state,"done");assert.equal(visual.pages[0].result.regions[0].caption,"رسم خلية");
  assert.equal(nextLectureWork(h.storage),undefined);
  assert.equal(h.db.prepare("SELECT length(image) AS n FROM student_ocr_visuals").get().n,0);
});
test("a combined image-only result with invalid visual crop falls back to existing server classification",async t=>{
  const h=setup(t);await h.post(8,{context:"علم الأحياء",autoClassify:true});
  await h.tick(()=>Response.json({success:true,page:8,status:"image_only",text:"",warnings:[],visual:{page:8,classification:"educational",regions:[],limitations:[]}}));
  assert.equal((await(await h.get()).json()).pages[0].state,"done");
  assert.equal((await(await h.get(url+"?kind=visual")).json()).pages[0].state,"queued");
});
test("failed combined recovery retries only the essential OCR text instead of repeatedly requesting both outputs",async t=>{
  const h=setup(t);await h.post(8,{context:"علم الأحياء",autoClassify:true});
  await h.tick(body=>{assert.equal(JSON.parse(body).autoClassify,true);return Response.json({success:false},{status:502});});
  await h.tick(body=>{assert.equal(JSON.parse(body).autoClassify,undefined);return answer(body);});
  assert.equal((await(await h.get()).json()).pages[0].state,"done");
});
test("visual candidate scan never resends pages queued or planned for combined OCR",async()=>{
  const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
  const source=app.slice(app.indexOf("async function medStepAIScanVisualCandidates("),app.indexOf("// Cloud results are bound"));
  const scanned=[];
  const pdf={numPages:4,getPage:async n=>{scanned.push(n);return {getViewport:()=>({}),getOperatorList:async()=>({}),cleanup(){}};}};
  const ctx={lectures:[{id:"lecture"}],getLectureSourceUrl:async()=>"mock",medStepAIOcrCurrent:()=>true,window:{pdfjsLib:{getDocument:()=>({promise:Promise.resolve(pdf),destroy:async()=>{}}),OPS:{},Util:{}},MedStepAILectureView:{figureBounds:()=>[{}]}}};
  new Script(source).runInNewContext(ctx);
  const results=await ctx.medStepAIScanVisualCandidates({id:"lecture"},{pageCount:4},[{page:3,state:"done"}],[{page:1,kind:"text"}],8,false,[{page:2,state:"queued"}]);
  assert.deepEqual(scanned,[4]);assert.equal(JSON.stringify(results),JSON.stringify([{page:4,kind:"visual"}]));
});

test("partial background OCR can be retried with a fresh image; the prior complete page is never reread",async t=>{
  const h=setup(t);
  await h.post(1);await h.post(2);
  await h.tick(b=>answer(b,"partial"));await h.tick(b=>answer(b));
  assert.equal((await h.post(1,{retryPartial:true})).status,202);
  assert.equal((await h.post(2,{retryPartial:true})).status,202);
  const rows=(await (await h.get()).json()).pages;
  assert.equal(rows[0].state,"queued");assert.equal(rows[1].state,"done");
  await h.tick(b=>answer(b));
  assert.equal((await (await h.get()).json()).pages[0].result.status,"complete");
});

test("reconciling an updated native index removes only untouched queued text work for the exact PDF",async t=>{
  const h=setup(t);
  await h.post(1);await h.post(2);await h.post(3);
  await h.tick(b=>answer(b));
  assert.equal((await h.post(1,{discardQueuedPages:[1,2],pdfDigest:"different"})).status,422);
  assert.equal((await h.post(1,{discardQueuedPages:[1,2]})).status,200);
  const rows=(await (await h.get()).json()).pages;
  assert.deepEqual(rows.map(r=>[r.page,r.state]),[[1,"done"],[3,"queued"]]);
});

test("a quota wait does not consume the finite recognition retry count",async t=>{
  const h=setup(t);await h.post(1);
  for(let i=0;i<4;i++)await h.tick(()=>Response.json({success:false,code:"daily_quota"},{status:429}));
  assert.equal(h.db.prepare("SELECT attempts FROM student_ocr_pages").get().attempts,0);
  assert.equal((await (await h.get()).json()).pages[0].state,"queued");
  await h.tick(b=>answer(b));
  assert.equal((await (await h.get()).json()).pages[0].state,"done");
});

test("only pixel-only requests supply independent text evidence",async t=>{
  const h=setup(t);
  await h.post(1,{context:"",autoClassify:true});
  await h.post(2,{context:"prior text",autoClassify:true});
  await h.tick(b=>answer(b));
  await h.tick(b=>answer(b));
  const {pages}=await(await h.get()).json();
  assert.equal(pages[0].result.independentPixels,true);
  assert.equal(Boolean(pages[1].result.independentPixels),false);
});

test("legacy complete drafts are rechecked on read and on explicit retry without discarding text",async t=>{
  const h=setup(t);
  await h.post(1);await h.post(2);
  const text="مؤشر الاختبار DI = (ABC - ABC) / ABC X 100";
  await h.tick(()=>Response.json({success:true,page:1,status:"complete",text,warnings:[]}));
  await h.tick(b=>answer(b));
  const read=async()=> (await (await h.get()).json()).pages;
  const scheduledBeforeRead=h.alarm();
  for(let i=0;i<2;i++){
    const [disputed,clean]=await read();
    assert.equal(disputed.result.status,"partial");
    assert.equal(disputed.result.warnings.length,1);
    assert.equal(disputed.result.text,text);
    assert.equal(clean.result.status,"complete");
    assert.equal(h.alarm(),scheduledBeforeRead);
  }
  await h.post(1,{retryPartial:true});
  const rows=await read();
  assert.equal(rows[0].state,"queued");
  assert.equal(rows[0].result.text,text);
  assert.equal(rows[1].state,"done");
});
test("a separately stored diagram can flag missing signed values only on its own page and PDF",async t=>{
  const h=setup(t);
  await h.post(1);await h.post(2);
  const reply=page=>Response.json({success:true,page,status:"complete",text:"قراءة الرسم 4 و −14 و ٨٫٥٪",warnings:[]});
  await h.tick(()=>reply(1));await h.tick(()=>reply(2));
  await h.post(1,{context:""},url+"?kind=visual");
  await h.tick(()=>Response.json({success:true,page:1,purpose:"classify",classification:"educational",limitations:[],
    regions:[{box:[20,30,420,520],kind:"diagram",caption:"رسم",observation:"القيم −٤ و -14 و 8.5%",relevance:"تعليمي"}]}));
  const read=async()=> (await (await h.get()).json()).pages;
  const [a,b]=await read();
  assert.equal(a.result.status,"partial");assert.equal(a.result.warnings.length,1);
  assert.match(a.result.warnings[0],/إشارتها/);
  assert.equal(b.result.status,"complete");
  h.db.prepare("UPDATE student_ocr_visuals SET digest=?").run("b".repeat(64));
  assert.equal((await read())[0].result.status,"complete");
});

test("last scheduled attempt saves a bounded partial draft, never requeues a successful neighbour",async t=>{
  const h=setup(t);
  await h.post(2);await h.post(3);
  await h.tick(b=>answer(b));
  const fail=()=>Response.json({success:false},{status:502});
  await h.tick(fail);await h.tick(fail);
  const text="نص تجريبي للصفحة الثالثة يحتاج للمراجعة";
  let plain=false;
  const env={AI:{run:async(_,payload)=>{
    plain=!payload.response_format;
    return {response:"PAGE-3\n"+text+"\nEND-3"};
  }}};
  await runStudentOcrAlarm(h.storage,env,{now:()=>h.alarm()});
  const [other,page]=(await (await h.get()).json()).pages;
  assert.equal(plain,true);
  assert.equal(other.result.status,"complete");
  assert.equal(page.state,"done");
  assert.equal(page.result.text,text);
  assert.equal(page.result.status,"partial");
  assert.equal(page.result.extractionUncertain,true);
  assert.equal(nextLectureWork(h.storage),undefined);
});
test("retry stores the first crop once and only resumes the second after interruption",async t=>{
  const h=setup(t);
  await h.post(3);
  const fail=()=>Response.json({success:false},{status:502});
  for(let i=0;i<3;i++)await h.tick(fail);
  const halves=[image,image.replace("AAAA","BBBB")];
  assert.equal((await h.post(3,{retry:true,image:undefined,halves:[image]})).status,422);
  assert.equal((await h.post(3,{retry:true,image:undefined,halves})).status,202);
  const indices=[];
  const read=async body=>{
    const {region,image:input,page}=JSON.parse(body);
    indices.push(region.index);assert.equal(input,halves[region.index-1]);
    return Response.json({success:true,page,region,status:"complete",text:"قسم "+region.index,warnings:[]});
  };
  const getPage=async()=> (await (await h.get()).json()).pages[0];
  await h.tick(read);
  const partial=await getPage();
  assert.equal(partial.state,"queued");assert.equal(partial.result,null);
  await h.tick(fail);await h.tick(fail);
  assert.equal((await getPage()).resumeBottom,true);
  await h.post(3,{retry:true,image:undefined});
  await h.tick(read);
  const result=await getPage();
  assert.equal(result.state,"done");assert.equal(result.result.text,"قسم 1\n\nقسم 2");
  assert.deepEqual(indices,[1,2]);
  assert.equal(h.db.prepare("SELECT image FROM student_ocr_pages").get().image,"");
});
