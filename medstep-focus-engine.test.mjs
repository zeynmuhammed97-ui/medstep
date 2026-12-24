import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const source=readFileSync(new URL("./medstep-focus-engine.js",import.meta.url),"utf8");
function setup({reducedMotion=false, accountUid}={}){
  let now=1_800_000_000_000, nextId=0, alerts=0, notifications=0;
  const scheduled=new Map(), stored=new Map(), arc={style:{}}, progress={style:{}};
  class FakeDate extends Date { static now(){return now;} }
  stored.set("medstep_focus_settings_v1",JSON.stringify({focusMinutes:1,shortBreakMinutes:1,longBreakMinutes:2,cycleCount:4,sound:false}));
  function classes(...names){
    const values=new Set(names);
    return {contains:n=>values.has(n),toggle(n,on){if(on)values.add(n);else values.delete(n);return on;}};
  }
  const root={dataset:{},classList:classes("active"),scrollTop:0},label={textContent:""};
  const button={setAttribute(k,v){this[k]=v;},innerHTML:""};
  const document={readyState:"loading",hidden:false,fullscreenElement:null,body:{classList:classes()},documentElement:{classList:classes()},dialogOpen:false,getElementById(id){return id==="focusArcProgress"?arc:id==="focusProgressBar"?progress:id==="focusView"?root:id==="focusBackgroundName"?label:id==="focusFullscreenButton"?button:null;},querySelector(selector){return selector.startsWith("dialog[open]")&&this.dialogOpen?{}:null;},addEventListener(){}};
  const window={matchMedia:()=>({matches:reducedMotion}),medStepConfirm:async()=>true,medStepAlert(){alerts++;}};
  const sent=[]; if(accountUid){window.MedStepStudyPreview={uid:accountUid,saveFocusSession: row=>{sent.push(row);return true;}};stored.set("medstep_focus_settings_v1:"+accountUid,stored.get("medstep_focus_settings_v1"));}
  const ctx={window,document,Date:FakeDate,localStorage:{getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,v)},setTimeout(fn,ms){const id=++nextId;scheduled.set(id,{fn,at:now+ms});return id;},clearTimeout(id){scheduled.delete(id);},setInterval(){throw new Error("Polling interval must not be used");},clearInterval(){},Notification:{permission:"granted"},showMedStepNotification:async()=>{notifications++;}};
  window.Notification=ctx.Notification;
  vm.runInNewContext(source.replace("  window.MedStepFocus={","  window.__focusTest={startPhase,pause,resume,startTicker,finish,completeIfDue,handleAction,currentTime,toggleFullscreen,onFullscreenChange,onFocusViewChange,onFocusEscape};\n  window.MedStepFocus={"),ctx);
  function advance(ms,throttle=false){
    const target=now+ms;
    if(throttle){now=target;for(const [id,item] of [...scheduled])if(item.at<=now){scheduled.delete(id);item.fn();}return;}
    while(true){let due=[...scheduled].sort((a,b)=>a[1].at-b[1].at).find(([,item])=>item.at<=target);if(!due)break;now=due[1].at;scheduled.delete(due[0]);due[1].fn();}
    now=target;
  }
  return {sent,api:window.__focusTest,focus:window.MedStepFocus,advance,arc,progress,root,label,button,document,scheduled,stored,get alerts(){return alerts;},get notifications(){return notifications;}};
}
test("countdown follows real deadlines, including a throttled/background tab",()=>{
  const t=setup();
  t.api.startPhase("focus");
  assert.equal(t.api.currentTime(),60);
  t.advance(11000);
  assert.equal(t.api.currentTime(),49);
  assert.ok(Number(t.arc.style.strokeDashoffset)>0);
  t.api.pause();
  t.advance(10000);
  assert.equal(t.api.currentTime(),49);
  assert.equal(t.focus.getState().status,"paused");
  t.api.resume();
  t.document.hidden=true;
  t.api.startTicker();
  assert.equal(t.scheduled.size,1);
  t.advance(60000,true);
  assert.equal(t.focus.getState().status,"awaiting");
  assert.equal(t.api.currentTime(),0);
  assert.ok(Math.abs(Number(t.arc.style.strokeDashoffset)-2*Math.PI*108)<.001);
  assert.equal(t.arc.style.opacity,"0");
  assert.equal(t.notifications,1);
  assert.equal(t.alerts,0);
  assert.equal(t.scheduled.size,0);
});
test("ending a session twice concurrently records it once; break transition records focus once",async()=>{
  const t=setup();
  t.api.startPhase("focus");t.advance(15000);
  await Promise.all([t.api.finish(),t.api.finish()]);
  assert.equal(t.focus.getState().status,"completed");
  assert.equal(t.focus.getSessions().length,1);
  assert.equal(t.focus.getSessions()[0].actualSeconds,15);
  await t.api.finish();
  assert.equal(t.focus.getSessions().length,1);
  t.api.startPhase("focus");t.advance(60000);
  t.api.handleAction("start-break",{dataset:{value:"shortBreak"}});
  assert.equal(t.focus.getState().phase,"shortBreak");
  assert.equal(t.focus.getSessions().length,2);
  assert.equal(t.focus.getSessions()[1].status,"completed");
});

