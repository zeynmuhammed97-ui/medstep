import { initializeApp } from "firebase/app";
import { initializeAuth, browserLocalPersistence, onAuthStateChanged, signOut } from "firebase/auth";
import { matchesAccountOrigin } from "./preview-config.mjs";
import { connectOriginalSchoolPilot,originalPilotOrigin } from "../school-preview/original-school-pilot.mjs";

const staging=__MEDSTEP_STAGING__;
if(staging?.production===false&&staging.schoolOriginalInterfaceEnabled===true&&matchesAccountOrigin(location,staging)&&
   location.origin===originalPilotOrigin){
  const app=initializeApp(staging.firebase);
  const auth=initializeAuth(app,{persistence:browserLocalPersistence});
  await auth.authStateReady();
  if(!auth.currentUser?.emailVerified)location.replace("/account/?workspace=school");
  else connectOriginalSchoolPilot({auth,preloadPublicFrame:true,expectedRevision:document.querySelector('meta[name="medstep-school-frame-revision"]')?.content,subscribe:onAuthStateChanged,signOutAccount:()=>signOut(auth),features:{memory:staging.schoolKnowledgeMemoryEnabled===true,openMath:staging.schoolOpenMathAIEnabled===true}});
}else document.getElementById("schoolPilotStatus").textContent="هذه الواجهة غير مفعّلة في هذه البيئة.";
