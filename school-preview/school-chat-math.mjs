// Small offline renderer for common school mathematics. Deliberately not a
// full TeX engine: unsupported syntax stays visible in an isolated LTR span.
// Every tag is constructed here; all supplied text is escaped.
export function createSchoolMathFormatter(){
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
  const digits=v=>String(v??"").replace(/[٠-٩۰-۹]/g,c=>String(c.charCodeAt(0)%16)).replace(/(?<=\d)٫(?=\d)/g,".");
  const sub="₀₁₂₃₄₅₆₇₈₉",sup="⁰¹²³⁴⁵⁶⁷⁸⁹";
  const greek={alpha:"α",beta:"β",gamma:"γ",delta:"δ",theta:"θ",lambda:"λ",mu:"μ",pi:"π",sigma:"σ",omega:"ω",phi:"φ",Delta:"Δ",Sigma:"Σ"};
  const symbols={times:"×",cdot:"⋅",div:"÷",pm:"±",neq:"≠",le:"≤",leq:"≤",ge:"≥",geq:"≥",to:"→",rightarrow:"→",infty:"∞",in:"∈",notin:"∉",cup:"∪",cap:"∩",subset:"⊂",approx:"≈",equiv:"≡",int:"∫",sum:"∑",prod:"∏",partial:"∂"};
  const functions=new Set(["sin","cos","tan","cot","ln","log","exp","lim","max","min","det"]);
  const row=html=>"<mrow>"+html+"</mrow>";
  const tag=(name,value)=>"<"+name+">"+esc(value)+"</"+name+">";
  function renderFormula(input,display=false){
    const raw=digits(input).trim();
    if(!raw||raw.length>350||/<\/?(?:script|img|iframe|html|body|svg|object)\b/i.test(raw))return '<bdi class="school-math-fallback" dir="ltr">'+esc(raw)+'</bdi>';
    const normalized=raw.replace(/[₀-₉]+/g,s=>"_{"+[...s].map(c=>sub.indexOf(c)).join("")+"}").replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,s=>"^{"+[...s].map(c=>sup.indexOf(c)).join("")+"}");
    let i=0,depth=0,failed=false;
    const spaces=()=>{while(/\s/.test(normalized[i]||"")&&i<normalized.length)i++;};
    function group(){
      spaces();
      if(normalized[i]!=="{"){failed=true;return "";}
      i++;const result=sequence("}");if(normalized[i]!=="}")failed=true;else i++;return result;
    }
    function unit(){
      spaces();const c=normalized[i];if(!c){failed=true;return "";}
      if(c==="{"){i++;const result=sequence("}");if(normalized[i]!=="}")failed=true;else i++;return row(result);}
      if(c==="\\"){
        i++;const name=/^[A-Za-z]+/.exec(normalized.slice(i))?.[0];
        if(!name){failed=true;i++;return "";}i+=name.length;
        if(name==="frac"||name==="dfrac"||name==="tfrac")return "<mfrac>"+row(group())+row(group())+"</mfrac>";
        if(name==="sqrt")return "<msqrt>"+row(group())+"</msqrt>";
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
      if(/[α-ωΑ-Ω]/u.test(c)){i++;return tag("mi",c);}
      if(/[+\-−=≠<>≤≥×⋅·*/÷±()\[\]|,.:;!%→←↔∞∫∑∏∂∈∉∪∩⊂≈≡°√]/u.test(c)){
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
    return '<span class="school-math'+(display?' school-math-block':'')+'" dir="ltr"><math xmlns="http://www.w3.org/1998/Math/MathML" display="'+(display?"block":"inline")+'" dir="ltr" aria-label="'+esc(raw)+'"><semantics>'+row(result)+'<annotation encoding="application/x-tex">'+esc(raw)+'</annotation></semantics></math></span>';
  }
  // Recognize only math-looking Latin/Greek runs. Do not convert ordinary
  // numbers, English labels, dates or punctuation; preserve adjacent prose.
  function plain(text){
    const run=/[A-Za-z0-9α-ωΑ-Ω₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹\\{}()[\]_^+\-=−×⋅·*/÷±<>≤≥≠→∞∫∑∏∂∈∉∪∩⊂≈≡√|.,:;!%° \t]+/gu;
    let result="",last=0;
    for(const m of text.matchAll(run)){
      result+=esc(text.slice(last,m.index));
      const source=m[0],lead=source.match(/^\s*/)[0],tail=source.match(/\s*$/)[0],trim=source.trim();
      const prefix=trim.match(/^[,:;.]\s*/)?.[0]||"";
      const rest=trim.slice(prefix.length),value=rest.replace(/[.,:;]+$/,"");
      const suffix=rest.slice(value.length);
      const looks=/[_^₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹=≤≥≠∞∫∑√∂]|\\[a-z]+/u.test(value)||/(?:[0-9xyunrst)]\s*[+−\-*/÷×]\s*[0-9xyunrst(]|\b(?:f|g|sin|cos|tan|ln|log)\s*\()/i.test(value);
      // Exclude mixed English prose (long words except approved functions).
      const words=value.replace(/\\[A-Za-z]+/g,"").match(/[A-Za-z]{3,}/g)||[];
      if(value&&looks&&words.every(w=>functions.has(w)))result+=esc(lead+prefix)+renderFormula(value)+esc(suffix)+esc(tail);
      else result+=esc(source);
      last=m.index+source.length;
    }
    return result+esc(text.slice(last));
  }
  function format(value){
    const text=digits(value);
    const pieces=text.split(/(\$\$[\s\S]+?\$\$|\$(?!\$)[^\n$]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\*\*[^*]+\*\*)/g);
    return pieces.map(p=>{
      if(p.startsWith("**")&&p.endsWith("**")&&p.length>4)return "<strong>"+format(p.slice(2,-2))+"</strong>";
      if(p.startsWith("$$")&&p.endsWith("$$"))return renderFormula(p.slice(2,-2),true);
      if(p.startsWith("\\[")&&p.endsWith("\\]"))return renderFormula(p.slice(2,-2),true);
      if(p.startsWith("\\(")&&p.endsWith("\\)"))return renderFormula(p.slice(2,-2));
      if(p.startsWith("$")&&p.endsWith("$")&&p.length>2)return renderFormula(p.slice(1,-1));
      return plain(p);
    }).join("");
  }
  return {format,renderFormula};
}
