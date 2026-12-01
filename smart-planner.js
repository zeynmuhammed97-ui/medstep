/* MedStep Smart Planner — isolated v1 data model and plan workspace */
(() => {
  "use strict";
  const STORAGE_KEY = "medstep_smart_planner_v1";
  const STATUS_LABELS = {active:"نشطة",paused:"متوقفة مؤقتاً",completed:"مكتملة",archived:"مؤرشفة"};
  let plans = loadPlans();
  let selectedPlanId = null;

  function loadPlans() {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return Array.isArray(value) ? value.filter(item => item && typeof item === "object") : [];
    } catch (_) { return []; }
  }
  function persistPlans() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(plans)); return true; }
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
  function getLectureSubject(item) {
    return typeof resolveLectureSubject === "function" ? resolveLectureSubject(item.subject || "غير مصنف") : (item.subject || "غير مصنف");
  }
  function getLibrary() { return Array.isArray(window.lectures) ? window.lectures : (typeof lectures !== "undefined" ? lectures : []); }
  function refreshLectureChoices() {
    const box = document.getElementById("smartPlanLectureChoices");
    const datalist = document.getElementById("smartPlanSubjects");
    if (!box) return;
    const library = getLibrary();
    const subjects = [...new Set(library.map(getLectureSubject).filter(Boolean))];
    if (datalist) datalist.innerHTML = subjects.map(s => '<option value="'+safeText(s)+'"></option>').join("");
    if (!library.length) {
      box.innerHTML = '<p class="smart-plan-empty-inline">لا توجد محاضرات في المكتبة بعد. يمكنك إنشاء الخطة وإضافة المحاضرات لاحقاً.</p>';
      return;
    }
    box.innerHTML = library.map(item => {
      const id = String(item.id ?? "");
      return '<label class="smart-plan-lecture-choice"><input type="checkbox" name="smartPlanLecture" value="'+safeText(id)+'"><span><b>'+safeText(item.name || "محاضرة بدون اسم")+'</b><small>'+safeText(getLectureSubject(item))+'</small></span></label>';
    }).join("");
  }
  function updateTypeFields() {
    const type = document.querySelector('input[name="smartPlanType"]:checked')?.value || "subject";
    const dateField = document.querySelector(".smart-plan-exam-date");
    const dateInput = document.getElementById("smartPlanExamDate");
    if (dateField) dateField.hidden = type !== "exam";
    if (dateInput) dateInput.required = type === "exam";
    const title = document.getElementById("smartPlanTitle");
    if (title && !title.value.trim()) title.placeholder = type === "exam" ? "مثال: امتحان التشريح النهائي" : "مثال: خطة دراسة التشريح";
  }
  function renderStats() {
    const active = plans.filter(p => p.status === "active").length;
    const complete = plans.filter(p => p.status === "completed").length;
    const linked = new Set(plans.flatMap(p => Array.isArray(p.lectureIds) ? p.lectureIds : [])).size;
    const a=document.getElementById("smartPlanActiveCount"), l=document.getElementById("smartPlanLectureCount"), c=document.getElementById("smartPlanCompletedCount");
    if(a)a.textContent=active;if(l)l.textContent=linked;if(c)c.textContent=complete;
  }
  function renderSmartPlans() {
    const list=document.getElementById("smartPlansList"); if(!list)return;
    const filter=document.getElementById("smartPlanStatusFilter")?.value || "active";
    const visible=plans.filter(p => filter==="all" || p.status===filter).sort((a,b)=>(b.priority||1)-(a.priority||1)||String(b.createdAt||"").localeCompare(String(a.createdAt||"")));
    if(!visible.length) {
      list.innerHTML='<div class="smart-plan-empty"><strong>'+(plans.length?'لا توجد خطط ضمن هذا التصنيف':'لم تنشئ أي خطة بعد')+'</strong><p>ابدأ بإنشاء خطة جديدة من القسم أعلاه، وستظهر هنا.</p></div>';
    } else {
      list.innerHTML=visible.map(p=>{
        const date=p.examDate ? new Date(p.examDate+"T00:00:00").toLocaleDateString("ar",{day:"numeric",month:"long",year:"numeric"}) : "";
        const count=Array.isArray(p.lectureIds)?p.lectureIds.length:0;
        return '<article class="smart-plan-card"><div class="smart-plan-card-top"><div><h4>'+safeText(p.title)+'</h4><p>'+safeText(p.subject)+' · '+(p.type==="exam"?"خطة امتحان":"خطة مادة")+'</p></div><span class="smart-plan-status">'+(STATUS_LABELS[p.status]||"نشطة")+'</span></div><div class="smart-plan-card-meta"><span>📚 '+count+' محاضرة مرتبطة</span>'+(date?'<span>📅 الامتحان: '+safeText(date)+'</span>':"")+'<span>الأهمية: '+(p.priority===3?"مرتفعة":p.priority===1?"عادية":"متوسطة")+'</span></div><div class="smart-plan-card-actions"><button type="button" onclick="openSmartPlan(\''+safeText(p.id)+'\')">عرض الخطة</button>'+(p.status==="active"?'<button type="button" onclick="setSmartPlanStatus(\''+safeText(p.id)+'\',\'paused\')">إيقاف مؤقت</button>':p.status==="paused"?'<button type="button" onclick="setSmartPlanStatus(\''+safeText(p.id)+'\',\'active\')">استئناف</button>':"")+'<button type="button" onclick="deleteSmartPlan(\''+safeText(p.id)+'\')">حذف</button></div></article>';
      }).join("");
    }
    renderStats();
  }
  function createSmartPlan(event) {
    event?.preventDefault();
    const title=document.getElementById("smartPlanTitle"), subject=document.getElementById("smartPlanSubject"), date=document.getElementById("smartPlanExamDate"), priority=document.getElementById("smartPlanPriority"), status=document.getElementById("smartPlanFormStatus");
    const type=document.querySelector('input[name="smartPlanType"]:checked')?.value || "subject";
    const name=title?.value.trim()||"", subjectName=subject?.value.trim()||"", examDate=date?.value||"";
    if(!name||!subjectName){if(status)status.textContent="أدخل اسم الخطة والمادة أولاً.";return;}
    if(type==="exam"&&(!examDate||Number.isNaN(Date.parse(examDate+"T00:00:00")))){if(status)status.textContent="حدد موعداً صحيحاً للامتحان.";date?.focus();return;}
    const lectureIds=[...document.querySelectorAll('input[name="smartPlanLecture"]:checked')].map(x=>x.value);
    const plan={id:(typeof generateUniqueId==="function"?generateUniqueId():String(Date.now())+Math.random().toString(36).slice(2)),title:name,subject:subjectName,type,examDate:type==="exam"?examDate:"",priority:Number(priority?.value)||2,status:"active",lectureIds,createdAt:new Date().toISOString(),tasks:[],sessions:[],settings:{studyMinutes:50,shortBreakMinutes:10,longBreakMinutes:25,longBreakEvery:3}};
    plans.unshift(plan);
    if(!persistPlans()){plans.shift();return;}
    if(title)title.value="";if(subject)subject.value="";if(date)date.value="";
    document.querySelectorAll('input[name="smartPlanLecture"]').forEach(x=>x.checked=false);
    if(status)status.textContent="تم إنشاء الخطة وحفظها على هذا الجهاز.";
    const filter=document.getElementById("smartPlanStatusFilter");if(filter)filter.value="active";
    renderSmartPlans();
    openSmartPlan(plan.id);
  }
  function openSmartPlan(id) {
    const plan=plans.find(p=>String(p.id)===String(id)); const panel=document.getElementById("smartPlanDetails");if(!plan||!panel)return;
    selectedPlanId=String(id);
    const library=getLibrary(), linked=(plan.lectureIds||[]).map(id=>library.find(x=>String(x.id)===String(id))).filter(Boolean);
    panel.hidden=false;
    panel.innerHTML='<div class="smart-plan-details-head"><div><span class="smart-planner-eyebrow">PLAN OVERVIEW</span><h3>'+safeText(plan.title)+'</h3><p>'+safeText(plan.subject)+' · '+(plan.type==="exam"?"خطة امتحان":"خطة مادة")+'</p></div><button type="button" class="btn btn-ghost" onclick="closeSmartPlanDetails()">إغلاق</button></div><h4>المحاضرات المرتبطة ('+linked.length+')</h4>'+(linked.length?'<ul>'+linked.map(x=>'<li>'+safeText(x.name||"محاضرة بدون اسم")+'</li>').join("")+'</ul>':'<p>لم تُربط محاضرات بعد. سنضيف إدارة المحاضرات والمهام في المرحلة التالية.</p>');
    panel.scrollIntoView({behavior:"smooth",block:"nearest"});
  }
  function closeSmartPlanDetails(){const panel=document.getElementById("smartPlanDetails");if(panel)panel.hidden=true;selectedPlanId=null;}
  function setSmartPlanStatus(id,status) {
    const plan=plans.find(p=>String(p.id)===String(id));if(!plan||!STATUS_LABELS[status])return;
    const previous=plan.status;plan.status=status;if(!persistPlans()){plan.status=previous;return;}renderSmartPlans();
  }
  function deleteSmartPlan(id) {
    const index=plans.findIndex(p=>String(p.id)===String(id));if(index<0)return;
    if(!window.confirm("هل تريد حذف هذه الخطة؟ لا يمكن التراجع عن الحذف."))return;
    const removed=plans.splice(index,1)[0];if(!persistPlans()){plans.splice(index,0,removed);return;}
    if(selectedPlanId===String(id))closeSmartPlanDetails();renderSmartPlans();
  }
  function initSmartPlanner() {
    const root=document.getElementById("plannerView");if(!root)return;
    refreshLectureChoices();
    document.querySelectorAll('input[name="smartPlanType"]').forEach(x=>x.addEventListener("change",updateTypeFields));
    updateTypeFields();renderSmartPlans();
  }
  window.createSmartPlan=createSmartPlan;
  window.renderSmartPlans=renderSmartPlans;
  window.openSmartPlan=openSmartPlan;
  window.closeSmartPlanDetails=closeSmartPlanDetails;
  window.setSmartPlanStatus=setSmartPlanStatus;
  window.deleteSmartPlan=deleteSmartPlan;
  window.initSmartPlanner=initSmartPlanner;
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",initSmartPlanner,{once:true});else initSmartPlanner();
})();