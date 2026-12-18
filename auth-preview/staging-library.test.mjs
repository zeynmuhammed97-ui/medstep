import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { MAX_PDF_BYTES } from "./library-common.mjs";
import { adminOperation } from "./library-http.mjs";
import { routeStagingLibrary } from "./staging-library-access.mjs";
import { routeStudentTool } from "./student-tools-worker.mjs";
import { COMPARE_MODEL, QUIZ_FALLBACK_MODEL, runStudyGenerator } from "./study-model-pool.mjs";
import { DEFAULT_AI_MODEL } from "../worker/src/ai/provider.js";
import { routeStudentFile, studentFileOperation } from "./student-files-worker.mjs";
import { stagingLibraryStore } from "./staging-library-store.mjs";

const origin = "https://medstep-staging.example.workers.dev";
const publisher = "verified-publisher";

test("student AI routes forward only requests from confirmed accounts in the staging project", async () => {
  const project = "medstep-staging-test";
  const env = { MEDSTEP_FIREBASE_PROJECT_ID: project, MEDSTEP_FIREBASE_WEB_KEY: "web-key" };
  const now = Math.floor(Date.now() / 1000);
  const token = (uid, overrides = {}) => "header." + Buffer.from(JSON.stringify({
    sub: uid, aud: project, iss: "https://securetoken.google.com/" + project, exp: now + 3600, auth_time: now - 60,
    ...overrides
  })).toString("base64url") + ".signature";
  const cases = [
    [undefined, 401], [token("wrong-project", { aud: "other" }), 401],
    [token("invalid"), 401], [token("disabled"), 401], [token("revoked"), 401],
    [token("unverified"), 403], [token("verified"), 200]
  ];
  let accounts = 0;
  const forwarded = [];
  const remote = async (url, options) => {
    if (url.pathname.endsWith("accounts:lookup")) {
      accounts++;
      const { idToken } = JSON.parse(options.body);
      const { sub } = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url"));
      if (sub === "invalid") return Response.json({}, { status: 400 });
      return Response.json({ users: [{
        localId: sub, emailVerified: sub !== "unverified", disabled: sub === "disabled",
        validSince: sub === "revoked" ? String(now) : undefined
      }] });
    }
    forwarded.push({ url: url.href, options });
    return Response.json({ success: true });
  };
  for (const [idToken, expected] of cases) {
    const request = new Request(origin + "/api/student/assistant", {
      method: "POST", headers: idToken ? { Authorization: "Bearer " + idToken, Cookie: "private=value" } : undefined
    });
    const bytes = new TextEncoder().encode('{"question":"نص تجريبي"}');
    const response = await routeStudentTool(request, env, () => bytes, remote);
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
  assert.equal(accounts, 5);
  assert.equal(forwarded.length, 1);
  assert.equal(forwarded[0].url, "https://medstep-quiz.zeynmuhammed97.workers.dev/assistant");
  assert.deepEqual(forwarded[0].options.headers, { "Content-Type": "application/json" });
});

test("staging rechecks the publisher with Firebase before calling its private storage", async () => {
  const forwarded = [];
  const env = {
    MEDSTEP_PUBLISHER_UID: publisher,
    MEDSTEP_FIREBASE_WEB_KEY: "staging-web-key",
    ASSETS: { fetch: () => new Response("asset") },
    MEDSTEP_LIBRARY: { getByName: () => ({ fetch: request => {
      forwarded.push(request);
      return new Response("catalog");
    } }) }
  };
  const checkAccount = async (url, request) => {
    assert.equal(url.origin, "https://identitytoolkit.googleapis.com");
    assert.equal(url.pathname, "/v1/accounts:lookup");
    assert.equal(url.searchParams.get("key"), env.MEDSTEP_FIREBASE_WEB_KEY);
    const { idToken } = JSON.parse(request.body);
    if (idToken === "expired") return new Response(null, { status: 400 });
    return Response.json({ users: [{
      localId: idToken === "student" ? "student-id" : publisher,
      emailVerified: idToken !== "unverified",
      disabled: idToken === "disabled"
    }] });
  };
  const request = (path, token, method = "GET") => new Request(origin + path, {
    method, headers: token ? { Authorization: "Bearer " + token, Cookie: "test" } : undefined
  });
  const admin = "/admin/api/lectures";
  const call = (path, token, method) => routeStagingLibrary(request(path, token, method), env, checkAccount);
  assert.equal((await call(admin)).status, 401);
  for (const token of ["student", "unverified", "disabled"]) assert.equal((await call(admin, token)).status, 403);
  assert.equal((await call(admin, "expired")).status, 401);
  assert.equal((await call(admin, "publisher", "HEAD")).status, 204);
  assert.equal(forwarded.length, 0);
  assert.equal((await call(admin, "publisher")).status, 200);
  assert.equal(forwarded[0].headers.has("Authorization"), false);
  assert.equal(forwarded[0].headers.has("Cookie"), false);
  const anonymousCatalog = await call("/library/catalog.json");
  assert.equal(anonymousCatalog.status, 200);
  assert.equal(anonymousCatalog.headers.get("Cache-Control"), "no-store");
  env.MEDSTEP_PUBLISHER_UID = "";
  assert.equal((await call(admin, "publisher")).status, 403);
});

function sqliteStorage(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const storage = {
    sql: { exec(statement, ...args) {
      if (statement.startsWith("CREATE TABLE")) {
        db.exec(statement);
        return { toArray: () => [] };
      }
      const prepared = db.prepare(statement);
      const bindings = args.map(arg => arg instanceof ArrayBuffer ? new Uint8Array(arg) : arg);
      if (!prepared.columns().length) {
        prepared.run(...bindings);
        return { toArray: () => [] };
      }
      const rows = prepared.all(...bindings);
      return { toArray: () => rows };
    } },
    transactionSync(operation) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const value = operation();
        db.exec("COMMIT");
        return value;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  };
  return storage;
}

test("staging storage publishes complete PDF versions and keeps drafts private", async t => {
  const storage = sqliteStorage(t);
  const store = stagingLibraryStore(storage);
  const admin = "/admin/api/lectures/test-lecture";
  const input = (method, path, revision, data) => adminOperation({
    method, path, store, headers: new Headers(revision ? { "If-Match": `"${revision}"` } : {}),
    readBody: async () => data instanceof Uint8Array ? data : new TextEncoder().encode(JSON.stringify(data))
  });
  const metadata = { title: "محاضرة تجريبية", subject: "اختبار", description: "مثال على المكتبة." };
  const draft = await (await input("PUT", admin, 0, metadata)).json();
  assert.equal(draft.status, "draft");
  assert.deepEqual(store.listPublished(), []);
  await assert.rejects(input("POST", admin + "/status", 1, { status: "published" }), { status: 409 });

  const file = new Uint8Array(MAX_PDF_BYTES).fill(32);
  file.set(new TextEncoder().encode("%PDF-1.7\n"));
  file.set(new TextEncoder().encode("%%EOF"), file.byteLength - 5);
  const uploaded = await (await input("PUT", admin + "/pdf", 1, file)).json();
  assert.equal(uploaded.revision, 2);
  assert.equal(store.publishedPdf("test-lecture"), null);
  await assert.rejects(input("PUT", admin + "/pdf", 1, file), { status: 409 });
  const published = await (await input("POST", admin + "/status", 2, { status: "published" })).json();
  assert.equal(published.status, "published");
  assert.deepEqual(store.listPublished().map(row => ({ ...row })), [{ id: "test-lecture", ...metadata }]);
  const publicPdf = store.publishedPdf("test-lecture");
  assert.equal(publicPdf.size, MAX_PDF_BYTES);
  assert.deepEqual(new Uint8Array(await publicPdf.arrayBuffer()), file);
  await input("POST", admin + "/status", 3, { status: "draft" });
  assert.equal(store.publishedPdf("test-lecture"), null);
  assert.equal(store.pdf("test-lecture").size, MAX_PDF_BYTES);
});

test("account PDFs sync across sessions and are isolated by the verified student's UID", async t => {
  const project = "demo-student-files";
  const now = Math.floor(Date.now() / 1000);
  const token = sub => "header." + Buffer.from(JSON.stringify({
    sub, aud: project, iss: "https://securetoken.google.com/" + project, exp: now + 3600, auth_time: now
  })).toString("base64url") + ".signature";
  const objects = new Map();
  const remote = async (url, { body }) => {
    assert.match(url.href, /identitytoolkit\.googleapis\.com/);
    const { idToken } = JSON.parse(body);
    const { sub } = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url"));
    return Response.json({ users: [{ localId: sub, emailVerified: sub !== "unverified" }] });
  };
  const env = {
    MEDSTEP_FIREBASE_PROJECT_ID: project, MEDSTEP_FIREBASE_WEB_KEY: "test-key",
    MEDSTEP_LIBRARY: { getByName(name) {
      if (!objects.has(name)) objects.set(name, sqliteStorage(t));
      return { fetch: async request => {
        assert.equal(request.headers.get("authorization"), null);
        return studentFileOperation(request, objects.get(name), async request => new Uint8Array(await request.arrayBuffer()));
      } };
    } }
  };
  const send = (user, body) => routeStudentFile(new Request(origin + "/api/student/files/same-file-id", {
    method: body ? "PUT" : "GET",
    headers: user ? { Authorization: "Bearer " + token(user), "Content-Type": "application/pdf" } : undefined,
    body
  }), env, remote);
  const pdf = new TextEncoder().encode("%PDF-1.7\n" + " ".repeat(2 * 1024 * 1024) + "%%EOF");
  assert.equal((await send(null, pdf)).status, 401);
  assert.equal((await send("unverified", pdf)).status, 403);
  const outage = await routeStudentFile(new Request(origin + "/api/student/files/same-file-id", {
    method: "PUT", body: pdf, headers: { Authorization: "Bearer " + token("student-laptop") }
  }), env, async () => new Response(null, { status: 503 }));
  assert.equal(outage.status, 503);
  assert.equal((await outage.json()).code, "account_verification_unavailable");
  assert.equal(objects.size, 0);
  assert.equal((await send("student-laptop", pdf)).status, 201);
  assert.equal((await send("student-laptop", pdf)).status, 200);
  const conflicting = new TextEncoder().encode("%PDF-1.7\nDifferent PDF\n%%EOF");
  assert.equal((await send("student-laptop", conflicting)).status, 409);
  assert.equal((await send("other-student")).status, 404);
  assert.equal((await send("other-student", conflicting)).status, 201);
  const phone = await send("student-laptop");
  assert.equal(phone.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(new Uint8Array(await phone.arrayBuffer()), pdf);

  const deletionToken = crypto.randomUUID();
  const fileAction = (user, method, body, operationToken = deletionToken) => routeStudentFile(new Request(origin + "/api/student/files/same-file-id", {
    method, headers: { ...(user ? { Authorization: "Bearer " + token(user) } : {}),
      "Content-Type": "application/pdf", "X-MedStep-PDF-Operation": operationToken }, body
  }), env, remote);
  assert.equal((await fileAction(null, "DELETE")).status, 401);
  assert.equal((await fileAction("unverified", "DELETE")).status, 403);
  assert.equal((await fileAction("student-laptop", "DELETE")).status, 200);
  assert.equal((await send("student-laptop")).status, 404);
  assert.equal((await send("other-student")).status, 200);
  assert.equal((await send("student-laptop", pdf)).status, 409, "stale queue cannot restore a deleted PDF");
  assert.equal((await fileAction("student-laptop", "PUT", pdf)).status, 201, "explicit reupload can restore");
  assert.equal((await fileAction("student-laptop", "DELETE")).status, 200, "retried previous delete is idempotent");
  assert.equal((await send("student-laptop")).status, 200);
});

test("staging reports quota only when the provider confirms it and distinguishes account service failures", async () => {
  const project = "demo-provider";
  const env = { MEDSTEP_FIREBASE_PROJECT_ID: project, MEDSTEP_FIREBASE_WEB_KEY: "test-key" };
  const now = Math.floor(Date.now() / 1000);
  const token = "header." + Buffer.from(JSON.stringify({
    sub: "student", aud: project, iss: "https://securetoken.google.com/" + project, exp: now + 3600, auth_time: now
  })).toString("base64url") + ".signature";
  const request = new Request(origin + "/api/student/assistant", {
    method: "POST", headers: { Authorization: "Bearer " + token }
  });
  const run = (reply, lookup = true) => routeStudentTool(request, env, () => new Uint8Array(), async url => {
    if (!url.pathname.endsWith("accounts:lookup")) return reply();
    return lookup ? Response.json({ users: [{ localId: "student", emailVerified: true }] }) : new Response(null, { status: 503 });
  });
  const daily = await run(() => Response.json({ error: "you have used up your daily free allocation" }, { status: 500 }));
  assert.equal(daily.status, 429);
  assert.equal((await daily.json()).code, "daily_quota");
  const busy = await run(() => { throw new DOMException("timed out", "TimeoutError"); });
  assert.equal(busy.status, 504);
  assert.equal((await busy.json()).code, "generator_timeout");
  const account = await run(() => assert.fail("must verify the account"), false);
  assert.equal((await account.json()).code, "account_verification_unavailable");
});

test("the staging model pool routes verified study requests and retries only when needed", async t => {
  const project = "demo-model-pool";
  const now = Math.floor(Date.now() / 1000);
  const token = "header." + Buffer.from(JSON.stringify({
    sub: "student", aud: project, iss: "https://securetoken.google.com/" + project, exp: now + 3600, auth_time: now
  })).toString("base64url") + ".signature";
  const calls = [];
  const env = { MEDSTEP_FIREBASE_PROJECT_ID: project, MEDSTEP_FIREBASE_WEB_KEY: "test-key" };
  const remote = async url => {
    assert.equal(url.pathname, "/v1/accounts:lookup");
    return Response.json({ users: [{ localId: "student", emailVerified: true }] });
  };
  const send = (tool, body, run, signedIn = true) => {
    calls.length = 0;
    const request = new Request(origin + "/api/student/" + tool, {
      method: "POST", headers: signedIn ? { Authorization: "Bearer " + token } : undefined
    });
    env.AI = { async run(model, input) { calls.push(model); return run(model, input); } };
    return routeStudentTool(request, env, () => new TextEncoder().encode(JSON.stringify(body)), remote);
  };
  const answer = { response: "إجابة تعليمية." };
  const short = { question: "ما معنى الأسموزية؟", model: "untrusted-client-value" };
  const quiz = { lectureText: "تتكوّن الأنسجة من خلايا تتعاون لأداء وظيفة محدّدة. ".repeat(6), count: 1 };
  const validQuiz = { questions: [{
    question: "مم تتكوّن الأنسجة؟", options: ["خلايا", "أجهزة", "معادن", "بروتينات فقط"],
    correctAnswer: 0, explanation: "يتكوّن النسيج من مجموعة من الخلايا."
  }] };

  assert.equal((await send("assistant", short, () => assert.fail("AI ran without authentication"), false)).status, 401);
  assert.deepEqual(calls, []);
  const visionInput = { page: 6, image: "data:image/jpeg;base64,/9j/AAAA" };
  assert.equal((await send("vision", visionInput, () => assert.fail("vision ran without authentication"), false)).status, 401);
  assert.deepEqual(calls, []);
  const vision = await send("vision", visionInput, (model, input) => {
    assert.equal(model, DEFAULT_AI_MODEL);
    assert.equal(input.messages[0].content[1].image_url.url, visionInput.image);
    return { response: JSON.stringify({ page: 6, status: "complete", text: "نص المحاضرة المقروء.", warnings: [] }) };
  });
  assert.deepEqual(calls, [DEFAULT_AI_MODEL]);
  assert.equal(vision.status, 200);
  assert.equal((await vision.json()).text, "نص المحاضرة المقروء.");
  assert.equal((await send("vision", { ...visionInput, image: "https://invalid/image" }, () => assert.fail("invalid image reached model"))).status, 400);
  assert.deepEqual(calls, []);
  const definition = await send("assistant", short, (model, input) => {
    assert.equal(input.max_completion_tokens, 500);
    assert.match(input.messages.at(-1).content, /تعريفًا دقيقًا في جملتين أو ثلاث/);
    return answer;
  });
  assert.deepEqual(calls, [DEFAULT_AI_MODEL]);
  assert.equal(definition.headers.get("X-MedStep-AI-Model"), DEFAULT_AI_MODEL);
  assert.equal((await definition.json()).answer, answer.response);

  const comparison = await send("assistant", { question: "قارن بين الانتشار والنقل النشط" },
    () => ({ choices: [{ message: { content: answer.response } }] }));
  assert.deepEqual(calls, [COMPARE_MODEL]);
  assert.equal(comparison.headers.get("X-MedStep-AI-Model"), COMPARE_MODEL);
  assert.equal((await comparison.json()).answer, answer.response);

  const grounded = await send("assistant", { ...short, context: "مقتطف من المحاضرة" }, (model, input) => {
    assert.equal(input.max_completion_tokens, 2600);
    return answer;
  });
  assert.deepEqual(calls, [DEFAULT_AI_MODEL]);
  assert.equal(grounded.headers.get("X-MedStep-AI-Model"), DEFAULT_AI_MODEL);

  const retry = await send("assistant", short, (model, input) => {
    if (model === DEFAULT_AI_MODEL) throw Object.assign(new Error("Model temporarily unavailable"), { status: 503 });
    assert.equal(input.max_completion_tokens, 800);
    return answer;
  });
  assert.deepEqual(calls, [DEFAULT_AI_MODEL, COMPARE_MODEL]);
  assert.equal(retry.headers.get("X-MedStep-AI-Model"), COMPARE_MODEL);

  const generated = await send("quiz", quiz, model => ({ response: JSON.stringify(model === DEFAULT_AI_MODEL
    ? { questions: [{ ...validQuiz.questions[0], options: ["خلايا", "خلايا", "معادن", "بروتينات فقط"] }] }
    : validQuiz) }));
  assert.deepEqual(calls, [DEFAULT_AI_MODEL, QUIZ_FALLBACK_MODEL]);
  assert.equal(generated.headers.get("X-MedStep-AI-Model"), QUIZ_FALLBACK_MODEL);
  assert.deepEqual((await generated.json()).questions, validQuiz.questions);

  const exhausted = () => { throw Object.assign(new Error("Inference unavailable"), { code: 4006 }); };
  for (const [tool, body] of [["assistant", short], ["quiz", quiz]]) {
    const daily = await send(tool, body, exhausted);
    assert.deepEqual(calls, [DEFAULT_AI_MODEL]);
    assert.equal(daily.status, 429);
    assert.equal((await daily.json()).code, "daily_quota");
    assert.ok(daily.headers.has("Retry-After"));
  }

  const groq = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).hostname, "api.groq.com");
    const payload = JSON.parse(options.body);
    assert.equal(payload.model, "openai/gpt-oss-20b");
    return Response.json({ choices: [{ message: { content: answer.response } }] });
  });
  env.GROQ_API_KEY = "test-key";
  const independent = await send("assistant", short, exhausted);
  assert.deepEqual(calls, [DEFAULT_AI_MODEL]);
  assert.equal(groq.mock.callCount(), 1);
  assert.equal(independent.status, 200);
  assert.equal(independent.headers.get("X-MedStep-AI-Model"), "openai/gpt-oss-20b");
});

