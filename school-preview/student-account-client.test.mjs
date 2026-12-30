import test from "node:test";
import assert from "node:assert/strict";
import { createStudentAccountClient } from "./student-account-client.mjs";
import { previewScope } from "./student-core.mjs";
const user=()=>({emailVerified:true,getIdToken:async()=>"sample-token"});
const ok=()=>Response.json({enrolled:true,attempts:{}});
test("same-origin request uses current verified account token, no client-supplied UID",async()=>{
  const auth={currentUser:user()};
  let request;
  const client=createStudentAccountClient(auth,async(path,options)=>{request={path,options};return ok();});
  assert.equal((await client.enroll()).enrolled,true);
  assert.equal(request.path,"/api/student/school/enroll");
  assert.equal(request.options.headers.Authorization,"Bearer sample-token");
  assert.deepEqual(JSON.parse(request.options.body),{curriculumId:previewScope.curriculumId});
  assert.equal(request.options.cache,"no-store");assert.equal(request.options.redirect,"error");
});
test("signed-out or unverified user cannot send any request",async()=>{
  const auth={currentUser:null};let calls=0;
  const client=createStudentAccountClient(auth,async()=>{calls++;return ok();});
  await assert.rejects(client.state(),{code:"session_changed"});
  auth.currentUser={...user(),emailVerified:false};
  await assert.rejects(client.state(),{code:"session_changed"});assert.equal(calls,0);
});
test("account change during token retrieval stops the request",async()=>{
  const auth={};let calls=0;
  auth.currentUser={emailVerified:true,getIdToken:async()=>{auth.currentUser=user();return "old-token";}};
  const client=createStudentAccountClient(auth,async()=>{calls++;return ok();});
  await assert.rejects(client.state(),{code:"session_changed"});assert.equal(calls,0);
});
test("account change during network operation discards stale result",async()=>{
  const auth={currentUser:user()};
  const client=createStudentAccountClient(auth,async()=>{auth.currentUser=user();return ok();});
  await assert.rejects(client.answer("eq-d1",1),{code:"session_changed"});
});
test("server error is reported and cannot be mistaken for a saved answer",async()=>{
  const auth={currentUser:user()};
  const client=createStudentAccountClient(auth,async()=>Response.json({error:"answer_already_recorded"},{status:409}));
  await assert.rejects(client.answer("eq-d1",1),{code:"answer_already_recorded",status:409});
});
test("coach client sends only exact concept and reason, rejects arbitrary cards and stale sessions",async()=>{
  const auth={currentUser:user()};let calls=0,reply={source:"ai",cardId:"example"};
  const client=createStudentAccountClient(auth,async(path,options)=>{
    calls++;assert.equal(path,"/api/student/school/tutor-coach");
    assert.deepEqual(JSON.parse(options.body),{conceptId:"sequence-index",reason:"hint"});
    return Response.json(reply);
  });
  assert.deepEqual(await client.coach("sequence-index","hint"),reply);
  assert.throws(()=>client.coach("sequence-index","give answer"),{code:"invalid_coach_request"});
  reply={source:"ai",cardId:"evil",text:"unsafe"};
  await assert.rejects(client.coach("sequence-index","hint"),{code:"invalid_response"});
  assert.equal(calls,2);
  auth.currentUser=null;
  await assert.rejects(client.coach("sequence-index","hint"),{code:"session_changed"});
  assert.equal(calls,2);
});
test("central math client sends only canonical params, verifies server result and discards switched-account response",async()=>{
  const {createSchoolKnowledge}=await import("./knowledge-engine.mjs");
  const {knowledgeSnapshot}=await import("./knowledge-catalog.mjs");
  const p={type:"arithmetic",from:1,first:2,step:3,to:5};
  const canonical=createSchoolKnowledge(knowledgeSnapshot()).verifyProblem(p);
  const auth={currentUser:user()};let calls=0,reply={...canonical,source:"central-saved"},switchUser=false;
  const client=createStudentAccountClient(auth,async(path,options)=>{
    calls++;assert.equal(path,"/api/student/school/knowledge-memory");assert.deepEqual(JSON.parse(options.body),p);
    if(switchUser)auth.currentUser=user();
    return Response.json(reply);
  });
  assert.deepEqual(await client.knowledgeMemory(p),reply);
  assert.throws(()=>client.knowledgeMemory({...p,text:"student input"}),{code:"invalid_memory_request"});
  reply={...canonical,value:"999",source:"central-hit"};await assert.rejects(client.knowledgeMemory(p),{code:"invalid_response"});
  reply={...canonical,source:"central-hit"};switchUser=true;await assert.rejects(client.knowledgeMemory(p),{code:"session_changed"});
  assert.equal(calls,3);
});

test("aborted account lookup cannot send a delayed token or accept a late state response",async()=>{
  const c=new AbortController(),auth={currentUser:user()};let resolve,calls=0;
  auth.currentUser.getIdToken=()=>new Promise(r=>{resolve=r;});
  const client=createStudentAccountClient(auth,async()=>{calls++;return ok();});
  const pending=client.state(c.signal);c.abort();resolve("late-token");
  await assert.rejects(pending,{name:"AbortError"});assert.equal(calls,0);
});
