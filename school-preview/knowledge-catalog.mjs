// Source identity, unit crosswalk, and original draft teaching records.
// PDF bytes, OCR output and exam answer tables remain private in the source library.
// Page locators refer to physical PDF pages. Historical exam format isn't a forecast.
import {mathCatalog,getUnitReference} from "./math-catalog.mjs";
import {sequenceUnit} from "./sequence-unit.mjs";
import {limitsUnit} from "./limits-unit.mjs";
import {extensionUnits} from "./curriculum-extension.mjs";
import {solutionMethods} from "./solution-methods.mjs";
import {examTopicIndex} from "./exam-topic-index.mjs";
import {tutorCards} from "./tutor-cards.mjs";

export const knowledgeVersion="sy12-science-math-2025-2026-knowledge-v1";
export const draftUnits=[sequenceUnit,limitsUnit,...extensionUnits];
export const contentRevision="sy12-science-math-2025-2026-draft-v3";
const source=(id,role,pages,sha256,details)=>({id,role,pages,sha256,...details});
export const sourceRegistry=[
  source("textbook-1","student-textbook",232,"dafef6bdaa4023d0d8c66c50c61675567df5fcd5d7e61c55f05c2d5fb5a572bd",{part:"part-1",inspection:"contents-first-unit-and-second-unit-samples",title:"كتاب الرياضيات — الجزء الأول"}),
  source("textbook-2","student-textbook",196,"4c7e34ca7498124c3de4d32d3ea536262e2b655fc4797a08ee44b672c218ef20",{part:"part-2",inspection:"contents",title:"كتاب الرياضيات — الجزء الثاني"}),
  source("guide-1","teacher-guide",293,"a7c0ea58b87cf450dedb2c142e08a57a3cc08d412005e3a5f9385869ee49a315",{part:"part-1",inspection:"unit-openers-and-first-two-unit-samples",title:"دليل المعلم — الجزء الأول",openers:[2,22,74,118,160,222,264]}),
  source("guide-2","teacher-guide",211,"db083ba472e2313eede904ab4c10597799469cac600f1148adc6a6c5a17dc1b6",{part:"part-2",inspection:"unit-openers",title:"دليل المعلم — الجزء الثاني",openers:[2,42,80,104,128,152,176]}),
  source("exam-2026","exam",9,"8146c6cebc0ea251c8c41224126c32b394d56bf568c2b67ba3c44c2db9374692",{title:"دورة 2026 العامة",inspection:"questions-and-marking-table",questions:[2,3],answers:[4,9],answerKind:"ministry-attributed-unverified",minutes:210,marks:600}),
  source("exam-2026-suwayda","exam",8,"ba1b72e0c082cd8a78e17ee5441341f70ea2f920b3d32b3ee40d511e35a2db20",{title:"دورة السويداء 2026",inspection:"questions-and-worked-answer-headings",questions:[2,3],answers:[4,8],answerKind:"teacher-worked",minutes:210,marks:600}),
  source("exam-2025","exam",6,"a021924c70e9c906d324485a242818b1ea431c783a4e85aed9c7270576126133",{title:"دورة 2025",inspection:"questions-and-worked-answer-headings",questions:[2,4],answers:[5,6],answerKind:"teacher-worked",minutes:150,marks:600})
];
// Crosswalk matches order/title, NOT equivalent individual textbook/guide pages.
// The terminal guide end is the PDF page count (may include back matter).
export const unitCrosswalk=mathCatalog.books.flatMap(book=>{
  const textbook=sourceRegistry.find(s=>s.part===book.id&&s.role==="student-textbook");
  const guide=sourceRegistry.find(s=>s.part===book.id&&s.role==="teacher-guide");
  return book.units.map((unit,i)=>({
    id:unit.id,title:unit.title,part:book.id,
    textbook:{sourceId:textbook.id,from:unit.start,to:getUnitReference(unit.id).end},
    guide:{sourceId:guide.id,from:guide.openers[i],to:(guide.openers[i+1]??guide.pages+1)-1,scope:"unit-reference"},
    lessons:unit.lessons.map(l=>({...l,status:draftUnits.some(u=>u.lessons.some(x=>x.id===l.id))?"review-draft":"reference-only"}))
  }));
});
const aliases={
  "sequence-index":["المتتاليات","المتتالية","عموميات عن المتتاليات","تعريف المتتالية","رتب المتتاليات","طرق تعريف المتتالية"],
  "sequence-arithmetic":["المتتالية الحسابية","المتتاليات الحسابية","الحسابية","أساس المتتالية الحسابية","الحد العام لمتتالية حسابية","الحد العام للمتتالية الحسابية","مجموع المتتالية الحسابية"],
  "sequence-geometric":["المتتالية الهندسية","المتتاليات الهندسية","الهندسية","أساس المتتالية الهندسية","الحد العام لمتتالية هندسية","الحد العام للمتتالية الهندسية","مجموع المتتالية الهندسية"],
  "sequence-monotonicity":["جهة الاطراد","جهة اضطراد متتالية","اطراد المتتالية","تزايد المتتالية وتناقصها","دراسة جهة اضطراد متتالية","اذا المتتالية متزايدة او متناقصة","المتتالية متزايدة ولا متناقصة","الاطراد","اضطراد المتتالية"],
  "induction-principle":["البرهان بالتدريج","الإثبات بالتدريج","الاستقراء الرياضي","مبدأ الإثبات بالتدريج","البرهان بالاستقراء","الاستقراء","التدريج"],
  "induction-divisibility":["القابلية للقسمة","القسمة بالتدريج","الإثبات بالتدريج في القابلية للقسمة"],
  "induction-bounds":["الحصر بالتدريج","المتراجحات بالتدريج","الإثبات بالتدريج في الحصر والمتراجحات"]
};
export const conceptRecords=draftUnits.flatMap(unit=>{
  const ref=unitCrosswalk.find(u=>u.id===unit.id);
  return unit.lessons.flatMap(l=>l.concepts.map(c=>({
    id:c.id,lessonId:l.id,unitId:unit.id,title:c.title,aliases:c.aliases??aliases[c.id],
    status:"review-draft",origin:"original-medstep-draft",
    reference:{sourceId:ref.textbook.sourceId,title:sourceRegistry.find(s=>s.id===ref.textbook.sourceId).title,guideSourceId:ref.guide.sourceId,guideTitle:sourceRegistry.find(s=>s.id===ref.guide.sourceId).title,lessonStart:ref.lessons.find(x=>x.id===l.id).start,unitRange:[ref.textbook.from,ref.textbook.to],guideRange:[ref.guide.from,ref.guide.to]},
    goal:c.goal,blocks:c.blocks,cards:c.cards??tutorCards[c.id].cards
  })));
});
export function knowledgeSnapshot(){
  return {version:knowledgeVersion,contentRevision,units:unitCrosswalk,concepts:conceptRecords,examTopicIndex,solutionMethods,
    // Only structured metadata -- no full original PDFs or original question text.
    examReferences:sourceRegistry.filter(s=>s.role==="exam").map(({id,title,questions,answers,answerKind,minutes,marks})=>({id,title,questions,answers,answerKind,minutes,marks}))};
}
