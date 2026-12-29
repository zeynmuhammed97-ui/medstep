import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
const source=readFileSync(new URL("../../medstep-ai-engine.js",import.meta.url),"utf8");
const layout=readFileSync(new URL("../../medstep-ai-layout-engine.js",import.meta.url),"utf8");
const load=(window={},additional={})=>{
  new Script(layout+"\n"+source).runInNewContext({window,Uint8Array,setTimeout,clearTimeout,...additional});
  return window;
};
test("preserve presentation ligatures until after PDF.js bidi transform; normalize after ordering",async()=>{
  const requested=[];
  const p={getTextContent:async opts=>{requested.push(opts.disableNormalization);return {items:[
    {str:opts.disableNormalization?"ﻧﺘﻴﺠﺔ ﳌﺎ ﺳﺒﻖ ﻧﻠﺨﺺ اﻟﻔﻴﺰﻳﻮﻟﻮﺟﻴﺔ اﳌﺮﺿﻴﺔ":"نتيجة ملا سبق نلخص الفيزيولوجية املرضية",dir:"rtl",transform:[12,0,0,12,20,400],width:420,height:12}
  ]};},getViewport:()=>({width:600,height:800})};
  const w=load({pdfjsLib:{getDocument:()=>({promise:Promise.resolve({numPages:1,getPage:async()=>p,destroy:async()=>{}})})}});
  const r=await w.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{deferOcr:true});
  assert.deepEqual(requested,[true]);assert.match(r.pages[0].text,/نتيجة لما سبق نلخص الفيزيولوجية المرضية/);
});
test("logical layout corrects ascending visual Arabic word positions and descending English heading words",()=>{
  const w=load(),item=(str,x,dir,width=34)=>({str,dir,transform:[12,0,0,12,x,400],width,height:12});
  const a=w.MedStepAILayoutEngine.extractPageLayout([item("التنفسية",10,"rtl"),item("الزلة",50,"rtl"),item("مشعر",90,"rtl"),item("حساب",130,"rtl")],{},600).text;
  assert.match(a,/حساب مشعر الزلة التنفسية/);
  const b=w.MedStepAILayoutEngine.extractPageLayout([item("اضطرابات",480,"rtl"),item("الجريان",440,"rtl"),item("Flow",300,"ltr"),item("Expiratory",215,"ltr",80),item("Maximum",130,"ltr",78),item("the",100,"ltr",25),item("of",80,"ltr",15),item("Abnormalities",0,"ltr",75)],{},600).text;
  assert.match(b,/Abnormalities of the Maximum Expiratory Flow/);
});
test("cropped OCR repairs only explicit damaged Arabic glyphs, never changes intact terms or dose numbers",()=>{
  const e=load().MedStepAIEngine;
  const source="قياس الضغط الشريا� بقيمة 12.5 و PaO2";
  assert.equal(e.repairNativeItemFromCrop(source,"قياس الضغط الشرياني بقيمة 19.5 و PaCO2",90),"قياس الضغط الشرياني بقيمة 12.5 و PaO2");
  assert.equal(e.repairNativeItemFromCrop("كث� من الأحيان","كثير من الأحيان",90),"كث� من الأحيان"); // short damaged tokens need anchors on both sides
  assert.equal(e.repairNativeItemFromCrop("في كث� من الأحيان","في كثير من الأحيان",90),"في كثير من الأحيان");
  assert.equal(e.repairNativeItemFromCrop("جرعة 12�5","جرعة 125",99),"جرعة 12�5");
  assert.equal(e.repairNativeItemFromCrop("الزف�ي","الزفيري الزفوي",99),"الزف�ي"); // conflicting completions
  assert.equal(e.repairNativeItemFromCrop("الزف�ي","الزفيري",30),"الزف�ي");
  assert.equal(e.repairNativeItemFromCrop("الزف�ي","الزفيري unrelated",30,[{text:"الزفيري",confidence:91}]),"الزفيري");
});
test("one local line crop fixes a damaged item without rendering the full page or calling AI",async()=>{
  const native="غازات الدم الشريا� :";
  const data=[{str:native,dir:"rtl",transform:[15,0,0,15,350,500],width:160,height:15,fontName:"font"},
    {str:"يشرح النص العلمي ضغط الدم والأكسجين في الدم والشرايين بوضوح 12.5%.",dir:"rtl",transform:[12,0,0,12,30,450],width:500,height:12,fontName:"body"}];
  const renders=[],dimensions=[],langs=[],params=[];
  const page={getTextContent:async()=>({items:data}),getViewport:({scale})=>({width:600*scale,height:800*scale,rotation:0,convertToViewportPoint:(x,y)=>[x*scale,(800-y)*scale]}),
    render:args=>{renders.push(args);return {promise:Promise.resolve()};}};
  const w=load({pdfjsLib:{getDocument:()=>({promise:Promise.resolve({numPages:1,getPage:async()=>page,destroy:async()=>{}})})},
    Tesseract:{createWorker:async lang=>{langs.push(lang);return {setParameters:async p=>params.push(p),recognize:async c=>{dimensions.push([c.width,c.height]);return {data:{text:"غازات الدم الشرياني :",confidence:90}};},terminate:async()=>{}};}}},{document:{createElement:()=>({getContext:()=>({})})}});
  const r=await w.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{deferOcr:true,localRecoveryBudgetMs:25000});
  assert.equal(r.pages[0].localizedRepairs,1);assert.equal(r.pages[0].extractionUncertain,false);
  assert.match(r.pages[0].text,/غازات الدم الشرياني/);assert.match(r.pages[0].text,/12\.5%/);
  assert.equal(renders.length,1);assert.ok(dimensions[0][1]<150);assert.deepEqual(langs,["ara"]);
});
test("a high average OCR confidence cannot certify a scanned page with low-confidence numeric evidence",async()=>{
  const text="يتغير ضغط الدم في الدورة القلبية ضمن الحدود الطبيعية وتصل القيمة إلى 125 ملم زئبق عند المريض.";
  const words=text.split(/\s+/).map(t=>({text:t,confidence:t==="125"?30:98}));
  const viewport={width:600,height:800};
  const w=load({pdfjsLib:{getDocument:()=>({promise:Promise.resolve({numPages:1,getPage:async()=>({
    getTextContent:async()=>({items:[]}),getViewport:()=>viewport,render:()=>({promise:Promise.resolve()})
  }),destroy:async()=>{}})})},Tesseract:{createWorker:async()=>({recognize:async()=>({data:{text,confidence:95,words}}),terminate:async()=>{}})}},
    {document:{createElement:()=>({getContext:()=>({})})}});
  const r=await w.MedStepAIEngine.extractPdfPages(new Uint8Array([1]));
  assert.equal(r.pages[0].text,text);assert.equal(r.pages[0].extractionUncertain,true);
});

