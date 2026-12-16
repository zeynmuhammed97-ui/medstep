import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { deleteApp, initializeApp } from "firebase/app";
import { applyActionCode, connectAuthEmulator, createUserWithEmailAndPassword, inMemoryPersistence, initializeAuth, reload, sendEmailVerification, signInWithEmailAndPassword } from "firebase/auth";
import { collection, connectFirestoreEmulator, getDocs, getFirestore } from "firebase/firestore/lite";
import { chromium } from "playwright";
import { EMULATOR_ORIGIN, FIRESTORE_HOST, FIRESTORE_ORIGIN, FIRESTORE_PORT, PROJECT_ID } from "./preview-config.mjs";
import { cloudTestSettings, startPreview } from "./serve.mjs";
import { openLibraryStore } from "./library-store.mjs";
import { grantPreviewPublisher, previewPublisherAuth } from "./preview-publisher-auth.mjs";

const pass = "Example-Password-Initial";
const replacement = "Example-Password-Changed".repeat(7);
const fixtureEmail = label => label + "-" + Date.now() + "@example.test";
const heading = page => page.locator("#accountTitle");
const status = page => page.locator("#accountStatus");
const cloudFixture = {
  firebase: {
    projectId: "medstep-auth-test-fixture",
    authDomain: "medstep-auth-test-fixture.firebaseapp.com",
    apiKey: "fixture-web-key"
  },
  inbox: "student@example.com"
};

async function waitText(locator, text) {
  await locator.filter({ hasText: text }).waitFor({ state: "visible" });
}

async function linkFor(origin, email, type) {
  const response = await fetch(EMULATOR_ORIGIN + "/emulator/v1/projects/" + PROJECT_ID + "/oobCodes");
  assert.equal(response.status, 200);
  const codes = (await response.json()).oobCodes || [];
  const issued = codes.filter(code => code.email === email && code.requestType === type).at(-1);
  assert.ok(issued, "emulator created an email action");
  const link = new URL("/account/action", origin);
  const modes = { VERIFY_EMAIL: "verifyEmail", PASSWORD_RESET: "resetPassword", VERIFY_AND_CHANGE_EMAIL: "verifyAndChangeEmail" };
  link.searchParams.set("mode", modes[type]);
  link.searchParams.set("oobCode", issued.oobCode);
  return link.href;
}

async function fillCredentials(page, email, password) {
  await page.locator("#accountEmail").fill(email);
  await page.locator("#accountPassword").fill(password);
  await page.locator("#credentialsSubmit").click();
}

function twoPagePdf() {
  const offsets = [];
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] >>"
  ];
  let pdf = "%PDF-1.7\n";
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += (index + 1) + " 0 obj\n" + body + "\nendobj\n";
  });
  const xref = pdf.length;
  pdf += "xref\n0 5\n0000000000 65535 f \n" +
    offsets.map(offset => String(offset).padStart(10, "0") + " 00000 n \n").join("") +
    "trailer\n<< /Root 1 0 R /Size 5 >>\nstartxref\n" + xref + "\n%%EOF\n";
  return Buffer.from(pdf, "ascii");
}

