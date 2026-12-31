// Small, bounded expression interpreter. No eval, HTML, URL, JS, or model
// supplied coordinates in paths. The model can select a function, not draw it.
export function createSchoolGraphEngine(){
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
  const number=n=>Number.isFinite(n)&&Math.abs(n)<=1000;
  const digits=s=>String(s).replace(/[٠-٩]/g,c=>String("٠١٢٣٤٥٦٧٨٩".indexOf(c))).replace(/[۰-۹]/g,c=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)));
  const funcs={sqrt:Math.sqrt,abs:Math.abs,ln:Math.log,log:Math.log10,exp:Math.exp,sin:Math.sin,cos:Math.cos,tan:Math.tan};
  function normalize(source){
    let s=digits(source).trim().replace(/[−–]/g,"-").replace(/[×⋅·]/g,"*").replace(/÷/g,"/").replace(/π/g,"pi").replace(/√\s*(?=\()/g,"sqrt").replace(/√\s*([0-9]+(?:\.[0-9]+)?|x)/g,"sqrt($1)").replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g,v=>"^("+v.normalize("NFKC").replace(/−/g,"-")+")").replace(/\\(?:left|right)/g,"").replace(/\\(?:cdot|times)/g,"*").replace(/\\pi\b/g,"pi").replace(/\\(sin|cos|tan|ln|log|exp)\b/g,"$1");
    // Recursively handle nested LaTeX fractions and radicals, including powers.
    function group(start){if(s[start]!=="{")throw Error("group");let depth=1,i=start+1;for(;i<s.length&&depth;i++){if(s[i]==="{")depth++;if(s[i]==="}")depth--;}if(depth)throw Error("group");return [s.slice(start+1,i-1),i];}
    for(let count=0;count<20;count++){
      const match=[...s.matchAll(/\\(?:dfrac|tfrac|frac|sqrt)\s*(?=\{)/g)].at(-1);
      if(!match)break;
      const start=match.index+match[0].length,[a,end]=group(start);
      if(match[0].startsWith("\\sqrt"))s=s.slice(0,match.index)+"sqrt("+a+")"+s.slice(end);
      else{const rest=s.slice(end).match(/^\s*/)[0].length,[b,after]=group(end+rest);s=s.slice(0,match.index)+"(("+a+")/("+b+"))"+s.slice(after);}
    }
    return s.replace(/\{/g,"(").replace(/\}/g,")").replace(/\s+/g,"").replace(/\|([^|]+)\|/g,"abs($1)");
  }
  function compile(source){
    if(typeof source!=="string"||source.length>180)return null;
    try{
      const expr=normalize(source);
      if(!expr||expr.length>280)return null;
      const tokens=expr.match(/\d+(?:\.\d*)?|\.\d+|[a-z]+|[+*/^()\-]/g)||[];
      if(tokens.join("")!==expr||tokens.length>100)return null;
      let i=0,depth=0;const singular=[];
      const take=()=>tokens[i++],peek=()=>tokens[i],atomStart=t=>!!t&&(/^(?:\d|\.|[a-z]|\()/.test(t));
      function primary(){
        if(++depth>24)throw Error("depth");
        let t=take(),fn;
        if(t==="("){fn=sum();if(take()!==")")throw Error("parenthesis");}
        else if(t==="x")fn=x=>x;
        else if(t==="pi"||t==="e"){const c=t==="pi"?Math.PI:Math.E;fn=()=>c;}
        else if(Object.hasOwn(funcs,t)){
          if(take()!=="(")throw Error("argument");
          const arg=sum();if(take()!==")")throw Error("parenthesis");
          if(t==="tan")singular.push(x=>Math.cos(arg(x)));
          if(t==="ln"||t==="log")singular.push(arg);
          fn=x=>funcs[t](arg(x));
        }else if(t&&/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(t)&&Number(t)<=1e6){const n=Number(t);fn=()=>n;}
        else throw Error("token");
        depth--;return fn;
      }
      function power(){const a=primary();if(peek()!=="^")return a;take();const b=unary();return x=>{const n=b(x);if(Math.abs(n)>100)return NaN;return a(x)**n;};}
      function unary(){if(peek()==="+"){take();return unary();}if(peek()==="-"){take();const a=unary();return x=>-a(x);}return power();}
      function product(){let a=unary();while(peek()==="*"||peek()==="/"||atomStart(peek())){const op=peek()==="*"||peek()==="/"?take():"*",b=unary(),left=a;if(op==="/"){singular.push(b);a=x=>left(x)/b(x);}else a=x=>left(x)*b(x);}return a;}
      function sum(){let a=product();while(peek()==="+"||peek()==="-"){const op=take(),b=product(),left=a;a=op==="+"?x=>left(x)+b(x):x=>left(x)-b(x);}return a;}
      const fn=sum();if(i!==tokens.length)return null;return {expression:source.trim(),fn,singular};
    }catch{return null;}
  }
  function validSpec(value){
    if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).some(k=>!["expression","pieces","xmin","xmax","point","exclude"].includes(k)))return null;
    const xmin=value.xmin??-5,xmax=value.xmax??5;
    if(!number(xmin)||!number(xmax)||xmax-xmin<0.5||xmax-xmin>100)return null;
    const point=value.point??null,exclude=value.exclude??[];
    if(point!==null&&(!Array.isArray(point)||point.length!==2||!point.every(number)||point[0]<xmin||point[0]>xmax))return null;
    if(!Array.isArray(exclude)||exclude.length>8||!exclude.every(number))return null;
    let pieces=[];
    if(typeof value.expression==="string"&&!Object.hasOwn(value,"pieces")){
      const compiled=compile(value.expression);if(!compiled)return null;pieces=[{...compiled,min:xmin,max:xmax,includeMin:true,includeMax:true,realMin:false,realMax:false}];
    }else if(!Object.hasOwn(value,"expression")&&Array.isArray(value.pieces)&&value.pieces.length>=1&&value.pieces.length<=4){
      for(const item of value.pieces){
        if(!item||Object.keys(item).some(k=>!["expression","min","max","includeMin","includeMax"].includes(k)))return null;
        const p=compile(item.expression),min=item.min??-Infinity,max=item.max??Infinity;
        if(!p||!(min===-Infinity||number(min))||!(max===Infinity||number(max))||min>=max||typeof item.includeMin!=="boolean"||typeof item.includeMax!=="boolean")return null;
        pieces.push({...p,min,max,includeMin:item.includeMin,includeMax:item.includeMax,realMin:Number.isFinite(min),realMax:Number.isFinite(max)});
      }
      pieces.sort((a,b)=>a.min-b.min);
      if(pieces.some((p,i)=>i&&(p.min<pieces[i-1].max||p.min===pieces[i-1].max&&p.includeMin&&pieces[i-1].includeMax)))return null;
    }else return null;
    if(point&&exclude.includes(point[0]))return null;
    return {xmin,xmax,pieces,point,exclude};
  }
  function roots(fn,a,b){
    const found=[],add=x=>{if(Number.isFinite(x)&&x>=a&&x<=b&&!found.some(v=>Math.abs(v-x)<1e-5))found.push(x);};
    const n=640,h=(b-a)/n;
    let oldX=a,old=fn(a),older=NaN;
    for(let i=0;i<=n;i++){
      const x=a+i*h,v=fn(x);
      if(Number.isFinite(v)&&Math.abs(v)<1e-9)add(x);
      if(i&&Number.isFinite(v)&&Number.isFinite(old)&&v*old<0){
        let lo=oldX,hi=x,flo=old;
        for(let j=0;j<35;j++){const m=(lo+hi)/2,mid=fn(m);if(!Number.isFinite(mid))break;if(mid*flo<=0)hi=m;else{lo=m;flo=mid;}}
        const r=(lo+hi)/2;if(Math.abs(fn(r))<1e-6)add(r);
      }
      // Also probe near a local minimum of |denominator| (even roots).
      if(i>1&&Number.isFinite(v)&&Number.isFinite(old)&&Number.isFinite(older)&&Math.abs(old)<Math.abs(v)&&Math.abs(old)<Math.abs(older)){
        let l=x-2*h,r=x;for(let j=0;j<30;j++){const u=l+(r-l)/3,w=r-(r-l)/3;if(Math.abs(fn(u))<Math.abs(fn(w)))r=w;else l=u;}const z=(l+r)/2;if(Math.abs(fn(z))<1e-9)add(z);
      }
      older=old;old=v;oldX=x;
      if(found.length>40)return null;
    }
    return found;
  }
  function graph(spec){
    const v=validSpec(spec);if(!v)return null;
    const {xmin,xmax,pieces,point,exclude}=v,span=xmax-xmin,markers=[],paths=[],singulars=[];
    const addMarker=(x,y,closed)=>{if(!Number.isFinite(y)||Math.abs(y)>1000)return;if(!markers.some(p=>Math.abs(p.x-x)<1e-5&&Math.abs(p.y-y)<1e-4&&p.closed===closed))markers.push({x,y,closed});};
    const sampleLimit=(p,x,side)=>{const h=Math.max(span*1e-6,1e-7),a=p.fn(x+side*h),b=p.fn(x+side*h/10);return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-3*Math.max(1,Math.abs(b))?Math.round(b*1e5)/1e5:NaN;};
    for(const p of pieces){
      const a=Math.max(xmin,p.min),b=Math.min(xmax,p.max);if(a>=b)continue;
      const breaks=[...exclude.filter(x=>x>=a&&x<=b),...(point&&point[0]>=a&&point[0]<=b?[point[0]]:[])];
      for(const probe of p.singular){const values=roots(probe,a,b);if(!values)return null;breaks.push(...values);}
      const sorted=[...breaks].sort((x,y)=>x-y).filter((x,i,list)=>!i||Math.abs(x-list[i-1])>1e-5);
      if(sorted.length>40)return null;
      for(const x of sorted){
        const left=x>a?sampleLimit(p,x,-1):NaN,right=x<b?sampleLimit(p,x,1):NaN;
        if(Number.isFinite(left)&&Number.isFinite(right)&&Math.abs(left-right)<1e-3*Math.max(1,Math.abs(left),Math.abs(right)))addMarker(x,Math.round((left+right)*5e4)/1e5,false);
        else if(p.singular.some(probe=>Math.abs(probe(x))<1e-6)&&((x>a&&Math.abs(p.fn(x-span*1e-5))>50)||(x<b&&Math.abs(p.fn(x+span*1e-5))>50)))singulars.push(x);
      }
      for(const [x,closed,side,isReal] of [[a,p.includeMin,1,p.realMin&&a===p.min],[b,p.includeMax,-1,p.realMax&&b===p.max]]){
        if(isReal){const y=closed?p.fn(x):sampleLimit(p,x,side);addMarker(x,y,closed);}
      }
      const cuts=[a,...sorted.filter(x=>x>a+1e-8&&x<b-1e-8),b];
      for(let k=0;k<cuts.length-1;k++){
        const l=cuts[k],r=cuts[k+1],n=Math.max(20,Math.ceil(620*(r-l)/span)),pts=[];
        for(let j=0;j<=n;j++){
          let x=l+(r-l)*j/n;
          if(j===0&&(k>0||sorted.some(z=>Math.abs(z-l)<1e-6)))x+=Math.min((r-l)/1000,span*1e-7);
          if(j===n&&(k<cuts.length-2||sorted.some(z=>Math.abs(z-r)<1e-6)))x-=Math.min((r-l)/1000,span*1e-7);
          const y=p.fn(x);pts.push([x,y]);
        }
        paths.push(pts);
      }
    }
    if(point)addMarker(...point,true);
    // A filled point coinciding with a hole fills it; retain only actual holes.
    const dots=markers.filter(p=>p.closed||!markers.some(q=>q.closed&&Math.abs(q.x-p.x)<1e-5&&Math.abs(q.y-p.y)<1e-3));
    if(!paths.some(arr=>arr.some(([x,y])=>Number.isFinite(y)))&&!dots.length)return null;
    const values=paths.flatMap(arr=>arr.filter(([,y])=>Number.isFinite(y)&&Math.abs(y)<1000).map(([,y])=>y)).sort((a,b)=>a-b);
    let extent=Math.max(2,span/2,Math.abs(values[Math.floor(values.length*.12)]||0),Math.abs(values[Math.floor(values.length*.88)]||0),...dots.map(d=>Math.abs(d.y)));
    extent=Math.min(1000,Math.ceil(extent));const ymin=-extent,ymax=extent;
    const L=36,R=338,T=16,B=318,W=R-L,H=B-T;
    const sx=x=>L+(x-xmin)/(xmax-xmin)*W,sy=y=>T+(ymax-y)/(ymax-ymin)*H;
    const fmt=x=>Number(x.toFixed(4)).toString(),enc=(x,y)=>fmt(sx(x))+","+fmt(sy(y));
    const ticks=(min,max)=>{const interval=(max-min)/8,p=10**Math.floor(Math.log10(interval)),step=[1,2,5,10].map(k=>k*p).find(k=>k>=interval);return Array.from({length:Math.min(15,Math.floor((max-Math.ceil(min/step)*step)/step)+1)},(_,i)=>(Math.ceil(min/step)+i)*step);};
    const xt=ticks(xmin,xmax),yt=ticks(ymin,ymax),xAxis=sy(0),yAxis=sx(Math.max(xmin,Math.min(xmax,0)));
    const grid=xt.map(x=>'<line x1="'+fmt(sx(x))+'" y1="'+T+'" x2="'+fmt(sx(x))+'" y2="'+B+'"/>').join("")+yt.map(y=>'<line x1="'+L+'" y1="'+fmt(sy(y))+'" x2="'+R+'" y2="'+fmt(sy(y))+'"/>').join("");
    const labels=xt.map(x=>'<text x="'+fmt(sx(x))+'" y="334" text-anchor="middle">'+fmt(x)+'</text>').join("")+yt.map(y=>'<text x="30" y="'+fmt(sy(y)+4)+'" text-anchor="end">'+fmt(y)+'</text>').join("");
    const curvePaths=paths.map(arr=>{let d="",drawing=false,oldY=NaN;
      for(const [x,y] of arr){if(!Number.isFinite(y)||y<ymin||y>ymax){drawing=false;oldY=NaN;continue;}
        if(drawing&&Math.abs(y-oldY)>(ymax-ymin)*.7)drawing=false;
        d+=(drawing?"L":"M")+enc(x,y)+" ";drawing=true;oldY=y;}
      return d?'<path class="school-graph-curve" d="'+d.trim()+'" fill="none" stroke="#146d62" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>':"";
    }).join("");
    const points=dots.map(p=>'<circle class="school-graph-'+(p.closed?"closed":"open")+'" cx="'+fmt(sx(p.x))+'" cy="'+fmt(sy(p.y))+'" r="4.7" stroke="#146d62" stroke-width="2" fill="'+(p.closed?"#146d62":"#fff")+'"><title>'+esc((p.closed?"نقطة داخلة ":"نقطة مستبعدة ")+"("+fmt(p.x)+", "+fmt(p.y)+")")+'</title></circle>').join("");
    const dashed=[...new Set(singulars.map(x=>Number(x.toFixed(5))))].map(x=>'<path class="school-graph-asymptote" d="M'+fmt(sx(x))+' '+T+'V'+B+'" stroke="#c27a45" stroke-width="1.3" stroke-dasharray="5 4"/>').join("");
    const label=pieces.length===1?"y = "+pieces[0].expression:(pieces.map(p=>p.expression+" ; "+(Number.isFinite(p.min)?fmt(p.min):"−∞")+(p.includeMin?" ≤ ":" < ")+"x"+(p.includeMax?" ≤ ":" < ")+(Number.isFinite(p.max)?fmt(p.max):"+∞")).join(" | "));
    const qualification=point?" · قيمة خاصة: f("+fmt(point[0])+") = "+fmt(point[1]):"";
    const caption=(dots.some(p=>!p.closed)?"الدائرة الفارغة: نقطة غير داخلة. ":"")+(dots.some(p=>p.closed)?"الدائرة المصمتة: قيمة معرفة. ":"")+(dashed?"الخط المتقطع: موضع مقارب رأسي محتمل. ":"");
    const html='<figure class="school-math-graph" data-school-function-graph="true"><figcaption><span dir="ltr">'+esc(label+qualification)+'</span></figcaption><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 354 350" role="img" aria-label="'+esc(label)+'"><rect x="'+L+'" y="'+T+'" width="'+W+'" height="'+H+'" fill="#fff" stroke="#d5e0e8"/><g stroke="#e0e8ed" stroke-width=".8">'+grid+'</g><g stroke="#698099" stroke-width="1.5"><path d="M'+L+' '+fmt(xAxis)+'H'+R+' M'+fmt(yAxis)+' '+T+'V'+B+'"/></g><g font-family="Cairo,Arial,sans-serif" font-size="10" fill="#405568">'+labels+'<text x="344" y="'+fmt(xAxis-5)+'">x</text><text x="'+fmt(yAxis+5)+'" y="11">y</text></g>'+dashed+curvePaths+points+'</svg><small>'+esc(caption+"رسم عددي من صيغة التابع ضمن المجال الظاهر؛ لا يغني عن البرهان.")+'</small></figure>';
    return {html,label,spec,markers:dots,singulars,text:"هيك بيطلع منحنى التابع ضمن المجال الظاهر. القيم مرسومة عددياً من الصيغة نفسها."};
  }
  function fromQuestion(question){
    if(typeof question!=="string"||!/(?:ارسم|رسم|منحنى|مخطط بياني|تمثيل بياني|مثل بيانيا|مثّل بيانياً)/u.test(question))return null;
    const input=digits(question);
    const m=input.match(/(?:\b[fgh]\s*\(\s*x\s*\)|\by)\s*=\s*([^\u0600-\u06ff\n،؛؟$]+)/i)||input.match(/(?:ارسم(?:لي)?|رسم)\s*(?:(?:لي|التابع|الدالة|تابع|دالة|منحنى)\s*){0,3}([^\u0600-\u06ff\n،؛؟$]+)/u);
    if(!m)return null;
    const expression=m[1].trim().replace(/\\\)$/, "").replace(/[.،]+$/,"").trim();
    if(!expression||/=/.test(expression))return null;
    // Do not silently draw a different function when a piecewise condition
    // or separate value was given in natural language; let the tutor clarify.
    const tail=input.slice(m.index+m[0].length);
    if(/(?:عندما|إذا كان|اذا كان|عند x|غير معرّف|معرّف على أجزاء|f\s*\([^x)]*\)\s*=)/u.test(tail))return null;
    // Respect an explicit requested plotting window, but do not assume a
    // domain restriction from ambiguous prose or an unsupported inequality.
    const window=tail.match(/(?:من|بين)\s*(-?\d+(?:\.\d+)?)\s*(?:إلى|الى|و)\s*(-?\d+(?:\.\d+)?)/u);
    if(window)return graph({expression,xmin:Number(window[1]),xmax:Number(window[2])});
    if(/(?:على المجال|ضمن المجال|مجال تعريف|بشرط|إذا|اذا|حيث|من -?\d)/u.test(tail))return null;
    return graph({expression});
  }
  function fromAnswer(text){
    const specs=[];let cleaned=String(text??"").split(/\r?\n/).filter(line=>{
      const m=line.trim().match(/^رسم_تابع:\s*(.*)$/u);if(!m)return true;
      if(specs.length<2&&m[1].length<=500)try{const spec=JSON.parse(m[1]);if(graph(spec))specs.push(spec);}catch{}
      return false;
    }).join("\n").trim();
    return {text:cleaned,specs};
  }
  function teachingExample(question,text,selected=[]){
    // Only a clearly identified additional example, not a claim that it is
    // the function in the student's problem or the official textbook.
    if(!/(?:اشرح|شرح|فهمني|وضح|بسط|مثال)/u.test(question))return null;
    if(/(?:[fgh]\s*\(\s*x\s*\)|\by)\s*=/.test(question))return null;
    const continuity=/(?:الاستمرار|استمرارية|استمرار التابع)/u.test(question+" "+text)||selected.some(s=>String(s).replace(/^school-/,"")==="continuity");
    if(continuity)return {expression:"(x^2-1)/(x-1)",xmin:-3,xmax:5,exclude:[1]};
    if(/(?:مقارب|نهاية عند نقطة|النهايات)/u.test(question+" "+text))return {expression:"1/(x-2)",xmin:-4,xmax:6};
    if(/(?:الاشتقاق|المشتقة|اشتقاق التابع|اطراد التابع)/u.test(question+" "+text))return {expression:"x^2-2",xmin:-4,xmax:4};
    return null;
  }
  return {compile,graph,fromQuestion,fromAnswer,teachingExample};
}
