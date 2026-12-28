import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
import { runLectureVision, VISION_MODEL } from "../../auth-preview/lecture-vision.mjs";

const image = "data:image/jpeg;base64,/9j/AAAA";
const body = JSON.stringify({ page: 2, image });
const good = { page: 2, status: "complete", text: "أصبغة تشتق من الهيموغلوبين، وأخرى لا تشتق منه.", warnings: [] };
test("authenticated route's vision generator sends one image to the existing model only", async () => {
  let calls = 0;
  const response = await runLectureVision(body, { AI: { run: async (model, payload) => {
    calls++;
    assert.equal(model, VISION_MODEL);
    assert.equal(payload.messages[0].content[1].image_url.url, image);
    assert.equal(payload.chat_template_kwargs.enable_thinking, false);
    assert.equal(payload.response_format.type, "json_object");
    return { response: JSON.stringify(good) };
  } } });
  assert.equal(calls, 1);
  assert.deepEqual(await response.json(), { success: true, ...good });
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});
test("invalid image never reaches the AI binding; absence does not use another provider", async () => {
  const env = { AI: { run: () => { throw Error("must not run"); } } };
  assert.equal((await runLectureVision(JSON.stringify({ page: 2, image: "https://remote/image" }), env)).status, 400);
  assert.equal((await runLectureVision(body, {})).status, 503);
  const quota = await runLectureVision(body, { AI: { run: () => { throw Error("4006 daily free allocation"); } } });
  assert.equal(quota.status, 429);
});
test("vision rejects mismatched or truncated page, downgrades warnings, and never invents image-only text", async () => {
  const read = data => runLectureVision(body, { AI: { run: async () => ({ response: JSON.stringify(data) }) } });
  assert.equal((await read({ ...good, page: 3 })).status, 502);
  assert.equal((await read({ ...good, text: "\u0000" })).status, 502);
  assert.equal((await read({ ...good, warnings: ["السطر الأخير غير واضح"] })).status, 200);
  assert.equal((await (await read({ ...good, warnings: ["السطر الأخير غير واضح"] })).json()).status, "partial");
  assert.equal((await (await read({ ...good, status: "image_only" })).json()).text, "");
  assert.equal((await runLectureVision(body, { AI: { run: async () => ({ choices: [{ finish_reason: "length", message: { content: JSON.stringify(good) } }] }) } })).status, 502);
});
const engineSource = readFileSync(new URL("../../medstep-ai-engine.js", import.meta.url), "utf8");
function makeEngine(nativeTexts, ocrText, navigator = undefined) {
  const crops = [];
  const canvas = () => ({ getContext: () => ({ drawImage: (...args) => crops.push(args.slice(1, 5)) }), toDataURL: () => image });
  const pdf = { numPages: nativeTexts.length, getPage: async n => ({
    getTextContent: async () => ({ items: (Array.isArray(nativeTexts[n - 1]) ? nativeTexts[n - 1] : [nativeTexts[n - 1]]).map(str => ({ str })) }),
    getViewport: () => ({ width: 600, height: 800 }),
    render: () => ({ promise: Promise.resolve() })
  }), destroy: async () => {} };
  let ocrCalls = 0;
  const window = { pdfjsLib: { getDocument: () => ({ promise: Promise.resolve(pdf) }) },
    Tesseract: { createWorker: async () => ({
      recognize: async () => { ocrCalls++; return { data: { text: ocrText, confidence: 85 } }; },
      terminate: async () => {}
    }) } };
  new Script(engineSource).runInNewContext({ window, Uint8Array, navigator, document: { createElement: canvas } });
  return { extract: options => window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]), options), ocrCalls: () => ocrCalls, crops };
}
test("good digital text stays local; damaged page uses vision without doing OCR first", async () => {
  const native = "النص الرقمي الواضح يشرح الأصبغة بشكل منظم ويحافظ على كامل المعنى العلمي.";
  const engine = makeEngine([native, "\u0000".repeat(200)], "");
  const calls = [];
  const result = await engine.extract({ visionReader: async ({ page }) => { calls.push(page); return good; } });
  assert.deepEqual(calls, [2]);
  assert.equal(result.visionPages, 1);
  assert.equal(result.pages[0].extractionMethod, "text");
  assert.equal(result.pages[1].extractionMethod, "vision");
  assert.equal(result.pages[1].extractionUncertain, false);
  assert.equal(engine.ocrCalls(), 0);
});
test("partial image reading stays uncertain, and provider quota degrades to local OCR", async () => {
  let calls = 0;
  const engine = makeEngine(["\u0000".repeat(200), "\u0000".repeat(100)], "");
  const result = await engine.extract({ regionLimit: 0, visionReader: async ({ page }) => {
    calls++;
    return { ...good, page, status: "partial", warnings: ["غير واضح"] };
  } });
  assert.equal(calls, 2);
  assert.ok(result.pages.every(page => page.extractionUncertain));
  const fallback = makeEngine(["\u0000".repeat(100), "\u0000".repeat(100)], good.text);
  let attempts = 0;
  const read = await fallback.extract({ visionReader: async () => {
    attempts++; throw Object.assign(new Error("quota"), { code: "daily_quota" });
  } });
  assert.equal(attempts, 1);
  assert.equal(read.ocrPages, 2);
  assert.equal(read.visionPages, 0);
});
test("vision may not silently change numbers in readable native text", async () => {
  const engine = makeEngine(["12.5%"], "");
  const result = await engine.extract({ visionReader: async ({ page, region }) => ({ ...good, page, region, text: good.text + " 15.2%" }) });
  assert.equal(result.visionPages, 0);
  assert.equal(result.pages[0].text, "12.5%");
  assert.equal(result.pages[0].extractionUncertain, true);
});

