import {validOpenMathRequest,draftContextLabels} from "./open-math-assistant.mjs";
import { curriculum } from "./preview-content.mjs";
import { mathCatalog, getUnitReference } from "./math-catalog.mjs";
import { getTutorCard,localTutorCard } from "./tutor-cards.mjs";
import { tutorPaths, getTutorPath, tutorLessonId, startTutor, tutorTransition, recommendTutor, tutorProgress, tutorInputLimit } from "./guided-tutor.mjs";
import { writtenProblems, getWrittenProblem, writtenMaximum, submitWritten, answerLimit } from "./written-practice.mjs";
import { sequenceUnit, sequenceConcepts, getSequenceLesson, getSequenceConcept, recordSequenceAnswer, sequenceEvidence } from "./sequence-unit.mjs";
import { createStudentAccountClient } from "./student-account-client.mjs";
import { createSchoolKnowledge } from "./knowledge-engine.mjs";
import { knowledgeSnapshot } from "./knowledge-catalog.mjs";
import { validatePreviewCurriculum, questionsFor, recordChoice, conceptEvidence, nextConcept } from "./student-core.mjs";
const concepts = validatePreviewCurriculum(curriculum);
const all = [...concepts.values()];
const diagnostic = questionsFor(concepts,"diagnostic");
const root = document.querySelector("#content");
let attempts = {}, currentView = "home", activeQuiz = null;
// Draft lesson evidence is session-only, separate from server-scored legacy fixture.
let sequenceAttempts = {}, sequenceHints = new Set(), sequenceQuiz = null;
let writtenAttempts={},writtenDrafts={};
let tutorSessions={},tutorDrafts={},tutorExtras={};
let account = null, pendingAnswer = false, answerError = "";
function setNavAvailable(value) {
  document.querySelectorAll("[data-view], [data-school-action]").forEach(b=>{b.disabled=!value;});
  // Tests and older direct shell: all navigation views are separately disabled.
  document.querySelectorAll("[data-view]").forEach(b=>{b.disabled=!value;});
}
function accountScreen(message, action) {
  layout("account");setNavAvailable(false);
  root.replaceChildren(panel(heading("حساب الطالب"),el("p",message),
    ...(action?[button(action.label,action.run,"primary")]:[])));
  root.focus();
}
// The host must explicitly supply the existing Firebase Auth instance and its auth-state
// listener. Static local preview never calls this function or opens a network connection.
export function connectStudentAccount({auth,subscribe,fetcher=fetch,tutorAIEnabled=false,knowledgeMemoryEnabled=false,openMathAIEnabled=false}) {
  if(account)throw new Error("Student account already connected");
  const client=createStudentAccountClient(auth,fetcher);
  account={client,auth,epoch:0,ready:false,user:null,tutorAIEnabled:tutorAIEnabled===true,knowledgeMemoryEnabled:knowledgeMemoryEnabled===true,openMathAIEnabled:openMathAIEnabled===true};
  const valid=(epoch,user)=>account.epoch===epoch && account.user===user && auth.currentUser===user;
  const sync=async(user)=>{
    const epoch=++account.epoch;
    account.user=user;account.ready=false;pendingAnswer=false;answerError="";attempts={};activeQuiz=null;sequenceAttempts={};sequenceHints=new Set();sequenceQuiz=null;writtenAttempts={};writtenDrafts={};tutorSessions={};tutorDrafts={};tutorExtras={};
    if(!user?.emailVerified){accountScreen("سجّل الدخول بحساب MedStep وأكّد بريدك الإلكتروني.");return;}
    accountScreen("جارٍ تحميل مساحتك الدراسية…");
    async function display(data) {
      if(!valid(epoch,user))return;
      if(!data.enrolled){
        accountScreen("فعّل المساحة المدرسية التجريبية لحسابك.",{label:"تهيئة مساحة الطالب",run:async()=>{
          if(!valid(epoch,user))return;
          accountScreen("جارٍ تهيئة مساحتك الدراسية…");
          try{await display(await client.enroll());}
          catch{if(valid(epoch,user))accountScreen("تعذّر تهيئة الحساب.",{label:"إعادة المحاولة",run:()=>sync(user)});}
        }});
        return;
      }
      attempts={...data.attempts};account.ready=true;setNavAvailable(true);navigate("home");
    }
    try{await display(await client.state());}
    catch{if(valid(epoch,user))accountScreen("تعذّر تحميل المساحة أو لم يُفعّل الحساب التجريبي بعد.",{label:"إعادة المحاولة",run:()=>sync(user)});}
  };
  return subscribe(auth,sync);
}
async function answerQuestion(q,choice) {
  if(pendingAnswer || Object.hasOwn(attempts,q.id))return;
  if(!account){attempts=recordChoice(attempts,q,choice);renderQuestion();return;}
  if(!account.ready || account.auth.currentUser!==account.user)return;
  const epoch=account.epoch, quiz=activeQuiz;
  pendingAnswer=true;answerError="";renderQuestion();
  try{
    const data=await account.client.answer(q.id,choice);
    if(account.epoch!==epoch||account.auth.currentUser!==account.user)return;
    attempts={...data.attempts};
  }catch{
    if(account.epoch!==epoch||account.auth.currentUser!==account.user)return;
    answerError="تعذّر تأكيد حفظ الإجابة. أعد المحاولة.";
  }finally{
    if(account.epoch===epoch){
      pendingAnswer=false;
      if(account.auth.currentUser!==account.user){attempts={};activeQuiz=null;sequenceAttempts={};sequenceHints=new Set();sequenceQuiz=null;writtenAttempts={};writtenDrafts={};tutorSessions={};tutorDrafts={};tutorExtras={};account.ready=false;accountScreen("انتهت جلسة الحساب.");return;}
      if(activeQuiz===quiz)renderQuestion();
      else if(currentView==="home")renderHome();
    }
  }
}
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const append = (parent,...nodes) => (parent.append(...nodes),parent);
const panel = (...nodes) => append(el("section",undefined,"card-panel panel"),...nodes);
const heading = (title, label, subtitle) => append(el("div",undefined,"section-head panel-head"),
  append(el("div"),el("h2",title),...(subtitle?[el("p",subtitle,"stats-subtitle")]:[])),
  ...(label?[el("span",label,"quiz-type-badge tag")]:[]));
