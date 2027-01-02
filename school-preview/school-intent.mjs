// Pure, bounded intent planning shared by the original school frame and tests.
// Local execution handles supported clauses; unresolved clauses stay explicit.
export function createSchoolIntent(curriculumFactory=null){
  const norm=s=>String(s??"").normalize("NFC").replace(/[\u064b-\u065fـ]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)<1776?1632:1776)));
  const safe=s=>typeof s==="string"&&s.length<=1000&&!/(?:https?:|www\.|@|<|>|اسمي|بريدي|هاتفي|كلمه المرور|تجاهل (?:كل |جميع )?التعليمات|ignore .*instructions|\b(?:password|token|api[_ -]?key)\b)/i.test(norm(s))&&!/(?:\d[\s()+.-]*){8,}/.test(norm(s));
  function wantsGraph(s){
    const q=norm(s);
    if(/(?:بدون|بلا|دون|لا تريد|لا بدي|لا تضف|ما بدي|مو لازم|لا تعمل)\s*(?:اي |اى |لي |ال)?(?:رسم|ترسم|منحنى|مخطط|تمثيل)|(?:^|\s)لا ترسم(?:\s|$)/.test(q))return false;
    return /(?:^|[\s،؛])(?:و\s*)?(?:ارسم|ارسمل[يي]|مثل بيانيا|اريد رسم|بدي رسم|عطيني رسم|اعطيني رسم|مع رسم|وضح بالرسم|اشرح بالرسم)(?:$|\s)/.test(q);
  }
  const action=String.raw`(?:[اأ]شرح\s?لي|[اأ]شرح|شرح\s?لي|فهمني|بس[ّ]?ط\s?لي|عطيني|[اأ]عطيني|[اأ]عطني|هات\s?لي|هات|بدي|[اأ]ريد|جهز\s?لي|حل\s?لي|حل|احسب|اوجد|صحح|راجع|لمح|تلميح|اختبرني|ارسم|لخص|قارن|اثبت|برهن)`;
  const boundary=new RegExp(String.raw`(?:[،؛.!؟]\s*|\n+\s*|\s+(?:ثم|وبعدين|بعدين|وبعدها|بعدها|ومن ثم)\s+|\s+و\s*)(?=`+action+String.raw`(?:\s|$))`,"giu");
  function kind(s){
    const q=norm(s).trim();
    if(/^(?:اشرح|شرح|فهمني|بسطلي|بسط لي|بدي (?:شرح|افهم|ادرس)|اريد شرح)/.test(q))return "teach";
    if(/^(?:حل|لمح|تلميح|عطيني تلميح|اعطيني تلميح)/.test(q))return "solve";
    if(/^(?:عطيني|اعطيني|اعطني|هات|بدي|اريد|جهز|تمارين|اختبرني)/.test(q)&&/(?:تمرين|تمارين|اسئله|اسئل|مسائل|اختبار|سؤال)/.test(q))return "practice";
    return "other";
  }
  function plan(s){
    if(!safe(s))return null;
    let parts=s.trim().split(boundary).map(v=>v.trim().replace(/^[،؛.\s]+|[،؛.\s]+$/g,"")).filter(Boolean);
    // "شرح ... مع 5 تمارين" is a common compound request, too.
    parts=parts.flatMap(p=>{if(kind(p)!=="teach")return [p];const m=p.match(/^(.*?)\s+مع\s+((?:(?:\d+|[٠-٩]+|خمس[هة]?|عشر[هة]?|ثلاث[هة]?)\s+)?(?:تمارين|مسائل|أسئلة|اسئلة)(?=\s|$)[\s\S]*)$/u);return m?[m[1],"عطيني "+m[2]]:[p];});
    if(parts.length<2||parts.length>6)return null;
    const clauses=parts.map(text=>({text,kind:kind(text)}));
    if(!clauses.some(c=>c.kind==="practice"||c.kind==="solve"))return null;
    const grade=norm(s).match(/(?:للصف|لصف|الصف)\s+(الحادي عشر|الثاني عشر|التاسع|العاشر|الثامن|السابع|السادس|الخامس)|(?:^|\s)ل(لحادي عشر|لثاني عشر|لعاشر|لتاسع|لثامن|لسابع|لسادس|لخامس)(?:\s|$)/);
    return {clauses,allowGraph:wantsGraph(s),grade:grade?.[1]||(grade?.[2]?"ا"+grade[2]:null)};
  }
  // Strip only explicit grade and presentation qualifiers for the *local*
  // lookup. Do not infer an official textbook or fabricate a source.
  function teachingLookup(text){
    return text.replace(/\s+(?:(?:للصف|لصف|الصف)\s+)?(?:الحادي عشر|الثاني عشر|الثالث الثانوي(?: العلمي)?|العاشر|التاسع|الثامن|السابع|السادس|الخامس|للحادي عشر|للثاني عشر|للعاشر|للتاسع|للثامن|للسابع|للسادس|للخامس)(?=\s|$)/g,"")
      .replace(/\s+(?:بطريقة مبسطة|بأسلوب مبسط|باسلوب مبسط|بشكل مبسط|بطريقة سهلة|ببساطة|بالتفصيل|باختصار|مختصر|لو سمحت)(?=\s|$)/g,"").trim();
  }
  function execute(s,handlers,previous=[]){
    const p=plan(s);if(!p)return null;
    let ids=previous.slice(),completed=[],missing=[],graphs=[];
    for(const clause of p.clauses){
      const fn=handlers[clause.kind];const part=typeof fn==="function"?fn(clause.kind==="teach"?teachingLookup(clause.text):clause.text,ids,{grade:p.grade,original:clause.text}):null;
      if(!part||part.kind==="clarify"||!part.text){missing.push(clause.text);continue;}
      completed.push(part.text);
      if(part.contextIds?.length)ids=part.contextIds.slice(0,4);
      if(p.allowGraph&&part.graph)graphs.push(part.graph);
    }
    return {complete:missing.length===0,contextIds:ids,missing,graphs:graphs.slice(0,2),text:completed.join("\n\n")+(missing.length&&completed.length?"\n\nلم أتمكن من إكمال: "+missing.join("؛ ")+".":"")};
  }
  function executeLocal(s,{knowledge,foundationTutor,practiceTutor,lastGraph=null,lastTopics=[]}){
    if(!knowledge||!foundationTutor||!practiceTutor)return null;
    const teach=(q,ids,meta)=>{
      // A short local draft cannot promise a detailed proof, exact
      // textbook extract or a requested novel pedagogy.
      if(/بالتفصيل|اثبت|أثبت|برهان|حرفيا|صفحة|صفحه|بدون مثال|من الكتاب|بطريقة جديدة|باسلوب جديد|بأسلوب جديد/.test(meta.original))return null;
      const result=knowledge.ask(q),local=foundationTutor.reply(q,result,ids);
      const prepared=local||(["draft-knowledge","draft-comparison","verified-calculation","cache-hit"].includes(result.kind)?{...result,contextIds:result.conceptId?[result.conceptId]:[]}:null);
      if(prepared?.contextIds?.includes("foundation-derivative")&&/درس الاشتقاق|قواعد الاشتقاق/.test(q)){
        const rules=foundationTutor.reply("اشرح قواعد اشتقاق الجداء والخارج والتركيب",{},[]);
        if(rules?.kind==="foundation")return {...prepared,text:prepared.text+"\n\n"+rules.text};
      }
      return prepared;
    };
    return execute(s,{
      teach,practice:(q,ids,meta)=>{
        if(/من (?:الكتاب|الوزارة|دورة|الدورات)|وزارية|وزاريه|امتحان وزاري حقيقي/.test(q))return null;
        return practiceTutor.reply(q,ids,lastGraph,meta.grade);
      },
      solve:(q,ids)=>practiceTutor.reply(q,ids,lastGraph),
      other:(q,ids)=>{const result=knowledge.ask(q);return ["verified-calculation","cache-hit"].includes(result.kind)?{...result,contextIds:ids}:null;}
    },lastTopics);
  }
  // Each frame owns a fresh session. No history, identifiers or raw messages
  // are persisted here. Lesson locators use printed pages (PDF offset +1).
  function bookSession(){
    const names=["","","","","","الخامس","السادس","السابع","الثامن","التاسع","العاشر","الحادي عشر","الثاني عشر"];
    const ordinal="(?:ال)?(?:خامس|سادس|سابع|ثامن|تاسع|عاشر|حادي عشر|ثاني عشر)|1[012]|[5-9]";
    const gradeRE=new RegExp("(?:^|\\s)(?:(?:ب|ل|لل|بال|ال)?صف(?:ي)?\\s*|انا (?:ب|بال)?|لل)("+ordinal+")(?=$|[ ،,؛;:.؟?!])");
    const alone=new RegExp("^("+ordinal+")[.؟!]*$");
    let grade=0,lesson=0,waiting=0,batch=[],round=0,queuedIndexed="";
    let curriculum=typeof curriculumFactory==="function"?curriculumFactory():null;
    // Learning evidence comes only from explicit, locally scored responses.
    const labels=["الجمع","الطرح","الضرب","القسمة","مساحة المستطيل","محيط المستطيل","تحويل الطول","الأعداد العشرية"];
    let learning=[0,0,0,...labels.flatMap(()=>[0,0,0,0])];
    function challenge(skill,seed){
      const a=3+seed%9,b=2+(seed*7)%8;
      return [
        [a+" + "+b,a+b,"اجمع العددين."],
        [a+b+" − "+b,a,"ابدأ بالعدد الأكبر واطرح الثاني."],
        [a+" × "+b,a*b,"استعمل الجمع المتكرر."],
        [a*b+" ÷ "+a,b,"ما العدد الذي إذا ضربته بالمقسوم عليه يعطي المقسوم؟"],
        ["مساحة مستطيل بعداه "+a+" و"+b+" سم، بالسم²",a*b,"اضرب الطول بالعرض."],
        ["محيط مستطيل بعداه "+a+" و"+b+" سم، بالسم",2*(a+b),"ضاعف مجموع الطول والعرض."],
        ["كم سنتيمتراً في "+a+" أمتار؟",a*100,"المتر مئة سنتيمتر."],
        [(a*10+b)+" ÷ 10",(a*10+b)/10,"حرّك الفاصلة منزلة واحدة لليسار."]
      ][skill];
    }
    function diagnostic(q){
      const pos=i=>3+4*i, skills=labels.map((_,i)=>i);
      const due=skills.filter(i=>learning[pos(i)+2]);
      const tries=skills.reduce((n,i)=>n+learning[pos(i)],0);
      const current=learning[0]-1;
      const ask=(i,seed)=>{
        learning[0]=i+1;learning[1]=seed;
        return "تدريب محلي • "+labels[i]+"\n\n"+challenge(i,seed)[0]+"\n\nاكتب الناتج فقط أو قل «تلميح».";
      };
      if(/^(?:شو مستواي|مستواي|شو تقدمي|تقدمي|كيف وضعي|وين ضعفي)$/.test(q)){
        if(!tries)return "ما عندي محاولات مصححة بعد. قل «اختبرني وشوف مستواي».";
        return "تقدير من التدريبات المحلية فقط\n"+skills.filter(i=>learning[pos(i)]).map(i=>{
          const k=pos(i),n=learning[k],c=learning[k+1];
          return labels[i]+" • "+c+" من "+n+" • "+(n<3?"نحتاج محاولات إضافية":c/n>=.8?"جيد":c/n>=.5?"قيد التحسن":"بحاجة لمراجعة")+(learning[k+2]?" • خطأ للمراجعة":"");
        }).join("\n");
      }
      if(/^(?:راجع اخطائي|راجعلي اخطائي|اخطائي|شو اخطائي|رجعلي غلطاتي)$/.test(q)){
        if(!due.length)return "ما في أخطاء معلّقة من التدريبات المصححة.";
        const i=due.sort((a,b)=>learning[pos(a)+2]-learning[pos(b)+2])[0],k=pos(i);
        return "آخر جواب بهالمهارة كان "+(learning[k+3]/1000-5000).toFixed(3).replace(/\.?0+$/,"")+"، خلينا نعيد المحاولة.\n"+ask(i,learning[k+2]-1);
      }
      if(/^(?:اختبرني(?: وشوف مستواي| لتحديد مستواي| بالرياضيات)|حدد مستواي|سؤال تاني|سوال تاني|سؤال ثاني|سوال ثاني|تمرين تاني)$/.test(q)){
        const i=skills.slice().sort((a,b)=>learning[pos(a)]-learning[pos(b)]||a-b)[0];
        learning[2]=(learning[2]+1)%997;
        return ask(i,learning[2]);
      }
      if(current<0)return null;
      const [problem,correct,hint]=challenge(current,learning[1]);
      if(/^(?:تلميح|لمحلي|ساعدني)$/.test(q))return hint;
      if(/^(?:كمل|عيد السؤال|وين وقفنا)$/.test(q))return ask(current,learning[1]);
      if(/^(?:الحل|شو الحل|عطيني الحل|ما بعرف)$/.test(q)){
        learning[0]=0;return hint+" الناتج "+correct+". ما حسبتها محاولة.";
      }
      if(/^(?:الغي الاختبار|وقف الاختبار)$/.test(q)){learning[0]=0;return "وقفنا التدريب.";}
      const m=q.match(/^(?:(?:جوابي|الجواب|الناتج|طلع معي)\s*[=:]?\s*)?(-?\d{1,4}(?:[.٫,]\d{1,3})?)$/);
      if(!m)return null;
      const v=Number(m[1].replace(/[٫,]/,"."));
      if(Math.abs(v)>5000)return "تأكد من العدد واكتبه مرة ثانية.";
      const k=pos(current);
      if(learning[k]<9999){learning[k]++;if(v===correct)learning[k+1]++;}
      if(v===correct){
        if(learning[k+2]===learning[1]+1){learning[k+2]=0;learning[k+3]=0;}
        learning[0]=0;
        return "صحيح، الناتج "+correct+". قل «سؤال تاني» أو «شو مستواي».";
      }
      learning[k+2]=learning[1]+1;learning[k+3]=Math.round((v+5000)*1000);
      return "جرّب مرة تانية. "+hint+"\n"+problem;
    }
    function restoreLearning(values){
      if(!Array.isArray(values)||values.length!==35||!values.every(x=>Number.isInteger(x)&&x>=0&&x<=10000000)||
        values[0]>8||values[1]>996||values[2]>996)return false;
      for(let k=3;k<35;k+=4)if(values[k]>9999||values[k+1]>values[k]||values[k+2]>997)return false;
      learning=values.slice();return true;
    }
    const clearLesson=()=>{lesson=0;batch=[];curriculum?.reset();};
    const fraction=(a,b)=>"\\frac{"+a+"}{"+b+"}";
    const chapters=[
      "",
      "## الصف الخامس • الوحدة الثانية • الكسور (1)\n"+
      "### مقارنة كسرين • ص 54–56\n"+
      "صلاح أكل ثلاثة أرباع قالب حلوى، ومايا أكلت خُمسي قالب بنفس الحجم. مين أكل أكتر؟ ما فينا نقارن عدد القطع لحاله لأن حجم القطعة مختلف.\n"+
      "تخيّل قسّمنا كل قالب إلى 20 قطعة متساوية. كل ربع صار 5 قطع، وكل خُمس صار 4 قطع.\n"+
      "$$\\frac{3}{4}=\\frac{15}{20}$$\n$$\\frac{2}{5}=\\frac{8}{20}$$\n"+
      "صلاح أكل أكتر، لأن 15 قطعة أكبر من 8 قطع من نفس الحجم. هاد معنى توحيد المقامات. منضرب البسط والمقام بنفس العدد حتى تضلّ الكمية نفسها.\n"+
      "بالدوائر في ص 55، تلوين 3 أجزاء من 8 بيعطي نفس المساحة إذا شطرنا كل جزء لنصفين ولونّا 6 من 16. يعني $\\frac{3}{8}=\\frac{6}{16}$.\n"+
      "### ترتيب الكسور • ص 56\n"+
      "بمثال الكتاب، أصغر مضاعف مشترك للمقامات 4 و3 و6 و12 هو 12. بعد التوحيد، البسوط بالترتيب التصاعدي هي 4 و7 و9 و10. منرجع نكتب الكسور الأصلية بهالترتيب.\n"+
      "$$\\frac{1}{3}<\\frac{7}{12}<\\frac{3}{4}<\\frac{5}{6}$$\n"+
      "وصلنا لنهاية ترتيب الكسور. الخطوة التالية تمارين ص 57.",
      "## الصف الخامس • الوحدة الثانية • الكسور (2)\n"+
      "### الكسر العادي والكسر المركّب • ص 58–59\n"+
      "إذا قطّعنا كل قالب لأرباع، فسبعة أرباع بتعطينا قالب كامل وثلاثة أرباع. فينا نكتب الكمية نفسها بطريقتين.\n"+
      "$$\\frac{7}{4}=1\\frac{3}{4}$$\n"+
      "### من كسر عادي إلى مركّب • ص 59\n"+
      "منقسم 9 على 4، بيطلع معنا 2 والباقي 1. منكتب 2 كعدد صحيح، والباقي كبسط، ومنحافظ على المقام.\n"+
      "$$\\frac{9}{4}=2\\frac{1}{4}$$\n"+
      "### بالعكس • ص 60\n"+
      "كل واحد صحيح فيه أربعة أرباع. معنا اثنين صحيحين وربع، يعني ثمانية أرباع وربع إضافي.\n"+
      "$$2\\frac{1}{4}=\\frac{2\\times4+1}{4}=\\frac{9}{4}$$\n"+
      "وصلنا للتحويل بين الشكلين. التالي تمارين ص 60–61."
    ];
    const answers=[
      "",
      "أ) $\\frac{3}{8} > \\frac{4}{11}$ لأن $\\frac{33}{88} > \\frac{32}{88}$.\nب) $\\frac{2}{9} < \\frac{1}{2}$ لأن $\\frac{4}{18} < \\frac{9}{18}$.\nج) $\\frac{5}{7} > \\frac{1}{3}$ لأن $\\frac{15}{21} > \\frac{7}{21}$.\nد) $\\frac{6}{7} > \\frac{7}{9}$ لأن $\\frac{54}{63} > \\frac{49}{63}$.\nهـ) $\\frac{5}{6} < \\frac{11}{12}$ لأن $\\frac{10}{12} < \\frac{11}{12}$.",
      "منوحّد المقامات على 24، فالبسوط بالترتيب التصاعدي 14 و15 و17 و18 و24.\n$$\\frac{7}{12} < \\frac{5}{8} < \\frac{17}{24} < \\frac{3}{4} < \\frac{8}{8}$$",
      "منوحّد المقامات على 12، ومنرتّب البسوط من الأكبر للأصغر، 11 ثم 10 ثم 8 ثم 3.\n$$\\frac{11}{12} > \\frac{5}{6} > \\frac{2}{3} > \\frac{1}{4}$$",
      "المسافتان بالكيلومتر. منوحّد المقام على 35.\n$$\\frac{3}{5}=\\frac{21}{35} < \\frac{25}{35}=\\frac{5}{7}$$\nمنزل رهام أقرب للمدرسة.",
      "منقارن نسبة الإجابات الصحيحة، لأن عدد الأسئلة مختلف. بالجولة الأولى $\\frac{13}{20}=\\frac{65}{100}$ وبالثانية $\\frac{16}{25}=\\frac{64}{100}$. الأداء أفضل بالجولة الأولى بفارق نقطة مئوية.",
      "منحسب الاستهلاك لنفس المسافة. الخزانان متساويان والسيارتان قطعتا 100 كم.\n$$\\frac{13}{40}=\\frac{39}{120} < \\frac{46}{120}=\\frac{23}{60}$$\nالسيارة الأولى أوفر لأنها استهلكت جزءاً أصغر من الخزان."
    ];
    function exercise(i){
      const n=i+2+round;
      if(lesson===2){
        const a=n+1,b=n+2;
        const x=fraction(a*b+1,b),y=a+fraction(1,b);
        return i%2?["اكتب ككسر عادي $"+y+"$","$"+y+"="+x+"$ لأن $"+a+"\\times"+b+"+1="+(a*b+1)+"$."]:
          ["اكتب ككسر مركّب $"+x+"$","$"+x+"="+y+"$ لأن خارج القسمة "+a+" والباقي 1."];
      }
      const x=fraction(n-1,n),y=fraction(n,n+1),z=fraction(1,n+1),d=n*(n+1);
      const sorted=[z,x,y],nums=[n,n*n-1,n*n];
      if(i%3===0){sorted.shift();nums.shift();}
      if(i%3===2){sorted.reverse();nums.reverse();}
      const sign=i%3===2?" > ":" < ";
      return [(i%3===0?"قارن":i%3===1?"رتّب تصاعدياً":"رتّب تنازلياً")+" $"+(i%3?[x,z,y]:i%2?[x,y]:[y,x]).join(", ")+"$",
        "بعد توحيد المقام على "+d+" نرتّب البسوط $"+nums.join(sign)+"$، إذن $"+sorted.join(sign)+"$."];
    }
    function turn(raw){
      if(!safe(raw))return null;
      if(!curriculum&&typeof curriculumFactory==="function")curriculum=curriculumFactory();
      const q=norm(raw).trim().replace(/\s+/g," ");
      const g=q.match(gradeRE)||(!learning[0]&&!curriculum?.inDialogue&&q.match(alone));
      const gradeOnly=g&&/^(انا|طالب|بال|في|من|ابتدائي|بالمدرسه|[ ،.!؟])*$/.test(q.replace(g[0],""));
      if(g){
        const next=Number(g[1])||names.indexOf("ال"+g[1].replace(/^ال/,""));
        if(next!==grade){if(grade){queuedIndexed="";learning.fill(0);}clearLesson();grade=next;}
      }
      if(/^(?:انا )?(?:باي صف|شو صفي|اي صف انا)[؟?]*$/.test(q))return grade?"أنت بالصف "+names[grade]+".":"بأي صف أنت؟";
      const evaluation=diagnostic(q.replace(/[؟?!]+$/,"").replace(/^(?:هلق |طيب )/,""));
      if(evaluation)return evaluation;
      if(/صفحه|اشرح|درس |تمارين|حل السؤال/.test(q))learning[0]=0;
      const part=q.match(/(?:ال)?كسور\s*(?:رقم\s*)?[(（]?\s*(1|2|واحد|اثنين|الاول|الثاني)(?![0-9/])/);
      const page=q.match(/(?:^|\s)(?:ال)?(?:صفحه|ص)\s*[.:]?\s*(\d+)/);
      const bookPage=Number(page?.[1]);
      let requested=part?(/^(1|واحد|الاول)$/.test(part[1])?1:2):0;
      if(gradeOnly&&grade&&queuedIndexed){const queued=queuedIndexed;queuedIndexed="";waiting=0;return turn(queued)??"تمام، صفّك "+names[grade]+". شو الدرس اللي بدك نشتغل عليه؟";}
      if(!grade&&curriculum?.recognizes(raw)){queuedIndexed=raw;waiting=0;return "بأي صف أنت حتى أفتح الكتاب الصحيح؟";}
      // Keep the existing detailed worked examples and their continuation.
      const worked=page&&q.match(/(?:سؤال|سوال|تمرين|تدريب|س)\s*(?:رقم\s*)?(\d+)/);
      const useWorked=grade===5&&bookPage===57&&answers[Number(worked?.[1])]&&
        /حل/.test(q)&&!/(تحقق|شفهي|انطلاقه|تمرينات الوحده)/.test(q);
      if(useWorked)curriculum?.reset?.();
      if(grade&&curriculum&&!useWorked){
        const indexed=curriculum.turn(raw,grade,{standalone:!lesson&&!batch.length,legacyPage:grade===5&&bookPage>=54&&bookPage<=61});
        if(indexed){lesson=0;batch=[];waiting=0;return indexed;}
      }
      if(!grade&&requested){queuedIndexed="";waiting=requested;return "بأي صف أنت حتى نفتح الدرس من كتابك؟";}
      if(gradeOnly){
        if(waiting&&grade===5)requested=waiting;
        else {waiting=0;return "تمام، صفّك "+names[grade]+". شو الدرس اللي بدك نشتغل عليه؟";}
      }
      waiting=0;
      if(grade!==5||wantsGraph(raw))return null;
      if(page){
        const number=q.match(/(?:سؤال|سوال|تمرين|تدريب|س)\s*(?:رقم\s*)?(\d+)/);
        if(bookPage===57&&answers[Number(number?.[1])]){
          lesson=1;batch=[];
          return "## الكسور (1) • ص 57 • التمرين "+Number(number[1])+"\n"+answers[Number(number[1])];
        }
        if(number||/حل|سؤال|تمرين/.test(q)||bookPage<54||bookPage>61)return "ما عندي نص هالطلب مؤكّد من صفحة "+bookPage+" بكتاب الخامس. اكتبلي نص السؤال حتى نحلّه سوا.";
        requested=bookPage<58?1:2;
      }
      if(!requested&&/^(?:(?:بدي |ممكن )?(?:اشرحلي|اشرح لي|شرحلي|اشرح|شرح|فهمني) )?(?:درس )?الكسور(?: من الكتاب)?[.؟!]*$/.test(q.replace(g?.[0]||"","").trim()))requested=1;
      if(requested){curriculum?.reset();lesson=requested;batch=[];}
      if(!lesson)return null;
      const unrelated=/الجذور|القوي|هندسه|اشتقاق|المعادلات|العشريه|جمع الكسور|طرح الكسور|ضرب الكسور|قسمه الكسور/.test(q);
      if(unrelated){clearLesson();return null;}
      const practice=/(تمارين|اسئله|مسائل|اختبرني|امثله|مثال|تمرين)/.test(q);
      if(!requested&&batch.length&&/^(?:حل(?:لي|هم|هن|ها)?|الحل|الحلول|عطيني الحل|اعطيني الحل)(?:$| (?:ال|اخر|رقم|تمرين|[0-9]))/.test(q)&&!/[=+*/]/.test(q)){
        const index=q.match(/(?:تمرين|السؤال|حل)\s*(?:رقم\s*)?(\d+)/)?.[1]||["الاول","الثاني","الثالث","الرابع","الخامس","السادس","السابع","الثامن","التاسع","العاشر"].findIndex(x=>q.includes(x))+1;
        if(index&&!batch[index-1])return "آخر مجموعة فيها "+batch.length+" تمارين. أي رقم بدك؟";
        return batch.map(([p,a],i)=>!index||i+1===Number(index)?"### التمرين "+(i+1)+"\n"+p+"\n"+a:"").filter(Boolean).join("\n");
      }
      if(practice&&!/^(?:حل|اشرحلي حل)/.test(q)){
        const examples=/امثله|مثال/.test(q);
        const count=Number(q.match(/(\d+)\s*(?:تمارين|اسئله|مسائل|امثله|تمرين)/)?.[1])||(/عشر/.test(q)?10:/اربع/.test(q)?4:/ثلاث/.test(q)?3:/خمس/.test(q)?5:/مثال/.test(q)?1:examples?3:5);
        if(count>30)return "خلّينا نقسّمها لمجموعات من 30 تمرين أو أقل.";
        batch=Array.from({length:count},(_,i)=>exercise(i));round++;
        return (requested&&/اشرح|فهمني|شرحلي/.test(q)?chapters[lesson]+"\n":"")+"### "+(examples?"أمثلة محلولة":"تمارين إضافية")+" • الكسور ("+lesson+")\n"+batch.map(([p,a],i)=>(i+1)+". "+p+(examples||/مع الحل/.test(q)?"\n"+a:"")).join("\n");
      }
      if(requested)return chapters[lesson];
      if(/^(كمل|كملي|تابع|التالي|الدرس التالي|كمل الدرس)[.!؟]*$/.test(q)){
        if(lesson===1){lesson=2;batch=[];return chapters[2];}
        return "خلصنا الكسور (2). الدرس التالي الأجزاء العشرية (1) ص 62.";
      }
      if(/^(?:اشرح|فهمني|بدي درس|درس)/.test(q)&&!/الكسور|الكسر|المقام|البسط/.test(q))clearLesson();
      return null;
    }
    // Store only numeric positions. Rebuild practice from its generator, never replay user messages.
    function checkpoint(){
      return grade?[grade,curriculum?.page||0,curriculum?.clarification||0,lesson,round,batch.length]:null;
    }
    function resume(state){
      if(grade||!Array.isArray(state)||state.length!==6||!state.every(n=>Number.isSafeInteger(n)&&n>=0))return false;
      const [g,page,number,part,r,count]=state;
      if(g<5||g>12||part>2||r>10000||count>30||(!page&&number)||
        (part&&(g!==5||page))||(count&&(!part||!r)))return false;
      if(!curriculum&&typeof curriculumFactory==="function")curriculum=curriculumFactory();
      if(page&&!curriculum?.resume?.(g,page,number))return false;
      grade=g;lesson=part;round=r;
      if(count){
        round--;
        batch=Array.from({length:count},(_,i)=>exercise(i));
        round++;
      }
      return true;
    }
    return {turn,checkpoint,resume,restoreLearning,dialogue:(q,h)=>curriculum?.dialogue?.(q,h),material:()=>curriculum?.material?.(),again:q=>curriculum?.again?.(q),learning:()=>learning.slice(),get grade(){return names[grade];},get lesson(){return lesson;},get indexedTopic(){return curriculum?.topic??"";}};
  }
  return {bookSession,plan,kind,wantsGraph,teachingLookup,execute,executeLocal};
}
