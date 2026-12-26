// Provider boundary for all MedStep AI tasks.
// Keep task handlers independent from the underlying inference vendor.
export const DEFAULT_AI_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions";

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

export function shouldUseFallback(error) {
  const status = Number(error?.status || error?.statusCode || error?.response?.status || 0);
  const message = String(error?.message || error?.cause?.message || error || "");
  return status === 429 || status >= 500 ||
    /4006|neurons|quota|allocation|rate.?limit|overload|temporarily unavailable|timeout|capacity/i.test(message);
}

async function runGroqAI(env, task, input) {
  const apiKey = typeof env?.GROQ_API_KEY === "string" ? env.GROQ_API_KEY.trim() : "";
  if (!apiKey) {
    const error = new Error("Groq fallback is not configured");
    error.code = "AI_FALLBACK_UNAVAILABLE";
    error.task = task;
    throw error;
  }

  const configuredModel = typeof env.GROQ_MODEL === "string" ? env.GROQ_MODEL.trim() : "";
  const payload = {
    model: configuredModel || DEFAULT_GROQ_MODEL,
    messages: Array.isArray(input?.messages) ? input.messages : [],
    stream: false
  };
  if (Number.isFinite(Number(input?.max_completion_tokens))) {
    payload.max_completion_tokens = Math.max(1, Math.floor(Number(input.max_completion_tokens)));
  }
  if (Number.isFinite(Number(input?.temperature))) {
    payload.temperature = Number(input.temperature);
  }

  const response = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000)
  });
  const raw = await response.text();
  let result;
  try { result = raw ? JSON.parse(raw) : {}; } catch (error) { result = {}; }

  if (!response.ok) {
    const detail = String(result?.error?.message || result?.message || "Groq request failed").slice(0, 240);
    const error = new Error("Groq API " + response.status + ": " + detail);
    error.status = response.status;
    const after = response.headers?.get?.("retry-after");
    if(after) error.retryMs = Math.max(0, Number.isFinite(Number(after)) ? Number(after)*1000 : Date.parse(after)-Date.now()) || 0;
    error.code = "AI_FALLBACK_REQUEST_FAILED";
    error.task = task;
    throw error;
  }
  return result;
}

export async function runAI(env, task, input) {
  const primary = resolveAIProvider(env);
  if (primary) {
    try {
      return await primary.run(input);
    } catch (primaryError) {
      if (!env?.GROQ_API_KEY || !shouldUseFallback(primaryError)) throw primaryError;
      try {
        return await runGroqAI(env, task, input);
      } catch (fallbackError) {
        const error = new Error(
          "تعذّرت الخدمة الأساسية والبديلة. Cloudflare: " +
          String(primaryError?.message || "فشل غير معروف").slice(0, 180) +
          " | Groq: " + String(fallbackError?.message || "فشل غير معروف").slice(0, 180)
        );
        error.code = "AI_ALL_PROVIDERS_FAILED";
        error.task = task;
        throw error;
      }
    }
  }

  if (env?.GROQ_API_KEY) return runGroqAI(env, task, input);

  const error = new Error("AI provider is not configured");
  error.code = "AI_PROVIDER_UNAVAILABLE";
  error.task = task;
  throw error;
}