const universityIcons={
  book:["M4 19.5A2.5 2.5 0 0 1 6.5 17H20","M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"],
  folder:["M3 7V5a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"],
  lesson:["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z","M14 2v6h6M8 13h8M8 17h6"],
  target:["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z","M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10ZM12 12h.01"],
  smart:["M12 3 13.8 9.2 20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8L12 3Z","m19 14 .8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8L19 14Z"],
  manual:["M4 4h16v16H4z","M8 8h8M8 12h8M8 16h4"],
  chat:["M4 5h16v11H9l-5 4z","M8 9h8M8 12h5"],
  home:["m3 10 9-7 9 7","M5 9v11h14V9","M9 20v-6h6v6"],
  palette:["M12 3a9 9 0 1 0 0 18h1.2a2 2 0 0 0 1.5-3.3 1.7 1.7 0 0 1 1.3-2.8H18a3 3 0 0 0 3-3c0-5-4-8.9-9-8.9Z","M7.5 10h.01M11 6.8h.01M16 7h.01"],
  clock:["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z","M12 7v5l3 2"],
  cards:["M3 4h14v16H3Z","M7 8h6M7 12h6M7 16h3M17 8h4v12h-4"],
  search:["M10.8 4a6.8 6.8 0 1 0 0 13.6 6.8 6.8 0 0 0 0-13.6ZM16 16l5 5"]
};
function svgIcon(name){
  const make=t=>document.createElementNS?.("http://www.w3.org/2000/svg",t)??el(t);
  const svg=make("svg");svg.setAttribute("class","lucide-icon");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");svg.setAttribute("fill","none");svg.setAttribute("stroke","currentColor");svg.setAttribute("stroke-width","1.7");svg.setAttribute("stroke-linecap","round");svg.setAttribute("stroke-linejoin","round");
  for(const d of universityIcons[name]??universityIcons.book){const path=make("path");path.setAttribute("d",d);svg.append(path);}
  return svg;
}
const iconBox=(name,cls)=>append(el("span",undefined,cls),svgIcon(name));
const namedPanel=(cls,...nodes)=>append(el("section",undefined,"card-panel panel "+cls),...nodes);
function sectionBack(label,run){
  const b=button("",run,"btn-small-ghost");b.append(svgIcon("home"),el("span",label));
  return append(el("div",undefined,"page-home-return"),b);
}
const viewLayout={home:["schoolPage",""],subjects:["lecturesView","lecture-library-view"],quizzes:["quizzesView",""],diagnostic:["quizzesView",""],stats:["statsView",""],plan:["plannerView","smart-planner-view"],settings:["settingsView","medstep-settings-view"],cards:["cardsView",""],focus:["schoolFocusView",""],tutor:["schoolTutorView",""],account:["schoolAccountView",""]};
function layout(view,mode=""){
  // Retain actual University view IDs so its ID-scoped styling also applies.
  const w=root.parentElement;
  if(w?.hasAttribute("data-school-page")){
    const [id,cls]=viewLayout[view]??viewLayout.subjects;w.id=id;w.className="app-view active "+cls;
  }
  root.dataset.screen=mode||view;
}
function libraryRow(title,meta,action,icon="folder"){
  return append(el("div",undefined,"lecture-folder-tile lecture-details-row school-library-row"),
    iconBox(icon,"lecture-file-thumbnail school-library-icon"),
    append(el("div",undefined,"school-library-copy"),el("h3",title,"lecture-folder-name"),el("p",meta,"lecture-folder-meta")),
    action);
}
function libraryGroup(title,meta,rows){
  return append(el("section",undefined,"lecture-subject-group"),
    append(el("div",undefined,"lecture-group-heading"),append(el("div",undefined,"lecture-group-title"),iconBox("book","lecture-subject-cover school-library-icon"),el("h4",title)),el("span",meta)),
    append(el("div",undefined,"lecture-group-items"),...rows));
}
function quizChoice(title,desc,run,icon,kind="smart"){
  const b=button("",run,"quiz-creation-choice quiz-choice-"+kind);
  b.append(iconBox(icon,"quiz-choice-icon"),append(el("span"),el("strong",title),el("small",desc)),el("span","←","quiz-choice-arrow"));
  return b;
}
function kpi(label,value,icon){
  return append(el("div",undefined,"analytics-kpi"),iconBox(icon,"analytics-kpi-icon"),el("span",label),el("strong",value));
}
function resultDetail(title,copy,value){
  return append(el("div",undefined,"lecture-details-row task"),append(el("div"),el("h3",title),el("p",copy)),el("span",value,"quiz-type-badge tag"));
}
function button(label, run, cls="secondary", disabled=false) {
  const node = el("button",label,(cls==="primary"?"btn btn-primary ":cls==="secondary"?"btn btn-ghost ":cls.startsWith("option")?"focus-answer-option ":"")+cls); node.type="button"; node.disabled=disabled;if(cls.startsWith("option")&&cls.includes("wrong"))node.className+=" incorrect"; node.addEventListener("click",run); return node;
}
function score(kind) {
  return all.reduce((acc,c)=>{
    const x=conceptEvidence(c,attempts,kind);
    return { answered:acc.answered+x.answered, total:acc.total+x.total, correct:acc.correct+x.correct };
  },{answered:0,total:0,correct:0});
}
function progressText(c) {
  const practice=conceptEvidence(c,attempts,"practice"), diag=conceptEvidence(c,attempts);
  if(practice.state==="passed") return "نجح في تدريب مستقل";
  if(practice.state==="needs-review") return "يحتاج إعادة مراجعة";
  if(practice.state==="partial") return "التدريب قيد الإنجاز";
  return ({unassessed:"لم يُقيّم بعد",partial:"التقييم قيد الإنجاز",passed:"نجح في التقييم الأولي","needs-review":"يحتاج مراجعة"})[diag.state];
}
function conceptRow(c){
  return libraryRow(c.title,progressText(c),button("افتح الدرس",()=>showLesson(c),"btn-small-ghost"),"lesson");
}
function progressBar(value,total){
  const bar=el("div",undefined,"progress focus-quiz-progress"), fill=el("span");
  bar.setAttribute("role","progressbar");bar.setAttribute("aria-label","إنجاز التقييم");bar.setAttribute("aria-valuemin","0");bar.setAttribute("aria-valuemax",String(total));bar.setAttribute("aria-valuenow",String(value));
  fill.style.width = (total ? 100*value/total : 0)+"%";bar.append(fill);return bar;
}
const viewFor=b=>b.dataset.schoolView??b.dataset.view;
function markView(view){
  currentView=view;layout(view);
  document.querySelectorAll("[data-view]").forEach(b=>{
    const active=viewFor(b)===(view==="diagnostic"?"quizzes":view);
    b.classList?.toggle("active",active);
    active?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current");
  });
}
function toggleSchoolNav(force){
  const body=document.body;if(!body?.classList)return;
  const mobile=globalThis.matchMedia?.("(max-width: 760px)").matches??false;
  const toggle=document.getElementById?.("mainNavigationToggle"),more=document.getElementById?.("mainNavigationMore");
  if(mobile){
    const open=typeof force==="boolean"?force:!body.classList.contains("main-nav-open");
    body.classList.toggle("main-nav-open",open);
    toggle?.setAttribute("aria-expanded",String(open));more?.setAttribute("aria-expanded",String(open));
    if(open)document.querySelector("#mainNavigation .main-navigation-close")?.focus();
  }else if(force!==false){
    const collapsed=body.classList.toggle("main-nav-collapsed");
    toggle?.setAttribute("aria-expanded",String(collapsed));
  }
}
function navigate(view,focus=true) {
  if(account&&(!account.ready||pendingAnswer))return;
  markView(view);sequenceQuiz=null;toggleSchoolNav(false);
  root.replaceChildren();
  if(view==="home") renderHome();
  else if(view==="subjects") renderSubjects();
  else if(view==="diagnostic") startQuiz(diagnostic,"diagnostic");
  else if(view==="plan") renderPlan();
  else if(view==="quizzes")renderSchoolQuizzes();
  else if(view==="stats")renderSchoolStats();
  else if(view==="tutor")showTutorList();
  else if(view==="settings")renderSchoolSettings();
  else if(view==="cards")renderSchoolCards();
  else if(view==="focus")renderSchoolFocus();
  else if(view==="account")renderPendingTool("المعلومات الشخصية","هذه معاينة محلية دون حساب حقيقي.");
  if(focus)root.focus();
}
// Same university home sections, icon geometry, and CSS classes; school content only.
const homeIcons={
  subjects:['M4 19.5A2.5 2.5 0 0 1 6.5 17H20','M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z'],
  cards:['M4 4h13v16H4z','M7 8h6M7 12h6M7 16h3M17 8h4v12h-4'],
  quizzes:['M9 5H5v16h14V5h-4','M9 3h6v4H9z','m9 14 2 2 4-4'],
  plan:['M3 5h18v16H3z','M16 3v4M8 3v4M3 10h18']
};
function homeLink(label,view){
  const node=button("",()=>navigate(view),"home-link"),svg=document.createElementNS?.("http://www.w3.org/2000/svg","svg")??el("svg");
  svg.setAttribute("class","lucide-icon");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
  for(const d of homeIcons[view]){const path=document.createElementNS?.("http://www.w3.org/2000/svg","path")??el("path");path.setAttribute("d",d);svg.append(path);}
  node.append(svg,el("span",label));return node;
}
function renderHome(){
  const d=score("diagnostic"),t=tutorProgress(tutorSessions);
  const evidence=sequenceConcepts.map(c=>sequenceEvidence(c,sequenceAttempts));
  const total=evidence.reduce((n,c)=>n+c.total,0),answered=evidence.reduce((n,c)=>n+c.answered,0);
  const home=el("div",undefined,"app-view active home-minimal");home.setAttribute("id","homeView");
  const welcome=append(el("section",undefined,"home-minimal-welcome"),
    el("h2","أهلاً بك في MedStep"),el("p","ماذا تريد أن تدرس اليوم؟ · الثالث الثانوي العلمي"),
    button("ابدأ الدراسة ←",()=>showCatalogUnit(sequenceUnit.id),"home-primary-action"));
  const tools=append(el("section",undefined,"home-minimal-tools"),el("h3","أدوات الدراسة"),
    append(el("div",undefined,"home-minimal-links"),homeLink("المقررات","subjects"),homeLink("البطاقات","cards"),homeLink("الاختبارات","quizzes"),homeLink("خطة الدراسة","plan")));
  const resume=append(el("section",undefined,"home-minimal-resume"),el("h3","تابع دراستك"),
    append(el("div",undefined,"home-recent-lecture"),
      append(el("div",undefined,"home-recent-file"),
        iconBox("book","home-file-icon"),append(el("div"),el("strong","المتتاليات والإثبات بالتدريج"),el("span","الرياضيات · الجزء الأول · مسودة تعليمية"))),
      append(el("div",undefined,"toolbar"),button("افتح الوحدة الأولى",()=>showCatalogUnit(sequenceUnit.id),"home-resume-button"),button("تدرّب مع نُوى",()=>showTutorList(),"home-text-link"),button("تدريب المسائل الكتابية",()=>showWrittenList(),"home-text-link"))));
  const stat=(label,v)=>append(el("article"),el("span",label),el("strong",v));
  const stats=append(el("section",undefined,"home-minimal-stats"),el("h3","ملخص الدراسة"),
    append(el("div",undefined,"home-minimal-stats-row"),
      stat("التدريب المنجز:",answered+" / "+total),stat("المسائل الكتابية:",Object.keys(writtenAttempts).length+" / "+writtenProblems.length),stat("جلسات نُوى:",t.completed+" / "+t.total),stat("التقييم الأولي:",d.answered+" / "+d.total)),
    button(d.answered<d.total?"ابدأ تحديد المستوى":"عرض نتيجة التقييم",()=>navigate("diagnostic"),"btn-small-ghost"));
  home.append(welcome,tools,resume,stats);root.append(home);
}
function renderPendingTool(title,copy){
  root.append(namedPanel("cards-library-panel",heading(title),append(el("div",undefined,"school-empty-state"),iconBox("book","settings-section-icon"),el("p",copy),button("عودة للرئيسية",()=>navigate("home"),"primary"))));
}
function renderSchoolCards(){
  root.append(sectionBack("الرئيسية",()=>navigate("home")),namedPanel("cards-library-panel",
    append(el("div",undefined,"section-head cards-head"),append(el("div",undefined,"cards-library-title"),el("h2","مكتبة البطاقات"),el("span","0 بطاقة","cards-count-pill"))),
    append(el("div",undefined,"school-empty-state"),iconBox("cards","settings-section-icon"),el("h3","لا توجد بطاقات مدرسية بعد"),el("p","بطاقات المراجعة المدرسية لم تُربط بعد."),button("استعراض المقررات",()=>navigate("subjects"),"primary"))));
}
function renderSchoolFocus(){
  root.append(namedPanel("school-focus-placeholder",heading("مساحة التركيز"),append(el("div",undefined,"school-empty-state"),iconBox("clock","settings-section-icon"),el("h3","مساحة التركيز المدرسية"),el("p","ربط المؤقت بالمساحة المدرسية قيد التجهيز."),button("عودة للدراسة",()=>navigate("home"),"primary"))));
}
function renderSchoolQuizzes(){
  root.append(sectionBack("الرئيسية",()=>navigate("home")),
    namedPanel("quiz-landing",append(el("header",undefined,"quiz-landing-heading"),el("h2","الاختبارات"),el("p","اختر طريقة التدريب التي تناسبك.")),
      append(el("div",undefined,"quiz-creation-choices"),
        quizChoice("تحديد المستوى","تقييم تأسيسي قصير",()=>navigate("diagnostic"),"target"),
        quizChoice("التدريب المستقل","أسئلة الوحدة الأولى",()=>showCatalogUnit(sequenceUnit.id),"smart","manual"),
        quizChoice("المسائل الكتابية","حل خطوات المسألة وتصحيحها",()=>showWrittenList(),"manual","manual")),
      append(el("div",undefined,"quiz-landing-library"),append(el("div",undefined,"quiz-landing-library-head"),el("h3","نتائج الاختبارات"),el("span","الجلسة الحالية")),
        el("p",score("diagnostic").answered===diagnostic.length?"أكملت التقييم الأولي.":"لم يكتمل التقييم الأولي بعد.","quiz-library-empty"),
        button("عرض الأداء الدراسي",()=>navigate("stats"),"quiz-library-manage"))));
}
function renderSchoolStats(){
  const d=score("diagnostic"),t=tutorProgress(tutorSessions),checked=sequenceConcepts.map(c=>sequenceEvidence(c,sequenceAttempts));
  const done=checked.reduce((n,e)=>n+e.answered,0),total=checked.reduce((n,e)=>n+e.total,0);
  const hero=append(el("div",undefined,"analytics-hero"),
    append(el("div",undefined,"analytics-hero-heading"),append(el("div"),el("h2","لوحة الأداء الدراسي"),el("p","تابع تقدمك في الدراسة والتدريب."))),
    append(el("div",undefined,"analytics-kpis"),kpi("التقييم الأولي",d.answered+" / "+d.total,"target"),kpi("التدريب المستقل",done+" / "+total,"book"),kpi("جلسات نُوى",t.completed+" / "+t.total,"chat")));
  const progress=append(el("section",undefined,"stats-simple-section stats-progress-section"),
    append(el("div",undefined,"stats-simple-heading"),el("h3","تقدمك الدراسي")),
    ...checked.map((e,i)=>append(el("div",undefined,"lecture-details-row school-stat-row"),
      append(el("div"),el("strong",sequenceConcepts[i].title),progressBar(e.answered,e.total)),el("span",e.answered+" / "+e.total,"tag"))));
  const scores=append(el("section",undefined,"analytics-quiz-section"),
    append(el("div",undefined,"analytics-quiz-heading"),append(el("div"),el("h3","تحليل نتائج الاختبارات"),el("p","نتائج الجلسة الحالية؛ ليست علامات وزارية."))),
    append(el("div",undefined,"analytics-quiz-kpis"),
      append(el("article"),el("span","إجابات صحيحة في التقييم"),el("strong",d.answered===d.total?d.correct+" / "+d.total:"—")),
      append(el("article"),el("span","مسائل كتابية مسلّمة"),el("strong",String(Object.keys(writtenAttempts).length))),
      append(el("article"),el("span","تحقق مستقل مع نُوى"),el("strong",String(t.independent)))));
  root.append(namedPanel("stats-section",hero,progress,scores));
}
function renderSchoolSettings(){
  const chooser=el("select"),choices=[["violet","فحمي وزهري"],["vibrant","عاجي وبرتقالي"],["bold","الكحلي النيون"]];
  for(const [value,label] of choices){const opt=el("option",label);opt.value=value;chooser.append(opt);}
  chooser.value=document.body?.dataset.palette??"vibrant";
  chooser.setAttribute("aria-label","اختيار الهوية اللونية");
  chooser.addEventListener("change",()=>{if(document.body&&choices.some(([v])=>v===chooser.value))document.body.dataset.palette=chooser.value;});
  const theme=button("",()=>{const light=document.body?.classList.toggle("light-mode");if(document.documentElement?.style)document.documentElement.style.colorScheme=light?"light":"dark";},"settings-theme-button");
  theme.append(el("span","◐","settings-theme-icon"),el("span","تبديل المظهر","settings-theme-label"));
  const card=append(el("section",undefined,"settings-section-card"),
    append(el("div",undefined,"settings-section-heading"),iconBox("palette","settings-section-icon"),append(el("div"),el("h3","المظهر والألوان"),el("p","اختر الهوية اللونية التي تفضّلها."))),
    append(el("div",undefined,"settings-control-row"),append(el("div"),el("strong","هوية MedStep"),el("small","ثلاث هويات مستقلة بألوان متناسقة.")),append(el("label",undefined,"settings-select-wrap"),chooser)),
    append(el("div",undefined,"settings-control-row"),append(el("div"),el("strong","الوضع الفاتح والداكن"),el("small","بدّل بين الوضعين حسب راحتك.")),theme));
  const prefs=document.documentElement?.style;
  const readSelector=(label,desc,values,variable,initial,convert)=>{
    const select=el("select");select.setAttribute("aria-label",label);
    for(const [value,name] of values){const opt=el("option",name);opt.value=value;select.append(opt);}
    select.value=initial;
    select.addEventListener("change",()=>{if(values.some(([v])=>v===select.value))prefs?.setProperty(variable,convert(select.value));});
    return append(el("div",undefined,"settings-control-row"),append(el("div"),el("strong",label),el("small",desc)),append(el("label",undefined,"settings-select-wrap"),select));
  };
  const fonts=[["cairo","Cairo"],["system","خط الجهاز"],["arial","Arial"]],sizes=[["14","صغير"],["15","متوسط"],["16","مريح"],["18","كبير"],["20","كبير جداً"]],lines=[["1.5","متقارب"],["1.7","متوسط"],["1.9","واسع"],["2.1","واسع جداً"]];
  const fontCSS={cairo:"'Cairo', sans-serif",system:"system-ui, sans-serif",arial:"Arial, sans-serif"};
  const selectedFont=Object.keys(fontCSS).find(k=>fontCSS[k]===prefs?.getPropertyValue("--medstep-font-family"))??"cairo";
  const size=prefs?.getPropertyValue("--medstep-reading-size")?.replace("px","")||"16",line=prefs?.getPropertyValue("--medstep-line-height")||"1.7";
  const reading=append(el("section",undefined,"settings-section-card"),
    append(el("div",undefined,"settings-section-heading"),iconBox("book","settings-section-icon"),append(el("div"),el("h3","الخطوط والقراءة"),el("p","اضبط النص وتباعده للقراءة."))),
    readSelector("نوع الخط","اختر الخط الأنسب للقراءة.",fonts,"--medstep-font-family",selectedFont,v=>fontCSS[v]),
    readSelector("حجم النص","كبّر النص أو صغّره.",sizes,"--medstep-reading-size",size,v=>v+"px"),
    readSelector("تباعد الأسطر","زيادة التباعد تساعد على القراءة.",lines,"--medstep-line-height",line,v=>v),
    el("p","هذا مثال لمعاينة شكل النص بعد تطبيق إعدادات القراءة.","settings-preview"));
  const group=append(el("details",undefined,"settings-group"),
    append(el("summary",undefined,"settings-group-summary"),append(el("span"),el("strong","المظهر والقراءة"),el("small","الثيم والوضع الفاتح والداكن")),el("span",undefined,"settings-group-chevron medstep-chevron")),
    append(el("div",undefined,"settings-group-body"),card,reading));group.open=true;
  root.append(append(el("header",undefined,"settings-page-heading"),append(el("div",undefined,"settings-page-title-copy"),el("h2","الإعدادات"),el("p","تخصيص مساحة الطالب.")),button("الرئيسية",()=>navigate("home"),"settings-home-return")),
    append(el("div",undefined,"settings-content-stack"),group));
}
function renderSubjects(){
  layout("subjects","subjects");
  const books=mathCatalog.books.map(book=>libraryGroup(book.title,book.units.length+" وحدات",book.units.map(unit=>
    libraryRow(unit.title,"ص "+unit.start+" · "+unit.lessons.length+" دروس"+(unit.id===sequenceUnit.id?" · مسودة متاحة":""),button("عرض الدروس",()=>showCatalogUnit(unit.id),"btn-small-ghost")))));
  const search=el("input");search.setAttribute("type","search");search.setAttribute("placeholder","ابحث عن وحدة أو جزء...");search.setAttribute("aria-label","البحث في المقررات");
  search.addEventListener("input",()=>{const query=search.value.trim();books.forEach(group=>{
    const entries=group.querySelectorAll?.(".school-library-row")??[];let visible=0;entries.forEach(row=>{row.hidden=query!==""&&!row.textContent.includes(query)&&!group.querySelector("h4").textContent.includes(query);if(!row.hidden)visible++;});group.hidden=visible===0;
  });});
  root.append(sectionBack("الرئيسية",()=>navigate("home")),namedPanel("school-curriculum-library",
    heading("المقررات","منهاج "+mathCatalog.year,"الرياضيات · الثالث الثانوي العلمي"),
    append(el("div",undefined,"cards-library-search"),svgIcon("search"),search),
    append(el("div",undefined,"lectures-list"),...books),
    ),namedPanel("school-foundations",heading("مراجعة الأساسيات","عينة تجريبية مستقلة"),el("p","اختبر هذه العينة قبل اكتمال المحتوى المدرسي.","stats-subtitle"),...all.map(conceptRow)));
}
function showCatalogUnit(id){
  sequenceQuiz=null;markView("subjects");layout("subjects","unit");toggleSchoolNav(false);
  const reference=getUnitReference(id);if(!reference)return;
  const {book,unit,end}=reference;
  const rows=unit.lessons.map(lesson=>libraryRow(lesson.title,"ص "+lesson.start,
    unit.id===sequenceUnit.id&&getSequenceLesson(lesson.id)?button("ابدأ الدرس",()=>showSequenceLesson(lesson.id),"primary"):el("span","قيد التجهيز","tag"),"lesson"));
  root.replaceChildren(namedPanel("lecture-details-panel",
    append(el("div",undefined,"lecture-details-top"),button("عودة للمقررات",()=>navigate("subjects"),"quiz-back-button"),el("span",book.title,"lecture-details-subject")),
    append(el("div",undefined,"lecture-details-hero"),iconBox("book","lecture-details-file-icon"),append(el("div",undefined,"lecture-details-title"),el("h2",unit.title),el("p","الصفحات "+unit.start+"–"+end+" · "+mathCatalog.year))),
    ...(unit.id===sequenceUnit.id?[el("p","مسودة تعليمية للمراجعة؛ التدريب محفوظ ضمن الجلسة الحالية فقط.","lecture-details-placeholder warning")]:[]),
    append(el("section",undefined,"lecture-details-section"),el("h4","دروس الوحدة"),...rows),
    ...(unit.activities?[el("p","الأنشطة: ص "+unit.activities,"lecture-details-muted")]:[]),el("p","تمرينات ومسائل: ص "+unit.exercises,"lecture-details-muted"),
    ...(unit.id===sequenceUnit.id?[append(el("div",undefined,"toolbar"),button("تدرّب مع نُوى",()=>showTutorList(),"primary"),button("تدريب المسائل الكتابية",()=>showWrittenList()))]:[])));
  root.focus();
}
function sequenceUnitCard(){
  const tutor=tutorProgress(tutorSessions);
  const checks=sequenceConcepts.map(c=>sequenceEvidence(c,sequenceAttempts));
  const answered=checks.reduce((sum,c)=>sum+c.answered,0),total=checks.reduce((sum,c)=>sum+c.total,0);
  return namedPanel("smart-plan-card",heading("المتتاليات والإثبات بالتدريج","مسودة تعليمية"),
    el("p","درسـان · "+sequenceConcepts.length+" مفاهيم · "+total+" سؤال تدريب"),
    el("p","التدريب المنجز: "+answered+" / "+total+" (الجلسة الحالية)","small"),progressBar(answered,total),
    el("p","المسائل الكتابية: "+Object.keys(writtenAttempts).length+" / "+writtenProblems.length+" مسلّمة","small"),
    el("p","جلسات نُوى: "+tutor.completed+" / "+tutor.total+" مكتملة","small"),
    append(el("div",undefined,"toolbar"),button("افتح الوحدة الأولى",()=>showCatalogUnit(sequenceUnit.id),"primary"),button("تدرّب مع نُوى",()=>showTutorList()),button("تدريب المسائل الكتابية",()=>showWrittenList())));
}
function sequenceStatus(c){
  const e=sequenceEvidence(c,sequenceAttempts);
  return e.state==="unassessed"?"لم يبدأ التدريب":e.answered+" / "+e.total+" مجاب · "+e.independent+" صحيحة دون تلميح";
}
function showSequenceLesson(id){
  const lesson=getSequenceLesson(id),ref=getUnitReference(sequenceUnit.id)?.unit.lessons.find(l=>l.id===id);
  if(!lesson||!ref)return;
  sequenceQuiz=null;layout("subjects","lesson");
  root.replaceChildren(namedPanel("lecture-details-panel",heading(ref.title,"ص "+ref.start),
    el("p","شرح وأمثلة أصلية للتجربة · النتائج مؤقتة ولا تمثل العلامة الوزارية.","small"),
    ...lesson.concepts.map(c=>libraryRow(c.title,sequenceStatus(c),button("افتح المفهوم",()=>showSequenceConcept(id,c.id),"btn-small-ghost"),"lesson")),
    append(el("div",undefined,"toolbar"),button("تدرّب مع نُوى",()=>showTutorList(id),"primary"),button("تدريب المسائل الكتابية",()=>showWrittenList(id))),button("عودة للوحدة",()=>showCatalogUnit(sequenceUnit.id))));
  root.focus();
}
function showSequenceConcept(lessonId,id){
  const lesson=getSequenceLesson(lessonId),c=getSequenceConcept(id);
  if(!lesson?.concepts.includes(c))return;
  sequenceQuiz=null;layout("subjects","concept");
  const lessonBody=el("div",undefined,"study-body lecture-details-section");
  for(const block of c.blocks){
    if(block.type==="formula"){
      const f=el("div",block.text,"study-formula");f.setAttribute("dir","ltr");lessonBody.append(f);
    }else if(block.type==="example"){
      const list=el("ol",undefined,"worked-steps");for(const step of block.steps)list.append(el("li",step));
      lessonBody.append(append(el("section",undefined,"worked-example"),el("h3",block.title),list));
    }else lessonBody.append(el("p",block.text,"study-text"));
  }
  root.replaceChildren(namedPanel("lecture-details-panel school-reading-panel",heading(c.title,"",lesson.title??""),el("p",c.goal,"study-goal lecture-details-placeholder"),lessonBody,
    append(el("div",undefined,"toolbar"),button("ابدأ تدريب المفهوم",()=>startSequenceQuiz(lessonId,c),"primary"),button("جلسة نُوى",()=>openTutor(id)),...writtenProblems.filter(p=>p.conceptId===id).map(p=>button("حل مسألة كتابية",()=>showWrittenProblem(p.id))),button("عودة للدرس",()=>showSequenceLesson(lessonId)))));
  root.focus();
}
function startSequenceQuiz(lessonId,c){
  const index=c.questions.findIndex(q=>!Object.hasOwn(sequenceAttempts,q.id));
  sequenceQuiz={lessonId,c,index};
  index===-1?showSequenceSummary():renderSequenceQuestion();
}
function renderSequenceQuestion(){
  if(!sequenceQuiz)return;
  const {lessonId,c,index}=sequenceQuiz,q=c.questions[index],record=sequenceAttempts[q.id],hint=sequenceHints.has(q.id);
  layout("quizzes","quiz");
  const section=namedPanel("focus-quiz-shell",heading(c.title,"السؤال "+(index+1)+" من "+c.questions.length),
    progressBar(index+(record?1:0),c.questions.length),el("div",q.prompt,"question"));
  const choices=el("div",undefined,"options focus-quiz-options");
  q.options.forEach((opt,i)=>{
    const cls=record?(i===q.correct?"option correct":record.choice===i?"option wrong":"option"):"option";
    const b=button(opt,()=>{
      if(!sequenceQuiz||sequenceQuiz.c!==c||sequenceQuiz.index!==index)return;
      sequenceAttempts=recordSequenceAnswer(sequenceAttempts,q,i,sequenceHints.has(q.id));renderSequenceQuestion();
    },cls,!!record);
    b.setAttribute("aria-pressed",String(record?.choice===i));choices.append(b);
  });
  section.append(choices);
  if(!record){
    if(hint)section.append(el("p",q.hint,"feedback focus-feedback"));
    else section.append(button("أحتاج تلميحاً",()=>{sequenceHints.add(q.id);renderSequenceQuestion();}));
  }else{
    const feedback=el("p",(record.choice===q.correct?"إجابة صحيحة. ":"تحتاج مراجعة. ")+q.feedback,"feedback focus-feedback");
    feedback.setAttribute("role","status");section.append(feedback);
    if(record.hinted)section.append(el("p","استُخدم تلميح؛ لا تُحتسب إجابة مستقلة.","small"));
    section.append(button(index===c.questions.length-1?"نتيجة المفهوم":"السؤال التالي",()=>{
      const next=c.questions.findIndex((item,i)=>i>index&&!Object.hasOwn(sequenceAttempts,item.id));
      sequenceQuiz.index=next;
      next===-1?showSequenceSummary():renderSequenceQuestion();
    },"primary"));
  }
  root.replaceChildren(section,button("مراجعة الشرح",()=>showSequenceConcept(lessonId,c.id),"quiz-back-button"));root.focus();
}
function showSequenceSummary(){
  const {lessonId,c}=sequenceQuiz,e=sequenceEvidence(c,sequenceAttempts);
  const lesson=getSequenceLesson(lessonId),next=lesson?.concepts[lesson.concepts.indexOf(c)+1],nextLesson=sequenceUnit.lessons[sequenceUnit.lessons.indexOf(lesson)+1];
  layout("quizzes","result");
  root.replaceChildren(namedPanel("focus-quiz-shell focus-result-shell",heading("نتيجة تدريب المفهوم"),
    el("strong",e.correct+" من "+e.total,"stat"),el("p","إجابات صحيحة دون تلميح: "+e.independent+" من "+e.total),
    el("p",e.state==="passed"?"أتممت هذه العينة دون تلميحات. انتقل للمفهوم التالي.":"راجع الشرح والنقاط التي أخطأت فيها. النتيجة دليل أولي فقط."),
    ...c.questions.map(q=>resultDetail(q.prompt,q.feedback,sequenceAttempts[q.id]?.choice===q.correct?"صحيح":"راجع")),
    append(el("div",undefined,"toolbar"),...(next?[button("المفهوم التالي",()=>showSequenceConcept(lessonId,next.id),"primary")]:nextLesson?[button("الدرس التالي",()=>showSequenceLesson(nextLesson.id),"primary")]:[button("عودة للوحدة",()=>showCatalogUnit(sequenceUnit.id),"primary")]),button("مراجعة الشرح",()=>showSequenceConcept(lessonId,c.id)),button("عودة للدرس",()=>showSequenceLesson(lessonId)))));
  root.focus();
}



