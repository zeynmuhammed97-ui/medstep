/* MedStep Focus Engine — independent Pomodoro timer */
(() => {
  "use strict";
  const accountUid = window.MedStepStudyPreview?.uid;
  const scope = accountUid ? ":" + accountUid : "";
  const STATE_KEY = "medstep_focus_engine_v1" + scope;
  const SESSIONS_KEY = "medstep_focus_sessions_v1" + scope;
  const SETTINGS_KEY = "medstep_focus_settings_v1" + scope;
  const LEGACY_KEY = "medstep_smart_timer_v1";
  const BACKGROUND_KEY = "medstep_focus_background";
  const backgrounds = Object.freeze({"studio":"مكتبة نَوى 3D","mountains":"الجبال والبحيرة","forest":"الغابة الضبابية","study":"غرفة الدراسة والمطر","coast":"البحر عند الغروب","legacy":"الخلفية السابقة","plain":"لون هادئ"});
  const $ = id => document.getElementById(id);
  const defaults = { focusMinutes:25, shortBreakMinutes:5, longBreakMinutes:15, cycleCount:4, sound:true, motion:null, position:"right" };
  let settings = load(SETTINGS_KEY, defaults);
  settings = { ...defaults, ...(settings && typeof settings === "object" ? settings : {}) };
  let sessions = load(SESSIONS_KEY, []);
  let lastSessionRecord = null;
  if (!Array.isArray(sessions)) sessions = [];
  let recordedFocusSeconds = sessions.reduce((total, session) =>
    total + (session?.phase === "focus" ? Math.max(0, Number(session.actualSeconds) || 0) : 0), 0);
  let state = load(STATE_KEY, null);
  let ticker = null;
  let audioContext = null;
  let confirmingFinish = false;
  let lastClockSecond = -1;
  const RING_LENGTH = 2 * Math.PI * 108;
  let nativeFullscreenRequested=false, nativeFullscreenEntered=false, fullscreenRequestPending=false, nativeFullscreenGeneration=0;
  const focusRoot = () => $("focusView");

  function load(key, fallback) { try { const value=localStorage.getItem(key); return value ? JSON.parse(value) : fallback; } catch (_) { return fallback; } }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (_) { window.medStepAlert?.("تعذّر حفظ بيانات مؤقت التركيز. تحقق من مساحة التخزين."); return false; } }
  function clamp(value,min,max,fallback){const n=Math.round(Number(value));return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;}
  function freshState(){return {phase:"focus",status:"idle",remaining:settings.focusMinutes*60,planned:settings.focusMinutes*60,startedAt:null,resumedAt:null,elapsedBeforePause:0,cycle:1,subjectId:"",subjectName:"",lectureId:"",lectureName:"",planId:"",taskId:""};}
  function migrateLegacy(){
    const old=load(LEGACY_KEY,null); if(!old || !old.startedAt || !old.targetSeconds) return null;
    const now=Date.now(), paused=Number(old.pausedSeconds)||0, stopAt=old.pausedAt||now;
    const elapsed=Math.max(0,Math.floor((stopAt-old.startedAt)/1000)-paused);
    const remaining=Math.max(0,Number(old.targetSeconds)-elapsed);
    return {phase:old.mode==="break"?"shortBreak":"focus",status:remaining<=0?"awaiting":old.pausedAt?"paused":"running",remaining,planned:Number(old.targetSeconds),startedAt:old.startedAt,resumedAt:old.pausedAt?null:now,elapsedBeforePause:elapsed,cycle:1,subjectId:"",subjectName:"",lectureId:"",lectureName:"",planId:String(old.planId||""),taskId:String(old.taskId||""),taskTitle:String(old.taskTitle||"")};
  }
  if(!state){state=(!accountUid && migrateLegacy())||freshState();save(STATE_KEY,state);}
  function remainingMilliseconds() {
    if (!state) return 0;
    if (state.status === "running") {
      const deadline = Number(state.deadlineAt) || Number(state.resumedAt) + Number(state.remaining) * 1000;
      return Math.max(0, deadline - Date.now());
    }
    return Math.max(0, Number(state.remainingMs ?? (state.remaining * 1000)) || 0);
  }
  function remainingNow() {
    return Math.ceil(remainingMilliseconds() / 1000);
  }
  function fmt(seconds){const n=Math.max(0,Math.floor(seconds));return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
  function localDay(value){const d=new Date(value);return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
  function todayStats(){const today=localDay(Date.now());return sessions.filter(s=>s.phase==="focus"&&localDay(s.endedAt)===today);}
  const digitAnimations = new WeakMap();

  function renderFlip(display, seconds) {
    if (!display) return;
    const formatted = fmt(seconds);
    if (display.getAttribute("aria-label") === formatted && display.firstChild) return;
    const tokens = [...formatted];
    const signature = tokens.map(char => char === ":" ? "colon" : "digit").join("|");
    const mayAnimate = state.status === "running" && !document.hidden && display.getClientRects().length &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (display.dataset.signature !== signature) {
      display.replaceChildren(...tokens.map(char => {
        const tile = document.createElement("span");
        tile.className = char === ":" ? "timer-flip-separator" : "focus-digital-tile";
        tile.setAttribute("aria-hidden", "true");
        tile.textContent = char;
        return tile;
      }));
      display.dataset.signature = signature;
    } else {
      tokens.forEach((char, index) => {
        const tile = display.children[index];
        if (tile.textContent === char) return;
        digitAnimations.get(tile)?.cancel();
        // Each card has one glyph. Only the complete card moves, so a rapid
        // update can never leave halves showing different digits.
        tile.textContent = char;
        if (mayAnimate && tile.animate) {
          digitAnimations.set(tile, tile.animate([
            { transform: "rotateX(-52deg)", opacity: .78 },
            { transform: "rotateX(0deg)", opacity: 1 }
          ], { duration: 185, easing: "cubic-bezier(.2,.65,.3,1)" }));
        }
      });
    }
    display.setAttribute("aria-label", formatted);
  }
  function phaseName(){return state.phase==="focus"?"وقت التركيز":state.phase==="longBreak"?"استراحة طويلة":"استراحة قصيرة";}
  function currentTime(){return remainingNow();}
  function render(){
    const label=$("focusPhaseLabel"),cycle=$("focusCycleLabel"),status=$("focusStatusText"),main=document.querySelector(".focus-primary-button"),actions=$("focusTransitionActions"),endButton=document.querySelector(".focus-end-button");
    const root=focusRoot();
    if(root){root.dataset.phase=state.phase;root.dataset.status=state.status;}
    const context=$("focusContextLabel");
    if(context)context.textContent=[state.subjectName,state.lectureName].filter(Boolean).join(" · ")||"جلسة مستقلة";
    renderClock(true);
    if(label)label.textContent=phaseName();
    if(cycle)cycle.textContent="الجلسة "+state.cycle+" من "+settings.cycleCount;
    if(status)status.textContent=state.status==="running"?"الجلسة قيد التشغيل":state.status==="paused"?"الجلسة متوقفة مؤقتاً":state.status==="awaiting"?"انتهى الوقت؛ اختر الخطوة التالية":state.status==="completed"?"اكتملت الجلسة":"جاهز لبدء جلسة جديدة";
    if(main){const action=state.status==="running"?"pause":state.status==="paused"?"resume":state.status==="awaiting"?"noop":"start";const label=state.status==="running"?"إيقاف مؤقت":state.status==="paused"?"استئناف":state.status==="awaiting"?"بانتظار اختيار الخطوة":state.status==="completed"?"بدء جلسة جديدة":state.phase==="focus"?"ابدأ التركيز":"ابدأ الاستراحة";main.dataset.focusAction=action;main.title=label;main.setAttribute("aria-label",label);if(main.dataset.renderedAction!==action){main.dataset.renderedAction=action;main.innerHTML=action==="pause"?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5h3v14H8zM15 5h3v14h-3z"/></svg><span></span>':'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7z"/></svg><span></span>';}main.querySelector("span").textContent=label;main.disabled=state.status==="awaiting";}if(endButton)endButton.disabled=!["running","paused","awaiting"].includes(state.status);
    if(actions){actions.hidden=state.status!=="awaiting";actions.replaceChildren();if(state.status==="awaiting"){if(state.phase==="focus"){const next=state.cycle%settings.cycleCount===0?"longBreak":"shortBreak";actions.append(makeAction(next==="longBreak"?"ابدأ الاستراحة الطويلة":"ابدأ الاستراحة القصيرة", "start-break",next));actions.append(makeAction("إنهاء الجلسة","finish"));}else{actions.append(makeAction("بدء جلسة التركيز التالية","next-focus"));}}}
    const summary=$("focusCompletionSummary");if(summary&&state.status!=="completed"){summary.hidden=true;summary.innerHTML="";}
    renderStats();
  }
  // The companion is just a view of the timer; it never changes the deadline.
  // Count only real focus time, not rest time, idle time, or time paused.
  function motionEnabled(){return settings.motion == null ? !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches : settings.motion !== false;}
  function renderCompanion(remaining) {
    const root = focusRoot();
    if (!root) return;
    const working = state.phase === "focus";
    const active = ["running", "paused"].includes(state.status);
    const elapsed = working && active ? Math.max(0, Math.min(state.planned, state.planned - remaining)) : 0;
    const motion = motionEnabled();
    const studying = working && state.status !== "awaiting" && state.status !== "completed";
    root.dataset.motion = String(motion);
    const enable=$("focusEnableMotion");if(enable)enable.hidden=motion;
    // Reading and note-taking have long, quiet intervals; no extra timer.
    root.dataset.pose = !studying ? "rest" : motion && elapsed % 33 >= 18 ? "writing" : "reading";
    const total = recordedFocusSeconds + elapsed;
    root.dataset.plantProgress=String(Math.max(0,Math.min(1,total/1500)));
    const plantLabel=$("focusPlantProgress");if(plantLabel)plantLabel.textContent=total>=1500?"اكتمل نمو النبتة":Math.floor(Math.min(1,total/1500)*100)+"% · "+fmt(total)+" من 25:00";
    const plantMeter=$("focusPlantMeter");if(plantMeter)plantMeter.value=Math.min(1500,total);
    const stage = total >= 1500 ? 2 : total >= 300 ? 1 : 0;
    root.dataset.plantStage = String(stage);
    const withinStage = stage === 0 ? total / 300 : stage === 1 ? (total - 300) / 1200 : 1;
    for(const id of ["focusPlantSlot","focusScenePlant"])$(id)?.style.setProperty("--plant-growth", String(.89 + .11 * withinStage));
  }
  function renderClock(force=false){
    const remaining=currentTime();
    if(!force&&remaining===lastClockSecond)return;
    lastClockSecond=remaining;
    renderFlip($("focusClockDisplay"),remaining);
    const progress=$("focusProgressBar"),arc=$("focusArcProgress");
    // Use the real SVG circumference, not CSS percentages or pathLength.
    // The exact deadline also preserves a partial second when the user pauses.
    const fraction=state.planned?Math.max(0,Math.min(1,remainingMilliseconds()/(state.planned*1000))):0;
    if(progress)progress.style.width=(fraction*100)+"%";
    if(arc){
      const offset=RING_LENGTH*(1-fraction);
      arc.style.strokeDasharray=RING_LENGTH+" "+RING_LENGTH;
      arc.style.strokeDashoffset=String(offset);
      arc.style.opacity=fraction===0?"0":"1";
      arc.setAttribute?.("stroke-dashoffset",String(offset));
    }
    renderCompanion(remaining);
    renderFab();
    if(!$("focusMiniPanel")?.hidden)renderMini();
  }
  function makeAction(label,action,value){const b=document.createElement("button");b.type="button";b.dataset.focusAction=action;if(value)b.dataset.value=value;b.title=label;b.setAttribute("aria-label",label);if(action==="close-summary"){b.className="medstep-close";return b;}const paths={ "start-break":'<path d="m8 5 11 7-11 7z"/>',"next-focus":'<path d="m8 5 11 7-11 7z"/>',"finish":'<rect x="6" y="6" width="12" height="12" rx="2"/>',"new":'<path d="m8 5 11 7-11 7z"/>'};b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+(paths[action]||'<path d="m8 5 11 7-11 7z"/>')+'</svg>';const caption=document.createElement("span");caption.textContent=label;b.append(caption);return b;}
  function focusStats(now=Date.now()){
    const rows=sessions.filter(s=>s?.phase==="focus"&&Number.isFinite(Date.parse(s.endedAt)));
    const days=Array.from({length:7},(_,i)=>{
      const date=new Date(now);date.setDate(date.getDate()-6+i);
      return {key:localDay(date),label:date.toLocaleDateString("ar",{weekday:"short"}),seconds:0,completed:0};
    });
    const map=new Map(days.map(d=>[d.key,d]));
    for(const row of rows){
      const day=map.get(localDay(row.endedAt));if(!day)continue;
      day.seconds+=Math.max(0,Number(row.actualSeconds)||0);
      if(row.status==="completed")day.completed++;
    }
    const today=days[6];
    return {today,days,weeklySeconds:days.reduce((n,d)=>n+d.seconds,0),
      weeklyCompleted:days.reduce((n,d)=>n+d.completed,0),lifetimeSeconds:recordedFocusSeconds};
  }
  function renderStats(){
    const summary=focusStats(),day=summary.today;
    for(const [id,value] of [["focusTodayTime",fmt(day.seconds)],["focusTodaySessions",day.completed],
      ["analyticsFocusToday",fmt(day.seconds)],["analyticsFocusWeek",fmt(summary.weeklySeconds)],["analyticsFocusCount",summary.weeklyCompleted]]){
      const el=$(id);if(el)el.textContent=String(value);
    }
    const chart=$("analyticsFocusChart");if(!chart)return;
    const scale=Math.max(60,...summary.days.map(d=>d.seconds));
    chart.replaceChildren(...summary.days.map(day=>{
      const item=document.createElement("div");item.className="focus-week-day";
      const value=document.createElement("strong");value.textContent=(Math.round(day.seconds/60*10)/10).toLocaleString("ar")+" د";
      const track=document.createElement("div");track.className="focus-week-track";
      const bar=document.createElement("span");bar.style.height=(day.seconds/scale*100)+"%";track.append(bar);
      const label=document.createElement("span");label.textContent=day.label;
      item.setAttribute("aria-label",day.label+"، "+fmt(day.seconds)+"، "+day.completed+" جلسة مكتملة");
      item.append(value,track,label);return item;
    }));
  }
  function renderFab() {
    const fab = $("focusFab");
    const toggle = $("focusFabPause");
    if (!fab || !toggle) return;
    const running = state.status === "running";
    const active = running || state.status === "paused";
    fab.parentElement.dataset.position = settings.position;
    fab.parentElement.dataset.timerActive=String(active);
    fab.classList.toggle("is-running", running);
    fab.querySelector("strong").textContent = fmt(currentTime());
    fab.querySelector("small").textContent = state.phase === "focus" ? "FOCUS" : "BREAK";
    if (!active && document.activeElement === toggle) fab.focus();
    toggle.hidden = !active;
    if (!active) return;
    const action = running ? "pause" : "resume";
    if (toggle.dataset.focusAction !== action) {
      const label = running ? "إيقاف المؤقت مؤقتًا" : "استئناف المؤقت";
      toggle.dataset.focusAction = action;
      toggle.setAttribute("aria-label", label);
      toggle.title = label;
      toggle.innerHTML = running
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14m6-14v14"/></svg>'
        : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 11 7-11 7z"/></svg>';
    }
  }
  function renderMini(){const panel=$("focusMiniPanel"),time=$("focusMiniTime"),label=$("focusMiniLabel"),pause=$("focusMiniPause"),status=$("focusMiniStatus");if(!panel)return;panel.dataset.position=settings.position;if(time)time.textContent=fmt(currentTime());if(label)label.textContent=phaseName();if(status)status.textContent=state.status==="running"?"المؤقت يعمل":state.status==="paused"?"المؤقت متوقف مؤقتاً":state.status==="awaiting"?"انتهى الوقت":state.status==="completed"?"الجلسة منتهية":"جاهز للبدء";if(pause){const active=state.status==="running"||state.status==="paused";pause.hidden=!active;pause.textContent=state.status==="running"?"إيقاف مؤقت":"استئناف";pause.dataset.focusAction=state.status==="running"?"pause":"resume";}}
  function warmAudio(){
    if(!settings.sound)return;
    try{const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return;audioContext=audioContext||new Ctx();if(audioContext.state==="suspended")void audioContext.resume().catch(()=>{});}catch(_){}
  }
  function startPhase(phase){
    warmAudio();
    const mins=phase==="focus"?settings.focusMinutes:phase==="longBreak"?settings.longBreakMinutes:settings.shortBreakMinutes;
    state.phase=phase;state.status="running";state.completedAt=null;state.sessionId="focus_"+Date.now()+"_"+Math.random().toString(36).slice(2,9);state.planned=mins*60;state.remaining=mins*60;state.startedAt=Date.now();state.resumedAt=Date.now();state.elapsedBeforePause=0;
    state.remainingMs = state.remaining * 1000;
    state.deadlineAt = state.resumedAt + state.remainingMs;
    if(phase==="focus"){state.subjectId=$("focusSubjectSelect")?.value||state.subjectId||"";state.subjectName=selectedText("focusSubjectSelect");state.lectureId=$("focusLectureSelect")?.value||state.lectureId||"";state.lectureName=selectedText("focusLectureSelect");}
    save(STATE_KEY,state);hideSummary();render();startTicker();
  }
  function selectedText(id){const s=$(id);return s&&s.selectedIndex>0?s.options[s.selectedIndex].text:"";}
  function completeIfDue(remainingMs = remainingMilliseconds()) {
    if (state.status !== "running" || remainingMs > 0) return false;
    state.completedAt = Number(state.deadlineAt) || (Number(state.resumedAt)+Number(state.remaining)*1000) || Date.now();
    state.remaining = state.remainingMs = 0;
    state.status = "awaiting";
    state.resumedAt = state.deadlineAt = null;
    save(STATE_KEY, state);
    lastSessionRecord=recordSession("completed");
    clearTimeout(ticker);
    ticker = null;
    playAlert();
    showVisualAlert();
    return true;
  }
  function pause() {
    if (state.status !== "running") return;
    const remainingMs = remainingMilliseconds();
    if (completeIfDue(remainingMs)) { render(); return; }
    state.remainingMs = remainingMs;
    state.remaining = Math.ceil(state.remainingMs / 1000);
    state.elapsedBeforePause = Math.floor((state.planned * 1000 - state.remainingMs) / 1000);
    state.resumedAt = state.deadlineAt = null;
    state.status = "paused";
    clearTimeout(ticker);
    ticker = null;
    save(STATE_KEY, state);
    render();
  }
  function resume() {
    if (state.status !== "paused") return;
    const remainingMs = remainingMilliseconds();
    warmAudio();
    state.status = "running";
    state.resumedAt = Date.now();
    state.deadlineAt = state.resumedAt + remainingMs;
    save(STATE_KEY, state);
    render();
    startTicker();
  }
  function startTicker() {
    clearTimeout(ticker);
    ticker=null;
    if(state.status!=="running")return;
    const ms=remainingMilliseconds();
    if(completeIfDue(ms)){render();return;}
    // Schedule against the absolute deadline rather than rebuilding the UI
    // four times a second. A hidden tab needs only the deadline wake-up.
    const next=document.hidden?ms:Math.min(ms,Math.max(25,ms%1000||1000)+8);
    ticker=setTimeout(()=>{
      ticker=null;
      if(state.status!=="running")return;
      if(completeIfDue()){render();return;}
      if(!document.hidden)renderClock();
      startTicker();
    },Math.min(next,2147483647));
  }
  function playAlert(){if(!settings.sound)return;try{const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return;audioContext=audioContext||new Ctx();if(audioContext.state==="suspended")audioContext.resume();const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.type="sine";osc.frequency.value=660;gain.gain.setValueAtTime(.0001,audioContext.currentTime);gain.gain.exponentialRampToValueAtTime(.12,audioContext.currentTime+.04);gain.gain.exponentialRampToValueAtTime(.0001,audioContext.currentTime+.55);osc.connect(gain);gain.connect(audioContext.destination);osc.start();osc.stop(audioContext.currentTime+.58);}catch(_){}}
  function showVisualAlert(){const msg=state.phase==="focus"?"انتهت جلسة التركيز. اختر الاستراحة أو إنهاء الجلسة.":"انتهت الاستراحة. يمكنك بدء جلسة التركيز التالية.";if(!document.hidden)window.medStepAlert?.(msg);if("Notification"in window&&Notification.permission==="granted"&&typeof showMedStepNotification==="function")void showMedStepNotification("MedStep Focus",{body:msg,tag:"medstep-focus"}).catch(()=>{});}
  function recordSession(status){
    const end = status==="completed" && Number(state.completedAt)>0 ? Number(state.completedAt) : Date.now();
    const startedAt=new Date(state.startedAt||end).toISOString();
    // A completed phase may be recovered after reload, or the student may click
    // the next phase more than once. One started phase can only produce one row.
    const existing=sessions.find(s=>s && ((state.sessionId&&s.id===state.sessionId) || (s.phase===state.phase&&s.startedAt===startedAt)));
    if(existing)return existing;
    const actual = state.status === "awaiting" ? state.planned :
      Math.max(0, Math.min(state.planned, Math.floor((state.planned * 1000 - remainingMilliseconds()) / 1000)));
    const record={id:state.sessionId||"focus_"+end,phase:state.phase,status,startedAt,endedAt:new Date(end).toISOString(),plannedSeconds:state.planned,actualSeconds:actual,subjectId:state.subjectId||"",subjectName:state.subjectName||"",lectureId:state.lectureId||"",lectureName:state.lectureName||"",planId:state.planId||"",taskId:state.taskId||""};sessions.push(record);if(record.phase==="focus")recordedFocusSeconds+=record.actualSeconds;save(SESSIONS_KEY,sessions);
    if(accountUid)window.MedStepStudyPreview?.saveFocusSession?.(record);
    if(record.planId&&!accountUid){try{const plans=JSON.parse(localStorage.getItem("medstep_smart_planner_v1"))||[];const plan=plans.find(p=>String(p.id)===String(record.planId));if(plan){plan.sessions=Array.isArray(plan.sessions)?plan.sessions:[];plan.sessions.push({id:record.id,taskId:record.taskId,title:state.taskTitle||record.subjectName||record.lectureName||"جلسة تركيز",mode:record.phase==="focus"?"study":"break",startedAt:record.startedAt,endedAt:record.endedAt,plannedSeconds:record.plannedSeconds,actualSeconds:record.actualSeconds,status});if(record.phase==="focus"&&record.taskId&&record.actualSeconds>=record.plannedSeconds*.8){const task=(plan.tasks||[]).find(t=>String(t.id)===String(record.taskId));if(task){task.completed=true;plan.lastActivityAt=record.endedAt;}}localStorage.setItem("medstep_smart_planner_v1",JSON.stringify(plans));window.renderSmartPlannerAnalytics?.();}}catch(_){}}
    renderStats();return record;
  }
  async function finish(){
    if(confirmingFinish||!["running","paused","awaiting"].includes(state.status))return;
    confirmingFinish=true;
    const session=state,startedAt=state.startedAt,phase=state.phase;
    try{
      if(state.status==="running"||state.status==="paused"){
        if(!(await window.medStepConfirm?.("إنهاء جلسة التركيز قبل المتابعة؟","إنهاء الجلسة")))return;
      }
      if(state!==session||state.startedAt!==startedAt||state.phase!==phase||!["running","paused","awaiting"].includes(state.status))return;
      if(state.status==="running")completeIfDue();
      lastSessionRecord=recordSession(state.status==="awaiting"?"completed":"early");
      state.status="completed";state.remaining=state.remainingMs=0;state.resumedAt=state.deadlineAt=null;
      save(STATE_KEY,state);clearTimeout(ticker);ticker=null;showSummary();render();
    }finally{confirmingFinish=false;}
  }
  function showSummary(){const box=$("focusCompletionSummary");if(!box)return;const record=lastSessionRecord||{};const duration=Number(record.actualSeconds)||0;const mins=Math.floor(duration/60),secs=duration%60;const time=mins?mins+" دقيقة"+(secs?" و"+secs+" ثانية":""):secs+" ثانية";const title=record.status==="early"?"تم إنهاء الجلسة":"أحسنت، اكتملت الجلسة";const caption=(record.phase==="focus"?"جلسة تركيز":"جلسة استراحة")+" · "+(record.subjectName||state.subjectName||"جلسة مستقلة");box.hidden=false;box.innerHTML='<div class="focus-summary-layout"><div class="focus-summary-copy"><strong class="focus-summary-title"></strong><span class="focus-summary-caption"></span></div><strong class="focus-summary-duration"></strong></div>';box.querySelector(".focus-summary-title").textContent=title;box.querySelector(".focus-summary-caption").textContent=caption;box.querySelector(".focus-summary-duration").textContent=time;box.append(makeAction("إغلاق","close-summary"));}
  function hideSummary(){const box=$("focusCompletionSummary");if(box){box.hidden=true;box.innerHTML="";}}
  function reset(){if(state.status==="running"||state.status==="paused"||state.status==="awaiting"){const current=state,sessionId=state.sessionId;window.medStepConfirm?.(state.status==="awaiting"?"إعادة ضبط المؤقت؟ تم حفظ الجلسة المكتملة.":"إعادة ضبط المؤقت ستنهي الجلسة الحالية دون تسجيلها. هل تريد المتابعة؟","إعادة الضبط").then(ok=>{if(ok&&state===current&&state.sessionId===sessionId){state=freshState();save(STATE_KEY,state);if(ticker)clearTimeout(ticker);ticker=null;hideSummary();render();}});return;}state=freshState();save(STATE_KEY,state);hideSummary();render();}
  function saveSettings(){settings.focusMinutes=clamp($("focusSettingDuration")?.value,1,300,25);settings.shortBreakMinutes=clamp($("focusSettingShortBreak")?.value,1,90,5);settings.longBreakMinutes=clamp($("focusSettingLongBreak")?.value,1,180,15);settings.cycleCount=clamp($("focusSettingCycle")?.value,2,12,4);settings.position=document.querySelector("[data-focus-position].is-selected")?.dataset.focusPosition||settings.position;settings.sound=!!$("focusSettingSound")?.checked;if($("focusSettingMotion")&&$("focusSettingMotion").checked!==motionEnabled())settings.motion=$("focusSettingMotion").checked;save(SETTINGS_KEY,settings);if(state.status==="idle"||state.status==="completed"){state=freshState();save(STATE_KEY,state);}render();window.medStepAlert?.("تم حفظ إعدادات مؤقت التركيز.");}
  function initSettings(){const map={focusSettingDuration:settings.focusMinutes,focusSettingShortBreak:settings.shortBreakMinutes,focusSettingLongBreak:settings.longBreakMinutes,focusSettingCycle:settings.cycleCount,focusSettingPosition:settings.position};Object.entries(map).forEach(([id,v])=>{const el=$(id);if(el)el.value=String(v);});if($("focusSettingSound"))$("focusSettingSound").checked=!!settings.sound;if($("focusSettingMotion"))$("focusSettingMotion").checked=motionEnabled();renderPickerLabels();}
  function populateLinkSelects(){
    const sourceLecture=$("manualQuizLecture")||$("settingsLectureThumbnailSelect");
    const targetSubject=$("focusSubjectSelect"),targetLecture=$("focusLectureSelect");
    if(targetSubject){
      const value=targetSubject.value||state.subjectId;
      const labels=typeof getStudySubjectNames==="function"?getStudySubjectNames():[];
      targetSubject.replaceChildren(new Option("بدون تحديد مادة",""),...labels.map(label=>new Option(label,label)));
      targetSubject.value=labels.includes(value)?value:"";
    }
    if(sourceLecture&&targetLecture){const value=targetLecture.value||state.lectureId;targetLecture.innerHTML='<option value="">بدون ربط بمحاضرة</option>';[...sourceLecture.options].slice(1).forEach(o=>{const n=document.createElement("option");n.value=o.value;n.textContent=o.textContent;targetLecture.append(n);});targetLecture.value=value;}
  }

  function renderPickerLabels(){
    const sb=$("focusSubjectPickerButton"),lb=$("focusLecturePickerButton");
    if(sb)sb.textContent=selectedText("focusSubjectSelect")||"بدون تحديد مادة";
    if(lb)lb.textContent=selectedText("focusLectureSelect")||"بدون ربط بمحاضرة";
    document.querySelectorAll("[data-focus-position]").forEach(b=>b.classList.toggle("is-selected",b.dataset.focusPosition===settings.position));
  }
  let pickerTrigger;
  function closePicker(){
    const modal=$("focusPickerModal");
    if(!modal||modal.hidden)return;
    modal.hidden=true;
    pickerTrigger?.setAttribute("aria-expanded", "false");
    pickerTrigger?.focus();
    pickerTrigger=null;
  }
  function openPicker(kind,trigger){
    populateLinkSelects();
    const select=$(kind==="subject"?"focusSubjectSelect":"focusLectureSelect");
    let modal=$("focusPickerModal");
    if(!modal){
      modal=document.createElement("div");modal.id="focusPickerModal";modal.className="focus-picker-modal";modal.hidden=true;
      modal.innerHTML='<div class="focus-picker-backdrop" data-focus-picker-close></div><section class="focus-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="focusPickerTitle"><header><strong id="focusPickerTitle">اختيار</strong><button class="medstep-close" type="button" data-focus-picker-close aria-label="إغلاق"></button></header><div id="focusPickerOptions" class="focus-picker-options"></div></section>';
      document.body.append(modal);
      modal.addEventListener("keydown",event=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();closePicker();}});
    }
    const list=$("focusPickerOptions");$("focusPickerTitle").textContent=kind==="subject"?"اختيار المادة":"اختيار المحاضرة";list.innerHTML="";
    for(const option of select.options){
      const button=document.createElement("button");
      button.type="button";
      button.className="focus-picker-option";
      button.textContent=option.textContent;
      button.dataset.focusOption=option.value;
      button.dataset.focusKind=kind;
      button.classList.toggle("is-selected",option.value===select.value);
      list.append(button);
    }
    prepareMedStepChoiceList(list);
    pickerTrigger=trigger;
    pickerTrigger.setAttribute("aria-expanded", "true");
    modal.hidden=false;
    modal.querySelector("button[data-focus-picker-close]").focus();
  }
  function createFloating(){
    if (!$("focusFab")) {
      const widget = document.createElement("div");
      widget.className = "focus-widget";
      widget.innerHTML = '<button type="button" id="focusFab" class="focus-fab" aria-label="فتح مؤقت التركيز" ' +
        'aria-controls="focusMiniPanel" aria-expanded="false"><strong>25:00</strong><small>FOCUS</small></button>' +
        '<button type="button" id="focusFabPause" class="focus-fab-pause" hidden></button>';
      widget.querySelector("#focusFab").addEventListener("click", () => {
        const panel = $("focusMiniPanel");
        panel.hidden = !panel.hidden;
        $("focusFab").setAttribute("aria-expanded", String(!panel.hidden));
        renderMini();
      });
      document.body.append(widget);
    }
    if(!$("focusMiniPanel")){const panel=document.createElement("section");panel.id="focusMiniPanel";panel.className="focus-mini-panel";panel.hidden=true;panel.innerHTML='<div class="focus-mini-head"><strong id="focusMiniLabel">وقت التركيز</strong><button class="medstep-close" type="button" data-focus-action="close-mini" aria-label="إغلاق اللوحة"></button></div><div id="focusMiniTime" class="focus-mini-time">25:00</div><div id="focusMiniStatus" class="focus-mini-status">جاهز للبدء</div><div class="focus-mini-actions"><button type="button" id="focusMiniPause" data-focus-action="pause">إيقاف مؤقت</button></div>';document.body.append(panel);}
  }
  function handleAction(action,button){
    if(action==="start"){if(state.status==="completed")state=freshState();startPhase(state.phase||"focus");}
    else if(action==="pause")pause();else if(action==="resume")resume();
    else if(action==="reset")reset();
    else if(action==="start-break"){if(state.status!=="awaiting"||state.phase!=="focus")return;recordSession("completed");startPhase(button.dataset.value||"shortBreak");}
    else if(action==="next-focus"){if(state.status!=="awaiting"||state.phase==="focus")return;recordSession("completed");state.cycle=state.cycle>=settings.cycleCount?1:state.cycle+1;startPhase("focus");}
    else if(action==="finish")finish();
    else if(action==="new"){state=freshState();save(STATE_KEY,state);hideSummary();render();}
    else if(action==="save-settings")saveSettings();
    else if(action==="enable-motion"){settings.motion=true;save(SETTINGS_KEY,settings);if($("focusSettingMotion"))$("focusSettingMotion").checked=true;renderClock(true);}
    else if(action==="toggle-options")setOptionsOpen($("focusOptionsPanel")?.hidden===true);
    else if(action==="toggle-settings"){
      const panel=$("focusSettingsPanel");if(!panel)return;
      panel.open=!panel.open;
      if(panel.open)panel.scrollIntoView({behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth",block:"nearest"});
    }
    else if(action==="fullscreen")void toggleFullscreen();
    else if(action==="choose-background")openBackground();
    else if(action==="close-background")closeBackground();
    
    else if (action === "close-mini") {
      $("focusMiniPanel").hidden = true;
      $("focusFab").setAttribute("aria-expanded", "false");
      $("focusFab").focus();
    }
    else if(action==="close-summary")hideSummary();
  }
  function readBackground(){
    try{const value=localStorage.getItem(BACKGROUND_KEY);return Object.hasOwn(backgrounds,value)?value:"mountains";}catch{return "mountains";}
  }
  function setBackground(value,{fromAccount=false}={}){
    const locked=focusRoot()?.dataset?.libraryOnly!==undefined;
    const selected=locked?"studio":Object.hasOwn(backgrounds,value)?value:"mountains";
    const root=focusRoot(),label=$("focusBackgroundName");
    if(root){root.dataset.background=selected;root.dataset.sceneLayout=["legacy","plain"].includes(selected)?"classic":"integrated";}
    if(label)label.textContent=backgrounds[selected];
    const dialog=$("focusBackgroundDialog");
    dialog?.querySelectorAll("[data-focus-background]").forEach(button=>button.setAttribute("aria-pressed",String(button.dataset.focusBackground===selected)));
    // The dedicated key is also read by account appearance sync; changing
    // the scenery never writes or resets the timer state.
    if(locked)return selected;
    try{localStorage.setItem(BACKGROUND_KEY,selected);}catch{}
    if(!fromAccount)window.MedStepAccountPreferences?.changed();
    return selected;
  }
  function openBackground(){
    if(focusRoot()?.dataset?.libraryOnly!==undefined)return;
    const dialog=$("focusBackgroundDialog"),trigger=$("focusBackgroundButton");
    if(!dialog||dialog.open)return;
    // Load small gallery photos on demand instead of fetching all large
    // backgrounds on the Home screen.
    dialog.querySelectorAll("img[data-focus-thumb]").forEach(img=>{
      if(!img.hasAttribute("src"))img.src=img.dataset.focusThumb;
    });
    if(typeof dialog.showModal==="function")dialog.showModal();
    else dialog.setAttribute("open","");
    trigger?.setAttribute("aria-expanded","true");
    dialog.querySelector('[aria-pressed="true"]')?.focus();
  }
  function closeBackground(){
    const dialog=$("focusBackgroundDialog");
    if(!dialog?.open)return;
    if(typeof dialog.close==="function")dialog.close();
    else{dialog.removeAttribute("open");$("focusBackgroundButton")?.setAttribute("aria-expanded","false");}
    $("focusBackgroundButton")?.focus();
  }
  function setOptionsOpen(open){
    const panel=$("focusOptionsPanel"),timer=$("focusTimerLayout"),button=$("focusOptionsButton"),root=focusRoot();
    if(!panel||!timer||!button||!root)return;
    panel.hidden=!open;
    timer.hidden=open;
    root.dataset.optionsOpen=String(open);
    button.setAttribute("aria-expanded",String(open));
    button.setAttribute("aria-label",open?"العودة إلى المؤقت":"إعدادات التركيز");
    button.title=open?"العودة إلى المؤقت":"إعدادات التركيز";
    if(!button.dataset.settingsIcon)button.dataset.settingsIcon=button.innerHTML;
    button.innerHTML=open?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>':button.dataset.settingsIcon;
    const title=$("focusPageTitle");if(title)title.textContent=open?"إعدادات التركيز":"جلسة التركيز";
    root.scrollTop=0;
  }
  function isExpanded(){return focusRoot()?.classList.contains("focus-expanded")===true;}
  function nativeFullscreenElement(){return document.fullscreenElement||document.webkitFullscreenElement||null;}
  function setExpanded(expanded){
    const root=focusRoot();
    if(!root)return;
    root.classList.toggle("focus-expanded",expanded);
    document.body.classList.toggle("focus-immersive",expanded);
    document.documentElement.classList.toggle("focus-immersive",expanded);
    if(!expanded)root.scrollTop=0;
    updateFullscreenButton();
  }
  async function leaveFullscreen(){
    setExpanded(false);
    // Only leave native fullscreen when this focus tool requested it.
    if(!nativeFullscreenRequested&&!nativeFullscreenEntered)return;
    if(nativeFullscreenElement()!==document.documentElement)return;
    const generation=nativeFullscreenGeneration;
    try{
      if(document.exitFullscreen)await document.exitFullscreen();
      else if(document.webkitExitFullscreen)await document.webkitExitFullscreen();
    }catch{/* The CSS view has already been restored. */}
    if(generation===nativeFullscreenGeneration&&nativeFullscreenElement()!==document.documentElement){
      nativeFullscreenRequested=false;
      nativeFullscreenEntered=false;
    }
  }
  async function toggleFullscreen(){
    const root=focusRoot();if(!root?.classList.contains("active"))return;
    if(isExpanded()){await leaveFullscreen();return;}
    if(fullscreenRequestPending)return;
    setExpanded(true);
    // Use the document so regular dialogs remain reachable; CSS immersive
    // mode is also fully functional in installed PWAs and unsupported browsers.
    const nativeRoot=document.documentElement;
    const request=nativeRoot.requestFullscreen||nativeRoot.webkitRequestFullscreen;
    if(!request||nativeFullscreenElement())return;
    ++nativeFullscreenGeneration;nativeFullscreenRequested=true;fullscreenRequestPending=true;
    try{await request.call(nativeRoot);}
    catch{nativeFullscreenRequested=false;}
    finally{fullscreenRequestPending=false;}
    if(nativeFullscreenRequested&&nativeFullscreenElement()===nativeRoot){
      nativeFullscreenEntered=true;
      // An exit/home click can happen while the browser is granting fullscreen.
      if(!isExpanded()||!root.classList.contains("active"))await leaveFullscreen();
    }
    updateFullscreenButton();
  }
  function updateFullscreenButton(){
    const root=focusRoot(),button=$("focusFullscreenButton");
    if(!root||!button)return;
    const expanded=root.classList.contains("focus-expanded");
    const label=expanded?"الخروج من ملء الشاشة":"ملء الشاشة";
    button.title=label;button.setAttribute("aria-label",label);button.setAttribute("aria-pressed",String(expanded));
    button.innerHTML=expanded?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h5V3m13 5h-5V3M3 16h5v5m13-5h-5v5"/></svg>':'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></svg>';
  }
  function onFullscreenChange(){
    if(nativeFullscreenElement()===document.documentElement&&nativeFullscreenRequested){
      nativeFullscreenEntered=true;
      if(!isExpanded()||!focusRoot()?.classList.contains("active"))void leaveFullscreen();
    }else if(nativeFullscreenEntered){
      nativeFullscreenEntered=false;nativeFullscreenRequested=false;
      setExpanded(false);
    }
    updateFullscreenButton();
  }
  function onFocusViewChange(){
    const active=focusRoot()?.classList.contains("active")===true;
    document.body.classList.toggle("focus-active",active);
    document.documentElement.classList.toggle("focus-active",active);
    if(active)return;
    closeBackground();closePicker();
    if($("focusOptionsPanel")&&!$("focusOptionsPanel").hidden)setOptionsOpen(false);
    if(isExpanded())void leaveFullscreen();
  }
  function onFocusEscape(event){
    if(event.key!=="Escape"||event.defaultPrevented||!focusRoot()?.classList.contains("active")||nativeFullscreenElement())return;
    // Escape belongs to the currently open confirmation, picker or gallery.
    if(event.target?.closest?.("dialog,#focusPickerModal,#medStepDialogOverlay")||
       document.querySelector("dialog[open],#focusPickerModal:not([hidden]),#medStepDialogOverlay:not([hidden])"))return;
    if($("focusOptionsPanel")&&!$("focusOptionsPanel").hidden){
      event.preventDefault();setOptionsOpen(false);$("focusOptionsButton")?.focus();return;
    }
    if(isExpanded()){event.preventDefault();void leaveFullscreen();}
  }
  // Goal lists are stored separately for the verified account on this device.
  // Do not move or claim device-only goals as cloud-synchronized.
  function initGoals(){
    const list=$("focusGoalList"),form=$("focusGoalForm");
    if(!list||!form)return;
    const uid=window.MedStepStudentAccess?.userId?.()||"guest";
    const key="medstep_focus_goals:"+uid;
    let goals=load(key,[]);
    if(!Array.isArray(goals))goals=[];
    goals=goals.filter(row=>row&&typeof row.id==="string"&&typeof row.text==="string"&&row.text.trim()).slice(0,100);
    function persist(){save(key,goals);}
    function renderGoals(){
      list.replaceChildren(...goals.map(goal=>{
        const row=document.createElement("div");row.className="focus-goal-row";
        const label=document.createElement("label");
        const check=document.createElement("input");check.type="checkbox";check.checked=goal.done===true;
        const text=document.createElement("span");text.textContent=goal.text;
        label.append(check,text);
        check.addEventListener("change",()=>{goal.done=check.checked;persist();});
        const remove=document.createElement("button");remove.type="button";remove.className="focus-goal-remove";remove.setAttribute("aria-label","حذف الهدف: "+goal.text);remove.title="حذف الهدف";remove.textContent="×";
        remove.addEventListener("click",()=>{goals=goals.filter(item=>item.id!==goal.id);persist();renderGoals();});
        row.append(label,remove);return row;
      }));
    }
    form.addEventListener("submit",event=>{
      event.preventDefault();const input=form.elements.goal,text=input.value.trim();if(!text||goals.length>=100)return;
      goals.push({id:crypto.randomUUID?.()||String(Date.now())+Math.random(),text,done:false});persist();renderGoals();input.value="";input.focus();
    });
    renderGoals();
  }
  function bind(){document.addEventListener("click",event=>{
    const background=event.target.closest("[data-focus-background]");
    if(background){setBackground(background.dataset.focusBackground);closeBackground();return;}
    const picker=event.target.closest("[data-focus-picker]");if(picker){openPicker(picker.dataset.focusPicker,picker);return;}
    const option=event.target.closest("[data-focus-option]");if(option){const select=$(option.dataset.focusKind==="subject"?"focusSubjectSelect":"focusLectureSelect");if(select){select.value=option.dataset.focusOption;select.dispatchEvent(new Event("change"));}closePicker();renderPickerLabels();return;}
    if(event.target.closest("[data-focus-picker-close]")){closePicker();return;}
    const pos=event.target.closest("[data-focus-position]");if(pos){settings.position=pos.dataset.focusPosition==="left"?"left":"right";renderPickerLabels();renderFab();renderMini();return;}
    const btn=event.target.closest("[data-focus-action]");if(!btn)return;event.preventDefault();handleAction(btn.dataset.focusAction,btn);});$("focusSubjectSelect")?.addEventListener("change",()=>{state.subjectId=$("focusSubjectSelect").value;state.subjectName=selectedText("focusSubjectSelect");save(STATE_KEY,state);render();});$("focusLectureSelect")?.addEventListener("change",()=>{state.lectureId=$("focusLectureSelect").value;state.lectureName=selectedText("focusLectureSelect");save(STATE_KEY,state);render();});}
  function init() {
    createFloating();
    populateLinkSelects();
    initSettings();
    bind();
    // A motion preference is applied immediately, without requiring a timer reset.
    $("focusSettingMotion")?.addEventListener("change",()=>{settings.motion=$("focusSettingMotion").checked;save(SETTINGS_KEY,settings);renderClock(true);});
    if(state.status==="awaiting")lastSessionRecord=recordSession("completed");
    if (state.status === "running" && !completeIfDue()) startTicker();
    render();
    document.addEventListener("visibilitychange", () => {
      if(!document.hidden){completeIfDue();render();}
      if(state.status==="running")startTicker();
    });
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.addEventListener?.("change", () => {if(settings.motion==null&&$("focusSettingMotion"))$("focusSettingMotion").checked=motionEnabled();renderClock(true);});
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);
    document.addEventListener("keydown",onFocusEscape);
    const root=focusRoot();
    root?.querySelector(".page-home-return button")?.addEventListener("click",()=>{if(isExpanded())void leaveFullscreen();},true);
    if(root&&typeof MutationObserver==="function")new MutationObserver(onFocusViewChange).observe(root,{attributes:true,attributeFilter:["class"]});
    onFocusViewChange();
    const stats=$("statsView");if(stats&&typeof MutationObserver==="function")new MutationObserver(()=>{if(stats.classList.contains("active"))renderStats()}).observe(stats,{attributes:true,attributeFilter:["class"]});
    updateFullscreenButton();
    setBackground(readBackground(),{fromAccount:true});
    $("focusBackgroundDialog")?.addEventListener("close",()=>{$("focusBackgroundButton")?.setAttribute("aria-expanded","false");});
    initGoals();
    window.addEventListener("beforeunload", () => save(STATE_KEY, state));
  }
  async function startForTask(planId,taskId){
    const plans=load("medstep_smart_planner_v1",[]),plan=Array.isArray(plans)?plans.find(p=>String(p.id)===String(planId)):null,task=plan?.tasks?.find(t=>String(t.id)===String(taskId));
    if(!task)return;
    if(state.status==="running"||state.status==="paused"||state.status==="awaiting"){
      const ok=await window.medStepConfirm?.("هناك جلسة تركيز حالية. هل تريد إنهاءها وبدء المهمة الجديدة؟","بدء مهمة جديدة");
      if(!ok)return;
      if(state.status==="awaiting")recordSession("completed");else recordSession("early");
    }
    state=freshState();state.planId=String(planId);state.taskId=String(taskId);state.taskTitle=String(task.title||"");state.subjectName=typeof resolveLectureSubject==="function"?resolveLectureSubject(plan.subject):String(plan.subject||"");state.lectureName=String(task.title||"");
    const minutes=clamp(task.duration||plan.settings?.studyMinutes||settings.focusMinutes,1,300,settings.focusMinutes);
    const defaultMinutes=settings.focusMinutes;settings.focusMinutes=minutes;state.remaining=minutes*60;state.planned=minutes*60;
    save(STATE_KEY,state);window.showAppView?.("focus");startPhase("focus");settings.focusMinutes=defaultMinutes;state.subjectName=typeof resolveLectureSubject==="function"?resolveLectureSubject(plan.subject):String(plan.subject||"");state.lectureName=String(task.title||"");save(STATE_KEY,state);render();
  }
  function syncSessions(remote){
    if(!accountUid || !Array.isArray(remote))return;
    const merged=new Map(sessions.map(row=>[row.id,row]));
    for(const row of remote)if(row?.id)merged.set(row.id,row);
    sessions=[...merged.values()].sort((a,b)=>Date.parse(a.endedAt)-Date.parse(b.endedAt));
    recordedFocusSeconds=sessions.reduce((total,row)=>total+(row.phase==="focus"?Math.max(0,Number(row.actualSeconds)||0):0),0);
    save(SESSIONS_KEY,sessions);renderStats();
  }
  window.MedStepFocus={syncSessions,refresh:()=>{populateLinkSelects();render();},startForTask,setBackground,getState:()=>({...state}),getSessions:()=>sessions.map(s=>({...s})),getStats:focusStats};

  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
