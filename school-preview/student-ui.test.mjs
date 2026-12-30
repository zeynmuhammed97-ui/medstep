import test from "node:test";
import assert from "node:assert/strict";
// Minimal DOM harness for DOM-content and navigation assertions only; not a layout test.
class Element {
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.dataset={};this.style={};this.className="";this.listeners={};this._text="";}
  set textContent(v){this._text=String(v);this.children=[];}
  get textContent(){return this._text + this.children.map(x=>x.textContent).join(" ");}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this._text="";this.children=[...nodes];}
  setAttribute(k,v){this.attributes[k]=v;}
  removeAttribute(k){delete this.attributes[k];}
  addEventListener(k,v){this.listeners[k]=v;}
  click(){if(!this.disabled)this.listeners.click?.();}
  focus(){}
}
const root=new Element("main"), nav=["home","subjects","diagnostic","plan","quizzes","stats","tutor","settings","cards","focus"].map(view=>Object.assign(new Element("button"),{dataset:{view}}));
globalThis.document={createElement:t=>new Element(t),querySelector:s=>s==="#content"?root:null,querySelectorAll:s=>s==="[data-view]"?nav:[]};
const nodes=(element=root)=>[element,...element.children.flatMap(child=>nodes(child))];
const button=(label,element=root)=>nodes(element).find(x=>x.tagName==="button" && x.textContent===label);
const options=()=>nodes().filter(x=>x.className.split(" ").includes("option"));
const opt=i=>options()[i].click();
const text=()=>root.textContent;
test("student experience works through navigation, diagnostic, recommendation and independent practice",async()=>{
  await import("./student.mjs");
  assert.match(text(),/أهلاً بك/);
  nav[1].click();assert.match(text(),/المقررات/);
  assert.match(text(),/2025–2026/);assert.match(text(),/الجزء الأول/);assert.match(text(),/الجزء الثاني/);
  const unitButtons=nodes().filter(x=>x.tagName==="button"&&x.textContent==="عرض الدروس");
  assert.equal(unitButtons.length,14);
  unitButtons[0].click();assert.match(text(),/عموميات عن المتتاليات/);
  assert.match(text(),/البرهان بالتدريج/);assert.match(text(),/مسودة تعليمية للمراجعة/);
  assert.equal(button("ابدأ التدريب المستقل"),undefined);
  button("عودة للمقررات").click();assert.match(text(),/عينة تجريبية مستقلة/);
  nav[0].click();button("ابدأ تحديد المستوى").click();
  for (let [i,choice] of [0,2,0,1].entries()){
    opt(choice);assert.match(text(),/تم تسجيل إجابتك/);assert.doesNotMatch(text(),/إجابة صحيحة/);
    button(i===3?"عرض النتيجة":"السؤال التالي").click();
  }
  assert.match(text(),/2 من 4/);
  assert.match(text(),/مراجعة الإجابات/);
  button("عرض المسار الدراسي").click();
  const firstPanel=root.children[1];
  assert.match(firstPanel.textContent,/حل معادلة من الدرجة الأولى/);
  button("افتح الدرس",firstPanel).click();button("ابدأ التدريب المستقل").click();
  for(let [i,choice] of [0,2].entries()){
    opt(choice);assert.match(text(),/إجابة صحيحة/);
    button(i===1?"عرض النتيجة":"السؤال التالي").click();
  }
  assert.match(text(),/2 من 2/);
  button("عرض المسار الدراسي").click();
  assert.match(root.children[1].textContent,/حساب قيمة تابع/);
  nav[1].click();assert.match(text(),/نجح في تدريب مستقل/);
  assert.doesNotMatch(text(),/ولي الأمر/);
});

test("draft unit navigation, hints survive revisiting, independent evidence and separate scores",async()=>{
  await import("./student.mjs");
  nav[0].click();button("افتح الوحدة الأولى").click();
  let lessons=nodes().filter(x=>x.tagName==="button"&&x.textContent==="ابدأ الدرس");
  assert.equal(lessons.length,2);lessons[0].click();
  assert.match(text(),/المتتالية الحسابية/);
  button("افتح المفهوم").click();assert.match(text(),/مثال: حساب الحدود/);
  button("ابدأ تدريب المفهوم").click();
  button("أحتاج تلميحاً").click();assert.match(text(),/الحد الرابع رتبته 3/);
  button("مراجعة الشرح").click();button("ابدأ تدريب المفهوم").click();
  assert.match(text(),/الحد الرابع رتبته 3/);opt(1);
  assert.match(text(),/لا تُحتسب إجابة مستقلة/);
  button("السؤال التالي").click(); opt(1);
  button("السؤال التالي").click(); opt(2);
  button("نتيجة المفهوم").click();
  assert.match(text(),/3 من 3/);assert.match(text(),/دون تلميح: 2 من 3/);
  button("عودة للدرس").click();button("عودة للوحدة").click();
  lessons=nodes().filter(x=>x.tagName==="button"&&x.textContent==="ابدأ الدرس");
  lessons[1].click();assert.match(text(),/القابلية للقسمة/);
  nav[0].click();assert.match(text(),/3 \/ 22/);
  assert.match(text(),/4 \/ 4/); // existing diagnostic unchanged
  nav[1].click();nodes().filter(x=>x.tagName==="button"&&x.textContent==="عرض الدروس")[1].click();
  assert.match(text(),/قيد التجهيز/);assert.equal(button("ابدأ الدرس"),undefined);
});

