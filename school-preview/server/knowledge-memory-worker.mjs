// Central, server-owned mathematical result cache. Reuses the existing SQLite
// Durable Object binding in a separate named object. No new provider/data store.
import {createSchoolKnowledge} from "../knowledge-engine.mjs";
import {knowledgeVersion} from "../knowledge-catalog.mjs";
const kernel=createSchoolKnowledge({version:knowledgeVersion,concepts:[],units:[]});
const host="medstep-staging.zeynmuhammed97.workers.dev",internalHost="medstep-internal";
export const memoryPath="/api/student/school/knowledge-memory",memoryInternalPath="/school-knowledge-memory";
export const memoryObjectName="school-knowledge-memory:SY:12:scientific:math";
export const memoryCapacity=2048;
const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const json=(status,data)=>Response.json(data,{status,headers});
const fail=(status,error)=>json(status,{error});
// Optional extra test accounts are confined to this cache route, not permitted
// to read/write the primary test student's workspace or any university data.
function pilotUids(env){
  if(env.MEDSTEP_SCHOOL_STUDENT_ENABLED!=="true"||env.MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED!=="true"||!env.MEDSTEP_SCHOOL_TEST_UID)return [];
  try{
    const raw=JSON.parse(env.MEDSTEP_SCHOOL_MEMORY_TEST_UIDS??"[]");
    if(!Array.isArray(raw)||raw.length>2||raw.some(uid=>typeof uid!=="string"||!(/^[A-Za-z0-9_-]{1,128}$/).test(uid)))return [];
    return [...new Set([env.MEDSTEP_SCHOOL_TEST_UID,...raw])];
  }catch{return [];}
}
async function readProblem(request,readBody){
  const bytes=await readBody(request,"application/json",512);
  if(!(bytes instanceof Uint8Array)||bytes.byteLength>512)throw Object.assign(Error("size"),{status:413});
  const problem=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
  if(!kernel.verifyProblem(problem))throw Error("unsupported math");
  // Build a fresh exact object. No request headers, identity or raw text forwarded.
  return {type:problem.type,from:problem.from,first:problem.first,step:problem.step,to:problem.to,...(problem.operation==="sum"?{operation:"sum"}:{})};
}
export async function routeKnowledgeMemory(request,env,verifyStudent,readBody){
  const u=new URL(request.url),allowed=pilotUids(env);
  if(u.protocol!=="https:"||u.hostname!==host||u.pathname!==memoryPath||u.search||!allowed.length)return fail(404,"memory_unavailable");
  if(request.method!=="POST")return fail(405,"method_not_allowed");
  if(request.headers.has("Origin")&&request.headers.get("Origin")!=="https://"+host)return fail(403,"origin_not_allowed");
  let uid;try{uid=await verifyStudent(request,env);}catch(e){return fail([401,403].includes(e?.status)?e.status:503,"account_verification_failed");}
  if(typeof uid!=="string"||!allowed.includes(uid))return fail(403,"school_test_not_allowed");
  let problem;try{problem=await readProblem(request,readBody);}catch(e){return fail([413,415].includes(e?.status)?e.status:400,"invalid_request");}
  try{
    const object=env.MEDSTEP_LIBRARY.getByName(memoryObjectName);
    const result=await object.fetch(new Request("https://"+internalHost+memoryInternalPath,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(problem)}));
    const body=await result.json();
    // Do not forward arbitrary internal output or mark unverified math as stored.
    if(!result.ok||!kernel.validMemoryResult(problem,body))return fail(503,"memory_storage_unavailable");
    return json(200,body);
  }catch{return fail(503,"memory_storage_unavailable");}
}
// All writes, repairs, version clean-up and bounded eviction occur atomically.
// Only the versioned canonical math key and independently verified exact
// numerical result are stored. No learner ID, question string, or timestamps.
export function storeVerifiedMath(storage,problem){
  const checked=kernel.verifyProblem(problem);
  if(!checked)throw Error("unsupported math");
  const {key,value}=checked;
  return storage.transactionSync(()=>{
    const sql=storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS school_verified_math (id INTEGER PRIMARY KEY, version TEXT NOT NULL, math_key TEXT NOT NULL UNIQUE, value TEXT NOT NULL) STRICT");
    sql.exec("DELETE FROM school_verified_math WHERE version<>?",knowledgeVersion);
    const found=sql.exec("SELECT value FROM school_verified_math WHERE math_key=?",key).toArray()[0];
    if(found?.value===value)return {key,value,source:"central-hit"};
    // A corrupt record is repaired, never trusted or reported as a cache hit.
    sql.exec("INSERT INTO school_verified_math(version,math_key,value) VALUES(?,?,?) ON CONFLICT(math_key) DO UPDATE SET version=excluded.version,value=excluded.value",knowledgeVersion,key,value);
    const count=sql.exec("SELECT COUNT(*) AS n FROM school_verified_math").toArray()[0].n;
    if(count>memoryCapacity)sql.exec("DELETE FROM school_verified_math WHERE id IN (SELECT id FROM school_verified_math ORDER BY id ASC LIMIT ?)",count-memoryCapacity);
    return {key,value,source:"central-saved"};
  });
}
export async function knowledgeMemoryOperation(request,storage,env,readBody){
  const u=new URL(request.url);
  if(u.protocol!=="https:"||u.hostname!==internalHost||u.pathname!==memoryInternalPath||u.search||!pilotUids(env).length)return fail(404,"memory_unavailable");
  if(request.method!=="POST")return fail(405,"method_not_allowed");
  let problem;try{problem=await readProblem(request,readBody);}catch(e){return fail([413,415].includes(e?.status)?e.status:400,"invalid_request");}
  try{return json(200,storeVerifiedMath(storage,problem));}catch{return fail(503,"memory_storage_unavailable");}
}
