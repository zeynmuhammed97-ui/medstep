import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const engineSource = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
const browserWindow = {};
runInNewContext(engineSource, { window: browserWindow, console, Map, Set, Math, String, Number, Array, Object, RegExp });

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
