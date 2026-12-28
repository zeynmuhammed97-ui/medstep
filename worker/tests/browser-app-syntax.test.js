import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const appSource = readFileSync(new URL("../../app.js", import.meta.url), "utf8");

test("browser application JavaScript parses without syntax errors", () => {
  assert.doesNotThrow(() => new Script(appSource, { filename: "app.js" }));
});

test("page-range retrieval path bypasses semantic top-k retrieval and uses chunked task processing", () => {
  assert.match(appSource, /parsePageRange\?\.\(value\)/);
  assert.match(appSource, /if \(request\.pageRange\)/);
  assert.match(appSource, /!request\.pageRange && !wantsFullLectureTasks && !context/);
  assert.match(appSource, /request\.tasks\.length > 1 \|\| Boolean\(pageRangeResult\)/);
  assert.match(appSource, /sourceNote: pageRangeResult/);
  assert.match(appSource, /wantsFullLectureTasks/);
  assert.match(appSource, /Boolean\(fullLectureTaskResult\)/);
  assert.match(appSource, /splitLectureContextByPages/);
  assert.match(appSource, /اربط كل معلومة برقم صفحتها/);
  assert.match(appSource, /let noteText = String\(message\.sourceNote/);
  assert.match(appSource, /pageCount: fullLectureTaskResult/);
});


test("plain multi-page lecture summary uses whole-lecture scope and one summary task", () => {
  const engineSource = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
  const declaration = appSource.slice(appSource.indexOf("function medStepAIClassifyRequest("),
    appSource.indexOf("async function medStepAIAddAssistantMessage("));
  const classify = new Script(engineSource + "\n" + declaration + "\nmedStepAIClassifyRequest").runInNewContext({ window: {} });
  const requested = classify("لخّص لي المحاضرة كاملة واذكر أهم الأفكار");
  assert.equal(classify("لخّص المحاضرة المحددة كلها").scope, "whole_lecture");
  assert.equal(classify("اعمل لي ملخص").scope, "whole_lecture");
  assert.equal(classify("لخص لي").scope, "whole_lecture");
  assert.notEqual(classify("لخص آلية التحلل السكري").scope,"whole_lecture");
  assert.equal(requested.tasks[0], "summarize");
  const first = classify("لخّص لي عشر صفحات من المحاضرة بالتفصيل");
  assert.equal(first.scope, "page_range");
  assert.deepEqual({ ...first.pageRange }, { from: 1, to: 10, count: 10 });
  assert.equal(first.outputPages, null);
  const length = classify("لخّص المحاضرة في عشر صفحات");
  assert.equal(length.scope, "whole_lecture");
  assert.equal(length.pageRange, null);
  assert.equal(length.outputPages, 10);
  assert.deepEqual({ ...classify("لخص الصفحات ٣ إلى ١٢").pageRange }, { from: 3, to: 12, count: 10 });
  const both = classify("لخّص أول عشر صفحات في صفحتين");
  assert.deepEqual({ ...both.pageRange }, { from: 1, to: 10, count: 10 });
  assert.equal(both.outputPages, 2);
  const exact = classify("استخرج النص حرفيًا من الصفحات ٢ إلى ٤ بدون تلخيص");
  assert.equal(exact.verbatim, true);
  assert.deepEqual([...exact.tasks], ["extract"]);
  assert.deepEqual({ ...exact.pageRange }, { from: 2, to: 4, count: 3 });
  assert.equal(classify("رتّب المحاضرة كاملة بدون تلخيص أو تغيير").verbatim, true);
  assert.equal(classify("أعد صياغة المحاضرة كاملة بدون تلخيص").verbatim, false);
});

test("damaged PDF text stays marked for review when OCR cannot reliably repair it", async () => {
  const engineSource = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
  const original = "نص دراسي يتضمن قياس 17 وحدة قبل التجربة وأحد الرموز لا يظهر بصورة صحيحة \uFFFD.";
  const page = {
    getTextContent: async () => ({ items: [{ str: original }] }),
    getViewport: () => ({ width: 100, height: 100 }),
    render: () => ({ promise: Promise.resolve() })
  };
  const pdf = { numPages: 1, getPage: async () => page, destroy: async () => {} };
  const window = {
    pdfjsLib: { getDocument: () => ({ promise: Promise.resolve(pdf) }) },
    Tesseract: { createWorker: async () => ({
      recognize: async () => ({ data: { text: original.replace("17", "71").replace("\uFFFD", "؟"), confidence: 42 } }),
      terminate: async () => {}
    }) }
  };
  new Script(engineSource).runInNewContext({
    window, Uint8Array, document: { createElement: () => ({ getContext: () => ({}) }) }
  });
  const result = await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]));
  assert.deepEqual([...result.failedOcrPages], [1]);
  assert.equal(result.pages[0].extractionMethod, "text");
  assert.match(result.pages[0].text, /17/);
  assert.doesNotMatch(result.pages[0].text, /71/);
});

const fullSummarySource = [
  appSource.slice(appSource.indexOf("function medStepAISplitLongText("), appSource.indexOf("const MEDSTEP_AI_QUOTA_COOLDOWN_KEY")),
  appSource.slice(appSource.indexOf("function medStepAIExtractSummaryPoints("), appSource.indexOf("async function medStepAISearchLecture("))
].join("\n");
const lecture = (count, emptyPages = []) => [{
  name: "محاضرة تجريبية",
  pageCount: count + emptyPages.length,
  pages: Array.from({ length: count }, (_, index) => ({
    pageNumber: index + 1,
    text: "## موضوع الصفحة " + (index + 1) + "\nمعلومة مرجعية خاصة بالصفحة " + (index + 1) +
      " تذكر العامل الأصلي وتفاصيله. " + "وصف مرجعي إضافي للموضوع وظروفه. ".repeat(85)
  })),
  emptyPages
}];

function summaryHarness(respond, { quotaUntil = 0, audit, prepared, requireEvidence = false, economy = false, cooldown } = {}) {
  const requests = [];
  const audits = [];
  const cache = new Map();
  const context = {
    DOMException,
    medStepAITruncateUtf8Bytes: text => text,
    medStepAINormalizeTaskText: text => text,
    medStepAISetThinkingState() {},
    medStepAIQuotaUntil: scope => typeof quotaUntil==="function"?quotaUntil(scope):quotaUntil,
    medStepAIIsQuotaError: error => error.message === "quota",
    setTimeout,clearTimeout,medStepAIStartQuotaCooldown:cooldown||(()=>{}),
    medStepAISummaryCacheHash: text => text,
    medStepAIGetCachedSummaryChunk: key => cache.get(key) || "",
    medStepAISaveSummaryChunk: (key, text) => cache.set(key, text),
    medStepAICallAssistant: async (prompt, text, subject, options) => {
      if (prompt.startsWith("مراجعة علمية مستقلة")) {
        const request = { prompt, text, subject, options };
        audits.push(request);
        if (audit) return audit(request);
        const draft = text.split("مسودة تعليمية غير موثوقة للتحقق والتصحيح:\n")[1] || "";
        const tags = [...draft.matchAll(/^\[\[page:(\d+)\]\]$/gm)];
        return tags.map((tag, index) => draft.slice(tag.index, tags[index + 1]?.index).trim() +
          "\n[[verified:" + tag[1] + "]]").join("\n") + "\n[[MEDSTEP_END]]";
      }
      requests.push({ prompt, text, subject, options });
      return respond(requests.at(-1));
    }
  };
  if (prepared) {
    context.medStepAIOrganizationSignature = (page, text) => page + ":" + text;
    context.medStepAIReadOrganization = prepared;
  }
  const generate = new Script(fullSummarySource + "\nmedStepAIGenerateFullLectureAnswer").runInNewContext(context);
  const summarize = (sources, signal) => generate("لخّص المحاضرة المحددة كاملة", sources, "", null, null, signal, { requireEvidence, economy });
  const explain = (question, sources, signal) => generate(question, sources, "", null, null, signal, { requireEvidence, explain: true });
  return { summarize, explain, requests, audits };
}

test("long summaries retain completed pages when another request times out and reuse the successful results", async () => {
  const harness = summaryHarness(({ text, options }) => {
    assert.equal(options.timeoutMs, 75000);
    assert.equal(options.maxAttempts, 1);
    const page = Number(text.match(/— الصفحة (\d+) —/u)[1]);
    if (page === 2) throw Error("timeout");
    return "[[page:" + page + "]]\n### عنوان المصدر\nنص موجز محكوم بالصفحة " + page + "\n[[MEDSTEP_END]]";
  });
  const sources = lecture(3, [4]);
  const result = await harness.summarize(sources);
  assert.deepEqual(Array.from(result.answer.matchAll(/^\[\[page:(\d+)\]\]$/gm), match => Number(match[1])), [1, 3]);
  assert.match(result.answer, /نص موجز محكوم بالصفحة 3/);
  assert.doesNotMatch(result.answer, /معلومة مرجعية خاصة بالصفحة 2/);
  assert.match(result.answer, /تعذّر تلخيص/);
  assert.match(result.answer, /خلاصة للمراجعة/);
  assert.equal(result.missingPages, 1);
  assert.equal(result.failedPages, 1);
  assert.equal(harness.requests.length, 4);
  await harness.summarize(sources);
  assert.equal(harness.requests.length, 6);
});

test("a partial model section cannot replace a different page and quota exhaustion never substitutes extracts", async () => {
  const sources = lecture(2);
  for (const page of sources[0].pages) page.text = page.text.slice(0, 250);
  const partial = summaryHarness(() =>
    "[[page:1]]\nهذه فقرة ملخصة من الصفحة الأولى بالتأكيد.\n[[page:99]]\nرقم صفحة مختلق.\n[[MEDSTEP_END]]");
  const result = await partial.summarize(sources);
  assert.match(result.answer, /هذه فقرة ملخصة/);
  assert.doesNotMatch(result.answer, /معلومة مرجعية خاصة بالصفحة 2/);
  assert.match(result.answer, /تعذّر تلخيص/);
  assert.doesNotMatch(result.answer, /رقم صفحة مختلق/);
  assert.equal(result.failedPages, 1);

  const offline = summaryHarness(() => assert.fail("inference during quota cooldown"), { quotaUntil: 1 });
  const local = await offline.summarize(sources);
  assert.equal(local.failedPages, 2);
  assert.equal(local.textPageCount, 2);
  assert.doesNotMatch(local.answer, /الفكرة العامة|معلومة مرجعية|مقتطفات/);
  assert.match(local.answer, /نفدت الحصة/);
  assert.equal(local.hasContent, false);
});

test("Nuwa assistant preserves LaTeX expressions for safe KaTeX rendering", () => {
  assert.match(appSource, /medstep-ai-math-source/);
  assert.match(appSource, /window\.renderMathInElement/);
  assert.match(appSource, /throwOnError: false/);
  assert.match(appSource, /mathParts = String/);
});


