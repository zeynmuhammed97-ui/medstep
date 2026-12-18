import generator from "../worker/src/index.js";
import { normalizeAssistantRequest } from "../worker/src/assistant/router.js";
import { DEFAULT_AI_MODEL, runAI, shouldUseFallback } from "../worker/src/ai/provider.js";

export const COMPARE_MODEL = "@cf/zai-org/glm-4.7-flash";
export const QUIZ_FALLBACK_MODEL = "@cf/openai/gpt-oss-20b";
const SHORT_GROQ_MODEL = "openai/gpt-oss-20b";
const ANALYSIS_GROQ_MODEL = "openai/gpt-oss-120b";
const OPENROUTER_MODEL = "qwen/qwen3.6-plus:free";
const END_MARKER = "[[MEDSTEP_END]]";

function studyRoute(endpoint, body) {
  let payload;
  try { payload = JSON.parse(new TextDecoder().decode(body)); }
  catch { return { models: [DEFAULT_AI_MODEL, COMPARE_MODEL] }; }
  if (endpoint === "generate") {
    const lecture = String(payload?.lectureText || payload?.text || payload?.content || "").trim();
    const fallback = lecture.length <= 6000 ? QUIZ_FALLBACK_MODEL : COMPARE_MODEL;
    return { models: [DEFAULT_AI_MODEL, fallback], quiz: true };
  }
  const input = normalizeAssistantRequest(payload);
  const tasks = input.taskIntent.tasks;
  const standalone = !input.context && !input.evidenceCoverage && !input.history.length &&
    input.question.length <= 450 && tasks.every(task => ["answer", "explain", "compare"].includes(task));
  const question = input.question.normalize("NFKC").replace(/[أإآ]/g, "ا").replace(/[ًٌٍَُِّْـ]/g, "");
  const short = standalone && question.length <= 100 &&
    tasks.length === 1 && ["answer", "explain"].includes(tasks[0]) &&
    /^(?:عرف|ما هو|ما هي|شو يعني|ماذا يعني|ما معنى|ما المقصود ب)\s/.test(question) &&
    !/(?:بالتفصيل|بشكل مفصل|مع امثل|وكيف|ولماذا|خطوات)/.test(question);
  const comparison = tasks.length === 1 && tasks[0] === "compare" && input.context.length < 6000;
  // A second pass should use a different model first, not ask the first
  // generator to certify its own response. Retain the configured fallbacks.
  const audit = input.structuredSummary && input.question.startsWith("مراجعة علمية مستقلة:");
  const route = { models: comparison || audit ? [COMPARE_MODEL, DEFAULT_AI_MODEL] : [DEFAULT_AI_MODEL, COMPARE_MODEL], short, audit };
  if (standalone) route.openRouterQuestion = input.question;
  if (input.question.includes(END_MARKER) && input.context) {
    if (input.question.includes("هذا جزء من صفحة واحدة")) {
      route.rewriteNumbers = numbersIn(input.context.replace(/^— الصفحة \d+ —\n/u, ""));
    } else if (input.structuredSummary || input.question.includes("لكل صفحة متاحة ابدأ بسطر مستقل")) {
      const pages = [...input.context.matchAll(/^— الصفحة (\d+) —$/gm)].map(match => match[1]);
      route.summaryPages = new Set(pages);
    }
  }
  return route;
}

function responseText(result) {
  const content = result?.choices?.[0]?.message?.content ?? result?.response;
  return (Array.isArray(content) ? content.map(part => part?.text ?? "").join("\n") : String(content ?? "")).trim();
}

function usableQuiz(text) {
  const clean = text.replace(/^```(?:json)?\s*|\s*```$/gi, "").trim();
  try {
    const json = JSON.parse(clean);
    return Array.isArray(json.questions) && json.questions.length > 0 && json.questions.every(item =>
      typeof item?.question === "string" && item.question.trim() &&
      Array.isArray(item.options) && item.options.length === 4 &&
      item.options.every(option => typeof option === "string" && option.trim()) &&
      new Set(item.options.map(option => option.trim())).size === 4 &&
      Number.isInteger(item.correctAnswer) && item.correctAnswer >= 0 && item.correctAnswer < 4 &&
      typeof item.explanation === "string" && item.explanation.trim());
  } catch {
    return false;
  }
}

