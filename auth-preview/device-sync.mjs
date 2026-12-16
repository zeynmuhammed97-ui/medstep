import { getIdTokenResult } from "firebase/auth";

const migrationKey = "medstep_device_study_migration";
const pauseKey = "medstep_device_study_paused_";

export function connectDeviceSync(auth, staging) {
  const panel = document.getElementById("studentDeviceSync");
  const toggle = document.getElementById("studentDeviceSyncToggle");
  const status = document.getElementById("studentDeviceSyncStatus");
  if (!panel || !toggle || !status || !document.documentElement.hasAttribute("data-student-tools")) return;

  let user;
  let running;
  let retry;
  let delay = 5000;
  const waitsForWorkspace = document.body.classList.contains("student-study") ||
    document.documentElement.hasAttribute("data-account-study-home");
  let pageReady = !waitsForWorkspace && document.readyState === "complete";
  panel.hidden = false;

  function stop() {
    clearTimeout(retry);
    running?.abort();
    running = undefined;
  }

  function start() {
    if (!pageReady || !user?.emailVerified || !toggle.checked || running) return;
    if (!navigator.onLine) {
      status.textContent = "ستبدأ المزامنة عند عودة الاتصال.";
      return;
    }
    clearTimeout(retry);
    const account = user;
    const controller = new AbortController();
    const { signal } = controller;
    running = controller;

    async function synchronize() {
      signal.throwIfAborted();
      const token = await getIdTokenResult(account);
      signal.throwIfAborted();
      if (token.claims.email_verified !== true || auth.currentUser?.uid !== account.uid) return;

      const saved = JSON.parse(localStorage.getItem(migrationKey) || "null");
      if (saved && saved.uid !== account.uid) {
        status.textContent = "بيانات هذا الجهاز مرتبطة بحساب آخر.";
        return;
      }
      if (saved?.done) {
        status.textContent = saved.message;
        return;
      }
      localStorage.setItem(migrationKey, JSON.stringify({ uid: account.uid }));
      status.textContent = "جارٍ مزامنة بيانات هذا الجهاز…";
      const { copyDeviceStudy } = await import("./copy-device-study.mjs");
      const result = await copyDeviceStudy(auth, account, message => { status.textContent = message; }, signal, !staging);
      signal.throwIfAborted();
      if (result.failed.length) throw new Error("تعذّرت مزامنة بعض الملفات. ستُعاد المحاولة تلقائيًا.");
      const message = result.skipped || result.unavailable.length
        ? "تم نقل البيانات المتاحة. سجلات تعذّر نقلها: " + (result.skipped + result.unavailable.length) + "."
        : "بيانات هذا الجهاز محدثة في حسابك.";
      localStorage.setItem(migrationKey, JSON.stringify({ uid: account.uid, done: true, message }));
      status.textContent = message;
    }

    const work = navigator.locks
      ? navigator.locks.request(migrationKey, { signal }, synchronize)
      : synchronize();
    void work.catch(error => {
      if (signal.aborted) return;
      status.textContent = error.message || "تعذّرت المزامنة. ستُعاد المحاولة تلقائيًا.";
      retry = setTimeout(start, delay);
      delay = Math.min(delay * 2, 60000);
    }).finally(() => {
      if (running === controller) running = undefined;
    });
  }

  function ready() {
    pageReady = true;
    start();
  }
  window.addEventListener("medstep-device-study-ready", ready, { once: true });
  if (!waitsForWorkspace) window.addEventListener("load", ready, { once: true });
  window.addEventListener("online", start);
  window.addEventListener("storage", event => {
    if (user && event.key === pauseKey + user.uid) updatePause();
  });

  function updatePause() {
    toggle.checked = localStorage.getItem(pauseKey + user.uid) !== "1";
    if (toggle.checked) {
      status.textContent = "";
      start();
    } else {
      stop();
      status.textContent = "مزامنة بيانات هذا الجهاز متوقفة.";
    }
  }

  toggle.addEventListener("change", () => {
    if (!user?.emailVerified) return;
    localStorage.setItem(pauseKey + user.uid, toggle.checked ? "0" : "1");
    updatePause();
  });

  return {
    setUser(next) {
      if (user?.uid === next?.uid) return;
      stop();
      user = next?.emailVerified ? next : undefined;
      status.textContent = "";
      if (!user) return;
      delay = 5000;
      updatePause();
    }
  };
}
