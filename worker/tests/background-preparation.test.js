import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { studentPreparationOperation, runStudentPreparationAlarm, routeStudentPreparation } from "../../auth-preview/student-preparation-worker.mjs";
import { studentFileOperation } from "../../auth-preview/student-files-worker.mjs";
let DatabaseSync;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch {}
const revision = "2026-12-19T00:00:00.000Z";
const url = (id="lecture", rev=revision) => "https://staging.example/api/student/preparation/" + id + "?revision=" + encodeURIComponent(rev);
const units = Array.from({length:5}, (_,i)=>({
  id:i+1,originalPage:i+1,signature:(i+1)+":2000:abc",
  text:("نص المحاضرة يحتوي معلومات أصلية عن علم الأنسجة. ").repeat(42),
  uncertain:false
}));
const body = async request => new Uint8Array(await request.arrayBuffer());
const request = (id="lecture", subset=units, retry=false, rev=revision) => new Request(url(id,rev),{
  method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({units:subset,retry})
});
const generated = (payload, model="test-model") => Response.json({success:true,units:payload.units.map(u=>({
  id:u.id,heading:"عنوان",category:"أساسي",terms:["الأنسجة"],draft:"أساسي: مسودة الجزء "+u.id
}))},{headers:{"X-MedStep-AI-Model":model}});
function setup(t) {
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  let time=Date.parse(revision), alarm=null;
  const storage={
    sql:{exec(statement,...args) {
      if (statement.startsWith("CREATE TABLE")) {db.exec(statement);return {toArray:()=>[]};}
      const stmt=db.prepare(statement);
      const bindings=args.map(a=>a instanceof ArrayBuffer?new Uint8Array(a):a);
      if (!stmt.columns().length) {stmt.run(...bindings);return {toArray:()=>[]};}
      return {toArray:()=>stmt.all(...bindings)};
    }},
    transactionSync(fn){db.exec("BEGIN IMMEDIATE");try{const x=fn();db.exec("COMMIT");return x;}catch(e){db.exec("ROLLBACK");throw e;}},
    async getAlarm(){return alarm;},async setAlarm(value){alarm=value;}
  };
  // Use the actual existing PDF schema, so deleting a lecture uses the same transaction.
  db.exec("CREATE TABLE student_pdfs(id TEXT PRIMARY KEY, bytes INTEGER NOT NULL, digest TEXT NOT NULL) STRICT; INSERT INTO student_pdfs VALUES ('lecture',10,'digest'),('other',10,'digest')");
  const get=async (id="lecture",rev=revision)=>studentPreparationOperation(new Request(url(id,rev)),storage,body,()=>time);
  const post=async (id="lecture",subset=units,retry=false,rev=revision)=>studentPreparationOperation(request(id,subset,retry,rev),storage,body,()=>time);
  const tick=async generate=>{assert.notEqual(alarm,null);time=alarm;alarm=null;return runStudentPreparationAlarm(storage,{}, {now:()=>time,generate});};
  return {storage,get,post,tick,alarm:()=>alarm,now:()=>time,db};
}
const sqlite = (name,fn)=>test(name,{skip:!DatabaseSync},fn);
sqlite("server progresses after the only browser request ends and retrieves all parts on return",async t=>{
  const h=setup(t), calls=[];
  const res=await h.post();assert.equal(res.status,202);assert.equal((await res.json()).completed,0);
  // No GET, polling, browser or token between these autonomous alarm invocations.
  for(let i=0;i<units.length;i++)await h.tick(async p=>{calls.push(...p.units.map(u=>u.id));return generated(p);});
  const done=await (await h.get()).json();
  assert.equal(done.state,"done");assert.equal(done.completed,5);
  assert.deepEqual(calls,[1,2,3,4,5]);assert.equal(done.results[0].signature,units[0].signature);
});
sqlite("lost acknowledgements and partial reconnects never duplicate a queued unit",async t=>{
  const h=setup(t),seen=[];
  await h.post();await h.tick(async p=>{seen.push(...p.units.map(u=>u.id));return generated(p);});
  const partial=(await (await h.get()).json()).completed;assert.equal(partial,1);
  const resumed=await h.post("lecture",units.slice(partial));assert.equal(resumed.status,202);
  assert.equal((await resumed.json()).completed,partial);
  const conflict=await h.post("lecture",[{...units[1],text:"different"}]);assert.equal(conflict.status,409);
  assert.equal((await h.post("lecture",units,false,"2026-12-19T01:00:00.000Z")).status,409);
  while((await (await h.get()).json()).state==="queued") await h.tick(async p=>{seen.push(...p.units.map(u=>u.id));return generated(p);});
  assert.deepEqual(seen,[1,2,3,4,5]);
});
sqlite("deleting the private PDF during an in-flight model call removes the job and prevents resurrection",async t=>{
  const h=setup(t);
  await h.post();
  let release, started;
  const called = new Promise(r=>{started=r;});
  const active=h.tick(async p=>{started();await new Promise(r=>{release=r;});return generated(p);});
  await called;
  const deletion=await studentFileOperation(new Request("https://staging.example/api/student/files/lecture",{
    method:"DELETE", headers:{"X-MedStep-PDF-Operation":"67947a72-68fe-4a1f-8e6a-79d3a5908ce1"}
  }),h.storage,body);
  assert.equal(deletion.status,200);release();await active;
  assert.equal((await h.get()).status,404);
  assert.equal((await h.post()).status,404);
  assert.equal(h.db.prepare("SELECT count(*) AS count FROM student_preparation_jobs").get().count,0);
});
sqlite("quota failures schedule a later attempt without deleting completed parts; retry is bounded",async t=>{
  const h=setup(t);
  await h.post();await h.tick(p=>generated(p));
  const quota=()=>Response.json({success:false,code:"daily_quota"},{status:429});
  await h.tick(quota);
  const saved=await (await h.get()).json();
  assert.equal(saved.completed,1);assert.equal(saved.state,"queued");
  assert.ok(saved.retryAt-h.now()>1000);
  await h.tick(quota);await h.tick(quota);
  const stopped=await (await h.get()).json();assert.equal(stopped.state,"error");assert.equal(stopped.completed,1);
  await h.post("lecture",units.slice(1),true);
  await h.tick(p=>generated(p));
  assert.equal((await (await h.get()).json()).completed,2);
});
sqlite("server requests reject unknown PDFs and malformed or oversized payloads",async t=>{
  const h=setup(t);
  assert.equal((await h.post("missing")).status,404);
  assert.equal((await h.post("lecture",[{...units[0],uncertain:"true"}])).status,422);
  assert.equal((await h.post("lecture",[units[0],units[0]])).status,422);
  assert.equal((await h.post("lecture",units,false,"unsafe-revision")).status,400);
});
test("worker authenticates every request and derives the account object from verified identity",async()=>{
  const now=Math.floor(Date.now()/1000),project="demo-student";
  const encode=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
  const token=encode({alg:"RS256"})+"."+encode({aud:project,iss:"https://securetoken.google.com/"+project,sub:"student-a",exp:now+300,auth_time:now})+".signature";
  const target=[];
  const env={MEDSTEP_FIREBASE_PROJECT_ID:project,MEDSTEP_FIREBASE_WEB_KEY:"mock",MEDSTEP_LIBRARY:{getByName(name){target.push(name);return {fetch:async req=>{
    assert.equal(req.headers.has("Authorization"),false);
    return Response.json({success:true});
  }};}}};
  const remote=async()=>Response.json({users:[{localId:"student-a",emailVerified:true}]});
  assert.equal((await routeStudentPreparation(new Request(url()),env,remote)).status,401);
  const res=await routeStudentPreparation(new Request(url(),{headers:{Authorization:"Bearer "+token}}),env,remote);
  assert.equal(res.status,200);assert.deepEqual(target,["student-pdfs:student-a"]);
  const denied=await routeStudentPreparation(new Request(url(),{headers:{Authorization:"Bearer "+token}}),env,async()=>Response.json({users:[{localId:"student-b",emailVerified:true}]}));
  assert.equal(denied.status,401);assert.equal(target.length,1);
});
test("client passes original signatures to the queue and restores its local source evidence",async()=>{
  const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
  const code=app.slice(app.indexOf("async function medStepAICloudOrganization(job"),app.indexOf("function medStepAIStartOrganization("));
  const saves=[],requests=[];
  const full=[{id:1,originalPage:1,signature:"sig",text:"النص الأصلي",uncertain:false}];
  const ctx={
    medStepAIReadingCurrent:()=>true,
    medStepAIStoreReading:()=>{},
    medStepAIOrganizationNamespace:(s,id)=>s+":"+id,
    medStepAIEvidencePassages:text=>[{id:1,source:text}],
    window:{MedStepAIEngine:{getLectureStatus:async()=>({indexedAt:revision}),saveOrganizedStudyUnits:async(...args)=>saves.push(args)}},
    medStepAICloudOrganizationRequest:async (path,method,body)=>{
      requests.push({path,method,body});
      return {response:{ok:true},data:{success:true,state:"done",revision,results:[{...full[0],draft:"مسودة",model:"model",heading:"عنوان",terms:[],category:"أساسي"}]}};
    }
  };
  new Script(code).runInNewContext(ctx);
  const job={scope:"student",id:"lecture",controller:new AbortController()};
  assert.equal(await ctx.medStepAICloudOrganization(job,revision,full,full,new Map(),()=>{},false),true);
  assert.equal(requests[0].body.units[0].signature,"sig");
  assert.equal(saves[0][0],"student:lecture");assert.equal(saves[0][1],revision);
  assert.equal(saves[0][2][0].evidence[0].source,"النص الأصلي");
});

