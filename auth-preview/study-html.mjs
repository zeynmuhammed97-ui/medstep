import { credentialPanels } from "./account-credentials-html.mjs";
import { libraryAssets, libraryDialog } from "./library-panels.mjs";

const avatar = `<span class="student-account-avatar" aria-hidden="true">
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2"/></svg>
  <img data-account-photo alt="" hidden>
</span>`;

const profileButton = `<button id="studentAccountTrigger" class="student-account-trigger" type="button" aria-label="تسجيل الدخول" aria-haspopup="dialog" aria-controls="studentSignInDialog" aria-expanded="false">${avatar}<span class="login-caption">تسجيل الدخول</span></button>`;
const previewProfileLink = `<a class="student-account-trigger" href="/account/" aria-label="ملفي الشخصي">${avatar}</a>`;

const signInSheet = `<dialog id="studentSignInDialog" class="student-sign-in-sheet" aria-labelledby="accountTitle">
  <header class="student-account-dialog-heading">
    <h2 id="accountTitle" tabindex="-1">تسجيل الدخول</h2>
    <button class="main-navigation-close medstep-close" type="button" data-close-sign-in aria-label="إغلاق تسجيل الدخول"></button>
  </header>
  ${credentialPanels}
  <p id="accountStatus" class="account-status" role="status" aria-atomic="true"></p>
</dialog>`;

const profileDialog = `<dialog id="studentAccountDialog" class="student-account-dialog" aria-labelledby="studentAccountTitle">
  <header class="student-account-dialog-heading">
    <h2 id="studentAccountTitle">المعلومات الشخصية</h2>
    <button id="studentAccountClose" class="student-account-close medstep-close" type="button" aria-label="إغلاق نافذة الحساب" autofocus></button>
  </header>
  <div class="student-account-identity">
    ${avatar}
    <h3 id="studentAccountName" dir="auto"></h3>
    <div class="student-account-photo-actions">
      <label class="btn btn-ghost student-account-photo-label">اختيار صورة
        <input id="studentAccountPhotoInput" type="file" accept="image/jpeg,image/png,image/webp">
      </label>
      <button id="studentAccountPhotoRemove" class="btn btn-ghost" type="button" hidden>إزالة الصورة</button>
    </div>
    <small>تُحفظ الصورة على هذا الجهاز فقط.</small>
  </div>
  <div class="student-account-summary">
    <dl><div><dt>البريد الإلكتروني</dt><dd><bdi id="studentAccountEmail"></bdi></dd></div>
    <div><dt>حالة التحقق</dt><dd id="studentAccountVerification"></dd></div></dl>
  </div>
  <nav class="student-account-actions" aria-label="إعدادات الحساب">
    <a data-confirmed-account href="/study/?view=lectures" class="btn btn-primary" hidden>بيانات حسابي المتزامنة</a>
    <button data-confirmed-account data-account-action="library" class="btn btn-ghost" type="button" hidden>مكتبتي الدراسية</button>
    <button data-confirmed-account data-account-action="name" class="btn btn-ghost" type="button" hidden>تعديل الاسم</button>
    <button data-confirmed-account data-account-action="email" class="btn btn-ghost" type="button" hidden>تعديل البريد الإلكتروني</button>
    <button data-confirmed-account data-account-action="password" class="btn btn-ghost" type="button" hidden>تعديل كلمة المرور</button>
    <button id="studentAccountVerify" class="btn btn-primary" type="button" hidden>تأكيد بريدي</button>
    <button data-account-action="logout" class="btn btn-ghost" type="button">تسجيل الخروج</button>
  </nav>
  <p id="studentAccountStatus" role="status"></p>
</dialog>`;

const currentPassword = id => `<div class="field-group">
  <label for="${id}">كلمة المرور الحالية</label>
  <input id="${id}" name="currentPassword" type="password" autocomplete="current-password" dir="ltr" required>
</div>`;

