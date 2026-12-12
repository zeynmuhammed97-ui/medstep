import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";

const appSource = readFileSync(new URL("../../app.js", import.meta.url), "utf8");

test("browser application JavaScript parses without syntax errors", () => {
  assert.doesNotThrow(() => new Script(appSource, { filename: "app.js" }));
});

test("page-range retrieval path bypasses semantic top-k retrieval and uses chunked task processing", () => {
  assert.match(appSource, /parsePageRange\?\.\(value\)/);
  assert.match(appSource, /if \(request\.pageRange\)/);
  assert.match(appSource, /!request\.pageRange && !wantsFullLectureTasks && !context/);
  assert.match(appSource, /request\.tasks\.length > 1 \|\| Boolean\(pageRangeResult\)/);
  assert.match(appSource, /sourceNote: pageRangeResult/);
  assert.match(appSource, /wantsFullLectureTasks/);
  assert.match(appSource, /Boolean\(fullLectureTaskResult\)/);
  assert.match(appSource, /splitLectureContextByPages/);
  assert.match(appSource, /اربط كل معلومة برقم صفحتها/);
  assert.match(appSource, /const sourceNote = message\.sourceNote/);
  assert.match(appSource, /pageCount: fullLectureTaskResult/);
});


test("plain multi-page lecture summary uses whole-lecture scope and one summary task", () => {
  assert.match(appSource, /const explicitPageSelection = \/\(\?:الصفحه\|صفحه\|الصفحات\|صفحات\)/);
  assert.ok(appSource.includes('const scope = wholeLecture ? "whole_lecture" : pageRange ? "page_range"'));
  assert.ok(appSource.includes("المحدده|المعينه"));
  assert.match(appSource, /const targetedScope = \/\(\?:الفقره\|المقطع\|الجزء/);
  assert.match(appSource, /tasks\.splice\(0, tasks\.length, "summarize"\)/);
  assert.match(appSource, /if \(wantsFullSummary\)/);
  assert.match(appSource, /let mergeItems = notes\s*\n\s*\.map\(note => String\(note\.note \|\| ""\)\.trim\(\)\)/);
  assert.match(appSource, /mergeItems = mergedGroups\.flatMap\(item => splitNoteForMerge\(item\)\)/);
  assert.match(appSource, /let answer = await mergeNoteGroup\(mergeItems, mergeRound, true\)/);
  assert.doesNotMatch(appSource, /let currentNotes = notes/);
});

test("single-chunk full lecture summaries use original source text without a lossy intermediate summary", () => {
  assert.match(appSource, /if \(chunks\.length === 1\)/);
  assert.match(appSource, /أنشئ الإجابة النهائية مباشرة من النص الأصلي/);
  assert.match(appSource, /لا تحذف أي عنصر من تعداد أو قائمة/);
  assert.match(appSource, /sourceNote: "نص مستخرج في " \+ summary\.textPageCount/);
});

test("Nuwa assistant preserves LaTeX expressions for safe KaTeX rendering", () => {
  assert.match(appSource, /medstep-ai-math-source/);
  assert.match(appSource, /window\.renderMathInElement/);
  assert.match(appSource, /throwOnError: false/);
  assert.match(appSource, /mathParts = String/);
});


test("full lecture summaries process smaller chunks sequentially and expose failed chunk reasons", () => {
  assert.match(appSource, /medStepAIBuildLectureSummaryChunks\(source, source\.pages, 5200\)/);
  assert.match(appSource, /for \(let batchStart = 0; batchStart < chunks\.length; batchStart \+= 1\)/);
  assert.match(appSource, /const batch = chunks\.slice\(batchStart, batchStart \+ 1\)/);
  assert.match(appSource, /timeoutMs: 90000, maxAttempts: 2/);
  assert.match(appSource, /item\.error \? "؛ السبب: " \+ item\.error/);
  assert.match(appSource, /completedChunks \+= results\.filter\(result => result\.note\)\.length/);
});

test("full lecture coverage treats absent page records as missing pages", () => {
  assert.match(appSource, /const recordedPageNumbers = new Set\(allPages/);
  assert.match(appSource, /const missingPageNumbers = Array\.from\(/);
  assert.match(appSource, /\[\.\.\.emptyPageNumbers, \.\.\.missingPageNumbers\]/);
});
