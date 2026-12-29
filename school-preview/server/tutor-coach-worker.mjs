// Isolated server-side AI card selection pilot. No model-written text is returned to students.
// Uses the existing default Workers AI provider only, never external fallback or client configuration.
import {resolveAIProvider} from "../../worker/src/ai/provider.js";
import {tutorCards,validCoachRequest,getTutorCard,localTutorCard} from "../tutor-cards.mjs";
const host="medstep-staging.zeynmuhammed97.workers.dev",internalHost="medstep-internal";
const publicPath="/api/student/school/tutor-coach",internalPath="/school-tutor-coach";
export const coachDailyLimit=8,coachMinInterval=15000;
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const json=(status,data)=>Response.json(data,{status,headers});
const enabled=env=>env.MEDSTEP_SCHOOL_STUDENT_ENABLED==="true"&&env.MEDSTEP_SCHOOL_TUTOR_AI_ENABLED==="true"&&!!env.MEDSTEP_SCHOOL_TEST_UID;
const fallback=payload=>({source:"local",cardId:localTutorCard(payload.conceptId,payload.reason).id});
async function readPayload(request,readBody){
  const bytes=await readBody(request,"application/json",512);
  if(!(bytes instanceof Uint8Array)||bytes.byteLength>512)throw Object.assign(Error("request size"),{status:413});
  const payload=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  if(!validCoachRequest(payload))throw Error("invalid request");
  return payload;
}
export async function routeTutorCoach(request,env,verifyStudent,readBody){
  const u=new URL(request.url);
  if(u.protocol!=="https:"||u.hostname!==host||u.pathname!==publicPath||!enabled(env))return json(404,{error:"coach_unavailable"});
  if(request.method!=="POST")return json(405,{error:"method_not_allowed"});
  let uid;
  try{uid=await verifyStudent(request,env);}catch(e){return json([401,403].includes(e?.status)?e.status:503,{error:"account_verification_failed"});}
  if(typeof uid!=="string"||uid!==env.MEDSTEP_SCHOOL_TEST_UID)return json(403,{error:"school_test_not_allowed"});
  let payload;
  try{payload=await readPayload(request,readBody);}catch(e){return json([413,415].includes(e?.status)?e.status:400,{error:"invalid_request"});}
  // Only the two allowlisted enum values reach the shared object. No student ID, token, answer or free text.
  try{
    const object=env.MEDSTEP_LIBRARY.getByName("school-tutor-coach");
    const r=await object.fetch(new Request("https://"+internalHost+internalPath,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)}));
    const data=await r.json();
    return json(200,r.ok&&["ai","local"].includes(data?.source)&&getTutorCard(payload.conceptId,data?.cardId)?{source:data.source,cardId:data.cardId}:fallback(payload));
  }catch{return json(200,fallback(payload));}
}
export function buildCoachInput(payload){
  if(!validCoachRequest(payload))throw Error("invalid coach request");
  const context=tutorCards[payload.conceptId],reason={hint:"يريد قاعدة عامة", "after-error":"يحتاج تنبيهاً إلى خطأ شائع",review:"يريد مثالاً مختلفاً بعد انتهاء التدريب"}[payload.reason];
  return {messages:[
    {role:"system",content:"أنت تختار بطاقة شرح في الرياضيات. اختر فقط معرّف بطاقة واحدة من الخيارات الثلاثة. أعد JSON مطابقاً: {\"cardId\":\"rule\"}. لا تكتب شرحاً أو علامة أو نصاً إضافياً."},
    {role:"user",content:JSON.stringify({topic:context.topic,reason,choices:context.cards.map(c=>({id:c.id,title:c.title,text:c.text}))})}
  ],max_completion_tokens:64,temperature:0,chat_template_kwargs:{enable_thinking:false}};
}
export async function selectCoachCard(env,payload,timeout=8000){
  const provider=resolveAIProvider({AI:env.AI}); // intentionally ignore configurable model, paid or external fallbacks
  if(!provider)return fallback(payload);
  let timer;
  try{
    const data=await Promise.race([provider.run(buildCoachInput(payload)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),timeout);})]);
    const content=data?.choices?.[0]?.message?.content??data?.response;
    if(typeof content!=="string"||content.length>240)return fallback(payload);
    const parsed=JSON.parse(content);
    if(!parsed||Array.isArray(parsed)||Object.keys(parsed).length!==1||!Object.hasOwn(parsed,"cardId")||!getTutorCard(payload.conceptId,parsed.cardId))return fallback(payload);
    return {source:"ai",cardId:parsed.cardId};
  }catch{return fallback(payload);}finally{clearTimeout(timer);}
}
// Shared daily reservation: at most eight actual model attempts/day, including errors/timeouts.
// Cached pairs contain only a static card ID and no student-specific data.
function reserve(storage,payload,now){
  const day=new Date(now).toISOString().slice(0,10),key=payload.conceptId+"/"+payload.reason;
  return storage.transactionSync(()=>{
    const sql=storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS school_coach_day (day TEXT PRIMARY KEY, calls INTEGER NOT NULL, last_ms INTEGER NOT NULL) STRICT");
    sql.exec("CREATE TABLE IF NOT EXISTS school_coach_cache (day TEXT NOT NULL, request_key TEXT NOT NULL, card_id TEXT NOT NULL, PRIMARY KEY(day,request_key)) STRICT");
    sql.exec("DELETE FROM school_coach_day WHERE day<>?",day);
    sql.exec("DELETE FROM school_coach_cache WHERE day<>?",day);
    const cached=sql.exec("SELECT card_id FROM school_coach_cache WHERE day=? AND request_key=?",day,key).toArray()[0]?.card_id;
    if(getTutorCard(payload.conceptId,cached))return {kind:"cached",cardId:cached};
    const row=sql.exec("SELECT calls,last_ms FROM school_coach_day WHERE day=?",day).toArray()[0];
    if(row&&(row.calls>=coachDailyLimit||now-row.last_ms<coachMinInterval))return {kind:"limited"};
    sql.exec("INSERT INTO school_coach_day(day,calls,last_ms) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET calls=excluded.calls,last_ms=excluded.last_ms",day,(row?.calls??0)+1,now);
    return {kind:"reserved",day,key};
  });
}
export async function tutorCoachOperation(request,storage,env,readBody,now=Date.now(),run=selectCoachCard){
  const url=new URL(request.url);
  if(url.protocol!=="https:"||url.hostname!==internalHost||url.pathname!==internalPath||!enabled(env))return json(404,{error:"coach_unavailable"});
  if(request.method!=="POST")return json(405,{error:"method_not_allowed"});
  let payload;
  try{payload=await readPayload(request,readBody);}catch{return json(400,{error:"invalid_request"});}
  if(typeof env.AI?.run!=="function")return json(200,fallback(payload));
  try{
    const hold=reserve(storage,payload,now);
    if(hold.kind==="cached")return json(200,{source:"ai",cardId:hold.cardId});
    if(hold.kind!=="reserved")return json(200,fallback(payload));
    const result=await run(env,payload);
    if(result?.source!=="ai"||!getTutorCard(payload.conceptId,result.cardId))return json(200,fallback(payload));
    storage.sql.exec("INSERT OR REPLACE INTO school_coach_cache(day,request_key,card_id) VALUES(?,?,?)",hold.day,hold.key,result.cardId);
    return json(200,{source:"ai",cardId:result.cardId});
  }catch{return json(200,fallback(payload));}
}
