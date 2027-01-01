import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { routeSchoolStudent, schoolStudentOperation } from "./student-account-worker.mjs";
import { previewScope } from "../student-core.mjs";
const base="https://medstep-staging.zeynmuhammed97.workers.dev";
const readBody=async(request,type,limit)=>{
  if(request.headers.get("Content-Type")!==type)throw Object.assign(new Error("type"),{status:415});
  const b=new Uint8Array(await request.arrayBuffer());if(b.length>limit)throw Object.assign(new Error("size"),{status:413});return b;
};
function storage(){
  const db=new DatabaseSync(":memory:");
  return { sql:{exec:(statement,...params)=>{
    if(statement.startsWith("CREATE")){db.exec(statement);return {toArray:()=>[]};}
    const stmt=db.prepare(statement);
    const rows=stmt.all(...params);return {toArray:()=>rows};
  }},transactionSync:f=>{db.exec("BEGIN");try {const v=f();db.exec("COMMIT");return v;}catch(e){db.exec("ROLLBACK");throw e;}},
    close:()=>db.close() };
}
function setup(){
  const map=new Map();const calls=[];
  const env={MEDSTEP_SCHOOL_STUDENT_ENABLED:"true",MEDSTEP_SCHOOL_TEST_UID:"alice",MEDSTEP_LIBRARY:{getByName(name){
    calls.push(name);if(!map.has(name))map.set(name,storage());
    return {fetch:r=>{assert.equal(r.headers.has("Authorization"),false);assert.equal(r.headers.has("Cookie"),false);return schoolStudentOperation(r,map.get(name),readBody);}};
  }}};
  const verify=async req=>{
    let token=req.headers.get("Authorization");
    if(!token?.startsWith("Bearer ")){throw Object.assign(new Error("auth"),{status:401});}
    if(token==="Bearer unverified")throw Object.assign(new Error("verification"),{status:403});
    return token.slice(7);
  };
  const call=(action,payload,token="alice",host=base,method=payload===undefined?"GET":"POST")=>
    routeSchoolStudent(new Request(host+"/api/student/school/"+action,{method,
      headers:{...(token===null?{}:{Authorization:"Bearer "+token}),Cookie:"secret",...(payload===undefined?{}:{"Content-Type":"application/json"})},
      ...payload===undefined?{}:{body:JSON.stringify(payload)}}),env,verify,readBody);
  return {env,call,map,calls,close:()=>map.forEach(s=>s.close())};
}
const enrollment={curriculumId:previewScope.curriculumId};
const answer=(questionId,choice)=>({...enrollment,questionId,choice});
test("school API is disabled by default and never opens on production",async()=>{
  const s=setup();try{
    s.env.MEDSTEP_SCHOOL_STUDENT_ENABLED="false";
    assert.equal((await s.call("state")).status,404);
    s.env.MEDSTEP_SCHOOL_STUDENT_ENABLED="true";
    assert.equal((await s.call("state",undefined,"alice","https://medstep.zeynmuhammed97.workers.dev")).status,404);
    assert.deepEqual(s.calls,[]);
  }finally{s.close();}
});
test("unverified and non-pilot accounts cannot reach any storage",async()=>{
  const s=setup();try{
    assert.equal((await s.call("state",undefined,null)).status,401);
    assert.equal((await s.call("state",undefined,"unverified")).status,403);
    assert.equal((await s.call("state",undefined,"bob")).status,403);
    assert.deepEqual(s.calls,[]);
  }finally{s.close();}
});
test("enrollment and answers persist using the verified student's isolated object",async()=>{
  const s=setup();try{
    assert.equal((await(await s.call("state")).json()).enrolled,false);
    assert.equal((await s.call("answer",answer("eq-d1",1))).status,409);
    let r=await s.call("enroll",enrollment);assert.equal(r.status,201);
    assert.equal(r.headers.get("Cache-Control"),"private, no-store");
    assert.deepEqual((await r.json()).attempts,{});
    assert.equal((await s.call("answer",answer("eq-d1",1))).status,201);
    const state=await(await s.call("state")).json();
    assert.deepEqual(state.attempts,{"eq-d1":1});
    assert.equal(state.evidence[0].diagnostic.correct,1);
    assert.equal(state.evidence[0].diagnostic.state,"partial");
    assert.equal(state.evidence[0].practice.state,"unassessed");
    assert.equal(Object.hasOwn(state,"uid"),false);
    assert.equal((await s.call("enroll",enrollment)).status,200);
    s.env.MEDSTEP_SCHOOL_TEST_UID="bob";
    assert.equal((await(await s.call("state",undefined,"bob")).json()).enrolled,false);
    assert.equal((await s.call("state",undefined,"alice")).status,403);
    assert.deepEqual([...s.map.keys()],["school-student:alice","school-student:bob"]);
  }finally{s.close();}
});
test("reject spoofed user, forged score, unknown question, wrong curriculum and duplicate edits",async()=>{
  const s=setup();try{
    assert.equal((await s.call("enroll",{...enrollment,uid:"bob"})).status,400);
    assert.equal((await s.call("enroll",{curriculumId:"different"})).status,400);
    await s.call("enroll",enrollment);
    for(const payload of [answer("unknown",0),answer("eq-d1",4),answer("eq-d1",1.5),{...answer("eq-d1",1),score:100},{...answer("eq-d1",1),uid:"bob"}]){
      assert.equal((await s.call("answer",payload)).status,400);
    }
    assert.equal((await s.call("answer",answer("eq-d1",0))).status,201);
    assert.equal((await s.call("answer",answer("eq-d1",0))).status,200);
    assert.equal((await s.call("answer",answer("eq-d1",1))).status,409);
    assert.deepEqual((await(await s.call("state")).json()).attempts,{"eq-d1":0});
  }finally{s.close();}
});
test("server derives recommended prerequisite from persisted choices",async()=>{
  const s=setup();try{
    await s.call("enroll",enrollment);
    for(const [q,a] of [["eq-d1",0],["eq-d2",2],["fn-d1",0],["fn-d2",1]])await s.call("answer",answer(q,a));
    assert.equal((await(await s.call("state")).json()).nextConceptId,"linear-equations");
    await s.call("answer",answer("eq-p1",0));await s.call("answer",answer("eq-p2",2));
    assert.equal((await(await s.call("state")).json()).nextConceptId,"function-values");
  }finally{s.close();}
});
test("unknown paths, methods, oversize body and internal host checks",async()=>{
  const s=setup();try{
    assert.equal((await s.call("other")).status,404);
    assert.equal((await s.call("enroll")).status,405);
    assert.equal((await s.call("enroll",{x:"a".repeat(3000)})).status,413);
    const st=storage();try{assert.equal((await schoolStudentOperation(new Request(base+"/school-student/state"),st,readBody)).status,404);}finally{st.close();}
  }finally{s.close();}
});

