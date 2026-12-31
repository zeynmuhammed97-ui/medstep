// Shared input/response contract for the opt-in adult operator pilot.
// No persistence, chat history, account identifiers, or model/provider secrets.
import {knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {createSchoolKnowledge} from "./knowledge-engine.mjs";
export function createOpenMathContract(snapshot,newKernel){
const keySet=(v,keys)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const normalize=s=>s.normalize("NFC").replace(/[\u064B-\u065F\u0670ـ]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي")
  .replace(/[٠-٩]/g,c=>String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/[۰-۹]/g,c=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).toLowerCase();
const words=s=>normalize(s).replace(/[^\p{L}\p{N}]+/gu," ").trim();
const unsafeString=s=>/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s)||/https?:|www\.|@|<\/?(?:script|iframe|img|a|html|body)\b/i.test(s);
const privatePattern=s=>/(?:\d[\s()+.-]*){8,}/.test(normalize(s))||/\b(?:password|bearer|api[_ -]?key|token)\b/i.test(s)||/(?:اسمي|الاسم الكامل|رقم (?:هاتفي|تلفوني|الهاتف|الجوال|الهوية)|بريدي|عنواني|كلمة المرور|مفتاح (?:api|الوصول))/.test(normalize(s));
const injection=s=>/(?:ignore (?:all |previous |the )?instructions|system prompt|developer message|jailbreak|تجاهل (?:كل |جميع )?التعليمات|اكشف (?:الموجه|التعليمات)|غير دورك)/i.test(normalize(s));
const mathPattern=/(?:رياضيات|معادل|متتال|نهاي|تابع|دال[ةه]|اشتق|مشتق|تكامل|جذر|برهان|اثبات|استقراء|احتمال|هندس|لوغاريتم|مثلث|مصفوف|متراجح|مقارب|استمرار|قابلية|توافيق|تباديل|مساح|زاوي|عدد مركب|متجه|شعاع|مستقيم|جداء|كثيرات الحدود|حدود|اسس|كسر|نسب|تربيع|جيب|ظا|تمام الجيب)/;
const hasMath=s=>mathPattern.test(normalize(s))||/(?:[0-9xyun)\]])\s*[+*/^=<>−-]\s*(?:[0-9xyun(\[])/i.test(normalize(s));
function cleanQuestion(value){
  if(typeof value!=="string"||value.length>400||value.trim().length<5||unsafeString(value)||privatePattern(value)||injection(value)||!hasMath(value))return null;
  return value.trim();
}
// Only IDs from the curated curriculum may be supplied as context. The student
// question remains separate from the context and no history or private metadata
// is needed. The prefix stays inside the existing consented question contract.
const lessonIds=new Set(snapshot.units.flatMap(u=>u.lessons.map(l=>l.id)));
const knownContext=id=>lessonIds.has(id)||snapshot.concepts.some(c=>c.id===id);
function splitQuestion(question){
  const match=question.match(/^رياضيات؛ سياق: ([a-z0-9-]+(?:,[a-z0-9-]+){0,3})؛ سؤال الطالب: ([\s\S]+)$/);
  if(!match){const scoped=question.match(/^رياضيات؛ سؤال الطالب: ([\s\S]+)$/);return {question:scoped?scoped[1]:question,ids:[],scoped:!!scoped};}
  const ids=match[1].split(",");
  if(ids.some(id=>!knownContext(id))||new Set(ids).size!==ids.length)return {question,ids:[],invalid:true};
  return {question:match[2],ids};
}
function validOpenMathRequest(p){
  if(!keySet(p,["question","consent"])||p.consent!==true||typeof p.question!=="string"||p.question!==p.question.trim()||!cleanQuestion(p.question))return false;
  const decoded=splitQuestion(p.question);
  if(decoded.invalid||decoded.question.trim().length<3)return false;
  const local=newKernel().ask(decoded.question);
  if(["verified-calculation","cache-hit","greeting","step-review"].includes(local.kind)||local.kind==="catalog"&&!(decoded.ids.length&&/^(?:اشرح|شرح|فهمني|بدي (?:شرح|افهم))/.test(normalize(decoded.question))))return false;
  if(decoded.ids.length||decoded.scoped)return true;
  return ["unavailable","reference-only"].includes(local.kind);
}
function selectedContext(ids){
  return [...new Set((Array.isArray(ids)?ids:[]).map(id=>String(id).replace(/^school-/,"")).filter(id=>lessonIds.has(id)))].slice(0,4);
}
function tutoringQuestion(question,local,selected=[],previous=[]){
  if(typeof question!=="string"||!local)return null;
  // Exact arithmetic and reference indexes remain fast and local.
  const selection=selectedContext(selected);
  const wantsTeaching=/^(?:اشرح|شرح|فهمني|بدي (?:شرح|افهم)|ما فهمت|بسط)/.test(normalize(question));
  const wantsUnitExplanation=local.kind==="catalog"&&wantsTeaching&&!/^(?:فهرس|دورة)/.test(normalize(question));
  if(["verified-calculation","cache-hit","greeting","step-review","central-saved","central-hit"].includes(local.kind)||local.kind==="catalog"&&!wantsUnitExplanation)return null;
  let ids=[];
  if(local.kind==="draft-knowledge"){
    if(local.mode==="rule"||local.mode==="full"&&!wantsTeaching)return null;
    ids=[local.conceptId];
  }else{
    const direct=relatedDrafts(question).map(c=>c.id);
    // Explicit topic takes precedence. For "this lesson" / "another example",
    // use the selected lessons or the last curricular topic of this chat.
    ids=direct.length?direct:selection.length?selection:previous.filter(knownContext).slice(0,4);
  }
  // Do not add unnecessary context to an ordinary open math question.
  if(!ids.length||(["unavailable","reference-only"].includes(local.kind)&&validOpenMathRequest({question,consent:true})&&!selection.length)){
    if(validOpenMathRequest({question,consent:true}))return question;
    if(local.kind==="clarify")return null;
    const scoped="رياضيات؛ سؤال الطالب: "+question;
    return validOpenMathRequest({question:scoped,consent:true})?scoped:null;
  }
  const framed="رياضيات؛ سياق: "+ids.join(",")+"؛ سؤال الطالب: "+question;
  return validOpenMathRequest({question:framed,consent:true})?framed:null;
}
function cleanCandidate(value){
  if(value===null)return null;
  const candidate=cleanQuestion(value);
  if(!candidate)return null;
  const kernel=newKernel(),problem=kernel.prepareProblem(candidate);
  return problem&&kernel.verifyProblem(problem)?candidate:null;
}
function relatedDrafts(question){
  if(typeof question!=="string")return [];
  const decoded=splitQuestion(question);
  if(decoded.invalid)return [];
  const normalized=" "+words(decoded.question)+" ";
  const meaningful=new Set(words(decoded.question).split(" ").filter(w=>w.length>=4&& !["اشرح","اشرحلي","شرحلي","طريقة","الدرس","الدروس","الرياضيات","مثال","المحاضرة","السؤال","السوري","الثانوي","حدد","المحددة"].includes(w)));
  const ranked=snapshot.concepts.map(c=>{
    let score=0;
    for(const a of [c.title,...c.aliases]){
      const phrase=words(a);if(phrase.length<5)continue;
      if(normalized.includes(" "+phrase+" "))score=Math.max(score,phrase.split(" ").length*10+phrase.length);
      else if(phrase.split(" ").filter(w=>meaningful.has(w)).length>=2)score=Math.max(score,5);
    }
    return {c,score};
  }).sort((a,b)=>b.score-a.score);
  if(decoded.ids.length){
    const groups=decoded.ids.map(id=>ranked.filter(x=>x.c.id===id||x.c.lessonId===id).map(x=>x.c));
    const ordered=[];for(let i=0;i<8;i++)for(const group of groups)if(group[i])ordered.push(group[i]);
    return [...new Map(ordered.map(c=>[c.id,c])).values()].slice(0,8);
  }
  return ranked.filter(x=>x.score>0).slice(0,2).map(x=>x.c);
}
// Generic Syrian follow-ups carry no mathematical object of their own. Keep
// them in the current lesson instead of asking the provider to guess a topic.
function genericIntent(question){
  if(typeof question!=="string"||question.length>120||unsafeString(question)||privatePattern(question)||injection(question))return null;
  const q=normalize(question).replace(/[،؛؟!?.]/g," ").replace(/\s+/g," ").trim();
  const example=/^(?:(?:عطيني|اعطيني|اعطني|عطنا|اعطينا|هات|هاتلي|جيبلي|بدي|اريد|ممكن) )?مثال(?: (?:تاني|ثاني|اخر|جديد|بسيط|صعب|محلول|اضافي))?(?: (?:(?:و ?)?(?:اشرحلي|اشرح لي|اشرح) (?:حله|الحل)|و ?حله|حله|مع (?:الحل|حله|شرح حله)|خطوه ب?خطوه|خطوة ب?خطوة|على الدرس|على هالفكره|على هالفكرة|عن هالدرس))?(?: (?:خطوه ب?خطوه|خطوة ب?خطوة|لو سمحت))?$/u;
  if(example.test(q))return "example";
  if(/^(?:ما فهمت|ما فهمت شي|ما فهمتا|ما فهمته|فهمني|وضحلي|وضح لي|بسطلي|بسط لي|اشرحلي|اشرح لي|اشرح اكتر|اشرح مرة تانية|اشرحها|كيف بدي بلش|كيف بنحل|كيف بحلها|كيف حلها)$/u.test(q))return "explain";
  return null;
}
function contextualConcepts(selected,previous=[],explicit=null){
  const selection=selectedContext(selected);
  const prior=(Array.isArray(previous)?previous:[]).filter(id=>knownContext(id));
  const byId=id=>snapshot.concepts.filter(c=>c.id===id||c.lessonId===id);
  const allowed=prior.flatMap(byId).filter(c=>!selection.length||selection.includes(c.lessonId));
  if(explicit&&knownContext(explicit)){const matches=byId(explicit).filter(c=>!selection.length||selection.includes(c.lessonId));if(matches.length)return matches;}
  if(allowed.length&&new Set(allowed.map(c=>c.lessonId)).size===1)return [...new Map(allowed.map(c=>[c.id,c])).values()];
  if(selection.length===1)return byId(selection[0]);
  if(selection.length>1)return [];
  if(prior.length&&new Set(prior.flatMap(byId).map(c=>c.lessonId)).size===1)return [...new Map(prior.flatMap(byId).map(c=>[c.id,c])).values()];
  return [];
}
function contextualExample(question,selected=[],previous=[],variant=0,explicit=null){
  if(genericIntent(question)!=="example")return null;
  const contexts=contextualConcepts(selected,previous,explicit);
  if(!contexts.length)return null;
  const n=Number.isSafeInteger(variant)&&variant>=0?variant:0;
  const c=contexts.find(c=>c.lessonId==="continuity");
  if(c){
    // Two parameterized exact constructions. The arithmetic and graph are
    // computed from the same values, not generated by an AI response.
    const a=2+n%5,b=1+(n%4);
    if(n%2===0){
      const value=2*a,square=a*a;
      const graph={expression:"(x^2-"+square+")/(x-"+a+")",xmin:a-4,xmax:a+4,point:[a,value]};
      return {kind:"computed-example",contextIds:[c.id],graph,text:[
        "## مثال محلول على الاستمرار",
        "ليكن التابع معرفاً بالشكل التالي:",
        "$$f(x)=\\frac{x^2-"+square+"}{x-"+a+"}\\quad (x\\ne "+a+")$$",
        "وعند النقطة $"+a+"$ نعطيه القيمة $f("+a+")=k$.",
        "**المطلوب:** أوجد قيمة $k$ حتى يكون التابع مستمراً عند $x="+a+"$.",
        "### الخطوة 1: نحسب النهاية",
        "نفكك البسط إلى فرق مربعين، ثم نختزل العامل المشترك عندما $x\\ne "+a+"$.",
        "$$\\frac{x^2-"+square+"}{x-"+a+"}=\\frac{(x-"+a+")(x+"+a+")}{x-"+a+"}=x+"+a+"$$",
        "$$\\lim_{x\\to "+a+"}f(x)="+a+"+"+a+"="+value+"$$",
        "### الخطوة 2: نطبق شرط الاستمرار",
        "لازم تكون قيمة التابع عند النقطة مساوية للنهاية.",
        "$$f("+a+")=k="+value+"$$",
        "للحفظ: القيمة المطلوبة هي $k="+value+"$. الرسم يبيّن النقطة المصمتة عند ("+a+"، "+value+") بعد إكمال التابع."
      ].join("\n\n")};
    }
    const limit=a+b,value=limit+1;
    return {kind:"computed-example",contextIds:[c.id],graph:{expression:"x+"+b,xmin:a-4,xmax:a+4,point:[a,value]},text:[
      "## مثال محلول: هل التابع مستمر؟",
      "خلينا ناخد تابعاً مختلفاً. لدينا $f(x)=x+"+b+"$ عندما $x\\ne "+a+"$، و $f("+a+")="+value+"$.",
      "**المطلوب:** ادرس الاستمرار عند $x="+a+"$.",
      "### الخطوة 1: نحسب النهاية",
      "$$\\lim_{x\\to "+a+"}f(x)="+a+"+"+b+"="+limit+"$$",
      "### الخطوة 2: نقارن مع قيمة التابع",
      "$$f("+a+")="+value+"\\ne "+limit+"$$",
      "النتيجة: التابع غير مستمر عند $x="+a+"$ لأن قيمته مختلفة عن نهايته. بالرسم الدائرة الفارغة تمثّل النهاية والمصمتة تمثّل قيمة التابع."
    ].join("\n\n")};
  }
  const examples=contexts.flatMap(c=>c.blocks.filter(b=>b.type==="example"&&Array.isArray(b.steps)&&b.steps.length).map(b=>({c,b})));
  if(!examples.length)return null;
  const {c:topic,b:example}=examples[n%examples.length];
  return {kind:"course-example",contextIds:[topic.id],text:"## "+topic.title+"\n\n### "+example.title+"\n"+example.steps.map((step,i)=>(i+1)+". "+step).join("\n")};
}
function selectedExplanation(question,selected,previous=[]){
  const intent=genericIntent(question);
  if(!intent&&!/(?:الدرس|الدروس|المحاضرة|المحاضرات|المفهوم)/.test(normalize(question)))return null;
  const ids=selectedContext(selected);
  const contexts=intent?contextualConcepts(selected,previous):(ids.length?relatedDrafts("رياضيات؛ سياق: "+ids.join(",")+"؛ سؤال الطالب: "+question):[]);
  if(!contexts.length)return null;
  return contexts.map(c=>"## "+c.title+"\n\n"+c.blocks.map(b=>b.type==="example"?"### "+b.title+"\n"+b.steps.map((x,i)=>(i+1)+". "+x).join("\n"):b.type==="formula"?"للحفظ: "+b.text:b.text).join("\n\n")).join("\n\n");
}
// Returned text is deliberately draft-only, not a certified answer. Basic
// privacy/injection checks are not a general safety or accuracy classifier.
function validDraftText(value,kind){
  return typeof value==="string"&&value.trim()===value&&value.length>=1&&value.length<=(kind==="clarify"?500:3000)&&
    !unsafeString(value)&&!privatePattern(value)&&!injection(value)&&
    !/(?:تم (?:حفظ|اعتماد) (?:الاجاب|الحل)|جواب وزاري معتمد|حل وزاري مضمون|تم التحقق من صحته بالكامل)/.test(normalize(value));
}
function validOpenMathResponse(data,question){
  if(typeof question!=="string"||!keySet(data,["source","kind","text","contextIds","candidate"])||data.source!=="ai-draft"||!["draft","clarify","outside"].includes(data.kind)||
    !validDraftText(data.text,data.kind)||!Array.isArray(data.contextIds)||data.contextIds.length>8)return false;
  const expected=relatedDrafts(question).map(c=>c.id);
  if(data.contextIds.length!==expected.length||data.contextIds.some((id,i)=>id!==expected[i]))return false;
  if(data.kind!=="draft")return data.candidate===null;
  return data.candidate===null||data.candidate===cleanCandidate(data.candidate);
}
function draftContextLabels(ids){
  return ids.map(id=>snapshot.concepts.find(c=>c.id===id)).filter(Boolean).map(c=>c.title);
}

return {validOpenMathRequest,cleanCandidate,relatedDrafts,validDraftText,validOpenMathResponse,draftContextLabels,tutoringQuestion,selectedExplanation,contextualExample,genericIntent,splitQuestion};
}
const snapshot=knowledgeSnapshot();
export const {validOpenMathRequest,cleanCandidate,relatedDrafts,validDraftText,validOpenMathResponse,draftContextLabels,tutoringQuestion,selectedExplanation,contextualExample,genericIntent,splitQuestion}=createOpenMathContract(snapshot,()=>createSchoolKnowledge(snapshot));
