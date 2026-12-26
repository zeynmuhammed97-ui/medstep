// Private, durable queue for already extracted lecture text. Never touches the
// original PDF or the verified summary. One alarm processes one small batch.
import {queueDocument,documentStatus} from "./document-reading.mjs";
import { RequestError } from "./library-http.mjs";
import { isLectureId } from "./study-plans.mjs";
import { verifyStudent } from "./student-tools-worker.mjs";
import { runLecturePreparation } from "./study-model-pool.mjs";
import { scheduleLectureAlarm as schedule } from "./student-lecture-alarm.mjs";

const prefix = "/api/student/preparation/";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const MAX_BODY = 600000;
const MAX_UNITS = 200;
const MAX_ATTEMPTS = 3;
const MAX_ACTIVE = 4;
const reply = (data, status = 200) => Response.json(data, { status, headers });
const failure = error => error instanceof RequestError
  ? reply({ success: false, error: error.message }, error.status)
  : reply({ success: false, error: "تعذّر الاتصال بطابور التجهيز مؤقتًا." }, 503);

function requestInfo(request) {
  const url = new URL(request.url);
  let id;
  try { id = decodeURIComponent(url.pathname.slice(prefix.length)); } catch {}
  if (!url.pathname.startsWith(prefix) || !isLectureId(id)) throw new RequestError(404, "المحاضرة غير متاحة.");
  if(url.searchParams.get("document")==="1"&&["GET","POST"].includes(request.method))return {id,revision:"document"};
  const revision = url.searchParams.get("revision");
  if (typeof revision !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(revision))
    throw new RequestError(400, "نسخة النص غير صالحة.");
  if (!["GET", "POST"].includes(request.method)) throw new RequestError(405, "طريقة الطلب غير مدعومة.");
  return { id, revision };
}
export async function routeStudentPreparation(request, env, remote = fetch) {
  try {
    requestInfo(request);
    const uid = await verifyStudent(request, env, remote);
    const forwarded = new Headers();
    for (const field of ["Content-Type", "Content-Length"]) if (request.headers.has(field)) forwarded.set(field, request.headers.get(field));
    // Use the existing per-account storage namespace; never accept a UID from
    // a client. PDF deletion and background completion share this object.
    return await env.MEDSTEP_LIBRARY.getByName("student-pdfs:" + uid).fetch(new Request(request, { headers: forwarded }));
  } catch (error) { return failure(error); }
}

