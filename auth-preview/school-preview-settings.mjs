// Opt-in only for isolated Staging with the existing library binding. Do not expose the test UID in browser definitions.
export function schoolPreviewSettings(value, {production=false,libraryEnabled=false}={}) {
  if(value===undefined)return null;
  if(production || !libraryEnabled || !value || typeof value!=="object" || Array.isArray(value) ||
     Object.keys(value).length!==2 || value.enabled!==true ||
     typeof value.testerUid!=="string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value.testerUid))
    throw new Error("School preview requires explicit Staging-only settings and a verified test account UID.");
  return Object.freeze({ MEDSTEP_SCHOOL_STUDENT_ENABLED:"true",MEDSTEP_SCHOOL_TEST_UID:value.testerUid });
}
