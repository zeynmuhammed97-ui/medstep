/* MedStep Smart Planner — isolated v1 data model and plan workspace */
(() => {
  "use strict";
  const account = window.MedStepStudyPreview;
  const STORAGE_KEY = "medstep_smart_planner_v1";
  const STATUS_LABELS = {active:"نشطة",paused:"متوقفة مؤقتاً",completed:"مكتملة",archived:"مؤرشفة"};
  let plans = account ? [] : loadPlans();
  let selectedPlanId = null;
  let currentAccountPlanId = "";
  let pendingAccountPlan;
  let openAfterCreate;
  let savingAccountPlan = false;

  function loadPlans() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return Array.isArray(value) ? value.filter(item => item && typeof item === "object") : [];
    } catch (_) { return []; }
  }
  function persistPlans() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(plans)); window.renderSmartPlannerAnalytics?.(); return true; }
    catch (_) {
      const status = document.getElementById("smartPlanFormStatus");
      if (status) status.textContent = "تعذّر الحفظ محلياً. تحقق من مساحة التخزين في المتصفح.";
      return false;
    }
  }
  function safeText(value) {
    return typeof escapeHTML === "function" ? escapeHTML(String(value ?? "")) :
      String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  }
  const safeAttribute = value => safeText(value).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  function planStatus(message) {
    const status = document.getElementById("studentPlanSyncStatus");
    if (status) status.textContent = message;
  }
  async function saveAccountPlan(action) {
    if (!account.active) return false;
    planStatus("جارٍ حفظ الخطة في حسابك…");
    try {
      await action();
      if (!account.active) return false;
      planStatus("تم الحفظ في حسابك.");
      return true;
    } catch (error) {
      if (account.active) planStatus(error?.code ? "تعذّر الحفظ. حاول مجددًا عند توفر الاتصال." : error?.message || "تعذّر الحفظ.");
      return false;
    }
  }
  function getLectureSubject(item) {
    return typeof resolveLectureSubject === "function" ? resolveLectureSubject(item.subject || "غير مصنف") : (item.subject || "غير مصنف");
  }
  function getLibrary() { return Array.isArray(window.lectures) ? window.lectures : (typeof lectures !== "undefined" ? lectures : []); }
  function refreshLectureChoices() {
    const box = document.getElementById("smartPlanLectureChoices");
    const datalist = document.getElementById("smartPlanSubjects");
    if (!box) return;
    const library = getLibrary();
    const checked = new Set([...box.querySelectorAll('input:checked')].map(input => input.value));
    const subjects = typeof getStudySubjectNames === "function" ? getStudySubjectNames() : [];
    if (datalist) datalist.innerHTML = subjects.map(s => '<option value="'+safeAttribute(s)+'"></option>').join("");
    if (!library.length) {
      box.innerHTML = '<p class="smart-plan-empty-inline">لا توجد محاضرات في المكتبة بعد. يمكنك إنشاء الخطة وإضافة المحاضرات لاحقاً.</p>';
      return;
    }
    box.innerHTML = library.map(item => {
      const id = String(item.id ?? "");
      return '<label class="smart-plan-lecture-choice"><input type="checkbox" name="smartPlanLecture" value="'+safeAttribute(id)+'"'+(checked.has(id)?' checked':'')+'><span><b>'+safeText(item.name || "محاضرة بدون اسم")+'</b><small>'+safeText(getLectureSubject(item))+'</small></span></label>';
    }).join("");
  }
  function updateTypeFields() {
    const type = document.querySelector('input[name="smartPlanType"]:checked')?.value || "subject";
    const dateField = document.querySelector(".smart-plan-exam-date");
    const dateInput = document.getElementById("smartPlanExamDate");
    if (dateField) dateField.hidden = type !== "exam";
    if (dateInput) dateInput.required = type === "exam";
    const title = document.getElementById("smartPlanTitle");
    if (title && !title.value.trim()) title.placeholder = type === "exam" ? "اسم الامتحان" : "اسم الخطة";
  }
  function renderStats() {
    const active = plans.filter(p => p.status === "active").length;
    const complete = plans.filter(p => p.status === "completed").length;
    const linked = new Set(plans.flatMap(p => Array.isArray(p.lectureIds) ? p.lectureIds : [])).size;
    const a=document.getElementById("smartPlanActiveCount"), l=document.getElementById("smartPlanLectureCount"), c=document.getElementById("smartPlanCompletedCount");
    if(a)a.textContent=active;if(l)l.textContent=linked;if(c)c.textContent=complete;
  }
  const CURRENT_PLAN_KEY="medstep_smart_planner_current_v1";
  function getCurrentPlanId(){if(account)return currentAccountPlanId;try{return String(localStorage.getItem(CURRENT_PLAN_KEY)||"")}catch(_){return "";}}
  function rememberCurrentPlan(id) {
    if (account) currentAccountPlanId = String(id);
    else { try { localStorage.setItem(CURRENT_PLAN_KEY, String(id)); } catch (_) {} }
  }
  function setCurrentSmartPlan(id){
    const plan=plans.find(p=>String(p.id)===String(id));if(!plan)return;
    rememberCurrentPlan(id);
    renderSmartPlans();
  }
  function renderSmartPlans() {
    const list=document.getElementById("smartPlansList"); if(!list)return;
    const filter=document.getElementById("smartPlanStatusFilter")?.value || "active";
    const visible=plans.filter(p => filter==="all" || p.status===filter).sort((a,b)=>(b.priority||1)-(a.priority||1)||String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
    if(!visible.length) {
      list.innerHTML='<div class="smart-plan-empty"><strong>'+(plans.length?'لا توجد خطط ضمن هذا التصنيف':'لم تنشئ أي خطة بعد')+'</strong><p>أنشئ خطتك الأولى لتظهر هنا.</p></div>';
    } else {
      const savedId=getCurrentPlanId();
      const savedPlan=plans.find(p=>String(p.id)===savedId);
      const current=visible.find(p=>String(p.id)===savedId)||visible.find(p=>p.status==="active")||visible[0];
      if(current&&!savedPlan)rememberCurrentPlan(current.id);
      const tasks=Array.isArray(current.tasks)?current.tasks:[];
      const done=tasks.filter(t=>t.completed).length;
      const progress=tasks.length?Math.round(done/tasks.length*100):0;
      const date=current.examDate?new Date(current.examDate+"T00:00:00").toLocaleDateString("ar",{day:"numeric",month:"short"}):"";
      const currentActions='<div class="smart-current-actions"><button type="button" class="smart-current-open" onclick="openSmartPlan(\''+safeText(current.id)+'\')">متابعة الخطة</button>'+
        (current.status==="active"?'<button type="button" onclick="setSmartPlanStatus(\''+safeText(current.id)+'\',\'paused\')">إيقاف مؤقت</button>':current.status==="paused"?'<button type="button" onclick="setSmartPlanStatus(\''+safeText(current.id)+'\',\'active\')">استئناف</button>':'')+
        '<button type="button" onclick="deleteSmartPlan(\''+safeText(current.id)+'\')">حذف</button></div>';
      const currentCard='<article class="smart-current-plan"><div class="smart-current-top"><span class="smart-current-label">الخطة الحالية</span><span class="smart-plan-status">'+(STATUS_LABELS[current.status]||"نشطة")+'</span></div>'+
        '<h4>'+safeText(current.title)+'</h4><p>'+safeText(resolveLectureSubject(current.subject))+' · '+(current.type==="exam"?"خطة امتحان":"خطة مادة")+(date?' · الامتحان '+safeText(date):"")+'</p>'+
        '<div class="smart-current-progress"><div><strong>'+progress+'%</strong><small>'+done+' من '+tasks.length+' مهام مكتملة</small></div><div class="smart-current-track"><span style="width:'+progress+'%"></span></div></div>'+currentActions+'</article>';
      const others=visible.filter(p=>String(p.id)!==String(current.id));
      const otherRows=others.map(p=>{
        const count=(p.tasks||[]).length,completed=(p.tasks||[]).filter(t=>t.completed).length;
        return '<article class="smart-other-plan"><div class="smart-other-copy"><strong>'+safeText(p.title)+'</strong><small>'+safeText(resolveLectureSubject(p.subject))+' · '+(STATUS_LABELS[p.status]||"نشطة")+' · '+completed+'/'+count+' مهام</small></div>'+
          '<div class="smart-other-actions"><button type="button" onclick="openSmartPlan(\''+safeText(p.id)+'\')">فتح</button><button type="button" onclick="setCurrentSmartPlan(\''+safeText(p.id)+'\')">تعيين كحالية</button>'+
          (p.status==="active"?'<button type="button" aria-label="إيقاف مؤقت" title="إيقاف مؤقت" onclick="setSmartPlanStatus(\''+safeText(p.id)+'\',\'paused\')">Ⅱ</button>':p.status==="paused"?'<button type="button" aria-label="استئناف" title="استئناف" onclick="setSmartPlanStatus(\''+safeText(p.id)+'\',\'active\')">▶</button>':'')+
          '<button type="button" aria-label="حذف الخطة" title="حذف" onclick="deleteSmartPlan(\''+safeText(p.id)+'\')">×</button></div></article>';
      }).join("");
      list.innerHTML=currentCard+(others.length?'<details class="smart-other-plans"><summary>الخطط الأخرى <span>'+others.length+'</span></summary><div>'+otherRows+'</div></details>':"");
    }
    renderStats();
  }

  async function createSmartPlan(event) {
    event?.preventDefault();
    if (!window.medStepRequireStudent(() => void createSmartPlan())) return;
    const title=document.getElementById("smartPlanTitle"), subject=document.getElementById("smartPlanSubject"), date=document.getElementById("smartPlanExamDate"), priority=document.getElementById("smartPlanPriority"), status=document.getElementById("smartPlanFormStatus");
    const type=document.querySelector('input[name="smartPlanType"]:checked')?.value || "subject";
    const name=title?.value.trim()||"", subjectName=subject?.value.trim()||"", examDate=date?.value||"";
    if(!name||!subjectName){if(status)status.textContent="أدخل اسم الخطة والمادة أولاً.";return;}
    if(type==="exam"&&(!examDate||Number.isNaN(Date.parse(examDate+"T00:00:00")))){if(status)status.textContent="حدد موعداً صحيحاً للامتحان.";date?.focus();return;}
    const lectureIds=[...document.querySelectorAll('input[name="smartPlanLecture"]:checked')].map(x=>x.value);
    const defaults=window.getSmartPlannerDefaults?.()||{};
    const now = new Date();
    let subjectRef = subjectName;
    try {
      if (typeof enterStudySubject === "function") subjectRef = await enterStudySubject(subjectName);
      if (!subjectRef) throw new Error("اختر مادة أو أدخل اسم مادة جديدة.");
    } catch (error) {
      if (status) status.textContent = error.message;
      return;
    }
    const plan={id:(typeof generateUniqueId==="function"?generateUniqueId():String(now.getTime())+Math.random().toString(36).slice(2)),title:name,subject:subjectRef,type,examDate:type==="exam"?examDate:"",priority:Number(priority?.value)||2,status:"active",lectureIds,createdAt:now.toISOString(),tasks:[],sessions:[],settings:{studyMinutes:defaults.sessionMinutes||50,shortBreakMinutes:defaults.shortBreakMinutes||10,longBreakMinutes:defaults.longBreakMinutes||25,longBreakEvery:defaults.longBreakEvery||3},scheduleSettings:{dailyMinutes:defaults.dailyMinutes||120,sessionMinutes:defaults.sessionMinutes||50,minutesPerPage:defaults.minutesPerPage||3,startDate:dateKey(now),density:1}};
    if (account) {
      if (savingAccountPlan) return;
      const form = document.getElementById("smartPlanCreateForm");
      const identity = JSON.stringify([name, subjectName, type, examDate, plan.priority, lectureIds]);
      if (pendingAccountPlan?.identity !== identity) pendingAccountPlan = { identity, plan: { ...plan, id: crypto.randomUUID() } };
      const prepared = pendingAccountPlan.plan;
      savingAccountPlan = form.inert = true;
      try {
        if (!(await saveAccountPlan(() => account.createPlan(prepared)))) return;
        pendingAccountPlan = undefined;
        plan.id = prepared.id;
      } finally {
        savingAccountPlan = form.inert = false;
      }
    } else {
      plans.unshift(plan);
      if(!persistPlans()){plans.shift();return;}
    }
    if(title)title.value="";if(subject)subject.value="";if(date)date.value="";
    document.querySelectorAll('input[name="smartPlanLecture"]').forEach(x=>x.checked=false);
    if(status)status.textContent=account?"تم إنشاء الخطة وحفظها في حسابك.":"تم إنشاء الخطة وحفظها على هذا الجهاز.";
    const filter=document.getElementById("smartPlanStatusFilter");if(filter)filter.value="active";
    refreshLectureChoices();
    renderSmartPlans();
    if (account) {
      rememberCurrentPlan(plan.id);
      if (!plans.some(item => item.id === plan.id)) { openAfterCreate = plan.id; return; }
    }
    openSmartPlan(plan.id);
  }
  function formatDate(date) {
    return date.toLocaleDateString("ar",{weekday:"long",day:"numeric",month:"short"});
  }
  function dateAt(value) {
    const parts=String(value).split("-").map(Number);
    return new Date(parts[0],parts[1]-1,parts[2]);
  }
  function dateKey(date) {
    return date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");
  }
  function addDays(date,days) {
    const next=new Date(date);next.setDate(next.getDate()+days);return next;
  }
  function openSmartPlan(id, refresh = false) {
    const plan=plans.find(p=>String(p.id)===String(id)); const panel=document.getElementById("smartPlanDetails");if(!plan||!panel)return;
    const tab = refresh && panel.querySelector('[data-plan-tab][aria-selected="true"]')?.dataset.planTab;
    const taskDraft = refresh && window.getAccountPlanTaskDraft?.();
    selectedPlanId=String(id);
    rememberCurrentPlan(id);
    renderSmartPlans();
    panel.dataset.smartPlanId=String(id);
    if(!plan.settings)plan.settings={studyMinutes:50,shortBreakMinutes:10,longBreakMinutes:25,longBreakEvery:3};
    if(!plan.lecturePageCounts)plan.lecturePageCounts={};
    const library=getLibrary(), linked=(plan.lectureIds||[]).map(lectureId=>library.find(x=>String(x.id)===String(lectureId))).filter(Boolean);
    const settings=plan.scheduleSettings||{dailyMinutes:120,sessionMinutes:50,minutesPerPage:3,startDate:dateKey(new Date()),density:1};
    const tasks=Array.isArray(plan.tasks)?plan.tasks:[];
    const taskDays=[...new Set(tasks.map(t=>t.date))].sort();
    const taskSummary=tasks.length?'<div class="smart-schedule-current"><strong>الجدول الحالي</strong><span>'+tasks.filter(t=>t.completed).length+' / '+tasks.length+' مكتملة · '+tasks.reduce((sum,t)=>sum+(Number(t.duration)||0),0)+' دقيقة</span><button type="button" onclick="clearSmartPlanSchedule()">مسح الجدول</button></div><div class="smart-schedule-saved">'+taskDays.map(day=>'<section class="smart-schedule-day"><strong>'+safeText(formatDate(dateAt(day)))+'</strong><span>'+tasks.filter(t=>t.date===day).reduce((sum,t)=>sum+(Number(t.duration)||0),0)+' دقيقة</span><ul>'+tasks.filter(t=>t.date===day).map(t=>'<li class="'+(t.completed?'is-done':'')+'"><span class="smart-task-kind '+safeText(t.kind)+'">'+(t.kind==="review"?"مراجعة":"دراسة")+'</span>'+safeText(t.title)+' <small>'+t.duration+' د</small></li>').join("")+'</ul></section>').join("")+'</div>':'<p class="smart-plan-empty-inline">لم يُنشأ جدول بعد. يمكنك إعداد جدول تلقائي من هنا.</p>';
    panel.hidden=false;
    panel.innerHTML='<div class="smart-plan-details-head"><div><span class="smart-planner-eyebrow">خطة الدراسة</span><h3>'+safeText(plan.title)+'</h3><p>'+safeText(resolveLectureSubject(plan.subject))+' · '+(plan.type==="exam"?"موعد الامتحان: "+safeText(plan.examDate):"خطة دراسة للمادة")+'</p></div><button type="button" class="btn btn-ghost" onclick="closeSmartPlanDetails()">إغلاق</button></div>'+
      '<div class="smart-plan-tabs" role="tablist" aria-label="أقسام الخطة">'+
      '<button type="button" role="tab" data-plan-tab="schedule" aria-selected="true" class="is-active">الجدول</button>'+
      '<button type="button" role="tab" data-plan-tab="tasks" aria-selected="false">المهام والجلسات</button>'+
      (account?'':'<button type="button" role="tab" data-plan-tab="calendar" aria-selected="false">التقويم</button>'+
      '<button type="button" role="tab" data-plan-tab="review" aria-selected="false">المراجعة</button>')+'</div>'+
      '<section id="smartPlanTabSchedule" class="smart-plan-tab-panel is-active" data-plan-panel="schedule">'+
      '<section class="smart-engine-panel"><div class="smart-engine-heading"><div><h4>إعدادات الجدول</h4><p>حدد وقتك اليومي ليقسم النظام المحاضرات إلى جلسات ومراجعات.</p></div><span class="smart-engine-chip">تخطيط تلقائي</span></div>'+
      '<div class="smart-engine-settings">'+
      '<label>الدراسة يومياً بالدقائق<input id="smartDailyMinutes" type="number" min="15" max="720" step="15" value="'+safeAttribute(settings.dailyMinutes||120)+'"></label>'+
      '<label>مدة الجلسة بالدقائق<input id="smartSessionMinutes" type="number" min="15" max="120" step="5" value="'+safeAttribute(settings.sessionMinutes||50)+'"></label>'+
      '<label>دقائق الصفحة<input id="smartMinutesPerPage" type="number" min="1" max="15" step="1" value="'+safeAttribute(settings.minutesPerPage||3)+'"></label>'+
      '<label>كثافة المحاضرة<select id="smartStudyDensity"><option value="0.8" '+(Number(settings.density)===0.8?"selected":"")+'>خفيفة</option><option value="1" '+(Number(settings.density||1)===1?"selected":"")+'>متوسطة</option><option value="1.3" '+(Number(settings.density)===1.3?"selected":"")+'>مرتفعة</option></select></label>'+
      '<label>بداية الدراسة<input id="smartScheduleStart" type="date" value="'+safeAttribute(settings.startDate||dateKey(new Date()))+'"></label>'+
      (plan.type==="exam"?'<label>موعد الامتحان<input id="smartScheduleDeadline" type="date" value="'+safeAttribute(plan.examDate)+'" disabled></label>':'<label>مدة الخطة بالأيام<input id="smartScheduleHorizon" type="number" min="1" max="180" value="'+safeAttribute(settings.horizonDays||30)+'"></label>')+
      '</div></section>'+
      '<section class="smart-engine-lectures"><div class="smart-engine-heading"><div><h4>المحاضرات المرتبطة</h4><p>راجع عدد صفحات كل محاضرة قبل إنشاء الجدول.</p></div></div>'+
      (linked.length?'<div class="smart-engine-lecture-list">'+linked.map(item=>{
        const estimate=Math.max(1,Math.round((Number(item.sizeKB)||150)/25));
        const pages=Number(plan.lecturePageCounts[item.id])||estimate;
        return '<label class="smart-engine-lecture"><span><b>'+safeText(item.name||"محاضرة")+'</b><small>'+safeText(getLectureSubject(item))+' · تقدير أولي '+estimate+' صفحة</small></span><input aria-label="عدد صفحات '+safeAttribute(item.name||"المحاضرة")+'" type="number" min="1" max="1000" value="'+pages+'" data-smart-pages="'+safeAttribute(item.id)+'"><small>صفحة</small></label>';
      }).join("")+'</div>':'<p class="smart-plan-empty-inline">لم تربط محاضرات بهذه الخطة بعد. يمكنك تعديل الخطة لاحقاً لإضافة المحاضرات.</p>')+
      '<div class="smart-engine-actions"><button type="button" class="btn btn-primary" '+""+' onclick="previewSmartSchedule()">إنشاء جدول مقترح</button><span id="smartScheduleStatus" role="status" aria-live="polite"></span></div></section>'+
      taskSummary+'<div id="smartSchedulePreview"></div></section>'+
      '<section id="smartPlanTabTasks" class="smart-plan-tab-panel" data-plan-panel="tasks" hidden></section>'+
      '<section id="smartPlanTabCalendar" class="smart-plan-tab-panel" data-plan-panel="calendar" hidden></section>'+
      '<section id="smartPlanTabReview" class="smart-plan-tab-panel" data-plan-panel="review" hidden></section>';
    panel.querySelectorAll("[data-plan-tab]").forEach(button=>button.addEventListener("click",()=>{
      const key=button.dataset.planTab;
      panel.querySelectorAll("[data-plan-tab]").forEach(tab=>{const active=tab===button;tab.classList.toggle("is-active",active);tab.setAttribute("aria-selected",String(active));});
      panel.querySelectorAll("[data-plan-panel]").forEach(section=>{const active=section.dataset.planPanel===key;section.hidden=!active;section.classList.toggle("is-active",active);});
    }));
    if (account) window.renderAccountPlanWorkflow?.(id, taskDraft);
    if (tab === "tasks") panel.querySelector('[data-plan-tab="tasks"]')?.click();
    if (!refresh) panel.scrollIntoView({behavior:"smooth",block:"nearest"});
  }

  function collectScheduleSettings(plan) {
    const dailyMinutes=Math.max(15,Math.min(720,Number(document.getElementById("smartDailyMinutes")?.value)||120));
    const sessionMinutes=Math.max(15,Math.min(120,Number(document.getElementById("smartSessionMinutes")?.value)||50));
    const minutesPerPage=Math.max(1,Math.min(15,Number(document.getElementById("smartMinutesPerPage")?.value)||3));
    const density=Number(document.getElementById("smartStudyDensity")?.value)||1;
    const startDate=document.getElementById("smartScheduleStart")?.value||dateKey(new Date());
    const horizonDays=plan.type==="exam"?Math.max(1,Math.ceil((dateAt(plan.examDate)-dateAt(startDate))/86400000)):Math.max(1,Math.min(180,Number(document.getElementById("smartScheduleHorizon")?.value)||30));
    return {dailyMinutes,sessionMinutes,minutesPerPage,density,startDate,horizonDays};
  }
  function previewSmartSchedule() {
    if (!window.medStepRequireStudent(previewSmartSchedule)) return;
    const status=document.getElementById("smartScheduleStatus"),preview=document.getElementById("smartSchedulePreview");
    const details=document.getElementById("smartPlanDetails");
    const activeId=selectedPlanId||details?.dataset.smartPlanId||getCurrentPlanId();
    const plan=plans.find(p=>String(p.id)===String(activeId));
    if(!plan){if(status)status.textContent="افتح الخطة التي تريد إنشاء جدول لها أولاً.";return;}
    selectedPlanId=String(plan.id);
    const library=getLibrary(),linked=(plan.lectureIds||[]).map(id=>library.find(x=>String(x.id)===String(id))).filter(Boolean);
    if(!linked.length){if(status)status.textContent="اربط محاضرة واحدة على الأقل أولاً.";return;}
    const settings=collectScheduleSettings(plan),start=dateAt(settings.startDate);
    if(Number.isNaN(start.getTime())||start<dateAt(dateKey(new Date()))){if(status)status.textContent="اختر تاريخ بداية اليوم أو تاريخاً لاحقاً.";return;}
    if(plan.type==="exam"&&settings.horizonDays<1){if(status)status.textContent="يجب أن يكون موعد الامتحان بعد بداية الدراسة بيوم واحد على الأقل.";return;}
    const capacityDays=Math.min(settings.horizonDays,180),days=Array.from({length:capacityDays},(_,i)=>({date:dateKey(addDays(start,i)),remaining:settings.dailyMinutes,tasks:[]}));
    const pageCounts={};
    document.querySelectorAll("[data-smart-pages]").forEach(input=>{pageCounts[input.dataset.smartPages]=Math.max(1,Math.min(1000,Number(input.value)||1));});
    const tasks=[];let unscheduled=0,sequence=0;
    function placeTask(title,lectureId,kind,duration,preferredIndex=0) {
      let remaining=duration, index=Math.max(0,preferredIndex),firstDate="";
      while(remaining>0&&index<days.length){
        const day=days[index];
        if(day.remaining>0){
          const chunk=Math.min(remaining,settings.sessionMinutes,day.remaining);
          const task={id:"sp_"+Date.now()+"_"+(++sequence),title,lectureId:String(lectureId),kind,date:day.date,duration:chunk,completed:false};
          day.tasks.push(task);tasks.push(task);day.remaining-=chunk;remaining-=chunk;if(!firstDate)firstDate=day.date;
        }
        if(remaining>0)index++;
      }
      if(remaining>0)unscheduled+=remaining;
      return firstDate;
    }
    const studyCompletionDates=[];
    linked.forEach(lecture=>{
      const pages=pageCounts[lecture.id]||Math.max(1,Math.round((Number(lecture.sizeKB)||150)/25));
      const minutes=Math.max(15,Math.round(pages*settings.minutesPerPage*settings.density));
      const first=tasks.length,unscheduledBefore=unscheduled;
      const lastDate=placeTask("دراسة: "+(lecture.name||"محاضرة"),lecture.id,"study",minutes,0);
      const created=tasks.slice(first);
      studyCompletionDates.push({lecture,completion:unscheduled===unscheduledBefore?(created.length?created[created.length-1].date:lastDate):"",pages,minutes});
    });
    const reviewIntervals=[1,3,7,14,30];
    studyCompletionDates.forEach(item=>{
      if(!item.completion)return;
      const completionIndex=days.findIndex(day=>day.date===item.completion);
      reviewIntervals.forEach((gap,i)=>{
        const reviewDate=addDays(dateAt(item.completion),gap),index=days.findIndex(day=>day.date===dateKey(reviewDate));
        if(index>=0){
          const before=tasks.length;
          placeTask("مراجعة "+(i+1)+": "+(item.lecture.name||"محاضرة"),item.lecture.id,"review",20,index);
          if(tasks.length===before)unscheduled+=0;
        }
      });
    });
    const usedDays=days.filter(day=>day.tasks.length).length,totalMinutes=tasks.reduce((sum,t)=>sum+t.duration,0);
    window.smartPlanPendingSchedule={planId:String(plan.id),tasks,settings,pageCounts,unscheduled,totalMinutes,usedDays,lectureCount:linked.length,
      ...(account ? { previousTasks: JSON.stringify(plan.tasks) } : {})};
    const grouped=days.filter(day=>day.tasks.length);
    if(preview)preview.innerHTML='<div class="smart-schedule-preview"><div class="smart-schedule-preview-head"><div><span class="smart-planner-eyebrow">PROPOSED TIMETABLE</span><h4>الجدول المقترح</h4><p>'+usedDays+' أيام دراسة · '+tasks.length+' جلسة · '+totalMinutes+' دقيقة</p></div><span class="smart-engine-chip">معاينة</span></div>'+
      (unscheduled?'<p class="smart-schedule-warning">الوقت المتاح لا يكفي لكل المحتوى؛ بقيت '+unscheduled+' دقيقة غير موزعة. زد الأيام أو وقت الدراسة اليومي.</p>': '<p class="smart-schedule-success">تم توزيع المحتوى ضمن الوقت المتاح.</p>')+
      grouped.map(day=>'<article class="smart-schedule-day"><strong>'+safeText(formatDate(dateAt(day.date)))+'</strong><span>'+day.tasks.reduce((sum,t)=>sum+t.duration,0)+' دقيقة</span><ul>'+day.tasks.map(t=>'<li><span class="smart-task-kind '+t.kind+'">'+(t.kind==="review"?"مراجعة":"دراسة")+'</span>'+safeText(t.title)+' <small>'+t.duration+' د</small></li>').join("")+'</ul></article>').join("")+
      '<div class="smart-schedule-preview-actions"><button type="button" class="btn btn-primary" onclick="applySmartSchedule()" '+(tasks.length?"":"disabled")+'>اعتماد الجدول</button><button type="button" class="btn btn-ghost" onclick="discardSmartSchedule()">إلغاء المعاينة</button></div></div>';
    if(status)status.textContent=unscheduled?"راجع الوقت المتبقي قبل اعتماد الجدول.":"المعاينة جاهزة؛ لن تُحفظ المهام قبل اعتمادك.";
  }
  function keepStudyTasks(task) {
    return task.completed || task.source === "manual" || !String(task.id).startsWith("sp_");
  }
  async function applySmartSchedule() {
    if (!window.medStepRequireStudent(() => void applySmartSchedule())) return;
    const draft=window.smartPlanPendingSchedule,plan=plans.find(p=>p&&String(p.id)===String(draft?.planId));
    if(!draft||!plan)return;
    if (account) {
      const controls = [...document.querySelectorAll("#smartSchedulePreview .smart-schedule-preview-actions button")];
      if (controls.some(button => button.disabled)) return;
      controls.forEach(button => { button.disabled = true; });
      try {
        const saved = await saveAccountPlan(() => account.updatePlan(plan.id, latest => {
          if (JSON.stringify(latest.tasks) !== draft.previousTasks) throw new Error("تغيّرت مهام الخطة من جلسة أخرى. أعد إنشاء المعاينة قبل اعتمادها.");
          latest.tasks = [...latest.tasks.filter(keepStudyTasks), ...draft.tasks];
          latest.scheduleSettings = draft.settings;
          latest.lecturePageCounts = draft.pageCounts;
          latest.scheduleGeneratedAt = new Date().toISOString();
        }));
        if (saved && window.smartPlanPendingSchedule === draft) {
          window.smartPlanPendingSchedule = null;
          if (selectedPlanId === plan.id) openSmartPlan(plan.id, true);
        }
      } finally {
        controls.forEach(button => { button.disabled = false; });
      }
      return;
    }
    const previous={tasks:plan.tasks,scheduleSettings:plan.scheduleSettings,lecturePageCounts:plan.lecturePageCounts,scheduleGeneratedAt:plan.scheduleGeneratedAt};
    plan.tasks=draft.tasks;plan.scheduleSettings=draft.settings;plan.lecturePageCounts=draft.pageCounts;plan.scheduleGeneratedAt=new Date().toISOString();
    if(!persistPlans()){Object.assign(plan,previous);return;}
    window.smartPlanPendingSchedule=null;
    openSmartPlan(plan.id);
    const status=document.getElementById("smartScheduleStatus");if(status)status.textContent="تم اعتماد الجدول وحفظه.";
  }
  function discardSmartSchedule(){window.smartPlanPendingSchedule=null;const preview=document.getElementById("smartSchedulePreview");if(preview)preview.innerHTML="";const status=document.getElementById("smartScheduleStatus");if(status)status.textContent="تم إلغاء المعاينة دون تغيير الجدول.";}
  async function clearSmartPlanSchedule() {
    const plan=plans.find(p=>String(p.id)===selectedPlanId);
    const question=account?"هل تريد إزالة جلسات الجدول الآلي غير المنجزة؟ ستبقى المهام اليدوية والمنجزة.":"هل تريد مسح الجدول الحالي؟ ستبقى الخطة والمحاضرات المرتبطة بها محفوظة.";
    if(!plan||!(await window.medStepConfirm(question)))return;
    if (account) {
      await saveAccountPlan(() => account.updatePlan(plan.id, latest => { latest.tasks = latest.tasks.filter(keepStudyTasks); }));
      return;
    }
    const previous=plan.tasks;plan.tasks=[];delete plan.scheduleGeneratedAt;
    if(!persistPlans()){plan.tasks=previous;return;}openSmartPlan(plan.id);
  }
  function closeSmartPlanDetails(){const panel=document.getElementById("smartPlanDetails");if(panel)panel.hidden=true;selectedPlanId=null;if(account)window.smartPlanPendingSchedule=null;}
  async function setSmartPlanStatus(id,status) {
    const plan=plans.find(p=>String(p.id)===String(id));if(!plan||!STATUS_LABELS[status])return;
    if (account) { await saveAccountPlan(() => account.updatePlan(id, latest => { latest.status = status; })); return; }
    const previous=plan.status;plan.status=status;if(!persistPlans()){plan.status=previous;return;}renderSmartPlans();
  }
  async function deleteSmartPlan(id) {
    const index=plans.findIndex(p=>String(p.id)===String(id));if(index<0)return;
    if(!(await window.medStepConfirm("هل تريد حذف هذه الخطة؟ لا يمكن التراجع عن الحذف.")))return;
    if (account) { await saveAccountPlan(() => account.deletePlan(id)); return; }
    const removed=plans.splice(index,1)[0];if(!persistPlans()){plans.splice(index,0,removed);return;}
    if(selectedPlanId===String(id))closeSmartPlanDetails();renderSmartPlans();
  }
  function initSmartPlanner() {
    const root=document.getElementById("plannerView");if(!root)return;
    const createToggle=document.getElementById("smartPlanCreateToggle");
    const createContent=document.getElementById("smartPlanCreateContent");
    if(createToggle&&createContent&&!createToggle.dataset.bound){
      createToggle.dataset.bound="true";
      createToggle.addEventListener("click",()=>{
        const opening=createContent.hidden;
        createContent.hidden=!opening;
        createToggle.setAttribute("aria-expanded",String(opening));
        createToggle.textContent=opening?"− إغلاق نموذج إنشاء الخطة":"＋ إنشاء خطة جديدة";
      });
    }
    refreshLectureChoices();
    document.querySelectorAll('input[name="smartPlanType"]').forEach(x=>x.addEventListener("change",updateTypeFields));
    updateTypeFields();renderSmartPlans();
  }
  window.createSmartPlan=createSmartPlan;
  window.renderSmartPlans=renderSmartPlans;
  window.setCurrentSmartPlan=setCurrentSmartPlan;
  window.openSmartPlan=openSmartPlan;
  window.previewSmartSchedule=previewSmartSchedule;
  window.applySmartSchedule=applySmartSchedule;
  window.discardSmartSchedule=discardSmartSchedule;
  window.clearSmartPlanSchedule=clearSmartPlanSchedule;
  window.closeSmartPlanDetails=closeSmartPlanDetails;
  window.setSmartPlanStatus=setSmartPlanStatus;
  window.deleteSmartPlan=deleteSmartPlan;
  window.initSmartPlanner=initSmartPlanner;
  window.refreshSmartPlannerSubjects = () => {
    refreshLectureChoices();
    renderSmartPlans();
    const details = document.getElementById("smartPlanDetails");
    if (selectedPlanId && details && !details.hidden && !window.smartPlanPendingSchedule) openSmartPlan(selectedPlanId, true);
  };
  if (account) window.addEventListener("medstep-study-records", () => {
    const previous = plans.find(plan => plan.id === selectedPlanId);
    plans = account.plans;
    renderSmartPlans();
    refreshLectureChoices();
    if (!account.active) {
      currentAccountPlanId = "";
      pendingAccountPlan = undefined;
      openAfterCreate = undefined;
      planStatus("");
      document.getElementById("smartPlanCreateForm")?.reset();
      document.getElementById("smartPlanDetails")?.replaceChildren();
      closeSmartPlanDetails();
      return;
    }
    if (openAfterCreate && plans.some(plan => plan.id === openAfterCreate)) {
      const id = openAfterCreate;
      openAfterCreate = undefined;
      if (document.getElementById("plannerView")?.classList.contains("active")) openSmartPlan(id);
    }
    const current = plans.find(plan => plan.id === selectedPlanId);
    if (selectedPlanId && !current) closeSmartPlanDetails();
    else if (current && JSON.stringify(current) !== JSON.stringify(previous) && !window.smartPlanPendingSchedule) openSmartPlan(current.id, true);
  });
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",initSmartPlanner,{once:true});else initSmartPlanner();
})();
