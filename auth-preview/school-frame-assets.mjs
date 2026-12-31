import {gzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";
import {join} from "node:path";
const partSize=512*1024;
export function bundleSchoolFrame(source){
  const revision=createHash("sha256").update(source,"utf8").digest("hex");
  const parts=[];
  for(let i=0;i<source.length;i+=partSize)parts.push(source.slice(i,i+partSize));
  return {manifest:{version:1,revision,characters:source.length,count:parts.length},parts};
}
export function packSchoolFrame(source){
  const hash=createHash("sha256").update(source,"utf8").digest("hex");
  return Buffer.concat([Buffer.from(hash+"\n","ascii"),gzipSync(Buffer.from(source),{level:6})]);
}
// Embed the exact built source as INERT JSON in the school navigation response.
// Escaping every "<" prevents any embedded markup or script closing tag from
// being interpreted in the parent document. The parent validates its digest
// after enrollment, then mounts only in the existing opaque sandbox.
export function embedSchoolBoot(page,source) {
  const payload=JSON.stringify(source).replace(/</g,"\\u003c");
  const embedded='<script id="medstepSchoolBoot" type="application/json">'+payload+'</script>';
  if(!page.endsWith("</body></html>")||page.includes('id="medstepSchoolBoot"'))throw Error("Invalid school entry shell");
  const document=page.replace(/<\/body><\/html>$/,()=>embedded+"</body></html>");
  if(Buffer.byteLength(document)>20000000||gzipSync(document).length>1024*1024)throw Error("Embedded school navigation exceeds boot budget");
  return document;
}
export async function writeSchoolFrameAssets(directory,source,focusPayload=null,curriculumPayload=null){
  const {manifest,parts}=bundleSchoolFrame(source),partDirectory=join(directory,"frame-parts",manifest.revision);
  await mkdir(partDirectory,{recursive:true});
  await Promise.all(parts.map((part,i)=>writeFile(join(partDirectory,i+".json"),JSON.stringify(part))));
  const packed=packSchoolFrame(source);
  const documentDirectory=join(directory,"frame-document");
  const json=JSON.stringify(source);
  if(Buffer.byteLength(json)>20000000||gzipSync(json).length>1024*1024)throw Error("School document exceeds boot budget");
  await mkdir(documentDirectory,{recursive:true});
  await writeFile(join(documentDirectory,manifest.revision+".json"),json);
  if(focusPayload!==null){
    if(packed.length>1024*1024)throw Error("School boot exceeds 1 MiB budget");
    const digest=createHash("sha256").update(focusPayload).digest("hex");
    if(!source.includes('<meta name="medstep-school-focus-revision" content="'+digest+'">'))throw Error("Focus revision mismatch");
    const focusDirectory=join(directory,"focus-resources");await mkdir(focusDirectory,{recursive:true});
    await writeFile(join(focusDirectory,digest+".json"),focusPayload);
  }
  if(curriculumPayload!==null){
    if(Buffer.byteLength(curriculumPayload)>100000)throw Error("Curriculum resource exceeds pilot budget");
    const digest=createHash("sha256").update(curriculumPayload).digest("hex");
    if(!source.includes('<meta name="medstep-school-curriculum-revision" content="'+digest+'">'))throw Error("Curriculum revision mismatch");
    const folder=join(directory,"curriculum-resources");await mkdir(folder,{recursive:true});
    await writeFile(join(folder,digest+".json"),curriculumPayload);
  }
  await Promise.all([writeFile(join(directory,"frame-manifest.json"),JSON.stringify(manifest)),writeFile(join(directory,"frame-package.bin"),packed)]);
}

// Only the injected school code is compacted; the original university assets
// remain byte-for-byte unchanged. The same routine is used by browser tests.
export async function minifySchoolScript(source){
  const {transform}=await import("esbuild");
  return (await transform(source,{loader:"js",minify:true,charset:"utf8",legalComments:"none"})).code;
}

// Compact whitespace only in copied classic school scripts (not identifiers,
// syntax, or the university's actual published files). This protects the
// navigation budget as curriculum content grows.
export async function compactOriginalSchoolScript(source){
  const {transform}=await import("esbuild");
  return (await transform(source,{loader:"js",minifyWhitespace:true,charset:"utf8",legalComments:"inline"})).code;
}
