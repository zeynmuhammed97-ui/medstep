import test from "node:test";
import assert from "node:assert/strict";
import {directFlash,enabled,nuwaTask} from "../../auth-preview/nuwa-router.mjs";
import {runLectureVision,VISION_MODEL} from "../../auth-preview/lecture-vision.mjs";
import {runStudyGenerator} from "../../auth-preview/study-model-pool.mjs";
const env={ZAI_API_KEY:"mock",ZAI_GENERAL_ENABLED:"true"};
const completion=content=>Response.json({choices:[{finish_reason:"stop",message:{content}}]});
test("private context, quiz and vision never use general flag",async t=>{
  let calls=0;t.mock.method(globalThis,"fetch",async()=>{calls++;throw Error();});
  assert.equal(enabled({ZAI_API_KEY:"mock"},"general"),false);
  for(const task of [nuwaTask({grounded:true}),nuwaTask({quiz:true}),"vision","unknown"])
    assert.equal(await directFlash(env,task,{}),null);
  assert.equal(calls,0);
});
test("general chat uses only approved free model",async t=>{
  let sent;
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    sent=JSON.parse(options.body);return completion("شرح مبسط عن علم الخلايا ووظائفها الأساسية.");
  });
  const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify({question:"ما هو علم الخلايا؟"})),{...env,AI:{run:async()=>{throw Error();}}});
  assert.equal(sent.model,"glm-4.5-flash");assert.equal(response.headers.get("X-MedStep-AI-Model"),"zai/glm-4.5-flash");
});
test("vision rejects wrong page and falls back to the existing reader",async t=>{
  let seen;
  t.mock.method(globalThis,"fetch",async(url,opt)=>{
    seen=JSON.parse(opt.body).model;return completion(JSON.stringify({page:3,status:"complete",text:"غير مرتبط",warnings:[]}));
  });
  const response=await runLectureVision(JSON.stringify({page:2,image:"data:image/jpeg;base64,/9j/AAAA"}),{...env,ZAI_VISION_ENABLED:"true",AI:{run:async()=>({response:JSON.stringify({page:2,status:"complete",text:"معلومات علمية عن الخلايا.",warnings:[]})})}});
  assert.equal(seen,"glm-4.6v-flash");assert.equal(response.headers.get("X-MedStep-AI-Model"),VISION_MODEL);
});
test("study rate limit temporarily stops retries for the same model",async t=>{
  let calls=0;t.mock.method(globalThis,"fetch",async()=>{calls++;return new Response("",{status:429,headers:{"retry-after":"15"}});});
  for(const task of ["study","quiz"])assert.equal(await directFlash({...env,ZAI_STUDY_ENABLED:"true"},task,{messages:[]}),null);
  assert.equal(calls,1);
});
