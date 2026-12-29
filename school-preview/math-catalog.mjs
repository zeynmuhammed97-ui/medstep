// Reference outline transcribed from the supplied 2025–2026 textbook contents.
// Only bibliographic references and lesson titles: no textbook pages, scans or exercises.
const unit = (id, title, start, lessons, activities, exercises) => ({
  id, title, start, lessons: lessons.map(([id,title,start])=>({id,title,start})),
  ...(activities ? {activities} : {}), exercises
});
const books = [
  {id:"part-1",title:"الجزء الأول",pages:232,glossary:231,units:[
    unit("sequences-induction","تذكرة بالمتتاليات والإثبات بالتدريج",6,[
      ["sequence-basics","عموميات عن المتتاليات",7],["induction","البرهان بالتدريج أو بالاستقراء الرياضي",12]
    ],null,15),
    unit("limits-continuity","التوابع: النهايات والاستمرار",19,[
      ["infinite-limit","نهاية تابع عند اللانهاية",21],["finite-limit","نهاية تابع عند عدد حقيقي",25],["limit-operations","العمليات على النهايات",29],["limit-comparison","مبرهنات المقارنة",33],["composition-limit","نهاية تابع مركب",37],["oblique-asymptote","المقارب المائل",40],["continuity","الاستمرار",42],["continuous-equations","التوابع المستمرة وحل المعادلات",45]
    ],54,57),
    unit("differentiation","التوابع: الاشتقاق",67,[
      ["derivative-definitions","تعاريف (تذكرة)",67],["common-derivatives","مشتقات بعض التوابع المألوفة (تذكرة)",70],["derivative-applications","تطبيقات الاشتقاق",73],["chain-rule","اشتقاق تابع مركب",78],["higher-derivatives","المشتقات من مراتب عليا",83]
    ],86,92),
    unit("sequence-limits","نهاية متتالية",101,[
      ["sequence-limit-recall","نهاية متتالية: تذكرة",101],["sequence-limit-theorems","مبرهنات تخص النهايات",106],["monotone-convergence","تقارب المتتاليات المطردة",110],["adjacent-sequences","متتاليات متجاورة",115]
    ],121,123),
    unit("logarithm","التابع اللوغاريتمي النيبيري",133,[
      ["natural-log","التابع اللوغاريتمي النيبيري",135],["log-product","لوغاريتم جداء ضرب",139],["log-study","دراسة التابع اللوغاريتمي ln",143],["log-composition","مشتق التابع المركب ln ∘ u",147],["log-limits","نهايات مهمة تتعلق بالتابع اللوغاريتمي",147]
    ],152,155),
    unit("exponential","التابع الأسي",165,[
      ["natural-exponential","التابع الأسي النيبيري",165],["exponential-properties","خواص التابع الأسي",169],["exponential-study","دراسة التابع الأسي",173],["exponential-limits","نهايات مهمة تتعلق بالتابع الأسي",177],["general-exponential","دراسة توابع من النمط x ↦ aˣ",182],["differential-equations","معادلات تفاضلية بسيطة",186]
    ],190,191),
    unit("integration","التكامل والتوابع الأصلية",199,[
      ["antiderivatives","التوابع الأصلية",199],["antiderivative-rules","بعض قواعد حساب التوابع الأصلية",203],["definite-integrals","التكامل المحدد وخواصه",208],["integral-area","التكامل المحدد وحساب المساحة",217]
    ],222,224)
  ]},
  {id:"part-2",title:"الجزء الثاني",pages:196,glossary:194,exams:186,units:[
    unit("space-vectors","الأشعة في الفراغ",6,[
      ["vector-basics","عموميات",7],["linear-dependence","الارتباط الخطي لثلاثة أشعة",10],["space-frame","المعلم في الفراغ",14],["space-distance","المسافة في الفراغ",18],["space-barycenter","مركز الأبعاد المتناسبة في الفراغ",21]
    ],26,28),
    unit("dot-product","الجداء السلمي في الفراغ",38,[
      ["plane-dot-product","الجداء السلمي في المستوي (تذكرة)",39],["space-dot-product","الجداء السلمي في الفراغ",42],["orthogonality","التعامد في الفراغ",45],["plane-cartesian-equation","المعادلة الديكارتية لمستوٍ",48]
    ],52,55),
    unit("lines-planes","المستقيمات والمستويات في الفراغ",64,[
      ["barycentric-lines-planes","المستقيم والمستوي بصفتهما مراكز أبعاد متناسبة",67],["parametric-representations","التمثيلات الوسيطية",71],["line-plane-intersections","تقاطع مستقيمات ومستويات",74],["three-planes","تقاطع ثلاثة مستويات",77]
    ],81,83),
    unit("complex-numbers","الأعداد العقدية",88,[
      ["complex-set","مجموعة الأعداد العقدية",90],["complex-conjugate","مرافق عدد عقدي",93],["complex-plane","الشكل المثلثي لعدد عقدي",95],["complex-modulus-argument","طويلة عدد عقدي وزاويته",98],["complex-exponential","الشكل الأسي لعدد عقدي",101],["complex-quadratic","المعادلات من الدرجة الثانية ذات الأمثال الحقيقية",104]
    ],107,109),
    unit("complex-geometry","تطبيقات الأعداد العقدية في الهندسة",112,[
      ["complex-vectors","تمثيل الأشعة بأعداد عقدية",113],["complex-line","استعمال العدد العقدي الممثل لشعاع",115],["complex-transformations","الكتابة العقدية للتحويلات الهندسية",119]
    ],123,125),
    unit("combinatorics","التحليل التوافقي",130,[
      ["lists","إنشاء قوائم من عناصر مجموعة",132],["combinations","التوافيق",136],["binomial","خواص عدد التوافيق ومنشور ذي الحدين",139]
    ],144,147),
    unit("probability","الاحتمالات",152,[
      ["conditional-probability","الاحتمالات المشروطة",154],["random-variables","المتحولات العشوائية",162],["independence","الاستقلال الاحتمالي لمتحولين عشوائيين",166],["binomial-variables","المتحولات العشوائية الحدانية",169]
    ],175,179)
  ]}
];
export const mathCatalog = {
  id:"sy12-science-math-2025-2026-outline-v1",country:"SY",grade:12,track:"scientific",
  subject:"math",year:"2025–2026",status:"outline-only",books
};
// The preview account curriculum stays separate. Index entries confer neither mastery nor lesson availability.
// Two lessons may start on the same printed page; do not invent disjoint ranges.
export function getUnitReference(id) {
  for(const book of mathCatalog.books) {
    const index=book.units.findIndex(u=>u.id===id);
    if(index<0)continue;
    const unit=book.units[index];
    return {book,unit,end:(book.units[index+1]?.start ?? book.exams ?? book.glossary)-1};
  }
  return null;
}
