import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {routeTutorCoach,tutorCoachOperation,selectCoachCard,buildCoachInput,coachDailyLimit,coachMinInterval} from "./tutor-coach-worker.mjs";
import {tutorCards,validCoachRequest} from "../tutor-cards.mjs";
const BASE="https://medstep-staging.zeynmuhammed97.workers.dev/api/student/school/tutor-coach";
const INTERNAL="https://medstep-internal/school-tutor-coach";
const payload={conceptId:"sequence-arithmetic",reason:"after-error"};
const request=(url=BASE,data=payload,method="POST")=>new Request(url,{method,headers:{Authorization:"Bearer secret",Cookie:"private","Content-Type":"application/json"},...(method==="POST"?{body:JSON.stringify(data)}:{})});
const readBody=async(r,type,limit)=>{
  if(r.headers.get("Content-Type")!==type)throw Object.assign(Error("type"),{status:415});
  const bytes=new Uint8Array(await r.arrayBuffer());
  if(bytes.length>limit)throw Object.assign(Error("size"),{status:413});return bytes;
};
const envBase={MEDSTEP_SCHOOL_STUDENT_ENABLED:"true",MEDSTEP_SCHOOL_TUTOR_AI_ENABLED:"true",MEDSTEP_SCHOOL_TEST_UID:"alice"};
const storage=()=>{
  const db=new DatabaseSync(":memory:");
  return {sql:{exec:(statement,...params)=>{const rows=db.prepare(statement).all(...params);return {toArray:()=>rows};}},
    transactionSync:f=>{db.exec("BEGIN");try{const r=f();db.exec("COMMIT");return r;}catch(e){db.exec("ROLLBACK");throw e;}},close:()=>db.close()};
};
test("AI is separately disabled by default, fails closed on production and rejects other accounts",async()=>{
  let verifications=0,objects=0;
  const env={...envBase,MEDSTEP_LIBRARY:{getByName(){objects++;throw Error("unexpected");}}};
  const verify=async()=>{verifications++;return "alice";};
  assert.equal((await routeTutorCoach(request(),{...env,MEDSTEP_SCHOOL_TUTOR_AI_ENABLED:"false"},verify,readBody)).status,404);
  assert.equal((await routeTutorCoach(request(BASE.replace("medstep-staging","medstep")),env,verify,readBody)).status,404);
  assert.equal((await routeTutorCoach(request(BASE,payload,"GET"),env,verify,readBody)).status,405);
  assert.equal(verifications,0);
  assert.equal((await routeTutorCoach(request(),env,async()=>"bob",readBody)).status,403);
  assert.equal((await routeTutorCoach(request(),env,async()=>{throw Object.assign(Error("auth"),{status:401});},readBody)).status,401);
  assert.equal(objects,0);
});
test("only exact bounded enum payload reaches shared object; no student data or provider output forwarded",async()=>{
  let calls=0;
  const env={...envBase,MEDSTEP_LIBRARY:{getByName(name){
    assert.equal(name,"school-tutor-coach");
    return {fetch:async r=>{calls++;assert.equal(r.url,INTERNAL);assert.equal(r.headers.has("Authorization"),false);assert.equal(r.headers.has("Cookie"),false);assert.deepEqual(await r.json(),payload);
      return Response.json({source:"ai",cardId:"example",text:"arbitrary model text",grade:10});}};
  }}};
  for(const bad of [{...payload,answer:"private"},{...payload,reason:"reveal-answer"},{...payload,conceptId:"__proto__"},{...payload,conceptId:"x".repeat(600)},[]]){
    const r=await routeTutorCoach(request(BASE,bad),env,async()=>"alice",readBody);
    assert.ok([400,413].includes(r.status));
  }
  assert.equal(calls,0);
  const r=await routeTutorCoach(request(),env,async()=>"alice",readBody);
  assert.equal(r.status,200);assert.deepEqual(await r.json(),{source:"ai",cardId:"example"});assert.equal(calls,1);
});
test("existing model only, bounded input only, strict output; never pass model-written text",async()=>{
  let modelInput;
  const fake={AI:{run:async(model,input)=>{assert.equal(model,"@cf/google/gemma-4-26b-a4b-it");modelInput=input;return {response:'{"cardId":"example"}'};}},AI_MODEL:"unapproved-model",GROQ_API_KEY:"not-used"};
  assert.deepEqual(await selectCoachCard(fake,payload),{source:"ai",cardId:"example"});
  assert.equal(modelInput.max_completion_tokens,64);
  assert.match(modelInput.messages[1].content,/المتتالية الحسابية/);
  assert.doesNotMatch(JSON.stringify(modelInput),/alice|Bearer|u₃ = 6|u₇ = 18|correctAnswer/);
  for(const response of ['{"cardId":"invalid"}','{"cardId":"rule","text":"answer"}','شرح حر','```json\n{"cardId":"rule"}\n```','{"cardId":["rule"]}']){
    assert.deepEqual(await selectCoachCard({AI:{run:async()=>({response})}},payload),{source:"local",cardId:"trap"});
  }
  assert.deepEqual(await selectCoachCard({AI:{run:async()=>{throw Error("quota");}}},payload),{source:"local",cardId:"trap"});
  assert.deepEqual(await selectCoachCard({AI:{run:()=>new Promise(()=>{})}},payload,5),{source:"local",cardId:"trap"});
  assert.deepEqual(await selectCoachCard({},payload),{source:"local",cardId:"trap"});
  assert.throws(()=>buildCoachInput({...payload,answer:"no"}));
});
test("shared reservation protects quota, caches only valid card ids and rolls to next UTC day",async()=>{
  const s=storage(),env={...envBase,AI:{run(){throw Error("injected selector");}}};
  const start=Date.UTC(2026,11,29,8);let calls=0;
  const run=async(_env,p)=>{calls++;return {source:"ai",cardId:"example"};};
  const call=(data,now,selector=run)=>tutorCoachOperation(request(INTERNAL,data),s,env,readBody,now,selector).then(r=>r.json());
  try{
    assert.deepEqual(await call(payload,start),{source:"ai",cardId:"example"});
    assert.deepEqual(await call(payload,start+1),{source:"ai",cardId:"example"});assert.equal(calls,1);
    const others=Object.keys(tutorCards).flatMap(conceptId=>["hint","review"].map(reason=>({conceptId,reason})));
    assert.equal((await call(others[0],start+1)).source,"local");assert.equal(calls,1);
    for(let i=0;i<coachDailyLimit-1;i++)assert.equal((await call(others[i],start+(i+1)*coachMinInterval)).source,"ai");
    assert.equal(calls,coachDailyLimit);
    assert.equal((await call(others[coachDailyLimit],start+coachDailyLimit*coachMinInterval)).source,"local");assert.equal(calls,coachDailyLimit);
    assert.equal((await call(others[coachDailyLimit],start+86400000)).source,"ai");assert.equal(calls,coachDailyLimit+1);
  }finally{s.close();}
});
test("failed attempts count toward cap and cannot cache model-generated text",async()=>{
  const s=storage(),env={...envBase,AI:{run(){}}};let calls=0;
  const fail=async()=>{calls++;return {source:"ai",cardId:"unrecognized",raw:"malicious"};};
  try{
    for(let i=0;i<coachDailyLimit+1;i++){
      const r=await tutorCoachOperation(request(INTERNAL,payload),s,env,readBody,Date.UTC(2026,11,29,8)+i*coachMinInterval,fail);
      assert.deepEqual(await r.json(),{source:"local",cardId:"trap"});
    }
    assert.equal(calls,coachDailyLimit);
    assert.equal(s.sql.exec("SELECT * FROM school_coach_cache").toArray().length,0);
  }finally{s.close();}
});
test("internal operation rejects wrong host and disabled scope without accessing storage",async()=>{
  const fail={get sql(){throw Error("not allowed");}};
  assert.equal((await tutorCoachOperation(request(BASE),fail,envBase,readBody)).status,404);
  assert.equal((await tutorCoachOperation(request(INTERNAL),fail,{...envBase,MEDSTEP_SCHOOL_TUTOR_AI_ENABLED:"false"},readBody)).status,404);
  assert.equal(validCoachRequest(payload),true);
});
