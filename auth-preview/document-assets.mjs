import {copyFigureAssets} from "./figure-assets.mjs";
import { copyFile, cp, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { build } from "esbuild";

// CI installs exact free upstream versions in a separate directory, never
// modifying the account application's package lock or adding runtime services.
export async function copyDocumentAssets(site,root,sourceRoot) {
  const deps=join(root,"node_modules"),out=join(site,"study/document"),ocr=join(out,"ocr");
  await mkdir(join(ocr,"models"),{recursive:true});
  const pdf=join(deps,"pdfjs-dist"),tess=join(deps,"tesseract.js"),core=join(deps,"tesseract.js-core");
  await Promise.all([
    copyFigureAssets(out,root,sourceRoot),
    copyFile(join(sourceRoot,"medstep-document-loader.mjs"),join(out,"load.mjs")),
    copyFile(join(sourceRoot,"medstep-document-fonts.mjs"),join(out,"font-repair.mjs")),
    ...["pdf.mjs","pdf.worker.mjs"].map(name=>copyFile(join(pdf,"legacy/build",name),join(out,name))),
    ...["cmaps","standard_fonts","wasm","iccs"].map(name=>cp(join(pdf,name),join(out,name),{recursive:true})),
    ...["tesseract.min.js","worker.min.js"].map(name=>copyFile(join(tess,"dist",name),join(ocr,name))),
    ...["tesseract-core-lstm.js","tesseract-core-lstm.wasm","tesseract-core-simd-lstm.js","tesseract-core-simd-lstm.wasm"].map(name=>copyFile(join(core,name),join(ocr,name))),
    ...["ara","eng"].map(name=>copyFile(join(root,"models",name+".traineddata"),join(ocr,"models",name+".traineddata"))),
    copyFile(join(pdf,"LICENSE"),join(out,"PDFJS-LICENSE.txt")),
    copyFile(join(tess,"LICENSE.md"),join(ocr,"TESSERACT-LICENSE.txt")),
    copyFile(join(core,"LICENSE"),join(ocr,"CORE-LICENSE.txt")),
    copyFile(join(deps,"pdf-lib","LICENSE.md"),join(out,"PDFLIB-LICENSE.txt")),
    copyFile(join(root,"models","LICENSE"),join(ocr,"models","LICENSE")),
    build({entryPoints:[join(deps,"pdf-lib","es/index.js")],bundle:true,format:"iife",globalName:"PDFLib",minify:true,
      legalComments:"inline",outfile:join(out,"pdf-lib.min.js")})
  ]);
}
