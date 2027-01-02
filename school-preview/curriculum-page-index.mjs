// Data-only retrieval. No PDF parsing, OCR, or model call at runtime.
// Call with an explicitly selected grade, subject and edition. Keep unpublished source bundles private.
export function createCurriculumPageIndex(bundles){
// All helpers are local so the isolated school frame can embed this function.
// Index bundles are JSON-only data; keep isolation compatible with isolated VM/frame.
const clone=value=>JSON.parse(JSON.stringify(value));
const hash=/^[a-f0-9]{64}$/;
const text=v=>typeof v==='string'&&v.trim().length>0;
const pageNo=v=>Number.isSafeInteger(v)&&v>0;
const normalize=v=>String(v??'').normalize('NFKC').replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)<1776?1632:1776))).replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').trim().replace(/\s+/g,' ').toLowerCase();
const key=(...values)=>JSON.stringify(values);
const matchScope=(book,scope)=>book.grade===scope.grade&&book.subject===scope.subject&&book.edition===scope.edition&&(scope.volume===undefined||book.volume===scope.volume);
function checkScope(scope){if(!Number.isInteger(scope?.grade)||!text(scope.subject)||!text(scope.edition))throw new Error('grade, subject and edition required');}
function validate(b){
 const s=b?.source;
 if(b?.schemaVersion!==1||!s||!hash.test(s.sha256)||s.id!==`sha256:${s.sha256}`||!Number.isInteger(s.grade)||s.grade<1||s.grade>12||![s.subject,s.edition,s.volume,s.title].every(text)||!pageNo(s.pdfPageCount)||!Array.isArray(b.pages))throw new Error('invalid source');
 const pdf=new Set(),printed=new Set();
 for(const p of b.pages){
  if(!pageNo(p.pdfPage)||p.pdfPage>s.pdfPageCount||!pageNo(p.printedPage)||!hash.test(p.imageSha256)||!text(p.image)||!['draft','reviewed'].includes(p.review)||!Array.isArray(p.sections)||!Array.isArray(p.exercises)||pdf.has(p.pdfPage)||printed.has(p.printedPage))throw new Error('invalid or duplicate page mapping');
  pdf.add(p.pdfPage);printed.add(p.printedPage);
  if(p.review==='reviewed'){
   if(!['partial','complete'].includes(p.coverage)||p.reviewedImageSha256!==p.imageSha256||!text(p.lessonId)||!text(p.lessonTitle)||!text(p.unit)||!text(p.reviewNote)||!Array.isArray(p.aliases)||!p.aliases.every(text))throw new Error('missing review evidence');
   const ids=new Set();
   for(const x of p.exercises){if(!text(x.number)||!text(x.section)||!text(x.prompt)||!text(x.solution)||ids.has(key(x.section,x.number)))throw new Error('invalid or duplicate reviewed exercise');ids.add(key(x.section,x.number));}
   if(!p.sections.every(x=>text(x.kind)&&text(x.text)))throw new Error('invalid reviewed section');
  }
 }
}
const result=matches=>matches.length===1?{status:'found',...matches[0]}:matches.length?{status:'ambiguous',matches:matches.map(x=>x.reference)}:{status:'not-found'};
 const books=[],identities=new Set();
 for(const bundle of bundles){validate(bundle);const b=clone(bundle),identity=key(b.source.grade,b.source.subject,b.source.edition,b.source.volume);
  if(identities.has(identity))throw new Error('duplicate book edition and volume');identities.add(identity);books.push(b);
 }
 const records=[];
 for(const {source:s,pages} of books)for(const p of pages)if(p.review==='reviewed'){
  const reference={sourceId:s.id,grade:s.grade,subject:s.subject,edition:s.edition,volume:s.volume,title:s.title,unit:p.unit,lessonId:p.lessonId,lessonTitle:p.lessonTitle,printedPage:p.printedPage,pdfPage:p.pdfPage,imageSha256:p.imageSha256,coverage:p.coverage};
  records.push({reference,aliases:[p.lessonTitle,...p.aliases],sections:p.sections,exercises:p.exercises});
 }
 function scoped(scope){checkScope(scope);return records.filter(x=>matchScope(x.reference,scope));}
 return Object.freeze({
  definition(scope,term){
    // Rank whole phrases in reviewed sentences, never arbitrary substrings.
    const tokens=x=>(normalize(x).match(/[ء-ي0-9]+/g)||[]).map(w=>w.replace(/^(?:وال|ال)(?=...)/,""));
    const phrase=tokens(term).join(" ");
    if(phrase.length<3)return null;
    const candidates=[];
    for(const p of scoped(scope)){
      const title=p.aliases.some(a=>tokens(a).join(" ")===phrase);
      for(const section of p.sections){
        for(const sentence of section.text.split(/(?<=[.؟!])\s+|\n+/)){
          const words=tokens(sentence).join(" ");
          const start=(" "+words+" ").indexOf(" "+phrase+" ");
          if(start<0)continue;
          const score=(start===0?8:0)+(title?4:0)+(section.kind==="example"?0:2);
          if(score<4&&tokens(term).length===1)continue;
          candidates.push({p,sentence,score});
        }
      }
    }
    candidates.sort((a,b)=>b.score-a.score||a.p.reference.printedPage-b.p.reference.printedPage);
    const best=candidates[0];
    if(!best)return null;
    const tied=candidates.filter(c=>c.score===best.score);
    const lessons=new Set(tied.map(({p})=>JSON.stringify([p.reference.sourceId,p.reference.lessonId,p.reference.volume])));
    if(lessons.size>1)return {choices:[...new Set(tied.map(c=>c.p.reference.lessonTitle+" ص "+c.p.reference.printedPage))].slice(0,4)};
    return clone({page:best.p,sentence:best.sentence});
  },
  related(scope,query){
    // Match mathematical concepts in reviewed titles and sections within one edition.
    const groups=[/مساح|سطح/,/مثلث|تلات اضلاع|ثلاث اضلاع/,/مستطيل|اوضه|غرفه/,/محيط|حول الشكل/,/جمع|بضيف|زائد|بزيد/,/طرح|بنقص|ناقص/,/كسر|كسور|مقام/,/عشري|فاصله/,/ضرب|بضرب/,/قسم|وزع بالتساوي/,/تقريب|بقرب|لاقرب/,/عدد|اعداد|رقم|ارقام/,/قياس|بقيس/,/زاوي|زوايا/,/احداثي|محورين/,/شبك|نقطه/,/طول|مسافه/,/متر|سنتي/,/زمن|وقت/,/دقيقه|ساعه/,/كتله|وزن/,/كيلو|غرام/,/ترتيب|برتب/,/مقارنه|بقارن|اكبر واصغر/];
    const clean=x=>x.replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/[ً-ْ]/g,"");
    const concepts=groups.filter(g=>g.test(clean(query)));
    if(concepts.length<2)return null;
    const ranked=[];
    for(const p of scoped(scope)){
      const title=clean(p.aliases.join(" ")),body=clean(p.sections.map(s=>s.text).join(" "));
      if(!concepts.every(g=>g.test(title)||g.test(body)))continue;
      const score=concepts.filter(g=>g.test(title)).length;
      if(score)ranked.push({p,score});
    }
    ranked.sort((a,b)=>b.score-a.score);
    const best=ranked[0];
    if(!best||ranked.some(x=>x.score===best.score&&x.p.reference.lessonId!==best.p.reference.lessonId))return null;
    return clone(best.p);
  },
  scopes(grade,subject){return books.filter(b=>(grade===undefined||b.source.grade===grade)&&b.source.subject===subject).map(b=>({grade:b.source.grade,subject:b.source.subject,edition:b.source.edition,volume:b.source.volume}));},
  page(scope,n){return clone(result(scoped(scope).filter(x=>x.reference.printedPage===Number(normalize(n))).map(({reference,sections,exercises})=>({reference,sections,exercises}))));},
  exercise(scope,n,number,section){const list=[];for(const p of scoped(scope).filter(x=>x.reference.printedPage===Number(normalize(n))))for(const x of p.exercises)if(normalize(x.number)===normalize(number)&&(section===undefined||normalize(x.section)===normalize(section)))list.push({reference:{...p.reference,exerciseNumber:x.number,section:x.section},exercise:x});return clone(result(list));},
  lesson(scope,topic){const q=normalize(topic);if(!q)return [];return clone(scoped(scope).filter(p=>p.aliases.some(a=>normalize(a)===q)).map(({reference,sections,exercises})=>({reference,sections,exercises})).sort((a,b)=>a.reference.printedPage-b.reference.printedPage));}
 });
}
