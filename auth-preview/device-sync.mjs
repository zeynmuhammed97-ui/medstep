import { getIdTokenResult } from "firebase/auth";

const migrationKey = "medstep_device_study_migration";
const pauseKey = "medstep_device_study_paused_";
const changeEvent = "medstep-device-sync-change";

export function isDeviceSyncPaused(uid) {
  return localStorage.getItem(pauseKey + uid) === "1";
}

export function watchDeviceSync(uid, onChange, signal) {
  const update = () => onChange(isDeviceSyncPaused(uid));
  window.addEventListener(changeEvent, event => {
    if (event.detail === uid) update();
  }, { signal });
  window.addEventListener("storage", event => {
    if (event.key === pauseKey + uid || event.key === null) update();
  }, { signal });
  update();
}

export function connectDeviceSync(auth, staging) {
  const panel = document.getElementById("studentDeviceSync");
  const toggle = document.getElementById("studentDeviceSyncToggle");
  const status = document.getElementById("studentDeviceSyncStatus");
  if (!panel || !toggle || !status || !document.documentElement.hasAttribute("data-account-study-home")) return;

  let user;
  let preference;
  let running;
  let retry;
  let delay = 5000;
  const waitsForWorkspace = document.body.classList.contains("student-study") ||
    document.documentElement.hasAttribute("data-account-study-home");
  let pageReady = !waitsForWorkspace && document.readyState === "complete";

  function stop() {
    clearTimeout(retry);
    running?.abort();
    running = undefined;
  }

  function start() {
    if (!pageReady || !user?.emailVerified || isDeviceSyncPaused(user.uid) || running) return;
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
      if (result.failed.length) {
        const { name, reason } = result.failed[0];
        throw new Error("تعذّرت مزامنة «" + name + "». " + reason + " ستُعاد المحاولة تلقائيًا.");
      }
      const message = result.skipped || result.unavailable.length
        ? "تم نقل البيانات المتاحة. سجلات تعذّر نقلها: " + (result.skipped + result.unavailable.length) + "."
        : "تم نقل بيانات الدراسة السابقة إلى حسابك.";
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
  toggle.addEventListener("change", () => {
    if (!user?.emailVerified) return;
    try {
      localStorage.setItem(pauseKey + user.uid, toggle.checked ? "0" : "1");
    } catch {
      toggle.checked = !toggle.checked;
      status.textContent = "تعذّر حفظ إعداد المزامنة على هذا الجهاز.";
      return;
    }
    window.dispatchEvent(new CustomEvent(changeEvent, { detail: user.uid }));
  });

  return {
    setUser(next) {
      if (user?.uid === next?.uid) return;
      stop();
      preference?.abort();
      user = next?.emailVerified ? next : undefined;
      panel.hidden = !user;
      status.textContent = "";
      if (!user) return;
      delay = 5000;
      preference = new AbortController();
      watchDeviceSync(user.uid, paused => {
        toggle.checked = !paused;
        if (paused) {
          stop();
          status.textContent = "تنتظر ملفات المحاضرات الجديدة استئناف المزامنة. استأنفها لحفظ تغييرات الدراسة الأخرى.";
        } else {
          status.textContent = "تعمل المزامنة تلقائيًا عند الاتصال بالإنترنت.";
          start();
        }
      }, preference.signal);
    }
  };
}
