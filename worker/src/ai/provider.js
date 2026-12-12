// Provider boundary for all MedStep AI tasks.
// Order: Cloudflare Workers AI -> Gemini API -> OpenRouter free router -> legacy Groq.
// All external credentials must be Worker Secrets, never frontend code or Git.
export const DEFAULT_AI_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
export const DEFAULT_OPENROUTER_MODEL = "openrouter/free";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models/";
const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

export function resolveAIProvider(env) {
  const binding = env?.AI;
  if (!binding || typeof binding.run !== "function") return null;
  const configuredModel = typeof env.AI_MODEL === "string" ? env.AI_MODEL.trim() : "";
  return {
    name: "cloudflare-workers-ai",
    model: configuredModel || DEFAULT_AI_MODEL,
    run: (input) => binding.run(configuredModel || DEFAULT_AI_MODEL, input)
  };
}

function errorStatus(error) {
  return Number(error?.status || error?.statusCode || error?.response?.status || 0);
}

function shouldUseFallback(error) {
  const status = errorStatus(error);
  const message = String(error?.message || error?.cause?.message || error || "");
  return status === 401 || status === 403 || status === 404 || status === 429 ||
    status >= 500 ||
    /4006|neurons|quota|allocation|rate.?limit|overload|temporarily unavailable|timeout|capacity/i.test(message);
}

function toText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map(part => typeof part === "string" ? part : String(part?.text || "")).join("\n");
  }
  return "";
}

function makeHttpError(provider, response, payload) {
  const detail = String(payload?.error?.message || payload?.message || provider + " request failed").slice(0, 240);
  const error = new Error(provider + " API " + response.status + ": " + detail);
  error.status = response.status;
  error.code = "AI_PROVIDER_REQUEST_FAILED";
  return error;
}

async function runGemini(env, task, input) {
  const apiKey = typeof env?.GEMINI_API_KEY === "string" ? env.GEMINI_API_KEY.trim() : "";
  if (!apiKey) {
    const error = new Error("Gemini fallback is not configured");
    error.code = "AI_GEMINI_NOT_CONFIGURED";
    error.task = task;
    throw error;
  }

  const model = (typeof env.GEMINI_MODEL === "string" && env.GEMINI_MODEL.trim()) || DEFAULT_GEMINI_MODEL;
  const messages = Array.isArray(input?.messages) ? input.messages : [];
  const systemText = messages.filter(m => m?.role === "system").map(m => toText(m.content)).filter(Boolean).join("\n\n");
  const contents = messages
    .filter(m => m && m.role !== "system")
    .map(m => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: toText(m.content) }]
    }))
    .filter(m => m.parts[0].text);

  const generationConfig = {};
  const maxOutputTokens = Number(input?.max_completion_tokens);
  const temperature = Number(input?.temperature);
  if (Number.isFinite(maxOutputTokens) && maxOutputTokens > 0) {
    generationConfig.maxOutputTokens = Math.min(8192, Math.floor(maxOutputTokens));
  }
  if (Number.isFinite(temperature)) generationConfig.temperature = temperature;

  const body = { contents };
  if (systemText) body.systemInstruction = { parts: [{ text: systemText }] };
  if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;

  const response = await fetch(GEMINI_API_BASE + encodeURIComponent(model) + ":generateContent", {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const raw = await response.text();
  let result;
  try { result = raw ? JSON.parse(raw) : {}; } catch { result = {}; }
  if (!response.ok) throw makeHttpError("Gemini", response, result);

  const parts = result?.candidates?.[0]?.content?.parts || [];
  const text = parts.map(part => String(part?.text || "")).filter(Boolean).join("\n").trim();
  return {
    choices: [{
      message: { role: "assistant", content: text },
      finish_reason: result?.candidates?.[0]?.finishReason || null
    }],
    usage: result?.usageMetadata || null,
    provider: "gemini"
  };
}

async function runOpenRouter(env, task, input) {
  const apiKey = typeof env?.OPENROUTER_API_KEY === "string" ? env.OPENROUTER_API_KEY.trim() : "";
  if (!apiKey) {
    const error = new Error("OpenRouter fallback is not configured");
    error.code = "AI_OPENROUTER_NOT_CONFIGURED";
    error.task = task;
    throw error;
  }

  const model = (typeof env.OPENROUTER_MODEL === "string" && env.OPENROUTER_MODEL.trim()) || DEFAULT_OPENROUTER_MODEL;
  const body = {
    model,
    messages: Array.isArray(input?.messages) ? input.messages : [],
    stream: false
  };
  const maxTokens = Number(input?.max_completion_tokens);
  const temperature = Number(input?.temperature);
  if (Number.isFinite(maxTokens) && maxTokens > 0) body.max_tokens = Math.min(8192, Math.floor(maxTokens));
  if (Number.isFinite(temperature)) body.temperature = temperature;

  const response = await fetch(OPENROUTER_CHAT_URL, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + apiKey,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://medstep.vercel.app",
      "X-Title": "MedStep"
    },
    body: JSON.stringify(body)
  });
  const raw = await response.text();
  let result;
  try { result = raw ? JSON.parse(raw) : {}; } catch { result = {}; }
  if (!response.ok) throw makeHttpError("OpenRouter", response, result);
  return result;
}

