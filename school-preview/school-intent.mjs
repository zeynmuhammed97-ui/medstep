// Pure, bounded intent planning shared by the original school frame and tests.
// Local execution handles supported clauses; unresolved clauses stay explicit.
export function createSchoolIntent(){
  const norm=s=>String(s??"").normalize("NFC").replace(/[\u064b-\u065fـ]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[٠-٩]/g,c=>String("٠١٢٣٤٥٦٧٨٩".indexOf(c)));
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
  return {plan,kind,wantsGraph,teachingLookup,execute,executeLocal};
}