test("written practice persists a session draft, awards only confirmed steps and shows unresolved reasoning",async()=>{
  await import("./student.mjs");nav[0].click();button("تدريب المسائل الكتابية").click();
  function fields(){return nodes().filter(x=>["input","textarea"].includes(x.tagName));}
  const write=(index,value)=>{const field=fields()[index];field.value=value;field.listeners.input();};
  button("ابدأ الحل").click();button("سلّم الحل للتصحيح").click();assert.match(text(),/اكتب إجابة واحدة/);
  write(0,"4");write(1,"34");write(2,"100");write(3,"استعملت صيغة الحد العام");
  button("عودة للمسائل").click();button("ابدأ الحل").click();assert.equal(fields()[0].value,"4");
  button("سلّم الحل للتصحيح").click();assert.match(text(),/5 \/ 10/);
  assert.match(text(),/2 درجات بحاجة لمراجعة/);assert.match(text(),/هذه ليست علامة نهائية/);
  assert.match(text(),/إجابتك: استعملت صيغة الحد العام/);assert.match(text(),/غير مطابق/);
  assert.equal(fields().length,0);
  button("عودة للمسائل").click();button("عرض التصحيح").click();assert.match(text(),/5 \/ 10/);
  nav[0].click();assert.match(text(),/المسائل الكتابية: 1 \/ 3/);assert.match(text(),/3 \/ 22/);
});

test("guided tutor recommends remediation, resumes hints, checks a different question without help",async()=>{
  await import("./student.mjs");nav[0].click();button("تدرّب مع نُوى").click();
  assert.match(text(),/خطوتك المقترحة: المتتالية الحسابية/);
  button("ابدأ الجلسة المقترحة").click();
  const fill=value=>{const field=nodes().find(n=>n.tagName==="input");field.value=value;field.listeners.input();};
  assert.match(text(),/u₃ = 6 و u₇ = 18/);
  assert.doesNotMatch(text(),/الفرق بين القيم هو 12/);
  fill("12");button("تحقق من إجابتي").click();assert.match(text(),/تلميح 1/);
  assert.equal(button("اشرح لي الحل"),undefined);
  button("حفظ الجلسة مؤقتاً والعودة").click();button("ابدأ الجلسة المقترحة").click();
  assert.match(text(),/تلميح 1/);
  button("شرح إضافي من نُوى").click();assert.match(text(),/بطاقة شرح محلية/);
  button("أحتاج تلميحاً").click();assert.match(text(),/تلميح 2/);
  fill("3");button("تحقق من إجابتي").click();assert.match(text(),/وصلت للحل بعد المساعدة/);
  button("انتقل للتحقق المستقل").click();assert.match(text(),/u₂ = 4 و u₆ = 20/);
  assert.equal(button("أحتاج تلميحاً"),undefined);assert.equal(button("شرح إضافي من نُوى"),undefined);assert.doesNotMatch(text(),/التدريب الموجّه: صحيح/);
  fill("u8=28");button("تحقق من إجابتي").click();assert.match(text(),/لا أعدها إجابة خاطئة/);
  fill("28");button("تحقق من إجابتي").click();assert.match(text(),/إشارة فهم أولية/);
  assert.match(text(),/التدريب الموجّه: صحيح بعد مساعدة/);
  nav[0].click();assert.match(text(),/جلسات نُوى: 1 \/ 7/);
  assert.match(text(),/المسائل الكتابية: 1 \/ 3/);assert.match(text(),/3 \/ 22/);
});

