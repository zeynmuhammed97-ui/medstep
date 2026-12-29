import {compareStructuredMath} from "./structured-math.mjs";
import {sequenceConcepts,sequenceUnit} from "./sequence-unit.mjs";
// Original, bounded, offline tutoring scripts. No unrestricted chat, model or provider.
// Each concept uses new practice prompts, separate from the lesson MCQ and written ledger.
const item=(prompt,expected,explanation,variable=null)=>({prompt,expected,explanation,variable});
const path=(conceptId,coach,hints,check)=>({conceptId,coach,hints,check});
export const tutorPaths=[
  path("sequence-index",
    item("إذا كان u₀ = 3 و uₙ₊₁ = 2uₙ + 2، فاحسب u₂.","18","نحسب بالترتيب: u₁ = 2 × 3 + 2 = 8. ثم u₂ = 2 × 8 + 2 = 18."),
    ["ابدأ من القيمة المعطاة عند الرتبة صفر. لا تعوّض الرتبة نفسها مكان قيمة الحد.","احسب u₁ من 2u₀ + 2 أولاً، ثم ضع الناتج في 2u₁ + 2."],
    item("إذا كان u₁ = 5 و uₙ₊₁ = 2uₙ − 1، فاحسب u₃.","17","u₂ = 2 × 5 − 1 = 9، ثم u₃ = 2 × 9 − 1 = 17.")),
  path("sequence-arithmetic",
    item("متتالية حسابية فيها u₃ = 6 و u₇ = 18. ما أساسها r؟","3","الفرق بين القيم هو 12 والفرق بين الرتب هو 4، لذلك r = (18 − 6)/(7 − 3) = 3."),
    ["الفرق بين الحدين ليس بالضرورة الأساس. احسب عدد الانتقالات من الرتبة 3 إلى 7.","استخدم u₇ − u₃ = (7 − 3)r ثم اعزل r."],
    item("متتالية حسابية تحقق u₂ = 4 و u₆ = 20. احسب u₈.","28","r = (20 − 4)/(6 − 2) = 4. ومن ثم u₈ = 20 + 2 × 4 = 28.")),
  path("sequence-geometric",
    item("متتالية هندسية u₁ = 12 و q = −1/3. احسب u₃.","4/3","u₃ = u₁ q² = 12 × (−1/3)² = 4/3. الأس زوجي فيكون الناتج موجباً."),
    ["راجع رتبة البداية. عدد الانتقالات من 1 إلى 3 يساوي اثنين.","اضرب 12 في مربع الأساس −1/3؛ انتبه إلى إشارة القوة الزوجية."],
    item("متتالية هندسية u₀ = 20 و q = 1/2. احسب u₃.","5/2","u₃ = 20 × (1/2)³ = 20/8 = 5/2.")),
  path("sequence-monotonicity",
    item("إذا كان uₙ = n² + 4n + 3، فاكتب الفرق uₙ₊₁ − uₙ بدلالة n.","2n+5","نعوض n+1 فنجد (n+1)² + 4(n+1) + 3، ونطرح n² + 4n + 3، فيتبقى 2n + 5. هو موجب عند n ≥ 0.","n"),
    ["اكتب الحد التالي بتبديل كل n إلى n+1، ثم اطرح الحد الأصلي.","وسّع (n+1)² = n² + 2n + 1 وانتبه لإشارة الطرح أمام جميع حدود uₙ."],
    item("إذا كان uₙ = n² − 3n عند n ≥ 2، فاكتب الفرق uₙ₊₁ − uₙ بدلالة n.","2n-2","توسيع الحد التالي ثم طرح uₙ يعطينا 2n − 2. وهو موجب لكل n ≥ 2، فتتزايد المتتالية تماماً هناك.","n")),
  path("induction-principle",
    item("لإثبات صيغة مجموع حدود المتتالية 5، 10، 15، ... بالتدريج، ما الحد الذي يجب إضافته إلى Sₖ للحصول على Sₖ₊₁؟ اكتب التعبير بدلالة k.","5k+5","الحد عند الرتبة k+1 هو 5(k+1). إذن Sₖ₊₁ = Sₖ + 5(k+1). هذا جزء من الانتقال وليس البرهان كاملاً.","k"),
    ["Sₖ يحوي الحدود حتى الرتبة k. للوصول إلى المجموع التالي نضيف حداً واحداً.","الحد العام عند الرتبة j هو 5j. ما قيمته عندما تكون j = k+1؟"],
    item("في مجموع أول k حدود لمتتالية حدها العام 3n + 2 وتبدأ عند 1، ما الحد المضاف عند الانتقال إلى المجموع ذي k+1 حداً؟","3k+5","نعوض n = k+1: 3(k+1)+2 = 3k+5. لا يكفي ذلك وحده لإثبات صيغة مجموع.","k")),
  path("induction-divisibility",
    item("في برهان قابلية 13ⁿ − 1 للقسمة على 12، افترض 13ᵏ − 1 = 12m. اكتب التعبير بدلالة m الذي يحقق 13ᵏ⁺¹ − 1 = 12 × (التعبير).","13m+1","13ᵏ⁺¹ − 1 = 13(13ᵏ − 1) + 12 = 12(13m+1). وبما أن m صحيح، فالمقدار داخل القوس صحيح. يبقى إثبات البداية والخاتمة في البرهان الكامل.","m"),
    ["استخرج 13 من الجزء الأسي، وحاول إظهار المقدار 13ᵏ − 1.","أعد كتابة 13ᵏ⁺¹ − 1 على شكل 13(13ᵏ − 1) + 12 ثم استخدم فرض التدريج."],
    item("إذا فرضنا 9ᵏ − 1 = 8m، فاكتب التعبير بدلالة m الذي يحقق 9ᵏ⁺¹ − 1 = 8 × (التعبير).","9m+1","9ᵏ⁺¹ − 1 = 9(9ᵏ − 1) + 8 = 8(9m+1). تحققنا من التحويل الجبري فقط.","m")),
  path("induction-bounds",
    item("إذا كان 3 ≤ uₖ ≤ 9 و uₖ₊₁ = uₖ/3 + 2، فما الحد الأعلى للحصر المباشر لـ uₖ₊₁؟","5","القسمة على 3 موجبة تحفظ ترتيب الأطراف؛ ينتج 1 ≤ uₖ/3 ≤ 3، ثم 3 ≤ uₖ₊₁ ≤ 5."),
    ["القسمة على عدد موجب لا تغيّر ترتيب الحدود، وكذلك الجمع.","طبّق القسمة على 3 ثم الجمع بمقدار 2 على الحد الأعلى المعطى."],
    item("إذا كان 2 ≤ uₖ ≤ 4 و uₖ₊₁ = 10 − 2uₖ، فما الحد الأعلى للحصر المباشر لـ uₖ₊₁؟","6","عند الضرب بـ −2 ينعكس الاتجاه: −8 ≤ −2uₖ ≤ −4. بعد جمع 10 يصبح 2 ≤ uₖ₊₁ ≤ 6."))
];
export const getTutorPath=id=>tutorPaths.find(p=>p.conceptId===id);
export const tutorLessonId=id=>sequenceUnit.lessons.find(l=>l.concepts.some(c=>c.id===id))?.id;
export const tutorInputLimit=240;
export function startTutor(id){
  if(!getTutorPath(id))return null;
  return {id,stage:"guided",hints:0,errors:0,extraHelp:false,coachOutcome:null,checkOutcome:null,notice:null};
}
// Only documented, bounded events advance the session. Unsupported expressions do not count as wrong.
export function tutorTransition(state,event){
  if(!state||!getTutorPath(state.id)||!event||state.stage==="done")return state;
  const script=getTutorPath(state.id);
  if(state.stage==="bridge")return event.type==="continue"?{...state,stage:"check",notice:null}:state;
  if(state.stage==="check"&&event.type==="skip")return {...state,stage:"done",checkOutcome:"unresolved",notice:null};
  if(state.stage==="guided"&&event.type==="extra-help")return state.extraHelp?state:{...state,extraHelp:true};
  if(state.stage==="guided"&&event.type==="hint"){
    if(state.hints>=script.hints.length)return state;
    return {...state,hints:state.hints+1,notice:null};
  }
  if(state.stage==="guided"&&event.type==="show-example"){
    if(state.hints<script.hints.length)return state;
    return {...state,stage:"bridge",coachOutcome:"worked-example",notice:null};
  }
  if(event.type!=="answer"||!["guided","check"].includes(state.stage))return state;
  const problem=state.stage==="guided"?script.coach:script.check;
  const status=compareStructuredMath(event.value,problem.expected,problem.variable);
  if(status==="blank"||status==="review")return {...state,notice:status};
  if(state.stage==="check")return {...state,stage:"done",checkOutcome:status==="correct"?"independent-correct":"needs-review",notice:null};
  if(status==="correct")return {...state,stage:"bridge",coachOutcome:state.hints||state.errors||state.extraHelp?"after-help":"first-try",notice:null};
  return {...state,errors:Math.min(state.errors+1,99),hints:Math.min(state.hints+1,script.hints.length),notice:"incorrect"};
}
// Return a recommendation, not a proficiency rating. Already assessed fixed items are not repeated.
export function recommendTutor(sessions,reviewIds=[]){
  const unfinished=tutorPaths.find(p=>sessions[p.conceptId]&&sessions[p.conceptId].stage!=="done");
  if(unfinished)return {id:unfinished.conceptId,reason:"resume"};
  const remedial=tutorPaths.find(p=>!sessions[p.conceptId]&&reviewIds.includes(p.conceptId));
  if(remedial)return {id:remedial.conceptId,reason:"review"};
  const first=tutorPaths.find(p=>!sessions[p.conceptId]);
  return first?{id:first.conceptId,reason:"next"}:null;
}
export function tutorProgress(sessions){
  const tracked=tutorPaths.map(p=>sessions[p.conceptId]).filter(Boolean);
  return {completed:tracked.filter(s=>s.stage==="done").length,total:tutorPaths.length,independent:tracked.filter(s=>s.checkOutcome==="independent-correct").length};
}
