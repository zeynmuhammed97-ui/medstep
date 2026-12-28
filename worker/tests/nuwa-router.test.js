import test from "node:test";
import assert from "node:assert/strict";
import {directFlash,enabled,nuwaTask} from "../../auth-preview/nuwa-router.mjs";
import {readBackgroundText,runLectureVision,VISION_MODEL} from "../../auth-preview/lecture-vision.mjs";
import {routeStudentTool} from "../../auth-preview/student-tools-worker.mjs";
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
  assert.equal(sent.messages.length,2);assert.equal(sent.messages[1].content,"ما هو علم الخلايا؟");assert.ok(sent.messages[0].content.length<650);
  assert.doesNotMatch(sent.messages[0].content,/تقرير تغطية الأدلة|مقتطفات من محاضرة الطالب/);
  assert.equal(response.headers.get("X-MedStep-ZAI-Status"),"general/accepted");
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

test("general route distinguishes provider errors from successful Cloudflare fallback",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({error:{code:"1214",message:"untrusted raw error"}},{status:400}));
  const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify({question:"ما الفرق بين الخلية النباتية والخلية الحيوانية؟",context:"",history:[],evidenceCoverage:null})),{...env,AI:{run:async()=>({response:"شرح علمي مبسط."})}});
  assert.equal(response.status,200);
  assert.equal(response.headers.get("X-MedStep-ZAI-Status"),"general/http-400-1214");
  assert.match(response.headers.get("X-MedStep-AI-Model"),/^@cf\//);
  assert.doesNotMatch(JSON.stringify([...response.headers]),/untrusted raw error/);
});
test("diagnostic explains why a request was not sent to Z.ai",async t=>{
  let calls=0;t.mock.method(globalThis,"fetch",async()=>{calls++;throw Error();});
  const ai={run:async()=>({response:"شرح علمي مبسط."})};
  const variants=[
    [{question:"ما هو علم الخلايا؟"},{AI:ai},"general/flag-off"],
    [{question:"ما هو علم الخلايا؟"},{AI:ai,ZAI_GENERAL_ENABLED:"true"},"general/missing-key"],
    [{question:"ما هو علم الخلايا؟",history:[{role:"user",content:"سؤال سابق"}]},{...env,AI:ai},"study/flag-off"],
    [{question:"ما هو علم الخلايا؟",context:"محتوى محاضرة"},{...env,AI:ai},"study/flag-off"]
  ];
  for(const [payload,config,status] of variants){
    const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify(payload)),config);
    assert.equal(response.headers.get("X-MedStep-ZAI-Status"),status);
  }
  assert.equal(calls,0);
});
test("diagnostic distinguishes timeout from an incomplete provider response",async t=>{
  const outcomes=[];
  t.mock.method(globalThis,"fetch",async()=>{throw new DOMException("mock timeout","TimeoutError");});
  assert.equal(await directFlash(env,"general",{messages:[]},12000,x=>outcomes.push(x)),null);
  t.mock.method(globalThis,"fetch",async()=>Response.json({choices:[{finish_reason:"length",message:{content:"partial"}}]}));
  assert.equal(await directFlash(env,"general",{messages:[]},12000,x=>outcomes.push(x)),null);
  assert.deepEqual(outcomes,["timeout","incomplete"]);
});

