import { doc, getDocFromServer, runTransaction, serverTimestamp } from "firebase/firestore";
import { assessmentPayload } from "./study-assessments.mjs";
import { isLectureId, normalizeLectureSteps, normalizePlan } from "./study-plans.mjs";

const encoder = new TextEncoder();
const maxRecordBytes = 900 * 1024;
const maxBatchBytes = 2 * 1024 * 1024;
const maxBatchRecords = 20;

function rowsFromBackup({ lectures, cards, lectureNotes, quizzes, results, smartPlans, legacyTasks, lectureSteps, lectureSummaries = {} }) {
  const plans = [...smartPlans];
  if (legacyTasks.length) plans.push({
    id: "legacy-study-tasks", title: "مهام الدراسة من النسخة القديمة", subject: "عام", tasks: legacyTasks,
    lectureIds: legacyTasks.map(task => task.lectureId).filter(Boolean)
  });
  return [
    ...lectures.map(original => ({ dataset: "lectures", original })),
    ...cards.map(original => ({ dataset: "cards", original })),
    ...quizzes.map(original => ({ dataset: "quizzes", original })),
    ...results.map(original => ({ dataset: "results", original })),
    ...plans.map(original => ({ dataset: "studyPlans", original })),
    ...Object.entries(lectureSummaries).map(([lectureId, original]) => ({ dataset: "studyPlans", original, lectureId, summary: true })),
    ...Object.entries(lectureSteps).map(([lectureId, original]) => ({ dataset: "studyPlans", original, lectureId, progress: true })),
    ...Object.entries(lectureNotes).flatMap(([lectureId, lecture]) =>
      Array.isArray(lecture?.notes)
        ? lecture.notes.map(original => ({ dataset: "notes", original, lectureId }))
        : [])
  ];
}

async function backupId(dataset, lectureId, sourceKey) {
  const identity = JSON.stringify([dataset, lectureId ?? null, sourceKey]);
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(identity));
  return "backup-" + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function importCandidates(backup, db, uid) {
  const items = new Map();
  const lectures = new Map(backup.lectures.map(lecture => [lecture.id, lecture]));
  let invalid = 0;
  let oversized = 0;
  let duplicates = 0;
  for (const { dataset, original, lectureId, progress, summary } of rowsFromBackup(backup)) {
    const isLecture = dataset === "lectures";
    const isAssessment = dataset === "quizzes" || dataset === "results";
    const isPlan = dataset === "studyPlans" && !progress && !summary;
    const fields = dataset === "cards"
      ? { question: original?.question, answer: original?.answer }
      : dataset === "notes" ? { text: original?.note } : {};
    if (!original || ((progress || summary) && !isLectureId(lectureId)) || (summary && (typeof original.text !== "string" || !original.text.trim())) ||
        (isLecture && (!isLectureId(original.id) || typeof original.name !== "string" || !original.name.trim())) ||
        Object.values(fields).some(value => typeof value !== "string" || !value.trim())) {
      invalid++;
      continue;
    }

    const originalJson = JSON.stringify(original);
    const hasId = ["number", "string"].includes(typeof original.id) && String(original.id).length > 0;
    const id = isLecture ? original.id : progress ? "progress-" + lectureId : summary ? "summary-" + lectureId
      : await backupId(dataset, lectureId, hasId ? ["id", String(original.id)] : ["content", originalJson]);
    const recordKey = dataset + "/" + id;
    if (items.has(recordKey)) {
      duplicates++;
      continue;
    }

    const sourceId = lectureId ?? (["string", "number"].includes(typeof original.lectureId) ? String(original.lectureId) : undefined);
    const lecture = lectures.get(sourceId);
    const quizId = dataset === "results" && ["string", "number"].includes(typeof original.quizId) && String(original.quizId)
      ? await backupId("quizzes", null, ["id", String(original.quizId)]) : undefined;
    const assessment = isAssessment ? assessmentPayload(dataset, quizId ? { ...original, quizId } : original, id) : null;
    if (isAssessment && !assessment) { invalid++; continue; }
    const plan = isPlan ? normalizePlan(original, id) : null;
    if (isPlan && !plan) { invalid++; continue; }
    const steps = progress ? normalizeLectureSteps(original) : null;
    if (progress && !Object.keys(steps).length) { invalid++; continue; }
    const sourceLectures = plan?.lectureIds.map(id => lectures.get(id)).filter(Boolean);
    let content = { ...fields, sourceBackupRecord: originalJson };
    if (isLecture) content = { name: original.name.trim(), subject: typeof original.subject === "string" ? original.subject.trim() : "" };
    if (assessment) content = { assessment: assessment.serialized };
    if (plan) content = { kind: "plan", plan: JSON.stringify(plan), sourceLectures: JSON.stringify(sourceLectures) };
    if (summary) content = { kind: "lectureSummary", lectureId, text: original.text, updatedAt: typeof original.updatedAt === "string" ? original.updatedAt : "" };
    if (steps) content = { kind: "lectureProgress", lectureId, steps };
    const payload = {
      ...content,
      revision: 1,
      ...(sourceId === undefined ? {} : { sourceLectureId: sourceId }),
      ...(typeof lecture?.name === "string" ? { sourceLectureName: lecture.name } : {}),
      ...(typeof lecture?.subject === "string" ? { sourceLectureSubject: lecture.subject } : {})
    };
    const bytes = encoder.encode(JSON.stringify(payload)).byteLength;
    if (bytes > maxRecordBytes) {
      oversized++;
      continue;
    }

    const ref = doc(db, "students", uid, dataset, id);
    items.set(recordKey, { ref, dataset, progress: progress || summary, payload, bytes });
  }
  return { items: [...items.values()], invalid, oversized, duplicates };
}

