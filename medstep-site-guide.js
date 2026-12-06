/* MedStep site-wide guide — contextual navigation helper (no external AI calls). */
(function(){
  "use strict";
  const guides={
    home:{title:"مرشد MedStep",subtitle:"مساعدك في بداية الدراسة",message:"أهلاً بك! أستطيع إرشادك إلى أدوات MedStep. ابدأ بمراجعة بطاقاتك أو افتح مكتبة المحاضرات، ويمكنك الانتقال إلى قائد الذكاء الاصطناعي للمساعدة في محتوى المحاضرات.",actions:[{label:"ابدأ مراجعة البطاقات",primary:true,run:()=>{window.showAppView?.("home");document.querySelector(".home-primary-action")?.click();}},{label:"مكتبة المحاضرات",run:()=>window.showAppView?.("lectures")},{label:"افتح MedStep AI",primary:true,run:()=>window.openMedStepAI?.()},{label:"مخطط الدراسة",run:()=>window.showAppView?.("planner")}]},
    lectures:{title:"مرشد مكتبة المحاضرات",subtitle:"تنظيم ملفاتك الدراسية",message:"من هنا يمكنك إضافة محاضراتك وتنظيمها حسب المادة وفتح قارئ PDF. لتحليل محتوى محاضرة أو فهرستها، افتح MedStep AI واختر المحاضرة من مكتبتك.",actions:[{label:"افتح MedStep AI",primary:true,run:()=>window.openMedStepAI?.()},{label:"البطاقات",run:()=>window.showAppView?.("cards")}]},
    cards:{title:"مرشد البطاقات",subtitle:"إنشاء ومراجعة البطاقات",message:"هذه الصفحة مخصصة لإنشاء بطاقات السؤال والجواب وتنظيمها ومراجعتها. إذا أردت البدء بالمحاضرة قبل إنشاء البطاقات، يمكنك فتح مكتبة المحاضرات أو MedStep AI.",actions:[{label:"مكتبة المحاضرات",run:()=>window.showAppView?.("lectures")},{label:"ابدأ المراجعة",primary:true,run:()=>{window.showAppView?.("home");document.querySelector(".home-primary-action")?.click();}}]},
    quizzes:{title:"مرشد الاختبارات",subtitle:"إعداد الاختبار ومراجعته",message:"من قسم الاختبارات يمكنك إعداد اختبار ذكي أو يدوي ومراجعة الاختبارات المحفوظة. جهّز محاضرتك أولاً في MedStep AI إذا احتجت إلى استخراج النص وفهرسته.",actions:[{label:"افتح MedStep AI",primary:true,run:()=>window.openMedStepAI?.()},{label:"مكتبة المحاضرات",run:()=>window.showAppView?.("lectures")}]},
    focus:{title:"مرشد التركيز",subtitle:"جلسات الدراسة والاستراحة",message:"استخدم مؤقت التركيز لتنظيم جلسات الدراسة. يمكنك ضبط مدد التركيز والاستراحات من إعداداته، وربط الجلسة بمادة أو محاضرة.",actions:[{label:"مخطط الدراسة",run:()=>window.showAppView?.("planner")},{label:"الرئيسية",run:()=>window.showAppView?.("home")}]},
    planner:{title:"مرشد مخطط الدراسة",subtitle:"تنظيم خطتك ومهامك",message:"أنشئ خطة دراسة، وزّع المحاضرات على الأيام، وتابع إنجاز المهام والجلسات. يمكنك تشغيل مؤقت التركيز من المهمة المرتبطة به.",actions:[{label:"مؤقت التركيز",run:()=>window.showAppView?.("focus")},{label:"مكتبة المحاضرات",run:()=>window.showAppView?.("lectures")}]},
    stats:{title:"مرشد الإحصائيات",subtitle:"قراءة تقدمك الدراسي",message:"تعرض هذه الصفحة مؤشرات نشاطك وتقدمك في MedStep. استخدمها لمتابعة الاتجاه العام، ثم عد إلى مخطط الدراسة لتعديل مهامك عند الحاجة.",actions:[{label:"مخطط الدراسة",run:()=>window.showAppView?.("planner")},{label:"الرئيسية",run:()=>window.showAppView?.("home")}]},
    settings:{title:"مرشد الإعدادات",subtitle:"تخصيص تجربة MedStep",message:"من الإعدادات يمكنك تغيير المظهر والقراءة وتفضيلات الدراسة وإدارة النسخ الاحتياطية. احتفظ بنسخة احتياطية دورية من بياناتك.",actions:[{label:"العودة للرئيسية",run:()=>window.showAppView?.("home")},{label:"افتح MedStep AI",primary:true,run:()=>window.openMedStepAI?.()}]}
  };
  const $=id=>document.getElementById(id);
  function activeView(){const view=document.querySelector(".app-view.active");if(!view)return "home";return ({homeView:"home",lecturesView:"lectures",cardsView:"cards",quizzesView:"quizzes",focusView:"focus",plannerView:"planner",statsView:"stats",settingsView:"settings"})[view.id]||"home";}
  function render(){const guide=guides[activeView()]||guides.home;$("medstepGuideTitle").textContent=guide.title;$("medstepGuideSubtitle").textContent=guide.subtitle;$("medstepGuideMessage").textContent=guide.message;const host=$("medstepGuideActions");host.replaceChildren();guide.actions.forEach(action=>{const button=document.createElement("button");button.type="button";button.textContent=action.label;if(action.primary)button.className="primary";button.addEventListener("click",()=>{close();action.run();});host.appendChild(button);});}
  function open(){render();$("medstepGuidePanel").hidden=false;$("medstepGuideToggle").setAttribute("aria-expanded","true");}
  function close(){$("medstepGuidePanel").hidden=true;$("medstepGuideToggle").setAttribute("aria-expanded","false");}
  function startBlinking(){
    const mascot=$("medstepGuideToggle");
    if(!mascot)return;

    // This is the only active blink scheduler for the site mascot.
    const timers=new Set();
    const later=(callback,delay)=>{
      const id=window.setTimeout(()=>{
        timers.delete(id);
        callback();
      },delay);
      timers.add(id);
      return id;
    };
    const clearTimers=()=>{
      timers.forEach(id=>window.clearTimeout(id));
      timers.clear();
    };
    const closeBlink=()=>{
      if(mascot.isConnected)mascot.classList.remove("medstep-mascot-blinking");
    };
    const blink=()=>{
      if(document.hidden||!mascot.isConnected)return;
      mascot.classList.add("medstep-mascot-blinking");
      later(closeBlink,190);
      if(Math.random()<0.2){
        later(()=>{
          if(document.hidden||!mascot.isConnected)return;
          mascot.classList.add("medstep-mascot-blinking");
          later(closeBlink,190);
        },270);
      }
      later(blink,3000+Math.random()*2600);
    };

    later(blink,1800+Math.random()*1800);
    document.addEventListener("visibilitychange",()=>{
      clearTimers();
      closeBlink();
      if(!document.hidden)later(blink,900+Math.random()*1200);
    });
  }
  function init(){if(!$('medstepSiteGuide'))return;startBlinking();$("medstepGuideToggle").addEventListener("click",()=>$("medstepGuidePanel").hidden?open():close());$("medstepGuideClose").addEventListener("click",close);document.addEventListener("keydown",event=>{if(event.key==="Escape")close();});const observer=new MutationObserver(()=>{if(!$('medstepGuidePanel').hidden)render();});document.querySelectorAll(".app-view").forEach(node=>observer.observe(node,{attributes:true,attributeFilter:["class"]}));}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
