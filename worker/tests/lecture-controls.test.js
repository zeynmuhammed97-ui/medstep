import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { studentFile } from "../../auth-preview/student-file-client.mjs";

const app = readFileSync(new URL("../../app.js", import.meta.url), "utf8");
const study = readFileSync(new URL("../../auth-preview/study-view.mjs", import.meta.url), "utf8");

test("opening an account lecture reuses one source request without waiting for AI work", async () => {
  const source = app.slice(app.indexOf("const lectureSourceRequests ="), app.indexOf("// قارئ PDF الداخلي للمحاضرات"));
  let fetches = 0, render = 0, finish;
  const button = { textContent: "فتح ملف المحاضرة", isConnected: true, setAttribute() {}, removeAttribute() {} };
  const lectures = [{ id: "test", type: "application/pdf", hasPrivatePdf: true }];
  const context = { lectures, activeLectureDetailsId: "test", sessionLectureUrls: new Map(),
    medStepStudyPreview: { getPdf: () => { fetches++; return new Promise(resolve => { finish = resolve; }); } },
    medStepAIReadingScope: () => "test-account", URL: { createObjectURL: () => "blob:test" },
    document: { querySelector: () => button }, isLecturePdf: () => true,
    openLectureReader: () => { render++; }, medStepAlert: () => assert.fail("unexpected error"), console };
  new Script(source).runInNewContext(context);
  const first = context.openLecture("test");
  const duplicate = context.openLecture("test");
  const background = context.getLectureSourceUrl(lectures[0]);
  assert.equal(button.disabled, true);
  assert.match(button.textContent, /جارٍ فتح/);
  assert.equal(fetches, 1);
  finish(new Blob(["%PDF-1.7"]));
  await Promise.all([first, duplicate, background]);
  assert.equal(render, 1);
  assert.equal(button.disabled, false);
  assert.equal(await context.getLectureSourceUrl(lectures[0]), "blob:test");
  assert.equal(fetches, 1);
});

test("account deletion calls the synced service and never silently rolls back via local-only storage", async () => {
  const source = app.slice(app.indexOf("async function deleteLecture(id)"), app.indexOf("// الوضع الليلي والنهاري", app.indexOf("async function deleteLecture(id)")));
  let deleted = "", canceled = 0, cleaned = "";
  const context = { lectures: [{ id: "test", name: "test.pdf" }], lectureDeleteRequests: new Set(),
    medStepConfirm: async () => true, lectureSourceSession: () => "account",
    medStepStudyPreview: { deleteLecture: async id => { deleted = id; } },
    activeLectureDetailsId: "", activePdfReader: null, closeLectureDeleteMenus() {},
    medStepAIOrganizationJobs: new Map([["test", { controller: { abort: () => canceled++ } }]]),
    medStepAIReviewJobs: new Map(), medStepAIIndexingByLecture: new Map(),
    document: { querySelectorAll: () => [] }, setLecturePreparation() {}, renderLectures() {},
    deletePreparedLecture: async id => { cleaned = id; },
    saveLecturesToStorage: () => assert.fail("local-only storage was touched"),
    medStepAlert: msg => assert.fail(msg), console };
  new Script(source).runInNewContext(context);
  await context.deleteLecture("test");
  assert.equal(deleted, "test");
  assert.equal(canceled, 1);
  assert.equal(cleaned, "test");
  assert.equal(context.lectureDeleteRequests.size, 0);
});

test("deletion marks hide the lecture even if a card still references it", () => {
  const source = study.slice(study.indexOf("function sourceRecord("), study.indexOf("function loadScript("));
  const context = { privatePdfEnabled: true, isLectureId: id => typeof id === "string", svgFreeImage: /^data:image/, 
    readPlan: () => null };
  new Script(source).runInNewContext(context);
  const card = { id: "card", data: () => ({ question: "q", answer: "a", sourceLectureId: "test", sourceLectureName: "test.pdf" }) };
  const meta = { id: "test", data: () => ({ name: "test.pdf", deleted: true }) };
  const result = context.projectStudy([meta], [card], [], [], [], []);
  assert.equal(result.lectures.length, 0);
  assert.equal(result.cards.length, 1);
  assert.ok(result.deleted.has("test"));
  const pending = context.projectStudy([{ id: "test", data: () => ({ name: "test.pdf", deletingPdf: true }) }], [card], [], [], [], []);
  assert.equal(pending.lectures[0].deletingPdf, true);
});

test("file retrieval stops when the account session ends even if auth is still waiting", async () => {
  const controller = new AbortController();
  const user = { uid: "test", getIdToken: () => new Promise(() => {}) };
  const pending = studentFile({ currentUser: user }, user, "test", controller.signal);
  controller.abort(new Error("session ended"));
  await assert.rejects(pending, /session ended/);
});

test("account PDF resolver tries the authorized file service even without a synced metadata flag", async () => {
  const source=app.slice(app.indexOf("const lectureSourceRequests ="),app.indexOf("// قارئ PDF الداخلي للمحاضرات"));
  const lecture={id:"pdf-local-queue",type:"application/pdf"};
  let calls=0,scope="student";
  const ctx={lectures:[lecture],sessionLectureUrls:new Map(),medStepStudyPreview:{getPdf:async id=>{
    assert.equal(id,lecture.id);calls++;return new Blob(["%PDF-1.7"]);
  }},medStepAIReadingScope:()=>scope,URL:{createObjectURL:()=> "blob:queued"}};
  new Script(source).runInNewContext(ctx);
  assert.equal(await ctx.getLectureSourceUrl(lecture),"blob:queued");
  assert.equal(calls,1);
  assert.equal(await ctx.getLectureSourceUrl(lecture),"blob:queued");
  assert.equal(calls,1);
  const indexer=app.slice(app.indexOf("async function medStepAIRunAutoIndexLecture("),app.indexOf("async function deletePreparedLecture("));
  assert.match(indexer,/lecture\._sourceFile \|\| await getLectureSourceUrl\(lecture\)/);
  assert.doesNotMatch(indexer,/lecture\.hasPrivatePdf &&/);
});

test("account PDF resolver never creates a source URL after the account changes", async()=>{
  const source=app.slice(app.indexOf("const lectureSourceRequests ="),app.indexOf("// قارئ PDF الداخلي للمحاضرات"));
  const lecture={id:"pdf-old",type:"application/pdf"};
  let scope="student-a",release;
  const ctx={lectures:[lecture],sessionLectureUrls:new Map(),medStepStudyPreview:{getPdf:()=>new Promise(resolve=>{release=resolve;})},
    medStepAIReadingScope:()=>scope,URL:{createObjectURL:()=>assert.fail("cross-account PDF URL")}};
  new Script(source).runInNewContext(ctx);
  const pending=ctx.getLectureSourceUrl(lecture);
  scope="student-b";
  release(new Blob(["%PDF-1.7"]));
  await assert.rejects(pending,/لم تعد المحاضرة متاحة/);
  assert.equal(ctx.sessionLectureUrls.size,0);
});
