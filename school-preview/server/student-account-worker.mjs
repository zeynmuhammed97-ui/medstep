// Staging-only, synthetic student account checkpoint. Not an enrollment service for live learners.
import {validBookPosition} from "../book-position-sync.mjs";
import { curriculum } from "../preview-content.mjs";
import { previewScope, validatePreviewCurriculum, questionsFor, conceptEvidence, nextConcept } from "../student-core.mjs";
const concepts = validatePreviewCurriculum(curriculum);
const questions = new Map([...questionsFor(concepts,"diagnostic"), ...questionsFor(concepts,"practice")].map(q=>[q.id,q]));
const stagingHost = "medstep-staging.zeynmuhammed97.workers.dev";
const internalHost = "medstep-internal";
const publicPrefix = "/api/student/school/";
const internalPrefix = "/school-student/";
const methods = new Map([["workspace-access","GET"],["frame-package","GET"],["state","GET"],["enroll","POST"],["answer","POST"],["book-position","POST"]]);
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const response = (status, body) => Response.json(body,{status,headers:privateHeaders});
const error = (status, code) => response(status,{error:code});
const isObject = x => x !== null && typeof x === "object" && !Array.isArray(x);
const exactKeys = (obj, keys) => isObject(obj) && Object.keys(obj).length===keys.length &&
  keys.every(k=>Object.hasOwn(obj,k));

export async function routeSchoolStudent(request, env, verifyStudent, readBody) {
  const url = new URL(request.url);
  // Hard deny even if a setting is accidentally copied to production.
  if(url.protocol!=="https:" || url.hostname!==stagingHost ||
      env.MEDSTEP_SCHOOL_STUDENT_ENABLED!=="true" ||
      !env.MEDSTEP_SCHOOL_TEST_UID) return error(404,"school_unavailable");
  const action = url.pathname.startsWith(publicPrefix)?url.pathname.slice(publicPrefix.length):"";
  if(!methods.has(action))return error(404,"not_found");
  if(request.method!==methods.get(action))return error(405,"method_not_allowed");
  let uid;
  try { uid=await verifyStudent(request,env); }
  catch(e){return error([401,403].includes(e?.status)?e.status:503,"account_verification_failed");}
  if(typeof uid!=="string" || !uid || uid!==env.MEDSTEP_SCHOOL_TEST_UID) return error(403,"school_test_not_allowed");
  if(action==="workspace-access")return env.MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED==="true"?response(200,{allowed:true}):error(404,"school_unavailable");
  if(action==="frame-package"){
    if(env.MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED!=="true"||!env.ASSETS)return error(404,"school_unavailable");
    try{
      // A fixed build artifact, never a requester-supplied URL. Do not forward
      // the access token, cookie or account identity to static asset storage.
      const asset=await env.ASSETS.fetch(new Request("https://"+stagingHost+"/school-original-preview/frame-package.bin"));
      if(!asset.ok||!asset.body)return error(503,"school_frame_unavailable");
      return new Response(asset.body,{status:200,headers:{...privateHeaders,"Content-Type":"application/octet-stream"}});
    }catch{return error(503,"school_frame_unavailable");}
  }
  let body;
  if(request.method==="POST"){
    try{ body=await readBody(request,"application/json",(action==="book-position"?32768:2048)); }
    catch(e){return error([400,413,415].includes(e?.status)?e.status:400,"invalid_request");}
    if(!(body instanceof Uint8Array) || body.byteLength>(action==="book-position"?32768:2048)) return error(413,"invalid_request");
  }
  try{
    // Always derive the object name from verified identity, never from URL or payload.
    const object=env.MEDSTEP_LIBRARY.getByName("school-student:"+uid);
    const headers=request.method==="POST"?{"Content-Type":"application/json"}:undefined;
    const result=await object.fetch(new Request("https://"+internalHost+internalPrefix+action,{method:request.method,headers,body}));
    const safeHeaders=new Headers(privateHeaders);safeHeaders.set("Content-Type","application/json");
    return new Response(result.body,{status:result.status,headers:safeHeaders});
  }catch{return error(503,"school_storage_unavailable");}
}

