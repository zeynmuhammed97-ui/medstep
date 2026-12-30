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
export async function writeSchoolFrameAssets(directory,source){
  const {manifest,parts}=bundleSchoolFrame(source),partDirectory=join(directory,"frame-parts",manifest.revision);
  await mkdir(partDirectory,{recursive:true});
  await Promise.all(parts.map((part,i)=>writeFile(join(partDirectory,i+".json"),JSON.stringify(part))));
  await writeFile(join(directory,"frame-manifest.json"),JSON.stringify(manifest));
}
