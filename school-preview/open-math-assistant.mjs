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
function validOpenMathRequest(p){
  if(!keySet(p,["question","consent"])||p.consent!==true||typeof p.question!=="string"||p.question!==p.question.trim()||!cleanQuestion(p.question))return false;
  // Independently enforce local-first: known exact calculation/teaching never
  // consumes model quota even if called directly rather than from the screen.
  return ["unavailable","reference-only"].includes(newKernel().ask(p.question).kind);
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
  const normalized=" "+words(question)+" ";
  return snapshot.concepts.map(c=>{
    let score=0;
    for(const a of [c.title,...c.aliases]){
      const phrase=words(a);if(phrase.length<5)continue;
      if(normalized.includes(" "+phrase+" "))score=Math.max(score,phrase.split(" ").length*10+phrase.length);
    }
    return {c,score};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.c.id.localeCompare(b.c.id)).slice(0,2).map(x=>x.c);
}
// Returned text is deliberately draft-only, not a certified answer. Basic
// privacy/injection checks are not a general safety or accuracy classifier.
function validDraftText(value,kind){
  return typeof value==="string"&&value.trim()===value&&value.length>=1&&value.length<=(kind==="clarify"?500:1800)&&
    !unsafeString(value)&&!privatePattern(value)&&!injection(value)&&
    !/(?:تم (?:حفظ|اعتماد) (?:الاجاب|الحل)|جواب وزاري معتمد|حل وزاري مضمون|تم التحقق من صحته بالكامل)/.test(normalize(value));
}
function validOpenMathResponse(data,question){
  if(typeof question!=="string"||!keySet(data,["source","kind","text","contextIds","candidate"])||data.source!=="ai-draft"||!["draft","clarify","outside"].includes(data.kind)||
    !validDraftText(data.text,data.kind)||!Array.isArray(data.contextIds)||data.contextIds.length>2)return false;
  const expected=relatedDrafts(question).map(c=>c.id);
  if(data.contextIds.length!==expected.length||data.contextIds.some((id,i)=>id!==expected[i]))return false;
  if(data.kind!=="draft")return data.candidate===null;
  return data.candidate===null||data.candidate===cleanCandidate(data.candidate);
}
function draftContextLabels(ids){
  return ids.map(id=>snapshot.concepts.find(c=>c.id===id)).filter(Boolean).map(c=>c.title);
}

return {validOpenMathRequest,cleanCandidate,relatedDrafts,validDraftText,validOpenMathResponse,draftContextLabels};
}
const snapshot=knowledgeSnapshot();
export const {validOpenMathRequest,cleanCandidate,relatedDrafts,validDraftText,validOpenMathResponse,draftContextLabels}=createOpenMathContract(snapshot,()=>createSchoolKnowledge(snapshot));
