import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const engineSource = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
const browserWindow = {};
let indexedChunks = [];
const fakeDatabase = {
  objectStoreNames: { contains: () => true },
  transaction: () => ({
    objectStore: () => ({
      index: () => ({
        getAll: () => {
          const request = {};
          queueMicrotask(() => {
            request.result = indexedChunks;
            if (request.onsuccess) request.onsuccess();
          });
          return request;
        }
      })
    })
  })
};
const fakeIndexedDB = {
  open: () => {
    const request = {};
    queueMicrotask(() => {
      request.result = fakeDatabase;
      if (request.onsuccess) request.onsuccess();
    });
    return request;
  }
};
browserWindow.indexedDB = fakeIndexedDB;
runInNewContext(engineSource, {
  window: browserWindow, console, Map, Set, Math, String, Number, Array, Object, RegExp,
  indexedDB: fakeIndexedDB, IDBKeyRange: { only: value => value }, queueMicrotask, TextEncoder
});

test("page-aware context splitting repeats page labels and preserves every source character", () => {
  const source = "— الصفحة 9 —\n" + "أ".repeat(4500) +
    "\n\n— الصفحة 10 —\n" + "ب".repeat(4500);
  const chunks = browserWindow.MedStepAIEngine.splitLectureContextByPages(source, 3000);
  assert.ok(chunks.length >= 4);
  assert.ok(chunks.some(chunk => chunk.includes("— الصفحة 9 —")));
  assert.ok(chunks.some(chunk => chunk.includes("متابعة الصفحة 9")));
  assert.ok(chunks.some(chunk => chunk.includes("— الصفحة 10 —")));
  assert.ok(chunks.some(chunk => chunk.includes("متابعة الصفحة 10")));
  const joinedContent = chunks.join("").replaceAll("متابعة الصفحة", "");
  assert.equal(joinedContent.match(/أ/g)?.length || 0, 4500);
  assert.equal(joinedContent.match(/ب/g)?.length || 0, 4500);
  assert.ok(chunks.every(chunk => new TextEncoder().encode(chunk).length <= 3000));
});

test("page range parser recognizes Arabic phrasing and Arabic-Indic digits", () => {
  const parse = browserWindow.MedStepAIEngine.parsePageRange;
  const first = parse("استخرج المصطلحات من الصفحات 9 إلى 36");
  assert.equal(first.from, 9);
  assert.equal(first.to, 36);
  assert.equal(first.count, 28);

  const second = parse("تابع من الصفحة ٩ حتى الصفحة ٣٦");
  assert.equal(second.from, 9);
  assert.equal(second.to, 36);

  const third = parse("من 9-36");
  assert.equal(third.from, 9);
  assert.equal(third.to, 36);

  assert.equal(parse("من الصفحة 12 إلى الصفحة 4"), null);
  assert.equal(parse("اشرح مفهوم التهوية"), null);
});

test("context assembly restores numeric chunk order within the same page", () => {
  const assembled = browserWindow.MedStepAIEngine.assembleLectureContext([
    { chunkId: "lecture:3:10", pageNumber: 3, text: "الجزء العاشر", relevanceScore: 0.8 },
    { chunkId: "lecture:3:2", pageNumber: 3, text: "الجزء الثاني", relevanceScore: 0.8 }
  ]);
  assert.deepEqual(Array.from(assembled.selected, item => item.chunkId), [
    "lecture:3:2", "lecture:3:10"
  ]);
  assert.ok(assembled.context.indexOf("الجزء الثاني") < assembled.context.indexOf("الجزء العاشر"));
});

test("offline medical concept expansion links Arabic terms with English equivalents", () => {
  const result = browserWindow.MedStepAIEngine.expandSemanticQuery("أعراض احتشاء عضلة القلب");
  const terms = result.terms.map(item => item.term);
  assert.ok(result.concepts.includes("myocardial-infarction"));
  assert.ok(terms.includes("myocardial"));
  assert.ok(terms.includes("infarction"));
  assert.ok(result.originalTerms.includes("احتشاء"));
});

