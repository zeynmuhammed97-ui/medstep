// Lazy, same-origin document assets. No CDN or AI provider is used for OCR.
const root=new URL("./",import.meta.url).href;
let pdfPromise,ocrPromise,libPromise;
function script(url,globalName){
  if(window[globalName])return Promise.resolve(window[globalName]);
  return new Promise((resolve,reject)=>{
    const node=document.createElement("script");node.src=url;
    node.onload=()=>window[globalName]?resolve(window[globalName]):reject(Error("تعذّر تهيئة "+globalName));
    node.onerror=()=>{node.remove();reject(Error("تعذّر تحميل موارد القراءة المحلية"));};
    document.head.append(node);
  });
}
export function pdf(){
  return pdfPromise||=(import("./pdf.mjs").then(P=>{P.GlobalWorkerOptions.workerSrc=root+"pdf.worker.mjs";return P;}).catch(e=>{pdfPromise=null;throw e;}));
}
export function pdfOptions(){
  return {cMapUrl:root+"cmaps/",cMapPacked:true,standardFontDataUrl:root+"standard_fonts/",wasmUrl:root+"wasm/",iccUrl:root+"iccs/"};
}
export async function repair(bytes,signal){
  libPromise||=script(root+"pdf-lib.min.js","PDFLib").catch(e=>{libPromise=null;throw e;});
  const [lib,engine]=await Promise.all([libPromise,import("./font-repair.mjs")]);
  return engine.repairPdfFonts(bytes,lib,signal);
}
export async function createOcrWorker(language){
  ocrPromise||=script(root+"ocr/tesseract.min.js","Tesseract").catch(e=>{ocrPromise=null;throw e;});
  const T=await ocrPromise;
  // Explicit LSTM core works on mobile without requiring SIMD. A dedicated
  // same-origin worker fetches only the language(s) actually requested.
  return T.createWorker(language,1,{
    workerPath:root+"ocr/worker.min.js",
    corePath:root+"ocr/tesseract-core-lstm.js",
    langPath:root+"ocr/models",
    gzip:false,workerBlobURL:false,cachePath:"medstep-document-v50-fast"
  });
}
