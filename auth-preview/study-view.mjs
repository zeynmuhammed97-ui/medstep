import { initializeApp } from "firebase/app";
import { browserLocalPersistence, connectAuthEmulator, getIdTokenResult, initializeAuth, onAuthStateChanged, reload } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, initializeFirestore, memoryLocalCache, onSnapshot, runTransaction, serverTimestamp } from "firebase/firestore";
import { EMULATOR_ORIGIN, FIRESTORE_HOST, FIRESTORE_PORT, PROJECT_ID, matchesAccountOrigin } from "./preview-config.mjs";
import { assessmentPayload, isStudyAssessmentId, readAssessments } from "./study-assessments.mjs";
import { isLectureId, isPlanId, lectureStepKeys, normalizeLectureSteps, normalizePlan, readPlan } from "./study-plans.mjs";
import { connectAccountMenu } from "./account-menu.mjs";
import { studentFile } from "./student-file-client.mjs";
import { createStudentPdfQueue } from "./student-pdf-queue.mjs";
import { isDeviceSyncPaused, watchDeviceSync } from "./device-sync.mjs";
import { createPreferenceSync, preferenceRecordId, preferencePatch, normalizePreferences } from "./account-preferences.mjs";
import { createAccountRecordSync, annotationPatch, annotationEdits, applyAnnotationEdits, normalizeFocusSession } from "./account-record-sync.mjs";
import { applyNuwaEdit, nuwaRecordId, normalizeNuwaRecord, normalizeNuwaMessages, maxNuwaBytes } from "./nuwa-account-sync.mjs";
import { validLibraryPdf } from "./library-common.mjs";

const pdfModule = "/study/pdf.mjs";
const readyClass = "student-study-ready";
const records = () => ({ cards: [], lectures: [], notes: Object.create(null), summaries: Object.create(null), quizzes: [], results: [], plans: [], subjectCatalog: [], lectureSteps: Object.create(null), focusSessions: [], nuwaChats: Object.create(null), nuwaChatsReady: false });
const model = { active: false, ...records() };
const subjectCatalogId = "subject-catalog";
const privatePdfEnabled = document.documentElement.hasAttribute("data-account-pdfs");
const datasets = ["lectures", "cards", "notes", "quizzes", "results", "studyPlans"];
const svgFreeImage = /^data:image\/(png|jpeg|gif|webp|avif);base64,[a-z0-9+/=]+$/i;

function sourceRecord(data) {
  try {
    return JSON.parse(data.sourceBackupRecord ?? "{}") ?? {};
  } catch {
    return {};
  }
}

