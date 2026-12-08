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
    const pageId=activePageId();
    const pageName=pageLabels[pageId]||"هذه الصفحة";
    if(typeof window.openMedStepAI!=="function")return;
    window.openMedStepAI();
    if(typeof window.setMedStepAIMode==="function")window.setMedStepAIMode("guide");
    const input=document.getElementById("medstepAIQuestion");
    if(input){
      input.value="اشرح لي وظيفة صفحة "+pageName+"، وما الذي أستطيع فعله فيها، وكيف أستخدم أهم الأدوات الموجودة فيها. اجعل الشرح مختصراً وعملياً.";
      if(typeof window.medStepAISearchLecture==="function")window.medStepAISearchLecture("");
    }
  }
  function init(){
    const mascot=document.getElementById("medstepGuideToggle");
    const hint=document.getElementById("medstepNuwaHint");
    const close=document.getElementById("medstepNuwaHintClose");
    if(!mascot)return;
    startBlinking(mascot);
    mascot.addEventListener("click",openPageGuide);
    close?.addEventListener("click",event=>{event.stopPropagation();hideHint();});
    hint?.addEventListener("click",event=>{if(event.target!==close)openPageGuide();});
    window.medStepNuwaOnPageChange=function(viewName){
      const pageId=(viewName||"home")+"View";
      window.setTimeout(()=>showHintForPage(pageId),650);
    };
    window.setTimeout(()=>showHintForPage(activePageId()),1100);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
