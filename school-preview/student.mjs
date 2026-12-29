import { curriculum } from "./preview-content.mjs";
import { mathCatalog, getUnitReference } from "./math-catalog.mjs";
import { getTutorCard,localTutorCard } from "./tutor-cards.mjs";
import { tutorPaths, getTutorPath, tutorLessonId, startTutor, tutorTransition, recommendTutor, tutorProgress, tutorInputLimit } from "./guided-tutor.mjs";
import { writtenProblems, getWrittenProblem, writtenMaximum, submitWritten, answerLimit } from "./written-practice.mjs";
import { sequenceUnit, sequenceConcepts, getSequenceLesson, getSequenceConcept, recordSequenceAnswer, sequenceEvidence } from "./sequence-unit.mjs";
import { createStudentAccountClient } from "./student-account-client.mjs";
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
  setNavAvailable(false);
  root.replaceChildren(panel(heading("حساب الطالب"),el("p",message),
    ...(action?[button(action.label,action.run,"primary")]:[])));
  root.focus();
}
// The host must explicitly supply the existing Firebase Auth instance and its auth-state
// listener. Static local preview never calls this function or opens a network connection.
export function connectStudentAccount({auth,subscribe,fetcher=fetch,tutorAIEnabled=false}) {
  if(account)throw new Error("Student account already connected");
  const client=createStudentAccountClient(auth,fetcher);
  account={client,auth,epoch:0,ready:false,user:null,tutorAIEnabled:tutorAIEnabled===true};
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
const heading = (title, label) => append(el("div",undefined,"section-head panel-head"),el("h2",title),...(label?[el("span",label,"tag")]:[]));
function button(label, run, cls="secondary", disabled=false) {
  const node = el("button",label,(cls==="primary"?"btn btn-primary ":cls==="secondary"?"btn btn-ghost ":cls.startsWith("option")?"btn btn-ghost ":"")+cls); node.type="button"; node.disabled=disabled; node.addEventListener("click",run); return node;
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
  return append(el("div",undefined,"task"),append(el("div"),el("h3",c.title),el("p",progressText(c))),button("افتح الدرس",()=>showLesson(c)));
}
function progressBar(value,total){
  const bar=el("div",undefined,"progress"), fill=el("span");
  bar.setAttribute("role","progressbar");bar.setAttribute("aria-label","إنجاز التقييم");bar.setAttribute("aria-valuemin","0");bar.setAttribute("aria-valuemax",String(total));bar.setAttribute("aria-valuenow",String(value));
  fill.style.width = (total ? 100*value/total : 0)+"%";bar.append(fill);return bar;
}
const viewFor=b=>b.dataset.schoolView??b.dataset.view;
function markView(view){
  currentView=view;
  document.querySelectorAll("[data-view]").forEach(b=>{
    const active=viewFor(b)===view;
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
  else if(view==="cards")renderPendingTool("البطاقات","بطاقات المراجعة الخاصة بالمنهاج المدرسي لم تُربط بعد. يمكنك مراجعة مفاهيم الوحدة من المقررات.");
  else if(view==="focus")renderPendingTool("التركيز","أداة التركيز الحالية في MedStep ستُربط بالمساحة المدرسية لاحقاً. بيانات الجامعة غير مرتبطة بها.");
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
        el("span","∑","home-file-icon"),append(el("div"),el("strong","المتتاليات والإثبات بالتدريج"),el("span","الرياضيات · الجزء الأول · مسودة تعليمية"))),
      append(el("div",undefined,"toolbar"),button("افتح الوحدة الأولى",()=>showCatalogUnit(sequenceUnit.id),"primary"),button("تدرّب مع نُوى",()=>showTutorList()),button("تدريب المسائل الكتابية",()=>showWrittenList()))));
  const stat=(label,v)=>append(el("article"),el("span",label),el("strong",v));
  const stats=append(el("section",undefined,"home-minimal-stats"),el("h3","ملخص الدراسة"),
    append(el("div",undefined,"home-minimal-stats-row"),
      stat("التدريب المنجز:",answered+" / "+total),stat("المسائل الكتابية:",Object.keys(writtenAttempts).length+" / "+writtenProblems.length),stat("جلسات نُوى:",t.completed+" / "+t.total),stat("التقييم الأولي:",d.answered+" / "+d.total)),
    button(d.answered<d.total?"ابدأ تحديد المستوى":"عرض نتيجة التقييم",()=>navigate("diagnostic"),"btn-small-ghost"));
  home.append(welcome,tools,resume,stats);root.append(home);
}
function renderPendingTool(title,copy){
  root.append(panel(heading(title),el("p",copy),button("عودة للرئيسية",()=>navigate("home"))));
}
function renderSchoolQuizzes(){
  root.append(panel(heading("الاختبارات"),el("p","اختر طريقة الاختبار التي تناسبك."),
    ...[["تحديد المستوى","تقييم تأسيسي قصير",()=>navigate("diagnostic")],["التدريب المستقل","أسئلة الوحدة الأولى",()=>showCatalogUnit(sequenceUnit.id)],["المسائل الكتابية","حل خطوات المسألة وتصحيحها",()=>showWrittenList()]].map(([title,desc,run])=>append(el("div",undefined,"task"),append(el("div"),el("h3",title),el("p",desc)),button("ابدأ",run,"primary")))));
}
function renderSchoolStats(){
  const d=score("diagnostic"),t=tutorProgress(tutorSessions);
  root.append(el("h1","لوحة الأداء الدراسي"),panel(heading("التقييم الأولي"),el("strong",d.answered+" / "+d.total,"stat"),progressBar(d.answered,d.total)),sequenceUnitCard(),
    panel(heading("جلسات نُوى"),el("p","إجابات مستقلة صحيحة: "+t.independent+" من "+t.completed+" جلسة مكتملة."),el("p","النتائج التدريبية مؤقتة في هذه المعاينة وليست علامات وزارية.","small")));
}
function renderSchoolSettings(){
  const area=panel(heading("المظهر والألوان"),el("p","نفس هويات MedStep اللونية والوضع الفاتح والداكن. تغييرات هذه الجلسة لا تمس إعدادات الجامعة."));
  const chooser=el("select",undefined,"settings-select"),choices=[["violet","فحمي وزهري"],["vibrant","عاجي وبرتقالي"],["bold","الكحلي النيون"]];
  for(const [value,label] of choices){const opt=el("option",label);opt.value=value;chooser.append(opt);}
  chooser.value=document.body?.dataset.palette??"vibrant";
  chooser.setAttribute("aria-label","اختيار الهوية اللونية");
  chooser.addEventListener("change",()=>{if(document.body&&choices.some(([v])=>v===chooser.value))document.body.dataset.palette=chooser.value;});
  area.append(append(el("div",undefined,"settings-control-row"),el("strong","هوية MedStep"),chooser),
    append(el("div",undefined,"settings-control-row"),el("strong","الوضع الفاتح والداكن"),button("تبديل المظهر",()=>{const light=document.body?.classList.toggle("light-mode");if(document.documentElement?.style)document.documentElement.style.colorScheme=light?"light":"dark";},"settings-theme-button")));
  root.append(el("h1","الإعدادات"),area);
}
function renderSubjects(){
  root.append(el("h1","المقررات"),panel(heading("الرياضيات","منهاج "+mathCatalog.year),
    el("p","الوحدة الأولى متاحة للتجربة والمراجعة. باقي الدروس قيد التجهيز."),
    ...mathCatalog.books.map(book=>panel(heading(book.title),...book.units.map(unit=>
      append(el("div",undefined,"task"),append(el("div"),el("h3",unit.title),el("p","ص "+unit.start+" · "+unit.lessons.length+" دروس"+(unit.id===sequenceUnit.id?" · مسودة متاحة":""))),
        button("عرض الدروس",()=>showCatalogUnit(unit.id))))))),
    panel(heading("مراجعة الأساسيات","عينة تجريبية مستقلة"),el("p","اختبر هذه العينة قبل اكتمال المحتوى المدرسي."),...all.map(conceptRow)));
}
function showCatalogUnit(id){
  sequenceQuiz=null;markView("subjects");toggleSchoolNav(false);
  const reference=getUnitReference(id);
  if(!reference)return;
  const {book,unit,end}=reference;
  root.replaceChildren(panel(heading(unit.title,book.title),
    el("p","الصفحات "+unit.start+"–"+end+" · فهرس مرجعي لمنهاج "+mathCatalog.year),
    ...(unit.id===sequenceUnit.id?[el("p","مسودة تعليمية للمراجعة؛ التدريب محفوظ ضمن الجلسة الحالية فقط.","warning")]:[]),
    ...unit.lessons.map(lesson=>append(el("div",undefined,"task"),append(el("div"),el("h3",lesson.title),el("p","ص "+lesson.start)),
      unit.id===sequenceUnit.id && getSequenceLesson(lesson.id)?button("ابدأ الدرس",()=>showSequenceLesson(lesson.id),"primary"):el("span","قيد التجهيز","tag"))),
    ...(unit.activities?[el("p","الأنشطة: ص "+unit.activities)]:[]),
    el("p","تمرينات ومسائل: ص "+unit.exercises),...(unit.id===sequenceUnit.id?[append(el("div",undefined,"toolbar"),button("تدرّب مع نُوى",()=>showTutorList(),"primary"),button("تدريب المسائل الكتابية",()=>showWrittenList()))]:[]),button("عودة للمقررات",()=>navigate("subjects"))));
  root.focus();
}

