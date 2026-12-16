import generator from "../worker/src/index.js";
import { normalizeAssistantRequest } from "../worker/src/assistant/router.js";
import { DEFAULT_AI_MODEL, shouldUseFallback } from "../worker/src/ai/provider.js";

export const SHORT_MODEL = "@cf/ibm-granite/granite-4.0-h-micro";
export const COMPARE_MODEL = "@cf/zai-org/glm-4.7-flash";
const SHORT_GROQ_MODEL = "openai/gpt-oss-20b";
const ANALYSIS_GROQ_MODEL = "openai/gpt-oss-120b";

function studyRoute(endpoint, body) {
  if (endpoint === "generate") return { models: [DEFAULT_AI_MODEL, COMPARE_MODEL], quiz: true };
  let input;
  try { input = normalizeAssistantRequest(JSON.parse(new TextDecoder().decode(body))); }
  catch { return { models: [DEFAULT_AI_MODEL, COMPARE_MODEL] }; }
  const tasks = input.taskIntent.tasks;
  const question = input.question.normalize("NFKC").replace(/[أإآ]/g, "ا").replace(/[ًٌٍَُِّْـ]/g, "");
  const short = !input.context && !input.evidenceCoverage && !input.history.length && question.length <= 100 &&
    tasks.length === 1 && ["answer", "explain"].includes(tasks[0]) &&
    /^(?:عرف|ما هو|ما هي|شو يعني|ماذا يعني|ما معنى|ما المقصود ب)\s/.test(question) &&
    !/(?:بالتفصيل|بشكل مفصل|مع امثل|وكيف|ولماذا|خطوات)/.test(question);
  if (short) return { models: [SHORT_MODEL, DEFAULT_AI_MODEL], short: true };
  if (tasks.length === 1 && tasks[0] === "compare" && input.context.length < 6000) {
    return { models: [COMPARE_MODEL, DEFAULT_AI_MODEL] };
  }
  return { models: [DEFAULT_AI_MODEL, COMPARE_MODEL] };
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

function modelInput(input, model, short) {
  if (model === DEFAULT_AI_MODEL) {
    return short ? { ...input, max_completion_tokens: 800 } : input;
  }
  const { chat_template_kwargs, ...standard } = input;
  if (model === COMPARE_MODEL) return standard;
  const { max_completion_tokens, ...granite } = standard;
  return { ...granite, max_tokens: 350 };
}

function sharedLimit(error) {
  return /\b(?:4006|3036)\b|daily free allocation|neurons.*exhausted/i.test(
    [error?.code, error?.message, error?.cause?.message].filter(Boolean).join(" ")
  );
}

export async function runStudyGenerator(endpoint, body, env) {
  const route = studyRoute(endpoint, body);
  let usedModel = "";
  let cloudflareQuotaReached = false;
  const ai = {
    async run(_model, input) {
      for (const [index, model] of route.models.entries()) {
        try {
          const result = await env.AI.run(model, modelInput(input, model, route.short));
          const content = responseText(result);
          const truncatedDefinition = model === SHORT_MODEL && result?.choices?.[0]?.finish_reason === "length";
          if (!content || truncatedDefinition || (route.quiz && !usableQuiz(content))) {
            const unavailable = new Error("Study model returned no usable answer");
            unavailable.status = 502;
            throw unavailable;
          }
          usedModel = model;
          return result;
        } catch (error) {
          if (sharedLimit(error)) {
            cloudflareQuotaReached = true;
            throw Object.assign(new Error("Cloudflare daily free allocation exhausted"), { status: 429 });
          }
          if (!shouldUseFallback(error) || index === route.models.length - 1) throw error;
        }
      }
    }
  };
  const configuredGroqModel = typeof env.GROQ_MODEL === "string" ? env.GROQ_MODEL.trim() : "";
  const groqModel = configuredGroqModel || (route.short ? SHORT_GROQ_MODEL : ANALYSIS_GROQ_MODEL);
  const result = await generator.fetch(new Request(new URL(endpoint, "https://medstep-generator.internal/"), {
    method: "POST", headers: { "Content-Type": "application/json" }, body
  }), { AI: ai, GROQ_API_KEY: env.GROQ_API_KEY, GROQ_MODEL: groqModel });
  if (!result.ok) {
    return cloudflareQuotaReached
      ? Response.json({ success: false, code: "daily_quota" }, { status: 429 })
      : result;
  }
  const headers = new Headers(result.headers);
  headers.set("X-MedStep-AI-Model", usedModel || groqModel);
  return new Response(result.body, { status: result.status, headers });
}
