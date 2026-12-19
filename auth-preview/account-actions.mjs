import {
  EmailAuthProvider, reauthenticateWithCredential, sendPasswordResetEmail, signOut, updatePassword, updateProfile, verifyBeforeUpdateEmail
} from "firebase/auth";

const titles = {
  name: "تعديل الاسم", email: "تعديل البريد الإلكتروني", password: "تعديل كلمة المرور",
  library: "مكتبتي الدراسية", logout: "تسجيل الخروج"
};
const studyViews = { cards: "cards", lectures: "lectures", quizzes: "quizzes", results: "stats", studyPlans: "planner" };

function errorMessage(error) {
  switch (error?.code) {
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/wrong-password":
      return "كلمة المرور الحالية غير صحيحة.";
    case "auth/email-already-in-use":
    case "auth/invalid-email":
      return "تعذّر استخدام هذا البريد. تحقّق من العنوان أو جرّب بريدًا آخر.";
    case "auth/weak-password":
    case "auth/password-does-not-meet-requirements":
      return "اختر كلمة مرور تتوافق مع متطلبات الحساب.";
    case "auth/too-many-requests":
      return "انتظر قليلًا قبل المحاولة من جديد.";
    case "auth/network-request-failed":
      return "تعذّر الاتصال. حاول مرة أخرى.";
    default:
      return "تعذّر إكمال العملية. حاول مرة أخرى.";
  }
}

