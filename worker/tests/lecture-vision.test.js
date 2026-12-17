import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { runLectureVision, VISION_MODEL } from "../../auth-preview/lecture-vision.mjs";

const image = "data:image/jpeg;base64,/9j/AAAA";
const body = JSON.stringify({ page: 2, image });
const good = { page: 2, status: "complete", text: "أصبغة تشتق من الهيموغلوبين، وأخرى لا تشتق منه.", warnings: [] };
test("authenticated route's vision generator sends one image to the existing model only", async () => {
  let calls = 0;
  const response = await runLectureVision(body, { AI: { run: async (model, payload) => {
    calls++;
    assert.equal(model, VISION_MODEL);
    assert.equal(payload.messages[0].content[1].image_url.url, image);
    assert.equal(payload.chat_template_kwargs.enable_thinking, false);
    assert.equal(payload.response_format.type, "json_object");
    return { response: JSON.stringify(good) };
  } } });
  assert.equal(calls, 1);
  assert.deepEqual(await response.json(), { success: true, ...good });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});
test("invalid image never reaches the AI binding; absence does not use another provider", async () => {
  const env = { AI: { run: () => { throw Error("must not run"); } } };
  assert.equal((await runLectureVision(JSON.stringify({ page: 2, image: "https://remote/image" }), env)).status, 400);
  assert.equal((await runLectureVision(body, {})).status, 503);
  const quota = await runLectureVision(body, { AI: { run: () => { throw Error("4006 daily free allocation"); } } });
  assert.equal(quota.status, 429);
});
test("vision rejects mismatched or truncated page, downgrades warnings, and never invents image-only text", async () => {
  const read = data => runLectureVision(body, { AI: { run: async () => ({ response: JSON.stringify(data) }) } });
  assert.equal((await read({ ...good, page: 3 })).status, 502);
  assert.equal((await read({ ...good, text: "\u0000" })).status, 502);
  assert.equal((await read({ ...good, warnings: ["السطر الأخير غير واضح"] })).status, 200);
  assert.equal((await (await read({ ...good, warnings: ["السطر الأخير غير واضح"] })).json()).status, "partial");
  assert.equal((await (await read({ ...good, status: "image_only" })).json()).text, "");
  assert.equal((await runLectureVision(body, { AI: { run: async () => ({ choices: [{ finish_reason: "length", message: { content: JSON.stringify(good) } }] }) } })).status, 502);
});
const engineSource = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
function makeEngine(nativeTexts, ocrText) {
  const canvas = () => ({ getContext: () => ({}), toDataURL: () => image });
  const pdf = { numPages: nativeTexts.length, getPage: async n => ({
    getTextContent: async () => ({ items: [{ str: nativeTexts[n - 1] }] }),
    getViewport: () => ({ width: 600, height: 800 }),
    render: () => ({ promise: Promise.resolve() })
  }), destroy: async () => {} };
  let ocrCalls = 0;
  const window = { pdfjsLib: { getDocument: () => ({ promise: Promise.resolve(pdf) }) },
    Tesseract: { createWorker: async () => ({
      recognize: async () => { ocrCalls++; return { data: { text: ocrText, confidence: 85 } }; },
      terminate: async () => {}
    }) } };
  new Script(engineSource).runInNewContext({ window, Uint8Array, document: { createElement: canvas } });
  return { extract: options => window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]), options), ocrCalls: () => ocrCalls };
}
test("good digital text stays local; damaged page uses vision without doing OCR first", async () => {
  const native = "النص الرقمي الواضح يشرح الأصبغة بشكل منظم ويحافظ على كامل المعنى العلمي.";
  const engine = makeEngine([native, "\u0000".repeat(200)], "");
  const calls = [];
  const result = await engine.extract({ visionReader: async ({ page }) => { calls.push(page); return good; } });
  assert.deepEqual(calls, [2]);
  assert.equal(result.visionPages, 1);
  assert.equal(result.pages[0].extractionMethod, "text");
  assert.equal(result.pages[1].extractionMethod, "vision");
  assert.equal(result.pages[1].extractionUncertain, false);
  assert.equal(engine.ocrCalls(), 0);
});
test("partial image reading stays uncertain, and provider quota degrades to local OCR", async () => {
  let calls = 0;
  const engine = makeEngine(["\u0000".repeat(200), "\u0000".repeat(100)], "");
  const result = await engine.extract({ visionReader: async ({ page }) => {
    calls++;
    return { ...good, page, status: "partial", warnings: ["غير واضح"] };
  } });
  assert.equal(calls, 2);
  assert.ok(result.pages.every(page => page.extractionUncertain));
  const fallback = makeEngine(["\u0000".repeat(100), "\u0000".repeat(100)], good.text);
  let attempts = 0;
  const read = await fallback.extract({ visionReader: async () => {
    attempts++; throw Object.assign(new Error("quota"), { code: "daily_quota" });
  } });
  assert.equal(attempts, 1);
  assert.equal(read.ocrPages, 2);
  assert.equal(read.visionPages, 0);
});
test("vision may not silently change numbers in readable native text", async () => {
  const engine = makeEngine(["12.5%"], "");
  const result = await engine.extract({ visionReader: async ({ page }) => ({ ...good, page, text: good.text + " 15.2%" }) });
  assert.equal(result.visionPages, 0);
  assert.equal(result.pages[0].text, "12.5%");
  assert.equal(result.pages[0].extractionUncertain, true);
});