function sequenceUnitCard(){
  const tutor=tutorProgress(tutorSessions);
  const checks=sequenceConcepts.map(c=>sequenceEvidence(c,sequenceAttempts));
  const answered=checks.reduce((sum,c)=>sum+c.answered,0),total=checks.reduce((sum,c)=>sum+c.total,0);
  return panel(heading("المتتاليات والإثبات بالتدريج","مسودة تعليمية"),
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
  sequenceQuiz=null;
  root.replaceChildren(panel(heading(ref.title,"ص "+ref.start),
    el("p","شرح وأمثلة أصلية للتجربة · النتائج مؤقتة ولا تمثل العلامة الوزارية.","small"),
    ...lesson.concepts.map(c=>append(el("div",undefined,"task"),append(el("div"),el("h3",c.title),el("p",sequenceStatus(c))),button("افتح المفهوم",()=>showSequenceConcept(id,c.id)))),
    append(el("div",undefined,"toolbar"),button("تدرّب مع نُوى",()=>showTutorList(id),"primary"),button("تدريب المسائل الكتابية",()=>showWrittenList(id))),button("عودة للوحدة",()=>showCatalogUnit(sequenceUnit.id))));
  root.focus();
}
function showSequenceConcept(lessonId,id){
  const lesson=getSequenceLesson(lessonId),c=getSequenceConcept(id);
  if(!lesson?.concepts.includes(c))return;
  sequenceQuiz=null;
  const lessonBody=el("div",undefined,"study-body");
  for(const block of c.blocks){
    if(block.type==="formula"){
      const f=el("div",block.text,"study-formula");f.setAttribute("dir","ltr");lessonBody.append(f);
    }else if(block.type==="example"){
      const list=el("ol",undefined,"worked-steps");for(const step of block.steps)list.append(el("li",step));
      lessonBody.append(append(el("section",undefined,"worked-example"),el("h3",block.title),list));
    }else lessonBody.append(el("p",block.text,"study-text"));
  }
  root.replaceChildren(panel(heading(c.title),el("p",c.goal,"study-goal"),lessonBody,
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
  const section=panel(heading(c.title,"السؤال "+(index+1)+" من "+c.questions.length),
    progressBar(index+(record?1:0),c.questions.length),el("div",q.prompt,"question"));
  const choices=el("div",undefined,"options");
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
    if(hint)section.append(el("p",q.hint,"feedback"));
    else section.append(button("أحتاج تلميحاً",()=>{sequenceHints.add(q.id);renderSequenceQuestion();}));
  }else{
    const feedback=el("p",(record.choice===q.correct?"إجابة صحيحة. ":"تحتاج مراجعة. ")+q.feedback,"feedback");
    feedback.setAttribute("role","status");section.append(feedback);
    if(record.hinted)section.append(el("p","استُخدم تلميح؛ لا تُحتسب إجابة مستقلة.","small"));
    section.append(button(index===c.questions.length-1?"نتيجة المفهوم":"السؤال التالي",()=>{
      const next=c.questions.findIndex((item,i)=>i>index&&!Object.hasOwn(sequenceAttempts,item.id));
      sequenceQuiz.index=next;
      next===-1?showSequenceSummary():renderSequenceQuestion();
    },"primary"));
  }
  root.replaceChildren(section,button("مراجعة الشرح",()=>showSequenceConcept(lessonId,c.id)));root.focus();
}
function showSequenceSummary(){
  const {lessonId,c}=sequenceQuiz,e=sequenceEvidence(c,sequenceAttempts);
  const lesson=getSequenceLesson(lessonId),next=lesson?.concepts[lesson.concepts.indexOf(c)+1],nextLesson=sequenceUnit.lessons[sequenceUnit.lessons.indexOf(lesson)+1];
  root.replaceChildren(panel(heading("نتيجة تدريب المفهوم"),
    el("strong",e.correct+" من "+e.total,"stat"),el("p","إجابات صحيحة دون تلميح: "+e.independent+" من "+e.total),
    el("p",e.state==="passed"?"أتممت هذه العينة دون تلميحات. انتقل للمفهوم التالي.":"راجع الشرح والنقاط التي أخطأت فيها. النتيجة دليل أولي فقط."),
    ...c.questions.map(q=>append(el("div",undefined,"task"),append(el("div"),el("h3",q.prompt),el("p",q.feedback)),el("span",sequenceAttempts[q.id]?.choice===q.correct?"صحيح":"راجع","tag"))),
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
  const section=panel(heading("تدرّب مع نُوى","جلسات موجّهة"),
    el("p","حوار تدريبي محدد مسبقاً يتكيف مع إجاباتك. "+(account?.tutorAIEnabled?"يمكن طلب بطاقة تعليمية يختارها نموذج نُوى من شرح محدد مسبقاً. ":"بطاقات الشرح تعمل محلياً. ")+"لا توجد محادثة مفتوحة، ولا تُحفظ النتائج بعد انتهاء الجلسة.","small"));
  if(suggested){
    const c=getSequenceConcept(suggested.id),why={resume:"تابع من حيث وصلت.",review:"ظهرت أخطاء في تدريب هذا المفهوم.",next:"ابدأ بمفهوم لم تختبره هنا بعد."}[suggested.reason];
    section.append(append(el("div",undefined,"tutor-suggestion"),el("h3","خطوتك المقترحة: "+c.title),el("p",why),button("ابدأ الجلسة المقترحة",()=>openTutor(c.id),"primary")));
  }
  const progress=tutorProgress(tutorSessions);
  section.append(el("p","أكملت "+progress.completed+" من "+progress.total+" جلسات في هذه المعاينة؛ "+progress.independent+" إجابات تحقق مستقلة صحيحة.","small"));
  for(const p of selected){
    const c=getSequenceConcept(p.conceptId),state=tutorSessions[c.id];
    const status=!state?"لم تبدأ":state.stage!=="done"?"قيد التدريب":({ "independent-correct":"تحقق صحيح","needs-review":"يحتاج مراجعة",unresolved:"لم يتحقق بعد"})[state.checkOutcome];
    section.append(append(el("div",undefined,"task"),append(el("div"),el("h3",c.title),el("p",status)),
      button(state?.stage==="done"?"عرض الجلسة":state?"متابعة الجلسة":"ابدأ جلسة",()=>openTutor(c.id))));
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
  const content=append(el("div",undefined,"tutor-message"),el("strong","نُوى"),el("p",message));
  content.setAttribute("role","status");return content;
}
function renderTutor(id){
  const state=tutorSessions[id],p=getTutorPath(id),concept=getSequenceConcept(id);
  if(!state||!p||!concept)return;
  const step={guided:"تدريب موجّه",bridge:"فهم الطريقة",check:"تحقق مستقل",done:"نتيجة الجلسة"}[state.stage];
  const section=panel(heading(concept.title,step),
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
    if(guided)for(let i=0;i<state.hints;i++)section.append(append(el("div",undefined,"feedback"),el("strong","تلميح "+(i+1)),el("p",p.hints[i])));
    const field=el("input",undefined,"written-input tutor-input");
    field.setAttribute("id","tutor-answer");field.setAttribute("type","text");field.setAttribute("dir","ltr");
    field.setAttribute("maxlength",String(tutorInputLimit));field.setAttribute("autocomplete","off");
    field.setAttribute("placeholder",problem.variable?"تعبير بدلالة "+problem.variable:"قيمة أو تعبير");
    field.value=tutorDrafts[id]??"";
    field.addEventListener("input",()=>{if(tutorSessions[id]===state)tutorDrafts[id]=field.value.slice(0,tutorInputLimit);});
    const label=el("label","إجابتك الرياضية");label.setAttribute("for","tutor-answer");
    section.append(append(el("div",undefined,"written-field"),label,field));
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
  root.replaceChildren(panel(heading("المسائل الكتابية","تدريب تجريبي"),
    el("p","اكتب خطوات الحل. تُقيَّم الحقول الرياضية المحددة آلياً، أما البرهان الحر فيبقى بحاجة لمراجعة بشرية. السلم تدريبي وليس وزارياً، والنتائج لا تُحفظ بعد انتهاء الجلسة.","warning"),
    ...selected.map(p=>{
      const r=writtenAttempts[p.id]?.result;
      return append(el("div",undefined,"task"),append(el("div"),el("h3",p.title),
        el("p",r?"مؤكدة: "+r.earned+" / "+r.max+(r.pending?" · "+r.pending+" غير محسومة":""):writtenMaximum(p)+" درجات · لم تُسلَّم")),
        button(r?"عرض التصحيح":"ابدأ الحل",()=>showWrittenProblem(p.id)));
    }),
    button("عودة للوحدة",()=>showCatalogUnit(sequenceUnit.id))));
  root.focus();
}
function showWrittenProblem(id){
  const problem=getWrittenProblem(id);if(!problem)return;
  if(writtenAttempts[id]){showWrittenResult(id);return;}
  sequenceQuiz=null;
  const draft=writtenDrafts[id]??(writtenDrafts[id]={});
  const section=panel(heading(problem.title,writtenMaximum(problem)+" درجات"),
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
    section.append(append(el("div",undefined,"written-field"),label,field));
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
  const section=panel(heading("تصحيح "+problem.title,"سلم تدريبي"),
    el("strong",result.earned+" / "+result.max,"stat"),el("p","درجات مؤكدة آلياً"),
    ...(result.pending?[el("p",result.pending+" درجات بحاجة لمراجعة؛ هذه ليست علامة نهائية. لا يوجد مراجع بشري متصل بهذه المعاينة.","warning")]:[el("p","اكتمل تقييم هذه الحقول المحددة، وليس تقييماً رسمياً للامتحان.","small")]));
  const labels={correct:"صحيح",incorrect:"غير مطابق",blank:"لم يُجب",review:"بحاجة لمراجعة"};
  for(const item of result.items){
    const line=append(el("section",undefined,"written-result"),append(el("div",undefined,"section-head panel-head"),el("h3",item.label),el("span",item.status==="review"?"غير محسومة / "+item.max:item.awarded+" / "+item.max,"tag")),
      el("p",labels[item.status],item.status==="review"?"warning":"small"),
      el("p","إجابتك: "+(answers[item.id].trim()||"—"),"written-answer"),
      el("p",item.feedback,"feedback"));
    section.append(line);
  }
  section.append(button("عودة للمسائل",()=>showWrittenList()));root.replaceChildren(section);root.focus();
}

function renderPlan(){
  const d=score("diagnostic"), next=nextConcept(concepts,attempts);
  root.append(el("h1","مساري الدراسي"));
  if(d.answered<d.total)root.append(panel(heading("أول خطوة"),el("p","أكمل التقييم الأولي لاقتراح الدرس المناسب."),button("متابعة التقييم",()=>navigate("diagnostic"),"primary")));
  else root.append(panel(heading("المهمة المقترحة"),next?conceptRow(next):el("p","لا توجد حاجة مراجعة محددة في التقييم الأولي. تابع التدريب المستقل من المقررات.")));
  root.append(sequenceUnitCard(),panel(heading("متابعة المفاهيم"),...all.map(conceptRow)),el("p","هذا المسار يعتمد على نتائج العينة فقط؛ ليس خطة كاملة حتى الامتحان.","small"));
}
function showLesson(c){
  root.replaceChildren(panel(heading(c.title,"درس تجريبي"),el("p",c.explanation,"lesson"),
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
  const section=panel(heading(kind==="diagnostic"?"تحديد المستوى":concept.title,"السؤال "+(index+1)+" من "+questions.length),progressBar(index,questions.length),el("div",q.prompt,"question"));
  const options=el("div",undefined,"options");
  q.options.forEach((opt,i)=>{
    // In diagnostic mode do not reveal the item answer before the entire diagnostic is completed.
    const klass=answered&&kind==="practice"?(i===q.correct?"option correct":attempts[q.id]===i?"option wrong":"option"):"option";
    const b=button(opt,()=>answerQuestion(q,i),klass,answered||pendingAnswer);
    b.setAttribute("aria-pressed",String(answered&&attempts[q.id]===i));options.append(b);
  });
  section.append(options);
  if(pendingAnswer||answerError){const status=el("p",pendingAnswer?"جارٍ حفظ الإجابة…":answerError,"feedback");status.setAttribute("role","status");section.append(status);}
  if(answered){
    const msg=kind==="diagnostic"?"تم تسجيل إجابتك.":(attempts[q.id]===q.correct?"إجابة صحيحة. ":"راجع طريقتك. ")+q.feedback;
    const feed=el("div",msg,"feedback");feed.setAttribute("role","status");section.append(feed,button(index===questions.length-1?"عرض النتيجة":"السؤال التالي",()=>{activeQuiz.index++;activeQuiz.index===questions.length?renderQuizSummary():renderQuestion();root.focus();},"primary"));
  }
  section.tabIndex=-1;root.append(section,button("عودة إلى الرئيسية",()=>navigate("home")));root.focus();
}
function renderQuizSummary(){
  const {questions,kind,concept}=activeQuiz;
  const correct=questions.filter(q=>attempts[q.id]===q.correct).length;
  root.replaceChildren(panel(heading(kind==="diagnostic"?"نتيجة التقييم":"نتيجة التدريب"),el("strong",correct+" من "+questions.length,"stat"),el("p",kind==="diagnostic"?"هذه نتيجة أولية لعينة صغيرة وليست تقديراً لعلامتك المدرسية.":"هذا التدريب يقيس هذه الأسئلة فقط."),
    ...(kind==="diagnostic"?all.map(conceptRow):[conceptRow(concept)]),
    append(el("div",undefined,"toolbar"),button("عرض المسار الدراسي",()=>navigate("plan"),"primary"),button("الرئيسية",()=>navigate("home")))));
  if(kind==="diagnostic"){
    const review=panel(heading("مراجعة الإجابات"));
    for(const q of questions)review.append(append(el("div",undefined,"task"),append(el("div"),el("h3",q.prompt),el("p",q.feedback)),el("span",attempts[q.id]===q.correct?"صحيح":"يحتاج مراجعة","tag")));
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
