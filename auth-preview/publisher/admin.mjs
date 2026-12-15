import "../../medstep-ai-layout-engine.js";
import "../../medstep-ai-engine.js";
import { initializeApp } from "firebase/app";
import { browserSessionPersistence, connectAuthEmulator, initializeAuth, onAuthStateChanged } from "firebase/auth";
import { EMULATOR_ORIGIN, PROJECT_ID, matchesAccountOrigin } from "../preview-config.mjs";

const endpoint = "/admin/api/lectures";
const byId = id => document.getElementById(id);
const panel = byId("publisherPanel");
const list = byId("publisherEntries");
const title = byId("publisherTitle");
const subject = byId("publisherSubject");
const description = byId("publisherDescription");
const pdf = byId("publisherPdf");
const confirmDialog = byId("publisherConfirm");
let session;
let entries = [];
let selected;
let newId = crypto.randomUUID();
let busy = false;
let nextStatus;

const fields = () => ({ title: title.value.trim(), subject: subject.value.trim(), description: description.value.trim() });
const savedFields = () => ({ title: selected?.title ?? "", subject: selected?.subject ?? "", description: selected?.description ?? "" });
const isDirty = () => JSON.stringify(fields()) !== JSON.stringify(savedFields());
const setMessage = message => { byId("publisherStatus").textContent = message; };
const entryPath = id => endpoint + "/" + encodeURIComponent(id);

function syncControls() {
  const published = selected?.status === "published";
  for (const field of [title, subject, description]) field.readOnly = published;
  byId("publisherSave").hidden = published;
  byId("publisherReset").hidden = !isDirty() && !pdf.files.length;
  byId("publisherFiles").hidden = !selected;
  byId("publisherUpload").hidden = published;
  byId("publisherDownload").hidden = !selected?.hasFile;
  byId("publisherPublish").hidden = published;
  byId("publisherPublish").disabled = !selected?.hasFile || isDirty() || Boolean(pdf.files.length);
  byId("publisherUnpublish").hidden = !published;
}

function listEntry(record) {
  const row = document.createElement("li");
  const open = document.createElement("button");
  open.type = "button";
  open.className = "btn btn-ghost";
  open.textContent = record.title;
  open.setAttribute("aria-current", String(record.id === selected?.id));
  open.addEventListener("click", () => {
    if (record.id !== selected?.id && mayLeaveEditor()) showEntry(record);
  });
  const label = document.createElement("span");
  label.textContent = record.status === "published" ? "منشورة" : "مسودّة";
  row.append(open, label);
  return row;
}

function showEntry(record) {
  selected = record;
  newId = crypto.randomUUID();
  const saved = savedFields();
  title.value = saved.title;
  subject.value = saved.subject;
  description.value = saved.description;
  pdf.value = "";
  byId("publisherEditorTitle").textContent = record?.title ?? "مسودّة جديدة";
  byId("publisherFileStatus").textContent = record?.hasFile ? "ملف PDF جاهز." : "أضف ملف PDF قبل النشر.";
  list.replaceChildren(...entries.map(listEntry));
  syncControls();
}

function mayLeaveEditor() {
  if (!isDirty() && !pdf.files.length) return true;
  setMessage("احفظ تغييرات المحاضرة أو ألغِها قبل الانتقال.");
  return false;
}

function hidePanel(message) {
  panel.hidden = true;
  clearDiagnostic();
  diagnosticFile.value = "";
  entries = [];
  showEntry();
  if (confirmDialog.open) confirmDialog.close("cancel");
  setMessage(message);
}

async function request(view, path = endpoint, options = {}, refresh = false) {
  const token = await view.user.getIdToken(refresh);
  if (session !== view) throw new Error("تغيّرت جلسة الدخول.");
  const headers = { ...options.headers, Authorization: "Bearer " + token };
  const response = await fetch(path, { ...options, headers, signal: view.controller.signal, cache: "no-store" });
  if (!response.ok) {
    const details = await response.json().catch(() => ({}));
    const error = new Error(details.error || "تعذّر إكمال العملية.");
    if (session === view && [401, 403].includes(response.status)) hidePanel(error.message);
    throw error;
  }
  return response;
}

async function operate(action) {
  if (busy || !session || panel.hidden) return;
  const view = session;
  busy = panel.inert = true;
  setMessage("جارٍ تنفيذ العملية…");
  try { await action(view); }
  catch (error) { if (session === view) setMessage(error.message || "تعذّر الاتصال بلوحة الإدارة."); }
  finally { busy = panel.inert = false; }
}

function acceptRow(view, row, message) {
  if (view !== session) return;
  const index = entries.findIndex(record => record.id === row.id);
  if (index === -1) entries.push(row);
  else entries[index] = row;
  showEntry(row);
  setMessage(message);
}

