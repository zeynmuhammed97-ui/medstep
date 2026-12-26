import { RequestError } from "./library-http.mjs";
import { runStudyGenerator } from "./study-model-pool.mjs";
import { runLectureVision, VISION_MAX_BYTES } from "./lecture-vision.mjs";

const tools = new Map([
  ["/api/student/nuwa-benchmark", { endpoint: "nuwa-benchmark", maxBytes: 100 }],
  ["/api/student/assistant", { endpoint: "assistant", maxBytes: 24000 }],
  ["/api/student/quiz", { endpoint: "generate", maxBytes: 190000 }],
  ["/api/student/vision", { endpoint: "vision", maxBytes: VISION_MAX_BYTES }]
]);
const upstreamOrigin = "https://medstep-quiz.zeynmuhammed97.workers.dev";
const responseHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const unauthorized = () => new RequestError(401, "سجّل دخولك إلى MedStep لاستخدام هذه الأداة.");

export async function verifyStudent(request, env, remote = fetch) {
  const token = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!token || token.length > 8192) throw unauthorized();
  const project = env.MEDSTEP_FIREBASE_PROJECT_ID;
  if (!project || !env.MEDSTEP_FIREBASE_WEB_KEY) throw new Error("Student verification is not configured");
  let claims;
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")));
  } catch { throw unauthorized(); }
  const now = Math.floor(Date.now() / 1000);
  if (claims?.aud !== project || claims.iss !== "https://securetoken.google.com/" + project ||
      typeof claims.sub !== "string" || !claims.sub || !Number.isFinite(claims.exp) || claims.exp <= now ||
      !Number.isFinite(claims.auth_time) || claims.auth_time > now + 60) throw unauthorized();

  // Identity Toolkit validates the ID token. The decoded claims above only
  // constrain the expected project and are not proof of authentication.
  const lookup = new URL("https://identitytoolkit.googleapis.com/v1/accounts:lookup");
  lookup.searchParams.set("key", env.MEDSTEP_FIREBASE_WEB_KEY);
  const response = await remote(lookup, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken: token }),
    redirect: "error",
    signal: AbortSignal.timeout(8000)
  });
  if ([400, 401, 403].includes(response.status)) throw unauthorized();
  if (!response.ok) throw new Error("Student verification unavailable");
  const { users } = await response.json();
  const user = users?.length === 1 ? users[0] : null;
  if (!user || user.localId !== claims.sub || user.disabled === true ||
      (user.validSince && claims.auth_time < Number(user.validSince))) throw unauthorized();
  if (user.emailVerified !== true) throw new RequestError(403, "أكّد بريدك الإلكتروني لاستخدام هذه الأداة.");
  return user.localId;
}

