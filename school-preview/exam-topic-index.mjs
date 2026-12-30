// Topic-level locators transcribed by inspection of the supplied question pages.
// No original examination prompts, answers, or official scoring rubrics copied.
// Groups are top-level items, not subparts; multiple topics do not imply marks per topic.
const item=(label,page,kind,lessons)=>({label,page,kind,lessons});
const mc=(page,ids)=>ids.map((lessons,i)=>item("اختيار "+(i+1),page,"mcq",lessons.split(" ")));
const group=(page,kind,title,ids)=>ids.map((ls,i)=>item(title+" "+(i+1),page,kind,ls.split(" ")));
export const examTopicIndex=[
  {sourceId:"exam-2026",aliases:["دورة 2026","دورة الرياضيات 2026","الدورة العامة 2026","الدورة الوزارية 2026","دورة ٢٠٢٦"],items:[
    ...mc(2,[
      "log-limits exponential-limits","continuity limit-operations","binomial-variables","space-distance plane-cartesian-equation",
      "three-planes parametric-representations","plane-cartesian-equation","complex-modulus-argument","sequence-basics","chain-rule","complex-exponential"
    ]),
    item("سؤال 1",2,"written",["chain-rule","derivative-definitions"]),
    item("سؤال 2",3,"written",["combinations","random-variables"]),
    item("سؤال 3",3,"written",["combinations","lists"]),
    ...group(3,"exercise","تمرين",[
      "log-composition derivative-applications general-exponential exponential-properties",
      "induction sequence-basics sequence-limit-theorems sequence-limit-recall",
      "complex-exponential complex-line space-barycenter complex-quadratic"
    ]),
    ...group(3,"problem","مسألة",[
      "space-frame plane-cartesian-equation space-dot-product orthogonality parametric-representations space-distance",
      "exponential-study derivative-applications oblique-asymptote integral-area continuous-equations"
    ])
  ]},
  {sourceId:"exam-2026-suwayda",aliases:["دورة السويداء 2026","دورة السويداء ٢٠٢٦","دورة السويداء","الدورة الاستثنائية 2026","الدورة الاستثنائية"],items:[
    ...mc(2,[
      "space-frame vector-basics","combinations lists","limit-comparison","space-distance","complex-exponential",
      "chain-rule","continuity limit-operations","complex-modulus-argument","conditional-probability","differential-equations"
    ]),
    item("سؤال 1",2,"written",["combinations","binomial"]),
    item("سؤال 2",2,"written",["derivative-definitions","log-composition","log-limits"]),
    item("سؤال 3",3,"written",["combinations","random-variables"]),
    ...group(3,"exercise","تمرين",[
      "induction monotone-convergence sequence-limit-theorems sequence-basics derivative-applications",
      "complex-quadratic complex-line complex-modulus-argument",
      "derivative-definitions log-limits oblique-asymptote log-study"
    ]),
    ...group(3,"problem","مسألة",[
      "space-distance space-dot-product plane-cartesian-equation parametric-representations orthogonality line-plane-intersections",
      "exponential-study derivative-applications continuous-equations integral-area"
    ])
  ]},
  {sourceId:"exam-2025",aliases:["دورة 2025","دورة ٢٠٢٥","دورة الرياضيات 2025","الدورة العامة 2025"],items:[
    ...[
      "binomial","lists combinations","conditional-probability","binomial-variables","sequence-basics",
      "sequence-basics","monotone-convergence","complex-exponential","complex-exponential","complex-exponential",
      "complex-line","finite-limit limit-operations","derivative-applications","oblique-asymptote","higher-derivatives",
      "chain-rule","space-barycenter","space-distance","space-distance","space-dot-product",
      "plane-cartesian-equation line-plane-intersections orthogonality","line-plane-intersections","plane-cartesian-equation orthogonality",
      "general-exponential log-product","derivative-definitions log-composition","natural-log","log-limits exponential-limits",
      "exponential-study derivative-applications","differential-equations","definite-integrals antiderivative-rules"
    ].map((ids,i)=>item("اختيار "+(i+1),2+Math.floor(i/10),"mcq",ids.split(" ")))
  ]}
];
