/* MedStep Smart Planner — task management and study sessions */
(() => {
  "use strict";
  const account = window.MedStepStudyPreview;
  const KEY = "medstep_smart_planner_v1";
  const TIMER_KEY = "medstep_smart_timer_v1";
  let timer = account ? null : loadTimer();
  let interval = null;
  let lastRenderedPlan = "";
  const $ = id => document.getElementById(id);
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function plans(){ if(account)return account.plans;try { const x=JSON.parse(localStorage.getItem(KEY)); return Array.isArray(x)?x:[]; } catch(_){ return []; } }
  function save(list){ try { localStorage.setItem(KEY,JSON.stringify(list)); return true; } catch(_){ window.medStepAlert("تعذّر حفظ التغييرات. تحقق من مساحة التخزين."); return false; } }
  function current(id){ return plans().find(p=>String(p.id)===String(id)); }
  function update(id,fn){ const all=plans(), p=all.find(x=>String(x.id)===String(id)); if(!p)return false; fn(p); const ok=save(all); if(ok)window.renderSmartPlannerAnalytics?.(); return ok; }
  const formFields = ["spwTitle", "spwDate", "spwDuration", "spwKind"];
  const taskEditVersion = task => task ? JSON.stringify([task.title, task.date, task.duration, task.kind]) : "";
  let pendingTask;
  let taskSaving = false;

  async function updateTask(id, change) {
    if (!account) return update(id, change);
    if (!account.active || taskSaving) return false;
    taskSaving = true;
    const root = $("smartPlanWorkflow");
    if (root) root.inert = true;
    try {
      await account.updatePlan(id, change);
      return account.active;
    } catch (error) {
      const status = $("spwTaskStatus");
      if (account.active && status) status.textContent = error?.code ? "تعذّر حفظ المهمة. حاول مجددًا عند توفر الاتصال." : error?.message || "تعذّر حفظ المهمة.";
      return false;
    } finally {
      taskSaving = false;
      if ($("smartPlanWorkflow")) $("smartPlanWorkflow").inert = false;
    }
  }
  function dateLabel(value){ if(!value)return "بلا موعد"; const d=new Date(value+"T00:00:00"); return Number.isNaN(d.getTime())?value:d.toLocaleDateString("ar",{weekday:"short",day:"numeric",month:"short"}); }
  function loadTimer(){ try{return JSON.parse(localStorage.getItem(TIMER_KEY))||null;}catch(_){return null;} }
  function persistTimer(){ try{ if(timer)localStorage.setItem(TIMER_KEY,JSON.stringify(timer)); else localStorage.removeItem(TIMER_KEY); }catch(_){} }
  function elapsedSeconds(t=timer){
    if(!t)return 0;
    const now=Date.now(), paused=Number(t.pausedSeconds)||0;
    return Math.max(0,Math.floor(((t.pausedAt||now)-t.startedAt)/1000)-paused);
  }
  function fmt(seconds){ seconds=Math.max(0,Math.floor(seconds)); const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60),s=seconds%60; return h?String(h).padStart(2,"0")+":"+String(m).padStart(2,"0")+":"+String(s).padStart(2,"0"):String(m).padStart(2,"0")+":"+String(s).padStart(2,"0"); }
  function renderFlipClock(display,seconds){
    const formatted=(seconds<0?"+":"")+fmt(Math.abs(seconds));
    const tokens=[...formatted];
    const signature=tokens.map(ch=>ch===":"?"colon":/\d/.test(ch)?"digit":"sign").join("|");
    if(display.dataset.flipSignature!==signature){
      display.innerHTML=tokens.map(ch=>ch===":"?'<span class="timer-flip-separator" aria-hidden="true">:</span>':/\d/.test(ch)?createFlipDigit(ch):'<span class="timer-flip-sign" aria-hidden="true">'+escape(ch)+'</span>').join("");
      display.dataset.flipSignature=signature;
    }
    const nodes=display.querySelectorAll(".timer-flip-digit");
    const digits=tokens.filter(ch=>/\d/.test(ch));
    digits.forEach((digit,index)=>{
      const node=nodes[index];if(!node||node.dataset.value===digit)return;
      const previous=node.dataset.value;
      node.dataset.value=digit;
      node.querySelector(".timer-flip-top .timer-flip-value").textContent=digit;
      node.querySelector(".timer-flip-bottom .timer-flip-value").textContent=digit;
      const flap=node.querySelector(".timer-flip-flap .timer-flip-value");
      flap.textContent=previous;node.classList.remove("is-flipping");void node.offsetWidth;node.classList.add("is-flipping");
      window.setTimeout(()=>{if(node.isConnected){flap.textContent=digit;node.classList.remove("is-flipping");}},500);
    });
    display.setAttribute("aria-label",formatted);
  }
  function createFlipDigit(value){
    return '<span class="timer-flip-digit" data-value="'+value+'" aria-hidden="true">'+
      '<span class="timer-flip-top"><span class="timer-flip-value">'+value+'</span></span>'+
      '<span class="timer-flip-bottom"><span class="timer-flip-value">'+value+'</span></span>'+
      '<span class="timer-flip-flap"><span class="timer-flip-value">'+value+'</span></span></span>';
  }
  function renderWorkflow(id, draft){
    const panel=$("smartPlanDetails"); if(!panel||panel.hidden||String(panel.dataset.smartPlanId)!==String(id))return;
    const p=current(id); if(!p)return;
    if(!Array.isArray(p.tasks))p.tasks=[]; if(!Array.isArray(p.sessions))p.sessions=[];
    const root=$("smartPlanWorkflow"); if(!root)return;
    const today=new Date().toISOString().slice(0,10);
    const tasks=[...p.tasks].sort((a,b)=>String(a.date||"").localeCompare(String(b.date||""))||Number(a.completed)-Number(b.completed));
    const editing=tasks.find(t=>String(t.id)===String(draft?.editing || root.dataset.editing || ""));
    root.innerHTML=
      '<section class="spw-section"><div class="spw-heading"><div><h4>إدارة المهام</h4><p>أضف مهاماً حرة أو عدّل المهام التي أنشأها الجدول الذكي.</p></div><span>'+tasks.filter(t=>t.completed).length+' / '+tasks.length+' منجزة</span></div>'+
      '<form id="spwTaskForm" class="spw-task-form">'+
      '<label>اسم المهمة<input id="spwTitle" maxlength="120" required placeholder="مثال: مراجعة محاضرة القلب" value="'+escape(editing?.title||"")+'"></label>'+
      '<div class="spw-form-row"><label>التاريخ<input id="spwDate" type="date" required value="'+escape(editing?.date||today)+'"></label><label>المدة بالدقائق<input id="spwDuration" type="number" min="5" max="720" step="5" required value="'+escape(editing?.duration||30)+'"></label>'+
      '<label>النوع<select id="spwKind"><option value="task" '+(editing?.kind==="task"?"selected":"")+'>مهمة عامة</option><option value="study" '+(editing?.kind==="study"?"selected":"")+'>دراسة</option><option value="review" '+(editing?.kind==="review"?"selected":"")+'>مراجعة</option></select></label></div>'+
      '<div class="spw-form-actions"><button class="btn btn-primary" type="submit">'+(editing?"حفظ التعديل":"إضافة مهمة")+'</button>'+(editing?'<button class="btn btn-ghost" type="button" id="spwCancelEdit">إلغاء</button>':"")+'</div></form>'+
      (account?'<p id="spwTaskStatus" role="status"></p>':'')+
      '<div class="spw-task-list">'+(tasks.length?tasks.map(t=>'<article class="spw-task '+(t.completed?"is-done":"")+'"><button type="button" class="spw-check" data-spw-action="toggle" data-id="'+escape(t.id)+'" aria-pressed="'+Boolean(t.completed)+'" aria-label="تغيير حالة المهمة">'+(t.completed?"✓":"")+'</button><div class="spw-task-copy"><strong>'+escape(t.title)+'</strong><small>'+escape(dateLabel(t.date))+' · '+Math.max(0,Number(t.duration)||0)+' دقيقة · '+(t.kind==="review"?"مراجعة":t.kind==="study"?"دراسة":"مهمة عامة")+'</small></div><div class="spw-task-actions">'+(account?'':'<button type="button" data-spw-action="start" data-id="'+escape(t.id)+'" '+(t.completed?"disabled":"")+' title="بدء جلسة">▶</button>')+'<button type="button" data-spw-action="edit" data-id="'+escape(t.id)+'" title="تعديل">✎</button><button type="button" data-spw-action="delete" data-id="'+escape(t.id)+'" title="حذف">×</button></div></article>').join(""):'<p class="spw-empty">لا توجد مهام بعد. أضف أول مهمة من النموذج أعلاه.</p>')+'</div></section>'+
      '<section class="spw-section"><div class="spw-heading"><div><h4>سجل الجلسات</h4><p>الوقت الفعلي المسجل لكل جلسة مكتملة أو منتهية مبكراً.</p></div><span>'+p.sessions.length+' جلسة</span></div>'+
      (p.sessions.length?'<div class="spw-session-list">'+p.sessions.slice().reverse().slice(0,12).map(x=>'<article><div><strong>'+escape(x.title|| (x.mode==="break"?"استراحة":"جلسة دراسة"))+'</strong><small>'+escape(dateLabel(String(x.startedAt||"").slice(0,10)))+' · '+(x.status==="early"?"انتهت مبكراً":x.status==="overrun"?"تجاوزت الوقت":"مكتملة")+'</small></div><b>'+fmt(x.actualSeconds||0)+'</b></article>').join("")+'</div>':'<p class="spw-empty">لم تُسجّل جلسات بعد.</p>')+'</section>';
    root.dataset.editing=editing?String(editing.id):"";
    root.dataset.editBase = editing ? (draft?.base || root.dataset.editBase || taskEditVersion(editing)) : "";
    if (draft) formFields.forEach(field => { if (field in draft.values && $(field)) $(field).value = draft.values[field]; });
    if (!account) renderTimerLauncher(id,p);
    bindWorkflow(id);
    updateTimerDisplay();
  }
  function preferredPlanId(){try{return String(localStorage.getItem("medstep_smart_planner_current_v1")||"");}catch(_){return "";}}
  function renderTimerLauncher(id,p){
    let fab=$("spwTimerFab"),modal=$("spwTimerModal"),content=$("spwTimerModalContent");
    if(!fab){
      document.body.insertAdjacentHTML("beforeend",'<button type="button" id="spwTimerFab" class="spw-timer-fab" aria-label="فتح مؤقت الدراسة" title="مؤقت الدراسة"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8.5"></circle><path d="M12 8v5l3 2M9 2h6M12 2v3"></path></svg><span class="spw-timer-fab-dot" hidden></span></button><div id="spwTimerModal" class="spw-timer-modal" hidden><div class="spw-timer-backdrop" data-spw-timer-close></div><section class="spw-timer-dialog" role="dialog" aria-modal="true" aria-labelledby="spwTimerDialogTitle"><header><strong id="spwTimerDialogTitle">مؤقت الدراسة</strong><button type="button" class="spw-timer-close medstep-close" data-spw-timer-close aria-label="إغلاق"></button></header><div id="spwTimerModalContent"></div></section></div>');
      fab=$("spwTimerFab");modal=$("spwTimerModal");content=$("spwTimerModalContent");
      fab.addEventListener("click",()=>{modal.hidden=false;});
      modal.addEventListener("click",async e=>{
        if(e.target.closest("[data-spw-timer-close]")){modal.hidden=true;return;}
        const action=e.target.closest("[data-spw-timer-action]")?.dataset.spwTimerAction;
        if(action==="pause")togglePause();
        else if(action==="finish")finishTimer();
        else if(action==="short"||action==="long"){
          const planId=timer?.planId||preferredPlanId();
          if(!planId){window.medStepAlert("افتح خطة دراسية أولاً لبدء استراحة.");return;}
          await startBreak(planId,action);
        }
      });
      modal.addEventListener("change",e=>{
        const field=e.target.closest("[data-spw-setting]");if(!field)return;
        const planId=timer?.planId||preferredPlanId(),plan=current(planId);if(!plan)return;
        const ranges={studyMinutes:[15,120],shortBreakMinutes:[5,30],longBreakMinutes:[10,60]},range=ranges[field.dataset.spwSetting];if(!range)return;
        update(planId,item=>{item.settings={...(item.settings||{}),[field.dataset.spwSetting]:clamp(field.value,range[0],range[1])};});
      });
      document.addEventListener("keydown",e=>{if(e.key==="Escape"&&modal&&!modal.hidden)modal.hidden=true;});
    }
    modal=$("spwTimerModal");content=$("spwTimerModalContent");
    const wasOpen=modal&&!modal.hidden,planId=timer?.planId||String(id||preferredPlanId()),plan=p||current(planId)||{},active=!!timer;
    content.innerHTML='<div class="spw-timer-modal-state"><span id="spwTimerLabel">'+(active?(timer.mode==="break"?"استراحة":escape(timer.taskTitle||"جلسة دراسة")):"مؤقت الدراسة")+'</span><strong id="spwTimerDisplay">'+(active?"--:--":"جاهز")+'</strong><small id="spwTimerHint">'+(active?"يتم تحديث الوقت تلقائياً":"ابدأ جلسة من مهام خطتك، وسيبقى المؤقت متاحاً في جميع الصفحات.")+'</small></div>'+
      '<div class="spw-timer-modal-controls">'+(active?'<button type="button" class="btn btn-primary" data-spw-timer-action="pause">'+(timer.pausedAt?"استئناف":"إيقاف مؤقت")+'</button><button type="button" class="btn btn-ghost" data-spw-timer-action="finish">إنهاء وتسجيل</button>':(planId?'<button type="button" class="btn btn-ghost" data-spw-timer-action="short">استراحة قصيرة</button><button type="button" class="btn btn-ghost" data-spw-timer-action="long">استراحة طويلة</button>':""))+'</div>'+
      (planId?'<details class="spw-timer-preferences"><summary>إعدادات الجلسة</summary><div class="spw-session-settings"><label>مدة الدراسة<input data-spw-setting="studyMinutes" type="number" min="15" max="120" step="5" value="'+escape(plan.settings?.studyMinutes||50)+'"></label><label>الاستراحة القصيرة<input data-spw-setting="shortBreakMinutes" type="number" min="5" max="30" step="5" value="'+escape(plan.settings?.shortBreakMinutes||10)+'"></label><label>الاستراحة الطويلة<input data-spw-setting="longBreakMinutes" type="number" min="10" max="60" step="5" value="'+escape(plan.settings?.longBreakMinutes||25)+'"></label></div></details>':"");
    if(wasOpen)modal.hidden=false;
    fab.hidden=false;fab.classList.toggle("is-running",active);
    const dot=fab.querySelector(".spw-timer-fab-dot");if(dot)dot.hidden=!active;
    fab.setAttribute("aria-label",active?"فتح المؤقت الجاري":"فتح مؤقت الدراسة");
    fab.title=active?(timer.pausedAt?"المؤقت متوقف":"المؤقت يعمل"):"مؤقت الدراسة";
    if(active)updateTimerDisplay();
  }
  function bindWorkflow(id){
    const root=$("smartPlanWorkflow"); if(!root)return;
    $("spwTaskForm")?.addEventListener("submit",async e=>{
      e.preventDefault();
      if (!window.medStepRequireStudent(() => $("spwTaskForm")?.requestSubmit())) return;
      const title=$("spwTitle").value.trim(),date=$("spwDate").value,duration=Math.max(5,Math.min(720,Number($("spwDuration").value)||30)),kind=$("spwKind").value;
      if(!title||!date)return;
      const editId=root.dataset.editing;
      const expectedEdit = root.dataset.editBase;
      if (account && !editId) {
        const identity = JSON.stringify([id, title, date, duration, kind]);
        if (pendingTask?.identity !== identity) pendingTask = { identity, id: "manual_" + crypto.randomUUID() };
      }
      const taskId = account ? pendingTask?.id : "manual_"+Date.now()+"_"+Math.random().toString(36).slice(2);
      const ok=await updateTask(id,p=>{
        p.tasks=p.tasks||[];
        if(editId){
          const task=p.tasks.find(x=>String(x.id)===editId);
          if (account && (!task || taskEditVersion(task) !== expectedEdit)) throw new Error("تغيّرت المهمة في جلسة أخرى. افتحها من جديد قبل التعديل.");
          if(task)Object.assign(task,{title,date,duration,kind,source:task.source||"manual"});
        } else if (!p.tasks.some(task => task.id === taskId)) p.tasks.push({id:taskId,title,date,duration,kind,completed:false,source:"manual"});
      });
      if(ok){pendingTask=undefined;const live=$("smartPlanWorkflow");if(live)live.dataset.editing="";renderWorkflow(id);}
    });
    $("spwCancelEdit")?.addEventListener("click",()=>{root.dataset.editing="";renderWorkflow(id);});
    root.querySelectorAll("[data-spw-action]").forEach(btn=>btn.addEventListener("click",async()=>{
      const taskId=btn.dataset.id,action=btn.dataset.spwAction;
      if(action==="start"){window.MedStepFocus?.startForTask(id,taskId);return;}
      if(action==="edit"){root.dataset.editing=taskId;root.dataset.editBase="";renderWorkflow(id);return;}
      if(action==="toggle"){
        const desired=btn.getAttribute("aria-pressed")!=="true";
        const ok=await updateTask(id,p=>{const t=p.tasks.find(x=>String(x.id)===taskId);if(t){t.completed=account?desired:!t.completed;if(t.completed)p.lastActivityAt=new Date().toISOString();}});
        if(ok){window.smartPlannerOnTaskChanged?.(id,taskId);renderWorkflow(id,window.getAccountPlanTaskDraft?.());}return;
      }
      if(action==="delete"&&await window.medStepConfirm("حذف هذه المهمة؟")){
        const ok=await updateTask(id,p=>{p.tasks=p.tasks.filter(x=>String(x.id)!==taskId);});
        if(ok)renderWorkflow(id,window.getAccountPlanTaskDraft?.());
      }
    }));

  }
  function clamp(v,min,max){return Math.max(min,Math.min(max,Number(v)||min));}
  async function startTimer(planId,taskId){
    if(timer){if(!(await window.medStepConfirm("هناك مؤقّت قيد التشغيل. هل تريد إنهاءه وبدء جلسة جديدة؟")))return;finishTimer();}
    const p=current(planId),task=p?.tasks?.find(t=>String(t.id)===String(taskId));if(!task)return;
    const minutes=clamp($("spwStudyLength")?.value||p.settings?.studyMinutes||50,15,120);
    timer={planId:String(planId),taskId:String(taskId),taskTitle:task.title,mode:"study",startedAt:Date.now(),targetSeconds:Math.max(1,minutes*60),pausedSeconds:0,pausedAt:null,alerted:false};
    persistTimer();renderTimerLauncher(planId,p);renderWorkflow(planId);startTick();
  }
  async function startBreak(planId,type){
    if(timer){if(!(await window.medStepConfirm("إنهاء المؤقّت الحالي وبدء الاستراحة؟")))return;finishTimer();}
    const p=current(planId),minutes=clamp(type==="long"?$("spwLongLength")?.value||p?.settings?.longBreakMinutes||25:$("spwShortLength")?.value||p?.settings?.shortBreakMinutes||10,type==="long"?10:5,type==="long"?60:30);
    timer={planId:String(planId),taskId:"",taskTitle:type==="long"?"استراحة طويلة":"استراحة قصيرة",mode:"break",startedAt:Date.now(),targetSeconds:minutes*60,pausedSeconds:0,pausedAt:null,alerted:false};
    persistTimer();renderTimerLauncher(planId,p);renderWorkflow(planId);startTick();
  }
  function startTick(){if(interval)clearInterval(interval);interval=setInterval(updateTimerDisplay,1000);updateTimerDisplay();}
  function togglePause(){
    if(!timer)return;
    if(timer.pausedAt){timer.pausedSeconds=(Number(timer.pausedSeconds)||0)+Math.floor((Date.now()-timer.pausedAt)/1000);timer.pausedAt=null;}
    else timer.pausedAt=Date.now();
    persistTimer();updateTimerDisplay();
    const b=document.querySelector('[data-spw-timer-action="pause"]');if(b)b.textContent=timer.pausedAt?"استئناف":"إيقاف مؤقت";
  }
  function updateTimerDisplay(){
    if(!timer)return;
    const elapsed=elapsedSeconds(),remaining=timer.targetSeconds-elapsed,display=$("spwTimerDisplay"),hint=$("spwTimerHint"),label=$("spwTimerLabel");
    if(display)renderFlipClock(display,remaining);
    if(label)label.textContent=timer.taskTitle;
    const fab=$("spwTimerFab");if(fab){fab.classList.add("is-running");fab.title=timer.pausedAt?"المؤقت متوقف": "المؤقت يعمل";const dot=fab.querySelector(".spw-timer-fab-dot");if(dot)dot.hidden=false;}
    if(hint)hint.textContent=timer.pausedAt?"المؤقّت متوقف مؤقتاً":remaining>0?"الوقت المتبقي": "انتهى الوقت المحدد؛ الجلسة مستمرة حتى تنهيها.";
    if(remaining<=0&&!timer.alerted){timer.alerted=true;persistTimer();if(hint)hint.textContent="انتهى الوقت المحدد؛ الجلسة مستمرة. يمكنك إنهاؤها عند الانتهاء.";if("Notification"in window&&Notification.permission==="granted")new Notification("انتهى الوقت المحدد",{body:"الجلسة مستمرة؛ أنهها عندما تكون جاهزاً."});}
  }
  function finishTimer(){
    if(!timer)return;
    const finished=timer,seconds=elapsedSeconds(),actual=Math.max(0,seconds),status=actual<finished.targetSeconds?"early":actual>finished.targetSeconds?"overrun":"completed";
    const saved=update(finished.planId,p=>{
      p.sessions=p.sessions||[];
      p.sessions.push({id:"session_"+Date.now(),taskId:finished.taskId||"",title:finished.taskTitle,mode:finished.mode,startedAt:new Date(finished.startedAt).toISOString(),endedAt:new Date().toISOString(),plannedSeconds:finished.targetSeconds,actualSeconds:actual,status});
      if(finished.mode==="study"&&finished.taskId){const task=p.tasks.find(t=>String(t.id)===String(finished.taskId));if(task&&actual>=finished.targetSeconds*0.8){task.completed=true;p.lastActivityAt=new Date().toISOString();}}
    });
    if(!saved)return;
    timer=null;persistTimer();if(interval)clearInterval(interval);interval=null;
    const panel=$("smartPlanDetails"),id=panel?.dataset.smartPlanId;renderTimerLauncher(id,current(id||preferredPlanId())||{});if(id)renderWorkflow(id);
  }
  function mount(){
    const panel=$("smartPlanDetails");if(!panel)return;
    const observer=new MutationObserver(()=>{
      if(panel.hidden)return;
      const id=String(panel.dataset.smartPlanId||"");if(!id)return;
      let root=$("smartPlanWorkflow");
      if(!root){root=document.createElement("div");root.id="smartPlanWorkflow";(panel.querySelector("#smartPlanTabTasks")||panel).appendChild(root);}
      if(lastRenderedPlan!==id||root.dataset.initialized!=="yes"||!root.innerHTML){lastRenderedPlan=id;root.dataset.initialized="yes";renderWorkflow(id);}
    });
    observer.observe(panel,{childList:true,subtree:false,attributes:true,attributeFilter:["hidden"]});
  }
  if (account) {
    window.getAccountPlanTaskDraft = () => $("spwTaskForm") && ({
      editing: $("smartPlanWorkflow").dataset.editing,
      base: $("smartPlanWorkflow").dataset.editBase,
      values: Object.fromEntries(formFields.map(id => [id, $(id).value]))
    });
    window.renderAccountPlanWorkflow = (id, draft) => {
      const panel = $("smartPlanTabTasks");
      if (!panel) return;
      const root = document.createElement("div");
      root.id = "smartPlanWorkflow";
      root.inert = taskSaving;
      panel.replaceChildren(root);
      renderWorkflow(id, draft);
    };
    window.addEventListener("medstep-study-records", () => { if (!account.active) pendingTask = undefined; });
  } else {
    window.addEventListener("beforeunload",persistTimer);
    if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
  }
})();
