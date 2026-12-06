(function(){
  "use strict";
  const button=document.getElementById("medstepGuideToggle");
  if(!button) return;
  if(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let timer=null;
  function blink(){
    if(document.hidden || !button.isConnected) return;
    button.classList.add("medstep-mascot-blinking");
    window.setTimeout(function(){
      button.classList.remove("medstep-mascot-blinking");
    },150);
    // Occasionally add a quick second blink.
    if(Math.random()<0.22){
      window.setTimeout(function(){
        if(!document.hidden) {
          button.classList.add("medstep-mascot-blinking");
          window.setTimeout(function(){button.classList.remove("medstep-mascot-blinking");},150);
        }
      },260);
    }
  }
  function schedule(){
    if(timer) window.clearTimeout(timer);
    timer=window.setTimeout(function(){
      blink();
      schedule();
    },3800+Math.random()*2600);
  }
  document.addEventListener("visibilitychange",function(){
    if(document.hidden){
      if(timer) window.clearTimeout(timer);
      timer=null;
      button.classList.remove("medstep-mascot-blinking");
    } else schedule();
  });
  schedule();
})();