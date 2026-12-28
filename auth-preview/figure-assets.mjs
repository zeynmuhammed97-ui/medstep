// Staging build only. Extract verified data files, never execute wheel/npm hooks.
import {createHash} from "node:crypto";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {join} from "node:path";
import {mkdir,readFile,copyFile,writeFile} from "node:fs/promises";
const run=promisify(execFile);
async function pinned(root,name,url,hash){
  const path=join(root,name);
  const matches=async()=>createHash("sha256").update(await readFile(path)).digest("hex")===hash;
  if(!await matches().catch(()=>false)){
    await run("curl",["-fsSL","--retry","2","--max-time","90","-o",path,url]);
    if(!await matches())throw Error("Unexpected figure dependency: "+name);
  }
  return path;
}
export async function copyFigureAssets(directory,root,sourceRoot){
  const out=join(directory,"figures");
  await mkdir(out,{recursive:true});
  const [wheel,runtime,ortLicense,paddleLicense]=await Promise.all([
    pinned(root,"rapidocr-1.4.4.whl","https://files.pythonhosted.org/packages/ba/12/1e5497183bdbe782dbb91bad1d0d2297dba4d2831b2652657f7517bfc6df/rapidocr_onnxruntime-1.4.4-py3-none-any.whl","971d7d5f223a7a808662229df1ef69893809d8457d834e6373d3854bc1782cbf"),
    pinned(root,"ort-1.22.tgz","https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.22.0.tgz","e293551f9d36d003e293d0f2937fee7b3dfdcef76d71d1449b55e2d4157c7aea"),
    pinned(root,"ort-license.txt","https://raw.githubusercontent.com/microsoft/onnxruntime/v1.22.0/LICENSE","2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c"),
    pinned(root,"paddle-license.txt","https://raw.githubusercontent.com/PaddlePaddle/PaddleOCR/release/2.8/LICENSE","ff6311c56c1b22c9209c96cc8afc16da91c24ee55a15e14ebc46fe1960dbd856")
  ]);
  const {stdout}=await run("unzip",["-p",wheel,"rapidocr_onnxruntime/models/ch_PP-OCRv4_rec_infer.onnx"],{encoding:"buffer",maxBuffer:12000000});
  await Promise.all([
    writeFile(join(out,"rec.onnx"),stdout),
    run("tar",["-xzf",runtime,"-C",out,"--strip-components=2",...["ort.wasm.min.mjs","ort-wasm-simd-threaded.mjs","ort-wasm-simd-threaded.wasm"].map(n=>"package/dist/"+n)]),
    copyFile(ortLicense,join(out,"ONNXRUNTIME-LICENSE.txt")),
    copyFile(paddleLicense,join(out,"PADDLEOCR-LICENSE.txt")),
    copyFile(join(sourceRoot,"medstep-figure-reader.mjs"),join(out,"reader.mjs")),
    copyFile(join(sourceRoot,"medstep-figure-worker.mjs"),join(out,"figure-worker.mjs"))
  ]);
}
