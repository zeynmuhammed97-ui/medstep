import { initializeApp } from "firebase/app";
import {
  applyActionCode,
  browserLocalPersistence,
  checkActionCode,
  confirmPasswordReset,
  connectAuthEmulator,
  getIdTokenResult,
  initializeAuth,
  reload,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
  verifyPasswordResetCode
} from "firebase/auth";
import { EMULATOR_ORIGIN, PROJECT_ID, matchesAccountOrigin } from "./preview-config.mjs";
import { applyAccountAppearance } from "./account-appearance.mjs";
import { authError, bindCredentials, bindPasswordToggle, configureCredentials, createAccountRequest, credentialHeadings, showPassword } from "./account-credentials.mjs";

applyAccountAppearance();

const element = id => document.getElementById(id);
const title = element("accountTitle");
const status = element("accountStatus");
const newPassword = element("newPassword");
const profileForm = element("profileForm");
const displayName = element("profileDisplayName");
const profileStatus = element("profileStatus");
const cloudTest = __MEDSTEP_CLOUD_TEST__;
const staging = __MEDSTEP_STAGING__;
const usesRealEmail = Boolean(cloudTest || staging);
const emailActionSettings = staging ? { url: staging.origin + "/account/" } : undefined;
const accountRoot = document.querySelector(".account-card");
const request = createAccountRequest(accountRoot, setMessage);
const { run } = request;
const screens = {
  loading: ["loadingPanel", "حساب الطالب"],
  login: ["credentialsPanel", credentialHeadings.login],
  signup: ["credentialsPanel", credentialHeadings.signup],
  resetRequest: ["credentialsPanel", credentialHeadings.resetRequest],
  verify: ["verifyPanel", credentialHeadings.verify],
  verified: ["verifiedPanel", "ملفي الشخصي"],
  verifyLink: ["verifyLinkPanel", "تأكيد البريد الإلكتروني"],
  resetPassword: ["resetPasswordPanel", "اختر كلمة مرور جديدة"],
  linkResult: ["linkResultPanel", "حساب الطالب"]
};

let auth;
let privateStudy;
let screen = "loading";
let actionCode;
let resetEmail;
let emailChange = false;

function setMessage(message = "", error = false) {
  status.textContent = message;
  status.toggleAttribute("data-error", error);
}

bindPasswordToggle(newPassword);
bindCredentials({
  root: accountRoot, getAuth: () => auth, getScreen: () => screen, showScreen, showSession, setMessage, request, staging, cloudTest
});

function showScreen(next, focus = false) {
  screen = next;
  if (next !== "verified") {
    privateStudy?.hide();
    displayName.value = "";
    element("profileName").textContent = "طالب MedStep";
    element("verifiedEmail").textContent = "";
    profileStatus.textContent = "";
    element("accountSecurityStatus").textContent = "";
  }
  document.body.classList.toggle("has-student-profile", next === "verified");
  element("accountPreviewNote").hidden = next === "verified";
  const [panel, heading] = screens[next];
  for (const id of new Set(Object.values(screens).map(([id]) => id))) {
    element(id).hidden = id !== panel;
  }
  title.textContent = heading;

  if (panel === "credentialsPanel") configureCredentials(accountRoot, next);
  if (focus) title.focus();
}

async function showSession({ refresh = false, focus = false } = {}) {
  const user = auth.currentUser;
  if (!user) {
    showScreen("login", focus);
    return false;
  }
  if (refresh) await reload(user);
  if (auth.currentUser !== user) return false;
  const claims = user.emailVerified ? (await getIdTokenResult(user, refresh)).claims : {};
  if (auth.currentUser !== user) return false;
  const verified = user.emailVerified && claims.email_verified === true;
  element("openLibraryAdmin").hidden = usesRealEmail || !verified || claims.medstepPublisher !== true;
  element(verified ? "verifiedEmail" : "pendingEmail").textContent = user.email;
  showScreen(verified ? "verified" : "verify", focus);
  if (verified) {
    // A fixed, Staging-only invitation from the chooser. No arbitrary URL,
    // no new identity system, no client-selected authorization role.
    const workspace=new URLSearchParams(location.search).get("workspace");
    if(staging?.production===false&&staging.schoolOriginalInterfaceEnabled===true&&location.pathname==="/account/"&&["school","university"].includes(workspace)){
      location.replace(workspace==="school"?"/school-original-preview/":"/?workspace=university");
      return true;
    }
    renderProfile(user);
    if (!cloudTest) {
      element("openStudentStudy").hidden = false;
      void import("./private-study.mjs").then(({ createPrivateStudy }) => {
        if (auth.currentUser !== user || screen !== "verified") return;
        privateStudy ??= createPrivateStudy(auth, !staging);
        privateStudy.show(user);
      }).catch(() => {
        if (auth.currentUser === user && screen === "verified") {
          setMessage("تعذّر تحميل أدوات المزامنة. أعد تحميل الصفحة للمحاولة.", true);
        }
      });
    }
    if (staging?.libraryEnabled) {
      void user.getIdToken().then(token => fetch("/admin/api/lectures", {
        method: "HEAD", headers: { Authorization: "Bearer " + token }, cache: "no-store"
      })).then(response => {
        if (auth.currentUser === user && screen === "verified" && response.status === 204) {
          element("openLibraryAdmin").hidden = false;
        }
      }).catch(() => {});
    }
  }
  return verified;
}

