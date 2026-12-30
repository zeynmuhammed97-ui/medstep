// Staging chooser only: advance in the same document with the Firebase Auth
// instance that already passed the selector's server eligibility check.
// The opaque frame is still mounted only after the separate server state check.
import {connectOriginalSchoolPilot,originalPilotOrigin} from "./original-school-pilot.mjs";
import {loadOriginalFrame,schoolDeadline,loadSchoolEntryFrame} from "./school-frame-loader.mjs";
import {originalPilotBody,originalPilotCss} from "./original-pilot-page.mjs";
import {createStudentAccountClient} from "./student-account-client.mjs";
import {workspaceSchool} from "./workspace-selector.mjs";

export function prepareQuickSchoolEntry({auth,user,subscribe,features,signOutAccount,expectedRevision,doc=document,win=window,
  loadFrame=loadOriginalFrame,loadEntryFrame=loadFrame===loadOriginalFrame?loadSchoolEntryFrame:loadFrame,client,connect=connectOriginalSchoolPilot,now=Date.now}){
  if(win.location.origin!==originalPilotOrigin||auth.currentUser!==user||user?.emailVerified!==true)throw Error("pilot eligibility changed");
  const controller=new AbortController();
  const promise=schoolDeadline(active=>loadEntryFrame(undefined,()=>{},active,undefined,{authorizedStatic:true,staticOnly:true,expectedRevision}),14000,controller.signal);
  void promise.catch(()=>{});
  const preparedFrame={user,promise,controller};
  // Precheck enrollment in the same already-authorized chooser. Keep only
  // the fresh Boolean result in memory; discard all profile/attempt details.
  // Expiration, sign-out and all explicit denials are still checked.
  const accountClient=client??createStudentAccountClient(auth);
  let prechecked=schoolDeadline(active=>accountClient.state(active),10500,controller.signal)
    .then(value=>({enrolled:value.enrolled===true,checkedAt:now()}))
    .catch(error=>({error}));
  const quickClient={...accountClient,async state(signal){
    const pending=prechecked;prechecked=null;
    if(pending){
      const result=await pending;
      if(signal?.aborted||controller.signal.aborted||auth.currentUser!==user||user.emailVerified!==true)throw Object.assign(Error("session changed"),{code:"session_changed",status:401});
      if(result.error&&[401,403,404].includes(result.error.status))throw result.error;
      if(!result.error&&now()-result.checkedAt<=4000)return {enrolled:result.enrolled};
    }
    return accountClient.state(signal);
  }};
  let opened=false;
  const abandon=()=>controller.abort();
  win.addEventListener("pagehide",abandon,{once:true});
  function open(entryStartedAt=now()){
    if(opened||controller.signal.aborted||auth.currentUser!==user||!user.emailVerified||win.location.origin!==originalPilotOrigin)throw Error("pilot eligibility changed");
    opened=true;
    // Root's university application scripts have not been executed; replace
    // only its dormant markup/styles, not any authenticated account or storage.
    // The child has its own strict CSP and never shares the parent's origin.
    const container=doc.createElement("template");container.innerHTML=originalPilotBody;
    const style=doc.createElement("style");style.textContent=originalPilotCss;
    for(const node of doc.head.querySelectorAll('style,link[rel="stylesheet"]'))node.remove();
    doc.head.append(style);
    doc.body.replaceChildren(container.content);
    doc.body.className="";
    doc.body.removeAttribute("style");
    doc.documentElement.style.colorScheme="light";
    doc.title="MedStep — تجربة الطالب المدرسي";
    win.history.pushState({schoolQuickEntry:true},"",workspaceSchool);
    win.addEventListener("popstate",()=>win.location.reload(),{once:true});
    return connect({auth,subscribe,features,signOutAccount,expectedRevision,preparedFrame,preloadPublicFrame:true,
      entryStartedAt,authMilliseconds:0,doc,win,loadFrame,loadEntryFrame,client:quickClient});
  }
  return {open,abandon};
}