test("workspace selector only grants the designated verified Staging tester and does not read study data",async()=>{
  const s=setup();try{
    assert.equal((await s.call("workspace-access")).status,404);
    s.env.MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED="true";
    assert.equal((await s.call("workspace-access",undefined,"bob")).status,403);
    assert.equal((await s.call("workspace-access",undefined,"unverified")).status,403);
    assert.equal((await s.call("workspace-access",undefined,null)).status,401);
    const response=await s.call("workspace-access");assert.equal(response.status,200);assert.deepEqual(await response.json(),{allowed:true});
    assert.equal((await s.call("workspace-access",undefined,"alice","https://medstep.zeynmuhammed97.workers.dev")).status,404);
    assert.deepEqual(s.calls,[]);
  }finally{s.close();}
});

test("compressed package is accessible only by designated Staging tester and calls fixed asset without user credentials",async()=>{
  const s=setup();let calls=0;try{
    s.env.ASSETS={fetch:r=>{calls++;assert.equal(new URL(r.url).pathname,"/school-original-preview/frame-package.bin");assert.equal(r.headers.has("Authorization"),false);assert.equal(r.headers.has("Cookie"),false);return new Response("packed");}};
    assert.equal((await s.call("frame-package")).status,404);
    s.env.MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED="true";
    assert.equal((await s.call("frame-package",undefined,"bob")).status,403);
    assert.equal((await s.call("frame-package",undefined,null)).status,401);
    assert.equal((await s.call("frame-package",undefined,"alice","https://medstep.zeynmuhammed97.workers.dev")).status,404);
    const r=await s.call("frame-package");assert.equal(r.status,200);assert.equal(r.headers.get("Content-Type"),"application/octet-stream");assert.equal(await r.text(),"packed");assert.equal(calls,1);assert.deepEqual(s.calls,[]);
  }finally{s.close();}
});

