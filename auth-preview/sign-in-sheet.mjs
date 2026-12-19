import { reload } from "firebase/auth";
import { bindCredentials, configureCredentials, createAccountRequest, credentialHeadings } from "./account-credentials.mjs";

export function connectSignInSheet(auth, staging, { onVerified, onVisibility }) {
  const dialog = document.getElementById("studentSignInDialog");
  const title = dialog.querySelector("#accountTitle");
  const credentials = dialog.querySelector("#credentialsPanel");
  const verify = dialog.querySelector("#verifyPanel");
  const email = dialog.querySelector("#accountEmail");
  const pendingEmail = dialog.querySelector("#pendingEmail");
  const status = dialog.querySelector("#accountStatus");
  const request = createAccountRequest(dialog, setMessage);
  let screen = "login";

  auth.languageCode = "ar";

  function setMessage(message = "", error = false) {
    status.textContent = message;
    status.toggleAttribute("data-error", error);
  }

  function showScreen(next, focus = false) {
    screen = next;
    const verifying = next === "verify";
    credentials.hidden = verifying;
    verify.hidden = !verifying;
    title.textContent = credentialHeadings[next];
    pendingEmail.textContent = verifying ? auth.currentUser?.email ?? "" : "";
    if (!verifying) configureCredentials(dialog, next);
    if (focus) title.focus();
  }

  function close(force = false, verified = false) {
    if (!dialog.open || (request.isBusy() && !force)) return;
    dialog.close();
    pendingEmail.textContent = "";
    credentials.reset();
    configureCredentials(dialog, "login");
    setMessage();
    onVisibility(false, verified);
  }

  async function showSession({ refresh = false, focus = false } = {}) {
    const user = auth.currentUser;
    if (refresh && user) await reload(user);
    if (user !== auth.currentUser || !dialog.open) return false;
    if (user?.emailVerified) {
      if (refresh) await user.getIdToken(true);
      if (user !== auth.currentUser || !dialog.open) return false;
      close(true, true);
      onVerified(user);
      return true;
    }
    showScreen(user ? "verify" : "login", focus);
    return false;
  }

  bindCredentials({
    root: dialog, getAuth: () => auth, getScreen: () => screen, showScreen, showSession, setMessage, request, staging
  });

  dialog.querySelector("[data-close-sign-in]").addEventListener("click", () => close());
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
  });

  return {
    get open() { return dialog.open; },
    show() {
      if (dialog.open) return;
      setMessage();
      showScreen(auth.currentUser && !auth.currentUser.emailVerified ? "verify" : "login");
      dialog.showModal();
      onVisibility(true);
      title.focus();
    },
    reset() { close(true); }
  };
}
