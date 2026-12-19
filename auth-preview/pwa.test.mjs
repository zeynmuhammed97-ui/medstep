import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, devices } from "playwright";
import { startPreview } from "./serve.mjs";

test("the existing homepage meets desktop and Android install criteria without caching account data", { timeout: 45000 }, async t => {
  const { origin, server } = await startPreview(0);
  t.after(() => new Promise(resolve => server.close(resolve)));
  const executablePath = process.env.MEDSTEP_AUTH_CHROMIUM || undefined;
  const browser = await chromium.launch({ executablePath, args: executablePath ? ["--no-sandbox", "--disable-dev-shm-usage"] : [] });
  t.after(() => browser.close());
  const home = origin + "/";
  let homeOutage = false;
  let requireInstallAssetCookie = false;
  const installAssetCookie = "medstep_test_access=granted";
  const servePreview = server.listeners("request")[0];
  server.off("request", servePreview);
  server.on("request", (request, response) => {
    // Chromium emulates offline separately for pages and service workers. Fail the worker's network request as well.
    const installAsset = request.url === "/manifest.webmanifest" || request.url === "/sw.js" ||
      request.url.startsWith("/assets/medstep-app-");
    const hasAccess = request.headers.cookie?.split("; ").includes(installAssetCookie);
    if (requireInstallAssetCookie && installAsset && !hasAccess) response.writeHead(403).end();
    else if (homeOutage && request.url === "/") request.socket.destroy();
    else void servePreview(request, response);
  });

  const manifestResponse = await fetch(home + "manifest.webmanifest");
  assert.equal(manifestResponse.status, 200);
  assert.match(manifestResponse.headers.get("Content-Type"), /^application\/manifest\+json/);
  const manifest = await manifestResponse.json();
  assert.equal(new URL(manifest.start_url, manifestResponse.url).href, home);
  assert.equal(new URL(manifest.scope, manifestResponse.url).href, home);
  assert.equal(new URL(manifest.id, home).href, home);
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable" && icon.sizes === "512x512"));
  for (const icon of manifest.icons) {
    const response = await fetch(new URL(icon.src, manifestResponse.url));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), "image/png");
    const png = Buffer.from(await response.arrayBuffer());
    assert.equal(png.toString("ascii", 1, 4), "PNG");
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes);
  }

  requireInstallAssetCookie = true;
  for (const [name, options] of [["desktop", {}], ["Android", devices["Pixel 7"]]]) {
    await t.test(name + " Chromium installability behind Access and offline fallback", async subtest => {
      const context = await browser.newContext(options);
      subtest.after(async () => { homeOutage = false; await context.close(); });
      await context.addCookies([{ name: "medstep_test_access", value: "granted", url: home, httpOnly: true }]);
      await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage();
      await page.addInitScript(() => window.addEventListener("beforeinstallprompt", event => {
        if (event.isTrusted) event.stopImmediatePropagation();
      }, true));
      await page.goto(home);
      await page.getByRole("button", { name: "ابدأ الدراسة" }).waitFor();
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      assert.equal(await page.evaluate(() => navigator.serviceWorker.controller.scriptURL), home + "sw.js");
      const devtools = await context.newCDPSession(page);
      const fetchedManifest = await devtools.send("Page.getAppManifest");
      assert.equal(fetchedManifest.url, manifestResponse.url);
      assert.deepEqual(fetchedManifest.errors, []);
      assert.equal(await page.locator('link[rel="manifest"]').getAttribute("crossorigin"), "use-credentials");
      assert.deepEqual((await devtools.send("Page.getInstallabilityErrors")).installabilityErrors, []);

      await page.locator(".settings-header-btn").click();
      await page.locator("#settingsGroup-device > summary").click();
      const install = page.getByRole("button", { name: "تثبيت التطبيق", exact: true });
      const help = page.locator("#medstepInstallHelp");
      await help.waitFor({ state: "visible" });
      assert.equal(await install.isVisible(), false);
      const captured = await page.evaluate(() => {
        window.installPromptCalls = 0;
        const event = new Event("beforeinstallprompt", { cancelable: true });
        Object.assign(event, {
          prompt: async () => { window.installPromptCalls++; },
          userChoice: Promise.resolve({ outcome: "dismissed" })
        });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
      assert.equal(captured, true);
      assert.equal(await help.isVisible(), false);
      await install.click();
      await page.locator("#medstepInstallStatus").filter({ hasText: "يمكنك تثبيت MedStep لاحقًا" }).waitFor();
      assert.equal(await page.evaluate(() => window.installPromptCalls), 1);
      await install.waitFor({ state: "hidden" });
      await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
      await page.locator("#medstepInstallStatus").filter({ hasText: "التطبيق مثبّت" }).waitFor();

      // Load the real protected-page and download routes before checking offline behavior.
      const other = await context.newPage();
      for (const route of ["account/", "admin/"]) {
        const response = await other.goto(home + route);
        assert.equal(response.status(), 200);
        assert.equal(response.fromServiceWorker(), false);
      }
      const downloadResponse = page.waitForResponse(home + "library/files/reading-charts.pdf");
      const pdf = await page.evaluate(async () => (await fetch("/library/files/reading-charts.pdf")).status);
      assert.equal(pdf, 200);
      assert.equal((await downloadResponse).fromServiceWorker(), false);
      assert.deepEqual(await page.evaluate(() => caches.keys()), []);
      await context.setOffline(true);
      for (const route of ["account/", "admin/"]) {
        await assert.rejects(other.goto(home + route), /net::ERR_/);
      }
      assert.equal(await page.evaluate(() => fetch("/library/files/reading-charts.pdf").then(() => false, () => true)), true);
      homeOutage = true;
      const offline = await page.goto(home);
      assert.equal(offline.status(), 503);
      assert.equal(offline.fromServiceWorker(), true);
      await page.getByRole("heading", { name: "انقطع الاتصال" }).waitFor();
      homeOutage = false;
      await context.setOffline(false);
      await page.getByRole("link", { name: "إعادة المحاولة" }).click();
      await page.getByRole("button", { name: "ابدأ الدراسة" }).waitFor();
    });
  }
});