import {readDocument,documentStatus,queueDocument,forgetDocument} from "../../auth-preview/document-reading.mjs";
test("uploaded PDF produces account drafts after the client closes, with bounded parallel generation",async t=>{
  const {storage,db}=setup(t);
  const upload=new Request("https://staging.example/api/student/files/fresh",{method:"PUT",body:"%PDF-1.7\n%%EOF"});
  const response=await studentFileOperation(upload,storage,body);
  assert.equal(response.status,201);
  const digest=db.prepare("SELECT digest FROM student_pdfs WHERE id='fresh'").get().digest;
  const env={AI:{toMarkdown:async({blob})=>{assert.equal(blob.type,"application/pdf");return {data:"محتوى دراسي للمراجعة من المحاضرة. ".repeat(130)};}}};
  const tick=async()=>{db.exec("UPDATE student_document_jobs SET next_at=0");await readDocument(storage,env,generated);};
  await tick();
  assert.equal(documentStatus(storage.sql,"fresh",digest,false).total,2);
  await tick();
  const result=documentStatus(storage.sql,"fresh",digest,true);
  assert.equal(result.state,"done");assert.equal(result.drafts.length,2);
  queueDocument(storage.sql,"fresh",digest,true);
  assert.equal(documentStatus(storage.sql,"fresh",digest,false).state,"done");
  assert.equal(documentStatus(storage.sql,"fresh","other",true).state,"absent");
  forgetDocument(storage.sql,"fresh");
  assert.equal(documentStatus(storage.sql,"fresh",digest,true).state,"absent");
});

