/* Pre-rendered, rigid articulated Nawa. A deterministic playback clock follows
   the *actual* active Pomodoro time; no Canvas, animated image or pixel warp. */
(() => {
  "use strict";
  const FPS=12, OPEN_FRAMES=39, WRITE_FRAMES=40, COLS=7, ROWS=6;
  const folder="/assets/focus-scenes/";
  const cache=new Map();
  const url=(kind,phase)=>folder+"rig-"+kind+"-"+phase+".webp";
  function load(kind,phase){
    const src=url(kind,phase);
    let entry=cache.get(src);
    if(!entry){
      entry={ready:false,failed:false,img:new Image()};
      cache.set(src,entry);
      entry.img.onload=()=>{entry.ready=true;reconcile();};
      entry.img.onerror=()=>{entry.failed=true;reconcile();};
      if("fetchPriority" in entry.img)entry.img.fetchPriority=phase==="intro"||phase==="idle"?"high":"auto";
      entry.img.src=src;
    }
    return entry;
  }
  let root,sceneFrame,classicFrame,request=0,lastKey="";
  let sessionToken=null,introPending=false,introOffset=0;
  const elapsed=state=>{
    if(!state||state.phase!=="focus"||!["running","paused"].includes(state.status))return 0;
    const total=Math.max(0,Number(state.planned)||0)*1000;
    const remaining=state.status==="running"
      ? Math.max(0,(Number(state.deadlineAt)||Number(state.resumedAt)+Number(state.remaining)*1000)-Date.now())
      : Math.max(0,Number(state.remainingMs??Number(state.remaining)*1000)||0);
    return Math.min(total,Math.max(0,total-remaining));
  };
  function pose(state,motion,kind){
    if(!state||state.phase!=="focus"||!["running","paused"].includes(state.status)){sessionToken=null;introPending=false;introOffset=0;return {stage:"idle",asset:"idle",frame:0};}
    const ms=elapsed(state),token=state.startedAt??state.deadlineAt;
    if(token!==sessionToken){
      sessionToken=token;introOffset=0;
      // On slow connections, do not silently skip the opening gesture if
      // Start was pressed before the first atlas was decoded. The timer itself
      // remains accurate; only the independent visual sequence waits.
      introPending=motion&&state.status==="running"&&ms<900&&!load(kind,"intro").ready;
    }
    if(!motion){introPending=false;return {stage:"still",asset:"still",frame:0};}
    if(introPending){
      const intro=load(kind,"intro");
      if(intro.failed)introPending=false;
      else if(!intro.ready||state.status==="paused")return {stage:"preparing",asset:"idle",frame:0};
      else {introPending=false;introOffset=ms;}
    }
    const ticks=Math.floor(Math.max(0,ms-introOffset)*FPS/1000);
    if(ticks<OPEN_FRAMES)return {stage:ticks<25?"opening":"grabbing",asset:"intro",frame:ticks};
    return {stage:"writing",asset:"loop",frame:(ticks-OPEN_FRAMES)%WRITE_FRAMES};
  }
  function show(kind,frame,selection){
    const p=selection;
    // The separate static pose is small and loads first. Keep it visible while
    // the requested atlas is decoded; never show a stretched or empty frame.
    const idle=load(kind,"idle");
    const requested=load(kind,p.asset);
    if(!idle.ready&&!requested.ready)return;
    root.dataset.rigReady="true";
    const asset=requested.ready?p.asset:"idle",index=requested.ready?p.frame:0;
    const tiled=asset==="intro"||asset==="loop";
    const key=kind+":"+asset+":"+index+":"+p.stage+":"+Number(frame===sceneFrame);
    if(key===lastKey)return;
    lastKey=key;
    frame.style.backgroundImage='url("'+url(kind,asset)+'")';
    frame.style.backgroundSize=tiled?(COLS*100)+"% "+(ROWS*100)+"%":"100% 100%";
    frame.style.backgroundPosition=tiled?(index%COLS/(COLS-1)*100)+"% "+(Math.floor(index/COLS)/(ROWS-1)*100)+"%":"0% 0%";
    frame.dataset.rigAsset=asset;
    frame.dataset.rigFrame=String(index);
    root.dataset.rigStage=p.stage;
  }
  function visible(){return root&&root.classList.contains("active")&&!document.hidden;}
  function tick(){
    request=0;
    if(!visible())return;
    const state=window.MedStepFocus?.getState();
    const motion=root.dataset.motion==="true",kind=root.dataset.background==="study"&&root.dataset.sceneLayout==="integrated"?"desk":"outdoor";
    const frame=root.dataset.sceneLayout==="integrated"?sceneFrame:classicFrame;
    // Decode both sequences while idle, so Start can immediately open the book.
    load(kind,"idle");load(kind,"still");
    if(motion){load(kind,"intro");load(kind,"loop");}
    show(kind,frame,pose(state,motion,kind));
    if(motion&&state?.phase==="focus"&&state.status==="running"&&root.dataset.optionsOpen!=="true")
      request=window.requestAnimationFrame(tick);
  }
  function reconcile(){
    if(!root)return;
    if(request)window.cancelAnimationFrame(request);
    request=0;
    if(!visible()||root.dataset.optionsOpen==="true")return;
    tick();
  }
  function init(){
    root=document.getElementById("focusView");
    sceneFrame=document.querySelector("#focusView .focus-scene-rig .focus-rig-frame");
    classicFrame=document.querySelector("#focusView .focus-classic-rig");
    if(!root||!sceneFrame||!classicFrame)return;
    const observer=new MutationObserver(reconcile);
    observer.observe(root,{attributes:true,attributeFilter:["class","data-background","data-scene-layout","data-motion","data-status","data-phase","data-options-open"]});
    document.addEventListener("visibilitychange",reconcile);
    reconcile();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
