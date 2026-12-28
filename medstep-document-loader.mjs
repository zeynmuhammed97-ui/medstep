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
  // Probe v128 support before requesting a core. Download only one variant.
  let simd=false;
  try{simd=WebAssembly.validate(new Uint8Array([
    0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11
  ]));}catch{}

  return T.createWorker(language,1,{
    workerPath:root+"ocr/worker.min.js",
    corePath:root+(simd?"ocr/tesseract-core-simd-lstm.js":"ocr/tesseract-core-lstm.js"),
    langPath:root+"ocr/models",
    gzip:false,workerBlobURL:false,cachePath:"medstep-document-v50-fast"
  });
}