export async function routeStudentTool(request, env, readBody, remote = fetch) {
  let upstream = false;
  try {
    const tool = tools.get(new URL(request.url).pathname);
    if (!tool) throw new RequestError(404, "الأداة غير متاحة.");
    if (request.method !== "POST") throw new RequestError(405, "طريقة الطلب غير مدعومة.");
    await verifyStudent(request, env, remote);
    if (tool.endpoint === "nuwa-benchmark" && new URL(request.url).hostname !== "medstep-staging.zeynmuhammed97.workers.dev") {
      throw new RequestError(403, "هذا الفحص مخصص للنسخة التجريبية.");
    }
    const body = await readBody("application/json", tool.maxBytes);
    upstream = true;
    if (tool.endpoint === "nuwa-benchmark") {
      let payload;
      try {payload=JSON.parse(new TextDecoder().decode(body));} catch {}
      if (!payload || Array.isArray(payload) || typeof payload !== "object" || (Object.keys(payload).length && !(Object.keys(payload).length===1&&["long","expansion"].includes(payload.kind)))) throw new RequestError(400,"طلب فحص غير صالح.");
      const kind=payload.kind??"short";
      // Internal fixed object, globally rate-limited and without user credentials.
      if(!env.MEDSTEP_LIBRARY?.getByName)throw new RequestError(503,"الفحص غير متاح.");
      return env.MEDSTEP_LIBRARY.getByName("nuwa-benchmark").fetch(new Request("https://medstep-internal/nuwa-benchmark"+(kind==="short"?"":"?kind="+kind),{method:"POST"}));
    }
    if (tool.endpoint === "vision") return await runLectureVision(body, env);
    let preparation = false;
    if (tool.endpoint === "assistant") {
      try { preparation = JSON.parse(new TextDecoder().decode(body))?.lecturePreparation === 1; } catch {}
    }
    const result = preparation || typeof env.AI?.run === "function"
      ? await runStudyGenerator(tool.endpoint, body, env)
      : await remote(new URL(tool.endpoint, upstreamOrigin + "/"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(50000)
      });
    const diagnosticHeaders = {};
    const zaiStatus = result.headers.get("X-MedStep-ZAI-Status");
    if (zaiStatus && new URL(request.url).hostname === "medstep-staging.zeynmuhammed97.workers.dev") {
      diagnosticHeaders["X-MedStep-ZAI-Status"] = zaiStatus;
    }
    if (!result.ok) {
      const data = await result.json().catch(() => null);
      const error = typeof data?.error === "string" ? data.error : "";
      if (data?.code === "daily_quota" || /\b(?:4006|3036)\b|daily free allocation|neurons.*exhausted/i.test(error)) {
        const reset = new Date();
        reset.setUTCHours(24, 0, 0, 0);
        return Response.json({ success: false, code: "daily_quota", alternateAvailable:data?.alternateAvailable===true, error: "نفدت حصة التوليد المجانية لليوم." },
          { status: 429, headers: { ...responseHeaders, ...diagnosticHeaders, "Retry-After": reset.toUTCString() } });
      }
      // Preserve only allowlisted, task-specific error codes. The browser
      // must distinguish a malformed batch from a service-wide outage and
      // respect real rate-limit backoff. Never forward raw provider errors.
      if(tool.endpoint==="assistant"){
        if(result.status===429&&data?.code==="rate_limit"){
          const rawRetry=Number(data.retryMs);
          const retryMs=Number.isFinite(rawRetry)&&rawRetry>0?Math.max(1000,Math.min(86400000,rawRetry)):60000;
          return Response.json({success:false,code:"rate_limit",alternateAvailable:data.alternateAvailable===true,retryMs,
            error:"الحصة المتاحة مشغولة مؤقتًا؛ حُفظت الأجزاء المكتملة."},
            {status:429,headers:{...responseHeaders,...diagnosticHeaders,"Retry-After":String(Math.ceil(retryMs/1000))}});
        }
        if(result.status===502&&data?.code==="summary_format"){
          return Response.json({success:false,code:"summary_format",error:"تعذّر تنسيق هذا المقطع؛ ستُستكمل المقاطع الأخرى."},
            {status:502,headers:{...responseHeaders,...diagnosticHeaders}});
        }
        if(result.status===503&&data?.code==="summary_unavailable"){
          return Response.json({success:false,code:"summary_unavailable",error:"تعذّر الاتصال بخدمة هذا المقطع مؤقتًا."},
            {status:503,headers:{...responseHeaders,...diagnosticHeaders}});
        }
      }
      const unavailable = result.status >= 500;
      return Response.json({ success: false, code: unavailable ? "generator_unavailable" : "generator_request_failed",
        error: unavailable ? "توليد المحتوى متعذّر مؤقتًا." : error || "لم تقبل خدمة التوليد هذا الطلب." },
      { status: result.status, headers: { ...responseHeaders, ...diagnosticHeaders } });
    }
    const headers = new Headers({ ...responseHeaders, ...diagnosticHeaders, "Content-Type": "application/json; charset=utf-8" });
    const model = result.headers.get("X-MedStep-AI-Model");
    if (model) headers.set("X-MedStep-AI-Model", model);
    return new Response(result.body, { status: result.status, headers });
  } catch (error) {
    if (error instanceof RequestError) {
      return Response.json({ success: false, error: error.message }, { status: error.status, headers: responseHeaders });
    }
    const timedOut = upstream && ["TimeoutError", "AbortError"].includes(error?.name);
    const code = !upstream ? "account_verification_unavailable" : timedOut ? "generator_timeout" : "generator_unavailable";
    return Response.json({ success: false, code, error: !upstream
      ? "تعذّر التحقق من جلسة الحساب. أعد المحاولة." : timedOut
        ? "استغرق التوليد وقتًا أطول من المتوقع." : "توليد المحتوى متعذّر مؤقتًا." },
    { status: timedOut ? 504 : 503, headers: responseHeaders });
  }
}