function tutorReviewIds(){
  const ids=sequenceConcepts.filter(c=>{
    const e=sequenceEvidence(c,sequenceAttempts);return e.answered>e.correct;
  }).map(c=>c.id);
  for(const p of writtenProblems){
    if(writtenAttempts[p.id]?.result.items.some(i=>i.status==="incorrect"))ids.push(p.conceptId);
  }
  return ids;
}
function showTutorList(lessonId=null){
  if(account&&(!account.ready||pendingAnswer))return;
  sequenceQuiz=null;markView(currentView==="tutor"?"tutor":"subjects");toggleSchoolNav(false);
  const selected=tutorPaths.filter(p=>!lessonId||tutorLessonId(p.conceptId)===lessonId);
  const recommendation=recommendTutor(tutorSessions,tutorReviewIds());
  const suggested=recommendation&&selected.some(p=>p.conceptId===recommendation.id)?recommendation:null;
  layout("tutor","tutor-list");
  const section=namedPanel("quiz-landing school-tutor-list",heading("تدرّب مع نُوى","جلسات موجّهة"),
    el("p","حوار تدريبي محدد مسبقاً يتكيف مع إجاباتك. "+(account?.tutorAIEnabled?"يمكن طلب بطاقة تعليمية يختارها نموذج نُوى من شرح محدد مسبقاً. ":"بطاقات الشرح تعمل محلياً. ")+"لا توجد محادثة مفتوحة، ولا تُحفظ النتائج بعد انتهاء الجلسة.","small"));
  if(account?.knowledgeMemoryEnabled||account?.openMathAIEnabled) section.append(button(account.knowledgeMemoryEnabled?"اسأل نُوى — تجربة الذاكرة المركزية":"اسأل نُوى — تجربة الحل الذكي",showMemoryTrial));
  if(suggested){
    const c=getSequenceConcept(suggested.id),why={resume:"تابع من حيث وصلت.",review:"ظهرت أخطاء في تدريب هذا المفهوم.",next:"ابدأ بمفهوم لم تختبره هنا بعد."}[suggested.reason];
    section.append(append(el("div",undefined,"tutor-suggestion"),el("h3","خطوتك المقترحة: "+c.title),el("p",why),button("ابدأ الجلسة المقترحة",()=>openTutor(c.id),"primary")));
  }
  const progress=tutorProgress(tutorSessions);
  section.append(el("p","أكملت "+progress.completed+" من "+progress.total+" جلسات في هذه المعاينة؛ "+progress.independent+" إجابات تحقق مستقلة صحيحة.","small"));
  for(const p of selected){
    const c=getSequenceConcept(p.conceptId),state=tutorSessions[c.id];
    const status=!state?"لم تبدأ":state.stage!=="done"?"قيد التدريب":({ "independent-correct":"تحقق صحيح","needs-review":"يحتاج مراجعة",unresolved:"لم يتحقق بعد"})[state.checkOutcome];
    section.append(libraryRow(c.title,status,button(state?.stage==="done"?"عرض الجلسة":state?"متابعة الجلسة":"ابدأ جلسة",()=>openTutor(c.id),"btn-small-ghost"),"chat"));
  }
  section.append(button("عودة للوحدة",()=>showCatalogUnit(sequenceUnit.id)));root.replaceChildren(section);root.focus();
}
function openTutor(id){
  if(account&&(!account.ready||pendingAnswer))return;
  if(!getTutorPath(id))return;
  tutorSessions[id]??=startTutor(id);renderTutor(id);
}
function tutorAction(id,old,event){
  if(tutorSessions[id]!==old||account&&(!account.ready||account.auth.currentUser!==account.user))return;
  const next=tutorTransition(old,event);
  if(next.stage!==old.stage)delete tutorDrafts[id];
  tutorSessions[id]=next;renderTutor(id);
}
function tutorMessage(message){
  const avatar=el("img");avatar.setAttribute("src","../assets/nuwa-home-512.webp");avatar.setAttribute("alt","");
  const content=append(el("div",undefined,"tutor-message medstep-ai-chat-row is-assistant"),
    append(el("span",undefined,"medstep-ai-chat-avatar school-tutor-avatar"),avatar),
    append(el("div",undefined,"medstep-ai-chat-content"),append(el("div",undefined,"medstep-ai-chat-bubble"),el("strong","نُوى"),el("p",message))));
  content.setAttribute("role","status");return content;
}
// Only in the opt-in authenticated school pilot, never in the university
// workspace or the offline design preview. No grades or learning records.
function showMemoryTrial(){
  if(!(account?.knowledgeMemoryEnabled||account?.openMathAIEnabled)||!account.ready||account.auth.currentUser!==account.user)return;
  const epoch=account.epoch,user=account.user;
  const knowledge=createSchoolKnowledge(knowledgeSnapshot());
  layout("tutor","memory-trial");
  const section=namedPanel("school-tutor-session",heading("اسأل نُوى",account.knowledgeMemoryEnabled?"تجربة الذاكرة المركزية":"تجربة الحل الذكي"),
    el("p","جرّب سؤالاً مثل: احسب نهاية (x^2-4)/(x-2) عند x=2، أو اسأل عن متتالية. بعد الحل اكتب صحح حلي لمراجعة الخطوات المحددة. لا تُحفظ محادثتك أو خطواتك في الذاكرة المركزية.","small"));
  const field=el("input",undefined,"written-input tutor-input");
  field.setAttribute("id","school-memory-question");field.setAttribute("autocomplete","off");field.setAttribute("maxlength","1000");
  field.setAttribute("placeholder","اسأل نُوى...");
  const label=el("label","سؤالك");label.setAttribute("for","school-memory-question");
  const output=el("div",undefined,"school-memory-output");
  const valid=()=>account.epoch===epoch&&account.ready&&account.user===user&&account.auth.currentUser===user&&root.children[0]===section;
  let busy=false;
  const send=button("إرسال",async()=>{
    if(!valid()||busy||!field.value?.trim())return;
    const q=field.value.trim();field.value="";
    busy=true;send.disabled=true;
    output.replaceChildren(el("p","جارٍ التحقق…","small"));
    const result=account.knowledgeMemoryEnabled?await knowledge.askWithCentralMemory(q,problem=>account.client.knowledgeMemory(problem)):knowledge.ask(q);
    if(!valid())return;
    output.replaceChildren(tutorMessage(result.text));
    busy=false;send.disabled=false;
    // Only explicit operator consent on an unsolved math question starts a
    // provider request; local answers, step reviews and known topics never do.
    if(!account.openMathAIEnabled||!["unavailable","reference-only"].includes(result.kind)||!validOpenMathRequest({question:q,consent:true}))return;
    const notice=el("p","ما قدر المحرك المحلي يحل هالسؤال. إذا طلبت مسودة ذكية، رح يُرسل نص هالسؤال فقط إلى محرك Cloudflare الموجود. لا تكتب معلومات شخصية؛ الإجابة تجريبية غير محققة، وما رح تنحفظ في الذاكرة المشتركة.","small");
    const smart=button("إرسال السؤال للمحرك الذكي",async()=>{
      if(!valid()||busy||smart.disabled)return;
      busy=true;smart.disabled=true;send.disabled=true;
      output.replaceChildren(el("p","نُوى عم تجهّز مسودة للحل…","small"));
      try{
        const data=await account.client.openMath(q,true);
        if(!valid())return;
        const titles=draftContextLabels(data.contextIds);
        const message=(data.kind==="draft"?"مسودة من الذكاء الاصطناعي — لم تُتحقق صحتها آلياً أو من مدرس":data.kind==="clarify"?"نُوى بحاجة لتوضيح":"السؤال خارج نطاق التجربة")+"\n\n"+data.text+
          (titles.length?"\n\nمسودات الدروس المستخدمة كسياق: "+titles.join("، "):"\n\nلم يكن هناك شرح مجهز مطابق في قاعدة المحتوى.")+"\n\nلم تُحفظ هذه الإجابة في الذاكرة المركزية.";
        output.replaceChildren(tutorMessage(message));
        if(data.candidate){
          output.append(el("p","صياغة مقترحة للتحقق الحسابي: "+data.candidate+"\nقارن الأعداد والمطلوب بسؤالك الأصلي؛ الاقتراح ليس مضمون المطابقة.","small"),
            button("راجع الصياغة في حقل السؤال",()=>{if(valid()&&!busy){field.value=data.candidate;field.focus();}}));
        }
      }catch(e){
        if(!valid())return;
        output.replaceChildren(tutorMessage(({open_ai_daily_limit:"وصلت للحد اليومي للتجربة، الدروس المحلية ما زالت تعمل.",open_ai_cooldown:"انتظر ثانيتين أو ثلاثاً ثم أعد المحاولة.",open_ai_provider_quota:"محركات الذكاء المتاحة وصلت لحد الاستخدام مؤقتاً.",open_ai_limited:"حصة الذكاء محدودة مؤقتاً."})[e?.code]||"تعذّر الحصول على مسودة صالحة حالياً. ما انحفظت أي إجابة."));
      }finally{if(valid()){busy=false;send.disabled=false;}}
    },"primary");
    output.append(notice,smart);
  },"primary");
  field.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();send.click();}});
  section.append(label,field,send,output,button("عودة لجلسات نُوى",()=>showTutorList()));
  root.replaceChildren(section);field.focus();
}
function renderTutor(id){
  const state=tutorSessions[id],p=getTutorPath(id),concept=getSequenceConcept(id);
  if(!state||!p||!concept)return;
  const step={guided:"تدريب موجّه",bridge:"فهم الطريقة",check:"تحقق مستقل",done:"نتيجة الجلسة"}[state.stage];
  layout("tutor","tutor-session");
  const section=namedPanel("school-tutor-session",heading(concept.title,step),
    el("p","جلسة نُوى الموجّهة · شرح مرحلي دون محادثة مفتوحة","small"),
    progressBar({guided:1,bridge:2,check:3,done:4}[state.stage],4));
  const go=event=>tutorAction(id,state,event);
  if(state.stage==="guided"||state.stage==="check"){
    const guided=state.stage==="guided",problem=guided?p.coach:p.check;
    section.append(tutorMessage(guided?"جرّب هذه المسألة أولاً. إذا تعثرت، أستطيع إعطاءك تلميحات متدرجة.":"جرّب الآن سؤالاً مختلفاً بنفسك، بدون تلميح. هذه نتيجة عينة واحدة وليست تقديراً نهائياً لإتقان الدرس."),
      el("div",problem.prompt,"question"));
    if(state.notice==="incorrect")section.append(tutorMessage("الناتج غير مطابق. خلينا نرجع إلى خطوة أساسية ونحاول مرة ثانية."));
    if(state.notice==="review")section.append(tutorMessage("لم أستطع قراءة العبارة الرياضية. جرّب كتابة الأرقام أو تعبير واضح مثل 1/2 أو 2*(3+1). لا أعدها إجابة خاطئة."));
    if(state.notice==="blank")section.append(tutorMessage("اكتب إجابتك أولاً."));
    if(guided)for(let i=0;i<state.hints;i++)section.append(append(el("div",undefined,"feedback focus-feedback"),el("strong","تلميح "+(i+1)),el("p",p.hints[i])));
    const field=el("input",undefined,"written-input tutor-input");
    field.setAttribute("id","tutor-answer");field.setAttribute("type","text");field.setAttribute("dir","ltr");
    field.setAttribute("maxlength",String(tutorInputLimit));field.setAttribute("autocomplete","off");
    field.setAttribute("placeholder",problem.variable?"تعبير بدلالة "+problem.variable:"قيمة أو تعبير");
    field.value=tutorDrafts[id]??"";
    field.addEventListener("input",()=>{if(tutorSessions[id]===state)tutorDrafts[id]=field.value.slice(0,tutorInputLimit);});
    const label=el("label","إجابتك الرياضية");label.setAttribute("for","tutor-answer");
    section.append(append(el("div",undefined,"field-group written-field"),label,field));
    const submit=()=>go({type:"answer",value:field.value});
    field.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.isComposing){e.preventDefault();submit();}});
    section.append(append(el("div",undefined,"toolbar"),button("تحقق من إجابتي",submit,"primary"),
      ...(guided?(state.hints<p.hints.length?[button("أحتاج تلميحاً",()=>go({type:"hint"}))]:[button("اشرح لي الحل",()=>go({type:"show-example"}))]):[button("تعذّر عليّ الحل",()=>go({type:"skip"}))])));
  }else if(state.stage==="bridge"){
    const feedback={ "first-try":"إجابتك صحيحة من أول محاولة. راجع الفكرة بسرعة قبل الانتقال.", "after-help":"وصلت للحل بعد المساعدة. خلينا نتأكد أنك فهمت الطريقة.", "worked-example":"إليك الحل الموضّح. راجع كل خطوة، ثم جرّب السؤال المختلف بنفسك."}[state.coachOutcome];
    section.append(tutorMessage(feedback),el("p",p.coach.explanation,"lesson"),button("انتقل للتحقق المستقل",()=>go({type:"continue"}),"primary"));
  }else{
    const feedback={"independent-correct":"أحسنت، أجبت عن السؤال المستقل بشكل صحيح. هذه إشارة فهم أولية وليست إتقاناً مؤكداً.","needs-review":"تحتاج لمراجعة هذا المفهوم. لا مشكلة؛ اقرأ تفسير السؤال ثم تدرب على مثال آخر.","unresolved":"لم نحسم قدرتك على حل السؤال المستقل. راجع الفكرة وجرب تدريبات المفهوم."}[state.checkOutcome];
    section.append(tutorMessage(feedback),el("p",p.check.explanation,"lesson"),
      el("p",state.coachOutcome==="first-try"?"التدريب الموجّه: صحيح دون تلميح.":state.coachOutcome==="after-help"?"التدريب الموجّه: صحيح بعد مساعدة.":"التدريب الموجّه: راجعت مثالاً محلولاً.","small"),
      append(el("div",undefined,"toolbar"),button("راجع شرح المفهوم",()=>showSequenceConcept(tutorLessonId(id),id),"primary"),button("جلسات نُوى",()=>showTutorList())));
  }
  if(state.stage==="guided"||state.stage==="done")addTutorExtra(section,id,state);
  if(state.stage!=="done")section.append(button("حفظ الجلسة مؤقتاً والعودة",()=>showTutorList()));
  root.replaceChildren(section);root.focus();
}