function numbersIn(text) {
  const normalized = text.normalize("NFKC")
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x6F0))
    .replace(/٫/g, ".").replace(/٬/g, "");
  const counts = new Map();
  for (const number of normalized.match(/\d+(?:\.\d+)?/g) || []) {
    counts.set(number, (counts.get(number) || 0) + 1);
  }
  return counts;
}

function summaryCoverage(content, pages, requireAudit = false) {
  const normalized = content.trim().replace(/^```(?:markdown|md|text)?[ \t]*\r?\n/i, "").replace(/\n```[ \t]*$/, "").trim()
    .replace(/(\[\[(?:page|verified):)([٠-٩۰-۹]+)(\]\])/g, (_, head, digits, tail) =>
      head + digits.replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) >= 0x6f0 ? d.charCodeAt(0) - 0x6f0 : d.charCodeAt(0) - 0x660)) + tail);
  if (!normalized.endsWith("\n" + END_MARKER)) return 0;
  const answer = normalized.slice(0, -END_MARKER.length).trim();
  const tags = [...answer.matchAll(/^\[\[page:(\d+)\]\][ \t]*$/gm)];
  const uniquePages = new Set(tags.map(match => match[1]));
  if (uniquePages.size !== tags.length || tags.some(match => !pages.has(match[1]))) return 0;
  return tags.filter((tag, index) => {
    const section = answer.slice(tag.index + tag[0].length, tags[index + 1]?.index).trim();
    return /\p{L}/u.test(section) && (!requireAudit || section.endsWith("[[verified:" + tag[1] + "]]"));
  }).length;
}

function usableAnswer(result, route) {
  const content = responseText(result);
  if (!content || result?.choices?.[0]?.finish_reason === "length") return false;
  if (route.quiz) return usableQuiz(content);
  if (route.summaryPages) return route.summaryPages.size > 0 && summaryCoverage(content, route.summaryPages, route.audit) === route.summaryPages.size;
  if (route.rewriteNumbers) {
    if (!content.endsWith("\n" + END_MARKER)) return false;
    const answer = content.slice(0, -END_MARKER.length).trim();
    const numbers = numbersIn(answer.replace(/^(?:— الصفحة \d+ —|\[\[page:\d+\]\])\s*$/gm, ""));
    return /\p{L}/u.test(answer) && [...route.rewriteNumbers].every(([number, count]) => numbers.get(number) === count) &&
      [...numbers.keys()].every(number => route.rewriteNumbers.has(number));
  }
  return true;
}

function modelInput(input, model, short) {
  const { chat_template_kwargs, max_completion_tokens, messages, ...standard } = input;
  if (model === QUIZ_FALLBACK_MODEL) return { ...standard, messages, max_tokens: max_completion_tokens };
  const result = { ...standard, messages, max_completion_tokens };
  if (model === DEFAULT_AI_MODEL) result.chat_template_kwargs = chat_template_kwargs;
  if (!short) return result;

  const last = messages.at(-1);
  return {
    ...result,
    max_completion_tokens: model === DEFAULT_AI_MODEL ? 500 : 800,
    messages: [...messages.slice(0, -1), {
      ...last, content: last.content + "\nأعطِ تعريفًا دقيقًا في جملتين أو ثلاث."
    }]
  };
}

function sharedLimit(error) {
  return /\b(?:4006|3036)\b|daily free allocation|neurons.*exhausted/i.test(
    [error?.code, error?.message, error?.cause?.message].filter(Boolean).join(" ")
  );
}

async function runOpenRouter(question, apiKey, maxTokens) {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OPENROUTER_MODEL,
      messages: [
        { role: "system", content: "أنت نُوى، مساعد تعليمي. أجب بلغة السؤال بدقة وباختصار. في المواضيع الطبية قدّم شرحًا دراسيًا عامًا، وتجنّب التشخيص أو العلاج الفردي. اذكر أي جزء غير مؤكد." },
        { role: "user", content: question }
      ],
      stream: false,
      max_tokens: maxTokens,
      provider: { data_collection: "deny", zdr: true, max_price: { prompt: 0, completion: 0, request: 0 } }
    }),
    redirect: "error",
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw Object.assign(new Error("OpenRouter unavailable"), { status: response.status });
  const result = await response.json();
  if (result.error) throw new Error("OpenRouter returned an error");
  return result;
}

