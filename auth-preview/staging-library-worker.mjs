import {readDocument} from "./document-reading.mjs";
import { DurableObject } from "cloudflare:workers";
import { adminError, adminOperation, ADMIN_API, json, pdfResponse, RequestError, verifyBodyHeaders } from "./library-http.mjs";
import { validLibraryId } from "./library-common.mjs";
import { routeStagingLibrary } from "./staging-library-access.mjs";
import { stagingLibraryStore } from "./staging-library-store.mjs";
import { routeStudentFile, studentFileOperation } from "./student-files-worker.mjs";
import { cachedNuwaBenchmark } from "./nuwa-benchmark.mjs";
import { routeStudentTool, verifyStudent } from "./student-tools-worker.mjs";
import { routeKnowledgeMemory, knowledgeMemoryOperation } from "../school-preview/server/knowledge-memory-worker.mjs";
import { routeOpenMath, openMathOperation } from "../school-preview/server/open-math-worker.mjs";
import { routeTutorCoach, tutorCoachOperation } from "../school-preview/server/tutor-coach-worker.mjs";
import { routeSchoolStudent, schoolStudentOperation } from "../school-preview/server/student-account-worker.mjs";
import { routeStudentPreparation, studentPreparationOperation, runStudentPreparationAlarm } from "./student-preparation-worker.mjs";

import { routeStudentOcr, studentOcrOperation, runStudentOcrAlarm } from "./student-ocr-worker.mjs";
import { nextLectureWork, scheduleLectureAlarm } from "./student-lecture-alarm.mjs";

async function readBody(request, type, limit) {
  verifyBodyHeaders(request.headers, type, limit);
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > limit) {
        void reader.cancel().catch(() => {});
        throw new RequestError(413, "حجم البيانات يتجاوز الحد المتاح.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export class StagingLibrary extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    this.preparationEnv = env;
  }

  async alarm() {
    const work = nextLectureWork(this.storage);
    if (work?.due > Date.now()) { await scheduleLectureAlarm(this.storage); return; }
    if(work?.table==="student_document_jobs")return readDocument(this.storage,this.preparationEnv);
    if (["student_ocr_pages", "student_ocr_visuals"].includes(work?.table)) await runStudentOcrAlarm(this.storage, this.preparationEnv, { table: work.table });
    else if (work) await runStudentPreparationAlarm(this.storage, this.preparationEnv);
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/school-open-math") return openMathOperation(request,this.storage,this.preparationEnv,readBody);
    if (path === "/school-knowledge-memory") return knowledgeMemoryOperation(request,this.storage,this.preparationEnv,readBody);
    if (path === "/school-tutor-coach") return tutorCoachOperation(request,this.storage,this.preparationEnv,readBody);
    if (path.startsWith("/school-student/")) return schoolStudentOperation(request, this.storage, readBody);
    if (path === "/nuwa-benchmark" && new URL(request.url).hostname === "medstep-internal" && request.method === "POST") return cachedNuwaBenchmark(this.storage,this.preparationEnv,undefined,Date.now(),(["long","expansion"].includes(new URL(request.url).searchParams.get("kind"))?new URL(request.url).searchParams.get("kind"):"short"));
    if (path.startsWith("/api/student/files/")) return studentFileOperation(request, this.storage, readBody);
    if (path.startsWith("/api/student/ocr/")) return studentOcrOperation(request, this.storage, readBody);
    if (path.startsWith("/api/student/preparation/")) return studentPreparationOperation(request, this.storage, readBody);
    this.store ||= stagingLibraryStore(this.storage);
    if (path === ADMIN_API || path.startsWith(ADMIN_API + "/")) {
      // This object is reachable only through the Worker binding after its publisher check.
      try {
        return await adminOperation({ method: request.method, path, headers: request.headers, store: this.store,
          readBody: (type, limit) => readBody(request, type, limit) });
      } catch (error) { return adminError(error); }
    }
    if (request.method !== "GET") return new Response(null, { status: 405 });
    if (path === "/library/catalog.json") return json(200, this.store.listPublished());
    const fileId = /^\/library\/files\/([a-z0-9-]+)\.pdf$/.exec(path)?.[1];
    const file = validLibraryId(fileId) && this.store.publishedPdf(fileId);
    return file ? pdfResponse(fileId, file, "inline") : new Response(null, { status: 404 });
  }
}

export default {
  fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === "/api/student/school/open-math") return routeOpenMath(request,env,verifyStudent,readBody);
    if (path === "/api/student/school/knowledge-memory") return routeKnowledgeMemory(request,env,verifyStudent,readBody);
    if (path === "/api/student/school/tutor-coach") return routeTutorCoach(request,env,verifyStudent,readBody);
    if (path.startsWith("/api/student/school/")) return routeSchoolStudent(request, env, verifyStudent, readBody);
    if (path.startsWith("/api/student/files/")) return routeStudentFile(request, env);
    if (path.startsWith("/api/student/ocr/")) return routeStudentOcr(request, env);
    if (path.startsWith("/api/student/preparation/")) return routeStudentPreparation(request, env);
    if (path.startsWith("/api/student/")) {
      return routeStudentTool(request, env, (type, limit) => readBody(request, type, limit));
    }
    return routeStagingLibrary(request, env);
  }
};
