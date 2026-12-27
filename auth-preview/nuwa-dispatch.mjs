// Stateless plans. Runtime health is scoped to the binding, never the student.
const exhausted = new WeakMap();
export function blockDaily(binding, now = Date.now()) {
  if (binding && typeof binding.run === "function") {
    const reset = new Date(now);
    reset.setUTCHours(24,0,0,0);
    exhausted.set(binding,reset.getTime());
  }
}
export function dailyBlocked(binding, now = Date.now()) {
  return (exhausted.get(binding)||0)>now;
}
export function planInference(route, env, groqModels, allowFlash) {
  const primary = env.GROQ_API_KEY ? groqModels.map(model=>({kind:"groq",model})) : [];
  const flash = allowFlash ? [{kind:"flash"}] : [];
  const workers = typeof env.AI?.run==="function" ? route.models.map((model,index)=>({kind:"workers",model,index})) : [];
  const publicOnly = route.openRouterQuestion && !route.grounded && !route.quiz && !route.audit &&
    env.OPENROUTER_ENABLED==="true" && env.OPENROUTER_API_KEY ? [{kind:"public"}] : [];
  if (route.audit) return [...workers,...flash,...primary];
  return [...primary,...flash,...workers,...publicOnly];
}

// Execute sequentially. No speculative duplicate calls. Reserve a slice of
// the remaining budget for a different backend on compact requests.
export async function dispatch(plan, {eligible, invoke, result, failure, remaining, compact}) {
  for(let i=0;i<plan.length;i++){
    const step=plan[i];
    if(!eligible(step))continue;
    const ms=remaining();
    if(ms<500)break;
    const alternate=compact && plan.slice(i+1).some(s=>s.kind!==step.kind && eligible(s,true));
    const budget=alternate && step.kind==="groq" ? Math.max(0,ms-6500) : ms;
    if(budget<500)continue;
    try {
      const response=await invoke(step,budget);
      if(response && result(response,step))return true;
    }catch(error){failure(error,step);}
  }
  return false;
}