const buttons = label => `<footer class="student-account-action-buttons">
  <button class="btn btn-ghost" data-dismiss-account-action type="button">إلغاء</button>
  <button class="btn btn-primary" type="submit">${label}</button>
</footer>`;

const accountActionDialog = `<dialog id="studentAccountActionDialog" class="student-account-action-dialog" aria-labelledby="studentAccountActionTitle">
  <header class="student-account-dialog-heading">
    <h2 id="studentAccountActionTitle"></h2>
    <button class="student-account-close medstep-close" data-dismiss-account-action type="button" aria-label="إغلاق النافذة"></button>
  </header>
  <form data-account-panel="name" method="post" hidden>
    <div class="field-group">
      <label for="studentNewName">الاسم الذي يظهر في حسابك</label>
      <input id="studentNewName" name="displayName" type="text" dir="auto" autocomplete="nickname" maxlength="80">
    </div>
    ${buttons("حفظ الاسم")}
  </form>
  <form data-account-panel="email" method="post" hidden>
    <p>رح يضل بريدك الحالي فعّال لحد ما تؤكّد العنوان الجديد من الرابط اللي بيوصلك.</p>
    <div class="field-group">
      <label for="studentNewEmail">البريد الإلكتروني الجديد</label>
      <input id="studentNewEmail" name="email" type="email" dir="ltr" autocomplete="email" autocapitalize="none" spellcheck="false" maxlength="254" required>
    </div>
    ${currentPassword("studentEmailPassword")}
    ${buttons("إرسال رابط التأكيد")}
  </form>
  <form data-account-panel="password" method="post" hidden>
    ${currentPassword("studentCurrentPassword")}
    <div class="field-group">
      <label for="studentNewPassword">كلمة المرور الجديدة</label>
      <input id="studentNewPassword" name="newPassword" type="password" dir="ltr" autocomplete="new-password" minlength="12" aria-describedby="studentNewPasswordHint" required>
      <small id="studentNewPasswordHint">استخدم 12 حرفًا أو رمزًا على الأقل.</small>
    </div>
    <div class="field-group">
      <label for="studentConfirmPassword">تأكيد كلمة المرور الجديدة</label>
      <input id="studentConfirmPassword" name="confirmPassword" type="password" dir="ltr" autocomplete="new-password" minlength="12" required>
    </div>
    ${buttons("حفظ كلمة المرور")}
    <button class="btn btn-ghost student-account-reset" type="button">إرسال رابط الاستعادة إلى بريدي</button>
  </form>
  <form data-account-panel="logout" method="post" hidden>
    <p>هل تريد تسجيل الخروج من MedStep على هذا الجهاز؟</p>
    ${buttons("تسجيل الخروج")}
  </form>
  <section data-account-panel="library" hidden>
    <nav class="student-account-library-tabs" aria-label="أقسام مكتبتي الدراسية">
      <button class="btn btn-ghost" type="button" data-study-category="cards" aria-pressed="true">البطاقات</button>
      <button class="btn btn-ghost" type="button" data-study-category="lectures" aria-pressed="false">المحاضرات</button>
      <button class="btn btn-ghost" type="button" data-study-category="quizzes" aria-pressed="false">الاختبارات</button>
      <button class="btn btn-ghost" type="button" data-study-category="results" aria-pressed="false">النتائج</button>
      <button class="btn btn-ghost" type="button" data-study-category="studyPlans" aria-pressed="false">الخطط</button>
    </nav>
    <p id="studentAccountLibraryStatus" role="status"></p>
    <ul id="studentAccountLibraryItems"></ul>
    <footer class="student-account-action-buttons">
      <a id="studentAccountLibraryOpen" class="btn btn-primary" href="/study/?view=cards">فتح قسم البطاقات</a>
    </footer>
  </section>
  <p id="studentAccountActionStatus" role="status" aria-atomic="true"></p>
</dialog>`;

