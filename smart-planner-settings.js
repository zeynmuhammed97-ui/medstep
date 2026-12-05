/* MedStep Smart Planner — preferences and scoped backup */
(() => {
  "use strict";
  const PREF_KEY="medstep_smart_planner_preferences_v1";
  const PLAN_KEY="medstep_smart_planner_v1";
  const TIMER_KEY="medstep_smart_timer_v1";
  const REMINDER_KEY="medstep_smart_reminders_v1";
  const KEYS=[PLAN_KEY,TIMER_KEY,REMINDER_KEY,PREF_KEY];
  const defaults={dailyMinutes:120,sessionMinutes:50,shortBreakMinutes:10,longBreakMinutes:25,longBreakEvery:3,minutesPerPage:3,reviewIntervals:[1,3,7,14,30]};
  const $=id=>document.getElementById(id);
  const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch(_){return fallback}};
  const prefs=()=>({...defaults,...read(PREF_KEY,{})});
  const status=message=>{const el=$("spsettingsStatus");if(el)el.textContent=message;};
  const safe=(value)=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  function render(){
    const root=$("smartPlannerSettings");if(!root)return;
    const p=prefs();
    root.innerHTML='<div class="spsettings-heading"><div><span class="smart-planner-eyebrow">PREFERENCES & BACKUP</span><h3 id="smartPlannerSettingsTitle">إعدادات المخطط الذكي</h3><p>هذه القيم افتراضية للخطط الجديدة فقط؛ تعديلها لا يغيّر الجداول الحالية.</p></div><span class="sps-tag">حفظ محلي</span></div>'+
      '<div class="spsettings-grid">'+
      field("الوقت اليومي المتاح بالدقائق","spsDaily",p.dailyMinutes,10,1440)+
      field("مدة جلسة الدراسة بالدقائق","spsSession",p.sessionMinutes,5,240)+
      field("الاستراحة القصيرة بالدقائق","spsShort",p.shortBreakMinutes,1,90)+
      field("الاستراحة الطويلة بالدقائق","spsLong",p.longBreakMinutes,1,120)+
      field("جلسات قبل الاستراحة الطويلة","spsEvery",p.longBreakEvery,1,10)+
      field("دقائق تقديرية لكل صفحة","spsPage",p.minutesPerPage,1,30)+
      '<label>فواصل المراجعة بالأيام<input id="spsReviewIntervals" type="text" value="'+safe(p.reviewIntervals.join(", "))+'" placeholder="1, 3, 7, 14, 30"></label></div>'+
      '<div class="spsettings-actions"><button type="button" class="primary" data-spsettings="save">حفظ الإعدادات</button><button type="button" data-spsettings="defaults">استعادة القيم الافتراضية</button></div>'+
      '<p class="spsettings-note">تُطبّق إعدادات وقت الدراسة والاستراحات وتقدير الصفحات على الخطط التي تنشئها بعد الحفظ. فواصل المراجعة تؤثر على المراجعات التكيفية الجديدة.</p>'+
      '<div class="spsettings-backup"><h4>نسخ المخطط الذكي واستعادته</h4><p class="spsettings-note">يتضمن الملف الخطط والمهام والجلسات والمؤقت وإعدادات المخطط والتذكيرات. استعادة هذا الملف لا تمسح المحاضرات أو البطاقات أو بقية بيانات الموقع.</p>'+
      '<div class="spsettings-actions"><button type="button" class="primary" data-spsettings="export">تنزيل نسخة المخطط</button><label class="spsettings-restore">استعادة نسخة المخطط<input id="spsettingsImportFile" type="file" accept=".json,application/json" hidden></label></div>'+
      '<p id="spsettingsStatus" class="spsettings-status" role="status" aria-live="polite">احتفظ بنسخة احتياطية دورية على جهازك.</p></div>';
    $("spsettingsImportFile")?.addEventListener("change",importBackup);
  }
  function field(label,id,value,min,max){return '<label>'+label+'<input id="'+id+'" type="number" min="'+min+'" max="'+max+'" step="1" value="'+safe(value)+'" required></label>';}
  function saveSettings(){
    const ids=["spsDaily","spsSession","spsShort","spsLong","spsEvery","spsPage"];
    const vals=ids.map(id=>Number($(id)?.value));
    const limits=[[10,1440],[5,240],[1,90],[1,120],[1,10],[1,30]];
    if(vals.some((v,i)=>!Number.isInteger(v)||v<limits[i][0]||v>limits[i][1])){status("تحقق من القيم المدخلة؛ بعض الأرقام خارج الحدود المسموحة.");return;}
    const intervals=[...new Set(($("spsReviewIntervals")?.value||"").split(",").map(x=>Number(x.trim())).filter(x=>Number.isInteger(x)&&x>=1&&x<=180))].sort((a,b)=>a-b).slice(0,10);
    if(!intervals.length){status("أدخل فاصلاً واحداً صحيحاً على الأقل للمراجعة بين 1 و180 يوماً.");return;}
    const next={dailyMinutes:vals[0],sessionMinutes:vals[1],shortBreakMinutes:vals[2],longBreakMinutes:vals[3],longBreakEvery:vals[4],minutesPerPage:vals[5],reviewIntervals:intervals};
    try{
      localStorage.setItem(PREF_KEY,JSON.stringify(next));
      const reminder=read(REMINDER_KEY,{});
      localStorage.setItem(REMINDER_KEY,JSON.stringify({...reminder,intervals}));
      status("تم حفظ الإعدادات. ستُستخدم القيم الجديدة عند إنشاء الخطط والمراجعات القادمة.");
    }catch(_){status("تعذّر حفظ الإعدادات. قد تكون مساحة التخزين ممتلئة.");}
  }
  function exportBackup(){
    try{
      const data={};KEYS.forEach(key=>{const value=localStorage.getItem(key);if(value!==null)data[key]=value;});
      if(!data[PLAN_KEY])data[PLAN_KEY]="[]";
      const payload={app:"MedStepSmartPlanner",backupVersion:1,exportedAt:new Date().toISOString(),data};
      const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
      const url=URL.createObjectURL(blob),a=document.createElement("a");
      a.href=url;a.download="medstep-planner-backup-"+new Date().toISOString().slice(0,10)+".json";
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
      status("تم تجهيز نسخة المخطط. احتفظ بالملف في مكان آمن.");
    }catch(_){status("تعذّر إنشاء النسخة الاحتياطية.");}
  }
  function validBackup(value){
    if(!value||value.app!=="MedStepSmartPlanner"||value.backupVersion!==1||!value.data||typeof value.data!=="object"||Array.isArray(value.data)||typeof value.data[PLAN_KEY]!=="string")return false;
    const entries=Object.entries(value.data);
    if(!entries.length||entries.some(([k,v])=>!KEYS.includes(k)||typeof v!=="string"))return false;
    try{
      if(value.data[PLAN_KEY]!==undefined&&!Array.isArray(JSON.parse(value.data[PLAN_KEY])))return false;
      if(value.data[TIMER_KEY]!==undefined){const t=JSON.parse(value.data[TIMER_KEY]);if(t!==null&&(typeof t!=="object"||Array.isArray(t)))return false;}
      if(value.data[REMINDER_KEY]!==undefined){const p=JSON.parse(value.data[REMINDER_KEY]);if(!p||typeof p!=="object"||Array.isArray(p))return false;}
      if(value.data[PREF_KEY]!==undefined){const p=JSON.parse(value.data[PREF_KEY]);if(!p||typeof p!=="object"||Array.isArray(p))return false;}
    }catch(_){return false;}
    return true;
  }
  function importBackup(event){
    const file=event.target?.files?.[0];if(!file)return;
    const reader=new FileReader();
    reader.onload=async()=>{
      const previous={};let changed=false;
      try{
        const backup=JSON.parse(reader.result);
        if(!validBackup(backup))throw new Error("invalid planner backup");
        if(!(await window.medStepConfirm("ستُستبدل بيانات المخطط الذكي والمؤقت والتذكيرات الحالية بالبيانات الموجودة في الملف. بقية بيانات MedStep لن تتغير. هل تريد المتابعة؟"))){status("تم إلغاء الاستعادة؛ لم تتغير بياناتك.");return;}
        KEYS.forEach(key=>{const v=localStorage.getItem(key);if(v!==null)previous[key]=v;});
        KEYS.forEach(key=>localStorage.removeItem(key));changed=true;
        Object.entries(backup.data).forEach(([key,value])=>localStorage.setItem(key,value));
        status("تمت استعادة بيانات المخطط. سيتم تحديث الصفحة الآن.");
        window.medStepAlert("تمت استعادة نسخة المخطط الذكي بنجاح.");
        window.location.reload();
      }catch(error){
        if(changed){try{KEYS.forEach(key=>localStorage.removeItem(key));Object.entries(previous).forEach(([key,value])=>localStorage.setItem(key,value));}catch(_){}}
        status("تعذّرت الاستعادة. تأكد أن الملف نسخة صحيحة من المخطط الذكي.");
      }finally{event.target.value="";}
    };
    reader.onerror=()=>{status("تعذّرت قراءة الملف.");event.target.value="";};
    reader.readAsText(file);
  }
  function click(event){
    const button=event.target.closest("[data-spsettings]");if(!button)return;
    const action=button.dataset.spsettings;
    if(action==="save")saveSettings();
    if(action==="defaults"){localStorage.removeItem(PREF_KEY);render();status("تمت إعادة القيم الافتراضية. اضغط حفظ لتثبيتها.");}
    if(action==="export")exportBackup();
  }
  window.getSmartPlannerDefaults=prefs;
  function bindSettings(){render();const root=$("smartPlannerSettings");if(root&&!root.dataset.bound){root.dataset.bound="true";root.addEventListener("click",click);}}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bindSettings,{once:true});else bindSettings();
})();
