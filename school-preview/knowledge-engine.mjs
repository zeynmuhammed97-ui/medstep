// A deliberately bounded local retrieval + deterministic computation service.
// Storage adapter is injected, so no raw messages, UID, or history enter shared data.
// The preview uses a Map, not a live persistent or shared multi-account service.
export function createSchoolKnowledge(snapshot,cache=new Map()){
  const engineVersion="sequence-integers-v1";
  const concepts=snapshot.concepts;
  const arabic=s=>s.normalize("NFC").replace(/[\u064B-\u065F\u0670]/g,"").replace(/ـ/g,"")
    .replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/\s+/g," ").trim();
  const topic=s=>arabic(s).replace(/[؟?!.،:]+$/g,"").replace(/^(?:ممكن |لو سمحت )/,"")
    .replace(/^(?:اشرح لي |اشرح |ما هو |ما هي |ما معنى |ما قانون |عرف |شرح )/,"").trim();
  const digits=s=>s.replace(/[٠-٩]/g,c=>String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
    .replace(/[۰-۹]/g,c=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)))
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g,c=>String("₀₁₂₃₄₅₆₇₈₉".indexOf(c))).replace(/[−–]/g,"-");
  // Only a full, explicitly recognized problem shape. No fuzzy matching on
  // numerical problems: a changed index, negative sign, base or goal is distinct.
  function parse(input){
    const s=digits(arabic(input)).replace(/[،؛,]/g," ").replace(/\s+/g," ").trim();
    const match=s.match(/^متتالية (حسابية|هندسية)\s*[: ]\s*u_?(\d{1,2})\s*=\s*([+-]?\d{1,6})\s+([rq])\s*=\s*([+-]?\d{1,4})\s+(?:احسب|اوجد)\s+u_?(\d{1,2})[؟?!.]?$/i);
    if(!match)return null;
    const [,kind,from,first,parameter,step,to]=match;
    const type=kind==="حسابية"?"arithmetic":"geometric";
    const p={type,from:Number(from),first:Number(first),step:Number(step),to:Number(to)};
    if(parameter.toLowerCase()!==(type==="arithmetic"?"r":"q")||p.to<p.from||p.to-p.from>30||Math.abs(p.first)>100000||Math.abs(p.step)>100)return null;
    return p;
  }
  const keyFor=p=>[snapshot.version,engineVersion,p.type,p.from,p.first,p.step,p.to,"term"].join(":");
  function verified(p){
    const n=BigInt(p.to-p.from),start=BigInt(p.first),step=BigInt(p.step);
    // Formula and independently iterated recurrence must agree. Supports
    // q=0 at initial rank without relying on the ambiguous 0^0 convention.
    const closed=p.type==="arithmetic"?start+n*step:n===0n?start:start*step**n;
    let iterative=start;
    for(let i=p.from;i<p.to;i++)iterative=p.type==="arithmetic"?iterative+step:iterative*step;
    return closed===iterative?closed.toString():null;
  }
  function compute(p){
    const key=keyFor(p);
    const value=verified(p);
    if(value===null)return {kind:"unavailable",text:"تعذر التحقق من النتيجة؛ لم تُحفظ."};
    let hit=false;
    const previous=cache.get(key);
    // Cache values are only a canonical number. Do not render arbitrary cached
    // prose or accept a stale/incorrect record. Verification stays independent.
    if(previous===value)hit=true;
    else {
      if(cache.size>=256&&!cache.has(key))cache.delete(cache.keys().next().value);
      cache.set(key,value);
    }
    const n=p.to-p.from,formula=p.type==="arithmetic"
      ? "u"+p.to+" = "+p.first+" + ("+p.to+" − "+p.from+") × ("+p.step+")"
      : n===0?"u"+p.to+" = "+p.first:"u"+p.to+" = "+p.first+" × ("+p.step+")^"+n;
    return {kind:hit?"cache-hit":"verified-calculation",text:"الحل الحسابي المحقق\n"+formula+" = "+value+
      "\n\nالتحقق: تتطابق صيغة الحد مع حساب الحدود المتتابعة. هذا حل حسابي آلي وليس حلاً وزارياً منقولاً.\n"+
      (hit?"استُرجعت النتيجة المحفوظة في هذه الجلسة.":"حُفظت المعطيات الرقمية والنتيجة في ذاكرة هذه الجلسة."),key,value};
  }
  function explain(c){
    return {kind:"draft-knowledge",conceptId:c.id,text:c.title+"\n\n"+
      c.blocks.map(b=>b.type==="example"?b.title+"\n"+b.steps.join("\n"):b.text).join("\n\n")+
      "\n\nمرجع نطاق الدرس: "+c.reference.title+"، بداية الدرس ص "+c.reference.lessonStart+
      ". الشرح تعليمي أصلي قيد مراجعة مدرس، وليس نصاً وزارياً منقولاً."};
  }
  function ask(input){
    if(typeof input!=="string"||!input.trim()||input.length>500)return {kind:"unavailable",text:"أرسل سؤالاً مختصراً وواضحاً."};
    const problem=parse(input);if(problem)return compute(problem);
    const target=topic(input);
    // Match only intentional topic requests, not arbitrary complex questions
    // that happen to mention a keyword. Never imply unseen official material.
    if(["فهرس الرياضيات","فهرس المنهاج","فهرس المقرر"].includes(target)){
      const lines=snapshot.units.map(u=>u.title+" — "+(u.part==="part-1"?"الجزء الأول":"الجزء الثاني")+"، ص "+u.textbook.from+" ("+u.lessons.length+" دروس)");
      return {kind:"catalog",text:"فهرس الرياضيات (2025–2026)\n\n"+lines.join("\n")+"\n\nالوحدة الأولى فقط تحتوي على شرح تجريبي أصلي قيد المراجعة."};
    }
    const exactUnit=snapshot.units.filter(u=>arabic(u.title)===target);
    if(exactUnit.length===1){
      const u=exactUnit[0];
      return {kind:"catalog",text:u.title+"\n"+u.lessons.map(l=>l.title+" — ص "+l.start).join("\n")+"\n\n"+(u.lessons.every(l=>l.status==="review-draft")?"توجد مسودة شرح لهذه الوحدة.":"هذا فهرس مرجعي؛ الشرح قيد التجهيز.")};
    }
    const known=concepts.filter(c=>[c.title,...c.aliases].some(a=>arabic(a)===target));
    if(known.length===1)return explain(known[0]);
    const refs=snapshot.units.flatMap(u=>u.lessons.map(l=>({u,l}))).filter(({l})=>arabic(l.title)===target);
    if(refs.length===1){
      const {u,l}=refs[0];
      return {kind:"reference-only",text:l.title+" — "+(u.part==="part-1"?"الجزء الأول":"الجزء الثاني")+"، بداية الدرس ص "+l.start+". هذا الدرس مفهرس فقط؛ الشرح لم يُعتمد بعد."};
    }
    return {kind:"unavailable",text:"لا يوجد جواب موثوق لهذا الطلب في المعاينة بعد، ولم يُحفظ السؤال. يمكنني شرح مفاهيم المتتاليات والإثبات بالتدريج، أو حساب حد لمتتالية بمعطيات صحيحة مثل: متتالية حسابية: u1=2، r=3، احسب u5. حل المسائل الحرة والربط بالذكاء الاصطناعي قيد التجهيز."};
  }
  return {ask};
}
