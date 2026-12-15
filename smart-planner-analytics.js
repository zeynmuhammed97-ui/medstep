/* MedStep Smart Planner — analytics and editable session history */
(() => {
"use strict";
const PLAN_KEY="medstep_smart_planner_v1",QUIZ_KEY="medstep_lecture_quiz_results";
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let filters={subject:"all",period:"30"};
function read(k,f){try{return JSON.parse(localStorage.getItem(k))??f}catch(_){return f}}
function plans(){const x=read(PLAN_KEY,[]);return Array.isArray(x)?x:[]}
function quizzes(){const x=read(QUIZ_KEY,[]);return Array.isArray(x)?x:[]}
function dateOf(v){const d=new Date(v||"");return Number.isNaN(d.getTime())?null:d}
function dateLabel(v){const d=dateOf(v);return d?d.toLocaleDateString("ar",{weekday:"short",day:"numeric",month:"short",year:"numeric"}):"تاريخ غير محدد"}
function mins(s){return Math.round(Math.max(0,Number(s)||0)/60)}
function duration(s){const m=mins(s),h=Math.floor(m/60),r=m%60;return h?h+" س "+r+" د":r+" دقيقة"}
function cutoff(){if(filters.period==="all")return null;const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-Number(filters.period)+1);return d}
function inPeriod(v){const d=dateOf(v),c=cutoff();return !!d&&(!c||d>=c)}
function subjectLabel(v){return typeof resolveLectureSubject==="function"?resolveLectureSubject(v):String(v||"غير مصنف")}
function subjectOK(v){return filters.subject==="all"||subjectLabel(v)===filters.subject}
function sessions(){return plans().flatMap(p=>(Array.isArray(p.sessions)?p.sessions:[]).map(s=>({...s,planId:String(p.id),planTitle:p.title||"خطة بلا اسم",subject:p.subject||"غير مصنف"})))}
function mount(){
 const stats=$("statsSection"),planner=$("plannerView");
 if(stats&&!$("smartPlanAnalytics")){const x=document.createElement("section");x.id="smartPlanAnalytics";x.className="spa-section";stats.appendChild(x)}
 if(planner&&!$("homeSmartPlanSummary")){const x=document.createElement("section");x.id="homeSmartPlanSummary";x.className="spa-home-card";x.innerHTML='<div><span class="spa-eyebrow">SMART PLANNER</span><h3>ملخص خططك الذكية</h3><p id="spaHomeCaption">تابع وقتك وإنجازك عبر جميع الخطط.</p></div><div class="spa-home-metrics"><div><strong id="spaHomePlans">0</strong><small>خطط نشطة</small></div><div><strong id="spaHomeProgress">—</strong><small>إنجاز المهام</small></div><div><strong id="spaHomeTime">0 د</strong><small>دراسة فعلية</small></div></div><button type="button" onclick="showAppView(\'stats\')">عرض التحليلات ←</button>';const a=planner.querySelector(".smart-planner-hero");if(a)a.after(x);else planner.prepend(x)}
 render();
 const sv=$("statsView");if(sv)new MutationObserver(()=>{if(sv.classList.contains("active"))render()}).observe(sv,{attributes:true,attributeFilter:["class"]});
 window.addEventListener("storage",e=>{if(e.key===PLAN_KEY||e.key===QUIZ_KEY)render()});
}
function render(){
 renderHome();const root=$("smartPlanAnalytics");if(!root)return;
 const wasOpen=!!root.querySelector(".spa-appendix")?.open;
 const ps=plans(),qs=quizzes(),subjects=[...new Set(ps.map(p=>subjectLabel(p.subject)).concat(qs.map(q=>subjectLabel(q.subject))))].sort((a,b)=>a.localeCompare(b,"ar"));
 const tasks=ps.filter(p=>subjectOK(p.subject)).flatMap(p=>(Array.isArray(p.tasks)?p.tasks:[]).map(t=>({...t,planTitle:p.title||"خطة بلا اسم",subject:p.subject||"غير مصنف"})));
 const ss=sessions().filter(s=>s.mode!=="break"&&inPeriod(s.startedAt)&&subjectOK(s.subject));
 const secs=ss.reduce((n,s)=>n+Math.max(0,Number(s.actualSeconds)||0),0),done=tasks.filter(t=>t.completed).length,rate=tasks.length?Math.round(done/tasks.length*100):0;
 const qr=qs.filter(q=>inPeriod(q.completedAt)&&subjectOK(q.subject)).map(q=>({...q,percent:Number.isFinite(Number(q.percentage))?Number(q.percentage):(Number(q.total)>0?Math.round(Number(q.score)/Number(q.total)*100):null)})).filter(q=>q.percent!==null);
 const avg=qr.length?Math.round(qr.reduce((n,q)=>n+q.percent,0)/qr.length):null;
 const cards=ps.filter(p=>subjectOK(p.subject)).map(p=>{const ts=Array.isArray(p.tasks)?p.tasks:[],pss=(Array.isArray(p.sessions)?p.sessions:[]).filter(s=>s.mode!=="break"&&inPeriod(s.startedAt)),d=ts.filter(t=>t.completed).length,r=ts.length?Math.round(d/ts.length*100):0,t=pss.reduce((n,s)=>n+Math.max(0,Number(s.actualSeconds)||0),0);return '<article class="spa-plan-card"><div><strong>'+esc(p.title||"خطة بلا اسم")+'</strong><small>'+esc(subjectLabel(p.subject))+' · '+(p.status==="paused"?"متوقفة":p.status==="completed"?"مكتملة":p.status==="archived"?"مؤرشفة":"نشطة")+'</small></div><div class="spa-plan-progress"><span style="width:'+r+'%"></span></div><div class="spa-plan-meta"><span>'+d+' / '+ts.length+' مهام</span><b>'+r+'%</b><span>'+duration(t)+'</span><span>'+pss.length+' جلسة</span></div></article>'}).join("");
 root.innerHTML='<details class="stats-extra-details spa-appendix" '+(wasOpen?"open":"")+'><summary>تحليلات المخطط الذكي</summary><div class="spa-appendix-content"><div class="spa-heading"><div><span class="spa-eyebrow">MEDSTEP · SMART STUDY INSIGHTS</span><h3>تحليلات المخطط الذكي وسجل الدراسة</h3><p>إحصائيات وقتك الفعلي وتقدم الخطط والجلسات المسجلة.</p></div></div>'+
 '<div class="spa-filters"><label>المادة<select id="spaSubjectFilter"><option value="all">كل المواد</option>'+subjects.map(s=>'<option value="'+esc(s)+'" '+(filters.subject===s?'selected':'')+'>'+esc(s)+'</option>').join("")+'</select></label><label>الفترة<select id="spaPeriodFilter"><option value="7" '+(filters.period==="7"?'selected':'')+'>آخر 7 أيام</option><option value="30" '+(filters.period==="30"?'selected':'')+'>آخر 30 يوماً</option><option value="90" '+(filters.period==="90"?'selected':'')+'>آخر 90 يوماً</option><option value="all" '+(filters.period==="all"?'selected':'')+'>كل الفترات</option></select></label></div>'+
 '<div class="spa-kpis"><article><span>وقت الدراسة الفعلي</span><strong>'+duration(secs)+'</strong></article><article><span>جلسات الدراسة</span><strong>'+ss.length+'</strong></article><article><span>إنجاز المهام</span><strong>'+rate+'%</strong><small>'+done+' من '+tasks.length+'</small></article><article><span>متوسط الاختبارات</span><strong>'+(avg===null?'—':avg+'%')+'</strong><small>'+qr.length+' محاولة</small></article></div>'+
 '<section class="spa-block"><div class="spa-block-head"><div><h4>تقدم الخطط</h4><p>نسبة المهام المكتملة والوقت المسجل ضمن الفترة المختارة.</p></div><span>'+cards.length+' خطة</span></div><div class="spa-plan-grid">'+(cards||'<p class="spa-empty">لا توجد خطط ضمن المادة المختارة.</p>')+'</div></section>'+
 '<section class="spa-block"><div class="spa-block-head"><div><h4>سجل جلسات الدراسة</h4><p>افتح أي جلسة لعرض تفاصيلها أو تعديلها أو حذفها.</p></div><span>'+ss.length+' جلسة</span></div>'+(ss.length?'<div class="spa-session-list">'+ss.slice().sort((a,b)=>String(b.startedAt||"").localeCompare(String(a.startedAt||""))).map(sessionHtml).join("")+'</div>':'<p class="spa-empty">لا توجد جلسات ضمن الفترة والمادة المحددتين.</p>')+'</section>'+
 '<section class="spa-block"><div class="spa-block-head"><div><h4>نتائج الاختبارات</h4><p>نتائج الاختبارات المحفوظة ضمن الفترة والمادة المختارتين.</p></div><span>'+qr.length+' محاولة</span></div>'+(qr.length?'<div class="spa-quiz-list">'+qr.slice().sort((a,b)=>String(b.completedAt||"").localeCompare(String(a.completedAt||""))).slice(0,10).map(q=>'<div><span><strong>'+esc(q.title||"اختبار")+'</strong><small>'+esc(subjectLabel(q.subject))+' · '+dateLabel(q.completedAt)+'</small></span><b>'+q.percent+'%</b></div>').join("")+'</div>':'<p class="spa-empty">لا توجد نتائج اختبارات ضمن التصفية الحالية.</p>')+'</section></div></details>';
 $("spaSubjectFilter")?.addEventListener("change",e=>{filters.subject=e.target.value;render()});
 $("spaPeriodFilter")?.addEventListener("change",e=>{filters.period=e.target.value;render()});
 root.querySelectorAll("[data-spa-edit]").forEach(b=>b.addEventListener("click",()=>{const f=$("spa-edit-"+b.dataset.spaEdit);if(f)f.hidden=!f.hidden}));
 root.querySelectorAll("[data-spa-save]").forEach(b=>b.addEventListener("click",()=>saveEdit(b.dataset.spaSave)));
 root.querySelectorAll("[data-spa-delete]").forEach(b=>b.addEventListener("click",()=>deleteSession(b.dataset.spaDelete)));
}
function sessionHtml(s){
 const id=esc(s.id),actual=mins(s.actualSeconds),planned=mins(s.plannedSeconds),title=s.title||(s.mode==="break"?"استراحة":"جلسة دراسة"),status=s.status==="early"?"انتهت مبكراً":s.status==="overrun"?"تجاوزت الوقت":"مكتملة",start=dateOf(s.startedAt),date=start?start.toISOString().slice(0,10):"";
 return '<details class="spa-session"><summary><span><strong>'+esc(title)+'</strong><small>'+esc(s.planTitle)+' · '+esc(subjectLabel(s.subject))+' · '+dateLabel(s.startedAt)+' · '+status+'</small></span><b>'+duration(s.actualSeconds)+'</b></summary><div class="spa-session-detail"><div class="spa-session-facts"><span>النوع: '+(s.mode==="break"?"استراحة":"دراسة")+'</span><span>المخطط: '+duration(s.plannedSeconds)+'</span><span>الفعلي: '+duration(s.actualSeconds)+'</span><span>الانتهاء: '+dateLabel(s.endedAt)+'</span></div><button type="button" class="spa-edit-button" data-spa-edit="'+id+'">تعديل الجلسة</button><form class="spa-edit-form" id="spa-edit-'+id+'" hidden><label>اسم الجلسة<input id="spa-title-'+id+'" maxlength="120" value="'+esc(title)+'"></label><label>التاريخ<input id="spa-date-'+id+'" type="date" value="'+date+'"></label><label>المدة الفعلية بالدقائق<input id="spa-actual-'+id+'" type="number" min="0" max="1440" value="'+actual+'"></label><label>المدة المخططة بالدقائق<input id="spa-planned-'+id+'" type="number" min="0" max="1440" value="'+planned+'"></label><div><button type="button" data-spa-save="'+id+'">حفظ</button><button type="button" class="spa-cancel-edit" data-spa-edit="'+id+'">إلغاء</button></div></form><button type="button" class="spa-delete-button" data-spa-delete="'+id+'">حذف سجل الجلسة</button></div></details>';
}
function locate(all,id){for(const p of all){const i=(p.sessions||[]).findIndex(s=>String(s.id)===String(id));if(i>=0)return {p,s:p.sessions[i],i}}return null}
function saveEdit(id){
 const all=plans(),f=locate(all,id);if(!f)return;
 const title=$("spa-title-"+id)?.value.trim(),date=$("spa-date-"+id)?.value,actual=Number($("spa-actual-"+id)?.value),planned=Number($("spa-planned-"+id)?.value);
 if(!title||!date||!Number.isFinite(actual)||actual<0||actual>1440||!Number.isFinite(planned)||planned<0||planned>1440)return;
 const old=dateOf(f.s.startedAt)||new Date(),start=new Date(date+"T"+old.toISOString().slice(11,19)+"Z"),a=Math.round(actual*60),p=Math.round(planned*60);
 f.s.title=title;f.s.startedAt=start.toISOString();f.s.actualSeconds=a;f.s.plannedSeconds=p;f.s.endedAt=new Date(start.getTime()+a*1000).toISOString();f.s.status=a<p?"early":a>p?"overrun":"completed";
 if(save(all))render();
}
async function deleteSession(id){if(!(await window.medStepConfirm("هل تريد حذف سجل هذه الجلسة؟")))return;const all=plans(),f=locate(all,id);if(!f)return;f.p.sessions.splice(f.i,1);if(save(all))render()}
function renderHome(){
 const root=$("homeSmartPlanSummary");if(!root)return;
 const ps=plans(),active=ps.filter(p=>p.status==="active"),tasks=ps.flatMap(p=>p.tasks||[]),done=tasks.filter(t=>t.completed).length,ss=ps.flatMap(p=>(p.sessions||[]).filter(s=>s.mode!=="break"));
 const since=new Date();since.setDate(since.getDate()-6);
 const secs=ss.filter(s=>{const d=dateOf(s.startedAt);return d&&d>=since}).reduce((n,s)=>n+Math.max(0,Number(s.actualSeconds)||0),0);
 $("spaHomePlans").textContent=active.length;$("spaHomeProgress").textContent=tasks.length?Math.round(done/tasks.length*100)+"%":"—";$("spaHomeTime").textContent=duration(secs);
 $("spaHomeCaption").textContent=ps.length?"لديك "+active.length+" خطط نشطة و"+tasks.length+" مهمة ضمن جميع الخطط.":"أنشئ خطة دراسة ذكية لتظهر إحصائياتك هنا.";
}
window.renderSmartPlannerAnalytics=render;
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();