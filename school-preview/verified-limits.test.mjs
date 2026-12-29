import test from "node:test";
import assert from "node:assert/strict";
import {createSchoolKnowledge} from "./knowledge-engine.mjs";
import {knowledgeSnapshot} from "./knowledge-catalog.mjs";
import {createStructuredMath} from "./structured-math.mjs";
import {createVerifiedLimits} from "./verified-limits.mjs";

const engine=()=>createSchoolKnowledge(knowledgeSnapshot());
const kernel=createVerifiedLimits(createStructuredMath());
test("finite limits: substitution, cancellation, unequal orders, poles, one-sided sign, zero numerator, exact fractions",()=>{
  const e=engine();
  for(const [q,value] of [
    ["احسب نهاية x^2+1 عند x=3","10"],["شو نهاية x^2 عند 3؟","9"],["نهاية x عند 4","4"],
    ["هلق قديش نهاية (x²−٤)/(x−٢) عند x=٢؟","4"],
    ["احسب نهاية (x-3)^2 عند x=3","0"],
    ["احسب نهاية ((x-3)^2)/(x-3) عند x=3","0"],
    ["احسب نهاية (x-2)/((x-2)^2) عند x=2","no-two-sided-limit"],
    ["احسب نهاية 1/((x-2)^2) عند x=2","+∞"],
    ["احسب نهاية -1/((x-2)^2) عند x=2","-∞"],
    ["احسب نهاية (x-2)/(x-3) عند x=3 من اليمين","+∞"],
    ["احسب نهاية (x-2)/(x-3) عند x=3 من اليسار","-∞"],
    ["احسب نهاية 0/(x-3) عند x=3","0"],
    ["احسب نهاية (2x+1)/(4x+3) عند x=0","1/3"],
    ["احسب نهاية (x+1)/(2x+3) عند x=-1","0"],
    ["احسب نهاية ((x+1)^4)/((x+1)^3) عند x=-1","0"]
  ])assert.equal(e.ask(q).value,value,q);
  const cancellation=e.ask("احسب نهاية (x^2-4)/(x-2) عند x=2");
  assert.match(cancellation.text,/0\/0/);assert.match(cancellation.text,/نختزل العامل/);
  assert.match(e.ask("احسب نهاية 1/x عند 0").text,/من اليسار: -∞؛ من اليمين: \+∞/);
});
test("both infinities with equal, lower, and higher degrees and signs",()=>{
  const e=engine();
  for(const [q,value] of [
    ["احسب نهاية (3x^2+1)/(2x^2-1) عند x=+∞","3/2"],
    ["احسب نهاية (3x^2+1)/(2x^2-1) عند -∞","3/2"],
    ["احسب نهاية x^3 عند -∞","-∞"],
    ["احسب نهاية -x^3 عند -∞","+∞"],
    ["احسب نهاية -x^4 عند -∞","-∞"],
    ["احسب نهاية (3x+2)/(x^2-1) عند +∞","0"],
    ["احسب نهاية (x^2+1)/(x-1) عند -∞","-∞"],
    ["احسب نهاية 0/(x^2-1) عند اللانهاية","0"]
  ])assert.equal(e.ask(q).value,value,q);
});
test("exact expression parsing rejects ambiguous precedence, denominator zero, free text, unsupported syntax, and unbounded data",()=>{
  const e=engine();
  for(const q of ["احسب نهاية x+1/x-2 عند x=2","احسب نهاية (x+1)/(x-x) عند 0","احسب نهاية sin(x) عند 0","احسب نهاية 1/(x^5) عند 0","احسب نهاية 1/x عند +∞ من اليمين","احسب نهاية 1/x عند 1001","احسب نهاية 1/x عند 0 انا طالب","احسب نهاية 1/(1/x) عند 0","احسب نهاية (x+1)/(x-1) عند 2 إذا x=3","احسب نهاية x^(-1) عند 0","احسب نهاية 1000001x عند 0"])
    assert.equal(e.ask(q).kind,"unavailable",q);
  const p={type:"rational-limit",numerator:[1],denominator:[0,1],point:0,side:"right"};
  for(const bad of [{...p,raw:"private"},{...p,denominator:[0]},{...p,numerator:[1,0]},{...p,point:"0"},{...p,point:1001},{...p,side:"maybe"},{...p,numerator:Array(3)},{...p,numerator:[1.5]},{...p,point:"+inf",side:"left"}])
    assert.equal(e.verifyProblem(bad),null);
});
test("equivalent polynomial forms canonicalize; side, sign, point and operation have separate keys",()=>{
  const cache=new Map(),e=createSchoolKnowledge(knowledgeSnapshot(),cache);
  const a=e.ask("احسب نهاية (x^2-4)/(x-2) عند 2");
  const b=e.ask("قديش نهاية ((x-2)(x+2))/(x-2) عند ٢؟");
  assert.equal(b.kind,"cache-hit");assert.equal(b.key,a.key);
  const keys=["احسب نهاية (x^2-4)/(x-2) عند 2 من اليمين","احسب نهاية (x^2-4)/(x-2) عند 3","احسب نهاية (x^2+4)/(x-2) عند 2","متتالية حسابية: u1=2، r=3، احسب u5"].map(q=>e.ask(q).key);
  assert.ok(keys.every(k=>k&&k!==a.key));assert.equal(new Set(keys).size,4);
  cache.set(a.key,"wrong");assert.equal(e.ask("احسب نهاية (x^2-4)/(x-2) عند 2").kind,"verified-calculation");
});
test("factor theorem and reciprocal verification agree on many exact polynomial families",()=>{
  // For (x-a)^k / (x-a)^j, use binomial coefficients independently.
  const powers=a=>[[1],[-a,1],[a*a,-2*a,1],[-a*a*a,3*a*a,-3*a,1],[a**4,-4*a**3,6*a*a,-4*a,1]];
  for(let a=-4;a<=4;a++)for(let k=0;k<=4;k++)for(let j=0;j<=4;j++){
    for(const side of ["left","right","both"]){
      const expected=k>j?"0":k===j?"1":side==="right"?"+∞":((j-k)%2===0)?"+∞":side==="left"?"-∞":"no-two-sided-limit";
      assert.equal(kernel.solve({type:"rational-limit",numerator:powers(a)[k],denominator:powers(a)[j],point:a,side}).value,expected);
    }
  }
});
test("step checker verifies polynomial identity and exact checkpoints independently, never proof or unsupported work",async()=>{
  const e=engine();let sends=0;const transport=async()=>{sends++;throw Error("not expected");};
  assert.equal(e.ask("صحح حلي: النهاية=4").kind,"clarify");
  e.ask("احسب نهاية (x^2-4)/(x-2) عند 2");
  assert.equal(e.ask("صحح حلي").kind,"clarify");
  const result=await e.askWithCentralMemory("صحح حلي: البسط=(x-2)(x+2)؛ المقام=x+2؛ النهاية=8/2؛ البرهان=خلص",transport);
  assert.equal(result.kind,"step-review");
  assert.deepEqual(result.items.map(i=>i.status),["correct","incorrect","correct","review"]);
  assert.match(result.text,/مو من صحة البرهان/);assert.equal(sends,0);
  e.ask("متتالية حسابية: u1=2، r=3، احسب مجموع الحدود من u1 إلى u5");
  const sequence=e.ask("راجع حلي: عدد الحدود=4؛ الحد الأخير=2+4*3؛ المجموع=40؛ عدد الحدود=5");
  assert.deepEqual(sequence.items.map(i=>i.status),["incorrect","correct","correct","review"]);
  assert.equal(sequence.items[0].expected,"5");
  e.resetContext();assert.equal(e.ask("صحح حلي: الناتج=40").kind,"clarify");
  e.ask("احسب نهاية 1/x عند 0");e.ask("شو يعني المتتالية الحسابية");
  assert.equal(e.ask("صحح حلي: النهاية=4").kind,"clarify");
});
