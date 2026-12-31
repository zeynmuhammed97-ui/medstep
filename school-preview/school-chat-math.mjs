import {createSchoolGraphEngine} from "./school-graph-engine.mjs";
// Full offline KaTeX MathML for explicit TeX; the lightweight renderer
// remains for legacy plain/Unicode equations and standalone exports.
export function createSchoolMathFormatter(polynomial=null,katexEngine=null,graphEngine=createSchoolGraphEngine()){
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
  const digits=v=>String(v??"").replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)%16)).replace(/(?<=\d)٫(?=\d)/g,".");
  const sub=/[₀-₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ]+/gu,sup=/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱⁿᵏᵐᵖᵗʳˣʸ]+/gu;
  const greek={alpha:"α",beta:"β",gamma:"γ",delta:"δ",theta:"θ",lambda:"λ",mu:"μ",pi:"π",sigma:"σ",omega:"ω",phi:"φ",Delta:"Δ",Sigma:"Σ"};
  const symbols={times:"×",cdot:"⋅",circ:"∘",div:"÷",pm:"±",neq:"≠",ne:"≠",le:"≤",leq:"≤",ge:"≥",geq:"≥",to:"→",rightarrow:"→",infty:"∞",in:"∈",notin:"∉",cup:"∪",cap:"∩",subset:"⊂",approx:"≈",equiv:"≡",int:"∫",sum:"∑",prod:"∏",partial:"∂",Rightarrow:"⇒",Leftrightarrow:"⇔",land:"∧",lor:"∨",forall:"∀",exists:"∃",perp:"⊥",parallel:"∥",angle:"∠"};
  const functions=new Set(["sin","cos","tan","cot","ln","log","exp","lim","max","min","det"]);
  const row=html=>"<mrow>"+html+"</mrow>";
  const tag=(name,value)=>"<"+name+">"+esc(value)+"</"+name+">";
  function renderFormula(input,display=false,allowMatrix=true,explicit=false){
    const raw=digits(input).replace(/\\text\{([^{}\\()]+)\s*\((\\frac\{[^{}]+\}\{[^{}]+\})\)\}/g,(_m,label,formula)=>"\\text{"+label.trim()+"}("+formula+")").replace(/\\n(?=$|[ \t\r\n])/g," ").trim();
    display=display||raw.length>70;
    if(!raw||raw.length>2000||/<\/?(?:script|img|iframe|html|body|svg|object)\b/i.test(raw))return '<bdi class="school-math-fallback" dir="ltr">'+esc(raw)+'</bdi>';
    const fallback=()=>'<bdi class="school-math-fallback" dir="ltr">'+esc(raw)+'</bdi>';
    const outer=(result)=>'<span class="school-math'+(display?' school-math-block':'')+'" dir="ltr"><span class="school-math-content">'+result+'</span></span>';
    // KaTeX is packaged with the isolated frame, not loaded from a CDN.
    // Native MathML needs neither KaTeX fonts nor its HTML/CSS layout.
    if(katexEngine&&(explicit||/\\[A-Za-z]+/.test(raw))){
      try{
        const rendered=katexEngine.renderToString(raw,{output:"mathml",displayMode:display,throwOnError:true,trust:false,strict:"ignore",maxExpand:100,maxSize:10});
        return outer(rendered.replace(/<math(?=[\s>])/,'<math dir="ltr"'));
      }catch{/* Legacy syntax may still be supported by the safe parser below. */}
    }
    if(raw.length>350)return fallback();
    const mathWrap=result=>outer('<math xmlns="http://www.w3.org/1998/Math/MathML" display="'+(display?"block":"inline")+'" dir="ltr" aria-label="'+esc(raw)+'"><semantics>'+row(result)+'<annotation encoding="application/x-tex">'+esc(raw)+'</annotation></semantics></math>');
    const matrix=allowMatrix&&raw.match(/^\\begin\{(matrix|[pbBvV]matrix)\}([\s\S]+)\\end\{\1\}$/);
    if(matrix){
      const rows=matrix[2].split(/\\\\/).map(line=>line.split("&"));
      if(rows.length>6||rows.some(r=>r.length>6||r.length!==rows[0].length))return fallback();
      const cells=rows.map(r=>r.map(cell=>renderFormula(cell.trim(),false,false).match(/<semantics>([\s\S]+)<annotation /)?.[1]));
      if(cells.some(r=>r.some(x=>!x)))return fallback();
      const delimiters={pmatrix:["(",")"],bmatrix:["[","]"],Bmatrix:["{","}"],vmatrix:["|","|"],Vmatrix:["∥","∥"]}[matrix[1]]||["",""];
      return mathWrap(tag("mo",delimiters[0])+"<mtable>"+cells.map(r=>"<mtr>"+r.map(c=>"<mtd>"+c+"</mtd>").join("")+"</mtr>").join("")+"</mtable>"+tag("mo",delimiters[1]));
    }
    const normScript=part=>part.normalize("NFKC").replace(/−/g,"-");
    const normalized=raw.replace(sub,s=>"_{"+normScript(s)+"}").replace(sup,s=>"^{"+normScript(s)+"}")
      // Only unambiguous parenthesized or simple atom ratios are converted.
      .replace(/(\([^()]+\)|[A-Za-z](?:_\{[^{}]+\})?|\d+(?:\.\d+)?)\s*\/\s*(\([^()]+\)|[A-Za-z](?:_\{[^{}]+\})?|\d+(?:\.\d+)?)(?![\w^])/g,(_m,a,b)=>"\\frac{"+a.replace(/^\((.*)\)$/,"$1")+"}{"+b.replace(/^\((.*)\)$/,"$1")+"}");
    let i=0,depth=0,failed=false;
    const spaces=()=>{while(/\s/.test(normalized[i]||"")&&i<normalized.length)i++;};
    function group(){
      spaces();
      if(normalized[i]!=="{"){failed=true;return "";}
      i++;const result=sequence("}");if(normalized[i]!=="}")failed=true;else i++;return result;
    }
    function texArg(){
      spaces();
      if(normalized[i]==="{")return row(group());
      if(/[0-9A-Za-z]/.test(normalized[i]||"")){const c=normalized[i++];return tag(/[0-9]/.test(c)?"mn":"mi",c);}
      return unit();
    }
    function unit(){
      spaces();const c=normalized[i];if(!c){failed=true;return "";}
      if(c==="√"){i++;spaces();if(normalized[i]==="("){i++;const inside=sequence(")");if(normalized[i]!==")")failed=true;else i++;return "<msqrt>"+row(inside)+"</msqrt>";}return "<msqrt>"+unit()+"</msqrt>";}
      if(c==="{"){i++;const result=sequence("}");if(normalized[i]!=="}")failed=true;else i++;return row(result);}
      if(c==="\\"){
        i++;
        if(normalized[i]==="%"){i++;return tag("mo","%");}
        if([",",";","!"," "].includes(normalized[i])){i++;return "<mspace width=\"0.15em\"/>";}
        const name=/^[A-Za-z]+/.exec(normalized.slice(i))?.[0];
        if(!name){failed=true;i++;return "";}i+=name.length;
        if(name==="frac"||name==="dfrac"||name==="tfrac")return "<mfrac>"+row(texArg())+row(texArg())+"</mfrac>";
        if(name==="sqrt")return "<msqrt>"+row(texArg())+"</msqrt>";
        if(name==="overline"||name==="bar")return "<mover accent=\"true\">"+row(texArg())+tag("mo","¯")+"</mover>";
        if(name==="text"){spaces();const m=normalized.slice(i).match(/^\{([^{}\\<>]{1,100})\}/u);if(!m){failed=true;return "";}i+=m[0].length;return tag("mtext",m[1]);}
        if(name==="left"||name==="right")return unit();
        if(name==="mathrm"||name==="mathbf"||name==="operatorname")return row(group());
        if(Object.hasOwn(greek,name))return tag("mi",greek[name]);
        if(Object.hasOwn(symbols,name))return tag("mo",symbols[name]);
        if(functions.has(name))return tag("mi",name);
        failed=true;return "";
      }
      const number=/^\d+(?:\.\d+)?/.exec(normalized.slice(i))?.[0];
      if(number){i+=number.length;return tag("mn",number);}
      const word=/^[A-Za-z]+/.exec(normalized.slice(i))?.[0];
      if(word){if(functions.has(word)){i+=word.length;return tag("mi",word);}i++;return tag("mi",c);}
      if(/[α-ωΑ-Ωℝℕℤℚℂ]/u.test(c)){i++;return tag("mi",c);}
      if(/[+\-−=≠<>≤≥×⋅·*/÷±()\[\]|,.:;!%→←↔⇒⇔∞∫∑∏∂∈∉∪∩⊂≈≡°√∧∨∀∃⊥∥∠]/u.test(c)){
        i++;return tag("mo",c==="-"?"−":c==="*"?"×":c);
      }
      failed=true;i++;return "";
    }
    function sequence(end){
      if(++depth>12){failed=true;depth--;return "";}
      let out="";
      while(i<normalized.length&&!failed){
        spaces();if(i>=normalized.length||normalized[i]===end)break;
        let base=unit(),lower=null,upper=null;
        if(normalized[i]==="'"||normalized[i]==="′"){let prime="";while(normalized[i]==="'"||normalized[i]==="′"){prime+="′";i++;}base="<msup>"+base+tag("mo",prime)+"</msup>";}
        spaces();
        while(!failed&&["_","^"].includes(normalized[i])){
          const kind=normalized[i++];spaces();
          const arg=normalized[i]==="{"?row(group()):unit();
          if(kind==="_"){if(lower!==null)failed=true;lower=arg;}
          else {if(upper!==null)failed=true;upper=arg;}
          spaces();
        }
        if(lower!==null&&upper!==null)base="<msubsup>"+base+lower+upper+"</msubsup>";
        else if(lower!==null)base="<msub>"+base+lower+"</msub>";
        else if(upper!==null)base="<msup>"+base+upper+"</msup>";
        out+=base;
      }
      depth--;return out;
    }
    const result=sequence(undefined);spaces();
    if(failed||i!==normalized.length||!result)return '<bdi class="school-math-fallback" dir="ltr">'+esc(raw)+'</bdi>';
    return mathWrap(result);
  }
  // Recognize only math-looking Latin/Greek runs. Do not convert ordinary
  // numbers, English labels, dates or punctuation; preserve adjacent prose.
  function plain(text){
    const run=/[A-Za-z0-9α-ωΑ-Ωℝℕℤℚℂ₀-₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱⁿᵏᵐᵖᵗʳˣʸ'′\\{}()[\]_^+\-=−×⋅·*/÷±<>≤≥≠→←↔⇒⇔∞∫∑∏∂∈∉∪∩⊂≈≡√∧∨∀∃⊥∥∠|.,:;!%° \t]+/gu;
    let result="",last=0;
    for(const m of text.matchAll(run)){
      result+=esc(text.slice(last,m.index));
      const source=m[0],lead=source.match(/^\s*/)[0],tail=source.match(/\s*$/)[0],trim=source.trim();
      const prefix=trim.match(/^[,:;.]\s*/)?.[0]||"";
      const rest=trim.slice(prefix.length),value=rest.replace(/[.,:;]+$/,"");
      const suffix=rest.slice(value.length);
      const single=/^[A-Za-zα-ωΑ-Ωℝℕℤℚℂ]$/u.test(value)&&/[\u0600-\u06ff]/u.test(text);
      const looks=single||/[_^₀-₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱⁿᵏᵐᵖᵗʳˣʸ=≤≥≠∞∫∑√∂⇒⇔∧∨]|\\[a-z]+/u.test(value)||/(?:[0-9xyunrst)]\s*[+−\-*/÷×]\s*[0-9xyunrst(]|\b(?:f|g|sin|cos|tan|ln|log)\s*\()/i.test(value);
      // Exclude mixed English prose (long words except approved functions).
      const words=value.replace(/\\[A-Za-z]+/g,"").match(/[A-Za-z]{3,}/g)||[];
      if(value&&looks&&(words.every(w=>functions.has(w))||/^\\(?:mathbb|mathcal|mathrm|mathbf|operatorname)\{[A-Za-z]+\}$/.test(value)))result+=esc(lead+prefix)+renderFormula(value,value.length>44)+esc(suffix)+esc(tail);
      else result+=esc(source);
      last=m.index+source.length;
    }
    return result+esc(text.slice(last));
  }
  function format(value){
    const text=digits(value).replace(/(^|\n)(\s*\\text\{[^\n]*=.+)(?=\n|$)/g,(_m,start,line)=>start+"$$"+line.trim()+"$$").replace(/\\n(?=$|[ \t\r\n]|\$)/g," ");
    const pieces=text.split(/(\$\$[\s\S]+?\$\$|\$(?!\$)[^\n$]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\\begin\{(?:cases|aligned|matrix|[pbBvV]matrix)\}[\s\S]+?\\end\{(?:cases|aligned|matrix|[pbBvV]matrix)\}|\*\*[^*]+\*\*)/g);
    return pieces.map(p=>{
      if(p.startsWith("**")&&p.endsWith("**")&&p.length>4)return "<strong>"+format(p.slice(2,-2))+"</strong>";
      if(p.startsWith("$$")&&p.endsWith("$$"))return renderFormula(p.slice(2,-2),true,true,true);
      if(p.startsWith("\\[")&&p.endsWith("\\]"))return renderFormula(p.slice(2,-2),true,true,true);
      if(p.startsWith("\\(")&&p.endsWith("\\)"))return renderFormula(p.slice(2,-2),false,true,true);
      if(p.startsWith("$")&&p.endsWith("$")&&p.length>2)return renderFormula(p.slice(1,-1),false,true,true);
      if(/^\\begin\{/.test(p)&&/\\end\{[^{}]+\}$/.test(p))return renderFormula(p,true);
      return plain(p);
    }).join("");
  }
  // Exact polynomial parser supplied by the existing math kernel; no eval,
  // model-supplied HTML, or invented data. Only graph when explicitly requested.
  function graphForQuestion(question){
    if(typeof question!=="string"||!/(?:ارسم|رسم|منحنى|مخطط بياني|تمثيل بياني|مثل بيانيا)/u.test(question))return null;
    const precise=graphEngine?.fromQuestion(question);if(precise)return precise;
    const input=digits(question).replace(/[−–]/g,"-");
    let points=[],label,geometry=true;
    {
      const vertices=[...input.matchAll(/\b([A-D])\s*\(\s*(-?\d+(?:\.\d+)?)\s*[,،]\s*(-?\d+(?:\.\d+)?)\s*\)/g)].map(m=>[Number(m[2]),Number(m[3]),m[1]]);
      if(vertices.length!==3||new Set(vertices.map(v=>v[2])).size!==3||vertices.some(v=>Math.abs(v[0])>100||Math.abs(v[1])>100))return null;
      const [a,b,c]=vertices;if((b[0]-a[0])*(c[1]-a[1])===(c[0]-a[0])*(b[1]-a[1]))return null;
      points=vertices;geometry=true;label="المثلث "+vertices.map(x=>x[2]).join("");
    }
    if(points.some(p=>!Number.isFinite(p[1])))return null;
    const extent=Math.max(5,...points.flatMap(p=>[Math.abs(p[0]),Math.abs(p[1])]));
    const bound=geometry?Math.ceil(extent*1.15):Math.max(5,Math.min(100,Math.ceil(extent)));
    const xBound=geometry?bound:5, yBound=bound;
    const encode=(x,y)=>[160+(105*x/xBound),14+105-(105*y/yBound)].map(v=>v.toFixed(2)).join(",");
    const grid=Array.from({length:11},(_,i)=>{const k=i-5;return '<line x1="'+(55+i*21)+'" y1="14" x2="'+(55+i*21)+'" y2="224"/><line x1="55" y1="'+(14+i*21)+'" x2="265" y2="'+(14+i*21)+'"/>';}).join("");
    const path=geometry?[...points,points[0]]:points;
    // Clip by breaking paths outside the visible range, not connecting
    // across clipped samples or silently altering values.
    let d="",drawing=false;for(const [x,y] of path){if(Math.abs(y)>yBound){drawing=false;continue;}d+=(drawing?"L":"M")+encode(x,y)+" ";drawing=true;}
    const dots=geometry?points.map(([x,y,name])=>{const [cx,cy]=encode(x,y).split(",");return '<circle cx="'+cx+'" cy="'+cy+'" r="3" fill="#df782e"/><text x="'+(Number(cx)+6)+'" y="'+(Number(cy)-6)+'" fill="#17324a" font-size="13">'+esc(name)+'</text>';}).join(""):"";
    const html='<figure class="school-math-graph"><figcaption>'+esc(label)+'</figcaption><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 254" role="img" aria-label="'+esc(label)+'"><g stroke="#dce5ee" stroke-width="1">'+grid+'</g><g stroke="#698099" stroke-width="1.5"><path d="M55 119H265M160 14V224"/></g><g fill="#405568" font-size="10" text-anchor="middle"><text x="160" y="134">0</text><text x="55" y="240">-'+xBound+'</text><text x="265" y="240">'+xBound+'</text><text x="276" y="117">x</text><text x="177" y="14">'+yBound+'</text><text x="177" y="224">-'+yBound+'</text><text x="151" y="12">y</text></g><path d="'+d+'" fill="none" stroke="#146d62" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'+dots+'</svg><small>رسم محسوب من المعطيات · المحوران مدرّجان بحسب القيم الظاهرة.</small></figure>';
    return {text:geometry?"رسمت المثلث باستخدام إحداثيات الرؤوس التي كتبتها.":"هيك بيطلع منحنى التابع على المجال من -5 إلى 5. المحور الأفقي هو x والعمودي هو y.",html};
  }
  return {format,renderFormula,graphForQuestion,graphSpec:graphEngine?.graph,graphsFromAnswer:graphEngine?.fromAnswer,teachingExample:graphEngine?.teachingExample};
}

