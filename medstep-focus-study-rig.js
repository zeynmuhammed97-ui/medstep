/* Each scenic setting uses its own integrated photographic pose and local
   face/wrist/pen animation. Classic backgrounds use the four study key poses.
   Furniture and backdrop remain static; frames follow actual timer time. */
(() => {
  "use strict";
  const FPS=12, OPEN_FRAMES=36, WRITE_FRAMES=36, COLS=6, ROWS=6;
  const folder="/assets/focus-scenes/";
  const cache=new Map();
  const VERSION="20261223-integrated-v7";
  const url=(kind,phase)=>folder+(kind==="classic"?"photo-nawa-":"scene-nawa-"+kind+"-")+phase+".webp?v="+VERSION;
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
    if(ticks<OPEN_FRAMES)return {stage:ticks<16?"opening":"grabbing",asset:"intro",frame:ticks};
    return {stage:"writing",asset:"loop",frame:(ticks-OPEN_FRAMES)%WRITE_FRAMES};
  }
  function show(kind,frame,selection){
    const p=selection;
    // The separate static pose is small and loads first. Keep it visible while
    // the requested atlas is decoded; never show a stretched or empty frame.
    const integrated=kind!=="classic";
    if(frame.dataset.rigKind!==kind){
      frame.dataset.rigKind=kind;frame.style.backgroundImage="none";
      const previous=frame.querySelector(".focus-rig-upper");if(previous)previous.hidden=true;
      lastKey="";
    }
    const idle=load(kind,"idle");
    const requested=load(kind,p.asset),base=integrated?null:load(kind,"base");
    if(!idle.ready&&!requested.ready)return;
    root.dataset.rigReady="true";
    const moving=p.asset==="intro"||p.asset==="loop";
    const available=requested.ready&&(!moving||integrated||base.ready);
    const asset=available?p.asset:"idle",index=available?p.frame:0;
    const tiled=asset==="intro"||asset==="loop";
    const key=kind+":"+asset+":"+index+":"+p.stage+":"+Number(frame===sceneFrame);
    if(key===lastKey)return;
    lastKey=key;
    // The bottom of the chair and desk is a fixed layer. Only the upper
    // registered sprite changes, so furniture never jitters between frames.
    let upper=frame.querySelector(".focus-rig-upper");
    if(!upper){upper=document.createElement("div");upper.className="focus-rig-upper";frame.append(upper);}
    frame.style.backgroundImage=tiled&&integrated?"none":'url("'+url(kind,tiled?"base":asset)+'")';
    frame.style.backgroundSize="100% 100%";
    frame.style.backgroundPosition="0% 0%";
    upper.hidden=!tiled;
    if(tiled){
      upper.style.backgroundImage='url("'+url(kind,asset)+'")';
      upper.style.backgroundSize=(COLS*100)+"% "+(ROWS*100)+"%";
      upper.style.backgroundPosition=(index%COLS/(COLS-1)*100)+"% "+(Math.floor(index/COLS)/(ROWS-1)*100)+"%";
    }
    frame.dataset.rigAsset=asset;
    frame.dataset.rigFrame=String(index);
    root.dataset.rigStage=p.stage;
  }
  function visible(){return root&&root.classList.contains("active")&&!document.hidden;}
  function tick(){
    request=0;
    if(!visible())return;
    const state=window.MedStepFocus?.getState();
    const motion=root.dataset.motion==="true",kind=root.dataset.sceneLayout==="integrated"?root.dataset.background:"classic";
    const frame=root.dataset.sceneLayout==="integrated"?sceneFrame:classicFrame;
    // Decode both sequences while idle, so Start can immediately open the book.
    load(kind,"idle");load(kind,"still");if(kind==="classic")load(kind,"base");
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