test("14 parts continue offline after first rejection; retry only missing slots",async t=>{
  const {storage,db}=setup(t);
  queueDocument(storage.sql,"lecture","digest");
  db.prepare("UPDATE student_document_jobs SET parts=?").run(JSON.stringify(Array(14).fill("نص")));
  const calls=[];
  const tick=async()=>{
    db.exec("UPDATE student_document_jobs SET next_at=0");
    await readDocument(storage,{},async p=>{
      const id=p.units[0].id;calls.push(id);
      if(id===1)throw Error("offline");
      return generated(p);
    });
  };
  for(let i=0;i<9;i++)await tick();
  const result=documentStatus(storage.sql,"lecture","digest",true);
  assert.equal(result.completed,13);assert.equal(result.state,"error");
  assert.equal(result.drafts[0],null);assert.equal(calls.filter(n=>n===2).length,1);
  queueDocument(storage.sql,"lecture","digest",true);
  await readDocument(storage,{},generated);
  assert.equal(documentStatus(storage.sql,"lecture","digest").completed,14);
});

sqlite("temporary throttling respects retry hint and resumes remaining units before midnight",async t=>{
  const h=setup(t);await h.post();await h.tick(p=>generated(p));await h.tick(p=>generated(p));
  await h.tick(()=>Response.json({code:"rate_limit",retryMs:90000},{status:429}));
  const saved=await (await h.get()).json();
  assert.equal(saved.completed,2);assert.equal(saved.retryAt-h.now(),90000);
  await h.tick(p=>generated(p));assert.equal((await (await h.get()).json()).completed,3);
});
sqlite("legacy ambiguous quota wait gets only one earlier retry",async t=>{
  const h=setup(t);await h.post();
  h.db.prepare("UPDATE student_preparation_jobs SET message=?,next_at=?").run("بانتظار تجدد الحصة المتاحة على الخادم.",h.now()+3600000);
  assert.equal((await (await h.get()).json()).retryAt,h.now()+60000);
  await h.tick(()=>Response.json({code:"daily_quota"},{status:429}));
  assert.ok((await (await h.get()).json()).retryAt>h.now()+3600000);
});