function exists(sql, table) {
  return sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", table).toArray().length > 0;
}
function hasPdf(sql, id) {
  return exists(sql, "student_pdfs") &&
    sql.exec("SELECT id FROM student_pdfs WHERE id = ?", id).toArray().length > 0;
}
function ensure(storage) {
  storage.sql.exec(`CREATE TABLE IF NOT EXISTS student_preparation_jobs (
    id TEXT PRIMARY KEY, revision TEXT NOT NULL, job TEXT NOT NULL, state TEXT NOT NULL,
    units TEXT NOT NULL, results TEXT NOT NULL, attempts INTEGER NOT NULL, next_at INTEGER NOT NULL,
    message TEXT NOT NULL
  ) STRICT`);
}
export function deleteStudentPreparation(storage, id) {
  // Called inside the PDF deletion transaction, if the queue has been used.
  if (exists(storage.sql, "student_preparation_jobs"))
    storage.sql.exec("DELETE FROM student_preparation_jobs WHERE id = ?", id);
}
function get(storage, id) {
  return storage.sql.exec("SELECT * FROM student_preparation_jobs WHERE id = ?", id).toArray()[0];
}
function snapshot(row) {
  const results = JSON.parse(row.results);
  return { success: true, state: row.state, total: JSON.parse(row.units).length,
    completed: results.length, results, message: row.message,
    retryAt: row.state === "queued" ? row.next_at : null, revision: row.revision };
}
function validatedUnits(input) {
  const units = input?.units;
  if (!Array.isArray(units) || !units.length || units.length > MAX_UNITS ||
      units.some(u => !Number.isInteger(u?.id) || u.id < 1 || u.id > 100000 ||
        !Number.isInteger(u.originalPage) || u.originalPage < 1 || u.originalPage > 5000 ||
        typeof u.signature !== "string" || !/^[A-Za-z0-9:._-]{1,100}$/.test(u.signature) ||
        typeof u.text !== "string" || !u.text.trim() || u.text.length > 4000 ||
        typeof u.uncertain !== "boolean") ||
      new Set(units.map(u => u.id)).size !== units.length ||
      units.reduce((n, u) => n + u.text.length, 0) > 200000) {
    throw new RequestError(422, "المحاضرة تتجاوز حجم التجهيز الخلفي أو تحتوي مقاطع غير صالحة.");
  }
  return units.map(({id, originalPage, signature, text, uncertain}) => ({id, originalPage, signature, text, uncertain}));
}
export async function studentPreparationOperation(request, storage, readBody, now = Date.now) {
  try {
    const {id, revision} = requestInfo(request);
    // Only files already saved to this student's account are eligible.
    if (!hasPdf(storage.sql, id)) throw new RequestError(404, "احفظ الملف في حسابك قبل التجهيز الخلفي.");
    if(revision==="document"){
      const sql=storage.sql;
      const digest=sql.exec("SELECT digest FROM student_pdfs WHERE id=?",id).toArray()[0].digest;
      if(request.method==="POST")queueDocument(sql,id,digest,true);
      const status=documentStatus(sql,id,digest,new URL(request.url).searchParams.has("details"));
      if(status.state==="queued")await schedule(storage);
      return reply(status);
    }
    ensure(storage);
    if (request.method === "GET") {
      const row = get(storage, id);
      if (!row || row.revision !== revision) throw new RequestError(404, "لا يوجد تجهيز محفوظ لهذه النسخة.");
      // Previous versions assigned every HTTP 429 a midnight deadline.
      // Re-evaluate that ambiguous legacy result once, retaining all progress.
      if(row.state==="queued" && row.message==="بانتظار تجدد الحصة المتاحة على الخادم."){
        row.next_at=Math.min(row.next_at,now()+60000);
        row.message="إعادة التحقق من توفر الخدمة تلقائيًا";
        storage.sql.exec("UPDATE student_preparation_jobs SET next_at=?,message=? WHERE id=? AND job=?",row.next_at,row.message,id,row.job);
      }
      if (row.state === "queued") await schedule(storage, now());
      return reply(snapshot(row));
    }
    let payload;
    const body = await readBody(request, "application/json", MAX_BODY);
    try { payload = JSON.parse(new TextDecoder().decode(body)); }
    catch { throw new RequestError(400, "بيانات التجهيز غير صالحة."); }
    const units = validatedUnits(payload);
    const row = storage.transactionSync(() => {
      // Recheck ownership after the awaited body read, to avoid resurrecting a deleted file.
      if (!hasPdf(storage.sql, id)) throw new RequestError(404, "الملف غير متاح.");
      const existing = get(storage, id);
      if (existing?.revision === revision) {
        const source = new Map(JSON.parse(existing.units).map(u => [u.id, u]));
        // A reconnect can send only the unfinished subset. It may never change
        // the source behind an existing revision or duplicate a model request.
        if (units.some(u => JSON.stringify(source.get(u.id)) !== JSON.stringify(u)))
          throw new RequestError(409, "تغيّر محتوى نسخة التجهيز؛ أعد قراءة الملف.");
        if (existing.state === "error" && payload.retry === true) {
          storage.sql.exec("UPDATE student_preparation_jobs SET state = 'queued', attempts = 0, next_at = ?, message = '' WHERE id = ?", now(), id);
        }
        return get(storage, id);
      }
      if (existing?.state === "queued") throw new RequestError(409, "توجد نسخة أخرى من هذه المحاضرة قيد التجهيز.");
      const active = storage.sql.exec("SELECT COUNT(*) AS count FROM student_preparation_jobs WHERE state = 'queued'").toArray()[0].count;
      if (active >= MAX_ACTIVE) throw new RequestError(422, "يوجد عدد كافٍ من المحاضرات قيد التجهيز، أعد المحاولة لاحقًا.");
      storage.sql.exec("INSERT OR REPLACE INTO student_preparation_jobs VALUES (?, ?, ?, 'queued', ?, '[]', 0, ?, '')",
        id, revision, crypto.randomUUID(), JSON.stringify(units), now());
      return get(storage, id);
    });
    if (row.state === "queued") await schedule(storage, now());
    return reply(snapshot(row), 202);
  } catch (error) { return failure(error); }
}