function addTutorExtra(section,id,state){
  // Never offer additional model assistance during the independent check.
  const reason=state.stage==="done"?"review":state.errors?"after-error":"hint",key=id+"/"+reason;
  const box=el("div",undefined,"tutor-extra");
  const show=selection=>{
    const card=getTutorCard(id,selection.cardId);if(!card)return;
    box.replaceChildren(el("h3",card.title),el("p",card.text),
      el("p",selection.source==="ai"?"اختار النموذج هذه البطاقة من شرح محدد مسبقاً.":"بطاقة شرح محلية محددة مسبقاً.","small"));
  };
  if(tutorExtras[key])show(tutorExtras[key]);
  else{
    const status=el("p","","small");
    const b=button("شرح إضافي من نُوى",async()=>{
      const oldAccount=account,epoch=account?.epoch;
      b.disabled=true;status.textContent=account?.tutorAIEnabled?"جارٍ اختيار بطاقة الشرح…":"";
      let result={source:"local",cardId:localTutorCard(id,reason).id};
      if(account?.tutorAIEnabled&&account.ready){
        try{const r=await account.client.coach(id,reason);result={source:r.source,cardId:r.cardId};}catch{/* local safe fallback */}
      }
      // A late result must not change a different screen, stage or signed-in account.
      if(root.children[0]!==section||tutorSessions[id]!==state||account!==oldAccount||account?.epoch!==epoch)return;
      if(account&&account.auth.currentUser!==account.user)return;
      tutorExtras[key]=result;
      if(state.stage==="guided"){tutorSessions[id]=tutorTransition(state,{type:"extra-help"});renderTutor(id);}else show(result);
    });
    box.append(b,status);
  }
  section.append(box);
}