test("each school page uses the matching existing university UI components, not generic panels alone",async()=>{
  await import("./student.mjs");
  const has=cls=>nodes().some(n=>n.className.split(" ").includes(cls));
  for(const [index,expected] of [[0,["home-minimal","home-minimal-links","home-resume-button"]],[1,["lecture-subject-group","lecture-folder-tile","cards-library-search"]],[3,["smart-planner-hero","smart-plan-card"]],[4,["quiz-landing","quiz-creation-choice","quiz-choice-icon"]],[5,["analytics-hero","analytics-kpis","stats-simple-section"]],[6,["school-tutor-list","lecture-details-row"]],[7,["settings-group","settings-section-card","settings-select-wrap"]],[8,["cards-library-panel","cards-count-pill"]],[9,["school-focus-placeholder","school-empty-state"]]]){
    nav[index].click();for(const cls of expected)assert.ok(has(cls),"missing "+cls);
  }
  nav[0].click();button("افتح الوحدة الأولى").click();assert.ok(has("lecture-details-hero"));
  button("ابدأ الدرس").click();button("افتح المفهوم").click();assert.ok(has("lecture-details-section"));
  nav[0].click();button("تدريب المسائل الكتابية").click();assert.ok(has("quiz-landing"));
  nav[0].click();button("تدرّب مع نُوى").click();button("ابدأ الجلسة المقترحة").click();assert.ok(has("medstep-ai-chat-bubble"));
  nav[0].click();
});