test("region requests validate the two crop identifiers before model inference", async () => {
  const crop = { page: 6, image, region: { index: 2, total: 2 } };
  let calls = 0;
  const env = { AI: { run: async (_model, payload) => {
    calls++;
    assert.equal(payload.max_completion_tokens, 3000);
    assert.match(payload.messages[0].content[0].text, /المنطقة 2 من 2/);
    return { response: JSON.stringify({ ...good, page: 6, region: 2 }) };
  } } };
  assert.equal((await runLectureVision(JSON.stringify({ ...crop, region: { index: 3, total: 2 } }), env)).status, 400);
  assert.equal(calls, 0);
  const ok = await runLectureVision(JSON.stringify(crop), env);
  assert.equal(ok.status, 200);
  assert.deepEqual((await ok.json()).region, crop.region);
  assert.equal(calls, 1);
  const wrong = await runLectureVision(JSON.stringify(crop), { AI: { run: async () =>
    ({ response: JSON.stringify({ ...good, page: 6, region: 1 }) }) } });
  assert.equal(wrong.status, 502);
});

const topText = "اضطراب استقلاب السكريات\nالغليكوجين والغالاكتوز\nيؤدي تراكم الغليكوجين إلى ازدياد حجم الخلايا وتغير لونها.";
const bottomText = "يؤدي تراكم الغليكوجين إلى ازدياد حجم الخلايا وتغير لونها.\nGlycogen Accumulation (Glycogen Storage Disease)\nنلاحظ خلايا الكبد المنتفخة ذات السيتوبلاسما الباهتة.";
test("a previously failed page is divided before repeating full-page vision or OCR", async () => {
  const engine = makeEngine(["Glycogen Accumulation (Glycogen Storage Disease)"], "");
  const calls = [];
  const result = await engine.extract({ regionPreferredPages: [1], visionReader: async ({ page, region }) => {
    calls.push(region.index);
    return { page, region, status: "complete", text: region.index === 1 ? topText : bottomText, warnings: [] };
  }});
  assert.deepEqual(calls, [1, 2]);
  assert.equal(engine.ocrCalls(), 0);
  assert.equal(engine.crops.length, 2);
  // Overlap around the seam is mandatory; together the two crops cover the page.
  assert.equal(engine.crops[0][1], 0);
  assert.ok(engine.crops[0][3] > engine.crops[1][1]);
  assert.ok(engine.crops[1][1] + engine.crops[1][3] >= 800);
  assert.equal(result.regionRecoveredPages, 1);
  assert.equal(result.visionPages, 1);
  assert.equal(result.failedOcrPages.length, 0);
  assert.equal(result.pages[0].extractionUncertain, false);
  assert.equal(result.pages[0].text.match(/ازدياد حجم الخلايا/g).length, 1);
  assert.match(result.pages[0].text, /الغالاكتوز[\s\S]*السيتوبلاسما الباهتة/);
});
test("new page attempts crop recovery only after full-page vision and OCR prove insufficient", async () => {
  const engine = makeEngine(["\u0000".repeat(100)], "");
  const calls = [];
  const result = await engine.extract({ visionReader: async ({ page, region }) => {
    calls.push(region?.index ?? 0);
    if (!region) return { page, status: "partial", text: "نص جزئي غير كامل يحتاج إلى مراجعة", warnings: ["ناقص"] };
    return { page, region, status: "complete", text: region.index === 1 ? topText : bottomText, warnings: [] };
  } });
  assert.deepEqual(calls, [0, 1, 2]);
  assert.ok(engine.ocrCalls() > 0);
  assert.equal(result.regionRecoveredPages, 1);
  assert.equal(result.failedOcrPages.length, 0);
  assert.equal(result.failedVisionPages.length, 0);
  assert.equal(result.pages[0].extractionUncertain, false);
});
test("missing or mismatched crop never marks a page fully recovered", async () => {
  for (const problem of ["image_only", "wrong_region", "failed"]) {
    const engine = makeEngine(["\u0000".repeat(100)], "");
    const result = await engine.extract({ regionPreferredPages: [1], visionReader: async ({ page, region }) => {
      if (region.index === 1) return { page, region, status: "complete", text: topText, warnings: [] };
      if (problem === "failed") throw new Error("region timeout");
      if (problem === "wrong_region") return { page, region: { index: 1, total: 2 }, status: "complete", text: bottomText, warnings: [] };
      return { page, region, status: "image_only", text: "", warnings: [] };
    } });
    assert.equal(result.regionRecoveredPages, 0);
    assert.equal(result.pages[0].extractionUncertain, true);
    assert.match(result.pages[0].text, /اضطراب استقلاب السكريات/);
  }
});
test("region budget is bounded and does not rerun vision on a healthy page", async () => {
  const engine = makeEngine(["\u0000".repeat(100), "\u0000".repeat(100), "نص رقمي طويل وصالح وواضح ومكتمل لا يحتاج إلى أي معالجة بصرية."], good.text);
  const calls = [];
  const result = await engine.extract({ regionPreferredPages: [1, 2], regionLimit: 2, visionLimit: 2,
    visionReader: async ({ page, region }) => {
      calls.push([page, region.index]);
      return { page, region, status: "complete", text: region.index === 1 ? topText : bottomText, warnings: [] };
    } });
  assert.deepEqual(calls, [[1, 1], [1, 2]]);
  assert.equal(result.regionRecoveredPages, 1);
  assert.equal(result.pages[1].extractionMethod, "ocr");
  assert.equal(result.pages[2].extractionMethod, "text");
});

