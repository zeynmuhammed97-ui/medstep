import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_AI_MODEL, DEFAULT_GROQ_MODEL, resolveAIProvider, runAI } from "../src/ai/provider.js";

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

test("provider adapter accepts an explicitly configured Cloudflare model", async () => {
  let selectedModel;
  const env = { AI_MODEL: "@cf/example/model", AI: { run: async (model) => { selectedModel = model; return {}; } } };
  await runAI(env, "quiz", { messages: [] });
  assert.equal(selectedModel, "@cf/example/model");
});

test("Groq is used when Cloudflare AI is not configured", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
  };
  try {
    const result = await runAI({ GROQ_API_KEY: "test-secret" }, "assistant", {
      messages: [{ role: "user", content: "test" }],
      max_completion_tokens: 100,
      temperature: 0.2,
      chat_template_kwargs: { enable_thinking: false }
    });
    assert.equal(result.choices[0].message.content, "ok");
    assert.equal(request.url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(request.options.headers.Authorization, "Bearer test-secret");
    assert.equal(request.body.model, DEFAULT_GROQ_MODEL);
    assert.equal(request.body.max_completion_tokens, 100);
    assert.equal("chat_template_kwargs" in request.body, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Groq fallback activates for exhausted Cloudflare neuron quota", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(JSON.stringify({ choices: [{ message: { content: "fallback answer" } }] }), { status: 200 });
  };
  try {
    const result = await runAI({
      AI: { run: async () => { throw new Error("4006: daily free allocation of neurons exhausted"); } },
      GROQ_API_KEY: "test-secret"
    }, "assistant", { messages: [] });
    assert.equal(calls, 1);
    assert.equal(result.choices[0].message.content, "fallback answer");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Groq fallback does not hide non-capacity Cloudflare errors", async () => {
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { calls += 1; return new Response("{}", { status: 200 }); };
  try {
    await assert.rejects(
      () => runAI({
        AI: { run: async () => { throw new Error("Invalid input payload"); } },
        GROQ_API_KEY: "test-secret"
      }, "assistant", { messages: [] }),
      /Invalid input payload/
    );
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provider adapter reports a stable unavailable-provider error", async () => {
  assert.equal(resolveAIProvider({}), null);
  await assert.rejects(() => runAI({}, "assistant", {}), error => error.code === "AI_PROVIDER_UNAVAILABLE");
});
