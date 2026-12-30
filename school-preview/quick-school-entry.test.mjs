import test from "node:test";
import assert from "node:assert/strict";
import {prepareQuickSchoolEntry} from "./quick-school-entry.mjs";
import {originalPilotOrigin} from "./original-school-pilot.mjs";
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture({denial=false}={}){
  let clock=100,checks=0,frames=0,opened=0,opts=null,path=null;
  const user={emailVerified:true,uid:"synthetic"},auth={currentUser:user};
  const doc={createElement:()=>({content:{}}),head:{querySelectorAll:()=>[],append(){}},body:{replaceChildren(){},removeAttribute(){}},documentElement:{style:{}}};
  const win={location:{origin:originalPilotOrigin},history:{pushState(_state,_text,value){path=value;}},addEventListener(){}};
  const quick=prepareQuickSchoolEntry({auth,user,doc,win,features:{},now:()=>clock,client:{state:async()=>{checks++;if(denial)throw Object.assign(Error("denied"),{status:403});return {enrolled:true,profile:{private:"sentinel"}};}},
    loadFrame:async(_fetch,_progress,_signal,token,options)=>{frames++;assert.equal(token,undefined);assert.equal(options.staticOnly,true);return "static frame";},
    connect:options=>{opened++;opts=options;return {close(){}};}});
  return {quick,auth,user,get counts(){return {checks,frames,opened,path};},get opts(){return opts;},advance:ms=>clock+=ms};
}
test("chooser prewarms authorized state and static frame but never mounts before the click",async()=>{
  const f=fixture();await tick();
  assert.deepEqual(f.counts,{checks:1,frames:1,opened:0,path:null});
  f.quick.open(125);
  assert.equal(f.counts.path,"/school-original-preview/");assert.equal(f.opts.auth,f.auth);
  assert.equal(f.opts.entryStartedAt,125);assert.equal(f.opts.authMilliseconds,0);
  assert.deepEqual(await f.opts.client.state(),{enrolled:true});
  assert.equal(f.counts.checks,1);assert.equal(await f.opts.preparedFrame.promise,"static frame");
  await f.opts.client.state();assert.equal(f.counts.checks,2,"retry requires a fresh server read");
  f.quick.abandon();
});
test("expired approval, denied enrollment and changed identity never bypass current server authorization",async()=>{
  const expired=fixture();await tick();expired.advance(4001);expired.quick.open();
  await expired.opts.client.state();assert.equal(expired.counts.checks,2);expired.quick.abandon();
  const denied=fixture({denial:true});await tick();denied.quick.open();await assert.rejects(denied.opts.client.state(),{status:403});assert.equal(denied.counts.checks,1);denied.quick.abandon();
  const switched=fixture();await tick();switched.auth.currentUser=null;
  assert.throws(()=>switched.quick.open(),/eligibility changed/);assert.equal(switched.counts.opened,0);switched.quick.abandon();
});