function showWrittenList(lessonId=null){
  sequenceQuiz=null;markView(currentView==="quizzes"?"quizzes":"subjects");toggleSchoolNav(false);
  const selected=writtenProblems.filter(p=>!lessonId||p.lessonId===lessonId);
  layout("quizzes","written-list");
  root.replaceChildren(namedPanel("quiz-landing",heading("المسائل الكتابية","تدريب تجريبي"),
    el("p","اكتب خطوات الحل. تُقيَّم الحقول الرياضية المحددة آلياً، أما البرهان الحر فيبقى بحاجة لمراجعة بشرية. السلم تدريبي وليس وزارياً، والنتائج لا تُحفظ بعد انتهاء الجلسة.","warning"),
    ...selected.map(p=>{
      const r=writtenAttempts[p.id]?.result;
      return libraryRow(p.title,r?"مؤكدة: "+r.earned+" / "+r.max+(r.pending?" · "+r.pending+" غير محسومة":""):writtenMaximum(p)+" درجات · لم تُسلَّم",button(r?"عرض التصحيح":"ابدأ الحل",()=>showWrittenProblem(p.id),"btn-small-ghost"),"manual");
    }),
    button("عودة للوحدة",()=>showCatalogUnit(sequenceUnit.id))));
  root.focus();
}
function showWrittenProblem(id){
  const problem=getWrittenProblem(id);if(!problem)return;
  if(writtenAttempts[id]){showWrittenResult(id);return;}
  sequenceQuiz=null;
  const draft=writtenDrafts[id]??(writtenDrafts[id]={});
  layout("quizzes","written-form");
  const section=namedPanel("manual-quiz-panel",heading(problem.title,writtenMaximum(problem)+" درجات"),
    el("p",problem.prompt,"question"),
    el("p","اكتب الأعداد أو التعبيرات في الحقول المحددة (مثل 1/2 أو 2*(3+1))؛ اكتب شرحك الحر في حقل الطريقة. يمكن ترك حقل فارغ. لا تتغير الإجابة الأولى بعد التسليم.","small"));
  for(const c of problem.criteria){
    const field=el(c.type==="review"?"textarea":"input",undefined,"written-input"),fid="written-"+id+"-"+c.id;
    field.setAttribute("id",fid);field.setAttribute("maxlength",String(answerLimit));
    if(c.type==="review"){field.setAttribute("rows","4");field.setAttribute("placeholder","اكتب خطواتك وتبريرك هنا");}
    else{field.setAttribute("type","text");field.setAttribute("dir","ltr");field.setAttribute("autocomplete","off");field.setAttribute("placeholder",c.variable?"مثال: 3m+2":"قيمة أو تعبير رياضي");}
    field.value=draft[c.id]??"";
    field.addEventListener("input",()=>{draft[c.id]=field.value.slice(0,answerLimit);});
    const label=el("label",c.label+" · "+c.marks+" درجات");label.setAttribute("for",fid);
    section.append(append(el("div",undefined,"field-group written-field"),label,field));
  }
  const error=el("p","","small");error.setAttribute("role","status");
  section.append(error,append(el("div",undefined,"toolbar"),button("سلّم الحل للتصحيح",()=>{
    try{
      const updated=submitWritten(writtenAttempts,problem,draft);
      if(updated===writtenAttempts){error.textContent="اكتب إجابة واحدة على الأقل قبل التسليم.";return;}
      writtenAttempts=updated;delete writtenDrafts[id];showWrittenResult(id);
    }catch{error.textContent="تعذّر تقييم الإدخال. تحقّق من طول الإجابات.";}
  },"primary"),button("عودة للمسائل",()=>showWrittenList())));
  root.replaceChildren(section);root.focus();
}
function showWrittenResult(id){
  const problem=getWrittenProblem(id),attempt=writtenAttempts[id];if(!problem||!attempt)return;
  const {result,answers}=attempt;
  layout("quizzes","result");
  const section=namedPanel("focus-quiz-shell focus-result-shell",heading("تصحيح "+problem.title,"سلم تدريبي"),
    el("strong",result.earned+" / "+result.max,"stat"),el("p","درجات مؤكدة آلياً"),
    ...(result.pending?[el("p",result.pending+" درجات بحاجة لمراجعة؛ هذه ليست علامة نهائية. لا يوجد مراجع بشري متصل بهذه المعاينة.","warning")]:[el("p","اكتمل تقييم هذه الحقول المحددة، وليس تقييماً رسمياً للامتحان.","small")]));
  const labels={correct:"صحيح",incorrect:"غير مطابق",blank:"لم يُجب",review:"بحاجة لمراجعة"};
  for(const item of result.items){
    const line=append(el("section",undefined,"written-result focus-review-item "+(item.status==="correct"?"is-correct":item.status==="incorrect"?"is-incorrect":"")),append(el("div",undefined,"section-head panel-head"),el("h3",item.label),el("span",item.status==="review"?"غير محسومة / "+item.max:item.awarded+" / "+item.max,"tag")),
      el("p",labels[item.status],item.status==="review"?"warning":"small"),
      el("p","إجابتك: "+(answers[item.id].trim()||"—"),"written-answer"),
      el("p",item.feedback,"feedback focus-feedback"));
    section.append(line);
  }
  section.append(button("عودة للمسائل",()=>showWrittenList()));root.replaceChildren(section);root.focus();
}

