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
  const get=()=>studentOcrOperation(new Request(url),storage,readBody,()=>time);
  const post=(page,extras={},target=url)=>studentOcrOperation(new Request(target,{method:"POST",body:JSON.stringify({page,image,pdfDigest:digest,...extras})}),storage,readBody,()=>time);
  const tick=async(read,generate)=>{assert.notEqual(alarm,null);time=alarm;alarm=null;
    const work=nextLectureWork(storage);
    assert.ok(work&&work.due<=time);
    return work.table==="student_ocr_pages"?runStudentOcrAlarm(storage,{}, {now:()=>time,read}):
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
  for(let i=1;i<=8;i++)assert.equal((await h.post(i)).status,202);
  assert.equal((await h.post(9)).status,422);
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
