import test from "node:test";
import assert from "node:assert/strict";
import { buildAssistantPrompts } from "../src/assistant/prompts.js";

test("assistant remains general even when a legacy guide mode is requested", () => {
  const { system, responseGuidance } = buildAssistantPrompts("guide", "المحاضرات");
  assert.match(system, /المساعد الذكي العام/);
  assert.match(responseGuidance, /جميع أنواع الأسئلة المناسبة/);
  assert.match(responseGuidance, /شرح أدوات MedStep/);
  assert.doesNotMatch(system, /ليس أداء دور المساعد الدراسي/);
});

test("general assistant preserves lecture-grounding and medical-safety instructions", () => {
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
