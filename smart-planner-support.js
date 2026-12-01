/* MedStep Smart Planner — adaptive review, self-assessment and reminders */
(() => {
  "use strict";
  const KEY="medstep_smart_planner_v1", PREF="medstep_smart_reminders_v1";
  const $=id=>document.getElementById(id);
  let tick=null, lastNotice="";
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch(_){return fallback}};
  const plans=()=>{const x=read(KEY,[]);return Array.isArray(x)?x:[]};
  const save=x=>{try{localStorage.setItem(KEY,JSON.stringify(x));window.renderSmartPlannerAnalytics?.();return true}catch(_){return false}};
  const defaults=()=>({enabled:false,time:"09:00",types:{tasks:true,reviews:true,exam:true,stale:true},intervals:[1,3,7,14,30],browser:false,sound:true});
  const prefs=()=>({...defaults(),...read(PREF,{}),types:{...defaults().types,...(read(PREF,{})?.types||{})}});
  const dateKey=d=>{const x=new Date(d);return x.getFullYear()+"-"+String(x.getMonth()+1).padStart(2,"0")+"-"+String(x.getDate()).padStart(2,"0")};
  const addDays=(value,n)=>{const d=new Date(String(value).slice(0,10)+"T12:00:00");d.setDate(d.getDate()+n);return dateKey(d)};
  const label=value=>{const d=new Date(String(value).slice(0,10)+"T12:00:00");return Number.isNaN(d.getTime())?String(value):d.toLocaleDateString("ar",{weekday:"short",day:"numeric",month:"short"})};
  function currentPlan(){const panel=$("smartPlanDetails");return plans().find(p=>String(p.id)===String(panel?.dataset.smartPlanId||""))}
  function mount(){
    const panel=$("smartPlanDetails");if(!panel)return;
    const ensure=()=>{
      if(panel.hidden)return;
      const id=String(panel.dataset.smartPlanId||"");if(!id)return;
      let root=$("smartPlannerSupport");
      if(!root){root=document.createElement("div");root.id="smartPlannerSupport";root.className="sps-root";panel.appendChild(root);}
      if(root.dataset.planId!==id){root.dataset.planId=id;render();}
    };
    new MutationObserver(ensure).observe(panel,{childList:true,attributes:true,attributeFilter:["hidden"]});
    ensure();
    document.addEventListener("click",e=>{
      const b=e.target.closest("[data-sps]");if(!b)return;
      const action=b.dataset.sps;
      if(action==="save")saveSettings();
      if(action==="permission")requestPermission();
      if(action==="assessment")submitAssessment();
      if(action==="dismiss"){const form=$("spsAssessmentForm"),id=form?.querySelector("#spsLectureId")?.value,root=$("smartPlannerSupport");if(root&&id)root.dataset.assessmentDismissed=id;form?.remove();}
      if(action==="check")checkReminders(true);
    });
    document.addEventListener("change",e=>{if(e.target.closest("#spsSettings"))saveSettings(false)});
    document.addEventListener("submit",e=>{if(e.target.id==="spsAssessmentForm"){e.preventDefault();submitAssessment();}});
    if(tick)clearInterval(tick);tick=setInterval(()=>checkReminders(false),30000);
    checkReminders(false);
  }
  function render(){
    const root=$("smartPlannerSupport"),p=currentPlan();if(!root||!p)return;
    const cfg=prefs(),today=dateKey(new Date());
    const due=(p.tasks||[]).filter(t=>!t.completed&&t.date<=today).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    const nextExam=p.examDate?Math.round((new Date(p.examDate+"T12:00:00")-new Date(today+"T12:00:00"))/86400000):null;
    const assessment=assessmentCandidate(p);
    root.innerHTML=
      '<section class="sps-panel"><div class="sps-head"><div><span class="smart-planner-eyebrow">ADAPTIVE REVIEW</span><h4>المراجعة التكيفية والتقييم الذاتي</h4><p>تُضبط المراجعات وفق فهمك وصعوبة المحاضرة ونتائج الاختبارات المرتبطة بها.</p></div><span class="sps-tag">تعلّم تدريجي</span></div>'+
      '<p class="sps-muted">الفواصل الافتراضية: '+cfg.intervals.join('، ')+' أيام. يمكنك تعديلها من إعدادات التذكير أدناه.</p>'+
      (assessment&&root.dataset.assessmentDismissed!==assessment.lectureId?assessmentHTML(assessment):'<p class="sps-muted">عند إكمال جميع مهام دراسة محاضرة مرتبطة بالخطة سيظهر تقييم ذاتي اختياري هنا.</p>')+
      '<div class="sps-reminder-list">'+(due.length?due.slice(0,6).map(t=>'<div class="sps-reminder-item"><span>◷</span><div><b>'+esc(t.title)+'</b><small>'+(t.kind==="review"?"مراجعة مستحقة":"مهمة متأخرة أو مستحقة")+' · '+label(t.date)+'</small></div></div>').join(""):'<p class="sps-muted">لا توجد مهام مستحقة أو متأخرة حالياً.</p>')+'</div></section>'+
      '<section class="sps-panel" id="spsSettings"><div class="sps-head"><div><span class="smart-planner-eyebrow">REMINDERS</span><h4>إعدادات التذكيرات</h4><p>التذكيرات اختيارية، وتعمل محلياً على هذا الجهاز.</p></div><span class="sps-tag">'+(cfg.enabled?"مفعّلة":"متوقفة")+'</span></div>'+
      '<div class="sps-settings"><label>وقت التنبيه اليومي<input id="spsTime" type="time" value="'+esc(cfg.time)+'"></label><label>فواصل المراجعة بالأيام<input id="spsIntervals" type="text" value="'+esc(cfg.intervals.join(", "))+'" placeholder="1, 3, 7, 14, 30"></label></div>'+
      '<div class="sps-toggles"><label><input type="checkbox" id="spsEnabled" '+(cfg.enabled?"checked":"")+'> تفعيل التذكيرات</label>'+
      '<label><input type="checkbox" id="spsTasks" '+(cfg.types.tasks?"checked":"")+'> المهام</label><label><input type="checkbox" id="spsReviews" '+(cfg.types.reviews?"checked":"")+'> المراجعات</label><label><input type="checkbox" id="spsExam" '+(cfg.types.exam?"checked":"")+'> الامتحانات</label><label><input type="checkbox" id="spsStale" '+(cfg.types.stale?"checked":"")+'> الخطط غير المحدثة</label><label><input type="checkbox" id="spsSound" '+(cfg.sound?"checked":"")+' > صوت التنبيه</label></div>'+
      '<div class="sps-actions"><button type="button" class="primary" data-sps="save">حفظ الإعدادات</button><button type="button" data-sps="permission">تفعيل إشعارات المتصفح</button><button type="button" data-sps="check">فحص التذكيرات الآن</button></div><p class="sps-status" id="spsStatus" role="status">إشعارات المتصفح لا تُطلب إلا عند الضغط على زر تفعيلها.</p>'+
      (nextExam!==null?'<p class="sps-muted">موعد الامتحان: '+label(p.examDate)+' · '+(nextExam<0?'انقضى الموعد':nextExam===0?'اليوم': 'بعد '+nextExam+' يوم')+'</p>':'')+
      '</section>';
  }
  function assessmentCandidate(p){
    const byLecture=new Map();
    (p.tasks||[]).filter(t=>t.kind==="study"&&t.lectureId).forEach(t=>{const id=String(t.lectureId);if(!byLecture.has(id))byLecture.set(id,[]);byLecture.get(id).push(t)});
    for(const [lectureId,tasks] of byLecture){
      if(tasks.length&&tasks.every(t=>t.completed)&&!(p.assessments||{})[lectureId]){
        const lib=Array.isArray(window.lectures)?window.lectures:[],lecture=lib.find(x=>String(x.id)===lectureId);
        return {lectureId,name:lecture?.name||tasks[0].title||"المحاضرة"};
      }
    }
    return null;
  }
  function assessmentHTML(a){
    return '<form id="spsAssessmentForm" class="sps-assessment"><h5>اكتملت دراسة: '+esc(a.name)+'</h5><p class="sps-muted">تقييمك اختياري، وسيساعد في تحديد موعد المراجعات القادمة.</p><input type="hidden" id="spsLectureId" value="'+esc(a.lectureId)+'">'+
      '<div class="sps-assessment-grid"><label>صعوبة المحاضرة<select id="spsDifficulty"><option value="1">سهلة</option><option value="2">متوسطة</option><option value="3">صعبة</option></select></label><label>مستوى الفهم<select id="spsUnderstanding"><option value="5">ممتاز</option><option value="4">جيد جداً</option><option value="3" selected>متوسط</option><option value="2">ضعيف</option><option value="1">ضعيف جداً</option></select></label><label>الاستعداد للاختبار<select id="spsReadiness"><option value="5">مستعد جداً</option><option value="4">مستعد</option><option value="3" selected>متوسط</option><option value="2">غير مستعد</option><option value="1">غير مستعد إطلاقاً</option></select></label></div>'+
      '<div class="sps-actions"><button class="primary" type="submit">حفظ التقييم وإنشاء المراجعات</button><button type="button" data-sps="dismiss">لاحقاً</button></div></form>';
  }
  function saveSettings(show=true){
    const cfg=prefs(),intervalText=$("spsIntervals")?.value||cfg.intervals.join(",");
    const intervals=[...new Set(intervalText.split(",").map(x=>Math.round(Number(x.trim()))).filter(x=>Number.isFinite(x)&&x>=1&&x<=180))].sort((a,b)=>a-b).slice(0,10);
    if(!intervals.length){const s=$("spsStatus");if(s)s.textContent="أدخل فاصلاً واحداً صحيحاً على الأقل بين 1 و180 يوماً.";return;}
    const next={enabled:!!$("spsEnabled")?.checked,time:$("spsTime")?.value||"09:00",intervals,types:{tasks:!!$("spsTasks")?.checked,reviews:!!$("spsReviews")?.checked,exam:!!$("spsExam")?.checked,stale:!!$("spsStale")?.checked},browser:cfg.browser,sound:!!$("spsSound")?.checked};
    try{localStorage.setItem(PREF,JSON.stringify(next));const s=$("spsStatus");if(s)s.textContent=show?"تم حفظ إعدادات التذكير على هذا الجهاز.":"تم حفظ التغيير.";render();}catch(_){const s=$("spsStatus");if(s)s.textContent="تعذّر حفظ الإعدادات.";}
  }
  async function requestPermission(){
    const s=$("spsStatus");
    if(!("Notification"in window)){if(s)s.textContent="هذا المتصفح لا يدعم إشعارات سطح المكتب.";return;}
    try{const result=await Notification.requestPermission();const cfg=prefs();cfg.browser=result==="granted";localStorage.setItem(PREF,JSON.stringify(cfg));if(s)s.textContent=result==="granted"?"تم السماح بإشعارات المتصفح.":"لم يتم منح إذن الإشعارات."; }catch(_){if(s)s.textContent="تعذّر طلب الإذن من المتصفح.";}
  }
  function playTone(){
    try{const AudioCtx=window.AudioContext||window.webkitAudioContext;if(!AudioCtx)return;const ctx=new AudioCtx(),osc=ctx.createOscillator(),gain=ctx.createGain();osc.type="sine";osc.frequency.value=740;gain.gain.setValueAtTime(.0001,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.12,ctx.currentTime+.025);gain.gain.exponentialRampToValueAtTime(.0001,ctx.currentTime+.32);osc.connect(gain);gain.connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.34);osc.onended=()=>ctx.close();}catch(_){}
  }
  function notify(title,body,key){
    const cfg=prefs(),day=dateKey(new Date()),sent=read("medstep_smart_reminder_sent",[]);
    if(sent.includes(day+"|"+key))return;
    sent.push(day+"|"+key);try{localStorage.setItem("medstep_smart_reminder_sent",JSON.stringify(sent.slice(-120)));}catch(_){}
    lastNotice=title+" — "+body;
    const status=$("spsStatus");if(status)status.textContent="تذكير: "+lastNotice;
    let toast=$("spsToast");if(!toast){toast=document.createElement("div");toast.id="spsToast";toast.className="sps-toast";toast.setAttribute("role","status");document.body.appendChild(toast);}
    toast.textContent=lastNotice;toast.classList.add("is-visible");setTimeout(()=>toast.classList.remove("is-visible"),7000);
    if(cfg.sound)playTone();
    if(cfg.browser&&"Notification"in window&&Notification.permission==="granted")try{new Notification(title,{body,tag:"medstep-"+key})}catch(_){}
  }
  function checkReminders(force){
    const cfg=prefs();if(!cfg.enabled)return;
    const now=new Date(),clock=String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0");
    if(!force&&clock!==cfg.time)return;
    const today=dateKey(now);
    plans().filter(p=>p.status==="active").forEach(p=>{
      const due=(p.tasks||[]).filter(t=>!t.completed&&t.date<=today);
      if(cfg.types.tasks)due.filter(t=>t.kind!=="review").slice(0,3).forEach(t=>notify("مهمة دراسية مستحقة",p.title+": "+t.title,"task-"+p.id+"-"+t.id));
      if(cfg.types.reviews)due.filter(t=>t.kind==="review").slice(0,3).forEach(t=>notify("موعد مراجعة",p.title+": "+t.title,"review-"+p.id+"-"+t.id));
      if(cfg.types.exam&&p.examDate){const left=Math.round((new Date(p.examDate+"T12:00:00")-new Date(today+"T12:00:00"))/86400000);if(left===3||left===1||left===0)notify("تذكير بالامتحان",p.title+": "+(left===0?"موعد الامتحان اليوم":"باقي "+left+" يوم"),"exam-"+p.id+"-"+left);}
      if(cfg.types.stale){const activity=new Date(p.lastActivityAt||p.createdAt||"").getTime(),days=Number.isFinite(activity)?Math.floor((now.getTime()-activity)/86400000):0;if(days>=7)notify("خطة تحتاج تحديثاً",p.title+": لم تسجل نشاطاً منذ "+days+" أيام","stale-"+p.id);}
    });
    if(force){const s=$("spsStatus");if(s&&!lastNotice)s.textContent="لا توجد تذكيرات جديدة الآن.";}
  }
  function scheduleReviews(plan,lectureId,lectureName,quality){
    const cfg=prefs(),intervals=cfg.intervals;
    let chosen=intervals;
    if(quality<=2)chosen=intervals.slice(0,Math.min(4,intervals.length));
    else if(quality>=4)chosen=intervals.filter((_,i)=>i>0);
    const today=dateKey(new Date()),existing=(plan.tasks||[]).filter(t=>t.kind==="review"&&String(t.lectureId)===String(lectureId)&&!t.completed);
    existing.forEach(t=>{if(t.adaptive)t.completed=true;});
    chosen.forEach((gap,i)=>plan.tasks.push({id:"adaptive_"+Date.now()+"_"+lectureId+"_"+i,lectureId:String(lectureId),title:"مراجعة "+(i+1)+": "+lectureName,kind:"review",date:addDays(today,gap),duration:20,completed:false,adaptive:true,source:"adaptive-review"}));
  }
  function onTaskChanged(planId){
    const all=plans(),p=all.find(x=>String(x.id)===String(planId));if(!p)return;
    const a=assessmentCandidate(p);
    if(a){const root=$("smartPlannerSupport");if(root)render();}
  }
  function submitAssessment(){
    const id=$("spsLectureId")?.value,p=currentPlan();if(!p||!id)return;
    const difficulty=Number($("spsDifficulty")?.value)||2,understanding=Number($("spsUnderstanding")?.value)||3,readiness=Number($("spsReadiness")?.value)||3;
    p.assessments=p.assessments||{};p.assessments[id]={difficulty,understanding,readiness,completedAt:new Date().toISOString()};
    const quality=Math.round((understanding+readiness+(6-difficulty))/3);
    const lib=Array.isArray(window.lectures)?window.lectures:[],lecture=lib.find(x=>String(x.id)===String(id));
    scheduleReviews(p,id,lecture?.name||"المحاضرة",quality);
    const all=plans().map(x=>String(x.id)===String(p.id)?p:x);
    if(save(all)){render();window.renderSmartPlannerAnalytics?.();}
  }
  function onQuizResult(result){
    if(!result?.lectureId)return;
    const all=plans();let changed=false;
    all.forEach(p=>{
      if(!(p.lectureIds||[]).some(id=>String(id)===String(result.lectureId)))return;
      p.quizHistory=p.quizHistory||{};const list=p.quizHistory[result.lectureId]||[];
      list.push({percentage:Number(result.percentage)||0,completedAt:result.completedAt||new Date().toISOString()});
      p.quizHistory[result.lectureId]=list.slice(-10);
      const recent=list.slice(-2),average=recent.reduce((n,x)=>n+x.percentage,0)/recent.length;
      const quality=recent.length<2?3:average>=85?5:average>=70?4:average>=50?3:average>=30?2:1;
      const lib=Array.isArray(window.lectures)?window.lectures:[],lecture=lib.find(x=>String(x.id)===String(result.lectureId));
      scheduleReviews(p,String(result.lectureId),lecture?.name||"المحاضرة",quality);changed=true;
    });
    if(changed&&save(all)){render();window.renderSmartPlannerAnalytics?.();}
  }
  window.smartPlannerOnTaskChanged=onTaskChanged;
  window.smartPlannerOnQuizResult=onQuizResult;
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})();