test("wallpaper choice is saved without altering the active timer, and arbitrary URLs are rejected",()=>{
  const t=setup();
  t.api.startPhase("focus");t.advance(4000);
  const before=t.focus.getState();
  assert.equal(t.focus.setBackground("study"),"study");
  assert.equal(t.root.dataset.background,"study");
  assert.equal(t.stored.get("medstep_focus_background"),"study");
  assert.equal(t.label.textContent,"غرفة الدراسة والمطر");
  assert.equal(JSON.stringify(t.focus.getState()),JSON.stringify(before));
  assert.equal(t.focus.setBackground("https://example.invalid/image"),"mountains");
  assert.equal(t.root.dataset.background,"mountains");
  t.focus.setBackground("coast",{fromAccount:true});
  assert.equal(t.stored.get("medstep_focus_background"),"coast");
});

test("CSS immersive mode works when native fullscreen is unavailable and Escape respects dialogs",async()=>{
  const t=setup();
  t.document.documentElement.requestFullscreen=async()=>{throw Error("unsupported");};
  t.api.startPhase("focus");
  t.advance(5000);
  await t.api.toggleFullscreen();
  assert.equal(t.root.classList.contains("focus-expanded"),true);
  assert.equal(t.document.body.classList.contains("focus-immersive"),true);
  assert.equal(t.document.documentElement.classList.contains("focus-immersive"),true);
  assert.equal(t.button["aria-pressed"],"true");
  t.document.dialogOpen=true;
  t.api.onFocusEscape({key:"Escape",preventDefault(){}});
  assert.equal(t.root.classList.contains("focus-expanded"),true);
  t.document.dialogOpen=false;
  t.api.onFocusEscape({key:"Escape",preventDefault(){}});
  assert.equal(t.root.classList.contains("focus-expanded"),false);
  assert.equal(t.document.body.classList.contains("focus-immersive"),false);
  assert.equal(t.document.documentElement.classList.contains("focus-immersive"),false);
  assert.equal(t.api.currentTime(),55);
  assert.equal(t.focus.getState().status,"running");
});

test("native exit and navigation restore the app chrome; delayed native entry cannot strand the app",async()=>{
  const t=setup(),doc=t.document,html=doc.documentElement;
  html.requestFullscreen=async()=>{doc.fullscreenElement=html;t.api.onFullscreenChange();};
  doc.exitFullscreen=async()=>{doc.fullscreenElement=null;t.api.onFullscreenChange();};
  await t.api.toggleFullscreen();
  assert.equal(doc.fullscreenElement,html);
  doc.fullscreenElement=null;t.api.onFullscreenChange();
  assert.equal(t.button["aria-pressed"],"false");
  assert.equal(doc.body.classList.contains("focus-immersive"),false);
  await t.api.toggleFullscreen();
  t.root.classList.toggle("active",false);
  t.api.onFocusViewChange();
  await Promise.resolve();await Promise.resolve();
  assert.equal(doc.fullscreenElement,null);
  assert.equal(t.root.classList.contains("focus-expanded"),false);
  t.root.classList.toggle("active",true);
  let grant;
  html.requestFullscreen=()=>new Promise(resolve=>{grant=()=>{doc.fullscreenElement=html;t.api.onFullscreenChange();resolve();};});
  const pending=t.api.toggleFullscreen();
  await t.api.toggleFullscreen();
  grant();await pending;
  assert.equal(doc.fullscreenElement,null);
  assert.equal(t.button["aria-pressed"],"false");
});

test("Nawa changes poses only during real study time and plant growth does not count pause or break", async()=>{
  const t=setup();
  t.api.startPhase("focus");
  assert.equal(t.root.dataset.pose,"reading");
  assert.equal(t.root.dataset.plantStage,"0");
  t.advance(20000);
  assert.equal(t.root.dataset.pose,"writing");
  t.api.pause();
  const pausedPose=t.root.dataset.pose;
  t.advance(120000);
  assert.equal(t.root.dataset.pose,pausedPose);
  t.api.resume();
  t.advance(40000);
  assert.equal(t.root.dataset.pose,"rest");
  t.api.handleAction("start-break",{dataset:{value:"shortBreak"}});
  assert.equal(t.root.dataset.pose,"rest");
  assert.equal(t.root.dataset.plantStage,"0");
  t.advance(60000);
  t.api.handleAction("next-focus",{});
  assert.equal(t.root.dataset.pose,"reading");
  for(let cycle=0;cycle<4;cycle++){
    t.advance(60000);
    await t.api.finish();
    if(cycle<3)t.api.handleAction("start",{});
  }
  assert.equal(t.root.dataset.plantStage,"1","after five minutes of actual recorded focus");
  assert.equal(t.focus.getSessions().filter(s=>s.phase==="focus").reduce((sum,s)=>sum+s.actualSeconds,0),300);
});