test("semantic expansion keeps original query terms at full weight", () => {
  const result = browserWindow.MedStepAIEngine.expandSemanticQuery("ارتفاع ضغط الدم");
  const originals = result.terms.filter(item => !item.semantic);
  const expanded = result.terms.filter(item => item.semantic);
  assert.ok(originals.length > 0);
  assert.ok(originals.every(item => item.weight === 1));
  assert.ok(expanded.every(item => item.weight === 0.42));
  assert.ok(result.concepts.includes("hypertension"));
});

test("unrecognized queries do not receive invented semantic concepts", () => {
  const result = browserWindow.MedStepAIEngine.expandSemanticQuery("موضوع غير موجود في القاموس");
  assert.equal(result.concepts.length, 0);
  assert.ok(result.terms.every(item => !item.semantic));
});

test("relevance filtering rejects weak keyword coincidences", () => {
  const results = browserWindow.MedStepAIEngine.filterRelevantResults([
    { originalMatchCount: 1, queryCoverage: 0.1, semanticMatchCount: 0, score: 9 },
    { originalMatchCount: 2, queryCoverage: 0.4, semanticMatchCount: 0, score: 2 }
  ]);
  assert.equal(results.length, 1);
  assert.equal(results[0].queryCoverage, 0.4);
});

test("relevance filtering permits a supported semantic match with modest original coverage", () => {
  const results = browserWindow.MedStepAIEngine.filterRelevantResults([
    { originalMatchCount: 1, queryCoverage: 0.15, semanticMatchCount: 1, relevanceScore: 0.18 },
    { originalMatchCount: 1, queryCoverage: 0.1, semanticMatchCount: 2, relevanceScore: 0.16 }
  ]);
  assert.equal(results.length, 1);
  assert.equal(results[0].queryCoverage, 0.15);
});

test("relevance filtering ranks by query relevance before raw score and respects limit", () => {
  const results = browserWindow.MedStepAIEngine.filterRelevantResults([
    { originalMatchCount: 2, queryCoverage: 0.4, semanticMatchCount: 0, relevanceScore: 0.4, score: 10 },
    { originalMatchCount: 3, queryCoverage: 0.8, semanticMatchCount: 0, relevanceScore: 0.8, score: 1 }
  ], { limit: 1 });
  assert.equal(results.length, 1);
  assert.equal(results[0].queryCoverage, 0.8);
});

test("relevance filtering rejects results without original query support", () => {
  const results = browserWindow.MedStepAIEngine.filterRelevantResults([
    { originalMatchCount: 0, queryCoverage: 0, semanticMatchCount: 4, score: 10 }
  ]);
  assert.equal(results.length, 0);
});

test("real lecture search retrieves English passages for Arabic medical concepts", async () => {
  indexedChunks = [
    { id: "en-1", lectureId: "demo", pageNumber: 4, text: "Myocardial infarction is a condition caused by reduced blood flow to the heart muscle." },
    { id: "ar-2", lectureId: "demo", pageNumber: 7, text: "ارتفاع ضغط الدم حالة مزمنة تحتاج إلى متابعة منتظمة." },
    { id: "noise", lectureId: "demo", pageNumber: 9, text: "تتكون الكلية من وحدات وظيفية تسمى النيفرون." }
  ];
  const raw = await browserWindow.MedStepAIEngine.searchLecture("demo", "احتشاء عضلة القلب", { limit: 10 });
  const selected = browserWindow.MedStepAIEngine.filterRelevantResults(raw, { limit: 5 });
  assert.ok(raw.some(item => item.pageNumber === 4 && item.semanticMatchCount >= 2 &&
    item.matchedConcepts.includes("myocardial-infarction")));
  assert.ok(selected.some(item => item.pageNumber === 4));
  assert.ok(!selected.some(item => item.pageNumber === 9));
});

test("real lecture search does not return unrelated chunks for an unknown query", async () => {
  indexedChunks = [
    { id: "a", lectureId: "demo", pageNumber: 1, text: "The cardiovascular system transports blood around the body." },
    { id: "b", lectureId: "demo", pageNumber: 2, text: "The renal system filters blood and produces urine." }
  ];
  const raw = await browserWindow.MedStepAIEngine.searchLecture("demo", "موضوع غير معروف إطلاقاً", { limit: 10 });
  const selected = browserWindow.MedStepAIEngine.filterRelevantResults(raw);
  assert.equal(selected.length, 0);
});

