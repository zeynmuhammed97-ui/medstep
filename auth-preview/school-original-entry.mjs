import { initializeApp } from "firebase/app";
import { initializeAuth, browserLocalPersistence, onAuthStateChanged, signOut } from "firebase/auth";
import { matchesAccountOrigin } from "./preview-config.mjs";
import { schoolDeadline,readEmbeddedSchoolFrame,rememberEmbeddedSchoolFrame,readCachedEmbeddedSchoolFrame } from "../school-preview/school-frame-loader.mjs";
import { connectOriginalSchoolPilot,originalPilotOrigin } from "../school-preview/original-school-pilot.mjs";

const staging=__MEDSTEP_STAGING__;
if(staging?.production===false&&staging.schoolOriginalInterfaceEnabled===true&&matchesAccountOrigin(location,staging)&&
   location.origin===originalPilotOrigin){
  const entryStart=Number.isFinite(performance.timeOrigin)?Math.floor(performance.timeOrigin):Date.now();
  const status=document.getElementById("schoolPilotStatus");
  status.textContent="جارٍ استعادة جلسة تسجيل الدخول…";
  const revision=document.querySelector('meta[name="medstep-school-frame-revision"]')?.content;
  const cacheOnly=location.pathname==="/school-original-preview/fast/";
  const cached=cacheOnly?await readCachedEmbeddedSchoolFrame(revision).catch(()=>null):null;
  if(cacheOnly&&!cached){location.replace("/school-original-preview/?entry=school-refresh3");}
  else {
  const authStart=Date.now();
  const app=initializeApp(staging.firebase);
  const auth=initializeAuth(app,{persistence:browserLocalPersistence});
  let ready=false;
  try{await schoolDeadline(()=>auth.authStateReady(),12000);ready=true;}
  catch{
    status.textContent="استعادة جلسة تسجيل الدخول أخذت وقتاً أطول من المعتاد. حاول مجدداً. (A-timeout)";
    document.getElementById("schoolPilotSpinner").hidden=true;
    const retry=document.getElementById("schoolPilotRetry");retry.hidden=false;retry.addEventListener("click",()=>location.reload());
  }
  if(ready&&!auth.currentUser?.emailVerified)location.replace("/account/?workspace=school");
  else if(ready)connectOriginalSchoolPilot({auth,entryStartedAt:entryStart,authMilliseconds:Date.now()-authStart,preloadPublicFrame:false,expectedRevision:document.querySelector('meta[name="medstep-school-frame-revision"]')?.content,loadFrame:async(_fetch,_progress,signal)=>{if(cached)return cached;const source=await readEmbeddedSchoolFrame(document,revision,signal);void rememberEmbeddedSchoolFrame(source,revision).catch(()=>{});return source;},subscribe:onAuthStateChanged,signOutAccount:()=>signOut(auth),features:{memory:staging.schoolKnowledgeMemoryEnabled===true,openMath:staging.schoolOpenMathAIEnabled===true}});
  }
}else document.getElementById("schoolPilotStatus").textContent="هذه الواجهة غير مفعّلة في هذه البيئة.";
