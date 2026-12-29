// Opt-in only for isolated Staging with the existing library binding. Do not expose the test UID in browser definitions.
export function schoolPreviewSettings(value, {production=false,libraryEnabled=false}={}) {
  if(value===undefined)return null;
  if(production || !libraryEnabled || !value || typeof value!=="object" || Array.isArray(value) ||
     !Object.hasOwn(value,"enabled") || !Object.hasOwn(value,"testerUid") || Object.keys(value).some(key=>!["enabled","testerUid","tutorAIEnabled"].includes(key)) ||
     (Object.hasOwn(value,"tutorAIEnabled")&&typeof value.tutorAIEnabled!=="boolean") || value.enabled!==true ||
     typeof value.testerUid!=="string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value.testerUid))
    throw new Error("School preview requires explicit Staging-only settings and a verified test account UID.");
  return Object.freeze({ MEDSTEP_SCHOOL_STUDENT_ENABLED:"true",MEDSTEP_SCHOOL_TEST_UID:value.testerUid,...(Object.hasOwn(value,"tutorAIEnabled")&&value.tutorAIEnabled===true?{MEDSTEP_SCHOOL_TUTOR_AI_ENABLED:"true"}:{}) });
}
