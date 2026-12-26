import test from "node:test";
import assert from "node:assert/strict";
import {checkEnabled,runNuwaCheck,CHECK_HOST,CHECK_QUESTION} from "../../auth-preview/nuwa-check.mjs";
test("smoke check is opt-in and staging only",()=>{
  assert.equal(checkEnabled({hostname:CHECK_HOST,search:"?nuwa-check=1"}),true);
  assert.equal(checkEnabled({hostname:CHECK_HOST,search:""}),false);
  assert.equal(checkEnabled({hostname:"medstep.zeynmuhammed97.workers.dev",search:"?nuwa-check=1"}),false);
});
test("smoke check uses a fixed question without lecture text or chat history",async()=>{
  let input;
  const report=await runNuwaCheck({token:async()=>"mock"},async(path,options)=>{
    assert.equal(path,"/api/student/assistant");assert.equal(options.headers.Authorization,"Bearer mock");assert.equal(options.method,"POST");
    input=JSON.parse(options.body);
    return Response.json({answer:"جواب اختباري"},{headers:{"X-MedStep-AI-Model":"zai/glm-4.5-flash","X-MedStep-ZAI-Status":"general/accepted"}});
  });
  assert.equal(input.question,CHECK_QUESTION);assert.equal(input.context,"");assert.deepEqual(input.history,[]);assert.equal(input.evidenceCoverage,null);
  assert.equal(report.http,200);assert.equal(report.model,"zai/glm-4.5-flash");assert.equal(report.route,"general/accepted");assert.equal(report.answer,"جواب اختباري");
  assert.equal(JSON.stringify(report).includes("mock"),false);
});
test("smoke check never sends an unauthenticated request",async()=>{
  let calls=0;await assert.rejects(runNuwaCheck({token:async()=>""},async()=>{calls++;}),/Account not ready/);assert.equal(calls,0);
});
