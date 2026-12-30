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
export async function writeSchoolFrameAssets(directory,source,focusPayload=null){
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
  await Promise.all([writeFile(join(directory,"frame-manifest.json"),JSON.stringify(manifest)),writeFile(join(directory,"frame-package.bin"),packed)]);
}
