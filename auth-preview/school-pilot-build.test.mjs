// Full synthetic Staging build. No credentials, deployment, real accounts,
// provider requests or external network calls are used by this test.
import {loadSchoolCurriculumResource} from "../school-preview/school-frame-loader.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFile,readdir,rm,access,stat} from "node:fs/promises";
import {join,dirname} from "node:path";
import {buildStaging} from "./build-staging.mjs";
import {schoolReleaseSettings,schoolReleaseConfig} from "../scripts/school-pilot-release.mjs";
import {originalPilotCsp} from "../school-preview/original-pilot-page.mjs";
import {universityLoadingMarkup,workspaceLoadingCss} from "../school-preview/workspace-loading.mjs";
import {gunzipSync,gzipSync} from "node:zlib";
import {createHash} from "node:crypto";
import {frameNonceMarker} from "../school-preview/original-school-pilot.mjs";

const base={
  origin:"https://medstep-staging.zeynmuhammed97.workers.dev",
  firebase:{projectId:"school-synthetic-check",apiKey:"A".repeat(39),authDomain:"school-synthetic-check.firebaseapp.com"},
  library:{publisherUid:"synthetic-publisher"},
};
const testerUid="synthetic-school-operator-keep-server-only";
const settings=schoolReleaseSettings(base,{mode:"enable",testerUid,openMath:true});
const disabledSettings=schoolReleaseSettings(settings,{mode:"disable"});
const read=path=>readFile(path,"utf8");
async function allFiles(root){
  const result=[];
  for(const entry of await readdir(root,{withFileTypes:true})){
    const path=join(root,entry.name);
    if(entry.isDirectory())result.push(...await allFiles(path));else result.push(path);
  }
  return result;
}
test("actual build opts in the isolated original pilot only on Staging and keeps operator IDs server-only",async()=>{
  let enabled,disabled;
  try{
    enabled=dirname(await buildStaging(settings));
    disabled=dirname(await buildStaging(disabledSettings));
    const config=JSON.parse(await read(join(enabled,"wrangler.json"))),off=JSON.parse(await read(join(disabled,"wrangler.json")));
    assert.equal(config.name,"medstep-staging");
    assert.equal(config.vars.MEDSTEP_SCHOOL_TEST_UID,testerUid);
    assert.equal(config.vars.MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED,"true");
    assert.equal(config.vars.MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED,"true");
    assert.equal(config.vars.MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED,"true");
    assert.equal(off.vars.MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED,undefined);
    const activated=schoolReleaseConfig(config,settings),deactivated=schoolReleaseConfig(off,disabledSettings);
    assert.equal(activated.vars.MEDSTEP_SCHOOL_STUDENT_ENABLED,"true");
    assert.equal(activated.vars.MEDSTEP_SCHOOL_TUTOR_AI_ENABLED,"false");
    for(const feature of ["STUDENT_ENABLED","ORIGINAL_INTERFACE_ENABLED","KNOWLEDGE_MEMORY_ENABLED","OPEN_MATH_AI_ENABLED","TUTOR_AI_ENABLED"]){
      assert.equal(deactivated.vars["MEDSTEP_SCHOOL_"+feature],"false");
    }
    assert.notEqual(deactivated.vars.MEDSTEP_SCHOOL_TEST_UID,testerUid);
    assert.deepEqual(deactivated.durable_objects,activated.durable_objects);
    for(const name of ["school-original-preview","school-preview"])await assert.rejects(access(join(disabled,"site",name)));
    const site=join(enabled,"site"),pilot=join(site,"school-original-preview");
    if(process.env.MEDSTEP_DOCUMENT_DEPS){
      for(const dir of [enabled,disabled]){
        const home=await read(join(dir,"site","index.html"));
        assert.match(home,/<html [^>]*data-document-ocr/);
        for(const path of ["load.mjs","pdf.mjs","pdf.worker.mjs","ocr/models/ara.traineddata","ocr/models/eng.traineddata"]){
          assert.ok((await stat(join(dir,"site","study","document",path))).size>0);
        }
      }
    }
    const manifest=JSON.parse(await read(join(pilot,"frame-manifest.json")));
    const chunks=await Promise.all(Array.from({length:manifest.count},(_,i)=>read(join(pilot,"frame-parts",manifest.revision,i+".json")).then(JSON.parse)));
    const frame=chunks.join("");
    assert.equal(frame.length,manifest.characters);
    const packed=await readFile(join(pilot,"frame-package.bin"));
    assert.equal(JSON.parse(await read(join(pilot,"frame-document",manifest.revision+".json"))),frame);
    assert.ok(packed.length<=1024*1024,"school opening bundle must stay below 1 MiB");
    const curriculumRevision=frame.match(/<meta name="medstep-school-curriculum-revision" content="([a-f0-9]{64})">/)[1];
    const curriculum=await read(join(pilot,"curriculum-resources",curriculumRevision+".json"));
    assert.equal(createHash("sha256").update(curriculum).digest("hex"),curriculumRevision);
    assert.ok(Buffer.byteLength(curriculum)<=100000);
    const decoded=await loadSchoolCurriculumResource(curriculumRevision,async()=>new Response(curriculum));
    assert.match(decoded,/^data:text\/javascript;charset=utf-8;base64,/);
    assert.ok(!frame.includes("coordinate-grid"),"curriculum payload stays off the startup path");
    const focusRevision=frame.match(/<meta name="medstep-school-focus-revision" content="([a-f0-9]{64})">/)[1];
    const focus=await read(join(pilot,"focus-resources",focusRevision+".json"));
    assert.equal(createHash("sha256").update(focus).digest("hex"),focusRevision);
    assert.ok(JSON.parse(focus).scripts["three-studio"]);
    assert.equal(packed.subarray(0,64).toString(),manifest.revision);
    assert.equal(gunzipSync(packed.subarray(65)).toString(),frame);
    assert.equal(createHash("sha256").update(frame).digest("hex"),manifest.revision);
    assert.ok(chunks.length>1&&chunks.every(chunk=>chunk.length<=512*1024));
    await assert.rejects(access(join(pilot,"frame.txt")));
    const health=await read(join(pilot,"asset-health/index.html"));
    assert.match(health,/schoolAssetHealthStatus/);
    assert.match(health,/data-school-boot="[a-f0-9]{16}"/);
    const extractEmbedded=page=>{
      const match=page.match(/<script id="medstepSchoolBoot" type="application\/json">([\s\S]*?)<\/script>/);
      assert.ok(match,"initial HTML must contain the school frame");
      assert.ok(!match[1].includes("<"),"payload must not contain executable markup in the parent");
      assert.equal(JSON.parse(match[1]),frame);
      assert.ok(gzipSync(page).length<=1024*1024,"complete school navigation must remain under 1 MiB compressed");
      return page.replace(match[0],"");
    };
    const healthShell=extractEmbedded(health);
    assert.doesNotMatch(healthShell,/<iframe|<script[^>]+src=/);
    assert.match(healthShell,/الواجهة مضمّنة في الصفحة دون تنزيل ملفات إضافية/);
    await assert.rejects(access(join(pilot,"asset-health.js")));

    const gate=await read(join(site,"school-original-preview/index.html"));
    await assert.rejects(access(join(pilot,"quick-entry.js")),"new chooser needs no quick-entry download");
    const gateShell=extractEmbedded(gate);
    const fast=await read(join(pilot,"fast/index.html"));
    assert.doesNotMatch(fast,/<script id="medstepSchoolBoot"/);
    assert.match(fast,/schoolPilotGate/);
    assert.ok(gzipSync(fast).length<gzipSync(gate).length*.5,"returning user navigation must be significantly smaller");
    assert.match(fast,/static-verified-frame/);
    assert.match(gateShell,/schoolPilotGate/);
    assert.match(gateShell,/data-school-boot="[a-f0-9]{16}"/);
    assert.match(gateShell,/E-missing/);
    assert.doesNotMatch(gateShell,/<script[^>]+src=/);
    await assert.rejects(access(join(pilot,"account-entry.js")));
    assert.doesNotMatch(gateShell,/<iframe/);
    assert.equal(frame.split(frameNonceMarker).length,2);
    assert.match(frame,/id="medstepGuideToggle"/);assert.match(frame,/connect-src data: blob:/);
    assert.match(frame,/id="medstepAIQuestion"/);
    assert.doesNotMatch(frame,/<script\b[^>]*src="(?!data:)/);
    assert.ok(Buffer.byteLength(frame)<20*1024*1024,"pilot frame exceeds expected asset budget");
    const headers=await read(join(site,"_headers"));
    assert.ok(headers.includes("/school-original-preview/*\n  Content-Security-Policy: "+originalPilotCsp));
    assert.doesNotMatch(await read(join(disabled,"site","_headers")),/school-original-preview/);
    const worker=await read(join(enabled,"library-worker.mjs"));
    assert.match(worker,/\/api\/student\/school\/knowledge-memory/);assert.match(worker,/\/api\/student\/school\/open-math/);
    // No tester UID in any served text/code, including shared JS chunks.
    for(const file of await allFiles(site)){
      if(/\.(?:html|js|mjs|txt|json|css)$/i.test(file)||file.endsWith("_headers"))assert.ok(!(await read(file)).includes(testerUid),"tester leaked into served asset: "+file);
    }
    // Only the opt-in loading shell changes the university home; the core UI
    // and all its existing study scripts/styles are exactly preserved.
    const enabledHome=await read(join(site,"index.html"));
    assert.ok(enabledHome.includes(universityLoadingMarkup));
    const homeEntry=enabledHome.match(/\/account\/home-school-[a-f0-9]{16}\.js/)[0];
    assert.ok((await stat(join(site,homeEntry.slice(1)))).size>0);
    assert.ok(enabledHome.includes('<meta name="medstep-school-frame-revision" content="'+manifest.revision+'">'));
    assert.equal(enabledHome.replace(/\/account\/home-school-[a-f0-9]{16}\.js/,"/account/home.js?v=20261223-fast1").replace(universityLoadingMarkup,"").replace('<meta name="medstep-school-frame-revision" content="'+manifest.revision+'">',"").replace('<style id="medstepLoadingStyle">'+workspaceLoadingCss+'</style>',""),await read(join(disabled,"site","index.html")));
    for(const file of ["study/index.html","style.css","app.js","medstep-ai-engine.js"]){
      assert.equal(await read(join(site,file)),await read(join(disabled,"site",file)),"university asset changed: "+file);
    }
  }finally{for(const dir of [enabled,disabled])if(dir)await rm(dir,{recursive:true,force:true});}
});
