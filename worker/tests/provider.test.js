import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_AI_MODEL, resolveAIProvider, runAI } from "../src/ai/provider.js";

test("provider adapter preserves the existing Workers AI model by default", async () => {
  let calledWith;
  const env = { AI: { run: async (model, input) => { calledWith = { model, input }; return { response: "ok" }; } } };
  const input = { messages: [{ role: "user", content: "test" }] };
  const provider = resolveAIProvider(env);
  assert.equal(provider.name, "cloudflare-workers-ai");
  assert.equal(provider.model, DEFAULT_AI_MODEL);
  assert.deepEqual(await runAI(env, "assistant", input), { response: "ok" });
  assert.deepEqual(calledWith, { model: DEFAULT_AI_MODEL, input });
});

test("provider adapter accepts an explicitly configured model without changing task handlers", async () => {
  let selectedModel;
  const env = { AI_MODEL: "@cf/example/model", AI: { run: async (model) => { selectedModel = model; return {}; } } };
  await runAI(env, "quiz", { messages: [] });
  assert.equal(selectedModel, "@cf/example/model");
});

test("provider adapter reports a stable unavailable-provider error", async () => {
  assert.equal(resolveAIProvider({}), null);
  await assert.rejects(() => runAI({}, "assistant", {}), error => error.code === "AI_PROVIDER_UNAVAILABLE");
});