test("real lecture search removes isolated word matches but keeps the complete explanation", async () => {
  indexedChunks = [
    { id: "weak", lectureId: "demo", pageNumber: 1, text: "تظهر أعراض عامة في أمراض متعددة دون تحديد مرض بعينه." },
    { id: "strong", lectureId: "demo", pageNumber: 3, text: "تشمل أعراض احتشاء عضلة القلب ألماً وضغطاً في الصدر وقد يمتد إلى الذراع والفك." }
  ];
  const raw = await browserWindow.MedStepAIEngine.searchLecture("demo", "أعراض احتشاء عضلة القلب", { limit: 10 });
  const selected = browserWindow.MedStepAIEngine.filterRelevantResults(raw, { limit: 5 });
  assert.ok(selected.some(item => item.pageNumber === 3), "the explanatory passage should remain");
  assert.ok(!selected.some(item => item.pageNumber === 1), "the isolated keyword match should be removed");
});

test("context assembly combines relevant chunks from multiple pages and preserves citations", () => {
  const assembled = browserWindow.MedStepAIEngine.assembleLectureContext([
    { chunkId: "demo:5:1", pageNumber: 5, text: "تبدأ الآلية بتغيرات في الأوعية.", relevanceScore: 0.8, score: 4 },
    { chunkId: "demo:2:0", pageNumber: 2, text: "تشرح الفقرة العامل المسبب.", relevanceScore: 0.9, score: 5 },
    { chunkId: "demo:5:1", pageNumber: 5, text: "نسخة مكررة لا يجب إضافتها.", relevanceScore: 0.7, score: 3 },
    { chunkId: "demo:8:0", pageNumber: 8, text: "توضح الفقرة النتيجة السريرية.", relevanceScore: 0.6, score: 2 }
  ]);
  assert.equal(assembled.chunkCount, 3);
  assert.deepEqual(Array.from(assembled.sourcePages), [2, 5, 8]);
  assert.deepEqual(Array.from(assembled.sources, item => item.chunkId), ["demo:2:0", "demo:5:1", "demo:8:0"]);
  assert.ok(assembled.context.indexOf("العامل المسبب") < assembled.context.indexOf("تغيرات في الأوعية"));
  assert.ok(assembled.context.includes("الصفحة 8"));
});

test("context assembly respects chunk and character budgets without losing page references", () => {
  const assembled = browserWindow.MedStepAIEngine.assembleLectureContext([
    { chunkId: "demo:1:0", pageNumber: 1, text: "A".repeat(700), relevanceScore: 0.9 },
    { chunkId: "demo:2:0", pageNumber: 2, text: "B".repeat(700), relevanceScore: 0.8 },
    { chunkId: "demo:3:0", pageNumber: 3, text: "C".repeat(700), relevanceScore: 0.7 }
  ], { maxChunks: 2, maxChars: 1500 });
  assert.equal(assembled.chunkCount, 2);
  assert.deepEqual(Array.from(assembled.sourcePages), [1, 2]);
  assert.ok(assembled.context.length <= 1500);
  assert.equal(assembled.sources.length, 2);
});

test("compound questions are split at explicit request transitions, not every conjunction", () => {
  const parts = browserWindow.MedStepAIEngine.splitCompoundQuery("اشرح أسباب فقر الدم وكيف يتم تشخيص فقر الدم وما طرق الوقاية من فقر الدم");
  assert.deepEqual(Array.from(parts), [
    "اشرح أسباب فقر الدم",
    "يتم تشخيص فقر الدم",
    "طرق الوقاية من فقر الدم"
  ]);
});

