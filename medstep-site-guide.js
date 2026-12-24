/* MedStep AI mascot — one identity and one assistant home. */
(function(){
  "use strict";
  function startBlinking(mascot){
    if(!mascot)return;
    const timers=new Set();
    const later=(callback,delay)=>{
      const id=window.setTimeout(()=>{timers.delete(id);callback();},delay);
      timers.add(id);
      return id;
    };
    const clearTimers=()=>{timers.forEach(id=>window.clearTimeout(id));timers.clear();};
    const closeBlink=()=>{if(mascot.isConnected)mascot.classList.remove("medstep-mascot-blinking");};
    const blink=()=>{
      if(document.hidden||!mascot.isConnected)return;
      mascot.classList.add("medstep-mascot-blinking");
      later(closeBlink,190);
      if(Math.random()<0.2)later(()=>{if(!document.hidden&&mascot.isConnected){mascot.classList.add("medstep-mascot-blinking");later(closeBlink,190);}},270);
      later(blink,3000+Math.random()*2600);
    };
    later(blink,1800+Math.random()*1800);
    document.addEventListener("visibilitychange",()=>{
      clearTimers();closeBlink();
      if(!document.hidden)later(blink,900+Math.random()*1200);
    });
  }
  const pageLabels={homeView:"الرئيسية",lecturesView:"المحاضرات",statsView:"الإحصائيات",cardsView:"البطاقات",quizzesView:"الاختبارات",focusView:"التركيز",plannerView:"مخطط الدراسة",translatorView:"المترجم الطبي",settingsView:"الإعدادات"};
  let hintTimer=0;
  function activePageId(){
    return document.querySelector(".app-view.active")?.id||"homeView";
  }
  function hideHint(){
    const hint=document.getElementById("medstepNuwaHint");
    if(hint)hint.hidden=true;
    if(hintTimer)window.clearTimeout(hintTimer);
    hintTimer=0;
  }
  function showHintForPage(pageId){
    const hint=document.getElementById("medstepNuwaHint");
    if(!hint)return;
    const key="medstep_nuwa_hint_seen_"+pageId;
    try{
      if(window.sessionStorage.getItem(key)==="1")return;
      window.sessionStorage.setItem(key,"1");
    }catch(error){}
    hideHint();
    hint.hidden=false;
    hint.classList.remove("is-visible");
    void hint.offsetWidth;
    hint.classList.add("is-visible");
    hintTimer=window.setTimeout(hideHint,5600);
  }
  function openPageGuide(){
    hideHint();
    if(typeof window.openMedStepAI!=="function")return;
    window.openMedStepAI();
  }
  // The button's CSS clip-path is the visible image. The layout calculation
  // uses its narrow on-screen silhouette, never the old full-size rectangle.
  function avoidControls(root,mascot){
    let queued=0,lastLift=-1,lastHidden=false;
    const controlSelector='button:not([disabled]),a[href],input:not([type="hidden"]):not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[role="button"],[contenteditable="true"],[tabindex]:not([tabindex="-1"])';
    const surfaces='dialog,[role="dialog"],.app-view,.study-drawer,.drawer-backdrop,.main-navigation,.focus-mini-panel,[class*="sheet"],[class*="modal"]';
    function apply(lift,hidden){
      if(lift!==lastLift){root.style.setProperty("--nawa-lift",lift+"px");lastLift=lift;}
      if(hidden!==lastHidden){root.dataset.nawaNoSpace=String(hidden);lastHidden=hidden;}
      if(lift||hidden)hideHint();
    }
    function layout(){
      queued=0;
      if(!root.offsetWidth||!root.offsetHeight||document.hidden){apply(0,false);return;}
      const width=root.offsetWidth,height=root.offsetHeight,base=root.offsetTop;
      const safeTop=Math.max(4,Math.round(window.visualViewport?.offsetTop||0)+4);
      const viewportBottom=(window.visualViewport?.offsetTop||0)+(window.visualViewport?.height||window.innerHeight);
      // At the existing crop, only roughly the left 35% of the guide wrapper
      // contains the actual character. Include a few pixels for the idle motion.
      const right=Math.ceil(width*.355)+5;
      const blocks=[];
      for(const el of document.querySelectorAll(controlSelector)){
        if(root.contains(el)||el.closest('[hidden],[inert],[aria-hidden="true"]'))continue;
        const rect=el.getBoundingClientRect();
        if(rect.width<=0||rect.height<=0||rect.right<=0||rect.left>=right||rect.bottom<=safeTop||rect.top>=viewportBottom)continue;
        const style=getComputedStyle(el);if(style.visibility==="hidden"||style.display==="none"||style.pointerEvents==="none")continue;
        // Ignore controls underneath a separate open overlay. Strip the guide
        // from the hit stack so a button directly beneath it is still detected.
        const x=Math.max(0,Math.min(right-1,rect.left+Math.max(1,Math.min(rect.width/2,right-rect.left-1))));
        const y=Math.max(safeTop,Math.min(viewportBottom-1,(rect.top+rect.bottom)/2));
        const hit=document.elementsFromPoint(x,y).find(node=>!root.contains(node));
        if(hit&&!el.contains(hit)&&hit!==el)continue;
        blocks.push({top:rect.top-4,bottom:rect.bottom+4});
      }
      const topOffset=height*.085;
      const maxLift=Math.max(0,Math.floor(base+topOffset-safeTop));
      // Prefer the original location. Only move up if the visible character
      // would cover a control; settle at the first free vertical interval.
      let lift=Math.max(0,Math.ceil(base+height-viewportBottom+4));
      for(let guard=0;guard<blocks.length+2;guard++){
        const top=base+topOffset-lift,bottom=base+height-lift;
        const overlaps=blocks.filter(b=>top<b.bottom&&bottom>b.top);
        if(!overlaps.length&&lift<=maxLift){apply(lift,false);return;}
        if(!overlaps.length||lift>maxLift)break;
        const next=Math.ceil(base+height-Math.min(...overlaps.map(b=>b.top)));
        lift=Math.max(lift+1,next);
      }
      // Very small dialogs can occupy the entire edge. Temporarily hide Nawa
      // there so that no control is blocked; closing the dialog restores it.
      apply(0,true);
    }
    function schedule(){
      if(queued)return;
      queued=window.requestAnimationFrame(layout);
    }
    if(typeof MutationObserver==="function"){
      new MutationObserver(changes=>{
        if(changes.some(change=>{
          const el=change.target;
          if(root.contains(el))return false;
          if(change.type==="childList")return [...change.addedNodes,...change.removedNodes].some(node=>node.nodeType===1);
          return el===document.body||el===document.documentElement||el.matches?.(surfaces)||el.matches?.(controlSelector);
        }))schedule();
      }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["class","hidden","open","aria-hidden","aria-expanded","style","inert","disabled"]});
    }
    for(const type of ["scroll","toggle","close","transitionend","animationend"])document.addEventListener(type,schedule,true);
    document.addEventListener("visibilitychange",schedule);
    window.addEventListener("resize",schedule,{passive:true});
    window.visualViewport?.addEventListener("resize",schedule,{passive:true});
    window.visualViewport?.addEventListener("scroll",schedule,{passive:true});
    if(typeof ResizeObserver==="function")new ResizeObserver(schedule).observe(document.body);
    schedule();
    return schedule;
  }
  function init(){
    const mascot=document.getElementById("medstepGuideToggle");
    const close=document.getElementById("medstepNuwaHintClose");
    const root=document.getElementById("medstepSiteGuide");
    if(!mascot)return;
    startBlinking(mascot);
    const reposition=root?avoidControls(root,mascot):()=>{};
    mascot.addEventListener("click",openPageGuide);
    close?.addEventListener("click",event=>{event.stopPropagation();hideHint();});
    window.medStepNuwaOnPageChange=function(viewName){
      const pageId=(viewName||"home")+"View";
      reposition();
      window.setTimeout(()=>{if(root?.dataset.nawaNoSpace!=="true"&&!parseFloat(root?.style.getPropertyValue("--nawa-lift")||"0"))showHintForPage(pageId);},650);
    };
    window.setTimeout(()=>{if(root?.dataset.nawaNoSpace!=="true"&&!parseFloat(root?.style.getPropertyValue("--nawa-lift")||"0"))showHintForPage(activePageId());},1100);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();

