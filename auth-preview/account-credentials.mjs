import {
  createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut
} from "firebase/auth";

export const credentialHeadings = {
  login: "تسجيل الدخول",
  signup: "إنشاء حساب طالب",
  resetRequest: "استعادة كلمة المرور",
  verify: "تأكيد البريد الإلكتروني"
};

export function showPassword(field, visible) {
  field.type = visible ? "text" : "password";
  const toggle = field.ownerDocument.getElementById(field.id + "Toggle");
  toggle.setAttribute("aria-label", visible ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
  toggle.setAttribute("aria-pressed", String(visible));
}

export function bindPasswordToggle(field) {
  const toggle = field.ownerDocument.getElementById(field.id + "Toggle");
  toggle.addEventListener("click", () => showPassword(field, field.type === "password"));
}

export function configureCredentials(root, next) {
  const element = id => root.querySelector("#" + id);
  const emailInput = element("accountEmail");
  const passwordInput = element("accountPassword");
  const submitLabel = element("credentialsSubmitLabel");
  const reset = next === "resetRequest";
  const signup = next === "signup";
  submitLabel.textContent = reset ? "إرسال رابط الاستعادة" : signup ? "إنشاء الحساب" : "تسجيل الدخول";
  element("showSignup").hidden = next !== "login";
  element("showResetRequest").hidden = next !== "login";
  element("showLogin").hidden = next === "login";
  element("passwordField").hidden = reset;
  element("passwordHint").hidden = !signup;
  emailInput.autocomplete = reset ? "email" : "username";
  passwordInput.required = !reset;
  passwordInput.disabled = reset;
  passwordInput.autocomplete = signup ? "new-password" : "current-password";
  passwordInput.minLength = signup ? 12 : 0;
  showPassword(passwordInput, false);
  passwordInput.value = "";
}

export function authError(error) {
  switch (error?.code) {
    case "auth/email-already-in-use":
      return "تعذّر إنشاء الحساب بهذا البريد. جرّب تسجيل الدخول أو استعادة كلمة المرور.";
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "تعذّر تسجيل الدخول بهذه البيانات. إذا كنت تستخدم حساب النسخة التجريبية، فحساب الموقع الأساسي منفصل. لاستعادة الدخول اختر «نسيت كلمة المرور».";
    case "auth/user-disabled":
      return "تعذّر تسجيل الدخول لأن الحساب موقوف. تواصل مع إدارة MedStep.";
    case "auth/operation-not-allowed":
    case "auth/invalid-api-key":
    case "auth/unauthorized-domain":
    case "auth/unauthorized-continue-uri":
    case "auth/app-not-authorized":
      return "تعذّر الاتصال بسبب إعدادات خدمة الحسابات. تواصل مع إدارة MedStep.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return "اختر كلمة مرور أطول تتوافق مع المتطلبات.";
    case "auth/expired-action-code":
    case "auth/invalid-action-code":
      return "الرابط غير صالح أو انتهت صلاحيته. اطلب رابطًا جديدًا من صفحة الحساب.";
    case "auth/too-many-requests":
      return "تم إرسال عدة طلبات. انتظر قليلًا قبل إعادة المحاولة.";
    case "auth/network-request-failed":
      return "تعذّر الاتصال بخدمة الحساب. حاول مرة أخرى.";
    default:
      return "تعذّر إكمال العملية. حاول مرة أخرى.";
  }
}

export function createAccountRequest(root, setMessage) {
  let busy = false;
  const element = id => root.querySelector("#" + id);
  const credentials = element("credentialsPanel");
  const submitLabel = element("credentialsSubmitLabel");

  async function run(action, progress) {
    if (busy) return;
    busy = true;
    setMessage();
    const label = submitLabel.textContent;
    if (progress) {
      credentials.setAttribute("aria-busy", "true");
      submitLabel.textContent = progress;
    }
    const buttons = [...root.querySelectorAll("button:not(:disabled)")];
    for (const button of buttons) button.disabled = true;
    try {
      await action();
    } catch (error) {
      setMessage(authError(error), true);
    } finally {
      busy = false;
      if (progress) {
        credentials.removeAttribute("aria-busy");
        if (submitLabel.textContent === progress) submitLabel.textContent = label;
      }
      for (const button of buttons) button.disabled = false;
    }
  }

  return { run, isBusy: () => busy };
}

const testEmail = /^[^@]+@example\.test$/i;

export function bindCredentials({ root, getAuth, getScreen, showScreen, showSession, setMessage, request, staging, cloudTest }) {
  const element = id => root.querySelector("#" + id);
  const credentials = element("credentialsPanel");
  const emailInput = element("accountEmail");
  const passwordInput = element("accountPassword");
  const { run, isBusy } = request;
  const usesRealEmail = Boolean(cloudTest || staging);
  const emailActionSettings = staging ? { url: staging.origin + "/account/" } : undefined;
  const resetRequested = usesRealEmail
    ? "إذا كان البريد مرتبطًا بحساب، راجع صندوق الوارد لفتح رابط الاستعادة."
    : "إذا كان البريد مرتبطًا بحساب، يمكنك استخدام رابط الاستعادة التجريبي.";

  // Remove direction marks introduced by RTL copy/paste before native email validation.
  const cleanEmail = () => {
    const clean = emailInput.value.replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/gu, "").trim();
    if (clean !== emailInput.value) emailInput.value = clean;
  };
  emailInput.addEventListener("input", cleanEmail);
  emailInput.addEventListener("change", cleanEmail);
  bindPasswordToggle(passwordInput);

  function showCredentials(next) {
    if (isBusy()) return;
    setMessage();
    showScreen(next, true);
  }

  credentials.addEventListener("submit", event => {
    event.preventDefault();
    const email = emailInput.value.trim().toLowerCase();
    if (!staging && (cloudTest ? email !== cloudTest.inbox : !testEmail.test(email))) {
      setMessage(cloudTest ? "استخدم صندوق البريد المحدد لهذه التجربة." : "استخدم بريدًا تجريبيًا ينتهي بـ example.test.", true);
      emailInput.focus();
      return;
    }

    const screen = getScreen();
    const password = passwordInput.value;
    if (screen === "signup" && password.length < 12) {
      setMessage("استخدم 12 حرفًا أو رمزًا على الأقل.", true);
      passwordInput.focus();
      return;
    }

    const progress = {
      login: "جارٍ تسجيل الدخول…",
      signup: "جارٍ إنشاء الحساب…",
      resetRequest: "جارٍ إرسال الرابط…"
    }[screen];
    void run(async () => {
      showPassword(passwordInput, false);
      if (screen === "resetRequest") {
        try {
          await sendPasswordResetEmail(getAuth(), email, emailActionSettings);
        } catch (error) {
          if (error?.code !== "auth/user-not-found") throw error;
        }
        setMessage(staging?.production ? resetRequested + " استخدم أحدث رسالة من noreply@medstep-production.firebaseapp.com ثم سجّل الدخول بكلمة المرور الجديدة." : resetRequested);
        return;
      }
      if (screen === "signup") {
        const { user } = await createUserWithEmailAndPassword(getAuth(), email, password);
        await showSession({ focus: true });
        passwordInput.value = "";
        try {
          await sendEmailVerification(user, emailActionSettings);
          setMessage(usesRealEmail ? "أُنشئ الحساب. راجع صندوق الوارد لفتح رابط التأكيد." : "أُنشئ الحساب وجرى تجهيز رابط التأكيد في بيئة الاختبار.");
        } catch {
          setMessage("أُنشئ الحساب. تعذّر تجهيز الرابط، ويمكنك إعادة إرساله من هنا.", true);
        }
        return;
      }

      await signInWithEmailAndPassword(getAuth(), email, password);
      passwordInput.value = "";
      await showSession({ focus: true });
    }, progress);
  });

  element("showSignup").addEventListener("click", () => showCredentials("signup"));
  element("showLogin").addEventListener("click", () => showCredentials("login"));
  element("showResetRequest").addEventListener("click", () => showCredentials("resetRequest"));

  element("refreshVerification").addEventListener("click", () => void run(async () => {
    if (!await showSession({ refresh: true, focus: true })) {
      setMessage("بريدك بانتظار التأكيد. افتح الرابط ثم حاول مجددًا.");
    }
  }));

  element("resendVerification").addEventListener("click", () => void run(async () => {
    if (!getAuth().currentUser || await showSession({ refresh: true })) return;
    await sendEmailVerification(getAuth().currentUser, emailActionSettings);
    setMessage(usesRealEmail ? "أُرسل رابط تأكيد جديد إلى بريدك الإلكتروني." : "تم تجهيز رابط تأكيد جديد في بيئة الاختبار.");
  }));

  for (const button of root.querySelectorAll("[data-sign-out]")) {
    button.addEventListener("click", () => void run(async () => {
      await signOut(getAuth());
      emailInput.value = "";
      showScreen("login", true);
      setMessage("تم تسجيل الخروج.");
    }));
  }
}