function projectStudy(lectureRecords, cards, notes, quizzes, results, planRecords) {
  const lectures = new Map();
  const readerData = Object.create(null);
  const summaries = Object.create(null);
  const lectureSteps = Object.create(null);
  const plans = [];
  const focusSessions = [];
  const nuwaChats = Object.create(null);
  let subjectCatalog = [];
  const deleted = new Set();
  function lecture(id, name, subject) {
    if (!lectures.has(id)) lectures.set(id, { id, name: "محاضرة " + id, subject: "", type: "application/pdf" });
    const entry = lectures.get(id);
    if (typeof name === "string" && name.trim()) entry.name = name;
    if (typeof subject === "string" && subject.trim()) entry.subject = subject;
  }

  const accountCards = cards.flatMap(record => {
    const data = record.data();
    if (typeof data.question !== "string" || typeof data.answer !== "string") return [];
    const source = sourceRecord(data);
    const subject = typeof source.subject === "string" && source.subject.trim() ? source.subject : "";
    const originalLectureId = data.sourceLectureId ?? source.lectureId;
    const lectureId = isLectureId(originalLectureId) ? originalLectureId : null;
    if (lectureId) lecture(lectureId, data.sourceLectureName, subject);
    return [{
      id: record.id, question: data.question, answer: data.answer, subject, lectureId,
      image: typeof source.image === "string" && svgFreeImage.test(source.image) ? source.image : "",
      fsrs: source.fsrs ?? null,
      fsrsReviews: Array.isArray(source.fsrsReviews) ? source.fsrsReviews : []
    }];
  });

  for (const record of notes) {
    const data = record.data();
    const id = data.sourceLectureId;
    if (!isLectureId(id) || !isStudyAssessmentId(record.id) || typeof data.text !== "string") continue;
    const source = sourceRecord(data);
    if (!Number.isSafeInteger(source.page) || source.page < 1) continue;
    lecture(id, data.sourceLectureName, data.sourceLectureSubject);
    (readerData[id] ??= { notes: [] }).notes.push({
      id: record.id, page: source.page, note: data.text,
      quote: typeof source.quote === "string" ? source.quote : ""
    });
  }
  for (const record of [...quizzes, ...results]) {
    if (isLectureId(record.lectureId)) lecture(record.lectureId, record.sourceLectureName, record.subject);
    else record.lectureId = "";
  }
  for (const snapshot of planRecords) {
    const data = snapshot.data();
    if (snapshot.id === subjectCatalogId && data.kind === "subjectCatalog") {
      try { subjectCatalog = JSON.parse(data.entries); } catch { /* Ignore an invalid catalog. */ }
      continue;
    }
    if (data.kind === "lectureSummary" && isLectureId(data.lectureId) &&
        snapshot.id === "summary-" + data.lectureId) {
      if (typeof data.text === "string" && data.text) summaries[data.lectureId] = { text: data.text, updatedAt: data.updatedAt };
      continue;
    }
    if (data.kind === "lectureProgress" && isLectureId(data.lectureId) && snapshot.id === "progress-" + data.lectureId) {
      lectureSteps[data.lectureId] = normalizeLectureSteps(data.steps);
      lecture(data.lectureId, data.sourceLectureName, data.sourceLectureSubject);
      continue;
    }
    if (data.kind === "nuwaChat") {
      if (nuwaRecordId(data.lectureId) === snapshot.id) {
        let record; try { record = normalizeNuwaRecord(JSON.parse(data.serialized || "null")); } catch {}
        if (record) nuwaChats[data.lectureId] = record;
      }
      continue;
    }
    if (data.kind === "focusSession") {
      const record = normalizeFocusSession(data.values);
      if (record && snapshot.id === "focus-session-" + record.id) focusSessions.push(record);
      continue;
    }
    if (data.kind === "readerAnnotations" && isLectureId(data.lectureId) && snapshot.id === "reader-" + data.lectureId) {
      let values; try { values = annotationPatch({}, JSON.parse(data.serialized || "{}")); } catch { continue; }
      readerData[data.lectureId] = { ...readerData[data.lectureId], ...values };
      continue;
    }
    const plan = readPlan(snapshot);
    if (!plan) continue;
    plans.push(plan);
    let sources = [];
    try { sources = JSON.parse(data.sourceLectures || "[]"); } catch { /* use existing lecture titles */ }
    const linked = new Map((Array.isArray(sources) ? sources : []).filter(source => isLectureId(source?.id)).map(source => [source.id, source]));
    for (const id of plan.lectureIds) {
      const source = linked.get(id);
      lecture(id, source?.name, source?.subject || (lectures.has(id) ? "" : plan.subject));
    }
  }
  for (const snapshot of lectureRecords) {
    const data = snapshot.data();
    if (isLectureId(snapshot.id) && typeof data.name === "string" && data.name.trim()) {
      lecture(snapshot.id, data.name, data.subject);
      const entry = lectures.get(snapshot.id);
      if (data.deleted === true && data.deletingPdf !== true) {
        deleted.add(snapshot.id);
        lectures.delete(snapshot.id);
      } else {
        entry.hasPrivatePdf = privatePdfEnabled && data.hasPrivatePdf === true;
        if (data.deletingPdf === true) entry.deletingPdf = true;
      }
    }
  }
  return { cards: accountCards, notes: readerData, summaries, lectures: [...lectures.values()], quizzes, results, plans, lectureSteps, subjectCatalog, focusSessions, nuwaChats, deleted };
}

function loadScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
}

async function start() {
  const staging = __MEDSTEP_STAGING__;
  if (!matchesAccountOrigin(location, staging)) return;
  const app = initializeApp(staging?.firebase ?? { projectId: PROJECT_ID, apiKey: "demo-medstep-local-only" });
  const auth = initializeAuth(app, { persistence: browserLocalPersistence });
  if (!staging) connectAuthEmulator(auth, EMULATOR_ORIGIN, { disableWarnings: true });
  connectAccountMenu(auth, staging);
  await auth.authStateReady();
  const user = auth.currentUser;
  if (user) await reload(user);
  if (!user?.emailVerified || (await getIdTokenResult(user, true)).claims.email_verified !== true) {
    location.replace("/account/");
    return;
  }

  const markReady = attachAccountStudy(auth, user, staging);
  if (privatePdfEnabled) {
    await Promise.all([loadScript("/medstep-ai-layout-engine.js?v=20261227-document15"),
      loadScript("/medstep-ai-engine.js?v=20261227-document52"),
      loadScript("/medstep-ai-lecture-view.js?v=20261216-relevant-figures"),
      loadScript("/medstep-backup.js?v=study-reliability")]);
    if(!document.documentElement.hasAttribute("data-document-ocr"))void loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js").catch(() => {});
  }
  await Promise.all([
    loadScript("/medstep-subjects.js").then(() => loadScript("/app.js?v=20261227-document51")),
    import(pdfModule).then(pdf => {
      pdf.GlobalWorkerOptions.workerSrc = "/study/pdf.worker.mjs";
      window.pdfjsLib = pdf;
    }).catch(() => {})
  ]);
  await Promise.all([loadScript("/smart-planner.js?v=20261215-subjects"), loadScript("/smart-planner-workflow.js")]);
  markReady();
  window.dispatchEvent(new Event("medstep-device-study-ready"));
}