test("study generation checks page coverage and original numbers before accepting an answer", async () => {
  const partOne = "[[page:2]]\nتنتج الخلايا الطاقة.";
  const partTwo = "[[page:3]]\nالغشاء ينظم تبادل المواد.";
  const marker = "\n[[MEDSTEP_END]]";
  const summarize = {
    question: "لخّص المصدر. لكل صفحة متاحة ابدأ بسطر مستقل [[page:N]] واختم بـ [[MEDSTEP_END]].",
    context: "— الصفحة 2 —\nالخلايا تنتج الطاقة.\n\n— الصفحة 3 —\nالغشاء ينظم تبادل المواد."
  };
  const rewrite = {
    question: "أعد صياغة النص دون تلخيص. هذا جزء من صفحة واحدة. اختم بـ [[MEDSTEP_END]].",
    context: "— الصفحة 2 —\nبلغ القياس ٣٫٥ واستمر ١٢ دقيقة."
  };
  const encoder = new TextEncoder();
  const run = (body, primary, fallback) => runStudyGenerator("assistant",
    encoder.encode(JSON.stringify(body)),
    { AI: { run: async model => ({ response: model === DEFAULT_AI_MODEL ? primary : fallback }) } });

  const recovered = await run(summarize, partOne + marker, partOne + "\n" + partTwo + marker);
  assert.equal(recovered.headers.get("X-MedStep-AI-Model"), COMPARE_MODEL);
  assert.match((await recovered.json()).answer, /\[\[page:3\]\]/);
  const partial = await run(summarize, partOne + marker, partOne + "\n[[page:19]]\nصفحة مختلفة." + marker);
  assert.equal((await partial.json()).answer, partOne + marker);
  const rewritten = await run(rewrite, "بلغ القياس 3.5 واستمر 21 دقيقة." + marker,
    "بلغ القياس 3.5 واستغرق 12 دقيقة." + marker);
  assert.equal(rewritten.headers.get("X-MedStep-AI-Model"), COMPARE_MODEL);
  assert.match((await rewritten.json()).answer, /12 دقيقة/);
  const missingNumber = await run(rewrite, "بلغ القياس 3.5." + marker, "استغرق 12 دقيقة." + marker);
  assert.equal(missingNumber.ok, false);
});

