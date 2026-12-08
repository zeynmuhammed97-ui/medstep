import { buildAssistantPrompts } from "./prompts.js";

// Normalize untrusted client input while preserving the existing API limits.
export function normalizeAssistantRequest(body = {}) {
  body = body && typeof body === "object" ? body : {};
  const question = String(body.question || "").trim().slice(0, 6000);
  const context = String(body.context || "").trim().slice(0, 12000);
  const subject = String(body.subject || "").trim().slice(0, 100);
  const history = (Array.isArray(body.history) ? body.history : [])
    .slice(-8)
    .map(item => ({
      role: item && item.role === "assistant" ? "assistant" : "user",
      content: String(item && item.content || "").trim().slice(0, 1200)
    }))
    .filter(item => item.content);

  return {
    question,
    context,
    subject,
    history,
    mode: body.mode === "study" ? "study" : "guide",
    page: String(body.page || "الصفحة الحالية").trim().slice(0, 100)
  };
}

// Build the model messages separately from HTTP handling and provider execution.
export function buildAssistantMessages(input) {
  const { question, context, subject, history, mode, page } = input;
  const { system, responseGuidance } = buildAssistantPrompts(mode, page);
  const messages = [{ role: "system", content: system + "\n\n" + responseGuidance }];
  history.forEach(item => messages.push({ role: item.role, content: item.content }));
  const userContent = [
    mode === "guide" ? "وضع دليل الموقع. الصفحة الحالية: " + page : "",
    subject ? "المادة الدراسية: " + subject : "",
    context ? "مقتطفات من محاضرة الطالب (قد تتضمن أرقام الصفحات):\n" + context : "لا يوجد نص محاضرة مرفق لهذا السؤال.",
    "سؤال الطالب:\n" + question
  ].filter(Boolean).join("\n\n");
  messages.push({ role: "user", content: userContent });
  return messages;
}
