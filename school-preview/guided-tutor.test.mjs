import test from "node:test";
import assert from "node:assert/strict";
import {tutorPaths,getTutorPath,tutorLessonId,startTutor,tutorTransition as advance,recommendTutor,tutorProgress} from "./guided-tutor.mjs";
import {sequenceConcepts,getSequenceLesson} from "./sequence-unit.mjs";
const submit=(s,value)=>advance(s,{type:"answer",value});
test("all seven concepts have distinct original coaching and transfer exercises",()=>{
  assert.deepEqual(tutorPaths.map(p=>p.conceptId),sequenceConcepts.map(c=>c.id));
  const expected=[
    ["18","17"],["3","28"],["4/3","5/2"],["2n+5","2n-2"],["5k+5","3k+5"],["13m+1","9m+1"],["5","6"]
  ];
  for(const [i,p] of tutorPaths.entries()){
    assert.ok(getSequenceLesson(tutorLessonId(p.conceptId)).concepts.some(c=>c.id===p.conceptId));
    assert.notEqual(p.coach.prompt,p.check.prompt);assert.equal(p.hints.length,2);
    let s=startTutor(p.conceptId);
    s=submit(s,expected[i][0]);assert.equal(s.stage,"bridge",p.conceptId);assert.equal(s.coachOutcome,"first-try");
    s=advance(s,{type:"continue"});assert.equal(s.stage,"check");
    s=submit(s,expected[i][1]);assert.equal(s.checkOutcome,"independent-correct",p.conceptId);
  }
  assert.equal(startTutor("not-a-concept"),null);assert.equal(getTutorPath("unknown"),undefined);
});
test("guided mistakes reveal hints but not example prematurely; correct after help is recorded",()=>{
  let s=startTutor("sequence-index");
  assert.equal(advance(s,{type:"show-example"}),s);
  s=submit(s,"8");assert.deepEqual([s.stage,s.hints,s.errors,s.notice],["guided",1,1,"incorrect"]);
  assert.equal(advance(s,{type:"show-example"}),s);
  s=submit(s,"18");assert.equal(s.stage,"bridge");assert.equal(s.coachOutcome,"after-help");
  s=advance(s,{type:"continue"});
  assert.equal(advance(s,{type:"hint"}),s);
  assert.equal(advance(s,{type:"show-example"}),s);
  s=submit(s,"17");assert.equal(s.checkOutcome,"independent-correct");
  assert.equal(submit(s,"99"),s);
});
test("two voluntarily requested hints permit explicit worked example; independent wrong stays wrong",()=>{
  let s=startTutor("sequence-geometric");
  s=advance(s,{type:"hint"});s=advance(s,{type:"hint"});assert.equal(s.hints,2);
  assert.equal(advance(s,{type:"hint"}),s);
  s=advance(s,{type:"show-example"});assert.equal(s.coachOutcome,"worked-example");
  s=advance(s,{type:"continue"});s=submit(s,"7");
  assert.deepEqual([s.stage,s.checkOutcome],["done","needs-review"]);
  assert.equal(submit(s,"5/2"),s);
});
test("unreadable math and empty answers are not marked wrong and do not expose solution",()=>{
  let s=startTutor("sequence-monotonicity");
  s=submit(s,"لا أعرف التعبير");assert.equal(s.notice,"review");assert.equal(s.errors,0);assert.equal(s.hints,0);
  s=submit(s,"");assert.equal(s.notice,"blank");assert.equal(s.stage,"guided");
  s=submit(s,"2(n+2)+1");assert.equal(s.coachOutcome,"first-try");
  s=advance(s,{type:"continue"});s=submit(s,"n / n");
  assert.equal(s.stage,"check");assert.equal(s.notice,"review");assert.equal(s.checkOutcome,null);
  s=advance(s,{type:"skip"});assert.equal(s.checkOutcome,"unresolved");
  assert.equal(tutorProgress({[s.id]:s}).independent,0);
});
test("recommendation prioritizes resuming then observed errors, never reuses completed fixed checks",()=>{
  const a=startTutor("sequence-index"),b=startTutor("sequence-arithmetic");
  assert.equal(recommendTutor({},["sequence-arithmetic"]).id,b.id);
  assert.equal(recommendTutor({[a.id]:a},[b.id]).reason,"resume");
  const done={...a,stage:"done",checkOutcome:"needs-review"};
  assert.equal(recommendTutor({[a.id]:done},[a.id,b.id]).id,b.id);
  const all=Object.fromEntries(tutorPaths.map(p=>[p.conceptId,{...startTutor(p.conceptId),stage:"done",checkOutcome:"independent-correct"}]));
  assert.equal(recommendTutor(all),null);
  assert.deepEqual(tutorProgress(all),{completed:7,total:7,independent:7});
});
test("extra teaching card counts as guided help and is blocked during independent check",()=>{
  let s=startTutor("sequence-index");
  s=advance(s,{type:"extra-help"});assert.equal(s.extraHelp,true);
  s=submit(s,"18");assert.equal(s.coachOutcome,"after-help");
  s=advance(s,{type:"continue"});assert.equal(advance(s,{type:"extra-help"}),s);
  s=submit(s,"17");assert.equal(s.checkOutcome,"independent-correct");
});