test("full lecture coverage treats absent page records as missing pages", () => {
  assert.match(appSource, /const recordedPageNumbers = new Set\(allPages/);
  assert.match(appSource, /const missingPageNumbers = Array\.from\(/);
  assert.match(appSource, /\[\.\.\.emptyPageNumbers, \.\.\.missingPageNumbers\]/);
});

test("Nuwa matches a PDF illustration by its caption and preserves quoted topic text", () => {
  const source = readFileSync(new URL("../../medstep-ai-lecture-view.js", import.meta.url), "utf8");
  const context = { window: {} };
  new Script(source).runInNewContext(context);
  const view = context.window.MedStepAILectureView;
  const html = view.render('[[page:1]]\n### Chemical synapse "review"\nText', {
    inline: String, escape: String, title: "", messageIndex: 0, sourcePages: [1], withFigures: true
  });
  const encodedTopics = html.match(/data-nuwa-topics="([^"]+)"/)[1];
  assert.deepEqual(JSON.parse(decodeURIComponent(encodedTopics)), ['Chemical synapse "review"']);
  assert.doesNotMatch(html, /<canvas|<img|data-inline-preview/);

  const coded = { convertToViewportPoint: (x, y) => [x, y] };
  const boxes = [{ left: 90, top: 100, width: 190, height: 130 }];
  const lines = [{ text: "Figure 1. University logo", left: 100, right: 220, y: 242, fontSize: 12 },
    { text: "Figure 2. Chemical synapse", left: 100, right: 220, y: 242, fontSize: 12 }];
  assert.equal(view.matchSourceFigure(boxes, lines, coded, ["Chemical synapse"]).caption, "Chemical synapse");
  assert.equal(view.matchSourceFigure(boxes, lines, coded, ["Action potential"]), null);
  assert.match(view.externalFigure(["Action potential"], String), /action-potential\.png.*Wikimedia|action-potential\.png.*commons\.wikimedia\.org/);
});

test("Nuwa groups summary topics, keeps page links and labels comparison values on mobile", () => {
  const context = { window: {} };
  new Script(readFileSync(new URL("../../medstep-ai-lecture-view.js", import.meta.url), "utf8")).runInNewContext(context);
  const html = context.window.MedStepAILectureView.render([
    "## الفكرة العامة", "فكرة", "## محاور مترابطة", "### الأول", "نص", "[[refs:2]]",
    "### الثاني", "نص آخر", "[[refs:3]]", "## أهم النقاط والتفاصيل", "[[page:2]]",
    "| الصفة | القيمة |", "| --- | --- |", "| A | 125 mg |", "[[page:3]]", "45%"
  ].join("\n"), { inline: String, escape: String, sourcePages: [2, 3], messageIndex: 1, withFigures: true });
  assert.equal(html.split('class="nuwa-topic-card"').length - 1, 2);
  assert.ok(html.includes('</section></div><h4'));
  for (const value of ["nuwa-overview-lead", "nuwa-topic-grid", "nuwa-responsive-table", "nuwa-mobile-cell-label", "125 mg", "45%", 'data-reading-target="nuwa-reading-1-page-', 'data-nuwa-pdf-page="2"']) assert.ok(html.includes(value), value);
});

test("copying, corrupt characters and changed measurements trigger targeted recovery", async () => {
  const sources = lecture(1);
  const original = "توضيح طويل يربط الملاحظة بالمثال ويحافظ على الترتيب وعلى الاستثناءات المهمة كما وردت في المثال الأصلي بنسبة ١٢٫٥٪.";
  sources[0].pages[0].text = original;
  for (const invalid of [original, "نص � 12.5%", "بيانات تجريبية 12.7%", "قيمة محذوفة"]) {
    let n = 0;
    const run = summaryHarness(() => "[[page:1]]\n### موضوع\n" + (++n === 1 ? invalid : "أساسي: تستثنى حالات تمثل 12.5% من المثال.") + "\n[[MEDSTEP_END]]");
    const result = await run.summarize(sources);
    assert.equal(n, 2);
    assert.equal(result.failedPages, 0);
    assert.ok(result.answer.includes("تستثنى"));
    assert.ok(!result.answer.includes(invalid));
  }
});

test("study categories preserve emphasis, neighboring lists and arrow order", () => {
  const ctx = { window: {} };
  new Script(readFileSync(new URL("../../medstep-ai-lecture-view.js", import.meta.url), "utf8")).runInNewContext(ctx);
  const html = ctx.window.MedStepAILectureView.render("- قائمة\n- **أساسي:** مثال\nتفصيل: نص\nللحفظ: **قيمة**\nاستثناء: شرط\nمخطط: بداية ← وسط ← نهاية", {inline:String,escape:String});
  for (const part of ["is-core", "is-detail", "is-review", "is-warning", "**قيمة**", "<li>بداية</li><li>وسط</li><li>نهاية</li>"]) assert.ok(html.includes(part),part);
});

test("34 pages with an unavailable page and a recovered page", async()=>{
  const sources=lecture(34);
  for(const page of sources[0].pages) page.text=page.text.slice(0,320);
  const run=summaryHarness(({text})=>{
    const ids=Array.from(text.matchAll(/— الصفحة (\d+) —/gu),m=>+m[1]);
    return ids.filter(n=>n!==26&&(n!==12||ids.length===1)).map(n=>"[[page:"+n+"]]\n### مفهوم "+n+"\nأساسي: أعاد النموذج صياغة موضوع الصفحة رقم "+n).join("\n")+"\n[[MEDSTEP_END]]";
  });
  const r=await run.summarize(sources);
  assert.equal(r.failedPages,1);
  assert.equal(r.answer.match(/^\[\[page:/gm).length,33);
  assert.ok(r.answer.includes("[[page:12]]"));
  assert.doesNotMatch(r.answer,/معلومة مرجعية|مقتطفات|\[\[page:26\]\]/);
  assert.match(r.status,/جزئية/);
});



test("PDF control characters from broken Arabic fonts activate OCR, even on long pages", async () => {
  const engineSource = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
  const broken = "\u0000".repeat(120) + " 1 2";
  const correct = "هذا مثال اختباري لنص عربي واضح يمكن قراءته من صورة الصفحة.";
  const page = {
    getTextContent: async () => ({ items: [{ str: broken }] }),
    getViewport: () => ({ width: 100, height: 100 }),
    render: () => ({ promise: Promise.resolve() })
  };
  const pdf = { numPages: 1, getPage: async () => page, destroy: async () => {} };
  let recognized = 0;
  const window = {
    pdfjsLib: { getDocument: () => ({ promise: Promise.resolve(pdf) }) },
    Tesseract: { createWorker: async () => ({
      recognize: async () => { recognized++; return { data: { text: correct, confidence: 85 } }; },
      terminate: async () => {}
    }) }
  };
  new Script(engineSource).runInNewContext({
    window, Uint8Array, document: { createElement: () => ({ getContext: () => ({}) }) }
  });
  const result = await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]));
  assert.equal(recognized, 1);
  assert.equal(result.pages[0].extractionMethod, "ocr");
  assert.equal(result.pages[0].text, correct);
  assert.equal(result.failedOcrPages.length, 0);
  assert.equal(window.MedStepAIEngine.countBrokenGlyphs("عربي\n\tEnglish\u200F"), 0);
});

test("summary skips broken control glyphs and reports affected pages", async () => {
  const sources = lecture(2);
  sources[0].pages[0].text = "\u0000".repeat(125);
  const harness = summaryHarness(({ text }) => {
    assert.doesNotMatch(text, /\u0000/u);
    return "[[page:2]]\n### موضوع واضح\nأساسي: توضيح المعنى العلمي للفقرة.\n[[MEDSTEP_END]]";
  });
  const result = await harness.summarize(sources);
  assert.equal(result.missingPages, 1);
  assert.equal(result.pageCount, 2);
  assert.equal(result.textPageCount, 1);
  assert.match(result.answer, /صفحات لم يتوفر لها نص صالح/);
  assert.doesNotMatch(result.answer, /\[\[page:1\]\]/);
});

test("independent audit corrects inverted classification and is required before caching", async () => {
  const sources = lecture(1);
  sources[0].pages[0].text = "[يمين] تشتق من الهيموغلوبين: الهيموزيدرين والهيماتين والبيليروبين | [يسار] لا تشتق: الليبوفوشين والميلانين.";
  const draft = "[[page:1]]\n### تصنيف الأصبغة\nأساسي: تشتق الأصبغة الخمسة جميعاً من الهيموغلوبين.\n[[MEDSTEP_END]]";
  const corrected = "[[page:1]]\n### تصنيف الأصبغة\nتعريف: ثلاث أصبغة مشتقة من الهيموغلوبين وهي الهيموزيدرين والهيماتين والبيليروبين؛ أما الليبوفوشين والميلانين فلا يشتقان منه.\n[[verified:1]]\n[[MEDSTEP_END]]";
  const harness = summaryHarness(() => draft, { audit: ({text}) => {
    assert.match(text, /لا تشتق: الليبوفوشين والميلانين/);
    assert.match(text, /تشتق الأصبغة الخمسة جميعاً/);
    return corrected;
  }});
  const result = await harness.summarize(sources);
  assert.equal(result.verifiedPageCount, 1);
  assert.doesNotMatch(result.answer, /الخمسة جميعاً|\[\[verified:/);
  assert.match(result.answer, /فلا يشتقان/);
  await harness.summarize(sources);
  assert.equal(harness.audits.length, 1);
  const bad = summaryHarness(() => draft, { audit: () => corrected.replace("[[verified:1]]", "") });
  const unverified = await bad.summarize(sources);
  assert.equal(unverified.verifiedPageCount, 0);
  assert.equal(unverified.hasContent, true);
  assert.match(unverified.answer, /مسودة أولية/);
  assert.match(unverified.answer, /فلا يشتقان/);
  assert.doesNotMatch(unverified.answer, /الخمسة جميعاً/);
  await bad.summarize(sources);
  assert.equal(bad.audits.length, 2);
});

test("failed full-page OCR retries separate regions and preserves both regions", async () => {
  const engineSource = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
  const resultTexts = ["", "النصف الأول يشرح الأصبغة الخارجية وتراكم غبار الفحم.", "النصف الثاني يصف الصورة المجهرية وتراكم الصبغة."];
  const calls = [];
  const page = {
    getTextContent: async () => ({ items: [{ str: "\u0000".repeat(200) }] }),
    getViewport: () => ({ width: 600, height: 800 }),
    render: () => ({ promise: Promise.resolve() })
  };
  const pdf = { numPages: 1, getPage: async () => page, destroy: async () => {} };
  const window = { pdfjsLib: { getDocument: () => ({ promise: Promise.resolve(pdf) }) },
    Tesseract: { createWorker: async () => ({
      recognize: async (_canvas, options) => {
        calls.push(options); return { data: { text: resultTexts[calls.length - 1], confidence: calls.length === 1 ? 12 : 85 } };
      }, terminate: async () => {}
    }) }
  };
  new Script(engineSource).runInNewContext({ window, Uint8Array,
    document: { createElement: () => ({ getContext: () => ({}) }) }
  });
  const result = await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]));
  assert.equal(calls.length, 3);
  assert.equal(result.failedOcrPages.length, 0);
  assert.match(result.pages[0].text, /النصف الأول/);
  assert.match(result.pages[0].text, /النصف الثاني/);
  assert.equal(result.pages[0].extractionUncertain, false);
});

test("summary coverage does not count an uncertain OCR page as verified", async () => {
  const sources = lecture(1);
  sources[0].pages[0].text = "شرح علمي واضح جزئياً من صفحة تعذرت قراءة بعض مناطقها.";
  sources[0].pages[0].extractionUncertain = true;
  const run = summaryHarness(() => "[[page:1]]\n### موضوع\nأساسي: فكرة مستخرجة من المحتوى المقروء.\n[[MEDSTEP_END]]");
  const result = await run.summarize(sources);
  assert.equal(result.verifiedPageCount, 0);
  assert.match(result.status, /جزئية/);
  assert.match(result.answer, /قراءة OCR غير مؤكدة/);
});


test("an audit timeout retains a labelled, locally admissible draft but never caches it", async () => {
  const sources = lecture(3);
  for (const page of sources[0].pages) page.text = page.text.slice(0, 220);
  const harness = summaryHarness(({text}) => Array.from(text.matchAll(/— الصفحة (\d+) —/gu), m =>
    "[[page:" + m[1] + "]]\n### فهم الموضوع\nأساسي: شرح موجز مستند إلى البيانات.").join("\n") + "\n[[MEDSTEP_END]]", {
    audit: () => { throw new DOMException("timeout", "TimeoutError"); }
  });
  const result = await harness.summarize(sources);
  assert.equal(result.verifiedPageCount, 0);
  assert.equal(result.hasContent, true);
  assert.equal(result.failedPages, 0);
  assert.match(result.answer, /مسودة أولية/);
  assert.doesNotMatch(result.answer, /خلاصة للمراجعة|محاور مترابطة/);
  const calls = harness.requests.length;
  await harness.summarize(sources);
  assert.equal(harness.requests.length, calls * 2);
});

test("a single-page generation timeout recovers; fenced marker output and Arabic page numbers parse", async () => {
  let calls = 0;
  const harness = summaryHarness(() => {
    if (++calls === 1) throw new DOMException("timeout", "TimeoutError");
    return "```markdown\n[[page:١]]\n### توضيح\nأساسي: صياغة علمية جديدة للمعلومة.\n[[MEDSTEP_END]]\n```";
  });
  const result = await harness.summarize(lecture(1));
  assert.equal(result.verifiedPageCount, 1);
  assert.equal(result.failedPages, 0);
  assert.equal(calls, 2);
  assert.doesNotMatch(result.answer, /مسودة أولية/);
});

test("clear current chat waits for prior persistence, cancels the active request, and preserves other conversations", async () => {
  const code = appSource.slice(appSource.indexOf("let medStepAIConversation ="), appSource.indexOf("function getMedStepAIPageContext("));
  const deleted = [], saved = [];
  const controls = {};
  const store = new Map([["student:one:other", [{text:"keep"}]]]);
  let release;
  const pending = new Promise(r => { release = r; });
  const context = {
    document: { getElementById: id => controls[id] ??= {value:"", classList:{toggle(){}}} },
    window: { MedStepAIEngine: {
      saveChatConversation: async (key, value) => { await pending; saved.push(key); store.set(key, value); },
      deleteChatConversation: async key => { deleted.push(key); store.delete(key); }
    }},
    medStepConfirm: async () => true,
    medStepAlert: async () => assert.fail("unexpected alert"),
    medStepAIRenderConversation(){}, medStepAISetThinkingState(){}, console, AbortController
  };
  const run = new Script(code + "\nmedStepAIStudentUid='one'; medStepAICurrentLectureId='current'; medStepAIConversation=[{text:'test'}]; medStepAIActiveAbortController=new AbortController(); medStepAIConversationsByLecture.other=[{text:'keep'}]; medStepAISaveConversation(); medStepAIClearConversation();").runInNewContext(context);
  await Promise.resolve();
  assert.deepEqual(deleted, []);
  release();
  await run;
  assert.deepEqual(saved, ["student:one:current"]);
  assert.deepEqual(deleted, ["student:one:current"]);
  assert.equal(store.has("student:one:current"), false);
  assert.equal(store.get("student:one:other")[0].text, "keep");
  assert.equal(new Script("medStepAIConversation.length").runInNewContext(context), 0);
  assert.equal(new Script("medStepAIActiveAbortController").runInNewContext(context), null);
});


