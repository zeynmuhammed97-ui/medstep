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
