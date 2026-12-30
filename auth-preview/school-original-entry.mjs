import { initializeApp } from "firebase/app";
import { initializeAuth, browserLocalPersistence, onAuthStateChanged } from "firebase/auth";
import { matchesAccountOrigin } from "./preview-config.mjs";
import { connectOriginalSchoolPilot,originalPilotOrigin } from "../school-preview/original-school-pilot.mjs";

const staging=__MEDSTEP_STAGING__;
if(staging?.production===false&&staging.schoolOriginalInterfaceEnabled===true&&matchesAccountOrigin(location,staging)&&
   location.origin===originalPilotOrigin){
  const app=initializeApp(staging.firebase);
  const auth=initializeAuth(app,{persistence:browserLocalPersistence});
  connectOriginalSchoolPilot({auth,subscribe:onAuthStateChanged,features:{memory:staging.schoolKnowledgeMemoryEnabled===true,openMath:staging.schoolOpenMathAIEnabled===true}});
}else document.getElementById("schoolPilotStatus").textContent="هذه الواجهة غير مفعّلة في هذه البيئة.";