export function studyPages(siteHtml, libraryLink = "", stagingNote = "", accountMenu = true, embedded = false) {
  const inlineLibraryLink = libraryLink.replace('href="/library/"', 'href="/library/" data-open-public-library aria-haspopup="dialog" aria-controls="publicLibraryDialog"');
  const desktopLibraryMenu = libraryLink ? `<details class="student-library-menu" id="studentLibraryMenu">
    <summary class="icon-btn top-header-action" aria-label="المزيد">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>
    </summary>
    <nav aria-label="المزيد من الأدوات">${inlineLibraryLink}</nav>
  </details>` : "";
  const mobileLibraryLink = libraryLink ? '<a class="main-nav-btn mobile-library-link" href="/library/" data-open-public-library aria-haspopup="dialog" aria-controls="publicLibraryDialog">' +
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h4v16H4zM10 4h4v16h-4zM16 5l4-1 3 15-4 1z"/></svg><span>المكتبة العامة</span></a>' : "";
  const shell = siteHtml.replace('<!-- mobile-library-link -->', mobileLibraryLink).replace(
    '<!-- student-library-header -->', desktopLibraryMenu
  ).replace('<span class="brand-kicker">MEDICAL LEARNING</span>', stagingNote || '<span class="brand-kicker">MEDICAL LEARNING</span>');
  const shared = shell.replace('<!-- student-account-dialog -->', accountMenu ? profileDialog + accountActionDialog + signInSheet : "");
  const withLibrary = libraryLink ? shared.replace("</body>", libraryDialog + "</body>") : shared;
  const libraryHead = libraryLink ? libraryAssets : "";
  const syncSettings = `<section id="studentDeviceSync" class="settings-section-card" aria-labelledby="studentDeviceSyncTitle" hidden>
    <div class="settings-control-row">
      <div><strong id="studentDeviceSyncTitle">مزامنة الحساب على هذا الجهاز</strong>
      <small>احفظ ملفات المحاضرات والبطاقات والاختبارات والنتائج والخطط والثيم على حسابك تلقائيًا.</small></div>
      <label class="settings-switch"><input id="studentDeviceSyncToggle" type="checkbox" aria-labelledby="studentDeviceSyncTitle" aria-describedby="studentDeviceSyncStatus" checked><span>تشغيل</span></label>
    </div>
    <p id="studentDeviceSyncStatus" class="settings-help-text" role="status"></p><p id="studentRecordSyncStatus" class="settings-help-text" role="status" hidden></p><p id="studentAppearanceSyncStatus" class="settings-help-text" role="status"></p>
  </section>`;
  const homeBody = embedded ? withLibrary
    .replace('<section class="settings-section-card" aria-labelledby="settingsDataTitle">', syncSettings + '$&')
    .replace(/<script src="((?!https?:|pwa\.js)[^"]+)"><\/script>/g, '<script type="application/x-medstep-workspace" src="$1"></script>')
    .replace('<div class="app-container">', '<div class="app-container"><p id="studentStudyStatus" role="status" hidden></p><p id="studentMigrationNotice" role="status" hidden></p>')
    .replace('<div id="smartPlansList"', '<p id="studentPlanSyncStatus" role="status"></p><div id="smartPlansList"')
    .replace('<section id="statsSection" class="card-panel stats-section">', '<section id="statsSection" class="card-panel stats-section">' +
      '<section id="studentQuizResults" hidden aria-labelledby="studentQuizResultsTitle"><h2 id="studentQuizResultsTitle">نتائج اختباراتي</h2>' +
      '<div id="studentQuizResultRows" class="quiz-landing-list"></div></section>') : withLibrary;
  const fastHome = embedded ? homeBody
    // Optional reader styles and scripts are loaded by home-account on first use.
    .replace(/<link rel="stylesheet" href="https:[^"]+\/(?:pdf_viewer|katex)\.min\.css" \/>/g, '')
    .replace(/<script src="https:[^"]+\/(?:pdf|tesseract|katex|auto-render)\.min\.js"><\/script>/g, '')
    .replace(/<script>\s*if \(window\.pdfjsLib\) \{[\s\S]*?\}\s*<\/script>/, '')
    .replace(/<script type="application\/x-medstep-workspace" src="([^"]+)">/g, (tag, src) => '<link rel="preload" as="script" href="' + src + '">' + tag)
    : homeBody;
  const studyHtml = fastHome.replace('<!-- student-account-header -->', accountMenu ? profileButton : previewProfileLink)
    .replace('</head>', `<style>
#studentAccountTrigger[aria-label="تسجيل الدخول"]{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;inline-size:auto;gap:5px;padding:0 10px;font:inherit;font-size:13px;font-weight:700;white-space:nowrap;color:var(--text-main)}
#studentAccountTrigger:not([aria-label="تسجيل الدخول"]) .login-caption{display:none}
@media(max-width:600px){
#studentAccountTrigger[aria-label="تسجيل الدخول"] .student-account-avatar{display:none}
#studentAccountTrigger[aria-label="تسجيل الدخول"]{padding:0 6px;font-size:12px}
.app-container > .top-header .brand-block{flex-wrap:wrap;gap:5px}
}
</style></head>`)
    .replace('</head>', libraryHead + (accountMenu ? '<script type="module" src="/account/home.js?v=20261223-fast1"></script>' : '') + '</head>');
  const studentStudyHtml = withLibrary
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace('<div id="smartPlansList"', '<p id="studentPlanSyncStatus" role="status"></p><div id="smartPlansList"')
    .replace('<div class="quiz-landing-library">', '<div class="field-group student-quiz-mode"><label for="studentQuizRunMode">نمط أداء الاختبار</label>' +
      '<select id="studentQuizRunMode"><option value="training">تدريبي</option><option value="exam">امتحاني</option></select></div><div class="quiz-landing-library">')
    .replace('<section id="statsSection" class="card-panel stats-section">', '<section id="statsSection" class="card-panel stats-section">' +
      '<section id="studentQuizResults" aria-labelledby="studentQuizResultsTitle"><h2 id="studentQuizResultsTitle">نتائج اختباراتي</h2>' +
      '<div id="studentQuizResultRows" class="quiz-landing-list"></div></section>')
    .replace('<details class="stats-extra-details stats-appendix">', '<details class="stats-extra-details stats-appendix" open>')
    .replace("</head>", libraryHead + "</head>")
    .replace("<head>", '<head><base href="/"><link rel="stylesheet" href="/study/view.css"><script type="module" src="/study/view.js?v=inline-study-1"></script>')
    .replace("<body>", '<body class="student-study"><header class="card-panel student-study-top">' + profileButton +
      '<nav class="account-links student-study-tabs" aria-label="مكتبة الحساب"><button class="btn btn-ghost" type="button" onclick="showAppView(\'cards\')">البطاقات</button>' +
      '<button class="btn btn-ghost" type="button" onclick="showAppView(\'lectures\')">المحاضرات</button>' +
      '<button class="btn btn-ghost" type="button" onclick="showAppView(\'quizzes\');showQuizLanding()">الاختبارات</button>' +
      '<button class="btn btn-ghost" type="button" onclick="showAppView(\'stats\')">النتائج</button>' +
      '<button class="btn btn-ghost" type="button" onclick="showAppView(\'planner\')">الخطة الدراسية</button>' + inlineLibraryLink +
      '<a class="btn btn-ghost" href="/account/">العودة إلى الحساب</a></nav>' +
      '<p id="studentStudyStatus" role="status">جارٍ التحقق من الحساب…</p></header>');

  // Start account initialization independently of optional PDF/math dependencies.
  return { studyHtml, studentStudyHtml };
}