test("compound lecture search retrieves evidence for separate parts and records their page sources", async () => {
  indexedChunks = [
    { id: "cause", lectureId: "demo", pageNumber: 2, text: "من أسباب فقر الدم نقص الحديد وسوء التغذية." },
    { id: "diagnosis", lectureId: "demo", pageNumber: 6, text: "يتم تشخيص فقر الدم عبر تعداد الدم الكامل وقياس الهيموغلوبين." },
    { id: "prevention", lectureId: "demo", pageNumber: 9, text: "للوقاية من فقر الدم ينصح بتناول غذاء متوازن غني بالحديد." },
    { id: "noise", lectureId: "demo", pageNumber: 12, text: "تشرح هذه الفقرة آلية انقباض العضلات الهيكلية." }
  ];
  const query = "اشرح أسباب فقر الدم وكيف يتم تشخيص فقر الدم وما طرق الوقاية من فقر الدم";
  const raw = await browserWindow.MedStepAIEngine.searchLectureByParts("demo", query, { limit: 12, perPartLimit: 4 });
  const selected = browserWindow.MedStepAIEngine.filterRelevantResults(raw, { limit: 12 });
  const assembled = browserWindow.MedStepAIEngine.assembleLectureContext(selected, { maxChunks: 6, maxChars: 5000 });
  assert.ok(selected.some(item => item.pageNumber === 2), "cause evidence should be retrieved");
  assert.ok(selected.some(item => item.pageNumber === 6), "diagnosis evidence should be retrieved");
  assert.ok(selected.some(item => item.pageNumber === 9), "prevention evidence should be retrieved");
  const preventionEvidence = selected.find(item => item.pageNumber === 9);
  assert.ok(preventionEvidence.matchedQueryParts.some(part => part.text === "طرق الوقاية من فقر الدم"));
  const preventionPartMetrics = preventionEvidence.matchedQueryParts.find(part => part.text === "طرق الوقاية من فقر الدم");
  assert.ok(Number(preventionPartMetrics.originalMatchCount) >= 2);
  assert.ok(Number(preventionPartMetrics.queryCoverage) >= 0.35);
  assert.ok(Number(preventionPartMetrics.relevanceScore) > 0);
  assert.deepEqual(Array.from(assembled.sourcePages), [2, 6, 9]);
  assert.ok(assembled.context.includes("أسباب فقر الدم"));
  assert.ok(assembled.context.includes("يتم تشخيص فقر الدم"));
  assert.ok(assembled.context.includes("طرق الوقاية من فقر الدم"));
  assert.ok(!assembled.sourcePages.includes(12));
});


 
test("evidence coverage marks every compound part covered when each has matching retrieved support", () => {
  const coverage = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح أسباب فقر الدم وكيف يتم تشخيص فقر الدم وما طرق الوقاية من فقر الدم", [
    { pageNumber: 2, text: "أسباب فقر الدم", originalMatchCount: 3, queryCoverage: 0.75, relevanceScore: 0.8, matchedQueryParts: [{ index: 1, text: "الأسباب" }] },
    { pageNumber: 6, text: "تشخيص فقر الدم", originalMatchCount: 3, queryCoverage: 0.7, relevanceScore: 0.75, matchedQueryParts: [{ index: 2, text: "التشخيص" }] },
    { pageNumber: 9, text: "الوقاية من فقر الدم", originalMatchCount: 3, queryCoverage: 0.8, relevanceScore: 0.85, matchedQueryParts: [{ index: 3, text: "الوقاية" }] }
  ]);
  assert.equal(coverage.isComplete, true);
  assert.equal(coverage.coveredParts, 3);
  assert.deepEqual(Array.from(coverage.parts, part => part.pages[0]), [2, 6, 9]);
  assert.equal(coverage.missingParts.length, 0);
});

test("evidence coverage identifies the exact missing part when retrieval is partial", () => {
  const coverage = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح أسباب فقر الدم وكيف يتم تشخيص فقر الدم وما طرق الوقاية من فقر الدم", [
    { pageNumber: 2, text: "أسباب فقر الدم", originalMatchCount: 3, queryCoverage: 0.75, relevanceScore: 0.8, matchedQueryParts: [{ index: 1, text: "الأسباب" }] },
    { pageNumber: 6, text: "تشخيص فقر الدم", originalMatchCount: 3, queryCoverage: 0.7, relevanceScore: 0.75, matchedQueryParts: [{ index: 2, text: "التشخيص" }] }
  ]);
  assert.equal(coverage.isComplete, false);
  assert.equal(coverage.coveredParts, 2);
  assert.equal(coverage.missingParts.length, 1);
  assert.match(coverage.missingParts[0].text, /الوقاية/);
});

test("evidence coverage reports no support for empty or unrelated retrieval", () => {
  const coverage = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح أسباب موضوع غير معروف", []);
  assert.equal(coverage.isComplete, false);
  assert.equal(coverage.coveredParts, 0);
  assert.equal(coverage.missingParts.length, coverage.totalParts);
});

