(() => {
  "use strict";
  const button = document.getElementById("medstepInstallButton");
  const help = document.getElementById("medstepInstallHelp");
  const status = document.getElementById("medstepInstallStatus");
  const standalone = window.matchMedia("(display-mode: standalone)");
  let promptEvent;
  let installed = standalone.matches;

  function render() {
    if (!button) return;
    button.hidden = installed || !promptEvent;
    if (installed) status.textContent = "التطبيق مثبّت على هذا الجهاز.";
    help.hidden = installed || Boolean(promptEvent || status.textContent);
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    if (installed) return;
    promptEvent = event;
    if (status) status.textContent = "";
    render();
  });

  window.addEventListener("appinstalled", () => {
    installed = true;
    promptEvent = undefined;
    render();
  });

  async function requestInstall() {
    if (installed) return "installed";
    if (!promptEvent) return "unavailable";
    const prompt = promptEvent;
    promptEvent = undefined;
    try {
      await prompt.prompt();
      return (await prompt.userChoice).outcome;
    } catch {
      return "failed";
    }
  }

  window.medStepInstallApp = requestInstall;
  button?.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const outcome = await requestInstall();
      if (!installed && !promptEvent) {
        if (outcome === "accepted") status.textContent = "تم قبول طلب التثبيت.";
        if (outcome === "dismissed") status.textContent = "يمكنك تثبيت MedStep لاحقًا من قائمة المتصفح.";
        if (outcome === "failed") status.textContent = "تعذّر إظهار نافذة التثبيت. جرّب من قائمة المتصفح.";
      }
    } finally {
      button.disabled = false;
      render();
    }
  });

  render();
  if (window.isSecureContext && "serviceWorker" in navigator) {
    const workerUrl = new URL("sw.js", document.currentScript.src);
    void navigator.serviceWorker.register(workerUrl).catch(error => {
      console.warn("MedStep service worker registration failed:", error.message);
    });
  }
})();
