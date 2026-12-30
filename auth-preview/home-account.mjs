import { initializeApp } from "firebase/app";
import { browserLocalPersistence, connectAuthEmulator, initializeAuth, onIdTokenChanged, getIdTokenResult, reload, signOut } from "firebase/auth";
import { EMULATOR_ORIGIN, PROJECT_ID, matchesAccountOrigin } from "./preview-config.mjs";
import { connectAccountMenu } from "./account-menu.mjs";

const staging = __MEDSTEP_STAGING__;
const embedded = document.documentElement.hasAttribute("data-account-study-home");

// This entry is a module, so the workspace markup has already been parsed.
// Keep account selection ahead of workspace execution, even on a cold cache.
const tools = new Map();
function once(key, factory) {
  if (!tools.has(key)) tools.set(key, factory().catch(error => {
    tools.delete(key);
    throw error;
  }));
  return tools.get(key);
}
function resource(url, css = false) {
  return once(url, () => new Promise((resolve, reject) => {
    const node = document.createElement(css ? "link" : "script");
    if (css) { node.rel = "stylesheet"; node.href = url; }
    else node.src = url;
    node.onload = () => resolve();
    node.onerror = () => { node.remove(); reject(new Error("Resource unavailable")); };
    document.head.append(node);
  }));
}
if (embedded) {
  const pdfBase = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
  const mathBase = "https://cdn.jsdelivr.net/npm/katex@0.16.22/dist/";
  window.MedStepTools = {
    pdf: () => once("pdf", async () => {
      resource(pdfBase + "pdf_viewer.min.css", true).catch(() => {});
      if (!window.pdfjsLib) {
        try {
          await resource(pdfBase + "pdf.min.js");
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = pdfBase + "pdf.worker.min.js";
        } catch {
          const url = "/study/pdf.mjs";
          const pdf = await import(url);
          pdf.GlobalWorkerOptions.workerSrc = "/study/pdf.worker.mjs";
          window.pdfjsLib = pdf;
        }
      }
      return window.pdfjsLib;
    }),
    ocr: () => resource("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js"),
    math: () => once("math", async () => {
      resource(mathBase + "katex.min.css", true).catch(() => {});
      await resource(mathBase + "katex.min.js");
      await resource(mathBase + "contrib/auto-render.min.js");
    })
  };
}
async function loadWorkspaceScripts() {
  const markers = document.querySelectorAll('script[type="application/x-medstep-workspace"]');
  // Parallel downloads with ordered execution for classic scripts.
  await Promise.all(Array.from(markers, marker => new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.async = false;
    script.src = marker.src;
    script.onload = resolve;
    script.onerror = reject;
    marker.replaceWith(script);
  })));
}