export function connectAccountActions({ auth, staging, profile, onSaved }) {
  const dialog = document.getElementById("studentAccountActionDialog");
  const title = document.getElementById("studentAccountActionTitle");
  const status = document.getElementById("studentAccountActionStatus");
  const source = profile.querySelector(".student-account-actions");
  const panels = [...dialog.querySelectorAll("[data-account-panel]")];
  const library = dialog.querySelector('[data-account-panel="library"]');
  const libraryStatus = document.getElementById("studentAccountLibraryStatus");
  const items = document.getElementById("studentAccountLibraryItems");
  const openLibrary = document.getElementById("studentAccountLibraryOpen");
  const categoryButtons = [...library.querySelectorAll("[data-study-category]")];
  const embeddedStudy = document.documentElement.hasAttribute("data-account-study-home");
  if (embeddedStudy) openLibrary.addEventListener("click", event => {
    if (!window.MedStepStudyPreview?.active || !window.showAppView || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const view = new URL(openLibrary.href).searchParams.get("view");
    close(true);
    window.showAppView(view);
    if (view === "quizzes") window.showQuizLanding();
  });
  const emailSettings = staging ? { url: staging.origin + "/account/" } : undefined;
  let opener;
  let pending = false;
  let operation = 0;
  let libraryLoad = 0;

  function setStatus(message, error = false) {
    status.textContent = message;
    status.toggleAttribute("data-error", error);
  }

  function clear() {
    ++operation;
    ++libraryLoad;
    pending = false;
    setStatus("");
    libraryStatus.textContent = "";
    items.replaceChildren();
    for (const button of dialog.querySelectorAll("button")) button.disabled = false;
    for (const form of dialog.querySelectorAll("form")) form.reset();
  }

  function close(force = false) {
    if (pending && !force) return;
    if (!dialog.open) return;
    const focus = opener;
    opener = null;
    clear();
    dialog.close();
    if (profile.open) focus?.focus();
  }

  async function showLibrary(button) {
    const user = auth.currentUser;
    const load = ++libraryLoad;
    const category = button.dataset.studyCategory;
    for (const choice of categoryButtons) choice.setAttribute("aria-pressed", String(choice === button));
    openLibrary.textContent = "فتح قسم " + button.textContent;
    openLibrary.href = (embeddedStudy ? "/" : "/study/") +
      "?view=" + studyViews[category];
    items.replaceChildren();
    libraryStatus.textContent = "جارٍ تحميل القسم…";
    try {
      const { loadLibraryPreview } = await import("./account-library.mjs");
      if (load !== libraryLoad || !dialog.open || auth.currentUser !== user || !user?.emailVerified) return;
      const titles = await loadLibraryPreview(auth, user, category, !staging);
      if (load !== libraryLoad || !dialog.open || auth.currentUser !== user) return;
      for (const text of titles) {
        const item = document.createElement("li");
        item.setAttribute("dir", "auto");
        item.textContent = text;
        items.append(item);
      }
      libraryStatus.textContent = titles.length ? "" : "ما في عناصر ظاهرة في هالقسم حاليًا.";
    } catch {
      if (load === libraryLoad && dialog.open) libraryStatus.textContent = "تعذّر تحميل القسم. جرّب فتحه من الزر أدناه.";
    }
  }

  source.addEventListener("click", event => {
    const button = event.target.closest("[data-account-action]");
    const user = auth.currentUser;
    if (!button || !user || dialog.open) return;
    const action = button.dataset.accountAction;
    if (action !== "logout" && !user.emailVerified) return;
    opener = button;
    clear();
    title.textContent = titles[action];
    for (const panel of panels) panel.hidden = panel.dataset.accountPanel !== action;
    if (action === "name") document.getElementById("studentNewName").value = user.displayName ?? "";
    dialog.showModal();
    dialog.querySelector("[data-account-panel]:not([hidden]) input")?.focus();
    if (action === "library") void showLibrary(categoryButtons[0]);
  });

  openLibrary.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        !window.MedStepStudyPreview?.active || typeof window.showAppView !== "function") return;
    event.preventDefault();
    const category = categoryButtons.find(button => button.getAttribute("aria-pressed") === "true").dataset.studyCategory;
    const view = studyViews[category];
    close();
    profile.querySelector("#studentAccountClose").click();
    window.showAppView(view);
    if (view === "quizzes") window.showQuizLanding();
  });

  dialog.addEventListener("click", event => {
    if (event.target === dialog || event.target.closest("[data-dismiss-account-action]")) close();
    const button = event.target.closest("[data-study-category]");
    if (button) void showLibrary(button);
  });
  dialog.addEventListener("keydown", event => {
    if (event.key === "Escape") event.stopPropagation();
  });
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    close();
  });

  async function run(user, action) {
    if (pending || !dialog.open || !user) return;
    const current = ++operation;
    const active = () => operation === current && dialog.open && auth.currentUser === user;
    pending = true;
    setStatus("جارٍ تنفيذ الطلب…");
    for (const button of dialog.querySelectorAll("button")) button.disabled = true;
    try {
      await action(active);
    } catch (error) {
      if (active()) setStatus(errorMessage(error), true);
    } finally {
      if (operation === current) {
        pending = false;
        for (const button of dialog.querySelectorAll("button")) button.disabled = false;
      }
    }
  }

  dialog.addEventListener("submit", event => {
    event.preventDefault();
    const form = event.target;
    const user = auth.currentUser;
    const type = form.dataset.accountPanel;
    if (!user || pending || (type !== "logout" && !user.emailVerified)) return;
    const values = new FormData(form);
    if (type === "name") {
      const name = values.get("displayName").trim();
      if (name.length > 80) return;
      void run(user, async active => {
        if (name !== (user.displayName ?? "")) await updateProfile(user, { displayName: name || null });
        if (active()) {
          close(true);
          onSaved("تم حفظ الاسم.");
        }
      });
    } else if (type === "logout") {
      void run(user, async () => {
        await signOut(auth);
        close(true);
        if (document.body.classList.contains("student-study")) location.replace("/");
      });
    } else if (type === "email" || type === "password") {
      const email = values.get("email")?.trim().toLowerCase();
      const password = values.get("newPassword");
      if (type === "email" && (email === user.email?.toLowerCase() || (!staging && !email?.endsWith("@example.test")))) {
        setStatus(email === user.email?.toLowerCase() ? "أدخل عنوانًا مختلفًا عن بريدك الحالي." : "استخدم بريدًا تجريبيًا ينتهي بـ example.test.", true);
        return;
      }
      if (type === "password" && password !== values.get("confirmPassword")) {
        setStatus("كلمتا المرور الجديدتان غير متطابقتين.", true);
        return;
      }
      void run(user, async active => {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, values.get("currentPassword")));
        if (!active()) return;
        if (type === "email") {
          await verifyBeforeUpdateEmail(user, email, emailSettings);
          if (active()) setStatus("أرسلنا رابط تأكيد للبريد الجديد. افتحه لإتمام التغيير.");
        } else {
          await updatePassword(user, password);
          if (active()) {
            close(true);
            onSaved("تم تغيير كلمة المرور.");
          }
        }
      });
      for (const field of form.querySelectorAll('input[type="password"]')) field.value = "";
    }
  });

  dialog.querySelector(".student-account-reset").addEventListener("click", () => {
    const user = auth.currentUser;
    if (!user?.emailVerified || !user.email) return;
    void run(user, async active => {
      await sendPasswordResetEmail(auth, user.email, emailSettings);
      if (active()) setStatus("أرسلنا رابط استعادة كلمة المرور إلى بريدك المسجّل.");
    });
  });

  return { dialog, close: () => close(true) };
}