test("single-part question keeps its normal evidence coverage behavior", () => {
  const covered = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح فقر الدم", [{ pageNumber: 4, text: "تعريف فقر الدم", originalMatchCount: 2, queryCoverage: 0.67 }]);
  const weak = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح فقر الدم", [{ pageNumber: 5, text: "ذكر كلمة الدم فقط", originalMatchCount: 1, queryCoverage: 0.1 }]);
  const empty = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح فقر الدم", []);
  assert.equal(covered.isComplete, true);
  assert.equal(covered.totalParts, 1);
  assert.equal(weak.isComplete, false, "weak keyword overlap must not count as evidence");
  assert.equal(empty.isComplete, false);
});




test("evidence coverage rejects a high-looking ratio based on only one matched term in a multi-term query", () => {
  const coverage = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح أسباب فقر الدم", [
    { pageNumber: 5, text: "ذكر فقر الدم دون شرح الأسباب", originalMatchCount: 1, queryCoverage: 0.5, relevanceScore: 0.5 }
  ]);
  assert.equal(coverage.isComplete, false);
  assert.equal(coverage.coveredParts, 0);
  assert.equal(coverage.parts[0].evidenceQuality, "weak");
});

test("evidence coverage accepts near-exact support for a genuinely single-term query", () => {
  const coverage = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("السكري", [
    { pageNumber: 7, text: "السكري اضطراب استقلابي مزمن", originalMatchCount: 1, queryCoverage: 1, relevanceScore: 1 }
  ]);
  assert.equal(coverage.isComplete, true);
  assert.equal(coverage.parts[0].evidenceQuality, "strong");
});

test("evidence coverage rejects weak keyword coincidence and accepts strong cross-language concept support", () => {
  const weak = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح أسباب فقر الدم", [
    { pageNumber: 3, text: "قائمة مصطلحات فيها كلمة الدم فقط", originalMatchCount: 1, queryCoverage: 0.12, relevanceScore: 0.12 }
  ]);
  assert.equal(weak.coveredParts, 0);
  assert.equal(weak.isComplete, false);
  const semantic = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح احتشاء عضلة القلب", [
    { pageNumber: 8, text: "Myocardial infarction occurs when blood flow to heart muscle is reduced.", originalMatchCount: 0, queryCoverage: 0, semanticMatchCount: 3, matchedConcepts: ["myocardial-infarction"] }
  ]);
  assert.equal(semantic.isComplete, true);
  assert.deepEqual(Array.from(semantic.parts[0].pages), [8]);
});


test("compound evidence is evaluated with per-part metrics instead of merged maximum scores", () => {
  const coverage = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage(
    "اشرح أسباب فقر الدم وكيف يتم تشخيص فقر الدم وما طرق الوقاية من فقر الدم",
    [{
      pageNumber: 4,
      text: "مقطع تجميعي",
      // Legacy aggregate fields are deliberately strong; the second part's
      // own search metrics must take precedence over these merged values.
      originalMatchCount: 4,
      queryCoverage: 0.9,
      relevanceScore: 0.95,
      matchedQueryParts: [
        { index: 1, text: "الأسباب", originalMatchCount: 3, queryCoverage: 0.75, relevanceScore: 0.8 },
        { index: 2, text: "التشخيص", originalMatchCount: 1, queryCoverage: 0.2, relevanceScore: 0.2 }
      ]
    }]
  );
  assert.equal(coverage.parts[0].covered, true);
  assert.equal(coverage.parts[1].covered, false);
  assert.equal(coverage.parts[1].weakEvidenceCount, 1);
  assert.equal(coverage.parts[1].confidence, "weak");
  assert.equal(coverage.weakParts.length, 1);
  assert.equal(coverage.weakParts[0].index, 2);
  assert.equal(coverage.parts[2].confidence, "none");
  assert.equal(coverage.isComplete, false);
});

