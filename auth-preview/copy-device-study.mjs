import { collection, connectFirestoreEmulator, doc, getDocFromServer, getFirestore, runTransaction, serverTimestamp } from "firebase/firestore";
import { importDeviceStudyRecords } from "./study-backup-import.mjs";
import { studentFile } from "./student-file-client.mjs";
import { isLectureId } from "./study-plans.mjs";
import { FIRESTORE_HOST, FIRESTORE_PORT } from "./preview-config.mjs";

const previews = new WeakSet();

export async function copyDeviceStudy(auth, user, progress, signal, localPreview, { repairLecturesOnly = false } = {}) {
  const requireActive = () => {
    signal.throwIfAborted();
    if (auth.currentUser?.uid !== user.uid || !user.emailVerified) throw new Error("انتهت جلسة الحساب.");
  };
  requireActive();
  const backup = window.MedStepBackupFile?.readDeviceStudyRecords();
  if (!backup) throw new Error("تعذّر قراءة بيانات الجهاز. حدّث الصفحة وأعد المحاولة.");
  const db = getFirestore(auth.app);
  if (localPreview && !window.MedStepStudyPreview && !previews.has(db)) {
    connectFirestoreEmulator(db, FIRESTORE_HOST, FIRESTORE_PORT);
    previews.add(db);
  }
  const records = repairLecturesOnly ? { ...backup, cards: [], lectureNotes: {}, quizzes: [], results: [], smartPlans: [], legacyTasks: [], lectureSteps: {} } : backup;
  const { imported, skipped } = await importDeviceStudyRecords(records, db, user.uid, requireActive);
  const lectures = collection(db, "students", user.uid, "lectures");
  const unavailable = [];
  const failed = [];
  let pdfs = 0;
  for (const lecture of backup.lectures) {
    requireActive();
    if (!isLectureId(lecture.id) || !lecture.name?.trim()) continue;
    try {
      const ref = doc(lectures, lecture.id);
      const saved = await getDocFromServer(ref);
      requireActive();
      if (!saved.exists() || saved.get("deleted") === true || saved.get("deletingPdf") === true || saved.get("hasPrivatePdf") === true) continue;
      const file = await window.MedStepBackupFile.readDeviceLecturePdf(lecture.id);
      requireActive();
      if (!file) {
        unavailable.push(lecture.name + " (الملف الأصلي غير متاح)");
        continue;
      }
      progress("جارٍ مزامنة «" + lecture.name + "»…");
      await studentFile(auth, user, lecture.id, signal, file);
      await runTransaction(db, async transaction => {
        requireActive();
        const stored = await transaction.get(ref);
        requireActive();
        if (!stored.exists() || stored.get("deleted") === true || stored.get("deletingPdf") === true) return;
        if (stored.get("hasPrivatePdf") !== true) transaction.update(ref, { hasPrivatePdf: true, pdfSyncedAt: serverTimestamp() });
      });
      pdfs++;
    } catch (error) {
      requireActive();
      const reason = error.code === "permission-denied"
        ? "تعذّر حفظ سجل المحاضرة في الحساب."
        : error.retryable !== undefined ? error.message : "تعذّر الاتصال أثناء رفع الملف.";
      failed.push({ name: lecture.name, reason });
    }
  }
  return { imported, skipped: skipped + (backup.unreadable || 0), pdfs, unavailable, failed };
}
