// Build a school-only shell from MedStep's existing university header/navigation,
// not a newly designed interface. University page and scripts stay untouched.
const icon='<span class="student-account-avatar" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2"/></svg></span>';
const replaceRequired=(source,from,to)=>{
  if(!source.includes(from))throw Error("University shell marker changed: "+from.slice(0,80));
  return source.replace(from,to);
};
export function renderSchoolShell(universityHTML,{account=false}={}){
  const begin=universityHTML.indexOf('<div class="app-container">');
  const end=universityHTML.indexOf('<main class="workspace-main">',begin);
  if(begin<0||end<0)throw Error("University workspace structure missing");
  let shell=universityHTML.slice(begin,end);
  shell=replaceRequired(shell,"MEDICAL LEARNING","SCHOOL LEARNING");
  shell=replaceRequired(shell,"<!-- student-account-header -->",account?'<a class="student-account-trigger" href="/account/" aria-label="ملفي الشخصي">'+icon+'</a>':'<button type="button" class="student-account-trigger" data-school-action="account" aria-label="ملفي الشخصي">'+icon+'</button>');
  shell=replaceRequired(shell,"<!-- student-library-header -->","");
  shell=replaceRequired(shell,"<!-- mobile-library-link -->","");
  // Preserve original data-view IDs: MedStep's mobile navigation CSS uses them.
  const views={home:"home",focus:"focus",lectures:"subjects",cards:"cards",quizzes:"quizzes",stats:"stats",planner:"plan",translator:"tutor"};
  for(const [original,school] of Object.entries(views)){
    shell=replaceRequired(shell,'data-view="'+original+'" onclick="showAppView(\''+original+'\');toggleMainNavigation(false)"',
      'data-view="'+original+'" data-school-view="'+school+'"');
  }
  shell=replaceRequired(shell,"<span>المحاضرات</span>","<span>المقررات</span>");
  const trans='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 8 6 8"/><path d="m4 14 6-8 2-2"/><path d="M2 5h12"/><path d="M12 19h10"/><path d="m16 5 5 14"/></svg><span>المترجم الطبي</span>';
  shell=replaceRequired(shell,trans,'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg><span>نُوى</span>');
  shell=shell.replaceAll('onclick="toggleMainNavigation()"','data-school-action="toggle-nav"').replaceAll('onclick="toggleMainNavigation(false)"','data-school-action="close-nav"');
  shell=replaceRequired(shell,'onclick="toggleSettingsView()"','data-school-action="settings"');
  shell=replaceRequired(shell,'onclick="showAppView(\'home\'); startReview()"','data-school-action="review"');
  shell=replaceRequired(shell,"<span>مراجعة البطاقات</span>","<span>مراجعة الدروس</span>");
  // Do not load any university mutation handlers, PDF/lecture scripts or inline actions.
  if(/\bonclick=|\bonchange=|<script\b/i.test(shell))throw Error("Unexpected university behavior in extracted shell");
  const mascotStart=universityHTML.indexOf('<div class="medstep-guide-root" id="medstepSiteGuide">');
  const mascotEnd=universityHTML.indexOf('<script src="medstep-site-guide.js',mascotStart);
  if(mascotStart<0||mascotEnd<0)throw Error("University Nuwa mascot marker missing");
  let mascot=universityHTML.slice(mascotStart,mascotEnd).replace('src="assets/nuwa-home-512.webp"','src="../assets/nuwa-home-512.webp"');
  mascot=replaceRequired(mascot,'id="medstepGuideToggle"','id="medstepGuideToggle" data-school-action="tutor"');
  // The university hint/animation engine is not loaded. Keep its real artwork and click target.
  mascot=mascot.replace(/<div class="medstep-nuwa-hint"[\s\S]*?<\/div>/,"");
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl"${account?" data-school-account":""}>
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#101a2c">
<title>MedStep — مساحة الطالب المدرسي</title>
<link rel="stylesheet" href="../style.css">
<link rel="stylesheet" href="student.css">
</head>
<body data-palette="vibrant" data-school-workspace>
${shell}
<main class="workspace-main"><div id="schoolPage" class="app-view active" data-school-page><div class="school-workspace" id="content" tabindex="-1"></div></div></main>
</div></div>
${mascot}
<footer class="school-preview-footer">نسخة تطويرية · الثالث الثانوي العلمي · ${account?"تُحفظ إجابات العينة فقط بعد تأكيد الخادم.":"لا تُرسل بيانات ولا تُحفظ بعد إعادة تحميل الصفحة."}</footer>
<script type="module" src="${account?"account-entry.js":"student.mjs"}"></script>
</body>
</html>
`;
}
