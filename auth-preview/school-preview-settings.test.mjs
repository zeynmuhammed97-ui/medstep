import test from "node:test";
import assert from "node:assert/strict";
import { schoolPreviewSettings } from "./school-preview-settings.mjs";
test("preview absent by default regardless of environment",()=>{
  assert.equal(schoolPreviewSettings(undefined,{libraryEnabled:true}),null);
  assert.equal(schoolPreviewSettings(undefined,{production:true,libraryEnabled:true}),null);
});
test("preview only accepts explicit staging pilot settings, never production",()=>{
  const value={enabled:true,testerUid:"test-uid"};
  assert.deepEqual(schoolPreviewSettings(value,{libraryEnabled:true}),{MEDSTEP_SCHOOL_STUDENT_ENABLED:"true",MEDSTEP_SCHOOL_TEST_UID:"test-uid"});
  assert.throws(()=>schoolPreviewSettings(value,{production:true,libraryEnabled:true}));
  assert.throws(()=>schoolPreviewSettings(value,{libraryEnabled:false}));
});
test("reject incomplete settings, role spoof and invalid UID",()=>{
  for(const value of [null,{}, {enabled:false,testerUid:"test-uid"}, {enabled:true,testerUid:"a/b"}, {enabled:true,testerUid:""}, {enabled:true,testerUid:"test",role:"admin"}])assert.throws(()=>schoolPreviewSettings(value,{libraryEnabled:true}));
});
test("separate opt-in for school tutor model, never production or truthy strings",()=>{
  assert.deepEqual(schoolPreviewSettings({enabled:true,testerUid:"test-uid",tutorAIEnabled:true},{libraryEnabled:true}),{
    MEDSTEP_SCHOOL_STUDENT_ENABLED:"true",MEDSTEP_SCHOOL_TEST_UID:"test-uid",MEDSTEP_SCHOOL_TUTOR_AI_ENABLED:"true"});
  assert.equal(schoolPreviewSettings({enabled:true,testerUid:"test-uid",tutorAIEnabled:false},{libraryEnabled:true}).MEDSTEP_SCHOOL_TUTOR_AI_ENABLED,undefined);
  assert.throws(()=>schoolPreviewSettings({enabled:true,testerUid:"test-uid",tutorAIEnabled:"true"},{libraryEnabled:true}));
  assert.throws(()=>schoolPreviewSettings({enabled:true,testerUid:"test-uid",tutorAIEnabled:true},{production:true,libraryEnabled:true}));
});

test("central memory has an independent Staging-only opt-in; limited extra testers never replace primary account",()=>{
  const base={enabled:true,testerUid:"primary"};
  assert.equal(schoolPreviewSettings(base,{libraryEnabled:true}).MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED,undefined);
  const vars=schoolPreviewSettings({...base,knowledgeMemoryEnabled:true,memoryTesterUids:["second","third"]},{libraryEnabled:true});
  assert.equal(vars.MEDSTEP_SCHOOL_TEST_UID,"primary");
  assert.equal(vars.MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED,"true");
  assert.equal(vars.MEDSTEP_SCHOOL_MEMORY_TEST_UIDS,'["second","third"]');
  for(const add of [{knowledgeMemoryEnabled:"true"},{memoryTesterUids:["second"]},{knowledgeMemoryEnabled:true,memoryTesterUids:["primary"]},{knowledgeMemoryEnabled:true,memoryTesterUids:["q","q"]},{knowledgeMemoryEnabled:true,memoryTesterUids:["a","b","c"]},{knowledgeMemoryEnabled:true,memoryTesterUids:["x/y"]}]){
    assert.throws(()=>schoolPreviewSettings({...base,...add},{libraryEnabled:true}));
  }
  assert.throws(()=>schoolPreviewSettings({...base,knowledgeMemoryEnabled:true},{production:true,libraryEnabled:true}));
});

test("open math AI is a separate explicit operator-only staging flag",()=>{
  const base={enabled:true,testerUid:"primary"};
  assert.equal(schoolPreviewSettings(base,{libraryEnabled:true}).MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED,undefined);
  assert.equal(schoolPreviewSettings({...base,openMathAIEnabled:false},{libraryEnabled:true}).MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED,undefined);
  const enabled=schoolPreviewSettings({...base,openMathAIEnabled:true},{libraryEnabled:true});
  assert.equal(enabled.MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED,"true");
  assert.equal(enabled.MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED,undefined);
  assert.throws(()=>schoolPreviewSettings({...base,openMathAIEnabled:"true"},{libraryEnabled:true}));
  assert.throws(()=>schoolPreviewSettings({...base,openMathAIEnabled:true},{production:true,libraryEnabled:true}));
  assert.throws(()=>schoolPreviewSettings({...base,openMathAIEnabled:true},{libraryEnabled:false}));
});

test("original interface has its own staging-only opt-in and never expands account scopes",()=>{
  const base={enabled:true,testerUid:"primary"};
  assert.equal(schoolPreviewSettings(base,{libraryEnabled:true}).MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED,undefined);
  const vars=schoolPreviewSettings({...base,originalInterfaceEnabled:true,knowledgeMemoryEnabled:true,openMathAIEnabled:true},{libraryEnabled:true});
  assert.equal(vars.MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED,"true");
  assert.equal(vars.MEDSTEP_SCHOOL_TEST_UID,"primary");
  assert.equal(vars.MEDSTEP_SCHOOL_MEMORY_TEST_UIDS,"[]");
  assert.throws(()=>schoolPreviewSettings({...base,originalInterfaceEnabled:"true"},{libraryEnabled:true}));
  assert.throws(()=>schoolPreviewSettings({...base,originalInterfaceEnabled:true},{production:true,libraryEnabled:true}));
  assert.throws(()=>schoolPreviewSettings({...base,originalInterfaceEnabled:true},{libraryEnabled:false}));
});
