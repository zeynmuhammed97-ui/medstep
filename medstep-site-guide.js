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
  function init(){
    const mascot=document.getElementById("medstepGuideToggle");
    if(!mascot)return;
    startBlinking(mascot);
    mascot.addEventListener("click",()=>{
      if(typeof window.openMedStepAI==="function")window.openMedStepAI();
    });
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
