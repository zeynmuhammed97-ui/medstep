// A deliberately bounded local retrieval + deterministic computation service.
// Storage adapter is injected, so no raw messages, UID, or history enter shared data.
// The preview uses a Map, not a live persistent or shared multi-account service.
export function createSchoolKnowledge(snapshot,cache=new Map()){
  const engineVersion="sequence-integers-v1";
  const concepts=snapshot.concepts;
  const arabic=s=>s.normalize("NFC").replace(/[\u064B-\u065F\u0670]/g,"").replace(/ـ/g,"")
    .replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/\s+/g," ").trim();
  // Match whole learning intents, not arbitrary keyword fragments. Orthographic
  // leniency is limited to topic labels, never the numerical problem parser.
  const topicKey=s=>arabic(s).replace(/ة(?=\s|$)/g,"ه");
  const clean=s=>arabic(s).replace(/[؟?!.،:]+$/g,"").trim();
  const stripPolite=s=>s.replace(/^(?:(?:مرحبا|اهلا|هلق|هلا|طيب|تمام|نوي|نوا|يا نوي|ممكن|لو سمحت|اذا بتريد|اذا سمحت)[،:\s]+)+/,"").trim();
  function topicRequest(input){
    let target=stripPolite(clean(input));
    const mode=/^(?:عطيني مثال|اعطيني مثال|فرجيني مثال|مثال عن|مثال على|بدي مثال)/.test(target)?"example":
      /^(?:شو (?:هو |هي )?قانون|شو القاعده|شو القاعدة|كيف منحسب|شلون منحسب|كيف بدي احسب|شلون بدي احسب|كيف فيني احسب|شلون فيني احسب|ما قانون|بدي قانون)/.test(target)?"rule":
      /^(?:بسطلي|بسط لي|اشرحلي ببساطة|شرحلي ببساطة|ما فهمت|مو فاهم|ماني فاهم|ما عم افهم)/.test(target)?"simple":"full";
    const prefix=/^(?:عطيني مثال (?:عن|على)|اعطيني مثال (?:عن|على)|فرجيني مثال (?:عن|على)|بدي مثال (?:عن|على)|مثال (?:عن|على)|شو (?:هو |هي )?قانون|شو (?:هي )?القاعدة|شو (?:هي )?القاعده|كيف منحسب|شلون منحسب|بدي قانون|بسطلي|بسط لي|اشرحلي ببساطة|شرحلي ببساطة|مو فاهم|ماني فاهم|ما فهمت|ما عم افهم|بدي (?:افهم|شرح)|بدي تشرحلي|تشرحلي|تشرح لي|فهمني عن|فهمني|شرحلي|شرح لي|اشرحلي|اشرح لي|اشرح|شو (?:يعني|معنى|هو|هي)|ايش يعني|شو|شلون (?:بدي افهم|بدي احسب|بدي حل|فيني افهم|فيني احسب|فيني حل|بفهم|بنعرف|منعرف|بعرف|بحل|بدرس)|كيف (?:بدي افهم|بدي احسب|بدي حل|فيني افهم|فيني احسب|فيني حل|بفهم|بنعرف|منعرف|بعرف|بحل|بدرس)|ما بعرف|ما هو|ما هي|ما معنى|ما قانون|عرف|شرح)\s+/;
    for(let i=0;i<3;i++){const next=target.replace(prefix,"").trim();if(next===target)break;target=next;}
    return {target:topicKey(target),mode};
  }
  // Last reference is session-only and scoped by conversation. It is never a
  // cache key, profile, model prompt or shared student record.
  let lastConcept=null,lastComparison=false;
  const resetContext=()=>{lastConcept=null;lastComparison=false;};
  const followup=new Map([
    ...["ما فهمت","مو فاهم","ماني فاهم","ما عم افهم","ما استوعبت","عيدلي الشرح","عيد الشرح","رجع اشرحلي","اشرحلي ابسط","بسطلي","بسطلي اكتر","بسطها","بسطها شوي","فهمني اكتر","وضحلي اكتر","اشرحلي بطريقة ابسط","اشرحلي شوي شوي"].map(x=>[topicKey(x),"simple"]),
    ...["عطيني مثال","اعطيني مثال","فرجيني مثال","بدي مثال","في مثال","مثال تاني","عطيني مثال تاني","اعطيني مثال تاني","بدي مثال تاني","عطيني مثال عليها","عطيني مثال عليه"].map(x=>[topicKey(x),"example"]),
    ...["شو القانون","شو قانونها","شو قانونه","شو القاعده","شو القاعدة","شو قانونها طيب","بدي القانون","عطيني القانون"].map(x=>[topicKey(x),"rule"])
  ]);
  const comparisonRequests=new Set(["شو الفرق بين المتتالية الحسابية والهندسية","شو الفرق بين الحسابية والهندسية","شو الفرق بين الهندسية والحسابية","شو الفرق بين المتتالية الهندسية والحسابية","ما الفرق بين المتتالية الحسابية والهندسية","ما الفرق بين الحسابية والهندسية","قارن بين المتتالية الحسابية والهندسية","الفرق بين الحسابية والهندسية"].map(topicKey));
  const digits=s=>s.replace(/[٠-٩]/g,c=>String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
    .replace(/[۰-۹]/g,c=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)))
    .replace(/[₀₁₂₃₄₅₆₇₈₉]/g,c=>String("₀₁₂₃₄₅₆₇₈₉".indexOf(c))).replace(/[−–]/g,"-");
  // Only a full, explicitly recognized problem shape. No fuzzy matching on
  // numerical problems: a changed index, negative sign, base or goal is distinct.
  function parse(input){
    if(typeof input!=="string"||!input.trim()||input.length>500)return null;
    const s=digits(stripPolite(arabic(input))).replace(/[،؛,]/g," ").replace(/\s+/g," ").trim();
    const match=s.match(/^(?:(?:عندي|اذا عندي|اذا كان عندي)\s+)?متتالي[ةه] (حسابي[ةه]|هندسي[ةه])(?:\s+فيها)?\s*[: ]\s*u_?(\d{1,2})\s*=\s*([+-]?\d{1,6})\s+([rq])\s*=\s*([+-]?\d{1,4})\s+(?:(?:شلون|كيف)\s+)?(?:(?:بدي|بدنا)\s+)?(?:احسب|اوجد|طلعلي|طلع|قديش|كم(?: قيمة| قيمه)?)\s+(?:(?:مجموع (?:الحدود )?من)\s+u_?(\d{1,2})\s+(?:الي|ل)\s+)?u_?(\d{1,2})[؟?!.]?$/i);
    if(!match)return null;
    const [,kind,from,first,parameter,step,sumFrom,to]=match;
    const type=kind.startsWith("حسابي")?"arithmetic":"geometric";
    const p={type,from:Number(from),first:Number(first),step:Number(step),to:Number(to),...(sumFrom!==undefined?{operation:"sum"}:{})};
    if(sumFrom!==undefined&&Number(sumFrom)!==p.from)return null;
    if(parameter.toLowerCase()!==(type==="arithmetic"?"r":"q")||!validProblem(p))return null;
    return p;
  }
  // Both browser and server enforce the exact same bounded request contract.
  // Extra fields (including raw prompt, uid, token, answer and metadata) fail closed.
  function validProblem(p){
    return p!==null&&typeof p==="object"&&!Array.isArray(p)&&(Object.keys(p).length===5&&!Object.hasOwn(p,"operation")||Object.keys(p).length===6&&Object.hasOwn(p,"operation")&&p.operation==="sum")&&
      ["type","from","first","step","to"].every(k=>Object.hasOwn(p,k))&&
      ["arithmetic","geometric"].includes(p.type)&&
      [p.from,p.first,p.step,p.to].every(Number.isSafeInteger)&&
      p.from>=0&&p.from<=99&&p.to>=p.from&&p.to<=99&&p.to-p.from<=30&&
      Math.abs(p.first)<=100000&&Math.abs(p.step)<=100;
  }
  const keyFor=p=>[snapshot.version,engineVersion,p.type,p.from,p.first,p.step,p.to,p.operation??"term"].join(":");
  function verified(p){
    const n=BigInt(p.to-p.from),start=BigInt(p.first),step=BigInt(p.step);
    // Formula and independently iterated recurrence must agree. Supports
    // q=0 at initial rank without relying on the ambiguous 0^0 convention.
    const sum=p.operation==="sum",count=n+1n;
    const last=p.type==="arithmetic"?start+n*step:n===0n?start:start*step**n;
    const closed=!sum?last:p.type==="arithmetic"?count*(start+last)/2n:step===1n?count*start:start*(1n-step**count)/(1n-step);
    let term=start,iterative=start;
    for(let i=p.from;i<p.to;i++){
      term=p.type==="arithmetic"?term+step:term*step;
      iterative=sum?iterative+term:term;
    }
    return closed===iterative?closed.toString():null;
  }
  function verifyProblem(p){
    if(!validProblem(p))return null;
    const value=verified(p);
    return value===null?null:{key:keyFor(p),value};
  }
  function validMemoryResult(p,result){
    const checked=verifyProblem(p);
    return !!checked&&result!==null&&typeof result==="object"&&!Array.isArray(result)&&
      Object.keys(result).length===3&&Object.hasOwn(result,"source")&&Object.hasOwn(result,"key")&&Object.hasOwn(result,"value")&&
      ["central-saved","central-hit"].includes(result.source)&&result.key===checked.key&&result.value===checked.value;
  }
  function compute(p){
    const checked=verifyProblem(p);
    if(checked===null)return {kind:"unavailable",text:"تعذر التحقق من النتيجة؛ لم تُحفظ."};
    const {key,value}=checked;
    let hit=false;
    const previous=cache.get(key);
    // Cache values are only a canonical number. Do not render arbitrary cached
    // prose or accept a stale/incorrect record. Verification stays independent.
    if(previous===value)hit=true;
    else {
      if(cache.size>=256&&!cache.has(key))cache.delete(cache.keys().next().value);
      cache.set(key,value);
    }
    const n=p.to-p.from,count=n+1,sum=p.operation==="sum",formula=sum
      ? p.type==="arithmetic"?"S = "+count+" × [2 × ("+p.first+") + "+n+" × ("+p.step+")]/2"
        :p.step===1?"S = "+count+" × ("+p.first+")":"S = ("+p.first+") × [1 − ("+p.step+")^"+count+"]/[1 − ("+p.step+")]"
      :p.type==="arithmetic"?"u"+p.to+" = "+p.first+" + ("+p.to+" − "+p.from+") × ("+p.step+")"
      : n===0?"u"+p.to+" = "+p.first:"u"+p.to+" = "+p.first+" × ("+p.step+")^"+n;
    return {kind:hit?"cache-hit":"verified-calculation",text:"الحل الحسابي المحقق\n"+(sum?"مجموع الحدود من u"+p.from+" إلى u"+p.to+" (عددها "+count+")\n":"")+formula+" = "+value+
      "\n\nالتحقق: "+(sum?"تتطابق صيغة المجموع مع الجمع المباشر للحدود.":"تتطابق صيغة الحد مع حساب الحدود المتتابعة.")+" هذا حل حسابي آلي وليس حلاً وزارياً منقولاً.\n"+
      (hit?"استُرجعت النتيجة المحفوظة في هذه الجلسة.":"حُفظت المعطيات الرقمية والنتيجة في ذاكرة هذه الجلسة."),key,value};
  }
  function explain(c,mode="full"){
    const source="\n\nمرجع نطاق الدرس: "+c.reference.title+"، بداية الدرس ص "+c.reference.lessonStart+
      ". الشرح تعليمي أصلي قيد مراجعة مدرس، وليس نصاً وزارياً منقولاً.";
    const blocks=c.blocks.map(b=>b.type==="example"?b.title+"\n"+b.steps.join("\n"):b.text);
    const card=id=>c.cards.find(x=>x.id===id)?.text;
    let body=c.title+"\n\n"+blocks.join("\n\n");
    if(mode==="simple")body="ولا يهمك، خلينا نبسطها خطوة خطوة.\n\n"+card("rule")+"\n\nمثال صغير: "+card("example")+"\n\nانتبه: "+card("trap");
    if(mode==="example")body="أكيد، خلينا ناخد مثال مختلف على "+c.title+":\n\n"+card("example")+"\n\nالفكرة: "+card("rule");
    if(mode==="rule")body="تمام، هاي القاعدة الأساسية لـ"+c.title+":\n\n"+card("rule")+"\n\n"+c.blocks.filter(b=>b.type==="formula").map(b=>b.text).join("\n");
    return {kind:"draft-knowledge",conceptId:c.id,mode,text:body+source};
  }
  function compare(){
    return {kind:"draft-comparison",text:"ببساطة، الفرق بين المتتاليتين هو طريقة الانتقال من حد للحد اللي بعده.\n\nالحسابية: منضيف نفس العدد r بكل خطوة. مثلاً: 2، 5، 8، 11. الفرق ثابت ويساوي 3.\n\nالهندسية: منضرب بنفس العدد q بكل خطوة. مثلاً: 2، 6، 18، 54. الأساس يساوي 3.\n\nهذا شرح تعليمي أصلي قيد مراجعة مدرس."};
  }
  function ask(input){
    if(typeof input!=="string"||!input.trim()||input.length>500){resetContext();return {kind:"unavailable",text:"ابعتلي سؤال مختصر وواضح."};}
    const problem=parse(input);
    if(problem){lastConcept=concepts.find(c=>c.id==="sequence-"+problem.type)??null;lastComparison=false;return compute(problem);}
    const utterance=topicKey(stripPolite(clean(input)));
    if(followup.has(utterance)){
      if(lastConcept)return explain(lastConcept,followup.get(utterance));
      if(lastComparison)return followup.get(utterance)==="rule"?{kind:"clarify",text:"قصدك قانون الحسابية ولا الهندسية؟ قلي أي وحدة."}:compare();
      return {kind:"clarify",text:"أكيد، بس قلي أي درس أو فكرة قصدك حتى اشرحلك بشكل صحيح."};
    }
    if(comparisonRequests.has(utterance)){lastConcept=null;lastComparison=true;return compare();}
    if(["مرحبا","اهلا","هلا","سلام","كيفك","كيف حالك","مرحبا نوى"].map(topicKey).includes(topicKey(clean(input))))
      return {kind:"greeting",text:"أهلا فيك! أنا نُوى. قلي شو حابب تدرس بالرياضيات، ومنمشي خطوة خطوة."};
    if(["شكرا","يسلمو","يعطيك العافيه","يعطيك العافية","شكراً كتير","تمام شكرا","يسلم ايديك","تمام","اي تمام"].map(topicKey).includes(topicKey(clean(input))))
      return {kind:"greeting",text:"العفو! إذا بدك شرح أو مثال على درس، أنا جاهزة."};
    resetContext();
    const {target,mode}=topicRequest(input);
    // Match only intentional topic requests, not arbitrary complex questions
    // that happen to mention a keyword. Never imply unseen official material.
    if(["فهرس الرياضيات","فهرس المنهاج","فهرس المقرر"].includes(target)){
      const lines=snapshot.units.map(u=>u.title+" — "+(u.part==="part-1"?"الجزء الأول":"الجزء الثاني")+"، ص "+u.textbook.from+" ("+u.lessons.length+" دروس)");
      return {kind:"catalog",text:"فهرس الرياضيات (2025–2026)\n\n"+lines.join("\n")+"\n\nالوحدتان الأولى والثانية تحتويان على شرح تجريبي أصلي قيد المراجعة."};
    }
    const exactUnit=snapshot.units.filter(u=>topicKey(u.title)===target||(u.id==="limits-continuity"&&["النهايات","النهايات والاستمرار"].includes(target)));
    if(exactUnit.length===1){
      const u=exactUnit[0];
      return {kind:"catalog",text:u.title+"\n"+u.lessons.map(l=>l.title+" — ص "+l.start).join("\n")+"\n\n"+(u.lessons.every(l=>l.status==="review-draft")?"توجد مسودة شرح لهذه الوحدة.":"هذا فهرس مرجعي؛ الشرح قيد التجهيز.")};
    }
    const known=concepts.filter(c=>[c.title,...c.aliases].some(a=>topicKey(a)===target));
    if(known.length===1){lastConcept=known[0];return explain(lastConcept,mode);}
    const refs=snapshot.units.flatMap(u=>u.lessons.map(l=>({u,l}))).filter(({l})=>topicKey(l.title)===target);
    if(refs.length===1){
      const {u,l}=refs[0];
      return {kind:"reference-only",text:l.title+" — "+(u.part==="part-1"?"الجزء الأول":"الجزء الثاني")+"، بداية الدرس ص "+l.start+". هذا الدرس مفهرس فقط؛ الشرح لم يُعتمد بعد."};
    }
    return {kind:"unavailable",text:"لسه ما عندي جواب موثوق لهالطلب بالمعاينة، وما حفظت السؤال. فيني اشرحلك مفاهيم المتتاليات والإثبات بالتدريج والنهايات والاستمرار، أو احسب حد أو مجموع لهالمتتالية بصيغة واضحة مثل: متتالية حسابية: u1=2، r=3، احسب u5. حل المسائل المفتوحة والربط بالذكاء الاصطناعي قيد التجهيز. (لا يوجد جواب موثوق لهذا الطلب حالياً.)"};
  }
  // Only exact parsed mathematics is sent to an injected authenticated
  // transport. Local teaching stays offline; failed central calls are explicit.
  async function askWithCentralMemory(input,transport){
    const p=parse(input),local=ask(input);
    if(!p||typeof transport!=="function"||!["verified-calculation","cache-hit"].includes(local.kind))return local;
    try{
      const reply=await transport(p);
      if(!validMemoryResult(p,reply))throw Error("invalid central result");
      const label=reply.source==="central-hit"?"استُرجعت النتيجة الموثوقة من ذاكرة نُوى المركزية.":"تم حفظ النتيجة الموثوقة في ذاكرة نُوى المركزية.";
      return {...local,kind:reply.source,text:local.text.slice(0,local.text.lastIndexOf("\n")+1)+label};
    }catch{
      return {...local,text:local.text+"\nتعذّر تأكيد التخزين المركزي؛ النتيجة محققة محلياً فقط.",centralUnavailable:true};
    }
  }
  return {ask,resetContext,prepareProblem:parse,verifyProblem,validMemoryResult,askWithCentralMemory};
}
