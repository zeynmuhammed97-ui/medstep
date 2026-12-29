// Deliberately small exact-arithmetic interpreter for reviewed structured exercise fields.
// Does not parse prose, equations, arbitrary LaTeX, variable denominators or variable powers.
export function createStructuredMath(){
const LIMIT=10n**60n;
const MAX_DEGREE=4;
function gcd(a,b){a=a<0n?-a:a;b=b<0n?-b:b;while(b){[a,b]=[b,a%b];}return a||1n;}
function rat(n,d=1n){
  if(d===0n)throw Error("zero denominator");
  if(d<0n){n=-n;d=-d;}
  const g=gcd(n,d);n/=g;d/=g;
  if(n>LIMIT||n< -LIMIT||d>LIMIT)throw Error("value limit");
  return {n,d};
}
const zero=()=>rat(0n);
const addR=(a,b)=>rat(a.n*b.d+b.n*a.d,a.d*b.d);
const mulR=(a,b)=>rat(a.n*b.n,a.d*b.d);
const negR=a=>rat(-a.n,a.d);
const divR=(a,b)=>rat(a.n*b.d,a.d*b.n);
const constant=r=>[r];
function trim(p){while(p.length>1&&p.at(-1).n===0n)p.pop();return p;}
function sum(a,b,subtract=false){return trim(Array.from({length:Math.max(a.length,b.length)},(_,i)=>addR(a[i]??zero(),subtract?negR(b[i]??zero()):b[i]??zero())));}
function multiply(a,b){
  if(a.length+b.length-2>MAX_DEGREE)throw Error("degree limit");
  const out=Array.from({length:a.length+b.length-1},zero);
  for(let i=0;i<a.length;i++)for(let j=0;j<b.length;j++)out[i+j]=addR(out[i+j],mulR(a[i],b[j]));
  return trim(out);
}
function divide(a,b){if(b.length!==1)throw Error("variable denominator");return trim(a.map(x=>divR(x,b[0])));}
function power(a,b){
  if(b.length!==1||b[0].d!==1n||b[0].n< -12n||b[0].n>12n)throw Error("unsupported exponent");
  let e=Number(b[0].n),out=constant(rat(1n));
  if(e===0&&a.every(x=>x.n===0n))throw Error("0^0");
  if(e<0){a=divide(constant(rat(1n)),a);e=-e;}
  for(let i=0;i<e;i++)out=multiply(out,a);
  return out;
}
function normalize(s){return s.replace(/[٠-٩]/g,c=>String("٠١٢٣٤٥٦٧٨٩".indexOf(c)))
  .replace(/[۰-۹]/g,c=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(c)))
  .replace(/[−–]/g,"-").replace(/[×·]/g,"*").replace(/[÷⁄]/g,"/").replace(/٫/g,".")
  .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g,part=>"^("+[...part].map(c=>c==="⁻"?"-":String("⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c))).join("")+")");}
function scan(source,variable){
  if(typeof source!=="string"||source.length>240)throw Error("input size");
  const s=normalize(source);
  const tokens=[];let i=0;
  while(i<s.length){
    if(/\s/u.test(s[i])){i++;continue;}
    const number=s.slice(i).match(/^(?:\d+(?:\.\d+)?|\.\d+)/);
    if(number){if(number[0].length>24)throw Error("number size");tokens.push({kind:"number",value:number[0]});i+=number[0].length;}
    else if(variable&&s[i]===variable){tokens.push({kind:"variable"});i++;}
    else if("+-*/^()".includes(s[i])){tokens.push({kind:s[i]});i++;}
    else throw Error("unsupported token");
    if(tokens.length>100)throw Error("token limit");
  }
  // Support 7m, 2(m+1), and (m+1)(m-1). Do not silently join separated numbers.
  const out=[];
  for(const t of tokens){
    const last=out.at(-1);
    if(last&&["number","variable",")"].includes(last.kind)&&["variable","("].includes(t.kind)){
      // Division mixed with juxtaposition can be ambiguous (e.g. 1/2m). Request review.
      if(tokens.some(x=>x.kind==="/"))throw Error("ambiguous implicit multiplication");
      out.push({kind:"*"});
    }
    out.push(t);
  }
  out.push({kind:"end"});return out;
}
function parse(source,variable){
  const ts=scan(source,variable);let i=0;
  const peek=()=>ts[i].kind, take=kind=>{if(peek()!==kind)throw Error("syntax");return ts[i++];};
  function atom(){
    if(peek()==="("){take("(");const p=expression();take(")");return p;}
    if(peek()==="variable"){take("variable");return [zero(),rat(1n)];}
    const s=take("number").value,[whole="",decimal=""]=s.split(".");
    return constant(rat(BigInt((whole||"0")+decimal),10n**BigInt(decimal.length)));
  }
  function exponent(){let a=atom();if(peek()==="^"){take("^");a=power(a,unary());}return a;}
  function unary(){if(peek()==="+"){take("+");return unary();}if(peek()==="-"){take("-");return unary().map(negR);}return exponent();}
  function term(){let a=unary();while(["*","/"].includes(peek())){const op=ts[i++].kind,b=unary();a=op==="*"?multiply(a,b):divide(a,b);}return a;}
  function expression(){let a=term();while(["+","-"].includes(peek())){const op=ts[i++].kind;a=sum(a,term(),op==="-");}return a;}
  const result=expression();take("end");return result;
}
function compareStructuredMath(input,expected,variable=null){
  if(typeof input!=="string"||!input.trim())return "blank";
  try{
    const a=parse(input,variable),b=parse(expected,variable);
    return a.length===b.length&&a.every((x,i)=>x.n===b[i].n&&x.d===b[i].d)?"correct":"incorrect";
  }catch{return "review";}
}

// The limit solver uses this restricted interface; no polynomial divisions
// are accepted; negative powers require a nonzero constant base.
function integerPolynomial(source){
  if(typeof source!=="string"||/[\/÷⁄]/.test(source))return null;
  try{
    const p=parse(source,"x");
    if(p.some(c=>c.d!==1n||c.n>1000000n||c.n< -1000000n))return null;
    return p.map(c=>Number(c.n));
  }catch{return null;}
}
function exactNumber(source){
  try{const p=parse(source,null);if(p.length!==1)return null;const {n,d}=p[0];return d===1n?String(n):String(n)+"/"+String(d);}catch{return null;}
}
return {compareStructuredMath,integerPolynomial,exactNumber};
}
export const {compareStructuredMath}=createStructuredMath();
