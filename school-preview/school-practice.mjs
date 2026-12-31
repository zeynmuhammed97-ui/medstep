// Deterministic original drills; no network or stored student data.
export function schoolThinkingLabel(question){
  const q=String(question).replace(/[أإآ]/g,"ا").replace(/ى/g,"ي");
  if(/صحح|تصحيح|راجع حلي/.test(q))return "جاري مراجعة الحل";
  if(/(?:اسئل|تمارين|اختبر|اختبار|اسئلة|مسائل تدريب|نوع|نوّع|الافكار|غير الافكار)/.test(q))return "جاري إعداد الأسئلة";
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
    rational:(a,b,d)=>d===2?["حدّد مجال تعريف $f(x)=\\frac{x+"+b+"}{(x-"+a+")(x+"+b+")}$ ثم بسّط وحدّد موضع الثقب والمقارب.","المجال: جميع الأعداد الحقيقية عدا $"+a+"$ و $-"+b+"$؛ الثقب عند $x=-"+b+"$ والمقارب $x="+a+"$."]:["حدّد مجال تعريف $f(x)=\\frac{"+(d+1)+"}{x-"+a+"}$.","جميع الأعداد الحقيقية عدا $"+a+"$"],
    limits:(a,b,d)=>d===2?["احسب $\\lim_{x\\to "+a+"}\\frac{x^3-"+a**3+"}{x^2-"+a*a+"}$ وعلّل خطوات الاختزال.","$"+frac(3*a,2)+"$ بعد تحليل البسط والمقام."]:["احسب $\\lim_{x\\to "+a+"}\\frac{x^2-"+a*a+"}{x-"+a+"}$"+(d===2?" ثم بيّن سبب عدم جواز التعويض المباشر.":"."),"$"+2*a+"$ بعد التحليل والاختزال، مع $x\\neq "+a+"$."],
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

    "real-order":(a,b,d)=>["رتب العددين $\\sqrt{"+(a*a+1)+"}$ و $"+a+"$ تصاعدياً.","$"+a+"<\\sqrt{"+(a*a+1)+"}$"],
    rationalize:(a,b,d)=>d===2?["أنطق مقام $\\frac{1}{\\sqrt{"+(a*a+1)+"}+"+a+"}$.","$\\sqrt{"+(a*a+1)+"}-"+a+"$"]:["أنطق مقام $\\frac{"+a+"}{\\sqrt{2}}$.","$\\frac{"+a+"\\sqrt{2}}{2}$"],
    "product-equation":(a,b,d)=>["حل $(x-"+a+")(x+"+b+")=0$.","$x="+a+"$ أو $x=-"+b+"$"],
    thales:(a,b,d)=>["في مثلث ABC، D على AB وE على AC وDE يوازي BC. إذا AD="+a+" وAB="+(3*a)+" وAC="+(3*b)+" فاحسب AE.",String(b)],
    "inscribed-angle":(a,b,d)=>["قوس قياسه "+(2*a+40)+" درجة. احسب قياس الزاوية المحيطية المقابلة له.",String(a+20)+" درجة"],
    "cyclic-quadrilateral":(a,b,d)=>["زاوية A في رباعي دائري ABCD تساوي "+(a+40)+" درجة. أوجد قياس C.",String(140-a)+" درجة"],
    "regular-polygons":(a,b,d)=>["مضلع منتظم ذو "+(a+3)+" أضلاع. احسب زاويته الخارجية"+(d===2?" والداخلية":"")+".","الخارجية $"+frac(360,a+3)+"$ درجة"+(d===2?"؛ الداخلية $"+frac(180*(a+1),a+3)+"$ درجة":"")],
    sphere:(a,b,d)=>d===2?["كرة نصف قطرها "+(5*a)+"، قطعها مستوى على بعد "+(3*a)+" من مركزها. احسب نصف قطر المقطع ومساحته.","نصف القطر "+4*a+"؛ المساحة $"+16*a*a+"\\pi$"]:["كرة نصف قطرها "+(3*a)+". احسب حجمها.","$"+36*a**3+"\\pi$"],
    "cone-frustum":(a,b,d)=>["مخروط حجمه "+(27*a)+"، قُطع بمستو يوازي القاعدة على ثلث ارتفاعه من الرأس. احسب حجم المخروط الصغير"+(d===2?" وحجم الجزء المتبقي":"")+".",String(a)+(d===2?"؛ حجم الجذع "+26*a:"")],
    "inverse-proportion":(a,b,d)=>["إذا كان $xy="+(a*b)+"$ و$x="+a+"$، احسب y"+(d===2?" ثم قيمة y عندما يتضاعف x":"")+".","$y="+b+"$"+(d===2?"؛ ثم $y="+frac(b,2)+"$":"")],
    "quadratic-sign":(a,b,d)=>["حل المتراجحة $(x-"+a+")(x-"+b+")"+(d===2?"\\ge":"<")+"0$.",d===2?"$x\\le "+a+"$ أو $x\\ge "+b+"$":"$"+a+"<x<"+b+"$"],
    vieta:(a,b,d)=>["دون حل المعادلة، احسب مجموع وجداء جذري $2x^2-"+(2*(a+b))+"x+"+(2*a*b)+"=0$.","المجموع "+(a+b)+"؛ الجداء "+a*b],
    parabola:(a,b,d)=>["عيّن إحداثيات رأس القطع المكافئ $y="+(d+1)+"(x-"+a+")^2+"+b+"$"+(d===2?" ومعادلة محور التناظر":"")+".","$("+a+","+b+")$"+(d===2?"؛ $x="+a+"$":"")],
    "function-composition":(a,b,d)=>["إذا $f(x)=x^2+"+a+"$ و$g(x)=x-"+b+"$، احسب $(f\\circ g)("+ (b+d+1)+")$"+(d===2?" و$(g\\circ f)("+ (b+d+1)+")$":"")+".","$"+((d+1)**2+a)+"$"+(d===2?"؛ الثاني $"+((b+d+1)**2+a-b)+"$":"")],
    monotonicity:(a,b,d)=>["ادرس اطراد $f(x)="+(d===2?"-":"")+a+"x+"+b+"$ على مجموعة الأعداد الحقيقية.",d===2?"متناقص تماماً، لأن الميل سالب.":"متزايد تماماً، لأن الميل موجب."],
    "function-symmetry":(a,b,d)=>["حدّد زوجية أو فردية $f(x)="+a+"x^"+(2*a+(d===2?1:0))+"$ المعرّف على الأعداد الحقيقية.",d===2?"فردي.":"زوجي."],
    "polynomial-division":(a,b,d)=>["احسب باقي قسمة $P(x)=x^2+"+a+"x+"+b+"$ على $x-"+a+"$.","$P("+a+")="+(2*a*a+b)+"$"],
    "vector-operations":(a,b,d)=>["إذا كان $u=("+a+","+b+")$ و$v=(2,-1)$، احسب $"+(d+1)+"u+v$.","$("+((d+1)*a+2)+","+((d+1)*b-1)+")$"],
    "collinear-vectors":(a,b,d)=>["أوجد k كي يرتبط الشعاعان $("+a+","+b+")$ و$("+(a*(d+2))+",k)$ خطياً.","$k="+b*(d+2)+"$"],
    "distance-midpoint":(a,b,d)=>["إذا A=(1،2) وB=("+ (1+3*a)+"،"+(2+4*a)+")، احسب AB"+(d===2?" وإحداثيي منتصفها":"")+".","$AB="+5*a+"$"+(d===2?"؛ المنتصف $("+frac(2+3*a,2)+","+(2+2*a)+")$":"")],
    "line-intersection":(a,b,d)=>["أوجد نقطة تقاطع $y=2x+"+b+"$ والمستقيم $y=-x+"+(3*a+b)+"$.","$("+a+","+(2*a+b)+")$"],
    "circle-equation":(a,b,d)=>["حدّد مركز ونصف قطر دائرة معادلتها $(x-"+a+")^2+(y+"+b+")^2="+(d+2)**2+"$.","المركز $("+a+",-"+b+")$؛ نصف القطر "+(d+2)],
    "ellipse-hyperbola":(a,b,d)=>d===2?["أوجد ميلي مقاربي قطع زائد معادلته $\\frac{x^2}{"+a*a+"}-\\frac{y^2}{"+b*b+"}=1$.","$\\pm "+frac(b,a)+"$"]:["أوجد نصفي المحورين للقطع الناقص $\\frac{x^2}{"+a*a+"}+\\frac{y^2}{"+b*b+"}=1$.","الأفقي "+a+"؛ الشاقولي "+b],
    "tangent-line":(a,b,d)=>["اكتب معادلة مماس $f(x)=x^2+"+b+"$ عند $x="+a+"$.","$y="+2*a+"x"+(b-a*a>=0?"+":"")+(b-a*a)+"$"],
    "derivative-rules":(a,b,d)=>["اشتق $f(x)=("+a+"x+"+b+")^{"+(d+2)+"}$.","$f'(x)="+a*(d+2)+"("+a+"x+"+b+")^{"+(d+1)+"}$"],
    extrema:(a,b,d)=>["عيّن القيمة "+(d===2?"العظمى":"الصغرى")+" وفاصلة تحققها للتابع $f(x)="+(d===2?"-":"")+"(x-"+a+")^2+"+b+"$.","القيمة "+b+" عند $x="+a+"$"],
    asymptotes:(a,b,d)=>["عيّن المقاربات للتابع $f(x)="+(d===2?a+"x+"+b:b)+"+\\frac{1}{x-"+a+"}$.","$x="+a+"$؛ "+(d===2?"مائل $y="+a+"x+"+b+"$":"أفقي $y="+b+"$")],
    "geometric-sequence":(a,b,d)=>["متتالية هندسية حدها الأول "+a+" وأساسها "+(d+2)+". احسب الحد الرابع"+(d===2?" ومجموع أول أربعة حدود":"")+".","$u_4="+a*(d+2)**3+"$"+(d===2?"؛ $S_4="+85*a+"$":"")],
    barycenter:(a,b,d)=>["أوجد مركز الأبعاد المتناسبة للنقطتين A=(0،0) وزنها 1 وB=("+3*a+"،"+3*b+") وزنها 2.","$("+(2*a)+","+(2*b)+")$"],
    "directed-angle":(a,b,d)=>["جد القياس الرئيسي للزاوية $"+frac(4*a+1,2)+"\\pi$ بالرد إلى المجال $]-\\pi,\\pi]$.","$\\frac{\\pi}{2}$"],
    "polar-coordinates":(a,b,d)=>["حوّل الإحداثيات القطبية $r="+a+",\\theta="+(d===2?"\\pi":"\\frac{\\pi}{2}")+"$ إلى ديكارتية.",d===2?"$(-"+a+",0)$":"$(0,"+a+")$"],
    "dot-angle":(a,b,d)=>["أوجد k كي يتعامد الشعاعان $("+a+","+b+")$ و$("+(d+1)+",k)$.","$k="+frac(-a*(d+1),b)+"$"],
    homothety:(a,b,d)=>["أوجد صورة النقطة $("+a+","+b+")$ بتحاك مركزه الأصل ونسبته "+(d===2?"-3":"2")+".","$("+(a*(d===2?-3:2))+","+(b*(d===2?-3:2))+")$"],
    "conditional-probability":(a,b,d)=>["كيس فيه "+a+" كرات حمراء و"+b+" زرقاء. سحبنا كرتين دون إرجاع. احسب احتمال أن تكون الثانية حمراء بشرط أن الأولى "+(d===2?"حمراء":"زرقاء")+".","$"+frac(a-(d===2?1:0),a+b-1)+"$"],
    "standard-deviation":(a,b,d)=>["لتوزيع من القيم "+(b-a)+"، "+b+"، "+(b+a)+" احسب الوسط والتباين"+(d===2?" والانحراف المعياري":"")+".","الوسط "+b+"؛ التباين $"+frac(2*a*a,3)+"$"+(d===2?"؛ الانحراف $"+a+"\\sqrt{\\frac{2}{3}}$":"")],
    regression:(a,b,d)=>["إذا كان تباين x هو "+a+" وتغاير x مع y هو "+a*b+"، والوسطان "+(d+1)+" و"+((d+1)*b+a)+" على الترتيب، أوجد مستقيم انحدار y على x.","$y="+b+"x+"+a+"$"],
    statistics:(a,b,d)=>["احسب متوسط "+a+"، "+b+"، "+(a+b)+"، "+(a+2*b)+".","$"+frac(3*a+4*b,4)+"$"]
  };
  // Each entry is a different mathematical task, not a different numeric seed.
  const F=(a,b)=>"\\frac{"+a+"}{"+b+"}",R=n=>"\\sqrt{"+n+"}",M=x=>"$"+x+"$";
  const variants={
    fractions:[
      (a,b,d)=>["اجمع "+M(F(a,b)+"+"+F(2,b+1))+" واختزل الناتج.",M(frac(a*(b+1)+2*b,b*(b+1)))],
      (a,b,d)=>["اطرح "+M(F(a,b)+"-"+F(b,a+d+1))+".",M(frac(a*(a+d+1)-b*b,b*(a+d+1)))],
      (a,b,d)=>["اضرب بعد الاختزال "+M(F(2*a,3*b)+"\\times"+F(9*b,4*a))+".",M(frac(3,2))],
      (a,b,d)=>["اقسم "+M(F(a,b)+"\\div"+F(a+1,b+2))+".",M(frac(a*(b+2),b*(a+1)))],
      (a,b,d)=>["حوّل العدد الكسري "+M(a+F(2,b))+" إلى كسر غير فعلي ثم اطرح منه "+M(F(1,b+1))+".",M(frac((a*b+2)*(b+1)-b,b*(b+1)))],
      (a,b,d)=>["قارن دون تقريب بين "+M(F(a,b))+" و "+M(F(a+1,b+1))+" وعلّل.",M(F(a,b)+"<"+F(a+1,b+1))+" لأن المقامين موجبان و"+M(a*(b+1)+"<"+(a+1)*b)+"."],
      (a,b,d)=>["بسّط الكسر المركب "+M(F(F(a,b)+"+"+F(1,b),F(2,b)+"-"+F(1,b+1)))+".",M(frac((a+1)*(b+1),b+2))],
      (a,b,d)=>["حل المعادلة "+M(F(a,b)+"x-"+F(1,b)+"="+F(2,b))+".",M("x="+frac(3,a))],
      (a,b,d)=>["أنفق طالب "+M(F(1,a))+" من مصروفه، ثم "+M(F(1,b))+" مما تبقى. ما الكسر المتبقي من المصروف الأصلي؟",M(frac((a-1)*(b-1),a*b))],
      (a,b,d)=>["صحّح الخطأ: قيل إن "+M(F(1,a)+"+"+F(1,b)+"="+F(2,a+b))+". احسب الناتج الصحيح.",M(frac(a+b,a*b))+"؛ نُوحّد المقامات قبل الجمع."],
      (a,b,d)=>["أوجد العدد الذي إذا ضربنا "+M(F(a,b))+" به حصلنا على "+M(F(2,b+1))+".",M(frac(2*b,a*(b+1)))],
      (a,b,d)=>["رتّب تصاعدياً "+M(F(a,b))+" و "+M(F(a,b+1))+" و "+M(F(a+1,b))+".",M(F(a,b+1)+"<"+F(a,b)+"<"+F(a+1,b))]
    ],
    radicals:[
      (a,b,d)=>["بسّط "+M(R(2*a*a)+"+"+R(2*b*b)+"-"+R(8))+".",M((a+b-2)+R(2))],
      (a,b,d)=>["احسب "+M(R(2*a*a)+"\\times"+R(3*b*b))+".",M(a*b+R(6))],
      (a,b,d)=>["أنطق المقام "+M(F(a,R(3)))+".",M(F(a+R(3),3))],
      (a,b,d)=>["حل "+M(R("x+"+a)+"="+b)+".",M("x="+(b*b-a))],
      (a,b,d)=>["قارن "+M(R(a*a+1))+" و "+M(a)+".",M(R(a*a+1)+">"+a)],
      (a,b,d)=>["بسّط "+M("("+R(2)+"+"+a+")("+R(2)+"-"+a+")")+".",M(2-a*a)],
      (a,b,d)=>["أنطق مقام "+M(F(1,R(a*a+1)+"+"+a))+".",M(R(a*a+1)+"-"+a)],
      (a,b,d)=>["صحّح العبارة "+M(R(a*a+b*b)+"="+(a+b))+". هل تصح؟ ولماذا؟","خطأ؛ مربع الطرف الأيمن "+M((a+b)**2)+" أكبر من "+M(a*a+b*b)+"."],
      (a,b,d)=>["بسّط "+M(R("("+a+"-"+b+")^2"))+".",M(b-a)],
      (a,b,d)=>["أوجد مجال تعريف "+M("f(x)="+R(a+"x-"+b))+".",M("x\\ge "+frac(b,a))]
    ],
    "root-fraction":[
      (a,b,d)=>["اضرب واختزل "+M(F(R(2*a*a),b)+"\\times"+F(b,R(8)))+".",M(frac(a,2))],
      (a,b,d)=>["أنطق مقام "+M(F(a,R(3)))+" ثم اجمع معه "+M(F(b+R(3),3))+".",M(F((a+b)+R(3),3))],
      (a,b,d)=>["اقسم "+M(F(R(3*a*a),b)+"\\div"+F(R(3),b+1))+".",M(frac(a*(b+1),b))],
      (a,b,d)=>["بسّط "+M(F(R(8*a*a)+"-"+R(2*a*a),R(2)))+".",M(a)],
      (a,b,d)=>["حل "+M(F(R(2)+"x",a)+"="+R(2))+".",M("x="+a)],
      (a,b,d)=>["أنطق مقام "+M(F(1,R(a*a+1)+"+"+a))+".",M(R(a*a+1)+"-"+a)],
      (a,b,d)=>["احسب "+M(F(R(2*a*a),b)+"+"+F(R(2*b*b),a))+".",M(frac(a*a+b*b,a*b)+R(2))],
      (a,b,d)=>["قارن "+M(F(R(2),a))+" و "+M(F(R(2),b))+".",M(F(R(2),a)+">"+F(R(2),b))+" لأن "+M(a+"<"+b)+"."],
      (a,b,d)=>["بسّط "+M(F(R(a*a+b*b),R(a*a+b*b)))+".",M(1)],
      (a,b,d)=>["جد مجال تعريف "+M("f(x)="+F(1,R("x-"+a)))+".",M("x>"+a)]
    ],
    powers:[
      (a,b,d)=>["بسّط "+M(a+"^3\\times"+a+"^2")+".",M(a**5)],
      (a,b,d)=>["احسب "+M("("+a+"^2)^3")+".",M(a**6)],
      (a,b,d)=>["حوّل إلى أس موجب "+M(a+"^{-2}")+".",M(F(1,a*a))],
      (a,b,d)=>["حل "+M(a+"^x="+a**3)+".",M("x=3")],
      (a,b,d)=>["بسّط "+M(F("x^"+(d+4),"x^2"))+" حيث x غير صفري.",M("x^"+(d+2))]
    ],
    rational:[
      (a,b,d)=>["بسّط "+M(F("x^2-"+a*a,"x-"+a))+" مع ذكر شرط الاختزال.",M("x+"+a)+ " عندما "+M("x\\neq "+a)],
      (a,b,d)=>["حل "+M(F("x+"+a,"x-"+a)+"=3")+".",M("x="+2*a)],
      (a,b,d)=>["حدّد المقاربين للتابع "+M("f(x)="+b+"+"+F(1,"x-"+a))+".",M("x="+a)+ " و "+M("y="+b)],
      (a,b,d)=>["أوجد أصفار التابع "+M("f(x)="+F("x-"+a,"x+"+b))+".",M("x="+a)],
      (a,b,d)=>["احسب "+M(F(1,"x-"+a)+"+"+F(1,"x+"+a))+" وحدّد شروط التعريف.",M(F("2x","x^2-"+a*a))+" حيث "+M("x\\neq "+a)+ " و "+M("x\\neq -"+a)]
    ],
    continuity:[
      (a,b,d)=>["هل التابع "+M("f(x)="+F(1,"x-"+a))+" مستمر عند "+M("x="+a)+"؟ علّل.","لا؛ التابع غير معرّف عند تلك النقطة."],
      (a,b,d)=>["أوجد k لاستمرار التابع عند "+M("x="+a)+" إذا كان "+M("f(x)=kx")+" عندما "+M("x<"+a)+" و "+M("f(x)="+b)+" فيما عدا ذلك.",M("k="+frac(b,a))],
      (a,b,d)=>["حدّد مجال استمرار "+M("f(x)="+R("x-"+a))+".",M("["+a+",+\\infty[")],
      (a,b,d)=>["هل يمكن إكمال "+M(F(1,"x-"+a))+" بالاستمرار عند "+M("x="+a)+"؟","لا؛ لا توجد نهاية حقيقية منتهية عند النقطة."]
    ],
    limits:[
      (a,b,d)=>["احسب "+M("\\lim_{x\\to "+a+"}(x^2+"+b+")")+".",M(a*a+b)],
      (a,b,d)=>["احسب "+M("\\lim_{x\\to +\\infty}"+F(a+"x^2+"+b,b+"x^2+1"))+".",M(frac(a,b))],
      (a,b,d)=>["احسب النهاية اليمنى "+M("\\lim_{x\\to "+a+"^+}"+F(1,"x-"+a))+".",M("+\\infty")],
      (a,b,d)=>["احسب "+M("\\lim_{x\\to 0}"+F(R("x+"+a*a)+"-"+a,"x"))+" باستعمال المرافق.",M(frac(1,2*a))]
    ],
    derivative:[
      (a,b,d)=>["اشتق "+M("f(x)="+F(1,"x+"+a))+".",M("f'(x)=-"+F(1,"(x+"+a+")^2"))],
      (a,b,d)=>["اشتق "+M("f(x)=("+a+"x+"+b+")^3")+".",M("f'(x)="+3*a+"("+a+"x+"+b+")^2")],
      (a,b,d)=>["أوجد معادلة المماس لـ "+M("f(x)=x^2+"+b)+" عند "+M("x="+a)+".",M("y="+2*a+"x"+(b-a*a>=0?"+":"")+(b-a*a))],
      (a,b,d)=>["أوجد نقاط انعدام مشتقة "+M("f(x)=x^3-"+3*a*a+"x")+".",M("x="+a)+" أو "+M("x=-"+a)],
      (a,b,d)=>["اشتق "+M("f(x)=\\ln("+a+"x+"+b+")")+" مع شرط التعريف.",M("f'(x)="+F(a,a+"x+"+b))+" حيث "+M("x>"+frac(-b,a))]
    ],
    quadratic:[
      (a,b,d)=>["أوجد مميّز المعادلة "+M("x^2-"+(a+b)+"x+"+a*b+"=0")+".",M((a-b)**2)],
      (a,b,d)=>["كوّن معادلة تربيعية جذراها "+a+" و "+b+".",M("x^2-"+(a+b)+"x+"+a*b+"=0")],
      (a,b,d)=>["حل المتراجحة "+M("(x-"+a+")(x-"+b+")<0")+".",M(a+"<x<"+b)],
      (a,b,d)=>["أوجد رأس القطع المكافئ "+M("y=(x-"+a+")^2+"+b)+".",M("("+a+","+b+")")]
    ],
    linear:[
      (a,b,d)=>["حل "+M(F("x+"+a,b)+"=2")+".",M("x="+(2*b-a))],
      (a,b,d)=>["حل "+M(a+"(x-"+b+")=0")+".",M("x="+b)],
      (a,b,d)=>["عدد إذا ضُرب في "+a+" وأضيف إليه "+b+" كان الناتج "+(a*b+b)+". ما العدد؟",M(b)],
      (a,b,d)=>["هل للمعادلة "+M(a+"x+"+b+"="+a+"x+"+(b+1))+" حل؟ علّل.","لا حل، لأن الثابتين مختلفان."]
    ]
  };
  const decks=id=>[formulas[id],...(variants[id]||[])];
  function makeDrills(kinds,count,level,diverse,round){
    return Array.from({length:count},(_,i)=>{
      const familyId=kinds[(i+(diverse?1:0))%kinds.length],deck=decks(familyId);
      const index=(Math.floor(i/kinds.length)+(diverse?1+round:0))%deck.length;
      const a=2+((i+round*7)%29),b=a+3;
      // At easier levels, build on the basic fraction operations first.
      const basic=familyId==="fractions"&&level===0?[deck[0],deck[1],deck[2],deck[3],deck[4],deck[6],deck[10],deck[12]]:deck;
      return basic[index%basic.length](a,b,level);
    });
  }
  const all=[...topics.map(t=>({id:"foundation-"+t[0],title:t[1],aliases:t[2]})),...snapshot.concepts];
  let key=[],pending=null,round=0,lastBatch=null;
  function locate(q){
    const target=" "+norm(q).replace(/(?:^| )ب(?:ال)(?=[\u0600-\u06ff])/g," ال")+" ";
    return all.flatMap(c=>[c.title,...(c.aliases||[])].map(t=>({id:c.id,title:c.title,s:norm(t)}))).filter(c=>c.s.length>=3&&target.includes(" "+c.s+" ")).sort((a,b)=>b.s.length-a.s.length)[0];
  }
  function reply(question,prior=[],graph=null){
    if(!safe(question))return null;
    const q=norm(question);
    if(/^(?:اختبرني(?: وشوف مستواي)?|بدي اختبار|اختبرني مره تانيه|اختبرني تاني|اختبرني (?:ب|في |عن |على |علي )[^0-9]+)$/.test(q)&&!/(?:تمارين|اسئله|عشر|خمس|ثلاث)/.test(q))return null;
    if(key.length&&/^(?:(?:عطيني|اعطيني|بدي|ورجيني|هات) )?(?:حلول|الحلول|حل التمارين|حل الاسئله|الاجابات|اجابات التمارين|تصحيح التمارين)$/.test(q))return {text:"## الإجابات للمراجعة\n\n"+key.map((s,i)=>(i+1)+". "+s).join("\n"),contextIds:prior,kind:"practice"};
    const diversify=/^(?:(?:طيب|هلق|ممكن|بدي|لو سمحت) )*(?:(?:نوع|غير|بدل) (?:لي |لنا )?(?:الافكار|الاسئله|التمارين|نمط الاسئله|نمط التمارين|افكار الاسئله|افكار التمارين)|(?:عطيني |اعطيني |هات )?(?:افكار|اسئله|تمارين) (?:جديده|مختلفه|متنوعه)|(?:مو|مش) نفس (?:الفكره|الافكار|النمط)|خلي(?:هن|ها|هم) متنوع(?:ين|ه)|نفس الموضوع بس نوع)(?: .*)?$/.test(q);
    const exercise=/(?:تمارين|تمرين|اسئله|سؤال|مسائل|اختبرني|اختبار)/.test(q)&&/^(?:طيب |هلق |ممكن )*(?:عطيني|اعطيني|عدلي|اعد|جهز|بدي|هات|اختبرني|اختبار|تمارين)/.test(q);
    const gradeMatch=q.match(/(?:اساسيات |رياضيات )?(?:الصف )?(الحادي عشر|العاشر|التاسع|الخامس|السادس|السابع|الثامن)(?: |$)/);
    const gradeProfiles={
      "الخامس":["decimal","prime","unit-conversion","perimeter-area","geometry","gcd-lcm"],
      "السادس":["percent","fractions","ratio","perimeter-area","unit-conversion","similarity"],
      "السابع":["geometry","triangle-angles","quadrilaterals","triangle-lines","solid-volume","parallel-angles"],
      "الثامن":["root-fraction","powers","expand","linear","proportional-graph","speed","frequency","transformations","triangle-lines","solid-volume"],
      "التاسع":["rationalize","real-order","product-equation","linear","systems","probability","thales","trig","inscribed-angle","sphere","cone-frustum","cyclic-quadrilateral"],
      "العاشر":["quadratic-sign","vieta","parabola","inverse-proportion","ellipse-hyperbola","vector-operations","line-intersection","circle-equation","collinear-vectors","probability"],
      "الحادي عشر":["function-composition","polynomial-division","tangent-line","derivative-rules","extrema","asymptotes","geometric-sequence","barycenter","directed-angle","dot-angle","homothety","conditional-probability","standard-deviation","regression"]
    };
    const direct=locate(q);
    const previous=lastBatch&&(!prior.length||prior.some(id=>lastBatch.ids.includes(id)))?lastBatch:null;
    if(diversify&&!direct&&!gradeMatch&&!previous){
      pending={n:5,level:1};return {text:"أكيد، عن أي موضوع بدك نوّع أفكار التمارين؟",contextIds:[],kind:"clarify"};
    }
    const grade=gradeMatch?.[1]||(diversify&&!direct?previous?.grade:null);
    if((exercise||diversify)&&grade){
      const count=Math.max(1,Math.min(20,Number(q.match(/\b\d{1,3}\b/)?.[0]||({"عشر":10,"عشره":10,"خمس":5,"خمسه":5,"ثلاث":3,"ثلاثه":3}[q.match(/(?:^| )(عشره?|خمسه?|ثلاثه?)(?: |$)/)?.[1]])||(diversify?previous?.count:10)||10))),level=/صعب|متقدم/.test(q)?2:/سهل|بسيط/.test(q)?0:/متوسط/.test(q)?1:diversify?previous?.level??1:1;
      const kinds=gradeProfiles[grade],drills=makeDrills(kinds,count,level,diversify,round);
      round=(round+1)%29;pending=null;key=drills.map(x=>x[1]);lastBatch={ids:kinds.map(id=>"foundation-"+id).slice(0,4),count,level,grade};
      return {text:"## "+count+(diversify?" تمارين تأسيسية بأفكار جديدة":" تمارين تأسيسية")+" — الصف "+grade+"\n\n"+drills.map((x,i)=>(i+1)+". "+x[0]).join("\n\n")+"\n\nحلّها على الورقة ثم اطلب «الحلول». هذه تمارين أصلية مستوحاة من الموضوعات، وليست نسخة امتحانية رسمية.",contextIds:kinds.map(id=>"foundation-"+id).slice(0,4),kind:"practice"};
    }
    if(!exercise&&!diversify&&!(pending&&direct&&q.length<70)){pending=null;return null;}
    const n=Number(q.match(/\b\d{1,3}\b/)?.[0]||({"عشر":10,"عشره":10,"خمس":5,"خمسه":5,"ثلاث":3,"ثلاثه":3}[q.match(/(?:^| )(عشره?|خمسه?|ثلاثه?)(?: |$)/)?.[1]])||(diversify?previous?.count:null)||pending?.n||5);
    const level=/صعب|متقدم/.test(q)?2:/سهل|بسيط/.test(q)?0:/متوسط/.test(q)?1:(diversify?previous?.level:null)??pending?.level??1;
    const id=direct?.id||(diversify?previous?.ids[0]:null)||prior.find(p=>formulas[family(p)])||(graph?.expression?.includes("/")?"foundation-rational":graph?"foundation-functions":null);
    // An explicit but unsupported topic is not silently replaced with another.
    if(/(?:عن|على|حول) /.test(q)&&!direct&&!/(?:عن|على|حول) (?:الدرس|الموضوع|التابع) (?:السابق|نفسه)/.test(q)){pending=null;return null;}
    if(!id){pending={n,level};return {text:"أكيد! عن أي موضوع بدك التمارين؟ مثلاً الكسور أو النهايات أو الاشتقاق.",contextIds:[],kind:"clarify"};}
    const f=formulas[family(id)];if(!f){pending=null;return null;}
    const count=Math.max(1,Math.min(20,n)),title=direct?.title||all.find(c=>c.id===id)?.title||"التوابع";
    const drills=makeDrills([family(id)],count,level,diversify,round);
    round=(round+1)%29;pending=null;key=drills.map(x=>x[1]);lastBatch={ids:[id],count,level};
    const varied=decks(family(id)).length>1;
    return {text:"## "+count+(diversify?(varied?" تمارين بأفكار جديدة":" تمارين جديدة"):" تمارين")+" — "+title+"\nالمستوى: "+["سهل","متوسط","متقدم"][level]+"\n\n"+drills.map((x,i)=>(i+1)+". "+x[0]).join("\n\n")+"\n\nحلّهم على الورقة، ولما تخلص اطلب مني «الحلول» للمراجعة.",contextIds:[id],kind:"practice"};
  }
  return {reply,reset(){key=[];pending=null;round=0;lastBatch=null;}};
}
