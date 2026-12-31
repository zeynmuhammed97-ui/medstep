import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {routeKnowledgeMemory,knowledgeMemoryOperation,storeVerifiedMath,memoryPath,memoryInternalPath,memoryCapacity,memoryObjectName} from "./knowledge-memory-worker.mjs";
import {createSchoolKnowledge} from "../knowledge-engine.mjs";
import {knowledgeSnapshot,knowledgeVersion} from "../knowledge-catalog.mjs";
import {createStudentAccountClient} from "../student-account-client.mjs";
const BASE="https://medstep-staging.zeynmuhammed97.workers.dev"+memoryPath;
const INTERNAL="https://medstep-internal"+memoryInternalPath;
const p={type:"arithmetic",from:1,first:2,step:3,to:5};
const envBase={MEDSTEP_SCHOOL_STUDENT_ENABLED:"true",MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED:"true",MEDSTEP_SCHOOL_TEST_UID:"alice",MEDSTEP_SCHOOL_MEMORY_TEST_UIDS:'["bob"]'};
const req=(url=BASE,data=p,method="POST",origin)=>new Request(url,{method,headers:{"Authorization":"Bearer student-token","Cookie":"private","Content-Type":"application/json",...(origin?{Origin:origin}:{})},...(method==="POST"?{body:JSON.stringify(data)}:{})});
const readBody=async(r,type,limit)=>{
  if(r.headers.get("Content-Type")!==type)throw Object.assign(Error("type"),{status:415});
  const data=new Uint8Array(await r.arrayBuffer());if(data.length>limit)throw Object.assign(Error("size"),{status:413});return data;
};
function storage(path=":memory:"){
  const db=new DatabaseSync(path);
  return {sql:{exec:(statement,...params)=>{const rows=db.prepare(statement).all(...params);return {toArray:()=>rows};}},
    transactionSync:f=>{db.exec("BEGIN");try{const r=f();db.exec("COMMIT");return r;}catch(e){db.exec("ROLLBACK");throw e;}},
    close:()=>db.close()};
}
function environment(s){
  return {...envBase,MEDSTEP_LIBRARY:{getByName(name){
    assert.equal(name,memoryObjectName);
    return {fetch:async request=>{
      assert.equal(request.url,INTERNAL);assert.equal(request.headers.has("Authorization"),false);assert.equal(request.headers.has("Cookie"),false);
      const body=await request.clone().json();
      assert.deepEqual(Object.keys(body).sort(),body.type==="polynomial-operation"?["coefficients","operation","type"]:body.type==="rational-limit"?["denominator","numerator","point","side","type"]:body.operation==="sum"?["first","from","operation","step","to","type"]:["first","from","step","to","type"]);
      return knowledgeMemoryOperation(request,s,envBase,readBody);
    }};
  }}};
}
test("disabled, production, wrong origin, invalid method, unverified and unapproved account fail before storage",async()=>{
  let calls=0;
  const env={...envBase,MEDSTEP_LIBRARY:{getByName(){calls++;throw Error("unexpected");}}};
  assert.equal((await routeKnowledgeMemory(req(),{...env,MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED:"false"},async()=>"alice",readBody)).status,404);
  assert.equal((await routeKnowledgeMemory(req(BASE.replace("medstep-staging","medstep")),env,async()=>"alice",readBody)).status,404);
  assert.equal((await routeKnowledgeMemory(req(BASE,p,"GET"),env,async()=>"alice",readBody)).status,405);
  assert.equal((await routeKnowledgeMemory(req(BASE,p,"POST","https://other.example"),env,async()=>"alice",readBody)).status,403);
  assert.equal((await routeKnowledgeMemory(req(),env,async()=>"unknown",readBody)).status,403);
  assert.equal((await routeKnowledgeMemory(req(),env,async()=>{throw Object.assign(Error("unauthenticated"),{status:401});},readBody)).status,401);
  assert.equal((await routeKnowledgeMemory(req(),{...env,MEDSTEP_SCHOOL_MEMORY_TEST_UIDS:'["a","b","c"]'},async()=>"alice",readBody)).status,404);
  assert.equal(calls,0);
});
test("persistent SQLite survives closing the connection, independent clients and different approved test accounts",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"medstep-memory-"));
  const path=join(dir,"verified.sqlite");
  let s=storage(path);
  try{
    const createClient=(name,env)=>{
      const auth={currentUser:{emailVerified:true,getIdToken:async()=>"token-"+name}};
      return createStudentAccountClient(auth,(route,opts)=>routeKnowledgeMemory(new Request("https://medstep-staging.zeynmuhammed97.workers.dev"+route,opts),env,async()=>name,readBody));
    };
    let client=createClient("alice",environment(s));
    const a=createSchoolKnowledge(knowledgeSnapshot());
    const first=await a.askWithCentralMemory("عندي متتالية حسابية فيها u1=2، r=3، قديش u5؟",problem=>client.knowledgeMemory(problem));
    assert.equal(first.kind,"central-saved");assert.equal(first.value,"14");
    // Real on-disk SQLite file, not the Map or same database handle.
    s.close();s=storage(path);
    client=createClient("bob",environment(s));
    const b=createSchoolKnowledge(knowledgeSnapshot());
    const second=await b.askWithCentralMemory("متتالية حسابية: u₁=٢، r=٣، احسب u₅",problem=>client.knowledgeMemory(problem));
    assert.equal(second.kind,"central-hit");assert.equal(second.value,"14");
    assert.equal(second.key,first.key);
    assert.match(second.text,/ذاكرة نُوى المركزية/);
    const rows=s.sql.exec("SELECT * FROM school_verified_math").toArray();
    assert.equal(rows.length,1);
    assert.deepEqual(Object.keys(rows[0]),["id","version","math_key","value"]);
    assert.doesNotMatch(JSON.stringify(rows),/alice|bob|student-token|عندي|متتالية/);
    assert.equal((await b.askWithCentralMemory("متتالية حسابية: u1=2، r=-3، احسب u5",problem=>client.knowledgeMemory(problem))).kind,"central-saved");
    assert.equal(s.sql.exec("SELECT COUNT(*) AS n FROM school_verified_math").toArray()[0].n,2);
    const sum=await b.askWithCentralMemory("متتالية حسابية: u1=2، r=3، احسب مجموع الحدود من u1 إلى u5",problem=>client.knowledgeMemory(problem));
    assert.equal(sum.kind,"central-saved");assert.equal(sum.value,"40");assert.notEqual(sum.key,first.key);
    s.close();s=storage(path);
    const other=createClient("alice",environment(s));
    const hit=await a.askWithCentralMemory("عندي متتالية حسابية فيها u₁=٢، r=٣، قديش مجموع الحدود من u₁ إلى u₅",problem=>other.knowledgeMemory(problem));
    assert.equal(hit.kind,"central-hit");assert.equal(hit.value,"40");assert.equal(hit.key,sum.key);
    assert.equal(s.sql.exec("SELECT COUNT(*) AS n FROM school_verified_math").toArray()[0].n,3);
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});
test("never accept client answers, raw prompt, UID, invalid arithmetic or arbitrary internal output",async()=>{
  const s=storage(),env=environment(s);
  try{
    for(const bad of [{...p,operation:"term"},{...p,operation:"sum",uid:"alice"},{...p,value:"999"},{...p,raw:"private"},{...p,uid:"alice"},{...p,to:0},{...p,step:101},{...p,first:2.5},{...p,from:-1},{...p,from:"1"},{...p,type:"__proto__"},null,[]]){
      assert.equal((await routeKnowledgeMemory(req(BASE,bad),env,async()=>"alice",readBody)).status,400);
    }
    const faulty={...env,MEDSTEP_LIBRARY:{getByName(){return{fetch:async()=>Response.json({key:"invented",value:"99",source:"central-hit",text:"untrusted"})};}}};
    assert.equal((await routeKnowledgeMemory(req(),faulty,async()=>"alice",readBody)).status,503);
    assert.equal(s.sql.exec("SELECT name FROM sqlite_master WHERE type='table'").toArray().length,0);
  }finally{s.close();}
});
test("corrupt values repaired, obsolete version rows removed, duplicate writes yield one record",async()=>{
  const s=storage();
  try{
    const a=storeVerifiedMath(s,p);assert.equal(a.source,"central-saved");
    assert.equal(storeVerifiedMath(s,p).source,"central-hit");
    s.sql.exec("UPDATE school_verified_math SET value=? WHERE math_key=?","999",a.key);
    s.sql.exec("INSERT INTO school_verified_math(version,math_key,value) VALUES(?,?,?)","old","old:math","123");
    const corrected=storeVerifiedMath(s,p);
    assert.equal(corrected.source,"central-saved");assert.equal(corrected.value,"14");
    assert.deepEqual(s.sql.exec("SELECT version,math_key,value FROM school_verified_math").toArray().map(x=>({...x})),[{version:knowledgeVersion,math_key:a.key,value:"14"}]);
    const other=storeVerifiedMath(s,{...p,type:"geometric",step:-2});assert.equal(other.value,"32");
    assert.equal(storeVerifiedMath(s,{...p,type:"geometric",step:0,to:1}).value,"2");
  }finally{s.close();}
});
test("bounded cache retains at most 2048 entries and evicts oldest deterministically",()=>{
  const s=storage();try{
    const first=storeVerifiedMath(s,{...p,first:0});
    for(let i=1;i<=memoryCapacity;i++)storeVerifiedMath(s,{...p,first:i});
    assert.equal(s.sql.exec("SELECT COUNT(*) AS n FROM school_verified_math").toArray()[0].n,memoryCapacity);
    assert.equal(s.sql.exec("SELECT value FROM school_verified_math WHERE math_key=?",first.key).toArray().length,0);
    assert.equal(storeVerifiedMath(s,{...p,first:0}).source,"central-saved");
  }finally{s.close();}
});
test("concurrent requests are idempotent and SQLite failure is not reported as saved",async()=>{
  const s=storage(),env=environment(s);
  try{
    const responses=await Promise.all([routeKnowledgeMemory(req(),env,async()=>"alice",readBody),routeKnowledgeMemory(req(),env,async()=>"bob",readBody)]);
    const results=await Promise.all(responses.map(r=>r.json()));
    assert.deepEqual(results.map(x=>x.source).sort(),["central-hit","central-saved"]);
    assert.equal(s.sql.exec("SELECT COUNT(*) AS n FROM school_verified_math").toArray()[0].n,1);
    const unavailable={transactionSync(){throw Error("db unavailable");}};
    assert.equal((await knowledgeMemoryOperation(req(INTERNAL),unavailable,envBase,readBody)).status,503);
  }finally{s.close();}
});
test("unknown free-text never reaches central transport; storage error has explicitly local fallback",async()=>{
  let sends=0;
  const engine=createSchoolKnowledge(knowledgeSnapshot());
  const fail=async()=>{sends++;throw Error("db unavailable");};
  assert.equal((await engine.askWithCentralMemory("شو يعني الهندسية",fail)).kind,"draft-knowledge");
  assert.equal((await engine.askWithCentralMemory("عندي سؤال مختلف",fail)).kind,"unavailable");
  assert.equal(sends,0);
  const result=await engine.askWithCentralMemory("متتالية حسابية: u1=2، r=3، احسب u5",fail);
  assert.equal(sends,1);assert.equal(result.value,"14");assert.equal(result.centralUnavailable,true);assert.match(result.text,/تعذّر تأكيد التخزين المركزي/);
  assert.notEqual(result.kind,"central-saved");
});
test("memory-only second tester cannot open primary student's account ledger",async()=>{
  const {routeSchoolStudent}=await import("./student-account-worker.mjs");
  let opened=0;
  const env={...envBase,MEDSTEP_LIBRARY:{getByName(){opened++;throw Error("unexpected");}}};
  const r=await routeSchoolStudent(new Request("https://medstep-staging.zeynmuhammed97.workers.dev/api/student/school/state"),env,async()=>"bob",readBody);
  assert.equal(r.status,403);assert.equal(opened,0);
});