function batches(items) {
  const result = [];
  let batch = [];
  let bytes = 0;
  for (const item of items) {
    if (batch.length === maxBatchRecords || bytes + item.bytes > maxBatchBytes) {
      result.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(item);
    bytes += item.bytes;
  }
  if (batch.length) result.push(batch);
  return result;
}

export async function importDeviceStudyRecords(backup, db, uid, requireActive) {
  const candidates = await importCandidates(backup, db, uid);
  let imported = 0;
  for (const group of batches(candidates.items)) {
    requireActive();
    imported += await runTransaction(db, async transaction => {
      requireActive();
      const stored = await Promise.all(group.map(item => transaction.get(item.ref)));
      requireActive();
      let writes = 0;
      for (const [index, document] of stored.entries()) {
        if (document.exists()) continue;
        const item = group[index];
        transaction.set(item.ref, { ...item.payload, createdAt: serverTimestamp() });
        writes++;
      }
      return writes;
    });
  }
  return { imported, skipped: candidates.invalid + candidates.oversized + candidates.duplicates };
}

export function createStudyBackupImport(auth, db) {
  const panel = document.getElementById("backupImportPanel");
  const input = document.getElementById("backupImportFile");
  const status = document.getElementById("backupImportStatus");
  const preview = document.getElementById("backupImportPreview");
  const summary = document.getElementById("backupImportSummary");
  const confirm = document.getElementById("backupImportConfirm");
  const cancel = document.getElementById("backupImportCancel");
  let active;

  const isActive = view => active === view && auth.currentUser === view.user;
  const requireActive = view => {
    if (!isActive(view)) throw new Error("Study session ended");
  };

  function resetPreview() {
    if (active) active.donePreview = undefined;
    input.value = "";
    preview.hidden = true;
    summary.textContent = "";
    confirm.hidden = false;
  }

  function hide() {
    active = undefined;
    resetPreview();
    panel.hidden = true;
    status.textContent = "";
    input.disabled = false;
  }

  function show(user) {
    hide();
    active = { user, busy: false };
    panel.hidden = false;
  }

  input.addEventListener("change", async () => {
    const view = active;
    const file = input.files?.[0];
    if (!file || !view || !isActive(view) || view.busy) return;
    resetPreview();
    view.busy = true;
    input.disabled = true;
    status.textContent = "جارٍ التحقق من النسخة…";
    try {
      const parsed = await window.MedStepBackupFile.readStudyRecords(file);
      requireActive(view);
      const candidates = await importCandidates(parsed, db, view.user.uid);
      const additions = [];
      let existing = 0;
      for (const group of batches(candidates.items)) {
        requireActive(view);
        const stored = await Promise.all(group.map(item => getDocFromServer(item.ref)));
        for (const [index, document] of stored.entries()) {
          if (document.exists()) existing++;
          else additions.push(group[index]);
        }
      }
      requireActive(view);
      view.donePreview = additions;
      const count = dataset => additions.filter(item => item.dataset === dataset && !item.progress).length;
      summary.textContent = [
        "محاضرات ستُضاف إلى القائمة: " + count("lectures"),
        "بطاقات ستُضاف: " + count("cards"),
        "ملاحظات ستُضاف: " + count("notes"),
        "اختبارات ستُضاف: " + count("quizzes"),
        "نتائج ستُضاف: " + count("results"),
        "خطط ستُضاف: " + count("studyPlans"),
        "سجلات تقدّم المحاضرات ستُضاف: " + additions.filter(item => item.progress).length,
        "سجلات موجودة مسبقًا: " + existing,
        "تكرار داخل النسخة: " + candidates.duplicates,
        "سجلات ناقصة: " + candidates.invalid,
        "سجلات أكبر من سعة الاستيراد: " + candidates.oversized
      ].join("\n");
      confirm.hidden = !additions.length;
      preview.hidden = false;
      status.textContent = additions.length ? "راجع المعاينة قبل الحفظ في حسابك." : "لا توجد سجلات جديدة قابلة للاستيراد.";
    } catch {
      if (isActive(view)) status.textContent = "تعذّر فحص النسخة. تحقّق من صحة الملف والاتصال ثم أعد المحاولة.";
    } finally {
      view.busy = false;
      if (isActive(view)) input.disabled = false;
    }
  });

  cancel.addEventListener("click", () => {
    if (!active || active.busy) return;
    resetPreview();
    status.textContent = "تم إلغاء المعاينة.";
  });

  confirm.addEventListener("click", async () => {
    const view = active;
    if (!view || !isActive(view) || view.busy || !view.donePreview?.length) return;
    const selected = view.donePreview;
    resetPreview();
    view.busy = true;
    input.disabled = true;
    status.textContent = "جارٍ حفظ السجلات الجديدة…";
    let imported = 0;
    try {
      for (const group of batches(selected)) {
        requireActive(view);
        const count = await runTransaction(db, async transaction => {
          requireActive(view);
          const stored = await Promise.all(group.map(item => transaction.get(item.ref)));
          requireActive(view);
          let writes = 0;
          for (const [index, document] of stored.entries()) {
            if (document.exists()) continue;
            const item = group[index];
            transaction.set(item.ref, { ...item.payload, createdAt: serverTimestamp() });
            writes++;
          }
          return writes;
        });
        imported += count;
      }
      if (isActive(view)) {
        const addedElsewhere = selected.length - imported;
        status.textContent = "تم استيراد " + imported + " سجل." +
          (addedElsewhere ? " جرى تجاوز " + addedElsewhere + " سجل أُضيف أثناء المعاينة." : "");
      }
    } catch {
      if (isActive(view)) status.textContent = "توقّف الاستيراد بعد حفظ " + imported + " سجل. أعد اختيار النسخة لإكمال الباقي.";
    } finally {
      view.busy = false;
      if (isActive(view)) input.disabled = false;
    }
  });

  return { hide, show };
}
