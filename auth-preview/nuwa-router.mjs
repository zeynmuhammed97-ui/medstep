// Server-only allowlist. A secret alone never enables transfer to a new processor.
const models=Object.freeze({general:"glm-4.5-flash",study:"glm-4.7-flash",quiz:"glm-4.7-flash",vision:"glm-4.6v-flash"});
const cooling=new Map();
export function nuwaTask(route){
  return route.quiz?"quiz":route.openRouterQuestion&&!route.grounded?"general":"study";
}
export function enabled(env,task){
  const scope=task==="quiz"?"study":task;
  return Object.hasOwn(models,task)&&env.ZAI_API_KEY?.trim()?.length>0&&env["ZAI_"+scope.toUpperCase()+"_ENABLED"]==="true";
}
export async function directFlash(env,task,input,timeout=12000){
  if(!enabled(env,task))return null;
  const model=models[task];
  if((cooling.get(model)||0)>Date.now())return null;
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
      outcome=String(res.status);
      const retry=res.headers.get("retry-after");
      const delay=Number(retry)*1000||Date.parse(retry)-Date.now()||60000;
      if([401,403,429].includes(res.status))cooling.set(model,Date.now()+Math.max(1000,delay));
      return null;
    }
    const data=await res.json(),choice=data?.choices?.[0];
    tokens=Number(data?.usage?.total_tokens)||0;
    if(choice?.finish_reason!=="stop"||typeof choice.message?.content!=="string"||!choice.message.content.trim())return null;
    outcome="received";
    return {model:"zai/"+model,result:data};
  }catch{return null;}
  finally{
    if(env.NUWA_METRICS==="true")console.log(JSON.stringify({provider:"zai",model,task,outcome,tokens,ms:Date.now()-started}));
  }
}
