import { getIdTokenResult } from "firebase/auth";

const migrationKey = "medstep_device_study_migration";
const migrationVersion = 2;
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

  const migrationNotice = document.getElementById("studentMigrationNotice");
  function showStatus(message, visible = false) {
    status.textContent = message;
    if (migrationNotice) { migrationNotice.textContent = message; migrationNotice.hidden = !visible; }
  }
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
      let token = await getIdTokenResult(account);
      if (token.claims.email_verified !== true) token = await getIdTokenResult(account, true);
      signal.throwIfAborted();
      if (token.claims.email_verified !== true || auth.currentUser?.uid !== account.uid) return;

      let saved;
      try { saved = JSON.parse(localStorage.getItem(migrationKey) || "null"); } catch {
        showStatus("تعذّر التحقق من ملكية بيانات الجهاز القديمة؛ لم تُنقل لحماية خصوصيتها.", true);
        return;
      }
      if (saved && saved.uid !== account.uid) {
        showStatus("بيانات هذا الجهاز مرتبطة بحساب آخر.", true);
        return;
      }
      if (saved?.done && saved.version === migrationVersion) {
        showStatus(saved.message);
        return;
      }
      // Never replay old non-lecture records after a successful migration; some
      // may have been deliberately deleted in the account since then.
      const repairLecturesOnly = saved?.done === true || saved?.repairLecturesOnly === true;
      localStorage.setItem(migrationKey, JSON.stringify({ uid: account.uid, repairLecturesOnly }));
      showStatus("جارٍ مزامنة بيانات هذا الجهاز…", true);
      const { copyDeviceStudy } = await import("./copy-device-study.mjs");
      const result = await copyDeviceStudy(auth, account, message => { showStatus(message, true); }, signal, !staging, { repairLecturesOnly });
      signal.throwIfAborted();
      if (result.failed.length) {
        const { name, reason } = result.failed[0];
        throw new Error("تعذّرت مزامنة «" + name + "». " + reason + " ستُعاد المحاولة تلقائيًا.");
      }
      const message = result.skipped || result.unavailable.length
        ? "تم نقل البيانات المتاحة. سجلات تعذّر نقلها: " + (result.skipped + result.unavailable.length) + "." +
          (result.unavailable.length ? " ملفات تحتاج النسخة الأصلية: " + result.unavailable.slice(0, 3).join("، ") : "")
        : "تم نقل بيانات الدراسة السابقة إلى حسابك.";
      // Missing source files or invalid records are recoverable from a later device
      // session; never mark that transfer fully complete.
      localStorage.setItem(migrationKey, JSON.stringify({ uid: account.uid, version: migrationVersion,
        done: !result.unavailable.length && !result.skipped, repairLecturesOnly: true, message }));
      showStatus(message, Boolean(result.unavailable.length || result.skipped));
    }

    const work = navigator.locks
      ? navigator.locks.request(migrationKey, { signal }, synchronize)
      : synchronize();
    void work.catch(error => {
      if (signal.aborted) return;
      showStatus(error.message || "تعذّرت المزامنة. ستُعاد المحاولة تلقائيًا.", true);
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
      showStatus("");
      if (!user) return;
      delay = 5000;
      preference = new AbortController();
      watchDeviceSync(user.uid, paused => {
        toggle.checked = !paused;
        if (paused) {
          stop();
          showStatus("تنتظر ملفات المحاضرات الجديدة استئناف المزامنة. استأنفها لحفظ تغييرات الدراسة الأخرى.", true);
        } else {
          showStatus("تعمل المزامنة تلقائيًا عند الاتصال بالإنترنت.");
          start();
        }
      }, preference.signal);
    }
  };
}
