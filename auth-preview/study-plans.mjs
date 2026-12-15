const planStatuses = ["active", "paused", "completed", "archived"];
const taskKinds = ["task", "study", "review"];
export const lectureStepKeys = ["read", "summary", "quiz", "cards"];
export const isPlanId = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
export const isLectureId = value => typeof value === "string" && /^[A-Za-z0-9_.:~-]{1,256}$/.test(value) &&
  !["__proto__", "constructor", "prototype"].includes(value);
const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
const text = value => typeof value === "string" ? value : "";
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(text(value)) ? value : "";
const number = value => (typeof value === "number" || text(value).trim()) && Number.isFinite(Number(value)) ? Number(value) : 0;
const lectureId = value => typeof value === "number" ? String(value) : text(value);

export function normalizeLectureSteps(raw) {
  return Object.fromEntries(lectureStepKeys.filter(key => typeof raw?.[key] === "boolean").map(key => [key, raw[key]]));
}

export function normalizePlan(raw, id) {
  if (!record(raw) || !isPlanId(id) || !text(raw.title).trim() || !text(raw.subject).trim()) return null;
  const taskIds = new Set();
  const tasks = (Array.isArray(raw.tasks) ? raw.tasks : []).filter(task => record(task) && text(task.title).trim()).map((task, index) => {
    let taskId = typeof task.id === "number" ? String(task.id) : text(task.id);
    if (!isPlanId(taskId) || taskIds.has(taskId)) {
      taskId = `imported-${index}`;
      while (taskIds.has(taskId)) taskId += "-";
    }
    taskIds.add(taskId);
    return {
      ...task, id: taskId, title: task.title, date: date(task.date) || date(task.scheduledDate),
      duration: Math.max(0, number(task.duration)), kind: taskKinds.includes(task.kind) ? task.kind : "task",
      completed: task.completed === true
    };
  });
  return {
    ...raw, id, title: raw.title, subject: raw.subject,
    type: raw.type === "exam" ? "exam" : "subject", examDate: date(raw.examDate),
    status: planStatuses.includes(raw.status) ? raw.status : "active", priority: Math.max(1, Math.min(3, number(raw.priority) || 2)),
    createdAt: text(raw.createdAt), tasks,
    lectureIds: [...new Set((Array.isArray(raw.lectureIds) ? raw.lectureIds : []).map(lectureId).filter(isLectureId))],
    sessions: (Array.isArray(raw.sessions) ? raw.sessions : []).filter(record).map(session => ({
      ...session, title: text(session.title), startedAt: text(session.startedAt), actualSeconds: Math.max(0, number(session.actualSeconds))
    })),
    settings: record(raw.settings) ? raw.settings : {}, scheduleSettings: record(raw.scheduleSettings) ? raw.scheduleSettings : {},
    lecturePageCounts: record(raw.lecturePageCounts) ? raw.lecturePageCounts : {}
  };
}

export function readPlan(snapshot) {
  const data = snapshot.data();
  if (data?.kind !== "plan" || typeof data.plan !== "string") return null;
  try { return normalizePlan(JSON.parse(data.plan), snapshot.id); }
  catch { return null; }
}
