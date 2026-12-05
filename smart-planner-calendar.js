/* MedStep Smart Planner — calendar and approved overdue rescheduling */
(() => {
  "use strict";
  const STORAGE_KEY = "medstep_smart_planner_v1";
  const $ = id => document.getElementById(id);
  const views = new Map();
  const proposals = new Map();
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function readPlans(){try{const value=JSON.parse(localStorage.getItem(STORAGE_KEY));return Array.isArray(value)?value:[];}catch(_){return [];}}
  function savePlans(value){try{localStorage.setItem(STORAGE_KEY,JSON.stringify(value));return true;}catch(_){return false;}}
  function getPlan(id){return readPlans().find(p=>String(p.id)===String(id));}
  function dateKey(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
  function fromKey(s){const p=String(s||"").split("-").map(Number);return new Date(p[0],(p[1]||1)-1,p[2]||1);}
  function addDays(d,n){const x=new Date(d);x.setDate(x.getDate()+n);return x;}
  function startOfWeek(d){const x=new Date(d);x.setDate(x.getDate()-((x.getDay()+6)%7));x.setHours(0,0,0,0);return x;}
  function label(d,opts){return d.toLocaleDateString("ar",{...(opts||{day:"numeric",month:"short"})});}
  function sameMonth(a,b){return a.getMonth()===b.getMonth()&&a.getFullYear()===b.getFullYear();}
  function state(id){if(!views.has(id))views.set(id,{mode:"month",anchor:new Date()});return views.get(id);}
  function ensureCalendar(panel){
    if(!panel||panel.hidden)return;
    const id=String(panel.dataset.smartPlanId||"");if(!id)return;
    let root=$("smartPlanCalendar"),created=false;
    if(!root){root=document.createElement("div");root.id="smartPlanCalendar";root.className="spc-root";(panel.querySelector("#smartPlanTabCalendar")||panel).appendChild(root);created=true;}
    if(root.dataset.planId!==id){root.dataset.planId=id;views.set(id,{mode:"month",anchor:new Date()});proposals.delete(id);created=true;}
    if(created)render(id);
  }
  function render(id){
    const panel=$("smartPlanDetails"),root=$("smartPlanCalendar");
    if(!panel||panel.hidden||!root||root.dataset.planId!==String(id))return;
    const plan=getPlan(id);if(!plan)return;
    const tasks=Array.isArray(plan.tasks)?plan.tasks:[],s=state(String(id)),anchor=new Date(s.anchor);
    const today=dateKey(new Date());
    const overdue=tasks.filter(t=>!t.completed&&t.date&&t.date<today).length;
    let days=[];
    if(s.mode==="month"){
      const first=new Date(anchor.getFullYear(),anchor.getMonth(),1);
      const start=startOfWeek(first);
      days=Array.from({length:42},(_,i)=>addDays(start,i));
    }else{
      const start=startOfWeek(anchor);
      days=Array.from({length:7},(_,i)=>addDays(start,i));
    }
    const heading=s.mode==="month"?anchor.toLocaleDateString("ar",{month:"long",year:"numeric"}):label(days[0],{day:"numeric",month:"long"})+" – "+label(days[6],{day:"numeric",month:"long",year:"numeric"});
    const weekdays=["الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت","الأحد"];
    const cells=days.map((d,i)=>{
      const key=dateKey(d),items=tasks.filter(t=>t.date===key);
      return '<div class="spc-day '+(!sameMonth(d,anchor)&&s.mode==="month"?'is-outside ':'')+(key===today?'is-today':'')+'" data-date="'+key+'"><div class="spc-day-head"><b>'+d.getDate()+'</b><small>'+items.length+'</small></div><div class="spc-day-items">'+items.slice(0,3).map(t=>'<div class="spc-event '+(t.completed?'is-done':'')+' '+(t.kind==="review"?'is-review':'')+'" title="'+esc(t.title)+'">'+esc(t.title)+'<small>'+Math.max(0,Number(t.duration)||0)+' د</small></div>').join("")+(items.length>3?'<small class="spc-more">+'+(items.length-3)+' أخرى</small>':"")+'</div></div>';
    }).join("");
    const selectedDate=dateKey(s.selected||new Date());
    const selectedTasks=tasks.filter(t=>t.date===selectedDate);
    const proposal=proposals.get(String(id));
    root.innerHTML=
      '<section class="spc-panel"><div class="spc-top"><div><span class="smart-planner-eyebrow">STUDY CALENDAR</span><h4>تقويم الخطة</h4><p>تابع مهام الدراسة والمراجعة حسب اليوم.</p></div><div class="spc-view-switch"><button type="button" data-spc="view" data-value="week" class="'+(s.mode==="week"?'active':'')+'">أسبوعي</button><button type="button" data-spc="view" data-value="month" class="'+(s.mode==="month"?'active':'')+'">شهري</button></div></div>'+
      '<div class="spc-controls"><button type="button" data-spc="move" data-value="-1" aria-label="الفترة السابقة">‹</button><strong>'+esc(heading)+'</strong><button type="button" data-spc="move" data-value="1" aria-label="الفترة التالية">›</button><button type="button" data-spc="today">اليوم</button></div>'+
      '<div class="spc-weekdays">'+weekdays.map(x=>'<span>'+x+'</span>').join("")+'</div><div class="spc-grid '+(s.mode==="week"?'is-week':'')+'">'+cells+'</div>'+
      '<div class="spc-day-detail"><div><strong>مهام '+esc(label(fromKey(selectedDate),{weekday:"long",day:"numeric",month:"long"}))+'</strong><button type="button" data-spc="clear-selection">إغلاق</button></div>'+
      (selectedTasks.length?selectedTasks.map(t=>'<article class="spc-detail-task '+(t.completed?'is-done':'')+'"><span class="spc-dot '+(t.kind==="review"?'review':'')+'"></span><div><b>'+esc(t.title)+'</b><small>'+(t.kind==="review"?"مراجعة":t.kind==="study"?"دراسة":"مهمة عامة")+' · '+Math.max(0,Number(t.duration)||0)+' دقيقة'+(t.completed?' · مكتملة':'')+'</small></div></article>').join(""):'<p>ما في مهام بهذا اليوم.</p>')+'</div>'+
      '<div class="spc-overdue"><div><strong>المهام المتأخرة</strong><span>'+overdue+' مهمة غير مكتملة</span></div><button type="button" data-spc="propose" '+(overdue?'':'disabled')+'>اقتراح إعادة الجدولة</button></div>'+
      (proposal?renderProposal(proposal):"")+
      '</section>';
    root.querySelectorAll(".spc-day").forEach(cell=>cell.addEventListener("click",()=>{s.selected=fromKey(cell.dataset.date);render(id);}));
    root.querySelectorAll("[data-spc]").forEach(btn=>btn.addEventListener("click",()=>handleAction(id,btn.dataset.spc,btn.dataset.value)));
  }
  function renderProposal(proposal){
    return '<div class="spc-proposal"><strong>اقتراح إعادة الجدولة</strong><p>سيتم نقل المهام غير المكتملة فقط، مع الحفاظ على المهام المكتملة وبقية الخطة.</p>'+
      (proposal.moves.length?'<ul>'+proposal.moves.map(m=>'<li><span>'+esc(m.title)+(m.overCapacity?' · أطول من الوقت اليومي المتاح':'')+'</span><small>من '+esc(m.from)+' إلى '+esc(m.to)+'</small></li>').join("")+'</ul>':'<p>لا توجد مهام يمكن نقلها حالياً.</p>')+
      '<div><button type="button" data-spc="apply" '+(proposal.moves.length?'':'disabled')+'>اعتماد التعديل</button><button type="button" data-spc="cancel">إلغاء</button></div></div>';
  }
  function handleAction(id,action,value){
    const s=state(String(id));
    if(action==="view"){s.mode=value;render(id);return;}
    if(action==="move"){const delta=Number(value)||0;s.anchor=s.mode==="month"?new Date(s.anchor.getFullYear(),s.anchor.getMonth()+delta,1):addDays(s.anchor,delta*7);render(id);return;}
    if(action==="today"){s.anchor=new Date();s.selected=new Date();render(id);return;}
    if(action==="clear-selection"){s.selected=null;render(id);return;}
    if(action==="propose"){proposeReschedule(id);return;}
    if(action==="cancel"){proposals.delete(String(id));render(id);return;}
    if(action==="apply"){applyReschedule(id);return;}
  }
  function proposeReschedule(id){
    const plan=getPlan(id);if(!plan)return;
    const tasks=Array.isArray(plan.tasks)?plan.tasks:[],today=dateKey(new Date());
    const overdue=tasks.filter(t=>!t.completed&&t.date&&t.date<today).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    const daily=Math.max(15,Math.min(720,Number(plan.scheduleSettings?.dailyMinutes)||120));
    const usage=new Map();
    tasks.filter(t=>!t.completed&&t.date>=today).forEach(t=>usage.set(t.date,(usage.get(t.date)||0)+Math.max(0,Number(t.duration)||0)));
    let cursor=addDays(new Date(),1);const moves=[];
    overdue.forEach(task=>{
      const duration=Math.max(5,Number(task.duration)||30);
      let guard=0;
      while(guard++<365){
        const key=dateKey(cursor),used=usage.get(key)||0;
        if(used+duration<=daily||(used===0&&duration>daily)){moves.push({taskId:String(task.id),title:task.title||"مهمة",from:task.date,to:key,overCapacity:duration>daily});usage.set(key,used+duration);break;}
        cursor=addDays(cursor,1);
      }
    });
    proposals.set(String(id),{moves,createdAt:Date.now()});render(id);
  }
  function applyReschedule(id){
    const proposal=proposals.get(String(id));if(!proposal||!proposal.moves.length)return;
    const all=readPlans(),plan=all.find(p=>String(p.id)===String(id));if(!plan)return;
    const changes=[];
    proposal.moves.forEach(move=>{
      const task=(plan.tasks||[]).find(t=>String(t.id)===move.taskId&&!t.completed);
      if(task){changes.push({task,date:task.date});task.date=move.to;}
    });
    if(!changes.length){proposals.delete(String(id));render(id);return;}
    if(!savePlans(all)){changes.forEach(x=>x.task.date=x.date);window.medStepAlert("تعذّر حفظ الجدول. لم يتم تطبيق التعديلات.");return;}
    proposals.delete(String(id));render(id);
  }
  function mount(){
    const panel=$("smartPlanDetails");if(!panel)return;
    const observer=new MutationObserver(records=>{
      if(panel.hidden)return;
      const id=String(panel.dataset.smartPlanId||"");if(!id)return;
      ensureCalendar(panel);
      if(records.some(r=>r.target&&r.target.closest&&r.target.closest("#smartPlanWorkflow"))){render(id);}
    });
    observer.observe(panel,{childList:true,subtree:true,attributes:true,attributeFilter:["hidden"]});
    document.addEventListener("click",event=>{
      if(event.target.closest("#smartPlanWorkflow")){const id=String(panel.dataset.smartPlanId||"");if(id)setTimeout(()=>render(id),0);}
    });
    document.addEventListener("submit",event=>{
      if(event.target.closest("#smartPlanWorkflow")){const id=String(panel.dataset.smartPlanId||"");if(id)setTimeout(()=>render(id),0);}
    });
    if(!panel.hidden)ensureCalendar(panel);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();