import {syncedPositions} from "../book-position-sync.mjs";
import {createStudentAccountClient} from "../student-account-client.mjs";
import {createCurriculumPageIndex} from "../curriculum-page-index.mjs";
import {curriculumPilotBundles} from "../curriculum-pilot-data.mjs";
import {createCurriculumTutor} from "../curriculum-tutor.mjs";
import {createSchoolIntent} from "../school-intent.mjs";
const marker={id:"a".repeat(64),revision:"b".repeat(64),version:0,state:[5,148,0,0,0,0]};
test("book positions require enrollment, a verified account and bounded numeric data",async()=>{
 const s=setup();try{
  const write=(x,user)=>s.call("book-position",x,user);
  assert.equal((await write(marker)).status,409);
  await s.call("enroll",enrollment);
  assert.equal((await write(marker,"bob")).status,403);
  for(const extra of [{uid:"alice"},{text:"message"},{state:[5,0,3,0,0,0]},{state:[5,0,0,1,1,35]},{state:["5",1,0,0,0,0]},{id:"message"},{revision:""},{version:-1}])
    assert.equal((await write({...marker,...extra})).status,400);
  assert.equal((await write(marker)).status,200);
  assert.equal((await write(marker)).status,409);
  const state=await (await s.call("state")).json();
  assert.deepEqual(state.bookPositions,[{...marker,version:1}]);
  assert.deepEqual(state.attempts,{});
  assert.equal((await write({...marker,version:1,state:null})).status,200);
  assert.equal((await write({...marker,version:1})).status,409);
  assert.equal((await (await s.call("state")).json()).bookPositions[0].state,null);
 }finally{s.close();}
});
test("two simulated clients resume the same book via account API and SQLite, reject stale writes",async()=>{
 const s=setup();try{
  const index=createCurriculumPageIndex(curriculumPilotBundles);
  const make=()=>createSchoolIntent(()=>createCurriculumTutor(index)).bookSession();
  await s.call("enroll",enrollment);
  async function device(){
   const auth={currentUser:{emailVerified:true,getIdToken:async()=>"alice"}};
   const client=createStudentAccountClient(auth,async(path,opts)=>routeSchoolStudent(
    new Request(base+path,opts),s.env,async r=>r.headers.get("Authorization").slice(7),readBody));
   const data=await client.state(),book=make(),cache=new Map();
   let last;
   const pos=syncedPositions({rows:data.bookPositions,revision:marker.revision,current:()=>true,
     client:{saveBookPosition:p=>last=client.saveBookPosition(p)},
     local:(k,v)=>v===undefined?cache.get(k):cache.set(k,v)});
   book.resume(pos(marker.id));
   return {book,write(value){pos(marker.id,value);return last;}};
  }
  const a=await device();
  a.book.turn("أنا بالصف الخامس");a.book.turn("صفحة 148");
  await a.write(a.book.checkpoint());
  const b=await device();
  assert.match(b.book.turn("كمل"),/ص 149/);
  await b.write(b.book.checkpoint());
  await assert.rejects(a.write([5,150,0,0,0,0]),{status:409});
  const c=await device();
  assert.match(c.book.turn("حل الخامس"),/21750/);
  await c.write(null);
  assert.equal((await device()).book.grade,"");
 }finally{s.close();}
});
test("offline fallback and a superseded session never queue another student write",async()=>{
 let active=true,calls=0;
 const map=new Map();
 const pos=syncedPositions({local:(k,v)=>v===undefined?map.get(k):map.set(k,v),
  rows:[{...marker,version:3}],revision:marker.revision,current:()=>active,
  client:{saveBookPosition:async()=>{calls++;throw new Error("offline");}}});
 const newer=[5,149,0,0,0,0];
 pos(marker.id,newer);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(pos(marker.id),newer);
 active=false;
 pos(marker.id,null);
 assert.equal(pos(marker.id),null);
 assert.equal(calls,1);
});
test("Private transcript, grade and skills persist only for the verified student",async()=>{
 const s=setup();try{
  await s.call("enroll",enrollment);
  const meta={skills:Array(35).fill(0),turns:[[0,"سؤال".repeat(800)],[1,"جواب"]],topics:[],practice:null};
  const payload={...marker,state:[...marker.state,meta]};
  assert.equal((await s.call("book-position",payload,"bob")).status,403);
  assert.equal((await s.call("book-position",payload)).status,200);
  assert.deepEqual((await (await s.call("state")).json()).bookPositions[0].state,payload.state);
  for(const turns of [[[2,"fake"]],Array(31).fill([1,"x"])]){
    assert.equal((await s.call("book-position",{...payload,version:1,state:[...marker.state,{...meta,turns}]})).status,400);
  }
 }finally{s.close();}
});
