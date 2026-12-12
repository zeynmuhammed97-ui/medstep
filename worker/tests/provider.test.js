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


test("Gemini is the first fallback after Cloudflare quota exhaustion", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: "Gemini answer" }] }, finishReason: "STOP" }]
    }), { status: 200 });
  };
  try {
    const result = await runAI({
      AI: { run: async () => { throw new Error("4006: daily free allocation exhausted"); } },
      GEMINI_API_KEY: "gemini-test-key"
    }, "assistant", {
      messages: [
        { role: "system", content: "Follow the source." },
        { role: "user", content: "Summarize this lecture." }
      ],
      max_completion_tokens: 1200,
      temperature: 0.2
    });
    assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
    assert.equal(request.options.headers["x-goog-api-key"], "gemini-test-key");
    assert.equal(request.body.systemInstruction.parts[0].text, "Follow the source.");
    assert.equal(request.body.contents[0].role, "user");
    assert.equal(request.body.generationConfig.maxOutputTokens, 1200);
    assert.equal(result.choices[0].message.content, "Gemini answer");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("OpenRouter free router is tried when Gemini is unavailable", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    if (url.includes("generativelanguage.googleapis.com")) {
      return new Response(JSON.stringify({ error: { message: "quota exceeded" } }), { status: 429 });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: "OpenRouter answer" } }] }), { status: 200 });
  };
  try {
    const result = await runAI({
      AI: { run: async () => { throw new Error("4006: daily free allocation exhausted"); } },
      GEMINI_API_KEY: "gemini-test-key",
      OPENROUTER_API_KEY: "openrouter-test-key"
    }, "assistant", { messages: [{ role: "user", content: "test" }], max_completion_tokens: 400 });
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(calls[1].body.model, "openrouter/free");
    assert.equal(calls[1].body.max_tokens, 400);
    assert.equal(result.choices[0].message.content, "OpenRouter answer");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini authentication failure advances to OpenRouter instead of stopping", async () => {
  const originalFetch = globalThis.fetch;
  let openRouterCalled = false;
  globalThis.fetch = async (url) => {
    if (url.includes("generativelanguage.googleapis.com")) {
      return new Response(JSON.stringify({ error: { message: "invalid API key" } }), { status: 401 });
    }
    openRouterCalled = true;
    return new Response(JSON.stringify({ choices: [{ message: { content: "backup" } }] }), { status: 200 });
  };
  try {
    const result = await runAI({
      GEMINI_API_KEY: "invalid-key",
      OPENROUTER_API_KEY: "valid-test-key"
    }, "assistant", { messages: [{ role: "user", content: "test" }] });
    assert.equal(openRouterCalled, true);
    assert.equal(result.choices[0].message.content, "backup");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
