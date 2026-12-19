import {
  collection,
  connectFirestoreEmulator,
  doc,
  initializeFirestore,
  limit,
  memoryLocalCache,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp
} from "firebase/firestore";
import { FIRESTORE_HOST, FIRESTORE_PORT } from "./preview-config.mjs";
import { createStudyBackupImport } from "./study-backup-import.mjs";

const conflict = new Error("Study record changed");
const inactive = new Error("Study session ended");
const revisionOf = record => record.get("revision") ?? 0;

export function createPrivateStudy(auth, useEmulator) {
  const db = initializeFirestore(auth.app, { localCache: memoryLocalCache() });
  if (useEmulator) connectFirestoreEmulator(db, FIRESTORE_HOST, FIRESTORE_PORT);
  const collections = Array.from(document.querySelectorAll("[data-study-collection]"), panel =>
    bindCollection(panel, auth, db));
  const backup = createStudyBackupImport(auth, db);
  return {
    show(user) { collections.forEach(view => view.show(user)); backup.show(user); },
    hide() { collections.forEach(view => view.hide()); backup.hide(); }
  };
}

function bindCollection(panel, auth, db) {
  const form = panel.querySelector("form");
  const fields = Array.from(form.querySelectorAll("textarea[name]"));
  const saveButton = form.querySelector('button[type="submit"]');
  const cancelButton = form.querySelector("[data-study-cancel]");
  const state = panel.querySelector("[data-study-state]");
  const feedback = panel.querySelector("[data-study-feedback]");
  const list = panel.querySelector("[data-study-list]");
  const defaultLabel = saveButton.textContent;
  let active;

  function isActive(view) {
    return active === view && auth.currentUser === view.user;
  }

  function resetForm() {
    if (active) active.editing = undefined;
    form.reset();
    saveButton.textContent = defaultLabel;
    cancelButton.hidden = true;
  }

  function hide() {
    active?.unsubscribe();
    active = undefined;
    panel.hidden = true;
    fields.forEach(field => { field.readOnly = false; });
    resetForm();
    state.textContent = "";
    feedback.textContent = "";
    list.replaceChildren();
  }

  function makeButton(label, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-ghost";
    button.textContent = label;
    button.addEventListener("click", handler);
    return button;
  }

  function draw(view, snapshot) {
    const items = snapshot.docs.map(record => {
      const item = document.createElement("li");
      for (const field of fields) {
        const paragraph = document.createElement("p");
        paragraph.dir = "auto";
        paragraph.textContent = record.get(field.name) ?? "";
        item.append(paragraph);
      }
      const actions = document.createElement("div");
      actions.className = "account-links";
      actions.append(
        makeButton("تعديل", () => {
          if (!isActive(view) || view.busy) return;
          view.editing = record;
          for (const field of fields) field.value = record.get(field.name) ?? "";
          saveButton.textContent = "حفظ التعديل";
          cancelButton.hidden = false;
          feedback.textContent = "";
          fields[0].focus();
        }),
        makeButton("حذف", () => {
          if (!isActive(view) || view.busy || !window.confirm("حذف هذا السجل التجريبي؟")) return;
          void change(view, record.ref, record, null);
        })
      );
      item.append(actions);
      return item;
    });
    list.replaceChildren(...items);
  }

  function show(user) {
    hide();
    const path = collection(db, "students", user.uid, panel.dataset.studyCollection);
    const view = { user, path, editing: undefined, connected: false, busy: false };
    active = view;
    panel.hidden = false;
    state.textContent = "جارٍ الاتصال…";
    view.unsubscribe = onSnapshot(
      query(path, orderBy("createdAt", "desc"), limit(25)),
      { includeMetadataChanges: true },
      snapshot => {
        if (!isActive(view)) return;
        view.connected = !snapshot.metadata.fromCache;
        if (!view.connected) {
          state.textContent = "بانتظار الاتصال للمزامنة.";
          return;
        }
        if (snapshot.metadata.hasPendingWrites) return;
        draw(view, snapshot);
        state.textContent = snapshot.empty ? panel.dataset.emptyMessage : "";
      },
      () => {
        if (!isActive(view)) return;
        view.connected = false;
        list.replaceChildren();
        state.textContent = "تعذّرت المزامنة. أعد فتح صفحة الحساب للمحاولة.";
      }
    );
  }

  async function change(view, ref, original, changes) {
    if (!isActive(view) || view.busy) return;
    if (!view.connected) {
      feedback.textContent = "انتظر الاتصال قبل الحفظ.";
      return;
    }
    view.busy = true;
    fields.forEach(field => { field.readOnly = true; });
    feedback.textContent = "جارٍ الحفظ…";
    try {
      await runTransaction(db, async transaction => {
        if (!isActive(view)) throw inactive;
        if (!original) {
          transaction.set(ref, { ...changes, revision: 1, createdAt: serverTimestamp() });
          return;
        }
        const current = await transaction.get(ref);
        if (!isActive(view)) throw inactive;
        if (!current.exists() || revisionOf(current) !== revisionOf(original)) throw conflict;
        if (changes === null) transaction.delete(ref);
        else transaction.update(ref, { ...changes, revision: revisionOf(current) + 1 });
      });
      if (!isActive(view)) return;
      if (changes !== null || view.editing?.id === original.id) resetForm();
      feedback.textContent = changes === null ? "تم الحذف." : "تم الحفظ.";
    } catch (error) {
      if (isActive(view)) {
        feedback.textContent = error === conflict
          ? "تغيّر السجل على جهاز آخر. افتح آخر نسخة قبل تعديلها."
          : "تعذّر حفظ التغيير. تحقّق من الاتصال وحاول مجددًا.";
      }
    } finally {
      view.busy = false;
      if (isActive(view)) fields.forEach(field => { field.readOnly = false; });
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const view = active;
    if (!view || !isActive(view) || view.busy) return;
    const values = fields.map(field => field.value.trim());
    if (values.some(value => !value)) return;
    const changes = Object.fromEntries(fields.map((field, index) => [field.name, values[index]]));
    void change(view, view.editing?.ref ?? doc(view.path), view.editing, changes);
  });
  cancelButton.addEventListener("click", () => {
    if (!active || active.busy) return;
    resetForm();
    feedback.textContent = "";
  });
  return { hide, show };
}
