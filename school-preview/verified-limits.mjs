// Exact bounded rational-polynomial limits; no numerical sampling, eval,
// floating-point decisions, provider calls or arbitrary student text storage.
export function createVerifiedLimits(math){
  const validPoly=p=>Array.isArray(p)&&p.length>=1&&p.length<=5&&
    Array.from(p).every(v=>Number.isSafeInteger(v)&&Math.abs(v)<=1000000)&&
    (p.length===1||p.at(-1)!==0);
  const zero=p=>p.length===1&&p[0]===0;
  function canonical(p){
    if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).length!==5||
      !["type","numerator","denominator","point","side"].every(k=>Object.hasOwn(p,k))||p.type!=="rational-limit"||
      !validPoly(p.numerator)||!validPoly(p.denominator)||zero(p.denominator))return null;
    const finite=Number.isSafeInteger(p.point)&&Math.abs(p.point)<=1000;
    if(!(finite&&["both","left","right"].includes(p.side)||["+inf","-inf"].includes(p.point)&&p.side==="both"))return null;
    return {type:p.type,numerator:p.numerator.map(v=>v===0?0:v),denominator:p.denominator.map(v=>v===0?0:v),point:p.point===0?0:p.point,side:p.side};
  }
  // Strip only a balanced pair surrounding the whole expression.
  function unwrap(s){
    s=s.trim();
    while(s[0]==="("&&s.at(-1)===")"){
      let depth=0,whole=true;
      for(let i=0;i<s.length;i++){if(s[i]==="(")depth++;if(s[i]===")")depth--;if(depth===0&&i<s.length-1){whole=false;break;}if(depth<0){whole=false;break;}}
      if(!whole||depth!==0)break;
      s=s.slice(1,-1).trim();
    }
    return s;
  }
  function parseExpression(source){
    const s=unwrap(source.replace(/[÷⁄]/g,"/"));
    let depth=0,slash=-1;
    for(let i=0;i<s.length;i++){
      if(s[i]==="(")depth++;
      else if(s[i]===")"){if(--depth<0)return null;}
      else if(s[i]==="/"){
        if(depth!==0||slash>=0)return null;
        slash=i;
      }
    }
    if(depth!==0)return null;
    // Explicit parentheses on both sides are required for a fractional
    // expression (or a single monomial/number), avoiding precedence guesses.
    if(slash<0){
      const n=math.integerPolynomial(s);return n?{numerator:n,denominator:[1]}:null;
    }
    const left=s.slice(0,slash).trim(),right=s.slice(slash+1).trim();
    const explicit=t=>/^[+-]?(?:\d{1,8}|x)$/.test(t)||unwrap(t)!==t;
    if(!explicit(left)||!explicit(right))return null;
    const n=math.integerPolynomial(unwrap(left)),d=math.integerPolynomial(unwrap(right));
    return n&&d&&!zero(d)?{numerator:n,denominator:d}:null;
  }
  function parse(s){
    const m=s.match(/^(?:(?:بدي|بدنا)\s+)?(?:(?:احسب|اوجد|قديش|كم|شو|طلعلي|طلع|حل)\s+)?نهاي[ةه]\s+(.+?)\s+عند\s+(?:x\s*=\s*)?([+-]?\d{1,4}|[+-]?(?:∞|inf|اللانهاي[ةه]))(?:\s+من\s+(اليمين|اليسار))?[؟?!.]?$/i);
    if(!m)return null;
    const parsed=parseExpression(m[1]);if(!parsed)return null;
    const raw=m[2].toLowerCase(),point=/^(?:[+-]?)(?:∞|inf|اللانهاي[ةه])$/.test(raw)?(raw.startsWith("-")?"-inf":"+inf"):Number(raw);
    return canonical({type:"rational-limit",...parsed,point,side:m[3]==="اليمين"?"right":m[3]==="اليسار"?"left":"both"});
  }
  const big=p=>p.map(BigInt);
  const gcd=(a,b)=>{a=a<0n?-a:a;b=b<0n?-b:b;while(b){[a,b]=[b,a%b];}return a||1n;};
  function fraction(a,b){
    if(b===0n)throw Error("zero divisor");
    if(b<0n){a=-a;b=-b;}
    const g=gcd(a,b);a/=g;b/=g;return b===1n?a.toString():a+"/"+b;
  }
  const evalAt=(p,a)=>p.reduceRight((v,c)=>v*a+c,0n);
  // First method: successive exact division by x-a (factor theorem).
  function factors(p,a){
    if(p.every(c=>c===0n))return {order:Infinity,lead:0n,reduced:[0n]};
    let order=0;
    while(p.length>1){
      const q=Array(p.length-1);q[q.length-1]=p.at(-1);
      for(let i=q.length-2;i>=0;i--)q[i]=p[i+1]+a*q[i+1];
      if(p[0]+a*q[0]!==0n)break;
      p=q;order++;
    }
    return {order,lead:evalAt(p,a),reduced:p};
  }
  // Second method: polynomial expansion around a using binomial coefficients
  // (not the division routine), then find its first nonzero coefficient.
  function shifted(p,a){
    const choose=(n,k)=>{let c=1n;for(let j=1;j<=k;j++)c=c*BigInt(n-j+1)/BigInt(j);return c;};
    for(let k=0;k<p.length;k++){
      let c=0n;
      for(let j=k;j<p.length;j++)c+=p[j]*choose(j,k)*(j===k?1n:a**BigInt(j-k));
      if(c!==0n)return {order:k,lead:c};
    }
    return {order:Infinity,lead:0n};
  }
  const sign=n=>n<0n?-1:1;
  const inf=s=>s<0?"-∞":"+∞";
  function finiteResult(n,d,side){
    if(n.order>d.order)return "0";
    if(n.order===d.order)return fraction(n.lead,d.lead);
    const signRight=sign(n.lead)*sign(d.lead),odd=(d.order-n.order)%2===1;
    if(side==="both"&&odd)return "no-two-sided-limit";
    return inf(side==="left"&&odd?-signRight:signRight);
  }
  // Infinity verified by two representations: compare degrees and leading
  // coefficients, then independently transform x=±1/t and apply t→0⁺.
  function atInfinity(n,d,point){
    if(n.every(c=>c===0n)||n.length<d.length)return "0";
    if(n.length===d.length)return fraction(n.at(-1),d.at(-1));
    return inf(sign(n.at(-1))*sign(d.at(-1))*(point==="-inf"&&(n.length-d.length)%2===1?-1:1));
  }
  function reciprocal(p,degree,negative){
    const out=Array(degree+1).fill(0n);
    p.forEach((c,i)=>out[degree-i]=negative&&i%2===1?-c:c);
    return out;
  }
  function solve(p){
    p=canonical(p);if(!p)return null;
    const n=big(p.numerator),d=big(p.denominator);
    if(typeof p.point==="number"){
      const a=BigInt(p.point),oneN=factors(n,a),oneD=factors(d,a),twoN=shifted(n,a),twoD=shifted(d,a);
      const value=finiteResult(oneN,oneD,p.side);
      if(oneN.order!==twoN.order||oneN.lead!==twoN.lead||oneD.order!==twoD.order||oneD.lead!==twoD.lead||value!==finiteResult(twoN,twoD,p.side))return null;
      const name=value==="no-two-sided-limit"?"لا توجد نهاية ثنائية":value;
      const nAt=evalAt(n,a),dAt=evalAt(d,a);
      const lines=["نعوّض x = "+p.point+"، البسط = "+nAt+" والمقام = "+dAt+"."];
      const polyText=p=>{
        const terms=[];
        for(let i=p.length-1;i>=0;i--){
          const c=p[i];if(c===0n)continue;
          const abs=c<0n?-c:c,term=(i===0||abs!==1n?String(abs):"")+(i===0?"":"x"+(i===1?"":"^"+i));
          terms.push((terms.length?c<0n?" − ":" + ":c<0n?"−":"")+term);
        }
        return terms.join("")||"0";
      };
      if(dAt!==0n)lines.push("المقام غير معدوم؛ نحسب النهاية بالتعويض المباشر: "+nAt+"/"+dAt+".");
      else if(oneN.order===Infinity)lines.push("البسط صفر على مجال التعريف، لذلك النهاية صفر.");
      else{
        const base=p.point<0?"(x + "+(-p.point)+")":"(x − "+p.point+")";
        const factorText=r=>r.order===0?polyText(r.reduced):base+(r.order===1?"":"^"+r.order)+" × ("+polyText(r.reduced)+")";
        lines.push(nAt===0n?"ظهر شكل 0/0؛ منحلّل ونختزل العوامل المشتركة.":"المقام يقترب من الصفر والبسط غير معدوم؛ مندرس الإشارة.");
        lines.push("البسط = "+factorText(oneN)+"، المقام = "+factorText(oneD)+".");
        const common=Math.min(oneN.order,oneD.order);
        if(common>0)lines.push("نختزل العامل "+base+(common===1?"":"^"+common)+" عند x ≠ "+p.point+".");
        lines.push("رتبة انعدام البسط: "+oneN.order+"، رتبة انعدام المقام: "+oneD.order+". المعاملان بعد استخراج القوى: "+oneN.lead+" و "+oneD.lead+".");
      }
      if(value==="no-two-sided-limit")lines.push("من اليسار: "+finiteResult(oneN,oneD,"left")+"؛ من اليمين: "+finiteResult(oneN,oneD,"right")+".");
      lines.push((value==="no-two-sided-limit"?"النتيجة: ":"النهاية"+(p.side==="left"?" من اليسار":p.side==="right"?" من اليمين":"")+" = ")+name);
      return {value,lines,verification:"تطابق التحليل بعامل (x − a) مع التوسع حول النقطة."};
    }
    const degree=Math.max(n.length,d.length)-1,negative=p.point==="-inf",value=atInfinity(n,d,p.point);
    const reverse=finiteResult(shifted(reciprocal(n,degree,negative),0n),shifted(reciprocal(d,degree,negative),0n),"right");
    if(value!==reverse)return null;
    return {value,lines:["ندرس الطرف "+(negative?"−∞":"+∞")+".","درجة البسط: "+(zero(p.numerator)?"بسط معدوم":n.length-1)+"، درجة المقام: "+(d.length-1)+".","المعاملان الرئيسيان: "+n.at(-1)+" و "+d.at(-1)+".","نقارن الدرجات وندرس إشارة القوى في الاتجاه المطلوب.","النهاية = "+value],verification:"تطابقت مقارنة الدرجات مع التحويل x = ±1/t عندما t يؤول إلى صفر من اليمين."};
  }
  function checkPolynomial(expression,expected){
    const p=math.integerPolynomial(expression);
    return p===null?"review":p.length===expected.length&&p.every((c,i)=>c===expected[i])?"correct":"incorrect";
  }
  function checkResult(expression,expected){
    const s=expression.trim().replace(/[−–]/g,"-");
    const symbols={"∞":"+∞","+∞":"+∞","-∞":"-∞","لا توجد نهاية ثنائية":"no-two-sided-limit","لا توجد النهاية":"no-two-sided-limit","غير موجودة":"no-two-sided-limit"};
    const value=Object.hasOwn(symbols,s)?symbols[s]:math.exactNumber(s);
    return value===null?"review":value===expected?"correct":"incorrect";
  }
  return {canonical,parse,solve,checkPolynomial,checkResult,exactNumber:math.exactNumber};
}