export function attachAccountStudy(auth, user, staging, embedded = false) {
  const status = document.getElementById("studentStudyStatus");
  window.MedStepStudyPreview = model;
  model.active = embedded;
  model.uid = user.uid;
  const db = initializeFirestore(auth.app, { localCache: memoryLocalCache() });
  if (!staging) connectFirestoreEmulator(db, FIRESTORE_HOST, FIRESTORE_PORT);
  const listeners = [];
  const snapshots = new Map();
  let appReady = false;
  let stopped = false;
  let pdfQueue;
  const requireSession = () => {
    if (stopped || !model.active || auth.currentUser?.uid !== user.uid) throw new Error("انتهت جلسة الحساب.");
  };

  const fileSession = new AbortController();
  let preferenceSync;
  let retryCloud;
  let pausedSync = false;
  let cloudSession;
  function requireCloudSession(signal) {
    requireSession();
    if (!signal || signal.aborted || (embedded && isDeviceSyncPaused(user.uid))) {
      throw new Error("استأنف مزامنة الحساب من الإعدادات لحفظ هذا التغيير.");
    }
  }

  async function cloudTransaction(change) {
    const signal = cloudSession?.signal;
    requireCloudSession(signal);
    return runTransaction(db, async transaction => {
      requireCloudSession(signal);
      const result = await change(transaction);
      requireCloudSession(signal);
      return result;
    });
  }
  const committedRecords = new Map();
  const recordQueue = createAccountRecordSync({
    uid: user.uid, storage: localStorage,
    active: () => !stopped && auth.currentUser?.uid === user.uid,
    changed: () => publish(),
    report(message) {
      const target = document.getElementById("studentRecordSyncStatus");
      if (target) { target.textContent = message; target.hidden = !message; }
    },
    async commit(id, entry) {
      const ref = doc(db, "students", user.uid, "studyPlans", id);
      const values = await cloudTransaction(async transaction => {
        const existing = await transaction.get(ref);
        if (entry.kind === "nuwaChat") {
          let previous; try { previous = JSON.parse(existing.get("serialized") || "null"); } catch {}
          if (nuwaRecordId(entry.values.lectureId) !== id) throw Error("Invalid conversation");
          const result = applyNuwaEdit(previous, entry.values);
          if (result && JSON.stringify(result) !== JSON.stringify(previous)) transaction.set(ref, {kind:entry.kind, lectureId:entry.values.lectureId, serialized:JSON.stringify(result), updatedAt:serverTimestamp()});
          return result;
        }
        if (entry.kind === "focusSession") {
          if (existing.exists()) return existing.get("values");
          const record = entry.values;
          if (isPlanId(record.planId)) {
            const planRef = doc(db, "students", user.uid, "studyPlans", record.planId);
            const plan = readPlan(await transaction.get(planRef));
            if (plan) {
              plan.sessions = Array.isArray(plan.sessions) ? plan.sessions : [];
              if (!plan.sessions.some(session => session.id === record.id)) {
                plan.sessions.push({ ...record, title: record.lectureName || record.subjectName || "جلسة تركيز",
                  mode: record.phase === "focus" ? "study" : "break" });
                if (record.phase === "focus" && record.actualSeconds >= record.plannedSeconds * .8) {
                  const task = plan.tasks.find(row => row.id === record.taskId);
                  if (task) { task.completed = true; plan.lastActivityAt = record.endedAt; }
                }
                transaction.update(planRef, { plan: serializePlan(plan), updatedAt: serverTimestamp() });
              }
            }
          }
          transaction.set(ref, { kind: entry.kind, values: record, updatedAt: serverTimestamp() });
          return record;
        }
        const lectureId = id.slice("reader-".length);
        const lecture = await transaction.get(doc(db, "students", user.uid, "lectures", lectureId));
        if (!lecture.exists() || lecture.get("deleted") || lecture.get("deletingPdf")) return {};
        let previous = {}; try { previous = JSON.parse(existing.get("serialized") || "{}"); } catch {}
        const values = applyAnnotationEdits(previous, entry.values);
        if (new TextEncoder().encode(JSON.stringify(values)).length > 800 * 1024) throw Error("Annotation size limit");
        // Serialize nested arrays: Firestore does not support arrays directly nested in arrays.
        transaction.set(ref, { kind: entry.kind, lectureId, serialized: JSON.stringify(values), updatedAt: serverTimestamp() });
        return values;
      });
      if (!stopped && auth.currentUser?.uid === user.uid) {
        const current = snapshots.get("studyPlans")?.find(item => item.id === id);
        let seen = current?.get("values");
        if (entry.kind === "readerAnnotations" || entry.kind === "nuwaChat") { try { seen = JSON.parse(current?.get("serialized")); } catch {} }
        if (JSON.stringify(seen) !== JSON.stringify(values)) committedRecords.set(id, { kind: entry.kind, values, lectureId:entry.values.lectureId, committed: true });
      }
    }
  });
  model.saveFocusSession = raw => {
    const record = normalizeFocusSession(raw);
    return !!record && recordQueue.enqueue("focus-session-" + record.id, "focusSession", record);
  };
  model.saveReaderAnnotations = (lectureId, before, after) => {
    if (!isLectureId(lectureId) || !model.lectures.some(lecture => lecture.id === lectureId)) return false;
    const patch = annotationEdits(before, after);
    if (!Object.keys(patch).length) return true;
    if (new TextEncoder().encode(JSON.stringify(annotationPatch({}, after))).length > 800 * 1024) return false;
    return recordQueue.enqueue("reader-" + lectureId, "readerAnnotations", patch);
  };
  model.saveNuwaChat = (lectureId, edit) => {
    const id = nuwaRecordId(lectureId);
    if (!id || !model.active || auth.currentUser?.uid !== user.uid || !edit ||
        typeof edit.generation !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(edit.generation)) return false;
    const values = {generation:edit.generation, clear:edit.clear === true, lectureId,
      seed:normalizeNuwaMessages(edit.seed), additions:normalizeNuwaMessages(edit.additions)};
    if (new TextEncoder().encode(JSON.stringify(values)).length > maxNuwaBytes) return false;
    return recordQueue.enqueue(id, "nuwaChat", values);
  };
  window.addEventListener("online", () => recordQueue.flush(), { signal: fileSession.signal });
  const appearanceRef = doc(db, "students", user.uid, "studyPlans", preferenceRecordId);
  if (embedded) {
    const preferenceStatus = document.getElementById("studentAppearanceSyncStatus");
    preferenceSync = createPreferenceSync({
      uid: user.uid, storage: localStorage,
      active: () => !stopped && auth.currentUser?.uid === user.uid,
      apply(values) {
        if (!appReady) return;
        // Apply without firing the user-change hook.
        window.MedStepAccountPreferences.applying = true;
        try {
          window.setMedStepTheme(values.theme);
          window.setMedStepPalette(values.palette);
          window.applyMedStepPreferences();
          window.MedStepFocus?.setBackground(values.focusBackground, { fromAccount: true });
        } finally { window.MedStepAccountPreferences.applying = false; }
      },
      subscribe(next, error) {
        return onSnapshot(appearanceRef, { includeMetadataChanges: true }, snapshot => {
          if (!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites) next(snapshot.exists() ? snapshot.data().values : null);
        }, error);
      },
      commit(patch, seed) {
        return cloudTransaction(async transaction => {
          const current = await transaction.get(appearanceRef);
          const values = normalizePreferences({ ...(current.exists() ? current.data().values : seed), ...preferencePatch(patch) });
          if (!current.exists() || Object.keys(patch).length) transaction.set(appearanceRef, { kind: "accountPreferences", values, updatedAt: serverTimestamp() });
          return values;
        });
      },
      report(message) { if (preferenceStatus) preferenceStatus.textContent = message; }
    });
    window.MedStepAccountPreferences = { applying: false, changed() {
      if (appReady && !this.applying) preferenceSync.changed();
    } };
    window.addEventListener("online", () => { if (!pausedSync && cloudSession) preferenceSync.resume(); }, { signal: fileSession.signal });
  }
  if (privatePdfEnabled) {
    model.saveCard = async card => {
      requireSession();
      if (!isStudyAssessmentId(card.id)) throw new Error("تعذّر حفظ البطاقة.");
      const { question, answer } = card;
      const sourceBackupRecord = JSON.stringify(card);
      const lecture = model.lectures.find(item => item.id === card.lectureId);
      const payload = { question, answer, sourceBackupRecord, ...(lecture ? {
        sourceLectureId: lecture.id, sourceLectureName: lecture.name
      } : {}) };
      if (!question?.trim() || !answer?.trim() || new TextEncoder().encode(JSON.stringify(payload)).byteLength > 900 * 1024) {
        throw new Error("تعذّر حفظ البطاقة. راجع المحتوى وحجم الصورة.");
      }
      const ref = doc(db, "students", user.uid, "cards", card.id);
      await cloudTransaction(async transaction => {
        requireSession();
        const current = await transaction.get(ref);
        requireSession();
        if (!current.exists()) transaction.set(ref, { ...payload, createdAt: serverTimestamp() });
        else if (current.get("sourceBackupRecord") !== sourceBackupRecord) throw new Error("يوجد سجل مختلف بالمعرّف نفسه.");
      });
    };
    model.saveCardReview = async (card, previous, review) => {
      requireSession();
      const ref = doc(db, "students", user.uid, "cards", card.id);
      await cloudTransaction(async transaction => {
        const current = await transaction.get(ref);
        requireSession();
        if (!current.exists()) throw new Error("البطاقة غير متاحة.");
        const source = sourceRecord(current.data());
        const reviews = Array.isArray(source.fsrsReviews) ? source.fsrsReviews : [];
        if (reviews.some(item => JSON.stringify(item) === JSON.stringify(review))) return;
        if (JSON.stringify(source.fsrs ?? null) !== JSON.stringify(previous.fsrs ?? null)) {
          throw new Error("تم تحديث البطاقة على جهاز آخر. أعد المحاولة.");
        }
        const sourceBackupRecord = JSON.stringify({ ...source, fsrs: card.fsrs, fsrsReviews: [...reviews, review] });
        if (new TextEncoder().encode(sourceBackupRecord).byteLength > 900 * 1024) throw new Error("تجاوزت البطاقة حجم الحفظ المتاح.");
        transaction.update(ref, { sourceBackupRecord, updatedAt: serverTimestamp() });
      });
    };
    model.deleteCard = id => {
      requireSession();
      if (!isStudyAssessmentId(id)) throw new Error("البطاقة غير متاحة.");
      return cloudTransaction(async transaction => {
        requireSession();
        const ref = doc(db, "students", user.uid, "cards", id);
        const existing = await transaction.get(ref);
        requireSession();
        if (existing.exists()) transaction.delete(ref);
      });
    };

    model.saveNote = async (lectureId, note) => {
      const lecture = model.lectures.find(item => item.id === lectureId);
      if (!lecture || !isStudyAssessmentId(note.id) || !Number.isSafeInteger(note.page) || note.page < 1 || !note.note.trim()) {
        throw new Error("تعذّر حفظ الملاحظة.");
      }
      const sourceBackupRecord = JSON.stringify(note);
      const payload = { text: note.note, sourceBackupRecord, sourceLectureId: lectureId, sourceLectureName: lecture.name, sourceLectureSubject: lecture.subject };
      if (new TextEncoder().encode(JSON.stringify(payload)).byteLength > 900 * 1024) throw new Error("تجاوزت الملاحظة حجم الحفظ المتاح.");
      const ref = doc(db, "students", user.uid, "notes", note.id);
      await cloudTransaction(async transaction => {
        const existing = await transaction.get(ref);
        if (!existing.exists()) transaction.set(ref, { ...payload, createdAt: serverTimestamp() });
        else if (existing.get("sourceBackupRecord") !== sourceBackupRecord) throw new Error("توجد ملاحظة مختلفة بالمعرّف نفسه.");
      });
    };
    model.deleteNote = (lectureId, id) => {
      if (!isLectureId(lectureId) || !isStudyAssessmentId(id)) throw new Error("الملاحظة غير متاحة.");
      const ref = doc(db, "students", user.uid, "notes", id);
      return cloudTransaction(async transaction => {
        const existing = await transaction.get(ref);
        if (existing.get("sourceLectureId") === lectureId) transaction.delete(ref);
      });
    };

    model.getPdf = id => {
      requireSession();
      if (!model.lectures.some(item => item.id === id && !item.deletingPdf)) throw new Error("ملف المحاضرة غير متاح.");
      return pdfQueue.file(id) ?? studentFile(auth, user, id, fileSession.signal);
    };
    // A deletion marker prevents stale upload queues or linked study records
    // from recreating a removed lecture on another device.
    function requireWritableLecture(snapshot, restoreToken) {
      if (snapshot.get("deletingPdf") === true ||
          (snapshot.get("deleted") === true && (!restoreToken || restoreToken !== snapshot.get("deletionToken")))) {
        const error = new Error("حُذفت المحاضرة من الحساب. اختر الملف مجددًا إن أردت استعادته.");
        error.retryable = false;
        throw error;
      }
    }
    async function syncPdf({ id, name, subject, restoreToken }, file, signal) {
      requireSession();
      const ref = doc(db, "students", user.uid, "lectures", id);
      await cloudTransaction(async transaction => requireWritableLecture(await transaction.get(ref), restoreToken));
      signal.throwIfAborted();
      await studentFile(auth, user, id, signal, file, "PUT", restoreToken);
      signal.throwIfAborted();
      await cloudTransaction(async transaction => {
        signal.throwIfAborted();
        requireSession();
        const snapshot = await transaction.get(ref);
        signal.throwIfAborted();
        requireSession();
        requireWritableLecture(snapshot, restoreToken);
        if (snapshot.exists()) {
          if (snapshot.get("hasPrivatePdf") !== true || snapshot.get("deleted") === true) transaction.update(ref, {
            name, subject, hasPrivatePdf: true, deleted: false, deletingPdf: false, pdfSyncedAt: serverTimestamp()
          });
        } else {
          transaction.set(ref, { name, subject, hasPrivatePdf: true, createdAt: serverTimestamp() });
        }
      });
    }
    pdfQueue = createStudentPdfQueue({ uid: user.uid, signal: fileSession.signal, upload: syncPdf, onChange: publish });
    model.savePdf = async (lecture, file, bytes) => {
      requireSession();
      if (!validLibraryPdf(bytes)) throw new Error("اختر ملف PDF صالحًا.");
      const existing = snapshots.get("lectures")?.find(item => item.id === lecture.id);
      if (existing?.get("deletingPdf") === true) throw new Error("أكمل حذف المحاضرة قبل إعادة رفعها.");
      if (existing?.get("deleted") === true) lecture = { ...lecture, restoreToken: existing.get("deletionToken") };
      try {
        await pdfQueue.add(lecture, file);
      } catch {
        throw new Error("تعذّر حفظ الملف على هذا الجهاز. تحقّق من مساحة التخزين وأعد اختيار الملف.");
      }
    };
    model.retryPdf = id => pdfQueue.retry(id);
    const deleting = new Set();
    model.deleteLecture = async id => {
      requireSession();
      if (!isLectureId(id)) throw new Error("المحاضرة غير متاحة.");
      if (deleting.has(id)) return;
      const lecture = model.lectures.find(item => item.id === id);
      if (!lecture) return;
      if (!navigator.onLine) throw new Error("اتصل بالإنترنت لحذف المحاضرة من الحساب.");
      requireCloudSession(cloudSession?.signal);
      deleting.add(id);
      const ref = doc(db, "students", user.uid, "lectures", id);
      try {
        // First persist a retryable deletion state. Never permanently hide the
        // entry until both the queued copy and cloud PDF have been removed.
        const token = await cloudTransaction(async transaction => {
          const snapshot = await transaction.get(ref);
          const deletionToken = snapshot.get("deletingPdf") === true && snapshot.get("deletionToken")
            ? snapshot.get("deletionToken") : crypto.randomUUID();
          transaction.set(ref, { name: lecture.name, subject: lecture.subject || "", deletingPdf: true, deletionToken }, { merge: true });
          return deletionToken;
        });
        requireSession();
        await pdfQueue.remove(id);
        await studentFile(auth, user, id, fileSession.signal, undefined, "DELETE", token);
        requireSession();
        await cloudTransaction(async transaction => {
          const snapshot = await transaction.get(ref);
          if (snapshot.get("deletionToken") !== token) throw new Error("تغيّرت المحاضرة على جهاز آخر.");
          transaction.update(ref, { deleted: true, deletingPdf: false, hasPrivatePdf: false, deletedAt: serverTimestamp() });
        });
      } finally { deleting.delete(id); }
    };
  }

  model.saveSummary = (lectureId, text) => {
    requireSession();
    if (!isLectureId(lectureId) || !model.lectures.some(item => item.id === lectureId) ||
        typeof text !== "string" || new TextEncoder().encode(text).byteLength > 800 * 1024) {
      throw new Error("تعذّر حفظ الملخص. تحقّق من حجم النص.");
    }
    const ref = doc(db, "students", user.uid, "studyPlans", "summary-" + lectureId);
    const lectureRef = doc(db, "students", user.uid, "lectures", lectureId);
    const updatedAt = new Date().toISOString();
    return cloudTransaction(async transaction => {
      const current = await transaction.get(lectureRef);
      if (current.get("deleted") || current.get("deletingPdf")) throw new Error("المحاضرة غير متاحة.");
      // Retain empty summaries as deletion markers to prevent legacy restoration.
      transaction.set(ref, { kind: "lectureSummary", lectureId, text, updatedAt });
      return updatedAt;
    });
  };
  model.changeSubject = action => {
    requireSession();
    const ref = doc(db, "students", user.uid, "studyPlans", subjectCatalogId);
    return cloudTransaction(async transaction => {
      requireSession();
      const snapshot = await transaction.get(ref);
      requireSession();
      const registry = window.MedStepSubjects;
      const entries = registry.catalog(snapshot.exists() ? JSON.parse(snapshot.get("entries")) : []);
      const next = registry.change(entries, action);
      transaction.set(ref, { kind: "subjectCatalog", entries: JSON.stringify(next), updatedAt: serverTimestamp() });
      return next;
    });
  };

  async function saveAssessment(dataset, assessment) {
    requireSession();
    const payload = assessmentPayload(dataset, assessment, assessment.id);
    if (!payload || payload.bytes > 900 * 1024) throw new Error("تعذّر حفظ السجل. راجع محتواه وحجمه.");
    const ref = doc(db, "students", user.uid, dataset, assessment.id);
    await cloudTransaction(async transaction => {
      requireSession();
      const current = await transaction.get(ref);
      requireSession();
      if (current.exists()) {
        if (current.get("assessment") === payload.serialized) return;
        throw new Error("يوجد سجل مختلف بالمعرّف نفسه.");
      }
      const sourceLectureName = model.lectures.find(lecture => lecture.id === assessment.lectureId)?.name;
      transaction.set(ref, { assessment: payload.serialized, createdAt: serverTimestamp(), ...(sourceLectureName ? { sourceLectureName } : {}) });
    });
  }

  model.saveQuiz = quiz => saveAssessment("quizzes", quiz);
  model.saveResult = result => saveAssessment("results", result);
  model.deleteQuiz = id => {
    requireSession();
    if (!isStudyAssessmentId(id)) throw new Error("الاختبار غير متاح.");
    return cloudTransaction(async transaction => {
      requireSession();
      const ref = doc(db, "students", user.uid, "quizzes", id);
      const existing = await transaction.get(ref);
      requireSession();
      if (existing.exists()) transaction.delete(ref);
    });
  };

  function planTransaction(id, change) {
    requireSession();
    if (!isPlanId(id)) throw new Error("الخطة غير متاحة.");
    const ref = doc(db, "students", user.uid, "studyPlans", id);
    return cloudTransaction(async transaction => {
      requireSession();
      const snapshot = await transaction.get(ref);
      requireSession();
      return change(transaction, ref, snapshot);
    });
  }

  function serializePlan(raw) {
    const plan = normalizePlan(raw, raw.id);
    if (!plan) throw new Error("تعذّر حفظ بيانات الخطة.");
    const value = JSON.stringify(plan);
    if (new TextEncoder().encode(value).byteLength > 800 * 1024) throw new Error("تجاوزت الخطة حجم الحفظ المتاح.");
    return value;
  }

  model.createPlan = raw => planTransaction(raw.id, (transaction, ref, snapshot) => {
    const plan = serializePlan(raw);
    if (snapshot.exists()) {
      if (snapshot.get("plan") === plan) return;
      throw new Error("يوجد سجل مختلف بالمعرّف نفسه.");
    }
    const sourceLectures = model.lectures.filter(lecture => raw.lectureIds.includes(lecture.id)).map(({ id, name, subject }) => ({ id, name, subject }));
    transaction.set(ref, { kind: "plan", plan, sourceLectures: JSON.stringify(sourceLectures), createdAt: serverTimestamp() });
  });
  model.updatePlan = (id, change) => planTransaction(id, (transaction, ref, snapshot) => {
    const plan = readPlan(snapshot);
    if (!plan) throw new Error("الخطة غير متاحة في حسابك.");
    change(plan);
    transaction.update(ref, { plan: serializePlan(plan), updatedAt: serverTimestamp() });
  });
  model.deletePlan = id => planTransaction(id, (transaction, ref, snapshot) => {
    if (readPlan(snapshot)) transaction.delete(ref);
  });
  model.setLectureStep = (lectureId, step, checked) => {
    requireSession();
    if (!isLectureId(lectureId) || !lectureStepKeys.includes(step)) throw new Error("هذه الخطوة غير متاحة.");
    const lecture = model.lectures.find(item => item.id === lectureId);
    if (!lecture) throw new Error("هذه المحاضرة غير متاحة.");
    const ref = doc(db, "students", user.uid, "studyPlans", "progress-" + lectureId);
    return cloudTransaction(async transaction => {
      requireSession();
      const snapshot = await transaction.get(ref);
      requireSession();
      const steps = normalizeLectureSteps(snapshot.data()?.steps);
      transaction.set(ref, { kind: "lectureProgress", lectureId, steps: { ...steps, [step]: checked === true },
        sourceLectureName: lecture.name, sourceLectureSubject: lecture.subject });
    });
  };

  const announce = () => window.dispatchEvent(new Event("medstep-study-records"));
  function stop(message) {
    if (stopped) return;
    stopped = true;
    fileSession.abort();
    disconnectCloud();
    clearTimeout(retryCloud);
    preferenceSync?.disconnect();
    recordQueue.pause();
    unsubscribeAuth();
    snapshots.clear();
    Object.assign(model, records(), { active: false });
    document.documentElement.classList.remove(readyClass);
    status.textContent = message;
    if (embedded) status.hidden = !message;
    if (appReady) announce();
  }

  function publish() {
    if (stopped || !appReady || (!embedded && snapshots.size !== datasets.length)) return;
    if (auth.currentUser?.uid !== user.uid) {
      stop("تغيّرت جلسة الحساب. ارجع إلى الحساب لفتح المكتبة.");
      return;
    }
    const first = !model.active;
    const rows = dataset => snapshots.get(dataset) ?? [];
    const quizzes = readAssessments("quizzes", rows("quizzes"));
    const results = readAssessments("results", rows("results"));
    const data = projectStudy(rows("lectures"), rows("cards"), rows("notes"), quizzes, results, rows("studyPlans"));
    const focusById = new Map(data.focusSessions.map(session => [session.id, session]));
    // Keep the acknowledged patch visible until its snapshot arrives.
    for (const [id, entry] of [...committedRecords, ...recordQueue.entries()]) {
      if (entry.kind === "focusSession") {
        const session = normalizeFocusSession(entry.values);
        if (session) focusById.set(session.id, session);
      } else if (entry.kind === "nuwaChat") {
        const lectureId = entry.committed ? entry.lectureId : entry.values.lectureId;
        if (nuwaRecordId(lectureId) === id) {
          const record = entry.committed ? entry.values : applyNuwaEdit(data.nuwaChats[lectureId], entry.values);
          if (record) data.nuwaChats[lectureId] = record;
        }
      } else if (entry.kind === "readerAnnotations") {
        const lectureId = id.slice("reader-".length);
        if (!data.deleted.has(lectureId)) data.notes[lectureId] = { ...data.notes[lectureId], ...(entry.committed ? entry.values : applyAnnotationEdits(data.notes[lectureId], entry.values)) };
      }
    }
    data.focusSessions = [...focusById.values()];
    data.nuwaChatsReady = snapshots.has("studyPlans");
    if (pdfQueue) data.lectures = pdfQueue.project(data.lectures, data.deleted);
    delete data.deleted;
    Object.assign(model, data, { active: true });
    window.MedStepFocus?.syncSessions?.(data.focusSessions);
    announce();
    if (embedded) {
      if (pausedSync) { status.hidden = false; status.textContent = "مزامنة الحساب متوقفة على هذا الجهاز. استأنفها من الإعدادات."; }
      else if (snapshots.size === datasets.length) { status.hidden = true; status.textContent = ""; }
    } else if (first) {
      const requested = new URLSearchParams(location.search).get("view");
      const views = ["cards", "lectures", "quizzes", "stats", "planner"];
      const view = views.includes(requested) ? requested : "cards";
      window.showAppView(view);
      if (view === "quizzes") window.showQuizLanding();
      document.documentElement.classList.add(readyClass);
      status.textContent = "";
    }
  }

  const unsubscribeAuth = onAuthStateChanged(auth, current => {
    if (!current?.emailVerified || current.uid !== user.uid) stop("تغيّرت جلسة الحساب. ارجع إلى الحساب لفتح المكتبة.");
  });
  if (!embedded) window.addEventListener("pagehide", () => stop(""));
  window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });

  function disconnectCloud() {
    recordQueue.pause();
    cloudSession?.abort();
    cloudSession = undefined;
    for (const unsubscribe of listeners.splice(0)) unsubscribe();
  }

  function updateSync(paused) {
    if (stopped) return;
    pausedSync = paused;
    clearTimeout(retryCloud);
    pdfQueue?.setPaused(paused);
    if (paused) {
      disconnectCloud();
      preferenceSync?.disconnect();
      publish();
      return;
    }
    if (cloudSession) return;
    cloudSession = new AbortController();
    const { signal } = cloudSession;
    if (appReady) preferenceSync?.connect();
    recordQueue.resume();
    if (embedded && snapshots.size < datasets.length) { status.hidden = false; status.textContent = "جارٍ تحميل بيانات الحساب…"; }
    for (const dataset of datasets) {
      const path = collection(db, "students", user.uid, dataset);
      listeners.push(onSnapshot(path, { includeMetadataChanges: true }, snapshot => {
        if (signal.aborted || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        if (dataset === "studyPlans") {
          for (const item of snapshot.docs) {
            const ack = committedRecords.get(item.id);
            if (!ack) continue;
            let values = item.get("values");
            if (ack.kind === "readerAnnotations" || ack.kind === "nuwaChat") {
              try { values = JSON.parse(item.get("serialized")); } catch {}
            }
            if (JSON.stringify(values) === JSON.stringify(ack.values) ||
                (ack.kind === "nuwaChat" && values?.revision >= ack.values?.revision)) committedRecords.delete(item.id);
          }
        }
        snapshots.set(dataset, snapshot.docs);
        publish();
      }, () => {
        if (signal.aborted) return;
        if (!embedded) { stop("تعذّر تحميل مكتبة الحساب. أعد فتحها من صفحة الحساب."); return; }
        disconnectCloud();
        preferenceSync?.disconnect();
        status.hidden = false;
        status.textContent = "تعذّر الاتصال بمكتبة الحساب. ستُعاد المحاولة تلقائيًا؛ لم تُحذف بياناتك.";
        retryCloud = setTimeout(() => { if (!stopped && !pausedSync) updateSync(false); }, 5000);
      }));
    }
  }

  if (embedded) watchDeviceSync(user.uid, updateSync, fileSession.signal);
  else updateSync(false);

  return () => {
    appReady = true;
    if (!pausedSync) preferenceSync?.connect();
    publish();
    pdfQueue?.start();
  };
}

if (document.body.classList.contains("student-study")) {
  if (document.documentElement.hasAttribute("data-account-pdfs")) {
    location.replace("/" + location.search);
  } else {
    start().catch(() => {
      document.getElementById("studentStudyStatus").textContent = "تعذّر فتح مكتبة الحساب. ارجع إلى الحساب وحاول مجددًا.";
    });
  }
}