test("rational limits persist across separate database connections and users; only canonical parameters leave client",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"medstep-limits-")),path=join(dir,"memory.sqlite");
  let s=storage(path),calls=0;
  const clientFor=name=>createStudentAccountClient({currentUser:{emailVerified:true,getIdToken:async()=>"token-"+name}},(route,options)=>{
    calls++;return routeKnowledgeMemory(new Request("https://medstep-staging.zeynmuhammed97.workers.dev"+route,options),environment(s),async()=>name,readBody);
  });
  const a=createSchoolKnowledge(knowledgeSnapshot()),b=createSchoolKnowledge(knowledgeSnapshot());
  const alice=clientFor("alice"),bob=clientFor("bob");
  try{
    const first=await a.askWithCentralMemory("احسب نهاية (3x^2+1)/(2x^2-1) عند +∞",p=>alice.knowledgeMemory(p));
    assert.equal(first.kind,"central-saved");assert.equal(first.value,"3/2");
    s.close();s=storage(path);
    const second=await b.askWithCentralMemory("طيب قديش نهاية (1+3x²)/(2x²−1) عند اللانهاية؟",p=>bob.knowledgeMemory(p));
    assert.equal(second.kind,"central-hit");assert.equal(second.key,first.key);
    const check=await b.askWithCentralMemory("صحح حلي: درجة البسط=2؛ النهاية=1.5",p=>bob.knowledgeMemory(p));
    assert.equal(check.kind,"step-review");assert.equal(calls,2);
    assert.deepEqual(check.items.map(i=>i.status),["correct","correct"]);
    const left=await b.askWithCentralMemory("احسب نهاية 1/x عند 0 من اليسار",p=>bob.knowledgeMemory(p));
    const right=await b.askWithCentralMemory("احسب نهاية 1/x عند 0 من اليمين",p=>bob.knowledgeMemory(p));
    const both=await b.askWithCentralMemory("احسب نهاية 1/x عند 0",p=>bob.knowledgeMemory(p));
    assert.deepEqual([left.value,right.value,both.value],["-∞","+∞","no-two-sided-limit"]);
    assert.equal(new Set([left.key,right.key,both.key]).size,3);
    const rows=s.sql.exec("SELECT math_key,value FROM school_verified_math").toArray();
    assert.equal(rows.length,4);assert.doesNotMatch(JSON.stringify(rows),/alice|bob|token|صحح|احسب/);
    const canon=b.prepareProblem("احسب نهاية 1/x عند 0");
    for(const bad of [{...canon,side:"bad"},{...canon,numerator:[1,0]},{...canon,denominator:[0]},{...canon,student:"test"}]){
      assert.equal((await routeKnowledgeMemory(req(BASE,bad),environment(s),async()=>"alice",readBody)).status,400);
    }
  }finally{s.close();rmSync(dir,{recursive:true,force:true});}
});

test("bounded polynomial operations are independently calculated and stored without student prompts",async()=>{
  const s=storage(),env=environment(s);
  try{
    for(const [operation,coefficients,value] of [["linear",[-12,3],"4"],["derivative",[1,-2,3],'["-2","6"]'],["antiderivative",[0,1,3],'["0","0","1/2","1"]']]){
      const p={type:"polynomial-operation",operation,coefficients};
      const first=await routeKnowledgeMemory(req(BASE,p),env,async()=>"alice",readBody);
      assert.equal(first.status,200);const a=await first.json();assert.equal(a.value,value);assert.equal(a.source,"central-saved");
      const second=await routeKnowledgeMemory(req(BASE,p),env,async()=>"bob",readBody);
      const b=await second.json();assert.equal(b.value,value);assert.equal(b.source,"central-hit");assert.equal(a.key,b.key);
      assert.equal((await routeKnowledgeMemory(req(BASE,{...p,answer:"untrusted"}),env,async()=>"alice",readBody)).status,400);
    }
    assert.equal(s.sql.exec("SELECT COUNT(*) AS n FROM school_verified_math").toArray()[0].n,3);
  }finally{s.close();}
});
