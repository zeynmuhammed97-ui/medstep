import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { MAX_PDF_BYTES } from "./library-common.mjs";
import { adminOperation } from "./library-http.mjs";
import { routeStagingLibrary } from "./staging-library-access.mjs";
import { routeStudentTool } from "./student-tools-worker.mjs";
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
