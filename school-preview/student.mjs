import { curriculum } from "./preview-content.mjs";
import { mathCatalog, getUnitReference } from "./math-catalog.mjs";
import { createStudentAccountClient } from "./student-account-client.mjs";
import { validatePreviewCurriculum, questionsFor, recordChoice, conceptEvidence, nextConcept } from "./student-core.mjs";
const concepts = validatePreviewCurriculum(curriculum);
const all = [...concepts.values()];
const diagnostic = questionsFor(concepts,"diagnostic");
const root = document.querySelector("#content");
let attempts = {}, currentView = "home", activeQuiz = null;
let account = null, pendingAnswer = false, answerError = "";
function setNavAvailable(value) {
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
export function connectStudentAccount({auth,subscribe,fetcher=fetch}) {
  if(account)throw new Error("Student account already connected");
  const client=createStudentAccountClient(auth,fetcher);
  account={client,auth,epoch:0,ready:false,user:null};
  const valid=(epoch,user)=>account.epoch===epoch && account.user===user && auth.currentUser===user;
  const sync=async(user)=>{
    const epoch=++account.epoch;
    account.user=user;account.ready=false;pendingAnswer=false;answerError="";attempts={};activeQuiz=null;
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
      if(account.auth.currentUser!==account.user){attempts={};activeQuiz=null;account.ready=false;accountScreen("انتهت جلسة الحساب.");return;}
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
const panel = (...nodes) => append(el("section",undefined,"panel"),...nodes);
const heading = (title, label) => append(el("div",undefined,"panel-head"),el("h2",title),...(label?[el("span",label,"tag")]:[]));
function button(label, run, cls="secondary", disabled=false) {
  const node = el("button",label,cls); node.type="button"; node.disabled=disabled; node.addEventListener("click",run); return node;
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
function navigate(view,focus=true) {
  if(account&&(!account.ready||pendingAnswer))return;
  currentView=view;
  document.querySelectorAll("[data-view]").forEach(b=>b.dataset.view===view?b.setAttribute("aria-current","page"):b.removeAttribute("aria-current"));
  root.replaceChildren();
  if(view==="home") renderHome();
  else if(view==="subjects") renderSubjects();
  else if(view==="diagnostic") startQuiz(diagnostic,"diagnostic");
  else if(view==="plan") renderPlan();
  if(focus)root.focus();
}
function renderHome(){
  const d=score("diagnostic"), p=score("practice"), suggestion=nextConcept(concepts,attempts);
  const copy=append(el("div",undefined,"intro-copy"),el("h1","أهلاً بك في مساحتك الدراسية"),el("p",d.answered<d.total?"ابدأ بتقييم قصير، ثم راجع الدروس التي تحتاجها.":"تابع خطواتك الدراسية وفق نتيجة تقييمك الأولي."));
  const avatar = el("img");avatar.className="avatar";avatar.src="../assets/medstep-ai-avatar.webp";avatar.alt="نُوى";avatar.addEventListener("error",()=>avatar.remove());
  const hero=append(el("section",undefined,"intro"),append(el("div",undefined,"hero-inner"),avatar,copy),button(d.answered<d.total?"ابدأ تحديد المستوى":"تابع مسارك",()=>d.answered<d.total?navigate("diagnostic"):navigate("plan"),"primary"));
  root.append(hero,append(el("div",undefined,"grid"),
    panel(heading("التقييم الأولي"),el("strong",d.answered+" / "+d.total,"stat"),el("p","أسئلة مجاب عنها"),progressBar(d.answered,d.total)),
    panel(heading("التدريب المستقل"),el("strong",p.answered+" / "+p.total,"stat"),el("p","تمارين مجاب عنها"),progressBar(p.answered,p.total))),
    panel(heading("الرياضيات","مراجعة تأسيسية"),...all.map(conceptRow)),
    panel(heading("خطوتك القادمة"),d.answered<d.total?el("p","أكمل التقييم الأولي حتى نحدد الدرس الأنسب."):suggestion?conceptRow(suggestion):el("p","أكملت التقييم الأولي لهذا النموذج. يمكنك التدرب على الدروس بشكل مستقل من المقررات.")));
}
function renderSubjects(){
  root.append(el("h1","المقررات"),panel(heading("الرياضيات","منهاج "+mathCatalog.year),
    el("p","فهرس الكتابين؛ الشرح والتمارين لكل وحدة قيد التجهيز."),
    ...mathCatalog.books.map(book=>panel(heading(book.title),...book.units.map(unit=>
      append(el("div",undefined,"task"),append(el("div"),el("h3",unit.title),el("p","ص "+unit.start+" · "+unit.lessons.length+" دروس")),
        button("عرض الدروس",()=>showCatalogUnit(unit.id))))))),
    panel(heading("مراجعة الأساسيات","عينة تجريبية مستقلة"),el("p","اختبر هذه العينة قبل اكتمال المحتوى المدرسي."),...all.map(conceptRow)));
}
function showCatalogUnit(id){
  const reference=getUnitReference(id);
  if(!reference)return;
  const {book,unit,end}=reference;
  root.replaceChildren(panel(heading(unit.title,book.title),
    el("p","الصفحات "+unit.start+"–"+end+" · فهرس مرجعي لمنهاج "+mathCatalog.year),
    ...unit.lessons.map(lesson=>append(el("div",undefined,"task"),append(el("div"),el("h3",lesson.title),el("p","ص "+lesson.start)),el("span","قيد التجهيز","tag"))),
    ...(unit.activities?[el("p","الأنشطة: ص "+unit.activities)]:[]),
    el("p","تمرينات ومسائل: ص "+unit.exercises),button("عودة للمقررات",()=>navigate("subjects"))));
  root.focus();
}
function renderPlan(){
  const d=score("diagnostic"), next=nextConcept(concepts,attempts);
  root.append(el("h1","مساري الدراسي"));
  if(d.answered<d.total)root.append(panel(heading("أول خطوة"),el("p","أكمل التقييم الأولي لاقتراح الدرس المناسب."),button("متابعة التقييم",()=>navigate("diagnostic"),"primary")));
  else root.append(panel(heading("المهمة المقترحة"),next?conceptRow(next):el("p","لا توجد حاجة مراجعة محددة في التقييم الأولي. تابع التدريب المستقل من المقررات.")));
  root.append(panel(heading("متابعة المفاهيم"),...all.map(conceptRow)),el("p","هذا المسار يعتمد على نتائج العينة فقط؛ ليس خطة كاملة حتى الامتحان.","small"));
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
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.view)));
if(document.documentElement?.hasAttribute("data-school-account"))accountScreen("جارٍ التحقق من حسابك…");
else navigate("home",false);