async function startHome() {
  if (!matchesAccountOrigin(location, staging)) {
    if (embedded) await loadWorkspaceScripts();
    return;
  }
  const app = initializeApp(staging?.firebase ?? { projectId: PROJECT_ID, apiKey: "demo-medstep-local-only" });
  const auth = initializeAuth(app, { persistence: browserLocalPersistence });
  if (!staging) connectAuthEmulator(auth, EMULATOR_ORIGIN, { disableWarnings: true });
  connectAccountMenu(auth, staging);
  if (!embedded) return;

  await auth.authStateReady();
  // Verification can become current on a different device (or after opening
  // the email link). Refresh a stale session before choosing local vs account data.
  let user = auth.currentUser;
  if (user && !user.emailVerified && navigator.onLine) {
    try { await reload(user); if (user.emailVerified) await user.getIdToken(true); } catch {}
    user = auth.currentUser;
  } else if (user?.emailVerified && navigator.onLine) {
    try { if (!(await getIdTokenResult(user)).claims.email_verified) await user.getIdToken(true); } catch {}
  }
  const uid = user?.emailVerified ? user.uid : undefined;
  const loading=document.getElementById("medstepUniversityLoading");
  const dismiss=()=>{if(loading)loading.hidden=true;};
  const exit=document.getElementById("medstepUniversityLogout");
  if(exit&&user){exit.hidden=false;exit.addEventListener("click",async()=>{try{await signOut(auth);location.replace("/");}catch{exit.disabled=false;}});}

  onIdTokenChanged(auth, current => {
    if ((current?.emailVerified ? current.uid : undefined) !== uid) location.replace("/");
  });

  // Only the authorized Staging pilot account can see the selector. Never
  // initialize university storage/scripts behind the chooser or school screen.
  if (staging?.production === false && staging.schoolOriginalInterfaceEnabled === true) {
    const selector = await import("../school-preview/workspace-selector.mjs");
    const chooser=selector.isWorkspaceChooser(location);
    if(!uid){
      if(chooser){dismiss();selector.showWorkspaceChooser(document,{signedIn:false});return;}
      if(new URLSearchParams(location.search).get("workspace")==="university"){location.replace("/account/?workspace=university");return;}
    }else if(await selector.mayChooseWorkspace({auth,user,staging})){
      if(chooser){
        dismiss();
        const dialog=selector.showWorkspaceChooser(document,{onSignOut:async()=>{await signOut(auth);location.replace("/");}});
        // The school entry HTML now carries its verified static frame itself.
        // Use a normal browser navigation, not the old two-stage JS download.
        // University startup and storage remain untouched.
        const schoolLink=dialog.querySelector(".workspace-school");
        if(schoolLink){
          schoolLink.href=selector.workspaceSchool+"?entry=school-refresh3";
          // Returning testers reuse only the exact digest-pinned static UI,
          // with the already initialized Auth instance. Cold/missing/corrupt
          // caches keep the dependable embedded navigation as the fallback.
          const revision=document.querySelector('meta[name="medstep-school-frame-revision"]')?.content;
          void import("../school-preview/school-frame-loader.mjs").then(async loader=>{
            const source=await loader.readCachedEmbeddedSchoolFrame(revision);
            if(!source||auth.currentUser!==user||!schoolLink.isConnected)return;
            schoolLink.href=selector.workspaceSchool+"fast/";
            const {prepareQuickSchoolEntry}=await import("../school-preview/quick-school-entry.mjs");
            const load=async()=>source;
            const quick=prepareQuickSchoolEntry({auth,user,subscribe:(_auth,fn)=>{let first=true;return onIdTokenChanged(auth,current=>{if(first||current!==user){first=false;fn(current);}});},features:{memory:staging.schoolKnowledgeMemoryEnabled===true,openMath:staging.schoolOpenMathAIEnabled===true},signOutAccount:()=>signOut(auth),expectedRevision:revision,loadFrame:load,loadEntryFrame:load});
            schoolLink.addEventListener("click",event=>{
              if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||auth.currentUser!==user)return;
              try{quick.open();event.preventDefault();}catch{/* Normal embedded navigation. */}
            },{once:true});
          }).catch(()=>{});
        }
        return;
      }
      selector.addWorkspaceSwitch();
    }
  }
  if (auth.currentUser !== user) { location.replace("/"); return; }
  const markStudyReady = uid ? (await import("./study-view.mjs")).attachAccountStudy(auth, user, staging, true) : null;
  await loadWorkspaceScripts();
  markStudyReady?.();
  dismiss();
  if (user && !uid) {
    const status = document.getElementById("studentStudyStatus");
    if (status) { status.hidden = false; status.textContent = "أكّد بريدك الإلكتروني لتفعيل مزامنة حسابك على جميع الأجهزة." ; }
  }
  const view = new URLSearchParams(location.search).get("view");
  if (view) window.showAppView(view);
  if (view === "quizzes" && uid) window.showQuizLanding();
  window.dispatchEvent(new Event("medstep-device-study-ready"));
}

startHome().catch(() => {
  const spinner=document.getElementById("medstepUniversitySpinner"),loadStatus=document.getElementById("medstepUniversityLoadStatus"),retry=document.getElementById("medstepUniversityRetry");
  if(spinner)spinner.hidden=true;
  if(loadStatus)loadStatus.textContent="تعذّر فتح القسم الجامعي.";
  if(retry){retry.hidden=false;retry.addEventListener("click",()=>location.reload());}
  const status = document.getElementById("studentStudyStatus");
  if (status) {
    status.hidden = false;
    status.textContent = "تعذّر تشغيل مساحة الدراسة. حدّث الصفحة للمحاولة مجددًا.";
  }
});