test("per-part semantic evidence requires a known concept and multiple semantic matches", () => {
  const query = "اشرح أسباب فقر الدم وكيف يتم تشخيص فقر الدم";
  const weak = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage(query, [{
    pageNumber: 3,
    text: "heart-related terms",
    matchedQueryParts: [
      { index: 1, text: "الأسباب", semanticMatchCount: 3 },
      { index: 2, text: "التشخيص", originalMatchCount: 3, queryCoverage: 0.8, relevanceScore: 0.8 }
    ]
  }]);
  const strong = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage(query, [{
    pageNumber: 8,
    text: "Myocardial infarction reduces blood flow to the heart muscle.",
    matchedQueryParts: [
      { index: 1, text: "الأسباب", originalMatchCount: 0, queryCoverage: 0, relevanceScore: 0, semanticMatchCount: 3, matchedConcepts: ["myocardial-infarction"] },
      { index: 2, text: "التشخيص", originalMatchCount: 3, queryCoverage: 0.8, relevanceScore: 0.8 }
    ]
  }]);
  assert.equal(weak.parts[0].covered, false);
  assert.equal(strong.parts[0].covered, true);
  assert.deepEqual(Array.from(strong.parts[0].pages), [8]);
});

test("evidence report distinguishes weak retrieved passages from missing passages", () => {
  const coverage = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح أسباب فقر الدم", [{
    pageNumber: 11,
    text: "ذكر فقر الدم ضمن قائمة أمراض فقط",
    originalMatchCount: 1,
    queryCoverage: 0.2,
    relevanceScore: 0.2
  }]);
  assert.equal(coverage.isComplete, false);
  assert.equal(coverage.missingParts.length, 1);
  assert.equal(coverage.weakParts.length, 1);
  assert.deepEqual(Array.from(coverage.parts[0].weakPages), [11]);
});


test("context assembly preserves single-question evidence metrics for the coverage evaluator", () => {
  const strong = browserWindow.MedStepAIEngine.assembleLectureContext([{
    chunkId: "single:4:0",
    pageNumber: 4,
    text: "يُعرّف فقر الدم بأنه انخفاض تركيز الهيموغلوبين، وقد ينتج عن نقص الحديد.",
    originalMatchCount: 3,
    queryCoverage: 0.75,
    relevanceScore: 0.8,
    score: 2.4
  }]);
  const weak = browserWindow.MedStepAIEngine.assembleLectureContext([{
    chunkId: "single:5:0",
    pageNumber: 5,
    text: "ترد كلمة الدم ضمن قائمة مصطلحات دون شرح فقر الدم.",
    originalMatchCount: 1,
    queryCoverage: 0.1,
    relevanceScore: 0.1,
    score: 0.2
  }]);
  const strongReport = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح فقر الدم", strong.selected);
  const weakReport = browserWindow.MedStepAIEngine.evaluateEvidenceCoverage("اشرح فقر الدم", weak.selected);
  assert.equal(strongReport.isComplete, true);
  assert.deepEqual(Array.from(strongReport.parts[0].pages), [4]);
  assert.equal(weakReport.isComplete, false);
  assert.deepEqual(Array.from(weakReport.parts[0].weakPages), [5]);
});

test("context assembly keeps per-part evidence metrics and original page citations", () => {
  const assembled = browserWindow.MedStepAIEngine.assembleLectureContext([{
    chunkId: "compound:6:1",
    pageNumber: 6,
    text: "يتم تشخيص فقر الدم عبر تعداد الدم الكامل.",
    originalMatchCount: 3,
    queryCoverage: 0.8,
    relevanceScore: 0.9,
    matchedQueryParts: [{
      index: 2,
      text: "يتم تشخيص فقر الدم",
      originalMatchCount: 3,
      queryCoverage: 0.8,
      relevanceScore: 0.9
    }]
  }]);
  assert.equal(assembled.selected[0].matchedQueryParts[0].originalMatchCount, 3);
  assert.equal(assembled.selected[0].pageNumber, 6);
  assert.deepEqual(Array.from(assembled.sourcePages), [6]);
});

test("explicit disjoint Arabic page lists keep only requested pages", () => {
  const parse = browserWindow.MedStepAIEngine.parsePageRange;
  const result = parse("اشرح الصفحات ٢ و٤ و٦ و٨");
  assert.equal(result.count, 4);
  assert.deepEqual(Array.from(result.pages), [2, 4, 6, 8]);
  assert.deepEqual(Array.from(parse("صفحات ٨، ٢، ٨").pages), [2, 8]);
  assert.equal(parse("صفحات ٠ و٢"), null);
  assert.equal(parse("صفحات ٢ و٣ و٤").pages, undefined);
});