test("a confirmed no-text image page is labeled separately and never generates scientific text", async () => {
  const engine = makeEngine([""], "");
  const result = await engine.extract({visionReader: async ({page}) => ({ page, status:"image_only", text:"", warnings:[] })});
  assert.equal(result.pages[0].text, "");
  assert.equal(result.pages[0].imageOnly, true);
  assert.equal(result.pages[0].extractionUncertain, true);
  assert.deepEqual([...result.imageOnlyPages], [1]);
  assert.equal(result.failedOcrPages.length, 0);
  assert.equal(engine.ocrCalls(), 0);
});

test("broken-font numeric codes are not compared as science when an intact English heading survives", async () => {
  const broken = "Glycogen Accumulation";
  const engine = makeEngine([[broken, "\u0001\u0002\u0003 57\u0004\u0005 88\u0006\u0007".repeat(8)]], "");
  const correct = broken + "\nنص دراسي عربي واضح من صورة المحاضرة مع التفاصيل الأصلية.";
  const result = await engine.extract({visionReader:async ({page})=>({page,status:"complete",text:correct,warnings:[]})});
  assert.equal(result.pages[0].text, correct);
  assert.equal(result.pages[0].extractionMethod, "vision");
  assert.equal(result.failedOcrPages.length, 0);
});