function jsonOptions(method, input, record) {
  return { method, body: JSON.stringify(input), headers: { "Content-Type": "application/json", ...(record ? { "If-Match": `"${record.revision}"` } : {}) } };
}

const diagnosticFile = byId("publisherDiagnosticFile");
const diagnosticPage = byId("publisherDiagnosticPage");
const diagnosticStatus = byId("publisherDiagnosticStatus");
const diagnosticRun = byId("publisherDiagnosticRun");
const diagnosticDownload = byId("publisherDiagnosticDownload");
const diagnosticDelivery = byId("publisherDiagnosticDelivery");
const diagnosticSend = byId("publisherDiagnosticSend");
const diagnosticKey = byId("publisherDiagnosticKey");
let diagnosticReport;
let diagnosticRevision = 0;

function clearDiagnostic() {
  diagnosticRevision++;
  diagnosticReport = undefined;
  diagnosticStatus.replaceChildren();
  diagnosticDownload.hidden = true;
  diagnosticDelivery.hidden = true;
  diagnosticDelivery.open = false;
  diagnosticKey.value = "";
  diagnosticRun.disabled = false;
  diagnosticSend.disabled = false;
}

for (const input of [diagnosticFile, diagnosticPage]) input.addEventListener("change", clearDiagnostic);

byId("publisherDiagnosticForm").addEventListener("submit", async event => {
  event.preventDefault();
  const file = diagnosticFile.files[0];
  if (!file || diagnosticRun.disabled || !session || panel.hidden) return;
  clearDiagnostic();
  const revision = diagnosticRevision;
  const view = session;
  diagnosticRun.disabled = true;
  diagnosticStatus.textContent = "جارٍ فحص الصفحة على جهازك…";
  try {
    const pdfModule = "/study/pdf.mjs";
    const pdf = await import(pdfModule);
    pdf.GlobalWorkerOptions.workerSrc = "/study/pdf.worker.mjs";
    window.pdfjsLib = pdf;
    const result = await window.MedStepAIEngine.diagnosePdfPage(file, Number(diagnosticPage.value));
    if (view !== session || panel.hidden || revision !== diagnosticRevision) return;
    diagnosticReport = {
      pageNumber: result.pageNumber, pageCount: result.pageCount, itemCount: result.itemCount,
      itemDetails: result.itemDetails.slice(0, 250)
    };
    diagnosticDownload.hidden = false;
    diagnosticDelivery.hidden = false;
    diagnosticStatus.textContent = "التقرير جاهز للتنزيل.";
  } catch (error) {
    if (revision === diagnosticRevision) diagnosticStatus.textContent = error.message || "تعذّر تشخيص الصفحة.";
  } finally {
    if (revision === diagnosticRevision) diagnosticRun.disabled = false;
  }
});

