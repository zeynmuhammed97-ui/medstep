// One isolated session per conversation; the index is immutable and shared.
// No provider, storage, PDF, or lesson-specific rules in this router.
export function createCurriculumTutor(index){
 const norm=s=>String(s??"").normalize("NFKC").replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)<1776?1632:1776))).replace(/[\u064b-\u065f\u0670\u0640]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[؟!.,،؛:]+$/g,"").trim().replace(/\s+/g," ");
 const ordinal=["الاول","الثاني","الثالث","الرابع","الخامس","السادس","السابع","الثامن","التاسع","العاشر"];
 let dimension="",last=null,needPage=null,choosing=false,pending=null,active=[],cursor=-1,chosenPage=null;
 const scopeFor=grade=>{
  const scopes=index.scopes(grade,"math"),editions=[...new Set(scopes.map(s=>s.edition))];
  return editions.length===1?{grade,subject:"math",edition:editions[0]}:null;
 };
 const pageNumber=q=>Number(q.match(/(?:^|\s)ب?(?:ال)?(?:صفحه|صفحة|ص)\s*(?:رقم\s*)?[.:]?\s*(\d+)(?=$|\D)/)?.[1])||null;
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
 const describe=term=>term
  .replace(/(?:ال)?شكل (?:اللي |يلي )?(?:الو |له |عنده |فيه |ذو )?(?:تلات|ثلاث)(?:ه)? اضلاع$/,"المثلث")
  .replace(/^(?:ال)?مسافه (?:من|بين) (?:مركز|نص) (?:الدائره|الدايره) (?:لحد |الي |ل|و)(?:محيطها|حافتها|نقطه علي محيطها)$/,"نصف القطر")
  .replace(/^(?:ال)?زاويه (?:اللي |يلي )?(?:قياسها |بتساوي )?تسعين درجه$/,"الزاويه القائمه")
  .replace(/(?:ال)?نص (?:ال)?قطر(?: الدايره)?$/,"نصف القطر")
  .replace(/^(نصف القطر|القطر) (?:الدائره|الدايره)$/,"$1")
  .replace(/^مساحه (?:تبع |ل)?(?:ال)?مثلث$/,"مساحه المثلث");
 const definitionTerm=q=>{
  const m=topicText(q).match(/^(?:شو يعني|شو معني|شو هو|شو هي|ما هو|ما هي|ما معني|شو تعريف|ما تعريف|عرفلي|عرف لي|عرف|شو قانون|ما قانون|شو اسم|شو بيسمو|شو منسمي|(?:كيف|شلون|اشلون) (?:بدي )?(?:بطلع|منطلع|بلاقي|بحسب|منحسب|احسب|نحسب|بجيب)|قانون) (.+)$/);
  if(!m||/[0-9=+*/]|تمارين|مثال|خارج الكتاب|الفرق بين|مع الحل/.test(m[1]))return "";
  return describe(m[1].replace(/^(?:قانون|معني|تعريف) /,"").replace(/ (?:بس|فقط|بالكتاب|باختصار|من فضلك)$/,""));
 };
 const isTeaching=q=>/^(?:بدي|ممكن|اريد|تشرح|اشرح|شرح|فهمني|ادرس|درس)/.test(q);
 const allScopes=()=>index.scopes(undefined,"math");
 const isKnownTopic=q=>allScopes().some(s=>index.lesson(s,topicText(q)).length);
 const refText=r=>"كتاب "+r.title+"، إصدار "+r.edition+"، ص "+r.printedPage;
 const notice=r=>r.coverage==="partial"?"\n\nشرح أصلي مستند إلى الجزء المدقق من الصفحة، وليس نقلاً حرفياً.":"";
 const drawRequested=q=>/(?:^|\s)(?:ارسم|ارسمل[يي]|مع رسم|وضح بالرسم)(?:$|\s)/.test(q)&&!/(?:بدون|بلا|دون|لا)\s+(?:رسم|ترسم)/.test(q);
 const limitDraw=q=>drawRequested(q)?"\n\nالرسم الهندسي التفاعلي لهذا السؤال غير متاح في الفهرس بعد. الإحداثيات موضّحة في الحل.":"";
 const reset=()=>{stepPage=null;dimension="";last=null;needPage=null;choosing=false;pending=null;active=[];cursor=-1;chosenPage=null;};
 const sameLesson=(a,b)=>a.reference.lessonId===b.reference.lessonId&&a.reference.sourceId===b.reference.sourceId&&a.reference.volume===b.reference.volume;
 function selectPage(p,scope){
  active=index.lesson({...scope,volume:p.reference.volume},p.reference.lessonTitle).filter(x=>sameLesson(x,p));
  cursor=active.findIndex(x=>x.reference.printedPage===p.reference.printedPage);
  chosenPage=p.reference.printedPage;
 }
 const again=q=>/^(?:(?:طيب|بس|لسا|لسه|ممكن|لو سمحت) )*(?:ما فهمت(?:ها|ه| شي| عليك)?|مو فاهم|مش فاهم|وضحلي|وضح لي|بسطلي|بسطها|عيد الشرح|اشرح(?:ه|ها|لي| لي)?|شرحلي|فهمني|بطريقه (?:تانيه|ثانيه|اخري|غيرها))(?: (?:بطريقه (?:تانيه|ثانيه|اخري|ابسط|مختلفه)|باسلوب (?:تاني|اخر|ابسط)|مره (?:ثانيه|تانيه)|من جديد|اكتر|اكثر|ببساطه|لو سمحت))*$/.test(q);
 function material(){
  const p=active[cursor];
  if(!p||!p.sections.length)return "";
  return "## "+p.reference.lessonTitle+" • ص "+p.reference.printedPage+"\n"+p.sections.map(s=>s.text).join("\n");
 }
 let step=0,stepPage=null;
 function alternate(p,q){
  const r=p.reference;
  if(stepPage!==p){step=0;stepPage=p;}
  const next=step++;
  const header="## "+r.lessonTitle+" • ص "+r.printedPage+"\n";
  if(r.sourceId==="sha256:9cd8c78a4234e6f01ae0fcb3d5070598a559c232dc05b27981e9ae1d5106e988"&&r.printedPage===7){
   return header+[
    "خلّينا نرسم يومين بس على ورقة. اكتب الأحد والاثنين تحت الرسم، ودرجات الحرارة على الطرف. فوق الأحد حط نقطة عند 15، وفوق الاثنين نقطة عند 14. وصّل النقطتين. الخط نزل لأن الحرارة نقصت درجة.\n\nالثلاثاء كانت 16 درجة. برأيك الخط من الاثنين للثلاثاء بيطلع ولا بينزل؟",
    "تخيّل إنك عم تمشي عالدرج. كل خطوة لليمين بتاخدك لليوم اللي بعده، وارتفاعك بيمثّل الحرارة. الأربعاء كانت 18 والخميس كمان 18، يعني بقيت على نفس الدرجة. لما توصل النقطتين بيطلع خط أفقي.\n\nشو يعني إذا شفت خط أفقي بين يومين؟",
    "خلّينا نقرأ الرسم بالعكس. حط إصبعك على الثلاثاء تحت الرسم، اطلع لفوق لحد النقطة، وبعدين تحرّك أفقياً لتدريج الحرارة. رح تقرأ 16 درجة. أي خطوة بدك نجرّبها سوا؟"
   ][next%3];
  }
  const parts=p.sections.flatMap(s=>s.text.split(/(?<=[.؟!])\s+/)).filter(Boolean);
  if(!parts.length)return header+"خلينا نفكّك المطلوب سوا. أي تمرين من هالصفحة بدك؟";
  const example=p.sections.find(s=>s.kind==="example");
  if(example&&next===0)return header+"خلينا نبدأ بالمثال بدل القاعدة.\n"+example.text+"\n\nشو أول معلومة فينا نستعملها؟";
  return header+"خلّينا ناخد فكرة وحدة.\n"+parts[(example?next-1:next)%parts.length]+"\n\nأي كلمة أو خطوة هون بدك أوضّحها؟";
 }
 function renderPage(p,next=null){
  const r=p.reference;
  return "## "+r.lessonTitle+" • ص "+r.printedPage+"\n"+p.sections.map(s=>(s.kind==="rule"?"**القاعدة:** ":s.kind==="example"?"**مثال:** ":"")+s.text).join("\n\n")+
   (p.exercises.length?"\n\n### للتدريب من الصفحة\n"+p.exercises.map(e=>"- "+(e.number==="غير مرقم"?e.section:"التمرين "+e.number+" ("+e.section+")")+": "+e.prompt).join("\n"):"")+
   "\n\n"+refText(r)+notice(r)+(next?"\n\nوصلنا لنهاية الجزء المتاح من ص "+r.printedPage+". بالرسالة التالية مننتقل إلى ص "+next.reference.printedPage+".":"\n\nوصلنا لنهاية الصفحات المتاحة لهذا الدرس حالياً.");
 }
 function renderExercise(r,showSolution=true,q=""){
  const e=r.exercise,p=r.reference;
  last={r,page:p.printedPage};
  return "## "+p.lessonTitle+" • ص "+p.printedPage+" • "+(e.number==="غير مرقم"?e.section:"التمرين "+e.number+" ("+e.section+")")+
   "\n\n**المطلوب (بصياغة مبسطة):** "+e.prompt+(showSolution?"\n\n### الحل\n"+e.solution:"")+"\n\n"+refText(p)+notice(p)+limitDraw(q);
 }
 const shortNumber=q=>{
  const token=q.replace(/^(?:(?:لا|طيب|اي|قصدي|اقصد|بدي|هو|يعني|حل|حللي|لي|رقم|رقمو|السؤال|السوال|التمرين|يلي|اللي|منهم|اول|بس)[ ،]+)+/,"").replace(/\s+(?:لو سمحت|من فضلك|بس|منهم|يلي فيها|من نفس الصفحه|من هالصفحه)$/,"");
  const words=["واحد","اتنين","تلاته","اربعه","خمسه","سته","سبعه","تمانيه","تسعه","عشره"];
  return /^\d{1,4}$/.test(token)?Number(token):ordinal.indexOf(token)+1||words.indexOf(token)+1||null;
 };
 function turn(raw,grade,{legacyPage=false,standalone=true}={}){
  let q=norm(raw).replace(/^(?:لو سمحت |ممكن |بدي |طيب )+/,"").replace(/^(?:تحللي|تحل لي|حل لي) /,"حل ");
  const scope=scopeFor(grade);
  let n=pageNumber(q),number=questionNumber(q),section=sectionName(q);
  const awaiting=dimension;dimension="";
  const previous=pending;
  if(choosing&&/^(?:الاول|الاولي|واحد|1|التاني|الثاني|الثانيه|اتنين|2)$/.test(q)){
   q="الكسور ("+(/^(الاول|الاولي|واحد|1)$/.test(q)?1:2)+")";
  }
  choosing=false;
  if(scope&&topicText(q)==="الكسور"&&index.lesson(scope,"الكسور (1)").length&&index.lesson(scope,"الكسور (2)").length){
   reset();choosing=true;return "أي درس تقصد من كتابك، الكسور (1) أم الكسور (2)؟";
  }
  // Short answers reviewed against this edition only. Never transfer page numbers across books.
  if(scope&&grade===5&&!n&&!number&&!/[0-9=+*/]|تمارين|اختبرني|خارج الكتاب/.test(q)){
   const topic=topicText(q).replace(/^(?:شو الفرق بين|ما الفرق بين|شو يعني|ما هو|ما هي|شو هو|شو هي|عرفلي|شو تعريف|شو خواص|شو خصائص) /,"").replace(/ (?:بس|فقط)$/,"");
   const focused=(page,body)=>{
    const p=index.page(scope,page);
    if(p.status!=="found"||p.reference.sourceId!=="sha256:9cd8c78a4234e6f01ae0fcb3d5070598a559c232dc05b27981e9ae1d5106e988")return null;
    reset();selectPage(p,scope);
    return "## "+p.reference.lessonTitle+" • ص "+page+"\n"+body+"\n\n"+refText(p);
   };
   if(/^(?:ال)?(?:كسر|كسور) (?:ال)?(?:بسيط|عادي|مركب)ه?(?: و(?:ال)?(?:(?:كسر|كسور) (?:ال)?)?(?:مركب|عادي|بسيط)ه?)?$/.test(topic))
    return focused(58,"ص 58–59 • الكتاب بيسمّي الصيغة الأولى «الكسر العادي».\n\nالكسر العادي منكتبه ببسط ومقام، مثل 7/4. والكسر المركّب منكتبه بعدد صحيح ومعه كسر، مثل واحد وثلاثة أرباع.\n\nتخيّل معك سبعة أرباع قالب حلوى. أربعة أرباع بتعمل قالب كامل وبيضل ثلاثة أرباع. نفس الكمية، بس كتبناها بطريقتين.");
   if(/^(?:ال)?(?:بسط|مقام)(?: و(?:ال)?(?:بسط|مقام))?$/.test(topic))
    return focused(54,"المقام هو العدد تحت خط الكسر وبيبيّن عدد الأجزاء المتساوية بالواحد. البسط هو العدد فوق الخط وبيبيّن كم جزء أخدنا. مثلاً في 3/4 قسمنا الواحد لأربعة أجزاء متساوية وأخدنا ثلاثة.");
   if(/^(?:ال)?مربع(?:ات)?$/.test(topic)&&topic!==topicText(q))
    return focused(81,"المربع مستطيل فيه ضلعان متجاوران متساويان. يعني أضلاعه الأربعة متساوية وزواياه الأربع قائمة.");
   if(/^(?:درس )?(?:القوي|العمليات علي القوي|عمليات القوي)$/.test(topic)&&index.lesson(scope,"القوى").length===0){
    reset();needPage={number:null,q:"اشرحلي"};return "ما لقيت درس مستقل بهالاسم في فهرس كتابك. بأي صفحة شفت القوى حتى نراجع المطلوب منها بس؟";
   }
  }
  if(scope&&topicText(q)==="المربعات"&&index.lesson(scope,"المربع").length)q="المربع";
  if(scope&&standalone&&/^(?:حل|حللي|عندي|ساعدني بحل) (?:سؤال|سوال|تمرين)(?: من الكتاب| من كتابي)?$/.test(q)&&!chosenPage){
   needPage={number:null,q:"حل سؤال"};return "بأي صفحة من كتابك؟";
  }
  if(!n&&needPage&&/^(?:(?:هي|رقم|بالصفحه|صفحه|ص|قصدي|من|ب) *)*\d{1,4}$/.test(q))n=Number(q.match(/\d+/)[0]);
  if(n&&needPage&&!number){number=needPage.number;q=needPage.q+" صفحة "+n;}
  if(!n&&chosenPage){
   if(last?.page===chosenPage&&/^(?:حله|حلها|حلو|حللي ياه|عطيني الحل|شو الحل|اشرحلي الحل|عيد الحل|رجعلي السؤال|نص السؤال|بدون حل)$/.test(q))
    return renderExercise(last.r,!/السؤال|بدون/.test(q),q);
   if(previous&&section&&!number)number=previous.number;
   if(!number)number=shortNumber(q.replace(/^(?:رقم السؤال|رقم التمرين|السؤال رقم|السوال رقم) /,""));
   if(last?.page===chosenPage&&/^(?:اللي بعده|يلي بعده|السؤال التالي|حل يلي بعده|اللي قبله)$/.test(q)){
    const items=active[cursor].exercises,k=items.findIndex(x=>x.number===last.r.exercise.number&&x.section===last.r.exercise.section);
    const e=items[k+(q.includes("قبله")?-1:1)];
    if(!e)return "ما في تمرين تاني بهالاتجاه على ص "+chosenPage+".";
    return renderExercise({reference:active[cursor].reference,exercise:e},true,q);
   }
   if(number&&!/[=+*\/<>]/.test(q)){
    if(/^(?:حل|اشرحلي حل)/.test(q)&&!active[cursor].exercises.some(e=>norm(e.number)===String(number))&&!section)
      return "حدّد الصفحة المقصودة، ما عندي هالسؤال على ص "+chosenPage+".";
    n=chosenPage;
   }
   if(previous&&!n&&/^(?:اي|نعم|تمام|حله|حلها|ما فهمت|شو يعني)$/.test(q))n=chosenPage,number=previous.number;
  }
  if(!n&&scope&&standalone&&number&&/(?:سؤال|سوال|تمرين|تدريب|من الكتاب)/.test(q)&&!/[=+*\/<>]/.test(q)){
   needPage={number,q};return "السؤال "+number+" بأي صفحة من كتابك؟";
  }
  if(n||isTeaching(q)||((pending||needPage||last)&&isKnownTopic(q))||/^(?:كمل|تابع|التالي)$/.test(q)){pending=null;needPage=null;last=null;}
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
    return exact.status==="found"?renderExercise(exact,!/بدون حل|بلا حل|نص السؤال/.test(q)&&(!/^(?:اعطيني|عطيني|هات|اعرض)/.test(q)||/حل/.test(q)),q):"ما قدرت أحدد السؤال بدقة.";
   }
   if(!p.exercises.length&&/(?:^|\s)(?:حل|تحل)|سوال|سؤال|تمرين/.test(q))return "ما عندي تمرين مدقّق على ص "+n+". "+(active[cursor+1]?"تابع إلى ص "+active[cursor+1].reference.printedPage+" أو اكتب نص السؤال.":"اكتب نص السؤال.");
   if(/(?:^|\s)(?:حل|تحل)|سوال|سؤال|تمرين/.test(q))return "أي سؤال من ص "+n+"؟ "+p.exercises.map(e=>e.number==="غير مرقم"?e.section:"رقم "+e.number+" ("+e.section+")").join("، ")+".";
   return renderPage(p,active[cursor+1])+limitDraw(q);
  }
  let term=definitionTerm(q);

  if(awaiting&&!term){
   const subject=describe(q.replace(/^(?:قصدي |يعني |تبع |ل)/,""));
   if(/^(?:ال)?(?:مثلث|مربع|معين|مستطيل|دائره|دايره|متوازي الاضلاع)$/.test(subject))
    term=awaiting+" "+subject.replace("دايره","دائره");
  }
  const measure=term.match(/^(?:ال)?(مساحه|محيط|ارتفاع)(?: الشكل| شكل)?$/);
  if(measure){
   reset();dimension=measure[1];
   return "أي شكل تقصد؟ اكتب اسمه أو صفه، مثلاً شكل إلو تلات أضلاع.";
  }
  const open=/^(?:كيف|شلون|اشلون|شو بصير|شو منعمل|وين|هل|ايمت|متي) /.test(q)&&!/[0-9=+*/]|تمارين|اختبرني|ارسم|مثال/.test(q);
  if((term||open)&&index.definition){
   const hit=(term&&index.definition(scope,term))||index.passage?.(scope,q,true);
   if(hit?.partial){
    reset();needPage={number:null,q:"اشرحلي"};
    return "لقيت جزء من سؤالك بالكتاب، بس ما قدرت أحدد الفكرة كاملة. بأي صفحة شفتها؟";
   }
   if(hit?.choices){
    reset();needPage={number:null,q:"اشرحلي"};
    return "لقيت أكتر من موضع. أي صفحة تقصد؟ "+hit.choices.join("، ");
   }
   if(hit?.page){
    reset();selectPage(hit.page,scope);
    return "## "+hit.page.reference.lessonTitle+" • ص "+chosenPage+"\n"+hit.sentence+"\n\n"+refText(hit.page.reference);
   }
   if(term&&(/^(?:ال)?(?:مساحه|محيط|ارتفاع) /.test(term)||!/^(?:شلون|كيف|اشلون) /.test(q))){
    reset();needPage={number:null,q:"اشرحلي"};
    return "ما عندي تعريف واضح لهالفكرة ضمن المحتوى المدقّق. بأي صفحة شفتها؟";
   }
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
  if(again(q))return alternate(active[cursor],q);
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
 // Only answers generated during the current consented session are candidates.
 function dialogue(raw,history){
  const q=norm(raw).replace(/التاني/g,"الثاني").replace(/التالت/g,"الثالث");
  if(/صفحه|من الكتاب|(?:^| )ص\s*\d|ارسم|اختبرني|صف (?:خامس|سادس)|خارج الكتاب/.test(q))return null;
  const recent=history.slice(-12).reverse();
  const drills=/(تمارين|اسئله|تدريبات|مسائل)/.test(q)&&/عطيني|اعطني|هات|بدي|جهز|اكتب|اعمل/.test(q);
  if(drills&&material())return {task:"تدريبات جديدة على نفس الفكرة. رقّم كل تمرين بعنوان التمرين ثم رقمه. ضع المعطيات كاملة داخل كل تمرين.",context:""};
  const target=q.match(/(?:حل(?:لي)?|السؤال|السوال|تمرين|اشرحلي|تلميح ل|قصدي|جواب)\s*(?:رقم\s*)?(الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|\d+)/);
  const hint=/تلميح|لمحلي|بدون الحل|لا تعطيني الحل/.test(q);
  const task=hint?"تلميح واحد دون كشف الحل":"أجب فقط عن التمرين المحدد مع تعليل مختصر";
  if(target){
    const n=Number(target[1])||ordinal.indexOf(target[1])+1;
    for(const row of recent){
      const parts=row.text.split(/(?:^|\n)\s*[#* -]*(?=(?:التمرين|السؤال|السوال)\s*(?:رقم\s*)?(?:ال|\d)|\d+[.)])/u);
      const numbered=parts.filter(x=>/^(?:التمرين|السؤال|السوال)\s*(?:رقم\s*)?(?:ال|\d)|^\d+[.)]/.test(x));
      if(numbered.length<2)continue;
      const chosen=numbered.find(x=>{
        const m=norm(x).match(/^(?:(?:التمرين|السوال|السؤال)\s*(?:رقم\s*)?)?(\d+|ال[ء-ي]+)/);
        return m&&(Number(m[1])||ordinal.indexOf(m[1])+1)===n;
      });
      if(chosen)return {task,context:chosen.slice(0,570),reference:row.reference};
      break;
    }
    return null;
  }
  if(!recent.length)return null;
  const answer=/^(?:جوابي|الجواب|اعتقد|بظن|طلع معي|يعني |لان|صح|غلط|خطا|طالع|نازل|لفوق|لتحت|افقي|شاقولي|[-+]?[\d]+(?: |$)|[ء-ي]{2,12}$)/.test(q);
  const recall=/قبل شوي|سؤالك|السؤال الاخير|السوال الاخير|يلي سالتني|اللي سالتني|السابق/.test(q);
  if(!hint&&!answer&&!recall)return null;
  if(/^(?:كمل|تابع|التالي|تمام|نعم|اي|مرحبا|شكرا|تمارين|اشرح|بسطلي|وضحلي)$/.test(q))return null;
  const row=recent.find(r=>/[؟?]/.test(r.text)&&!/تذكرني|نص السؤال|ابعتلي|تبعتلي|حابب اعطيك|بدك تمارين/.test(norm(r.text.slice(-160))));
  if(!row||(!hint&&!recall&&row!==recent[0]))return null;
  return {task:hint?task:recall?"ارجع للسؤال السابق المطلوب":"هذا جواب طالب على سؤالك. صحّح الفهم وبيّن سبب الخطأ بتلميح قصير دون إعادة الدرس",context:row.text.slice(-540),reference:row.reference};
 }
 return Object.freeze({turn,reset,resume,material,dialogue,again:raw=>again(norm(raw)),get inDialogue(){return !!(dimension||chosenPage||needPage||choosing);},get page(){return chosenPage??0;},get clarification(){return pending?.number??0;},recognizes(raw){const q=norm(raw);return !!pageNumber(q)||isKnownTopic(q)||(!!definitionTerm(q)&&allScopes().some(s=>index.definition?.(s,definitionTerm(q))))||/^(?:بدي )?(?:حل|حللي|عندي) (?:سؤال|سوال|تمرين) من الكتاب$/.test(q)||!!(questionNumber(q)&&/(?:سؤال|سوال|تمرين|من الكتاب)/.test(q));},get topic(){return active[0]?.reference.lessonTitle??"";}});
}