test("student account lifecycle with Firebase Auth Emulator", { timeout: 90000 }, async t => {
  const { origin, server } = await startPreview(0);
  t.after(() => new Promise(resolve => server.close(resolve)));
  const executablePath = process.env.MEDSTEP_AUTH_CHROMIUM || undefined;
  const browser = await chromium.launch({
    executablePath,
    args: executablePath ? ["--no-sandbox", "--disable-dev-shm-usage"] : []
  });
  t.after(() => browser.close());

  const allowed = new Set([origin, EMULATOR_ORIGIN, FIRESTORE_ORIGIN]);
  const errors = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 840 }, serviceWorkers: "block" });
  await context.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  const page = await context.newPage();
  context.on("page", tab => tab.on("pageerror", error => errors.push(error.message)));
  page.on("pageerror", error => errors.push(error.message));
  const email = fixtureEmail("student");
  const secondEmail = fixtureEmail("other-student");
  const localCards = JSON.stringify([{ id: "account-test-card", question: "بطاقة محلية تجريبية", answer: "جواب" }]);
  let verificationLink;

  await t.test("Nuwa matches the home size and the floating timer pauses and resumes on any page", async () => {
    const isolatedUi = await browser.newContext({ viewport: { width: 390, height: 840 }, serviceWorkers: "block" });
    await isolatedUi.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    try {
      const ui = await isolatedUi.newPage();
      await ui.addInitScript(() => localStorage.setItem("medstep_palette", "bold"));
      await ui.goto(origin);
      const mascot = ui.locator("#medstepGuideToggle");
      await mascot.waitFor();
      const measure = () => mascot.evaluate(button => [button.offsetWidth, button.offsetHeight]);
      for (const width of [390, 600, 1280]) {
        await ui.setViewportSize({ width, height: 840 });
        await ui.evaluate(() => showAppView("home"));
        const home = await measure();
        for (const view of ["lectures", "cards", "quizzes", "focus", "planner", "translator", "stats", "settings"]) {
          await ui.evaluate(name => showAppView(name), view);
          assert.deepEqual(await measure(), home, `Nuwa size in ${view} at ${width}px`);
        }
      }
      await ui.setViewportSize({ width: 390, height: 840 });
      await ui.evaluate(() => showAppView("focus"));
      const toggle = ui.locator("#focusFabPause");
      assert.equal(await toggle.isVisible(), false);
      await ui.getByRole("button", { name: "ابدأ التركيز" }).click();
      await ui.evaluate(() => showAppView("cards"));
      await ui.getByRole("button", { name: "إيقاف المؤقت مؤقتًا" }).click();
      const paused = await ui.evaluate(() => window.MedStepFocus.getState());
      assert.equal(paused.status, "paused");
      assert.equal(await ui.locator("#focusMiniPanel").isVisible(), false);
      await ui.getByRole("button", { name: "استئناف المؤقت" }).click();
      const resumed = await ui.evaluate(() => window.MedStepFocus.getState());
      assert.equal(resumed.status, "running");
      assert.equal(resumed.startedAt, paused.startedAt);
      assert.equal(resumed.remaining, paused.remaining);
    } finally {
      await isolatedUi.close();
    }
  });

  await t.test("Nuwa keeps general chat, selected sources, and explicit PDF pages separate", async () => {
    const chat = await browser.newContext({ viewport: { width: 390, height: 840 }, serviceWorkers: "block", bypassCSP: true });
    const requests = [];
    const endpoint = "https://medstep-quiz.zeynmuhammed97.workers.dev/assistant";
    await chat.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    await chat.route(endpoint, async route => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({ json: { success: true, answer: "إجابة تجريبية" }, headers: { "Access-Control-Allow-Origin": "*" } });
    });
    try {
      const ui = await chat.newPage();
      await ui.goto(origin);
      await ui.evaluate(async () => {
        lectures = [
          { id: "test-first", name: "المصدر الأول.pdf", type: "application/pdf" },
          { id: "test-second", name: "المصدر الثاني.pdf", type: "application/pdf" }
        ];
        await MedStepAIEngine.indexReviewedPages("test-first", [
          { pageNumber: 1, text: "محتوى تجريبي مميز للصفحة الأولى" },
          { pageNumber: 2, text: "معلومة مميزة للصفحة الثانية" },
          { pageNumber: 3, text: "محتوى تجريبي مميز للصفحة الثالثة" }
        ]);
        await MedStepAIEngine.indexReviewedPages("test-second", [{ pageNumber: 1, text: "نص مصدر مختلف" }]);
        await MedStepAIEngine.saveChatConversation("__general__", [
          { role: "user", text: "رسالة سابقة بلا نطاق" },
          { role: "assistant", text: "رد سابق من محاضرة", aiGenerated: true }
        ]);
      });
      await ui.locator("#medstepGuideToggle").click();
      const reply = ui.locator(".medstep-ai-chat-row.is-assistant");
      const ask = async question => {
        const count = await reply.count();
        await ui.locator("#medstepAIQuestion").fill(question);
        await ui.locator("#medstepAIQuestion").press("Enter");
        await reply.nth(count).waitFor();
        await ui.locator("#medstepAIThinkingStatus").waitFor({ state: "hidden" });
      };
      await reply.first().waitFor();
      await ask("ما عاصمة اليابان؟");
      assert.equal(requests[0].context, "");
      assert.deepEqual(requests[0].history, []);
      await ui.locator("#medstepAILectureSourceButton").click();
      await ui.locator('#medstepAILectureSourceList input[value="test-first"]').check();
      await ui.locator("#medstepAILectureSourceButton").click();
      assert.ok(await ui.locator("#medstepAIIndexButton").isVisible());
      await ask("اشرح الصفحة ٢ من المحاضرة");
      assert.match(requests[1].context, /معلومة مميزة للصفحة الثانية/);
      assert.doesNotMatch(requests[1].context, /الصفحة الأولى|الصفحة الثالثة|نص مصدر مختلف/);
      await ask("رتب الصفحات ٢ إلى ٢ من المحاضرة");
      assert.match(await reply.last().innerText(), /معلومة مميزة للصفحة الثانية/);
      assert.doesNotMatch(await reply.last().innerText(), /الصفحة الأولى|الصفحة الثالثة/);
      await ask("اشرح الصفحات ١، ٣");
      assert.match(await reply.last().innerText(), /نطاقًا متصلًا/);
      assert.equal(requests.length, 2);
    } finally {
      await chat.close();
    }
  });

  await t.test("Nuwa keeps a pending answer when the window closes and protects the conversation when sources change", async () => {
    const chat = await browser.newContext({ viewport: { width: 360, height: 800 }, serviceWorkers: "block", bypassCSP: true });
    const endpoint = "https://medstep-quiz.zeynmuhammed97.workers.dev/assistant";
    const replies = new Map();
    let requestStarted;
    await chat.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    await chat.route(endpoint, async route => {
      const question = route.request().postDataJSON().question;
      const reply = Promise.withResolvers();
      replies.set(question, reply.resolve);
      requestStarted.resolve(question);
      const answer = await reply.promise;
      await route.fulfill({ json: { success: true, answer }, headers: { "Access-Control-Allow-Origin": "*" } }).catch(error => {
        if (question !== "رد قديم") throw error;
      });
    });
    try {
      const ui = await chat.newPage();
      await ui.goto(origin);
      const open = () => ui.locator("#medstepGuideToggle").click();
      const close = () => ui.getByRole("button", { name: "إغلاق المساعد نُوى" }).click();
      const question = ui.locator("#medstepAIQuestion");
      const thinking = ui.locator("#medstepAIThinkingStatus");
      const send = ui.locator("#medstepAISearchButton");
      const answer = text => ui.locator(".medstep-ai-chat-row.is-assistant").getByText(text, { exact: true });
      const ask = async text => {
        requestStarted = Promise.withResolvers();
        await question.fill(text);
        await question.press("Enter");
        await thinking.waitFor({ state: "visible" });
        assert.equal(await requestStarted.promise, text);
      };
      await open();
      await ask("رد وأنا داخل المحادثة");
      await close();
      await thinking.waitFor({ state: "hidden" });
      await open();
      await thinking.waitFor({ state: "visible" });
      assert.equal(await send.isDisabled(), true);
      replies.get("رد وأنا داخل المحادثة")("اكتمل الرد بعد إعادة الفتح");
      await answer("اكتمل الرد بعد إعادة الفتح").waitFor();
      await thinking.waitFor({ state: "hidden" });

      await ask("رد وأنا خارج المحادثة");
      await close();
      replies.get("رد وأنا خارج المحادثة")("اكتمل الرد والنافذة مغلقة");
      await ui.waitForFunction(() => !medStepAIActiveAbortController);
      await open();
      await answer("اكتمل الرد والنافذة مغلقة").waitFor();
      assert.equal(await thinking.isVisible(), false);
      assert.equal(replies.size, 2);

      assert.equal(await ui.locator("#medstepAIResults .medstep-ai-chat-avatar, .medstep-ai-edge-character").count(), 0);
      await ui.locator("#medstepAIDialog .medstep-ai-brand-avatar").waitFor();
      const resultPanel = ui.locator("#medstepAIResults");
      const reply = resultPanel.locator(".medstep-ai-chat-row.is-assistant").last();
      const content = reply.locator(".medstep-ai-chat-content");
      async function checkWidth() {
        const insets = await resultPanel.evaluate(node => {
          const { paddingLeft, paddingRight } = getComputedStyle(node);
          return [parseFloat(paddingLeft), parseFloat(paddingRight)];
        });
        assert.ok(Math.abs(insets[0] - insets[1]) <= 1, "the scroll area keeps even side padding");
        const rowBox = await reply.boundingBox();
        const contentBox = await content.boundingBox();
        assert.ok(Math.abs(rowBox.x - contentBox.x) <= 1, "the answer reaches the left edge of its row");
        assert.ok(Math.abs(rowBox.width - contentBox.width) <= 1, "the answer fills its row");
      }
      for (const width of [360, 390, 1280]) {
        await ui.setViewportSize({ width, height: 800 });
        await checkWidth();
      }
      await ui.locator("#medstepAIFullscreenButton").click();
      await checkWidth();
      await ui.locator("#medstepAIFullscreenButton").click();

      await ask("رد قديم");
      await ui.evaluate(() => medStepAISelectLecture("", []));
      await thinking.waitFor({ state: "visible" });
      await ui.evaluate(() => {
        lectures = [
          { id: "new-source-one", name: "مصدر أول" },
          { id: "new-source-two", name: "مصدر ثانٍ" }
        ];
        medStepAIChangeAllLectureSources(true);
      });
      await thinking.waitFor({ state: "hidden" });
      replies.get("رد قديم")("رد يجب ألا ينتقل إلى المصادر الجديدة");
      assert.equal(await ui.evaluate(() => medStepAIActiveAbortController), null);
      assert.equal(await answer("رد يجب ألا ينتقل إلى المصادر الجديدة").count(), 0);
    } finally {
      for (const release of replies.values()) release("");
      await chat.close();
    }
  });

  await t.test("entry point preserves the study home and opens an accessible mobile form", async () => {
    await page.goto(origin);
    await page.getByRole("button", { name: "ابدأ الدراسة" }).waitFor();
    assert.equal(await page.locator(".medstep-ai-launch-btn").count(), 0);
    await page.locator("#medstepGuideToggle").click();
    assert.equal(await page.locator("#medstepAIModal").getAttribute("aria-hidden"), "false");
    await page.getByRole("button", { name: "إغلاق المساعد نُوى" }).click();
    await page.locator(".settings-header-btn").click();
    assert.equal(await page.locator(".settings-group > summary").count(), 4);
    assert.equal(await page.locator("#medstepBackupExport").isVisible(), false);
    await page.locator("#settingsGroup-data > summary").click();
    await page.locator("#medstepBackupExport").waitFor();
    await page.evaluate(value => localStorage.setItem("medstep_cards", value), localCards);
    const profile = page.getByRole("button", { name: "ملفي الشخصي" });
    await profile.click();
    await page.getByRole("dialog", { name: "تسجيل الدخول" }).waitFor();
    const sheet = page.locator("#studentSignInDialog");
    assert.equal(page.url(), origin + "/");
    assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
    assert.equal(await sheet.getByLabel("البريد الإلكتروني").getAttribute("autocomplete"), "username");
    assert.equal(await sheet.locator("img, .medstep-wordmark").count(), 0);
    assert.ok(await page.locator(".medstep-wordmark").isVisible());
    assert.equal((await page.locator(".medstep-wordmark").textContent()).trim(), "MedStep");
    assert.equal(await sheet.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      return el.matches(":modal") && bounds.height < innerHeight * .7 && innerHeight - bounds.bottom < 24;
    }), true);
    const cairo = await page.evaluate(async () => (await document.fonts.load("700 16px Cairo", "تسجيل الدخول")).length);
    assert.ok(cairo > 0, "the account loads the shared Cairo font from MedStep");
    await sheet.locator("#accountPassword").fill(pass);
    await page.keyboard.press("Escape");
    await sheet.waitFor({ state: "hidden" });
    assert.equal(page.url(), origin + "/");
    await profile.click();
    assert.equal(await sheet.locator("#accountPassword").inputValue(), "");
    await sheet.getByRole("button", { name: "نسيت كلمة المرور" }).click();
    await waitText(heading(page), "استعادة كلمة المرور");
    assert.equal(await sheet.locator("#accountPassword").isVisible(), false);
    await sheet.locator("#accountEmail").fill(fixtureEmail("sheet-reset"));
    await sheet.locator("#credentialsSubmit").click();
    await waitText(status(page), "إذا كان البريد مرتبطًا بحساب");
    assert.equal(page.url(), origin + "/");
    await sheet.getByRole("button", { name: "العودة إلى تسجيل الدخول" }).click();
    await waitText(heading(page), "تسجيل الدخول");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.goto(origin + "/account/");
    await waitText(heading(page), "تسجيل الدخول");
  });

  await t.test("registration accepts sandbox addresses and gates unconfirmed students", async () => {
    await page.locator("#showSignup").click();
    await fillCredentials(page, "student@example.com", pass);
    await waitText(status(page), "استخدم بريدًا تجريبيًا");
    await fillCredentials(page, email, pass);
    await waitText(status(page), "أُنشئ الحساب");
    assert.equal(await page.locator("#verifiedPanel").isVisible(), false);
    await page.locator("#refreshVerification").click();
    await waitText(status(page), "بانتظار التأكيد");
    await page.locator("#resendVerification").click();
    await waitText(status(page), "تم تجهيز رابط تأكيد جديد");
    await page.reload();
    await waitText(heading(page), "تأكيد البريد الإلكتروني");
    assert.equal(await page.locator("#pendingEmail").textContent(), email);
  });

  await t.test("the email action verifies the intended account and refreshes the authenticated session", async () => {
    verificationLink = await linkFor(origin, email, "VERIFY_EMAIL");
    const action = await context.newPage();
    await action.goto(verificationLink);
    await action.locator("#applyVerification").click();
    await waitText(status(action), "تم تأكيد البريد الإلكتروني");
    assert.equal(new URL(action.url()).search, "");
    await action.close();
    await page.locator("#refreshVerification").click();
    await waitText(heading(page), "ملفي الشخصي");
    assert.equal(await page.locator("#verifiedEmail").textContent(), email);
    await page.reload();
    await waitText(heading(page), "ملفي الشخصي");
    await page.locator("#verifiedPanel [data-sign-out]").click();
    await waitText(heading(page), "تسجيل الدخول");
    await page.locator("#showSignup").click();
    await fillCredentials(page, email, pass);
    await waitText(status(page), "تعذّر إنشاء الحساب بهذا البريد");
  });

  await t.test("a previously used email action is rejected and another student stays unverified", async () => {
    await fillCredentials(page, secondEmail, pass);
    await waitText(status(page), "أُنشئ الحساب");
    await page.locator("#verifyPanel [data-sign-out]").click();
    await fillCredentials(page, secondEmail, pass);
    await waitText(heading(page), "تأكيد البريد الإلكتروني");
    assert.equal(await page.locator("#pendingEmail").textContent(), secondEmail);
    assert.equal(await page.locator("#verifiedPanel").isVisible(), false);
    await page.locator("#verifyPanel [data-sign-out]").click();
    await page.goto(verificationLink);
    await page.locator("#applyVerification").click();
    await waitText(status(page), "الرابط غير صالح");
    await page.goto(origin + "/account/");
    await waitText(heading(page), "تسجيل الدخول");
  });

  await t.test("password recovery uses a one-time link and rejects the old password", async () => {
    await page.locator("#showResetRequest").click();
    await page.locator("#accountEmail").fill(fixtureEmail("unknown"));
    await page.locator("#credentialsSubmit").click();
    await waitText(status(page), "إذا كان البريد مرتبطًا بحساب");
    const unknownMessage = await status(page).textContent();
    await page.locator("#accountEmail").fill(email);
    await page.locator("#credentialsSubmit").click();
    await waitText(status(page), "إذا كان البريد مرتبطًا بحساب");
    assert.equal(await status(page).textContent(), unknownMessage);
    const resetLink = await linkFor(origin, email, "PASSWORD_RESET");
    await page.goto(resetLink);
    await page.locator("#newPassword").fill(replacement);
    await page.locator("#newPasswordToggle").click();
    assert.equal(await page.locator("#newPassword").getAttribute("type"), "text");
    assert.equal(await page.locator("#newPassword").inputValue(), replacement);
    await page.getByRole("button", { name: "حفظ كلمة المرور" }).click();
    await waitText(status(page), "تم تغيير كلمة المرور");
    await page.goto(resetLink);
    await waitText(status(page), "الرابط غير صالح");

    await page.goto(origin + "/account/");
    await waitText(heading(page), "تسجيل الدخول");
    await fillCredentials(page, email, pass);
    await waitText(status(page), "تعذّر تسجيل الدخول");
    assert.equal(await page.locator("#accountPassword").getAttribute("type"), "password");
    assert.equal(await page.locator("#accountPassword").inputValue(), pass);
    await page.locator("#accountPasswordToggle").click();
    assert.equal(await page.locator("#accountPassword").getAttribute("type"), "text");
    await page.locator("#accountPasswordToggle").click();
    assert.equal(await page.locator("#verifiedPanel").isVisible(), false);
    await fillCredentials(page, email, replacement);
    await waitText(heading(page), "ملفي الشخصي");
    assert.equal(await page.locator("#verifiedEmail").textContent(), email);
  });

  await t.test("a desktop session signs in independently and the auth flow leaves local study data present", async () => {
    const name = "اسم الطالب التجريبي";
    await page.locator("#profileDisplayName").fill(`  ${name}  `);
    await page.getByRole("button", { name: "حفظ الاسم" }).click();
    await waitText(page.locator("#profileStatus"), "تم حفظ الاسم");
    assert.equal(await page.locator("#profileName").textContent(), name);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.goto(origin);
    const profile = page.getByRole("button", { name: "ملفي الشخصي" });
    const profileDialog = page.getByRole("dialog", { name: "المعلومات الشخصية" });
    await profile.waitFor();
    assert.equal((await profile.textContent()).trim(), "");
    assert.equal(await page.locator("#studentAccountEmail").textContent(), "");
    await profile.click();
    await profileDialog.waitFor();
    assert.equal(await profile.getAttribute("aria-expanded"), "true");
    assert.equal(await profileDialog.locator("#studentAccountName").textContent(), name);
    assert.equal(await profileDialog.locator("#studentAccountEmail").textContent(), email);
    assert.equal(await profileDialog.locator("#studentAccountVerification").textContent(), "البريد مؤكّد");
    const png = await page.evaluate(() => document.createElement("canvas").toDataURL("image/png").split(",")[1]);
    await profileDialog.locator("#studentAccountPhotoInput").setInputFiles({
      name: "avatar.png", mimeType: "image/png", buffer: Buffer.from(png, "base64")
    });
    await waitText(profileDialog.locator("#studentAccountStatus"), "تم حفظ الصورة");
    assert.ok(await profile.locator("img").isVisible());
    await profile.click();
    await profileDialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator("#studentAccountEmail").textContent(), "");
    await page.reload();
    await profile.locator("img").waitFor({ state: "visible" });
    await profile.click();
    await profileDialog.getByRole("button", { name: "إزالة الصورة" }).click();
    assert.equal(await profile.locator("img").isVisible(), false);
    await page.keyboard.press("Escape");
    await profileDialog.waitFor({ state: "hidden" });
    await page.goto(origin + "/account/");
    await waitText(heading(page), "ملفي الشخصي");
    const desktopContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
    await desktopContext.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    try {
      const desktop = await desktopContext.newPage();
      await desktop.goto(origin);
      await desktop.getByRole("button", { name: "ملفي الشخصي" }).click();
      await waitText(heading(desktop), "تسجيل الدخول");
      await fillCredentials(desktop, email, replacement);
      await desktop.locator("#studentSignInDialog").waitFor({ state: "hidden" });
      await desktop.locator('#studentAccountTrigger[aria-controls="studentAccountDialog"]').waitFor();
      assert.equal(desktop.url(), origin + "/");
      const desktopDrawer = desktop.getByRole("dialog", { name: "المعلومات الشخصية" });
      assert.equal(await desktopDrawer.isVisible(), false);
      const libraryMenu = desktop.locator("#studentLibraryMenu");
      assert.equal(await desktop.getByRole("link", { name: "المكتبة العامة", exact: true }).isVisible(), false);
      await libraryMenu.locator("summary").click();
      assert.equal(await libraryMenu.getByRole("link", { name: "المكتبة العامة", exact: true }).isVisible(), true);
      await desktop.getByRole("button", { name: "ملفي الشخصي" }).click();
      await desktopDrawer.waitFor();
      assert.equal(await desktopDrawer.locator("#studentAccountName").textContent(), name);
      assert.equal(await desktopDrawer.locator("#studentAccountEmail").textContent(), email);
      await desktopDrawer.getByRole("button", { name: "تسجيل الخروج" }).click();
      const confirm = desktop.getByRole("dialog", { name: "تسجيل الخروج" });
      await confirm.getByRole("button", { name: "إلغاء" }).click();
      await desktopDrawer.waitFor();
      await desktopDrawer.getByRole("button", { name: "تسجيل الخروج" }).click();
      await confirm.getByRole("button", { name: "تسجيل الخروج" }).click();
      assert.equal(desktop.url(), origin + "/");
      await desktop.locator('#studentAccountTrigger[aria-controls="studentSignInDialog"]').waitFor();
      assert.equal(await desktop.locator("#studentAccountEmail").textContent(), "");
      await desktop.goto(origin + "/account/");
      await waitText(heading(desktop), "تسجيل الدخول");
      assert.equal(await desktop.locator("#profileDisplayName").inputValue(), "");
      assert.equal(await desktop.locator("#verifiedEmail").textContent(), "");
      await fillCredentials(desktop, secondEmail, pass);
      await waitText(heading(desktop), "تأكيد البريد الإلكتروني");
      assert.equal(await desktop.locator("#profileForm").isVisible(), false);
      assert.equal(await page.evaluate(() => localStorage.getItem("medstep_cards")), localCards);
      assert.equal(await desktop.evaluate(() => localStorage.getItem("medstep_cards")), null);
    } finally {
      await desktopContext.close();
    }
  });

  await t.test("profile changes and private library open within the current study page", async () => {
    const member = fixtureEmail("in-place");
    const changedEmail = fixtureEmail("in-place-new");
    const newPassword = "Example-Password-Inside-MedStep";
    const account = await context.newPage();
    try {
      await account.goto(origin);
      await account.getByRole("button", { name: "ملفي الشخصي" }).click();
      await account.locator("#showSignup").click();
      await fillCredentials(account, member, pass);
      await waitText(status(account), "أُنشئ الحساب");
      assert.equal(account.url(), origin + "/");
      const emailAction = await context.newPage();
      await emailAction.goto(await linkFor(origin, member, "VERIFY_EMAIL"));
      await emailAction.locator("#applyVerification").click();
      await waitText(status(emailAction), "تم تأكيد البريد الإلكتروني");
      await emailAction.close();
      await account.locator("#refreshVerification").click();
      await account.locator("#studentSignInDialog").waitFor({ state: "hidden" });
      assert.equal(account.url(), origin + "/");
      await account.goto(origin + "/account/");
      await waitText(heading(account), "ملفي الشخصي");
      await waitText(account.locator("#privateCardsStatus"), "لا توجد بطاقات محفوظة");
      await account.locator("#privateCardQuestion").fill("بطاقة خاصة لتجربة نافذة المكتبة");
      await account.locator("#privateCardAnswer").fill("جواب محفوظ بحساب الطالب");
      await account.getByRole("button", { name: "حفظ البطاقة" }).click();
      await waitText(account.locator("#privateCardsList"), "بطاقة خاصة لتجربة نافذة المكتبة");

      await account.goto(origin);
      await account.getByRole("button", { name: "ملفي الشخصي" }).click();
      const drawer = account.locator("#studentAccountDialog");
      const modal = account.locator("#studentAccountActionDialog");
      await drawer.getByRole("button", { name: "تعديل الاسم" }).click();
      assert.equal(await modal.evaluate(el => el.matches(":modal")), true);
      await modal.locator("#studentNewName").fill("اسم من نافذة MedStep");
      await modal.getByRole("button", { name: "حفظ الاسم" }).click();
      await waitText(drawer.locator("#studentAccountName"), "اسم من نافذة MedStep");
      assert.equal(await modal.isVisible(), false);

      await drawer.getByRole("button", { name: "مكتبتي الدراسية" }).click();
      await waitText(modal.locator("#studentAccountLibraryItems"), "بطاقة خاصة لتجربة نافذة المكتبة");
      await modal.getByRole("button", { name: "الخطط" }).click();
      await waitText(modal.locator("#studentAccountLibraryStatus"), "ما في عناصر");
      assert.equal(await modal.getByRole("link").getAttribute("href"), "/study/?view=planner");
      assert.equal(account.url(), origin + "/");
      await account.keyboard.press("Escape");
      await drawer.waitFor();

      await drawer.getByRole("button", { name: "تعديل البريد الإلكتروني" }).click();
      await modal.locator("#studentNewEmail").fill(changedEmail);
      await modal.locator("#studentEmailPassword").fill(pass);
      await modal.getByRole("button", { name: "إرسال رابط التأكيد" }).click();
      await waitText(modal.locator("#studentAccountActionStatus"), "أرسلنا رابط تأكيد");
      assert.equal(await modal.locator("#studentEmailPassword").inputValue(), "");
      await account.keyboard.press("Escape");
      assert.equal(await drawer.locator("#studentAccountEmail").textContent(), member);

      await drawer.getByRole("button", { name: "تعديل كلمة المرور" }).click();
      await modal.locator("#studentCurrentPassword").fill("wrong-password-here");
      await modal.locator("#studentNewPassword").fill(newPassword);
      await modal.locator("#studentConfirmPassword").fill(newPassword);
      await modal.getByRole("button", { name: "حفظ كلمة المرور" }).click();
      await waitText(modal.locator("#studentAccountActionStatus"), "كلمة المرور الحالية غير صحيحة");
      await modal.locator("#studentCurrentPassword").fill(pass);
      await modal.locator("#studentNewPassword").fill(newPassword);
      await modal.locator("#studentConfirmPassword").fill(newPassword);
      await modal.getByRole("button", { name: "حفظ كلمة المرور" }).click();
      await waitText(drawer.locator("#studentAccountStatus"), "تم تغيير كلمة المرور");
      assert.equal(account.url(), origin + "/");
      await drawer.getByRole("button", { name: "تسجيل الخروج" }).click();
      await modal.getByRole("button", { name: "تسجيل الخروج" }).click();

      const changeAction = await context.newPage();
      await changeAction.goto(await linkFor(origin, member, "VERIFY_AND_CHANGE_EMAIL"));
      await changeAction.locator("#applyVerification").click();
      await waitText(status(changeAction), "تم تغيير البريد الإلكتروني");
      await changeAction.close();
      await account.locator('#studentAccountTrigger[aria-controls="studentSignInDialog"]').click();
      await fillCredentials(account, changedEmail, newPassword);
      await account.locator("#studentSignInDialog").waitFor({ state: "hidden" });
      assert.equal(account.url(), origin + "/");
      await account.getByRole("button", { name: "ملفي الشخصي" }).click();
      assert.equal(await drawer.locator("#studentAccountEmail").textContent(), changedEmail);
    } finally {
      await account.close();
    }
  });

  await t.test("private notes are saved across reloads and cleared when the same browser switches students", async () => {
    const list = page.locator("#privateNotesList");
    const noteText = list.locator("li p");
    const notesStatus = page.locator("#privateNotesStatus");
    const firstText = "ملاحظة الطالب الأول";
    const secondText = "ملاحظة الطالب الثاني";
    const saveNote = async text => {
      await page.locator("#privateNote").fill(text);
      await page.getByRole("button", { name: "حفظ الملاحظة" }).click();
      await waitText(list, text);
    };
    await waitText(notesStatus, "لا توجد ملاحظات محفوظة");
    await saveNote(firstText);
    await page.reload();
    await waitText(list, firstText);
    await page.locator("#verifiedPanel [data-sign-out]").click();
    await waitText(heading(page), "تسجيل الدخول");
    assert.equal(await list.textContent(), "");

    const action = await context.newPage();
    await action.goto(await linkFor(origin, secondEmail, "VERIFY_EMAIL"));
    await action.locator("#applyVerification").click();
    await waitText(status(action), "تم تأكيد البريد الإلكتروني");
    await action.close();
    await fillCredentials(page, secondEmail, pass);
    await waitText(notesStatus, "لا توجد ملاحظات محفوظة");
    await saveNote(secondText);
    assert.deepEqual(await noteText.allTextContents(), [secondText]);
    await page.locator("#verifiedPanel [data-sign-out]").click();
    await waitText(heading(page), "تسجيل الدخول");
    await fillCredentials(page, email, replacement);
    await waitText(list, firstText);
    assert.deepEqual(await noteText.allTextContents(), [firstText]);
  });

  await t.test("notes and cards sync between independent mobile and desktop sessions without touching another account", async deviceTest => {
    const openSession = async (width, loginEmail, password) => {
      const session = await browser.newContext({ viewport: { width, height: 850 }, serviceWorkers: "block" });
      await session.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
      const device = await session.newPage();
      await device.goto(origin + "/account/");
      await waitText(heading(device), "تسجيل الدخول");
      await fillCredentials(device, loginEmail, password);
      await waitText(heading(device), "ملفي الشخصي");
      return { session, device };
    };
    const notes = device => device.locator("#privateNotesPanel");
    const cards = device => device.locator("#privateCardsPanel");
    const row = (panel, text) => panel.locator("li").filter({ hasText: text });
    const desktop = await openSession(1440, email, replacement);
    deviceTest.after(() => desktop.session.close());
    const other = await openSession(390, secondEmail, pass);
    deviceTest.after(() => other.session.close());
    const note = "ملاحظة مزامنة من الهاتف";
    const changedNote = "ملاحظة عُدّلت على الحاسوب";
    const card = "بطاقة مزامنة من الحاسوب";
    const changedAnswer = "جواب عُدّل على الهاتف";

    await waitText(notes(other.device), "ملاحظة الطالب الثاني");
    await waitText(desktop.device.locator("#privateCardsStatus"), "لا توجد بطاقات محفوظة");
    await page.locator("#privateNote").fill(note);
    await page.getByRole("button", { name: "حفظ الملاحظة" }).click();
    await waitText(row(notes(desktop.device), note), note);

    await desktop.device.locator("#privateCardQuestion").fill(card);
    await desktop.device.locator("#privateCardAnswer").fill("الجواب الأول");
    await desktop.device.getByRole("button", { name: "حفظ البطاقة" }).click();
    await waitText(row(cards(page), card), "الجواب الأول");

    await row(notes(page), note).getByRole("button", { name: "تعديل" }).click();
    await page.locator("#privateNote").fill("تعديل قديم من الهاتف");
    await row(notes(desktop.device), note).getByRole("button", { name: "تعديل" }).click();
    await desktop.device.locator("#privateNote").fill(changedNote);
    await notes(desktop.device).getByRole("button", { name: "حفظ التعديل" }).click();
    await waitText(row(notes(page), changedNote), changedNote);
    await notes(page).getByRole("button", { name: "حفظ التعديل" }).click();
    await waitText(notes(page).locator("[data-study-feedback]"), "تغيّر السجل على جهاز آخر");
    assert.equal(await page.locator("#privateNote").inputValue(), "تعديل قديم من الهاتف");
    assert.equal(await row(notes(desktop.device), "تعديل قديم من الهاتف").count(), 0);
    await notes(page).getByRole("button", { name: "إلغاء التعديل" }).click();

    await row(cards(page), card).getByRole("button", { name: "تعديل" }).click();
    await page.locator("#privateCardAnswer").fill(changedAnswer);
    await cards(page).getByRole("button", { name: "حفظ التعديل" }).click();
    await waitText(row(cards(desktop.device), card), changedAnswer);
    await desktop.device.reload();
    await waitText(row(notes(desktop.device), changedNote), changedNote);
    await waitText(row(cards(desktop.device), card), changedAnswer);

    assert.equal(await row(notes(other.device), changedNote).count(), 0);
    assert.equal(await row(cards(other.device), card).count(), 0);
    desktop.device.once("dialog", dialog => dialog.accept());
    await row(notes(desktop.device), changedNote).getByRole("button", { name: "حذف" }).click();
    await row(notes(page), changedNote).waitFor({ state: "detached" });
    page.once("dialog", dialog => dialog.accept());
    await row(cards(page), card).getByRole("button", { name: "حذف" }).click();
    await row(cards(desktop.device), card).waitFor({ state: "detached" });
  });

  await t.test("a real MedStep backup can be previewed, merged once, and synced without overwriting study records", async importTest => {
    const fromBackup = { id: "archive-card", subject: "فحص الاستيراد", lectureId: "source-lecture", question: "سؤال من النسخة", answer: "جواب من النسخة", fsrsReviews: [{ rating: 3 }] };
    const note = { id: "archive-note", page: 2, quote: "مقتطف تجريبي", note: "ملاحظة من نسخة المحاضرة", createdAt: "2026-12-12T23:00:00Z" };
    const source = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
    importTest.after(() => source.close());
    await source.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    await source.addInitScript(({ card, note }) => {
      localStorage.setItem("medstep_cards", JSON.stringify([card, card]));
      localStorage.setItem("medstep_lectures", JSON.stringify([
        { id: "source-lecture", name: "محاضرة الاستيراد", subject: "فحص الاستيراد" },
        { id: "standalone-lecture", name: "محاضرة قديمة بلا ملاحظات", subject: "فحص الاستيراد" }
      ]));
      localStorage.setItem("medstep_pdf_reader_data", JSON.stringify({ "source-lecture": { page: 2, notes: [note] } }));
      localStorage.setItem("medstep_manual_quizzes", JSON.stringify([{ id: "unrelated-quiz" }]));
    }, { card: fromBackup, note });
    const exporter = await source.newPage();
    await exporter.goto(origin);
    await exporter.locator(".settings-header-btn").click();
    await exporter.locator("#settingsGroup-data > summary").click();
    const downloaded = exporter.waitForEvent("download");
    await exporter.locator("#medstepBackupExport").click();
    const archive = await readFile(await (await downloaded).path());
    assert.equal(archive.subarray(0, 8).toString(), "MEDSTEP2");

    const otherContext = await browser.newContext({ viewport: { width: 1400, height: 850 }, serviceWorkers: "block" });
    importTest.after(() => otherContext.close());
    await otherContext.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const desktop = await otherContext.newPage();
    await desktop.goto(origin + "/account/");
    await fillCredentials(desktop, email, replacement);
    await waitText(heading(desktop), "ملفي الشخصي");

    const importFile = (target, buffer, name = "study.medstep") => target.locator("#backupImportFile").setInputFiles({
      name, mimeType: name.endsWith(".json") ? "application/json" : "application/octet-stream", buffer
    });
    const summary = target => target.locator("#backupImportSummary");
    const importStatus = target => target.locator("#backupImportStatus");
    const importButton = target => target.locator("#backupImportConfirm");
    const cards = target => target.locator("#privateCardsList");
    const notes = target => target.locator("#privateNotesList");

    await importFile(page, archive);
    await waitText(summary(page), "محاضرات ستُضاف إلى القائمة: 2");
    await waitText(summary(page), "بطاقات ستُضاف: 1");
    await waitText(summary(page), "ملاحظات ستُضاف: 1");
    await waitText(summary(page), "تكرار داخل النسخة: 1");
    await page.locator("#backupImportCancel").click();
    assert.equal(await cards(page).locator("li").filter({ hasText: fromBackup.question }).count(), 0);
    assert.equal(await notes(desktop).locator("li").filter({ hasText: note.note }).count(), 0);

    await Promise.all([importFile(page, archive), importFile(desktop, archive)]);
    await Promise.all([waitText(summary(page), "بطاقات ستُضاف: 1"), waitText(summary(desktop), "بطاقات ستُضاف: 1")]);
    await importButton(page).click();
    await waitText(importStatus(page), "تم استيراد 4 سجل");
    await waitText(cards(desktop), fromBackup.question);
    await waitText(notes(desktop), note.note);
    await importButton(desktop).click();
    await waitText(importStatus(desktop), "تم استيراد 0 سجل");
    assert.equal(await cards(desktop).locator("li").filter({ hasText: fromBackup.question }).count(), 1);

    const cardPanel = page.locator("#privateCardsPanel");
    await cards(page).locator("li").filter({ hasText: fromBackup.question }).getByRole("button", { name: "تعديل" }).click();
    await page.locator("#privateCardAnswer").fill("جواب أحدث داخل الحساب");
    await cardPanel.getByRole("button", { name: "حفظ التعديل" }).click();
    await waitText(cards(desktop), "جواب أحدث داخل الحساب");
    await importFile(desktop, archive);
    await waitText(summary(desktop), "سجلات موجودة مسبقًا: 4");
    assert.equal(await importButton(desktop).isVisible(), false);
    await waitText(cards(desktop), "جواب أحدث داخل الحساب");

    const damaged = Buffer.from(archive);
    damaged[44] ^= 1;
    await importFile(desktop, damaged);
    await waitText(importStatus(desktop), "تعذّر فحص النسخة");
    assert.equal(await importButton(desktop).isVisible(), false);

    const legacyCard = { id: "legacy-card", question: "بطاقة من النسخة القديمة", answer: "جواب قديم" };
    const legacy = Buffer.from(JSON.stringify({ app: "MedStep", backupVersion: 1, data: {
      medstep_cards: JSON.stringify([
        legacyCard,
        { id: "oversized", question: "بطاقة كبيرة", answer: "جواب", image: "a".repeat(923 * 1024) },
        { id: "blank", question: "", answer: "جواب" }
      ])
    } }));
    await importFile(desktop, legacy, "legacy-medstep.json");
    await waitText(summary(desktop), "بطاقات ستُضاف: 1");
    await waitText(summary(desktop), "سجلات أكبر من سعة الاستيراد: 1");
    await waitText(summary(desktop), "سجلات ناقصة: 1");
    await importButton(desktop).click();
    await waitText(importStatus(desktop), "تم استيراد 1 سجل");
    await waitText(cards(page), legacyCard.question);

    const inspection = initializeApp({ projectId: PROJECT_ID, apiKey: "demo-medstep-local-only" }, "archive-record-check");
    importTest.after(() => deleteApp(inspection));
    const inspectionAuth = initializeAuth(inspection, { persistence: inMemoryPersistence });
    connectAuthEmulator(inspectionAuth, EMULATOR_ORIGIN, { disableWarnings: true });
    const { user } = await signInWithEmailAndPassword(inspectionAuth, email, replacement);
    const db = getFirestore(inspection);
    connectFirestoreEmulator(db, FIRESTORE_HOST, FIRESTORE_PORT);
    const owned = dataset => getDocs(collection(db, "students", user.uid, dataset));
    const archivedCard = (await owned("cards")).docs.find(record => record.get("question") === fromBackup.question);
    const archivedNote = (await owned("notes")).docs.find(record => record.get("text") === note.note);
    assert.deepEqual(JSON.parse(archivedCard.get("sourceBackupRecord")), fromBackup);
    assert.deepEqual(JSON.parse(archivedNote.get("sourceBackupRecord")), note);
    assert.equal(archivedNote.get("sourceLectureId"), "source-lecture");
    assert.equal((await owned("quizzes")).size, 0);
    const lectureOnly = (await owned("lectures")).docs.find(record => record.id === "standalone-lecture");
    assert.equal(lectureOnly.get("name"), "محاضرة قديمة بلا ملاحظات");
    assert.equal(lectureOnly.get("subject"), "فحص الاستيراد");
    assert.deepEqual(Object.keys(lectureOnly.data()).sort(), ["createdAt", "name", "revision", "subject"]);

    const batchCards = Array.from({ length: 21 }, (_, index) => ({
      id: "resume-" + index, question: "دفعة استيراد " + index, answer: "جواب تجريبي"
    }));
    const batchFile = Buffer.from(JSON.stringify({ app: "MedStep", backupVersion: 1, data: {
      medstep_cards: JSON.stringify(batchCards)
    } }));
    const commits = url => url.origin === FIRESTORE_ORIGIN && url.pathname.endsWith("/documents:commit");
    let commitCount = 0;
    await desktop.route(commits, route => ++commitCount === 2
      ? route.fulfill({ status: 403, json: { error: { code: 403, status: "PERMISSION_DENIED", message: "Controlled second-batch failure" } } })
      : route.fallback());
    try {
      await importFile(desktop, batchFile, "multi-batch.json");
      await waitText(summary(desktop), "بطاقات ستُضاف: 21");
      await importButton(desktop).click();
      await waitText(importStatus(desktop), "توقّف الاستيراد بعد حفظ 20 سجل");
      assert.equal((await owned("cards")).docs.filter(record => record.get("question").startsWith("دفعة استيراد")).length, 20);
    } finally {
      await desktop.unroute(commits);
    }
    await importFile(desktop, batchFile, "multi-batch.json");
    await waitText(summary(desktop), "سجلات موجودة مسبقًا: 20");
    await importButton(desktop).click();
    await waitText(importStatus(desktop), "تم استيراد 1 سجل");
    assert.equal((await owned("cards")).docs.filter(record => record.get("question").startsWith("دفعة استيراد")).length, 21);

    await desktop.locator("#verifiedPanel [data-sign-out]").click();
    await fillCredentials(desktop, secondEmail, pass);
    await waitText(desktop.locator("#privateCardsStatus"), "لا توجد بطاقات محفوظة");
    await waitText(notes(desktop), "ملاحظة الطالب الثاني");
    assert.equal(await notes(desktop).locator("li").filter({ hasText: note.note }).count(), 0);
  });

  await t.test("the current card library and PDF reader show only the signed-in student's imported data", async studyTest => {
    const localPdfNotes = JSON.stringify({ "source-lecture": { notes: [{ page: 2, note: "ملاحظة من التخزين المحلي فقط" }] } });
    await page.evaluate(value => localStorage.setItem("medstep_pdf_reader_data", value), localPdfNotes);
    await page.getByRole("link", { name: "فتح مكتبة الدراسة" }).click();
    await waitText(page.locator("#cardsView"), "مكتبة البطاقات");
    await page.locator("#cardSearchInput").fill("سؤال من النسخة");
    const card = page.locator("#cards .flip-card").filter({ hasText: "سؤال من النسخة" });
    await card.locator(".card-question").click();
    assert.equal(await card.locator(".card-answer").textContent(), "جواب أحدث داخل الحساب");
    assert.match(await card.getAttribute("class"), /flipped/);
    assert.equal(await page.locator("#cards").getByText("بطاقة محلية تجريبية", { exact: true }).count(), 0);

    await page.getByRole("navigation", { name: "مكتبة الحساب" }).getByRole("button", { name: "المحاضرات" }).click();
    await page.getByRole("button", { name: "فتح محاضرة محاضرة الاستيراد" }).click();
    const picker = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "اختيار ملف PDF" }).click();
    await (await picker).setFiles({ name: "matching-lecture.pdf", mimeType: "application/pdf", buffer: twoPagePdf() });
    await page.locator("#pdfReaderCanvas").waitFor({ state: "visible" });
    const importedNote = page.locator("#pdfReaderSavedItems .pdf-reader-saved-jump").filter({ hasText: "ملاحظة من نسخة المحاضرة" });
    await importedNote.waitFor();
    assert.match(await importedNote.textContent(), /صفحة 2.*مقتطف تجريبي/);
    assert.equal(await page.locator("#pdfReaderSavedItems").getByText("ملاحظة من التخزين المحلي فقط").count(), 0);
    await importedNote.click();
    assert.equal(await page.locator("#pdfReaderPage").inputValue(), "2");

    const accountTab = await context.newPage();
    studyTest.after(() => accountTab.close());
    await accountTab.goto(origin + "/account/");
    await fillCredentials(accountTab, email, replacement);
    const notePanel = accountTab.locator("#privateNotesPanel");
    await notePanel.locator("li").filter({ hasText: "ملاحظة من نسخة المحاضرة" }).getByRole("button", { name: "تعديل" }).click();
    await accountTab.locator("#privateNote").fill("ملاحظة محدّثة من الحساب");
    await notePanel.getByRole("button", { name: "حفظ التعديل" }).click();
    await waitText(page.locator("#pdfReaderSavedItems"), "ملاحظة محدّثة من الحساب");

    await page.getByRole("button", { name: "إغلاق القارئ" }).click();
    assert.equal(await page.evaluate(() => localStorage.getItem("medstep_pdf_reader_data")), localPdfNotes);
    assert.equal(await page.evaluate(() => localStorage.getItem("medstep_cards")), localCards);

    await page.getByRole("link", { name: "العودة إلى الحساب" }).click();
    await waitText(heading(page), "ملفي الشخصي");
    await page.locator("#verifiedPanel [data-sign-out]").click();
    await waitText(heading(page), "تسجيل الدخول");
    await page.goto(origin + "/study/");
    await waitText(heading(page), "تسجيل الدخول");
    assert.equal(await page.locator("#cardsView").count(), 0);
    await fillCredentials(page, secondEmail, pass);
    await page.getByRole("link", { name: "فتح مكتبة الدراسة" }).click();
    await waitText(page.locator("#cardsView"), "لا توجد بطاقات بعد");
    assert.equal(await page.getByText("سؤال من النسخة", { exact: true }).count(), 0);
    await page.getByRole("navigation", { name: "مكتبة الحساب" }).getByRole("button", { name: "المحاضرات" }).click();
    await waitText(page.locator("#lecturesList"), "فارغة");
  });

  await t.test("account quizzes and attempts sync, import once, and stay private", async quizTest => {
    const nav = target => target.getByRole("navigation", { name: "مكتبة الحساب" });
    const mobile = page;
    const quizTitle = "اختبار محفوظ في الحساب";
    const importedTitle = "اختبار من النسخة القديمة";
    const quizEntry = (target, title) => target.locator("#quizLandingLibrary article").filter({ hasText: title });
    const resultRows = target => target.locator("#studentQuizResultRows");
    const localQuiz = JSON.stringify([{ id: "old-local", title: "اختبار هذا الجهاز فقط" }]);
    const localResult = JSON.stringify([{ id: "local-attempt", title: "نتيجة هذا الجهاز فقط" }]);
    await mobile.evaluate(({ localQuiz, localResult }) => {
      localStorage.setItem("medstep_manual_quizzes", localQuiz);
      localStorage.setItem("medstep_lecture_quiz_results", localResult);
    }, { localQuiz, localResult });
    await mobile.getByRole("link", { name: "العودة إلى الحساب" }).click();
    await waitText(heading(mobile), "ملفي الشخصي");
    await mobile.locator("#verifiedPanel [data-sign-out]").click();
    await waitText(heading(mobile), "تسجيل الدخول");
    await fillCredentials(mobile, email, replacement);
    await mobile.getByRole("link", { name: "فتح مكتبة الدراسة" }).click();

    const desktopContext = await browser.newContext({ viewport: { width: 1400, height: 860 }, serviceWorkers: "block" });
    quizTest.after(() => desktopContext.close());
    await desktopContext.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const desktop = await desktopContext.newPage();
    await desktop.goto(origin + "/account/");
    await fillCredentials(desktop, email, replacement);
    await desktop.getByRole("link", { name: "فتح مكتبة الدراسة" }).click();
    await nav(desktop).getByRole("button", { name: "الاختبارات" }).click();
    await waitText(desktop.locator("#quizLandingLibrary"), "لا توجد اختبارات محفوظة");

    await nav(mobile).getByRole("button", { name: "الاختبارات" }).click();
    await waitText(mobile.locator("#quizLandingLibrary"), "لا توجد اختبارات محفوظة");
    await mobile.getByRole("button", { name: /اختبار يدوي/ }).click();
    await mobile.locator("#manualQuizTitle").fill(quizTitle);
    await mobile.locator("#openManualQuestionModal").click();
    await mobile.locator("#manualQuestionText").fill("كم يساوي اثنان زائد ثلاثة؟");
    for (const [key, option] of Object.entries({ A: "خمسة", B: "أربعة", C: "ستة", D: "سبعة" })) {
      await mobile.locator("#manualOption" + key).fill(option);
    }
    await mobile.getByRole("button", { name: "إضافة السؤال للاختبار" }).click();
    await mobile.locator("#manualQuestionModal").getByRole("button", { name: "إغلاق" }).click();
    await mobile.getByRole("button", { name: "حفظ الاختبار", exact: true }).click();
    await waitText(mobile.locator("#manualQuizStatus"), "تم حفظ الاختبار");
    await quizEntry(desktop, quizTitle).waitFor();
    await desktop.locator("#studentQuizRunMode").selectOption("exam");
    await quizEntry(desktop, quizTitle).getByRole("button", { name: "ابدأ" }).click();
    const runner = desktop.locator("#quizFocusOverlay");
    await waitText(runner, "وضع امتحاني");
    await runner.getByRole("button", { name: /خمسة/ }).click();
    await runner.getByRole("button", { name: "تأكيد الإجابة" }).click();
    assert.equal(await runner.getByText("إجابة صحيحة ✓").count(), 0);
    const commit = url => url.origin === FIRESTORE_ORIGIN && url.pathname.endsWith("/documents:commit");
    const denyCommit = route => route.fulfill({ status: 403, json: { error: { code: 403, status: "PERMISSION_DENIED", message: "Test-only save failure" } } });
    await desktop.route(commit, denyCommit);
    await runner.getByRole("button", { name: "إنهاء وعرض النتيجة" }).click();
    await waitText(desktop.locator("#studentQuizCompletionStatus"), "تعذّر حفظ النتيجة");
    await nav(mobile).getByRole("button", { name: "النتائج" }).click();
    await waitText(resultRows(mobile), "لا توجد نتائج محفوظة");
    await desktop.unroute(commit, denyCommit);
    await runner.getByRole("button", { name: "إعادة حفظ النتيجة" }).click();
    await waitText(desktop.locator("#studentQuizCompletionStatus"), "تم حفظ النتيجة");
    await waitText(resultRows(mobile), quizTitle);
    assert.match(await resultRows(mobile).textContent(), /1 \/ 1 · 100%/);
    assert.equal(await resultRows(mobile).locator("article").count(), 1);
    await runner.getByRole("button", { name: "العودة إلى الاختبارات" }).click();

    const question = { prompt: "كم يساوي ثلاثة زائد ثلاثة؟", options: { a: "ستة", b: "أربعة", c: "خمسة", d: "سبعة" }, correctOption: "a" };
    const archive = Buffer.from(JSON.stringify({ app: "MedStep", backupVersion: 1, data: {
      medstep_manual_quizzes: JSON.stringify([{ id: "saved-quiz", title: importedTitle, questions: [question] }]),
      medstep_lecture_quiz_results: JSON.stringify([{ id: "saved-attempt", quizId: "saved-quiz", title: importedTitle, total: 2, score: 1 }])
    } }));
    await desktop.getByRole("link", { name: "العودة إلى الحساب" }).click();
    await waitText(heading(desktop), "ملفي الشخصي");
    await desktop.locator("#backupImportPanel").waitFor({ state: "visible" });
    const setBackup = () => desktop.locator("#backupImportFile").setInputFiles({ name: "older-medstep.json", mimeType: "application/json", buffer: archive });
    await setBackup();
    await waitText(desktop.locator("#backupImportSummary"), "اختبارات ستُضاف: 1");
    await waitText(desktop.locator("#backupImportSummary"), "نتائج ستُضاف: 1");
    await desktop.locator("#backupImportConfirm").click();
    await waitText(desktop.locator("#backupImportStatus"), "تم استيراد 2 سجل");
    await waitText(resultRows(mobile), importedTitle);
    await setBackup();
    await waitText(desktop.locator("#backupImportSummary"), "سجلات موجودة مسبقًا: 2");
    assert.equal(await desktop.locator("#backupImportConfirm").isVisible(), false);
    await nav(mobile).getByRole("button", { name: "الاختبارات" }).click();
    await quizEntry(mobile, importedTitle).waitFor();
    assert.deepEqual(await mobile.evaluate(() => [localStorage.getItem("medstep_manual_quizzes"), localStorage.getItem("medstep_lecture_quiz_results")]), [localQuiz, localResult]);

    await mobile.getByRole("link", { name: "العودة إلى الحساب" }).click();
    await mobile.locator("#verifiedPanel [data-sign-out]").click();
    await waitText(heading(mobile), "تسجيل الدخول");
    await fillCredentials(mobile, secondEmail, pass);
    await mobile.getByRole("link", { name: "فتح مكتبة الدراسة" }).click();
    await nav(mobile).getByRole("button", { name: "الاختبارات" }).click();
    await waitText(mobile.locator("#quizLandingLibrary"), "لا توجد اختبارات محفوظة");
    await nav(mobile).getByRole("button", { name: "النتائج" }).click();
    await waitText(resultRows(mobile), "لا توجد نتائج محفوظة");
  });

  await t.test("private plans, tasks, and lecture progress sync and migrate between accounts safely", async planTest => {
    const nav = (target, name) => target.getByRole("navigation", { name: "مكتبة الحساب" }).getByRole("button", { name, exact: true });
    const mobile = page;
    const localPlan = JSON.stringify([{ id: "device-plan", title: "خطة على هذا الجهاز فقط" }]);
    await mobile.evaluate(value => localStorage.setItem("medstep_smart_planner_v1", value), localPlan);
    await mobile.getByRole("link", { name: "العودة إلى الحساب" }).click();
    await mobile.locator("#verifiedPanel [data-sign-out]").click();
    await waitText(heading(mobile), "تسجيل الدخول");
    await fillCredentials(mobile, email, replacement);
    await mobile.getByRole("link", { name: "فتح مكتبة الدراسة" }).click();
    await nav(mobile, "الخطة الدراسية").click();
    await waitText(mobile.locator("#smartPlansList"), "لم تنشئ أي خطة بعد");

    const desktopContext = await browser.newContext({ viewport: { width: 1400, height: 860 }, serviceWorkers: "block" });
    planTest.after(() => desktopContext.close());
    await desktopContext.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const desktop = await desktopContext.newPage();
    await desktop.goto(origin + "/account/");
    await fillCredentials(desktop, email, replacement);
    await desktop.getByRole("link", { name: "فتح مكتبة الدراسة" }).click();
    await nav(desktop, "الخطة الدراسية").click();
    await waitText(desktop.locator("#smartPlansList"), "لم تنشئ أي خطة بعد");

    const planTitle = "خطة حساب الطالب";
    await mobile.getByRole("button", { name: /إنشاء خطة جديدة/ }).click();
    await mobile.locator("#smartPlanTitle").fill(planTitle);
    await mobile.locator("#smartPlanSubject").fill("علوم عامة");
    await mobile.locator('#smartPlanLectureChoices input[value="source-lecture"]').check();
    await mobile.locator("#smartPlanCreateForm").getByRole("button", { name: "إنشاء الخطة" }).click();
    await waitText(mobile.locator("#smartPlanDetails"), planTitle);
    await waitText(desktop.locator("#smartPlansList"), planTitle);
    await desktop.getByRole("button", { name: "متابعة الخطة" }).click();
    const taskTab = target => target.getByRole("tab", { name: "المهام والجلسات" });
    const taskRow = (target, title) => target.locator(".spw-task").filter({ hasText: title });
    await Promise.all([taskTab(mobile).click(), taskTab(desktop).click()]);
    const taskA = "مهمة الهاتف";
    const taskB = "مهمة الحاسوب";
    async function addTask(target, title) {
      await target.locator("#spwTitle").fill(title);
      await target.locator("#spwTaskForm").getByRole("button", { name: "إضافة مهمة" }).click();
    }
    await Promise.all([addTask(mobile, taskA), addTask(desktop, taskB)]);
    await Promise.all([taskRow(mobile, taskB).waitFor(), taskRow(desktop, taskA).waitFor()]);
    await Promise.all([
      taskRow(mobile, taskA).getByRole("button", { name: "تغيير حالة المهمة" }).click(),
      taskRow(desktop, taskB).getByRole("button", { name: "تغيير حالة المهمة" }).click()
    ]);
    await Promise.all([mobile, desktop].map(target => waitText(target.locator("#smartPlansList"), "2 من 2 مهام مكتملة")));

    await Promise.all([mobile, desktop].map(target => taskRow(target, taskA).getByTitle("تعديل", { exact: true }).click()));
    const updatedTask = "مهمة الهاتف بعد التعديل";
    await desktop.locator("#spwTitle").fill("مسودة أقدم من الحاسوب");
    await mobile.locator("#spwTitle").fill(updatedTask);
    await mobile.locator("#spwTaskForm").getByRole("button", { name: "حفظ التعديل" }).click();
    await taskRow(desktop, updatedTask).waitFor();
    assert.equal(await desktop.locator("#spwTitle").inputValue(), "مسودة أقدم من الحاسوب");
    await desktop.locator("#spwTaskForm").getByRole("button", { name: "حفظ التعديل" }).click();
    await waitText(desktop.locator("#spwTaskStatus"), "تغيّرت المهمة في جلسة أخرى");
    await desktop.locator("#spwCancelEdit").click();

    await desktop.getByRole("tab", { name: "الجدول", exact: true }).click();
    await desktop.getByRole("button", { name: "إنشاء جدول مقترح" }).click();
    await desktop.getByRole("button", { name: "اعتماد الجدول" }).waitFor();
    const pendingTask = taskRow(mobile, updatedTask).getByRole("button", { name: "تغيير حالة المهمة" });
    await pendingTask.click();
    await waitText(desktop.locator("#smartPlansList"), "1 من 2 مهام مكتملة");
    await desktop.getByRole("button", { name: "اعتماد الجدول" }).click();
    await waitText(desktop.locator("#studentPlanSyncStatus"), "تغيّرت مهام الخطة");
    await desktop.getByRole("button", { name: "إلغاء المعاينة" }).click();
    await desktop.getByRole("button", { name: "إنشاء جدول مقترح" }).click();
    await desktop.getByRole("button", { name: "اعتماد الجدول" }).click();
    await waitText(desktop.locator("#studentPlanSyncStatus"), "تم الحفظ");
    await waitText(mobile.locator("#smartPlanWorkflow"), "دراسة: محاضرة الاستيراد");
    assert.equal(await taskRow(mobile, taskB).getByRole("button", { name: "تغيير حالة المهمة" }).getAttribute("aria-pressed"), "true");

    const localSteps = JSON.stringify({ "source-lecture": { summary: true } });
    await mobile.evaluate(value => localStorage.setItem("medstep_lecture_steps", value), localSteps);
    const reading = target => target.getByRole("checkbox", { name: "قراءة المحاضرة" });
    for (const target of [mobile, desktop]) {
      await nav(target, "المحاضرات").click();
      await target.getByRole("button", { name: "فتح محاضرة محاضرة الاستيراد" }).click();
    }
    assert.equal(await mobile.getByRole("checkbox", { name: "مراجعة الملخص" }).isChecked(), false);
    await reading(mobile).check();
    await waitText(mobile.locator("#studentLectureProgressStatus"), "تم حفظ التقدّم");
    await desktop.locator('#studentLectureProgress input[value="read"]:checked').waitFor();
    assert.deepEqual(await mobile.evaluate(() => [localStorage.getItem("medstep_smart_planner_v1"), localStorage.getItem("medstep_lecture_steps")]), [localPlan, localSteps]);

    const importedTitle = "خطة قديمة مستوردة";
    const backup = Buffer.from(JSON.stringify({ app: "MedStep", backupVersion: 1, data: {
      medstep_smart_planner_v1: JSON.stringify([{ id: "older-plan", title: importedTitle, subject: "رياضيات", lectureIds: ["older-lecture"], tasks: [{ id: "old-task", title: "مهمة قديمة منجزة", duration: 30, date: "2026-12-10", completed: true }] }]),
      medstep_lectures: JSON.stringify([{ id: "older-lecture", name: "محاضرة قديمة", subject: "رياضيات" }]),
      medstep_lecture_steps: JSON.stringify({ "older-lecture": { cards: true } })
    } }));
    await desktop.getByRole("link", { name: "العودة إلى الحساب" }).click();
    await desktop.locator("#backupImportPanel").waitFor({ state: "visible" });
    const selectBackup = () => desktop.locator("#backupImportFile").setInputFiles({ name: "plans.json", mimeType: "application/json", buffer: backup });
    await selectBackup();
    await waitText(desktop.locator("#backupImportSummary"), "خطط ستُضاف: 1");
    await waitText(desktop.locator("#backupImportSummary"), "سجلات تقدّم المحاضرات ستُضاف: 1");
    await waitText(desktop.locator("#backupImportSummary"), "محاضرات ستُضاف إلى القائمة: 1");
    await desktop.locator("#backupImportConfirm").click();
    await waitText(desktop.locator("#backupImportStatus"), "تم استيراد 3 سجل");
    await selectBackup();
    await waitText(desktop.locator("#backupImportSummary"), "سجلات موجودة مسبقًا: 3");
    assert.equal(await desktop.locator("#backupImportConfirm").isVisible(), false);
    await mobile.getByRole("button", { name: /العودة إلى المحاضرات/ }).click();
    await mobile.getByRole("button", { name: "فتح محاضرة محاضرة قديمة بلا ملاحظات", exact: true }).waitFor();
    await mobile.getByRole("button", { name: "فتح محاضرة محاضرة قديمة", exact: true }).click();
    assert.equal(await mobile.getByRole("checkbox", { name: "مراجعة البطاقات" }).isChecked(), true);
    await nav(mobile, "الخطة الدراسية").click();
    await mobile.locator(".smart-other-plans summary").click();
    const importedPlan = mobile.locator(".smart-other-plan").filter({ hasText: importedTitle });
    await importedPlan.getByRole("button", { name: "فتح" }).click();
    await taskTab(mobile).click();
    const archivedTask = taskRow(mobile, "مهمة قديمة منجزة");
    assert.equal(await archivedTask.getByRole("button", { name: "تغيير حالة المهمة" }).getAttribute("aria-pressed"), "true");

    await mobile.getByRole("link", { name: "العودة إلى الحساب" }).click();
    await mobile.locator("#verifiedPanel [data-sign-out]").click();
    await waitText(heading(mobile), "تسجيل الدخول");
    await fillCredentials(mobile, secondEmail, pass);
    await mobile.getByRole("link", { name: "فتح مكتبة الدراسة" }).click();
    await nav(mobile, "الخطة الدراسية").click();
    await waitText(mobile.locator("#smartPlansList"), "لم تنشئ أي خطة بعد");
    await nav(mobile, "المحاضرات").click();
    await waitText(mobile.locator("#lecturesList"), "فارغة");
  });

  await t.test("subject choices start empty and rename and deletion preserve existing study material", async subjectTest => {
    const guestContext = await browser.newContext({ viewport: { width: 390, height: 840 }, serviceWorkers: "block" });
    subjectTest.after(() => guestContext.close());
    await guestContext.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const guest = await guestContext.newPage();
    await guest.addInitScript(() => {
      localStorage.setItem("medstep_subject_names", JSON.stringify(["تشريح 1", "فيزيولوجيا", "عام"]));
      Object.defineProperty(navigator.storage, "estimate", {
        value: async () => ({ usage: 1024 ** 3, quota: 4 * 1024 ** 3 })
      });
    });
    await guest.goto(origin);
    await guest.getByRole("region", { name: "أدوات الدراسة" }).getByRole("button", { name: "المحاضرات" }).click();
    assert.deepEqual(await guest.locator("#lectureSubjectInput option").allTextContents(), ["اختر المادة"]);
    assert.deepEqual(await guest.locator("#subject option").allTextContents(), ["اختر المادة"]);
    assert.deepEqual(await guest.locator("#manualQuizSubject option").allTextContents(), ["اختر المادة"]);
    await waitText(guest.locator("#lectureStorageInfo"), "المتاح تقريبًا 3.00 GB من 4.00 GB");

    const itemName = "علوم الحاسوب";
    const renamed = "برمجة الحاسوب";
    const makeSubject = async name => {
      await guest.locator("#medstepSubjectName").fill(name);
      await guest.getByRole("button", { name: "إضافة مادة", exact: true }).click();
      await waitText(guest.locator("#medstepSubjectStatus"), "تمت إضافة المادة");
    };
    const manager = guest.locator("#medstepSubjectDialog");
    await guest.locator("#lecturesView").getByRole("button", { name: "إدارة المواد" }).click();
    await makeSubject(itemName);
    assert.equal(await guest.locator("#subject").inputValue(), "");
    assert.equal(await guest.locator(`#smartPlanSubjects option[value="${itemName}"]`).count(), 1);
    await manager.getByRole("button", { name: "إغلاق إدارة المواد" }).click();
    await guest.evaluate(name => {
      const entries = JSON.parse(localStorage.getItem("medstep_subject_catalog"));
      const ref = entries.find(entry => entry[1] === name)[0];
      localStorage.setItem("medstep_lectures", JSON.stringify([{ id: "subject-fixture", name: "محاضرة البرمجة", subject: ref }]));
    }, itemName);
    await guest.reload();
    await guest.getByRole("region", { name: "أدوات الدراسة" }).getByRole("button", { name: "المحاضرات" }).click();
    await guest.locator("#lecturesView").getByRole("button", { name: "إدارة المواد" }).click();
    await manager.getByRole("button", { name: "تعديل " + itemName }).click();
    await guest.locator("#medstepSubjectName").fill(renamed);
    await manager.getByRole("button", { name: "حفظ الاسم" }).click();
    await waitText(guest.locator("#medstepSubjectStatus"), "تم تعديل اسم المادة");
    await waitText(guest.locator("#lecturesList"), renamed);
    await manager.getByRole("button", { name: "حذف " + renamed }).click();
    await manager.getByRole("button", { name: "حذف المادة", exact: true }).click();
    await waitText(guest.locator("#medstepSubjectStatus"), "تم حذف المادة");
    await waitText(guest.locator("#lecturesList"), "غير مصنف");
    await waitText(guest.locator("#lecturesList"), "محاضرة البرمجة");
    await makeSubject(renamed);
    assert.equal(await guest.locator(`#manualQuizSubject option[value="${renamed}"]`).count(), 1);
    await waitText(guest.locator("#lecturesList"), "غير مصنف");

    await manager.getByRole("button", { name: "إغلاق إدارة المواد" }).click();
    const portable = Buffer.from(JSON.stringify({ app: "MedStep", backupVersion: 1, data: {
      medstep_subject_catalog: JSON.stringify([["~subject:backup-fixture", "مادة من نسخة احتياطية"]]),
      medstep_lectures: JSON.stringify([{ id: "archive-subject-lecture", name: "محاضرة النسخة", subject: "~subject:backup-fixture" }])
    } }));
    await guest.locator("#medstepBackupImport").setInputFiles({
      name: "study-subjects.json", mimeType: "application/json", buffer: portable
    });
    await waitText(guest.locator("#medStepDialogTitle"), "معاينة استعادة نسخة MedStep");
    await guest.locator("#medStepDialogAccept").click();
    await waitText(guest.locator("#medStepDialogMessage"), "تمت الاستعادة");
    await Promise.all([guest.waitForNavigation(), guest.locator("#medStepDialogAccept").click()]);
    await guest.getByRole("region", { name: "أدوات الدراسة" }).getByRole("button", { name: "المحاضرات" }).click();
    await waitText(guest.locator("#lecturesList"), "مادة من نسخة احتياطية");
    await waitText(guest.locator("#lecturesList"), "محاضرة النسخة");
    assert.equal(await guest.locator(`#manualQuizSubject option[value="${renamed}"]`).count(), 1);
  });

  await t.test("subject changes sync with another session and stay private to one student", async subjectTest => {
    async function session(width, loginEmail, password) {
      const device = await browser.newContext({ viewport: { width, height: 840 }, serviceWorkers: "block" });
      subjectTest.after(() => device.close());
      await device.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
      const tab = await device.newPage();
      await tab.goto(origin + "/account/");
      await fillCredentials(tab, loginEmail, password);
      await tab.getByRole("link", { name: "فتح مكتبة الدراسة" }).waitFor();
      await tab.goto(origin + "/study/?view=lectures");
      await tab.locator("#lecturesView").getByRole("button", { name: "إدارة المواد" }).click();
      return tab;
    }

    const [phone, computer, other] = await Promise.all([
      session(390, email, replacement), session(1440, email, replacement), session(1440, secondEmail, pass)
    ]);
    const original = "مادة الحساب الخاصة";
    const renamed = "عنوان المادة المحدث";
    const manager = tab => tab.locator("#medstepSubjectDialog");
    await phone.locator("#medstepSubjectName").fill(original);
    await manager(phone).getByRole("button", { name: "إضافة مادة", exact: true }).click();
    await manager(computer).getByRole("button", { name: "تعديل " + original }).waitFor();
    assert.equal(await manager(other).getByText(original, { exact: true }).count(), 0);
    await manager(computer).getByRole("button", { name: "تعديل " + original }).click();
    await computer.locator("#medstepSubjectName").fill(renamed);
    await manager(computer).getByRole("button", { name: "حفظ الاسم" }).click();
    await manager(phone).getByRole("button", { name: "تعديل " + renamed }).waitFor();
    await manager(phone).getByRole("button", { name: "حذف " + renamed }).click();
    await manager(phone).getByRole("button", { name: "حذف المادة", exact: true }).click();
    await manager(computer).getByRole("button", { name: "تعديل " + renamed }).waitFor({ state: "detached" });
    assert.equal(await manager(other).getByText(renamed, { exact: true }).count(), 0);
  });

  await t.test("public lectures can be found, previewed and downloaded without exposing private records or drafts", async libraryTest => {
    const guestContext = await browser.newContext({ viewport: { width: 390, height: 840 }, serviceWorkers: "block" });
    libraryTest.after(() => guestContext.close());
    await guestContext.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const guest = await guestContext.newPage();
    const requests = [];
    guest.on("pageerror", error => errors.push(error.message));
    const entries = target => target.locator("#libraryEntries .library-entry");
    const chart = target => entries(target).filter({ hasText: "قراءة المخططات البيانية" });
    const review = target => entries(target).filter({ hasText: "تنظيم جلسة المراجعة" });
    const libraryUrl = origin + "/library/";
    const catalogUrl = libraryUrl + "catalog.json";
    await guest.route(catalogUrl, route => route.fulfill({ status: 503 }), { times: 1 });
    await guest.addInitScript(() => {
      localStorage.setItem("medstep_palette", "bold");
      localStorage.setItem("medstep_theme", "light");
    });
    await guest.goto(origin);
    guest.on("request", request => requests.push(new URL(request.url()).origin));
    await guest.getByRole("button", { name: "المزيد", exact: true }).click();
    await guest.getByRole("link", { name: "المكتبة العامة", exact: true }).click();
    const library = guest.getByRole("dialog", { name: "المكتبة العامة" });
    await library.waitFor();
    assert.equal(guest.url(), origin + "/");
    assert.ok(await library.evaluate(el => {
      const manual = getComputedStyle(document.querySelector(".manual-question-modal .manual-question-dialog"));
      const themed = getComputedStyle(el);
      return el.matches(":modal") && document.body.dataset.palette === "bold" &&
        document.body.classList.contains("light-mode") && themed.backgroundColor === manual.backgroundColor;
    }));
    await waitText(guest.locator("#libraryStatus"), "تعذّر تحميل المكتبة");
    await guest.getByRole("button", { name: "إعادة التحميل" }).click();
    await chart(guest).waitFor();
    await review(guest).waitFor();
    assert.equal(await entries(guest).count(), 2);
    assert.equal(await guest.getByText("مسودة محاضرة تجريبية").count(), 0);
    assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

    await library.getByLabel("المادة", { exact: true }).selectOption("مهارات الدراسة");
    await review(guest).waitFor();
    assert.equal(await chart(guest).count(), 0);
    await library.getByLabel("البحث في المحاضرات").fill("الاحصاء");
    await waitText(guest.locator("#libraryStatus"), "لا توجد محاضرات تطابق البحث");
    await library.getByLabel("المادة", { exact: true }).selectOption("");
    await chart(guest).waitFor();
    assert.equal(await review(guest).count(), 0);
    await chart(guest).getByRole("button", { name: "معاينة PDF" }).click();
    const reader = guest.getByRole("dialog", { name: "قراءة المخططات البيانية" });
    await waitText(reader.locator("#libraryPageNumber"), "صفحة 1 من 2");
    await reader.locator("canvas").waitFor({ state: "visible" });
    await reader.getByRole("button", { name: "الصفحة التالية" }).click();
    await waitText(reader.locator("#libraryPageNumber"), "صفحة 2 من 2");
    assert.equal(await reader.getByRole("button", { name: "الصفحة التالية" }).isDisabled(), true);
    await guest.keyboard.press("Escape");
    await reader.waitFor({ state: "hidden" });

    const download = guest.waitForEvent("download");
    await chart(guest).getByRole("link", { name: "تنزيل" }).click();
    const downloaded = await download;
    assert.equal(downloaded.suggestedFilename(), "reading-charts.pdf");
    const pdf = await readFile(await downloaded.path());
    assert.equal(pdf.subarray(0, 5).toString("ascii"), "%PDF-");
    assert.ok(requests.every(source => source === origin));
    await library.getByRole("button", { name: "إغلاق المكتبة العامة" }).click();
    await library.waitFor({ state: "hidden" });
    assert.ok(await guest.getByRole("button", { name: "ابدأ الدراسة" }).isVisible());

    // The shared catalog comes from the publication list, never from student collections.
    const catalog = await (await fetch(catalogUrl)).json();
    assert.deepEqual(catalog.map(entry => entry.id), ["reading-charts", "review-session"]);
    assert.deepEqual(Object.keys(catalog[0]).sort(), ["description", "id", "subject", "title"]);
    for (const path of ["files/draft-example.pdf", "files/charts-example.pdf", "public-library/catalog.json", "files/source-lecture.pdf"]) {
      assert.equal((await fetch(libraryUrl + path)).status, 404);
    }

    const readAsStudent = async (target, studentEmail, password) => {
      await target.goto(origin + "/account/");
      await waitText(heading(target), "تسجيل الدخول");
      await fillCredentials(target, studentEmail, password);
      await target.getByRole("link", { name: "فتح مكتبة الدراسة" }).click();
      await target.getByRole("navigation", { name: "مكتبة الحساب" }).getByRole("link", { name: "المكتبة العامة" }).click();
      await chart(target).waitFor();
      return entries(target).allTextContents();
    };
    const studentContext = await browser.newContext({ viewport: { width: 1400, height: 860 }, serviceWorkers: "block" });
    libraryTest.after(() => studentContext.close());
    await studentContext.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const firstTab = await studentContext.newPage();
    const firstCatalog = await readAsStudent(firstTab, email, replacement);
    await page.getByRole("navigation", { name: "مكتبة الحساب" }).getByRole("link", { name: "المكتبة العامة" }).click();
    await chart(page).waitFor();
    assert.deepEqual(await entries(page).allTextContents(), firstCatalog);
    assert.equal(await page.getByRole("dialog", { name: "المكتبة العامة" }).getByText("محاضرة الاستيراد", { exact: true }).count(), 0);
    assert.equal(await page.evaluate(async () => (await fetch("/library/catalog.json", { method: "PUT", body: "[]" })).status), 404);
    assert.deepEqual(await (await fetch(catalogUrl)).json(), catalog);
  });

  await t.test("the publisher can publish and withdraw a PDF while a student cannot change the library", async publicationTest => {
    const authApp = initializeApp({ projectId: PROJECT_ID, apiKey: "demo-medstep-local-only" }, "publication-accounts");
    publicationTest.after(() => deleteApp(authApp));
    const isolatedAuth = initializeAuth(authApp, { persistence: inMemoryPersistence });
    connectAuthEmulator(isolatedAuth, EMULATOR_ORIGIN, { disableWarnings: true });
    const publisherEmail = fixtureEmail("publisher");
    const { user: publisher } = await createUserWithEmailAndPassword(isolatedAuth, publisherEmail, pass);
    await assert.rejects(grantPreviewPublisher(publisherEmail), /Verify the preview email/);
    await sendEmailVerification(publisher);
    const link = new URL(await linkFor(origin, publisherEmail, "VERIFY_EMAIL"));
    await applyActionCode(isolatedAuth, link.searchParams.get("oobCode"));
    await reload(publisher);
    await grantPreviewPublisher(publisherEmail);
    const publisherHeaders = { Authorization: "Bearer " + await publisher.getIdToken(true) };
    const { user: ordinary } = await signInWithEmailAndPassword(isolatedAuth, secondEmail, pass);
    const studentHeaders = { Authorization: "Bearer " + await ordinary.getIdToken(true) };

    const api = origin + "/admin/api/lectures";
    const catalog = origin + "/library/catalog.json";
    assert.equal((await fetch(api)).status, 401);
    assert.equal((await fetch(api, { headers: studentHeaders })).status, 403);
    assert.equal((await fetch(api + "/draft-example/pdf", { headers: studentHeaders })).status, 403);
    assert.equal((await fetch(api + "/student-draft", {
      method: "PUT", headers: { ...studentHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ title: "محاضرة غير مصرح بها", subject: "الإحصاء", description: "اختبار" })
    })).status, 403);

    const adminContext = await browser.newContext({ viewport: { width: 1400, height: 900 }, serviceWorkers: "block" });
    publicationTest.after(() => adminContext.close());
    await adminContext.route("**/*", route => allowed.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    const admin = await adminContext.newPage();
    admin.on("pageerror", error => errors.push(error.message));
    await admin.goto(origin + "/account/");
    await fillCredentials(admin, publisherEmail, pass);
    await admin.getByRole("link", { name: "إدارة المحاضرات" }).click();
    await admin.locator("#publisherPanel").waitFor();
    await admin.getByLabel("عنوان المحاضرة").fill("محاضرة اعتماد النشر");
    await admin.getByLabel("المادة", { exact: true }).fill("الإحصاء");
    await admin.getByLabel("الوصف").fill("ملف تجريبي من لوحة الإدارة.");
    const creation = admin.waitForResponse(response => response.url().startsWith(api + "/") && response.status() === 201);
    await admin.getByRole("button", { name: "حفظ المسودّة" }).click();
    const created = await (await creation).json();
    const recordUrl = api + "/" + created.id;
    const publicFileUrl = origin + "/library/files/" + created.id + ".pdf";
    const libraryRows = async () => (await (await fetch(catalog)).json()).filter(row => row.id === created.id);
    await waitText(admin.locator("#publisherStatus"), "تم حفظ المسودّة");
    assert.ok(await admin.getByRole("button", { name: "نشر المحاضرة", exact: true }).isDisabled());
    assert.equal((await fetch(recordUrl + "/status", {
      method: "POST", headers: { ...publisherHeaders, "Content-Type": "application/json", "If-Match": `"${created.revision}"` },
      body: JSON.stringify({ status: "published" })
    })).status, 409);
    assert.deepEqual(await libraryRows(), []);
    assert.equal((await fetch(publicFileUrl)).status, 404);

    const sample = twoPagePdf();
    await admin.locator("#publisherPdf").setInputFiles({ name: "fixture.pdf", mimeType: "application/pdf", buffer: sample });
    await admin.getByRole("button", { name: "حفظ الملف" }).click();
    await waitText(admin.locator("#publisherStatus"), "تم حفظ ملف PDF");
    assert.equal((await fetch(publicFileUrl)).status, 404);
    assert.equal((await fetch(recordUrl + "/pdf", { headers: studentHeaders })).status, 403);
    const draft = await fetch(recordUrl + "/pdf", { headers: publisherHeaders });
    assert.equal(draft.status, 200);
    assert.deepEqual(Buffer.from(await draft.arrayBuffer()), sample);
    const reviewDownload = admin.waitForEvent("download");
    await admin.getByRole("button", { name: "تنزيل الملف للمراجعة" }).click();
    assert.deepEqual(await readFile(await (await reviewDownload).path()), sample);
    const stale = await fetch(recordUrl, {
      method: "PATCH", headers: { ...publisherHeaders, "Content-Type": "application/json", "If-Match": `"${created.revision}"` },
      body: JSON.stringify({ title: "تعديل قديم", subject: "الإحصاء", description: "اختبار" })
    });
    assert.equal(stale.status, 409);

    await admin.getByRole("button", { name: "نشر المحاضرة", exact: true }).click();
    await admin.getByRole("button", { name: "تأكيد النشر" }).click();
    await waitText(admin.locator("#publisherStatus"), "تم نشر المحاضرة");
    assert.deepEqual((await libraryRows()).map(row => row.title), ["محاضرة اعتماد النشر"]);
    const published = await fetch(publicFileUrl);
    assert.equal(published.status, 200);
    assert.deepEqual(Buffer.from(await published.arrayBuffer()), sample);
    const library = page.getByRole("dialog", { name: "المكتبة العامة" });
    const libraryLink = page.getByRole("navigation", { name: "مكتبة الحساب" }).getByRole("link", { name: "المكتبة العامة" });
    await library.getByRole("button", { name: "إغلاق المكتبة العامة" }).click();
    await libraryLink.click();
    await library.getByText("محاضرة اعتماد النشر", { exact: true }).waitFor();
    assert.equal((await fetch(recordUrl + "/status", {
      method: "POST", headers: { ...studentHeaders, "Content-Type": "application/json", "If-Match": '"3"' },
      body: JSON.stringify({ status: "draft" })
    })).status, 403);

    await admin.getByRole("button", { name: "إرجاع إلى المسودّات" }).click();
    await admin.getByRole("button", { name: "تأكيد إرجاع المحاضرة" }).click();
    await waitText(admin.locator("#publisherStatus"), "تم إرجاع المحاضرة إلى المسودّات");
    assert.deepEqual(await libraryRows(), []);
    assert.equal((await fetch(publicFileUrl)).status, 404);
    assert.equal((await fetch(recordUrl + "/pdf", { headers: publisherHeaders })).status, 200);

    await previewPublisherAuth().setCustomUserClaims(publisher.uid, {});
    assert.equal((await fetch(api, { headers: publisherHeaders })).status, 403);
    await admin.getByRole("button", { name: "تحديث القائمة" }).click();
    await waitText(admin.locator("#publisherStatus"), "صلاحية النشر غير متاحة");
    assert.equal(await admin.locator("#publisherPanel").isVisible(), false);
  });

  assert.deepEqual(errors, []);
});

