import test from "node:test";
import assert from "node:assert/strict";
import { buildAssistantPrompts } from "../src/assistant/prompts.js";

test("guide prompts include the active page and page-specific scope", () => {
  const { system, responseGuidance } = buildAssistantPrompts("guide", "المحاضرات");
  assert.match(system, /الصفحة التي يتصفحها الطالب حالياً: المحاضرات/);
  assert.match(system, /ليس أداء دور المساعد الدراسي/);
  assert.match(responseGuidance, /لا توجّهه إلى أيقونة علامة الاستفهام/);
});

test("study prompts preserve lecture-grounding and medical-safety instructions", () => {
  const { system } = buildAssistantPrompts("study", "المحاضرات");
  assert.match(system, /اعتمد عليه أولاً/);
  assert.match(system, /لا تشخّص حالة شخصية/);
  assert.match(system, /لا تخترع مراجع أو صفحات أو حقائق/);
});

test("shared response guidance keeps the professional formatting rules", () => {
  const { responseGuidance } = buildAssistantPrompts("study", "الرئيسية");
  assert.match(responseGuidance, /فقرات قصيرة/);
  assert.match(responseGuidance, /\*\*الخط العريض\*\*/);
  assert.match(responseGuidance, /لا تعرض خطوات التفكير الداخلية/);
});
