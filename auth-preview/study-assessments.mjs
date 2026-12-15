const optionKeys = ["a", "b", "c", "d"];
const encoder = new TextEncoder();

export const isStudyAssessmentId = value => typeof value === "string" && /^[\w:~-]{1,256}$/.test(value);

function text(value) {
  return typeof value === "string" ? value : "";
}

function date(value) {
  const timestamp = Date.parse(text(value));
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : "";
}

function number(value) {
  return typeof value === "number" || text(value).trim() ? Number(value) : NaN;
}

function question(raw) {
  if (!text(raw?.prompt).trim() || !optionKeys.every(key => text(raw.options?.[key]).trim())) return null;
  const correctOption = text(raw.correctOption).toLowerCase();
  if (!optionKeys.includes(correctOption)) return null;
  const options = Object.fromEntries(optionKeys.map(key => [key, raw.options[key]]));
  return { prompt: raw.prompt, options, correctOption, explanation: text(raw.explanation) };
}

export function assessmentRecord(dataset, raw, id) {
  if (!isStudyAssessmentId(id) || !raw || typeof raw !== "object") return null;
  const { lectureId, subject } = raw;
  const common = {
    id, title: text(raw.title).trim() || "اختبار", subject: text(subject).trim(),
    lectureId: ["string", "number"].includes(typeof lectureId) ? String(lectureId) : ""
  };
  if (dataset === "quizzes") {
    if (!Array.isArray(raw.questions) || !raw.questions.length) return null;
    const questions = raw.questions.map(question);
    if (questions.includes(null)) return null;
    const duration = number(raw.durationMinutes);
    return { ...common, durationMinutes: duration > 0 ? Math.min(duration, 300) : 25, questions, createdAt: date(raw.createdAt) };
  }
  if (dataset !== "results") return null;
  const score = number(raw.score);
  const total = number(raw.total);
  if (!Number.isSafeInteger(score) || !Number.isSafeInteger(total) || total < 1 || score < 0 || score > total) return null;
  return {
    ...common, quizId: typeof raw.quizId === "number" ? String(raw.quizId) : text(raw.quizId), score, total, percentage: Math.round(score / total * 100),
    completedAt: date(raw.completedAt),
    missedQuestions: Array.isArray(raw.missedQuestions) ? raw.missedQuestions.map(question).filter(Boolean) : []
  };
}

export function assessmentPayload(dataset, raw, id) {
  const record = assessmentRecord(dataset, raw, id);
  if (!record) return null;
  const serialized = JSON.stringify(record);
  return { serialized, bytes: encoder.encode(serialized).byteLength };
}

export function readAssessments(dataset, docs) {
  const dateField = dataset === "quizzes" ? "createdAt" : "completedAt";
  return docs.flatMap(snapshot => {
    try {
      const data = snapshot.data();
      const record = assessmentRecord(dataset, JSON.parse(data.assessment), snapshot.id);
      return record ? [{ ...record, sourceLectureName: text(data.sourceLectureName) }] : [];
    } catch {
      return [];
    }
  }).sort((a, b) => b[dateField].localeCompare(a[dateField]));
}