diagnosticDownload.addEventListener("click", () => {
  if (!diagnosticReport || !session || panel.hidden) return;
  const data = new Blob([JSON.stringify(diagnosticReport, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = url;
  link.download = "medstep-diagnostic-page-" + diagnosticReport.pageNumber + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

byId("publisherDiagnosticSendForm").addEventListener("submit", async event => {
  event.preventDefault();
  if (!diagnosticReport || !session || panel.hidden || diagnosticSend.disabled) return;
  const key = diagnosticKey.value.trim();
  if (!key) return;
  diagnosticKey.value = "";
  const revision = diagnosticRevision;
  diagnosticSend.disabled = true;
  try {
    const response = await fetch("https://medstep-quiz.zeynmuhammed97.workers.dev/diagnostics", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      credentials: "omit",
      redirect: "error",
      signal: session.controller.signal,
      body: JSON.stringify(diagnosticReport)
    });
    const saved = await response.json();
    if (!response.ok || !saved.success || !saved.reportUrl) throw Error(saved.error);
    if (revision !== diagnosticRevision) return;
    const link = document.createElement("a");
    link.href = "https://medstep-quiz.zeynmuhammed97.workers.dev/diagnostics/" +
      encodeURIComponent(new URL(saved.reportUrl).pathname.split("/").at(-1));
    link.textContent = "رابط تقرير التشخيص";
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "btn btn-ghost";
    copy.textContent = "نسخ الرابط";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(link.href);
        copy.textContent = "تم النسخ";
      } catch {
        link.focus();
      }
    });
    diagnosticStatus.replaceChildren(document.createTextNode("حُفظ التقرير لمدة ١٠ دقائق. "), link, copy);
  } catch {
    if (revision === diagnosticRevision) diagnosticStatus.textContent = "تعذّر إرسال التقرير. نسخته المحلية جاهزة للتنزيل.";
  } finally {
    if (revision === diagnosticRevision) diagnosticSend.disabled = false;
  }
});

byId("publisherMetadata").addEventListener("input", syncControls);
byId("publisherMetadata").addEventListener("submit", event => {
  event.preventDefault();
  const record = selected;
  const id = record?.id ?? newId;
  const metadata = fields();
  void operate(async view => {
    const response = await request(view, entryPath(id), jsonOptions(record ? "PATCH" : "PUT", metadata, record));
    acceptRow(view, await response.json(), "تم حفظ المسودّة.");
  });
});

byId("publisherUpload").addEventListener("submit", event => {
  event.preventDefault();
  const file = pdf.files[0];
  const record = selected;
  if (!file || !record || record.status !== "draft") return;
  if (isDirty()) { setMessage("احفظ بيانات المسودّة قبل إرفاق الملف."); return; }
  if (file.size > 20 * 1024 * 1024) { setMessage("حجم الملف يتجاوز 20 ميغابايت."); return; }
  void operate(async view => {
    const response = await request(view, entryPath(record.id) + "/pdf", {
      method: "PUT", body: file, headers: { "Content-Type": "application/pdf", "If-Match": `"${record.revision}"` }
    });
    acceptRow(view, await response.json(), "تم حفظ ملف PDF في المسودّة.");
  });
});

function proposeStatus(status) {
  if (busy || !selected || isDirty() || pdf.files.length) return;
  nextStatus = status;
  const publishing = status === "published";
  const label = publishing ? "نشر المحاضرة" : "إرجاع إلى المسودّات";
  byId("publisherConfirmTitle").textContent = label;
  byId("publisherConfirmAction").textContent = publishing ? "تأكيد النشر" : "تأكيد إرجاع المحاضرة";
  byId("publisherConfirmMessage").textContent = publishing
    ? `سيتمكن زوّار المكتبة العامة من قراءة ملف «${selected.title}» وتنزيله.`
    : `ستُزال محاضرة «${selected.title}» من المكتبة العامة ويبقى ملفها محفوظًا في اللوحة.`;
  confirmDialog.returnValue = "";
  confirmDialog.showModal();
}

byId("publisherPublish").addEventListener("click", () => proposeStatus("published"));
byId("publisherUnpublish").addEventListener("click", () => proposeStatus("draft"));
confirmDialog.addEventListener("close", () => {
  const record = selected;
  const status = nextStatus;
  nextStatus = undefined;
  if (confirmDialog.returnValue !== "apply" || !record || !status || panel.hidden) return;
  void operate(async view => {
    const response = await request(view, entryPath(record.id) + "/status", jsonOptions("POST", { status }, record));
    acceptRow(view, await response.json(), status === "published" ? "تم نشر المحاضرة." : "تم إرجاع المحاضرة إلى المسودّات.");
  });
});

byId("publisherDownload").addEventListener("click", () => {
  const record = selected;
  if (!record?.hasFile) return;
  void operate(async view => {
    const response = await request(view, entryPath(record.id) + "/pdf");
    const file = await response.blob();
    if (view !== session) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `${record.id}.pdf`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    setMessage("تم تجهيز الملف للتنزيل.");
  });
});

byId("publisherNew").addEventListener("click", () => { if (mayLeaveEditor()) showEntry(); });
byId("publisherReset").addEventListener("click", () => showEntry(selected));
pdf.addEventListener("change", syncControls);
byId("publisherRefresh").addEventListener("click", () => {
  if (!mayLeaveEditor()) return;
  const id = selected?.id;
  void operate(async view => {
    const records = await (await request(view)).json();
    if (session !== view) return;
    entries = records;
    showEntry(entries.find(record => record.id === id));
    setMessage("تم تحديث القائمة.");
  });
});

const staging = __MEDSTEP_STAGING__;
if (!matchesAccountOrigin(location, staging)) throw new Error("Publisher is unavailable on this origin");
const auth = initializeAuth(initializeApp(staging?.firebase ?? { projectId: PROJECT_ID, apiKey: "demo-medstep-local-only" }),
  { persistence: browserSessionPersistence });
if (!staging) connectAuthEmulator(auth, EMULATOR_ORIGIN, { disableWarnings: true });
onAuthStateChanged(auth, async user => {
  session?.controller.abort();
  session = user ? { user, controller: new AbortController() } : undefined;
  const view = session;
  hidePanel(user ? "جارٍ التحقق من صلاحية النشر…" : "سجّل الدخول بحساب الإدارة لفتح هذه اللوحة.");
  if (!view) return;
  try {
    const records = await (await request(view, endpoint, {}, true)).json();
    if (session !== view) return;
    entries = records;
    showEntry();
    panel.hidden = false;
    setMessage("");
  } catch (error) { if (session === view) hidePanel(error.message || "تعذّر فتح لوحة الإدارة."); }
});
window.addEventListener("pagehide", () => {
  session?.controller.abort();
  session = undefined;
  hidePanel("");
});
window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
