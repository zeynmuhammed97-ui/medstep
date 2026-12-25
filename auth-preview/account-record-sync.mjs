import { combineNuwaEdits } from "./nuwa-account-sync.mjs";
// Pending changes belong to one verified UID, survive reload and are retried
// only while its cloud session is active. Acknowledged writes are idempotent.
export function createAccountRecordSync({ uid, storage, active, commit, changed, report, online = () => navigator.onLine }) {
  const key = "medstep_account_pending_records:" + uid;
  let pending = {};
  try { pending = JSON.parse(storage.getItem(key) || "{}") || {}; } catch {}
  let enabled = false, running = false, timer;
  function persist(next) {
    try { storage.setItem(key, JSON.stringify(next)); pending = next; return true; }
    catch { report("تعذّر حفظ التغييرات على الجهاز. تحقق من مساحة التخزين."); return false; }
  }
  function enqueue(id, kind, values) {
    if (!active()) return false;
    const previous = pending[id];
    const next = { ...pending, [id]: { kind, values: kind === "readerAnnotations" ? combineAnnotationEdits(previous?.values || {}, values) : kind === "nuwaChat" ? combineNuwaEdits(previous?.values, values) : { ...(previous?.values || {}), ...values } } };
    if (!persist(next)) return false;
    changed();
    report("تغييرات محفوظة على الجهاز بانتظار المزامنة.");
    flush();
    return true;
  }
  async function flush() {
    if (!enabled || running || !online() || !active()) return;
    clearTimeout(timer);
    running = true;
    try {
      for (const [id, entry] of Object.entries(pending)) {
        if (!enabled || !active()) break;
        await commit(id, entry);
        if (!enabled || !active()) break;
        if (pending[id] === entry) {
          const next = { ...pending }; delete next[id];
          if (!persist(next)) break;
        }
        changed();
      }
      if (!Object.keys(pending).length) report("");
    } catch {
      if (enabled && active()) report("تغييرات محفوظة على الجهاز بانتظار المزامنة. ستُعاد المحاولة تلقائيًا.");
    } finally {
      running = false;
      if (enabled && active() && Object.keys(pending).length && online()) timer = setTimeout(flush, 5000);
    }
  }
  return {
    enqueue, flush, entries: () => Object.entries(pending),
    resume() { enabled = true; flush(); },
    pause() { enabled = false; clearTimeout(timer); }
  };
}

const fields = ["drawings", "textBoxes", "bookmarks", "highlights", "highlightUndo", "page"];
export function annotationPatch(before, after) {
  return Object.fromEntries(fields.filter(key => Object.hasOwn(after, key) &&
    JSON.stringify(before?.[key]) !== JSON.stringify(after[key])).map(key => [key, after[key] ?? null]));
}
const collectionKeys = {
  drawings: item => item?.id,
  textBoxes: item => item?.id,
  bookmarks: item => String(item),
  highlights: item => JSON.stringify([item?.page, item?.quote])
};
function indexed(key, items) {
  return new Map((Array.isArray(items) ? items : []).map(item => [collectionKeys[key](item), item])
    .filter(([id]) => typeof id === "string" && id));
}
// Record additions, edits and explicit removals by identity so different
// devices can annotate the same lecture without replacing each other's array.
export function annotationEdits(before, after) {
  const changed = annotationPatch(before, after);
  const result = {};
  for (const [key, value] of Object.entries(changed)) {
    if (!(key in collectionKeys)) { result[key] = { value }; continue; }
    const old = indexed(key, before?.[key]);
    const next = indexed(key, value);
    result[key] = {
      upsert: [...next].filter(([id,item]) => JSON.stringify(old.get(id)) !== JSON.stringify(item)),
      remove: [...old.keys()].filter(id => !next.has(id))
    };
  }
  return result;
}
export function combineAnnotationEdits(before, after) {
  const result = { ...before };
  for (const [key, edit] of Object.entries(after)) {
    if (!(key in collectionKeys) || !before[key]) { result[key] = edit; continue; }
    const upsert = new Map(before[key].upsert || []);
    const remove = new Set(before[key].remove || []);
    for (const id of edit.remove || []) { upsert.delete(id); remove.add(id); }
    for (const [id,item] of edit.upsert || []) { remove.delete(id); upsert.set(id,item); }
    result[key] = { upsert:[...upsert], remove:[...remove] };
  }
  return result;
}
export function applyAnnotationEdits(before, edits) {
  const result = annotationPatch({}, before || {});
  for (const [key, edit] of Object.entries(edits)) {
    if (!fields.includes(key)) continue;
    if (!(key in collectionKeys)) { result[key] = edit.value; continue; }
    const items = indexed(key, result[key]);
    for (const id of edit.remove || []) items.delete(id);
    for (const [id,item] of edit.upsert || []) if (collectionKeys[key](item) === id) items.set(id,item);
    result[key] = [...items.values()];
    if (key === "bookmarks") result[key].sort((a,b)=>a-b);
  }
  return result;
}
export function normalizeFocusSession(raw) {
  if (!raw || !/^focus_[A-Za-z0-9_-]{1,100}$/.test(raw.id) ||
      !["focus", "shortBreak", "longBreak"].includes(raw.phase) ||
      !Number.isFinite(Date.parse(raw.startedAt)) || !Number.isFinite(Date.parse(raw.endedAt)) ||
      !Number.isSafeInteger(raw.actualSeconds) || !Number.isSafeInteger(raw.plannedSeconds) ||
      raw.actualSeconds < 0 || raw.actualSeconds > raw.plannedSeconds || raw.plannedSeconds > 18000 ||
      !["completed", "early"].includes(raw.status)) return null;
  return Object.fromEntries(["id","phase","status","startedAt","endedAt","plannedSeconds","actualSeconds",
    "subjectId","subjectName","lectureId","lectureName","planId","taskId"].map(key =>
      [key, typeof raw[key] === "string" ? raw[key].slice(0, 512) : raw[key] ?? ""]));
}