function renderProfile(user) {
  displayName.value = user.displayName ?? "";
  element("profileName").textContent = user.displayName || "طالب MedStep";
}

profileForm.addEventListener("submit", event => {
  event.preventDefault();
  const user = auth?.currentUser;
  if (screen !== "verified" || !user) return;
  const name = displayName.value.trim();
  if (name.length > displayName.maxLength) return;
  void run(async () => {
    profileStatus.textContent = "";
    if (name !== (user.displayName ?? "")) {
      await updateProfile(user, { displayName: name || null });
    }
    if (auth.currentUser === user && screen === "verified") {
      renderProfile(user);
      profileStatus.textContent = "تم حفظ الاسم.";
    }
  });
});

element("accountPasswordReset").addEventListener("click", () => {
  const user = auth?.currentUser;
  if (screen !== "verified" || !user?.email) return;
  const securityStatus = element("accountSecurityStatus");
  void run(async () => {
    securityStatus.textContent = "";
    await sendPasswordResetEmail(auth, user.email, emailActionSettings);
    if (auth.currentUser === user && screen === "verified") {
      securityStatus.textContent = "تم إرسال رابط تغيير كلمة المرور إلى بريدك المسجّل.";
    }
  });
});

element("applyVerification").addEventListener("click", () => void run(async () => {
  await applyActionCode(auth, actionCode);
  actionCode = undefined;
  if (emailChange && auth.currentUser) {
    // The old sign-in token can be revoked when the email changes.
    await reload(auth.currentUser).catch(() => {});
  }
  showScreen("linkResult", true);
  setMessage(emailChange
    ? "تم تغيير البريد الإلكتروني. استخدم بريدك الجديد عند تسجيل الدخول."
    : "تم تأكيد البريد الإلكتروني. ارجع إلى الحساب لمتابعة الدخول.");
}));

element("resetPasswordPanel").addEventListener("submit", event => {
  event.preventDefault();
  const password = newPassword.value;
  if (password.length < 12) {
    setMessage("استخدم 12 حرفًا أو رمزًا على الأقل.", true);
    newPassword.focus();
    return;
  }
  void run(async () => {
    showPassword(newPassword, false);
    await confirmPasswordReset(auth, actionCode, password);
    newPassword.value = "";
    actionCode = undefined;
    if (auth.currentUser?.email === resetEmail) await signOut(auth);
    showScreen("linkResult", true);
    setMessage("تم تغيير كلمة المرور. يمكنك تسجيل الدخول بالكلمة الجديدة.");
  });
});

async function start() {
  if (!matchesAccountOrigin(location, staging)) {
    throw new Error("Account preview is unavailable on this origin");
  }
  const config = (staging ?? cloudTest)?.firebase ?? { projectId: PROJECT_ID, apiKey: "demo-medstep-local-only" };
  auth = initializeAuth(initializeApp(config), {
    persistence: browserLocalPersistence
  });
  if (staging && !staging.production) {
    element("accountPreviewNote").textContent = "نسخة تجريبية متصلة بخدمات فعلية. استخدم بيانات اختبار وكلمة مرور مخصّصة لهذه النسخة.";
  } else if (cloudTest) {
    element("accountPreviewNote").textContent = "اختبار إرسال البريد. استخدم البريد المحدد للتجربة وكلمة مرور مخصّصة لهذا الحساب.";
  }
  if (!usesRealEmail) connectAuthEmulator(auth, EMULATOR_ORIGIN, { disableWarnings: true });
  auth.languageCode = "ar";
  await auth.authStateReady();

  const actionPath = staging ? "/account/action/" : "/account/action";
  if (location.pathname !== actionPath) {
    if (location.hash === "#recover" && !auth.currentUser) {
      showScreen("resetRequest", true);
      if (staging?.production) setMessage("استعادة حساب MedStep الأساسي. استخدم بريد حسابك الأساسي، فحساب التجربة منفصل.");
      return;
    }
    await showSession({ refresh: true });
    if (screen === "verified" && ["#profileForm", "#accountSecurity"].includes(location.hash)) {
      element(location.hash.slice(1)).scrollIntoView({ block: "start" });
    }
    return;
  }

  const params = new URLSearchParams(location.search);
  const mode = params.get("mode");
  actionCode = params.get("oobCode");
  history.replaceState(null, "", actionPath);

  if (actionCode && (mode === "verifyEmail" || mode === "verifyAndChangeEmail")) {
    if (mode === "verifyAndChangeEmail") {
      const action = await checkActionCode(auth, actionCode);
      if (action.operation !== "VERIFY_AND_CHANGE_EMAIL") throw new Error("Unexpected email action");
      emailChange = true;
      element("verifyLinkDescription").textContent = "أكّد تغيير البريد الإلكتروني إلى " + action.data.email + ".";
      element("applyVerification").textContent = "تأكيد تغيير البريد";
    }
    showScreen("verifyLink");
  } else if (actionCode && mode === "resetPassword") {
    resetEmail = await verifyPasswordResetCode(auth, actionCode);
    showScreen("resetPassword");
  } else {
    showScreen("linkResult");
    setMessage("هذا الرابط غير صالح. اطلب رابطًا جديدًا من صفحة الحساب.", true);
  }
}

start().catch(error => {
  showScreen("linkResult");
  setMessage(authError(error), true);
});