function coverageCandidate(n, part, score = 1, uncertain = false, size = 30) {
  const metrics = { originalMatchCount: 3, queryCoverage: 0.9, relevanceScore: score };
  return { chunkId: "sample:" + n + ":0", pageNumber: n, text: "X".repeat(size),
    ...metrics, score, extractionUncertain: uncertain,
    matchedQueryParts: [{ index: part, text: "جزء " + part, ...metrics }] };
}

test("multi-part evidence reserves space for each part despite high ranked duplicates", () => {
  const engine = browserWindow.MedStepAIEngine;
  const matches = [coverageCandidate(1,1,1), coverageCandidate(2,1,.99), coverageCandidate(3,1,.98),
    coverageCandidate(4,2,.8), coverageCandidate(5,3,.7)];
  const filtered = engine.filterRelevantResults(matches, { limit: 3 });
  assert.deepEqual(Array.from(filtered, x => x.pageNumber), [1,4,5]);
  const assembled = engine.assembleLectureContext(matches, { maxChunks: 3 });
  assert.deepEqual(Array.from(assembled.sourcePages), [1,4,5]);
  assert.match(assembled.context, /—\nX/);
  assert.ok(!assembled.context.includes("\\n"));
});

test("oversized evidence does not falsely reserve a covered question part", () => {
  const engine = browserWindow.MedStepAIEngine;
  const matches = [coverageCandidate(1,1,1,false,1500), coverageCandidate(2,1,.95),
    coverageCandidate(3,2,.8)];
  const assembled = engine.assembleLectureContext(matches, { maxChunks: 2, maxChars: 500 });
  assert.deepEqual(Array.from(assembled.sourcePages), [2,3]);
  assert.ok(assembled.context.length <= 500);
});

test("uncertain OCR evidence cannot establish strong coverage", () => {
  const engine = browserWindow.MedStepAIEngine;
  const uncertain = coverageCandidate(8,1,1,true);
  assert.equal(engine.hasStrongEvidence(uncertain, uncertain.matchedQueryParts[0]), false);
  const coverage = engine.evaluateEvidenceCoverage("اشرح فقر الدم", [uncertain]);
  assert.equal(coverage.isComplete, false);
  assert.deepEqual(Array.from(coverage.parts[0].weakPages), [8]);
  assert.match(engine.assembleLectureContext([uncertain]).context, /قراءة غير مؤكدة/);
});

test("lecture follow-up shorthand selects only the numbered pages from the reported student request", () => {
  const engine=browserWindow.MedStepAIEngine;
  const range=engine.parsePageRange("تمام اشرح ٢ و ٤ و٦ و٧");
  assert.equal(range.count,4);
  assert.deepEqual(Array.from(engine.parsePageRange("تمام،اشرح ٢ و٤ و٦ و٧").pages),[2,4,6,7]);
  assert.deepEqual(Array.from(range.pages),[2,4,6,7]);
  assert.deepEqual(Array.from(engine.parsePageRange("طيب لخص ۲، و۴، ۷").pages),[2,4,7]);
  assert.equal(engine.parsePageRange("اشرحلي ٣").from,3);
  assert.equal(engine.parsePageRange("اشرح ٢ إلى ٤").count,3);
  assert.equal(engine.parsePageRange("اشرح 2 mg و4 mg"),null);
  assert.equal(engine.hasShorthandPageSelection("اشرح ٠ و٢"),true);
  assert.equal(engine.parsePageRange("اشرح ٠ و٢"),null);
  assert.equal(engine.hasShorthandPageSelection("اشرح 2 mg و4 mg"),false);
});

test("cleaned page snapshots rank scientific content without using stale chunks or mutating the source",async()=>{
  const engine=browserWindow.MedStepAIEngine;
  const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
  const cleaner=runInNewContext(app.slice(app.indexOf("function medStepStudyText("),app.indexOf("function medStepStudyPages("))+"\nmedStepStudyText",{});
  const pages=["جامعة إدلب\nكلية الطب البشري\nإعداد فريق التفريغ","تتكون الريبوسومات من RNA وبروتينات. تصنع الريبوسومات البروتينات.","[علامة مائية: مكتبة الأمل] النوية تساعد في تكوين الريبوسومات."];
  indexedChunks=[{id:"stale",lectureId:"clean-demo",pageNumber:1,text:"الريبوسومات محتوى قديم"}];
  const options={pageTexts:pages,pageCount:3,cleanText:cleaner,limit:10};
  const hits=await engine.searchLecture("clean-demo","عرف الريبوسومات",options);
  assert.ok(hits.some(item=>item.pageNumber===2));assert.ok(!hits.some(item=>item.pageNumber===1));
  assert.doesNotMatch(hits.map(x=>x.text).join(" "),/جامعة إدلب|علامة مائية|محتوى قديم/);
  assert.match(pages[0],/جامعة إدلب/);assert.match(pages[2],/علامة مائية/);
  assert.equal((await engine.searchLecture("clean-demo","جامعة إدلب",options)).length,0);
});

