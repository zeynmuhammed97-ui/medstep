import test from "node:test";
import assert from "node:assert/strict";
import { runStudyGenerator, COMPARE_MODEL, withModelDeadline } from "../../auth-preview/study-model-pool.mjs";
import { DEFAULT_AI_MODEL } from "../src/ai/provider.js";

const audit = {
  question: "مراجعة علمية مستقلة: راجع كل صفحة. اختم بـ [[MEDSTEP_END]].",
  context: "— الصفحة 1 —\nشرح الخلايا ونشاطها."
};
const valid = "[[page:1]]\nشرح الخلايا ونشاطها.\n[[verified:1]]\n[[MEDSTEP_END]]";
function run(body, bind) {
  return runStudyGenerator("assistant", new TextEncoder().encode(JSON.stringify(body)), {AI: {run:bind}});
}
test("audit prefers a second existing model and rejects a missing verification marker", async () => {
  const models=[];
  const response=await run(audit, async model => {
    models.push(model);
    return {response: model === COMPARE_MODEL ? valid.replace("\n[[verified:1]]","") : valid};
  });
  assert.deepEqual(models,[COMPARE_MODEL,DEFAULT_AI_MODEL]);
  assert.equal(response.headers.get("X-MedStep-AI-Model"),DEFAULT_AI_MODEL);
  assert.match((await response.json()).answer,/\[\[verified:1\]\]/);
});
test("audit retains a useful explicitly unverified draft if neither model certifies it", async () => {
  const response=await run(audit,async()=>({response:valid.replace("\n[[verified:1]]","")}));
  assert.equal(response.ok,true);
  assert.doesNotMatch((await response.json()).answer,/\[\[verified:1\]\]/);
});
test("a retired model switches to the configured alternate rather than failing the task", async () => {
  const models=[];
  const response=await run(audit,async model=>{
    models.push(model);
    if(model===COMPARE_MODEL)throw new Error("model not found");
    return {response:valid};
  });
  assert.deepEqual(models,[COMPARE_MODEL,DEFAULT_AI_MODEL]);
  assert.equal(response.ok,true);
});

test("provider deadline releases the caller when a model never finishes", async () => {
  await assert.rejects(withModelDeadline(() => new Promise(() => {}), 20), error => error.code === "MODEL_DEADLINE");
  assert.equal(await withModelDeadline(() => Promise.resolve("alternate result"), 100), "alternate result");
});
