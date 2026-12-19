import { adminError, adminOperation, publisherToken, RequestError, verifyBodyHeaders } from "./library-http.mjs";
import { previewPublisherAuth } from "./preview-publisher-auth.mjs";

export { ADMIN_API } from "./library-http.mjs";

async function requirePublisher(request) {
  const token = publisherToken(request.headers.authorization);
  const auth = previewPublisherAuth();
  let decoded;
  try { decoded = await auth.verifyIdToken(token, true); }
  catch { throw new RequestError(401, "انتهت جلسة الدخول. سجّل الدخول مجددًا."); }
  if (decoded.email_verified !== true || decoded.medstepPublisher !== true) {
    throw new RequestError(403, "تحتاج إلى حساب مؤكّد لديه صلاحية النشر.");
  }
  const user = await auth.getUser(decoded.uid);
  if (user.disabled || !user.emailVerified || user.customClaims?.medstepPublisher !== true) {
    throw new RequestError(403, "صلاحية النشر غير متاحة لهذا الحساب.");
  }
}

async function body(request, headers, type, limit) {
  verifyBodyHeaders(headers, type, limit);
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new RequestError(413, "حجم البيانات يتجاوز الحد المتاح.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

export async function serveLibraryAdmin(request, response, path, getStore) {
  const headers = new Headers(request.headers);
  let result;
  try {
    await requirePublisher(request);
    result = await adminOperation({ method: request.method, path, headers, store: await getStore(),
      readBody: (type, limit) => body(request, headers, type, limit) });
  } catch (error) {
    if (!request.complete) response.setHeader("Connection", "close");
    result = adminError(error);
  }
  const payload = Buffer.from(await result.arrayBuffer());
  response.writeHead(result.status, Object.fromEntries(result.headers)).end(payload);
}
