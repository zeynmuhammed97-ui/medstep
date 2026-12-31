// Original lesson summaries and mathematical data derived from the visually
// checked private Grade 5 pilot. No page scans, PDF, raw OCR or verbatim
// textbook transcription in the deployed bundle. Only these four pages
// have partial reviewed coverage. Extend this list with reviewed data, not code.
const sourceHash="9cd8c78a4234e6f01ae0fcb3d5070598a559c232dc05b27981e9ae1d5106e988";
const imageHashes=[
 "743dd7a8e4a685a48ec58e7bf3bce42689e0fd00ec8609659cae14356883cf4d",
 "65b2ac5d228e2f5c678d8ac66cc986be612525ae27a437aa5120bc581f1a7932",
 "e1e9c5793d30c5098de7eb45087b0db3ddd0b3b1b50b3f3c81a9e3be91439f95",
 "59f4202c16173036b4c018c620cb7233f6141aaea1d971548a440e847891701b"
];
const section=(kind,text)=>({kind,text});
const exercise=(number,section,prompt,solution)=>({number,section,prompt,solution});
const page=(printedPage,sections,exercises)=>{
 const imageSha256=imageHashes[printedPage-3];
 return {pdfPage:printedPage+1,printedPage,image:"private-review:"+imageSha256,imageSha256,review:"reviewed",coverage:"partial",reviewedImageSha256:imageSha256,reviewNote:"Selected mathematical facts and exercises checked visually against the private page image. Original explanatory wording, not a full transcription.",unit:"الوحدة الأولى",lessonId:"coordinate-grid",lessonTitle:"شبكة الإحداثيات",aliases:["الإحداثيات","قراءة النقاط","تمثيل النقاط","شبكة الاحداثيات","المحاور الاحداثية"],sections,exercises};
};
export const curriculumPilotBundles=[{schemaVersion:1,source:{id:"sha256:"+sourceHash,sha256:sourceHash,grade:5,subject:"math",edition:"2025-2026",volume:"1",title:"رياضيات الصف الخامس",pdfPageCount:173,publication:"original-study-notes-only"},pages:[
 page(3,[
  section("concept","تخيّل أنك تريد تحدد مكان على خريطة. بدل ما تقول يمين شوي أو فوق شوي، منستخدم رقمين: الأول للمسافة الأفقية والثاني للمسافة الشاقولية."),
  section("example","في نشاط خريطة دمشق، موقع الجامع الأموي هو $(3,4)$: ثلاث وحدات يميناً وأربع وحدات للأعلى انطلاقاً من نقطة البداية. باب كيسان $(5,0)$ وباب الجابية $(0,4)$ وباب شرقي $(7,1)$.")
 ],[
  exercise("1","انطلاقة نشطة","حدّد إحداثيات الجامع الأموي في خريطة النشاط.","نقرأ أولاً موقعه أفقياً: $3$، ثم شاقولياً: $4$. إذن $(3,4)$."),
  exercise("2","انطلاقة نشطة","من المبدأ $(0,0)$، حدّد مقدار الحركة الأفقية لباب كيسان والحركة الشاقولية لباب الجابية.","أ) باب كيسان $(5,0)$: 5 وحدات يميناً. ب) باب الجابية $(0,4)$: 4 وحدات للأعلى.")
 ]),
 page(4,[
  section("concept","عندنا محور أفقي ومحور شاقولي. نقطة التقاطع هي مبدأ الإحداثيات $O(0,0)$."),
  section("rule","نكتب النقطة $(x,y)$، ونقرأ $x$ أفقياً أولاً، ثم $y$ شاقولياً. النقطة على المحور الأفقي يكون إحداثيها الثاني صفراً؛ والنقطة على المحور الشاقولي يكون إحداثيها الأول صفراً."),
  section("example","لو وقفنا عند $(3,0)$ فنحن على المحور الأفقي، ولو وقفنا عند $(0,4)$ فنحن على المحور الشاقولي.")
 ],[
  exercise("غير مرقم","تحقق من فهمك","اقرأ مواقع النقاط الخمس في رسم التحقق على الصفحة.","$A(1,0)$، $B(3,0)$، $C(5,1)$، $D(0,4)$، $E(3,3)$.")
 ]),
 page(5,[
  section("concept","لتمثيل نقطة، نبدأ من المبدأ، نتحرك أفقياً حسب الإحداثي الأول، ثم شاقولياً حسب الإحداثي الثاني، ونضع علامة عند موضع الوصول."),
  section("example","لتمثيل $A(4,2)$ اذهب 4 وحدات يميناً ثم وحدتين للأعلى. أما $B(0,5)$ فتبقى على المحور الشاقولي، و $C(3,0)$ على المحور الأفقي.")
 ],[
  exercise("غير مرقم","تحقق من فهمك","حدّد مواضع $P(0,4)$ و $N(1,0)$ و $M(4,1)$ على الشبكة.","$P$: على الشاقولي عند 4. $N$: على الأفقي عند 1. $M$: 4 وحدات يميناً ثم وحدة للأعلى.")
 ]),
 page(6,[
  section("rule","في الشبكة، ضلعا المستطيل الأفقيان لهما نفس الإحداثي الشاقولي عند كل طرف من الضلع، والضلعان الشاقوليان لهما نفس الإحداثي الأفقي عند كل طرف. خذ الإحداثيين المناسبين لتعيين الرأس الناقص.")
 ],[
  exercise("1","تدرب","اقرأ إحداثيات النقاط $A,B,C,D,E$ من الشكل الأول في الصفحة.","نقرأ المحور الأفقي أولاً ثم الشاقولي لكل نقطة: $A(1,1)$، $B(3,0)$، $C(4,2)$، $D(5,0)$، $E(0,4)$."),
  exercise("2","تدرب","مثّل $L(4,0)$ و $H(2,6)$ و $G(0,1)$ و $F(2,1)$، ثم حدّد الرأس $M$ حتى يكون $GFHM$ مستطيلاً.","أ) $L$ على الأفقي عند 4، $H$ يميناً 2 وفوق 6، $G$ على الشاقولي عند 1، $F$ يميناً 2 وفوق 1.\nب) الضلع $GF$ أفقي و $FH$ شاقولي، فيجب أن يكون $M$ على نفس ارتفاع $H$ ونفس المسافة الأفقية للنقطة $G$.\n$$M=(0,6)$$")
 ])
]}];