test("diagnostic header is forwarded only on authenticated staging requests",async t=>{
  t.mock.method(globalThis,"fetch",async()=>completion("شرح علمي مبسط."));
  const now=Math.floor(Date.now()/1000),uid="mock-student",project="mock-project";
  const token="a."+Buffer.from(JSON.stringify({aud:project,iss:"https://securetoken.google.com/"+project,sub:uid,exp:now+60,auth_time:now-1})).toString("base64url")+".b";
  const config={...env,MEDSTEP_FIREBASE_PROJECT_ID:project,MEDSTEP_FIREBASE_WEB_KEY:"mock",AI:{run:async()=>{throw Error();}}};
  const remote=async()=>Response.json({users:[{localId:uid,emailVerified:true}]});
  const body=async()=>new TextEncoder().encode(JSON.stringify({question:"ما هو علم الخلايا؟"}));
  for(const [host,expected] of [["medstep-staging.zeynmuhammed97.workers.dev","general/accepted"],["medstep.example",null]]){
    const response=await routeStudentTool(new Request("https://"+host+"/api/student/assistant",{method:"POST",headers:{Authorization:"Bearer "+token}}),config,body,remote);
    assert.equal(response.status,200);
    assert.equal(response.headers.get("X-MedStep-ZAI-Status"),expected);
    assert.equal(response.headers.get("X-MedStep-AI-Model"),"zai/glm-4.5-flash");
  }
});
test("staging diagnostic survives total provider failure without raw errors",async t=>{
  t.mock.method(globalThis,"fetch",async()=>Response.json({error:{code:"1214",message:"raw failure"}},{status:400}));
  const now=Math.floor(Date.now()/1000),uid="mock-student",project="mock-project";
  const token="a."+Buffer.from(JSON.stringify({aud:project,iss:"https://securetoken.google.com/"+project,sub:uid,exp:now+60,auth_time:now-1})).toString("base64url")+".b";
  const config={...env,MEDSTEP_FIREBASE_PROJECT_ID:project,MEDSTEP_FIREBASE_WEB_KEY:"mock",AI:{run:async()=>{throw Error("mock raw private failure");}}};
  const remote=async()=>Response.json({users:[{localId:uid,emailVerified:true}]});
  const body=async()=>new TextEncoder().encode(JSON.stringify({question:"ما هو علم الخلايا؟"}));
  for(const [host,expected] of [["medstep-staging.zeynmuhammed97.workers.dev","general/http-400-1214"],["medstep.example",null]]){
    const response=await routeStudentTool(new Request("https://"+host+"/api/student/assistant",{method:"POST",headers:{Authorization:"Bearer "+token}}),config,body,remote);
    assert.equal(response.status,500);assert.equal(response.headers.get("X-MedStep-ZAI-Status"),expected);
    assert.doesNotMatch(await response.text(),/mock raw private failure|raw failure/);
  }
});

test("Qwen handles general questions while Groq 120B remains preferred for grounded generation",async t=>{
  const calls=[];t.mock.method(globalThis,"fetch",async(url,options)=>{calls.push([String(url),JSON.parse(options.body).model]);return completion("شرح علمي مبسط.");});
  const config={...env,GROQ_API_KEY:"mock",AI:{run:async()=>assert.fail("Workers AI fallback must not run")}};
  for(const payload of [{question:"ما هو علم الخلايا؟"},{question:"اشرح الخلايا",context:"محتوى تجريبي"}]){
    const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify(payload)),config);
    assert.equal(response.status,200);assert.equal(response.headers.get("X-MedStep-AI-Model"),payload.context?"openai/gpt-oss-120b":"qwen/qwen3.8-27b");
  }
  assert.deepEqual(calls,[["https://api.groq.com/openai/v1/chat/completions","qwen/qwen3.8-27b"],["https://api.groq.com/openai/v1/chat/completions","openai/gpt-oss-120b"]]);
});
test("Groq rate limit switches to Z.ai general without retrying the same limited model",async t=>{
  let groqCalls=0,zaiCalls=0;
  t.mock.method(globalThis,"fetch",async(url)=>{
    if(String(url).includes("groq.com")){groqCalls++;return new Response("",{status:429,headers:{"retry-after":"60"}});}
    zaiCalls++;return completion("شرح صحيح.");
  });
  const config={...env,GROQ_API_KEY:"mock",GROQ_MODEL:"mock-cooldown-model",AI:{run:async()=>assert.fail("unexpected Workers AI fallback")}};
  for(let i=0;i<2;i++){
    const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify({question:"ما هو علم الخلايا؟"})),config);
    assert.equal(response.ok,true);assert.equal(response.headers.get("X-MedStep-AI-Model"),"zai/glm-4.5-flash");
  }
  assert.equal(groqCalls,1);assert.equal(zaiCalls,2);
});

