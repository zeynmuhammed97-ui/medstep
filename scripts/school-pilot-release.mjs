// Explicit, isolated release path; never runs from the no-deploy preflight.
// Keep actual tester IDs in the private environment, not in source or output.
import {readFile,writeFile,access,rm} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {dirname,join} from "node:path";
import {pathToFileURL} from "node:url";
import {schoolPreviewSettings} from "../auth-preview/school-preview-settings.mjs";

export const stagingOrigin="https://medstep-staging.zeynmuhammed97.workers.dev";
const OFF=Object.freeze({
  MEDSTEP_SCHOOL_STUDENT_ENABLED:"false",
  MEDSTEP_SCHOOL_TEST_UID:"school-preview-disabled",
  MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED:"false",
  MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED:"false",
  MEDSTEP_SCHOOL_MEMORY_TEST_UIDS:"[]",
  MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED:"false",
  MEDSTEP_SCHOOL_TUTOR_AI_ENABLED:"false"
});

export function schoolReleaseSettings(base,{mode,testerUid,openMath=false}={}){
  if(!base||typeof base!=="object"||Array.isArray(base)||base.origin!==stagingOrigin||
    base.firebase?.projectId==="medstep-production"||!base.library||
    typeof base.library.publisherUid!=="string"||!base.library.publisherUid||
    !/^[A-Za-z0-9_-]{1,128}$/.test(base.library.publisherUid)||
    !["enable","disable"].includes(mode)||typeof openMath!=="boolean"||
    (mode==="disable"&&openMath))throw Error("School release requires the exact existing Staging configuration.");
  const settings={...base};
  delete settings.schoolPreview; // never reuse previous enrollment settings unintentionally
  if(mode==="enable"){
    if(typeof testerUid!=="string"||testerUid===base.library.publisherUid||testerUid===OFF.MEDSTEP_SCHOOL_TEST_UID)
      throw Error("Provide a separate approved school test account UID.");
    settings.schoolPreview={enabled:true,testerUid,originalInterfaceEnabled:true,knowledgeMemoryEnabled:true,openMathAIEnabled:openMath};
    schoolPreviewSettings(settings.schoolPreview,{libraryEnabled:true});
  }
  return settings;
}

// Explicit false values override stale, previously enabled variables when
// Wrangler preserves unrelated existing vars. No cleanup of student/library data.
export function schoolReleaseConfig(generated,settings){
  if(generated?.name!=="medstep-staging"||generated?.main!=="./library-worker.mjs"||
    generated?.vars?.MEDSTEP_FIREBASE_PROJECT_ID!==settings.firebase?.projectId||
    generated?.vars?.MEDSTEP_PUBLISHER_UID!==settings.library?.publisherUid||
    generated?.vars?.MEDSTEP_FIREBASE_WEB_KEY!==settings.firebase?.apiKey||
    generated?.assets?.directory!=="./site"||!generated.assets.binding||
    generated?.ai?.binding!=="AI"||generated?.services||generated?.routes||
    generated?.workers_dev!==true||generated?.preview_urls!==false||
    !generated?.durable_objects?.bindings?.some(b=>b.name==="MEDSTEP_LIBRARY"&&b.class_name==="StagingLibrary"))
      throw Error("Generated Worker does not match the expected Staging service.");
  const schoolVars=schoolPreviewSettings(settings.schoolPreview,{libraryEnabled:true})??{};
  // Refuse a mismatched build, rather than activating APIs without the right UI.
  for(const [key,value] of Object.entries(OFF)){
    const expected=schoolVars[key];
    if(generated.vars[key]!==expected&&(expected!==undefined||generated.vars[key]!==value))throw Error("School build flags do not match the requested release.");
  }
  return {...generated,vars:{...generated.vars,...OFF,...schoolVars}};
}

export function releaseArguments(argv,env){
  const modes=argv.filter(a=>a==="--enable"||a==="--disable");
  if(modes.length!==1||new Set(argv).size!==argv.length||
    argv.some(a=>!["--enable","--disable","--open-math-ai","--prepare-only"].includes(a)))
    throw Error("Choose exactly --enable or --disable; optional --prepare-only, --open-math-ai.");
  const mode=modes[0].slice(2),openMath=argv.includes("--open-math-ai"),prepareOnly=argv.includes("--prepare-only");
  if(!prepareOnly&&env.MEDSTEP_SCHOOL_DEPLOY_CONFIRM!==("medstep-staging:"+mode))
    throw Error("Explicit Staging release confirmation is required.");
  if(!prepareOnly&&!env.MEDSTEP_DOCUMENT_DEPS)
    throw Error("Prepare the existing pinned university PDF/OCR assets before deploying.");
  if(mode==="disable"&&openMath)throw Error("Disabling the school pilot cannot enable AI.");
  return {mode,openMath,prepareOnly};
}

async function release(){
  const options=releaseArguments(process.argv.slice(2),process.env);
  let settings;
  try{settings=schoolReleaseSettings(JSON.parse(process.env.MEDSTEP_STAGING_CONFIG??""),{...options,testerUid:process.env.MEDSTEP_SCHOOL_TEST_UID});}
  catch{throw Error("Private Staging configuration or separate tester UID is missing or invalid.");}
  const {buildStaging}=await import("../auth-preview/build-staging.mjs");
  const path=await buildStaging(settings),output=dirname(path);
  try{
    const config=schoolReleaseConfig(JSON.parse(await readFile(path,"utf8")),settings);
    const schoolDirs=["school-preview","school-original-preview"].map(name=>join(output,"site",name));
    const present=await Promise.all(schoolDirs.map(f=>access(f).then(()=>true,()=>false)));
    if(present.some(p=>p!==(options.mode==="enable")))throw Error("School asset presence does not match release mode.");
    await writeFile(path,JSON.stringify(config,null,2)+"\n");
    if(options.prepareOnly){console.log("School Staging configuration verified; no deployment performed.");return;}
    if(!(await readFile(join(output,"site","index.html"),"utf8")).includes("data-document-ocr"))
      throw Error("University document tools are missing from the release.");
    for(const file of ["load.mjs","pdf.mjs","pdf.worker.mjs","ocr/models/ara.traineddata","ocr/models/eng.traineddata"])
      await access(join(output,"site","study","document",file));
    const args=["--yes","wrangler@4.173.1","deploy","--config",path,"--name","medstep-staging","--keep-vars",
      "--message","MedStep school pilot "+options.mode];
    // Never print the config or the designated UID, even if Wrangler includes it.
    const result=spawnSync("npx",args,{encoding:"utf8",maxBuffer:8*1024*1024});
    const confidential=[settings.schoolPreview?.testerUid,settings.library?.publisherUid,settings.firebase?.apiKey].filter(Boolean);
    const redact=output=>confidential.reduce((s,v)=>s.split(v).join("[redacted]"),String(output??""));
    if(result.stdout)process.stdout.write(redact(result.stdout));
    if(result.stderr)process.stderr.write(redact(result.stderr));
    if(result.error||result.status!==0)throw Error("Staging deploy did not complete successfully.");
  }finally{await rm(output,{recursive:true,force:true});}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  release().catch(error=>{console.error(error.message);process.exitCode=1;});
}
