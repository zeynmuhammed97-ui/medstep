// Opt-in only for isolated Staging with the existing library binding. Do not expose the test UID in browser definitions.
export function schoolPreviewSettings(value, {production=false,libraryEnabled=false}={}) {
  if(value===undefined)return null;
  if(production || !libraryEnabled || !value || typeof value!=="object" || Array.isArray(value) ||
     !Object.hasOwn(value,"enabled") || !Object.hasOwn(value,"testerUid") || Object.keys(value).some(key=>!["enabled","testerUid","tutorAIEnabled","knowledgeMemoryEnabled","memoryTesterUids","openMathAIEnabled","originalInterfaceEnabled"].includes(key)) ||
     (Object.hasOwn(value,"tutorAIEnabled")&&typeof value.tutorAIEnabled!=="boolean") ||
     (Object.hasOwn(value,"openMathAIEnabled")&&typeof value.openMathAIEnabled!=="boolean") ||
     (Object.hasOwn(value,"originalInterfaceEnabled")&&typeof value.originalInterfaceEnabled!=="boolean") ||
     (Object.hasOwn(value,"knowledgeMemoryEnabled")&&typeof value.knowledgeMemoryEnabled!=="boolean") ||
     (Object.hasOwn(value,"memoryTesterUids")&&(value.knowledgeMemoryEnabled!==true||!Array.isArray(value.memoryTesterUids)||value.memoryTesterUids.length>2||new Set(value.memoryTesterUids).size!==value.memoryTesterUids.length||value.memoryTesterUids.some(uid=>typeof uid!=="string"||!(/^[A-Za-z0-9_-]{1,128}$/).test(uid)||uid===value.testerUid))) || value.enabled!==true ||
     typeof value.testerUid!=="string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value.testerUid))
    throw new Error("School preview requires explicit Staging-only settings and a verified test account UID.");
  return Object.freeze({ MEDSTEP_SCHOOL_STUDENT_ENABLED:"true",MEDSTEP_SCHOOL_TEST_UID:value.testerUid,...(Object.hasOwn(value,"tutorAIEnabled")&&value.tutorAIEnabled===true?{MEDSTEP_SCHOOL_TUTOR_AI_ENABLED:"true"}:{}),...(value.originalInterfaceEnabled===true?{MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED:"true"}:{}),...(value.openMathAIEnabled===true?{MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED:"true"}:{}),...(value.knowledgeMemoryEnabled===true?{MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED:"true",MEDSTEP_SCHOOL_MEMORY_TEST_UIDS:JSON.stringify(value.memoryTesterUids??[])}:{}) });
}
