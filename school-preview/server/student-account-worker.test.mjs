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
