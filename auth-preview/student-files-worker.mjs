import { MAX_PDF_BYTES, validLibraryPdf } from "./library-common.mjs";
import { RequestError } from "./library-http.mjs";
import { isLectureId } from "./study-plans.mjs";
import { verifyStudent } from "./student-tools-worker.mjs";

const path = /^\/api\/student\/files\/([A-Za-z0-9_.:~-]{1,256})$/;
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const maxStudentBytes = 100 * 1024 * 1024;
const partSize = 1024 * 1024;

function requestLectureId(request) {
  const id = path.exec(new URL(request.url).pathname)?.[1];
  if (!isLectureId(id)) throw new RequestError(404, "ملف المحاضرة غير متاح.");
  return id;
}

function errorResponse(error, phase) {
  const expected = error instanceof RequestError;
  if (!expected) console.warn("MedStep student PDF unavailable", phase);
  const message = phase === "account_verification"
    ? "تعذّر التحقق من جلسة الحساب مؤقتًا."
    : "تعذّر الوصول إلى ملفات الحساب مؤقتًا.";
  return Response.json({ error: expected ? error.message : message,
    ...(!expected ? { code: phase + "_unavailable" } : {}) },
    { status: expected ? error.status : 503, headers: privateHeaders });
}

export async function routeStudentFile(request, env, remote = fetch) {
  let phase = "account_verification";
  try {
    requestLectureId(request);
    if (!["GET", "PUT"].includes(request.method)) throw new RequestError(405, "طريقة الطلب غير مدعومة.");
    const uid = await verifyStudent(request, env, remote);
    phase = "file_storage";
    const headers = new Headers();
    for (const field of ["Content-Type", "Content-Length"]) {
      if (request.headers.has(field)) headers.set(field, request.headers.get(field));
    }
    const object = env.MEDSTEP_LIBRARY.getByName("student-pdfs:" + uid);
    return await object.fetch(new Request(request, { headers }));
  } catch (error) {
    return errorResponse(error, phase);
  }
}

export async function studentFileOperation(request, storage, readBody) {
  try {
    const id = requestLectureId(request);
    const sql = storage.sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS student_pdfs (
      id TEXT PRIMARY KEY, bytes INTEGER NOT NULL, digest TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS student_pdf_parts (
      id TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, part)
    ) STRICT;`);
    const row = () => sql.exec("SELECT bytes, digest FROM student_pdfs WHERE id = ?", id).toArray()[0];
    if (request.method === "GET") {
      const info = row();
      if (!info) throw new RequestError(404, "ملف المحاضرة غير متاح.");
      const parts = sql.exec("SELECT data FROM student_pdf_parts WHERE id = ? ORDER BY part", id).toArray();
      const file = new Blob(parts.map(part => part.data), { type: "application/pdf" });
      if (file.size !== info.bytes) throw new Error("Incomplete account PDF");
      return new Response(file, { headers: {
        ...privateHeaders, "Content-Type": "application/pdf", "Content-Length": String(file.size),
        "Content-Disposition": "attachment; filename=lecture.pdf", "Content-Security-Policy": "sandbox"
      } });
    }
    if (request.method !== "PUT") throw new RequestError(405, "طريقة الطلب غير مدعومة.");
    const bytes = await readBody(request, "application/pdf", MAX_PDF_BYTES);
    if (!validLibraryPdf(bytes)) throw new RequestError(400, "اختر ملف PDF صالحًا.");
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const digest = Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
    const created = storage.transactionSync(() => {
      const existing = row();
      if (existing) {
        if (existing.digest !== digest) throw new RequestError(409, "يوجد ملف مختلف محفوظ لهذه المحاضرة.");
        return false;
      }
      const total = sql.exec("SELECT COALESCE(SUM(bytes), 0) AS total FROM student_pdfs").toArray()[0].total;
      if (total + bytes.byteLength > maxStudentBytes) {
        throw new RequestError(422, "بلغ حسابك حد تخزين ملفات المحاضرات، ١٠٠ ميغابايت.");
      }
      sql.exec("INSERT INTO student_pdfs (id, bytes, digest) VALUES (?, ?, ?)", id, bytes.byteLength, digest);
      for (let offset = 0; offset < bytes.byteLength; offset += partSize) {
        sql.exec("INSERT INTO student_pdf_parts (id, part, data) VALUES (?, ?, ?)",
          id, offset / partSize, bytes.slice(offset, offset + partSize).buffer);
      }
      return true;
    });
    return Response.json({ bytes: bytes.byteLength }, { status: created ? 201 : 200, headers: privateHeaders });
  } catch (error) {
    return errorResponse(error, "file_storage");
  }
}
