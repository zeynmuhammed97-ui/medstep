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