test("a damaged Arabic font is repaired before layout, while original source bytes remain intact",async()=>{
  const decodeCalls=[],repairCalls=[];
  const item=(str,fontName="arabic")=>({str,fontName,dir:"rtl",transform:[12,0,0,12,20,400],width:420,height:12});
  const page=text=>({getTextContent:async()=>({items:[item(text),item("α", "science")]}),getViewport:()=>({width:600,height:800}),cleanup(){}});
  const good="لمحة تشريحية وظيفية عن الرئتين والجهاز التنفسي وتشكل الرئة جزءاً مهماً من الجسم";
  const engine={getDocument:({data})=>{decodeCalls.push(data[0]);return{promise:Promise.resolve({numPages:1,fingerprints:["original"],getPage:async()=>page(data[0]===1?"Δϴϔϴو وظ ΔϴΤϳήθΗ ΔΤϤϟ العربية العربية":good),destroy:async()=>{}})};}};
  const w=load({MedStepDocumentTools:{pdf:async()=>engine,repair:async bytes=>{repairCalls.push(bytes[0]);return{bytes:new Uint8Array([2]),mapChanges:12,fontCount:1,peerRepairs:0};}}});
  const r=await w.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{deferOcr:true});
  assert.deepEqual(decodeCalls,[1,2]);assert.deepEqual(repairCalls,[1]);
  assert.equal(r.fontRepair.mapChanges,12);assert.match(r.pages[0].text,/لمحة تشريحية وظيفية/);
  assert.match(r.pages[0].text,/α/);
});

test("isolated scientific Greek symbols do not activate Arabic font repair",async()=>{
  let repaired=false;
  const page={getTextContent:async()=>({items:[{str:"المستقبلات الأدرينالية α و β لها وظائف مهمة في تنظيم نشاط الجسم",fontName:"valid",dir:"rtl",transform:[12,0,0,12,20,400],width:420,height:12}]}),getViewport:()=>({width:600,height:800})};
  const w=load({MedStepDocumentTools:{pdf:async()=>({getDocument:()=>({promise:Promise.resolve({numPages:1,getPage:async()=>page,destroy:async()=>{}})})}),repair:async()=>{repaired=true;}}});
  const r=await w.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{deferOcr:true});
  assert.equal(repaired,false);assert.match(r.pages[0].text,/α/);assert.match(r.pages[0].text,/β/);
});

test("embedded font substitutions recover only directly supported glyphs and blank spaces",async()=>{
  const {recoverCidMaps}=await import("../../medstep-document-fonts.mjs");
  const data={units:1000,glyphCount:100,comps:[[1,2,3],[4,5],[6,7,8]],ligs:[[9,1,4]],glyphInfo:id=>({empty:id===10,advance:250})};
  const font={base:new Map([[1,"ل"],[4,"ا"],[6,"ت"],[7,"ث"],[10,"ً"]]),data};
  recoverCidMaps([font]);
  assert.equal(font.map.get(2),"ل");assert.equal(font.map.get(5),"ا");
  assert.equal(font.map.get(9),"ﻻ");assert.equal(font.map.get(10)," ");
  assert.equal(font.map.has(8),false);
  assert.equal(font.map.get(7),"ث");
});