test("OCR timeout discards the stalled worker and proceeds to the following page", async () => {
  let workers = 0, terminated = 0;
  const native = "\u0001\u0002".repeat(60);
  const page = { getTextContent: async () => ({ items:[{str:native}] }),
    getViewport: () => ({ width: 100, height: 100 }), render: () => ({ promise: Promise.resolve() }) };
  const pdf = { numPages:2, getPage:async()=>page, destroy:async()=>{} };
  const window = { pdfjsLib:{getDocument:()=>({promise:Promise.resolve(pdf)})},
    Tesseract:{ createWorker:async()=>{ const n=++workers; return {
      recognize:()=>n===1 ? new Promise(()=>{}) : Promise.resolve({data:{text:good.text,confidence:95}}),
      terminate:async()=>{terminated++;}
    }; } } };
  new Script(engineSource).runInNewContext({window, Uint8Array, setTimeout, clearTimeout, document:{createElement:()=>({getContext:()=>({})})}});
  const result = await window.MedStepAIEngine.extractPdfPages(new Uint8Array([1]),{ocrTimeoutMs:20});
  assert.equal(result.ocrErrors[0].page, 1);
  assert.match(result.ocrErrors[0].reason, /مهلة/);
  assert.equal(result.pages[0].extractionUncertain,true);
  assert.equal(result.pages[1].extractionUncertain,false);
  assert.equal(terminated,2);
});

test("fragmented English heading on a severely damaged PDF cannot reject a matching continuous term", async () => {
  const engine = makeEngine([["Glycogen Storage Disease", "Glycogen Accum ulation", "\u0000".repeat(130)]], "");
  const correct = "Glycogen Storage Disease\nGlycogen Accumulation\nنص دراسي عربي واضح من صورة المحاضرة مع التفاصيل الأصلية.";
  const result = await engine.extract({visionReader:async ({page})=>({page,status:"complete",text:correct,warnings:[]})});
  assert.equal(result.pages[0].text, correct);
  assert.equal(result.pages[0].extractionMethod, "vision");
  assert.equal(result.failedOcrPages.length,0);
});
test("unreadable control bytes never appear in the editable review, and the failure remains marked", async () => {
  const engine = makeEngine([["Glycogen Accum ulation", "\u0000".repeat(130)]], "");
  const result = await engine.extract({visionReader:async ()=>{throw new Error("unavailable");}});
  assert.equal(result.pages[0].text,"Glycogen Accum ulation");
  assert.equal(result.pages[0].extractionUncertain,true);
  assert.deepEqual([...result.failedOcrPages],[1]);
});

test("opt-in visual description uses a separate schema and does not return fabricated OCR text", async () => {
  const visual = { page: 8, observations: ["مناطق بنفسجية متفاوتة الكثافة"], labels: ["H&E"], limitations: ["لا يمكن إثبات التشخيص من الصورة"] };
  const response = await runLectureVision(JSON.stringify({page:8,image,purpose:"describe"}), {
    AI: { run: async (model, payload) => {
      assert.equal(model,VISION_MODEL);
      assert.equal(payload.max_completion_tokens,1600);
      assert.match(payload.messages[0].content[0].text,/لا تستنتج تشخيصًا/);
      assert.match(payload.messages[0].content[0].text,/تجاهل الإعلانات التجارية/);
      return {response:JSON.stringify(visual)};
    }}
  });
  assert.equal(response.ok,true);
  assert.deepEqual(await response.json(),{success:true,purpose:"describe",...visual});
});
test("visual analysis rejects mismatched pages, wrong schemas, malformed lists and region requests", async () => {
  const body = JSON.stringify({page:8,image,purpose:"describe"});
  const read = data => runLectureVision(body,{AI:{run:async()=>({response:JSON.stringify(data)})}});
  assert.equal((await read(good)).status,502);
  assert.equal((await read({page:7,observations:["صورة"],labels:[],limitations:[]})).status,502);
  assert.equal((await read({page:8,observations:["\uFFFD"],labels:[],limitations:[]})).status,502);
  assert.equal((await read({page:8,observations:[],labels:[],limitations:[]})).status,502);
  assert.equal((await runLectureVision(JSON.stringify({page:8,image,purpose:"describe",region:{index:1,total:2}}),{})).status,400);
  assert.equal((await runLectureVision(JSON.stringify({page:8,image,purpose:"unknown"}),{})).status,400);
});

