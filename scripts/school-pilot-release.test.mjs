import test from "node:test";
import assert from "node:assert/strict";
import {schoolReleaseSettings,schoolReleaseConfig,releaseArguments,stagingOrigin} from "./school-pilot-release.mjs";
import {schoolPreviewSettings} from "../auth-preview/school-preview-settings.mjs";

const base={origin:stagingOrigin,firebase:{projectId:"school-synthetic-check",authDomain:"school-synthetic-check.firebaseapp.com",apiKey:"A".repeat(39)},library:{publisherUid:"library-admin"}};
const opts={mode:"enable",testerUid:"another-test-user"};
const generated=settings=>({name:"medstep-staging",main:"./library-worker.mjs",vars:{MEDSTEP_FIREBASE_PROJECT_ID:base.firebase.projectId,MEDSTEP_FIREBASE_WEB_KEY:base.firebase.apiKey,MEDSTEP_PUBLISHER_UID:base.library.publisherUid,
  ...schoolPreviewSettings(settings.schoolPreview,{libraryEnabled:true}),UNRELATED:"preserved"},assets:{directory:"./site",binding:"ASSETS"},ai:{binding:"AI"},durable_objects:{bindings:[{name:"MEDSTEP_LIBRARY",class_name:"StagingLibrary"}]},workers_dev:true,preview_urls:false});

test("school enable requires separate account and exact staging origin; AI defaults to off",()=>{
  const s=schoolReleaseSettings(base,opts);
  assert.deepEqual(s.schoolPreview,{enabled:true,testerUid:"another-test-user",originalInterfaceEnabled:true,knowledgeMemoryEnabled:true,openMathAIEnabled:false});
  for(const testerUid of [undefined,"",base.library.publisherUid,"school-preview-disabled","a/b"])
    assert.throws(()=>schoolReleaseSettings(base,{...opts,testerUid}));
  for(const b of [{...base,origin:"https://medstep.zeynmuhammed97.workers.dev"},{...base,origin:"https://medstep-staging.other.workers.dev"},{...base,firebase:{projectId:"medstep-production"}},{...base,library:undefined}])
    assert.throws(()=>schoolReleaseSettings(b,opts));
  assert.equal(schoolReleaseSettings(base,{...opts,openMath:true}).schoolPreview.openMathAIEnabled,true);
});

test("disable strips old pilot settings without needing a tester and explicitly overwrites all school flags",()=>{
  const enabled=schoolReleaseSettings(base,{...opts,openMath:true});
  const disabled=schoolReleaseSettings(enabled,{mode:"disable"});
  assert.equal(disabled.schoolPreview,undefined);
  const off=schoolReleaseConfig(generated(disabled),disabled);
  assert.equal(off.vars.MEDSTEP_SCHOOL_STUDENT_ENABLED,"false");
  assert.equal(off.vars.MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED,"false");
  assert.equal(off.vars.MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED,"false");
  assert.equal(off.vars.MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED,"false");
  assert.equal(off.vars.MEDSTEP_SCHOOL_TUTOR_AI_ENABLED,"false");
  assert.equal(off.vars.MEDSTEP_SCHOOL_MEMORY_TEST_UIDS,"[]");
  assert.notEqual(off.vars.MEDSTEP_SCHOOL_TEST_UID,opts.testerUid);
  assert.equal(off.vars.UNRELATED,"preserved");
  assert.deepEqual(off.durable_objects,generated(disabled).durable_objects);
});

test("release refuses incorrect worker target, bindings or mismatched school flags",()=>{
  const s=schoolReleaseSettings(base,opts),g=generated(s);
  for(const changes of [{name:"medstep"},{main:"wrong"},{routes:[{pattern:"example.com"}]},{ai:undefined},{preview_urls:true},{vars:{...g.vars,MEDSTEP_SCHOOL_TEST_UID:"other"}},{vars:{...g.vars,MEDSTEP_SCHOOL_STUDENT_ENABLED:"false"}},{vars:{...g.vars,MEDSTEP_FIREBASE_PROJECT_ID:"wrong"}},{durable_objects:{bindings:[]}}])
    assert.throws(()=>schoolReleaseConfig({...g,...changes},s));
  const on=schoolReleaseConfig(g,s);
  assert.equal(on.vars.MEDSTEP_SCHOOL_STUDENT_ENABLED,"true");
  assert.equal(on.vars.MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED,"false");
  assert.equal(on.vars.MEDSTEP_SCHOOL_TUTOR_AI_ENABLED,"false");
  assert.equal(on.vars.MEDSTEP_SCHOOL_MEMORY_TEST_UIDS,"[]");
  assert.equal(on.vars.UNRELATED,"preserved");
});

test("deploy is opt-in and prepare-only does not need or imply confirmation",()=>{
  assert.deepEqual(releaseArguments(["--enable","--prepare-only"],{}),{mode:"enable",openMath:false,prepareOnly:true});
  assert.throws(()=>releaseArguments(["--enable"],{}));
  assert.throws(()=>releaseArguments(["--disable"],{MEDSTEP_SCHOOL_DEPLOY_CONFIRM:"medstep-staging:enable"}));
  assert.throws(()=>releaseArguments(["--enable","--disable"],{}));
  assert.throws(()=>releaseArguments(["--disable","--open-math-ai","--prepare-only"],{}));
  assert.throws(()=>releaseArguments(["--enable"],{MEDSTEP_SCHOOL_DEPLOY_CONFIRM:"medstep-staging:enable"}),/PDF\/OCR/);
  assert.equal(releaseArguments(["--enable"],{MEDSTEP_SCHOOL_DEPLOY_CONFIRM:"medstep-staging:enable",MEDSTEP_DOCUMENT_DEPS:"/prepared/deps"}).prepareOnly,false);
});