test("ruled tables isolate wrapped cells, short Arabic glyphs and split Latin identifiers",()=>{
  const layout=load().MedStepAILayoutEngine;
  const ops={constructPath:8,fill:22,transform:1,save:2,restore:3};
  const bounds=[90,50].flatMap(y=>[0,100,200,300].map(x=>[22,[],[x,y,x+1,y+40]]));
  const rows=layout.gridRows({fnArray:bounds.map(()=>8),argsArray:bounds},{OPS:ops,Util:{transform(){}}});
  const item=(str,x,y,dir="ltr")=>({str,dir,transform:[10,0,0,10,x,y],width:6,height:10});
  const data=[item("A",250,116),item("ﺑ",150,116,"rtl"),item("ﺎ",144,116,"rtl"),item("ZX-",115,116),
    item(".ZX-2",110,100),item("و",145,100,"rtl"),item("1",160,100),item("third",40,116),
    item("more",40,100),item("B",250,75),item("second",150,75),item("end",40,75)];
  const result=layout.extractPageLayout(data,{},320,rows).text;
  assert.match(result,/A \| .*ZX-1 و ZX-2\. \| third more\n+.*B \| second \| end/);
});
test("sparse long Arabic terms in prose do not trigger unnecessary OCR",()=>{
  const engine=load().MedStepAIEngine;
  assert.equal(engine.hasSuspiciousArabicLayout(("المصطلح العلمي في هذا الدرس يرد ضمن جملة مفيدة مع الكثير من الكلمات القصيرة لتوضيح معناه ودوره في المثال الأول البروستاغلاندينات ").repeat(3)),false);
  assert.equal(engine.hasSuspiciousArabicLayout("هذهالكلماتملتصقةببعضهادونأيفواصل"),true);
});

test("v2: interrupted recovery keeps a longer draft only for the same source and never promotes it",()=>{
  const engine=load().MedStepAIEngine;
  const record={sourceDigest:"a".repeat(64),pageCount:1,pageTexts:["نص عربي قابل للقراءة من مسودة سابقة مع تفاصيل كثيرة"],uncertainPages:[1],pageMethods:["ocr"],scanOcrPages:[1]};
  const job={sourceDigest:"b".repeat(64),pages:[{pageNumber:1,text:"",extractionUncertain:true}],failedOcrPages:[1]};
  engine.retainPriorDrafts(record,job);
  assert.equal(job.pages[0].text,"");
  job.sourceDigest=record.sourceDigest;
  engine.retainPriorDrafts(record,job);
  assert.equal(job.pages[0].text,record.pageTexts[0]);
  assert.equal(job.pages[0].extractionUncertain,true);
  assert.equal(job.pages[0].scanOcr,true);
  job.pages[0]={pageNumber:1,text:"قراءة صحيحة ومؤكدة",extractionUncertain:false};
  engine.retainPriorDrafts(record,job);
  assert.equal(job.pages[0].text,"قراءة صحيحة ومؤكدة");
});
test("Arabic scan gaps preserve punctuation, negation and mirrored English labels",()=>{
  const fill=load().MedStepAIEngine.anchoredScanWords;
  const read=(s,text)=>fill(s.replaceAll("?","[موضع غير مقروء]"),{text,independentPixels:true,status:"complete",warnings:[]});
  assert.equal(read("عائلة جزيئات السلكت?)Selectins (","عائلة جزيئات السلكتين (Selectins)"),"عائلة جزيئات السلكتين)Selectins (");
  assert.equal(read("النسيج المصاب، م? يُحدث تغ?ا ً بنيويا","النسيج المصاب، مما يُحدث تغيُّراً بنيوياً"),"النسيج المصاب، مما يُحدث تغيرا ً بنيويا");
  assert.equal(read("النسيج المصاب، مما يُحدث تغ?ا ً بنيويا","النسيج المصاب، مما يُحدث تغيُّراً بنيوياً"),"النسيج المصاب، مما يُحدث تغيرا ً بنيويا");
  assert.equal(read("المحكم لا ?نع الدم الجاري","المحكم لا يمنع الدم الجاري"),"المحكم لا يمنع الدم الجاري");
  for(const s of ["المحكم لا ?نع الدم","المحكم لا ?نع الدم الجاري"])assert.match(read(s,"المحكم لا، يمنع الدم الجاري"),/غير مقروء/);
  assert.match(read("المحكم لا ?نع الدم الجاري","المحكم لا يمنع الدم الجاري لا يصنع الدم"),/غير مقروء/);
});
