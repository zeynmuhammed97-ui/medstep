import test from "node:test";
import assert from "node:assert/strict";
import {createSchoolGraphEngine} from "./school-graph-engine.mjs";
const engine=createSchoolGraphEngine();
test("real expression interpreter handles school mathematics and correct precedence",()=>{
  for(const [expr,x,expected] of [
    ["x^2-4",3,5],["-x^2",3,-9],["2(x+1)",3,8],["2^3^2",0,512],
    ["(x^2-1)/(x-1)",2,3],["sqrt(x+2)",2,2],["abs(x-1)",-2,3],
    ["ln(e)",0,1],["log(100)",0,2],["exp(0)",0,1],["sin(pi/2)",0,1],["cos(0)",0,1],["tan(pi/4)",0,1],
    [String.raw`\frac{x^2-1}{x-1}`,2,3],["x²+2x",2,8],
  ])assert.ok(Math.abs(engine.compile(expr).fn(x)-expected)<1e-9,expr);
  for(const expr of ["alert(1)","x.constructor","1;2","x+unknown","x^","x=1","x[0]","fetch(x)","sin()","x/","1+2<script>"])assert.equal(engine.compile(expr),null,expr);
});
test("rational graph separates singular branches and marks removable holes and redefined values",()=>{
  const hole=engine.graph({expression:"(x^2-1)/(x-1)",xmin:-3,xmax:5});
  assert.ok(hole);assert.deepEqual(hole.markers,[{x:1,y:2,closed:false}]);
  assert.match(hole.html,/school-graph-open/);assert.equal((hole.html.match(/class="school-graph-curve"/g)||[]).length,2);
  const filled=engine.graph({expression:"(x^2-1)/(x-1)",point:[1,2]});
  assert.deepEqual(filled.markers,[{x:1,y:2,closed:true}]);
  const different=engine.graph({expression:"(x^2-1)/(x-1)",point:[1,3]});
  assert.equal(different.markers.length,2);assert.match(different.html,/school-graph-closed/);
  const asymptote=engine.graph({expression:"1/(x-2)"});
  assert.ok(asymptote.singulars.some(x=>Math.abs(x-2)<1e-5));
  assert.equal((asymptote.html.match(/class="school-graph-curve"/g)||[]).length,2);
  assert.match(asymptote.html,/school-graph-asymptote/);
  assert.ok(engine.graph({expression:"1/(x-1.23)^2"}).singulars.some(x=>Math.abs(x-1.23)<1e-4));
});
test("piecewise function shows open and closed endpoints without interpolating a jump",()=>{
  const g=engine.graph({pieces:[{expression:"x+1",min:null,max:0,includeMin:false,includeMax:false},{expression:"x+3",min:0,max:null,includeMin:true,includeMax:false}]});
  assert.deepEqual(g.markers,[{x:0,y:1,closed:false},{x:0,y:3,closed:true}]);
  assert.equal((g.html.match(/class="school-graph-curve"/g)||[]).length,2);
  const overlap={pieces:[{expression:"x",min:null,max:1,includeMin:false,includeMax:true},{expression:"x+1",min:0,max:null,includeMin:true,includeMax:false}]};
  assert.equal(engine.graph(overlap),null);
});
test("only bounded graph directives, no script, bad values, or forged model-supplied SVG",()=>{
  const answer='شرح الاستمرار\nرسم_تابع: {"expression":"1/(x-2)"}\nرسم_تابع: {"expression":"alert(1)"}\nرسم_تابع: {"expression":"x","html":"<script>"}';
  const cleaned=engine.fromAnswer(answer);
  assert.equal(cleaned.text,"شرح الاستمرار");assert.deepEqual(cleaned.specs,[{expression:"1/(x-2)"}]);
  for(const bad of [{expression:"x",xmin:6,xmax:5},{expression:"x",xmin:-1000,xmax:1000},{expression:"x",point:[1,2],exclude:[1]},{expression:"x",html:"svg"},{expression:"x",point:["1",2]}])assert.equal(engine.graph(bad),null);
  assert.ok(engine.fromQuestion("ارسم التابع f(x)=(x²-1)/(x-1)"));
  assert.ok(engine.fromQuestion(String.raw`ارسم التابع f(x)=\sqrt{x+2}`));
  assert.ok(engine.fromQuestion("ارسم y=sin(x)"));
  assert.equal(engine.fromQuestion("ارسم f(x)=x^2 من -2 إلى 3").spec.xmin,-2);
  assert.equal(engine.fromQuestion("ارسم f(x)=x^2 من -2 إلى 3").spec.xmax,3);
  assert.equal(engine.fromQuestion("ارسم f(x)=x+1 على المجال x>0"),null);
  assert.equal(engine.fromQuestion("ارسم f(x)=x+abc"),null);
  assert.equal(engine.fromQuestion("ارسم f(x)=x+1 عندما x>0"),null);
  assert.equal(engine.teachingExample("ارسم f(x)=x+1","الاستمرار",[]),null);
  assert.ok(engine.teachingExample("اشرحلي الاستمرار","",[]));
});
