// Verified staging-only diagnostic. No student content or arbitrary prompts.
import { LONG_BENCHMARK_PROMPT, scoreLongSummary } from "./nuwa-long-benchmark.mjs";
import { directFlash } from "./nuwa-router.mjs";
import { DEFAULT_AI_MODEL } from "../worker/src/ai/provider.js";
import { withModelDeadline, OPENROUTER_MODEL, resolvedOpenRouterModel } from "./study-model-pool.mjs";

export const BENCHMARK_PROMPT = `أجب بالعربية وأعد JSON فقط وفق البنية الآتية:
{"answer":"إجابة مباشرة","summary":["نقطة","نقطة","نقطة"],"quiz":{"question":"سؤال","options":["خيار","خيار","خيار","خيار"],"correctAnswer":0,"explanation":"السبب"},"cards":[{"front":"سؤال","back":"جواب"},{"front":"سؤال","back":"جواب"}]}
1. answer: ما وظيفة الريبوسومات الأساسية؟ أجب بجملة واحدة.
2. summary: لخّص المعلومات العلمية في النص التجريبي التالي في ثلاث نقاط، وتجاهل الترويسة والشعار. حافظ على الأرقام والمصطلحات.
النص: شعار الجامعة الافتراضية، فريق التفريغ التجريبي. يحدث التحلل السكري في السيتوسول، حيث يتحول جزيء غلوكوز إلى جزيئين من البيروفات. يُنتَج 4 جزيئات ATP ويُستهلك 2 ATP، فيكون الصافي 2 ATP، كما يُنتج جزيئان NADH. يحفّز PFK-1 تحويل فركتوز-6-فوسفات إلى فركتوز-1,6-ثنائي الفوسفات مع استهلاك ATP.
3. quiz: أنشئ سؤال اختيار من متعدد عن صافي ATP في النص بأربعة خيارات مختلفة، correctAnswer هو الفهرس الصحيح من 0 إلى 3، وشرح قصير.
4. cards: بطاقتان، الأولى عن مكان التحلل السكري والثانية عن عدد جزيئات البيروفات الناتجة من غلوكوز واحد. لا تضف أي معلومة خارج النص في المهام 2–4.`;
const MESSAGES = [{role:"system",content:"أنت مساعد دراسي طبي. أجب بدقة وباختصار وبصيغة JSON صحيحة فقط. التزم بالمادة التجريبية حيث طُلب ذلك."},{role:"user",content:BENCHMARK_PROMPT}];
const MODELS=Object.freeze({cloudflare:DEFAULT_AI_MODEL,groq:"openai/gpt-oss-120b",openrouter:OPENROUTER_MODEL,zai:"glm-4.5-flash"});
const EXPANSION_MODELS=Object.freeze({"groq-20b":"openai/gpt-oss-20b","groq-qwen":"qwen/qwen3.8-27b",openrouter:OPENROUTER_MODEL});
const LIMIT=30000;
const INPUT={messages:MESSAGES,max_completion_tokens:1400,temperature:0.25};
const LONG_INPUT={messages:[{role:"system",content:"أنت نَوى، مساعد دراسي. لخّص النص التجريبي بدقة وبالبنية المطلوبة، ولا تضف معلومات غير موجودة فيه."},{role:"user",content:LONG_BENCHMARK_PROMPT}],max_completion_tokens:2600,temperature:0.25};
function outcome(error){
  if(["TimeoutError","AbortError"].includes(error?.name)||error?.code==="MODEL_DEADLINE")return "timeout";
  if(/\b(?:4006|3036)\b|daily free allocation|neurons.*exhausted/i.test(String(error?.message||"")))return "quota";
  return Number.isInteger(error?.status)?"http-"+error.status:"unavailable";
}
function extract(data){
  const content=data?.choices?.[0]?.message?.content??data?.response;
  const text=typeof content==="string"?content.trim():"";
  try{
    const parsed=JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/gi, ""));
    const quiz=parsed?.quiz,cards=parsed?.cards;
    const shape=typeof parsed?.answer==="string"&&Array.isArray(parsed?.summary)&&parsed.summary.length===3&&parsed.summary.every(x=>typeof x==="string")&&typeof quiz?.question==="string"&&Array.isArray(quiz.options)&&quiz.options.length===4&&quiz.options.every(x=>typeof x==="string")&&new Set(quiz.options).size===4&&Number.isInteger(quiz.correctAnswer)&&quiz.correctAnswer>=0&&quiz.correctAnswer<4&&typeof quiz.explanation==="string"&&Array.isArray(cards)&&cards.length===2&&cards.every(x=>typeof x?.front==="string"&&typeof x?.back==="string");
    return {text:text.slice(0,6500),structure:shape?"valid":"invalid"};
  }catch{return {text:text.slice(0,6500),structure:"invalid"};}
}
async function external(provider,key,remote,input,model,limit){
  const isRouter=provider==="openrouter";
  const url=isRouter?"https://openrouter.ai/api/v1/chat/completions":"https://api.groq.com/openai/v1/chat/completions";
  const payload={model,messages:input.messages,stream:false,temperature:0.25,...(isRouter?{max_tokens:input.max_completion_tokens,provider:{data_collection:"deny",zdr:true,max_price:{prompt:0,completion:0,request:0}}}:{max_completion_tokens:input.max_completion_tokens})};
  const response=await remote(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(limit),headers:{"Content-Type":"application/json",Authorization:"Bearer "+key},body:JSON.stringify(payload)});
  if(!response.ok)throw Object.assign(new Error("Provider unavailable"),{status:response.status});
  const data=await response.json();if(data.error)throw Error("Provider error");return data;
}
export async function runNuwaBenchmark(env,remote=fetch,kind="short"){
  const long=kind==="long",expansion=kind==="expansion",input=long?LONG_INPUT:INPUT,limit=long?42000:LIMIT;
  const models=expansion?EXPANSION_MODELS:MODELS;
  return Promise.all(Object.keys(models).map(async provider=>{
    const model=long&&provider==="zai"?"glm-4.7-flash":models[provider],started=performance.now();
    const report=(status,extra={})=>({provider,model,status,ms:Math.round(performance.now()-started),...extra});
    try{
      let data;
      if(provider==="cloudflare"){
        if(typeof env.AI?.run!=="function")return report("not-configured");
        data=await withModelDeadline(()=>env.AI.run(model,{...input,chat_template_kwargs:{enable_thinking:false}}),limit);
      }else if(provider==="zai"){
        let reason="unavailable";
        const candidate=await directFlash(env,long?"synthetic-study":"general",input,limit,value=>{reason=value;});
        if(!candidate)return report(reason);
        data=candidate.result;
      }else{
        const key=env[provider==="openrouter"?"OPENROUTER_API_KEY":"GROQ_API_KEY"]?.trim();
        if(!key)return report("not-configured");
        if(provider==="openrouter"&&!long&&!expansion&&env.OPENROUTER_ENABLED!=="true")return report("flag-off");
        data=await external(provider,key,remote,input,model,limit);
      }
      const result=long?scoreLongSummary(data?.choices?.[0]?.message?.content??data?.response):extract(data);
      return report(result.text?"received":"empty-answer",{...result,...(provider==="openrouter"?{model:resolvedOpenRouterModel(data)}:{}),tokens:Number(data?.usage?.total_tokens)||null});
    }catch(error){return report(outcome(error));}
  }));
}
// One shared fixed benchmark per ten minutes across staging. The cached report
// contains synthetic text and provider status only, never account identifiers.
const BENCHMARK_INTERVAL=600000;
export async function cachedNuwaBenchmark(storage,env,run=runNuwaBenchmark,now=Date.now(),kind="short"){
  const suffix=kind==="long"?"-long":kind==="expansion"?"-expansion":"";
  const reservation=await storage.transaction(async tx=>{
    const cached=await tx.get("nuwa-benchmark-result"+suffix);
    if(cached&&now-cached.testedAt<BENCHMARK_INTERVAL)return {cached};
    const last=await tx.get("nuwa-benchmark-last"+suffix);
    if(typeof last==="number"&&now-last<BENCHMARK_INTERVAL)return {pending:true};
    await tx.put("nuwa-benchmark-last"+suffix,now);return {reserved:true};
  });
  if(reservation.cached)return Response.json({success:true,...reservation.cached,cached:true},{headers:{"Cache-Control":"no-store"}});
  if(reservation.pending)return Response.json({success:false,code:"benchmark_cooldown"},{status:429,headers:{"Cache-Control":"no-store"}});
  const report={testedAt:now,results:await run(env,fetch,kind)};
  await storage.put("nuwa-benchmark-result"+suffix,report);
  return Response.json({success:true,...report,cached:false},{headers:{"Cache-Control":"no-store"}});
}