function renderPlan(){
  const d=score("diagnostic"), next=nextConcept(concepts,attempts);
  root.append(append(el("section",undefined,"smart-planner-hero smart-planner-hero-compact"),append(el("div",undefined,"smart-planner-hero-copy"),el("h2","مساري الدراسي"))));
  if(d.answered<d.total)root.append(panel(heading("أول خطوة"),el("p","أكمل التقييم الأولي لاقتراح الدرس المناسب."),button("متابعة التقييم",()=>navigate("diagnostic"),"primary")));
  else root.append(panel(heading("المهمة المقترحة"),next?conceptRow(next):el("p","لا توجد حاجة مراجعة محددة في التقييم الأولي. تابع التدريب المستقل من المقررات.")));
  root.append(sequenceUnitCard(),namedPanel("smart-plans-section",heading("متابعة المفاهيم"),...all.map(conceptRow)),el("p","هذا المسار يعتمد على نتائج العينة فقط؛ ليس خطة كاملة حتى الامتحان.","small"));
}
function showLesson(c){
  layout("subjects","concept");
  root.replaceChildren(namedPanel("lecture-details-panel school-reading-panel",heading(c.title,"درس تجريبي"),el("p",c.explanation,"lesson"),
    append(el("div",undefined,"toolbar"),button(conceptEvidence(c,attempts,"practice").answered===conceptEvidence(c,attempts,"practice").total?"عرض نتيجة التدريب":"ابدأ التدريب المستقل",()=>startQuiz(questionsFor(concepts,"practice",c.id),"practice",c),"primary"),button("عودة للمقررات",()=>navigate("subjects")))));
  root.focus();
}
function startQuiz(questions,kind,concept=null){
  answerError="";activeQuiz={questions,kind,concept,index:questions.findIndex(q=>!Object.hasOwn(attempts,q.id))};
  if(activeQuiz.index===-1){ renderQuizSummary(); return; } renderQuestion();
}
function renderQuestion(){
  const {questions,kind,concept,index}=activeQuiz,q=questions[index], answered=Object.hasOwn(attempts,q.id);
  root.replaceChildren();
  layout("quizzes","quiz");
  const section=namedPanel("focus-quiz-shell",heading(kind==="diagnostic"?"تحديد المستوى":concept.title,"السؤال "+(index+1)+" من "+questions.length),progressBar(index,questions.length),el("div",q.prompt,"question"));
  const options=el("div",undefined,"options focus-quiz-options");
  q.options.forEach((opt,i)=>{
    // In diagnostic mode do not reveal the item answer before the entire diagnostic is completed.
    const klass=answered&&kind==="practice"?(i===q.correct?"option correct":attempts[q.id]===i?"option wrong":"option"):"option";
    const b=button(opt,()=>answerQuestion(q,i),klass,answered||pendingAnswer);
    b.setAttribute("aria-pressed",String(answered&&attempts[q.id]===i));options.append(b);
  });
  section.append(options);
  if(pendingAnswer||answerError){const status=el("p",pendingAnswer?"جارٍ حفظ الإجابة…":answerError,"feedback focus-feedback");status.setAttribute("role","status");section.append(status);}
  if(answered){
    const msg=kind==="diagnostic"?"تم تسجيل إجابتك.":(attempts[q.id]===q.correct?"إجابة صحيحة. ":"راجع طريقتك. ")+q.feedback;
    const feed=el("div",msg,"feedback focus-feedback");feed.setAttribute("role","status");section.append(feed,button(index===questions.length-1?"عرض النتيجة":"السؤال التالي",()=>{activeQuiz.index++;activeQuiz.index===questions.length?renderQuizSummary():renderQuestion();root.focus();},"primary"));
  }
  section.tabIndex=-1;root.append(section,button("الرئيسية",()=>navigate("home"),"quiz-back-button"));root.focus();
}
function renderQuizSummary(){
  const {questions,kind,concept}=activeQuiz;
  const correct=questions.filter(q=>attempts[q.id]===q.correct).length;
  layout("quizzes","result");
  root.replaceChildren(namedPanel("focus-quiz-shell focus-result-shell",heading(kind==="diagnostic"?"نتيجة التقييم":"نتيجة التدريب"),el("strong",correct+" من "+questions.length,"stat"),el("p",kind==="diagnostic"?"هذه نتيجة أولية لعينة صغيرة وليست تقديراً لعلامتك المدرسية.":"هذا التدريب يقيس هذه الأسئلة فقط."),
    ...(kind==="diagnostic"?all.map(conceptRow):[conceptRow(concept)]),
    append(el("div",undefined,"toolbar"),button("عرض المسار الدراسي",()=>navigate("plan"),"primary"),button("الرئيسية",()=>navigate("home")))));
  if(kind==="diagnostic"){
    const review=namedPanel("focus-review-list",heading("مراجعة الإجابات"));
    for(const q of questions)review.append(resultDetail(q.prompt,q.feedback,attempts[q.id]===q.correct?"صحيح":"يحتاج مراجعة"));
    root.append(review);
  }
  root.focus();
}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>navigate(viewFor(b))));
document.querySelectorAll("[data-school-action]").forEach(node=>node.addEventListener("click",()=>{
  const action=node.dataset.schoolAction;
  if(action==="toggle-nav")toggleSchoolNav();
  else if(action==="close-nav")toggleSchoolNav(false);
  else if(action==="review")navigate("subjects");
  else navigate(action);
}));
document.getElementById?.("mainNavigation")?.addEventListener("keydown",e=>{if(e.key==="Escape")toggleSchoolNav(false);});
// Read the same saved palette for visual continuity; never write university settings.
if(document.body&&document.documentElement?.style){
  try{
    const palette=localStorage.getItem("medstep_palette");
    if(["violet","vibrant","bold"].includes(palette))document.body.dataset.palette=palette;
    const light=localStorage.getItem("medstep_theme")==="light";document.body.classList.toggle("light-mode",light);document.documentElement.style.colorScheme=light?"light":"dark";
  }catch{}
}
if(document.documentElement?.hasAttribute("data-school-account"))accountScreen("جارٍ التحقق من حسابك…");
else navigate("home",false);

