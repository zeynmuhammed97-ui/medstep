const databaseName = "medstep-account-pdf-uploads";
const storeName = "uploads";

function openUploadStore() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(storeName, { keyPath: ["uid", "id"] });
      store.createIndex("by-account", "uid");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function useStore(db, mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const request = action(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error || request.error);
  });
}

export function createStudentPdfQueue({ uid, signal, upload, onChange }) {
  let database;
  const pending = new Map();
  const completed = new Map();
  const removing = new Set();
  let loading;
  let running;
  let attempt;
  let paused = false;
  let timer;
  let delay = 3000;
  const requireActive = () => signal.throwIfAborted();
  const changed = () => { if (!signal.aborted) onChange(); };

  async function store() {
    requireActive();
    database ??= openUploadStore().catch(error => { database = undefined; throw error; });
    const db = await database;
    requireActive();
    return db;
  }

  function readQueue() {
    return loading ??= (async () => {
      const db = await store();
      const saved = await useStore(db, "readonly", source => source.index("by-account").getAll(uid));
      requireActive();
      for (const item of saved) pending.set(item.id, item);
      changed();
    })().catch(error => { loading = undefined; throw error; });
  }

  function flush() {
    if (signal.aborted || paused || running || !navigator.onLine) return;
    clearTimeout(timer);
    const controller = new AbortController();
    attempt = controller;
    const uploadSignal = AbortSignal.any([signal, controller.signal]);
    running = (async () => {
      await readQueue();
      const items = [...pending.values()].filter(item => !item.blocked && !removing.has(item.id));
      for (const item of items) {
        uploadSignal.throwIfAborted();
        try {
          await upload(item, item.file, uploadSignal);
          uploadSignal.throwIfAborted();
          if (removing.has(item.id)) continue;
          const db = await store();
          await useStore(db, "readwrite", source => source.delete([uid, item.id]));
          requireActive();
          uploadSignal.throwIfAborted();
          if (removing.has(item.id)) continue;
          pending.delete(item.id);
          // Keep the confirmed lecture visible while the Firestore listener catches up.
          completed.set(item.id, { id: item.id, name: item.name, subject: item.subject });
          changed();
        } catch (error) {
          uploadSignal.throwIfAborted();
          if (error.retryable === false || ["permission-denied", "invalid-argument"].includes(error.code)) {
            const blocked = { ...item, blocked: true };
            const db = await store();
            await useStore(db, "readwrite", source => source.put(blocked));
            requireActive();
            pending.set(item.id, blocked);
            changed();
          }
        }
      }
    })().catch(() => {}).finally(() => {
      running = undefined;
      attempt = undefined;
      if (signal.aborted || paused) return;
      if (controller.signal.aborted) {
        flush();
        return;
      }
      if (!loading || [...pending.values()].some(item => !item.blocked)) {
        timer = setTimeout(flush, delay);
        delay = Math.min(delay * 2, 60000);
      } else {
        delay = 3000;
      }
    });
  }

  window.addEventListener("online", flush, { signal });
  signal.addEventListener("abort", () => {
    clearTimeout(timer);
    pending.clear();
    completed.clear();
    void database?.then(db => db.close()).catch(() => {});
  }, { once: true });

  return {
    setPaused(next) {
      if (paused === next) return;
      paused = next;
      if (paused) {
        clearTimeout(timer);
        attempt?.abort();
      } else {
        delay = 3000;
        flush();
      }
    },
    start() {
      void readQueue().then(flush).catch(() => { if (!signal.aborted) flush(); });
    },
    async add(lecture, file) {
      await readQueue();
      const db = await store();
      if (removing.has(lecture.id)) throw new Error("جارٍ حذف المحاضرة.");
      const item = { uid, id: lecture.id, name: lecture.name, subject: lecture.subject, file,
        ...(lecture.restoreToken ? { restoreToken: lecture.restoreToken } : {}) };
      await useStore(db, "readwrite", source => source.put(item));
      requireActive();
      pending.set(item.id, item);
      changed();
      flush();
    },
    async remove(id) {
      removing.add(id);
      attempt?.abort();
      try {
        await readQueue();
        await useStore(await store(), "readwrite", source => source.delete([uid, id]));
        requireActive();
        pending.delete(id);
        completed.delete(id);
        changed();
      } finally { removing.delete(id); flush(); }
    },
    async retry(id) {
      const item = pending.get(id);
      if (item) await this.add(item, item.file);
    },
    file(id) {
      return pending.get(id)?.file;
    },
    project(lectures, deleted = new Set()) {
      const byId = new Map(lectures.map(lecture => [lecture.id, lecture]));
      for (const note of completed.values()) {
        if (deleted.has(note.id) || removing.has(note.id) || byId.get(note.id)?.deletingPdf) continue;
        if (byId.get(note.id)?.hasPrivatePdf) completed.delete(note.id);
        else byId.set(note.id, { ...note, type: "application/pdf", hasPrivatePdf: true });
      }
      for (const item of pending.values()) {
        if (removing.has(item.id) || (deleted.has(item.id) && !item.restoreToken)) continue;
        const existing = byId.get(item.id);
        if (existing?.hasPrivatePdf || existing?.deletingPdf) continue;
        byId.set(item.id, { ...existing, id: item.id, name: item.name, subject: item.subject, type: "application/pdf",
          pdfSync: item.blocked ? "blocked" : "pending" });
      }
      return [...byId.values()];
    }
  };
}
