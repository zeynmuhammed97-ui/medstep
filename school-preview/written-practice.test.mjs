import test from "node:test";
import assert from "node:assert/strict";
import {compareStructuredMath as compare} from "./structured-math.mjs";
import {writtenProblems,writtenMaximum,evaluateWritten,submitWritten} from "./written-practice.mjs";
import {getSequenceLesson} from "./sequence-unit.mjs";
test("exact rational calculations, Arabic digits and equivalent expressions",()=>{
  for(const a of ["1/2","٢/٤","۰٫۵","0.5","(2+2)/(4*2)","2⁻¹","1÷2"]){assert.equal(compare(a,"1/2"),"correct",a);}
  assert.equal(compare("٢(٣+٤)","14"),"correct");
  assert.equal(compare("−2²","-4"),"correct");
  assert.equal(compare("(-2)^2","4"),"correct");
  assert.equal(compare("0.50000001","1/2"),"incorrect");
  assert.equal(compare("2^3^2","512"),"correct");
  assert.equal(compare("1/3+1/6","1/2"),"correct");
});
test("polynomial equivalence is exact, not point sampling",()=>{
  for(const a of ["7m+1","1+7*m","7(m+1)-6","(2+5)*m+1","7m + m² - m² + 1"]){assert.equal(compare(a,"7m+1","m"),"correct",a);}
  assert.equal(compare("7m+2","7m+1","m"),"incorrect");
  assert.equal(compare("7m+1+m*(m-1)","7m+1","m"),"incorrect");
  assert.equal(compare("7n+1","7m+1","m"),"review");
});
test("unsupported, ambiguous or undefined expressions need review, never automatic credit",()=>{
  for(const a of ["1/0","m/m","1/2m","(2)/(m+1)","0^0","1+","7m=1","3 4","\u221a4","7^100","m^5","alert(1)","1".repeat(241),"إنها تساوي 4"]){
    assert.equal(compare(a,"1","m"),"review",a);
  }
  assert.equal(compare("  ","1"),"blank");
  assert.equal(compare("m^-1","1","m"),"review");
});
test("rubric covers both lessons and criteria sum to 10 per original problem",()=>{
  assert.equal(writtenProblems.length,3);
  const ids=new Set();
  for(const p of writtenProblems){
    assert.ok(!ids.has(p.id));ids.add(p.id);
    assert.ok(getSequenceLesson(p.lessonId).concepts.some(c=>c.id===p.conceptId));
    assert.equal(writtenMaximum(p),10);
    assert.equal(new Set(p.criteria.map(c=>c.id)).size,p.criteria.length);
    assert.ok(p.criteria.every(c=>c.marks>0&&Number.isInteger(c.marks)));
  }
});
test("partial credit for correct verified checkpoints, no automatic proof or method credit",()=>{
  const [a,g,i]=writtenProblems;
  const r=evaluateWritten(a,{r:"4",term:"34",sum:"100",method:"حسبت العلاقة",score:10});
  assert.deepEqual([r.earned,r.pending,r.max,r.final],[5,2,10,false]);
  assert.deepEqual(r.items.map(x=>x.status),["correct","correct","incorrect","review"]);
  const alternative=evaluateWritten(g,{q:"2^-1",term:"16*(1/2)^4",sum:"16+8+4+2+1",method:"جمعت الحدود مباشرة"});
  assert.deepEqual([alternative.earned,alternative.pending,alternative.final],[8,2,false]);
  const induction=evaluateWritten(i,{base:"0",assumption:"فرضت عند k",factor:"7(m+1)-6",conclusion:"أتممت البرهان"});
  assert.deepEqual([induction.earned,induction.pending,induction.final],[6,4,false]);
  assert.deepEqual(induction.items.map(x=>x.status),["correct","review","correct","review"]);
});
test("unknown expression is unresolved, blanks earn zero, marks stay capped",()=>{
  const [a]=writtenProblems;
  const review=evaluateWritten(a,{r:"r = 4",term:"34",sum:"",method:" "});
  assert.deepEqual([review.earned,review.pending,review.final],[3,2,false]);
  const blank=evaluateWritten(a,{});
  assert.equal(blank.earned,0);assert.equal(blank.pending,0);
  for(const p of writtenProblems){
    const worst=evaluateWritten(p,Object.fromEntries(p.criteria.map(c=>[c.id,"غير معروف"])));
    assert.equal(worst.pending,10);assert.equal(worst.earned,0);
    assert.ok(worst.earned+worst.pending<=worst.max);
  }
  assert.throws(()=>evaluateWritten(a,{r:4}));
  assert.throws(()=>evaluateWritten(a,{r:"x".repeat(1201)}));
});
test("submission preserves reasoning separately, rejects empty and never overwrites first attempt",()=>{
  const [a]=writtenProblems;
  let state={};
  assert.equal(submitWritten(state,a,{}),state);
  const input={r:"4",term:"34",sum:"154",method:"طريقة أخرى",earned:999};
  state=submitWritten(state,a,input);
  input.r="9";
  assert.equal(state[a.id].answers.r,"4");
  assert.equal(state[a.id].result.earned,8);
  assert.equal(state[a.id].result.pending,2);
  assert.equal(Object.hasOwn(state[a.id].answers,"earned"),false);
  assert.equal(submitWritten(state,a,{r:"9"}),state);
  assert.throws(()=>submitWritten(state,{...a,id:"fake"},{r:"4"}));
});
