const catalog = `<div class="library-filters">
  <div>
    <label for="librarySearch">البحث في المحاضرات</label>
    <input id="librarySearch" type="search" placeholder="ابحث بالعنوان أو المادة" disabled>
  </div>
  <div>
    <label for="librarySubject">المادة</label>
    <select id="librarySubject" disabled><option value="">كل المواد</option></select>
  </div>
</div>
<p id="libraryStatus" role="status">جارٍ تحميل المحاضرات…</p>
<!-- library-connect -->
<button id="libraryRetry" class="btn btn-ghost" type="button" hidden>إعادة التحميل</button>
<ul id="libraryEntries" class="library-entries"></ul>`;

const reader = `<dialog id="libraryReader" class="library-reader" aria-labelledby="libraryReaderTitle">
  <header class="library-reader-header">
    <h2 id="libraryReaderTitle"></h2>
    <button id="libraryClose" class="medstep-close" type="button" aria-label="إغلاق المعاينة" autofocus></button>
  </header>
  <p id="libraryPdfStatus" role="status"></p>
  <div class="library-pdf-page">
    <canvas id="libraryCanvas" aria-label="صفحة المحاضرة" hidden></canvas>
  </div>
  <footer class="library-reader-footer">
    <div class="library-pagination">
      <button id="libraryPrev" class="btn btn-ghost" type="button" disabled>الصفحة السابقة</button>
      <span id="libraryPageNumber" aria-live="polite"></span>
      <button id="libraryNext" class="btn btn-ghost" type="button" disabled>الصفحة التالية</button>
    </div>
    <a id="libraryDownload" class="btn btn-primary" download>تنزيل ملف PDF</a>
  </footer>
</dialog>`;

export const libraryAssets = '<link rel="stylesheet" href="/library/library.css?v=20261215-controls">' +
  '<script type="module" src="/library/view.mjs?v=20261215-controls"></script>';

export const libraryDialog = `<dialog id="publicLibraryDialog" class="manual-question-dialog public-library-dialog" aria-labelledby="libraryTitle">
  <header class="manual-question-modal-head">
    <h3 id="libraryTitle" tabindex="-1">المكتبة العامة</h3>
    <button id="closePublicLibrary" class="medstep-close" type="button" aria-label="إغلاق المكتبة العامة"></button>
  </header>
  ${catalog}
</dialog>
${reader}`;

export function renderLibraryPage(template) {
  return template.replace("<!-- library-catalog -->", catalog).replace("<!-- library-reader -->", reader);
}