function view(state) {
  if(!state) return { enrolled:false, curriculumId:previewScope.curriculumId };
  const attempts=Object.fromEntries(Object.entries(state.attempts).map(([id,record])=>[id,record.choice]));
  return { enrolled:true, profile:state.profile, attempts,
    ...(state.bookPositions?{bookPositions:state.bookPositions}:{}),
    evidence:[...concepts.values()].map(c=>({conceptId:c.id,diagnostic:conceptEvidence(c,attempts),practice:conceptEvidence(c,attempts,"practice")})),
    nextConceptId:nextConcept(concepts,attempts)?.id??null };
}
function readState(sql) {
  const item=sql.exec("SELECT payload FROM school_student_state WHERE singleton=1").toArray()[0];
  if(!item)return null;
  const state=JSON.parse(item.payload);
  // Fail closed on unsupported/corrupt state rather than overwriting a student's history.
  if(state?.version!==1 || state.profile?.curriculumId!==previewScope.curriculumId ||
    (state.bookPositions!==undefined&&(!Array.isArray(state.bookPositions)||state.bookPositions.length>24||
      !state.bookPositions.every(validBookPosition)))||
    !isObject(state.attempts) || Object.entries(state.attempts).some(([id,a])=>{
      const q=questions.get(id);
      return !q || !Number.isInteger(a?.choice) || a.choice<0 || a.choice>=q.options.length;
    })) throw new Error("Invalid persisted school state");
  return state;
}
function saveState(sql,state){
  sql.exec("INSERT INTO school_student_state(singleton,payload) VALUES(1,?) ON CONFLICT(singleton) DO UPDATE SET payload=excluded.payload",JSON.stringify(state));
}
export async function schoolStudentOperation(request, storage, readBody) {
  const url=new URL(request.url);
  const action=url.pathname.startsWith(internalPrefix)?url.pathname.slice(internalPrefix.length):"";
  if(url.hostname!==internalHost || ["workspace-access","frame-package"].includes(action) || !methods.has(action))return error(404,"not_found");
  if(request.method!==methods.get(action))return error(405,"method_not_allowed");
  let payload;
  if(request.method==="POST"){
    try{
      const data=await readBody(request,"application/json",(action==="book-position"?32768:2048));
      if(!(data instanceof Uint8Array) || data.byteLength>(action==="book-position"?32768:2048))return error(413,"invalid_request");
      payload=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data));
    }catch(e){return error([400,413,415].includes(e?.status)?e.status:400,"invalid_request");}
  }
  try{
    const sql=storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS school_student_state (singleton INTEGER PRIMARY KEY CHECK(singleton=1), payload TEXT NOT NULL) STRICT");
    if(action==="state")return response(200,view(readState(sql)));
    if(action==="book-position"){
      if(!validBookPosition(payload))return error(400,"invalid_book_position");
      return storage.transactionSync(()=>{
        const state=readState(sql);
        if(!state)return error(409,"enrollment_required");
        const rows=state.bookPositions??[];
        const matches=r=>r.revision===payload.revision&&r.id===payload.id;
        const previous=rows.find(matches);
        if(payload.version!==(previous?.version??0))return error(409,"stale_book_position");
        const version=Math.max(0,...rows.map(r=>r.version))+1;
        if(!Number.isSafeInteger(version))return error(409,"position_limit");
        state.bookPositions=[...rows.filter(r=>!matches(r)),{...payload,version}].slice(-24);
        let remaining=60000;
        for(const row of [...state.bookPositions].reverse()){
          const meta=row.state?.[6];
          if(!meta)continue;
          const bytes=new TextEncoder().encode(JSON.stringify(meta.turns)).length;
          if(bytes>remaining)meta.turns=[];
          else remaining-=bytes;
        }
        saveState(sql,state);
        return response(200,{version});
      });
    }
    if(action==="enroll"){
      if(!exactKeys(payload,["curriculumId"]) || payload.curriculumId!==previewScope.curriculumId)return error(400,"invalid_curriculum");
      return storage.transactionSync(()=>{
        let state=readState(sql);
        if(state)return response(200,view(state));
        state={version:1,profile:{workspace:"school",...previewScope},attempts:{}};saveState(sql,state);
        return response(201,view(state));
      });
    }
    if(!exactKeys(payload,["curriculumId","questionId","choice"]) || payload.curriculumId!==previewScope.curriculumId ||
      typeof payload.questionId!=="string")return error(400,"invalid_answer");
    const q=questions.get(payload.questionId);
    if(!q || !Number.isInteger(payload.choice) || payload.choice<0 || payload.choice>=q.options.length)return error(400,"invalid_answer");
    return storage.transactionSync(()=>{
      const state=readState(sql);
      if(!state)return error(409,"enrollment_required");
      const old=state.attempts[q.id];
      if(old) return old.choice===payload.choice?response(200,view(state)):error(409,"answer_already_recorded");
      state.attempts[q.id]={choice:payload.choice,recordedAt:new Date().toISOString()};
      saveState(sql,state);return response(201,view(state));
    });
  }catch{return error(503,"school_storage_unavailable");}
}