// A slow provider must not consume the browser's entire 75-second summary
// deadline. The AI binding does not offer an abort signal; stop waiting and
// switch to the configured alternate. Never expose provider details to users.
export async function withModelDeadline(operation, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error("Study model timeout"), { code: "MODEL_DEADLINE", status: 504 })), timeoutMs);
      })
    ]);
  } finally { clearTimeout(timer); }
}
const summaryCoolingUntil = new Map();
const SUMMARY_COOLDOWN_MS = 120000;

export async function runStudyGenerator(endpoint, body, env) {
  const route = studyRoute(endpoint, body);
  let usedModel = "";
  let cloudflareQuotaReached = false;
  const configuredGroqModel = typeof env.GROQ_MODEL === "string" ? env.GROQ_MODEL.trim() : "";
  const groqModel = configuredGroqModel || (route.short ? SHORT_GROQ_MODEL : ANALYSIS_GROQ_MODEL);
  const ai = {
    async run(_model, input) {
      let lastError;
      let partial;
      const accept = (result, model) => {
        if (usableAnswer(result, route)) {
          usedModel = model;
          return true;
        }
        if (route.summaryPages && result?.choices?.[0]?.finish_reason !== "length") {
          const response = responseText(result);
          const coverage = summaryCoverage(response, route.summaryPages) +
            (route.audit ? summaryCoverage(response, route.summaryPages, true) * 2 : 0);
          if (coverage > (partial?.coverage || 0)) partial = { result, model, coverage };
        }
        return false;
      };
      for (const model of route.models) {
        // Do not repeatedly wait for an already timed-out model in a long
        // lecture. Circuit breaking is temporary and scoped to summary calls.
        if (route.summaryPages && (summaryCoolingUntil.get(model) || 0) > Date.now()) {
          lastError = new Error("Study model timeout cooldown");
          continue;
        }
        try {
          const invoke = () => env.AI.run(model, modelInput(input, model, route.short));
          const result = route.summaryPages
            ? await withModelDeadline(invoke, model === COMPARE_MODEL ? 14000 : 30000)
            : await invoke();
          if (accept(result, model)) return result;
          lastError = new Error("Study model returned an incomplete answer");
        } catch (error) {
          if (route.summaryPages && error?.code === "MODEL_DEADLINE") {
            summaryCoolingUntil.set(model, Date.now() + SUMMARY_COOLDOWN_MS);
          }
          if (sharedLimit(error)) {
            cloudflareQuotaReached = true;
            lastError = new Error("Cloudflare daily free allocation exhausted");
            break;
          }
          const modelUnavailable = /model.{0,65}(?:not found|unavailable|deprecated|unsupported|does not exist|not supported)|(?:unknown|invalid|unsupported) model/i.test(String(error?.message || error));
          if (!shouldUseFallback(error) && !modelUnavailable) throw error;
          lastError = error;
        }
      }
      if (env.GROQ_API_KEY) {
        try {
          const result = await runAI({ GROQ_API_KEY: env.GROQ_API_KEY, GROQ_MODEL: groqModel }, endpoint,
            modelInput(input, DEFAULT_AI_MODEL, route.short));
          if (accept(result, groqModel)) return result;
        } catch {
          // A rejected provider request can still be handled by the next provider.
        }
      }
      if (route.openRouterQuestion && env.OPENROUTER_ENABLED === "true" && env.OPENROUTER_API_KEY) {
        try {
          const result = await runOpenRouter(route.openRouterQuestion, env.OPENROUTER_API_KEY, route.short ? 700 : 2000);
          if (accept(result, OPENROUTER_MODEL)) return result;
        } catch {
          // Keep provider errors and credential details out of student responses.
        }
      }
      if (partial) {
        usedModel = partial.model;
        return partial.result;
      }
      throw lastError || new Error("Study generation unavailable");
    }
  };
  const result = await generator.fetch(new Request(new URL(endpoint, "https://medstep-generator.internal/"), {
    method: "POST", headers: { "Content-Type": "application/json" }, body
  }), { AI: ai });
  if (!result.ok) {
    return cloudflareQuotaReached
      ? Response.json({ success: false, code: "daily_quota" }, { status: 429 })
      : result;
  }
  const headers = new Headers(result.headers);
  if (usedModel) headers.set("X-MedStep-AI-Model", usedModel);
  return new Response(result.body, { status: result.status, headers });
}

