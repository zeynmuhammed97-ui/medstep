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
export async function writeSchoolFrameAssets(directory,source){
  const {manifest,parts}=bundleSchoolFrame(source),partDirectory=join(directory,"frame-parts",manifest.revision);
  await mkdir(partDirectory,{recursive:true});
  await Promise.all(parts.map((part,i)=>writeFile(join(partDirectory,i+".json"),JSON.stringify(part))));
  await Promise.all([writeFile(join(directory,"frame-manifest.json"),JSON.stringify(manifest)),writeFile(join(directory,"frame-package.bin"),packSchoolFrame(source))]);
}