test("smart quiz prefers Groq but still enforces structured output",async t=>{
  const valid={questions:[{question:"ما الناتج؟",options:["أ","ب","ج","د"],correctAnswer:1,explanation:"وفق النص التجريبي."}]};
  let groqCalls=0,cfCalls=0;
  t.mock.method(globalThis,"fetch",async()=>{groqCalls++;return completion(JSON.stringify({questions:[{...valid.questions[0],correctAnswer:7}]}));});
  const response=await runStudyGenerator("generate",new TextEncoder().encode(JSON.stringify({lectureText:"نص تجريبي للمقارنة العلمية. ".repeat(8),count:1})),{GROQ_API_KEY:"mock",AI:{run:async()=>{cfCalls++;return {response:JSON.stringify(valid)};}}});
  assert.equal(response.status,200);assert.equal((await response.json()).questions[0].correctAnswer,1);assert.equal(groqCalls,1);assert.equal(cfCalls,1);
});

test("Qwen quota automatically switches general questions to Groq 120B, then avoids a cooled model",async t=>{
  const models=[];
  t.mock.method(globalThis,"fetch",async(url,opt)=>{
    const {model,messages}=JSON.parse(opt.body);models.push(model);
    assert.equal(messages.length,2);assert.equal(messages[1].content,"ما وظيفة الريبوسومات؟");
    if(model==="qwen/qwen3.8-27b")return new Response("",{status:429,headers:{"retry-after":"60"}});
    return completion("تصنيع البروتينات.");
  });
  const config={...env,GROQ_API_KEY:"mock",GROQ_MODEL:"openai/gpt-oss-120b",AI:{run:async()=>assert.fail("unexpected Cloudflare fallback")}};
  for(let i=0;i<2;i++){
    const response=await runStudyGenerator("assistant",new TextEncoder().encode(JSON.stringify({question:"ما وظيفة الريبوسومات؟"})),config);
    assert.equal(response.status,200);assert.equal(response.headers.get("X-MedStep-AI-Model"),"openai/gpt-oss-120b");
  }
  assert.deepEqual(models,["qwen/qwen3.8-27b","openai/gpt-oss-120b","openai/gpt-oss-120b"]);
});

test("authenticated assistant preserves compact format and temporary quota errors without exposing provider data",async()=>{
  const now=Math.floor(Date.now()/1000),uid="mock-student",project="mock-project";
  const token="a."+Buffer.from(JSON.stringify({aud:project,iss:"https://securetoken.google.com/"+project,sub:uid,exp:now+60,auth_time:now-1})).toString("base64url")+".b";
  const config={MEDSTEP_FIREBASE_PROJECT_ID:project,MEDSTEP_FIREBASE_WEB_KEY:"mock"};
  const body=async()=>new TextEncoder().encode(JSON.stringify({question:"تلخيص دراسي موجز للمقاطع المحددة: [[MEDSTEP_END]]",context:"— الصفحة 1 —\nمعلومات عن التنفس."}));
  for(const [status,code,retryMs] of [[502,"summary_format"],[503,"summary_unavailable"],[429,"rate_limit",45000],[502,"untrusted_code"]]){
    const remote=async url=>String(url).includes("identitytoolkit.googleapis.com")?Response.json({users:[{localId:uid,emailVerified:true}]}):
      Response.json({success:false,code,error:"raw private provider error",retryMs,alternateAvailable:true},{status});
    const response=await routeStudentTool(new Request("https://medstep-staging.zeynmuhammed97.workers.dev/api/student/assistant",{method:"POST",headers:{Authorization:"Bearer "+token}}),config,body,remote);
    const result=await response.json();
    assert.equal(response.status,status);
    assert.equal(result.code,code==="untrusted_code"?"generator_unavailable":code);
    assert.doesNotMatch(result.error,/raw private/);
    if(code==="rate_limit"){assert.equal(result.retryMs,45000);assert.equal(response.headers.get("Retry-After"),"45");}
  }
});

