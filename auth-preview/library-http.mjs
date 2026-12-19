import { lectureMetadata, MAX_PDF_BYTES, validLibraryId, validLibraryPdf } from "./library-common.mjs";

export const ADMIN_API = "/admin/api/lectures";

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function json(status, data) {
  return Response.json(data, { status });
}

export function adminError(error) {
  return error instanceof RequestError ? json(error.status, { error: error.message })
    : json(503, { error: "خدمة الإدارة التجريبية غير متاحة حاليًا." });
}

export function publisherToken(authorization) {
  const token = /^Bearer ([A-Za-z0-9._-]+)$/.exec(authorization ?? "")?.[1];
  if (!token) throw new RequestError(401, "سجّل الدخول لفتح لوحة الإدارة.");
  return token;
}

async function inputJson(readBody) {
  const input = await readBody("application/json", 8192);
  try { return JSON.parse(new TextDecoder().decode(input)); }
  catch { throw new RequestError(400, "تعذّر قراءة البيانات المرسلة."); }
}

function expectedRevision(headers) {
  const revision = Number(/^"([1-9][0-9]*)"$/.exec(headers.get("If-Match") ?? "")?.[1]);
  if (!Number.isSafeInteger(revision)) throw new RequestError(428, "حدّث بيانات المحاضرة قبل التعديل.");
  return revision;
}

function requireMetadata(input) {
  const metadata = lectureMetadata(input);
  if (!metadata) throw new RequestError(400, "أدخل عنوان المحاضرة والمادة والوصف ضمن الأطوال المحددة.");
  return metadata;
}

export function verifyBodyHeaders(headers, type, limit) {
  if (headers.get("Content-Type")?.split(";", 1)[0] !== type) throw new RequestError(415, "نوع البيانات غير مدعوم.");
  if (Number(headers.get("Content-Length")) > limit) throw new RequestError(413, "حجم البيانات يتجاوز الحد المتاح.");
}

export function pdfResponse(id, file, disposition) {
  if (!file) throw new RequestError(404, "ملف المحاضرة غير متاح.");
  return new Response(file, { headers: {
    "Content-Type": "application/pdf", "Content-Length": file.size ?? file.byteLength,
    "Content-Disposition": `${disposition}; filename="${id}.pdf"`, "Content-Security-Policy": "sandbox"
  } });
}

export async function adminOperation({ method, path, headers, readBody, store }) {
  if (path === ADMIN_API && method === "GET") return json(200, store.list());
  const [, id, action] = /^\/admin\/api\/lectures\/([a-z0-9-]+)(?:\/(pdf|status))?$/.exec(path) ?? [];
  if (!validLibraryId(id)) throw new RequestError(404, "المحاضرة غير متاحة.");

  if (method === "PUT" && !action) {
    const row = store.createDraft(id, requireMetadata(await inputJson(readBody)));
    if (!row) throw new RequestError(409, "هذا المعرّف مستخدم لإصدار مختلف.");
    return json(201, row);
  }
  if (method === "GET" && action === "pdf") return pdfResponse(id, await store.pdf(id), "attachment");
  if (!store.entry(id)) throw new RequestError(404, "المحاضرة غير متاحة.");

  let row;
  if (method === "PATCH" && !action) {
    row = store.editDraft(id, expectedRevision(headers), requireMetadata(await inputJson(readBody)));
  } else if (method === "PUT" && action === "pdf") {
    const revision = expectedRevision(headers);
    const file = await readBody("application/pdf", MAX_PDF_BYTES);
    if (!validLibraryPdf(file)) throw new RequestError(415, "اختر ملف PDF صالحًا بحجم لا يتجاوز 20 ميغابايت.");
    row = store.setPdf(id, revision, file);
  } else if (method === "POST" && action === "status") {
    const revision = expectedRevision(headers);
    const { status } = (await inputJson(readBody)) ?? {};
    if (!["draft", "published"].includes(status)) throw new RequestError(400, "حالة النشر غير صالحة.");
    const current = store.entry(id);
    if (status === "published" && !current?.hasFile) throw new RequestError(409, "أضف ملف PDF إلى المسودّة أولًا.");
    row = store.setStatus(id, revision, status);
  } else {
    throw new RequestError(405, "العملية غير متاحة.");
  }

  if (!row) throw new RequestError(409, "تغيّرت المحاضرة أو لم تعد مسودّة. حدّث القائمة ثم أعد المحاولة.");
  return json(200, row);
}
