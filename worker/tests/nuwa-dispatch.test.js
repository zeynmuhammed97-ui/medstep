import test from "node:test";
import assert from "node:assert/strict";
import {blockDaily,dailyBlocked,planInference,dispatch} from "../../auth-preview/nuwa-dispatch.mjs";

test("v2: no public fallback for lecture data, audit starts independently",()=>{
  const env={AI:{run(){}},GROQ_API_KEY:"test",OPENROUTER_ENABLED:"true",OPENROUTER_API_KEY:"test"};
  const route={models:["A"],grounded:true,openRouterQuestion:"private"};
  assert.deepEqual(planInference(route,env,["B"],false).map(p=>p.kind),["groq","workers"]);
  assert.deepEqual(planInference({...route,audit:true},env,["B"],true).map(p=>p.kind),["workers","flash","groq"]);
});
test("v2: daily allocation cooldown is binding-specific and expires at UTC midnight",()=>{
  const ai={run(){}},now=Date.parse("2026-12-27T23:59:59Z");
  blockDaily(ai,now);
  assert.equal(dailyBlocked(ai,now+200),true);
  assert.equal(dailyBlocked({run(){}},now),false);
  assert.equal(dailyBlocked(ai,now+1000),false);
});
test("v2: reserve fallback time and stop as soon as one result passes",async()=>{
  const calls=[];
  const accepted=await dispatch([{kind:"groq"},{kind:"workers"},{kind:"flash"}],{
    compact:true,remaining:()=>9000,eligible:()=>true,
    invoke:async(s,t)=>{calls.push([s.kind,t]);return {ok:s.kind==="workers"};},
    result:r=>r.ok,failure:assert.fail
  });
  assert.equal(accepted,true);
  assert.deepEqual(calls,[["groq",2500],["workers",9000]]);
});