async function runGroq(env, task, input) {
  const apiKey = typeof env?.GROQ_API_KEY === "string" ? env.GROQ_API_KEY.trim() : "";
  if (!apiKey) {
    const error = new Error("Groq fallback is not configured");
    error.code = "AI_GROQ_NOT_CONFIGURED";
    error.task = task;
    throw error;
  }
  const model = (typeof env.GROQ_MODEL === "string" && env.GROQ_MODEL.trim()) || DEFAULT_GROQ_MODEL;
  const body = {
    model,
    messages: Array.isArray(input?.messages) ? input.messages : [],
    stream: false
  };
  const maxTokens = Number(input?.max_completion_tokens);
  const temperature = Number(input?.temperature);
  if (Number.isFinite(maxTokens) && maxTokens > 0) body.max_completion_tokens = Math.min(8192, Math.floor(maxTokens));
  if (Number.isFinite(temperature)) body.temperature = temperature;

  const response = await fetch(GROQ_CHAT_URL, {
    method: "POST",
    headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const raw = await response.text();
  let result;
  try { result = raw ? JSON.parse(raw) : {}; } catch { result = {}; }
  if (!response.ok) throw makeHttpError("Groq", response, result);
  return result;
}

async function tryFallbacks(env, task, input, startAt = 0) {
  const providers = [
    { key: "GEMINI_API_KEY", name: "Gemini", run: runGemini },
    { key: "OPENROUTER_API_KEY", name: "OpenRouter", run: runOpenRouter },
    { key: "GROQ_API_KEY", name: "Groq", run: runGroq }
  ];
  const failures = [];
  for (let i = startAt; i < providers.length; i++) {
    const provider = providers[i];
    if (!env?.[provider.key]) continue;
    try {
      return await provider.run(env, task, input);
    } catch (error) {
      failures.push(provider.name + ": " + String(error?.message || "failed").slice(0, 200));
      if (!shouldUseFallback(error)) break;
    }
  }
  const error = new Error("تعذّرت جميع مزوّدات الذكاء الاصطناعي الاحتياطية. " + failures.join(" | "));
  error.code = "AI_ALL_FALLBACKS_FAILED";
  error.task = task;
  throw error;
}

export async function runAI(env, task, input) {
  const primary = resolveAIProvider(env);
  if (primary) {
    try {
      return await primary.run(input);
    } catch (primaryError) {
      if (!shouldUseFallback(primaryError)) throw primaryError;
      try {
        return await tryFallbacks(env, task, input);
      } catch (fallbackError) {
        const error = new Error(
          "تعذّرت الخدمة الأساسية والبديلة. Cloudflare: " +
          String(primaryError?.message || "فشل غير معروف").slice(0, 180) +
          " | " + String(fallbackError?.message || "فشل البدائل").slice(0, 360)
        );
        error.code = "AI_ALL_PROVIDERS_FAILED";
        error.task = task;
        throw error;
      }
    }
  }
  return tryFallbacks(env, task, input);
}
