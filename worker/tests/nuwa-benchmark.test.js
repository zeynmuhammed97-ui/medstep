import test from "node:test";
import assert from "node:assert/strict";
import {runNuwaBenchmark,cachedNuwaBenchmark,BENCHMARK_PROMPT} from "../../auth-preview/nuwa-benchmark.mjs";
import {routeStudentTool} from "../../auth-preview/student-tools-worker.mjs";
const content=JSON.stringify({answer:"تصنيع البروتينات",summary:["السيتوسول والبروفيت","4 إنتاج و2 استهلاك و2 صافي ATP و2 NADH","PFK-1"],quiz:{question:"كم الصافي؟",options:["1","2","3","4"],correctAnswer:1,explanation:"4-2"},cards:[{front:"أين؟",back:"السيتوسول"},{front:"كم؟",back:"2"}]});
const completion=()=>Response.json({choices:[{finish_reason:"stop",message:{content}}],usage:{total_tokens:123}});
test("benchmarks distinct providers once with the same fixed synthetic prompt and no paid OpenRouter route",async t=>{
  let calls=[];
  const remote=async(url,opt)=>{const payload=JSON.parse(opt.body);calls.push([String(url),payload]);return completion();};
  t.mock.method(globalThis,"fetch",remote);
  const results=await runNuwaBenchmark({AI:{run:async(model,input)=>{calls.push([model,input]);return {response:content};}},ZAI_API_KEY:"mock-zai",ZAI_GENERAL_ENABLED:"true",GROQ_API_KEY:"mock-groq",OPENROUTER_API_KEY:"mock-router",OPENROUTER_ENABLED:"true"},remote);
  assert.equal(calls.length,4);assert.equal(results.length,4);assert.ok(results.every(r=>r.status==="received"&&r.structure==="valid"));
  for(const [,payload] of calls)assert.equal(payload.messages[1].content,BENCHMARK_PROMPT);
  const or=calls.find(([url])=>url.includes("openrouter"))[1];assert.deepEqual(or.provider.max_price,{prompt:0,completion:0,request:0});assert.equal(or.provider.zdr,true);
  assert.doesNotMatch(JSON.stringify(results),/mock-zai|mock-groq|mock-router/);
});
test("unconfigured providers are skipped without making external calls",async t=>{
  let calls=0;t.mock.method(globalThis,"fetch",async()=>{calls++;throw Error();});
  const results=await runNuwaBenchmark({});assert.equal(calls,0);assert.deepEqual(results.map(r=>r.status),["not-configured","not-configured","not-configured","flag-off"]);
});
test("benchmark endpoint requires verified staging account and rejects arbitrary content",async()=>{
  const now=Math.floor(Date.now()/1000),project="mock-project",uid="mock-student";
  const token="a."+Buffer.from(JSON.stringify({aud:project,iss:"https://securetoken.google.com/"+project,sub:uid,exp:now+60,auth_time:now-1})).toString("base64url")+".b";
  let providerCalls=0;
  const env={MEDSTEP_FIREBASE_PROJECT_ID:project,MEDSTEP_FIREBASE_WEB_KEY:"mock",MEDSTEP_LIBRARY:{getByName:name=>({fetch:async request=>{assert.equal(name,"nuwa-benchmark");assert.equal(request.url,"https://medstep-internal/nuwa-benchmark");assert.equal(request.headers.has("Authorization"),false);providerCalls++;return Response.json({success:true,results:[{status:"received"}]});}})}};
  const remote=async()=>Response.json({users:[{localId:uid,emailVerified:true}]});
  const invoke=(host,config,payload)=>routeStudentTool(new Request("https://"+host+"/api/student/nuwa-benchmark",{method:"POST",headers:{Authorization:"Bearer "+token}}),config,async()=>new TextEncoder().encode(JSON.stringify(payload)),remote);
  const stage="medstep-staging.zeynmuhammed97.workers.dev";
  for(const [host,config,payload,status] of [["medstep.zeynmuhammed97.workers.dev",env,{},403],[stage,env,{prompt:"private"},400]])assert.equal((await invoke(host,config,payload)).status,status);
  assert.equal(providerCalls,0);
  const valid=await invoke(stage,env,{});assert.equal(valid.status,200);assert.equal((await valid.json()).results[0].status,"received");assert.equal(providerCalls,1);
});

test("shared durable reservation prevents repeat provider requests and serves cached synthetic result",async()=>{
  let runs=0;const values=new Map();const storage={get:async k=>values.get(k),put:async(k,v)=>values.set(k,v),transaction:async fn=>fn(storage)};
  const run=async()=>{runs++;return [{provider:"groq",status:"received"}];};
  const first=await cachedNuwaBenchmark(storage,{},run,1000000);assert.equal((await first.json()).cached,false);
  const second=await cachedNuwaBenchmark(storage,{},run,1000001);assert.equal((await second.json()).cached,true);assert.equal(runs,1);
  await cachedNuwaBenchmark(storage,{},run,1600001);assert.equal(runs,2);
  values.delete("nuwa-benchmark-result");const pending=await cachedNuwaBenchmark(storage,{},run,1600002);assert.equal(pending.status,429);assert.equal(runs,2);
});
