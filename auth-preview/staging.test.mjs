import assert from "node:assert/strict";
import { readFile, readdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { buildProduction, buildStaging, stagingSettings } from "./build-staging.mjs";
import { matchesAccountOrigin } from "./preview-config.mjs";
import productionLibraryProxy from "./production-library-proxy.mjs";

const origin = "https://medstep-staging.example.workers.dev";
const settings = {
  origin,
  firebase: {
    projectId: "medstep-staging-example",
    authDomain: "medstep-staging-example.firebaseapp.com",
    apiKey: "example-staging-web-key-only"
  }
};

test("staging settings reject the production origin and incorrect Firebase configuration", () => {
  for (const bad of [origin.replace("-staging", ""), origin.replace("https:", "http:"), origin + "/account/"]) {
    assert.throws(() => stagingSettings({ ...settings, origin: bad }), /HTTPS/);
  }
  for (const bad of [{ authDomain: "another.firebaseapp.com" }, { projectId: "demo-medstep-auth" }, { apiKey: "short" }]) {
    assert.throws(() => stagingSettings({ ...settings, firebase: { ...settings.firebase, ...bad } }), /Firebase/);
  }
  assert.equal(matchesAccountOrigin(new URL(origin + "/account/"), settings), true);
  assert.equal(matchesAccountOrigin(new URL(origin.replace("-staging", "")), settings), false);
  assert.equal(matchesAccountOrigin(new URL("http://localhost:4173"), settings), false);
  assert.equal(matchesAccountOrigin(new URL(origin), null), false);
});

test("staging packages account routes with a separate Worker and keeps private fixtures out", async t => {
  const configPath = await buildStaging({ ...settings, inbox: "staff@example.test", privateKey: "not-for-the-browser" });
  const directory = dirname(configPath);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = JSON.parse(await readFile(configPath, "utf8"));
  assert.equal(config.name, "medstep-staging");
  assert.equal(config.preview_urls, false);
  const site = join(directory, config.assets.directory);
  assert.deepEqual((await readdir(site, { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort(), ["account", "assets", "chunks", "install", "study"]);
  const home = await readFile(join(site, "index.html"), "utf8");
  const account = await readFile(join(site, "account/index.html"), "utf8");
  assert.match(home, /نسخة تجريبية/);
  assert.match(home, /<dialog id="studentSignInDialog"[^>]+>/);
  assert.equal(await readFile(join(site, "account/action/index.html"), "utf8"), account);
  const chunks = await readdir(join(site, "chunks"));
  const client = (await Promise.all(["account/account.js", "account/home.js", "study/view.js", ...chunks.map(name => "chunks/" + name)]
    .map(path => readFile(join(site, path), "utf8")))).join("\n");
  assert.ok(client.includes(settings.firebase.projectId));
  assert.ok(client.includes(settings.origin));
  assert.doesNotMatch(client, /staff@example\.test|not-for-the-browser/);
  for (const path of ["admin", "library", "auth-preview", "worker", "wrangler.json", "firestore.rules"]) {
    await assert.rejects(stat(join(site, path)), { code: "ENOENT" });
  }
  const headers = await readFile(join(site, "_headers"), "utf8");
  assert.match(headers, /Referrer-Policy: no-referrer/);
  assert.match(headers, /Cache-Control: no-store/);
  assert.match(headers, /https:\/\/firestore\.googleapis\.com/);
  assert.doesNotMatch(headers, /localhost|127\.0\.0\.1/);
});

test("the staging library binds its own SQLite object without publishing draft fixtures or the publisher UID", async t => {
  const publisherUid = "private-stage-publisher-uid";
  const configPath = await buildStaging({ ...settings, library: { publisherUid } });
  const directory = dirname(configPath);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = JSON.parse(await readFile(configPath, "utf8"));
  assert.equal(config.name, "medstep-staging");
  assert.equal(config.vars.MEDSTEP_PUBLISHER_UID, publisherUid);
  assert.deepEqual(config.ai, { binding: "AI" });
  assert.ok(config.compatibility_flags.includes("fetch_redirect_error"));
  assert.deepEqual(config.migrations[0].new_sqlite_classes, ["StagingLibrary"]);
  const site = join(directory, "site");
  const home = await readFile(join(site, "index.html"), "utf8");
  assert.match(home, /href="\/library\/"/);
  assert.match(home, /data-account-study-home/);
  assert.match(home, /id="mainNavigation"/);
  assert.match(home, /type="application\/x-medstep-workspace" src="app\.js/);
  assert.doesNotMatch(home, /جارٍ التحقق من الحساب/);
  await stat(join(site, "admin/index.html"));
  await assert.rejects(stat(join(site, "library/catalog.json")), { code: "ENOENT" });
  await assert.rejects(stat(join(site, "library/files")), { code: "ENOENT" });
  await assert.rejects(stat(join(site, "library-worker.mjs")), { code: "ENOENT" });
  assert.ok(!(await readFile(join(site, "admin/admin.js"), "utf8")).includes(publisherUid));
  const headers = await readFile(join(site, "_headers"), "utf8");
  assert.match(headers, /\/account\/\*\n  Content-Security-Policy: [^\n]*connect-src 'self' https:\/\/identitytoolkit\.googleapis\.com/);
});

test("production uses the existing site origin and its own Firebase, with library storage on a private Worker", async t => {
  const production = {
    origin: "https://medstep.zeynmuhammed97.workers.dev",
    firebase: {
      projectId: "medstep-production-example",
      authDomain: "medstep-production-example.firebaseapp.com",
      apiKey: "example-production-web-key-only"
    },
    library: { publisherUid: "production-publisher-test-id" }
  };
  await assert.rejects(buildProduction({ ...production, origin }, settings), /existing production origin/);
  await assert.rejects(buildProduction({ ...production, firebase: settings.firebase }, settings), /staging Firebase/);
  await assert.rejects(buildProduction({ ...production, firebase: { ...production.firebase, apiKey: settings.firebase.apiKey } }, settings), /staging Firebase/);
  await assert.rejects(buildProduction({ ...production, library: {} }, settings), /publisher account UID/);

  const configPath = await buildProduction(production, settings);
  const directory = dirname(configPath);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = JSON.parse(await readFile(configPath, "utf8"));
  const library = JSON.parse(await readFile(join(directory, "wrangler.library.json"), "utf8"));
  assert.equal(config.name, "medstep");
  assert.equal(config.ai, undefined);
  assert.equal(config.durable_objects, undefined);
  assert.equal(config.migrations, undefined);
  assert.deepEqual(config.services, [{ binding: "MEDSTEP_LIBRARY_SERVICE", service: library.name }]);
  assert.ok(config.assets.run_worker_first.includes("/api/student/*"));
  assert.equal(library.vars.MEDSTEP_FIREBASE_PROJECT_ID, production.firebase.projectId);
  assert.equal(library.ai.binding, "AI");
  assert.equal(library.workers_dev, false);
  assert.equal(library.preview_urls, false);
  assert.equal(library.vars.MEDSTEP_FIREBASE_WEB_KEY, production.firebase.apiKey);
  assert.equal(library.vars.MEDSTEP_PUBLISHER_UID, production.library.publisherUid);
  const site = join(directory, config.assets.directory);
  const chunks = await readdir(join(site, "chunks"));
  const client = (await Promise.all(["account/account.js", "account/home.js", "study/view.js", "admin/admin.js",
    ...chunks.map(name => "chunks/" + name)].map(path => readFile(join(site, path), "utf8")))).join("\n");
  assert.ok(client.includes(production.origin));
  assert.ok(client.includes(production.firebase.projectId));
  assert.ok(!client.includes(settings.firebase.projectId));
  assert.ok(!client.includes(production.library.publisherUid));
  const account = await readFile(join(site, "account/index.html"), "utf8");
  const home = await readFile(join(site, "index.html"), "utf8");
  assert.doesNotMatch(account, /تجريبي/);
  assert.match(home, /<button id="studentAccountTrigger"[^>]+aria-controls="studentSignInDialog"/);
  assert.match(home, /href="\/library\/"[^>]*data-open-public-library[^>]*>المكتبة العامة/);
  assert.match(home, /<dialog id="publicLibraryDialog" class="manual-question-dialog public-library-dialog"/);
  assert.doesNotMatch(account, /href="\/library\/"/);
  assert.deepEqual(await readFile(join(site, "manifest.webmanifest")), await readFile(new URL("../manifest.webmanifest", import.meta.url)));
  assert.deepEqual(await readFile(join(site, "app.js")), await readFile(new URL("../app.js", import.meta.url)));
  for (const path of ["wrangler.library.json", "library-worker.mjs", "production-library-proxy.mjs", "firestore.rules"]) {
    await assert.rejects(stat(join(site, path)), { code: "ENOENT" });
  }

  const env = {
    MEDSTEP_LIBRARY_SERVICE: { fetch: request => new Response(request.method + " " + new URL(request.url).pathname) },
    ASSETS: { fetch: () => new Response("static asset") }
  };
  for (const path of ["/api/student/files/test", "/api/student/ocr/test", "/api/student/preparation/test", "/library/catalog.json", "/library/files/example.pdf", "/admin/api", "/admin/api/example"]) {
    const result = await productionLibraryProxy.fetch(new Request(production.origin + path), env);
    assert.equal(await result.text(), `GET ${path}`);
  }
  for (const path of ["/", "/account/", "/admin/", "/admin/api-example"]) {
    const result = await productionLibraryProxy.fetch(new Request(production.origin + path), env);
    assert.equal(await result.text(), "static asset");
  }
});

test("staging requests a Firebase reset link that returns to the staging account", { timeout: 30000 }, async t => {
  const configPath = await buildStaging(settings);
  const directory = dirname(configPath);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executablePath = process.env.MEDSTEP_AUTH_CHROMIUM || undefined;
  const browser = await chromium.launch({
    executablePath, args: executablePath ? ["--no-sandbox", "--disable-dev-shm-usage"] : []
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const accountFiles = new Map([
    ["/account/", ["account/index.html", "text/html"]],
    ["/account/account.js", ["account/account.js", "text/javascript"]],
    ["/account/account.css", ["account/account.css", "text/css"]],
    ["/style.css", ["style.css", "text/css"]]
  ]);
  const resetRequests = [];
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const asset = url.origin === origin && (accountFiles.get(url.pathname) ||
      (/^\/chunks\/[\w-]+\.js$/.test(url.pathname) && [url.pathname.slice(1), "text/javascript"]));
    if (asset) {
      const [file, contentType] = asset;
      return route.fulfill({ body: await readFile(join(directory, "site", file)), contentType });
    }
    if (url.origin === "https://identitytoolkit.googleapis.com" && url.pathname === "/v1/accounts:sendOobCode") {
      resetRequests.push(request.postDataJSON());
      return route.fulfill({ json: {} });
    }
    return route.abort();
  });
  await page.goto(origin + "/account/");
  await page.locator("#showResetRequest").click();
  await page.locator("#accountEmail").fill("student@example.test");
  await page.locator("#credentialsSubmit").click();
  await page.getByText("إذا كان البريد مرتبطًا بحساب، راجع صندوق الوارد لفتح رابط الاستعادة.").waitFor();
  assert.equal(resetRequests.length, 1);
  assert.equal(resetRequests[0].requestType, "PASSWORD_RESET");
  assert.equal(resetRequests[0].continueUrl, origin + "/account/");
});