test("Nuwa renders emphasized labels, list-only cards, and repeated flow arrows without stray formatting", () => {
  const ctx = { window: {} };
  new Script(readFileSync(new URL("../../medstep-ai-lecture-view.js", import.meta.url), "utf8")).runInNewContext(ctx);
  const html = ctx.window.MedStepAILectureView.render(
    "* **تعريف: نص علمي واضح**\n- **تفصيل:** بيان إضافي\n* للحفظ:\n\n- قيمة أ\n- قيمة ب\nمخطط: بداية ← ← وسط ← نهاية",
    {inline:String,escape:String});
  for (const bit of ["is-definition","<p>نص علمي واضح</p>","is-detail","is-review","<ul><li>قيمة أ</li><li>قيمة ب</li></ul>","<li>بداية</li><li>وسط</li><li>نهاية</li>"]) assert.ok(html.includes(bit), bit);
  assert.doesNotMatch(html, /\* تعريف|← ←/);
});

test("isolated broken glyphs preserve readable portions without falsely verifying the page", async () => {
  const sources = lecture(2);
  sources[0].pages[0].text = "عنوان غير واضح: د. أ\uFFFDن. شرح علمي طويل ومقروء عن وظائف الخلايا وخصائصها المميزة وطرق التمييز بينها وتطبيقاتها.";
  sources[0].pages[1].text = "\u0000".repeat(130);
  const harness = summaryHarness(({text}) => {
    assert.doesNotMatch(text, /\uFFFD|\u0000/);
    assert.match(text, /موضع غير مقروء/);
    assert.match(text, /وظائف الخلايا/);
    return "[[page:1]]\n### خصائص الخلايا\nأساسي: يوضح المصدر وظائف الخلايا والصفات المستخدمة في تمييزها.\n[[MEDSTEP_END]]";
  });
  const result = await harness.summarize(sources);
  assert.equal(result.verifiedPageCount, 0);
  assert.equal(result.summarizedPageCount, 1);
  assert.equal(result.textPageCount, 1);
  assert.equal(result.missingPages, 1);
  assert.equal(result.hasContent, true);
  assert.match(result.answer, /ملخص للجزء المقروء من الصفحة فقط/);
  assert.doesNotMatch(result.answer, /\[\[page:2\]\]|خلاصة للمراجعة|محاور مترابطة/);
});

test("manual review preserves uncertainty and avoids automatic overwriting during summary", () => {
  const engine = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
  assert.match(appSource,/extractionUncertain: Boolean\(originalPages\[index\]\?\.extractionUncertain\)/);
  assert.match(appSource,/indexReviewedPages\(id, reviewedPages,/);
  assert.match(appSource,/!\(record\?\.manuallyReviewed \|\| \(record\?\.sourceSize === 0 && record\?\.manuallyReviewed !== false\)\) &&\s*\(stale \|\| needsVision \|\| \(incomplete && !record\?\.visionAttempted && !medStepAICloudOcrEnabled\(\)\) \|\| upgradedRecovery\)/);
  assert.match(engine,/manuallyReviewed: Boolean\(metadata\?\.manuallyReviewed\)/);
  assert.match(engine,/indexExtractedPages\(lectureId, pages, \{ \.\.\.metadata, manuallyReviewed: true \}, 0\)/);
});

test("summary preflight does not restart OCR merely because a reviewed or partially readable PDF has a damaged glyph", () => {
  assert.match(appSource,/const reviewedIndex = currentIndex.manuallyReviewed \|\| \(currentIndex.sourceSize === 0 && currentIndex.manuallyReviewed !== false\)/);
  assert.match(appSource,/needsIndex = !hasAnyText \|\| \(!compactSummary && !reviewedIndex && \(pageCountMismatch \|\|/);
  assert.match(appSource,/!fullSummaryIntent && storedPages.some/);
});

test("verified neighbour is checkpointed even when another page in the same batch fails", async () => {
  const sources = lecture(2);
  for (const page of sources[0].pages) page.text = page.text.slice(0, 220);
  let recover = false;
  const run = summaryHarness(({text}) => [...text.matchAll(/— الصفحة (\d+) —/g)]
    .filter(m => m[1] === "1" || recover).map(m => "[[page:" + m[1] + "]]\n### وظيفة\nأساسي: يشرح المصدر آلية الوظيفة.").join("\n") + "\n[[MEDSTEP_END]]");
  const first = await run.summarize(sources);
  assert.equal(first.verifiedPageCount, 1);
  const before = run.requests.length;
  recover = true;
  const second = await run.summarize(sources);
  assert.equal(second.verifiedPageCount, 2);
  assert.ok(run.requests.slice(before).length > 0);
  assert.ok(run.requests.slice(before).every(r => !r.text.includes("— الصفحة 1 —")));
});

test("dense unresolved page is split into smaller parts only after its isolated retry fails", async () => {
  const sources = lecture(1);
  sources[0].pages[0].text = "شرح سريري في ظروف مدروسة. ".repeat(89) + "بلغ الضغط -12.5% والقياس 40 mmHg.";
  const sizes = [];
  const run = summaryHarness(({ text }) => {
    sizes.push(text.length);
    if (text.length > 1800) return "[[page:1]]\n### ضغط\nأساسي: انخفضت القيمة إلى 13%.\n[[MEDSTEP_END]]";
    const numbers = text.includes("-12.5%") ? "القيمة -12.5% والضغط 40 mmHg." : "يوضح المصدر الظروف السريرية والتفاصيل.";
    return "[[page:1]]\n### ضغط\nأساسي: " + numbers + "\n[[MEDSTEP_END]]";
  });
  const result = await run.summarize(sources);
  assert.equal(result.verifiedPageCount, 1);
  assert.match(result.answer, /-12\.5%/);
  assert.ok(sizes.filter(n => n > 1800).length === 2);
  assert.ok(sizes.filter(n => n < 1500).length >= 2);
});

test("measurement guard rejects changed signed values and integer measurements", async () => {
  const sources = lecture(1);
  sources[0].pages[0].text = "تحت ظروف معينة تغيرت القيمة إلى −12.5% وبلغ الضغط 40 mmHg.";
  let calls = 0;
  const run = summaryHarness(() => "[[page:1]]\n### القياس\nأساسي: " +
    (++calls === 1 ? "ارتفعت القيمة إلى 12.5% والضغط 41 mmHg." : "كانت القيمة −12.5% وقياس الضغط 40 mmHg.") + "\n[[MEDSTEP_END]]");
  const result = await run.summarize(sources);
  assert.equal(calls, 2);
  assert.equal(result.verifiedPageCount, 1);
  assert.doesNotMatch(result.answer, /41 mmHg/);
});

test("OCR must preserve a decimal value as a whole even in forced mode", async () => {
  const engine = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
  const native = "تذكر المحاضرة أن القيمة الطبيعية 12.5% ويتم قياسها خلال فترة زمنية محددة.";
  const page = {getTextContent: async () => ({items:[{str:native}]}),
    getViewport: () => ({width:100,height:100}), render: () => ({promise:Promise.resolve()})};
  const pdf = {numPages:1,getPage:async()=>page,destroy:async()=>{}};
  const window = {pdfjsLib:{getDocument:()=>({promise:Promise.resolve(pdf)})},
    Tesseract:{createWorker:async()=>({recognize:async()=>({data:{text:native.replace("12.5%","5.12%"),confidence:95}}),terminate:async()=>{}})}};
  new Script(engine).runInNewContext({window,Uint8Array,document:{createElement:()=>({getContext:()=>({})})}});
  const res=await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]), {forceOcr:true});
  assert.equal(res.pages[0].text,native);
  assert.equal(res.pages[0].extractionUncertain,true);
});

test("recovery skips confirmed pages only with the same PDF fingerprint", async () => {
  const engine = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
  const reads = [];
  const pdf = {numPages:3,fingerprints:["same-pdf"],getPage:async n=>{
    reads.push(n);
    return {getTextContent: async()=>({items:[{str:"المصدر الدراسي يحتوي شرحًا لموضوع الصفحة "+n}]}),getViewport:()=>({width:100,height:100})};
  },destroy:async()=>{}};
  const window={pdfjsLib:{getDocument:()=>({promise:Promise.resolve(pdf)})}};
  new Script(engine).runInNewContext({window,Uint8Array});
  const verifiedPriorPages = new Map([[1,{pageNumber:1,text:"شرح أصلي مؤكد محفوظ من الصفحة الأولى",extractionMethod:"text",extractionVersion:46,needsImageReading:false}],[3,{pageNumber:3,text:"شرح أصلي مؤكد محفوظ من الصفحة الثالثة",extractionMethod:"text",extractionVersion:46,needsImageReading:false}]]);
  const res=await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{priorFingerprint:"same-pdf",verifiedPriorPages});
  assert.deepEqual(reads,[2]);
  assert.equal(res.pages[0].text,verifiedPriorPages.get(1).text);
  reads.length=0;
  await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{priorFingerprint:"different-pdf",verifiedPriorPages});
  assert.deepEqual(reads,[1,2,3]);
});

test("glued Arabic medical units do not falsely reject the correct page summary", async()=>{
  const sources=lecture(1);
  sources[0].pages[0].text="يتصلبالمستنبتعندمايبردإلىالدرجة 40 درجةمئوية.";
  const run=summaryHarness(()=> "[[page:1]]\n### التصلب\nأساسي: يتصلب الوسط الزرعي عند تبريده إلى 40 درجة مئوية.\n[[MEDSTEP_END]]");
  const result=await run.summarize(sources);
  assert.equal(result.failedPages,0);
  assert.equal(result.verifiedPageCount,1);
  assert.equal(run.requests.length,1);
});
test("PDF with joined Arabic and reversed labels requires image reading even without corrupt glyphs", async()=>{
  const engine=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  const native="ةمولعم يتمالحفاظعلىبيئةعقيمةفيأنابيبالزرع من خلال السدادات القطنية.";
  const corrected="معلومة يتم الحفاظ على بيئة عقيمة في أنابيب الزرع من خلال السدادات القطنية.";
  const page={getTextContent:async()=>({items:[{str:native}]}),getViewport:()=>({width:100,height:100}),render:()=>({promise:Promise.resolve()})};
  const pdf={numPages:1,getPage:async()=>page,destroy:async()=>{}};
  const window={pdfjsLib:{getDocument:()=>({promise:Promise.resolve(pdf)})},Tesseract:{createWorker:async()=>({recognize:async()=>({data:{text:corrected,confidence:95}}),terminate:async()=>{}})}};
  new Script(engine).runInNewContext({window,Uint8Array,document:{createElement:()=>({getContext:()=>({})})}});
  assert.equal(window.MedStepAIEngine.hasSuspiciousArabicLayout(native),true);
  const result=await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]));
  assert.equal(result.pages[0].extractionMethod,"ocr");
  assert.equal(result.pages[0].text,corrected);
  assert.equal(result.pages[0].extractionUncertain,false);
});

test("hybrid Arabic spacing retains native English terms and does not introduce OCR numbers or fabricated letters",()=>{
  const engine=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  const window={};
  new Script(engine).runInNewContext({window});
  const native="ةمولعم الآغار العميق (Deep Agar) يتمالحفاظعلىبيئةعقيمة في الأنابيب. يتصلبالمستنبتعندمايبرد إلى 40 درجةمئوية. المصعنطريقالفم غير مسموح.";
  const candidate="معلومة الآغار العميق Agar م066 يتم الحفاظ على بيئة عقيمة في الأنابيب. يتصلب المستنبت عندما يبرد إلى 40 درجة مئوية. المص عن طريق الفم غير مسموح.";
  const repaired=window.MedStepAIEngine.reconcileArabicSpacing(native,candidate);
  assert.match(repaired.text,/Deep Agar/);
  assert.match(repaired.text,/يتم الحفاظ على بيئة عقيمة/);
  assert.match(repaired.text,/يتصلب المستنبت عندما يبرد/);
  assert.match(repaired.text,/40 درجة مئوية/);
  assert.match(repaired.text,/المص عن طريق الفم/);
  assert.doesNotMatch(repaired.text,/066|ةمولعم/);
  assert.equal(repaired.complete,true);
});