test("authenticated student loads, enrolls, saves only confirmed answers and clears on account switch",async()=>{
  const {connectStudentAccount}=await import("./student.mjs");
  const auth={currentUser:{emailVerified:true,getIdToken:async()=>"token-a"}};
  let listener, fail=true, enrolled=false, saved={}, held,coachCalls=0,coachHeld,memoryCalls=0,openCalls=0,openHeld;
  const {createSchoolKnowledge}=await import("./knowledge-engine.mjs");
  const {knowledgeSnapshot}=await import("./knowledge-catalog.mjs");
  const memoryKernel=createSchoolKnowledge(knowledgeSnapshot());
  const {relatedDrafts}=await import("./open-math-assistant.mjs");
  const openQuestion="المتتالية الحسابية تبدأ من الرتبة 1 وقيمتها 2 وأساسها 3، قديش قيمة الحد الخامس؟";
  const draftReply={source:"ai-draft",kind:"draft",text:"هذه مسودة شرح جديدة غير مؤكدة.",contextIds:relatedDrafts(openQuestion).map(c=>c.id),candidate:"متتالية حسابية: u1=2، r=3، احسب u5"};
  const wait=()=>new Promise(resolve=>setImmediate(resolve));
  const fetcher=async(path,options)=>{
    if(path.endsWith("/state"))return Response.json({enrolled,attempts:{...saved}});
    if(path.endsWith("/enroll")){enrolled=true;return Response.json({enrolled,attempts:{...saved}});}
    const p=JSON.parse(options.body);
    if(path.endsWith("/knowledge-memory")){
      memoryCalls++;assert.deepEqual(Object.keys(p).sort(),p.type==="rational-limit"?["denominator","numerator","point","side","type"]:["first","from","step","to","type"]);
      const checked=memoryKernel.verifyProblem(p);assert.ok(checked);
      if(memoryCalls===3)return Response.json({error:"memory_storage_unavailable"},{status:503});
      return Response.json({...checked,source:memoryCalls===1?"central-saved":"central-hit"});
    }
    if(path.endsWith("/open-math")){
      openCalls++;assert.deepEqual(p,{question:openQuestion,consent:true});
      if(openCalls===2)return new Promise(resolve=>{openHeld=resolve;});
      return Response.json(draftReply);
    }
    if(path.endsWith("/tutor-coach")){
      coachCalls++;assert.deepEqual(Object.keys(p).sort(),["conceptId","reason"]);
      if(coachCalls===1)return Response.json({source:"ai",cardId:"example",grade:10,text:"untrusted"});
      return new Promise(resolve=>{coachHeld=resolve;});
    }
    if(fail){fail=false;return Response.json({error:"unavailable"},{status:503});}
    if(p.questionId==="eq-d2")return new Promise(resolve=>{held=resolve;});
    saved[p.questionId]=p.choice;
    return Response.json({enrolled,attempts:{...saved}});
  };
  connectStudentAccount({auth,subscribe:(_,cb)=>{listener=cb;return ()=>{};},fetcher,tutorAIEnabled:true,knowledgeMemoryEnabled:true,openMathAIEnabled:true});
  await listener(auth.currentUser);
  assert.match(text(),/فعّل المساحة/);
  button("تهيئة مساحة الطالب").click();await wait();
  assert.match(text(),/أهلاً بك/);assert.match(text(),/0 \/ 22/);assert.match(text(),/المسائل الكتابية: 0 \/ 3/);assert.match(text(),/جلسات نُوى: 0 \/ 7/);
  button("تدرّب مع نُوى").click();button("اسأل نُوى — تجربة الذاكرة المركزية").click();
  const memoryField=nodes().find(n=>n.attributes.id==="school-memory-question");
  assert.ok(memoryField);
  memoryField.value="عندي متتالية حسابية فيها u1=2، r=3، قديش u5؟";button("إرسال").click();await wait();
  assert.match(text(),/تم حفظ النتيجة الموثوقة في ذاكرة نُوى المركزية/);
  memoryField.value="متتالية حسابية: u₁=٢، r=٣، احسب u₅";button("إرسال").click();await wait();
  assert.match(text(),/استُرجعت النتيجة الموثوقة من ذاكرة نُوى المركزية/);
  memoryField.value="متتالية حسابية: u1=2، r=-3، احسب u5";button("إرسال").click();await wait();
  assert.match(text(),/تعذّر تأكيد التخزين المركزي/);
  memoryField.value="شو يعني المتتالية الحسابية";button("إرسال").click();await wait();
  assert.equal(memoryCalls,3);
  assert.match(text(),/قيد مراجعة مدرس/);
  memoryField.value="احسب نهاية (x^2-4)/(x-2) عند x=2";button("إرسال").click();await wait();
  assert.equal(memoryCalls,4);assert.match(text(),/النهاية = 4/);assert.match(text(),/ذاكرة نُوى المركزية/);
  memoryField.value="صحح حلي: البسط=x^2-4؛ المقام=x+2؛ النهاية=4";button("إرسال").click();await wait();
  assert.equal(memoryCalls,4);assert.match(text(),/المقام: فيها خطأ/);
  assert.equal(openCalls,0);
  memoryField.value="حل معادلة اسمي طالب";button("إرسال").click();await wait();
  assert.equal(button("إرسال السؤال للمحرك الذكي"),undefined);assert.equal(openCalls,0);
  memoryField.value=openQuestion;button("إرسال").click();await wait();
  assert.equal(openCalls,0);assert.equal(memoryCalls,4);
  assert.match(text(),/رح يُرسل نص هالسؤال فقط/);
  button("إرسال السؤال للمحرك الذكي").click();await wait();
  assert.equal(openCalls,1);assert.equal(memoryCalls,4);
  assert.match(text(),/لم تُتحقق صحتها آلياً أو من مدرس/);
  assert.match(text(),/لم تُحفظ هذه الإجابة في الذاكرة المركزية/);
  button("راجع الصياغة في حقل السؤال").click();
  assert.equal(memoryField.value,draftReply.candidate);assert.equal(memoryCalls,4);
  button("إرسال").click();await wait();
  assert.equal(memoryCalls,5);assert.equal(openCalls,1);assert.match(text(),/= 14/);
  memoryField.value=openQuestion;button("إرسال").click();await wait();
  button("إرسال السؤال للمحرك الذكي").click();await wait();assert.equal(openCalls,2);
  nav[0].click();openHeld(Response.json(draftReply));await wait();
  assert.match(text(),/أهلاً بك/);assert.doesNotMatch(text(),/مسودة شرح جديدة غير مؤكدة/);
  button("تدرّب مع نُوى").click();button("اسأل نُوى — تجربة الذاكرة المركزية").click();
  button("عودة لجلسات نُوى").click();button("ابدأ الجلسة المقترحة").click();
  button("شرح إضافي من نُوى").click();await wait();assert.equal(coachCalls,1);
  assert.match(text(),/اختار النموذج هذه البطاقة/);assert.doesNotMatch(text(),/untrusted/);
  const field=nodes().find(n=>n.tagName==="input");field.value="18";field.listeners.input();
  button("تحقق من إجابتي").click();assert.match(text(),/وصلت للحل بعد المساعدة/);
  button("انتقل للتحقق المستقل").click();assert.equal(button("شرح إضافي من نُوى"),undefined);
  nav[0].click();button("تدرّب مع نُوى").click();
  button("ابدأ جلسة").click();button("شرح إضافي من نُوى").click();await wait();assert.equal(coachCalls,2);
  nav[0].click();coachHeld(Response.json({source:"ai",cardId:"rule"}));await wait();
  assert.match(text(),/أهلاً بك/);assert.doesNotMatch(text(),/اختار النموذج هذه البطاقة/);
  button("ابدأ تحديد المستوى").click();
  opt(1);await wait();
  assert.match(text(),/تعذّر تأكيد حفظ الإجابة/);
  assert.equal(button("السؤال التالي"),undefined);
  opt(1);await wait();
  assert.match(text(),/تم تسجيل إجابتك/);
  button("السؤال التالي").click();
  opt(2);await wait();assert.match(text(),/جارٍ حفظ الإجابة/);
  auth.currentUser=null;await listener(null);
  assert.match(text(),/سجّل الدخول/);
  held(Response.json({enrolled:true,attempts:{"eq-d1":1,"eq-d2":2}}));await wait();
  assert.match(text(),/سجّل الدخول/);assert.doesNotMatch(text(),/السؤال 2/);
});
