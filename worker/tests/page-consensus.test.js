import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Script} from "node:vm";

const digest="a".repeat(64);
const clean="النص التجريبي لا يتغير عند نقل القراءة من مصدر مستقل وتبقى القيمة -12.5 mg كما هي دون تعديل.";
const source=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8")
  .replace("async function getLectureStatus(lectureId) {","async function getLectureStatus(lectureId) {return readRecord();")
  .replace("async function indexExtractedPages(lectureId, pages, metadata, sourceSize) {","async function indexExtractedPages(lectureId, pages, metadata, sourceSize) {return {pages,metadata};");
function setup(){
  const record={indexedAt:"r1",pageCount:3,sourceDigest:digest,sourceSize:1234,pageTexts:[clean,clean,"السطر المحفوظ كما هو"],
    uncertainPages:[1,2],failedOcrPages:[1,2],failedVisionPages:[1],ocrErrors:[{page:1}],pageMethods:["ocr","ocr","text"],scanOcrPages:[1,2]};
  const window={};
  new Script(source).runInNewContext({window,readRecord:()=>record});
  const engine=window.MedStepAIEngine;
  const merge=(changes={},extra={})=>engine.mergeRecoveredDrafts("id",[{state:"done",page:1,pdfDigest:digest,...extra,
    result:{page:1,status:"complete",independentPixels:true,warnings:[],text:clean,...changes}}]);
  return {record,engine,merge};
}
test("independent page agreement preserves original notation and unrelated warnings",async()=>{
  const {merge}=setup();
  const {pages,metadata}=await merge({text:clean.replace("12.5","١٢٫٥").replace("نقل","  نقل")});
  assert.equal(pages[0].text,clean);
  assert.equal(pages[0].extractionMethod,"matched_pixels");
  assert.equal(pages[0].extractionUncertain,false);
  assert.equal(pages[1].extractionUncertain,true);
  assert.deepEqual([...metadata.failedOcrPages],[2]);
  assert.equal(metadata.failedVisionPages.length,0);
  assert.equal(metadata.ocrErrors.length,0);
});
test("differences in sign, units, exponent, negation or order cannot be certified",async()=>{
  const {merge}=setup();
  for(const text of [clean.replace("-","+"),clean.replace("mg","Mg"),clean.replace("mg","mg²"),clean.replace("لا ",""),clean.replace("12.5","125"),clean.replace("مصدر مستقل","مستقل مصدر")]){
    const saved=await merge({text});
    if(saved)assert.equal(saved.pages[0].extractionUncertain,true);
  }
});
test("a cloud draft cannot validate itself or validate a different document",async()=>{
  const {merge,record}=setup();
  for(const change of [{page:2},{independentPixels:false},{warnings:["غير مؤكد"]},{status:"partial"}])assert.equal(await merge(change),null);
  assert.equal(await merge({},{pdfDigest:"other"}),null);
  record.pageMethods[0]="vision_draft";assert.equal(await merge(),null);
});
test("editing one page keeps other pages, raw text, uncertainty and revision guard",async()=>{
  const {engine,record}=setup();
  const result=await engine.saveReviewedPage("id",1,"هذه هي القراءة المصححة للصفحة الأولى فقط.","r1",digest);
  assert.equal(result.metadata.expectedIndexedAt,"r1");
  assert.deepEqual(result.metadata.nativePageTexts,record.pageTexts);
  assert.equal(result.pages[0].extractionMethod,"reviewed_page");
  assert.equal(result.pages[1].extractionUncertain,true);
  assert.equal(result.pages[2].text,record.pageTexts[2]);
  assert.deepEqual([...result.metadata.failedOcrPages],[2]);
  for(const args of [[1,clean,"r2",digest],[1,clean,"r1","wrong"],[3,clean,"r1",digest],[1,"[موضع غير مقروء]","r1",digest]])
    await assert.rejects(engine.saveReviewedPage("id",...args));
});
test("only the independently corroborated crop changes, and the whole page must agree to clear review",async()=>{
  const {record,merge}=setup();
  const from="المصطاح العلمي",to="المصطلح العلمي";
  record.pageTexts[0]=from+"\n"+clean;
  record.lineReadings={1:[{from,to}]};
  const agreed=await merge({text:to+"\n"+clean});
  assert.equal(agreed.pages[0].text,to+"\n"+clean);
  assert.equal(agreed.pages[0].extractionMethod,"matched_pixels");
  assert.equal(agreed.metadata.nativePageTexts[0],from+"\n"+clean);
  const disputed=await merge({text:to+"\n"+clean.replace("-12.5","12.5")});
  assert.equal(disputed.pages[0].text,to+"\n"+clean);
  assert.equal(disputed.pages[0].extractionUncertain,true);
  assert.ok(disputed.metadata.failedOcrPages.includes(1));
});
test("a crop cannot rewrite values or units even if a second reader proposes the same change",async()=>{
  for(const to of ["التركيز +20 mg","التركيز -20 Mg","التركيز -21 mg","التركيز -20 mg²"]){
    const {record,merge}=setup();
    const from="التركيز -20 mg";
    record.pageTexts[0]=from+"\n"+clean;
    record.lineReadings={1:[{from,to}]};
    const saved=await merge({text:to+"\n"+clean});
    if(saved)assert.equal(saved.pages[0].extractionUncertain,true);
  }
});
test("weak numbers on short scans also require review",()=>{
  const window={};
  new Script(source.replace("    mergeRecoveredDrafts,saveReviewedPage,","    ocrCandidate,mergeRecoveredDrafts,saveReviewedPage,")).runInNewContext({window});
  const check=confidence=>window.MedStepAIEngine.ocrCandidate({text:"عنوان له عدد قليل من الكلمات 45",confidence:94,words:[{text:"45",confidence}]},1000);
  assert.equal(check(65).partial,true);
  assert.equal(check(92).partial,false);
});

