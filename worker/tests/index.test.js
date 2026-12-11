import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { classifyAssistantTasks, buildAssistantMessages, normalizeAssistantRequest } from "../src/assistant/router.js";

function makeRequest(path, { method = "POST", body, headers = {} } = {}) {
  return new Request("https://medstep-worker.test" + path, {
    method,
    headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}


test("medical term extraction is classified as extraction, not question generation", () => {
  const question = "استخرج أهم 5 مصطلحات طبية من المحاضرة، واكتب تعريفاً مختصراً لكل مصطلح.";
  const intent = classifyAssistantTasks(question);
  assert.deepEqual(intent.tasks, ["extract"]);
  assert.equal(intent.tasks.includes("questions"), false);
});

test("term extraction instructions preserve the requested output type", () => {
  const input = normalizeAssistantRequest({
    question: "استخرج أهم 5 مصطلحات طبية من المحاضرة، واكتب تعريفاً مختصراً لكل مصطلح.",
    context: "خثرة: كتلة من الدم المتخثر داخل وعاء دموي."
  });
  const messages = buildAssistantMessages(input);
  const userMessage = messages.at(-1).content;
  const systemMessage = messages[0].content;
  assert.match(userMessage, /استخراج نقاط ومعلومات/);
  assert.match(systemMessage, /لا تحوّل طلب استخراج المصطلحات إلى أسئلة/);
});

async function readJson(response) {
  return response.json();
}

test("GET / reports the worker as ready", async () => {
  const response = await worker.fetch(makeRequest("/", { method: "GET" }), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await readJson(response), {
    success: true,
    service: "MedStep Quiz Generator",
    status: "ready"
  });
});

test("OPTIONS returns CORS headers without invoking AI", async () => {
  const response = await worker.fetch(makeRequest("/assistant", { method: "OPTIONS" }), {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(response.headers.get("Access-Control-Allow-Methods"), "POST, OPTIONS, GET");
});

test("assistant rejects an empty question before calling AI", async () => {
  let called = false;
  const response = await worker.fetch(makeRequest("/assistant", {
    body: { question: "   " }
  }), { AI: { run: async () => { called = true; } } });

  assert.equal(response.status, 400);
  assert.equal((await readJson(response)).success, false);
  assert.equal(called, false);
});

test("assistant reports an unavailable AI binding", async () => {
  const response = await worker.fetch(makeRequest("/assistant", {
    body: { question: "اشرح الانقسام الخلوي" }
  }), {});

  assert.equal(response.status, 503);
  assert.equal((await readJson(response)).success, false);
});

test("assistant sends bounded history and the current study context to AI", async () => {
  let capturedModel;
  let capturedInput;
  const history = Array.from({ length: 10 }, (_, index) => ({
    role: index % 2 ? "assistant" : "user",
    content: "رسالة " + index
  }));

  const response = await worker.fetch(makeRequest("/assistant", {
    body: {
      question: "اشرح الفكرة",
      context: "مقتطف من المحاضرة - الصفحة 4",
      subject: "علم الأنسجة",
      mode: "study",
      page: "المحاضرات",
      history
    }
  }), {
    AI: {
      run: async (model, input) => {
        capturedModel = model;
        capturedInput = input;
        return { response: "شرح تجريبي واضح." };
      }
    }
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await readJson(response), { success: true, answer: "شرح تجريبي واضح." });
  assert.equal(capturedModel, "@cf/google/gemma-4-26b-a4b-it");
  assert.equal(capturedInput.messages.length, 10); // system + last 8 history + current user
  assert.match(capturedInput.messages[1].content, /رسالة 2/);
  assert.match(capturedInput.messages.at(-1).content, /مقتطف من المحاضرة - الصفحة 4/);
  assert.match(capturedInput.messages.at(-1).content, /علم الأنسجة/);
  assert.equal(capturedInput.max_completion_tokens, 2600);
  assert.deepEqual(capturedInput.chat_template_kwargs, { enable_thinking: false });
});

test("assistant returns 502 when the model produces no answer", async () => {
  const response = await worker.fetch(makeRequest("/assistant", {
    body: { question: "اشرح" }
  }), { AI: { run: async () => ({ response: "   " }) } });

  assert.equal(response.status, 502);
  assert.equal((await readJson(response)).success, false);
});

test("assistant converts AI failures into a stable error response", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const response = await worker.fetch(makeRequest("/assistant", {
      body: { question: "اشرح" }
    }), { AI: { run: async () => { throw new Error("provider failure"); } } });

    assert.equal(response.status, 500);
    assert.equal((await readJson(response)).success, false);
  } finally {
    console.error = originalError;
  }
});

test("quiz generation rejects text that is too short", async () => {
  let called = false;
  const response = await worker.fetch(makeRequest("/generate", {
    body: { lectureText: "نص قصير" }
  }), { AI: { run: async () => { called = true; } } });

  assert.equal(response.status, 400);
  assert.equal((await readJson(response)).success, false);
  assert.equal(called, false);
});

test("quiz generation returns generated questions in the expected shape", async () => {
  const questions = [{
    question: "ما وظيفة النسيج؟",
    options: ["الدعم", "الهضم", "التنفس", "الإطراح"],
    correctAnswer: 0,
    explanation: "وفق النص."
  }];
  const response = await worker.fetch(makeRequest("/generate", {
    body: { lectureText: "محتوى محاضرة تجريبي ".repeat(8), count: 1 }
  }), {
    AI: {
      run: async () => ({ response: JSON.stringify({ questions }) })
    }
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await readJson(response), { success: true, questions });
});

test("unknown routes return 404", async () => {
  const response = await worker.fetch(makeRequest("/not-a-route", { method: "GET" }), {});
  assert.equal(response.status, 404);
});