test("reading checkpoint resumes forced OCR after interruption, including uncertainty and failure state", async () => {
  let engine = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
  // Isolate the persistence boundary: the fake cache survives replacing the engine,
  // exactly like IndexedDB survives a page reload.
  const cache = new Map(), reads = [];
  engine = engine.replace("const database = await openDatabase();\n    return new Promise((resolve, reject) => {\n      const request = database.transaction(PREPARATION_STORE)", "return checkpointLoad(id, fingerprint, checkpointAll);\n    const database = await openDatabase();\n    return new Promise((resolve, reject) => {\n      const request = database.transaction(PREPARATION_STORE)")
    .replace("async function rememberPreparationPage(id, fingerprint, page) {", "async function rememberPreparationPage(id, fingerprint, page) {\n    return checkpointSave(id, fingerprint, page);");
  const native = "شرح مفصل ومقروء للمصدر الدراسي ويتضمن القيمة الطبيعية 12.5% خلال فترة زمنية محددة.";
  function freshEngine(fingerprint) {
    const pdf = {numPages:3, fingerprints:[fingerprint],getPage:async n=>{
      reads.push(n);
      return {getTextContent:async()=>({items:[{str:native}]}),getViewport:()=>({width:100,height:100}),render:()=>({promise:Promise.resolve()})};
    },destroy:async()=>{}};
    const window={pdfjsLib:{getDocument:()=>({promise:Promise.resolve(pdf)})},Tesseract:{createWorker:async()=>({recognize:async()=>({data:{text:native.replace("12.5%","5.12%"),confidence:95}}),terminate:async()=>{}})}};
    new Script(engine).runInNewContext({window, Uint8Array, document:{createElement:()=>({getContext:()=>({})})},
      checkpointLoad:(id,fp)=>cache.get(id+":"+fp)||new Map(),
      checkpointSave:(id,fp,page)=>{const key=id+":"+fp; if(!cache.has(key))cache.set(key,new Map());cache.get(key).set(page.pageNumber,page);}});
    return window.MedStepAIEngine;
  }
  const controller=new AbortController();
  await assert.rejects(freshEngine("same").extractPdfPages(new Uint8Array([1]),{
    forceOcr:true,checkpointAll:true,preparationId:"reading:account:review:id:token",signal:controller.signal,
    onProgress:p=>{if(p.stage==="extract"&&p.page===1)controller.abort();}
  }));
  assert.deepEqual(reads,[1]);
  const progress=[];
  const result=await freshEngine("same").extractPdfPages(new Uint8Array([1]),{
    forceOcr:true,checkpointAll:true,preparationId:"reading:account:review:id:token",onProgress:p=>progress.push(p)
  });
  assert.deepEqual(reads,[1,2,3]);
  assert.equal(result.pages[0].extractionUncertain,true);
  assert.ok(result.failedOcrPages.includes(1));
  assert.ok(progress.some(p=>p.page===1&&p.resumed&&p.message.includes("المحفوظة")));
  reads.length=0;
  await freshEngine("different").extractPdfPages(new Uint8Array([1]),{forceOcr:true,checkpointAll:true,preparationId:"reading:account:review:id:token"});
  assert.deepEqual(reads,[1,2,3]);
});

