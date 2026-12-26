import { LONG_BENCHMARK_PROMPT } from "./nuwa-long-benchmark.mjs";
// Server-only allowlist. A secret alone never enables transfer to a new processor.
const models=Object.freeze({general:"glm-4.5-flash",study:"glm-4.7-flash",quiz:"glm-4.7-flash",vision:"glm-4.6v-flash","synthetic-study":"glm-4.7-flash"});
const cooling=new Map();
export function nuwaTask(route){
  return route.quiz?"quiz":route.openRouterQuestion&&!route.grounded?"general":"study";
}
export function enabled(env,task){
  const scope=task==="synthetic-study"?"general":task==="quiz"?"study":task;
  return Object.hasOwn(models,task)&&env.ZAI_API_KEY?.trim()?.length>0&&env["ZAI_"+scope.toUpperCase()+"_ENABLED"]==="true";
}
export async function directFlash(env,task,input,timeout=12000,report=()=>{}){
  if(!Object.hasOwn(models,task)){report("unsupported-task");return null;}
  // This scope may test a study model without enabling private study transfer.
  // No user-supplied prompt, context, history or image can enter this path.
  if(task==="synthetic-study"&&(input.messages?.length!==2||input.messages[0]?.role!=="system"||input.messages[0]?.content!=="أنت نَوى، مساعد دراسي. لخّص النص التجريبي بدقة وبالبنية المطلوبة، ولا تضف معلومات غير موجودة فيه."||input.messages[1]?.role!=="user"||input.messages[1]?.content!==LONG_BENCHMARK_PROMPT)){report("invalid-synthetic-fixture");return null;}
  const scope=task==="synthetic-study"?"general":task==="quiz"?"study":task;
  if(env["ZAI_"+scope.toUpperCase()+"_ENABLED"]!=="true"){report("flag-off");return null;}
  if(!env.ZAI_API_KEY?.trim()?.length){report("missing-key");return null;}
  const model=models[task];
  if((cooling.get(model)||0)>Date.now()){report("cooldown");return null;}
  const started=Date.now();
  let outcome="failed",tokens=0;
  try{
    const res=await fetch("https://api.z.ai/api/paas/v4/chat/completions",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(timeout),
      headers:{"Content-Type":"application/json",Authorization:"Bearer "+env.ZAI_API_KEY.trim()},
      body:JSON.stringify({model,messages:input.messages,stream:false,thinking:{type:"disabled"},
        max_tokens:Math.min(8192,input.max_completion_tokens||input.max_tokens||4096),
        ...(input.response_format?.type==="json_object"?{response_format:{type:"json_object"}}:{})})
    });
    if(!res.ok){
      const error=await res.json().catch(()=>null);
      const code=String(error?.error?.code||"");
      outcome="http-"+res.status+(/^\d{4}$/.test(code)?"-"+code:"");
      const retry=res.headers.get("retry-after");
      const delay=Number(retry)*1000||Date.parse(retry)-Date.now()||60000;
      if([401,403,429].includes(res.status))cooling.set(model,Date.now()+Math.max(1000,delay));
      return null;
    }
    const data=await res.json(),choice=data?.choices?.[0];
    tokens=Number(data?.usage?.total_tokens)||0;
    if(choice?.finish_reason!=="stop"){
      outcome=choice?.finish_reason==="length"?"incomplete":"unexpected-finish";
      return null;
    }
    if(typeof choice.message?.content!=="string"||!choice.message.content.trim()){outcome="empty-answer";return null;}
    outcome="received";
    return {model:"zai/"+model,result:data};
  }catch(error){
    outcome=["TimeoutError","AbortError"].includes(error?.name)?"timeout":error?.name==="SyntaxError"?"invalid-response":"network-error";
    return null;
  }
  finally{
    report(outcome);
    if(env.NUWA_METRICS==="true")console.log(JSON.stringify({provider:"zai",model,task,outcome,tokens,ms:Date.now()-started}));
  }
}
