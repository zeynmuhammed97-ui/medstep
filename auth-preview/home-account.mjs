import { initializeApp } from "firebase/app";
import { browserSessionPersistence, connectAuthEmulator, initializeAuth, onIdTokenChanged, getIdTokenResult, reload } from "firebase/auth";
import { EMULATOR_ORIGIN, PROJECT_ID, matchesAccountOrigin } from "./preview-config.mjs";
import { connectAccountMenu } from "./account-menu.mjs";

const staging = __MEDSTEP_STAGING__;
const embedded = document.documentElement.hasAttribute("data-account-study-home");

const dependenciesReady = new Promise(resolve => {
  if (document.readyState === "complete") resolve();
  else document.addEventListener("DOMContentLoaded", resolve, { once: true });
});

async function loadWorkspaceScripts() {
  await dependenciesReady;
  if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  for (const marker of document.querySelectorAll('script[type="application/x-medstep-workspace"]')) {
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = marker.src;
      script.onload = resolve;
      script.onerror = reject;
      marker.replaceWith(script);
    });
  }
}

async function startHome() {
  if (!matchesAccountOrigin(location, staging)) {
    if (embedded) await loadWorkspaceScripts();
    return;
  }
  const app = initializeApp(staging?.firebase ?? { projectId: PROJECT_ID, apiKey: "demo-medstep-local-only" });
  const auth = initializeAuth(app, { persistence: browserSessionPersistence });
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
  const markStudyReady = uid ? (await import("./study-view.mjs")).attachAccountStudy(auth, user, staging, true) : null;
  onIdTokenChanged(auth, current => {
    if ((current?.emailVerified ? current.uid : undefined) !== uid) location.replace("/");
  });

  await loadWorkspaceScripts();
  markStudyReady?.();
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
  const status = document.getElementById("studentStudyStatus");
  if (status) {
    status.hidden = false;
    status.textContent = "تعذّر تشغيل مساحة الدراسة. حدّث الصفحة للمحاولة مجددًا.";
  }
});
