// Private offline importer. Usage: node index-school-book.mjs review-dir toc.json approved.json new-output-dir
// toc.json: {sourceId,entries:[{unit,start,title,kind:"lesson"|"review"}]}; starts are printed pages.
// approved.json is a separately reviewed study-note bundle, never inferred from OCR. Use "-" for none.
import {readFileSync as read,mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {createCurriculumPageIndex} from "../school-preview/curriculum-page-index.mjs";
const rules={example:/مثال|مثلا/,exercise:/تدرب|احسب|أحسب|اختر|تحقق من فهمك|أجب|؟/,table:/جدول|(?:\d+\s+){3}\d+/,formula:/[÷×=]|\d\s*[-+/<>]\s*\d/,figure:/الشكل|المخطط|الرسم|البياني|الشبكة/,rule:/قاعدة|نسمي|نقول|تعريف|نتعلم/};
export function partition(book,toc,approved){
 const {source,pages}=book, entries=toc.entries;
 createCurriculumPageIndex([book]);
 if(source.id!==toc.sourceId||!Array.isArray(entries)||!entries.length)throw Error("Wrong or empty contents");
 const first=pages[0].printedPage,last=pages.at(-1).printedPage;
 if(pages.some((p,i)=>p.printedPage!==first+i||p.pdfPage!==pages[0].pdfPage+i))throw Error("Check missing or reordered pages");
 const groups=entries.map((e,i)=>{
  if(!Number.isSafeInteger(e.start)||e.start<first||e.start>last||(i&&entries[i-1].start>=e.start)||!e.unit||!e.title?.trim()||!["lesson","review"].includes(e.kind))throw Error("Invalid contents boundary");
  return {...e,end:(entries[i+1]?.start??last+1)-1,pages:[]};
 });
 const verified=new Map();
 if(approved){
  createCurriculumPageIndex([approved]);
  for(const k of ["id","grade","edition","volume","subject","pdfPageCount"])if(source[k]!==approved.source[k])throw Error("Different edition");
  for(const p of approved.pages)if(p.review==="reviewed")verified.set(p.printedPage,p);
 }
 const front=[],accepted=[];
 let cursor=-1;
 for(const p of pages){
  const n=p.printedPage;
  if(groups[cursor+1]?.start===n)cursor++;
  const g=groups[cursor],v=verified.get(n);
  if(v){
   if(!g||v.lessonTitle!==g.title||v.pdfPage!==p.pdfPage||v.imageSha256!==p.imageSha256)throw Error("Review mismatch at "+n);
   verified.delete(n);accepted.push(v);
  }
  const blocks=String(p.candidateText??"").split(/\n\s*\n/).filter(s=>s.trim()).map(text=>{
   const normalized=text.replace(/[\u064b-\u065f\u0640]/g,"");
   return {text,tags:Object.keys(rules).filter(k=>rules[k].test(normalized))};
  });
  (g?.pages??front).push({printed:n,pdf:p.pdfPage,image:p.image,imageSha256:p.imageSha256,coverage:v?.coverage??"draft",priority:!blocks.length||!!p.reviewHints?.needsAttention,blocks});
 }
 if(verified.size)throw Error("Unmatched reviews");
 return {sourceId:source.id,front,groups,acceptedPages:accepted.map(p=>p.printedPage)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [dir,toc,approved,out]=process.argv.slice(2);
 const json=p=>JSON.parse(read(p,"utf8"));
 const book=json(join(dir,"bundle.json"));
 for(const p of book.pages){
  if(p.image!=="pages/"+String(p.pdfPage).padStart(4,"0")+".png"||createHash("sha256").update(read(join(dir,p.image))).digest("hex")!==p.imageSha256)throw Error("Image mismatch "+p.pdfPage);
 }
 const result=partition(book,json(toc),approved==="-"?null:json(approved));
 mkdirSync(out);
 const save=(name,value)=>writeFileSync(join(out,name),JSON.stringify(value,null,2));
 const groups=result.groups.map(({pages,...g})=>{
  const file=g.start+".json";
  save(file,{sourceId:result.sourceId,...g,pages});
  return {...g,file,count:pages.length,priority:pages.filter(p=>p.priority).map(p=>p.printedPage)};
 });
 save("manifest.json",{...result,groups});
 console.log(groups.length,"groups",book.pages.length,"pages",result.acceptedPages.length,"previously reviewed");
}