test("publication changes survive reopening the local catalog, including withdrawn seed entries", async () => {
  const directory = await mkdtemp(join(tmpdir(), "medstep-catalog-test-"));
  const path = join(directory, "catalog.sqlite");
  let store;
  try {
    store = await openLibraryStore(path);
    assert.equal(store.setStatus("reading-charts", 1, "draft").status, "draft");
    store.close();
    store = undefined;
    store = await openLibraryStore(path);
    assert.equal(store.entry("reading-charts").status, "draft");
    assert.equal(store.publishedPdf("reading-charts"), undefined);
    assert.ok(store.pdf("reading-charts")?.byteLength > 0);
  } finally {
    store?.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("email delivery preview accepts only its configured inbox", { timeout: 30000 }, async t => {
  assert.throws(() => cloudTestSettings({ ...cloudFixture, inbox: "student@example.test" }));
  assert.throws(() => cloudTestSettings({ ...cloudFixture, firebase: { ...cloudFixture.firebase, authDomain: "example.com" } }));
  const { origin, server } = await startPreview(0, cloudFixture);
  t.after(() => new Promise(resolve => server.close(resolve)));
  for (const route of ["/admin/", "/study/", "/library/"]) {
    assert.equal((await fetch(origin + route)).status, 404, route);
  }
  const executablePath = process.env.MEDSTEP_AUTH_CHROMIUM || undefined;
  const browser = await chromium.launch({
    executablePath,
    args: executablePath ? ["--no-sandbox", "--disable-dev-shm-usage"] : []
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: "block" });
  const signupRequests = [];
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    if (url.origin === "https://identitytoolkit.googleapis.com" && url.pathname === "/v1/accounts:signUp") {
      signupRequests.push({ target: url.pathname, email: request.postDataJSON().email });
      return route.fulfill({ status: 400, json: { error: { message: "OPERATION_NOT_ALLOWED" } } });
    }
    return route.abort();
  });
  const response = await page.goto(origin + "/account/");
  const csp = (await response.allHeaders())["content-security-policy"];
  assert.ok(csp.includes("connect-src https://identitytoolkit.googleapis.com https://securetoken.googleapis.com"));
  assert.ok(!csp.includes(EMULATOR_ORIGIN));
  assert.ok(!csp.includes(FIRESTORE_ORIGIN));
  await waitText(heading(page), "تسجيل الدخول");
  await page.locator("#showSignup").click();
  await fillCredentials(page, "other@example.com", pass);
  await waitText(status(page), "استخدم صندوق البريد المحدد لهذه التجربة");
  assert.deepEqual(signupRequests, []);
  await fillCredentials(page, cloudFixture.inbox, pass);
  await waitText(status(page), "تعذّر إكمال العملية");
  assert.deepEqual(signupRequests, [{ target: "/v1/accounts:signUp", email: cloudFixture.inbox }]);
});
