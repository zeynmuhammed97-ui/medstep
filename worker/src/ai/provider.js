// Provider boundary for all MedStep AI tasks.
// Keep task handlers independent from the underlying inference vendor.
export const DEFAULT_AI_MODEL = "@cf/google/gemma-4-26b-a4b-it";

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

export async function runAI(env, task, input) {
  const provider = resolveAIProvider(env);
  if (!provider) {
    const error = new Error("AI provider is not configured");
    error.code = "AI_PROVIDER_UNAVAILABLE";
    error.task = task;
    throw error;
  }
  return provider.run(input);
}