export async function runStudentPreparationAlarm(storage, env, { now = Date.now, generate = runLecturePreparation } = {}) {
  if (!exists(storage.sql, "student_preparation_jobs")) return;
  const row = storage.sql.exec("SELECT * FROM student_preparation_jobs WHERE state = 'queued' AND next_at <= ? ORDER BY next_at, id LIMIT 1", now()).toArray()[0];
  if (!row) { await schedule(storage, now()); return; }
  const sql = storage.sql;
  if (!hasPdf(sql, row.id)) {
    deleteStudentPreparation(storage, row.id);
    await schedule(storage, now()); return;
  }
  const units = JSON.parse(row.units), results = JSON.parse(row.results);
  const completed = new Set(results.map(u => u.id));
  const pending = units.filter(u => !completed.has(u.id));
  if (!pending.length || row.attempts >= MAX_ATTEMPTS) {
    sql.exec("UPDATE student_preparation_jobs SET state = ?, message = ? WHERE id = ? AND job = ?",
      pending.length ? "error" : "done", pending.length ? "توقّف التجهيز بعد عدة محاولات. أعد المحاولة لاستئناف الأجزاء المتبقية." : "", row.id, row.job);
    await schedule(storage, now()); return;
  }
  const batch = [pending[0]];
  if (pending.length > 1 && pending[0].text.length + pending[1].text.length <= 3400) batch.push(pending[1]);
  // Persist the attempt before awaiting the model. If the alarm is interrupted,
  // the watchdog can retry the current batch, bounded by MAX_ATTEMPTS.
  sql.exec("UPDATE student_preparation_jobs SET attempts = attempts + 1, next_at = ? WHERE id = ? AND job = ?", now() + 120000, row.id, row.job);
  await schedule(storage, now());
  let answer, model, error, quota = false, limited = false, retryMs = 0;
  try {
    const response = await generate({ lecturePreparation: 1, units: batch.map(({id,text,uncertain}) => ({id,text,uncertain})) }, env);
    const data = await response.json();
    limited = response.status === 429;
    quota = limited && data?.code === "daily_quota";
    retryMs = limited ? Number(data?.retryMs)||0 : 0;
    if (!response.ok || !data?.success || !Array.isArray(data.units) ||
        data.units.length !== batch.length || batch.some(u => data.units.filter(a => a.id === u.id && typeof a.draft === "string" && a.draft.trim()).length !== 1))
      throw new Error("Incomplete preparation");
    answer = data.units;
    model = (response.headers.get("X-MedStep-AI-Model") || "").slice(0, 100);
  } catch { error = true; }
  // A deletion or a replacement can occur during the model request.
  storage.transactionSync(() => {
    const latest = get(storage, row.id);
    if (!latest || latest.job !== row.job || !hasPdf(sql, row.id)) return;
    if (error) {
      const attempts = latest.attempts;
      const stopped = attempts >= MAX_ATTEMPTS;
      const next = quota ? (() => { const d = new Date(now()); d.setUTCHours(24, 1, 0, 0); return d.getTime(); })() : now() + Math.max(retryMs,limited ? 60000 * 2 ** (attempts-1) : 30000 * attempts);
      sql.exec("UPDATE student_preparation_jobs SET state = ?, next_at = ?, message = ? WHERE id = ? AND job = ?",
        stopped ? "error" : "queued", next, stopped ? "تعذّر التجهيز بعد عدة محاولات؛ الأجزاء المنجزة محفوظة." :
          quota ? "بانتظار تجدد الحصة اليومية." : limited ? "حدّ مؤقت للطلبات." : "تعذّر تجهيز جزء؛ ستتم إعادة المحاولة.", row.id, row.job);
      return;
    }
    const prepared = [...results, ...batch.map(u => {
      const a = answer.find(item => item.id === u.id);
      return { id: u.id, signature: u.signature, originalPage: u.originalPage, uncertain: u.uncertain,
        heading: a.heading, category: a.category, terms: a.terms, draft: a.draft, model };
    })];
    sql.exec("UPDATE student_preparation_jobs SET state = ?, results = ?, attempts = 0, next_at = ?, message = '' WHERE id = ? AND job = ?",
      prepared.length === units.length ? "done" : "queued", JSON.stringify(prepared), now() + 1000, row.id, row.job);
  });
  await schedule(storage, now());
}
