import {compareStructuredMath} from "./structured-math.mjs";
// Original practice rubrics; marks are internal, not an official exam or teacher certification.
// Criteria are independent unless explicitly stated. Written reasoning is never auto-certified.
const math=(id,label,marks,expected,feedback,variable=null)=>({id,label,marks,type:"math",expected,feedback,variable});
const review=(id,label,marks,feedback)=>({id,label,marks,type:"review",feedback});
export const writtenProblems=[
  {id:"written-arithmetic",lessonId:"sequence-basics",conceptId:"sequence-arithmetic",title:"متتالية حسابية",prompt:"متتالية حسابية تحقق u₂ = 10 و u₅ = 22. احسب الأساس r، ثم الحد u₈، ثم مجموع الحدود من u₂ إلى u₈ مع توضيح طريقة الحل.",criteria:[
    math("r","قيمة الأساس r",2,"4","r = (22 − 10)/(5 − 2) = 4."),
    math("term","قيمة u₈",3,"34","u₈ = 10 + (8 − 2) × 4 = 34."),
    math("sum","مجموع الحدود المطلوبة",3,"154","عدد الحدود سبعة؛ المجموع 7(10 + 34)/2 = 154."),
    review("method","اكتب العلاقات الرياضية وطريقة التعويض التي استخدمتها",2,"تُراجع صحة العلاقات وعدّ الحدود ومنطق الانتقال بينها.")
  ]},
  {id:"written-geometric",lessonId:"sequence-basics",conceptId:"sequence-geometric",title:"متتالية هندسية",prompt:"متتالية هندسية تبدأ عند الرتبة 1، فيها u₁ = 16 و u₂ = 8. احسب الأساس q والحد u₅ ومجموع أول خمسة حدود، ثم وضّح طريقة حسابك.",criteria:[
    math("q","قيمة الأساس q",2,"1/2","q = 8/16 = 1/2."),
    math("term","قيمة u₅",3,"1","u₅ = 16 × (1/2)^4 = 1."),
    math("sum","مجموع أول خمسة حدود",3,"31","16 + 8 + 4 + 2 + 1 = 31."),
    review("method","اكتب العلاقات والحساب أو طريقة جمع الحدود",2,"تُراجع رتبة الأس والطريقة الصحيحة؛ الجمع المباشر مقبول أيضاً.")
  ]},
  {id:"written-induction",lessonId:"induction",conceptId:"induction-divisibility",title:"برهان بالتدريج",prompt:"أثبت بالتدريج أن 7ⁿ − 1 يقبل القسمة على 6 لكل n ≥ 0. عند فرض 7ᵏ − 1 = 6m حيث m عدد صحيح، اكتب خطوات البرهان.",criteria:[
    math("base","قيمة المقدار عند n = 0",2,"0","7⁰ − 1 = 0."),
    review("assumption","اكتب فرض التدريج مع شروط k و m",2,"يُراجع أن k رتبة عامة غير سالبة وأن m عدد صحيح."),
    math("factor","اكتب التعبير بدلالة m الذي يحقق 7ᵏ⁺¹ − 1 = 6 × (التعبير)",4,"7m+1","7ᵏ⁺¹ − 1 = 7(7ᵏ − 1) + 6 = 6(7m + 1).","m"),
    review("conclusion","فسّر لماذا تحقق الانتقال واكتب نتيجة البرهان",2,"يُراجع الاستنتاج من كون المضاعف صحيحاً، واكتمال البداية والانتقال والنتيجة لكل n ≥ 0.")
  ]}
];
export const getWrittenProblem=id=>writtenProblems.find(p=>p.id===id);
export const writtenMaximum=p=>p.criteria.reduce((sum,c)=>sum+c.marks,0);
export const answerLimit=1200;
export function evaluateWritten(problem,answers){
  if(!writtenProblems.includes(problem)||!answers||typeof answers!=="object"||Array.isArray(answers))throw Error("unknown problem or answers");
  const items=problem.criteria.map(c=>{
    const value=Object.hasOwn(answers,c.id)?answers[c.id]:"";
    if(typeof value!=="string"||value.length>answerLimit)throw Error("invalid answer");
    const status=!value.trim()?"blank":c.type==="review"?"review":compareStructuredMath(value,c.expected,c.variable);
    return {id:c.id,label:c.label,max:c.marks,awarded:status==="correct"?c.marks:0,pending:status==="review"?c.marks:0,status,feedback:c.feedback};
  });
  const earned=items.reduce((s,r)=>s+r.awarded,0),pending=items.reduce((s,r)=>s+r.pending,0);
  return {items,earned,pending,max:writtenMaximum(problem),final:pending===0};
}
// Keep the student's original input apart from the computed ledger. Never accept a client score.
// Preview session only: one submission per exercise, without an automatic reset or overwriting.
export function submitWritten(attempts,problem,answers){
  if(!writtenProblems.includes(problem)||!answers||typeof answers!=="object"||Array.isArray(answers))throw Error("invalid problem or answers");
  if(Object.hasOwn(attempts,problem.id))return attempts;
  const clean={};
  for(const c of problem.criteria){
    const value=Object.hasOwn(answers,c.id)?answers[c.id]:"";
    if(typeof value!=="string"||value.length>answerLimit)throw Error("invalid answer");
    clean[c.id]=value;
  }
  const result=evaluateWritten(problem,clean);
  if(result.items.every(i=>i.status==="blank"))return attempts;
  return {...attempts,[problem.id]:{answers:clean,result}};
}
