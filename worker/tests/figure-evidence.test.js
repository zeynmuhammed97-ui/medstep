import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
const app=readFileSync(new URL("../../app.js",import.meta.url),"utf8");
const code=app.slice(app.indexOf("function medStepAIClassifiedRegions("),app.indexOf("function medStepAIInspectFigure("));
function fixture(){
  const pdfDigest="a".repeat(64),page=26;
  const full={sourceDigest:pdfDigest,indexedAt:1,pages:[{pageNumber:page,text:"قياسات",extractionUncertain:true}]};
  const result={page,independentPixels:true,status:"partial",warnings:["يوجد موضع غير واضح أو حدّ مكرر أو ناقص في معادلة. راجع الأصل."],
    text:"NORMAL\nA\nMaximum inspiration\nFEV₁\nFEV₁/FVC% = ٨٠٪\nFVC\nAIRWAY OBSTRUCTION\nB\nFEV₁\nFEV₁/FVC% = 47%\nDI = (MVV - MVV) / MVV X 100"};
  const row={page,pdfDigest,state:"done",result};
  const visual={page,pdfDigest,state:"done",result:{classification:"educational",regions:[{kind:"diagram",caption:"رسم",observation:"",box:[0,0,500,500]}]}};
  const x={full,row,result,visual,local:["80%","47%"],status:{...full},navigator:{},current:true};
  x.run=runInNewContext(code+"\nmedStepAIWithFigureEvidence",{
    AbortSignal,document:{documentElement:{hasAttribute:()=>true}},navigator:x.navigator,
    medStepAICloudOcrEnabled:()=>true,medStepAIRecoveryView:id=>({scope:"student",id}),
    medStepAIOcrCurrent:()=>x.current,window:{MedStepAIEngine:{getLectureStatus:async()=>x.status}},
    medStepAICloudOcrRequest:async(_,b,k)=>k==="text"?[row]:[visual],
    medStepAIRenderClassifiedRegions:async(_,v,regions,c)=>c.accept(regions[0],x.local)
  });
  return x;
}
test("summary and page answer get only matched values without changing the source or confidence",async()=>{
  const x=fixture();
  for(const selected of [null,[26]]){
    const [p]=(await x.run("lecture",x.full,selected)).pages;
    assert.equal(p.text,"قياسات\nقيم الرسم المطابقة لقراءتين\nA · FEV₁/FVC% = 80%\nB · FEV₁/FVC% = 47%");
    assert.equal(p.extractionUncertain,true);
    assert.equal(x.full.pages[0].text,"قياسات");
  }
});
test("reject incomplete, ambiguous, reversed and conflicting measurements",async()=>{
  for(const change of [x=>x.local.reverse(),x=>x.local.pop(),x=>x.local.push("-4"),x=>x.local[1]="48%",
    x=>x.result.text=x.result.text.replace("B\n","A\n"),x=>x.result.text=x.result.text.replace("A\n","C\n"),
    x=>x.full.pages[0].text="FEV1/FVC = 70%",x=>x.result.warnings.push("غير واضح"),x=>x.result.independentPixels=false]){
    const x=fixture();change(x);
    assert.equal((await x.run("lecture",x.full)).pages[0],x.full.pages[0],String(change));
  }
});
test("respect manual review, source isolation, cancellation and device limits",async()=>{
  for(const change of [x=>x.status.pageMethods={25:"reviewed_page"},x=>x.full.manuallyReviewed=true,
    x=>x.row.pdfDigest="b".repeat(64),x=>x.visual.pdfDigest="b".repeat(64),x=>x.status.indexedAt++,
    x=>x.result.page++,x=>x.current=false,x=>x.navigator.deviceMemory=2,x=>x.navigator.connection={saveData:true},
    x=>x.full.pages[0].recoveredDraft=true,x=>x.visual.result.regions[0].caption="شعار الجامعة",
    x=>x.selected=[25],x=>x.signal=AbortSignal.abort()]){
    const x=fixture();change(x);
    assert.equal((await x.run("lecture",x.full,x.selected,x.signal)).pages[0],x.full.pages[0],String(change));
  }
});
