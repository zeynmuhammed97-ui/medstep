import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium } from "playwright";

const exec = promisify(execFile);
const script = fileURLToPath(new URL("../scripts/prepare-public-pages.mjs", import.meta.url));
const mime = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".svg": "image/svg+xml", ".webp": "image/webp", ".jpeg": "image/jpeg", ".jpg": "image/jpeg"
};

test("the Pages upload contains the public MedStep app and excludes the account preview", { timeout: 30000 }, async t => {
  const { stdout } = await exec(process.execPath, [script]);
  const output = stdout.trim();
  t.after(() => rm(output, { recursive: true, force: true }));
  const dirs = (await readdir(output, { withFileTypes: true })).filter(entry => entry.isDirectory()).map(entry => entry.name);
  assert.deepEqual(dirs.sort(), ["assets", "install"]);
  const html = await readFile(join(output, "index.html"), "utf8");
  const manifest = JSON.parse(await readFile(join(output, "manifest.webmanifest"), "utf8"));
  const base = new URL("https://medstep-release.test/");
  const references = [...html.matchAll(/\b(?:href|src)="([^"]+)"/g)].map(([, path]) => path);
  for (const reference of new Set([...references, ...manifest.icons.map(icon => icon.src), "sw.js"])) {
    const url = new URL(reference, base);
    if (url.origin === base.origin && url.pathname !== "/") await readFile(join(output, decodeURIComponent(url.pathname.slice(1))));
  }
  const landing = await readFile(join(output, "install/index.html"), "utf8");
  const installEntry = new URL("/install/", base);
  for (const [, reference] of landing.matchAll(/\b(?:href|src)="([^"#]+)"/g)) {
    const url = new URL(reference, installEntry);
    if (url.origin === base.origin && url.pathname !== "/") await readFile(join(output, decodeURIComponent(url.pathname.slice(1))));
  }

  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, base);
      const path = resolve(output, "." + decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
      if (!path.startsWith(output + sep)) throw new Error("Outside public output");
      const body = await readFile(path);
      response.writeHead(200, { "Content-Type": mime[extname(path)] ?? "application/octet-stream", "Cache-Control": "no-store" }).end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = "http://127.0.0.1:" + server.address().port;
  for (const path of [
    "/auth-preview/index.html", "/auth-preview/public-library/files/draft-example.pdf",
    "/auth-preview/.preview-library/catalog.sqlite", "/worker/wrangler.toml", "/account/", "/admin/"
  ]) assert.equal((await fetch(origin + path)).status, 404, path);

  const executablePath = process.env.MEDSTEP_AUTH_CHROMIUM || undefined;
  const browser = await chromium.launch({ executablePath, args: executablePath ? ["--no-sandbox", "--disable-dev-shm-usage"] : [] });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 840 } });
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(origin);
  await page.getByRole("button", { name: "ابدأ الدراسة" }).waitFor();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  const devtools = await context.newCDPSession(page);
  assert.deepEqual((await devtools.send("Page.getInstallabilityErrors")).installabilityErrors, []);
  await page.locator(".settings-header-btn").click();
  await page.locator("#settingsGroup-data > summary").click();
  await page.locator("#medstepBackupExport").waitFor();
  assert.deepEqual(errors, []);
});
