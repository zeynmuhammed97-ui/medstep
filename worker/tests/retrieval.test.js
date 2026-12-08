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
  indexedDB: fakeIndexedDB, IDBKeyRange: { only: value => value }, queueMicrotask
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
    { id: "weak", lectureId: "demo", pageNumber: 1, text: "تظهر أعراض عامة في أمراض متعددة ولا يشرح هذا المقطع احتشاء القلب." },
    { id: "strong", lectureId: "demo", pageNumber: 3, text: "تشمل أعراض احتشاء عضلة القلب ألماً وضغطاً في الصدر وقد يمتد إلى الذراع والفك." }
  ];
  const raw = await browserWindow.MedStepAIEngine.searchLecture("demo", "أعراض احتشاء عضلة القلب", { limit: 10 });
  const selected = browserWindow.MedStepAIEngine.filterRelevantResults(raw, { limit: 5 });
  assert.ok(selected.some(item => item.pageNumber === 3), "the explanatory passage should remain");
  assert.ok(!selected.some(item => item.pageNumber === 1), "the isolated keyword match should be removed");
});
