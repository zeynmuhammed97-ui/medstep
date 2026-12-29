// Original general concept guidance. No active coaching/check question, answer, or student's text.
const cards=(topic,rule,example,trap)=>({topic,cards:[
  {id:"rule",title:"تذكّر القاعدة",text:rule},
  {id:"example",title:"مثال توضيحي مختلف",text:example},
  {id:"trap",title:"انتبه للخطأ الشائع",text:trap}
]});
export const tutorCards={
  "sequence-index":cards("رتب المتتاليات والتعريف التدريجي","رتّب الحدود بحسب رتبها. في التعريف التدريجي تحتاج قيمة الحد السابق لحساب التالي.","إذا كان a₀ = 1 و aₙ₊₁ = aₙ + 4 فالحد التالي a₁ = 5.","قيمة الرتبة ليست قيمة الحد؛ لا تضع n بدلاً من aₙ."),
  "sequence-arithmetic":cards("المتتالية الحسابية","الفرق الثابت r يساوي فرق قيم حدين مقسوماً على فرق رتبتيهما.","في متتالية حسابية a₁ = 2 و a₃ = 12، الأساس (12 − 2)/(3 − 1) = 5.","فرق قيم حدين غير متجاورين لا يساوي الأساس مباشرة؛ احسب عدد الانتقالات أولاً."),
  "sequence-geometric":cards("المتتالية الهندسية","من aₚ إلى aₙ نضرب في قوة الأساس ذات الأس n−p.","إذا كان a₂ = 9 و q = −2، فإن a₃ = −18 و a₄ = 36.","انتبه إلى رتبة البداية وإشارة الأساس السالب؛ لا يكون مربع عدد سالب سالباً."),
  "sequence-monotonicity":cards("جهة الاطراد","اكتب الحد اللاحق بوضوح، ثم اطرح الحد الحالي بأكمله وادرس إشارة الفرق لكل رتبة.","إذا كان aₙ = 4n − 1 فالفرق = 4، وبالتالي تتزايد المتتالية تماماً.","في الطرح ضع الحد الأصلي بين قوسين حتى لا تنسى قلب إشارة أي حد."),
  "induction-principle":cards("مبدأ الإثبات بالتدريج","أثبت حالة البداية، ثم اكتب فرضاً لرتبة عامة وانتقل منه إلى الرتبة التالية.","إذا كان Tₖ مجموع أول k حدود بدءاً من 1، فإن Tₖ₊₁ = Tₖ + aₖ₊₁.","لا تفترض صحة الخاصية عند الرتبة التالية؛ تلك هي المطلوب إثباتها."),
  "induction-divisibility":cards("القابلية للقسمة بالتدريج","استعمل فرض القسمة لكتابة المقدار على هيئة مضاعف لمقسوم عليه، ثم أثبت أن العامل المتبقي صحيح.","إذا كان B = 5m لعدد صحيح m فإن 2B + 5 = 5(2m+1) يقبل القسمة على 5.","لا يكفي إثبات القسمة عند عدة قيم؛ يلزم البدء ثم إثبات الانتقال العام."),
  "induction-bounds":cards("حصر المتتالية بالتدريج","طبّق العمليات على طرفي الحصر حسب علاقة الانتقال، مع المحافظة على اتجاه المتراجحة أو عكسه عند الضرب بسالب.","إذا كان 1 ≤ x ≤ 3 فإن −3 ≤ −x ≤ −1، وبعد جمع 4 نحصل على 1 ≤ 4−x ≤ 3.","الضرب أو القسمة بعدد سالب يعكس ترتيب الطرفين، والجمع لا يعكسه.")
};
export const coachReasons=Object.freeze(["hint","after-error","review"]);
export function validCoachRequest(value){
  return value!==null&&typeof value==="object"&&!Array.isArray(value)&&
    Object.keys(value).length===2&&Object.hasOwn(value,"conceptId")&&Object.hasOwn(value,"reason")&&
    typeof value.conceptId==="string"&&Object.hasOwn(tutorCards,value.conceptId)&&coachReasons.includes(value.reason);
}
export function getTutorCard(conceptId,id){return Object.hasOwn(tutorCards,conceptId)?tutorCards[conceptId].cards.find(c=>c.id===id):undefined;}
export function localTutorCard(conceptId,reason){return getTutorCard(conceptId,reason==="after-error"?"trap":reason==="review"?"example":"rule");}