test("background reading jobs persist by account and ignore closing the conversation", () => {
  const code=appSource.slice(appSource.indexOf("const medStepAIReviewJobs ="),appSource.indexOf("function isLecturePdf"));
  const storage=new Map();
  let uid="studentA", token=0;
  const ctx={Map,window:{MedStepStudentAccess:{userId:()=>uid}},medStepStudyPreview:{active:true},
    localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
    crypto:{randomUUID:()=>"token"+(++token)}};
  new Script(code).runInNewContext(ctx);
  const record=ctx.medStepAINewReading("studentA","same-pdf","review",{forceOcr:true});
  assert.equal(ctx.medStepAISavedReading("studentA","same-pdf","review").token,record.token);
  uid="studentB";
  assert.equal(ctx.medStepAIReadingCurrent(record),false);
  assert.equal(ctx.medStepAISavedReading("studentB","same-pdf","review"),null);
  uid="studentA";
  const restored=new Script(code+"\nmedStepAISavedReading(medStepAIReadingScope(),'same-pdf','review')").runInNewContext({...ctx});
  assert.equal(restored.forceOcr,true);
  assert.equal(restored.token,record.token);
  const close=appSource.slice(appSource.indexOf("function closeMedStepAI()"),appSource.indexOf("async function toggleMedStepAIFullscreen"));
  assert.doesNotMatch(close,/medStepAICancelReview|abort\(/);
  assert.match(close,/medStepAISaveReviewDraft/);
  const index=appSource.slice(appSource.indexOf("function medStepAIAutoIndexLecture"),appSource.indexOf("function retryLecturePreparation"));
  assert.doesNotMatch(index,/requestSignal\.addEventListener/);
  assert.match(appSource,/void restoreLecturePreparation\(\);\n    } else \{/);
});

test("prepared drafts skip generation but always send the original to an independent audit", async () => {
  const source = lecture(1);
  source[0].lectureId = "test-lecture";
  source[0].indexedAt = "revision-1";
  const original = "يشرح المصدر مفهومًا سريريًا ويمثل النطاق المعتاد 12.5% من الحالات ضمن شروط محددة.";
  source[0].pages[0].text = original;
  const draft = "أساسي: يشمل المفهوم السريري نسبة 12.5% ضمن الشروط المذكورة.";
  const run = summaryHarness(() => assert.fail("prepared source must not regenerate its draft"), {
    prepared: async (id, revision) => {
      assert.equal(id, "test-lecture"); assert.equal(revision, "revision-1");
      return [{ signature: "1:" + original, draft }];
    },
    audit: ({text}) => {
      assert.ok(text.includes(original));
      assert.ok(text.includes(draft));
      return "[[page:1]]\n### المفهوم\n" + draft + "\n[[verified:1]]\n[[MEDSTEP_END]]";
    }
  });
  const result = await run.summarize(source);
  assert.equal(result.verifiedPageCount, 1);
  assert.equal(run.requests.length, 0);
  assert.equal(run.audits.length, 1);
});

test("a prepared draft with changed numeric values is not reused", async () => {
  const source = lecture(1);
  source[0].pages[0].text = "المجال التعليمي يتضمن قيمة 12.5% ضمن ظروف محددة.";
  const run = summaryHarness(() => "[[page:1]]\n### القيمة\nأساسي: القيمة المقررة 12.5% ضمن ظروفها.\n[[MEDSTEP_END]]", {
    prepared: async () => [{ signature: "1:" + source[0].pages[0].text, draft: "للحفظ: القيمة 15%." }]
  });
  assert.equal((await run.summarize(source)).verifiedPageCount, 1);
  assert.equal(run.requests.length, 1);
});

test("organization cache binds to the original lecture revision and student scope", () => {
  const engine=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  assert.match(engine,/record\.kind === "organized-study-v1" && record\.revision === revision/);
  assert.match(engine,/lectureId: namespace,\s*pageNumber: item\.id, revision/);
  assert.match(appSource,/encodeURIComponent\(scope\) \+ ":" \+ encodeURIComponent\(id\)/);
  assert.match(appSource,/await window\.MedStepAIEngine\.saveOrganizedStudyUnits/);
  assert.match(appSource,/String\(actual\?\.indexedAt \|\| ""\) !== revision/);
});

test("organization accepts legible legacy OCR as uncertain without processing unreadable pages", () => {
  const source=appSource.slice(appSource.indexOf("function medStepAIOrganizationSignature"),appSource.indexOf("async function medStepAIReadOrganization"));
  const context={medStepAISummaryCacheHash:s=>s, medStepAIBuildLectureSummaryChunks:(lecture,pages)=>pages.map(page=>({units:[{pageNumber:page.pageNumber,sourceText:page.text}]}))};
  new Script(source).runInNewContext(context);
  const units=context.medStepAIOrganizationUnits({pages:[
    {pageNumber:1,text:"النص الدراسي المقروء يحتوي الشروط والأرقام المهمة.",extractionUncertain:true},
    {pageNumber:2,text:"\uFFFD".repeat(200),extractionUncertain:true},
    {pageNumber:3,text:"يشرح النص العلمي المفاهيم الأساسية بوضوح.",extractionUncertain:false}
  ]});
  assert.equal(units.length,2);
  assert.equal(units[0].uncertain,true);
  assert.equal(units[1].uncertain,false);
  assert.equal(units[1].originalPage,3);
});

test("review extraction uses authenticated hybrid vision and offers targeted retry", () => {
  const review = appSource.slice(appSource.indexOf("function medStepAIStartReviewJob("), appSource.indexOf("async function medStepAIApproveReview("));
  assert.match(review, /visionReader: document\.documentElement\.hasAttribute\("data-student-tools"\) \? medStepAIReadPageImage/);
  assert.match(review, /recoveryPreparationId: job\.recoveryCheckpoint/);
  assert.match(review, /retryIncomplete \? \{ recoveryCheckpoint: medStepAIReadingCheckpoint\(saved\)/);
});

test("strict source coverage accepts linked output, excludes classified visual page, and hides internal markers", async () => {
  const sources = [{name:"مصدر",pageCount:2,pages:[{pageNumber:1,text:"الخلايا تتطلب الأكسجين لعملها الطبيعي. الضغط يبلغ 40 mmHg في الظروف المحددة."}],emptyPages:[2],imageOnlyPages:[2]}];
  const draft = "[[page:1]]\n### الوظيفة والضغط\nأساسي: تعتمد الخلايا على الأكسجين، ويبلغ الضغط 40 mmHg وفق الشروط.\n[[MEDSTEP_END]]";
  const run = summaryHarness(() => draft, {requireEvidence:true, audit:({text}) => {
    assert.match(text,/\[دليل 1\]/);
    return draft.replace("[[MEDSTEP_END]]","[[evidence:1]]\n[[verified:1]]\n[[MEDSTEP_END]]");
  }});
  const result=await run.summarize(sources);
  assert.equal(result.verifiedPageCount,1);
  assert.equal(result.studyPageCount,1);
  assert.equal(result.imageOnlyPageCount,1);
  assert.equal(result.missingPages,0);
  assert.match(result.answer,/صفحات مصورة بلا نص دراسي/);
  assert.doesNotMatch(result.answer,/\[\[evidence:|النتيجة جزئية/);
  await run.summarize(sources);
  assert.equal(run.audits.length,1);
});

test("strict audit rejects missing or invented links, unlinked text and changed measurements", () => {
  const source=appSource.slice(appSource.indexOf("function medStepAIEvidencePassages"),appSource.indexOf("async function medStepAIGenerateFullLectureAnswer"));
  const ctx={};
  new Script(source).runInNewContext(ctx);
  const unit={sourceText:"النسبة في الحالات الخاصة تبلغ 12.5%. " + "شرح تفصيلي يوضح آلية الأكسجين والارتباط بالخلايا في الظروف الطبيعية. ".repeat(7) + "\nالضغط 40 mmHg في حالات مختلفة."};
  const passages=ctx.medStepAIEvidencePassages(unit.sourceText);
  assert.ok(passages.length>=2);
  const output=passages.map(p=>"أساسي: "+p.source+"\n[[evidence:"+p.id+"]]").join("\n");
  assert.ok(ctx.medStepAICheckEvidence(unit,output));
  assert.equal(ctx.medStepAICheckEvidence(unit,output.replace("[[evidence:1]]","")),null);
  assert.equal(ctx.medStepAICheckEvidence(unit,output.replace("[[evidence:1]]","[[evidence:99]]")),null);
  assert.equal(ctx.medStepAICheckEvidence(unit,output+"\nمعلومة غير مسندة"),null);
  assert.equal(ctx.medStepAICheckEvidence(unit,output.replace("40 mmHg","40 mL")),null);
  assert.equal(ctx.medStepAICheckEvidence(unit,output.replace("12.5%","15%")),null);
});

test("strict summary does not certify a page solely because a model writes verified", async () => {
  const source=[{name:"مصدر",pageCount:1,pages:[{pageNumber:1,text:"الخلايا تحتوي على عناصر وظيفية خاصة تؤثر في العمليات الحيوية."}],emptyPages:[]}];
  const draft="[[page:1]]\n### الخلايا\nأساسي: تساهم العناصر الوظيفية في العمليات الحيوية للخلايا.\n[[MEDSTEP_END]]";
  const run=summaryHarness(()=>draft,{requireEvidence:true,audit:()=>draft.replace("[[MEDSTEP_END]]","[[verified:1]]\n[[MEDSTEP_END]]")});
  const result=await run.summarize(source);
  assert.equal(result.verifiedPageCount,0);
  assert.equal(result.summarizedPageCount,1);
  assert.match(result.answer,/مسودة أولية/);
  assert.equal(run.audits.length,2);
});

test("image-only coverage does not block text tasks and never hides a truly missing page", () => {
  const source = appSource.slice(appSource.indexOf("function medStepAITextCoverage("), appSource.indexOf("async function medStepAISearchLecture("));
  const { coverage, notice } = new Script(source+"\n({coverage:medStepAITextCoverage,notice:medStepAITextCoverageNotice})").runInNewContext({});
  const pages = [{pageNumber:1,text:"النص الأول"},{pageNumber:2,text:"",imageOnly:true,extractionUncertain:true},
    {pageNumber:3,text:"",imageOnly:false},{pageNumber:5,text:"النص الخامس",extractionUncertain:true}];
  const result = coverage(pages,1,5);
  assert.deepEqual([...result.textPages.map(p=>p.pageNumber)],[1,5]);
  assert.deepEqual([...result.imageOnlyPages],[2]);
  assert.deepEqual([...result.missingPages],[3,4]);
  assert.deepEqual([...result.uncertainPages],[5]);
  assert.match(notice(result),/صف الصورة في الصفحة 2/);
  assert.match(notice(result),/غير مؤكدة في الصفحات 5/);
  assert.match(appSource,/coverage\.missingPages\.length && !wantsFullSummary/);
  assert.match(appSource,/context = \(request\.verbatim \? textPages : medStepStudyPages\(textPages\)\)\.map/);
});
test("visual requests are explicit, page-specific, typed and isolated from the ordinary text route", () => {
  const norm = appSource.slice(appSource.indexOf("function medStepAINormalizeTaskText("),appSource.indexOf("function medStepAIGetTaskDirective("));
  const visual = appSource.slice(appSource.indexOf("function medStepAIVisualPageRequest("),appSource.indexOf("async function medStepAIDescribeLecturePage("));
  const ctx = {window:{}};
  new Script(readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8")).runInNewContext(ctx);
  const {parse,format} = new Script(norm+"\n"+visual+"\n({parse:medStepAIVisualPageRequest,format:medStepAIFormatVisualResult})").runInNewContext(ctx);
  assert.equal(parse("صف الصورة في الصفحة ٨").target,"image");
  assert.deepEqual(Array.from(parse("صف الصورة في الصفحة ٨").pages),[8]);
  assert.equal(parse("اشرح الجدول في الصفحة ۴").target,"table");
  assert.deepEqual(Array.from(parse("اشرح الجداول في الصفحات ٢ و٤").pages),[2,4]);
  assert.deepEqual(Array.from(parse("حلل المخطط في الصفحات ٨ إلى ٩").pages),[8,9]);
  assert.equal(parse("لخص المحاضرة كاملة"),null);
  assert.ok(parse("صف الصورة في الصفحة 0").error);
  assert.ok(parse("اشرح الصور في الصفحات 1 إلى 5").error);
  assert.ok(parse("اشرح الجدول في الصفحات ٢ و٤ مع التلخيص").error);
  assert.match(appSource,/visualPage \? \["visual-only"\]/);
  assert.match(appSource,/purpose: "describe", target, signal/);
  const text = format({target:"table",tableStatus:"partial",tables:[{caption:"قيم",columns:["A","B"],rows:[["1.5",null],["2|3","4"]]}],observations:[],labels:[],limitations:["خلية غير واضحة"]},4,"table");
  assert.match(text,/\| 1\.5 \| غير مقروء \|/);
  assert.match(text,/\| 2∣3 \| 4 \|/);
  assert.match(text,/جزئية/);
});
test("visual batch preserves completed pages and stops after a quota failure without claiming coverage", async () => {
  const source = appSource.slice(appSource.indexOf("async function medStepAIDescribeLecturePages("),appSource.indexOf("// Preserve confirmed image-only pages"));
  let scope = "student-a";
  const batch = new Script(source+"\nmedStepAIDescribeLecturePages").runInNewContext({medStepAIReadingScope:()=>scope,DOMException});
  const calls=[];
  const result=await batch({id:"a"},{target:"table",pages:[2,4,6,8]},new AbortController().signal,null,async(_lecture,p,signal,target)=>{
    calls.push(p); assert.equal(target,"table");
    if(p===6) throw Object.assign(new Error("quota"),{code:"daily_quota"});
    return "الصفحة "+p;
  });
  assert.deepEqual(calls,[2,4,6]);
  assert.deepEqual(Array.from(result.completed),[2,4]);
  assert.deepEqual(Array.from(result.failures),[6,8]);
  assert.match(result.answer,/تعذّرت القراءة البصرية للصفحات 6، 8/);
  await assert.rejects(batch({id:"a"},{target:"image",pages:[2,4]},new AbortController().signal,null,async()=>{scope="student-b";return "private";}),/تغيّرت جلسة/);
});
test("mistake review uses the newest result per quiz and filters by selected lectures", () => {
  const norm = appSource.slice(appSource.indexOf("function medStepAINormalizeTaskText("),appSource.indexOf("function medStepAIGetTaskDirective("));
  const source = appSource.slice(appSource.indexOf("function medStepAIReviewIntent("),appSource.indexOf("async function medStepAISearchLecture("));
  const {intent,build,format} = new Script(norm+"\n"+source+"\n({intent:medStepAIReviewIntent,build:medStepAIBuildMistakeReview,format:medStepAIFormatMistakeReview})").runInNewContext({});
  assert.equal(intent("راجع أخطائي"),"review");
  assert.equal(intent("ما نقاط ضعفي؟"),"review");
  assert.equal(intent("اختبرني بأخطائي"),"practice");
  assert.equal(intent("اشرح نقاط ضعفي في الفيزيولوجيا"),null);
  const q=(prompt)=>({prompt,options:{a:"صحيح",b:"خطأ",c:"خيار ثالث",d:"خيار رابع"},correctOption:"a",explanation:"شرح محفوظ"});
  const results=[
    {id:"1",quizId:"q1",lectureId:"a",title:"قديم",subject:"طب",score:0,total:1,completedAt:"2026-01-01",missedQuestions:[q("أصبح متقنًا")]},
    {id:"2",quizId:"q1",lectureId:"a",title:"جديد",subject:"طب",score:1,total:1,completedAt:"2026-01-02",missedQuestions:[]},
    {id:"3",quizId:"q2",lectureId:"a",title:"اختبار ثان",subject:"طب",score:1,total:3,completedAt:"2026-01-02",missedQuestions:[q("يحتاج مراجعة")]},
    {id:"4",quizId:"q3",lectureId:"b",title:"اختبار آخر",subject:"أدوية",score:0,total:1,completedAt:"2026-01-03",missedQuestions:[q("مصدر آخر")]}];
  const report=build(results,["a"]);
  assert.equal(report.attempts,2);
  assert.equal(report.subjects[0].score,2);
  assert.equal(report.subjects[0].total,4);
  assert.equal(report.items.length,1);
  assert.equal(report.items[0].question.prompt,"يحتاج مراجعة");
  assert.equal(report.missingDetails,1);
  assert.match(format(report),/إجابة غير صحيحة أو غير مجابة دون تفاصيل/);
  assert.doesNotMatch(format(report),/أصبح متقنًا|مصدر آخر/);
  assert.doesNotMatch(format(report,true),/شرح محفوظ|الإجابة المسجلة/);
  assert.equal(build(results,[]).items.length,2);
  assert.equal(build(results,["unknown"]).attempts,0);
  assert.match(appSource,/\["local-review-only"\]/);
  assert.match(appSource,/medStepStudyPreview\.uid !== scope/);
  assert.match(appSource,/source === "nuwa-review"/);
});
test("offline work keeps its existing checkpoint and allows the same job to resume on reconnection", () => {
  const source = appSource.slice(appSource.indexOf("function medStepAIReadingFailureState("),appSource.indexOf("function medStepAIReadingCurrent("));
  const navigator={onLine:false};
  const state = new Script(source+"\nmedStepAIReadingFailureState").runInNewContext({navigator});
  assert.equal(state(),"pending");
  navigator.onLine=true;
  assert.equal(state(),"error");
  assert.match(appSource,/interruptedReview\?\.waitingForNetwork/);
  assert.match(appSource,/window\.addEventListener\("online", \(\) => \{ void restoreLecturePreparation\(\)/);
});

test("verified Nuwa account restores cloud history, sends only new messages and honors a remote clear", async () => {
  const code=appSource.slice(appSource.indexOf("let medStepAIConversation ="),appSource.indexOf("function getMedStepAIPageContext("));
  const old={role:"user",text:"stale local",savedAt:"2026-12-25T08:00:00Z"};
  const remote={role:"assistant",text:"account reply",savedAt:"2026-12-25T09:00:00Z"};
  const fresh={role:"user",text:"new question",savedAt:"2026-12-25T10:00:00Z"};
  const uploads=[], local=new Map(), controls={};
  let uid="one";
  const account={active:true,uid:"one",nuwaChatsReady:true,nuwaChats:{"":{generation:"initial",revision:1,messages:[remote]}},
    saveNuwaChat(id,edit){uploads.push({id,edit});return true;}};
  const context={
    medStepStudyPreview:account,
    localStorage:{getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v)},
    document:{getElementById:id=>controls[id]??={value:"",classList:{toggle(){}}}},
    window:{MedStepStudentAccess:{userId:()=>uid},MedStepAIEngine:{
      getChatConversation:async()=>[old],saveChatConversation:async()=>true,deleteChatConversation:async()=>true}},
    medStepAIRenderConversation(){},medStepAISetThinkingState(){},medStepConfirm:async()=>true,
    medStepAlert:async()=>assert.fail("unexpected alert"),crypto:{randomUUID:()=>"new-generation"},console,AbortController,fresh
  };
  const run=script=>new Script(script).runInNewContext(context);
  run(code+"\nmedStepAIStudentUid='one';medStepAISwitchConversation('');");
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(run("medStepAIConversation[0].text"),"account reply");
  assert.equal(uploads.length,0);
  await run("medStepAIConversation.push(fresh);medStepAISaveConversation();");
  assert.equal(uploads.length,1);
  assert.equal(uploads[0].edit.additions.length,1);
  assert.equal(uploads[0].edit.additions[0].text,"new question");
  account.nuwaChats[""]={generation:"remote-clear",revision:3,messages:[]};
  run("medStepAIReceiveAccountChat()");
  assert.equal(run("medStepAIConversation.length"),0);
  assert.equal(uploads.length,1);
  uid="two";
  await run("medStepAIConversation.push(fresh);medStepAISaveConversation()");
  assert.equal(uploads.length,1);
});

test("account snapshot repaints current PDF drawings without resetting the page or active drawing", () => {
  const source=appSource.slice(appSource.indexOf("function refreshAccountPdfReaderDrawings()"),appSource.indexOf("function drawPdfReaderAnnotations()"));
  const state={lectureId:"lecture-1",page:1,accountDrawingsSignature:"[]",drawing:{id:"local-in-progress"}};
  const account={active:true,notes:{"lecture-1":{drawings:[{id:"remote",page:1},{id:"other-page",page:2}]}}};
  let renders=0,bookmarks=0;
  const ctx={activePdfReader:state,medStepStudyPreview:account,
    drawPdfReaderAnnotations(){renders++;state.accountDrawingsSignature=JSON.stringify(account.notes["lecture-1"].drawings.filter(item=>item.page===state.page));},
    updatePdfReaderBookmarkButton(){bookmarks++;}};
  const run=()=>new Script(source+"\nrefreshAccountPdfReaderDrawings();").runInNewContext(ctx);
  run(); assert.equal(renders,1);
  run(); assert.equal(renders,1);
  assert.equal(bookmarks,2);
  assert.equal(state.page,1);
  assert.equal(state.drawing.id,"local-in-progress");
  account.notes["lecture-1"].drawings=[{id:"other-page",page:2}];
  run(); assert.equal(renders,2);
  assert.match(appSource,/updatePdfReaderNotesList\(\);\s*refreshAccountPdfReaderDrawings\(\);/);
});

test("disjoint page coverage excludes unrequested intervening pages", () => {
  const source = appSource.slice(appSource.indexOf("function medStepAIRequestedPageNumbers("), appSource.indexOf("async function medStepAISearchLecture("));
  const { coverage, label, numbers } = new Script(source+"\n({coverage:medStepAITextCoverage,label:medStepAIPageRangeLabel,numbers:medStepAIRequestedPageNumbers})").runInNewContext({});
  const range = { from: 2, to: 8, count: 4, pages: [2,4,6,8] };
  const pages = [2,3,4,5,6,7,8].map(n => ({ pageNumber:n, text: n === 6 ? "" : "نص" }));
  const result = coverage(pages, range.from, range.to, numbers(range));
  assert.deepEqual(Array.from(result.textPages, x => x.pageNumber), [2,4,8]);
  assert.deepEqual(Array.from(result.missingPages), [6]);
  assert.equal(label(range), "2، 4، 6، 8");
});

test("a mostly copied summary with an original intro is rejected and retried", async () => {
  const sources = lecture(1);
  const original = "تعمل الخلية على تنظيم عمليات النقل عبر الغشاء باستخدام قنوات نوعية وتضمن هذه الآلية محافظة الأنسجة على توازن الماء والشوارد داخل البيئة الخلوية.";
  sources[0].pages[0].text = original;
  let n = 0;
  const run = summaryHarness(() => "[[page:1]]\n" + (++n === 1 ? "خلاصة مفيدة للطالب: " + original : "أساسي: تساهم القنوات الغشائية في ضبط التوازن المائي والشواردي للخلايا.") + "\n[[MEDSTEP_END]]");
  const result = await run.summarize(sources);
  assert.equal(n, 2);
  assert.equal(result.failedPages, 0);
  assert.match(result.answer, /القنوات الغشائية/);
  assert.ok(!result.answer.includes(original));
});

test("reported shorthand explanation scope and selected-page coverage exclude intervening pages", () => {
  const engineSource=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  const classifySource=appSource.slice(appSource.indexOf("function medStepAIClassifyRequest("),appSource.indexOf("async function medStepAIAddAssistantMessage("));
  const coverageSource=appSource.slice(appSource.indexOf("function medStepAIRequestedPageNumbers("),appSource.indexOf("async function medStepAISearchLecture("));
  const {classify,nums,coverage}=new Script(engineSource+"\n"+classifySource+"\n"+coverageSource+"\n({classify:medStepAIClassifyRequest,nums:medStepAIRequestedPageNumbers,coverage:medStepAITextCoverage})").runInNewContext({window:{}});
  const request=classify("تمام اشرح ٢ و ٤ و٦ و٧");
  assert.equal(request.scope,"page_range");
  assert.deepEqual(Array.from(request.tasks),["explain"]);
  const range=request.pageRange;
  const pages=Array.from({length:7},(_,i)=>({pageNumber:i+1,text:"صفحة "+(i+1)}));
  const selected=coverage(pages,range.from,range.to,nums(range));
  assert.deepEqual(Array.from(selected.textPages,p=>p.pageNumber),[2,4,6,7]);
  assert.equal(classify("اشرح ٠ و٢").invalidPageRange,true);
  assert.equal(classify("اشرح 2 mg و4 mg").pageRange,null);
});
test("failed explanation is not substituted with raw extracts", () => {
  const norm=appSource.slice(appSource.indexOf("function medStepAINormalizeTaskText("),appSource.indexOf("function medStepAIGetTaskDirective("));
  const f=appSource.slice(appSource.indexOf("function medStepAIAllowsExcerptFallback("),appSource.indexOf("function medStepAIMayUseLocalStudy("));
  const allows=new Script(norm+"\n"+f+"\nmedStepAIAllowsExcerptFallback").runInNewContext({});
  assert.equal(allows("تمام اشرح ٢ و ٤ و٦ و٧",{tasks:["explain"]}),false);
  assert.equal(allows("اشرح هذه المقتطفات",{tasks:["explain"]}),false);
  assert.equal(allows("استخرج مقتطفات",{tasks:["extract"]}),true);
  assert.equal(allows("استخرج المصطلحات",{tasks:["extract"]}),false);
  assert.match(appSource,/لم أستبدلها بمقتطفات من المحاضرة/);
});
test("page explanation uses an explanatory prompt and lists only successfully processed pages", async () => {
  const sources=lecture(7);
  sources[0].pages=sources[0].pages.filter(p=>[2,4,6,7].includes(p.pageNumber)).map(p=>({...p,text:p.text.slice(0,180)}));
  sources[0].pageCount=4;
  const run=summaryHarness(({prompt,text})=>{
    assert.match(prompt,/المطلوب شرح تعليمي لا تلخيص مقتضب/);
    const pages=Array.from(text.matchAll(/— الصفحة (\d+) —/gu),m=>Number(m[1]));
    return pages.filter(n=>n!==6).map(n=>"[[page:"+n+"]]\n### مفهوم "+n+"\nتفصيل: تفسير علمي واضح ومبسط للمفهوم في الصفحة "+n).join("\n")+"\n[[MEDSTEP_END]]";
  });
  const answer=await run.explain("تمام اشرح ٢ و ٤ و٦ و٧",sources);
  assert.deepEqual(Array.from(answer.processedPages),[2,4,7]);
  assert.match(answer.answer,/تعذّر شرح هذه الصفحات بالكامل/);
  assert.doesNotMatch(answer.answer,/\[\[page:(?:1|3|5|6)\]\]/);
  assert.match(appSource,/sourcePages: summary\.hasContent \? summary\.processedPages : \[\]/);
});

test("explanation accepts Arabic evidence notation without accepting nonexistent evidence IDs", async()=>{
  const sources=[{name:"مصدر",pageCount:1,pages:[{pageNumber:1,text:"الخلايا تتطلب الأكسجين لعملها الطبيعي. الضغط يبلغ 40 mmHg في الظروف المحددة."}],emptyPages:[]}];
  const draft="[[page:١]]\n### الوظيفة والضغط\nأساسي: تعتمد الخلايا على الأكسجين، ويبلغ الضغط 40 mmHg وفق الشروط.\n[[MEDSTEP_END]]";
  const make=ids=>summaryHarness(()=>draft,{requireEvidence:true,audit:()=>draft.replace("[[MEDSTEP_END]]","[[evidence: "+ids+" ]]\n[[verified: ١ ]]\n[[MEDSTEP_END]]")});
  const valid=await make("١").explain("اشرح ١",sources);
  assert.equal(valid.verifiedPageCount,1);
  const invalid=await make("٩").explain("اشرح ١",sources);
  assert.equal(invalid.verifiedPageCount,0);
  assert.match(invalid.answer,/مسودة أولية/);
});

test("legacy OCR gives a labelled partial explanation, never a false missing-file diagnosis or verified cache", async()=>{
  const sources=[{name:"مصدر",staleExtraction:true,pageCount:1,pages:[{pageNumber:4,text:"تؤثر الجراثيم على الخلايا الحية وتحتاج بعض الأنواع إلى شروط محددة للنمو.",extractionUncertain:true}],emptyPages:[]}];
  const response="[[page:4]]\n### شروط النمو\nتفصيل: تختلف الظروف الضرورية لنمو الجراثيم بحسب النوع وتأثيره في الخلايا.\n[[MEDSTEP_END]]";
  const run=summaryHarness(()=>response,{requireEvidence:true,audit:()=>response});
  const result=await run.explain("اشرح ٤",sources);
  assert.equal(result.hasContent,true);
  assert.equal(result.verifiedPageCount,0);
  assert.deepEqual(Array.from(result.processedPages),[4]);
  assert.match(result.answer,/الفهرس من إصدار سابق/);
  assert.match(result.answer,/مسودة أولية/);
  assert.doesNotMatch(result.answer,/لم يتوفر الملف الأصلي|خلاصة للمراجعة/);
  const calls=run.requests.length;
  await run.explain("اشرح ٤",sources);
  assert.ok(run.requests.length>calls);
});

test("study text removes watermarks and administrative lines without altering the original or scientific context",()=>{
  const code=appSource.slice(appSource.indexOf("function medStepStudyText("),appSource.indexOf("function medStepAIEvidencePassages("));
  const clean=new Script(code+"\nmedStepStudyText").runInNewContext({});
  const source="جامعة إدلب\nكلية الطب البشري\nإعداد فريق التفريغ\n[علامة مائية: مكتبة الأمل] الخلايا تستعمل الأكسجين.\nدرست جامعة إدلب عينات سريرية بنسبة 12.5%.";
  const output=clean(source);
  assert.equal(output,"الخلايا تستعمل الأكسجين.\nدرست جامعة إدلب عينات سريرية بنسبة 12.5%.");
  assert.match(source,/علامة مائية/);
  assert.equal(clean("جامعة إدلب، كلية الطب البشري، تستخدم الخلايا الطاقة."),"تستخدم الخلايا الطاقة.");
});
test("mixed page retains a scientific diagram and drops a mislabeled university logo",()=>{
  const code=appSource.slice(appSource.indexOf("function medStepAIClassifiedRegions("),appSource.indexOf("async function medStepAIRenderClassifiedRegions("));
  const regions=new Script(code+"\nmedStepAIClassifiedRegions").runInNewContext({});
  const rows=regions([{state:"done",pdfDigest:"a".repeat(64),page:4,result:{classification:"educational",regions:["شعار جامعة إدلب","مخطط الدورة الدموية"].map(caption=>({kind:"diagram",caption,observation:"رسم ملون",box:[0,0,300,300]}))}}]);
  assert.equal(rows.length,1);assert.equal(rows[0].caption,"مخطط الدورة الدموية");
});

test("quota during audit saves a separate draft and resumes only the check for the same revision",async()=>{
  const sources=[{lectureId:"bio",indexedAt:"rev1",name:"علم",pageCount:1,emptyPages:[],pages:[{pageNumber:1,text:"الخلايا تحتاج إلى الأكسجين حتى تتمكن من القيام بوظائفها الحيوية."}]}];
  const draft="[[page:1]]\n### الخلايا\nأساسي: يساعد الأكسجين الخلايا على أداء وظائفها.\n[[MEDSTEP_END]]";
  let blocked=true;
  const h=summaryHarness(()=>draft,{requireEvidence:true,audit:()=>{
    if(blocked)throw Error("quota");
    return draft.replace("[[MEDSTEP_END]]","[[evidence:1]]\n[[verified:1]]\n[[MEDSTEP_END]]");
  }});
  const first=await h.summarize(sources);
  assert.equal(first.verifiedPageCount,0);assert.match(first.answer,/مسودة أولية/);
  blocked=false;
  assert.equal((await h.summarize(sources)).verifiedPageCount,1);
  assert.equal(h.requests.length,1);assert.equal(h.audits.length,2);
  sources[0].pages[0].text+=" وتنتج الطاقة.";
  await h.summarize(sources);
  assert.equal(h.requests.length,2);
});

test("lecture reference and page citation are not a whole-lecture extraction task",()=>{
  const engine=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  const declaration=appSource.slice(appSource.indexOf("function medStepAIClassifyRequest("),appSource.indexOf("async function medStepAIAddAssistantMessage("));
  const classify=new Script(engine+"\n"+declaration+"\nmedStepAIClassifyRequest").runInNewContext({window:{}});
  for(const question of ["ما آلية عمل X في الصفحة 20؟","من الصفحة 20، كيف يعمل X؟ ثم اذكر موانع Y."]){
    const direct=classify(question);
    assert.ok(direct.pageRange);
    assert.deepEqual([...direct.tasks],["answer"]);
  }
  assert.deepEqual([...classify("استخرج المصطلحات من الصفحة 20").tasks],["extract"]);
  for (const suffix of ["بطاقتين","5 بطاقات"]) {
    const cards=classify("حوّل معلومات الصفحة 20 إلى "+suffix);
    assert.equal(cards.directCards,true);
    assert.equal(cards.pageRange.from,20);
    assert.equal(cards.pageRange.count,1);
    assert.deepEqual([...cards.tasks],["answer"]);
  }
  assert.deepEqual([...classify("أنشئ 2 أسئلة اختيار من متعدد من الصفحة 20 مع تحديد الإجابة الصحيحة").tasks],["questions"]);
  assert.equal(classify("من الصفحة 2 إلى 5").pageRange.count,4);
  assert.equal(classify("من الصفحة 2 إلى").invalidPageRange,true);
  const request=classify("وفق هذه المحاضرة فقط، ممّ يتألف العامل السطحي (Surfactant)، وكيف يمنع انخماص الأسناخ؟ اذكر رقم الصفحة.");
  assert.deepEqual([...request.tasks],["answer"]);assert.equal(request.scope,"request");
  assert.equal(classify("استخرج المصطلحات من المحاضرة كاملة").scope,"whole_lecture");
  assert.deepEqual([...classify("اذكر أهم المصطلحات في المحاضرة").tasks],["extract"]);
  assert.equal(classify("لخص المحاضرة كاملة واذكر رقم الصفحة").scope,"whole_lecture");
});

test("isolated office list markers do not cause OCR, but genuine damaged glyphs still queue review",async()=>{
  const engine=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  const body="يتألف العامل السطحي من الفوسفوليبيد والبروتينات. يعمل على إنقاص التوتر السطحي ويمنع انخماص الأسناخ الرئوية.";
  const make=items=>({getTextContent:async()=>({items,styles:{}}),getViewport:()=>({width:100,height:100})});
  const text={str:body,fontName:"body"};
  const pages=[make([text,{str:"\uf0fc",fontName:"markers"}]),make([{str:body+"\uf0fc",fontName:"body"}]),make([text,{str:"\ue012",fontName:"unknown"}]),make([text,{str:"\uf0fc",fontName:"body"}])];
  const window={pdfjsLib:{getDocument:()=>({promise:Promise.resolve({numPages:pages.length,getPage:async n=>pages[n-1],destroy:async()=>{}})})}};
  new Script(engine).runInNewContext({window,Uint8Array});
  const result=await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{deferOcr:true});
  assert.equal(result.pages[0].extractionUncertain,false);
  assert.match(result.pages[0].text,/✓/);
  assert.deepEqual([...result.failedOcrPages],[2,3,4]);
  assert.equal(result.ocrPages,0);
});

test("34-page compact summary uses larger sequential batches, preserves page provenance and never claims independent verification",async()=>{
  const sources=lecture(34);sources[0].lectureId="qa-document";sources[0].indexedAt="rev-1";
  for(const page of sources[0].pages)page.text=page.text.slice(0,1200);
  sources[0].pages[1].extractionUncertain=true;
  const mock=summaryHarness(({text,prompt})=>{
    assert.match(prompt,/^تلخيص دراسي موجز للمقاطع المحددة:/);
    assert.ok(text.length<6400);
    return [...text.matchAll(/— الصفحة (\d+) —/g)].map(m=>"[[page:"+m[1]+"]]\n### العامل الأصلي\nأساسي: يتناول الموضوع تفاصيل العامل المرجعي وظروفه.").join("\n")+"\n[[MEDSTEP_END]]";
  },{economy:true,requireEvidence:true,quotaUntil:scope=>scope==="compact-summary"?0:Date.now()+600000});
  const result=await mock.summarize(sources);
  assert.equal(result.summarizedPageCount,34);assert.equal(result.verifiedPageCount,0);
  assert.equal(mock.requests.length,9);assert.equal(mock.audits.length,0);
  assert.match(result.answer,/لم يخضع لتدقيق علمي مستقل/);
  assert.match(result.answer,/استخراج النص غير مؤكد/);
  const again=await mock.summarize(sources);assert.equal(again.summarizedPageCount,34);assert.equal(mock.requests.length,9);
});
test("compact summary rejects new measurements, saves completed pages and does not fan out following a quota error",async()=>{
  const sources=lecture(10);sources[0].lectureId="qa-document";sources[0].indexedAt="rev-1";
  for(const page of sources[0].pages)page.text="العامل السطحي يخفض التوتر السطحي. في المثال مقدار 12.5% على سطح السائل. "+"تفاصيل العامل والسطح في المثال العلمي. ".repeat(25);
  const mock=summaryHarness(({text})=>{
    const pages=[...text.matchAll(/— الصفحة (\d+) —/g)];
    if(pages[0][1]!=="1")throw Error("quota");
    return pages.map(m=>"[[page:"+m[1]+"]]\n### العامل السطحي\nأساسي: يخفض التوتر على سطح السائل بنسبة "+(m[1]==="2"?"99%":"12.5%")+".").join("\n")+"\n[[MEDSTEP_END]]";
  },{economy:true});
  const result=await mock.summarize(sources);
  assert.ok(result.summarizedPageCount>0);assert.equal(result.verifiedPageCount,0);
  assert.doesNotMatch(result.answer,/99%/);assert.match(result.answer,/نفدت الحصة/);
  assert.ok(mock.requests.length<=2);assert.equal(mock.audits.length,0);
});


test("long ordinary summaries skip automatic OCR on partial or outdated readable indexes", () => {
  const helper = appSource.slice(appSource.indexOf("function medStepAIUsesCompactSummary("),appSource.indexOf("async function medStepAISearchLecture("));
  const compact = new Script(helper + "\nmedStepAIUsesCompactSummary").runInNewContext({});
  const request={tasks:["summarize"],pageRange:null};
  assert.equal(compact(request,"لخص المحاضرة كاملة",34),true);
  assert.equal(compact(request,"لخص المحاضرة تدقيق مستقل",34),false);
  assert.equal(compact(request,"لخص المحاضرة",7),false);
  assert.equal(compact({...request,pageRange:{from:1,to:12}},"لخص",34),false);
  assert.equal(compact({...request,reindex:true},"لخص",34),false);
  assert.match(appSource,/if \(fullSummaryIntent && Number\(record\?\.chunkCount \|\| 0\) > 0 && medStepAIUsesCompactSummary\(request, question, record.pageCount\)\) continue;/);
  assert.match(appSource,/if \(!full \|\| \(!pages.length && !\(full.pageCount && full.sourceDigest && medStepAICloudOcrEnabled\(\)\)\)\) \{/);
});

test("compact summary continues after two format failures, then repairs missing pages only",async()=>{
  const sources=lecture(34);sources[0].lectureId="respiratory";sources[0].indexedAt="rev-1";
  for(const page of sources[0].pages)page.text=page.text.slice(0,1200);
  let failed=0;
  const h=summaryHarness(({text})=>{
    const pages=[...text.matchAll(/— الصفحة (\d+) —/g)].map(m=>Number(m[1]));
    if(pages.includes(5)||pages.includes(9))if(failed<2){failed++;throw Object.assign(Error("format"),{aiCode:"summary_format",status:502});}
    return pages.map(p=>"[[page:"+p+"]]\n### العامل الأصلي\nأساسي: يتناول الموضوع تفاصيل العامل المرجعي وظروفه.").join("\n")+"\n[[MEDSTEP_END]]";
  },{economy:true});
  const result=await h.summarize(sources);
  assert.equal(result.summarizedPageCount,34);assert.equal(result.verifiedPageCount,0);
  assert.ok(h.requests.some(r=>r.text.includes("— الصفحة 33 —")));
  assert.ok(h.requests.length<=13);
  const before=h.requests.length;
  sources[0].indexedAt="rev-2";
  assert.equal((await h.summarize(sources)).summarizedPageCount,34);
  assert.equal(h.requests.length,before);
  sources[0].pages[0].text+=" معلومة إضافية حول تفاصيل العامل.";
  await h.summarize(sources);
  assert.equal(h.requests.length,before+1);
  assert.doesNotMatch(h.requests.at(-1).text,/— الصفحة 2 —/);
});

test("compact summary preserves accepted neighbors during targeted repair and distinguishes a notes-only final page",async()=>{
  const sources=lecture(10);sources[0].lectureId="notes";
  for(const page of sources[0].pages)page.text=page.text.slice(0,1200);
  sources[0].pages[9].text="د. أ˽ن جبس\n34\n:دون ملاحظاتك\nأضف باركو\nد قناة دفعتكم";
  const seen=new Map();
  const h=summaryHarness(({text})=>{
    const pages=[...text.matchAll(/— الصفحة (\d+) —/g)].map(m=>Number(m[1]));
    return pages.filter(p=>{seen.set(p,(seen.get(p)||0)+1);return p!==2||seen.get(p)>1;})
      .map(p=>"[[page:"+p+"]]\n### العامل الأصلي\nأساسي: يتناول الموضوع تفاصيل العامل المرجعي وظروفه.").join("\n")+"\n[[MEDSTEP_END]]";
  },{economy:true});
  const result=await h.summarize(sources);
  assert.equal(result.summarizedPageCount,9);assert.equal(result.studyPageCount,9);assert.equal(result.nonStudyPageCount,1);
  assert.equal(seen.get(1),1);assert.equal(seen.get(2),2);assert.equal(seen.has(10),false);
  assert.match(result.answer,/استُبعدت صفحات الملاحظات/);
  assert.equal(result.verifiedPageCount,0);
});

test("completed OCR drafts fill only unreadable pages from the exact indexed PDF without overwriting reviewed or readable text",()=>{
  const declarations=appSource.slice(appSource.indexOf("function medStepStudyText("),appSource.indexOf("function medStepAIEvidencePassages("));
  const ctx={};new Script(declarations).runInNewContext(ctx);
  const digest="a".repeat(64),other="b".repeat(64);
  const full={sourceDigest:digest,pages:[
    {pageNumber:1,text:""},
    {pageNumber:2,text:"نص مقروء عن التنفس والرئتين",extractionUncertain:true},
    {pageNumber:3,text:""},
    {pageNumber:4,text:"",imageOnly:true},
    {pageNumber:5,text:"دون ملاحظاتك"}
  ]};
  const rows=[1,2,3,4,5].map(page=>({page,state:"done",pdfDigest:page===3?other:digest,result:{status:"complete",text:"تهوية الرئتين وتبادل الغازات في الأسناخ الرئوية."}}));
  const result=ctx.medStepAISummaryRecoveredPages(full,rows);
  assert.match(result[0].text,/تهوية الرئتين/);
  assert.equal(result[0].extractionUncertain,true);assert.equal(result[0].recoveredDraft,true);
  assert.equal(result[1],full.pages[1]);assert.equal(result[2],full.pages[2]);assert.equal(result[3],full.pages[3]);assert.equal(result[4],full.pages[4]);
  assert.equal(ctx.medStepAISummaryRecoveredPages({...full,manuallyReviewed:true},rows),full.pages);
  assert.equal(ctx.medStepAISummaryRecoveredPages({...full,sourceDigest:""},rows),full.pages);
  assert.equal(full.pages[0].text,"");
  assert.equal(ctx.medStepAINonStudyTextPage("دون ملاحظاتك\nالعامل السطحي يخفض التوتر السطحي"),false);
});

test("Nuwa floating notes keep scientific warnings visible and expose full technical diagnostics", () => {
  const context = {window:{}};
  new Script(readFileSync(new URL("../../medstep-ai-lecture-view.js", import.meta.url),"utf8")).runInNewContext(context);
  const diagnostic = "تنبيه: هذا ملخص للجزء المقروء من الصفحة فقط؛ استخراج النص غير مؤكد، راجع الأصل.";
  const quota = "تنبيه: تعذّر تلخيص هذه الصفحات بالكامل: 22، 23. نفدت الحصة المتاحة مؤقتًا. أعد نفس الطلب لاحقًا.";
  const scientific = "يجب تمييز تأثير الأكسجين من تأثير ثاني أكسيد الكربون.";
  const detailed = "تفصيل: " + "معلومة توضيحية مرتبطة بالموضوع العلمي. ".repeat(6);
  const html = context.window.MedStepAILectureView.render([quota,"[[page:2]]",diagnostic,"تنبيه: "+scientific,"للحفظ: قيمة",detailed,"مخطط: أ ← ب ← ج"].join("\n"),{inline:String,escape:String});
  assert.match(html, /<details class="nuwa-technical-note is-caution"><summary>تغطية ناقصة/);
  assert.ok(html.includes(quota));
  assert.ok(html.includes(diagnostic));
  assert.match(html, /<aside class="nuwa-callout is-warning">/);
  assert.ok(html.includes(scientific));
  assert.match(html, /<details class="nuwa-callout is-detail nuwa-expandable-detail">/);
  assert.ok(html.includes(detailed.slice(7).trim()));
  assert.match(html, /<li>أ<\/li><li>ب<\/li><li>ج<\/li>/);
});

test("Nuwa compact preparation status never invents progress or conceals quota and OCR warnings", () => {
  const start=appSource.indexOf("function medStepAIPreparationPresentation(");
  const end=appSource.indexOf("function medStepAIRenderPreparationProgress(");
  const present=new Script(appSource.slice(start,end)+"\nmedStepAIPreparationPresentation").runInNewContext({});
  assert.equal(present("النص جاهز · 7 صفحة","").progress,null);
  assert.equal(present("الاستعادة على الخادم · 5 مهمة قيد الانتظار","").progress,null);
  const active=present("","استخراج النص بالخلفية · ٢١/٣٤");
  assert.equal(active.progress.completed,21);
  assert.equal(active.progress.total,34);
  assert.equal(present("","الخدمة محدودة · المحاولة التالية 01:47 · 2/7").summary,"بانتظار تجدد الحصة · 2 من 7");
  const warning=present("نص يحتاج مراجعة: 2 صفحة","استخراج النص بالخلفية · 2/7");
  assert.equal(warning.tone,"warning");
  assert.match(warning.summary,/مراجعة/);
  assert.equal(warning.progress.total,7);
});

test("Nuwa compact shell retains the existing entry points, source picker, and preparation controls", () => {
  const html=readFileSync(new URL("../../index.html",import.meta.url),"utf8");
  for(const id of ["medstepAIClearConversationButton","medstepAIFullscreenButton","medstepAILectureSourceButton","medstepAILectureSourcePanel","medstepAIIndexButton","medstepAIPreparationDetails","nuwaCloudDraft","medstepAISuggestions","medstepAIQuestion","medstepAISearchButton"]) {
    assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1,id);
  }
  assert.match(html,/id="medstepAIActionsMenu"[^>]*hidden/);
  assert.match(html,/onclick="medStepAISetActionsMenu\(false\);medStepAIShowSuggestions\(\)"/);
  assert.match(html,/id="medstepAIPreparationTrack"[^>]*hidden/);
  assert.match(html,/medStepAIUnifiedPrepareLecture\(\)/);
});

test("Nuwa thematic summaries aggregate nonadjacent topics and retain precise compact PDF references", () => {
  const ctx = {window:{}};
  new Script(readFileSync(new URL("../../medstep-ai-lecture-view.js", import.meta.url), "utf8")).runInNewContext(ctx);
  const render = ctx.window.MedStepAILectureView.render;
  const html = render([
    "## الفكرة العامة","تفسير المفاهيم","## محاور مترابطة","### التهوية","مراجعة مختصرة","[[refs:2,5]]","## أهم النقاط والتفاصيل",
    "[[page:2]]","### التهوية","حجم الهواء ٥٠٠ mL","### الانتشار","يحدث عبر الغشاء",
    "[[page:3]]","### الانتشار","يؤثر فرق الضغط","[[page:5]]","### التَهوية","حجم الهواء ۵۰۰ mL",
    "[[page:6]]","تنبيه: هذا ملخص للجزء المقروء من الصفحة فقط؛ استخراج النص غير مؤكد، راجع الأصل.","### التهوية","#### التنظيم","- معدل التنفس ١٢","- شرط إضافي",
    "[[endpage]]","## خلاصة للمراجعة","تُراجع المفاهيم"
  ].join("\n"), {inline:String,escape:String,sourcePages:[2,3,5,6],messageIndex:4,withFigures:true,thematic:true});
  const body = html.split('<div class="nuwa-reading-body">')[1];
  assert.match(html,/is-thematic/);
  assert.doesNotMatch(html,/class="nuwa-page-label"|أهم النقاط والتفاصيل|[٠-٩۰-۹]/u);
  assert.equal((body.match(/class="nuwa-section-title">التهوية</g)||[]).length,1);
  assert.equal((body.match(/حجم الهواء 500 mL/g)||[]).length,1);
  assert.match(body,/data-nuwa-pdf-page="2"[^>]*>ص 2<.*data-nuwa-pdf-page="5"[^>]*>ص 5</);
  assert.ok(body.indexOf("معدل التنفس 12")<body.indexOf('class="nuwa-section-title">الانتشار'));
  assert.doesNotMatch(html,/nuwa-reading-toc|nuwa-technical-note|محاور سريعة للمراجعة|مراجعة مختصرة/);
  assert.match(html,/nuwa-source-disclosure.*ص 6 · تنبيه: هذا ملخص/);
  assert.ok(html.indexOf("nuwa-source-disclosure") > html.indexOf("خلاصة للمراجعة"));
  for (const part of ["يحدث عبر الغشاء","يؤثر فرق الضغط","التنظيم","شرط إضافي","خلاصة للمراجعة",'data-nuwa-pdf-page="6"']) assert.ok(body.includes(part),part);
});

test("Nuwa preserves separate lecture boundaries and does not invent PDF links", () => {
  const ctx={window:{}};
  new Script(readFileSync(new URL("../../medstep-ai-lecture-view.js",import.meta.url),"utf8")).runInNewContext(ctx);
  const html=ctx.window.MedStepAILectureView.render([
    "## المحاضرة الأولى", "[[page:1]]","### التركيب","القيمة ٣٠","[[endpage]]","## المحاضرة الثانية","[[page:1]]","### التركيب","القيمة ۴۰"
  ].join("\n"),{inline:String,escape:String,thematic:true,sourcePages:[],withFigures:false,messageIndex:0});
  const body=html.split('<div class="nuwa-reading-body">')[1];
  assert.equal((body.match(/class="nuwa-section-title">التركيب</g)||[]).length,2);
  assert.ok(body.indexOf("القيمة 30")<body.indexOf("المحاضرة الثانية"));
  assert.ok(body.indexOf("المحاضرة الثانية")<body.indexOf("القيمة 40"));
  assert.doesNotMatch(body,/data-nuwa-pdf-page|[٠-٩۰-۹]/u);
});

test("Nuwa general responses support a clean Markdown hierarchy, separators and Latin numbers", () => {
  const ctx={window:{}};
  new Script(readFileSync(new URL("../../medstep-ai-lecture-view.js",import.meta.url),"utf8")).runInNewContext(ctx);
  const html=ctx.window.MedStepAILectureView.render("# مقدمة\n## مقارنة\n### تعريف\n١. ۵ mg\n---\nنسبة ٢٥%",{inline:String,escape:String});
  assert.match(html,/<h3[^>]*>مقدمة<\/h3>/);
  assert.match(html,/<h5>تعريف<\/h5>/);
  assert.match(html,/<hr class="nuwa-section-divider">/);
  assert.match(html,/<li value="1">5 mg<\/li>/);
  assert.match(html,/25%/);
  assert.doesNotMatch(html,/[٠-٩۰-۹]/u);
  assert.match(appSource,/thematic: Boolean\(message\.pageCount && !message\.organized\)/);
  assert.match(appSource,/Boolean\(readingView && !message\.verbatim\)/);
});

test("PDF document consensus excludes repeated damaged running headers but preserves body corruption and unique marginal text",async()=>{
  const source=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  const body="المعلومة العلمية الأساسية عن وظائف الرئة وقياسات التنفس 12.5%.";
  const item=(str,x,y,fontName="body")=>({str,fontName,transform:[12,0,0,12,x,y],width:80,height:12,dir:"rtl"});
  const pdf={numPages:6,getPage:async n=>({
    getTextContent:async()=>({items:[item("اسم الد�تور",70,780,"header"),item(String(n),90,20,"footer"),
      item(n===4?"نص م�وه عن القياسات 12.5%":body,100,650),...(n===3?[item("استثناء تجريبي مهم",200,780)]:[])]}),
    getViewport:()=>({width:600,height:800}),cleanup(){}}),destroy:async()=>{}};
  const window={pdfjsLib:{getDocument:()=>({promise:Promise.resolve(pdf)})}};
  new Script(source).runInNewContext({window,Uint8Array});
  const r=await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{deferOcr:true});
  assert.deepEqual([...r.failedOcrPages],[4]);
  assert.ok(r.pages.every(p=>!p.text.includes("الد�تور")&&!p.text.includes("اسم الد")));
  assert.ok(r.pages[2].text.includes("استثناء تجريبي مهم"));
  assert.ok(r.pages[3].text.includes("[موضع غير مقروء]"));
  assert.ok(r.pages[3].text.includes("12.5%"));
});

test("a completely scanned PDF has a complete empty manifest for durable OCR, and a broken page cannot stop later pages",async()=>{
  const source=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  const window={pdfjsLib:{getDocument:()=>({promise:Promise.resolve({
    numPages:3,getPage:async n=>{if(n===2)throw Error("bad page");return {getTextContent:async()=>({items:[]}),getViewport:()=>({width:600,height:800})};},destroy:async()=>{}})})}};
  new Script(source).runInNewContext({window,Uint8Array});
  const result=await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{deferOcr:true});
  assert.equal(result.pageCount,3);
  assert.deepEqual([...result.pages.map(p=>p.pageNumber)],[1,2,3]);
  assert.deepEqual([...result.failedOcrPages],[1,2,3]);
  assert.equal(result.characterCount,0);
  assert.match(source,/allowEmptyIndex:Boolean\(options\?\.deferOcr\)/);
});

test("full-page raster plus sparse native text requires OCR; a diagram with sound digital study text does not",async()=>{
  const source=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  const ops={save:1,restore:2,transform:3,paintImageXObject:4};
  const vp={width:600,height:800,convertToViewportPoint:(x,y)=>[x,800-y]};
  const body="المحتوى الرقمي العلمي يتناول التهوية السنخية وآلية تبادل الأكسجين وثاني أكسيد الكربون. ".repeat(8);
  const page=n=>({getTextContent:async()=>({items:[{str:n===1?"عنوان الدراسة":body}]}),getViewport:()=>vp,
    getOperatorList:async()=>({fnArray:[1,3,4,2],argsArray:[[],n===1?[600,0,0,800,0,0]:[400,0,0,330,90,280],[],[]]})});
  const window={pdfjsLib:{OPS:ops,Util:{transform:(_a,b)=>b},getDocument:()=>({promise:Promise.resolve({numPages:2,getPage:async n=>page(n),destroy:async()=>{}})})}};
  new Script(source).runInNewContext({window,Uint8Array});
  const result=await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{deferOcr:true});
  assert.deepEqual([...result.failedOcrPages],[1]);
  assert.equal(result.pages[1].extractionUncertain,false);
});

test("completed background drafts are digest-bound and atomically preserve native and manually reviewed content",async()=>{
  let source=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
  source=source.replace("async function getLectureStatus(lectureId) {","async function getLectureStatus(lectureId) { return readRecord();")
    .replace("async function indexExtractedPages(lectureId, pages, metadata, sourceSize) {","async function indexExtractedPages(lectureId, pages, metadata, sourceSize) { return saveRecord(pages,metadata,sourceSize);");
  const digest="a".repeat(64), good="النص الرقمي الأصلي يحفظ قيمة الضغط 12.5% دون تغيير.";
  const damaged="يقاس ضغط الدم الشري[موضع غير مقروء] خلال الدورة القلبية بقيمة 12.5%.";
  const correction="يقاس ضغط الدم الشرياني خلال الدورة القلبية بقيمة 12.5%.";
  let record={sourceDigest:digest,pageCount:4,pageTexts:[good,"",damaged,""],pageMethods:["text","text","text","text"],
    uncertainPages:[2,3,4],failedOcrPages:[2,3,4],indexedAt:"r1",sourceSize:123};
  let saved;
  const window={};
  new Script(source).runInNewContext({window,readRecord:()=>record,saveRecord:(pages,meta,size)=>{saved={pages,meta,size};return saved;}});
  const row=(page,text,pdfDigest=digest)=>({page,pdfDigest,state:"done",result:{status:"complete",text,warnings:[]}});
  await window.MedStepAIEngine.mergeRecoveredDrafts("L",[row(1,correction),row(2,correction),row(3,correction),row(4,correction,"wrong")]);
  assert.equal(saved.pages[0].text,good);
  assert.equal(saved.pages[1].text,correction);
  assert.equal(saved.pages[1].extractionUncertain,true);
  assert.equal(saved.pages[2].text,correction);
  assert.equal(saved.pages[3].text,"");
  assert.equal(saved.meta.expectedIndexedAt,"r1");
  assert.deepEqual([...saved.meta.nativePageTexts],record.pageTexts);
  assert.equal(window.MedStepAIEngine.chooseRecoveredText(damaged,row(3,correction.replace("12.5%","99%"))),damaged);
  record={...record,manuallyReviewed:true};saved=null;
  assert.equal(await window.MedStepAIEngine.mergeRecoveredDrafts("L",[row(2,correction)]),null);
  assert.equal(saved,null);
});

test("compact summaries compare RTL percentage prefixes without accepting a changed value",async()=>{
  for(const amount of ["12.5","15.2"]){
    const sources=lecture(1);
    sources[0].pages[0].text="النسبة في المثال العلمي %12.5 ضمن هذه المجموعة. "+"شرح علمي يوضح الملاحظات في الدراسة. ".repeat(12);
    const h=summaryHarness(()=> "[[page:1]]\n### المثال\nأساسي: تشير الملاحظات في المثال العلمي إلى نسبة "+amount+"% ضمن المجموعة المدروسة.\n[[MEDSTEP_END]]",{economy:true});
    const r=await h.summarize(sources);
    assert.match(h.requests[0].text,/12\.5%/);
    assert.equal(r.summarizedPageCount,amount==="12.5"?1:0);
  }
});

test("v2: compact summary can honor one short retry window and cancel during the delay",async()=>{
  let calls=0;
  const limited=()=>Object.assign(Error("quota"),{aiCode:"rate_limit",retryMs:10});
  const h=summaryHarness(()=>{
    if(++calls===1)throw limited();
    return "[[page:1]]\n### الفكرة\nأساسي: يتناول الموضوع تفاصيل العامل المرجعي وظروفه في الدراسة.\n[[MEDSTEP_END]]";
  },{economy:true,cooldown:()=>Date.now()+10});
  assert.equal((await h.summarize(lecture(1))).summarizedPageCount,1);
  assert.equal(calls,2);
  const ctrl=new AbortController();
  const interrupted=summaryHarness(()=>{throw limited();},{economy:true,cooldown:()=>{
    setTimeout(()=>ctrl.abort(),5);return Date.now()+1000;
  }});
  await assert.rejects(interrupted.summarize(lecture(1),ctrl.signal),{name:"AbortError"});
  assert.equal(interrupted.requests.length,1);
});

test("Thematic summaries put repeated OCR notes only in the footer and keep scientific cautions inline", () => {
  const context={window:{}};
  new Script(readFileSync(new URL("../../medstep-ai-lecture-view.js",import.meta.url),"utf8")).runInNewContext(context);
  const render=context.window.MedStepAILectureView.render;
  const warning="تنبيه: هذا ملخص للجزء المقروء من الصفحة فقط؛ استخراج النص غير مؤكد، راجع الأصل.";
  const detail="شرح علمي يجب أن يبقى ظاهراً. ".repeat(6);
  const html=render(["[[page:1]]",warning,"### المظهر","تنبيه: انتبه لاختلاف العينتين.","### التصنيف","تفصيل: "+detail,
    "[[page:2]]",warning,"### الخلاصة","تفسير شكل العينة"].join("\n"),{
    inline:String,escape:String,thematic:true,sourcePages:[1,2],withFigures:true,
    sourceFooter(notes,caution){assert.equal(caution,true);return "<footer>"+notes+"</footer>";}
  });
  const [body,footer]=html.split("<footer>");
  assert.doesNotMatch(body,/استخراج النص|<details|nuwa-reading-toc/);
  assert.ok(body.includes(detail.trim()));
  assert.match(body,/انتبه لاختلاف العينتين/);
  assert.match(body,/data-nuwa-pdf-page="1"/);
  assert.match(body,/data-nuwa-pdf-page="2"/);
  assert.equal(footer.split(warning).length,2);
  assert.match(footer,/ص 1، 2/);
  const failure="تنبيه: تعذّر تلخيص هذه الصفحات بالكامل: 1، 2.";
  assert.ok(render(failure,{inline:String,escape:String,thematic:true}).includes(failure));
});
