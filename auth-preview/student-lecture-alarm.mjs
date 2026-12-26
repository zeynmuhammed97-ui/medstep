// Both lecture queues share one Durable Object alarm. Always consider their
// earliest due work so a quota delay in one cannot postpone the other.
export function hasLectureTable(sql, table) {
  return sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", table).toArray().length > 0;
}
export function nextLectureWork(storage) {
  const sql = storage.sql;
  return ["student_document_jobs", "student_preparation_jobs", "student_ocr_pages", "student_ocr_visuals"].flatMap(table => {
    if (!hasLectureTable(sql, table)) return [];
    const due = sql.exec("SELECT MIN(next_at) AS due FROM " + table + " WHERE state = 'queued'").toArray()[0]?.due;
    return due == null ? [] : [{table, due: Number(due)}];
  }).sort((a,b) => a.due - b.due)[0];
}
export async function scheduleLectureAlarm(storage, now = Date.now()) {
  const work = nextLectureWork(storage);
  if (!work) return;
  const desired = Math.max(now + 100, work.due);
  const alarm = await storage.getAlarm();
  if (alarm === null || alarm !== desired) await storage.setAlarm(desired);
}