test("OpenRouter is opt-in, free-only, and receives only the standalone prompt after Groq fails", async t => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const host = new URL(url).hostname;
    const payload = JSON.parse(options.body);
    calls.push({ host, payload });
    if (host === "api.groq.com") return Response.json({}, { status: 429 });
    assert.equal(host, "openrouter.ai");
    return Response.json({ choices: [{ message: { content: "الأسموزية انتقال الماء عبر غشاء شبه نفوذ." } }] });
  });
  const env = {
    AI: { async run() { throw Object.assign(new Error("Daily free allocation"), { code: 4006 }); } },
    GROQ_API_KEY: "test-groq",
    OPENROUTER_API_KEY: "test-openrouter"
  };
  const question = "ما معنى الأسموزية؟";
  const run = (extra = {}) => runStudyGenerator("assistant",
    new TextEncoder().encode(JSON.stringify({ question, ...extra })), env);
  assert.equal((await run()).status, 429);
  assert.deepEqual(calls.map(call => call.host), ["api.groq.com"]);

  env.OPENROUTER_ENABLED = "true";
  calls.length = 0;
  const recovered = await run({ subject: "اسم خاص", model: "openrouter/auto" });
  assert.equal(recovered.status, 200);
  assert.deepEqual(calls.map(call => call.host), ["api.groq.com", "openrouter.ai"]);
  const { payload } = calls[1];
  assert.equal(payload.model, "qwen/qwen3.6-plus:free");
  assert.deepEqual(payload.messages.slice(1), [{ role: "user", content: question }]);
  assert.deepEqual(payload.provider.max_price, { prompt: 0, completion: 0, request: 0 });
  assert.equal(payload.provider.data_collection, "deny");
  assert.equal(payload.provider.zdr, true);
  assert.doesNotMatch(JSON.stringify(payload), /اسم خاص|openrouter\/auto/);

  for (const extra of [
    { context: "مقتطف من محاضرة خاصة" },
    { history: [{ role: "user", content: "طلب سابق" }] },
    { evidenceCoverage: { totalParts: 1 } }
  ]) {
    calls.length = 0;
    assert.equal((await run(extra)).status, 429);
    assert.deepEqual(calls.map(call => call.host), ["api.groq.com"]);
  }
});

