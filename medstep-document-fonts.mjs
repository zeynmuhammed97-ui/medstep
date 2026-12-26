// Local, extraction-only repair of incomplete CIDFontType2 Unicode maps.
// The original lecture is never changed. No network or inference service.
const arabic = value => typeof value==="string" && /^[\u0600-\u06ff\ufef5-\ufefc]+$/u.test(value);
const valid = value => typeof value==="string" && value.length>0 &&
  ![...value].some(c=>{const n=c.codePointAt(0);return n===0xfffd||(n&0xffff)>=0xfffe||/[\p{Cc}\p{Cs}\p{Co}\p{Cn}]/u.test(c);});
const same=(a,b)=>a.normalize("NFKC")===b.normalize("NFKC");
const decodeHex=hex=>{if(hex.length%4)return "";let value="";for(let i=0;i<hex.length;i+=4)value+=String.fromCharCode(parseInt(hex.slice(i,i+4),16));return value;};
const encodeHex=value=>Array.from({length:value.length},(_,i)=>value.charCodeAt(i).toString(16).padStart(4,"0")).join("").toUpperCase();
function readCMap(source) {
  const map=new Map();
  for(const block of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)){
    for(const pair of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)){
      const value=decodeHex(pair[2]);if(valid(value))map.set(parseInt(pair[1],16),value);
    }
  }
  for(const block of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)){
    for(const range of block[1].matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi)){
      const start=parseInt(range[1],16),end=parseInt(range[2],16);
      if(end<start||end-start>4096)continue;
      const arr=range[4]?[...range[4].matchAll(/<([0-9a-f]+)>/gi)].map(m=>decodeHex(m[1])):null;
      for(let i=start;i<=end;i++){
        let value=arr?arr[i-start]:String.fromCharCode(parseInt(range[3],16)+(i-start));
        if(valid(value))map.set(i,value);
      }
    }
  }
  return map;
}
function patchCMap(source,patch) {
  const used=new Set();
  let result=source.replace(/\d+\s+beginbfchar([\s\S]*?)endbfchar/g,(_,body)=>{
    const rows=[...body.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>/gi)].map(m=>{
      const id=parseInt(m[1],16);if(patch.has(id)){used.add(id);return "<"+m[1]+"> <"+encodeHex(patch.get(id))+">";}
      return m[0];
    });
    return rows.length+" beginbfchar\n"+rows.join("\n")+"\nendbfchar";
  });
  // Existing valid bfranges are never overwritten. Only these explicitly
  // resolved missing/invalid CIDs may be appended.
  const rows=[...patch].filter(([i])=>!used.has(i)).map(([i,v])=>"<"+i.toString(16).padStart(4,"0").toUpperCase()+"> <"+encodeHex(v)+">");
  let insert="";
  for(let i=0;i<rows.length;i+=100){const group=rows.slice(i,i+100);insert+=group.length+" beginbfchar\n"+group.join("\n")+"\nendbfchar\n";}
  return result.replace(/endcmap\b/,insert+"endcmap");
}
function fontTables(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=o=>view.getUint16(o),i16=o=>view.getInt16(o),u32=o=>view.getUint32(o);
  const tags=new Map();
  const count=u16(4);if(count>128)throw Error("font table limit");
  for(let i=0;i<count;i++){
    const p=12+i*16,tag=String.fromCharCode(...bytes.slice(p,p+4)),off=u32(p+8),len=u32(p+12);
    if(off+len<=bytes.length)tags.set(tag,{off,len});
  }
  const at=tag=>tags.get(tag)?.off;
  const gsub=at("GSUB"),head=at("head"),maxp=at("maxp"),loca=at("loca"),glyf=at("glyf"),hhea=at("hhea"),hmtx=at("hmtx");
  if([gsub,head,maxp,loca,glyf,hhea,hmtx].some(x=>x===undefined))return null;
  const glyphCount=u16(maxp+4),units=u16(head+18),longLoca=i16(head+50)===1,metricsCount=u16(hhea+34);
  const glyphOffset=id=>longLoca?u32(loca+id*4):u16(loca+id*2)*2;
  const glyphInfo=id=>{
    if(id<0||id>=glyphCount)return null;
    const a=glyphOffset(id),b=glyphOffset(id+1),advance=u16(hmtx+Math.min(id,metricsCount-1)*4);
    if(a===b)return {empty:true,advance};
    if(a>b||b>tags.get("glyf").len)return null;
    const contours=i16(glyf+a);return {empty:contours===0,advance,contours};
  };
  const coverage=p=>{
    const format=u16(p),n=u16(p+2),ids=[];
    if(n>glyphCount)return [];
    if(format===1){for(let i=0;i<n;i++)ids.push(u16(p+4+i*2));}
    else if(format===2){for(let i=0;i<n;i++){const a=u16(p+4+i*6),b=u16(p+6+i*6),index=u16(p+8+i*6);if(b<a||b>=glyphCount||index+b-a>glyphCount)throw Error("font coverage");for(let g=a;g<=b;g++)ids[index+g-a]=g;}}
    return ids;
  };
  const featureList=gsub+u16(gsub+6),lookupList=gsub+u16(gsub+8),lookCount=u16(lookupList),fCount=u16(featureList);
  if(lookCount>2048||fCount>2048)return null;
  const shaping=new Set(),ligature=new Set();
  for(let i=0;i<fCount;i++){
    const p=featureList+2+i*6,tag=String.fromCharCode(...bytes.slice(p,p+4)),off=featureList+u16(p+4);
    const target=["isol","init","medi","fina"].includes(tag)?shaping:["rlig","liga"].includes(tag)?ligature:null;
    if(!target)continue;const n=u16(off+2);if(n>lookCount)continue;
    for(let j=0;j<n;j++){const idx=u16(off+4+j*2);if(idx<lookCount)target.add(idx);}
  }
  const graph=new Map(),ligs=[];
  const edge=(a,b)=>{if(a>=glyphCount||b>=glyphCount||a<0||b<0)return;for(const [x,y] of [[a,b],[b,a]]){if(!graph.has(x))graph.set(x,new Set());graph.get(x).add(y);}};
  for(const idx of new Set([...shaping,...ligature])){
    const p=lookupList+u16(lookupList+2+idx*2),type=u16(p),n=u16(p+4);if(n>2048)continue;
    for(let j=0;j<n;j++){
      let sub=p+u16(p+6+j*2),kind=type;
      if(kind===7){if(u16(sub)!==1)continue;kind=u16(sub+2);sub+=u32(sub+4);}
      if(kind===1&&shaping.has(idx)){
        const fmt=u16(sub),ids=coverage(sub+u16(sub+2));
        if(fmt===1){const delta=i16(sub+4);ids.forEach(id=>edge(id,(id+delta)&65535));}
        else if(fmt===2){const count=u16(sub+4);for(let k=0;k<Math.min(count,ids.length);k++)edge(ids[k],u16(sub+6+k*2));}
      }else if(kind===4&&ligature.has(idx)&&u16(sub)===1){
        const ids=coverage(sub+u16(sub+2)),count=u16(sub+4);
        for(let k=0;k<Math.min(count,ids.length);k++){
          const off=sub+u16(sub+6+k*2),m=u16(off);if(m>2048)continue;
          for(let l=0;l<m;l++){const q=off+u16(off+2+l*2),out=u16(q),c=u16(q+2);if(c!==2)continue;ligs.push([out,ids[k],u16(q+4)]);}
        }
      }
    }
  }
  const comps=[],seen=new Set();
  for(const id of graph.keys()){if(seen.has(id))continue;const q=[id],comp=[];for(let k=0;k<q.length;k++){const u=q[k];if(seen.has(u))continue;seen.add(u);comp.push(u);q.push(...graph.get(u));}comps.push(comp);}
  return {glyphCount,units,glyphInfo,comps,ligs};
}
function closeMap(font) {
  for(const comp of font.data.comps){
    const values=[...new Set(comp.filter(id=>font.map.has(id)).map(id=>font.map.get(id)))];
    if(values.length!==1||!arabic(values[0]))continue;
    for(const id of comp)if(!font.map.has(id))font.map.set(id,values[0]);
  }
  const forms={"لآ":"ﻵ","لأ":"ﻷ","لإ":"ﻹ","لا":"ﻻ"},choices=new Map();
  for(const [id,a,b] of font.data.ligs){
    const value=forms[(font.map.get(a)||"")+(font.map.get(b)||"")];
    if(value){if(!choices.has(id))choices.set(id,new Set());choices.get(id).add(value);}
  }
  for(const [id,values] of choices)if(values.size===1&&!font.map.has(id))font.map.set(id,[...values][0]);
}
function compatible(a,b){
  if(a.data.units!==b.data.units)return 0;
  let agree=0;
  for(const [id,v] of a.map){
    const w=b.map.get(id);if(!w||!arabic(v)||!arabic(w))continue;
    if(!same(v,w))return 0;agree++;
  }
  return agree;
}
export function recoverCidMaps(fonts) {
  for(const font of fonts){
    font.map=new Map(font.base);
    // A truly blank, positive-advance glyph cannot be a printed vowel mark.
    // Windows Print-to-PDF sometimes labels the space as a fathatan.
    for(const [id,v] of font.map){
      if(!/^\p{M}+$/u.test(v))continue;
      const info=font.data.glyphInfo(id);
      if(info?.empty&&info.advance>=font.data.units*.15)font.map.set(id," ");
    }
    closeMap(font);
  }
  // Related subsets may contain complementary encoding maps. Only reuse an
  // unmapped Arabic slot when at least two independently embedded font maps
  // agree, >=25 known Arabic IDs align with each donor, no conflicts, and the
  // target actually has that visible glyph. Do not replace any existing map.
  const snapshots=fonts.map(f=>({...f,map:new Map(f.map)}));
  for(let i=0;i<fonts.length;i++){
    const font=fonts[i],peers=snapshots.map((other,j)=>({other,agree:i===j?0:compatible(snapshots[i],other)})).filter(p=>p.agree>=25);
    const evidence=new Map();
    for(const {other:peer,agree} of peers)for(const [id,value] of peer.map){
      if(!arabic(value)||font.map.has(id)||id>=font.data.glyphCount)continue;
      const entry=evidence.get(id)||{values:new Set(),count:0,localAnchor:false};entry.values.add(value);entry.count++;
      // A single donor is usable only when an extensive identical mapping
      // surrounds this exact slot on both sides (not just a similar font).
      if(agree>=50){
        let before=false,after=false;
        for(let d=1;d<=5;d++)for(const k of [id-d,id+d]){
          const a=snapshots[i].map.get(k),b=peer.map.get(k);
          if(arabic(a)&&arabic(b)&&same(a,b)){if(k<id)before=true;else after=true;}
        }
        if(before&&after)entry.localAnchor=true;
      }
      evidence.set(id,entry);
    }
    for(const [id,entry] of evidence){
      const info=font.data.glyphInfo(id);
      if((entry.count>=2||entry.localAnchor)&&entry.values.size===1&&info&&!info.empty){font.map.set(id,[...entry.values][0]);font.peerRepairs=(font.peerRepairs||0)+1;}
    }
    closeMap(font);
  }
  return fonts;
}
export async function repairPdfFonts(bytes, PDFLib, signal) {
  if(!PDFLib?.PDFDocument||bytes.length>30*1024*1024)return null;
  signal?.throwIfAborted();
  const pdf=await PDFLib.PDFDocument.load(bytes,{updateMetadata:false,ignoreEncryption:false});
  const {PDFDict,PDFArray,PDFName,PDFRawStream,decodePDFRawStream}=PDFLib,ctx=pdf.context;
  const key=s=>PDFName.of(s),lookup=(dict,name)=>ctx.lookup(dict.get(key(name)));
  const fonts=[];
  for(const [,dict] of ctx.enumerateIndirectObjects()){
    signal?.throwIfAborted();
    if(!(dict instanceof PDFDict)||String(dict.get(key("Subtype")))!=="/Type0")continue;
    try{
      const descendants=lookup(dict,"DescendantFonts"),cid=ctx.lookup(descendants.get(0));
      if(!(descendants instanceof PDFArray)||String(cid.get(key("Subtype")))!=="/CIDFontType2"||String(cid.get(key("CIDToGIDMap")))!=="/Identity")continue;
      const descriptor=lookup(cid,"FontDescriptor"),file=lookup(descriptor,"FontFile2"),map=lookup(dict,"ToUnicode");
      if(!(file instanceof PDFRawStream)||!(map instanceof PDFRawStream))continue;
      const original=new TextDecoder("latin1").decode(decodePDFRawStream(map).decode());
      if(!/endcmap\b/.test(original))continue;
      const base=readCMap(original);if([...base.values()].filter(arabic).length<5)continue;
      const data=fontTables(decodePDFRawStream(file).decode());if(!data)continue;
      fonts.push({dict,original,base,data,peerRepairs:0});
    }catch{/* malformed or unsupported fonts remain unchanged */}
  }
  recoverCidMaps(fonts);
  let mapChanges=0,fontCount=0,peerRepairs=0;
  for(const font of fonts){
    const patch=new Map([...font.map].filter(([id,v])=>v!==font.base.get(id)));
    if(!patch.size)continue;
    const stream=ctx.flateStream(new TextEncoder().encode(patchCMap(font.original,patch)));
    font.dict.set(key("ToUnicode"),ctx.register(stream));mapChanges+=patch.size;fontCount++;peerRepairs+=font.peerRepairs;
  }
  if(!mapChanges)return null;
  const output=await pdf.save({useObjectStreams:false,addDefaultPage:false,updateFieldAppearances:false});
  signal?.throwIfAborted();
  return {bytes:output,mapChanges,fontCount,peerRepairs};
}