test("the install page offers the same MedStep app and follows the selected platform", { timeout: 45000 }, async t => {
  const { origin, server } = await startPreview(0);
  t.after(() => new Promise(resolve => server.close(resolve)));
  const executablePath = process.env.MEDSTEP_AUTH_CHROMIUM || undefined;
  const browser = await chromium.launch({ executablePath, args: executablePath ? ["--no-sandbox", "--disable-dev-shm-usage"] : [] });
  t.after(() => browser.close());
  const pageUrl = origin + "/install/";

  for (const [platform, options] of [["Windows", {}], ["Android", devices["Pixel 7"]], ["iOS", devices["iPhone 13"]]]) {
    await t.test(platform, async subtest => {
      const context = await browser.newContext(options);
      subtest.after(() => context.close());
      await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      const page = await context.newPage();
      await page.addInitScript(os => {
        Object.defineProperty(navigator, "userAgentData", { value: { platform: os }, configurable: true });
        window.addEventListener("beforeinstallprompt", event => {
          if (event.isTrusted) event.stopImmediatePropagation();
        }, true);
      }, platform);
      const response = await page.goto(pageUrl);
      assert.equal(response.status(), 200);
      assert.match(response.headers()["content-security-policy"], /manifest-src 'self'/);
      assert.equal(await page.locator(".screen-card img").count(), 3);
      assert.equal(await page.locator("#cardsView, #lecturesView, #quizzesView").count(), 0);
      await page.waitForFunction(() => navigator.serviceWorker.controller?.scriptURL.endsWith("/sw.js"));
      const devtools = await context.newCDPSession(page);
      const manifest = await devtools.send("Page.getAppManifest");
      assert.equal(manifest.url, origin + "/manifest.webmanifest");
      assert.deepEqual(manifest.errors, []);
      assert.equal(await page.locator('link[rel="manifest"]').getAttribute("crossorigin"), "use-credentials");
      if (platform !== "iOS") assert.deepEqual((await devtools.send("Page.getInstallabilityErrors")).installabilityErrors, []);

      const windows = page.getByRole("button", { name: "تثبيت لويندوز" });
      const phone = page.getByRole("button", { name: "تثبيت للهاتف" });
      const android = page.getByRole("button", { name: "Android" });
      const iphone = page.getByRole("button", { name: "iPhone" });
      const installStatus = page.locator("#install-status");

      await windows.click();
      await page.getByRole("heading", { name: "التثبيت على ويندوز" }).waitFor();
      await page.keyboard.press("Escape");
      await page.evaluate(() => {
        window.installPromptCalls = 0;
        const event = new Event("beforeinstallprompt", { cancelable: true });
        event.prompt = async () => { window.installPromptCalls++; };
        event.userChoice = Promise.resolve({ outcome: "accepted" });
        window.dispatchEvent(event);
      });
      await phone.click();
      await iphone.click();
      await page.getByText("إضافة إلى الشاشة الرئيسية", { exact: true }).waitFor();
      assert.equal(await page.getByRole("link", { name: "افتح MedStep" }).evaluate(link => link.href), origin + "/");
      assert.equal(await page.evaluate(() => window.installPromptCalls), 0);
      await page.getByRole("button", { name: "العودة إلى خيارات الهاتف" }).click();
      await android.click();
      if (platform === "Android") {
        await installStatus.getByText(/تم قبول طلب التثبيت|تم قبول طلب تثبيت/).waitFor();
      } else {
        await page.getByRole("heading", { name: "التثبيت على أندرويد" }).waitFor();
        await page.keyboard.press("Escape");
      }
      if (platform === "Windows") {
        await windows.click();
        await installStatus.getByText(/تم قبول طلب تثبيت/).waitFor();
      }
      assert.equal(await page.evaluate(() => window.installPromptCalls), platform === "iOS" ? 0 : 1);
    });
  }
});
