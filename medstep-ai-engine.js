/* MedStep AI local lecture index and retrieval engine.
   Local extraction by default; optional explicit, authenticated vision callback. */
(function () {
  "use strict";

  const DB_NAME = "medstep_ai_local";
  const DB_VERSION = 4;
  const EXTRACTION_VERSION = 54;
  const COMPATIBLE_EXTRACTION_VERSION = 50;
  const CHUNK_STORE = "lecture_chunks";
  const META_STORE = "lecture_meta";
  const SOURCE_STORE = "lecture_sources";
  const CHAT_STORE = "chat_conversations";
  const PREPARATION_STORE = "lecture_preparation_pages";
  const MAX_CHAT_MESSAGES = 30;
  const MAX_CHUNK_CHARS = 1100;
  const CHUNK_OVERLAP = 140;
  const SEARCH_CACHE_LIMIT = 2;

  let dbPromise = null;
  const searchIndexCache = new Map();

  function invalidateSearchIndex(lectureId) {
    searchIndexCache.delete(String(lectureId));
  }

  function rememberSearchIndex(lectureId, value) {
    const id = String(lectureId);
    searchIndexCache.delete(id);
    searchIndexCache.set(id, value);
    while (searchIndexCache.size > SEARCH_CACHE_LIMIT) {
      searchIndexCache.delete(searchIndexCache.keys().next().value);
    }
    return value;
  }

  const STOP_WORDS = new Set([
    "من", "في", "على", "الى", "إلى", "عن", "مع", "هذا", "هذه", "ذلك",
    "تلك", "هو", "هي", "هم", "هن", "كان", "كانت", "يكون", "تكون",
    "ما", "ماذا", "متى", "اين", "أين", "كيف", "هل", "لم", "لن", "لا",
    "ثم", "او", "أو", "و", "ف", "ب", "ل", "الذي", "التي", "الذين",
    "اللاتي", "كل", "بعض", "أي", "اي", "كما", "قد", "بعد", "قبل",
    "بين", "عند", "حتى", "اذا", "إذا", "أن", "إن", "ان", "there",
    "where", "when", "what", "which", "with", "from", "into", "that",
    "this", "are", "was", "were", "the", "and", "for", "has", "have"
  ]);

  // PDF.js may emit NUL/control characters for broken ToUnicode maps.
  // Keep legitimate whitespace and Arabic bidi marks out of this check.
  function countBrokenGlyphs(value) {
    return (String(value || "").match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}\p{Cs}\p{Cn}]/gu) || []).length;
  }

  // Office PDFs often encode standalone list markers in a separate symbol
  // font as private-use characters. Do not treat that entire page as damaged.
  // Never normalize embedded/unknown PUA, controls, or an ordinary text font.
  function normalizePdfListMarkers(items) {
    const marker = /^[\uF076\uF0A7\uF0B6\uF0FC\uF0FD]$/u;
    const fonts = new Map();
    let bodyLetters = 0;
    for (const item of items || []) {
      const text = String(item?.str || "").trim();
      if (!text) continue;
      bodyLetters += (text.match(/\p{L}/gu) || []).length;
      if (!item.fontName) continue;
      const entry = fonts.get(item.fontName) || { markers: 0, other: 0 };
      if (marker.test(text)) entry.markers++; else entry.other++;
      fonts.set(item.fontName, entry);
    }
    if (bodyLetters < 80) return items;
    return (items || []).map(item => {
      const value = String(item?.str || "").trim(), font = fonts.get(item?.fontName);
      if (!marker.test(value) || !font || font.other || !font.markers) return item;
      // A font containing exclusively these isolated markers is distinct
      // from the actual body font, even if PDF.js reports a generic family.
      const symbol = value === "\uF0FC" ? "✓" : value === "\uF0FD" ? "☒" : "•";
      return { ...item, str: symbol };
    });
  }

  const unreadableMarker = "[موضع غير مقروء]";
  const brokenPattern = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}\p{Cs}\p{Cn}]+/gu;

  function pageMarginKey(item, viewport, pageNumber) {
    const text = String(item?.str || "").normalize("NFKC").trim();
    const tr = item?.transform;
    if (!text || text.length > 100 || !tr || !viewport?.width || !viewport?.height) return "";
    const [x, y] = viewport.convertToViewportPoint ? viewport.convertToViewportPoint(tr[4], tr[5]) : [tr[4], viewport.height - tr[5]];
    const top = y / viewport.height, left = x / viewport.width;
    if (!Number.isFinite(top) || !Number.isFinite(left) || top < 0 || top > 1) return "";
    const horizontal = Math.abs(tr[1] || 0) < Math.abs(tr[0] || 1) * .15;
    const side = horizontal && top <= .065 ? "top" : horizontal && top >= .935 ? "bottom" : "";
    // Repeated diagonal watermarks may be removed only on an exact textual
    // and positional match on several pages, not just because they are angled.
    const diagonal = !horizontal && text.length >= 5 && text.length <= 80 &&
      Math.abs(tr[0] || 0) > 1 && Math.abs(tr[1] || 0) > 1;
    if (!side && !diagonal) return "";
    const digits = text.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)%16));
    const label = side === "bottom" && /^\d{1,4}$/.test(digits) && +digits === pageNumber ? "#physical-page-number" : text;
    return [side || "diagonal", Math.round(left*25), Math.round(top*50), label].join("|");
  }

  async function sampleDocumentMargins(pdf, signal) {
    const content = new Map(), counts = new Map();
    if (pdf.numPages < 4) return { content, keys:new Set() };
    const sample = [...new Set([...Array.from({length:Math.min(16,pdf.numPages)},(_,i)=>i+1),
      ...Array.from({length:Math.min(8,pdf.numPages)},(_,i)=>pdf.numPages-i)])].sort((a,b)=>a-b);
    let successes = 0;
    for (const n of sample) {
      signal?.throwIfAborted();
      let page;
      try {
        page = await pdf.getPage(n);
        const data = await page.getTextContent({disableNormalization:true});
        content.set(n, data);
        const vp = page.getViewport({scale:1});
        const keys = new Set(data.items.map(item=>pageMarginKey(item,vp,n)).filter(Boolean));
        for (const key of keys) counts.set(key,(counts.get(key)||0)+1);
        successes++;
      } catch (_) { signal?.throwIfAborted(); }
      finally { page?.cleanup?.(); }
    }
    const threshold = Math.max(3, Math.ceil(successes*.25));
    return {content, keys:new Set([...counts].filter(([,count])=>count>=threshold).map(([key])=>key))};
  }

  function isAdministrativeNote(text) {
    const normalized = String(text||"").normalize("NFKC").replace(/[\u200b-\u200f\u0640\u064b-\u065f]/gu,"")
      .replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/[:：،.!؟]/g," ").replace(/\s+/g," ").trim();
    return /(?:دون ملاحظاتك|اضف بار\s*كو\s*د قناه دفعتكم)/u.test(normalized) &&
      !normalized.replace(/(?:دون ملاحظاتك|اضف بار\s*كو\s*د قناه دفعتكم)/gu," ").replace(/[\s\p{N}\p{P}\p{S}]+/gu,"");
  }

  // The illustration matcher deliberately excludes whole-page scans.
  // Text extraction needs a different measure: union of *all* raster areas.
  function rasterCoverage(operators, ops, viewport, multiply) {
    if (!operators?.fnArray || !ops || !viewport?.width || !viewport?.height || !multiply || !viewport.convertToViewportPoint) return 0;
    const occupied = new Set(), stack = [];
    let matrix=[1,0,0,1,0,0];
    const imageOps=new Set([ops.paintImageXObject,ops.paintInlineImageXObject,ops.paintJpegXObject].filter(Number.isInteger));
    operators.fnArray.forEach((op,i)=>{
      const args=operators.argsArray[i];
      if(op===ops.save||op===ops.paintFormXObjectBegin){stack.push(matrix);if(op===ops.paintFormXObjectBegin&&args?.[0])matrix=multiply(matrix,args[0]);}
      else if(op===ops.restore||op===ops.paintFormXObjectEnd)matrix=stack.pop()||[1,0,0,1,0,0];
      else if(op===ops.transform)matrix=multiply(matrix,args);
      else if(imageOps.has(op)){
        const [a,b,c,d,x,y]=matrix;
        const pts=[[x,y],[x+a,y+b],[x+c,y+d],[x+a+c,y+b+d]].map(pt=>viewport.convertToViewportPoint(...pt));
        const loX=Math.max(0,Math.floor(Math.min(...pts.map(pt=>pt[0]))/viewport.width*24));
        const hiX=Math.min(24,Math.ceil(Math.max(...pts.map(pt=>pt[0]))/viewport.width*24));
        const loY=Math.max(0,Math.floor(Math.min(...pts.map(pt=>pt[1]))/viewport.height*24));
        const hiY=Math.min(24,Math.ceil(Math.max(...pts.map(pt=>pt[1]))/viewport.height*24));
        for(let row=loY;row<hiY;row++)for(let col=loX;col<hiX;col++)occupied.add(row*24+col);
      }
    });
    return occupied.size/576;
  }

  // Recover the actual missing glyphs from a small rendered line. A wildcard
  // represents only an explicitly broken glyph, never an intact Arabic word,
  // number, operator or punctuation. Require an unambiguous OCR match.
  function repairNativeItemFromCrop(value, recognized, confidence, wordEvidence=[]) {
    const original=String(value||"").replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]/gu,c=>c.normalize("NFKC"));
    if(!countBrokenGlyphs(original))return original;
    const wordPattern=/[\p{L}\p{M}\uFFFD\p{Co}\p{Cs}\p{Cn}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]+/gu;
    const source=[...original.matchAll(wordPattern)];
    const observed=String(recognized||"").normalize("NFKC").replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/gu,"");
    const candidates=[...observed.matchAll(/[\p{L}\p{M}]+/gu)].map(m=>m[0]);
    const canonical=s=>s.normalize("NFKC").replace(/ی/g,"ي").replace(/ھ/g,"ه").replace(/[\p{M}\u0640]/gu,"");
    const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
    const repairs=[];
    for(let i=0;i<source.length;i++){
      const entry=source[i], token=entry[0];
      if(!countBrokenGlyphs(token)|| /\p{N}/u.test(token) || !/\p{Script=Arabic}/u.test(token))continue;
      // Do not allow an embedded numeric token such as 12�5 to be repaired.
      if(/\p{N}/u.test(original[entry.index-1]||"")||/\p{N}/u.test(original[entry.index+token.length]||""))continue;
      const pieces=canonical(token).split(brokenPattern);
      const known=pieces.join("");
      if(known.length<2||pieces.length<2||pieces.length>4||!/^[\p{Script=Arabic}]+$/u.test(known))continue;
      const pattern=new RegExp("^"+pieces.map(escape).join("([\\p{Script=Arabic}]{1,4})")+"$","u");
      const before=i>0&&!countBrokenGlyphs(source[i-1][0])?canonical(source[i-1][0]):"";
      const after=i+1<source.length&&!countBrokenGlyphs(source[i+1][0])?canonical(source[i+1][0]):"";
      const matches=new Set();
      for(let j=0;j<candidates.length;j++){
        const candidate=canonical(candidates[j]), match=pattern.exec(candidate);
        if(!match||!match.slice(1).every(part=>/^\p{L}+$/u.test(part)))continue;
        const scores=wordEvidence.filter(w=>canonical(String(w.text||"")).replace(/[^\p{L}]/gu,"")===candidate)
          .map(w=>Number(w.confidence)).filter(Number.isFinite);
        const score=scores.length?Math.min(...scores):Number(confidence);
        if(!Number.isFinite(score)||score<65)continue;
        const left=before&&j>0&&canonical(candidates[j-1])===before;
        const right=after&&j+1<candidates.length&&canonical(candidates[j+1])===after;
        // A short damaged word may have many valid completions. Require both
        // immediate neighbors. For a longer isolated word, the crop itself is
        // the spatial anchor; a unique exact match is enough at confidence 75.
        if(known.length<3 ? !(left&&right) : !(left||right||score>=75))continue;
        let slot=0;const replacement=token.replace(brokenPattern,()=>match[++slot]);
        if(replacement!==token)matches.add(replacement);
      }
      if(matches.size===1)repairs.push({index:entry.index,length:token.length,replacement:[...matches][0]});
    }
    let result=original;
    for(const edit of repairs.reverse())result=result.slice(0,edit.index)+edit.replacement+result.slice(edit.index+edit.length);
    return result;
  }

  // PDFs may split a single Arabic word into several adjacent glyph items
  // (e.g. a prefix, one letter and a broken ligature). Rejoin only touching
  // fragments of the same font/baseline in existing logical RTL order.
  function joinDamagedNativeFragments(items) {
    const out=[];
    const touches=(a,b)=>{
      if(!a?.transform||!b?.transform||a.dir!=="rtl"||b.dir!=="rtl"||a.fontName!==b.fontName)return false;
      const x=a.transform[4]-(b.transform[4]+b.width);
      return Math.abs(a.transform[5]-b.transform[5])<.5&&Number.isFinite(x)&&Math.abs(x)<.75&&
        /[\p{Script=Arabic}\uFFFD]$/u.test(a.str||"")&&/^[\p{Script=Arabic}\uFFFD]/u.test(b.str||"");
    };
    for(const item of items){
      if(!countBrokenGlyphs(item.str)){out.push(item);continue;}
      let merged=item;
      for(let n=0;n<3;n++){
        const previous=out.at(-1);
        if(!touches(previous,merged)||String(previous.str||"").normalize("NFKC").length>5||/\s/u.test(previous.str))break;
        out.pop();
        const left=merged.transform[4],right=Math.max(previous.transform[4]+previous.width,left+merged.width);
        merged={...merged,str:previous.str+merged.str,width:right-left};
      }
      out.push(merged);
    }
    return out;
  }

  function nativeDamageCrop(page, item, items, expanded=false) {
    const base=page.getViewport({scale:1}), tr=item?.transform;
    if(!tr||!base?.convertToViewportPoint||(Number(base.rotation)||0)%360||!Number.isFinite(item.width)||item.width<=0||Math.abs(tr[1])>1||Math.abs(tr[2])>1)return null;
    const size=Math.max(Math.abs(tr[0]),Math.abs(tr[3]),item.height||0);
    if(!Number.isFinite(size)||size<2||size>100)return null;
    const row=expanded?items.filter(j=>j?.transform&&String(j.str||"").trim()&&
      Math.abs(j.transform[5]-tr[5])<size*.20&&Math.abs(j.transform[4]-tr[4])<200&&Math.abs(j.transform[1])<1):[item];
    const xs=row.filter(j=>Number.isFinite(j.width)).map(j=>[j.transform[4],j.transform[4]+j.width]);
    if(!xs.length)return null;
    const [x0,baseline]=base.convertToViewportPoint(Math.min(...xs.map(x=>x[0])),tr[5]);
    const [x1]=base.convertToViewportPoint(Math.max(...xs.map(x=>x[1])),tr[5]);
    const left=Math.max(0,Math.min(x0,x1)-5),right=Math.min(base.width,Math.max(x0,x1)+5);
    const top=Math.max(0,baseline-size*1.25),bottom=Math.min(base.height,baseline+size*.45);
    if(right-left<2||bottom-top<2)return null;
    const scale=Math.min(5,Math.max(3,48/size),Math.sqrt(1800000/((right-left)*(bottom-top))));
    return {left,top,width:right-left,height:bottom-top,scale};
  }

  function cropWordEvidence(data) {
    if(Array.isArray(data?.words)&&data.words.length)return data.words;
    return (data?.blocks||[]).flatMap(block=>(block.paragraphs||[]).flatMap(paragraph=>(paragraph.lines||[]).flatMap(line=>line.words||[])));
  }

  async function recognizeNativeCrop(page, bounds, worker, timeout, signal) {
    const canvas=document.createElement("canvas");
    try{
      canvas.width=Math.ceil(bounds.width*bounds.scale);canvas.height=Math.ceil(bounds.height*bounds.scale);
      const context=canvas.getContext("2d",{alpha:false});
      if(!context)throw new Error("تعذّر تجهيز موضع النص");
      const viewport=page.getViewport({scale:bounds.scale});
      const task=page.render({canvasContext:context,viewport,transform:[1,0,0,1,-bounds.left*bounds.scale,-bounds.top*bounds.scale],intent:"print",background:"#ffffff"});
      try{await boundedOcr(task.promise,timeout(),signal);}catch(error){task.cancel?.();throw error;}
      signal?.throwIfAborted();
      const result=await boundedOcr(worker.recognize(canvas,{}, {text:true,blocks:true}),timeout(),signal);
      return result?.data||{};
    }finally{canvas.width=canvas.height=0;}
  }

  function markCorruptText(value) {
    const text=String(value||"");
    return text.replace(brokenPattern,(match,offset)=> {
      const left=text[offset-1]||"",right=text[offset+match.length]||"";
      return match.length<=6&&(/[\p{L}\p{N}]/u.test(left)||/[\p{L}\p{N}]/u.test(right))?unreadableMarker:" ";
    }).replace(/[ \t]+/g," ").trim();
  }

  // Broken Arabic PDF fonts can concatenate entire sentences or reverse
  // common visual labels without emitting a replacement character.
  function hasSuspiciousArabicLayout(value) {
    const text = String(value || "");
    const words = text.match(/\p{Script=Arabic}{15,}/gu) || [];
    return words.some(word => word.length >= 24) || (words.length >= 3 && words.length * 20 >= (text.match(/\p{Script=Arabic}+/gu) || []).length) ||
      /(?:^|\n)\s*(?:[>#*•-]+\s*)?(?:ةمولعم|هيبنت|ةظحلام)(?=\s|[:：])/mu.test(text);
  }

  // A nonempty string is not evidence of a readable page.
  function isReadablePageText(value) {
    const text = String(value || "").trim();
    return countBrokenGlyphs(text) === 0 && !text.includes(unreadableMarker) && !hasSuspiciousArabicLayout(text) && (text.match(/\p{L}/gu) || []).length >= 12;
  }

  // Preserve spatially separated cells when the OCR engine returns geometry.
  // Do not infer columns from flattened text or reverse mixed-language words.
  function formatOcrLayout(data, width) {
    const raw = String(data?.text || "").trim();
    const rows = (Array.isArray(data?.lines) ? data.lines : (data?.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>p.lines||[]))).filter(line =>
      line.bbox && String(line.text || "").trim()).map(line => ({
        text: String(line.text).trim(), box: line.bbox,
        y: (line.bbox.y0 + line.bbox.y1) / 2,
        height: Math.max(1, line.bbox.y1 - line.bbox.y0)
      })).sort((a, b) => a.y - b.y);
    if (!rows.length || !width) return raw;
    const groups = [];
    for (const row of rows) {
      const group = groups.findLast(items => Math.abs(items[0].y - row.y) <=
        Math.min(items[0].height, row.height) * .45 &&
        items.every(other => row.box.x1 + width * .025 < other.box.x0 ||
          other.box.x1 + width * .025 < row.box.x0));
      if (group) group.push(row); else groups.push([row]);
    }
    // Only annotate geometry when more than one visual row shows the same
    // two-column pattern. A single adjacent label/photo caption is not a table.
    if (groups.filter(items => items.length > 1).length < 2) return raw;
    return groups.map(items => items.length === 1 ? items[0].text :
      items.sort((a, b) => b.box.x0 - a.box.x0).map((item, index) =>
        (index === 0 ? "[يمين] " : index === items.length - 1 ? "[يسار] " : "[وسط] ") + item.text).join(" | ")
    ).join("\n");
  }

  // Keep only alternate readings of weak lines. Never keep image buffers or
  // certify a replacement until a separate, context-free reading agrees.
  function weakOcrGap(line){
    return /(?:^|\s)(?:□|\[(?:غير واضح|غير مقروء|موضع غير مقروء)\])(?:\s|$)/u.test(line.text||"") ||
      (line.words||[]).some(w=>/\p{L}/u.test(w.text||"")&&Number(w.confidence)<40);
  }

  async function readWeakLines(candidate,canvas,read,remaining,signal) {
    const lines=candidate.lines||[];
    const weak=lines.filter(l=>l.bbox&&(weakOcrGap(l)||l.words?.some(w=>Number(w.confidence)<(/\p{N}/u.test(w.text)?75:60))))
      .sort((a,b)=>Number(a.confidence)-Number(b.confidence));
    const evidence=[];
    for(const line of weak.slice(0,4)){
      signal?.throwIfAborted();
      if(remaining()<2500)break;
      const from=String(line.text||"").trim();
      const {x0,y0,x1,y1}=line.bbox;
      const h=y1-y0,w=x1-x0;
      if(!(h>=8&&w>h&&w*h<550000&&x0>=0&&y0>=0&&x1<=canvas.width&&y1<=canvas.height)||
         from.length<5||from.length>300||candidate.text.split(from).length!==2)continue;
      const crop=document.createElement("canvas");
      try{
        const scale=Math.min(2,70/h,2600/w);
        crop.width=Math.ceil(w*scale)+24;crop.height=Math.ceil(h*scale)+24;
        const ctx=crop.getContext("2d");
        ctx.fillStyle="white";ctx.fillRect(0,0,crop.width,crop.height);
        ctx.drawImage(canvas,x0,y0,w,h,12,12,w*scale,h*scale);
        const data=await read(crop);
        let to=String(data?.text||"").trim();
        // A two-part RTL heading can come back in display order. Retain the
        // original Latin label, punctuation and position, even in the draft.
        const title=readingKey(from).match(/^([ء-ي]{4,}) ([A-Za-z]+:)$/u);
        const flipped=readingKey(to).match(/^([A-Za-z]+:) ([ء-ي]{4,})$/u);
        if(title&&flipped&&title[2]===flipped[1])to=from.replace(title[1],flipped[2]);
        if(data?.confidence>=80&&to.length<=300&&to.length>=5&&!/[\r\n]/.test(to)&&
           readingKey(from)!==readingKey(to)&&safeLineChange(from,to))
          evidence.push({from,to});
      }finally{crop.width=crop.height=0;}
    }
    return evidence;
  }

  // Only add a short, bounded span confirmed by the crop AND the independent
  // page reader. Never supply a missing number, unit, formula or negation.
  function shortOcrGap(from,to){
    const before=readingKey(from).replace(/\[(?:غير واضح|غير مقروء|موضع غير مقروء)\]/gu,"□").split(" ");
    const after=readingKey(to).split(" ");
    const marker=before.indexOf("□");
    if(marker!==before.lastIndexOf("□")||after.length>70)return false;
    const skip=Number(marker>=0),n=after.length-before.length+skip;
    if(n<1||n>3)return false;
    const anchors=(a,b)=>/^[ء-يA-Za-z]{2,}$/u.test(a)&&/^[ء-يA-Za-z]{2,}$/u.test(b)&&a.length+b.length>=6;
    const allowed=w=>/^[ء-ي]{4,22}$/u.test(w)&&
      !/^[وف]?(?:لا|ليس|لن|لم|غير|دون|بدون|عديم|انعدام|باستثناء|ماعدا|إلا|الا|عدم|ينفي|نفي|موجب|سالب|سلبي|إيجابي|ايجابي|ممنوع|ملغ|ميلي|ملي|غرام|ثوان|دقائق|واحد|اثن|ثلاث|أربع|خمس|ستة|سبع|ثمان|تسع|عشر)/u.test(w);
    let matches=0;
    for(let i=2;i<=before.length-skip-2;i++){
      if(marker>=0&&i!==marker)continue;
      if(!anchors(before[i-2],before[i-1])||!anchors(before[i+skip],before[i+skip+1]))continue;
      if(!after.slice(i,i+n).every(allowed))continue;
      if(before.every((w,j)=>j===marker||w===after[j<i?j:j+n-skip]))matches++;
    }
    return matches===1;
  }

  function safeLineChange(from,to){
    if(shortOcrGap(from,to))return true;
    // Permit spelling repairs only. Lock numeric, scientific and negation tokens.
    const a=readingKey(from).split(" "),b=readingKey(to).split(" ");
    if(a.length!==b.length)return false;
    const editable=s=>/^[\u0621-\u063a\u0641-\u064a]{4,}$/u.test(s)&&!/^(?:بدون|ليست|وليس|وغير|عديم|انعدام|ماعدا|باستثناء)$/u.test(s);
    return a.every((word,i)=>word===b[i]||(editable(word)&&editable(b[i])&&
      Math.abs(word.length-b[i].length)<=2&&word.slice(0,2)===b[i].slice(0,2)));
  }

  function regionalMatch(local,method,row,alternates){
    if(method!=="ocr"||!Array.isArray(alternates)||!alternates.length||alternates.length>4||
       !isReadablePageText(local.replaceAll(unreadableMarker,"□"))||!row.result?.text)return "";
    if(row.result.independentPixels!==true||!Array.isArray(row.result.warnings))return "";
    const fill=row.result.cropConfirmation;
    const backup=row.result.status==="partial"&&typeof fill==="string"&&/^[ء-ي]{4,22}(?: [ء-ي]{4,22}){0,2}$/u.test(fill)&&
      row.result.text.replace(/\[(?:غير واضح|غير مقروء|موضع غير مقروء)\]/u,fill);
    if(!backup&&(row.result.status!=="complete"||row.result.warnings.length))return "";
    const target=" "+readingKey(backup||row.result.text)+" ";
    const lines=local.split("\n");
    let count=0;
    const repaired=lines.map(line=>{
      const change=alternates.find(e=>e?.from===line.trim()&&typeof e.to==="string");
      if(!change||!safeLineChange(change.from,change.to))return line;
      const phrase=" "+readingKey(change.to)+" ";
      if(target.indexOf(phrase)<0||target.indexOf(phrase)!==target.lastIndexOf(phrase))return line;
      if(shortOcrGap(change.from,change.to)&&(lines.filter(v=>v.trim()===change.from).length!==1||(" "+readingKey(local)+" ").includes(phrase)))return line;
      count++;
      return change.to;
    }).join("\n");
    if(backup&&readingKey(repaired)!==readingKey(backup))return "";
    return count&&isReadablePageText(repaired)?repaired:"";
  }

  function ocrCandidate(data, width) {
    const text = formatOcrLayout(data, width);
    const letters = (text.match(/\p{L}/gu) || []).length;
    const confidence = Number(data?.confidence);
    const words=cropWordEvidence(data).filter(word=>/\p{L}|\p{N}/u.test(String(word.text||""))&&Number.isFinite(Number(word.confidence)));
    const weak=words.filter(word=>Number(word.confidence)<60).length;
    // A high average can conceal unreadable rows, labels or numbers. Keep a
    // usable draft but never certify an image transcription on average alone.
    const partial=words.length>=10&&weak/words.length>.12||
      words.some(word=>/\p{N}/u.test(word.text)&&Number(word.confidence)<75);
    const lines=data?.lines||(data?.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>p.lines||[]));
    return { lines, text, confidence, letters, partial:partial||lines.some(weakOcrGap), valid: isReadablePageText(text) && confidence >= 55 };
  }

  // Choose a white horizontal gutter near the middle so no line is split.
  function ocrSplitY(canvas, context) {
    const width = canvas.width, height = canvas.height;
    if (!context?.getImageData || width < 200 || height < 200) return Math.round(height / 2);
    try {
      const top = Math.floor(height * .30), bottom = Math.ceil(height * .70);
      const { data } = context.getImageData(0, top, width, bottom - top);
      let best = Math.round(height / 2), bestScore = -Infinity;
      for (let y = 4; y < bottom - top - 4; y += 3) {
        let ink = 0;
        for (const offset of [-3, 0, 3]) {
          for (let x = Math.floor(width * .04); x < width * .96; x += 8) {
            const i = ((y + offset) * width + x) * 4;
            if (data[i + 3] > 25 && Math.min(data[i], data[i + 1], data[i + 2]) < 200) ink++;
          }
        }
        const score = -ink - Math.abs(top + y - height / 2) / height * 30;
        if (score > bestScore) { best = top + y; bestScore = score; }
      }
      return best;
    } catch (_) { return Math.round(height / 2); }
  }

  // Keep each crop's full reading order, and only trim obvious white margins.
  // The overlapping gutter makes lines crossing a seam visible in both crops.
  function visionRegionBounds(canvas, context) {
    const w = canvas.width, h = canvas.height;
    const split = ocrSplitY(canvas, context);
    const overlap = Math.max(2, Math.round(h * .025));
    return [[0, Math.min(h, split + overlap)], [Math.max(0, split - overlap), h]].map(([top, bottom]) => {
      let left = 0, right = w, y0 = top, y1 = bottom;
      if (context?.getImageData) {
        try {
          const { data } = context.getImageData(0, top, w, bottom - top);
          let minX = w, maxX = -1, minY = bottom - top, maxY = -1;
          // Do not crop small, low-contrast text: count any visible ink.
          for (let y = 0; y < bottom - top; y += 3) {
            for (let x = 0; x < w; x += 3) {
              const i = (y * w + x) * 4;
              if (data[i + 3] > 20 && Math.min(data[i], data[i + 1], data[i + 2]) < 232) {
                minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                minY = Math.min(minY, y); maxY = Math.max(maxY, y);
              }
            }
          }
          if (maxX >= minX && maxY >= minY) {
            const pad = Math.max(10, Math.round(w * .025));
            // Bound the trim so even isolated punctuation is not discarded.
            left = Math.max(0, Math.min(Math.floor(w * .18), minX - pad));
            right = Math.min(w, Math.max(Math.ceil(w * .82), maxX + pad + 1));
            y0 = Math.max(top, Math.min(top + Math.floor((bottom - top) * .18), top + minY - pad));
            y1 = Math.min(bottom, Math.max(bottom - Math.floor((bottom - top) * .18), top + maxY + pad + 1));
          }
        } catch (_) { /* use the full band on unsupported browsers */ }
      }
      return { x: left, y: y0, width: right - left, height: y1 - y0 };
    });
  }

  function encodeVisionCanvas(canvas) {
    let image = canvas.toDataURL("image/jpeg", .88);
    if (image.length > 1900000) image = canvas.toDataURL("image/jpeg", .65);
    if (image.length > 1900000) throw new Error("صورة الصفحة كبيرة جدًا.");
    return image;
  }

  function joinVisionRegions(regions) {
    // Remove only exact long line overlaps at the seam. A fuzzy match can
    // silently delete a similar but scientifically different statement.
    let output = [];
    for (const value of regions) {
      const lines = String(value || "").trim().split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
      let duplicate = 0;
      for (let count = Math.min(output.length, lines.length, 5); count >= 1; count--) {
        const a = output.slice(-count).join("\n"), b = lines.slice(0, count).join("\n");
        if (a.length >= 24 && a === b) { duplicate = count; break; }
      }
      output.push(...lines.slice(duplicate));
    }
    return output.join("\n");
  }

  async function readVisionRegions(page, pageNumber, visionReader, signal, onProgress, registerCall) {
    let sourceCanvas;
    try {
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(4, 3200 / Math.max(base.width, base.height)) });
      sourceCanvas = document.createElement("canvas");
      sourceCanvas.width = Math.ceil(viewport.width);
      sourceCanvas.height = Math.ceil(viewport.height);
      const context = sourceCanvas.getContext("2d", { alpha: false, willReadFrequently: true });
      if (!context) throw new Error("تعذّر تجهيز مناطق الصفحة.");
      await page.render({ canvasContext: context, viewport, intent: "print", background: "#ffffff" }).promise;
      signal?.throwIfAborted();
      const bands = visionRegionBounds(sourceCanvas, context);
      const images = bands.map(rect => {
        const crop = document.createElement("canvas");
        try {
          crop.width = rect.width; crop.height = rect.height;
          const target = crop.getContext("2d", { alpha: false });
          if (!target) throw new Error("تعذّر تجهيز المنطقة.");
          target.drawImage(sourceCanvas, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
          return encodeVisionCanvas(crop);
        } finally { crop.width = 0; crop.height = 0; }
      });
      // Two bounded requests in parallel; never retry an entire lecture merely
      // because one region failed. Each response carries its own page/region ID.
      const results = await Promise.allSettled(images.map(async (image, index) => {
        signal?.throwIfAborted();
        registerCall();
        const region = { index: index + 1, total: images.length };
        const result = await visionReader({ page: pageNumber, image, region, signal });
        signal?.throwIfAborted();
        if (result?.page !== pageNumber || result?.region?.index !== region.index ||
            result?.region?.total !== region.total || !["complete", "partial", "image_only"].includes(result?.status)) {
          throw new Error("تعذّر مطابقة المنطقة مع الصفحة.");
        }
        const text = String(result.text || "").trim();
        const usable = result.status !== "image_only" && /\p{L}/u.test(text) && countBrokenGlyphs(text) === 0;
        const imageOnly = result.status === "image_only" && !result.warnings?.length && !text;
        return { text: usable ? text : "", imageOnly,
          complete: usable && result.status === "complete" && !result.warnings?.length };
      }));
      signal?.throwIfAborted();
      const values = results.map(result => result.status === "fulfilled" ? result.value : { text: "", complete: false });
      return {
        text: joinVisionRegions(values.map(value => value.text)),
        complete: values.every(value => value.complete),
        imageOnly: values.every(value => value.imageOnly),
        errors: results.filter(result => result.status === "rejected").map(result => result.reason)
      };
    } finally {
      if (sourceCanvas) { sourceCanvas.width = 0; sourceCanvas.height = 0; }
    }
  }

  function scientificNumbers(value) {
    // Preserve whole signed values, decimals and percent signs; matching
    // separate digits would accept 12.5% as 5.12% or -12 as +12.
    return (String(value || "").normalize("NFKC").replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660))
      .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6f0))
      .replace(/٫/g, ".").replace(/٪/g, "%").replace(/−/g, "-")
      .match(/[+-]?\d+(?:\.\d+)?(?:\s*%)?/g) || []).map(n => n.replace(/\s/g, ""));
  }

  // A clean-looking OCR transcript can still omit a paragraph or reverse a
  // value. Compare the reliable digital evidence before replacing it.
  function preservesNativeEvidence(native, candidate, severelyDamaged = false) {
    if (!isReadablePageText(candidate)) return false;
    const nativeClean = String(native || "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}\p{Cs}\p{Cn}]/gu, " ");
    const nativeLetters = (nativeClean.match(/\p{L}/gu) || []).length;
    if (severelyDamaged && nativeLetters < 12) return true;
    const values = new Set(scientificNumbers(candidate));
    if (!scientificNumbers(nativeClean).every(number => values.has(number))) return false;
    const candidateLetters = (candidate.match(/\p{L}/gu) || []).length;
    if (candidateLetters < nativeLetters * .85) return false;
    // Ignore fragments immediately adjacent to damaged glyphs when comparing
    // words, but never ignore the remaining intact words on the page.
    const intact = String(native || "").split(/\s+/u)
      .filter(word => !countBrokenGlyphs(word)).join(" ");
    const tokens = normalizeText(intact).split(" ");
    const words = [...new Set(tokens.filter(word => word.length >= 4 &&
      !["همولعم", "هيبنت", "هظحلام"].includes(word)))];
    const normalizedCandidate = normalizeText(candidate);
    const found = new Set(normalizedCandidate.split(" "));
    const joined = normalizedCandidate.replace(/\s/g, "");
    // Broken PDF fonts may split an intact Latin term (Accum ulation).
    // Count both fragments only when adjacent native tokens recombine into
    // one exact complete candidate word, never arbitrary substrings.
    const repairedFragments = new Set();
    if (severelyDamaged) {
      for (let i = 0; i + 1 < tokens.length; i++) {
        if (/^[a-z]{3,}$/u.test(tokens[i]) && /^[a-z]{3,}$/u.test(tokens[i + 1]) &&
            tokens[i].length + tokens[i + 1].length >= 8 && found.has(tokens[i] + tokens[i + 1])) {
          repairedFragments.add(tokens[i]); repairedFragments.add(tokens[i + 1]);
        }
      }
    }
    // A joined Arabic native run can correspond to correctly separated
    // words in OCR; compare the ordered letters too, not just whole tokens.
    return words.length < 3 || words.filter(word => found.has(word) || repairedFragments.has(word) ||
      (word.length >= 15 && joined.includes(word))).length >= Math.ceil(words.length * .70);
  }

  // Repair only uniquely aligned damaged tokens. Keep the original surrounding
  // digital text and mark the result uncertain unless a complete read passed.
  function repairNativeGlyphs(native, candidate) {
    const original = String(native || "");
    if (!countBrokenGlyphs(original) || !isReadablePageText(candidate)) return original;
    const sourceWords = original.split(/(\s+)/u);
    const candidateWords = String(candidate).split(/\s+/u);
    const norm = word => normalizeText(word).replace(/\s/g, "");
    for (let i = 2; i + 2 < sourceWords.length; i += 2) {
      const token = sourceWords[i];
      if (!countBrokenGlyphs(token) || /\p{N}/u.test(token)) continue;
      const before = norm(sourceWords[i - 2]), after = norm(sourceWords[i + 2]);
      if (before.length < 2 || after.length < 2) continue;
      const anchors = [];
      for (let j = 1; j + 1 < candidateWords.length; j++) {
        if (norm(candidateWords[j - 1]) === before && norm(candidateWords[j + 1]) === after &&
            /^\p{L}+[،؛:.)]?$/u.test(candidateWords[j])) anchors.push(candidateWords[j]);
      }
      if (anchors.length !== 1) continue;
      const pieces = token.split(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}\p{Cs}\p{Cn}]+/gu);
      const proposed = norm(anchors[0]);
      if (pieces[0] && !proposed.startsWith(norm(pieces[0]))) continue;
      if (pieces.at(-1) && !proposed.endsWith(norm(pieces.at(-1)))) continue;
      sourceWords[i] = anchors[0];
    }
    return sourceWords.join("");
  }

  // For digital Arabic whose words are glued together, use OCR only to infer
  // boundaries, not to rewrite intact letters or replace English terms.
  // An accepted split must match the full normalized sequence exactly.
  function reconcileArabicSpacing(native, imageText) {
    const original = String(native || "");
    const normalizeWord = token => normalizeText(token).replace(/\s/g, "");
    const words = (String(imageText || "").match(/[\p{Script=Arabic}\p{M}]+/gu) || [])
      .map(normalizeWord).filter(Boolean);
    const wordsSet = new Set(words);
    const reversed = { "ةمولعم": "معلومة", "هيبنت": "تنبيه", "ةظحلام": "ملاحظة", "لقنلا": "النقل" };
    let repaired = 0;
    const value = original.replace(/[\p{Script=Arabic}\p{M}]+/gu, token => {
      if (Object.hasOwn(reversed, token) && wordsSet.has(normalizeWord(reversed[token]))) {
        repaired++; return reversed[token];
      }
      const norm = normalizeWord(token);
      if (norm.length < 8 || wordsSet.has(norm)) return token;
      const solutions = new Set();
      for (let i = 0; i < words.length; i++) {
        if (!norm.startsWith(words[i])) continue;
        let joined = "", cuts = [];
        for (let j = i; j < words.length && j < i + 18; j++) {
          joined += words[j];
          if (!norm.startsWith(joined)) break;
          if (joined === norm) { if (cuts.length) solutions.add(cuts.join(",")); break; }
          cuts.push(joined.length);
        }
      }
      if (solutions.size !== 1) return token;
      const cuts = new Set([...solutions][0].split(",").map(Number));
      // Keep every original character, including its original accents.
      let count = 0, output = "";
      for (const char of token) {
        const length = normalizeWord(char).length;
        if (length && cuts.has(count)) { output += " "; cuts.delete(count); }
        output += char; count += length;
      }
      if (cuts.size || normalizeWord(output) !== norm) return token;
      if (output !== token) repaired++;
      return output;
    });
    return { text: value, repaired, complete: repaired > 0 && !hasSuspiciousArabicLayout(value) && !countBrokenGlyphs(value) };
  }

  function normalizeText(value) {
    return String(value || "")
      .toLocaleLowerCase("ar")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/[ىئی]/g, "ي").replace(/ھ/g,"ه")
      .replace(/ة/g, "ه")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function normalizePageRequest(value) {
    return String(value || "").normalize("NFKC")
      .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
      .toLocaleLowerCase("ar")
      .replace(/[إأآٱ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/[ًٌٍَُِّْـ]/g, "");
  }

  // A student with a selected PDF often simply writes "تمام اشرح ٢ و٤".
  // Accept a complete numeric-only command, not arbitrary numbers in medical
  // questions (e.g. "اشرح 2 mg و4 mg").
  function shorthandPageSelection(value) {
    const text = normalizePageRequest(value).trim();
    const match = /^(?:(?:تمام|طيب|اوكي|حسنا|نعم|اي|هلق|هلا|هكذا|ممتاز|شكرا)(?:\s*[,،]\s*|\s+))*(?:اشرح(?:لي)?|فسر(?:لي)?|وضح(?:لي)?|لخص(?:لي)?|اختصر(?:لي)?)(?:\s+لي)?\s+(\d{1,4}(?:(?:\s*(?:[,،]\s*و?|و)\s*\d{1,4})+|\s*(?:الى|حتى|لغايه|[-–—])\s*\d{1,4})?)\s*[.!؟?]*$/u.exec(text);
    return match?.[1] || null;
  }

  function parsePageRange(value) {
    const shorthand = shorthandPageSelection(value);
    const source = shorthand ? "الصفحات " + shorthand : normalizePageRequest(value);
    const pageWord = "(?:الصفحات|الصفحه|صفحات|صفحه|(?:ال)?صفحت(?:ين|ان))";
    const pageNumber = pageWord + "\\s*(?:رقم\\s*)?";
    const rangeSeparator = "\\s*(?:الى|حتى|لغايه|للصفحات|للصفحه|ل(?=\\s*(?:الصفحه|صفحه|\\d))|[-–—])\\s*";
    const makeRange = (from, to) => from > 0 && to >= from ? { from, to, count: to - from + 1 } : null;
    const list = source.match(new RegExp(pageNumber + "(\\d{1,4}(?:\\s*(?:[,،]\\s*و?|و)\\s*\\d{1,4})+)(?!\\d)", "u"));
    if (list) {
      const raw = (list[1].match(/\d+/gu) || []).map(Number);
      if (raw.some(number => number < 1)) return null;
      const numbers = [...new Set(raw)].sort((a, b) => a - b);
      const range = makeRange(numbers[0], numbers[numbers.length - 1]);
      // A disjoint list is not an interval: never silently include intervening pages.
      return numbers.length === range.count ? range : { ...range, count: numbers.length, pages: numbers };
    }
    const interval = source.match(new RegExp("(?:" + pageNumber + "|من\\s*)(\\d{1,4})" +
      rangeSeparator + "(?:" + pageNumber + ")?(\\d{1,4})(?!\\d)", "u"));
    if (interval) return makeRange(Number(interval[1]), Number(interval[2]));
    const single = source.match(new RegExp(pageNumber + "(\\d{1,4})(?!\\d)(?!" + rangeSeparator + ")", "u"));
    if (single) return makeRange(Number(single[1]), Number(single[1]));
    const ordinals = ["الاول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر"];
    const ordinal = source.match(new RegExp(pageWord + "\\s*(" + ordinals.join("|") + ")(?:ه|ى)?(?!\\p{L})", "u"));
    if (ordinal) {
      const page = ordinals.indexOf(ordinal[1]) + 1;
      return makeRange(page, page);
    }
    return null;
  }

  function summaryPageScope(value) {
    const text = String(value || "").normalize("NFKC")
      .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0))
      .replace(/[إأآٱ]/g, "ا").replace(/ة/g, "ه").replace(/[\u064B-\u065F\u0670\u0640]/g, "");
    const words = { واحد: 1, واحده: 1, اثنتين: 2, ثلاث: 3, اربع: 4, خمس: 5, ست: 6, سبع: 7, ثمان: 8,
      ثماني: 8, تسع: 9, عشر: 10, عشره: 10, "احدى عشره": 11, "اثنتا عشره": 12, "اثنتي عشره": 12,
      "ثلاث عشره": 13, "اربع عشره": 14, "خمس عشره": 15, عشرون: 20, عشرين: 20, ثلاثون: 30, ثلاثين: 30 };
    const countPattern = "(\\d{1,3}|صفحتين|صفحتان|" + Object.keys(words).sort((a, b) => b.length - a.length).join("|") + ")";
    const pageCount = countPattern + "(?:\\s+(?:صفحه|صفحات)(?!\\p{L}|\\d)|(?<=صفحتين|صفحتان)(?!\\p{L}))";
    const toCount = value => words[value] ?? (/^صفحت/u.test(value ?? "") ? 2 : Number(value) || 0);
    const output = text.match(new RegExp("(?:^|\\s)(?:في|بحدود|حوالي|نحو|ضمن|ب|الى)\\s*" + pageCount, "u"));
    // "في صفحتين" describes output length; "في الصفحتين 2 و4" identifies sources.
    const numberedDual=/(?:^|\s)(?:ال)?صفحت(?:ين|ان)\s*(?:رقم\s*)?\d/u.test(text);
    const outputPages = numberedDual && /^صفحت/u.test(output?.[1]||"") ? null : Math.min(100, toCount(output?.[1])) || null;
    const explicit = parsePageRange(text);
    if (explicit) return { range: explicit, outputPages };
    const first = text.match(new RegExp("(?:^|\\s)اول\\s+" + pageCount, "u"));
    const bare = !outputPages && text.match(new RegExp("(?:^|\\s)" + pageCount, "u"));
    const count = toCount(first?.[1] ?? bare?.[1]);
    return { range: count ? { from: 1, to: count, count } : null, outputPages };
  }

  function splitLectureContextByPages(value, maxBytes) {
    const source = String(value || "");
    const limit = Math.max(1200, Math.floor(Number(maxBytes) || 8500));
    const encoder = new TextEncoder();
    const headerPattern = /(?:^|\n\n)— الصفحة (\d+) —\n/gu;
    const matches = Array.from(source.matchAll(headerPattern));
    if (!matches.length) {
      const pieces = [];
      let current = "";
      let bytes = 0;
      for (const character of source) {
        const size = encoder.encode(character).length;
        if (current && bytes + size > limit) {
          pieces.push(current);
          current = "";
          bytes = 0;
        }
        current += character;
        bytes += size;
      }
      if (current) pieces.push(current);
      return pieces;
    }

    const pages = matches.map(function (match, index) {
      const next = matches[index + 1];
      return {
        pageNumber: Number(match[1]),
        text: source.slice(match.index + match[0].length, next ? next.index : source.length).trim()
      };
    });
    const output = [];
    let current = "";
    let currentBytes = 0;
    function flush() {
      if (current) output.push(current);
      current = "";
      currentBytes = 0;
    }

    pages.forEach(function (page) {
      const header = "— الصفحة " + page.pageNumber + " —\n";
      const continuation = "متابعة الصفحة " + page.pageNumber + " —\n";
      const content = page.text || "[لم يُستخرج نص من هذه الصفحة]";
      const headerBytes = encoder.encode(header).length;
      const continuationBytes = encoder.encode(continuation).length;
      const contentLimit = Math.max(500, limit - Math.max(headerBytes, continuationBytes) - 8);
      const parts = [];
      let part = "";
      let partBytes = 0;
      for (const character of content) {
        const size = encoder.encode(character).length;
        if (part && partBytes + size > contentLimit) {
          parts.push(part);
          part = "";
          partBytes = 0;
        }
        part += character;
        partBytes += size;
      }
      if (part) parts.push(part);
      parts.forEach(function (piece, index) {
        const labelled = (index ? continuation : header) + piece;
        const labelledBytes = encoder.encode(labelled).length;
        if (current && currentBytes + labelledBytes + 2 > limit) flush();
        current += (current ? "\n\n" : "") + labelled;
        currentBytes += labelledBytes + (currentBytes ? 2 : 0);
      });
    });
    flush();
    return output;
  }

  function tokenize(value) {
    return normalizeText(value)
      .split(" ")
      .filter(function (word) {
        return word.length > 1 && !STOP_WORDS.has(word);
      });
  }

  // Small offline medical concept map. This is transparent query expansion,
  // not a neural embedding model; it adds known Arabic/English equivalents.
  const MEDICAL_CONCEPTS = [
    ["cardiac", ["قلب", "قلبي", "قلبيه", "cardiac", "heart"]],
    ["myocardial-infarction", ["احتشاء عضله القلب", "احتشاء عضلة القلب", "جلطه قلبيه", "جلطة قلبية", "myocardial infarction", "heart attack"]],
    ["hypertension", ["ارتفاع ضغط الدم", "ضغط الدم المرتفع", "فرط ضغط الدم", "hypertension", "high blood pressure"]],
    ["hypotension", ["انخفاض ضغط الدم", "هبوط الضغط", "hypotension", "low blood pressure"]],
    ["inflammation", ["التهاب", "التهابات", "inflammation", "inflammatory"]],
    ["infection", ["عدوى", "انتان", "إنتان", "خمج", "infection"]],
    ["edema", ["وذمه", "وذمة", "تورم", "احتباس السوائل", "edema", "oedema", "swelling"]],
    ["anemia", ["فقر الدم", "انيميا", "أنيميا", "anemia"]],
    ["thrombosis", ["خثره", "خثرة", "تجلط", "جلطه", "جلطة", "thrombosis", "clot"]],
    ["dyspnea", ["ضيق التنفس", "عسر التنفس", "dyspnea", "shortness of breath"]],
    ["tachycardia", ["تسرع القلب", "سرعه القلب", "سرعة القلب", "tachycardia", "rapid heart rate"]],
    ["bradycardia", ["بطء القلب", "تباطؤ القلب", "bradycardia", "slow heart rate"]],
    ["kidney", ["كلية", "كليه", "كلوي", "renal", "kidney"]],
    ["liver", ["كبد", "كبدي", "hepatic", "liver"]],
    ["stroke", ["سكتة دماغية", "جلطة دماغية", "حادث وعائي دماغي", "stroke", "cerebrovascular accident"]],
    ["diabetes", ["سكري", "داء السكري", "مرض السكري", "diabetes", "diabetic"]],
    ["respiration", ["تنفس", "تنفسي", "تهويه", "تهوية", "respiration", "ventilation"]],
    ["neuron", ["عصبون", "خلية عصبية", "خليه عصبيه", "neuron", "nerve cell"]],
    ["bone", ["عظم", "عظام", "نسيج عظمي", "bone", "osseous"]],
    ["muscle", ["عضله", "عضلة", "عضلات", "muscle", "muscular"]]
  ];

  function expandSemanticQuery(query) {
    const normalizedQuery = normalizeText(query);
    // Command words are not scientific search terms. Keep the requested
    // relation (e.g. function, cause, types) and the complete subject.
    const topicalQuery=normalizedQuery.replace(/^(?:اشرح|وضح|فسر|عرف|ما معنى|ماذا يعني|شو يعني|ما المقصود ب|ما هو|ما هي|ماهو|ماهي|define|explain|what is)\s+(?:لي\s+)?/u,"");
    const originalTerms = [...new Set(tokenize(topicalQuery))];
    const terms = originalTerms.map(function (term) {
      return { term: term, weight: 1, semantic: false };
    });
    const seen = new Set(originalTerms);
    const matchedConcepts = [];

    MEDICAL_CONCEPTS.forEach(function (concept) {
      const aliases = concept[1].map(normalizeText);
      const matched = aliases.some(function (alias) {
        if (!alias) return false;
        if (alias.includes(" ")) return normalizedQuery.includes(alias);
        return originalTerms.includes(alias);
      });
      if (!matched) return;
      matchedConcepts.push(concept[0]);
      aliases.forEach(function (alias) {
        tokenize(alias).forEach(function (term) {
          if (seen.has(term)) return;
          seen.add(term);
          terms.push({ term: term, weight: 0.42, semantic: true });
        });
      });
    });

    return {
      terms: terms,
      originalTerms: originalTerms,
      concepts: matchedConcepts
    };
  }

  function openDatabase() {
    if (dbPromise) return dbPromise;
    let blocked=false;
    const attempt = new Promise(function (resolve, reject) {
      if (!("indexedDB" in window)) {
        reject(new Error("هذا المتصفح لا يدعم التخزين المحلي المطلوب."));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function () {
        const database = request.result;
        if (!database.objectStoreNames.contains(CHUNK_STORE)) {
          const chunks = database.createObjectStore(CHUNK_STORE, { keyPath: "id" });
          chunks.createIndex("lectureId", "lectureId", { unique: false });
          chunks.createIndex("lecturePage", ["lectureId", "pageNumber"], { unique: false });
        }
        if (!database.objectStoreNames.contains(META_STORE)) {
          database.createObjectStore(META_STORE, { keyPath: "lectureId" });
        }
        if (!database.objectStoreNames.contains(SOURCE_STORE)) {
          database.createObjectStore(SOURCE_STORE, { keyPath: "lectureId" });
        }
        if (!database.objectStoreNames.contains(CHAT_STORE)) {
          database.createObjectStore(CHAT_STORE, { keyPath: "conversationId" });
        }
        if (!database.objectStoreNames.contains(PREPARATION_STORE)) {
          database.createObjectStore(PREPARATION_STORE, { keyPath: ["lectureId", "pageNumber"] });
        }
      };
      request.onsuccess = function () {
        const database = request.result;
        if(blocked){database.close();return;}
        database.onversionchange = function () {
          database.close();
          dbPromise = null;
        };
        resolve(database);
      };
      request.onerror = function () {
        reject(request.error || new Error("تعذّر فتح قاعدة بيانات الفهرسة."));
      };
      request.onblocked = function () {
        blocked=true;
        reject(new Error("أغلق علامات MedStep الأخرى ثم أعد المحاولة."));
      };
    });
    dbPromise=attempt;
    // A transient blocked/open failure must not poison every future retry
    // until the tab is refreshed.
    attempt.catch(()=>{if(dbPromise===attempt)dbPromise=null;});
    return attempt;
  }

  function preparationRange(id) {
    return IDBKeyRange.bound([id, 1], [id, Number.MAX_SAFE_INTEGER]);
  }

  async function preparationPages(id, fingerprint, checkpointAll = false) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(PREPARATION_STORE).objectStore(PREPARATION_STORE).getAll(preparationRange(id));
      request.onsuccess = () => resolve(new Map(request.result.filter(page =>
        page.fingerprint === fingerprint && page.extractionVersion >= COMPATIBLE_EXTRACTION_VERSION &&
        page.extractionVersion <= EXTRACTION_VERSION && (checkpointAll
          ? page.extractionVersion === EXTRACTION_VERSION && typeof page.text === "string"
          : !page.extractionUncertain && isReadablePageText(page.text)))
        .map(page => [page.pageNumber, page])));
      request.onerror = () => reject(request.error);
    });
  }

  async function rememberPreparationPage(id, fingerprint, page) {
    const database = await openDatabase();
    const transaction = database.transaction(PREPARATION_STORE, "readwrite");
    transaction.objectStore(PREPARATION_STORE).put({ ...page, lectureId: id, fingerprint });
    await transactionDone(transaction);
  }

  async function clearPreparationPages(id) {
    const database = await openDatabase();
    const transaction = database.transaction(PREPARATION_STORE, "readwrite");
    transaction.objectStore(PREPARATION_STORE).delete(preparationRange(id));
    await transactionDone(transaction);
  }

  // The study draft store is logically separate from the extraction checkpoint
  // and the original index. Re-indexing changes the revision, invalidating drafts.
  async function loadOrganizedStudyUnits(namespace, revision) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = database.transaction(PREPARATION_STORE).objectStore(PREPARATION_STORE).getAll(preparationRange(namespace));
      request.onsuccess = () => resolve(request.result.filter(record =>
        record.kind === "organized-study-v1" && record.revision === revision));
      request.onerror = () => reject(request.error);
    });
  }
  async function saveOrganizedStudyUnits(namespace, revision, units) {
    const database = await openDatabase();
    const transaction = database.transaction(PREPARATION_STORE, "readwrite");
    const store = transaction.objectStore(PREPARATION_STORE);
    for (const item of units) {
      store.put({ ...item, kind: "organized-study-v1", lectureId: namespace,
        pageNumber: item.id, revision });
    }
    await transactionDone(transaction);
  }

  function transactionDone(transaction) {
    return new Promise(function (resolve, reject) {
      transaction.oncomplete = function () { resolve(); };
      transaction.onerror = function () {
        reject(transaction.error || new Error("تعذّر حفظ الفهرس."));
      };
      transaction.onabort = function () {
        reject(transaction.error || new Error("تم إلغاء حفظ الفهرس."));
      };
    });
  }

  const BACKUP_STORES = [SOURCE_STORE, META_STORE, CHUNK_STORE, CHAT_STORE];

  async function readBackupStores() {
    const database = await openDatabase();
    const transaction = database.transaction(BACKUP_STORES, "readonly");
    const done = transactionDone(transaction);
    const reads = BACKUP_STORES.map(name => new Promise(function (resolve, reject) {
      const request = transaction.objectStore(name).getAll();
      request.onsuccess = function () { resolve([name, request.result]); };
      request.onerror = function () { reject(request.error); };
    }));
    const [, ...entries] = await Promise.all([done, ...reads]);
    return Object.fromEntries(entries);
  }

  async function mergeBackupStores(buildPlan, applyLocal) {
    const database = await openDatabase();
    const transaction = database.transaction(BACKUP_STORES, "readwrite");
    return new Promise(function (resolve, reject) {
      const current = Object.create(null);
      let remaining = BACKUP_STORES.length;
      let failure, plan, rollback;
      transaction.oncomplete = function () { resolve(plan); };
      transaction.onabort = function () {
        try { if (rollback) rollback(); }
        catch (error) { reject(error); return; }
        reject(failure || transaction.error || new Error("أُلغي حفظ النسخة الاحتياطية."));
      };

      BACKUP_STORES.forEach(function (name) {
        const request = transaction.objectStore(name).getAll();
        request.onsuccess = function () {
          current[name] = request.result;
          if (--remaining > 0) return;
          try {
            plan = buildPlan(current);
            for (const storeName of BACKUP_STORES) {
              const store = transaction.objectStore(storeName);
              for (const row of plan.stores[storeName]) store.add(row);
            }
            // localStorage writes are synchronous. A failed transaction rolls them back.
            rollback = applyLocal(plan.local);
          } catch (error) {
            failure = error;
            transaction.abort();
          }
        };
      });
    });
  }

  function readDataUrl(dataUrl) {
    const comma = String(dataUrl).indexOf(",");
    if (comma < 0) throw new Error("صيغة الملف المحفوظ غير صالحة.");
    const header = String(dataUrl).slice(0, comma);
    const payload = String(dataUrl).slice(comma + 1);
    if (/;base64/i.test(header)) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }
    return new TextEncoder().encode(decodeURIComponent(payload));
  }

  async function toPdfBytes(source) {
    if (source instanceof ArrayBuffer) return new Uint8Array(source);
    if (source instanceof Uint8Array) return source;
    if (typeof source === "string" && source.startsWith("data:")) return readDataUrl(source);
    if (source && typeof source.arrayBuffer === "function") {
      return new Uint8Array(await source.arrayBuffer());
    }
    if (typeof source === "string" && source.startsWith("blob:")) {
      const response = await fetch(source);
      if (!response.ok) throw new Error("تعذّر الوصول إلى ملف المحاضرة الحالي. أعد اختياره من جهازك.");
      return new Uint8Array(await response.arrayBuffer());
    }
    throw new Error("لم يتم توفير ملف PDF صالح للفهرسة.");
  }

  function extractPageText(items) {
    const positioned = (items || [])
      .filter(function (item) {
        return item && typeof item.str === "string" && item.str.trim();
      })
      .map(function (item, index) {
        return {
          text: item.str,
          x: Number(item.transform && item.transform[4]) || 0,
          y: Number(item.transform && item.transform[5]) || 0,
          width: Math.abs(Number(item.width)) || 0,
          height: Math.abs(Number(item.transform && item.transform[3])) || Number(item.height) || 10,
          dir: item.dir === "rtl" ? "rtl" : "ltr",
          index: index
        };
      });

    const lines = [];
    positioned.forEach(function (item) {
      const tolerance = Math.max(1.5, Math.min(4, item.height * 0.24));
      let line = lines.find(function (candidate) {
        return Math.abs(candidate.y - item.y) <= tolerance;
      });
      if (!line) {
        line = { y: item.y, items: [] };
        lines.push(line);
      }
      line.items.push(item);
      line.y = line.items.reduce(function (sum, part) { return sum + part.y; }, 0) / line.items.length;
    });

    lines.sort(function (a, b) { return b.y - a.y; });
    const renderedLines = lines.map(function (line) {
      // Preserve PDF.js run order. Keep Arabic runs intact, while using
      // geometry only to restore missing separators between complete items.
      const ordered = line.items.slice().sort(function (a, b) { return a.index - b.index; });
      let output = "";
      let previous = null;

      ordered.forEach(function (item) {
        const part = item.text;
        if (!part) return;
        if (!previous) {
          output = part;
          previous = item;
          return;
        }

        const leftChar = output.slice(-1);
        const rightChar = part.charAt(0);
        const hasBoundarySpace = /\s$/.test(output) || /^\s/.test(part);
        const trimmedPart = part.trim();
        const punctuationOnly = /^[،؛.!?:)\]}»]+$/.test(trimmedPart);
        let needsSpace = false;

        if (!hasBoundarySpace && leftChar && rightChar) {
          const leftIsWord = /[\p{L}\p{N}]$/u.test(leftChar);
          const rightIsWord = /^[\p{L}\p{N}]/u.test(rightChar);
          const threshold = Math.max(1.2, Math.min(3.5, Math.max(previous.height, item.height) * 0.22));

          if (/[:：]$/.test(output) && rightIsWord) {
            needsSpace = true;
          } else if (!punctuationOnly && previous.dir === "ltr" && item.dir === "ltr") {
            const gap = item.x - (previous.x + previous.width);
            needsSpace = leftIsWord && rightIsWord && Math.abs(gap) > threshold;
          } else if (!punctuationOnly && previous.dir === "rtl" && item.dir === "rtl") {
            const gap = previous.x - (item.x + item.width);
            needsSpace = leftIsWord && rightIsWord && Math.abs(gap) > threshold;
          } else if (!punctuationOnly) {
            // Mixed Arabic/Latin boundaries, numbers, percentages and brackets.
            needsSpace =
              (leftIsWord && rightIsWord) ||
              (leftIsWord && /^[([{«]/.test(rightChar)) ||
              (/%|٪/.test(leftChar) && rightIsWord) ||
              (/:$/.test(output) && rightIsWord) ||
              (/[+−=]$/.test(output) && rightIsWord);
          }
        }

        output += (needsSpace ? " " : "") + part;
        previous = item;
      });

      return {
        text: output
          .replace(/[ \t]+/g, " ")
          .replace(/([،؛])(?=[\p{L}\p{N}])/gu, "$1 ")
          .trim(),
        y: line.y,
        height: line.items.reduce(function (max, item) { return Math.max(max, item.height); }, 0) || 10
      };
    }).filter(function (line) { return Boolean(line.text); });

    let result = "";
    renderedLines.forEach(function (line, index) {
      if (index > 0) {
        const previous = renderedLines[index - 1];
        const verticalGap = previous.y - line.y;
        result += verticalGap > Math.max(previous.height, line.height) * 1.05 ? "\n\n" : "\n";
      }
      result += line.text;
    });
    return result.trim();
  }

  function splitIntoChunks(text, lectureId, pageNumber) {
    const source = String(text || "").trim();
    if (!source) return [];
    const paragraphs = source.split(/\n{2,}/).map(function (part) {
      return part.replace(/\s+/g, " ").trim();
    }).filter(Boolean);
    const units = paragraphs.length ? paragraphs : [source.replace(/\s+/g, " ").trim()];
    const chunks = [];
    let current = "";

    function pushCurrent() {
      const value = current.trim();
      if (!value) return;
      chunks.push({
        id: String(lectureId) + ":" + pageNumber + ":" + chunks.length,
        lectureId: String(lectureId),
        pageNumber: pageNumber,
        text: value,
        normalized: normalizeText(value),
        tokens: tokenize(value),
        length: tokenize(value).length
      });
      current = "";
    }

    units.forEach(function (unit) {
      if (unit.length > MAX_CHUNK_CHARS) {
        if (current) pushCurrent();
        let offset = 0;
        while (offset < unit.length) {
          const end = Math.min(unit.length, offset + MAX_CHUNK_CHARS);
          const part = unit.slice(offset, end).trim();
          if (part) {
            chunks.push({
              id: String(lectureId) + ":" + pageNumber + ":" + chunks.length,
              lectureId: String(lectureId),
              pageNumber: pageNumber,
              text: part,
              normalized: normalizeText(part),
              tokens: tokenize(part),
              length: tokenize(part).length
            });
          }
          if (end >= unit.length) break;
          offset = Math.max(offset + 1, end - CHUNK_OVERLAP);
        }
        return;
      }
      if (current && current.length + unit.length + 2 > MAX_CHUNK_CHARS) pushCurrent();
      current = current ? current + "\n\n" + unit : unit;
    });
    if (current) pushCurrent();
    return chunks;
  }

  function boundedOcr(promise, ms, signal, onLate) {
    if (typeof setTimeout !== "function") return Promise.resolve(promise);
    signal?.throwIfAborted();
    let settled = false;
    return new Promise((resolve, reject) => {
      const finish = (value, failed) => {
        if (settled) { if (!failed) onLate?.(value); return; }
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        failed ? reject(value) : resolve(value);
      };
      const cancel = () => finish(signal.reason || new Error("توقفت قراءة OCR."), true);
      const timer = setTimeout(() => {
        const error = new Error("انتهت مهلة قراءة OCR لهذه الصفحة.");
        error.code = "ocr_timeout";
        finish(error, true);
      }, ms);
      signal?.addEventListener("abort", cancel, { once: true });
      Promise.resolve(promise).then(value => finish(value, false), error => finish(error, true));
    });
  }

  // Mixed Greek-looking glyph IDs in an Arabic font are a common symptom of
  // Windows Print-to-PDF omitting shaped glyphs from ToUnicode. Genuine isolated
  // Greek scientific symbols are not a reason to rebuild a file.
  function suspectFontEncoding(items) {
    const groups=new Map();
    for(const item of items||[]){
      if(!item?.str)continue;
      const key=item.fontName||"";
      const g=groups.get(key)||{arabic:0,greek:0,mixed:0,invalid:0};
      const a=(item.str.match(/\p{Script=Arabic}/gu)||[]).length,b=(item.str.match(/\p{Script=Greek}/gu)||[]).length;
      g.arabic+=a;g.greek+=b;if(a&&b)g.mixed+=b;
      g.invalid+=[...item.str].filter(c=>{const n=c.codePointAt(0);return (n&65535)>=65534||n===65533;}).length;
      groups.set(key,g);
    }
    return new Set([...groups].filter(([,g])=>(g.greek>=12&&g.arabic>=5&&g.mixed>=4)||(g.greek>=4&&g.mixed>=3&&g.invalid>=1)).map(([key])=>key));
  }
  async function detectFontCorruption(pdf,signal) {
    const n=pdf.numPages,sample=[...new Set([1,2,3,Math.ceil(n/2),Math.max(1,n-1)])].filter(p=>p<=n);
    for(const number of sample){
      signal?.throwIfAborted();
      let page;
      try{page=await pdf.getPage(number);const data=await page.getTextContent({disableNormalization:true});
        if(suspectFontEncoding(data.items).size)return true;
      }catch(error){signal?.throwIfAborted();}finally{page?.cleanup?.();}
    }
    return false;
  }

  // Reader v2. Page decisions have no side effects and can be replayed without
  // instantiating a PDF renderer or allocating an OCR worker.
  function readPagePlan(content, operators, pdfLib, viewport, force, failed) {
    const engine=window.MedStepAILayoutEngine;
    let rows=[],rasterShare=0;
    try { rows=engine?.gridRows?.(operators,pdfLib)||[]; } catch {}
    try { rasterShare=rasterCoverage(operators,pdfLib.OPS,viewport,pdfLib.Util?.transform); } catch {}
    const layout=engine?.extractPageLayout?.(content.items,content.styles,viewport.width,rows);
    let text=(layout?.text || extractPageText(content.items)).replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]/gu,c=>c.normalize("NFKC")).trim();
    // An unmapped CID can appear as a Myanmar letter between Arabic
    // digits. Mark the separator for image review rather than guessing it.
    if(/\p{Script=Arabic}/u.test(text)&&!/\p{Script=Myanmar}{2}/u.test(text))
      text=text.replace(/(?<=\p{Nd})\u1000(?=\p{Nd})/gu,"\uFFFD");
    const rawPdfText=content.items.map(p=>p.str||"").join(" ");
    const brokenGlyphs=Math.max(countBrokenGlyphs(text),countBrokenGlyphs(rawPdfText));
    const textLength=text.replace(/\s/g,"").length;
    const letters=(text.match(/\p{L}/gu)||[]).length;
    const hasLayoutDamage=hasSuspiciousArabicLayout(text);
    const hasDamagedText=brokenGlyphs>0||hasLayoutDamage;
    const severelyDamaged=brokenGlyphs>=8&&brokenGlyphs>=.1*Math.max(1,textLength,rawPdfText.replace(/\s/g,"").length);
    const nonStudy=!hasDamagedText&&isAdministrativeNote(text);
    const mixedRaster=!nonStudy&&((rasterShare>=.32&&letters<100)||(rasterShare>=.60&&letters<300));
    const kind=nonStudy?"administrative":failed?"unavailable":hasDamagedText?"damaged":
      letters<12&&rasterShare>=.60?"scan":mixedRaster?"illustrated":!isReadablePageText(text)?"sparse":rows.length>=2?"table":"native";
    const needsOcr=!nonStudy&&(force||!["native","table"].includes(kind));
    return {text,layout,rawPdfText,brokenGlyphs,textLength,hasLayoutDamage,hasDamagedText,severelyDamaged,
      nonStudy,mixedRaster,rasterShare,kind,needsOcr};
  }

  function chooseOcrReading(plan, candidate, evidence, local, forced) {
    const native=plan.text;
    const retain={text:native,used:false,review:true};
    if(!candidate.valid)return retain;
    const preserves=preservesNativeEvidence(evidence,candidate.text,plan.severelyDamaged);
    if(plan.hasLayoutDamage&&!plan.brokenGlyphs&&!plan.mixedRaster){
      const corrected=reconcileArabicSpacing(native,candidate.text);
      if(!corrected?.repaired)return retain;
      return {text:corrected.text,used:true,review:!corrected.complete||candidate.partial||candidate.confidence<60};
    }
    if(!preserves)return retain;
    if(plan.hasDamagedText&&!plan.severelyDamaged&&candidate.confidence>=70){
      const repaired=repairNativeGlyphs(native,candidate.text);
      if(repaired!==native)return {text:repaired,used:true,review:!isReadablePageText(repaired)||candidate.partial};
      // Never replace the intact body of a mostly digital page with a noisy scan.
      if(local&&!forced&&plan.brokenGlyphs>0&&plan.textLength>150)return retain;
    }
    const nativeLetters=(native.match(/\p{L}/gu)||[]).length;
    const addsText=plan.mixedRaster&&candidate.letters>=nativeLetters*1.2;
    const repairs=plan.hasDamagedText&&(candidate.confidence>=70||plan.severelyDamaged&&candidate.letters>=20);
    if(!(forced||addsText||repairs||plan.textLength<40&&candidate.letters>plan.textLength))return retain;
    return {text:candidate.text,used:true,review:candidate.partial||candidate.confidence<60||!isReadablePageText(candidate.text)};
  }

  // One canvas at a time. The pixel ceiling also applies to square images.
  function ocrViewport(page, mobile) {
    const base=page.getViewport({scale:1});
    const edge=mobile?2100:2450;
    const pixels=mobile?3200000:4400000;
    return page.getViewport({scale:Math.min(4,edge/Math.max(base.width,base.height),Math.sqrt(pixels/(base.width*base.height)))});
  }

  // Shared PDF extraction pipeline used by both preview/review and indexing.
  // The layout engine is the single source of truth for Arabic/English reading order.
  async function extractPdfPages(source, options) {
    const settings = options || {};
    const onProgress = typeof settings.onProgress === "function" ? settings.onProgress : function () {};
    let documentTools=window.MedStepDocumentTools||null, pdfLib=null, localUnavailable=false;
    const localRequested=Boolean(documentTools||(typeof document!=="undefined"&&document.documentElement?.hasAttribute("data-document-ocr")));
    if(localRequested){
      try{
        if(!documentTools){const documentModule="/study/document/load.mjs";
          documentTools=await boundedOcr(import(documentModule),25000,settings.signal);}
        pdfLib=await boundedOcr(documentTools.pdf(),25000,settings.signal);
      }catch(error){
        settings.signal?.throwIfAborted();
        documentTools=null;localUnavailable=true;
        onProgress({stage:"engine-fallback",page:0,message:"محرك القراءة المحلي غير متاح؛ متابعة النص الرقمي فقط."});
      }
    }
    if(!pdfLib&&!window.pdfjsLib&&window.MedStepTools)await window.MedStepTools.pdf().catch(()=>{});
    pdfLib ||= window.pdfjsLib;
    if(!pdfLib)throw new Error("مكتبة PDF غير جاهزة. أعد تحميل الصفحة وحاول مجدداً.");
    // Only a cloud-enabled preparation may defer image reading. Never invoke
    // an external OCR CDN just because the bundled asset could not load.
    if(localUnavailable&&!settings.deferOcr)throw new Error("تعذّر تحميل موارد القراءة المحلية.");
    const bytes = await toPdfBytes(source);
    const originalSourceSize=bytes.byteLength;
    // Bind future background OCR drafts to the exact PDF without reading it
    // again during a study request. Hash before PDF.js transfers the buffer.
    const sourceDigest=typeof crypto!=="undefined"&&crypto.subtle?
      await crypto.subtle.digest("SHA-256",bytes).then(hash=>Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("")).catch(()=>""):"";
    const pdfOptions=documentTools?.pdfOptions?.()||{};
    // PDF.js takes ownership of its buffer. Keep a bounded spare only when
    // the local font repairer can use it. Never modify the source file.
    const canRepair=Boolean(documentTools?.repair&&bytes.length<=30*1024*1024);
    const loadingTask=pdfLib.getDocument({data:canRepair?bytes.slice():bytes,isEvalSupported:false,...pdfOptions});
    let pdf=await loadingTask.promise;
    const pageCount=pdf.numPages,documentFingerprint=pdf.fingerprints?.[0]||"";
    let fontRepair=null;
    try{
      if(canRepair&&await detectFontCorruption(pdf,settings.signal)){
        onProgress({stage:"font-repair",page:0,pageCount,message:"إصلاح خريطة الخط العربي المضمّنة…"});
        const repaired=await documentTools.repair(bytes,settings.signal);
        if(repaired?.bytes){
          const task=pdfLib.getDocument({data:repaired.bytes,isEvalSupported:false,...pdfOptions});
          try{const candidate=await task.promise;
            if(candidate.numPages===pageCount){await pdf.destroy();pdf=candidate;fontRepair={mapChanges:repaired.mapChanges,fontCount:repaired.fontCount,peerRepairs:repaired.peerRepairs};}
            else await candidate.destroy();
          }catch{await task.destroy().catch(()=>{});}
        }
      }
    }catch(error){if(settings.signal?.aborted){await pdf.destroy().catch(()=>{});settings.signal.throwIfAborted();}/* original remains available */}

    const pages = [];
    let characterCount = 0;
    let ocrWorker = null, ocrWorkerLanguage="";
    let ocrPages = 0;
    let visionPages = 0;
    let visionCalls = 0;
    let regionCalls = 0;
    let regionRecoveredPages = 0;
    const regionPreferredPages = new Set(settings.regionPreferredPages || []);
    const priorVisionAttempted = Boolean(settings.priorVisionAttempted);
    let visionDisabled = false;
    const failedVisionPages = [];
    const visionReader = typeof settings.visionReader === "function" ? settings.visionReader : null;
    const visionLimit = Math.min(36, Math.max(1, Number(settings.visionLimit) || 36));
    const regionLimit = Math.min(12, visionLimit, Math.max(0, Number(settings.regionLimit ?? 12)));
    let workerInitFailures = 0;
    let firstOcrError;
    const failedOcrPages = [];
    const imageOnlyPages = [];
    const ocrErrors = [];
    const ocrTimeout = Math.max(1, Number(settings.ocrTimeoutMs) || 60000);
    const localBudget = localUnavailable ? 0 : Math.max(0, Math.min(75000, Number(settings.localRecoveryBudgetMs)||0));
    // Start the budget only when native preflight has finished.
    let localDeadline = 0;
    const localRemaining = () => localDeadline ? Math.max(0,localDeadline-Date.now()) : localBudget;
    const operationTimeout = () => settings.deferOcr ? Math.max(1,Math.min(ocrTimeout,15000,localRemaining())) : ocrTimeout;
    const disposeWorker = async worker => {
      if (!worker) return;
      try { await boundedOcr(Promise.resolve(worker.terminate()), 3000); } catch (_) {}
    };

    const ensureOcrWorker=async(language="ara+eng")=>{
      if(ocrWorker&&(ocrWorkerLanguage===language||ocrWorkerLanguage==="ara+eng"))return ocrWorker;
      if(ocrWorker){const old=ocrWorker;ocrWorker=null;await disposeWorker(old);}

      if(workerInitFailures>=2)throw new Error("تعذّر تشغيل محرك OCR مرتين.");
      try{
        const initTimeout=()=>settings.deferOcr?Math.max(1,Math.min(30000,localRemaining())):ocrTimeout;
        if(!documentTools&&!window.Tesseract?.createWorker&&window.MedStepTools)
          await boundedOcr(window.MedStepTools.ocr(),initTimeout(),settings.signal);
        if(!documentTools&&!window.Tesseract?.createWorker)throw new Error("مكتبة OCR غير متاحة.");
        ocrWorker=await boundedOcr(documentTools?documentTools.createOcrWorker(language):window.Tesseract.createWorker(language),initTimeout(),
          settings.signal,worker=>{void disposeWorker(worker);});
        workerInitFailures=0;ocrWorkerLanguage=language;return ocrWorker;
      }catch(error){workerInitFailures++;throw error;}
    };
    try {
      const fingerprint = sourceDigest || pdf.fingerprints?.[0];
      // A previous index can supply confirmed pages even after its preparation
      // cache was cleaned. Reuse only if its PDF fingerprint is identical.
      if (!documentFingerprint || settings.priorFingerprint !== documentFingerprint ||
          (settings.priorSourceDigest && sourceDigest && settings.priorSourceDigest!==sourceDigest)) settings.verifiedPriorPages = null;
      const saved = fingerprint && settings.preparationId && (!settings.forceOcr || settings.checkpointAll)
        ? await preparationPages(settings.preparationId, fingerprint, settings.checkpointAll) : new Map();
      const recovered = fingerprint && settings.recoveryPreparationId ?
        await preparationPages(settings.recoveryPreparationId, fingerprint, true).catch(() => new Map()) : new Map();
      onProgress({stage:"extract",page:0,pageCount,message:"يفحص النص الرقمي والترويسات المتكررة…"});
      const margins = await sampleDocumentMargins(pdf,settings.signal);
      for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
        settings.signal?.throwIfAborted();
        const savedCheckpoint=settings.checkpointAll&&saved.get(pageNumber);
        const checkpoint=savedCheckpoint&&(!settings.retryUncertain||(!savedCheckpoint.extractionUncertain&&!savedCheckpoint.failedOcr))?savedCheckpoint:null;
        const priorPage = recovered.get(pageNumber);
        const priorConfirmed = priorPage && ((priorPage.imageOnly && !priorPage.failedOcr) ||
          (!priorPage.extractionUncertain && isReadablePageText(priorPage.text)));
        const savedPage = checkpoint || (priorConfirmed ? priorPage : null) ||
          (!settings.forceOcr ? ((!settings.retryUncertain||(!saved.get(pageNumber)?.extractionUncertain&&!saved.get(pageNumber)?.failedOcr)?saved.get(pageNumber):null) || settings.verifiedPriorPages?.get(pageNumber)) : null);
        if (savedPage && (checkpoint || priorConfirmed || ((!regionPreferredPages.has(pageNumber) || savedPage.extractionVersion === EXTRACTION_VERSION) &&
            (!visionReader || priorVisionAttempted || savedPage.extractionMethod === "vision" || !savedPage.needsImageReading)))) {
          pages.push(savedPage);
          characterCount += savedPage.text.length;
          if (savedPage.extractionMethod === "ocr") ocrPages++;
          if (savedPage.extractionMethod === "vision") visionPages++;
          if (savedPage.regionRecovered) regionRecoveredPages++;
          if (savedPage.failedOcr) failedOcrPages.push(pageNumber);
          if (savedPage.imageOnly) imageOnlyPages.push(pageNumber);
          if (savedPage.ocrError) ocrErrors.push({ page: pageNumber, reason: savedPage.ocrError });
          if (savedPage.failedVision) failedVisionPages.push(pageNumber);
          if (settings.checkpointAll && fingerprint && settings.preparationId && !checkpoint) {
            await rememberPreparationPage(settings.preparationId, fingerprint, savedPage);
          }
          onProgress({ stage: "extract", page: pageNumber, pageCount, resumed: true,
            message: "استئناف القراءة · الصفحة المحفوظة " + pageNumber + " من " + pageCount });
          continue;
        }
        let page;
        try { page = await pdf.getPage(pageNumber); }
        catch (error) {
          settings.signal?.throwIfAborted();
          failedOcrPages.push(pageNumber);
          const reason="تعذّر فتح الصفحة الأصلية";
          ocrErrors.push({page:pageNumber,reason});
          pages.push({pageNumber,text:"",extractionMethod:"text",extractionUncertain:true,failedOcr:true,
            needsImageReading:true,ocrError:reason,extractionVersion:EXTRACTION_VERSION});
          onProgress({stage:"extract",page:pageNumber,pageCount,message:"تعذّر فتح الصفحة "+pageNumber+"؛ يتابع الصفحات الأخرى."});
          continue;
        }
        try {
          let content, nativeReadFailed=false;
          try { content = margins.content.get(pageNumber) || await page.getTextContent({disableNormalization:true}); }
          catch (_) { settings.signal?.throwIfAborted(); content={items:[],styles:{}};nativeReadFailed=true; }
          margins.content.delete(pageNumber);
          const nativeViewport=page.getViewport({scale:1});
          content = {...content,items:normalizePdfListMarkers((content.items||[]).filter(item=>
            !margins.keys.has(pageMarginKey(item,nativeViewport,pageNumber))))};
          // Read only damaged native text regions first. Native glyphs in
          // intact items and scientific values never go through replacement.
          const badFonts=suspectFontEncoding(content.items);
          if(badFonts.size)content={...content,items:content.items.map(item=>badFonts.has(item.fontName||"")?{...item,str:String(item.str||"").replace(/\p{Script=Greek}/gu,"�")}:item)};
          // Unresolved final sigma/Greek glyphs embedded in Arabic words are
          // still damage after a successful font repair. Preserve standalone
          // Greek medical notation; never accept mixed-script gibberish silently.
          if(fontRepair)content={...content,items:content.items.map(item=>{
            const str=String(item.str||"").replace(/(?<=[\p{Script=Arabic}])\p{Script=Greek}+(?=[\p{Script=Arabic}])/gu,m=>"�".repeat(m.length))
              .replace(/(?<=[\p{Script=Arabic}]{2})ς/gu,"�");
            return str===item.str?item:{...item,str};
          })};
          content={...content,items:joinDamagedNativeFragments(content.items)};
          let localizedRepairs=0, localizedAttempt=false,localizedOcrError="";
          const damagedItems=content.items.filter(item=>countBrokenGlyphs(item.str));
          const nativeLettersBefore=content.items.reduce((sum,item)=>sum+(String(item.str||"").match(/\p{L}/gu)||[]).length,0);
          const cropItems=damagedItems.filter(item=>nativeDamageCrop(page,item,content.items));
          if(settings.deferOcr&&!settings.forceOcr&&localBudget>0&&nativeLettersBefore>=40&&
              cropItems.length>0&&cropItems.length<=6&&damagedItems.length<=6&&workerInitFailures<1&&localRemaining()>4000){
            if(!localDeadline)localDeadline=Date.now()+localBudget;
            try{
              const worker=await ensureOcrWorker("ara");
              if(typeof worker.setParameters==="function"){
                await boundedOcr(worker.setParameters({tessedit_pageseg_mode:"7"}),operationTimeout(),settings.signal);
                localizedAttempt=true;
                onProgress({stage:"ocr-regions",page:pageNumber,pageCount,message:"إصلاح مواضع النص التالف فقط…"});
                const changed=new Map();
                for(const item of cropItems){
                  if(localRemaining()<1800)break;
                  let text=String(item.str||"");
                  for(const mode of [{expanded:false,psm:"7"},{expanded:true,psm:"7"},{expanded:false,psm:"7",scale:1.1},{expanded:false,psm:"7",scale:1.2},{expanded:true,psm:"13"}]){
                    if(localRemaining()<1800||!countBrokenGlyphs(text))break;
                    const bounds=nativeDamageCrop(page,item,content.items,mode.expanded);
                    if(!bounds)continue;
                    if(mode.scale)bounds.scale=Math.min(bounds.scale*mode.scale,Math.sqrt(1800000/(bounds.width*bounds.height)));
                    if(mode.psm==="13")await boundedOcr(worker.setParameters({tessedit_pageseg_mode:"13"}),operationTimeout(),settings.signal);
                    const reading=await recognizeNativeCrop(page,bounds,worker,operationTimeout,settings.signal);
                    if(mode.psm==="13")await boundedOcr(worker.setParameters({tessedit_pageseg_mode:"7"}),operationTimeout(),settings.signal);
                    const repaired=repairNativeItemFromCrop(text,reading.text,reading.confidence,cropWordEvidence(reading));
                    if(countBrokenGlyphs(repaired)<countBrokenGlyphs(text)){text=repaired;changed.set(item,text);}
                  }
                }
                content={...content,items:content.items.map(item=>{
                  if(!changed.has(item))return item;
                  localizedRepairs+=countBrokenGlyphs(item.str)-countBrokenGlyphs(changed.get(item));
                  return {...item,str:changed.get(item)};
                })};
                await boundedOcr(worker.setParameters({tessedit_pageseg_mode:"6"}),operationTimeout(),settings.signal);
              }
            }catch(error){
              settings.signal?.throwIfAborted();
              const worker=ocrWorker;ocrWorker=null;await disposeWorker(worker);
              firstOcrError ||= error;
              localizedOcrError=String(error?.message||"تعذّر تشغيل OCR المحلي.").slice(0,180);
            }
          }
          let operators;
          if(page.getOperatorList&&pdfLib.OPS){
            try { operators=await page.getOperatorList(); } catch { settings.signal?.throwIfAborted(); }
          }
          const plan=readPagePlan(content,operators,pdfLib,nativeViewport,settings.forceOcr===true,nativeReadFailed);
          const {layout,rawPdfText,brokenGlyphs,textLength,hasLayoutDamage,hasDamagedText,severelyDamaged,
            nonStudy,mixedRaster,rasterShare,needsOcr}=plan;
          let text=plan.text;
          const localAllowed = settings.deferOcr && needsOcr && localBudget>0 &&
            !nativeReadFailed && ((hasDamagedText && textLength>=40 && (!localizedAttempt||severelyDamaged||hasLayoutDamage)) ||
              (mixedRaster&&rasterShare>=.32)) &&
            workerInitFailures<1 && localRemaining()>4000;
          if(localAllowed&&!localDeadline)localDeadline=Date.now()+localBudget;
          let usedOcr = localizedRepairs>0&&!needsOcr;
          if(usedOcr)ocrPages++;
          let lineReadings=[];
          let usedVision = false;
          let imageOnly = false;
          let ocrError = localizedOcrError;
          let partialVision = "";
          let attemptedRegions = false;
          let regionRecovered = false;
          const nativeText = text;
          const damagedFonts = new Set(content.items.filter(item => item.fontName && countBrokenGlyphs(item.str)).map(item => item.fontName));
          const nativeEvidence = severelyDamaged ? content.items.filter(item => {
            const value = String(item.str || "");
            if (countBrokenGlyphs(value)) return false;
            if (item.fontName && damagedFonts.size && !damagedFonts.has(item.fontName)) return true;
            return (value.match(/\p{L}/gu) || []).length >= 3 && !damagedFonts.has(item.fontName);
          }).map(item => String(item.str || "")).join("\n") : nativeText;
          const noDigitalText = !rawPdfText.trim() && !nativeText.trim();
          const adequateRegionalText = candidate => preservesNativeEvidence(nativeEvidence, candidate, severelyDamaged);
          const canReconcile = hasLayoutDamage && !brokenGlyphs && !mixedRaster;
          const reconcileCandidate = candidate => canReconcile ? reconcileArabicSpacing(nativeText, candidate) : null;
          const tryRegions = async () => {
            if (settings.deferOcr || attemptedRegions || !visionReader || visionDisabled ||
                regionCalls + 2 > regionLimit || visionCalls + 2 > visionLimit) return;
            attemptedRegions = true;
            onProgress({ stage: "vision-regions", page: pageNumber, pageCount,
              message: "يعيد قراءة مناطق الصفحة " + pageNumber + " من " + pageCount + " بدقة أعلى…" });
            try {
              const candidate = await readVisionRegions(page, pageNumber, visionReader, settings.signal, onProgress, () => {
                regionCalls++; visionCalls++;
              });
              if (candidate.errors.some(error => ["daily_quota", "vision_unavailable", "account_required"].includes(error?.code))) visionDisabled = true;
              const hybrid = reconcileCandidate(candidate.text);
              if (candidate.imageOnly && noDigitalText && !isReadablePageText(text)) {
                imageOnly = true;
                text = "";
                return;
              }
              if (candidate.complete && adequateRegionalText(candidate.text) && (!canReconcile || hybrid?.complete)) {
                text = hybrid?.complete ? hybrid.text : candidate.text;
                usedVision = true;
                regionRecovered = true;
                visionPages++;
                regionRecoveredPages++;
                if (usedOcr) { usedOcr = false; ocrPages--; }
                // A successful read replaces the failed attempts on this page only.
                for (const failures of [failedOcrPages, failedVisionPages]) {
                  let i;
                  while ((i = failures.indexOf(pageNumber)) >= 0) failures.splice(i, 1);
                }
              } else if (canReconcile && hybrid?.repaired) {
                text = hybrid.text;
              } else if (!canReconcile && adequateRegionalText(candidate.text) && candidate.text.length > partialVision.length) {
                partialVision = candidate.text;
              }
            } catch (error) {
              settings.signal?.throwIfAborted();
              if (["daily_quota", "vision_unavailable", "account_required"].includes(error?.code)) visionDisabled = true;
            }
          };
          // A page that failed in the previous hybrid pass goes straight to
          // crop recovery, rather than paying to repeat the same failed full read.
          if (visionReader && (regionPreferredPages.has(pageNumber) || (priorPage && !priorConfirmed))) await tryRegions();
          // Use vision first on defective or image-heavy pages, not on sound digital text.
          // A page is sent only by an explicit caller providing a visionReader.
          if (needsOcr && !settings.deferOcr && !usedVision && !imageOnly && (!attemptedRegions || Boolean(priorPage && !priorConfirmed)) && visionReader && !visionDisabled && visionCalls < visionLimit) {
            let imageCanvas;
            try {
              onProgress({ stage: "vision", page: pageNumber, pageCount, message: "يقرأ نُوى صورة الصفحة " + pageNumber + " من " + pageCount + "…" });
              const base = page.getViewport({ scale: 1 });
              const scale = Math.min(3, 2200 / Math.max(base.width, base.height));
              const viewport = page.getViewport({ scale });
              imageCanvas = document.createElement("canvas");
              imageCanvas.width = Math.ceil(viewport.width);
              imageCanvas.height = Math.ceil(viewport.height);
              const context = imageCanvas.getContext("2d", { alpha: false });
              if (!context) throw new Error("تعذّر تجهيز صورة الصفحة.");
              await page.render({ canvasContext: context, viewport, intent: "print", background: "#ffffff" }).promise;
              settings.signal?.throwIfAborted();
              const image = encodeVisionCanvas(imageCanvas);
              visionCalls++;
              const candidate = await visionReader({ page: pageNumber, image, signal: settings.signal });
              settings.signal?.throwIfAborted();
              const candidateText = String(candidate?.text || "").trim();
              const readable = candidate?.page === pageNumber && isReadablePageText(candidateText);
              const adequate = preservesNativeEvidence(nativeEvidence, candidateText, severelyDamaged);
              const hybrid = reconcileCandidate(candidateText);
              if (candidate?.page === pageNumber && candidate.status === "image_only" && !candidate.warnings?.length && !candidateText && noDigitalText) {
                imageOnly = true;
                text = "";
              } else if (readable && adequate && candidate.status === "complete" && !candidate.warnings?.length &&
                  (!canReconcile || hybrid?.complete)) {
                text = hybrid?.complete ? hybrid.text : candidateText;
                usedVision = true;
                visionPages++;
              } else {
                if (canReconcile && hybrid?.repaired) text = hybrid.text;
                if (!canReconcile && readable && adequate && ["complete", "partial"].includes(candidate?.status)) partialVision = candidateText;
                failedVisionPages.push(pageNumber);
              }
            } catch (error) {
              settings.signal?.throwIfAborted();
              failedVisionPages.push(pageNumber);
              if (["daily_quota", "vision_unavailable", "account_required"].includes(error?.code)) visionDisabled = true;
            } finally {
              if (imageCanvas) { imageCanvas.width = 0; imageCanvas.height = 0; }
            }
          }
          if (needsOcr && !usedVision && !imageOnly && visionReader && !failedVisionPages.includes(pageNumber)) failedVisionPages.push(pageNumber);

          if (needsOcr && settings.deferOcr && !localAllowed) failedOcrPages.push(pageNumber);
          if (needsOcr && (!settings.deferOcr || localAllowed) && !usedVision && !imageOnly) {
            let canvas;
            try {
              onProgress({ stage: "ocr", page: pageNumber, pageCount: pageCount, message: "يتعرّف OCR على الصفحة " + pageNumber + " من " + pageCount + "…" });
              await ensureOcrWorker();
              const mobile=typeof navigator!=="undefined"&&((navigator.deviceMemory>0&&navigator.deviceMemory<=4)||navigator.userAgentData?.mobile||/Android|iPhone|iPad/i.test(navigator.userAgent||""));
              const viewport=ocrViewport(page,mobile);
              canvas = document.createElement("canvas");
              const context = canvas.getContext("2d", { willReadFrequently: false });
              if (!context) throw new Error("تعذّر تجهيز الصفحة لمعالجة OCR.");
              canvas.width = Math.ceil(viewport.width);
              canvas.height = Math.ceil(viewport.height);
              // PDF.js display rendering waits for animation frames, which stop
              // in hidden tabs. Print intent renders the OCR bitmap independently.
              const renderTask = page.render({ canvasContext: context, viewport, intent: "print" });
              try { await boundedOcr(renderTask.promise, operationTimeout(), settings.signal); }
              catch (error) { renderTask.cancel?.(); throw error; }
              const recognize = async (rectangle) => {
                settings.signal?.throwIfAborted();
                try {
                  const result = await boundedOcr(ocrWorker.recognize(canvas, rectangle ? { rectangle } : {}, { text: true, blocks: true }),
                    operationTimeout(), settings.signal);
                  return ocrCandidate(result?.data, canvas.width);
                } catch (error) {
                  const failedWorker = ocrWorker;
                  ocrWorker = null;
                  await disposeWorker(failedWorker);
                  throw error;
                }
              };
              let candidate = await recognize();
              if(candidate.valid&&candidate.partial&&nativeLettersBefore<12&&rasterShare>=.60){
                try{
                  lineReadings=await readWeakLines(candidate,canvas,async crop=>{
                    const r=await boundedOcr(ocrWorker.recognize(crop,{tessedit_pageseg_mode:"7"},{text:true}),operationTimeout(),settings.signal);
                    return r?.data;
                  },()=>settings.deferOcr?localRemaining():Infinity,settings.signal);
                }catch(error){
                  settings.signal?.throwIfAborted();
                  const worker=ocrWorker;ocrWorker=null;await disposeWorker(worker);
                }
              }
              // A second, independent segmentation is especially important
              // on scanned slides containing tables and microscopic images.
              if (ocrWorker && (!settings.deferOcr || localRemaining()>4500) && canvas.height >= 200 && (!candidate.valid || candidate.partial&&candidate.confidence<78&&!lineReadings.length || severelyDamaged || hasLayoutDamage || (mixedRaster&&textLength>=40&&!settings.deferOcr))) {
                const split = ocrSplitY(canvas, context);
                const halves = [
                  { left: 0, top: 0, width: canvas.width, height: split },
                  { left: 0, top: split, width: canvas.width, height: canvas.height - split }
                ];
                const regions = [];
                for (const rectangle of halves) {
                  if(settings.deferOcr&&localRemaining()<2000)break;
                  try { regions.push(await recognize(rectangle)); } catch (error) {
                    settings.signal?.throwIfAborted();
                    firstOcrError ||= error;
                    if (!ocrWorker) break;
                  }
                }
                const readable = regions.filter(region => region.valid);
                // Prefer a complete, better segmented reading, not just the
                // longer string: a long low-confidence page may be gibberish.
                const letters = readable.reduce((sum, region) => sum + region.letters, 0);
                const confidence = letters ? readable.reduce((sum, region) => sum + region.letters * region.confidence, 0) / letters : 0;
                if (readable.length === 2 && normalizeText(readable[0].text)!==normalizeText(readable[1].text) && letters >= candidate.letters * .78 &&
                    (!candidate.valid || candidate.partial || !readable.some(region=>region.partial)) &&
                    (!candidate.valid || confidence >= candidate.confidence - 8 || letters >= candidate.letters * 1.25)) {
                  candidate = { text: readable.map(region => region.text).join("\n\n"), letters, confidence, valid: true, partial:readable.some(region=>region.partial) };
                } else if (!candidate.valid && readable.length) {
                  // Save recoverable material, but flag the page as incomplete.
                  candidate = { text: readable.map(region => region.text).join("\n\n"), letters, confidence, valid: true, partial: true };
                }
              }
              const decision=chooseOcrReading(plan,candidate,nativeEvidence,localAllowed,settings.forceOcr);
              if(!decision.used||decision.text!==candidate.text||!candidate.lines)lineReadings=[];
              text=decision.text;
              usedOcr=decision.used;
              if(usedOcr)ocrPages++;
              if(decision.review)failedOcrPages.push(pageNumber);
            } catch (error) {
              settings.signal?.throwIfAborted();
              failedOcrPages.push(pageNumber);
              ocrError = String(error?.message || "تعذّر تشغيل OCR.").slice(0, 180);
              firstOcrError ||= error;
            } finally {
              if (canvas) {
                canvas.width = 0;
                canvas.height = 0;
              }
            }
          }
          settings.signal?.throwIfAborted();
          // For new files, retry in regions only after the normal vision/OCR
          // path is insufficient. This limits extra inference to the hard pages.
          if (needsOcr && !settings.deferOcr && !usedVision && !imageOnly && (failedOcrPages.includes(pageNumber) || !isReadablePageText(text))) await tryRegions();
          settings.signal?.throwIfAborted();
          // Keep a legible partial image reading only if local OCR could not recover the page.
          if (!usedVision && !imageOnly && partialVision && (!isReadablePageText(text) || (failedOcrPages.includes(pageNumber) && partialVision.length >= text.length))) {
            text = partialVision;
            usedVision = true;
            visionPages++;
            if (usedOcr) { usedOcr = false; ocrPages--; }
            if (!failedOcrPages.includes(pageNumber)) failedOcrPages.push(pageNumber);
          }
          if (imageOnly) {
            imageOnlyPages.push(pageNumber);
            for (const failures of [failedOcrPages, failedVisionPages]) {
              const i = failures.indexOf(pageNumber);
              if (i >= 0) failures.splice(i, 1);
            }
          }
          if (ocrError && !usedVision && !imageOnly) ocrErrors.push({ page: pageNumber, reason: ocrError });
          // Preserve the original PDF, but never expose raw broken-font
          // control bytes in an editable review or a later index.
          if (countBrokenGlyphs(text)) {
            if (!failedOcrPages.includes(pageNumber)) failedOcrPages.push(pageNumber);
            text = markCorruptText(text);
          }
          characterCount += text.length;
          const prepared = {
            pageNumber: pageNumber,
            sourceKind: plan.kind,
            text: text,
            extractionMethod: imageOnly ? "image_only" : usedVision ? "vision" : usedOcr ? "ocr" : "text",
            imageOnly,
            nonStudy,
            ocrError: !usedVision && !imageOnly ? ocrError : "",
            regionRecovered,
            localizedRepairs,
            lineReadings:usedOcr&&failedOcrPages.includes(pageNumber)?lineReadings:[],
            scanOcr:usedOcr&&nativeLettersBefore<12&&rasterShare>=.60,
            needsImageReading: needsOcr,
            extractionVersion: EXTRACTION_VERSION,
            extractionUncertain: !nonStudy && (failedOcrPages.includes(pageNumber) || !isReadablePageText(text)),
            failedOcr: failedOcrPages.includes(pageNumber),
            failedVision: failedVisionPages.includes(pageNumber),
            headingCount: Number(layout && layout.stats && layout.stats.headingCount) || 0,
            bulletCount: Number(layout && layout.stats && layout.stats.bulletCount) || 0,
            paragraphCount: Number(layout && layout.stats && layout.stats.paragraphCount) || 0
          };
          // Do not checkpoint or replace the existing index with a failed
          // reading while offline. Previously completed pages remain resumable.
          if (settings.checkpointAll && typeof navigator !== "undefined" && navigator.onLine === false &&
              !imageOnly && prepared.extractionUncertain) {
            throw new Error("انقطع الاتصال قبل اكتمال قراءة الصفحة " + pageNumber + ".");
          }
          pages.push(prepared);
          settings.signal?.throwIfAborted();
          if (fingerprint && settings.preparationId && (settings.checkpointAll || (text && !failedOcrPages.includes(pageNumber)))) {
            await rememberPreparationPage(settings.preparationId, fingerprint, prepared);
          }
          onProgress({ stage: "extract", page: pageNumber, pageCount: pageCount, message: "تم تجهيز الصفحة " + pageNumber + " من " + pageCount + "…" });
        } finally {
          if (page.cleanup) page.cleanup();
        }
      }
    } finally {
      await disposeWorker(ocrWorker);
      try { await pdf.destroy(); } catch (error) {}
    }

    if (!characterCount && !imageOnlyPages.length && !settings.deferOcr) {
      throw firstOcrError || new Error("لم يُعثر على نص قابل للاستخراج حتى بعد محاولة OCR. قد تكون جودة الصور منخفضة جداً.");
    }

    return {
      pages: pages,
      pageCount: pageCount,
      characterCount: characterCount,
      ocrPages: ocrPages,
      failedOcrPages,
      imageOnlyPages,
      ocrErrors,fontRepair,
      visionPages,
      regionRecoveredPages,
      visionAttempted: Boolean(visionReader),
      failedVisionPages,
      sourceSize: originalSourceSize,
      fingerprint: documentFingerprint,
      sourceDigest
    };
  }


  async function saveLectureSource(lectureId, file) {
    const id = String(lectureId || "").trim();
    if (!id || !file || typeof file.arrayBuffer !== "function") throw new Error("ملف المحاضرة غير صالح للحفظ.");
    const database = await openDatabase();
    const transaction = database.transaction(SOURCE_STORE, "readwrite");
    transaction.objectStore(SOURCE_STORE).put({ lectureId: id, blob: file, name: String(file.name || ""), type: String(file.type || "application/pdf"), size: Number(file.size) || 0, savedAt: new Date().toISOString() });
    await transactionDone(transaction);
    return { lectureId: id, size: Number(file.size) || 0 };
  }

  async function deleteLectureSource(lectureId) {
    const id = String(lectureId || "").trim();
    if (!id) return false;
    const database = await openDatabase();
    const transaction = database.transaction([SOURCE_STORE, PREPARATION_STORE], "readwrite");
    transaction.objectStore(SOURCE_STORE).delete(id);
    transaction.objectStore(PREPARATION_STORE).delete(preparationRange(id));
    await transactionDone(transaction);
    return true;
  }

  async function getLectureSource(lectureId) {
    const id = String(lectureId || "").trim();
    const database = await openDatabase();
    return new Promise(function(resolve, reject) {
      const request = database.transaction(SOURCE_STORE, "readonly").objectStore(SOURCE_STORE).get(id);
      request.onsuccess = function() { resolve(request.result || null); };
      request.onerror = function() { reject(request.error || new Error("تعذّر استرجاع ملف المحاضرة المحفوظ.")); };
    });
  }

  async function saveChatConversation(conversationId, messages) {
    const id = String(conversationId || "__general__");
    const safeMessages = (Array.isArray(messages) ? messages : [])
      .filter(function(message) {
        return message && (message.role === "user" || message.role === "assistant") &&
          typeof message.text === "string";
      })
      .slice(-MAX_CHAT_MESSAGES)
      .map(function(message) {
        return {
          role: message.role,
          text: message.text,
          aiGenerated: Boolean(message.aiGenerated),
          pageNumber: Number(message.pageNumber) || 0,
          pageCount: Number(message.pageCount) || 0,
          studySheet: Boolean(message.studySheet),
          sourceLectureId: String(message.sourceLectureId || ""),
          sourcePages: Array.isArray(message.sourcePages) ? message.sourcePages.map(Number).filter(Number.isFinite).slice(0, 100) : [],
          matchedTerms: Array.isArray(message.matchedTerms) ? message.matchedTerms.map(String).slice(0, 30) : [],
          hasReplacementChars: Boolean(message.hasReplacementChars),
          organized: Boolean(message.organized),
          headingCount: Number(message.headingCount) || 0,
          paragraphCount: Number(message.paragraphCount) || 0,
          bulletCount: Number(message.bulletCount) || 0,
          hasMore: Boolean(message.hasMore),
          sourceNote: String(message.sourceNote || "").slice(0, 200),
          historyScope: String(message.historyScope || ""),
          savedAt: String(message.savedAt || new Date().toISOString())
        };
      });
    const database = await openDatabase();
    const transaction = database.transaction(CHAT_STORE, "readwrite");
    transaction.objectStore(CHAT_STORE).put({
      conversationId: id,
      messages: safeMessages,
      updatedAt: new Date().toISOString()
    });
    await transactionDone(transaction);
    return { conversationId: id, messageCount: safeMessages.length };
  }

  async function getChatConversation(conversationId) {
    const id = String(conversationId || "__general__");
    const database = await openDatabase();
    return new Promise(function(resolve, reject) {
      const request = database.transaction(CHAT_STORE, "readonly").objectStore(CHAT_STORE).get(id);
      request.onsuccess = function() {
        const record = request.result;
        resolve(record && Array.isArray(record.messages) ? record.messages.slice(-MAX_CHAT_MESSAGES) : []);
      };
      request.onerror = function() {
        reject(request.error || new Error("تعذّر استعادة المحادثة المحفوظة."));
      };
    });
  }

  async function deleteChatConversation(conversationId) {
    const id = String(conversationId || "__general__");
    const database = await openDatabase();
    const transaction = database.transaction(CHAT_STORE, "readwrite");
    transaction.objectStore(CHAT_STORE).delete(id);
    await transactionDone(transaction);
    return true;
  }

  async function indexExtractedPages(lectureId, pages, metadata, sourceSize) {
    const id = String(lectureId || "").trim();
    if (!id) throw new Error("معرّف المحاضرة غير صالح.");
    const safePages = (Array.isArray(pages) ? pages : []).map(function (page, index) {
      return {
        pageNumber: Math.max(1, Number(page && page.pageNumber) || index + 1),
        text: String(page && page.text || "").trim(),
        imageOnly: Boolean(page?.imageOnly) && !String(page?.text || "").trim(),
        nonStudy: Boolean(page?.nonStudy) && isAdministrativeNote(page?.text),
        extractionUncertain: !(page?.nonStudy && isAdministrativeNote(page?.text)) && (Boolean(page?.extractionUncertain) || !isReadablePageText(page?.text))
      };
    });
    const characterCount = safePages.reduce(function (sum, page) { return sum + page.text.length; }, 0);
    if (!safePages.length || (!characterCount && !metadata?.allowEmptyIndex)) throw new Error("لا يوجد نص صالح للفهرسة بعد المراجعة.");
    if (safePages.some((page,i)=>page.pageNumber!==i+1)) throw new Error("تعذّر مطابقة ترتيب صفحات الفهرس مع الملف.");

    const allChunks = [];
    safePages.forEach(function (page) {
      allChunks.push.apply(allChunks, splitIntoChunks(page.text, id, page.pageNumber));
    });

    const database = await openDatabase();
    const transaction = database.transaction([CHUNK_STORE, META_STORE, PREPARATION_STORE], "readwrite");
    const chunkStore = transaction.objectStore(CHUNK_STORE);
    const metaStore = transaction.objectStore(META_STORE);
    let committedAt;
    const startIndex = () => {
    const existingRequest = chunkStore.index("lectureId").openCursor(IDBKeyRange.only(id));
    existingRequest.onsuccess = function () {
      const cursor = existingRequest.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      } else {
        allChunks.forEach(function (chunk) { chunkStore.put(chunk); });
        invalidateSearchIndex(id);
        committedAt=new Date(Math.max(Date.now(),(Date.parse(metadata?.expectedIndexedAt)||0)+1)).toISOString();
        metaStore.put({
          lectureId: id,
          name: String((metadata && metadata.name) || ""),
          subject: String((metadata && metadata.subject) || ""),
          pageCount: safePages.length,
          pageTexts: safePages.map(page => page.text),
          imageOnlyPages: safePages.filter(page => page.imageOnly).map(page => page.pageNumber),
          nonStudyPages:safePages.filter(page=>page.nonStudy).map(page=>page.pageNumber),
          nativePageTexts: metadata?.nativePageTexts,
          ocrErrors:(metadata?.ocrErrors||[]).slice(0,58),
          fontRepair:metadata?.fontRepair||null,
          lineReadings:metadata?.lineReadings||Object.fromEntries((Array.isArray(pages)?pages:[]).filter(p=>p.lineReadings?.length&&p.extractionMethod==="ocr").map(p=>[p.pageNumber,p.lineReadings])),
          scanOcrPages:metadata?.scanOcrPages||(Array.isArray(pages)?pages.filter(page=>page.scanOcr).map(page=>page.pageNumber):[]),
          uncertainPages: safePages.filter(page => page.extractionUncertain || metadata?.failedOcrPages?.includes(page.pageNumber)).map(page => page.pageNumber),
          chunkCount: allChunks.length,
          characterCount: characterCount,
          sourceName: String((metadata && metadata.sourceName) || ""),
          sourceSize: Number(sourceSize) || 0,
          fingerprint: String(metadata?.fingerprint || ""),
          sourceDigest: String(metadata?.sourceDigest || ""),
          pageKinds:metadata?.pageKinds||[],
          localPassDone:Boolean(metadata?.localPassDone),
          pageMethods: (Array.isArray(pages) ? pages : []).map(page => page.extractionMethod || "text"),
          recoveryPassAt: metadata?.recoveryPassAt || null,
          readablePages: safePages.filter(page => !page.extractionUncertain && !metadata?.failedOcrPages?.includes(page.pageNumber)).length,
          ocrPages: Number(metadata?.ocrPages) || 0,
          failedOcrPages: metadata?.failedOcrPages ?? [],
          visionPages: Number(metadata?.visionPages) || 0,
          regionRecoveredPages: Number(metadata?.regionRecoveredPages) || 0,
          visionAttempted: Boolean(metadata?.visionAttempted),
          manuallyReviewed: Boolean(metadata?.manuallyReviewed),
          failedVisionPages: metadata?.failedVisionPages ?? [],
          indexedAt: committedAt,
          engineVersion: metadata?.expectedIndexedAt ? (Number(metadata.engineVersion)||EXTRACTION_VERSION) : EXTRACTION_VERSION
        });
        if (safePages.every(page => !page.extractionUncertain) && !metadata?.failedOcrPages?.length) {
          transaction.objectStore(PREPARATION_STORE).delete(preparationRange(id));
        }
      }
    };

    };
    if(metadata?.expectedIndexedAt){
      const guard=metaStore.get(id);
      guard.onsuccess=()=>{
        const current=guard.result;
        if(!current||current.manuallyReviewed||current.indexedAt!==metadata.expectedIndexedAt||current.sourceDigest!==metadata.sourceDigest)transaction.abort();
        else startIndex();
      };
    }else startIndex();
    await transactionDone(transaction);
    return {
      lectureId: id,
      pageCount: safePages.length,
      imageOnlyPages: safePages.filter(page => page.imageOnly).map(page => page.pageNumber),
      chunkCount: allChunks.length,
      readablePages: safePages.filter(page => !page.extractionUncertain && !metadata?.failedOcrPages?.includes(page.pageNumber)).length,
      characterCount: characterCount,
      indexedAt: committedAt
    };
  }

  async function indexReviewedPages(lectureId, pages, metadata) {
    return indexExtractedPages(lectureId, pages, { ...metadata, manuallyReviewed: true }, 0);
  }

  // Knowledge v2. Never mix revisions. A timed-out retry may preserve a
  // previously recovered draft but it cannot upgrade its confidence.
  function retainPriorDrafts(previous, extraction) {
    if(!previous || previous.manuallyReviewed || !extraction.sourceDigest ||
      previous.sourceDigest!==extraction.sourceDigest || previous.pageCount!==extraction.pages.length)return;
    const drafts=new Set([...(previous.uncertainPages||[]),...(previous.failedOcrPages||[])]);
    for(const page of extraction.pages){
      const n=page.pageNumber,i=n-1;
      if(!page.extractionUncertain||!drafts.has(n)||page.imageOnly||page.nonStudy)continue;
      const old=String(previous.pageTexts?.[i]||"").trim();
      const method=previous.pageMethods?.[i];
      if(!isReadablePageText(old)||!["ocr","vision_draft","vision"].includes(method))continue;
      if(isReadablePageText(page.text)&&page.text.length>=old.length*.75&&method!=="vision_draft")continue;
      page.lineReadings=[];
      page.text=old;
      page.extractionMethod=method;
      page.scanOcr=Boolean(previous.scanOcrPages?.includes(n));
      page.failedOcr=true;
      page.needsImageReading=true;
      if(!extraction.failedOcrPages.includes(n))extraction.failedOcrPages.push(n);
    }
    extraction.ocrPages=extraction.pages.filter(p=>p.extractionMethod==="ocr").length;
    extraction.visionPages=extraction.pages.filter(p=>p.extractionMethod==="vision").length;
    extraction.characterCount=extraction.pages.reduce((sum,p)=>sum+p.text.length,0);
  }

  async function indexPdf(lectureId, source, metadata, options) {
    const id = String(lectureId || "").trim();
    if (!id) throw new Error("معرّف المحاضرة غير صالح.");
    const preparationId = options?.preparationId || (options?.resume ? id : "");
    const previous = preparationId ? await getLectureStatus(id).catch(() => null) : null;
    const previousGood = new Map();
    if (previous?.fingerprint && !previous.manuallyReviewed && previous.engineVersion >= 52) {
      for (let index = 0; index < previous.pageCount; index++) {
        const pageNumber = index + 1, text = previous.pageTexts?.[index];
        // Re-evaluate only older scan OCR under the stricter numeric check.
        if(previous.engineVersion<EXTRACTION_VERSION&&previous.pageMethods?.[index]!=="reviewed_page"&&/(?<=\p{Nd})\u1000(?=\p{Nd})/u.test(text))continue;
        if(previous.engineVersion<EXTRACTION_VERSION&&previous.scanOcrPages?.includes(pageNumber)&&
           previous.pageMethods?.[index]==="ocr")continue;
        if (!previous.uncertainPages?.includes(pageNumber) && !previous.failedOcrPages?.includes(pageNumber) && isReadablePageText(text)) {
          previousGood.set(pageNumber, { pageNumber, text, extractionVersion: EXTRACTION_VERSION,
            extractionMethod: previous.pageMethods?.[index] || "text", scanOcr:previous.scanOcrPages?.includes(pageNumber)||false, extractionUncertain: false, needsImageReading: false });
        }
      }
    }
    const priorVisionAttempted = Boolean(previous?.visionAttempted && previous?.engineVersion >= COMPATIBLE_EXTRACTION_VERSION);
    const regionPreferredPages = priorVisionAttempted
      ? [...new Set([...(previous.uncertainPages || []), ...(previous.failedOcrPages || [])])] : [];
    const extraction = await extractPdfPages(source, { ...options, preparationId, priorVisionAttempted, regionPreferredPages,
      verifiedPriorPages: previousGood, priorFingerprint: previous?.fingerprint, priorSourceDigest:previous?.sourceDigest });
    options?.signal?.throwIfAborted();
    retainPriorDrafts(previous,extraction);
    if(previous?.sourceDigest&&previous.sourceDigest===extraction.sourceDigest&&previous.pageCount===extraction.pages.length){
      for(const [i,method] of (previous.pageMethods||[]).entries()){
        if(method!=="reviewed_page"||!isReadablePageText(previous.pageTexts?.[i]))continue;
        Object.assign(extraction.pages[i],{text:previous.pageTexts[i],extractionMethod:method,
          extractionUncertain:false,failedOcr:false,failedVision:false,nonStudy:false,imageOnly:false,needsImageReading:false});
        extraction.failedOcrPages=extraction.failedOcrPages.filter(n=>n!==i+1);
        extraction.failedVisionPages=(extraction.failedVisionPages||[]).filter(n=>n!==i+1);
      }
    }
    const result = await indexExtractedPages(id, extraction.pages, {
      localPassDone:Boolean(options?.deferOcr&&options?.localRecoveryBudgetMs>0&&!extraction.ocrErrors?.length),
      pageKinds:extraction.pages.map((page,i)=>page.sourceKind||previous?.pageKinds?.[i]||"unknown"),
      ...metadata, allowEmptyIndex:Boolean(options?.deferOcr), fingerprint: extraction.fingerprint, sourceDigest: extraction.sourceDigest, recoveryPassAt: new Date().toISOString(),
      ocrPages: extraction.ocrPages, failedOcrPages: extraction.failedOcrPages,
      ocrErrors:extraction.ocrErrors,fontRepair:extraction.fontRepair,
      visionPages: extraction.visionPages, regionRecoveredPages: extraction.regionRecoveredPages, visionAttempted: extraction.visionAttempted, failedVisionPages: extraction.failedVisionPages
    }, extraction.sourceSize);
    result.ocrPages = extraction.ocrPages;
    result.fontRepair=extraction.fontRepair;
    result.ocrErrors=extraction.ocrErrors;
    result.failedOcrPages = extraction.failedOcrPages;
    result.visionPages = extraction.visionPages;
    result.regionRecoveredPages = extraction.regionRecoveredPages;
    result.visionAttempted = extraction.visionAttempted;
    result.failedVisionPages = extraction.failedVisionPages;
    return result;
  }

  function chooseRecoveredText(native, row) {
    const original=String(native||"");
    const candidate=String(row?.result?.text||"").trim();
    if(!["complete","partial"].includes(row?.result?.status)||!isReadablePageText(candidate))return original;
    if(/\p{Nd}\[موضع غير مقروء\]\p{Nd}/u.test(original)){
      // Retain the review flag even with visual support. Preserve all intact
      // digits and require agreement on the entire page including signs/units.
      if(row.result.independentPixels!==true||row.result.status!=="complete"||
         !Array.isArray(row.result.warnings)||row.result.warnings.length)return original;
      const restored=original.replace(/(?<=\p{Nd})\[موضع غير مقروء\](?=\p{Nd})/gu,".");
      return readingKey(restored)===readingKey(candidate)?restored:original;
    }
    const damaged=original.replaceAll(unreadableMarker,"\uFFFD");
    if(!isReadablePageText(damaged)&&(!original.trim()||(original.replaceAll(unreadableMarker,"").match(/\p{L}/gu)||[]).length<12))return candidate;
    if(countBrokenGlyphs(damaged)){
      const values=new Set(scientificNumbers(candidate));
      if(!scientificNumbers(damaged).every(value=>values.has(value)))return original;
      const repaired=repairNativeGlyphs(damaged,candidate);
      if(repaired!==damaged)return markCorruptText(repaired);
      // A complete independent transcription may fill damaged words only if
      // it retains all digital numeric evidence and the intact source words.
      if(row.result.status==="complete"&&!row.result.warnings?.length&&countBrokenGlyphs(damaged)>20&&preservesNativeEvidence(damaged,candidate))return candidate;
    }
    if(hasSuspiciousArabicLayout(damaged)){
      const split=reconcileArabicSpacing(damaged,candidate);
      if(split?.repaired)return markCorruptText(split.text);
    }
    return original;
  }

  // Independent pixel transcription and local OCR must agree in reading
  // order. Never use search normalization: it drops signs and scientific case.
  function readingKey(value) {
    return String(value||"").normalize("NFC")
      .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\u0640]/gu,"")
      .replace(/[٠-٩۰-۹]/gu,d=>String(d.charCodeAt(0)%16))
      .replace(/[٫]/gu,".").replace(/٪/gu,"%")
      .replace(/^\s*#{1,6}[ \t]+/gmu,"")
      .replace(/\s+/gu," ").trim();
  }

  function confirmedReading(local,method,row) {
    const result=row?.result;
    if(!["ocr","text"].includes(method)||result?.independentPixels!==true||
       result.status!=="complete"||!Array.isArray(result.warnings)||result.warnings.length||
       !isReadablePageText(local)||!isReadablePageText(result.text))return false;
    const key=readingKey(local);
    if(key.length<55||key.split(" ").length<8||/[�□]|\.{3}|…|غير (?:واضح|مقروء)/u.test(key))return false;
    return key===readingKey(result.text);
  }

  // One reviewed page must not make its neighbours appear approved.
  async function saveReviewedPage(id,number,value,revision,digest) {
    const record=await getLectureStatus(id);
    const text=String(value||"").trim();
    if(!digest||!revision||record?.sourceDigest!==digest||record.indexedAt!==revision||record.manuallyReviewed||
       !Number.isInteger(number)||number<1||number>record.pageCount||
       record.pageTexts?.length!==record.pageCount||record.imageOnlyPages?.includes(number)||
       record.nonStudyPages?.includes(number))throw Error("تغيّر الملف أو الفهرس. افتح المراجعة مجدداً.");
    if(!isReadablePageText(text)||text.length>40000)throw Error("راجع النص وأكمل المواضع غير المقروءة قبل الحفظ.");
    const pending=new Set([...(record.uncertainPages||[]),...(record.failedOcrPages||[])]);
    if(!pending.delete(number))throw Error("سبق حفظ مراجعة هذه الصفحة.");
    const pages=Array.from(record.pageTexts,(old,i)=>({
      pageNumber:i+1,text:i+1===number?text:old,
      extractionMethod:i+1===number?"reviewed_page":record.pageMethods?.[i]||"text",
      extractionUncertain:pending.has(i+1),imageOnly:record.imageOnlyPages?.includes(i+1),
      nonStudy:record.nonStudyPages?.includes(i+1)
    }));
    return indexExtractedPages(id,pages,{...record,expectedIndexedAt:revision,
      nativePageTexts:record.nativePageTexts||record.pageTexts,
      failedOcrPages:(record.failedOcrPages||[]).filter(n=>n!==number),
      failedVisionPages:(record.failedVisionPages||[]).filter(n=>n!==number),
      ocrErrors:(record.ocrErrors||[]).filter(e=>e.page!==number)},record.sourceSize);
  }

  // Salvage a broken Arabic word even when an unrelated number elsewhere
  // prevents whole-page agreement. The page must remain a review draft.
  function anchoredScanWords(original,result,alternates) {
    if(!original.includes(unreadableMarker)||original.includes("�")||result?.independentPixels!==true||
      result.status!=="complete"||!Array.isArray(result.warnings)||result.warnings.length||
      !result.text||result.text.length>25000||original.length>40000)return original;
    const key=s=>s.normalize("NFC").replace(/[\u064B-\u065F\u0670\u0640]/gu,"");
    const tokenize=s=>[...s.matchAll(/[\p{L}\p{M}\p{N}�]+/gu)].map(m=>({word:key(m[0]),start:m.index,end:m.index+m[0].length})).filter(t=>t.word);
    // PDF RTL layout may mirror the bracket around an English term.
    const gap=s=>/^[\s\u064B-\u065F]+$/u.test(s)?"space":/^\s*،\s*$/u.test(s)?"comma":/^\s*[()]\s*$/u.test(s)?"bracket":"";
    const local=original.replaceAll(unreadableMarker,"�"),src=tokenize(local),ref=tokenize(result.text);
    const arabic=w=>/^[ء-غف-ي]+$/u.test(w);
    const unsafe=w=>/^[وف]?(?:لا|لم|لن|ليس|غير|دون|بدون|إلا|عديم|عدم|نفي|موجب|سالب|ملغ|غرام|ملي|ميكرو)/u.test(w);
    const edits=[];
    let checked=0;
    for(let i=1;i<src.length-1&&checked<32;i++){
      const {word,start,end}=src[i],parts=word.split("�");
      if(parts.length!==2||!arabic(parts.join(""))||word.length>23)continue;
      const left=src[i-1].word,right=src[i+1].word;
      const before=gap(local.slice(src[i-1].end,start)),after=gap(local.slice(end,src[i+1].start));
      const term=after==="bracket"&&/^[A-Za-z]{5,}$/u.test(right)&&parts[0].length>=4;
      if(!arabic(left)||!(arabic(right)||term)||!before||!after||before==="bracket"||after==="bracket"&&!term)continue;
      const extra=left.length+right.length<7||term||before==="comma"||after==="comma"||word.length===2;
      const line=local.slice(local.lastIndexOf("\n",start)+1,local.indexOf("\n",end)<0?local.length:local.indexOf("\n",end)).trim();
      if(alternates?.some(a=>a.from?.replaceAll(unreadableMarker,"�").trim()===line))continue;
      checked++;
      let repair="",matches=0;
      for(let j=1;j<ref.length-1;j++){
        if(ref[j-1].word!==left||ref[j+1].word!==right)continue;
        matches++;
        const w=ref[j].word;
        if(!arabic(w)||unsafe(w)||!w.startsWith(parts[0])||!w.endsWith(parts[1]))continue;
        if(gap(result.text.slice(ref[j-1].end,ref[j].start))!==before||
           gap(result.text.slice(ref[j].end,ref[j+1].start))!==after)continue;
        const size=w.length-word.length+1;
        if(size<1||size>4||w.length<3)continue;
        if(extra&&!([2,-2].some(k=>src[i+k]&&src[i+k].word.length>=3&&arabic(src[i+k].word)&&src[i+k].word===ref[j+k]?.word)))continue;
        repair=w.slice(parts[0].length,parts[0].length+size);
      }
      if(matches===1&&repair)edits.push({index:local.indexOf("�",start),repair});
    }
    let out=local;
    for(const {index,repair} of edits.reverse())out=out.slice(0,index)+repair+out.slice(index+1);
    return out.replaceAll("�",unreadableMarker);
  }

  async function mergeRecoveredDrafts(lectureId,rows) {
    const record=await getLectureStatus(lectureId);
    if(!record?.sourceDigest||record.manuallyReviewed||!record.pageCount)return null;
    const byPage=new Map((rows||[]).filter(row=>row.state==="done"&&row.pdfDigest===record.sourceDigest).map(row=>[row.page,row]));
    const uncertain=new Set([...(record.uncertainPages||[]),...(record.failedOcrPages||[])]);
    const raw=record.nativePageTexts||record.pageTexts||[];
    const methods=[...(record.pageMethods||[])];
    const failed=new Set(record.failedOcrPages||[]);
    let changed=false;
    const pages=Array.from({length:record.pageCount},(_,i)=>{
      const n=i+1,old=String(record.pageTexts?.[i]||""), row=byPage.get(n);
      let imageOnly=record.imageOnlyPages?.includes(n)||false;const nonStudy=record.nonStudyPages?.includes(n)||false;
      let text=old;
      if(row&&(row.result?.page===undefined||row.result.page===n)&&!imageOnly&&!nonStudy&&methods[i]!=="reviewed_page"&&(uncertain.has(n)||!old.trim())){
        const repaired=row.result?.page===n&&uncertain.has(n)&&record.scanOcrPages?.includes(n)
          ?regionalMatch(old,methods[i],row,record.lineReadings?.[n]):"";
        if(uncertain.has(n)&&row.result?.page===n&&confirmedReading(repaired||old,methods[i],row)){
          failed.delete(n);uncertain.delete(n);changed=true;methods[i]="matched_pixels";
          return {pageNumber:n,text:repaired||old,extractionMethod:methods[i],extractionUncertain:false};
        }
        if(repaired&&repaired!==old){
          text=repaired;changed=true;
        }
        if(row.result?.status==="image_only"&&!row.result.warnings?.length&&!old.trim()){
          imageOnly=true;changed=true;uncertain.add(n);failed.delete(n);methods[i]="image_only";
        }
        const first=String(raw[i]||"");
        // An uncertain OCR-from-pixels transcript is not authoritative native
        // text. Accept a complete independent draft only with substantial
        // agreement and all intact numeric evidence; keep both for review.
        const independent=String(row.result?.text||"").trim();
        // Only the exact line covered by a disputed local crop is blocked.
        // Preserve the original index, even where its older scan flag is absent.
        if(row.result?.page===n&&text.includes(unreadableMarker)&&methods[i]!=="matched_pixels"){
          const patched=anchoredScanWords(text,row.result,record.lineReadings?.[n]);
          if(patched!==text){
            changed=true;methods[i]="vision_draft";uncertain.add(n);
            return {pageNumber:n,text:patched,imageOnly,nonStudy,extractionMethod:methods[i],extractionUncertain:true};
          }
          if(methods[i]==="ocr"&&text.length>=60&&!/\p{Nd}\[موضع غير مقروء\]\p{Nd}/u.test(text))
            return {pageNumber:n,text,imageOnly,nonStudy,extractionMethod:methods[i],extractionUncertain:true};
        }
        if(methods[i]==="vision_draft"&&old!==first&&(!first.trim()||first.includes(unreadableMarker)&&
           anchoredScanWords(first,row.result,record.lineReadings?.[n])===old))
          return {pageNumber:n,text:old,imageOnly,nonStudy,extractionMethod:methods[i],extractionUncertain:true};
        // A disputed crop must not be bypassed by copying the entire draft.
        if((repaired||record.lineReadings?.[n]?.length)&&methods[i]==="ocr"&&old.trim())
          return {pageNumber:n,text,imageOnly,nonStudy,extractionMethod:methods[i],extractionUncertain:true};
        const candidate=record.scanOcrPages?.includes(n)&&row.result?.status==="complete"&&!row.result.warnings?.length&&
          isReadablePageText(independent)&&independent.length>=first.length*.75&&preservesNativeEvidence(first,independent)
          ?independent:chooseRecoveredText(first,row);
        if(!repaired&&candidate!==String(raw[i]||"")&&candidate!==old&&(methods[i]!=="vision_draft"||
            (row.result.status==="complete"&&preservesNativeEvidence(old,candidate)))){
          text=candidate;changed=true;methods[i]="vision_draft";uncertain.add(n);
          if(row.result.status==="complete"&&!row.result.warnings?.length&&isReadablePageText(candidate))failed.delete(n);
        }
      }
      return {pageNumber:n,text,imageOnly,nonStudy,extractionMethod:methods[i]||"text",extractionUncertain:uncertain.has(n)};
    });
    if(!changed)return null;
    return indexExtractedPages(lectureId,pages,{...record,allowEmptyIndex:true,nativePageTexts:raw,
      expectedIndexedAt:record.indexedAt,failedOcrPages:[...failed],
      failedVisionPages:(record.failedVisionPages||[]).filter(n=>methods[n-1]!=="matched_pixels"),
      ocrErrors:(record.ocrErrors||[]).filter(e=>methods[e.page-1]!=="matched_pixels")}, record.sourceSize);
  }

  async function getLectureStatus(lectureId) {
    const database = await openDatabase();
    return new Promise(function (resolve, reject) {
      const transaction = database.transaction(META_STORE, "readonly");
      const request = transaction.objectStore(META_STORE).get(String(lectureId));
      request.onsuccess = function () { resolve(request.result || null); };
      request.onerror = function () { reject(request.error || new Error("تعذّر قراءة حالة الفهرسة.")); };
    });
  }

  async function getIndexedLectureIds() {
    const database = await openDatabase();
    return new Promise(function (resolve, reject) {
      const transaction = database.transaction(META_STORE, "readonly");
      const request = transaction.objectStore(META_STORE).getAll();
      request.onsuccess = function () {
        resolve((request.result || []).map(function (item) { return item.lectureId; }));
      };
      request.onerror = function () { reject(request.error || new Error("تعذّر قراءة قائمة المحاضرات المفهرسة.")); };
    });
  }

  async function deleteLectureIndex(lectureId) {
    const id = String(lectureId);
    const database = await openDatabase();
    const transaction = database.transaction([CHUNK_STORE, META_STORE], "readwrite");
    const chunkStore = transaction.objectStore(CHUNK_STORE);
    const request = chunkStore.index("lectureId").openCursor(IDBKeyRange.only(id));
    request.onsuccess = function () {
      const cursor = request.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    transaction.objectStore(META_STORE).delete(id);
    await transactionDone(transaction);
    invalidateSearchIndex(id);
    return true;
  }

  function mergeChunkSequence(chunks) {
    let output = "";
    chunks.forEach(function (chunk) {
      const next = String(chunk.text || "").trim();
      if (!next) return;
      if (!output) {
        output = next;
        return;
      }

      // Long chunks created from a single oversized paragraph overlap by
      // CHUNK_OVERLAP characters. Remove only a strong exact overlap; otherwise
      // preserve the source text rather than risk deleting meaningful content.
      const maxOverlap = Math.min(CHUNK_OVERLAP, output.length, next.length);
      let overlap = 0;
      for (let size = maxOverlap; size >= 24; size--) {
        if (output.slice(-size) === next.slice(0, size)) {
          overlap = size;
          break;
        }
      }
      const remainder = next.slice(overlap).trim();
      if (!remainder) return;
      if (overlap > 0) {
        const previousChar = output.slice(-1);
        const nextChar = remainder.charAt(0);
        const needsSpace = previousChar && nextChar &&
          !/\s/.test(previousChar) && !/\s/.test(nextChar) &&
          !/[،؛:.(\[{«]$/.test(previousChar) &&
          !/^[،؛:.)\]}»]/.test(nextChar);
        output += (needsSpace ? " " : "") + remainder;
      } else {
        output += "\n\n" + remainder;
      }
    });
    return output.trim();
  }

  async function getLectureContent(lectureId) {
    const id = String(lectureId || "").trim();
    if (!id) throw new Error("معرّف المحاضرة غير صالح.");
    const database = await openDatabase();

    const result = await new Promise(function (resolve, reject) {
      const transaction = database.transaction([CHUNK_STORE, META_STORE], "readonly");
      const chunkRequest = transaction.objectStore(CHUNK_STORE)
        .index("lectureId").getAll(IDBKeyRange.only(id));
      const metaRequest = transaction.objectStore(META_STORE).get(id);
      let chunks;
      let metadata;
      let chunksReady = false;
      let metadataReady = false;

      function finishIfReady() {
        if (!chunksReady || !metadataReady) return;
        const pageCount = Number(metadata && metadata.pageCount) || 0;
        const byPage = new Map();
        (chunks || []).forEach(function (chunk) {
          const page = Number(chunk.pageNumber) || 1;
          if (!byPage.has(page)) byPage.set(page, []);
          byPage.get(page).push(chunk);
        });

        const pages = [];
        for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
          const pageChunks = (byPage.get(pageNumber) || []).slice().sort(function (a, b) {
            const aIndex = Number(String(a.id || "").split(":").pop()) || 0;
            const bIndex = Number(String(b.id || "").split(":").pop()) || 0;
            return aIndex - bIndex;
          });
          pages.push({
            pageNumber: pageNumber,
            text: metadata?.pageTexts?.[pageNumber - 1] ?? mergeChunkSequence(pageChunks),
            chunkCount: pageChunks.length,
            imageOnly: Boolean(metadata?.imageOnlyPages?.includes(pageNumber)),
            nonStudy: Boolean(metadata?.nonStudyPages?.includes(pageNumber)),
            recoveredDraft: metadata?.pageMethods?.[pageNumber-1]==="vision_draft",
            // Legacy reviewed indexes did not preserve OCR uncertainty.
            // They are still usable as partial material, but cannot prove coverage.
            extractionUncertain: Boolean(hasSuspiciousArabicLayout(metadata?.pageTexts?.[pageNumber - 1] ?? mergeChunkSequence(pageChunks)) ||
              metadata?.uncertainPages?.includes(pageNumber) ||
              metadata?.failedOcrPages?.includes(pageNumber) ||
              (metadata?.sourceSize === 0 && metadata?.manuallyReviewed === undefined))
          });
        }

        const fullText = pages.map(function (page) {
          return "— الصفحة " + page.pageNumber + " —\n" + (page.text || "");
        }).join("\n\n");

        resolve({
          lectureId: id,
          name: String((metadata && metadata.name) || ""),
          subject: String((metadata && metadata.subject) || ""),
          pageCount: pageCount,
          engineVersion: Number(metadata?.engineVersion) || 0,
          sourceDigest: String(metadata?.sourceDigest || ""),
          manuallyReviewed: Boolean(metadata?.manuallyReviewed),
          indexedAt: String(metadata?.indexedAt || ""),
          failedOcrPages: metadata?.failedOcrPages || [],
          chunkCount: (chunks || []).length,
          characterCount: fullText.length,
          pages: pages,
          indexedPageNumbers: Array.from(byPage.entries())
            .filter(function (entry) { return entry[1].length > 0; })
            .map(function (entry) { return Number(entry[0]); })
            .sort(function (a, b) { return a - b; }),
          emptyPages: pages.filter(function (page) { return !String(page.text || "").trim(); })
            .map(function (page) { return page.pageNumber; }),
          pageChunkCounts: pages.map(function (page) {
            return { pageNumber: page.pageNumber, chunkCount: page.chunkCount };
          }),
          text: fullText
        });
      }

      chunkRequest.onsuccess = function () {
        chunks = chunkRequest.result || [];
        chunksReady = true;
        finishIfReady();
      };
      metaRequest.onsuccess = function () {
        metadata = metaRequest.result || null;
        metadataReady = true;
        finishIfReady();
      };
      chunkRequest.onerror = function () {
        reject(chunkRequest.error || new Error("تعذّر قراءة مقاطع المحاضرة."));
      };
      metaRequest.onerror = function () {
        reject(metaRequest.error || new Error("تعذّر قراءة بيانات المحاضرة."));
      };
      transaction.onerror = function () {
        reject(transaction.error || new Error("تعذّر استرجاع المحاضرة كاملة."));
      };
    });

    if (!result.pageCount || !result.chunkCount) {
      throw new Error("لا توجد محاضرة مفهرسة بهذا المعرّف. افهرس المحاضرة أولاً.");
    }
    return result;
  }

  function organizeText(sourceText) {
    const source = String(sourceText || "")
      .replace(/\r/g, "")
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
      .trim();
    if (!source) return { text: "", pageCount: 0, headingCount: 0, bulletCount: 0, paragraphCount: 0 };

    const pagePattern = /(?:^|\n)\s*[—–-]\s*الصفحة\s+(\d+)\s*[—–-]\s*(?:\n|$)/g;
    const pageMarkers = [];
    let match;
    while ((match = pagePattern.exec(source)) !== null) {
      pageMarkers.push({ number: Number(match[1]), start: match.index, bodyStart: pagePattern.lastIndex });
    }

    const pages = pageMarkers.length
      ? pageMarkers.map(function (marker, index) {
          return {
            number: marker.number,
            source: source.slice(marker.bodyStart, index + 1 < pageMarkers.length ? pageMarkers[index + 1].start : source.length).trim(),
            blocks: []
          };
        })
      : [{ number: 0, source: source, blocks: [] }];

    function parsePage(page) {
      const lines = page.source.split("\n");
      const blocks = [];
      let paragraph = [];
      let pendingBullet = false;

      function flushParagraph() {
        const value = paragraph.join(" ").replace(/\s+/g, " ").trim();
        if (value) blocks.push({ type: "paragraph", text: value });
        paragraph = [];
      }

      lines.forEach(function (rawLine) {
        const line = rawLine.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "").trim();
        if (!line) {
          flushParagraph();
          return;
        }

        const headingMatch = line.match(/^#{1,6}\s+(.+)$/u);
        if (headingMatch) {
          flushParagraph();
          pendingBullet = false;
          blocks.push({ type: "heading", text: headingMatch[1].trim() });
          return;
        }

        const markerOnly = /^(?:[•●▪◦✓✔➢➤❖◆►]|[-–—])$/u.test(line);
        if (markerOnly) {
          flushParagraph();
          pendingBullet = true;
          return;
        }

        const bulletMatch = line.match(/^(?:[-*+]\s+|[•●▪◦✓✔➢➤❖◆►]\s*|\d+[.)]\s+|[أ-ي][.)]\s+)(.+)$/u);
        if (pendingBullet || bulletMatch) {
          flushParagraph();
          const value = (bulletMatch ? bulletMatch[1] : line)
            .replace(/^(?:[•●▪◦✓✔➢➤❖◆►]|[-–—])\s*/u, "")
            .trim();
          if (value) blocks.push({ type: "bullet", text: value });
          pendingBullet = false;
          return;
        }

        pendingBullet = false;
        paragraph.push(line);
      });

      flushParagraph();
      page.blocks = blocks;
    }

    pages.forEach(parsePage);

    // Join a clearly unfinished sentence across a page break, but never
    // absorb a heading or a list item into the previous page's paragraph.
    const connectors = new Set([
      "من", "في", "على", "إلى", "الى", "عن", "مع", "ب", "ل", "و",
      "أو", "او", "أن", "إن", "الذي", "التي", "بسبب", "نتيجة",
      "حتى", "كما", "فبعد", "وبعد", "وعند", "فإذا", "وإذا", "فإن",
      "وبالتالي", "فمن", "ومن"
    ]);
    for (let i = 0; i < pages.length - 1; i++) {
      const current = pages[i].blocks;
      const next = pages[i + 1].blocks;
      if (!current.length || !next.length) continue;
      const last = current[current.length - 1];
      const first = next[0];
      if (last.type !== "paragraph" || first.type !== "paragraph") continue;
      const normalizedLast = last.text.replace(/[،,؛:]+$/u, "").trim();
      const lastToken = normalizedLast.split(/\s+/u).pop() || "";
      const hasOpenEnding = connectors.has(lastToken) || /[,،]\s*$/u.test(last.text);
      const hasTerminal = /[.!؟؛:]$/u.test(last.text);
      if (hasOpenEnding && !hasTerminal) {
        last.text = (last.text + " " + first.text).replace(/\s+/g, " ").trim();
        next.shift();
      }
    }

    let headingCount = 0;
    let bulletCount = 0;
    let paragraphCount = 0;
    const renderedPages = pages.map(function (page) {
      const rendered = page.blocks.map(function (block) {
        if (block.type === "heading") {
          headingCount++;
          return "## " + block.text.replace(/^#{1,6}\s*/, "").trim();
        }
        if (block.type === "bullet") {
          bulletCount++;
          return "- " + block.text;
        }
        paragraphCount++;
        return block.text;
      }).join("\n\n");
      return (page.number ? "— الصفحة " + page.number + " —\n\n" : "") + rendered;
    });

    return {
      text: renderedPages.join("\n\n").trim(),
      pageCount: pages.length,
      headingCount: headingCount,
      bulletCount: bulletCount,
      paragraphCount: paragraphCount
    };
  }

  function searchTermForms(term) {
    const forms = new Set([term]);
    if (term.length > 4 && term.startsWith("ال")) forms.add(term.slice(2));
    if (term.length > 5 && term.endsWith("ات")) forms.add(term.slice(0, -2) + "ه");
    if (term.length > 5 && /ون$|ين$/.test(term)) forms.add(term.slice(0, -2));
    return Array.from(forms).filter(Boolean);
  }


  function splitCompoundQuery(query) {
    const source = String(query || "").replace(/\s+/g, " ").trim();
    if (!source) return [];
    const separators = /\s+(?:وكيف|وما(?:ذا)?|ولماذا|واذكر|ووضح|وقارن|واشرح|بالإضافة إلى|إضافة إلى ذلك|كذلك|ثم|and how|and what|and why|also explain|compare with)\s+/i;
    const parts = source.split(separators).map(function (part) { return part.trim(); }).filter(function (part) {
      return tokenize(part).length >= 2;
    });
    if (parts.length < 2) return [source];
    return parts.slice(0, 4);
  }

  async function searchLectureByParts(lectureId, query, options) {
    const parts = splitCompoundQuery(query);
    if (parts.length <= 1) return searchLecture(lectureId, query, options);
    const perPartLimit = Math.max(2, Math.min(8, Number(options && options.perPartLimit) || 4));
    const merged = new Map();
    for (let index = 0; index < parts.length; index += 1) {
      const matches = await searchLecture(lectureId, parts[index], { ...options, limit: perPartLimit });
      matches.forEach(function (item) {
        const key = item.chunkId || (item.pageNumber + ":" + normalizeText(item.text));
        const current = merged.get(key);
        const partEvidence = {
          index: index + 1,
          text: parts[index],
          score: item.score,
          queryCoverage: item.queryCoverage,
          originalMatchCount: item.originalMatchCount,
          semanticMatchCount: item.semanticMatchCount,
          relevanceScore: item.relevanceScore,
          matchedConcepts: Array.isArray(item.matchedConcepts) ? item.matchedConcepts.slice() : []
        };
        if (current) {
          current.score = Number((current.score + item.score).toFixed(4));
          current.matchedQueryParts.push(partEvidence);
          current.queryCoverage = Math.max(current.queryCoverage || 0, item.queryCoverage || 0);
          current.relevanceScore = Math.max(current.relevanceScore || 0, item.relevanceScore || 0);
          current.originalMatchCount = Math.max(current.originalMatchCount || 0, item.originalMatchCount || 0);
          current.semanticMatchCount = Math.max(current.semanticMatchCount || 0, item.semanticMatchCount || 0);
        } else {
          merged.set(key, Object.assign({}, item, {
            matchedQueryParts: [partEvidence],
            queryPartCount: parts.length
          }));
        }
      });
    }
    const ranked = Array.from(merged.values()).sort(function (a, b) {
      return b.matchedQueryParts.length - a.matchedQueryParts.length ||
        b.score - a.score || a.pageNumber - b.pageNumber;
    });
    return diversifyEvidence(ranked).slice(0, Math.max(1, Math.min(20, Number(options && options.limit) || 12)));
  }

  async function searchLecture(lectureId, query, options) {
    const id = String(lectureId);
    const expandedQuery = expandSemanticQuery(query);
    const terms = expandedQuery.terms;
    const originalTerms = expandedQuery.originalTerms;
    if (!originalTerms.length) return [];
    const topK = Math.max(1, Math.min(20, Number(options && options.limit) || 6));
    // Use a complete, revision-bound snapshot of native page text where
    // available. Clean it before making search chunks: headings and watermarks
    // must not affect term frequency or displace scientific passages.
    const cleaner = typeof options?.cleanText === "function" ? options.cleanText : null;
    const snapshot = Array.isArray(options?.pageTexts) && options.pageTexts.length &&
      options.pageTexts.every(text => typeof text === "string") && options.pageTexts.length === Number(options.pageCount)
      ? options.pageTexts : null;
    let chunks, source;
    if (snapshot) {
      source = snapshot.map((text,index)=>({id:id+":"+ (index+1),pageNumber:index+1,text}));
    } else {
      const database = await openDatabase();
      source = await new Promise(function (resolve, reject) {
        const transaction = database.transaction(CHUNK_STORE, "readonly");
        const request = transaction.objectStore(CHUNK_STORE).index("lectureId").getAll(IDBKeyRange.only(id));
        request.onsuccess = function () { resolve(request.result || []); };
        request.onerror = function () { reject(request.error || new Error("تعذّر البحث في فهرس المحاضرة.")); };
      });
    }
    if (!source.length) return [];
    let searchIndex = searchIndexCache.get(id);
    // Exact content equality also catches same-length edits from another tab
    // and changes between legacy and cleaned page-based retrieval.
    const reusable = searchIndex && searchIndex.cleaner === cleaner && searchIndex.pageMode === Boolean(snapshot) &&
      searchIndex.source.length === source.length && source.every((item,i)=>{
        const saved=searchIndex.source[i];
        return saved.id===item.id && saved.pageNumber===item.pageNumber && saved.text===item.text;
      });
    if (!reusable) {
      chunks = snapshot
        ? source.flatMap(item => splitIntoChunks(cleaner?cleaner(item.text):item.text,id,item.pageNumber))
        : source.map(item=>({...item,text:cleaner?cleaner(item.text):item.text})).filter(item=>String(item.text||"").trim());
      if (!chunks.length) return [];
      // Prepare token maps once per indexed lecture, rather than re-tokenizing
      // every stored chunk on every question.
      const prepared = chunks.map(function (chunk) {
        const tokenCounts = new Map();
        tokenize(chunk.text || "").forEach(function (term) {
          tokenCounts.set(term, (tokenCounts.get(term) || 0) + 1);
        });
        return Object.assign({}, chunk, {
          tokenCounts: tokenCounts,
          uniqueTerms: Array.from(tokenCounts.keys()),
          length: Array.from(tokenCounts.values()).reduce(function (sum, count) { return sum + count; }, 0)
        });
      });

      const documentFrequency = new Map();
      prepared.forEach(function (chunk) {
        chunk.uniqueTerms.forEach(function (term) {
          documentFrequency.set(term, (documentFrequency.get(term) || 0) + 1);
        });
      });
      const averageLength = prepared.reduce(function (sum, chunk) { return sum + chunk.length; }, 0) / prepared.length || 1;
      searchIndex = rememberSearchIndex(id, {
        source: source.map(({id,pageNumber,text})=>({id,pageNumber,text})),
        cleaner: cleaner, pageMode: Boolean(snapshot),
        prepared: prepared,
        documentFrequency: documentFrequency,
        averageLength: averageLength,
        totalDocuments: prepared.length
      });
    } else {
      // Refresh LRU position without rebuilding the index.
      rememberSearchIndex(id, searchIndex);
    }

    const prepared = searchIndex.prepared;
    const documentFrequency = searchIndex.documentFrequency;
    const averageLength = searchIndex.averageLength;
    const totalDocuments = searchIndex.totalDocuments;
    const normalizedQuery = normalizeText(query);
    const scored = [];

    prepared.forEach(function (chunk) {
      const tokenCounts = chunk.tokenCounts;
      let score = 0;
      const matched = new Set();
      const matchedOriginal = new Set();
      const matchedSemantic = new Set();

      terms.forEach(function (queryItem) {
        const queryTerm = queryItem.term;
        const forms = searchTermForms(queryTerm);
        let bestFrequency = 0;
        let bestTerm = "";

        // Exact normalized forms are O(1); scan unique vocabulary only for
        // the prefix fallback, not every token occurrence in the chunk.
        forms.forEach(function (form) {
          const exactFrequency = tokenCounts.get(form) || 0;
          if (exactFrequency > bestFrequency) {
            bestFrequency = exactFrequency;
            bestTerm = form;
          }
        });
        chunk.uniqueTerms.forEach(function (indexedTerm) {
          for (let formIndex = 0; formIndex < forms.length; formIndex += 1) {
            const form = forms[formIndex];
            if (form.length >= 4 && indexedTerm.length >= 4 &&
                (indexedTerm.startsWith(form) || form.startsWith(indexedTerm))) {
              const frequency = tokenCounts.get(indexedTerm) || 0;
              if (frequency > bestFrequency) {
                bestFrequency = frequency;
                bestTerm = indexedTerm;
              }
            }
          }
        });

        if (!bestFrequency) return;
        if (queryItem.semantic) matchedSemantic.add(queryTerm);
        else {
          matched.add(queryTerm);
          matchedOriginal.add(queryTerm);
        }
        const docsWithTerm = documentFrequency.get(bestTerm) || 0;
        const inverseFrequency = Math.log(1 + (totalDocuments - docsWithTerm + 0.5) / (docsWithTerm + 0.5));
        const k1 = 1.2;
        const b = 0.75;
        const length = chunk.length || 1;
        score += queryItem.weight * inverseFrequency * ((bestFrequency * (k1 + 1)) / (bestFrequency + k1 * (1 - b + b * length / averageLength)));
      });

      if (score === 0) {
        const normalizedChunk = normalizeText(chunk.text || "");
        const normalizedTerms = terms.map(function (item) {
          const found = searchTermForms(item.term).find(function (form) {
            return normalizedChunk.includes(form);
          });
          return found ? { term: item.term, weight: item.weight, semantic: item.semantic } : null;
        }).filter(Boolean);
        if (normalizedTerms.length) {
          score = normalizedTerms.reduce(function (sum, item) { return sum + item.weight; }, 0) / originalTerms.length;
          normalizedTerms.forEach(function (item) {
            if (item.semantic) matchedSemantic.add(item.term);
            else { matched.add(item.term); matchedOriginal.add(item.term); }
          });
        }
      }

      if (score > 0) {
        const coverage = matchedOriginal.size / originalTerms.length;
        const phraseBonus = normalizedQuery.length >= 5 && normalizeText(chunk.text || "").includes(normalizedQuery)
          ? 0.35
          : 0;
        const adjustedScore = score * (1 + coverage * 0.15) + phraseBonus;
        scored.push({
          lectureId: id,
          chunkId: String(chunk.id || ""),
          pageNumber: Math.max(1, Number(chunk.pageNumber) || 1),
          text: chunk.text,
          score: Number(adjustedScore.toFixed(4)),
          matchedTerms: Array.from(matched),
          queryCoverage: Number(coverage.toFixed(3)),
          semanticMatches: Array.from(matchedSemantic),
          matchedConcepts: expandedQuery.concepts,
          originalMatchCount: matchedOriginal.size,
          semanticMatchCount: matchedSemantic.size,
          relevanceScore: Number(Math.min(1.15, coverage + Math.min(0.15, matchedSemantic.size * 0.03)).toFixed(4))
        });
      }
    });

    scored.sort(function (a, b) {
      return b.score - a.score || a.pageNumber - b.pageNumber;
    });
    return scored.slice(0, topK);
  }


  // Keep weak keyword coincidences out of the assistant context. Semantic
  // matches may lower the original-term threshold slightly, but never replace
  // the requirement for at least one original query term to match.
  function filterRelevantResults(results, options) {
    const settings = options || {};
    const minCoverage = Math.max(0, Math.min(1, Number(settings.minCoverage) || 0.35));
    const minSemanticCoverage = Math.max(0, Math.min(1, Number(settings.minSemanticCoverage) || 0.12));
    const limit = Math.max(1, Math.min(20, Number(settings.limit) || 6));
    const ranked = (Array.isArray(results) ? results : [])
      .filter(function (item) {
        if (!item) return false;
        const originalMatchCount = Number(item.originalMatchCount) || 0;
        const coverage = Number(item.queryCoverage) || 0;
        const semanticCount = Number(item.semanticMatchCount) || 0;
        const hasConceptEvidence = Boolean(item.matchedConcepts && item.matchedConcepts.length > 0);
        // Allow a strong known-concept match across languages even without
        // a literal token shared with the original query language.
        const strongCrossLanguageMatch = hasConceptEvidence && semanticCount >= 2;
        if (originalMatchCount <= 0 && !strongCrossLanguageMatch) return false;
        return coverage >= minCoverage ||
          (semanticCount > 0 && coverage >= minSemanticCoverage) ||
          strongCrossLanguageMatch;
      })
      .slice()
      .sort(function (a, b) {
        return (Number(b.relevanceScore) || Number(b.queryCoverage) || 0) -
          (Number(a.relevanceScore) || Number(a.queryCoverage) || 0) ||
          (Number(b.score) || 0) - (Number(a.score) || 0);
      });
    return diversifyEvidence(ranked).slice(0, limit);
  }

  // Reserve evidence for distinct subquestions before filling the remaining
  // budget with repeated matches. Use only per-part metrics, not merged scores.
  function diversifyEvidence(ranked, accept = () => true) {
    const remaining = ranked.slice();
    const covered = new Set();
    const selected = [];
    const partsFor = item => (item.matchedQueryParts || [])
      .filter(part => hasStrongEvidence(item, part)).map(part => Number(part.index)).filter(index => index > 0);
    while (remaining.length) {
      let bestIndex = 0, bestGain = -1;
      for (let i = 0; i < remaining.length; i++) {
        const gain = new Set(partsFor(remaining[i]).filter(part => !covered.has(part))).size;
        if (gain > bestGain) { bestIndex = i; bestGain = gain; }
      }
      const item = remaining.splice(bestIndex, 1)[0];
      if (!accept(item)) continue;
      selected.push(item);
      partsFor(item).forEach(part => covered.add(part));
    }
    return selected;
  }

  // Evidence must have meaningful query support, not merely appear in a ranked result.
  function hasStrongEvidence(item, evidence) {
    if (!item || item.extractionUncertain === true || !String(item.text || "").trim()) return false;
    const support = evidence && typeof evidence === "object" ? evidence : item;
    const originalCount = Math.max(0, Number(support.originalMatchCount) || 0);
    const coverage = Math.max(0, Number(support.queryCoverage) || 0);
    const relevance = Math.max(0, Number(support.relevanceScore) || 0);
    const semanticCount = Math.max(0, Number(support.semanticMatchCount) || 0);
    const concepts = Array.isArray(support.matchedConcepts) ? support.matchedConcepts :
      (Array.isArray(item.matchedConcepts) ? item.matchedConcepts : []);
    const hasKnownConcept = concepts.length > 0;

    // Multi-term questions require at least two independently matched original
    // terms. Single-term questions need near-exact support and a high relevance.
    const strongOriginalEvidence =
      (originalCount >= 2 && coverage >= 0.35) ||
      (originalCount === 1 && coverage >= 0.75 && relevance >= 0.75);
    // Cross-language support is accepted only for a known mapped concept with
    // multiple semantic matches; a semantic count alone is never sufficient.
    const strongSemanticEvidence = hasKnownConcept && semanticCount >= 2;
    return strongOriginalEvidence || strongSemanticEvidence;
  }

  // Measure per-part evidence quality after context selection and page-budget limits.
  function evaluateEvidenceCoverage(query, results) {
    const parts = splitCompoundQuery(query);
    const safeResults = Array.isArray(results) ? results : [];
    const coverageParts = parts.map(function (part, index) {
      const inspected = safeResults.map(function (item) {
        if (!item) return null;
        if (parts.length > 1) {
          const tag = Array.isArray(item.matchedQueryParts) && item.matchedQueryParts.find(function (matched) {
            return Number(matched.index) === index + 1;
          });
          const hasPartMetrics = tag && ["originalMatchCount", "queryCoverage", "relevanceScore", "semanticMatchCount", "matchedConcepts"].some(function (key) {
            return Object.prototype.hasOwnProperty.call(tag, key);
          });
          return tag ? { item: item, support: hasPartMetrics ? tag : item } : null;
        }
        return { item: item, support: item };
      }).filter(Boolean);
      const strong = inspected.filter(function (entry) {
        return hasStrongEvidence(entry.item, entry.support);
      });
      const weak = inspected.filter(function (entry) {
        return !hasStrongEvidence(entry.item, entry.support) && String(entry.item.text || "").trim();
      });
      const pages = function (entries) {
        return Array.from(new Set(entries.map(function (entry) {
          return Math.max(1, Number(entry.item.pageNumber) || 1);
        }))).sort(function (a, b) { return a - b; });
      };
      return {
        index: index + 1,
        text: part,
        covered: strong.length > 0,
        evidenceCount: strong.length,
        strongEvidenceCount: strong.length,
        weakEvidenceCount: weak.length,
        pages: pages(strong),
        weakPages: pages(weak),
        confidence: strong.length ? "strong" : (weak.length ? "weak" : "none"),
        evidenceQuality: strong.length ? "strong" : (weak.length ? "weak" : "missing")
      };
    });
    const coveredParts = coverageParts.filter(function (part) { return part.covered; }).length;
    const weakParts = coverageParts.filter(function (part) { return !part.covered && part.weakEvidenceCount > 0; })
      .map(function (part) { return { index: part.index, text: part.text, evidenceCount: part.weakEvidenceCount, pages: part.weakPages }; });
    const missingParts = coverageParts.filter(function (part) { return !part.covered; })
      .map(function (part) { return { index: part.index, text: part.text, weakEvidenceCount: part.weakEvidenceCount }; });
    return {
      totalParts: coverageParts.length,
      coveredParts: coveredParts,
      missingParts: missingParts,
      weakParts: weakParts,
      parts: coverageParts,
      isComplete: coverageParts.length > 0 && coveredParts === coverageParts.length
    };
  }
  // Assemble independently relevant chunks while preserving their page citations.
  function assembleLectureContext(results, options) {
    const settings = options || {};
    const maxChunks = Math.max(1, Math.min(12, Number(settings.maxChunks) || 6));
    const maxChars = Math.max(500, Math.min(20000, Number(settings.maxChars) || 10500));
    const maxBytes = Number(settings.maxBytes) > 0 ? Math.max(500,Math.min(20000,Number(settings.maxBytes))) : Infinity;
    const byteSize = value => new TextEncoder().encode(JSON.stringify(value)).length - 2;
    const seen = new Set();
    const ranked = (Array.isArray(results) ? results : [])
      .filter(function (item) { return item && String(item.text || "").trim(); })
      .slice()
      .sort(function (a, b) {
        return (Number(b.relevanceScore) || Number(b.queryCoverage) || 0) -
          (Number(a.relevanceScore) || Number(a.queryCoverage) || 0) ||
          (Number(b.score) || 0) - (Number(a.score) || 0);
      });
    const selected = [];
    let usedChars = 0, usedBytes = 0;
    diversifyEvidence(ranked, function (item) {
      const text = String(item.text || "").trim();
      const pageNumber = Math.max(1, Number(item.pageNumber) || 1);
      const chunkId = String(item.chunkId || "");
      const identity = chunkId || (pageNumber + ":" + normalizeText(text));
      if (seen.has(identity) || selected.length >= maxChunks) return;
      const partLabel = item.matchedQueryParts && item.matchedQueryParts.length
        ? " — جزء السؤال: " + item.matchedQueryParts.map(function (part) { return String(part.text || "").slice(0, 90); }).join(" / ")
        : "";
      const header = "— الصفحة " + pageNumber + partLabel + (item.extractionUncertain ? " — قراءة غير مؤكدة" : "") + " —";
      const addition = (selected.length ? 2 : 0) + header.length + 1 + text.length;
      const bytes = maxBytes===Infinity ? 0 : byteSize((selected.length ? "\n\n" : "") + header + "\n" + text);
      if (usedChars + addition > maxChars || usedBytes + bytes > maxBytes) return;
      seen.add(identity);
      // Keep retrieval metrics through context assembly so evidence evaluation
      // does not lose the strength scores before the assistant request is built.
      selected.push(Object.assign({}, item, {
        chunkId: chunkId,
        pageNumber: pageNumber,
        text: text,
        matchedQueryParts: Array.isArray(item.matchedQueryParts) ? item.matchedQueryParts : []
      }));
      usedChars += addition;
      usedBytes += bytes;
      return true;
    });
    selected.sort(function (a, b) {
      if (a.pageNumber !== b.pageNumber) return a.pageNumber - b.pageNumber;
      const ai = Number((a.chunkId.match(/:(\d+)$/) || [])[1]);
      const bi = Number((b.chunkId.match(/:(\d+)$/) || [])[1]);
      return (Number.isFinite(ai) ? ai : 0) - (Number.isFinite(bi) ? bi : 0);
    });
    return {
      context: selected.map(function (item) {
        const partLabel = item.matchedQueryParts && item.matchedQueryParts.length
          ? " — جزء السؤال: " + item.matchedQueryParts.map(function (part) { return String(part.text || "").slice(0, 90); }).join(" / ")
          : "";
        return "— الصفحة " + item.pageNumber + partLabel + (item.extractionUncertain ? " — قراءة غير مؤكدة" : "") + " —\n" + item.text;
      }).join("\n\n"),
      sourcePages: Array.from(new Set(selected.map(function (item) { return item.pageNumber; }))),
      sources: selected.map(function (item) { return { chunkId: item.chunkId, pageNumber: item.pageNumber }; }),
      selected: selected,
      chunkCount: selected.length,
      characterCount: selected.reduce(function (sum, item) { return sum + item.text.length; }, 0)
    };
  }

  function assembleStudyQuestionContext(results, question, options = {}) {
    const normal = assembleLectureContext(results, {
      maxChunks: options.maxChunks || 6, maxChars: 10500, maxBytes: 11000
    });
    const normalized = normalizeText(question);
    const narrow = normalized.length <= 110 &&
      /^(?:عرف|ما هو|ما هي|ما معنى|ما المقصود ب|شو يعني|ما وظيفه|كم عدد|ما اسم)\s+/u.test(normalized) &&
      !/(?:بالتفصيل|بشكل مفصل|مع امثله|الفرق|وما|وكيف|ولماذا|واشرح|واذكر|ثم|بالاضافه|انواع|اسباب)/u.test(normalized);
    // Limit only a narrow, standalone single-lecture factual question.
    // A broad or multipart request retains its ordinary evidence budget.
    if (!options.compact || !narrow || splitCompoundQuery(question).length !== 1 ||
        !evaluateEvidenceCoverage(question, normal.selected).isComplete) return normal;
    const compact = assembleLectureContext(results, {maxChunks:3,maxChars:4000,maxBytes:6000});
    return evaluateEvidenceCoverage(question, compact.selected).isComplete ? compact : normal;
  }

  async function diagnosePdfPage(source, pageNumber) {
    if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
    if (!window.pdfjsLib) throw new Error("مكتبة PDF غير جاهزة.");
    const requestedPage = Math.max(1, Math.floor(Number(pageNumber) || 1));
    const bytes = await toPdfBytes(source);
    const loadingTask = window.pdfjsLib.getDocument({ data: bytes, isEvalSupported: false });
    const pdf = await loadingTask.promise;
    try {
      if (requestedPage > pdf.numPages) throw new Error("رقم الصفحة أكبر من عدد صفحات الملف (" + pdf.numPages + ").");
      const page = await pdf.getPage(requestedPage);
      const content = await page.getTextContent({disableNormalization:true});
      const items = (content.items || []).filter(function (item) {
        return item && typeof item.str === "string" && item.str.trim();
      });
      const rawText = items.map(function (item) { return item.str; }).join(" | ");
      const extractedText = extractPageText(content.items || []);
      const organized = organizeText(extractedText);
      const layoutResult = window.MedStepAILayoutEngine && window.MedStepAILayoutEngine.extractPageLayout
        ? window.MedStepAILayoutEngine.extractPageLayout(
            content.items || [],
            content.styles || {},
            page.getViewport({ scale: 1 }).width
          )
        : null;
      // Keep the usual leading sample, and additionally include every PDF.js
      // text item near the specific rows under investigation. This is diagnostic
      // only; it does not change extraction, layout, or indexing behavior.
      const diagnosticRows = [479, 411.52, 500.78];
      const selectedItems = new Map();
      items.slice(0, 100).forEach(function (item, index) {
        selectedItems.set(index, item);
      });
      items.forEach(function (item, index) {
        const y = Number(item.transform && item.transform[5]) || 0;
        if (diagnosticRows.some(function (targetY) {
          return Math.abs(y - targetY) <= 4;
        })) {
          selectedItems.set(index, item);
        }
      });
      const itemDetails = Array.from(selectedItems.entries())
        .sort(function (a, b) { return a[0] - b[0]; })
        .map(function (entry) {
          const index = entry[0];
          const item = entry[1];
          return {
            n: index + 1,
            str: item.str,
            dir: item.dir || "",
            x: Number(item.transform && item.transform[4]) || 0,
            y: Number(item.transform && item.transform[5]) || 0,
            width: Number(item.width) || 0,
            height: Number(item.transform && item.transform[3]) || Number(item.height) || 0,
            fontName: item.fontName || "",
            hasEOL: Boolean(item.hasEOL)
          };
        });
      return {
        pageNumber: requestedPage,
        pageCount: pdf.numPages,
        itemCount: items.length,
        rawText: rawText,
        extractedText: extractedText,
        organizedText: organized.text,
        layoutText: layoutResult ? layoutResult.text : "",
        layoutLines: layoutResult ? layoutResult.lines : [],
        layoutStats: layoutResult ? layoutResult.stats : null,
        itemDetails: itemDetails,
        omittedItems: Math.max(0, items.length - itemDetails.length)
      };
    } finally {
      try { await pdf.destroy(); } catch (error) {}
    }
  }

  window.MedStepAIEngine = Object.freeze({
    version: 1,
    normalizeText: normalizeText,
    countBrokenGlyphs: countBrokenGlyphs,
    repairNativeItemFromCrop,
    extractionVersion: EXTRACTION_VERSION,
    compatibleExtractionVersion: COMPATIBLE_EXTRACTION_VERSION,
    isReadablePageText: isReadablePageText,
    parsePageRange: parsePageRange,
    hasShorthandPageSelection: value => Boolean(shorthandPageSelection(value)),
    summaryPageScope: summaryPageScope,
    splitLectureContextByPages: splitLectureContextByPages,
    tokenize: tokenize,
    expandSemanticQuery: expandSemanticQuery,
    extractPdfPages: extractPdfPages,
    clearPreparationPages: clearPreparationPages,
    loadOrganizedStudyUnits,
    saveOrganizedStudyUnits,
    readBackupStores: readBackupStores,
    mergeBackupStores: mergeBackupStores,
    saveLectureSource: saveLectureSource,
    getLectureSource: getLectureSource,
    deleteLectureSource: deleteLectureSource,
    saveChatConversation: saveChatConversation,
    getChatConversation: getChatConversation,
    deleteChatConversation: deleteChatConversation,
    indexReviewedPages: indexReviewedPages,
    indexPdf: indexPdf,
    anchoredScanWords,ocrSplitY,
    mergeRecoveredDrafts,saveReviewedPage,
    chooseRecoveredText,
    getLectureStatus: getLectureStatus,
    getIndexedLectureIds: getIndexedLectureIds,
    deleteLectureIndex: deleteLectureIndex,
    getLectureContent: getLectureContent,
    retainPriorDrafts,
    hasSuspiciousArabicLayout: hasSuspiciousArabicLayout,
    reconcileArabicSpacing: reconcileArabicSpacing,
    organizeText: organizeText,
    diagnosePdfPage: diagnosePdfPage,
    searchLecture: searchLecture,
    splitCompoundQuery: splitCompoundQuery,
    searchLectureByParts: searchLectureByParts,
    evaluateEvidenceCoverage: evaluateEvidenceCoverage,
    hasStrongEvidence: hasStrongEvidence,
    filterRelevantResults: filterRelevantResults,
    assembleLectureContext: assembleLectureContext,
    assembleStudyQuestionContext: assembleStudyQuestionContext
  });
})();
