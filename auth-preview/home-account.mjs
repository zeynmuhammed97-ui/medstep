import { initializeApp } from "firebase/app";
import { browserSessionPersistence, connectAuthEmulator, initializeAuth, onAuthStateChanged } from "firebase/auth";
import { EMULATOR_ORIGIN, PROJECT_ID, matchesAccountOrigin } from "./preview-config.mjs";
import { connectAccountMenu } from "./account-menu.mjs";

const staging = __MEDSTEP_STAGING__;
if (matchesAccountOrigin(location, staging)) {
  const app = initializeApp(staging?.firebase ?? { projectId: PROJECT_ID, apiKey: "demo-medstep-local-only" });
  const auth = initializeAuth(app, { persistence: browserSessionPersistence });
  if (!staging) connectAuthEmulator(auth, EMULATOR_ORIGIN, { disableWarnings: true });
  connectAccountMenu(auth, staging);
  if (document.documentElement.hasAttribute("data-student-tools")) {
    const studyViews = new Set(["lectures", "cards", "quizzes", "stats", "planner"]);
    window.MedStepOpenAccountStudy = view => {
      if (!auth.currentUser?.emailVerified || !studyViews.has(view)) return false;
      location.assign("/study/?view=" + view);
      return true;
    };
    onAuthStateChanged(auth, user => {
      if (!user?.emailVerified) return;
      const view = document.querySelector(".main-nav-btn.active[data-view]")?.dataset.view;
      window.MedStepOpenAccountStudy(view);
    });
  }
}