test("a missing short phrase requires the matching crop and an independent page",async()=>{
  const from="تنتشر الغازات عبر الغشاء التنفسي",to="تنتشر الغازات بصورة طبيعية عبر الغشاء التنفسي";
  for(const mode of ["complete","disputed","alternate","context","reviewed"]){
    const {record,merge}=setup();
    record.pageTexts[0]=from+"\n"+clean;
    record.lineReadings={1:[{from,to}]};
    if(mode==="reviewed")record.pageMethods[0]="reviewed_page";
    const result=await merge({text:(mode==="alternate"?to.replace("بصورة طبيعية","[غير واضح]"):mode==="disputed"?from:to)+"\n"+clean,
      independentPixels:mode!=="context",...(mode==="alternate"?{status:"partial",cropConfirmation:"بصورة طبيعية",warnings:["غير واضح"]}:{})});
    if(["context","reviewed"].includes(mode)){assert.equal(result,null);continue;}
    assert.equal(result.pages[0].text,(mode==="disputed"?from:to)+"\n"+clean);
    assert.equal(result.pages[0].extractionUncertain,mode==="alternate");
    assert.equal(result.metadata.nativePageTexts[0],from+"\n"+clean);
  }
});
test("short repairs reject inserted units, numbers, negation and unanchored fragments",async()=>{
  for(const extra of ["بدون","ليست","ملغرام","سالب","موجب","15","mg","عدة كلمات خارج الحد"]){
    const {record,merge}=setup(),from="تنتشر الغازات عبر الغشاء التنفسي",to=from.replace("عبر",extra+" عبر");
    record.pageTexts[0]=from+"\n"+clean;
    record.lineReadings={1:[{from,to}]};
    assert.equal(await merge({text:to+"\n"+clean}),null,extra);
  }
});
test("missing separators require exact independent evidence and retain review",()=>{
  const {engine}=setup(),raw="تظهر القيمة 1[موضع غير مقروء]34 كما هي في السطر الأصلي";
  const text=raw.replace("[موضع غير مقروء]",".");
  const read=extra=>engine.chooseRecoveredText(raw,{result:{independentPixels:true,status:"complete",text,warnings:[],...extra}});
  assert.equal(read({}),text);
  for(const change of [{independentPixels:false},{text:text.replace("34","35")},{status:"partial"},{text:text.replace("1.34","134")},{warnings:["علامة"]}])assert.equal(read(change),raw);
});
test("a two-letter connector next to a longer anchor still permits bounded restoration",async()=>{
  const {record,merge}=setup(),from="يتكون النسيج من عناصر مختلفة",to="يتكون النسيج من تراكيب بنيوية عناصر مختلفة";
  record.pageTexts[0]=from+"\n"+clean;
  record.lineReadings={1:[{from,to}]};
  const result=await merge({text:to+"\n"+clean});
  assert.equal(result.pages[0].text,to+"\n"+clean);
  assert.equal(result.pages[0].extractionUncertain,false);
});
test("damaged Arabic words use unique matching neighbours, never copy a conflicting value",async()=>{
  const from="تظهر العلاقة ب[موضع غير مقروء] العناصر المرسومة ضمن الشكل المرفق";
  const to=from.replace("ب[موضع غير مقروء]","بين");
  const {merge,record}=setup();
  record.pageTexts[0]=from+"\n"+clean;
  const changed=await merge({text:to+"\n"+clean.replace("-12.5","125")});
  assert.equal(changed.pages[0].text,to+"\n"+clean);
  assert.equal(changed.pages[0].extractionUncertain,true);
  assert.equal(changed.pages[0].extractionMethod,"vision_draft");
  assert.equal(changed.metadata.nativePageTexts[0],from+"\n"+clean);
  record.nativePageTexts=[...record.pageTexts];
  record.pageTexts[0]=changed.pages[0].text;record.pageMethods[0]="vision_draft";
  assert.equal(await merge({text:to+"\n"+clean.replace("-12.5","125")}),null);
});
test("ambiguous, negated or contextual word completions do not bypass the guard",async()=>{
  for(const mode of ["repeat","negation","context","partial","wrong"]){
    const {merge,record}=setup();
    const from="تظهر العلاقة ل[موضع غير مقروء] العناصر المرسومة ضمن الشكل المرفق";
    const to=from.replace("ل[موضع غير مقروء]",mode==="negation"?"ليست":"لجميع");
    record.pageTexts[0]=from+"\n"+clean;
    const result=await merge({text:to+"\n"+clean+(mode==="repeat"?"\n"+to:""),independentPixels:mode!=="context",
      status:mode==="partial"?"partial":"complete",page:mode==="wrong"?3:1});
    assert.equal(result,null,mode);
  }
});
test("an unrelated disputed line does not block restoration of a unique Arabic fragment",async()=>{
  const from="تظهر العلاقة ب[موضع غير مقروء] العناصر المرسومة ضمن الشكل المرفق";
  for(const conflict of [true,false]){
    const {record,merge}=setup();
    record.scanOcrPages=[];
    record.pageTexts[0]=from+"\n"+clean;
    record.lineReadings={1:[{from:conflict?from:clean,to:"قراءة مختلفة"}]};
    const to=from.replace("ب[موضع غير مقروء]","بين");
    const result=await merge({text:to+"\n"+clean.replace("-12.5","125")});
    if(conflict)assert.equal(result,null);
    else assert.equal(result.pages[0].text,to+"\n"+clean);
  }
});
test("an empty native page captured before local OCR cannot eclipse newer scanned text",async()=>{
  const {record,merge}=setup();
  const from="تظهر العلاقة ب[موضع غير مقروء] العناصر المرسومة ضمن الشكل المرفق";
  record.nativePageTexts=["",clean,""];
  record.pageTexts[0]=from+"\n"+clean;
  const to=from.replace("ب[موضع غير مقروء]","بين");
  const saved=await merge({text:to+"\n"+clean.replace("-12.5","125")});
  assert.equal(saved.pages[0].text,to+"\n"+clean);
  assert.equal(saved.pages[0].extractionUncertain,true);
});
