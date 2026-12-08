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
