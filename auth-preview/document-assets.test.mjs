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
  t.after(()=>rm(root,{recursive:true,force:true}));
  await copyDocumentAssets(root,deps,fileURLToPath(new URL("../",import.meta.url)));
  const {PDFDocument}=createRequire(import.meta.url)(join(deps,"node_modules/pdf-lib"));
  const pdf=await PDFDocument.create();pdf.addPage().drawText("MedStep 123");const fixture=await pdf.save();
  const mime={".mjs":"text/javascript",".js":"text/javascript",".wasm":"application/wasm",".pdf":"application/pdf"};
  const server=createServer(async(req,res)=>{
    try{
      const pathname=new URL(req.url,"http://localhost").pathname;
      res.setHeader("Content-Security-Policy","default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; img-src 'self' blob: data:;");
      if(pathname==="/"){res.setHeader("Content-Type","text/html");res.end("<html data-document-ocr></html>");return;}
      if(pathname==="/fixture.pdf"){res.setHeader("Content-Type","application/pdf");res.end(fixture);return;}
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
  await page.goto(origin);
  const result=await page.evaluate(async()=>{
    const tools=await import("/study/document/load.mjs");
    const b=new Uint8Array(await (await fetch("/fixture.pdf")).arrayBuffer());
    const lib=await tools.pdf(),doc=await lib.getDocument({data:b.slice(),...tools.pdfOptions()}).promise;
    const text=(await (await doc.getPage(1)).getTextContent()).items.map(i=>i.str).join(" ");
    await doc.destroy();
    await tools.repair(b);
    const worker=await tools.createOcrWorker("ara+eng");
    try{
      const canvas=document.createElement("canvas");canvas.width=720;canvas.height=150;
      const c=canvas.getContext("2d");c.fillStyle="#fff";c.fillRect(0,0,720,150);c.fillStyle="#000";c.font="70px Arial";c.fillText("MedStep 123",20,98);
      const output=await worker.recognize(canvas);
      return {text,ocr:output.data.text};
    }finally{await worker.terminate();}
  });
  assert.match(result.text,/MedStep 123/);assert.match(result.ocr,/123/);
  assert.deepEqual(external,[]);
});
