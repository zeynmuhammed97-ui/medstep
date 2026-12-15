const byId = id => document.getElementById(id);
const dialog = byId("publicLibraryDialog");
const connect = byId("libraryConnect");
const search = byId("librarySearch");
const subject = byId("librarySubject");
const status = byId("libraryStatus");
const list = byId("libraryEntries");
const retry = byId("libraryRetry");
const reader = byId("libraryReader");
const canvas = byId("libraryCanvas");
const readerStatus = byId("libraryPdfStatus");
const prev = byId("libraryPrev");
const next = byId("libraryNext");
const pageNumber = byId("libraryPageNumber");
const pdfPath = id => "/library/files/" + encodeURIComponent(id) + ".pdf";
let catalog = [];
let loading = false;
let session = null;

function normalized(text) {
  return text.normalize("NFKD").replace(/\p{M}|ـ/gu, "").replace(/ٱ/g, "ا").replace(/ى/g, "ي").toLocaleLowerCase("ar");
}

function entry(title, tag, className = "") {
  const node = document.createElement(tag);
  node.textContent = title;
  if (className) node.className = className;
  return node;
}

function lectureRow(lecture) {
  const row = entry("", "li", "library-entry");
  const actions = entry("", "div", "library-entry-actions");
  const preview = entry("معاينة PDF", "button", "btn btn-primary");
  preview.type = "button";
  preview.addEventListener("click", () => openReader(lecture));
  const download = entry("تنزيل", "a", "btn btn-ghost");
  download.href = pdfPath(lecture.id);
  download.download = `${lecture.id}.pdf`;
  actions.append(preview, download);
  row.append(entry(lecture.subject, "span", "library-subject"), entry(lecture.title, "h2"), entry(lecture.description, "p"), actions);
  return row;
}

function render() {
  const terms = normalized(search.value).trim().split(/\s+/).filter(Boolean);
  const matching = catalog.filter(lecture => {
    const searchable = normalized(`${lecture.title} ${lecture.subject} ${lecture.description}`);
    return (!subject.value || lecture.subject === subject.value) && terms.every(term => searchable.includes(term));
  });
  list.replaceChildren(...matching.map(lectureRow));
  status.textContent = matching.length ? `عدد الملفات المعروضة: ${matching.length}`
    : catalog.length ? "لا توجد محاضرات تطابق البحث أو المادة المختارة." : "لا توجد محاضرات منشورة بعد.";
}

async function loadCatalog() {
  if (loading) return;
  loading = true;
  retry.hidden = true;
  if (connect) connect.hidden = true;
  status.textContent = "جارٍ تحميل المحاضرات…";
  try {
    const response = await fetch("/library/catalog.json", { cache: "no-store" });
    if (!response.ok) throw new Error("Catalog unavailable");
    catalog = await response.json();
    if (!Array.isArray(catalog)) throw new Error("Invalid catalog");
    const selection = subject.value;
    const subjects = [...new Set(catalog.map(lecture => lecture.subject))].sort((a, b) => a.localeCompare(b, "ar"));
    subject.replaceChildren(new Option("كل المواد", ""), ...subjects.map(name => new Option(name, name)));
    subject.value = subjects.includes(selection) ? selection : "";
    search.disabled = subject.disabled = false;
    render();
  } catch {
    status.textContent = "تعذّر تحميل المكتبة. أعد المحاولة.";
    retry.hidden = false;
    if (connect) connect.hidden = false;
  } finally {
    loading = false;
  }
}

function updatePagination(view, busy) {
  prev.disabled = busy || !view.pdf || view.page === 1;
  next.disabled = busy || !view.pdf || view.page === view.pdf.numPages;
}

async function renderPage(view) {
  updatePagination(view, true);
  try {
    const page = await view.pdf.getPage(view.page);
    if (session !== view) return;
    const viewport = page.getViewport({ scale: Math.min(devicePixelRatio || 1, 2) });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    view.renderTask = page.render({ canvasContext: canvas.getContext("2d"), viewport });
    await view.renderTask.promise;
    if (session !== view) return;
    canvas.hidden = false;
    readerStatus.textContent = "";
    pageNumber.textContent = `صفحة ${view.page} من ${view.pdf.numPages}`;
  } catch {
    if (session === view) {
      canvas.hidden = true;
      readerStatus.textContent = "تعذّر عرض الصفحة. يمكنك تنزيل الملف لقراءته.";
    }
  } finally {
    if (session === view) {
      view.renderTask = null;
      updatePagination(view, false);
    }
  }
}

async function openReader(lecture) {
  if (reader.open) return;
  const view = { page: 1 };
  session = view;
  byId("libraryReaderTitle").textContent = lecture.title;
  byId("libraryDownload").href = pdfPath(lecture.id);
  byId("libraryDownload").download = `${lecture.id}.pdf`;
  readerStatus.textContent = "جارٍ فتح الملف…";
  pageNumber.textContent = "";
  canvas.hidden = true;
  updatePagination(view, true);
  reader.showModal();
  try {
    const pdfjs = await import("/library/pdf.mjs");
    if (session !== view) return;
    pdfjs.GlobalWorkerOptions.workerSrc = "/library/pdf.worker.mjs";
    view.loadingTask = pdfjs.getDocument({ url: pdfPath(lecture.id), isEvalSupported: false });
    view.pdf = await view.loadingTask.promise;
    if (session === view) await renderPage(view);
  } catch {
    if (session === view) readerStatus.textContent = "تعذّر فتح المعاينة. يمكنك تنزيل الملف لقراءته.";
  }
}

function closeReader() {
  const view = session;
  session = null;
  view?.renderTask?.cancel();
  if (view?.loadingTask) void view.loadingTask.destroy().catch(() => {});
  reader.close();
}

reader.addEventListener("cancel", event => { event.preventDefault(); closeReader(); });
byId("libraryClose").addEventListener("click", closeReader);
prev.addEventListener("click", () => { if (session && !prev.disabled) { session.page--; void renderPage(session); } });
next.addEventListener("click", () => { if (session && !next.disabled) { session.page++; void renderPage(session); } });
search.addEventListener("input", render);
subject.addEventListener("change", render);
retry.addEventListener("click", loadCatalog);
window.addEventListener("medstep-library-connected", () => {
  if (!dialog || dialog.open) void loadCatalog();
});

if (dialog) {
  document.addEventListener("click", event => {
    const trigger = event.target.closest("[data-open-public-library]");
    if (!trigger || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (dialog.open) return;
    const menu = trigger.closest("details");
    if (menu?.open) {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
    if (document.body.classList.contains("main-nav-open")) window.toggleMainNavigation?.(false);
    dialog.showModal();
    byId("libraryTitle").focus();
    void loadCatalog();
  });
  byId("closePublicLibrary").addEventListener("click", () => dialog.close());
  for (const modal of [dialog, reader]) {
    modal.addEventListener("keydown", event => {
      if (event.key === "Escape") event.stopPropagation();
    });
  }
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
} else {
  try {
    const palette = localStorage.getItem("medstep_palette");
    document.body.dataset.palette = ["vibrant", "violet", "bold"].includes(palette) ? palette : "vibrant";
    document.body.classList.toggle("light-mode", localStorage.getItem("medstep_theme") === "light");
  } catch { document.body.dataset.palette = "vibrant"; }
  void loadCatalog();
}
