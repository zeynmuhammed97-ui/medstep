import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { mkdtemp,readFile,rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join,resolve,extname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createRequire } from "node:module";
import { copyDocumentAssets } from "./document-assets.mjs";

const deps=process.env.MEDSTEP_DOCUMENT_DEPS;
test("the actual browser reads PDF and runs Arabic/English OCR with only same-origin assets",{skip:!deps,timeout:120000},async t=>{
  const root=await mkdtemp(join(tmpdir(),"medstep-doc-test-"));
  const sourceRoot=fileURLToPath(new URL("../",import.meta.url));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await copyDocumentAssets(root,deps,sourceRoot);
  const {PDFDocument}=createRequire(import.meta.url)(join(deps,"node_modules/pdf-lib"));
  const pdf=await PDFDocument.create();
  pdf.addPage().drawText("MedStep 123 - This medical lecture discusses respiratory physiology and oxygen transport in the blood.",{x:30,y:700,size:9});
  pdf.addPage(); // a blank/unreadable second page must not erase the first page
  const fixture=await pdf.save();
  const mime={".mjs":"text/javascript",".js":"text/javascript",".wasm":"application/wasm",".pdf":"application/pdf"};
  const server=createServer(async(req,res)=>{
    try{
      const pathname=new URL(req.url,"http://localhost").pathname;
      res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob:; img-src 'self' blob: data:;");
      if(pathname==="/"){res.setHeader("Content-Type","text/html; charset=utf-8");res.end('<!doctype html><html data-document-ocr><head><meta charset="utf-8"></head><body></body></html>');return;}
      if(pathname==="/fixture.pdf"){res.setHeader("Content-Type","application/pdf");res.end(fixture);return;}
      if(pathname==="/medstep-ai-layout-engine.js"||pathname==="/medstep-ai-engine.js"){
        res.setHeader("Content-Type","text/javascript; charset=utf-8");res.end(await readFile(join(sourceRoot,pathname.slice(1))));return;
      }
      const file=resolve(root,"."+decodeURIComponent(pathname));
      if(!file.startsWith(root+"/"))throw Error("invalid path");
      res.setHeader("Content-Type",mime[extname(file)]||"application/octet-stream");res.end(await readFile(file));
    }catch{res.writeHead(404);res.end();}
  });
  await new Promise(r=>server.listen(0,"127.0.0.1",r));t.after(()=>new Promise(r=>server.close(r)));
  const origin="http://127.0.0.1:"+server.address().port;
  const browser=await chromium.launch(existsSync("/usr/bin/google-chrome")?{channel:"chrome"}:{});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const external=[];await page.route("**/*",route=>{
    if(!route.request().url().startsWith(origin)){external.push(route.request().url());return route.abort();}
    return route.continue();
  });
  const errors=[];
  page.on("pageerror",error=>errors.push(error.stack||error.message));
  await page.goto(origin);
  // Wait explicitly for both external scripts, including their evaluation;
  // the same-origin fixture must not silently exercise only the loader.
  await page.addScriptTag({url:origin+"/medstep-ai-layout-engine.js"});
  await page.addScriptTag({url:origin+"/medstep-ai-engine.js"});
  assert.equal(await page.evaluate(()=>typeof window.MedStepAIEngine?.indexPdf),"function",errors.join("; "));
  const result=await page.evaluate(async()=>{
    const tools=await import("/study/document/load.mjs");
    const b=new Uint8Array(await (await fetch("/fixture.pdf")).arrayBuffer());
    const lib=await tools.pdf(),doc=await lib.getDocument({data:b.slice(),...tools.pdfOptions()}).promise;
    const text=(await (await doc.getPage(1)).getTextContent()).items.map(i=>i.str).join(" ");
    await doc.destroy();
    await tools.repair(b);
    const original=URL.createObjectURL(new Blob([b],{type:"application/pdf"}));
    let local;
    try{
      const engine=window.MedStepAIEngine;
      await engine.indexPdf("mobile-test",original,{name:"Fixture"},{resume:true,preparationId:"mobile-checkpoint",checkpointAll:true,deferOcr:true,localRecoveryBudgetMs:0});
      const first=await engine.getLectureStatus("mobile-test");
      const controller=new AbortController();
      let aborted=false;
      // Interrupt the second reading. The first transaction must remain committed.
      try{
        await engine.indexPdf("mobile-test",original,{name:"Fixture"},{resume:true,preparationId:"mobile-checkpoint",checkpointAll:true,
          deferOcr:true,localRecoveryBudgetMs:75000,retryUncertain:true,signal:controller.signal,onProgress:p=>{if(p.stage==="extract"&&p.page===0)controller.abort();}});
      }catch(error){aborted=error.name==="AbortError";}
      const after=await engine.getLectureStatus("mobile-test");
      local={pages:first.pageCount,chunks:first.chunkCount,uncertain:first.uncertainPages,digest:first.sourceDigest,
        preserved:after.indexedAt===first.indexedAt&&after.chunkCount===first.chunkCount,aborted};
    }finally{URL.revokeObjectURL(original);}
    const worker=await tools.createOcrWorker("ara+eng");
    try{
      const canvas=document.createElement("canvas");canvas.width=720;canvas.height=150;
      const c=canvas.getContext("2d");c.fillStyle="#fff";c.fillRect(0,0,720,150);c.fillStyle="#000";c.font="70px Arial";c.fillText("MedStep 123",20,98);
      const output=await worker.recognize(canvas);
      return {text,ocr:output.data.text,local};
    }finally{await worker.terminate();}
  });
  assert.match(result.text,/MedStep 123/);assert.match(result.ocr,/123/);
  assert.equal(result.local.pages,2);assert.ok(result.local.chunks>0);assert.ok(result.local.uncertain.includes(2));
  assert.match(result.local.digest,/^[a-f0-9]{64}$/);assert.equal(result.local.preserved,true);assert.equal(result.local.aborted,true);
  assert.deepEqual(external,[]);
});
