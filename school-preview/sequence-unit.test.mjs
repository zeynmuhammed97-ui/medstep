import test from "node:test";
import assert from "node:assert/strict";
import {sequenceUnit,sequenceConcepts,getSequenceLesson,recordSequenceAnswer,sequenceEvidence} from "./sequence-unit.mjs";
import {getUnitReference} from "./math-catalog.mjs";
test("draft content maps exactly to the two textbook lessons and has complete unique exercises",()=>{
  assert.equal(sequenceUnit.status,"review-draft");
  assert.deepEqual(sequenceUnit.lessons.map(l=>l.id),getUnitReference(sequenceUnit.id).unit.lessons.map(l=>l.id));
  assert.equal(sequenceConcepts.length,7);
  const all=sequenceConcepts.flatMap(c=>c.questions);
  assert.equal(all.length,22);assert.equal(new Set(all.map(q=>q.id)).size,22);
  for(const c of sequenceConcepts){
    assert.ok(c.goal&&c.blocks.some(b=>b.type==="example")&&c.questions.length>=3);
    for(const q of c.questions){
      assert.ok(q.prompt&&q.hint&&q.feedback);
      assert.equal(q.options.length,4);assert.equal(new Set(q.options).size,4);
      assert.ok(Number.isInteger(q.correct)&&q.correct>=0&&q.correct<4);
    }
  }
  assert.equal(getSequenceLesson("limits-continuity"),undefined);
});
test("numeric exercises agree with independently computed expected answers",()=>{
  const answers={
    "seq-index-1":5*3-3,"seq-index-2":3*(3*4-2)-2,
    "seq-arith-1":(20-8)/(7-3),"seq-arith-2":11+6*(-3),"seq-arith-3":5*(5+17)/2,
    "seq-geom-2":3*2**4,"seq-geom-3":4+12+36,"seq-geom-4":7*5,"seq-ind-1":3
  };
  const all=sequenceConcepts.flatMap(c=>c.questions);
  for(const [id,value] of Object.entries(answers)){
    const q=all.find(q=>q.id===id);
    assert.equal(Number(q.options[q.correct].replace("−","-")),value,id);
  }
  assert.equal(all.find(q=>q.id==="seq-geom-1").options[2],"−1/2");
});
test("first response is immutable, hints never count as independent evidence",()=>{
  const c=sequenceConcepts[0], [a,b,d]=c.questions;
  let state={};assert.equal(sequenceEvidence(c,state).state,"unassessed");
  assert.equal(recordSequenceAnswer(state,a,9),state);
  assert.equal(recordSequenceAnswer(state,{...a},a.correct),state);
  state=recordSequenceAnswer(state,a,a.correct,true);
  assert.equal(recordSequenceAnswer(state,a,a.correct,false),state);
  assert.equal(sequenceEvidence(c,state).state,"partial");
  state=recordSequenceAnswer(state,b,b.correct,false);
  state=recordSequenceAnswer(state,d,d.correct,false);
  assert.deepEqual(sequenceEvidence(c,state),{answered:3,total:3,correct:3,independent:2,state:"needs-review"});
  let perfect={};for(const q of c.questions)perfect=recordSequenceAnswer(perfect,q,q.correct);
  assert.equal(sequenceEvidence(c,perfect).state,"passed");
});