test("system reduced motion keeps Nawa in a static reading pose",()=>{
  const t=setup({reducedMotion:true});
  t.api.startPhase("focus");
  t.advance(20000);
  assert.equal(t.root.dataset.pose,"reading");
  assert.equal(t.root.dataset.motion,"false");
});

test("the document cannot overwrite the fixed SVG timer dash with a legacy observer",()=>{
  const html=readFileSync(new URL("./index.html",import.meta.url),"utf8");
  assert.match(html,/<circle id="focusArcProgress"[^>]+r="108"[^>]+stroke-dasharray="678\.5840131753953 678\.5840131753953"/);
  assert.doesNotMatch(html,/setAttribute\(['"]stroke-dasharray['"]/);
});

test("circular countdown starts full, shrinks proportionally, freezes and empties",()=>{
  const t=setup(),length=2*Math.PI*108;
  t.api.startPhase("focus");
  assert.equal(Number(t.arc.style.strokeDashoffset),0);
  t.advance(15020);
  const quarter=Number(t.arc.style.strokeDashoffset);
  assert.ok(Math.abs(quarter-length*.25)<.2);
  t.api.pause();
  const paused=t.arc.style.strokeDashoffset;
  t.advance(9000);
  assert.equal(t.arc.style.strokeDashoffset,paused);
  t.api.resume();
  t.advance(15020);
  assert.ok(Math.abs(Number(t.arc.style.strokeDashoffset)-length*.5)<.6);
  t.advance(30000);
  assert.ok(Math.abs(Number(t.arc.style.strokeDashoffset)-length)<.001);
  assert.equal(t.arc.style.opacity,"0");
  t.api.startPhase("focus");
  assert.equal(Number(t.arc.style.strokeDashoffset),0);
  assert.equal(t.arc.style.opacity,"1");
});

test("the completed phase is saved at its deadline even before choosing a break",()=>{
  const t=setup();
  t.api.startPhase("focus");t.advance(60000,true);
  assert.equal(t.focus.getState().status,"awaiting");
  assert.equal(t.focus.getSessions().length,1);
  assert.equal(t.focus.getSessions()[0].actualSeconds,60);
  assert.equal(t.root.dataset.plantProgress,"0.04");
  assert.equal(t.focus.getStats().today.seconds,60);
  assert.equal(t.focus.getStats().weeklyCompleted,1);
  t.advance(180000,true);
  t.api.handleAction("start-break",{dataset:{value:"shortBreak"}});
  assert.equal(t.focus.getSessions().length,1);
  t.advance(60000);
  assert.equal(t.focus.getSessions().length,2);
  assert.equal(t.focus.getStats().weeklySeconds,60);
  assert.equal(t.root.dataset.plantProgress,"0.04");
});

test("plant grows during actual focus, freezes on pause, and preserves earned progress after completion",async()=>{
  const t=setup();t.api.startPhase("focus");t.advance(15030);
  const growing=Number(t.root.dataset.plantProgress);
  assert.ok(growing>0&&growing<.04);
  t.api.pause();t.advance(200000);
  assert.equal(Number(t.root.dataset.plantProgress),growing);
  await t.api.finish();
  assert.equal(t.focus.getStats().today.seconds,15);
  assert.equal(t.focus.getStats().weeklyCompleted,0);
  assert.equal(Number(t.root.dataset.plantProgress),15/1500);
});

test("verified account focus history and running timer are isolated and remote sessions are deduplicated",async()=>{
  const t=setup({accountUid:"student-a"});
  t.api.startPhase("focus");t.advance(12000);await t.api.finish();
  assert.equal(t.sent.length,1);assert.equal(t.sent[0].actualSeconds,12);
  assert.equal(t.stored.has("medstep_focus_sessions_v1"),false);
  assert.equal(t.stored.has("medstep_focus_sessions_v1:student-a"),true);
  const local=t.sent[0];const remote={...local,id:"focus_remote",actualSeconds:30};
  t.focus.syncSessions([local,remote]);t.focus.syncSessions([local,remote]);
  assert.equal(t.focus.getSessions().length,2);
});
