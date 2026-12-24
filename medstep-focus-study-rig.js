/* MedStep focus companion: live, independently transformed photographic
   skeletal layers. Neck/head/eyes, upper arm, elbow/forearm, wrist/hand and
   pencil are distinct parts. Timer time drives the reusable pose solver. */
(() => {
  "use strict";
  const R=window.MedStepNawaJoints;if(!R)return;
  const VERSION="20261223-joints-v12",folder="/assets/focus-scenes/";
  const PREP_SECONDS=2.25,FPS=30,HEAD_COLS=13,HEAD_ROWS=10,PAGE_COLS=8,PAGE_ROWS=6;
  const cache=new Map();
  const url=(kind,asset)=>folder+"joint-nawa-"+kind+"-"+asset+".webp?v="+VERSION;
  let root,sceneFrame,classicFrame,request=0,lastKey="",token=null,offset=0,pending=false;
  function load(kind,asset){
    const src=url(kind,asset);let item=cache.get(src);
    if(!item){
      item={ready:false,failed:false,img:new Image()};cache.set(src,item);
      item.img.onload=()=>{item.ready=true;reconcile()};
      item.img.onerror=()=>{item.failed=true;reconcile()};
      item.img.src=src;
    }
    return item;
  }
  const elapsed=state=>{
    if(!state||state.phase!=="focus"||!["running","paused"].includes(state.status))return 0;
    const total=Math.max(0,Number(state.planned)||0)*1000;
    const remaining=state.status==="running"
      ? Math.max(0,(Number(state.deadlineAt)||Number(state.resumedAt)+Number(state.remaining)*1000)-Date.now())
      : Math.max(0,Number(state.remainingMs??Number(state.remaining)*1000)||0);
    return Math.min(total,Math.max(0,total-remaining))/1000;
  };
  function ready(kind){const items=["parts","head","page"].map(a=>load(kind,a));return items.every(a=>a.ready);}
  function selection(state,motion,kind){
    if(!state||state.phase!=="focus"||!["running","paused"].includes(state.status)){
      token=null;offset=0;pending=false;return {stage:"idle",asset:"idle",t:0};
    }
    const t=elapsed(state),id=state.startedAt??state.deadlineAt;
    if(id!==token){token=id;offset=0;pending=motion&&t<.9&&!ready(kind);}
    if(!motion){pending=false;return {stage:"still",asset:"still",t:0};}
    if(pending){
      if(!ready(kind)||state.status==="paused")return {stage:"idle",asset:"idle",t:0};
      pending=false;offset=t;
    }
    const sec=Math.floor(Math.max(0,t-offset)*FPS)/FPS;
    return sec<PREP_SECONDS?{stage:"preparing",asset:"intro",t:sec}:{stage:"writing",asset:"loop",t:sec-PREP_SECONDS};
  }
  function build(frame,kind){
    const s=R.scenes[kind],old=frame.querySelector(".nawa-joint-group");if(old)old.remove();
    const group=document.createElement("div");group.className="nawa-joint-group";
    for(const [i,name] of R.parts.entries()){
      const el=document.createElement("div");el.className="nawa-part nawa-body-part";el.dataset.nawaPart=name;
      el.style.backgroundImage='url("'+url(kind,"parts")+'")';
      el.style.backgroundSize=(R.parts.length*100)+"% 100%";
      el.style.backgroundPosition=(i/(R.parts.length-1)*100)+"% 0%";group.append(el);
      if(i===0){
        // Cache each row in notebook coordinates, below the sheet and both hands.
        const ns="http://www.w3.org/2000/svg",ink=document.createElementNS(ns,"svg");
        ink.setAttribute("viewBox","0 0 "+s.crop[2]+" "+s.crop[3]);
        ink.setAttribute("preserveAspectRatio","none");ink.setAttribute("aria-hidden","true");
        ink.style.cssText="position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
        group.inkRows=[];
        for(let row=0;row<R.LINES;row++){
          const path=document.createElementNS(ns,"path"),points=[];
          for(let j=0;j<=96;j++){
            const t=(row+.78*j/96)*R.LINE_SECONDS;
            const tip=R.pose(kind,t).tip;
            points.push(tip.map(v=>v.toFixed(2)).join(" "));
          }
          path.setAttribute("fill","none");path.setAttribute("stroke","#493728");
          path.setAttribute("stroke-width",kind==="classic"?"1.1":".82");
          path.setAttribute("stroke-linecap","round");ink.append(path);
          group.inkRows.push({path,points});
        }
        group.append(ink);
        const page=document.createElement("div");page.className="nawa-part nawa-body-part";page.dataset.nawaPart="notebookPage";
        page.style.backgroundImage='url("'+url(kind,"page")+'")';page.style.backgroundSize=(PAGE_COLS*100)+"% "+(PAGE_ROWS*100)+"%";
        page.style.visibility="hidden";group.append(page);
      }
    }
    const [, ,w,h]=s.crop,[x,y,hw,hh]=s.headBox;
    for(const name of ["head","eyes"]){
      const el=document.createElement("div");el.className="nawa-part nawa-face-part";el.dataset.nawaPart=name;
      el.style.left=x/w*100+"%";el.style.top=y/h*100+"%";el.style.width=hw/w*100+"%";el.style.height=hh/h*100+"%";
      el.style.backgroundImage='url("'+url(kind,"head")+'")';
      el.style.backgroundSize=(HEAD_COLS*100)+"% "+(HEAD_ROWS*100)+"%";group.append(el);
    }
    frame.append(group);frame.dataset.rigKind=kind;frame.style.backgroundImage="none";
    return group;
  }
  function render(frame,kind,p){
    // Preserve the complete old scene or classic static artwork until both
    // new atlases are decoded. Never put the previous scene's limbs on a new one.
    let group=frame.querySelector(".nawa-joint-group");
    if(frame.dataset.rigKind!==kind&&group){group.remove();group=null;}
    if(!ready(kind)){
      frame.style.backgroundImage=kind==="classic"?'url("/assets/focus-scenes/photo-nawa-idle.webp")':"none";
      root.dataset.rigReady="false";return;
    }
    if(!group||frame.dataset.rigKind!==kind){group=build(frame,kind);lastKey="";}
    root.dataset.rigReady="true";
    const key=kind+":"+p.stage+":"+p.t;if(key===lastKey)return;lastKey=key;
    const pose=R.pose(kind,p.t,p.stage),[, ,w,h]=pose.bind.crop;
    for(const [name,bone] of Object.entries(pose.bones)){
      const el=group.querySelector('[data-nawa-part="'+name+'"]'),[ox,oy]=bone.origin,[dx,dy]=bone.translation;
      el.style.transformOrigin=(ox/w*100)+"% "+(oy/h*100)+"%";
      el.style.transform="translate("+dx/w*100+"%,"+dy/h*100+"%) rotate("+bone.angle+"rad)";
    }
    const page=group.querySelector('[data-nawa-part="notebookPage"]'),pageProgress=pose.pageProgress||0;
    R.inkRows(p.t,p.stage).forEach(({fraction,fade},i)=>{
      const {path,points}=group.inkRows[i];
      if(!fraction||!fade){path.removeAttribute("d");return;}
      const trace=points.slice(0,1+Math.floor(fraction*96));
      if(fraction<1)trace.push(pose.tip.join(" "));
      path.setAttribute("d","M"+trace.join(" L"));path.style.opacity=String(.8*fade);
    });
    const pageIndex=Math.round(pageProgress*(PAGE_COLS*PAGE_ROWS-1));
    page.style.visibility=pageProgress>0?"visible":"hidden";
    page.style.backgroundPosition=((pageIndex%PAGE_COLS)/(PAGE_COLS-1)*100)+"% "+(Math.floor(pageIndex/PAGE_COLS)/(PAGE_ROWS-1)*100)+"%";
    frame.dataset.nawaPage=String(pageProgress);
    const pitch=Math.max(0,Math.min(12,Math.round(pose.pitch/2.5))),yaw=Math.max(0,Math.min(4,Math.round((pose.yaw+4)/2)));
    for(const [i,name] of ["head","eyes"].entries()){
      const el=group.querySelector('[data-nawa-part="'+name+'"]');
      el.style.backgroundPosition=(pitch/(HEAD_COLS-1)*100)+"% "+((yaw+i*5)/(HEAD_ROWS-1)*100)+"%";
    }
    frame.dataset.rigAsset=p.asset;frame.dataset.rigFrame=String(Math.floor(p.t*FPS));
    frame.dataset.nawaLine=String(pose.line);frame.dataset.nawaPenContact=String(pose.contact);
    root.dataset.rigStage=p.stage;
  }
  // 0..29 open the notebook once. 30..111 write and turn to a clean sheet.
  let live,loading=false,unavailable=false,releaseTimer=0,lastDraw=0;
  function script(file){
    return new Promise((ok,fail)=>{
      const tag=document.createElement("script");tag.onload=ok;tag.onerror=fail;
      tag.src="/"+file+".js?v=focusfinal";document.head.append(tag);
    });
  }
  function loadLive(){
    if(loading||unavailable||live)return;
    loading=true;
    (async()=>{
      if(!window.THREE)await script("three-studio");
      if(!window.createNawaLive)await script("nawa-live");
      if(!visible()||root.dataset.background!=="studio")return;
      live=window.createNawaLive(root.querySelector(".nawa-studio"));
      const instance=live;
      root.querySelector(".nawa-studio canvas").addEventListener("webglcontextlost",()=>{
        if(live!==instance)return; unavailable=true;root.dataset.live="false";live=null;instance.dispose();delete root.querySelector(".studio-pose").dataset.frame;reconcile();
      },{once:true});
    })().catch(()=>{unavailable=true;}).finally(()=>{loading=false;reconcile()});
  }
  const studioCache=new Map();
  function sheet(i){
    if(studioCache.has(i))return studioCache.get(i);
    const img=new Image();studioCache.set(i,img);
    img.onload=reconcile;
    img.onerror=()=>{
      if(studioCache.get(i)!==img)return;
      if(!img.retried){img.retried=true;img.src=folder+"nawa-studio-"+i+".webp?retry=1";return;}
      if(root.dataset.background==="studio")root.dataset.studioError="true";
    };
    img.src=folder+"nawa-studio-"+i+".webp";
    return img;
  }
  function studio(state,motion){
    const el=root.querySelector(".studio-pose");
    const active=state?.phase==="focus"&&["running","paused"].includes(state.status);
    const seconds=elapsed(state),count=Math.floor(seconds*15);
    const remaining=active?Math.max(0,state.planned-seconds):0;
    const closing=active&&motion&&remaining<2&&seconds>=2;
    const frame=!active?0:!motion?43:closing?Math.floor(remaining*15):count<30?count:30+(count-30)%82;
    root.dataset.rigStage=!active?"idle":!motion?"still":closing?"closing":count<30?"preparing":"writing";
    if(!live)loadLive();
    if(live){
      try{
        root.dataset.live="true";
        live.draw(seconds,active,motion,state?.status==="paused",remaining,Number(root.dataset.plantProgress)||0);
        root.dataset.rigReady="true";el.dataset.frame=String(frame);
        return;
      }catch(error){live.dispose();live=null;unavailable=true;root.dataset.live="false";delete el.dataset.frame;}
    }
    if(loading&&!unavailable){return;}
    if(!frame){
      el.style.backgroundImage="none";el.dataset.frame="0";root.dataset.rigReady="true";
      if(motion)sheet(0);
      return;
    }
    const index=Math.floor(frame/16),img=sheet(index),next=closing?0:index===6?1:index+1;
    if(motion&&state.status==="running")sheet(next);
    if(motion&&remaining<5&&remaining>=2) {sheet(0);sheet(1);}
    if(!img.complete||!img.naturalWidth)return;
    if(el.dataset.frame!==String(frame)){
      el.style.backgroundImage='url("'+img.src+'")';
      el.style.backgroundPosition=(frame%4*100/3)+"% "+(Math.floor(frame%16/4)*100/3)+"%";
      el.dataset.frame=String(frame);
    }
    root.dataset.rigReady="true";
    for(const i of studioCache.keys())if(i!==index&&i!==next&&!(remaining<5&&i<2))studioCache.delete(i);
  }
  function visible(){return root&&root.classList.contains("active")&&!document.hidden;}
  function tick(timestamp){
    request=0;if(!visible()||root.dataset.optionsOpen==="true")return;
    // Cap expensive geometry and shadow updates, particularly on phones.
    // The timer still uses its real absolute deadline.
    const interval=innerWidth<850?1000/24:1000/30;
    if(Number.isFinite(timestamp)&&lastDraw&&timestamp-lastDraw<interval-3){
      request=requestAnimationFrame(tick);return;
    }
    lastDraw=Number.isFinite(timestamp)?timestamp:0;
    const state=window.MedStepFocus?.getState(),motion=root.dataset.motion==="true";
    const kind=root.dataset.sceneLayout==="integrated"?root.dataset.background:"classic",frame=kind==="classic"?classicFrame:sceneFrame;
    if(kind==="studio")studio(state,motion);
    else {
      if(live){live.dispose();live=null;root.dataset.live="false";}
      if(studioCache.size){
        studioCache.clear();
        const el=root.querySelector(".studio-pose");el.style.backgroundImage="none";delete el.dataset.frame;
      }
      ready(kind);render(frame,kind,selection(state,motion,kind));
    }
    if(motion&&state?.phase==="focus"&&state.status==="running"&&root.dataset.optionsOpen!=="true")request=requestAnimationFrame(tick);
  }
  function reconcile(){
    if(!root)return;if(request)cancelAnimationFrame(request);request=0;
    if(!visible()){
      if(live&&!releaseTimer)releaseTimer=setTimeout(()=>{
        releaseTimer=0;if(visible()||!live)return;
        const old=live;live=null;root.dataset.live="false";old.dispose();
        delete root.querySelector(".studio-pose").dataset.frame;
      },45000);
      return;
    }
    if(releaseTimer){clearTimeout(releaseTimer);releaseTimer=0;}
    if(root.dataset.optionsOpen==="true")return;
    lastDraw=0;tick();
  }
  function init(){
    root=document.getElementById("focusView");sceneFrame=root?.querySelector(".focus-scene-rig .focus-rig-frame");classicFrame=root?.querySelector(".focus-classic-rig");
    if(!root||!sceneFrame||!classicFrame)return;
    new MutationObserver(reconcile).observe(root,{attributes:true,attributeFilter:["class","data-background","data-scene-layout","data-motion","data-status","data-phase","data-options-open"]});
    window.addEventListener("resize",reconcile);document.addEventListener("visibilitychange",reconcile);reconcile();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