test("real study generator and authenticated assistant proxy distinguish malformed compact output end to end",async()=>{
  const now=Math.floor(Date.now()/1000),uid="mock-student",project="mock-project";
  const token="a."+Buffer.from(JSON.stringify({aud:project,iss:"https://securetoken.google.com/"+project,sub:uid,exp:now+60,auth_time:now-1})).toString("base64url")+".b";
  const config={MEDSTEP_FIREBASE_PROJECT_ID:project,MEDSTEP_FIREBASE_WEB_KEY:"mock",AI:{run:async()=>({response:"رد بلا وسم"})}};
  const body=async()=>new TextEncoder().encode(JSON.stringify({question:"تلخيص دراسي موجز للمقاطع المحددة: [[MEDSTEP_END]]",context:"— الصفحة 1 —\nمعلومات عن التنفس."}));
  const response=await routeStudentTool(new Request("https://medstep-staging.zeynmuhammed97.workers.dev/api/student/assistant",{method:"POST",headers:{Authorization:"Bearer "+token}}),config,body,async()=>Response.json({users:[{localId:uid,emailVerified:true}]}));
  assert.equal(response.status,502);
  assert.equal((await response.json()).code,"summary_format");
});

test("background text uses Gemma first and only verifies a bounded gap under explicit vision scope",async t=>{
  const body=JSON.stringify({page:2,image:"data:image/jpeg;base64,/9j/AAAA"});
  let calls=0,txt="تنتشر الغازات [غير واضح] عبر الغشاء التنفسي",fill="بصورة طبيعية",status="partial";
  const settings={...env,AI:{run:async()=>({response:JSON.stringify({page:2,status,text:txt,warnings:[]})})}};
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    calls++;
    assert.equal(JSON.parse(opts.body).model,"glm-4.6v-flash");
    return completion(JSON.stringify({page:2,status:"complete",text:txt.replace("[غير واضح]",fill),warnings:[]}));
  });
  const check=async()=> (await readBackgroundText(body,settings)).json();
  await check();assert.equal(calls,0);
  settings.ZAI_VISION_ENABLED="true";
  const r=await check();
  assert.equal(r.text,txt);assert.equal(r.status,"partial");assert.equal(r.cropConfirmation,fill);
  fill="47%";assert.equal((await check()).cropConfirmation,undefined);
  status="complete";txt="هذا نص كامل ولا يتطلب طلبا آخر";await check();assert.equal(calls,2);
});
test("background reader keeps the quota signal if backup fails, skips backup on bad input",async t=>{
  const body=JSON.stringify({page:2,image:"data:image/jpeg;base64,/9j/AAAA"});
  const settings={...env,ZAI_VISION_ENABLED:"true",AI:{run:async()=>{throw Error("4006");}}};
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{calls++;return completion(JSON.stringify({page:3,status:"complete",text:"قراءة أخرى",warnings:[]}));});
  assert.equal((await readBackgroundText(body,settings)).status,429);
  assert.equal((await readBackgroundText("{}",settings)).ok,false);
  assert.equal(calls,1);
});
test("final retry requires both page boundaries and remains an unverified draft",async()=>{
  const body=JSON.stringify({page:3,image:"data:image/jpeg;base64,/9j/AAAA"});
  let response="PAGE-3\nتظهر بنية النسيج في هذه الصورة\nEND-3";
  const env={AI:{run:async(_,input)=>{assert.equal(input.response_format,undefined);return {response}}}};
  const read=async()=>readBackgroundText(body,env,true);
  const r=await (await read()).json();
  assert.equal(r.status,"partial");assert.equal(r.page,3);assert.equal(r.text,"تظهر بنية النسيج في هذه الصورة");
  for(response of ["PAGE-3\nنص غير مكتمل عند نهاية الصورة","PAGE-4\nنص الصفحة الرابعة فقط\nEND-4","PAGE-3\nEND-3"]){
    assert.equal((await read()).status,502);
  }
});
