// One isolated session per conversation; the index is immutable and shared.
// No provider, storage, PDF, or lesson-specific rules in this router.
export function createCurriculumTutor(index){
 const norm=s=>String(s??"").normalize("NFKC").replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)<1776?1632:1776))).replace(/[\u064b-\u065f\u0670\u0640]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[؟!.,،؛:]+$/g,"").trim().replace(/\s+/g," ");
 const ordinal=["الاول","الثاني","الثالث","الرابع","الخامس","السادس","السابع","الثامن","التاسع","العاشر"];
 let pending=null,active=[],cursor=-1,chosenPage=null;
 const scopeFor=grade=>{
  const scopes=index.scopes(grade,"math"),editions=[...new Set(scopes.map(s=>s.edition))];
  return editions.length===1?{grade,subject:"math",edition:editions[0]}:null;
 };
 const pageNumber=q=>Number(q.match(/(?:^|\s)ب?(?:ال)?(?:صفحه|ص)\s*[.:]?\s*(\d+)(?=$|\D)/)?.[1])||null;
 const questionNumber=q=>{
  const m=q.match(/(?:^|\s)(?:ال)?(?:سوال|سؤال|تمرين|تدريب|س)\s*[.:]?\s*(?:رقم\s*)?(\d+|الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر)(?=$|\s|[،؟.!])/)
   ||q.match(/^(?:حل(?:لي| لي)?|اشرحلي حل)\s+(?:رقم\s*)?(\d+|الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر)(?=$|\s|[،؟.!])/);
  return m?(Number(m[1])||ordinal.indexOf(m[1])+1):null;
 };
 const sectionName=q=>q.includes("تمرينات الوحده")?"تمرينات الوحدة":q.includes("تعبير شفهي")?"تعبير شفهي":q.includes("تحقق من فهمك")?"تحقق من فهمك":q.includes("انطلاقه نشطه")?"انطلاقة نشطة":/(?:^|\s)ا?تدرب(?:$|\s)/.test(q)?"تدرب":undefined;
 // Strip explicit grade introductions/qualifiers before exact lesson lookup.
 // Keep punctuation handling local to the lesson name, not exercise text.
 const topicText=q=>norm(q
  .replace(/(?:^|[\s،,؛;:.!?؟])(?:(?:انا\s+)?(?:ب|ل|لل|بال|ال)?صف(?:ي)?\s*|انا\s+(?:ب|بال)?|لل)(?:ال)?(?:خامس|سادس|سابع|ثامن|تاسع|عاشر|حادي عشر|ثاني عشر|1[012]|[5-9])(?=$|[\s،,؛;:.!?؟])/g," ")
  .replace(/^[\s،,؛;:.!?؟]+|[\s،,؛;:.!?؟]+$/g,"")
  .replace(/^(?:(?:بدي|ممكن|اريد)\s+)?(?:(?:تشرحلي|تشرح لي|اشرحلي|اشرح لي|اشرح|شرحلي|شرح|فهمني|ادرس)\s+)?(?:درس\s+)?/,"")
  .replace(/\s+(?:من الكتاب|بالكتاب|كامل(?:ا)?|بالكامل|بطريقه مبسطه|ببساطه|لو سمحت)(?=$|\s)/g,""));
 const isTeaching=q=>/^(?:بدي|ممكن|اريد|تشرح|اشرح|شرح|فهمني|ادرس|درس)/.test(q);
 const allScopes=()=>index.scopes(undefined,"math");
 const isKnownTopic=q=>allScopes().some(s=>index.lesson(s,topicText(q)).length);
 const refText=r=>"كتاب "+r.title+"، إصدار "+r.edition+"، ص "+r.printedPage;
 const notice=r=>r.coverage==="partial"?"\n\nشرح أصلي مستند إلى الجزء المدقق من الصفحة، وليس نقلاً حرفياً.":"";
 const drawRequested=q=>/(?:^|\s)(?:ارسم|ارسمل[يي]|مع رسم|وضح بالرسم)(?:$|\s)/.test(q)&&!/(?:بدون|بلا|دون|لا)\s+(?:رسم|ترسم)/.test(q);
 const limitDraw=q=>drawRequested(q)?"\n\nالرسم الهندسي التفاعلي لهذا السؤال غير متاح في الفهرس بعد. الإحداثيات موضّحة في الحل.":"";
 const reset=()=>{pending=null;active=[];cursor=-1;chosenPage=null;};
 const sameLesson=(a,b)=>a.reference.lessonId===b.reference.lessonId&&a.reference.sourceId===b.reference.sourceId&&a.reference.volume===b.reference.volume;
 function selectPage(p,scope){
  active=index.lesson({...scope,volume:p.reference.volume},p.reference.lessonTitle).filter(x=>sameLesson(x,p));
  cursor=active.findIndex(x=>x.reference.printedPage===p.reference.printedPage);
  chosenPage=p.reference.printedPage;
 }
 function renderPage(p,next=null){
  const r=p.reference;
  return "## "+r.lessonTitle+" • ص "+r.printedPage+"\n"+p.sections.map(s=>(s.kind==="rule"?"**القاعدة:** ":s.kind==="example"?"**مثال:** ":"")+s.text).join("\n\n")+
   (p.exercises.length?"\n\n### للتدريب من الصفحة\n"+p.exercises.map(e=>"- "+(e.number==="غير مرقم"?e.section:"التمرين "+e.number+" ("+e.section+")")+": "+e.prompt).join("\n"):"")+
   "\n\n"+refText(r)+notice(r)+(next?"\n\nوصلنا لنهاية الجزء المتاح من ص "+r.printedPage+". بالرسالة التالية مننتقل إلى ص "+next.reference.printedPage+".":"\n\nوصلنا لنهاية الصفحات المتاحة لهذا الدرس حالياً.");
 }
 function renderExercise(r,showSolution=true,q=""){
  const e=r.exercise,p=r.reference;
  return "## "+p.lessonTitle+" • ص "+p.printedPage+" • "+(e.number==="غير مرقم"?e.section:"التمرين "+e.number+" ("+e.section+")")+
   "\n\n**المطلوب (بصياغة مبسطة):** "+e.prompt+(showSolution?"\n\n### الحل\n"+e.solution:"")+"\n\n"+refText(p)+notice(p)+limitDraw(q);
 }
 function turn(raw,grade,{legacyPage=false}={}){
  const q=norm(raw),n=pageNumber(q),number=questionNumber(q),section=sectionName(q),scope=scopeFor(grade);
  const previous=pending;pending=null;
  if(previous&&previous.grade===grade&&section&&!n&&!number&&(q===norm(section)||q==="اتدرب"))
   return turn("حل السؤال "+previous.number+" صفحة "+previous.page+" "+section,grade);
  if(!scope){reset();if((n||isKnownTopic(q))&&index.scopes(grade,"math").length)return "في أكثر من إصدار متاح لكتاب صفّك. حدّد إصدار الكتاب قبل الاسترجاع.";if(n)return "ما عندي صفحة "+n+" مؤكّدة للصف اللي اخترته. اكتب نص السؤال حتى نحلّه سوا.";if(isKnownTopic(q))return "ما عندي هالدرس مؤكّد من كتاب صفّك حالياً. إذا بدك شرح عام قلّي بدون تحديد الكتاب.";return null;}
  if(n){
   const p=index.page(scope,n);
   if(p.status==="not-found"){if(legacyPage){reset();return null;}reset();return "ما عندي صفحة "+n+" مدققة من كتاب صفّك حالياً. اكتبلي نص السؤال حتى نحلّه سوا.";}
   if(p.status==="ambiguous")return "في أكثر من جزء فيه صفحة "+n+". حدّد الجزء قبل الحل.";
   selectPage(p,scope);
   if(number||section){
    const items=p.exercises.filter(e=>(!number||norm(e.number)===String(number))&&(!section||norm(e.section)===norm(section)));
    if(number&&items.length>1){
     pending={grade,page:n,number};
     return "السؤال "+number+" مكرر في ص "+n+". أي قسم تقصد؟ "+items.map(e=>e.section).join(" أم ")+"؟";
    }
    if(items.length!==1)return items.length?"أي سؤال من هالقسم بدك؟ حدّد رقمه.":"ما عندي هالسؤال مؤكّد من ص "+n+". اكتبلي نصّه حتى نحلّه سوا.";
    const exact=index.exercise({...scope,volume:p.reference.volume},n,items[0].number,items[0].section);
    return exact.status==="found"?renderExercise(exact,!/^(?:اعطيني|عطيني|هات|اعرض)/.test(q)||/حل/.test(q),q):"ما قدرت أحدد السؤال بدقة.";
   }
   if(!p.exercises.length&&/حل|سوال|تمرين/.test(q))return "ما عندي تمرين مدقّق على ص "+n+". "+(active[cursor+1]?"تابع إلى ص "+active[cursor+1].reference.printedPage+" أو اكتب نص السؤال.":"اكتب نص السؤال.");
   if(/حل|سوال|تمرين/.test(q))return "أي سؤال من ص "+n+"؟ "+p.exercises.map(e=>e.number==="غير مرقم"?e.section:"رقم "+e.number+" ("+e.section+")").join("، ")+".";
   return renderPage(p,active[cursor+1])+limitDraw(q);
  }
  const topic=topicText(q),matches=topic?index.lesson(scope,topic):[];
  if(matches.length){
   if(matches.some(x=>!sameLesson(x,matches[0])))return "في أكثر من درس مطابق لهالاسم. حدّد الجزء أو رقم الصفحة.";
   active=matches;cursor=0;chosenPage=matches[0].reference.printedPage;
   if(/كامل|بالكامل/.test(q)){cursor=matches.length-1;chosenPage=matches[cursor].reference.printedPage;return matches.map((p,i)=>renderPage(p,matches[i+1])).join("\n\n---\n\n")+limitDraw(q);}
   return renderPage(matches[0],matches[1])+limitDraw(q);
  }
  if(/^(?:كيف|شلون|شو طريقه|بدي افهم|قديش|اشلون) /.test(q)&&!/[0-9=+*/]|تمارين|اختبار|ارسم/.test(q)){
   const match=index.related?.(scope,q);
   if(match){
    selectPage(match,scope);
    return "أقرب شرح من كتابك\n"+renderPage(match,active[cursor+1]);
   }
  }
  if(!active.length)return null;
  if(/^(?:وين وقفنا|لوين وصلنا|كمل من وين وقفنا|رجعني للدرس)$/.test(q))return renderPage(active[cursor],active[cursor+1]);
  if(drawRequested(q)&&/^(?:ارسم|ارسمل[يي]) (?:الشكل|الرسم|الشبكه|المستطيل|النقاط)(?:$|\s)/.test(q))return "لسه ما عندي أداة لرسم هالشكل الهندسي التفاعلي."+limitDraw(q);
  if(/^(?:كمل|كملي|تابع|التالي|كمل الدرس|الفقرة التالية|الصفحه التاليه)$/.test(q)){
   if(cursor+1>=active.length)return "خلصنا الجزء المدقق من درس "+active[0].reference.lessonTitle+". ما عندي تكملة معتمدة حالياً.";
   cursor++;chosenPage=active[cursor].reference.printedPage;return renderPage(active[cursor],active[cursor+1]);
  }
  if(/^(?:ما فهمت|ما فهمت شي|وضحلي|وضح لي|اشرحها|اشرح مرة تانية|اشرح مره تانيه|بسطلي)$/.test(q))return renderPage(active[Math.max(0,cursor)],active[cursor+1]);
  if(/(?:تمارين|اسئله|مسائل|تمرين)(?: .*?)? من (?:الكتاب|الدرس)|(?:تمارين|اسئله) الكتاب/.test(q)){
   return "## التمارين المتاحة من "+active[0].reference.lessonTitle+"\n"+active.flatMap(p=>p.exercises.map(e=>"- ص "+p.reference.printedPage+" • "+(e.number==="غير مرقم"?e.section:"التمرين "+e.number)+": "+e.prompt)).join("\n")+"\n\nقلّي رقم الصفحة ورقم السؤال لنحلّه. هاي التمارين المدققة المتاحة، وليست بالضرورة كل تمارين الدرس.";
  }
  if(number&&/^(?:حل|اشرحلي حل)/.test(q)&&!/[=+*\/<>]/.test(q)){
   const p=active.find(x=>x.reference.printedPage===chosenPage);
   if(p){const exact=index.exercise({...scope,volume:p.reference.volume},chosenPage,number,section);if(exact.status==="found")return renderExercise(exact,true,q);}
   return "حدّد الصفحة مع رقم السؤال حتى ما نخلط بين تمارين الدرس.";
  }
  // An unrelated new explicitly named topic must not inherit this book context.
  if(isTeaching(q)&&/درس |اشرحلي |اشرح |شرحلي |فهمني /.test(q)&&!/(?:هالدرس|هالفكره|اكتر|اكثر|مره تانيه|الحل|حله|مثال)/.test(q))reset();
  return null;
 }
 function resume(grade,page,number){
  const scope=scopeFor(grade);
  if(!scope)return false;
  const p=index.page(scope,page);
  if(p.status!=="found")return false;
  if(number&&index.exercise(scope,page,number).status!=="ambiguous")return false;
  reset();selectPage(p,scope);
  if(number)pending={grade,page,number};
  return true;
 }
 return Object.freeze({turn,reset,resume,get page(){return chosenPage??0;},get clarification(){return pending?.number??0;},recognizes(raw){const q=norm(raw);return !!pageNumber(q)||isKnownTopic(q);},get topic(){return active[0]?.reference.lessonTitle??"";}});
}