test("offline failed reading pauses instead of committing an incomplete new index", async () => {
  const native = "النص الرقمي الواضح يشرح الأصبغة بشكل منظم ويحافظ على كامل المعنى العلمي.";
  const offline = makeEngine([native,""],"",{onLine:false});
  await assert.rejects(offline.extract({checkpointAll:true}), /انقطع الاتصال قبل اكتمال قراءة الصفحة 2/);
  const good = makeEngine([native],"",{onLine:false});
  const result = await good.extract({checkpointAll:true});
  assert.equal(result.pages[0].text,native);
});

test("visual classifier accepts bounded educational crops only and does not alter text extraction",async()=>{
  const classified={page:2,classification:"educational",regions:[{box:[100,120,800,720],kind:"diagram",caption:"رسم مع أسهم",observation:"ثلاثة عناصر متصلة بأسهم",relevance:"أجزاء من موضوع المحاضرة"}],limitations:[]};
  const read=async value=>runLectureVision(JSON.stringify({page:2,image,purpose:"classify",context:"علم الأنسجة"}),{AI:{run:async()=>({response:JSON.stringify(value)})}});
  const response=await read(classified);
  assert.equal(response.status,200);assert.equal((await response.json()).classification,"educational");
  for(const classification of ["irrelevant","uncertain"]) {
    assert.equal((await read({...classified,classification})).status,502);
    assert.equal((await read({...classified,classification,regions:[]})).status,200);
  }
  assert.equal((await read({...classified,regions:[{...classified.regions[0],box:[100,100,1100,800]}]})).status,502);
  assert.equal((await read({...classified,page:3})).status,502);
  assert.equal((await read({...classified,regions:[]})).status,502);
  assert.equal((await runLectureVision(JSON.stringify({page:2,image,purpose:"classify",context:"x".repeat(1201)}),{})).status,400);
});

test("table reading preserves rows, column labels, exact numeric strings and unreadable cells", async () => {
  const result = {page:4,observations:[],labels:[],limitations:[],tableStatus:"complete",
    tables:[{caption:"قياسات",columns:["المعامل","mg/dL"],rows:[["A","12.50"],["B",null]]}]};
  const response=await runLectureVision(JSON.stringify({page:4,image,purpose:"describe",target:"table"}),{AI:{run:async(_m,payload)=>{
    assert.equal(payload.max_completion_tokens,3200);
    assert.match(payload.messages[0].content[0].text,/ترتيب الأعمدة والصفوف/);
    return {response:JSON.stringify(result)};
  }}});
  const data=await response.json();
  assert.equal(response.ok,true);
  assert.equal(data.tableStatus,"partial");
  assert.deepEqual(data.tables,result.tables);
  assert.equal(data.target,"table");
  assert.equal("text" in data,false);
});
test("table reader rejects shifted cells and invented tables in not-found responses", async () => {
  const base={page:4,observations:[],labels:[],limitations:[],tableStatus:"complete",
    tables:[{caption:"",columns:["A","B"],rows:[["1","2"]]}]};
  const read=data=>runLectureVision(JSON.stringify({page:4,image,purpose:"describe",target:"table"}),{AI:{run:async()=>({response:JSON.stringify(data)})}});
  assert.equal((await read({...base,tables:[{...base.tables[0],rows:[["1"]]}]})).status,502);
  assert.equal((await read({...base,tables:[{...base.tables[0],rows:[[1,"2"]]}]})).status,502);
  assert.equal((await read({...base,tableStatus:"not_found"})).status,502);
  assert.equal((await read({...base,tableStatus:"not_found",tables:[]})).status,200);
  assert.equal((await read({...base,tableStatus:"partial",tables:[]})).status,502);
  assert.equal((await runLectureVision(JSON.stringify({page:4,image,target:"table"}),{})).status,400);
});