test("same-length changes invalidate the page-snapshot cache instead of retrieving stale facts",async()=>{
  const engine=browserWindow.MedStepAIEngine;
  const opts={pageCount:1,pageTexts:["alpha lorem ipsum"]};
  assert.equal((await engine.searchLecture("same-length","alpha",opts)).length,1);
  assert.equal((await engine.searchLecture("same-length","alpha",{...opts,pageTexts:["omega lorem ipsum"]})).length,0);
  assert.equal((await engine.searchLecture("same-length","omega",{...opts,pageTexts:["omega lorem ipsum"]}))[0].text,"omega lorem ipsum");
});

test("precise definitions use fewer whole chunks while retaining strong evidence; comparisons keep the normal budget",()=>{
  const engine=browserWindow.MedStepAIEngine;
  const hits=Array.from({length:6},(_,i)=>({lectureId:"bio",chunkId:"bio:"+(i+1)+":0",pageNumber:i+1,text:"الخلية "+("معلومات دراسية عن الخلية. ".repeat(35)),originalMatchCount:1,queryCoverage:1,relevanceScore:1,score:10-i}));
  const normal=engine.assembleStudyQuestionContext(hits,"عرف الخلية",{compact:false});
  const compact=engine.assembleStudyQuestionContext(hits,"عرف الخلية",{compact:true});
  assert.equal(normal.chunkCount,6);assert.equal(compact.chunkCount,3);
  assert.ok(compact.context.length<normal.context.length*.6);
  assert.equal(engine.evaluateEvidenceCoverage("عرف الخلية",compact.selected).isComplete,true);
  assert.equal(engine.assembleStudyQuestionContext(hits,"قارن الخلية النباتية والحيوانية",{compact:true}).chunkCount,6);
  assert.equal(engine.assembleStudyQuestionContext(hits,"ما هو تعريف الخلية بالتفصيل",{compact:true}).chunkCount,6);
  assert.equal(engine.assembleStudyQuestionContext(hits.map(x=>({...x,extractionUncertain:true})),"عرف الخلية",{compact:true}).chunkCount,6);
});

test("UTF-8 wire budget excludes a complete oversized result rather than advertising unsent evidence",()=>{
  const engine=browserWindow.MedStepAIEngine;
  const hits=[{chunkId:"bio:1:0",pageNumber:1,text:"ع".repeat(900),score:10},
    {chunkId:"bio:2:0",pageNumber:2,text:"د".repeat(90)+"\n",score:9}];
  const assembled=engine.assembleLectureContext(hits,{maxChars:5000,maxBytes:700,maxChunks:6});
  assert.deepEqual(Array.from(assembled.sourcePages),[2]);
  assert.ok(new TextEncoder().encode(JSON.stringify(assembled.context)).length-2<=700);
});

test("Arabic dual forms identify source pages independently of output length",()=>{
  const engine=browserWindow.MedStepAIEngine;
  const scope=engine.summaryPageScope("لخص الصفحتين 32 و33 معاً حسب الموضوع، وادمج الأفكار المتكررة مرة واحدة فقط.");
  assert.equal(scope.range.from,32);assert.equal(scope.range.to,33);
  assert.deepEqual([...engine.parsePageRange("اشرح الصفحتين ٢ و٤").pages],[2,4]);
  assert.equal(engine.summaryPageScope("لخص المحاضرة في صفحتين").outputPages,2);
  assert.equal(engine.summaryPageScope("لخص في صفحتين ٣ و٥").outputPages,null);
  assert.equal(engine.parsePageRange("الصفحتان ۵ و ۶").count,2);
});
