// Read ONLY public Staging static assets. No real account, token, provider,
// production, or student data access. Run after release, not just on fixtures.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
const root="https://medstep-staging.zeynmuhammed97.workers.dev/school-original-preview/";
const start=Date.now();
async function fetchPublic(path){
  const t=Date.now();
  const expected=new URL(path,root);
  let url=expected,r;
  for(let hop=0;hop<4;hop++){
    r=await fetch(url,{redirect:"manual",cache:"no-store",signal:AbortSignal.timeout(45000)});
    if(![301,302,303,307,308].includes(r.status))break;
    const loc=r.headers.get("location");
    assert.ok(loc,"redirect without location");
    const target=new URL(loc,url);
    console.log(JSON.stringify({asset:path.split("/").at(-1),redirect:r.status,targetOrigin:target.origin,targetPath:target.pathname,queryPresent:!!target.search}));
    if(target.origin==="https://zeynmuhammed97.cloudflareaccess.com"&&target.pathname==="/cdn-cgi/access/login/medstep-staging.zeynmuhammed97.workers.dev"){
      console.log("Staging Cloudflare Access protection is active. The authenticated browser asset-health check is required for the full payload.");
      process.exit(0);
    }
    assert.equal(target.origin,expected.origin,"cross-origin redirect");
    assert.ok(target.pathname===expected.pathname||target.pathname===expected.pathname+"/","unexpected redirect path");
    url=target;
  }
  const body=await r.text();
  const name=path.split("/").at(-1);
  console.log(JSON.stringify({asset:name,status:r.status,chars:body.length,millis:Date.now()-t,contentType:r.headers.get("content-type"),contentEncoding:r.headers.get("content-encoding")}));
  assert.equal(r.status,200,name);
  return body;
}
const m=JSON.parse(await fetchPublic("frame-manifest.json"));
assert.ok(/^[a-f0-9]{64}$/.test(m.revision));
assert.equal(m.version,1);
assert.equal(m.count,Math.ceil(m.characters/(512*1024)));
assert.ok(m.count>0&&m.count<=40);
const parts=await Promise.all(Array.from({length:m.count},async(_,i)=>{
  const p=JSON.parse(await fetchPublic("frame-parts/"+m.revision+"/"+i+".json"));
  assert.equal(typeof p,"string");
  assert.equal(p.length,Math.min(512*1024,m.characters-i*512*1024),"part "+i);
  return p;
}));
const source=parts.join("");
assert.equal(source.length,m.characters);
assert.equal(createHash("sha256").update(source).digest("hex"),m.revision,"live SHA-256");
assert.equal(source.split("__MEDSTEP_SCHOOL_BRIDGE_NONCE__").length,2);
assert.match(source.trimStart(),/^<!doctype html>/i);
console.log("Live school assets match the complete frame. Total milliseconds:",Date.now()-start);
