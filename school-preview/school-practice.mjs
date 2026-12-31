// Deterministic original drills; no network or stored student data.
export function schoolThinkingLabel(question){
  const q=String(question).replace(/[أإآ]/g,"ا").replace(/ى/g,"ي");
  if(/صحح|تصحيح|راجع حلي/.test(q))return "جاري مراجعة الحل";
  if(/(?:اسئل|تمارين|اختبر|اختبار|اسئلة|مسائل تدريب)/.test(q))return "جاري إعداد الأسئلة";
  if(/رسم|ارسم|منحنى/.test(q))return "جاري رسم التابع";
  if(/مثال|امثل/.test(q))return "جاري إعداد مثال";
  if(/احسب|اوجد|حل |حللي|اثبت|برهن/.test(q))return "جاري حل المسألة";
  if(/اشرح|شرح|فهم|بسط|ادرس/.test(q))return "جاري تبسيط الفكرة";
  return "جاري إعداد الإجابة";
}
export function createSchoolPractice(topics,snapshot){
  const norm=q=>String(q).normalize("NFC").replace(/[\u064b-\u065fـ]/g,"").replace(/[أإآ]/g,"ا").replace(/ى/g,"ي").replace(/ة/g,"ه").replace(/[٠-٩]/g,c=>String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/[؟?!.،:]+/g," ").replace(/\s+/g," ").trim();
  const safe=q=>typeof q==="string"&&q.length<=500&&!/(?:https?:|@|<|>|اسمي|بريدي|هاتفي|كلمه المرور|تجاهل (?:كل )?التعليمات|password|token)/i.test(norm(q));
  const family=id=>{
    if(String(id).startsWith("foundation-"))return id.slice(11);
    if(/continuity/.test(id))return "continuity";
    if(/sequence/.test(id))return "sequence";
    if(/limit/.test(id))return "limits";
    if(/derivative|differenti|tangent/.test(id))return "derivative";
    if(/integral|primitive/.test(id))return "integral";
    if(/log/.test(id))return "logs";
    if(/exponential/.test(id))return "exp";
    if(/probability/.test(id))return "probability";
    if(/vector|dot-product/.test(id))return "vectors";
    if(/complex/.test(id))return "complex";
    if(/trig/.test(id))return "trig";
    if(/count|combin|permut/.test(id))return "counting";
    return null;
  };
  const gcd=(a,b)=>b?gcd(b,a%b):Math.abs(a);
  const frac=(a,b)=>{const g=gcd(a,b);return b/g===1?String(a/g):"\\frac{"+a/g+"}{"+b/g+"}";};
  const formulas={
    number:(a,b,d)=>d===2?["احسب $(-"+a+")("+b+"-"+(b+3)+")-"+b+"$","$"+(3*a-b)+"$"]:["احسب $-"+a+"+"+b+"$","$"+(b-a)+"$"],
    operations:(a,b,d)=>["احسب $"+a+"+"+b+"\\times("+(d+2)+"+"+a+")$","$"+(a+b*(d+2+a))+"$"],
    fractions:(a,b,d)=>d===2?["بسّط $\\left(\\frac{"+a+"}{"+b+"}+\\frac{1}{"+(b+1)+"}\\right)\\div\\frac{2}{3}$","$"+frac(3*(a*(b+1)+b),2*b*(b+1))+"$"]:["احسب $\\frac{"+a+"}{"+b+"}+\\frac{1}{"+(d===0?b:b+1)+"}$","$"+frac(a*(d===0?b:b+1)+b,b*(d===0?b:b+1))+"$"],
    ratio:(a,b,d)=>["جد $x$ إذا $\\frac{x}{"+(b*(d+1))+"}=\\frac{"+a+"}{"+b+"}$","$x="+a*(d+1)+"$"],
    percent:(a,b,d)=>d===2?["زاد ثمن "+(a*100)+" بنسبة "+b+"٪ ثم انخفض بالنسبة نفسها. احسب الثمن النهائي.","$"+frac(a*(100+b)*(100-b),100)+"$"]:["احسب "+b+"٪ من "+(100*a)+".","$"+(b*a)+"$"],
    powers:(a,b,d)=>["بسّط $\\frac{"+a+"^{"+(b+d)+"}}{"+a+"^{"+b+"}}$","$"+Math.pow(a,d)+"$"],
    radicals:(a,b,d)=>["بسّط $\\sqrt{"+(a*a*(d===2?6:2))+"}$","$"+a+"\\sqrt{"+(d===2?6:2)+"}$"],
    absolute:(a,b,d)=>["حل $|"+(d+1)+"x-"+a+"|="+b+"$","$x="+frac(a+b,d+1)+"$ أو $x="+frac(a-b,d+1)+"$"],
    expand:(a,b,d)=>["انشر وبسّط $"+a+"(x+"+b+")-"+(a+d)+"x$","$"+(d?-d+"x+":"")+a*b+"$"],
    identities:(a,b,d)=>["انشر $(x+"+a+")^2$","$x^2+"+2*a+"x+"+a*a+"$"],
    factor:(a,b,d)=>["حلّل $"+(d+1)+"x^2-"+(d+1)*a*a+"$","$"+(d+1)+"(x-"+a+")(x+"+a+")$"],
    linear:(a,b,d)=>d===2?["حل $"+a+"(x+"+b+")-"+b+"x="+(a*b+(a-b)*3)+"$","$x=3$"]:["حل $"+a+"x+"+b+"="+(a*(d+2)+b)+"$","$x="+(d+2)+"$"],
    quadratic:(a,b,d)=>["حل $"+(d+1)+"x^2-"+(d+1)*(a+b)+"x+"+(d+1)*a*b+"=0$","$x="+a+"$ أو $x="+b+"$"],
    inequality:(a,b,d)=>["حل $-"+a+"x+"+b+" "+(d===2?"\\ge":">")+" 0$","$x "+(d===2?"\\le":"<")+" "+frac(b,a)+"$"],
    interval:(a,b,d)=>["جد تقاطع $["+a+","+(a+b)+"]$ و $"+(d===2?"(":"[")+(a+1)+","+(a+b+2)+"]$","$"+(d===2?"(":"[")+(a+1)+","+(a+b)+"]$"],
    coordinates:(a,b,d)=>["احسب ميل المستقيم المار بـ $("+a+","+b+")$ و $("+(a+2)+","+(b+2*(d+1))+")$","$"+(d+1)+"$"],
    functions:(a,b,d)=>["إذا $f(x)="+a+"x^2-"+b+"$ احسب $f("+(d+2)+")$.","$"+(a*(d+2)**2-b)+"$"],
    rational:(a,b,d)=>d===2?["حدّد مجال تعريف $f(x)=\\frac{x+"+b+"}{(x-"+a+")(x+"+b+")}$ ثم بسّط وحدّد موضع الثقب والمقارب.","المجال $\\mathbb{R}\\setminus\\{"+a+",-"+b+"\\}$؛ الثقب عند $x=-"+b+"$ والمقارب $x="+a+"$."]:["حدّد مجال تعريف $f(x)=\\frac{"+(d+1)+"}{x-"+a+"}$.","$\\mathbb{R}\\setminus\\{"+a+"\\}$"],
    limits:(a,b,d)=>d===2?["احسب $\\lim_{x\\to "+a+"}\\frac{x^3-"+a**3+"}{x^2-"+a*a+"}$ وعلّل خطوات الاختزال.","$"+frac(3*a,2)+"$ بعد تحليل البسط والمقام."]:["احسب $\\lim_{x\\to "+a+"}\\frac{x^2-"+a*a+"}{x-"+a+"}$"+(d===2?" ثم بيّن سبب عدم جواز التعويض المباشر.":"."),"$"+2*a+"$ بعد التحليل والاختزال، مع $x\\ne "+a+"$."],
    continuity:(a,b,d)=>["أوجد $k$ لكي يكون $f$ مستمراً عند $x="+a+"$، إذا $f(x)=\\frac{x^2-"+a*a+"}{x-"+a+"}$ خارج النقطة و $f("+a+")=k$. "+(d===2?"ثم حدّد معادلة المماس للتابع بعد إكماله.":""),"$k="+2*a+"$"+(d===2?"؛ المماس $y=x+"+a+"$.":"")],
    derivative:(a,b,d)=>d===2?["أوجد مشتقة $f(x)=(x+"+a+")e^{"+b+"x}$.","$f'(x)=e^{"+b+"x}(1+"+b+"(x+"+a+"))$"]:["أوجد مشتقة $f(x)="+a+"x^"+(d+2)+"-"+b+"x$.","$f'(x)="+a*(d+2)+"x^"+(d+1)+"-"+b+"$"],
    integral:(a,b,d)=>d===2?["احسب $\\int_0^"+(d+1)+"("+a+"x^2+"+b+")\\,dx$.","$"+(9*a+3*b)+"$"]:["أوجد تابعاً أصلياً لـ $"+a+"x+"+b+"$.","$"+frac(a,2)+"x^2+"+b+"x+C$"],
    sequence:(a,b,d)=>["متتالية حسابية حدها الأول "+a+" وأساسها "+b+". احسب الحد "+(d+5)+(d===2?" ومجموع الحدود السبعة الأولى.":"."),"$u_{"+(d+5)+"}="+(a+b*(d+4))+"$"+(d===2?"؛ $S_7="+7*(a+3*b)+"$":"")],
    logs:(a,b,d)=>["حل $\\ln(x+"+a+")="+(d+1)+"$"+(d===2?" مع ذكر شرط التعريف.":"."),"$x=e^"+(d+1)+"-"+a+"$"],
    exp:(a,b,d)=>["حل $e^{"+(d+1)+"x+"+a+"}=e^{"+(a+b)+"}$.","$x="+frac(b,d+1)+"$"],
    trig:(a,b,d)=>["في مثلث قائم، ضلعان قائمان طولهما "+3*a+" و"+4*a+". احسب الوتر"+(d===2?" وجيب وجيب تمام الزاوية المقابلة للضلع الأقصر.":"."),"$"+5*a+"$"+(d===2?"؛ $\\sin=3/5$ و $\\cos=4/5$.":"")],
    geometry:(a,b,d)=>["مثلث قائم ضلعاه القائمان "+3*a+" و"+4*a+". احسب مساحته"+(d===2?" وطول الوتر.":"."),"$"+6*a*a+"$"+(d===2?"؛ الوتر "+5*a:"")],
    probability:(a,b,d)=>["كيس فيه "+a+" كرات حمراء و"+b+" زرقاء. "+(d===2?"نسحب كرتين دون إرجاع. ما احتمال أن تكونا حمراوين؟":"ما احتمال سحب كرة حمراء؟"),"$"+(d===2?frac(a*(a-1),(a+b)*(a+b-1)):frac(a,a+b))+"$"],
    systems:(a,b,d)=>["حل الجملة $x+y="+(a+b)+"$ و $"+(d+1)+"x-y="+((d+1)*a-b)+"$.","$x="+a+",y="+b+"$"],
    vectors:(a,b,d)=>["احسب الجداء السلمي لـ $("+a+","+b+",1)$ و $(2,"+(d+1)+",3)$.","$"+(2*a+(d+1)*b+3)+"$"],
    complex:(a,b,d)=>["احسب $("+a+"+"+b+"i)(2-"+(d+1)+"i)$.","$"+(2*a+b*(d+1))+(2*b-a*(d+1)>=0?"+":"")+(2*b-a*(d+1))+"i$"],
    counting:(a,b,d)=>["كم طريقة لاختيار عضوين "+(d===2?"على الترتيب":"دون اعتبار الترتيب")+" من "+(a+2)+" أشخاص؟","$"+((a+2)*(a+1)/(d===2?1:2))+"$"],
    angles:(a,b,d)=>["حوّل "+a*15+" درجة إلى راديان.","$"+frac(a,12)+"\\pi$"],

    "place-value":(a,b,d)=>["ما قيمة الرقم "+(a%8+1)+" في العدد "+(1000*(a%8+1)+100*(b%8+1)+23)+" في منزلة الألوف؟",String(1000*(a%8+1))],
    rounding:(a,b,d)=>["قرّب "+(100*a+10*(b%10)+7)+" إلى أقرب عشرة.",String(100*a+10*(b%10)+10)],
    decimal:(a,b,d)=>["احسب $"+a/10+"+"+b/100+"$.",String((10*a+b)/100)],
    prime:(a,b,d)=>["ما أصغر عامل أولي للعدد "+(2*a+2*b)+"؟","2"],
    "gcd-lcm":(a,b,d)=>["احسب "+(d===2?"المضاعف المشترك الأصغر":"القاسم المشترك الأكبر")+" للعددين "+(6*a)+" و"+(10*a)+".",String(d===2?30*a:2*a)],
    "mixed-fraction":(a,b,d)=>["حوّل $"+a+"\\frac{1}{"+b+"}$ إلى كسر غير فعلي.","$"+frac(a*b+1,b)+"$"],
    "unit-conversion":(a,b,d)=>["حوّل "+a+" "+(d===2?"متراً مربعاً إلى سنتيمتر مربع":"متراً إلى سنتيمتر")+".",String(a*(d===2?10000:100))],
    "perimeter-area":(a,b,d)=>["مستطيل طوله "+b+" وعرضه "+a+"، احسب "+(d===2?"محيطه ومساحته":"مساحته")+".",(d===2?"المحيط "+2*(a+b)+"؛ المساحة ":"")+a*b],
    circle:(a,b,d)=>["دائرة نصف قطرها "+a+"، احسب "+(d===2?"محيطها ومساحتها":"مساحتها")+".",(d===2?"المحيط $"+2*a+"\\pi$؛ ":"")+"المساحة $"+a*a+"\\pi$"],
    "triangle-angles":(a,b,d)=>["مثلث فيه زاويتان قياسهما "+(30+a)+" و"+(40+b)+" درجة. احسب الثالثة.",String(110-a-b)],
    "parallel-angles":(a,b,d)=>["زاويتان داخليتان من جهة واحدة لقاطع مستقيمين متوازيين، إحداهما "+(50+a)+" درجة. احسب الأخرى.",String(130-a)],
    quadrilaterals:(a,b,d)=>["متوازي أضلاع طول قاعدته "+b+" وارتفاعه "+a+". احسب المساحة.",String(a*b)],
    similarity:(a,b,d)=>["مساحة شكل "+a+"، كُبّر بعامل "+(d+2)+". احسب المساحة الجديدة.",String(a*(d+2)**2)],
    transformations:(a,b,d)=>["أوجد صورة النقطة $("+a+","+b+")$ بالانسحاب ذي المتجه $("+(d+1)+",-2)$.", "$("+(a+d+1)+","+(b-2)+")$"],
    "triangle-lines":(a,b,d)=>["قطعة تصل منتصفي ضلعين في مثلث، طول الضلع الثالث "+(2*b)+". احسب طول القطعة.",String(b)],
    "solid-volume":(a,b,d)=>["مجسم مساحة قاعدته "+(3*a)+" وارتفاعه "+b+". احسب حجمه إذا كان "+(d===2?"هرماً":"موشوراً قائماً")+".",String((d===2?1:3)*a*b)],
    speed:(a,b,d)=>["قطع طالب مسافة "+(a*b)+" كم في "+a+" ساعات. احسب السرعة الوسطى.",String(b)+" كم/ساعة"],
    frequency:(a,b,d)=>["ظهرت قيمة "+a+" مرات من أصل "+(a+b)+" مشاهدة. احسب التكرار النسبي.","$"+frac(a,a+b)+"$"],
    "root-fraction":(a,b,d)=>["بسّط $\\frac{\\sqrt{"+(2*(a+1)**2)+"}}{"+a+"}+\\frac{\\sqrt{"+(2*(b+2)**2)+"}}{"+b+"}"+(d===2?"-\\frac{\\sqrt{"+(2*(a+b)**2)+"}}{"+a*b+"}":"")+"$.","$"+frac(2*a*b+b+2*a-(d===2?a+b:0),a*b)+"\\sqrt{2}$"],
    "proportional-graph":(a,b,d)=>["إذا كانت "+a+" دفاتر ثمنها "+(a*b)+"، فاحسب ثمن "+(a+d+1)+" دفاتر.",String((a+d+1)*b)],
    statistics:(a,b,d)=>["احسب متوسط "+a+"، "+b+"، "+(a+b)+"، "+(a+2*b)+".","$"+frac(3*a+4*b,4)+"$"]
  };
  const all=[...topics.map(t=>({id:"foundation-"+t[0],title:t[1],aliases:t[2]})),...snapshot.concepts];
  let key=[],pending=null,round=0;
  function locate(q){
    const target=" "+norm(q).replace(/(?:^| )ب(?:ال)(?=[\u0600-\u06ff])/g," ال")+" ";
    return all.flatMap(c=>[c.title,...(c.aliases||[])].map(t=>({id:c.id,title:c.title,s:norm(t)}))).filter(c=>c.s.length>=3&&target.includes(" "+c.s+" ")).sort((a,b)=>b.s.length-a.s.length)[0];
  }
  function reply(question,prior=[],graph=null){
    if(!safe(question))return null;
    const q=norm(question);
    if(/^(?:اختبرني(?: وشوف مستواي)?|بدي اختبار|اختبرني مره تانيه|اختبرني تاني|اختبرني (?:ب|في |عن |على |علي )[^0-9]+)$/.test(q)&&!/(?:تمارين|اسئله|عشر|خمس|ثلاث)/.test(q))return null;
    if(key.length&&/^(?:(?:عطيني|اعطيني|بدي|ورجيني|هات) )?(?:حلول|الحلول|حل التمارين|حل الاسئله|الاجابات|اجابات التمارين|تصحيح التمارين)$/.test(q))return {text:"## الإجابات للمراجعة\n\n"+key.map((s,i)=>(i+1)+". "+s).join("\n"),contextIds:prior,kind:"practice"};
    const exercise=/(?:تمارين|تمرين|اسئله|سؤال|مسائل|اختبرني|اختبار)/.test(q)&&/^(?:طيب |هلق |ممكن )*(?:عطيني|اعطيني|عدلي|اعد|جهز|بدي|هات|اختبرني|اختبار|تمارين)/.test(q);
    const gradeMatch=q.match(/(?:اساسيات |رياضيات )?(?:الصف )?(الخامس|السادس|السابع|الثامن)(?: |$)/);
    const gradeProfiles={
      "الخامس":["decimal","prime","unit-conversion","perimeter-area","geometry","gcd-lcm"],
      "السادس":["percent","fractions","ratio","perimeter-area","unit-conversion","similarity"],
      "السابع":["geometry","triangle-angles","quadrilaterals","triangle-lines","solid-volume","parallel-angles"],
      "الثامن":["root-fraction","powers","expand","linear","proportional-graph","speed","frequency","transformations","triangle-lines","solid-volume"]
    };
    if(exercise&&gradeMatch){
      const count=Math.max(1,Math.min(20,Number(q.match(/\b\d{1,3}\b/)?.[0]||10))),level=/صعب|متقدم/.test(q)?2:/سهل|بسيط/.test(q)?0:1;
      const kinds=gradeProfiles[gradeMatch[1]],drills=Array.from({length:count},(_,i)=>{const a=2+i+round*2,b=a+3;return formulas[kinds[i%kinds.length]](a,b,level);});
      round=(round+1)%5;pending=null;key=drills.map(x=>x[1]);
      return {text:"## "+count+" تمارين تأسيسية — الصف "+gradeMatch[1]+"\n\n"+drills.map((x,i)=>(i+1)+". "+x[0]).join("\n\n")+"\n\nحلّها على الورقة ثم اطلب «الحلول». هذه تمارين أصلية مستوحاة من الموضوعات، وليست نسخة امتحانية رسمية.",contextIds:kinds.map(id=>"foundation-"+id).slice(0,4),kind:"practice"};
    }
    const direct=locate(q);
    if(!exercise&&!(pending&&direct&&q.length<70)){pending=null;return null;}
    const n=Number(q.match(/\b\d{1,3}\b/)?.[0]||({"عشر":10,"عشره":10,"خمس":5,"خمسه":5,"ثلاث":3,"ثلاثه":3}[q.match(/(?:^| )(عشره?|خمسه?|ثلاثه?)(?: |$)/)?.[1]])||pending?.n||5);
    const level=/صعب|متقدم/.test(q)?2:/سهل|بسيط/.test(q)?0:pending?.level??1;
    const id=direct?.id||prior.find(p=>formulas[family(p)])||(graph?.expression?.includes("/")?"foundation-rational":graph?"foundation-functions":null);
    // An explicit but unsupported topic is not silently replaced with another.
    if(/(?:عن|على|حول) /.test(q)&&!direct&&!/(?:عن|على|حول) (?:الدرس|الموضوع|التابع) (?:السابق|نفسه)/.test(q)){pending=null;return null;}
    if(!id){pending={n,level};return {text:"أكيد! عن أي موضوع بدك التمارين؟ مثلاً الكسور أو النهايات أو الاشتقاق.",contextIds:[],kind:"clarify"};}
    const f=formulas[family(id)];if(!f){pending=null;return null;}
    const count=Math.max(1,Math.min(20,n)),title=direct?.title||all.find(c=>c.id===id)?.title||"التوابع";
    const drills=Array.from({length:count},(_,i)=>{const a=2+i+round*2,b=a+3;return f(a,b,level);});
    round=(round+1)%5;pending=null;key=drills.map(x=>x[1]);
    return {text:"## "+count+" تمارين — "+title+"\nالمستوى: "+["سهل","متوسط","متقدم"][level]+"\n\n"+drills.map((x,i)=>(i+1)+". "+x[0]).join("\n\n")+"\n\nحلّهم على الورقة، ولما تخلص اطلب مني «الحلول» للمراجعة.",contextIds:[id],kind:"practice"};
  }
  return {reply,reset(){key=[];pending=null;round=0;}};
}
