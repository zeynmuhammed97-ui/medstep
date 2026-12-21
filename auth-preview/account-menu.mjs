import { connectDeviceSync } from "./device-sync.mjs";
import { onAuthStateChanged } from "firebase/auth";
import { connectAccountActions } from "./account-actions.mjs";
import { connectSignInSheet } from "./sign-in-sheet.mjs";

const photoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const photoPrefix = "medstep_profile_photo:";

function readPhoto(user) {
  if (!user) return "";
  try {
    const photo = localStorage.getItem(photoPrefix + user.uid) || "";
    return photo.startsWith("data:image/jpeg;base64,") ? photo : "";
  } catch {
    return "";
  }
}

async function preparePhoto(file) {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const size = 160;
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    const side = Math.min(image.width, image.height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, size, size);
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);
    return canvas.toDataURL("image/jpeg", .86);
  } finally {
    image.close();
  }
}

export function connectAccountMenu(auth, staging) {
  const trigger = document.getElementById("studentAccountTrigger");
  const dialog = document.getElementById("studentAccountDialog");
  if (!trigger || !dialog) return;

  const name = document.getElementById("studentAccountName");
  const email = document.getElementById("studentAccountEmail");
  const verification = document.getElementById("studentAccountVerification");
  const confirmedActions = dialog.querySelectorAll("[data-confirmed-account]");
  const verifyLink = document.getElementById("studentAccountVerify");
  const photoInput = document.getElementById("studentAccountPhotoInput");
  const photoRemove = document.getElementById("studentAccountPhotoRemove");
  const status = document.getElementById("studentAccountStatus");
  const libraryMenu = document.getElementById("studentLibraryMenu");
  let user = null;
  let photo = "";
  let photoChange = 0;
  let opening = false;
  let pendingTool;
  const signIn = connectSignInSheet(auth, staging, {
    onVerified(next) {
      setUser(next);
      const resume = pendingTool;
      pendingTool = undefined;
      resume?.();
    },
    onVisibility(open, verified) {
      if (!open && !verified) pendingTool = undefined;
      trigger.setAttribute("aria-expanded", String(open));
      trigger.setAttribute("aria-controls", open ? "studentSignInDialog" : user ? dialog.id : "studentSignInDialog");
    }
  });
  if (document.documentElement.hasAttribute("data-student-tools")) {
    window.MedStepStudentAccess = {
      userId: () => auth.currentUser?.emailVerified ? auth.currentUser.uid : "",
      require(resume) {
        if (auth.currentUser?.emailVerified) return true;
        pendingTool = resume;
        void auth.authStateReady().then(() => {
          if (pendingTool !== resume) return;
          if (auth.currentUser?.emailVerified) {
            pendingTool = undefined;
            resume?.();
          } else {
            if (dialog.open) closePanel();
            if (libraryMenu?.open) libraryMenu.open = false;
            signIn.show();
          }
        });
        return false;
      },
      async token() {
        await auth.authStateReady();
        const current = auth.currentUser;
        if (!current?.emailVerified) throw new Error("سجّل الدخول بحساب بريده مؤكّد لاستخدام هذه الأداة.");
        const token = await current.getIdToken();
        if (auth.currentUser !== current) throw new Error("تغيّرت جلسة الدخول.");
        return token;
      }
    };
    window.dispatchEvent(new Event("medstep-student-access-ready"));
  }
  const actions = connectAccountActions({
    auth, staging, profile: dialog,
    onSaved(message) {
      renderPanel();
      status.textContent = message;
    }
  });

  function renderPhoto(container, src) {
    const image = container.querySelector("[data-account-photo]");
    image.hidden = !src;
    if (src) image.src = src;
    else image.removeAttribute("src");
    image.previousElementSibling.toggleAttribute("hidden", Boolean(src));
  }

  function renderPanel() {
    const visibleUser = dialog.open ? user : null;
    name.textContent = visibleUser ? visibleUser.displayName?.trim() || "طالب MedStep" : "";
    email.textContent = visibleUser?.email || "";
    verification.textContent = visibleUser ? (visibleUser.emailVerified ? "البريد مؤكّد" : "البريد بانتظار التأكيد") : "";
    verification.toggleAttribute("data-verified", Boolean(visibleUser?.emailVerified));
    for (const action of confirmedActions) action.hidden = !visibleUser?.emailVerified;
    verifyLink.hidden = !visibleUser || visibleUser.emailVerified;
    renderPhoto(trigger, photo);
    trigger.setAttribute("aria-label", user ? "ملفي الشخصي" : "تسجيل الدخول");
    trigger.title = trigger.getAttribute("aria-label");
    renderPhoto(dialog, visibleUser ? photo : "");
    photoRemove.hidden = !visibleUser || !photo;
  }

  function positionPanel() {
    const triggerBottom = Math.ceil(trigger.getBoundingClientRect().bottom);
    dialog.style.setProperty("--student-account-top", Math.max(8, triggerBottom + 8) + "px");
  }

  function closePanel(focus = false) {
    actions.close();
    dialog.close();
    trigger.setAttribute("aria-expanded", "false");
    renderPanel();
    if (focus) trigger.focus();
  }

  function togglePanel() {
    if (dialog.open) {
      closePanel();
      return;
    }
    if (libraryMenu?.open) libraryMenu.open = false;
    status.textContent = "";
    positionPanel();
    dialog.show();
    trigger.setAttribute("aria-expanded", "true");
    renderPanel();
  }

  trigger.addEventListener("click", async () => {
    if (opening) return;
    opening = true;
    try {
      await auth.authStateReady();
      if (user !== auth.currentUser) setUser(auth.currentUser);
      if (user) {
        togglePanel();
      } else {
        if (libraryMenu?.open) libraryMenu.open = false;
        signIn.show();
      }
    } finally {
      opening = false;
    }
  });
  verifyLink.addEventListener("click", () => {
    closePanel(true);
    signIn.show();
  });
  document.getElementById("studentAccountClose").addEventListener("click", () => closePanel(true));
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || actions.dialog.open || signIn.open) return;
    if (dialog.open) {
      closePanel(true);
    } else if (libraryMenu?.open) {
      libraryMenu.open = false;
      libraryMenu.querySelector("summary").focus();
    }
  });
  document.addEventListener("click", event => {
    if (dialog.open && !actions.dialog.open && !actions.dialog.contains(event.target) &&
        !dialog.contains(event.target) && !trigger.contains(event.target)) closePanel();
    if (libraryMenu?.open && !libraryMenu.contains(event.target)) libraryMenu.open = false;
  });
  window.addEventListener("resize", () => { if (dialog.open) positionPanel(); });

  photoInput.addEventListener("change", async () => {
    const file = photoInput.files?.[0];
    photoInput.value = "";
    if (!file || !user) return;
    const expectedUid = user.uid;
    const operation = ++photoChange;
    if (!photoTypes.has(file.type) || file.size > 8 * 1024 * 1024) {
      status.textContent = "اختر صورة JPG أو PNG أو WebP بحجم لا يتجاوز 8 ميغابايت.";
      return;
    }
    status.textContent = "جارٍ تجهيز الصورة…";
    try {
      const nextPhoto = await preparePhoto(file);
      if (operation !== photoChange || user?.uid !== expectedUid) return;
      localStorage.setItem(photoPrefix + expectedUid, nextPhoto);
      photo = nextPhoto;
      renderPanel();
      status.textContent = "تم حفظ الصورة على هذا الجهاز.";
    } catch {
      if (operation === photoChange) status.textContent = "تعذّر حفظ الصورة. جرّب صورة أخرى.";
    }
  });
  photoRemove.addEventListener("click", () => {
    if (!user) return;
    ++photoChange;
    try {
      localStorage.removeItem(photoPrefix + user.uid);
      photo = "";
      renderPanel();
      status.textContent = "تمت إزالة الصورة.";
    } catch {
      status.textContent = "تعذّرت إزالة الصورة.";
    }
  });

  const deviceSync = connectDeviceSync(auth, staging);

  function setUser(next) {
    ++photoChange;
    const lostAccess = user?.emailVerified && (!next?.emailVerified || user.uid !== next.uid);
    if (user?.uid !== next?.uid) {
      actions.close();
      if (dialog.open) dialog.close();
      status.textContent = "";
    }
    user = next;
    deviceSync?.setUser(next);
    photo = readPhoto(user);
    trigger.setAttribute("aria-controls", signIn.open || !user ? "studentSignInDialog" : dialog.id);
    trigger.setAttribute("aria-expanded", String(signIn.open || dialog.open));
    renderPanel();
    if (lostAccess && window.MedStepStudentAccess) window.dispatchEvent(new Event("medstep-student-locked"));
  }

  onAuthStateChanged(auth, setUser);
  window.addEventListener("pagehide", () => {
    signIn.reset();
    setUser(null);
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted && !document.body.classList.contains("student-study")) location.reload();
  });
}
