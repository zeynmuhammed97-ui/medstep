import { initializeApp } from "firebase/app";
import { initializeAuth, browserLocalPersistence, onAuthStateChanged } from "firebase/auth";
import { matchesAccountOrigin } from "./preview-config.mjs";
import { connectStudentAccount } from "../school-preview/student.mjs";

const staging=__MEDSTEP_STAGING__;
if(staging && staging.production===false && matchesAccountOrigin(location,staging) &&
   location.hostname==="medstep-staging.zeynmuhammed97.workers.dev") {
  const app=initializeApp(staging.firebase);
  const auth=initializeAuth(app,{persistence:browserLocalPersistence});
  connectStudentAccount({auth,subscribe:onAuthStateChanged,tutorAIEnabled:staging.schoolTutorAIEnabled===true,knowledgeMemoryEnabled:staging.schoolKnowledgeMemoryEnabled===true,openMathAIEnabled:staging.schoolOpenMathAIEnabled===true});
}
