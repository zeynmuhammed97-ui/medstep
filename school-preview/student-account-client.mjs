import {validOpenMathRequest,validOpenMathResponse} from "./open-math-assistant.mjs";
// Uses the existing Firebase Auth instance supplied by the integration. Never stores tokens.
import { validCoachRequest, getTutorCard } from "./tutor-cards.mjs";
import { previewScope } from "./student-core.mjs";
import { createSchoolKnowledge } from "./knowledge-engine.mjs";
import { knowledgeVersion } from "./knowledge-catalog.mjs";
const memoryKernel=createSchoolKnowledge({version:knowledgeVersion,concepts:[],units:[]});
export class SchoolAccountError extends Error {
  constructor(code,status=0){super(code);this.code=code;this.status=status;}
}
export function createStudentAccountClient(auth, fetcher = fetch) {
  // Require the same currentUser object throughout the call; no results after account switch.
  const assertCurrent=user=>{
    if(!user || auth.currentUser!==user || !user.emailVerified)throw new SchoolAccountError("session_changed",401);
  };
  async function call(action,payload,valid=data=>typeof data?.enrolled==="boolean",signal) {
    const user=auth.currentUser;assertCurrent(user);
    const checkAbort=()=>{if(signal?.aborted)throw new DOMException("School state request interrupted","AbortError");};checkAbort();
    let token;
    try{token=await user.getIdToken();}catch{throw new SchoolAccountError("authentication_unavailable",401);}
    assertCurrent(user);checkAbort();
    let r;
    try{
      r=await fetcher("/api/student/school/"+action,{
        method:payload===undefined?"GET":"POST",
        headers:{Authorization:"Bearer "+token,...(payload===undefined?{}:{"Content-Type":"application/json"})},
        ...(payload===undefined?{}:{body:JSON.stringify(payload)}), cache:"no-store", credentials:"same-origin", redirect:"error",...(signal?{signal}:{})
      });
    }catch{assertCurrent(user);checkAbort();throw new SchoolAccountError("connection_unavailable",503);}
    assertCurrent(user);checkAbort();
    const data=await r.json().catch(()=>null);
    assertCurrent(user);checkAbort();
    if(!r.ok)throw new SchoolAccountError(typeof data?.error==="string"?data.error:"school_unavailable",r.status);
    if(!valid(data))throw new SchoolAccountError("invalid_response",502);
    return data;
  }
  return Object.freeze({
    saveBookPosition:position=>call("book-position",position,d=>Number.isSafeInteger(d?.version)&&d.version>0,AbortSignal.timeout(8000)),
    state:signal=>call("state",undefined,undefined,signal),
    enroll:()=>call("enroll",{curriculumId:previewScope.curriculumId}),
    answer:(questionId,choice)=>call("answer",{curriculumId:previewScope.curriculumId,questionId,choice}),
    knowledgeMemory:problem=>{if(!memoryKernel.verifyProblem(problem))throw new SchoolAccountError("invalid_memory_request",400);
      const payload=memoryKernel.canonicalProblem(problem);
      return call("knowledge-memory",payload,data=>memoryKernel.validMemoryResult(payload,data));},
    openMath:(question,consent)=>{const payload={question,consent};if(!validOpenMathRequest(payload))throw new SchoolAccountError("invalid_open_question",400);
      return call("open-math",payload,data=>validOpenMathResponse(data,question));},
    coach:(conceptId,reason)=>{const payload={conceptId,reason};if(!validCoachRequest(payload))throw new SchoolAccountError("invalid_coach_request",400);
      return call("tutor-coach",payload,data=>["ai","local"].includes(data?.source)&&!!getTutorCard(conceptId,data?.cardId));}
  });
}