test("combined OCR validates the text and visual result in one call, without allowing decorative crops",async()=>{
  let calls=0;
  const visual={page:2,classification:"educational",regions:[
    {box:[100,100,800,700],kind:"diagram",caption:"رسم خلية",observation:"سهم",relevance:"علم الأحياء"},
    {box:[100,800,250,950],kind:"image",caption:"شعار الجامعة",observation:"شعار",relevance:"زخرفة"}],limitations:[]};
  const request=JSON.stringify({page:2,image,autoClassify:true,context:"علم الأحياء"});
  const env={AI:{run:async(model,payload)=>{
    calls++;assert.equal(model,VISION_MODEL);
    assert.match(payload.messages[0].content[0].text,/visual/);
    assert.match(payload.messages[0].content[0].text,/دون اختصاره/);
    assert.equal(payload.messages[0].content.filter(x=>x.type==="image_url").length,1);
    return {response:JSON.stringify({...good,visual})};
  }}};
  const data=await (await runLectureVision(request,env)).json();
  assert.equal(calls,1);assert.equal(data.text,good.text);assert.equal(data.visual.regions.length,1);
  assert.equal(data.visual.regions[0].caption,"رسم خلية");
  const invalid=await (await runLectureVision(request,{AI:{run:async()=>({response:JSON.stringify({...good,visual:{...visual,page:9}})})}})).json();
  assert.equal(invalid.text,good.text);assert.equal(invalid.visual,undefined);
  assert.equal((await runLectureVision(JSON.stringify({page:2,image,autoClassify:true}),env)).status,400);
  assert.equal((await runLectureVision(JSON.stringify({page:2,image,autoClassify:true,context:"x",region:{index:1,total:2}}),env)).status,400);
  assert.equal(calls,1);
});

test("staging uses bounded local OCR for repairable digital glyph damage before the cloud queue",async()=>{
  const native="يقاس ضغط الدم الشري\ufffd خلال الدورة القلبية وفق قيمة 12.5%.";
  const correction="يقاس ضغط الدم الشرياني خلال الدورة القلبية وفق قيمة 12.5%.";
  const engine=makeEngine([native, ""],correction);
  const result=await engine.extract({deferOcr:true,localRecoveryBudgetMs:25000});
  assert.ok(engine.ocrCalls()>0);
  assert.equal(result.pages[0].text,correction);
  assert.equal(result.pages[0].extractionUncertain,false);
  assert.equal(result.pages[1].extractionUncertain,true);
  assert.deepEqual([...result.failedOcrPages],[2]);
});

test("diagram omissions and suspicious fractions keep the page in review without a second call",async()=>{
  const visual={page:2,classification:"educational",regions:[{box:[10,20,900,700],kind:"diagram",caption:"المقارنة",observation:"80% و ٤٧٪",relevance:"قيم في الرسم"}],limitations:[]};
  let calls=0;
  for(const [text,expected] of [["قيمة الرسم 80%","partial"],["النسب 80% و47%","complete"],["80% و47% و X = (ABC − ABC) / ABC","partial"],["80% و47% [غير واضح]","partial"]]){
    const response=await runLectureVision(JSON.stringify({page:2,image,autoClassify:true,context:""}),{AI:{run:async()=>{
      calls++;return {response:JSON.stringify({...good,text,visual})};
    }}});
    const result=await response.json();
    assert.equal(result.status,expected);assert.equal(result.text,text);
  }
  assert.equal(calls,4);
});
