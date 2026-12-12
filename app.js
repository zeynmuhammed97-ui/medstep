
/* Me\n  if (viewName === "focus") window.MedStepFocus?.refresh();dStep in-app dialogs: replace browser alert/prompt/confirm UI */
const medStepDialogQueue = [];
let medStepDialogActive = null;

function medStepDialog(config) {
  return new Promise(resolve => {
    medStepDialogQueue.push({ ...config, resolve });
    renderMedStepDialog();
  });
}

function renderMedStepDialog() {
  if (medStepDialogActive || !medStepDialogQueue.length) return;
  const overlay = document.getElementById("medStepDialogOverlay");
  if (!overlay) {
    const item = medStepDialogQueue.shift();
    item.resolve(item.kind === "confirm" ? false : item.kind === "prompt" ? null : undefined);
    renderMedStepDialog();
    return;
  }
  medStepDialogActive = medStepDialogQueue.shift();
  const item = medStepDialogActive;
  const title = document.getElementById("medStepDialogTitle");
  const message = document.getElementById("medStepDialogMessage");
  const input = document.getElementById("medStepDialogInput");
  const cancel = document.getElementById("medStepDialogCancel");
  const accept = document.getElementById("medStepDialogAccept");
  if (title) title.textContent = item.title || (item.kind === "alert" ? "تنبيه من MedStep" : item.kind === "confirm" ? "تأكيد الإجراء" : "إدخال البيانات");
  if (message) message.textContent = String(item.message || "");
  if (input) {
    input.hidden = item.kind !== "prompt";
    input.value = item.defaultValue || "";
    input.placeholder = item.placeholder || "";
    input.setAttribute("aria-label", item.inputLabel || "إدخال النص");
  }
  if (cancel) cancel.hidden = item.kind === "alert";
  if (accept) accept.textContent = item.kind === "alert" ? "حسناً" : item.kind === "confirm" ? "تأكيد" : "حفظ";
  overlay.hidden = false;
  overlay.setAttribute("aria-hidden", "false");
  document.body.classList.add("medstep-dialog-open");
  requestAnimationFrame(() => {
    if (item.kind === "prompt") input?.focus();
    else accept?.focus();
  });
}

function resolveMedStepDialog(accepted) {
  if (!medStepDialogActive) return;
  const item = medStepDialogActive;
  const input = document.getElementById("medStepDialogInput");
  const result = item.kind === "alert" ? undefined
    : item.kind === "confirm" ? Boolean(accepted)
    : accepted ? (input?.value ?? "") : null;
  const overlay = document.getElementById("medStepDialogOverlay");
  if (overlay) {
    overlay.hidden = true;
    overlay.setAttribute("aria-hidden", "true");
  }
  document.body.classList.remove("medstep-dialog-open");
  medStepDialogActive = null;
  item.resolve(result);
  Promise.resolve().then(renderMedStepDialog);
}

function medStepAlert(message, title) {
  return medStepDialog({ kind: "alert", message, title });
}
function medStepConfirm(message, title) {
  return medStepDialog({ kind: "confirm", message, title });
}
function medStepPrompt(message, defaultValue = "", options = {}) {
  return medStepDialog({ kind: "prompt", message, defaultValue, ...options });
}
window.medStepAlert = medStepAlert;
window.medStepConfirm = medStepConfirm;
window.medStepPrompt = medStepPrompt;

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && medStepDialogActive) {
    event.preventDefault();
    resolveMedStepDialog(false);
  }
});


const STORAGE_KEYS = {
  cards: "medstep_cards",
  lectures: "medstep_lectures",
  theme: "medstep_theme",
  palette: "medstep_palette",
  quizSettings: "medstep_quiz_settings",
  studyPlan: "medstep_study_plan",
  studyPlanSettings: "medstep_study_plan_settings",
  preferences: "medstep_preferences"
};

function safeLoadArray(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key));
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

let cards = safeLoadArray(STORAGE_KEYS.cards);
let lectures = safeLoadArray(STORAGE_KEYS.lectures);
let studyPlan = safeLoadArray(STORAGE_KEYS.studyPlan);
let studyPlannerWeekOffset = 0;
let studyPlanSettings = (() => { try { return JSON.parse(localStorage.getItem(STORAGE_KEYS.studyPlanSettings)) || {}; } catch (e) { return {}; } })();

const DEFAULT_LECTURE_SUBJECTS = [
  "تشريح 1", "تشريح 2", "فيزيولوجيا", "نسج",
  "كيمياء حيوية", "باثولوجيا", "فارماكولوجيا", "عام"
];
let lectureSubjectNames = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem("medstep_lecture_subject_names"));
    return Array.isArray(saved) && saved.length
      ? [...new Set([...DEFAULT_LECTURE_SUBJECTS, ...saved.filter(x => typeof x === "string" && x.trim())])]
      : [...DEFAULT_LECTURE_SUBJECTS];
  } catch (e) {
    return [...DEFAULT_LECTURE_SUBJECTS];
  }
})();

let lectureSubjectAliases = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem("medstep_lecture_subject_aliases"));
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  } catch (e) {
    return {};
  }
})();

function resolveLectureSubject(name, aliases = lectureSubjectAliases) {
  let current = String(name || "غير مصنف");
  const visited = new Set();
  while (aliases[current] && !visited.has(current)) {
    visited.add(current);
    current = String(aliases[current]);
  }
  return current;
}

function renderLectureSubjectOptions() {
  const uploadSelect = document.getElementById("lectureSubjectInput");
  const filterSelect = document.getElementById("lectureFilterSelect");
  const currentUpload = uploadSelect?.value || lectureSubjectNames[0];
  const currentFilter = filterSelect?.value || "الكل";
  const subjects = [...new Set([
    ...lectureSubjectNames,
    ...lectures.map(item => resolveLectureSubject(item.subject || "غير مصنف"))
  ])];

  if (uploadSelect) {
    uploadSelect.innerHTML = subjects.map(name =>
      `<option value="${escapeAttr(name)}">${escapeHTML(name)}</option>`
    ).join("");
    uploadSelect.value = subjects.includes(currentUpload) ? currentUpload : subjects[0];
  }

  if (filterSelect) {
    filterSelect.innerHTML = ['<option value="الكل">كل المواد</option>',
      ...subjects.map(name => `<option value="${escapeAttr(name)}">${escapeHTML(name)}</option>`),
      '<option value="غير مصنف">غير مصنف</option>'
    ].join("");
    filterSelect.value = currentFilter === "الكل" || subjects.includes(currentFilter) || currentFilter === "غير مصنف"
      ? currentFilter : "الكل";
  }
  syncLectureSubjectPickerButtons();
}

function syncLectureSubjectPickerButtons() {
  const uploadSelect = document.getElementById("lectureSubjectInput");
  const filterSelect = document.getElementById("lectureFilterSelect");
  const uploadButton = document.getElementById("lectureSubjectPickerButton");
  const filterButton = document.getElementById("lectureFilterPickerButton");
  if (uploadButton && uploadSelect) uploadButton.querySelector("[data-picker-value]").textContent = uploadSelect.selectedOptions[0]?.textContent || "اختر المادة";
  if (filterButton && filterSelect) filterButton.querySelector("[data-picker-value]").textContent = filterSelect.selectedOptions[0]?.textContent || "كل المواد";
}

let activeLecturePickerSelectId = null;

function openLectureSubjectPicker(selectId) {
  const select = document.getElementById(selectId);
  const modal = document.getElementById("lectureSubjectPickerModal");
  const title = document.getElementById("lectureSubjectPickerTitle");
  const options = document.getElementById("lectureSubjectPickerOptions");
  if (!select || !modal || !options) return;
  activeLecturePickerSelectId = selectId;
  if (title) title.textContent = selectId === "lectureFilterSelect" ? "عرض مادة محددة" : "اختيار مادة المحاضرة";
  options.innerHTML = [...select.options].map(option =>
    `<button type="button" class="lecture-picker-option${option.value === select.value ? " is-selected" : ""}" data-value="${escapeAttr(option.value)}" onclick="selectLectureSubjectOption(this.dataset.value)">
      <span>${escapeHTML(option.textContent)}</span><span class="lecture-picker-check" aria-hidden="true">${option.value === select.value ? "✓" : ""}</span>
    </button>`
  ).join("");
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("lecture-picker-open");
  modal.querySelector(".lecture-picker-close")?.focus();
}

function closeLectureSubjectPicker() {
  const modal = document.getElementById("lectureSubjectPickerModal");
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("lecture-picker-open");
  const triggerId = activeLecturePickerSelectId === "lectureFilterSelect" ? "lectureFilterPickerButton" : "lectureSubjectPickerButton";
  document.getElementById(triggerId)?.focus();
  activeLecturePickerSelectId = null;
}

function selectLectureSubjectOption(value) {
  const select = document.getElementById(activeLecturePickerSelectId || "");
  if (!select) return;
  select.value = value;
  const isFilter = select.id === "lectureFilterSelect";
  closeLectureSubjectPicker();
  syncLectureSubjectPickerButtons();
  if (isFilter) renderLectures();
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeLectureSubjectPicker();
});

async function addLectureSubject() {
  const select = document.getElementById("lectureSubjectInput");
  if (!select) return;
  const entered = await medStepPrompt("اكتب اسم مادة المحاضرات الجديدة:", "", { title: "إضافة مادة جديدة", placeholder: "اسم المادة", inputLabel: "اسم المادة" });
  if (entered === null) return;
  const name = entered.trim();
  if (!name) { medStepAlert("اسم المادة لا يمكن أن يكون فارغاً."); return; }
  const existing = [...new Set([...lectureSubjectNames, ...lectures.map(item => item.subject || "غير مصنف")])]
    .find(item => item.toLocaleLowerCase("ar") === name.toLocaleLowerCase("ar"));
  if (existing) {
    medStepAlert("هذه المادة موجودة بالفعل.");
    renderLectureSubjectOptions();
    select.value = existing;
    return;
  }
  const previousNames = [...lectureSubjectNames];
  lectureSubjectNames.push(name);
  try { localStorage.setItem("medstep_lecture_subject_names", JSON.stringify(lectureSubjectNames)); }
  catch (error) {
    lectureSubjectNames = previousNames;
    medStepAlert("تعذّر حفظ المادة. تحقق من مساحة التخزين في المتصفح.");
    return;
  }
  renderLectureSubjectOptions();
  select.value = name;
}

async function renameLectureSubject() {
  const select = document.getElementById("lectureSubjectInput");
  if (!select) return;

  const oldName = select.value;
  if (!oldName) {
    medStepAlert("اختر مادة أولاً.");
    return;
  }

  const entered = await medStepPrompt("اكتب الاسم الجديد للمادة:", oldName, { title: "تعديل اسم المادة", placeholder: "اسم المادة", inputLabel: "اسم المادة" });
  if (entered === null) return;

  const cleanName = entered.trim();
  if (!cleanName) {
    medStepAlert("اسم المادة لا يمكن أن يكون فارغاً.");
    return;
  }
  if (cleanName === oldName) return;

  const normalized = cleanName.toLocaleLowerCase("ar");
  const existingNames = [
    ...lectureSubjectNames,
    ...lectures.map(item => resolveLectureSubject(item.subject || "غير مصنف"))
  ];
  const duplicate = existingNames.some(name =>
    name !== oldName && String(name).toLocaleLowerCase("ar") === normalized
  );
  if (duplicate) {
    medStepAlert("يوجد مادة بهذا الاسم بالفعل.");
    return;
  }

  const namesKey = "medstep_lecture_subject_names";
  const aliasesKey = "medstep_lecture_subject_aliases";
  const previousNamesStorage = localStorage.getItem(namesKey);
  const previousAliasesStorage = localStorage.getItem(aliasesKey);
  const filterSelect = document.getElementById("lectureFilterSelect");
  const wasFiltered = filterSelect?.value === oldName;

  const nextNames = lectureSubjectNames.map(name => name === oldName ? cleanName : name);
  const nextAliases = { ...lectureSubjectAliases };
  Object.keys(nextAliases).forEach(baseName => {
    if (resolveLectureSubject(baseName, lectureSubjectAliases) === oldName) {
      nextAliases[baseName] = cleanName;
    }
  });
  nextAliases[oldName] = cleanName;

  try {
    localStorage.setItem(namesKey, JSON.stringify(nextNames));
    localStorage.setItem(aliasesKey, JSON.stringify(nextAliases));
  } catch (error) {
    try {
      if (previousNamesStorage === null) localStorage.removeItem(namesKey);
      else localStorage.setItem(namesKey, previousNamesStorage);
      if (previousAliasesStorage === null) localStorage.removeItem(aliasesKey);
      else localStorage.setItem(aliasesKey, previousAliasesStorage);
    } catch (restoreError) {}
    medStepAlert("تعذّر حفظ اسم المادة. لم يتم تغيير البيانات.");
    return;
  }

  lectureSubjectNames = nextNames;
  lectureSubjectAliases = nextAliases;

  renderLectureSubjectOptions();
  select.value = cleanName;
  if (wasFiltered && filterSelect) filterSelect.value = cleanName;
  renderLectures();
}
function loadQuizSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.quizSettings));
    return saved && typeof saved === "object"
      ? {
          subject: typeof saved.subject === "string" ? saved.subject : "الكل",
          questionCount: Number.isInteger(saved.questionCount) && saved.questionCount >= 0 ? saved.questionCount : 0
        }
      : { subject: "الكل", questionCount: 0 };
  } catch (error) {
    return { subject: "الكل", questionCount: 0 };
  }
}

let quizSettings = loadQuizSettings();
let currentFilter = "الكل";
let cardLibrarySubject = "";
let cardLibraryLectureId = "";

let reviewQueue = [];
let reviewTotal = 0;
let showReviewAnswer = false;
let reviewReviewedCount = 0;
let reviewSessionStartedAt = null;
let fsrsSchedulerPromise = null;
let isRatingCard = false;

let timerInterval = null;
let timerRunning = false;
let isBreakMode = false;
let medStepPreferences = loadMedStepPreferences();
let seconds = medStepPreferences.focusMinutes * 60;
let targetEndTime = null;
let quizTimerActive = false;

let pendingCardImageData = "";
const sessionLectureUrls = new Map();

// =====================================
// FSRS - نظام جدولة المراجعة الذكية
// =====================================

function getFsrsScheduler() {
  if (!fsrsSchedulerPromise) {
    fsrsSchedulerPromise = import(
      "https://esm.sh/ts-fsrs@6.0.1"
    ).then(async (module) => {
      const scheduler = await module.DefaultScheduler({
        version: "FSRS-7",
        desiredRetention: 0.9,
        enableShortTerm: true,
        learningSteps: ["1m", "10m"],
        relearningSteps: ["10m"],
        enableFuzz: false,
        maximumInterval: 36500
      });

      return {
        scheduler,
        Rating: module.Rating
      };
    }).catch((error) => {
      fsrsSchedulerPromise = null;
      console.error("FSRS loading error:", error);
      throw error;
    });
  }

  return fsrsSchedulerPromise;
}

// تحويل البطاقة المحفوظة إلى صيغة FSRS
function deserializeFsrsCard(savedCard) {
  if (!savedCard || typeof savedCard !== "object") {
    return null;
  }

  return {
    ...savedCard,
    dueAt: new Date(savedCard.dueAt),
    lastReviewAt: savedCard.lastReviewAt
      ? new Date(savedCard.lastReviewAt)
      : null
  };
}

// تحويل بطاقة FSRS إلى صيغة قابلة للحفظ
function serializeFsrsCard(fsrsCard) {
  return {
    ...fsrsCard,
    dueAt: fsrsCard.dueAt instanceof Date
      ? fsrsCard.dueAt.toISOString()
      : fsrsCard.dueAt,

    lastReviewAt: fsrsCard.lastReviewAt instanceof Date
      ? fsrsCard.lastReviewAt.toISOString()
      : fsrsCard.lastReviewAt
        ? new Date(fsrsCard.lastReviewAt).toISOString()
        : null
  };
}

// الحصول على حالة البطاقة أو إنشاء بطاقة جديدة
async function getCardFsrsState(card, scheduler) {
  if (card.fsrs) {
    return deserializeFsrsCard(card.fsrs);
  }

  return scheduler.newCard({
    now: new Date(),
    cardId: String(card.id)
  });
}

// تحديد البطاقات الجديدة والمستحقة
function isCardDue(card, now = new Date()) {
  if (!card.fsrs) {
    return true;
  }

  const dueDate = new Date(card.fsrs.dueAt);

  if (Number.isNaN(dueDate.getTime())) {
    return true;
  }

  return dueDate.getTime() <= now.getTime();
}

// تنسيق موعد المراجعة
function formatReviewDue(dateValue) {
  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    return "غير محدد";
  }

  return date.toLocaleString("ar", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

// =====================================
// القاموس الطبي
// =====================================



// =====================================
// أدوات عامة
// =====================================

function generateUniqueId() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : String(str);
  return div.innerHTML;
}

function escapeAttr(str) {
  return escapeHTML(str)
    .replace(/'/g, "&#39;")
    .replace(/"/g, "&quot;");
}

function saveToStorage() {
  try {
    localStorage.setItem(
      STORAGE_KEYS.cards,
      JSON.stringify(cards)
    );

    return true;
  } catch (e) {
    medStepAlert(
      "تعذّر حفظ البطاقات: قد تكون مساحة التخزين المحلية ممتلئة (خصوصاً بسبب الصور)."
    );

    return false;
  }
}
// =====================================
// إحصائيات البطاقات
// =====================================


function renderStudyAnalyticsDashboard() {
  const dateEl = document.getElementById("analyticsDate");
  const totalLecturesEl = document.getElementById("analyticsTotalLectures");
  const taskRateEl = document.getElementById("analyticsTaskRate");
  const weeklyReviewsEl = document.getElementById("analyticsWeeklyReviews");
  const weeklyChartEl = document.getElementById("analyticsWeeklyChart");
  const subjectsEl = document.getElementById("analyticsSubjects");
  const taskSummaryEl = document.getElementById("analyticsTaskSummary");
  const fsrsSummaryEl = document.getElementById("analyticsFsrsSummary");
  if (!dateEl && !totalLecturesEl && !weeklyChartEl) return;

  const now = new Date();
  if (dateEl) dateEl.textContent = now.toLocaleDateString("ar", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const totalTasks = studyPlan.length;
  const completedTasks = studyPlan.filter(task => task.completed).length;
  const taskRate = totalTasks ? Math.round(completedTasks / totalTasks * 100) : 0;
  if (totalLecturesEl) totalLecturesEl.textContent = lectures.length;
  if (taskRateEl) taskRateEl.textContent = totalTasks ? taskRate + "%" : "—";

  const allReviews = cards.flatMap(card => Array.isArray(card.fsrsReviews) ? card.fsrsReviews : [])
    .map(review => new Date(review?.reviewTime || review?.review))
    .filter(date => !Number.isNaN(date.getTime()));
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - i);
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    days.push({ label: day.toLocaleDateString("ar", { weekday: "short" }), count: allReviews.filter(date => date >= day && date < next).length });
  }
  const weeklyTotal = days.reduce((sum, day) => sum + day.count, 0);
  if (weeklyReviewsEl) weeklyReviewsEl.textContent = weeklyTotal;
  if (weeklyChartEl) {
    const max = Math.max(1, ...days.map(day => day.count));
    weeklyChartEl.innerHTML = days.map(day =>
      '<div class="analytics-day"><span class="analytics-day-count">' + day.count +
      '</span><div class="analytics-bar-track"><span style="height:' +
      Math.max(day.count ? 8 : 3, day.count / max * 100) +
      '%"></span></div><small>' + day.label + '</small></div>'
    ).join("");
  }

  if (subjectsEl) {
    const subjectMap = new Map();
    cards.forEach(card => {
      const subject = String(card.subject || "عام");
      subjectMap.set(subject, (subjectMap.get(subject) || 0) + 1);
    });
    const subjects = [...subjectMap.entries()].sort((a,b) => b[1] - a[1]).slice(0, 6);
    const max = Math.max(1, ...subjects.map(item => item[1]));
    subjectsEl.innerHTML = subjects.length ? subjects.map(([subject,count]) =>
      '<div class="analytics-subject-row"><div><span>' + escapeHTML(subject) +
      '</span><strong>' + count +
      '</strong></div><div class="analytics-subject-track"><span style="width:' +
      (count / max * 100) + '%"></span></div></div>'
    ).join("") : '<p class="stats-empty">أضف بطاقات لتظهر إحصائيات المواد.</p>';
  }

  if (taskSummaryEl) {
    const pending = totalTasks - completedTasks;
    taskSummaryEl.innerHTML =
      '<div class="analytics-task-ring" style="--progress:' + (taskRate * 3.6) +
      'deg"><div><strong>' + taskRate +
      '%</strong><small>الإنجاز</small></div></div><div class="analytics-task-legend">' +
      '<div><span class="analytics-dot is-done"></span><span>منجزة</span><strong>' + completedTasks +
      '</strong></div><div><span class="analytics-dot is-pending"></span><span>متبقية</span><strong>' + pending +
      '</strong></div><div><span class="analytics-dot"></span><span>الإجمالي</span><strong>' + totalTasks +
      '</strong></div></div>';
  }

  if (fsrsSummaryEl) {
    const statuses = [
      { key: "new", label: "جديدة" },
      { key: "learning", label: "قيد التعلم" },
      { key: "due", label: "مستحقة" },
      { key: "review", label: "مجدولة للمستقبل" }
    ];
    const counts = statuses.map(status => ({...status, count: cards.filter(card => getLectureCardFsrsStatus(card, now) === status.key).length}));
    const max = Math.max(1, cards.length);
    fsrsSummaryEl.innerHTML = counts.map(item =>
      '<div class="analytics-fsrs-row"><div><span>' + item.label +
      '</span><strong>' + item.count +
      '</strong></div><div class="analytics-subject-track"><span style="width:' +
      (item.count / max * 100) + '%"></span></div></div>'
    ).join("");
  }
}


function renderQuizPerformanceAnalytics() {
  const totalEl = document.getElementById("quizAnalyticsTotal");
  if (!totalEl) return;

  const averageEl = document.getElementById("quizAnalyticsAverage");
  const bestEl = document.getElementById("quizAnalyticsBest");
  const trendEl = document.getElementById("quizAnalyticsTrend");
  const subjectsEl = document.getElementById("quizAnalyticsSubjects");
  const results = getLectureQuizResults()
    .map(result => {
      const total = Number(result.total);
      const score = Number(result.score);
      const storedPercent = Number(result.percentage);
      const percentage = Number.isFinite(storedPercent)
        ? storedPercent
        : (total > 0 && Number.isFinite(score) ? Math.round(score / total * 100) : NaN);
      const date = new Date(result.completedAt);
      const lecture = lectures.find(item => String(item.id) === String(result.lectureId));
      const rawSubject = String(result.subject || lecture?.subject || "غير مصنف");
      return { ...result, percentage, date, subject: resolveLectureSubject(rawSubject) };
    })
    .filter(result => Number.isFinite(result.percentage) && result.percentage >= 0 && result.percentage <= 100)
    .sort((a, b) => a.date - b.date);

  totalEl.textContent = results.length;
  if (!results.length) {
    if (averageEl) averageEl.textContent = "—";
    if (bestEl) bestEl.textContent = "—";
    if (trendEl) trendEl.innerHTML = '<p class="stats-empty">ستظهر نتائجك هنا بعد إكمال اختبار.</p>';
    if (subjectsEl) subjectsEl.innerHTML = '<p class="stats-empty">أكمل بعض الاختبارات لتظهر المواد التي تحتاج إلى مراجعة.</p>';
    return;
  }

  const average = Math.round(results.reduce((sum, item) => sum + item.percentage, 0) / results.length);
  const best = Math.max(...results.map(item => item.percentage));
  if (averageEl) averageEl.textContent = average + "%";
  if (bestEl) bestEl.textContent = best + "%";

  if (trendEl) {
    const recent = results.slice(-8);
    const max = 100;
    trendEl.innerHTML = recent.map((item, index) => {
      const label = item.date instanceof Date && !Number.isNaN(item.date.getTime())
        ? item.date.toLocaleDateString("ar", { day: "numeric", month: "short" })
        : "محاولة " + (index + 1);
      return '<div class="quiz-trend-item"><span class="quiz-trend-value">' + item.percentage +
        '%</span><div class="quiz-trend-track"><span style="height:' + Math.max(4, item.percentage / max * 100) +
        '%"></span></div><small>' + label + '</small></div>';
    }).join("");
  }

  if (subjectsEl) {
    const grouped = new Map();
    results.forEach(item => {
      const entry = grouped.get(item.subject) || { total: 0, count: 0 };
      entry.total += item.percentage;
      entry.count += 1;
      grouped.set(item.subject, entry);
    });
    const subjects = [...grouped.entries()]
      .map(([name, data]) => ({ name, average: Math.round(data.total / data.count), count: data.count }))
      .sort((a, b) => a.average - b.average)
      .slice(0, 6);
    const rows = subjects.map(item =>
      '<div class="quiz-subject-row"><div><span>' + escapeHTML(item.name) +
      '</span><strong>' + item.average + '%</strong></div><div class="quiz-subject-track"><span style="width:' +
      item.average + '%"></span></div><small>' + item.count + ' ' + (item.count === 1 ? 'محاولة' : 'محاولات') +
      (item.average < 70 ? ' · تحتاج مراجعة' : '') + '</small></div>'
    ).join("");
    const priority = subjects.find(item => item.count >= 2);
    const recommendation = priority
      ? '<p class="stats-empty">الأولوية للمراجعة: <strong>' + escapeHTML(priority.name) +
        '</strong> — متوسطك فيها ' + priority.average + '% عبر ' + priority.count + ' محاولات.</p>'
      : '<p class="stats-empty">سنحدد أولوية المراجعة بعد محاولتين على الأقل في إحدى المواد.</p>';
    subjectsEl.innerHTML = rows + recommendation;
  }
}

function updateCardStats() {
  const now = new Date();

  const total = cards.length;

  const newCards = cards.filter(card => !card.fsrs).length;

  const dueCards = cards.filter(card => {
    if (!card.fsrs) return false;

    const dueDate = new Date(card.fsrs.dueAt);

    return !Number.isNaN(dueDate.getTime()) &&
      dueDate <= now;
  }).length;

  const futureCards = cards.filter(card => {
    if (!card.fsrs) return false;

    const dueDate = new Date(card.fsrs.dueAt);

    return !Number.isNaN(dueDate.getTime()) &&
      dueDate > now;
  }).length;

  const totalEl = document.getElementById("statTotalCards");
  const newEl = document.getElementById("statNewCards");
  const dueEl = document.getElementById("statDueCards");
  const futureEl = document.getElementById("statFutureCards");

  if (totalEl) totalEl.textContent = total;
  if (newEl) newEl.textContent = newCards;
  if (dueEl) dueEl.textContent = dueCards;
  if (futureEl) futureEl.textContent = futureCards;

  // توزيع حالة البطاقات
  const statusEl = document.getElementById("cardStatusStats");

  if (statusEl) {
    statusEl.innerHTML = `
      <div class="stats-row">
        <span>بطاقات جديدة</span>
        <strong>${newCards}</strong>
      </div>
      <div class="stats-row">
        <span>بطاقات مستحقة</span>
        <strong>${dueCards}</strong>
      </div>
      <div class="stats-row">
        <span>بطاقات مؤجلة</span>
        <strong>${futureCards}</strong>
      </div>
    `;
  }

  // توزيع البطاقات حسب المادة
  const subjectEl = document.getElementById("subjectStats");

  if (subjectEl) {
    const subjects = {};

    cards.forEach(card => {
      const subject = card.subject || "عام";
      subjects[subject] = (subjects[subject] || 0) + 1;
    });

    const entries = Object.entries(subjects);

    subjectEl.innerHTML = entries.length
      ? entries.map(([subject, count]) => `
          <div class="stats-row">
            <span>${escapeHTML(subject)}</span>
            <strong>${count}</strong>
          </div>
        `).join("")
      : `<p class="stats-empty">لا توجد بطاقات بعد.</p>`;
  }

  // جمع سجلات المراجعة
  const allReviews = [];

  cards.forEach(card => {
    if (!Array.isArray(card.fsrsReviews)) return;

    card.fsrsReviews.forEach(review => {
      if (!review) return;

      // دعم الحقل الحالي والسجلات القديمة
      const dateValue = review.reviewTime || review.review;
      const reviewDate = new Date(dateValue);

      if (Number.isNaN(reviewDate.getTime())) return;

      allReviews.push({
        date: reviewDate,
        rating: Number(review.rating)
      });
    });
  });

  // نشاط المراجعة خلال آخر 7 أيام
  const activityEl = document.getElementById("reviewActivityStats");

  if (activityEl) {
    const dailyActivity = [];

    for (let i = 6; i >= 0; i--) {
      const day = new Date(now);
      day.setHours(0, 0, 0, 0);
      day.setDate(day.getDate() - i);

      const nextDay = new Date(day);
      nextDay.setDate(nextDay.getDate() + 1);

      const count = allReviews.filter(review =>
        review.date >= day && review.date < nextDay
      ).length;

      dailyActivity.push({
        label: day.toLocaleDateString("ar", {
          weekday: "short"
        }),
        count
      });
    }

    const maxCount = Math.max(
      1,
      ...dailyActivity.map(day => day.count)
    );

    const weeklyTotal = dailyActivity.reduce(
      (sum, day) => sum + day.count,
      0
    );

    activityEl.innerHTML = `
      <div class="stats-row">
        <span>مجموع مراجعات آخر 7 أيام</span>
        <strong>${weeklyTotal}</strong>
      </div>

      ${dailyActivity.map(day => `
        <div style="margin:12px 0;">
          <div class="stats-row">
            <span>${day.label}</span>
            <strong>${day.count}</strong>
          </div>

          <div style="
            width:100%;
            height:8px;
            background:var(--bg-soft);
            border-radius:10px;
            overflow:hidden;
          ">
            <div style="
              width:${(day.count / maxCount) * 100}%;
              height:100%;
              background:var(--primary);
              border-radius:10px;
            "></div>
          </div>
        </div>
      `).join("")}
    `;
  }

  // نتائج المراجعة ونسبة التذكر
  const performanceEl = document.getElementById(
    "reviewPerformanceStats"
  );

  if (performanceEl) {
    const ratedReviews = allReviews.filter(review =>
      [1, 2, 3, 4].includes(review.rating)
    );

    const totalReviews = ratedReviews.length;

    const successfulReviews = ratedReviews.filter(review =>
      review.rating === 3 || review.rating === 4
    ).length;

    const difficultReviews = ratedReviews.filter(review =>
      review.rating === 1 || review.rating === 2
    ).length;

    const successRate = totalReviews
      ? Math.round((successfulReviews / totalReviews) * 100)
      : 0;

    performanceEl.innerHTML = totalReviews
      ? `
        <div class="stats-row">
          <span>إجمالي التقييمات</span>
          <strong>${totalReviews}</strong>
        </div>

        <div class="stats-row">
          <span>تذكر جيد أو سهل</span>
          <strong>${successfulReviews}</strong>
        </div>

        <div class="stats-row">
          <span>احتاجت إلى إعادة أو كانت صعبة</span>
          <strong>${difficultReviews}</strong>
        </div>

        <div class="stats-row">
          <span>نسبة التذكر الجيد</span>
          <strong>${successRate}%</strong>
        </div>
      `
      : `
        <p class="stats-empty">
          ستظهر نتائجك بعد إجراء أول مراجعة.
        </p>
      `;
  }
  renderLectureProgressStats();
  renderStudyAnalyticsDashboard();
}

let lectureProgressExpanded = "";

function getLectureCardFsrsStatus(card, now = new Date()) {
  if (!card?.fsrs) return "new";
  const state = card.fsrs.state;
  const stateName = String(state).toLowerCase();
  const dueAt = new Date(card.fsrs.dueAt);
  if (state === 2 || stateName === "review") {
    return !Number.isNaN(dueAt.getTime()) && dueAt > now ? "review" : "due";
  }
  if (state === 1 || state === 3 || stateName === "learning" || stateName === "relearning") return "learning";
  return "new";
}

function isLectureCardCompleted(card, now = new Date()) {
  return getLectureCardFsrsStatus(card, now) === "review";
}

function toggleLectureProgressDetails(type) {
  lectureProgressExpanded = lectureProgressExpanded === type ? "" : type;
  renderLectureProgressStats();
}

function renderLectureProgressDetails(type, data) {
  if (!type) return "";
  if (type === "lectures") {
    return data.completedLectures.length
      ? data.completedLectures.map(lecture => `<div class="lecture-progress-detail-row"><strong>${escapeHTML(lecture.name || "محاضرة بلا عنوان")}</strong><span>${escapeHTML(resolveLectureSubject(lecture.subject || "غير مصنف"))}</span></div>`).join("")
      : '<p class="stats-empty">لا توجد محاضرات مكتملة حتى الآن.</p>';
  }
  if (type === "quizzes") {
    return data.linkedQuizzes.length
      ? data.linkedQuizzes.map(quiz => {
          const lecture = lectures.find(item => String(item.id) === String(quiz.lectureId));
          return `<div class="lecture-progress-detail-row"><strong>${escapeHTML(quiz.title || "اختبار بلا عنوان")}</strong><span>${escapeHTML(quiz.subject || "عام")} · ${escapeHTML(lecture?.name || "محاضرة بلا عنوان")}</span></div>`;
        }).join("")
      : '<p class="stats-empty">لا توجد اختبارات مرتبطة بمحاضرات.</p>';
  }
  if (type === "cards") {
    return data.cardSubjectSummary.length
      ? data.cardSubjectSummary.map(item => `<div class="lecture-progress-detail-row"><strong>${escapeHTML(item.subject)}</strong><span>${item.total} بطاقة · ${item.review} ضمن المراجعة · ${item.due} مستحقة · ${item.learning} قيد التعلم · ${item.newCards} جديدة</span></div>`).join("")
      : '<p class="stats-empty">لا توجد بطاقات مرتبطة بمحاضرات.</p>';
  }
  if (type === "tasks") {
    return data.pendingTasks.length
      ? data.pendingTasks.map(task => {
          const lecture = task.lectureId ? lectures.find(item => String(item.id) === String(task.lectureId)) : null;
          const date = task.date ? new Date(task.date + "T00:00:00").toLocaleDateString("ar", {day:"numeric",month:"short",year:"numeric"}) : "موعد غير محدد";
          return `<div class="lecture-progress-detail-row"><strong>${escapeHTML(task.title || "مهمة دراسية")}</strong><span>${escapeHTML(task.subject || "عام")} · ${escapeHTML(lecture?.name || "غير مرتبطة بمحاضرة")} · ${date}</span></div>`;
        }).join("")
      : '<p class="stats-empty">لا توجد مهام غير منجزة.</p>';
  }
  return "";
}

function renderLectureProgressStats() {
  const box = document.getElementById("lectureProgressStats");
  if (!box) return;

  const now = new Date();
  const validLectureIds = new Set(lectures.map(lecture => String(lecture.id)));
  const linkedCards = cards.filter(card => card.lectureId && validLectureIds.has(String(card.lectureId)));
  const linkedQuizzes = manualQuizzes.filter(quiz => quiz.lectureId && validLectureIds.has(String(quiz.lectureId)));
  const linkedTasks = studyPlan.filter(task => task.lectureId && validLectureIds.has(String(task.lectureId)));
  const completedTasks = linkedTasks.filter(task => task.completed).length;
  const taskProgress = linkedTasks.length ? Math.round(completedTasks / linkedTasks.length * 100) : 0;
  const completedLectures = lectures.filter(lecture => {
    const lectureTasks = linkedTasks.filter(task => String(task.lectureId) === String(lecture.id));
    const lectureCards = linkedCards.filter(card => String(card.lectureId) === String(lecture.id));
    const hasRequirements = lectureTasks.length > 0 || lectureCards.length > 0;
    return hasRequirements &&
      lectureTasks.every(task => task.completed) &&
      lectureCards.every(card => isLectureCardCompleted(card, now));
  });

  const cardSubjectMap = new Map();
  linkedCards.forEach(card => {
    const subject = resolveLectureSubject(card.subject || "عام");
    if (!cardSubjectMap.has(subject)) cardSubjectMap.set(subject, {subject,total:0,review:0,due:0,learning:0,newCards:0});
    const item = cardSubjectMap.get(subject);
    item.total++;
    const status = getLectureCardFsrsStatus(card, now);
    if (status === "review") item.review++;
    else if (status === "due") item.due++;
    else if (status === "learning") item.learning++;
    else item.newCards++;
  });
  const data = {
    completedLectures,
    linkedQuizzes,
    cardSubjectSummary: [...cardSubjectMap.values()].sort((a,b)=>a.subject.localeCompare(b.subject,"ar")),
    pendingTasks: studyPlan.filter(task => !task.completed)
  };
  const open = lectureProgressExpanded;
  const detailTitle = {lectures:"المحاضرات المنجزة",quizzes:"الاختبارات المرتبطة",cards:"ملخص البطاقات حسب المادة",tasks:"المهام غير المنجزة"}[open] || "";
  const detail = open ? `<section class="lecture-progress-details" aria-live="polite"><div class="lecture-progress-details-head"><strong>${detailTitle}</strong><button type="button" class="lecture-progress-close" onclick="toggleLectureProgressDetails('')" aria-label="إغلاق التفاصيل">إغلاق</button></div><div class="lecture-progress-details-list">${renderLectureProgressDetails(open,data)}</div></section>` : "";

  box.innerHTML = `
    <div class="lecture-progress-metrics">
      <button type="button" class="lecture-progress-metric lecture-progress-metric-button" aria-expanded="${open === "lectures"}" aria-controls="lectureProgressDetails" onclick="toggleLectureProgressDetails('lectures')"><strong>${completedLectures.length}<small> / ${lectures.length}</small></strong><span>محاضرات منجزة</span></button>
      <button type="button" class="lecture-progress-metric lecture-progress-metric-button" aria-expanded="${open === "tasks"}" aria-controls="lectureProgressDetails" onclick="toggleLectureProgressDetails('tasks')"><strong>${data.pendingTasks.length}</strong><span>مهام متبقية</span></button>
      <button type="button" class="lecture-progress-metric lecture-progress-metric-button" aria-expanded="${open === "cards"}" aria-controls="lectureProgressDetails" onclick="toggleLectureProgressDetails('cards')"><strong>${linkedCards.length}</strong><span>بطاقات مرتبطة</span></button>
      <button type="button" class="lecture-progress-metric lecture-progress-metric-button" aria-expanded="${open === "quizzes"}" aria-controls="lectureProgressDetails" onclick="toggleLectureProgressDetails('quizzes')"><strong>${linkedQuizzes.length}</strong><span>اختبارات مرتبطة</span></button>
    </div>
    <div class="lecture-progress-task">
      <div class="lecture-progress-task-head"><span>إنجاز المهام المرتبطة بالمحاضرات</span><strong>${linkedTasks.length ? taskProgress + "%" : "—"}</strong></div>
      <div class="lecture-progress-track"><span style="width:${taskProgress}%"></span></div>
      <p>${linkedTasks.length ? `أنجزت ${completedTasks} من أصل ${linkedTasks.length} مهمة مرتبطة.` : "اربط مهامك بالمحاضرات لتظهر نسبة الإنجاز هنا."}</p>
    </div>
    ${detail ? detail.replace('class="lecture-progress-details"', 'id="lectureProgressDetails" class="lecture-progress-details"') : ""}
  `;
}

function formatLectureBytes(bytes) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return Math.round(value) + " بايت";
  const units = ["KB", "MB", "GB", "TB"];
  let size = value / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit++; }
  return size.toFixed(size >= 10 ? 1 : 2) + " " + units[unit];
}

async function renderLectureStorageInfo() {
  const info = document.getElementById("lectureStorageInfo");
  if (!info) return;
  if (!navigator.storage?.estimate) {
    info.textContent = "تفاصيل سعة التخزين غير متاحة في هذا المتصفح؛ تُحفظ المحاضرات محلياً على جهازك.";
    return;
  }
  try {
    const estimate = await navigator.storage.estimate();
    const usage = Number(estimate.usage) || 0;
    const quota = Number(estimate.quota) || 0;
    if (!quota) {
      info.textContent = "تعذّر تحديد سعة التخزين المتاحة حالياً.";
      return;
    }
    info.textContent = "تخزين الموقع: مستخدم تقريباً " + formatLectureBytes(usage) +
      " من " + formatLectureBytes(quota) + " · المتاح تقريباً " +
      formatLectureBytes(Math.max(0, quota - usage)) +
      ". هذه أرقام تقديرية تشمل بيانات الموقع الأخرى أيضاً.";
  } catch (error) {
    info.textContent = "تعذّر قراءة تقدير مساحة التخزين.";
  }
}

function saveLecturesToStorage() {
  try {
    const savedLectures = lectures.map(lecture => {
      const { sessionUrl, _sourceFile, ...savedLecture } = lecture;
      return savedLecture;
    });

    localStorage.setItem(
      STORAGE_KEYS.lectures,
      JSON.stringify(savedLectures)
    );

    return true;
  } catch (e) {
    medStepAlert("تعذّر حفظ قائمة المحاضرات بسبب امتلاء مساحة التخزين.");
    return false;
  }
}

// =====================================
// صور البطاقات
// =====================================

function handleCardImageSelect(event) {
  const file = event.target?.files?.[0];

  if (!file) return;

  if (!file.type.startsWith("image/")) {
    medStepAlert("يرجى اختيار صورة صالحة.");
    event.target.value = "";
    return;
  }

  const reader = new FileReader();

  reader.onload = function (e) {
    const img = new Image();

    img.onload = function () {
      const maxDim = 700;
      let { width, height } = img;

      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      pendingCardImageData = canvas.toDataURL(
        "image/jpeg",
        0.78
      );

      updateImagePreviewUI();
    };

    img.onerror = function () {
      medStepAlert("تعذّر قراءة الصورة المختارة.");
    };

    img.src = e.target.result;
  };

  reader.readAsDataURL(file);
}

function clearCardImage() {
  pendingCardImageData = "";

  const input = document.getElementById("cardImageInput");

  if (input) {
    input.value = "";
  }

  updateImagePreviewUI();
}

function updateImagePreviewUI() {
  const wrap = document.getElementById("imagePreviewWrap");
  const img = document.getElementById("cardImagePreview");
  const statusText = document.getElementById("imageStatusText");
  const clearBtn = document.getElementById("clearImageBtn");

  if (pendingCardImageData) {
    if (wrap) wrap.style.display = "block";
    if (img) img.src = pendingCardImageData;
    if (statusText) statusText.textContent = "تم تجهيز الصورة";
    if (clearBtn) clearBtn.style.display = "inline-block";
  } else {
    if (wrap) wrap.style.display = "none";
    if (img) img.src = "";
    if (statusText) {
      statusText.textContent = "لم يتم اختيار صورة";
    }
    if (clearBtn) clearBtn.style.display = "none";
  }
}

// =====================================
// عرض البطاقات
// =====================================

function openCardSubject(subject) {
  cardLibrarySubject = String(subject || "");
  cardLibraryLectureId = "";
  renderCards();
}

function openCardLecture(lectureId) {
  cardLibraryLectureId = String(lectureId || "");
  renderCards();
}

function backCardLibrary() {
  if (cardLibraryLectureId) {
    cardLibraryLectureId = "";
  } else {
    cardLibrarySubject = "";
  }
  renderCards();
}

function renderCardLibraryNavigation(searchQuery = "") {
  const nav = document.getElementById("cardLibraryNav");
  if (!nav) return;

  if (searchQuery) {
    nav.innerHTML = `
      <button type="button" class="card-library-back" onclick="clearCardLibrarySearch()">← المكتبة</button>
      <span class="card-library-path">نتائج البحث</span>
    `;
    return;
  }

  if (!cardLibrarySubject) {
    nav.innerHTML = '<span class="card-library-path is-current">المواد</span>';
    return;
  }

  const lecture = lectures.find(item => String(item.id) === cardLibraryLectureId);
  nav.innerHTML = `
    <button type="button" class="card-library-back" onclick="backCardLibrary()">← ${cardLibraryLectureId ? "المحاضرات" : "المواد"}</button>
    <span class="card-library-separator">/</span>
    <button type="button" class="card-library-crumb" onclick="openCardSubject('${escapeAttr(cardLibrarySubject)}')">${escapeHTML(cardLibrarySubject)}</button>
    ${lecture ? `<span class="card-library-separator">/</span><span class="card-library-path is-current">${escapeHTML(lecture.name || "محاضرة بلا عنوان")}</span>` : ""}
    ${cardLibraryLectureId === "__all__" ? '<span class="card-library-separator">/</span><span class="card-library-path is-current">كل بطاقات المادة</span>' : ""}
  `;
}

function clearCardLibrarySearch() {
  const input = document.getElementById("cardSearchInput");
  if (input) input.value = "";
  cardLibrarySubject = "";
  cardLibraryLectureId = "";
  currentFilter = "الكل";
  renderSubjects();
  renderCards();
}

function renderCardLibraryFolders(box) {
  const subjectNamesInCards = [...new Set(cards.map(card => String(card.subject || "عام")))]
    .sort((a, b) => a.localeCompare(b, "ar"));

  if (!cardLibrarySubject) {
    if (!subjectNamesInCards.length) {
      box.innerHTML = '<p class="card-library-empty">لا توجد بطاقات بعد. أضف بطاقة لتظهر المواد هنا.</p>';
      return;
    }

    box.className = "card-library-list";
    box.innerHTML = subjectNamesInCards.map(subject => {
      const count = cards.filter(card => String(card.subject || "عام") === subject).length;
      return `
        <button type="button" class="card-library-row card-library-subject" onclick="openCardSubject('${escapeAttr(subject)}')">
          <span class="card-library-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg></span>
          <span class="card-library-row-title">${escapeHTML(subject)}</span>
          <span class="card-library-row-count">${count} بطاقة</span>
          <span class="card-library-chevron">‹</span>
        </button>
      `;
    }).join("");
    return;
  }

  const subjectCards = cards.filter(card => String(card.subject || "عام") === cardLibrarySubject);
  const groups = new Map();
  subjectCards.forEach(card => {
    const lecture = lectures.find(item => String(item.id) === String(card.lectureId || ""));
    const key = lecture ? String(lecture.id) : "__unlinked__";
    if (!groups.has(key)) groups.set(key, { lecture, cards: [] });
    groups.get(key).cards.push(card);
  });

  const rows = [];
  [...groups.entries()]
    .filter(([key]) => key !== "__unlinked__")
    .sort((a, b) => String(a[1].lecture?.name || "").localeCompare(String(b[1].lecture?.name || ""), "ar"))
    .forEach(([key, group]) => {
      rows.push(`
        <button type="button" class="card-library-row" onclick="openCardLecture('${escapeAttr(key)}')">
          <span class="card-library-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v6h5M9 13h6M9 17h6"/></svg></span>
          <span class="card-library-row-title">${escapeHTML(group.lecture?.name || "محاضرة بلا عنوان")}</span>
          <span class="card-library-row-count">${group.cards.length} بطاقة</span>
          <span class="card-library-chevron">‹</span>
        </button>
      `);
    });

  const unlinked = groups.get("__unlinked__");
  if (unlinked?.cards.length) {
    rows.push(`
      <button type="button" class="card-library-row" onclick="openCardLecture('__unlinked__')">
        <span class="card-library-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M3 11h18"/></svg></span>
        <span class="card-library-row-title">بطاقات غير مرتبطة بمحاضرة</span>
        <span class="card-library-row-count">${unlinked.cards.length} بطاقة</span>
        <span class="card-library-chevron">‹</span>
      </button>
    `);
  }

  box.className = "card-library-list";
  box.innerHTML = rows.join("") || '<p class="card-library-empty">لا توجد محاضرات أو بطاقات في هذه المادة.</p>';
}

function renderCards() {
  updateCardStats();
  renderHomeDashboard();
  const box = document.getElementById("cards");
  const countEl = document.getElementById("cardsCount");
  const searchQuery = (document.getElementById("cardSearchInput")?.value || "").trim().toLowerCase();
  if (!box) return;

  renderCardLibraryNavigation(searchQuery);

  if (!searchQuery && (!cardLibrarySubject || !cardLibraryLectureId)) {
    renderCardLibraryFolders(box);
    const subjectCards = cardLibrarySubject
      ? cards.filter(card => String(card.subject || "عام") === cardLibrarySubject)
      : cards;
    if (countEl) countEl.textContent = subjectCards.length;
    return;
  }

  const filteredCards = cards.filter(card => {
    const linkedLecture = lectures.find(item => String(item.id) === String(card.lectureId || ""));
    const lectureName = String(linkedLecture?.name || "");
    const lectureSubject = String(linkedLecture ? resolveLectureSubject(linkedLecture.subject || "غير مصنف") : "");
    const matchesSubject = searchQuery
      ? (currentFilter === "الكل" || card.subject === currentFilter)
      : String(card.subject || "عام") === cardLibrarySubject;
    const matchesLecture = searchQuery || cardLibraryLectureId === "__all__"
      ? true
      : cardLibraryLectureId === "__unlinked__"
        ? !linkedLecture
        : String(card.lectureId || "") === cardLibraryLectureId;
    const matchesSearch = !searchQuery ||
      String(card.question || "").toLowerCase().includes(searchQuery) ||
      String(card.answer || "").toLowerCase().includes(searchQuery) ||
      String(card.subject || "").toLowerCase().includes(searchQuery) ||
      lectureName.toLowerCase().includes(searchQuery) ||
      lectureSubject.toLowerCase().includes(searchQuery);
    return matchesSubject && matchesLecture && matchesSearch;
  });

  if (countEl) countEl.textContent = filteredCards.length;
  box.className = "cards-grid";
  box.innerHTML = "";

  if (!filteredCards.length) {
    box.innerHTML = '<p class="card-library-empty">لا توجد بطاقات مطابقة.</p>';
    return;
  }

  filteredCards.forEach(card => {
    const linkedLecture = lectures.find(lecture => String(lecture.id) === String(card.lectureId || ""));
    const lectureTagHtml = linkedLecture
      ? `<div class="card-lecture-tag" title="${escapeAttr(linkedLecture.name || "محاضرة بلا عنوان")}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21Z"/><path d="M4 5.5v15.5M8 7h8M8 11h8"/></svg>${escapeHTML(linkedLecture.name || "محاضرة بلا عنوان")}</div>`
      : "";
    const imgHtml = card.image
      ? `<img src="${escapeAttr(card.image)}" style="max-width:100%;max-height:85px;border-radius:8px;margin-bottom:6px;object-fit:contain;" alt="صورة البطاقة">`
      : "";

    box.innerHTML += `
      <div class="flip-card" onclick="this.classList.toggle('flipped')">
        <div class="flip-card-inner">
          <div class="flip-card-front">
            <div class="card-top">
              <span class="card-subject"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21Z"/><path d="M4 5.5v15.5M8 7h8M8 11h8"/></svg>${escapeHTML(card.subject)}</span>
              <span class="card-flip-hint">اضغط لعرض الجواب</span>
            </div>
            ${lectureTagHtml}
            <div class="card-question">${imgHtml}${escapeHTML(card.question)}</div>
            <div class="card-top" style="justify-content:flex-end;">
              <button type="button" class="delete-btn" onclick="event.stopPropagation();deleteCard('${escapeAttr(card.id)}')">حذف</button>
            </div>
          </div>
          <div class="flip-card-back">
            <div class="card-top"><span class="card-answer-label">الجواب</span><span class="card-flip-hint">اضغط للعودة</span></div>
            <div class="card-answer">${escapeHTML(card.answer)}</div>
          </div>
        </div>
      </div>
    `;
  });
}

function renderSubjects() {
  const slider = document.getElementById("subjectsSlider");

  if (!slider) return;

  const uniqueSubjects = [
    ...new Set(cards.map(c => c.subject).filter(Boolean))
  ];

  if (
    currentFilter !== "الكل" &&
    !uniqueSubjects.includes(currentFilter)
  ) {
    currentFilter = "الكل";
  }

  const subjects = ["الكل", ...uniqueSubjects];

  slider.innerHTML = subjects.map(sub => {
    const count = sub === "الكل"
      ? cards.length
      : cards.filter(c => c.subject === sub).length;

    const safeSub = String(sub)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'");

    return `
      <div
        class="subject-chip ${currentFilter === sub ? "active" : ""}"
        onclick="filterSubject('${safeSub}')"
      >
        ${escapeHTML(sub)} (${count})
      </div>
    `;
  }).join("");
}

function filterSubject(sub) {
  currentFilter = sub;
  renderSubjects();
  renderCards();
}

// =====================================
// إضافة وحذف البطاقات
// =====================================

const SUBJECTS_STORAGE_KEY = "medstep_subject_names";
const DEFAULT_SUBJECT_NAMES = [
  "تشريح 1", "تشريح 2", "فيزيولوجيا", "نسج",
  "كيمياء حيوية", "باثولوجيا", "فارماكولوجيا", "عام"
];

function loadSubjectNames() {
  try {
    const saved = JSON.parse(localStorage.getItem(SUBJECTS_STORAGE_KEY));
    const names = Array.isArray(saved) ? saved : DEFAULT_SUBJECT_NAMES;
    return [...new Set([
      ...names.filter(name => typeof name === "string" && name.trim()),
      ...cards.map(card => String(card.subject || "عام").trim()).filter(Boolean)
    ])];
  } catch (error) {
    return [...DEFAULT_SUBJECT_NAMES];
  }
}

let subjectNames = loadSubjectNames();

function renderCardSubjectOptions(selectedValue) {
  const select = document.getElementById("subject");
  if (!select) return;

  const selected = selectedValue || select.value || subjectNames[0] || "عام";
  select.innerHTML = subjectNames.map(name =>
    `<option value="${escapeAttr(name)}">${escapeHTML(name)}</option>`
  ).join("");

  if (!subjectNames.includes(selected)) {
    subjectNames.push(selected);
    select.innerHTML += `<option value="${escapeAttr(selected)}">${escapeHTML(selected)}</option>`;
  }
  select.value = selected;
  syncCardPickerButtons();
  renderCardLectureOptions();
}

function renderCardLectureOptions(selectedValue) {
  const select = document.getElementById("cardLecture");
  if (!select) return;

  const previousSelection = selectedValue !== undefined ? String(selectedValue) : (select.value || localStorage.getItem("medstep_last_card_lecture_id") || "");
  const availableLectures = [...lectures].sort((a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""), "ar")
  );

  select.innerHTML = [
    '<option value="">بدون ربط بمحاضرة</option>',
    ...availableLectures.map(lecture => {
      const lectureSubject = resolveLectureSubject(lecture.subject || "غير مصنف");
      const label = (lecture.name || "محاضرة بلا عنوان") + " — " + lectureSubject;
      return `<option value="${escapeAttr(lecture.id)}">${escapeHTML(label)}</option>`;
    })
  ].join("");

  select.value = availableLectures.some(lecture => String(lecture.id) === previousSelection)
    ? previousSelection
    : "";
  syncCardPickerButtons();
}

function syncCardSubjectWithLecture() {
  const lectureSelect = document.getElementById("cardLecture");
  if (!lectureSelect) return;
  try { localStorage.setItem("medstep_last_card_lecture_id", lectureSelect.value || ""); } catch (error) {}
  if (!lectureSelect.value) return;

  const lecture = lectures.find(item => String(item.id) === String(lectureSelect.value));
  if (!lecture) return;

  const lectureSubject = resolveLectureSubject(lecture.subject || "عام");
  renderCardSubjectOptions(lectureSubject);

  try {
    localStorage.setItem(SUBJECTS_STORAGE_KEY, JSON.stringify(subjectNames));
  } catch (error) {
    console.warn("Could not persist lecture subject in card subjects:", error);
  }
  syncCardPickerButtons();
}

let activeCardPickerSelectId = null;

function syncCardPickerButtons() {
  const subjectSelect = document.getElementById("subject");
  const lectureSelect = document.getElementById("cardLecture");
  const subjectButton = document.getElementById("cardSubjectPickerButton");
  const lectureButton = document.getElementById("cardLecturePickerButton");
  if (subjectButton && subjectSelect) {
    const label = subjectSelect.selectedOptions[0]?.textContent || "اختر المادة";
    const target = subjectButton.querySelector("[data-picker-value]");
    if (target) target.textContent = label;
  }
  if (lectureButton && lectureSelect) {
    const label = lectureSelect.selectedOptions[0]?.textContent || "بدون ربط بمحاضرة";
    const target = lectureButton.querySelector("[data-picker-value]");
    if (target) target.textContent = label;
  }
}

function openCardPicker(selectId) {
  const select = document.getElementById(selectId);
  const modal = document.getElementById("cardSubjectPickerModal");
  const title = document.getElementById("cardPickerTitle");
  const options = document.getElementById("cardPickerOptions");
  if (!select || !modal || !options) return;
  activeCardPickerSelectId = selectId;
  if (title) title.textContent = selectId === "subject" ? "اختيار المادة" : "ربط بمحاضرة";
  options.innerHTML = [...select.options].map(option =>
    `<button type="button" class="lecture-picker-option${option.value === select.value ? " is-selected" : ""}" data-value="${escapeAttr(option.value)}" onclick="selectCardPickerOption(this.dataset.value)">
      <span>${escapeHTML(option.textContent)}</span><span class="lecture-picker-check" aria-hidden="true">${option.value === select.value ? "✓" : ""}</span>
    </button>`
  ).join("");
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("lecture-picker-open");
  modal.querySelector(".lecture-picker-close")?.focus();
}

function closeCardPicker() {
  const modal = document.getElementById("cardSubjectPickerModal");
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("lecture-picker-open");
  const triggerId = activeCardPickerSelectId === "subject" ? "cardSubjectPickerButton" : "cardLecturePickerButton";
  document.getElementById(triggerId)?.focus();
  activeCardPickerSelectId = null;
}

function selectCardPickerOption(value) {
  const selectId = activeCardPickerSelectId;
  const select = document.getElementById(selectId || "");
  if (!select) return;
  select.value = value;
  closeCardPicker();
  if (selectId === "subject") renderCardLectureOptions();
  else syncCardSubjectWithLecture();
  syncCardPickerButtons();
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeCardPicker();
});

function renderManualQuizSubjectOptions(selectedValue) {
  const select = document.getElementById("manualQuizSubject");
  if (!select) return;
  const lectureSubjects = lectures.map(item => resolveLectureSubject(item.subject || "غير مصنف"));
  const allSubjects = [...new Set([...subjectNames, ...lectureSubjectNames, ...lectureSubjects])];
  const selected = selectedValue || select.value || allSubjects[0] || "عام";
  select.innerHTML = allSubjects.map(name =>
    `<option value="${escapeAttr(name)}">${escapeHTML(name)}</option>`
  ).join("");
  if (!allSubjects.includes(selected)) {
    select.insertAdjacentHTML("beforeend", `<option value="${escapeAttr(selected)}">${escapeHTML(selected)}</option>`);
  }
  select.value = selected;
  renderManualQuizLectureOptions();
  syncQuizPickerButtons();
}

function renderManualQuizLectureOptions(selectedValue) {
  const select = document.getElementById("manualQuizLecture");
  const subjectSelect = document.getElementById("manualQuizSubject");
  if (!select || !subjectSelect) return;
  const subject = resolveLectureSubject(subjectSelect.value || "عام");
  const previous = selectedValue !== undefined ? String(selectedValue) : String(select.value || localStorage.getItem("medstep_last_manual_quiz_lecture_id") || "");
  const available = lectures.filter(lecture =>
    resolveLectureSubject(lecture.subject || "غير مصنف") === subject
  ).sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "ar"));
  select.innerHTML = [
    '<option value="">بدون ربط بمحاضرة</option>',
    ...available.map(lecture =>
      `<option value="${escapeAttr(lecture.id)}">${escapeHTML(lecture.name || "محاضرة بلا عنوان")}</option>`
    )
  ].join("");
  select.value = available.some(lecture => String(lecture.id) === previous) ? previous : "";
  syncQuizPickerButtons();
}

function syncManualQuizLectureSubject() {
  try { localStorage.setItem("medstep_last_manual_quiz_lecture_id", ""); } catch (error) {}
  renderManualQuizLectureOptions("");
}

function syncManualQuizSubjectFromLecture() {
  const lectureSelect = document.getElementById("manualQuizLecture");
  if (!lectureSelect) return;
  try { localStorage.setItem("medstep_last_manual_quiz_lecture_id", lectureSelect.value || ""); } catch (error) {}
  if (!lectureSelect.value) return;
  const lecture = lectures.find(item => String(item.id) === String(lectureSelect.value));
  if (!lecture) return;
  renderManualQuizSubjectOptions(resolveLectureSubject(lecture.subject || "غير مصنف"));
}
async function addSubjectFromSelect(selectId) {
  const select = document.getElementById(selectId);
  if (!select) return;
  const entered = await medStepPrompt("اكتب اسم المادة الجديدة:", "", { title: "إضافة مادة جديدة", placeholder: "اسم المادة", inputLabel: "اسم المادة" });
  if (entered === null) return;
  const name = entered.trim();
  if (!name) { medStepAlert("اسم المادة لا يمكن أن يكون فارغاً."); return; }
  const existing = subjectNames.find(item => item.toLocaleLowerCase("ar") === name.toLocaleLowerCase("ar"));
  if (existing) {
    medStepAlert("هذه المادة موجودة بالفعل.");
    renderCardSubjectOptions(existing);
    renderManualQuizSubjectOptions(existing);
    return;
  }
  const previousNames = [...subjectNames];
  subjectNames.push(name);
  try { localStorage.setItem(SUBJECTS_STORAGE_KEY, JSON.stringify(subjectNames)); }
  catch (error) {
    subjectNames = previousNames;
    medStepAlert("تعذّر حفظ المادة. تحقق من مساحة التخزين في المتصفح.");
    return;
  }
  renderCardSubjectOptions(name);
  renderManualQuizSubjectOptions(name);
  renderSubjects();
  if (typeof initQuizSetup === "function") initQuizSetup();
  const target = document.getElementById(selectId);
  if (target) target.value = name;
}

async function renameSubjectFromSelect(selectId) {
  const select = document.getElementById(selectId);
  if (!select) return;
  const oldName = select.value;
  const newName = await medStepPrompt("اكتب الاسم الجديد للمادة:", oldName, { title: "تعديل اسم المادة", placeholder: "اسم المادة", inputLabel: "اسم المادة" });
  if (newName === null) return;
  const cleanName = newName.trim();
  if (!cleanName) { medStepAlert("اسم المادة لا يمكن أن يكون فارغاً."); return; }
  if (cleanName === oldName) return;
  if (subjectNames.includes(cleanName)) { medStepAlert("يوجد مادة بهذا الاسم بالفعل."); return; }

  const previousCards = cards;
  const previousNames = [...subjectNames];
  const previousQuizzes = typeof manualQuizzes !== "undefined" ? manualQuizzes : null;
  cards = cards.map(card => card.subject === oldName ? { ...card, subject: cleanName } : card);
  subjectNames = subjectNames.map(name => name === oldName ? cleanName : name);

  if (typeof manualQuizzes !== "undefined") {
    manualQuizzes = manualQuizzes.map(quiz => quiz.subject === oldName ? { ...quiz, subject: cleanName } : quiz);
    if (typeof persistManualQuizzes === "function" && !persistManualQuizzes()) {
      cards = previousCards; subjectNames = previousNames; manualQuizzes = previousQuizzes; return;
    }
  }

  if (quizSettings.subject === oldName) {
    quizSettings = { ...quizSettings, subject: cleanName };
    try { localStorage.setItem(STORAGE_KEYS.quizSettings, JSON.stringify(quizSettings)); } catch (error) {}
  }
  try {
    localStorage.setItem(SUBJECTS_STORAGE_KEY, JSON.stringify(subjectNames));
  } catch (error) {
    cards = previousCards; subjectNames = previousNames;
    if (previousQuizzes) manualQuizzes = previousQuizzes;
    medStepAlert("تعذّر حفظ أسماء المواد في هذا المتصفح."); return;
  }
  if (!saveToStorage()) {
    cards = previousCards; subjectNames = previousNames;
    if (previousQuizzes) manualQuizzes = previousQuizzes;
    try { localStorage.setItem(SUBJECTS_STORAGE_KEY, JSON.stringify(subjectNames)); } catch (error) {}
    return;
  }

  if (currentFilter === oldName) currentFilter = cleanName;
  renderCardSubjectOptions(cleanName);
  renderManualQuizSubjectOptions(cleanName);
  renderSubjects(); renderCards(); initQuizSetup();
  if (typeof renderManualQuizzes === "function") renderManualQuizzes();
  medStepAlert("تم تعديل اسم المادة بنجاح.");
}

function renameSelectedSubject() { renameSubjectFromSelect("subject"); }
function renameManualQuizSubject() { renameSubjectFromSelect("manualQuizSubject"); }
function openCardAddModal() {
  const modal = document.getElementById("cardAddModal");
  if (!modal) return;
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("card-add-modal-open");
  syncCardPickerButtons();
}

function closeCardAddModal() {
  const modal = document.getElementById("cardAddModal");
  if (!modal) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("card-add-modal-open");
  document.getElementById("openCardAddButton")?.focus();
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && document.getElementById("cardAddModal")?.hidden === false) closeCardAddModal();
});

function saveCard() {
  const qEl = document.getElementById("question");
  const aEl = document.getElementById("answer");
  const sEl = document.getElementById("subject");

  if (!qEl || !aEl || !sEl) return;

  const q = qEl.value.trim();
  const a = aEl.value.trim();
  const s = sEl.value.trim() || "عام";
  const lectureSelect = document.getElementById("cardLecture");
  const selectedLectureId = lectureSelect?.value || "";
  const selectedLecture = selectedLectureId
    ? lectures.find(lecture => String(lecture.id) === String(selectedLectureId))
    : null;

  if (selectedLecture && resolveLectureSubject(selectedLecture.subject || "غير مصنف") !== resolveLectureSubject(s)) {
    medStepAlert("المحاضرة المختارة لا تتبع المادة المحددة. اختر المحاضرة من القائمة مجدداً.");
    renderCardLectureOptions();
    return;
  }

  if (!q || !a) {
    medStepAlert("املأ السؤال والجواب!");
    return;
  }

  const newCard = {
    id: generateUniqueId(),
    subject: s,
    lectureId: selectedLecture ? String(selectedLecture.id) : null,
    question: q,
    answer: a,
    image: pendingCardImageData,

    // البطاقة الجديدة تبدأ دون سجل FSRS
    fsrs: null,
    fsrsReviews: []
  };

  cards.unshift(newCard);

  if (!saveToStorage()) {
    cards.shift();
    return;
  }

  renderSubjects();
  renderCards();

  clearCardImage();

  qEl.value = "";
  aEl.value = "";
  closeCardAddModal();
}

async function deleteCard(id) {
  if (!(await medStepConfirm("هل تريد حذف هذه البطاقة؟"))) return;

  const previousCards = [...cards];

  cards = cards.filter(
    c => String(c.id) !== String(id)
  );

  if (!saveToStorage()) {
    cards = previousCards;
    return;
  }

  renderSubjects();
  renderCards();
}

// =====================================
// النسخ الاحتياطي والاستيراد
// =====================================

// النسخ الاحتياطي الكامل لبيانات MedStep
function exportFullMedStepBackup() {
  const status = document.getElementById("medstepBackupStatus");
  try {
    const data = {};
    for (let index = 0; index < localStorage.length; index++) {
      const key = localStorage.key(index);
      if (key && key.startsWith("medstep_")) data[key] = localStorage.getItem(key);
    }
    const payload = { app: "MedStep", backupVersion: 1, exportedAt: new Date().toISOString(), data };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "medstep-full-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (status) status.textContent = "تم تجهيز النسخة الاحتياطية الكاملة. احتفظ بالملف في مكان آمن.";
  } catch (error) {
    console.error("MedStep backup export error:", error);
    if (status) status.textContent = "تعذّر إنشاء النسخة الاحتياطية. تحقق من مساحة المتصفح ثم حاول مجدداً.";
  }
}

function importFullMedStepBackup(event) {
  const file = event.target?.files?.[0];
  const status = document.getElementById("medstepBackupStatus");
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function(loadEvent) {
    let previous = {};
    let changed = false;
    try {
      const backup = JSON.parse(loadEvent.target.result);
      if (!backup || backup.app !== "MedStep" || backup.backupVersion !== 1 ||
          !backup.data || typeof backup.data !== "object" || Array.isArray(backup.data)) {
        throw new Error("invalid backup");
      }
      const entries = Object.entries(backup.data);
      if (!entries.length || entries.some(([key, value]) =>
        !key.startsWith("medstep_") || typeof value !== "string")) throw new Error("invalid data");
      if (!(await medStepConfirm("استعادة هذه النسخة ستستبدل بيانات MedStep الحالية بالبيانات الموجودة في الملف. هل تريد المتابعة؟", "تأكيد استعادة النسخة الاحتياطية"))) {
        if (status) status.textContent = "تم إلغاء الاستعادة. بياناتك الحالية لم تتغير.";
        return;
      }
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (key && key.startsWith("medstep_")) previous[key] = localStorage.getItem(key);
      }
      for (const key of Object.keys(previous)) localStorage.removeItem(key);
      changed = true;
      for (const [key, value] of entries) localStorage.setItem(key, value);
      if (status) status.textContent = "تمت استعادة البيانات. سيتم تحديث الصفحة لتحميل تقدمك.";
      medStepAlert("تمت استعادة نسخة MedStep الاحتياطية بنجاح. ستُحدّث الصفحة الآن.");
      window.location.reload();
    } catch (error) {
      console.error("MedStep backup import error:", error);
      if (changed) {
        try {
          for (let index = localStorage.length - 1; index >= 0; index--) {
            const key = localStorage.key(index);
            if (key && key.startsWith("medstep_")) localStorage.removeItem(key);
          }
          for (const [key, value] of Object.entries(previous)) localStorage.setItem(key, value);
        } catch (rollbackError) { console.error("MedStep backup rollback error:", rollbackError); }
      }
      if (status) status.textContent = "تعذّرت استعادة النسخة. تحقق من أن الملف نسخة MedStep صحيحة.";
      medStepAlert("تعذّرت استعادة النسخة الاحتياطية. لم يتم اعتماد الملف.");
    } finally {
      event.target.value = "";
    }
  };
  reader.onerror = function() {
    if (status) status.textContent = "تعذّرت قراءة الملف. حاول اختيار النسخة مرة أخرى.";
    event.target.value = "";
  };
  reader.readAsText(file);
}

function exportCardsJSON() {
  const payload = JSON.stringify({
    exportedAt: new Date().toISOString(),
    cards
  }, null, 2);

  const blob = new Blob(
    [payload],
    { type: "application/json" }
  );

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = "medstep-cards-backup.json";
  a.click();

  URL.revokeObjectURL(url);
}

function importCardsJSON(event) {
  const file = event.target?.files?.[0];

  if (!file) return;

  const reader = new FileReader();

  reader.onload = function (e) {
    try {
      const parsed = JSON.parse(e.target.result);

      const imported = Array.isArray(parsed)
        ? parsed
        : (
          Array.isArray(parsed?.cards)
            ? parsed.cards
            : null
        );

      if (!imported) {
        medStepAlert("ملف النسخة الاحتياطية غير صالح.");
        return;
      }

      const normalized = imported
        .filter(item =>
          item &&
          item.question &&
          item.answer
        )
        .map(item => ({
          id: String(item.id || generateUniqueId()),
          subject: String(item.subject || "عام"),
          question: String(item.question),
          answer: String(item.answer),

          image: typeof item.image === "string"
            ? item.image
            : "",

          // الحفاظ على بيانات FSRS
          fsrs: item.fsrs &&
            typeof item.fsrs === "object"
              ? item.fsrs
              : null,

          fsrsReviews: Array.isArray(item.fsrsReviews)
            ? item.fsrsReviews
            : []
        }));

      const previousCards = [...cards];

      cards = [...normalized, ...cards];

      if (!saveToStorage()) {
        cards = previousCards;
        return;
      }

      renderSubjects();
      renderCards();

      medStepAlert(
        `تم استيراد ${normalized.length} بطاقة بنجاح.`
      );

    } catch (err) {
      console.error(err);
      medStepAlert("تعذّر قراءة ملف JSON.");
    } finally {
      event.target.value = "";
    }
  };

  reader.readAsText(file);
}

// =====================================
// جلسة المراجعة الذكية
// =====================================

async function startReview({ allSubjects = false, limit } = {}) {
  const reviewSection = document.getElementById("reviewSection");
  const box = document.getElementById("reviewBox");

  if (!reviewSection || !box) return;

  if (cards.length === 0) {
    medStepAlert("لا توجد بطاقات للمراجعة. أضف بعض البطاقات أولاً.");
    return;
  }

  try {
    box.innerHTML = `
      <div class="review-loading">
        <div class="review-loader"></div>
        <p>جارٍ تجهيز البطاقات وحساب مواعيد المراجعة...</p>
      </div>
    `;

    reviewSection.style.display = "block";
    document.body.classList.add("review-mode");

    const { scheduler } = await getFsrsScheduler();

    const pool = allSubjects || currentFilter === "الكل"
      ? [...cards]
      : cards.filter(
          card => card.subject === currentFilter
        );

    const now = new Date();

    // البطاقات الجديدة والمستحقة فقط
    reviewQueue = pool.filter(
      card => isCardDue(card, now)
    );

    // A short study session prioritizes the most overdue cards.
    if (Number.isInteger(limit) && limit > 0 && reviewQueue.length > limit) {
      reviewQueue.sort((a, b) => (Date.parse(a.fsrs?.dueAt) || 0) - (Date.parse(b.fsrs?.dueAt) || 0));
      reviewQueue = reviewQueue.slice(0, limit);
    }

    // خلط البطاقات
    for (
      let i = reviewQueue.length - 1;
      i > 0;
      i--
    ) {
      const j = Math.floor(Math.random() * (i + 1));

      [
        reviewQueue[i],
        reviewQueue[j]
      ] = [
        reviewQueue[j],
        reviewQueue[i]
      ];
    }

    reviewTotal = reviewQueue.length;
    reviewReviewedCount = 0;
    reviewSessionStartedAt = Date.now();
    showReviewAnswer = false;
    isRatingCard = false;

    renderReviewCard();

  } catch (error) {
    console.error("Review start error:", error);

    box.innerHTML = `
      <div class="review-card-box">
        <h3>تعذّر تشغيل نظام المراجعة</h3>
        <p>
          تحقق من اتصال الإنترنت ثم حاول مجدداً.
        </p>
        <button
          class="btn"
          onclick="endReview()"
        >
          إغلاق
        </button>
      </div>
    `;
  }
}

// =====================================
// عرض بطاقة المراجعة
// =====================================

function renderReviewCard() {
  const box = document.getElementById("reviewBox");

  if (!box) return;

  const current = reviewQueue[0];

  // انتهت البطاقات
  if (!current) {
    const now = new Date();

    const remaining = cards.filter(card => {
      const matchesSubject =
        currentFilter === "الكل" ||
        card.subject === currentFilter;

      return (
        matchesSubject &&
        !isCardDue(card, now)
      );
    }).length;

    const sessionDuration = reviewSessionStartedAt
      ? Math.max(
          0,
          Math.round(
            (Date.now() - reviewSessionStartedAt) / 60000
          )
        )
      : 0;

    box.innerHTML = `
      <div class="review-finished">

        <div class="review-finished-icon">
          🎉
        </div>

        <h2>أحسنت! انتهت المراجعة</h2>

        <div class="review-stats">

          <div>
            <strong>${reviewReviewedCount}</strong>
            <span>بطاقة تمت مراجعتها</span>
          </div>

          <div>
            <strong>${remaining}</strong>
            <span>بطاقة موعدها لاحق</span>
          </div>

          <div>
            <strong>${sessionDuration}</strong>
            <span>مدة الجلسة بالدقائق</span>
          </div>

          <div>
            <strong>${cards.length}</strong>
            <span>إجمالي البطاقات</span>
          </div>

        </div>

        <p>
          تم تحديث مواعيد المراجعة وحفظ تقدمك.
        </p>

        <button
          class="btn"
          onclick="endReview()"
        >
          العودة إلى الصفحة الرئيسية
        </button>

      </div>
    `;

    return;
  }

  const progress = reviewTotal
    ? Math.round(
        (reviewReviewedCount / reviewTotal) * 100
      )
    : 0;

  const imgHtml = current.image
    ? `
      <div class="review-image-wrap">
        <img
          src="${escapeAttr(current.image)}"
          alt="صورة البطاقة"
        >
      </div>
    `
    : "";

  box.innerHTML = `
    <div class="review-main">

      <div class="review-top-info">

        <span class="review-subject">
          📚 ${escapeHTML(current.subject)}
        </span>

        <span class="review-counter">
          ${reviewReviewedCount + 1} / ${reviewTotal}
        </span>

      </div>

      <div class="review-progress-track">
        <div
          class="review-progress-fill"
          style="width:${progress}%"
        ></div>
      </div>

      <div class="review-question-area">

        <span class="review-label">
          السؤال
        </span>

        ${imgHtml}

        <div class="review-question">
          ${escapeHTML(current.question)}
        </div>

      </div>

      ${
        showReviewAnswer
          ? `
            <div class="review-answer-area">

              <span class="review-label">
                الإجابة
              </span>

              <div class="review-answer">
                ${escapeHTML(current.answer)}
              </div>

            </div>

            <div class="review-rating-area">

              <h3>
                كيف كان تذكّرك للإجابة؟
              </h3>

              <p>
                اختر التقييم الأقرب إلى أدائك
              </p>

              <div class="fsrs-rating-grid">

                <button
                  class="fsrs-rating again"
                  onclick="rateCard(1)"
                >
                  <strong>مرة أخرى</strong>
                  <span>Again</span>
                </button>

                <button
                  class="fsrs-rating hard"
                  onclick="rateCard(2)"
                >
                  <strong>صعبة</strong>
                  <span>Hard</span>
                </button>

                <button
                  class="fsrs-rating good"
                  onclick="rateCard(3)"
                >
                  <strong>جيدة</strong>
                  <span>Good</span>
                </button>

                <button
                  class="fsrs-rating easy"
                  onclick="rateCard(4)"
                >
                  <strong>سهلة</strong>
                  <span>Easy</span>
                </button>

              </div>

            </div>
          `
          : `
            <button
              class="btn review-reveal-btn"
              onclick="revealReviewAnswer()"
            >
              إظهار الإجابة
            </button>
          `
      }

    </div>
  `;
}

// =====================================
// إظهار الإجابة
// =====================================

function revealReviewAnswer() {
  if (!reviewQueue.length) return;

  showReviewAnswer = true;
  renderReviewCard();
}

// =====================================
// تقييم البطاقة وفق FSRS
// 1 = Again
// 2 = Hard
// 3 = Good
// 4 = Easy
// =====================================

async function rateCard(ratingValue) {
  if (
    !showReviewAnswer ||
    !reviewQueue.length ||
    isRatingCard
  ) {
    return;
  }

  const current = reviewQueue[0];

  const ratingMap = {
    1: "Again",
    2: "Hard",
    3: "Good",
    4: "Easy"
  };

  const ratingClassMap = {
    1: "again",
    2: "hard",
    3: "good",
    4: "easy"
  };

  const ratingName = ratingMap[ratingValue];

  if (!ratingName) return;

  const ratingButton = document.querySelector(
    `.fsrs-rating.${ratingClassMap[ratingValue]}`
  );

  isRatingCard = true;

  // منع الضغط المتكرر
  document.querySelectorAll(".fsrs-rating").forEach(btn => {
    btn.disabled = true;
  });

  try {
    const { scheduler, Rating } = await getFsrsScheduler();

    const cardIndex = cards.findIndex(
      card =>
        String(card.id) === String(current.id)
    );

    if (cardIndex === -1) {
      reviewQueue.shift();
      showReviewAnswer = false;
      isRatingCard = false;
      renderReviewCard();
      return;
    }

    const oldCard = cards[cardIndex];

    // الحصول على حالة البطاقة
    const fsrsCard = await getCardFsrsState(
      oldCard,
      scheduler
    );

    // تنفيذ تقييم FSRS الحقيقي
    const result = scheduler.review({
      card: fsrsCard,
      grade: Rating[ratingName],
      now: new Date()
    });

    // حفظ البطاقة الجديدة وسجل المراجعة
    const updatedCard = {
      ...oldCard,

      fsrs: serializeFsrsCard(result.card),

      fsrsReviews: [
        ...(Array.isArray(oldCard.fsrsReviews)
          ? oldCard.fsrsReviews
          : []),

        result.revlog
      ]
    };

    cards[cardIndex] = updatedCard;

    // حفظ التغييرات
    if (!saveToStorage()) {
      cards[cardIndex] = oldCard;
      isRatingCard = false;

      if (ratingButton) {
        ratingButton.disabled = false;
      }

      document.querySelectorAll(".fsrs-rating").forEach(btn => {
        btn.disabled = false;
      });

      return;
    }
updateCardStats();
    // الانتقال إلى البطاقة التالية
   
    reviewQueue.shift();

    reviewReviewedCount++;
    showReviewAnswer = false;
    isRatingCard = false;

    renderReviewCard();

  } catch (error) {
    console.error("FSRS rating error:", error);

    isRatingCard = false;

    medStepAlert(
      "حدث خطأ أثناء تحديث موعد البطاقة. لم يتم اعتماد التقييم."
    );

    document.querySelectorAll(".fsrs-rating").forEach(btn => {
      btn.disabled = false;
    });
  }
}

// =====================================
// إنهاء جلسة المراجعة
// =====================================

function endReview() {
  const reviewSection = document.getElementById("reviewSection");

  if (reviewSection) {
    reviewSection.style.display = "none";
  }

  document.body.classList.remove("review-mode");

  reviewQueue = [];
  reviewTotal = 0;
  reviewReviewedCount = 0;
  showReviewAnswer = false;
  reviewSessionStartedAt = null;
  isRatingCard = false;
}

// توافق مع الأزرار القديمة التي ما زالت تستدعي هذه الدالة.
function openDrawerTab(tab) {
  if (tab === "lect") {
    showAppView("lectures");
    return;
  }
  if (tab === "pdf") {
    openPdfExtractor();
    return;
  }
  if (tab === "trans") showAppView("translator");
}

function openPdfExtractor() {
  const modal = document.getElementById("pdfExtractorModal");
  if (!modal) return;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("pdf-modal-open");
  modal.querySelector(".pdf-extractor-close")?.focus();
}

function closePdfExtractor() {
  const modal = document.getElementById("pdfExtractorModal");
  if (!modal) return;
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("pdf-modal-open");
}

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closePdfExtractor();
});

// =====================================
// الترجمة الطبية
// =====================================


let translatorSessionHistory = [];

function renderTranslatorHistory() {
  const list = document.getElementById("translatorHistoryList");
  if (!list) return;
  list.innerHTML = translatorSessionHistory.length ? translatorSessionHistory.map(item =>
    `<div class="translator-history-item"><strong>${escapeHTML(item.source)}</strong><span>${escapeHTML(item.translated)}</span></div>`
  ).join("") : '<span class="translator-input-hint">لا توجد ترجمات بعد.</span>';
}

function updateTranslatorPanels(source, translated) {
  const compare = document.getElementById("translatorCompare");
  if (compare) compare.innerHTML = `<div><small>النص الأصلي</small>${escapeHTML(source)}</div><div><small>النص المترجم</small>${escapeHTML(translated)}</div>`;
  translatorSessionHistory.unshift({ source, translated });
  translatorSessionHistory = translatorSessionHistory.slice(0, 12);
  renderTranslatorHistory();
}

async function translateMedicalTerm() {
  const inputEl = document.getElementById("medicalTermInput");
  const resultEl = document.getElementById("translationResult");
  const dirEl = document.getElementById("translateDirection");
  if (!inputEl || !resultEl || !dirEl) return;

  const term = inputEl.value.trim();
  const dir = dirEl.value;
  if (!term) {
    resultEl.textContent = "أدخل مصطلحاً أو نصاً أولاً.";
    return;
  }

  resultEl.textContent = "جاري الترجمة...";
  try {
    const [fromLang, toLang] = dir.split("|");
    const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(term)}&langpair=${encodeURIComponent(fromLang)}|${encodeURIComponent(toLang)}`);
    if (!res.ok) throw new Error("Translation service unavailable");
    const data = await res.json();
    const translated = data?.responseData?.translatedText;
    if (!translated) throw new Error("No translation returned");
    resultEl.innerHTML = `<div><strong>الأصلي:</strong> ${escapeHTML(term)}</div><div><strong>الترجمة:</strong> <span>${escapeHTML(translated)}</span></div>`;
    updateTranslatorPanels(term, translated);
  } catch (error) {
    resultEl.textContent = "تعذرت الترجمة حالياً. تحقق من الاتصال وحاول مرة أخرى.";
  }
}

void renderLectureStorageInfo();

document.addEventListener("DOMContentLoaded", renderTranslatorHistory);

// =====================================
// استخراج النص من ملفات PDF
// =====================================

async function extractPdfText(event) {
  const file = event.target?.files?.[0];
  const statusEl = document.getElementById("pdfExtractStatus");
  const textEl = document.getElementById("pdfExtractedText");
  const previewEl = document.getElementById("pdfPagePreview");

  if (!file) return;

  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    if (statusEl) statusEl.textContent = "يرجى اختيار ملف PDF فقط.";
    event.target.value = "";
    return;
  }

  if (file.size > 20 * 1024 * 1024) {
    if (statusEl) statusEl.textContent = "حجم الملف أكبر من 20 ميغابايت. اختر ملفاً أصغر.";
    event.target.value = "";
    return;
  }

  if (!window.MedStepAILayoutEngine || typeof window.MedStepAILayoutEngine.extractPageLayout !== "function") {
    if (statusEl) statusEl.textContent = "تعذّر تحميل محرك تنسيق PDF المشترك. أعد تحميل الصفحة ثم حاول مجدداً.";
    event.target.value = "";
    return;
  }

  if (!window.pdfjsLib) {
    if (statusEl) statusEl.textContent = "تعذّر تحميل أداة قراءة PDF. تحقق من الاتصال بالإنترنت ثم أعد تحميل الصفحة.";
    event.target.value = "";
    return;
  }

  if (statusEl) statusEl.textContent = "جارٍ قراءة الملف وعرض الصفحات...";
  if (textEl) textEl.value = "";
  if (previewEl) previewEl.replaceChildren();

  try {
    const buffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;

    if (pdf.numPages > 50) {
      throw new Error("النسخة الحالية تدعم ملفات حتى 50 صفحة. قسّم الملف ثم أعد المحاولة.");
    }

    const pageTexts = [];
    let renderedPages = 0;

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);

      // Render the original page so photos, diagrams and their exact positions
      // remain visible even when the extracted text is edited separately.
      if (previewEl) {
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(1.35, 900 / baseViewport.width);
        const viewport = page.getViewport({ scale });
        const pageWrap = document.createElement("section");
        pageWrap.className = "pdf-page";

        const pageTitle = document.createElement("p");
        pageTitle.className = "pdf-page-title";
        pageTitle.textContent = "الصفحة " + pageNumber;

        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);

        canvas.width = Math.floor(viewport.width * pixelRatio);
        canvas.height = Math.floor(viewport.height * pixelRatio);
        canvas.style.width = "100%";
        canvas.style.height = "auto";

        pageWrap.append(pageTitle, canvas);
        previewEl.appendChild(pageWrap);

        await page.render({
          canvasContext: context,
          viewport,
          transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0]
        }).promise;

        renderedPages++;
      }

      const content = await page.getTextContent();
      const baseViewport = page.getViewport({ scale: 1 });
      const layout = window.MedStepAILayoutEngine.extractPageLayout(
        content.items,
        content.styles,
        baseViewport.width
      );
      const pageText = String(layout?.text || "").trim();

      if (pageText) {
        pageTexts.push("— الصفحة " + pageNumber + " —\n" + pageText);
      }
    }

    const extractedText = pageTexts.join("\n\n").trim();

    if (textEl) textEl.value = extractedText;

    if (statusEl) {
      if (extractedText) {
        statusEl.textContent = "تم عرض " + renderedPages + " صفحة واستخراج النص منها. الصور والرسومات ظاهرة في المعاينة، والنص قابل للتعديل أدناه.";
      } else {
        statusEl.textContent = "تم عرض " + renderedPages + " صفحة. لم يُعثر على نص قابل للاستخراج؛ قد يكون الملف ممسوحاً ضوئياً، لكن الصور والصفحات ظاهرة أعلاه.";
      }
    }
  } catch (error) {
    console.error("PDF extraction error:", error);
    if (statusEl) {
      statusEl.textContent = error.message || "حدث خطأ أثناء قراءة ملف PDF.";
    }
  } finally {
    event.target.value = "";
  }
}

// =====================================
// رفع ملفات المحاضرات
// =====================================

const medStepAIIndexingByLecture = new Map();

async function medStepAIAutoIndexLecture(lecture) {
  const id = String(lecture?.id || "");
  const pending = medStepAIIndexingByLecture.get(id);
  if (pending) return pending;
  const indexing = medStepAIRunAutoIndexLecture(lecture);
  medStepAIIndexingByLecture.set(id, indexing);
  try {
    return await indexing;
  } finally {
    medStepAIIndexingByLecture.delete(id);
  }
}

async function medStepAIRunAutoIndexLecture(lecture) {
  const id = String(lecture?.id || "");
  let savedSource = null;
  try {
    if (id && window.MedStepAIEngine?.getLectureSource) {
      savedSource = await window.MedStepAIEngine.getLectureSource(id);
    }
  } catch (sourceReadError) {
    console.warn("MedStep saved lecture source lookup failed:", sourceReadError);
  }
  const source = lecture && (lecture._sourceFile || savedSource?.blob || lecture.sessionUrl || sessionLectureUrls.get(id) || lecture.dataUrl);
  const isPdf = /pdf/i.test(String(lecture?.type || "")) || String(lecture?.name || "").toLowerCase().endsWith(".pdf");
  const status = document.getElementById("medstepAIAutoIndexStatus");
  if (!lecture || !id || !isPdf) {
    if (status && lecture) status.textContent = "تمت إضافة الملف. الفهرسة التلقائية متاحة حالياً لملفات PDF.";
    return { skipped: true };
  }
  if (!source || !window.MedStepAIEngine?.indexPdf) {
    if (status) status.textContent = "تعذّر بدء الفهرسة التلقائية؛ تحقق من توفر الملف ومحرك PDF.";
    return { error: true };
  }
  if (status) status.textContent = "جارٍ تجهيز «" + (lecture.name || "المحاضرة") + "» لنُوى تلقائياً…";
  try {
    if (lecture?._sourceFile && window.MedStepAIEngine.saveLectureSource) {
      await window.MedStepAIEngine.saveLectureSource(id, lecture._sourceFile);
    }
    const result = await window.MedStepAIEngine.indexPdf(id, source, {
      name: lecture.name || "",
      subject: lecture.subject || "عام",
      sourceName: lecture.name || ""
    }, {
      onProgress: progress => {
        if (status && progress && progress.message) status.textContent = "جارٍ تجهيز «" + (lecture.name || "المحاضرة") + "»: " + progress.message;
      }
    });
    if (status) status.textContent = "أصبحت «" + (lecture.name || "المحاضرة") + "» جاهزة لنُوى · " +
      result.pageCount + " صفحة · " + result.chunkCount + " مقطع" +
      (result.ocrPages ? " · تعرّف OCR على " + result.ocrPages + " صفحة مصوّرة." : ".");
    return result;
  } catch (error) {
    console.error("MedStep AI automatic lecture indexing error:", error);
    if (status) status.textContent = "تعذّرت فهرسة «" + (lecture.name || "المحاضرة") + "»: " +
      (error?.message || "خطأ غير معروف") + ".";
    return { error: true, message: error?.message || String(error) };
  }
}

async function handleLectureUpload(event) {
  const files = Array.from(event.target?.files || []);
  if (!files.length) return;

  const totalBytes = files.reduce((sum, file) => sum + (Number(file.size) || 0), 0);
  try {
    if (navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      const quota = Number(estimate.quota) || 0;
      const usage = Number(estimate.usage) || 0;
      const available = Math.max(0, quota - usage);
      if (quota && totalBytes > available * 0.95) {
        await medStepAlert(
          "المساحة المتاحة المقدّرة في تخزين الموقع لا تكفي لهذه الملفات.\n" +
          "المطلوب تقريباً: " + formatLectureBytes(totalBytes) +
          "\nالمتاح تقريباً: " + formatLectureBytes(available) +
          "\nاحذف محاضرات لم تعد تحتاجها أو حرّر مساحة في المتصفح ثم أعد المحاولة."
        );
        return;
      }
    }
  } catch (estimateError) {
    console.warn("MedStep storage estimate unavailable:", estimateError);
  }

  if (!window.MedStepAIEngine?.saveLectureSource) {
    await medStepAlert("تعذّر الوصول إلى مخزن المحاضرات المحلي. حدّث الصفحة ثم أعد المحاولة.");
    return;
  }

  const newItems = [];
  const failures = [];
  const subject = document.getElementById("lectureSubjectInput")?.value || "عام";

  for (const file of files) {
    const id = generateUniqueId();
    try {
      // Save every original file as a Blob in IndexedDB, independent of size.
      await window.MedStepAIEngine.saveLectureSource(id, file);
      const objectUrl = URL.createObjectURL(file);
      sessionLectureUrls.set(String(id), objectUrl);
      newItems.push({
        id,
        name: file.name,
        type: file.type || "application/pdf",
        subject,
        sizeKB: Math.max(1, Math.round(file.size / 1024)),
        dataUrl: "",
        openError: ""
      });
    } catch (error) {
      console.error("MedStep lecture save failed:", error);
      failures.push((file.name || "ملف") + ": " + (error?.message || "تعذّر الحفظ"));
      try { await window.MedStepAIEngine.deleteLectureSource?.(id); } catch (cleanupError) {}
    }
  }

  if (!newItems.length) {
    await medStepAlert("لم يتم حفظ أي ملف.\n" + failures.join("\n"));
    return;
  }

  const previousLectures = [...lectures];
  lectures = [...newItems, ...lectures];
  if (!saveLecturesToStorage()) {
    lectures = previousLectures;
    for (const item of newItems) {
      const url = sessionLectureUrls.get(String(item.id));
      if (url) URL.revokeObjectURL(url);
      sessionLectureUrls.delete(String(item.id));
      try { await window.MedStepAIEngine.deleteLectureSource?.(item.id); } catch (error) {}
    }
    return;
  }

  renderLectures();
  void renderLectureStorageInfo();
  if (event.target) event.target.value = "";
  newItems.forEach(item => { void medStepAIAutoIndexLecture(item); });

  if (failures.length) {
    await medStepAlert("تمت إضافة " + newItems.length + " ملف/ملفات، وتعذّر حفظ " +
      failures.length + ":\n" + failures.join("\n"));
  }
}

async function openLecture(id) {
  const lecture = lectures.find(item => String(item.id) === String(id));
  if (!lecture) return;

  let targetUrl = lecture.sessionUrl || sessionLectureUrls.get(String(lecture.id)) || lecture.dataUrl || "";
  if (!targetUrl && window.MedStepAIEngine?.getLectureSource) {
    try {
      const saved = await window.MedStepAIEngine.getLectureSource(lecture.id);
      if (saved?.blob) {
        targetUrl = URL.createObjectURL(saved.blob);
        sessionLectureUrls.set(String(lecture.id), targetUrl);
      }
    } catch (error) {
      console.error("MedStep lecture restore failed:", error);
      await medStepAlert("تعذّر استرجاع المحاضرة من التخزين المحلي: " + (error?.message || error));
      return;
    }
  }

  if (!targetUrl) {
    const reason = lecture.openError ? "\nسبب الخطأ: " + lecture.openError : "";
    await medStepAlert("تعذّر العثور على نسخة محفوظة من الملف." + reason +
      "\nقد تكون بيانات المتصفح قد مُسحت؛ أعد اختيار الملف من جهازك.");
    return;
  }

  if (!String(lecture.type || "").includes("pdf") && !/\.pdf($|[?#])/i.test(lecture.name || "")) {
    openLectureFilePreview(lecture, targetUrl);
    return;
  }
  openLectureReader(lecture, targetUrl);
}
// =====================================
// قارئ PDF الداخلي للمحاضرات
// =====================================
function openLectureFilePreview(lecture, source) {
  const modal = document.getElementById("lectureFilePreviewModal");
  const frame = document.getElementById("lectureFilePreviewFrame");
  const title = document.getElementById("lectureFilePreviewTitle");
  const hint = document.getElementById("lectureFilePreviewHint");
  const download = document.getElementById("lectureFilePreviewDownload");
  if (!modal || !frame || !download) {
    medStepAlert("تعذّر فتح معاينة الملف داخل الموقع.");
    return;
  }
  title.textContent = lecture.name || "معاينة الملف";
  hint.textContent = "المعاينة داخل MedStep؛ بعض صيغ Office قد تحتاج إلى تنزيل لعرضها.";
  frame.src = source;
  download.href = source;
  download.download = lecture.name || "lecture-file";
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("lecture-file-preview-open");
  modal.querySelector("button")?.focus();
}
function closeLectureFilePreview() {
  const modal = document.getElementById("lectureFilePreviewModal");
  const frame = document.getElementById("lectureFilePreviewFrame");
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden", "true");
  if (frame) frame.src = "about:blank";
  document.body.classList.remove("lecture-file-preview-open");
}
let activePdfReader = null;
const PDF_READER_STORAGE_KEY = "medstep_pdf_reader_data";

function getPdfReaderData() {
  try {
    const value = JSON.parse(localStorage.getItem(PDF_READER_STORAGE_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch (error) { return {}; }
}
function savePdfReaderData(data) {
  try { localStorage.setItem(PDF_READER_STORAGE_KEY, JSON.stringify(data)); return true; }
  catch (error) {
    const status = document.getElementById("pdfReaderStatus");
    if (status) status.textContent = "تعذّر الحفظ. قد تكون مساحة التخزين المحلية ممتلئة.";
    return false;
  }
}
function getCurrentPdfReaderRecord() {
  if (!activePdfReader) return {};
  const all = getPdfReaderData();
  return all[String(activePdfReader.lectureId)] || { page: 1, bookmarks: [], notes: [], highlights: [] };
}
function updateCurrentPdfReaderRecord(updater) {
  if (!activePdfReader) return false;
  const all = getPdfReaderData();
  const key = String(activePdfReader.lectureId);
  const record = all[key] || { page: 1, bookmarks: [], notes: [], highlights: [] };
  updater(record);
  all[key] = record;
  return savePdfReaderData(all);
}
async function getMedStepPdfiumLibrary() {
  if (!window.__medstepPdfiumLibraryPromise) {
    window.__medstepPdfiumLibraryPromise = import("https://esm.sh/@hyzyla/pdfium@3.0.0/browser/cdn")
      .then(module => module.PDFiumLibrary.init())
      .catch(error => {
        window.__medstepPdfiumLibraryPromise = null;
        throw error;
      });
  }
  return window.__medstepPdfiumLibraryPromise;
}
function togglePdfReaderNotes(force) {
  const layout = document.getElementById("pdfReaderLayout");
  const sidebar = document.getElementById("pdfReaderSidebar");
  const button = document.getElementById("pdfReaderNotesToggle");
  if (!layout || !sidebar || !button) return;
  const shouldOpen = typeof force === "boolean" ? force : layout.classList.contains("notes-collapsed");
  layout.classList.toggle("notes-collapsed", !shouldOpen);
  sidebar.hidden = !shouldOpen;
  button.setAttribute("aria-expanded", String(shouldOpen));
  button.setAttribute("aria-label", shouldOpen ? "إخفاء ملاحظات الصفحة" : "إظهار ملاحظات الصفحة");
  button.title = shouldOpen ? "إخفاء ملاحظات الصفحة" : "إظهار ملاحظات الصفحة";
  button.classList.toggle("is-active", shouldOpen);
}

function openLectureReader(lecture, source) {
  const modal = document.getElementById("pdfReaderModal");
  if (!modal || !window.pdfjsLib) {
    medStepAlert("تعذّر تشغيل قارئ PDF. تحقق من اتصال الإنترنت ثم أعد المحاولة.");
    return;
  }
  closeLectureDetails();
  activePdfReader = {
    lectureId: String(lecture.id), lectureName: lecture.name, pdf: null,
    pdfiumDocument: null, renderer: "pdfjs",
    page: 1, scale: 1.15, matches: [], matchIndex: -1, loading: true,
    toolMode: "off", drawing: null, eraserMode: "pixel",
    undoStack: [], movingDrawing: null, selectedDrawingId: null
  };
  togglePdfReaderNotes(false);
  const readerState = activePdfReader;
  const record = getCurrentPdfReaderRecord();
  readerState.page = Math.max(1, Number(record.page) || 1);
  document.getElementById("pdfReaderTitle").textContent = lecture.name || "قارئ المحاضرات";
  document.getElementById("pdfReaderStatus").textContent = "جارٍ تحميل المحاضرة…";
  document.getElementById("pdfReaderPage").value = readerState.page;
  document.getElementById("pdfReaderTotal").textContent = "—";
  document.getElementById("pdfReaderCanvas").hidden = true;
  const overlay = document.getElementById("pdfReaderAnnotationCanvas");
  if (overlay) overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
  document.getElementById("pdfReaderTextBoxes").innerHTML = "";
  setupPdfReaderAnnotationTools();
  setPdfReaderTool("off");
  modal.hidden = false;
  document.body.classList.add("pdf-reader-open");

  let loadingTask;
  try { loadingTask = window.pdfjsLib.getDocument({ url: source }); }
  catch (error) {
    document.getElementById("pdfReaderStatus").textContent = "تعذّر بدء تحميل الملف: " + (error?.message || error);
    return;
  }

  loadingTask.promise.then(async pdf => {
    if (activePdfReader !== readerState) {
      try { pdf.destroy(); } catch (error) {}
      return;
    }
    readerState.pdf = pdf;
    readerState.loading = false;
    readerState.page = Math.min(readerState.page, pdf.numPages);
    document.getElementById("pdfReaderTotal").textContent = pdf.numPages;
    document.getElementById("pdfReaderStatus").textContent = "جارٍ تهيئة محرك العرض التجريبي…";

    try {
      const [library, response] = await Promise.all([
        getMedStepPdfiumLibrary(),
        fetch(source)
      ]);
      if (!response.ok) throw new Error("تعذّر تنزيل نسخة الملف لمحرك العرض التجريبي.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      const pdfiumDocument = await library.loadDocument(bytes);
      if (activePdfReader !== readerState) {
        pdfiumDocument.destroy();
        return;
      }
      readerState.pdfiumDocument = pdfiumDocument;
      readerState.renderer = "pdfium";
      const pageCount = pdfiumDocument.getPageCount();
      readerState.page = Math.min(readerState.page, pageCount);
      document.getElementById("pdfReaderTotal").textContent = pageCount;
      document.getElementById("pdfReaderStatus").textContent = "تم تحميل المحاضرة بمحرك PDFium التجريبي";
    } catch (error) {
      console.warn("MedStep PDFium renderer unavailable; using PDF.js fallback:", error);
      readerState.renderer = "pdfjs";
      document.getElementById("pdfReaderStatus").textContent = "تعذّر تشغيل المحرك التجريبي؛ يعمل العارض الاحتياطي حالياً";
    }

    if (activePdfReader === readerState) renderPdfReaderPage();
  }).catch(error => {
    console.error("MedStep PDF reader error:", error);
    document.getElementById("pdfReaderStatus").textContent = "تعذّر عرض الملف. تأكد أنه ملف PDF صالح، ثم أعد رفعه إذا استمرت المشكلة.";
  });
}
// Rebuild PDF.js visual-order Arabic glyphs into logical text lines while
// retaining each line's original page coordinates for the selectable text layer.
function rebuildPdfReaderTextContent(textContent) {
  const rows = new Map();

  (textContent.items || []).forEach(item => {
    if (!item || typeof item.str !== "string" || !item.str.trim()) return;
    const y = Math.round(Number(item.transform?.[5] || 0));
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push(item);
  });

  const items = [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .flatMap(([, rowItems]) => {
      const leftToRight = [...rowItems].sort(
        (a, b) => Number(a.transform?.[4] || 0) - Number(b.transform?.[4] || 0)
      );

      // Keep distant text blocks on the same baseline separate (e.g. headers and columns).
      const groups = [];
      let group = [];
      leftToRight.forEach((item, index) => {
        if (group.length) {
          const previous = group[group.length - 1];
          const gap = Number(item.transform?.[4] || 0) -
            (Number(previous.transform?.[4] || 0) + Math.max(0, Number(previous.width || 0)));
          const lineHeight = Math.max(
            Number(item.height || 0),
            Number(previous.height || 0),
            1
          );
          if (gap > Math.max(12, lineHeight * 1.5)) {
            groups.push(group);
            group = [];
          }
        }
        group.push(item);
        if (index === leftToRight.length - 1 && group.length) groups.push(group);
      });

      return groups.map(groupItems => {
        const ordered = [...groupItems].reverse();
        let str = "";
        ordered.forEach((item, index) => {
          const part = item.str.normalize("NFKC");
          const isStandaloneMark = Array.from(part).length > 0 &&
            Array.from(part).every(char => {
              const code = char.codePointAt(0);
              return code >= 0x0300 && code <= 0x036f;
            });
          if (!isStandaloneMark) str += part;

          const next = ordered[index + 1];
          if (!next) return;
          const gap = Number(item.transform?.[4] || 0) -
            (Number(next.transform?.[4] || 0) + Number(next.width || 0));
          const threshold = Math.min(
            Math.max(0, Number(item.width || 0)),
            Math.max(0, Number(next.width || 0))
          ) * 0.2;
          if (gap > threshold) str += " ";
        });

        str = str.replace(/\s+/g, " ").trim();
        if (!str) return null;

        const left = Math.min(...groupItems.map(item => Number(item.transform?.[4] || 0)));
        const right = Math.max(...groupItems.map(item =>
          Number(item.transform?.[4] || 0) + Math.max(0, Number(item.width || 0))
        ));
        const representative = groupItems.reduce((best, item) =>
          Number(item.width || 0) > Number(best.width || 0) ? item : best
        , groupItems[0]);
        const transform = Array.isArray(representative.transform)
          ? [...representative.transform]
          : [1, 0, 0, 1, left, Number(representative.transform?.[5] || 0)];
        transform[4] = left;

        const fontCounts = new Map();
        groupItems.forEach(item => {
          if (item.fontName) fontCounts.set(item.fontName, (fontCounts.get(item.fontName) || 0) + 1);
        });
        const fontName = [...fontCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
          || representative.fontName;

        return {
          str,
          dir: /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(str) ? "rtl" : "ltr",
          width: Math.max(0, right - left),
          height: Math.max(...groupItems.map(item => Number(item.height || 0))),
          transform,
          fontName,
          hasEOL: true
        };
      }).filter(Boolean);
    });

  return { ...textContent, items };
}
async function renderPdfReaderPage() {
  if (!activePdfReader?.pdf) return;
  const state = activePdfReader;
  const pageNumber = Math.max(1, Math.min(state.page, state.pdf.numPages));
  state.page = pageNumber;
  const pageInput = document.getElementById("pdfReaderPage");
  if (pageInput) pageInput.value = pageNumber;
  const canvas = document.getElementById("pdfReaderCanvas");
  const context = canvas.getContext("2d", { alpha: false });
  const outputScale = Math.min(window.devicePixelRatio || 1, 2);
  let cssWidth = 0;
  let cssHeight = 0;

  if (state.renderer === "pdfium" && state.pdfiumDocument) {
    let page;
    try {
      page = state.pdfiumDocument.getPage(pageNumber - 1);
      const image = await page.render({
        scale: state.scale * outputScale,
        colorSpace: "RGBA"
      });
      if (!activePdfReader || activePdfReader !== state) {
        page.close();
        return;
      }
      canvas.width = image.width;
      canvas.height = image.height;
      cssWidth = Math.floor(image.width / outputScale);
      cssHeight = Math.floor(image.height / outputScale);
      canvas.style.width = cssWidth + "px";
      canvas.style.height = cssHeight + "px";
      canvas.hidden = false;
      context.putImageData(
        new ImageData(new Uint8ClampedArray(image.data), image.width, image.height),
        0, 0
      );
      page.close();
    } catch (error) {
      try { page?.close(); } catch (closeError) {}
      console.error("MedStep PDFium page render error:", error);
      state.renderer = "pdfjs";
      document.getElementById("pdfReaderStatus").textContent = "تعذّر عرض هذه الصفحة بالمحرك التجريبي؛ تم الرجوع للعارض الاحتياطي";
      if (state.pdfiumDocument) {
        try { state.pdfiumDocument.destroy(); } catch (destroyError) {}
        state.pdfiumDocument = null;
      }
      return renderPdfReaderPage();
    }
  } else {
    const page = await state.pdf.getPage(pageNumber);
    if (!activePdfReader || activePdfReader !== state) return;
    const viewport = page.getViewport({ scale: state.scale });
    cssWidth = Math.floor(viewport.width);
    cssHeight = Math.floor(viewport.height);
    canvas.width = Math.floor(viewport.width * outputScale);
    canvas.height = Math.floor(viewport.height * outputScale);
    canvas.style.width = cssWidth + "px";
    canvas.style.height = cssHeight + "px";
    canvas.hidden = false;
    await page.render({
      canvasContext: context, viewport,
      transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null
    }).promise;
  }

  if (!activePdfReader || activePdfReader !== state) return;
  const wrap = document.querySelector(".pdf-reader-page-wrap");
  const annotationCanvas = document.getElementById("pdfReaderAnnotationCanvas");
  const textBoxes = document.getElementById("pdfReaderTextBoxes");
  wrap.style.width = cssWidth + "px";
  wrap.style.height = cssHeight + "px";
  annotationCanvas.width = Math.floor(cssWidth * outputScale);
  annotationCanvas.height = Math.floor(cssHeight * outputScale);
  annotationCanvas.style.width = cssWidth + "px";
  annotationCanvas.style.height = cssHeight + "px";
  annotationCanvas.style.setProperty("--annotation-output-scale", outputScale);
  textBoxes.style.width = cssWidth + "px";
  textBoxes.style.height = cssHeight + "px";
  drawPdfReaderAnnotations();
  renderPdfReaderTextBoxes();
  updatePdfReaderBookmarkButton();
  updatePdfReaderUndoButton();
  updatePdfReaderNotesList();
  updatePdfReaderNavigation();
  updateCurrentPdfReaderRecord(record => {
    record.page = pageNumber;
    record.pageCount = Math.max(pageNumber, Number(document.getElementById("pdfReaderTotal")?.textContent) || 0);
    record.readAt = new Date().toISOString();
  });
}
function setupPdfReaderAnnotationTools() {
  const canvas = document.getElementById("pdfReaderAnnotationCanvas");
  if (!canvas || canvas.dataset.ready) return;
  canvas.addEventListener("pointerdown", startPdfReaderDrawing);
  canvas.addEventListener("pointermove", movePdfReaderDrawing);
  canvas.addEventListener("pointerup", finishPdfReaderDrawing);
  canvas.addEventListener("pointercancel", finishPdfReaderDrawing);
  canvas.addEventListener("pointerleave", event => { if (activePdfReader?.drawing) finishPdfReaderDrawing(event); });
  document.addEventListener("pointerdown", event => {
    const menu = document.getElementById("pdfReaderEraserMenu");
    const settings = document.getElementById("pdfReaderSettingsMenu");
    if (menu && !event.target.closest(".pdf-reader-tool-menu")) menu.hidden = true;
    if (settings && !event.target.closest(".pdf-reader-tool-menu")) settings.hidden = true;
  });
  ["pdfReaderInkColor","pdfReaderInkWidth","pdfReaderHighlightOpacity"].forEach(id => {
    const input = document.getElementById(id);
    if (input) input.addEventListener("input", () => {
      const output = document.getElementById(id === "pdfReaderInkWidth" ? "pdfReaderInkWidthValue" : "pdfReaderHighlightOpacityValue");
      if (output) output.textContent = id === "pdfReaderHighlightOpacity" ? input.value + "%" : input.value;
    });
  });
  const wrap = document.querySelector(".pdf-reader-page-wrap");
  if (wrap && !wrap.dataset.textBoxReady) {
    wrap.addEventListener("click", event => {
      if (event.target.closest(".pdf-reader-text-box")) return;
      addPdfReaderTextBox(event);
    });
    wrap.dataset.textBoxReady = "1";
  }
  if (!document.documentElement.dataset.pdfFullscreenListener) {
    document.addEventListener("fullscreenchange", () => {
      requestAnimationFrame(updatePdfReaderFullscreenButton);
    });
    document.documentElement.dataset.pdfFullscreenListener = "1";
  }
  canvas.dataset.ready = "1";
}
function setPdfReaderTool(mode) {
  if (!activePdfReader) return;
  activePdfReader.toolMode = mode;
  activePdfReader.selectedDrawingId = null;
  const canvas = document.getElementById("pdfReaderAnnotationCanvas");
  const cursors = {
    pen: 'url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2232%22 height=%2232%22 viewBox=%220 0 32 32%22%3E%3Cpath d=%22M7 25 11 24 25 10 21 6 7 20Z%22 fill=%22white%22 stroke=%22%231e293b%22 stroke-width=%221.8%22/%3E%3Cpath d=%22m21 6 4 4%22 stroke=%22%231e293b%22 stroke-width=%221.8%22/%3E%3C/svg%3E") 7 25, crosshair',
    highlighter: 'url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2232%22 height=%2232%22 viewBox=%220 0 32 32%22%3E%3Cpath d=%22m6 22 15-15 6 6-15 15H6Z%22 fill=%22%23fde047%22 stroke=%22%231e293b%22 stroke-width=%221.8%22/%3E%3C/svg%3E") 7 25, crosshair',
    select: "default", eraser: "cell", line: "crosshair", rect: "crosshair", circle: "crosshair", off: "default"
  };
  if (canvas) {
    canvas.style.pointerEvents = mode === "off" || mode === "text" ? "none" : "auto";
    canvas.style.cursor = cursors[mode] || "crosshair";
  }
  document.querySelectorAll("[data-pdf-tool]").forEach(button => {
    button.classList.toggle("is-active", button.dataset.pdfTool === mode);
    button.setAttribute("aria-pressed", button.dataset.pdfTool === mode ? "true" : "false");
  });
  const labels = { off:"التصفح", select:"تحديد وتحريك", pen:"القلم", line:"الخط المستقيم", rect:"المستطيل", circle:"الدائرة", highlighter:"التظليل", text:"مربع النص", eraser:"الممحاة" };
  const status = document.getElementById("pdfReaderStatus");
  if (status) status.textContent = "الأداة الحالية: " + (labels[mode] || "التصفح");
  drawPdfReaderAnnotations();
}
function togglePdfReaderEraserMenu() {
  const menu = document.getElementById("pdfReaderEraserMenu");
  if (!menu) return;
  menu.hidden = !menu.hidden;
  document.querySelector('[onclick="togglePdfReaderEraserMenu()"]')?.setAttribute("aria-expanded", String(!menu.hidden));
}
function setPdfReaderEraserMode(mode) {
  if (!activePdfReader) return;
  activePdfReader.eraserMode = mode === "stroke" ? "stroke" : "pixel";
  const menu = document.getElementById("pdfReaderEraserMenu");
  if (menu) menu.hidden = true;
  setPdfReaderTool("eraser");
  const status = document.getElementById("pdfReaderToolStatus");
  if (status) status.textContent = mode === "stroke" ? "الأداة: ممحاة العناصر" : "الأداة: ممحاة القلم والتظليل";
}
function togglePdfReaderSettings() {
  const menu = document.getElementById("pdfReaderSettingsMenu");
  if (menu) menu.hidden = !menu.hidden;
}
function togglePdfReaderSearch() {
  const panel = document.getElementById("pdfReaderSearch");
  const button = document.getElementById("pdfReaderSearchToggle");
  if (!panel) return;
  panel.hidden = !panel.hidden;
  button?.classList.toggle("is-active", !panel.hidden);
  if (!panel.hidden) document.getElementById("pdfReaderSearchInput")?.focus();
}
async function togglePdfReaderFullscreen() {
  const shell = document.querySelector(".pdf-reader-shell");
  if (!shell) return;
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (shell.requestFullscreen) await shell.requestFullscreen();
    else document.getElementById("pdfReaderStatus").textContent = "ملء الشاشة غير مدعوم في هذا المتصفح.";
  } catch (error) {
    document.getElementById("pdfReaderStatus").textContent = "تعذّر تفعيل ملء الشاشة في المتصفح.";
  }
}
function updatePdfReaderFullscreenButton() {
  const button = document.getElementById("pdfReaderFullscreen");
  if (!button) return;
  const active = Boolean(document.fullscreenElement);
  button.title = active ? "إنهاء ملء الشاشة" : "ملء الشاشة";
  button.setAttribute("aria-label", button.title);
  button.innerHTML = active
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3v5H3m13-5v5h5M3 16h5v5m13-5h-5v5"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/></svg>';
}
function pdfReaderPoint(event, canvas) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
  };
}
function pdfReaderRecordSnapshot() {
  if (!activePdfReader) return;
  const record = getCurrentPdfReaderRecord();
  activePdfReader.undoStack.push({
    drawings: JSON.parse(JSON.stringify(record.drawings || [])),
    textBoxes: JSON.parse(JSON.stringify(record.textBoxes || []))
  });
  if (activePdfReader.undoStack.length > 50) activePdfReader.undoStack.shift();
  updatePdfReaderUndoButton();
}
function pdfReaderDistanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx-ax, dy = by-ay, length = dx*dx+dy*dy;
  const t = length ? Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/length)) : 0;
  return Math.hypot(px-(ax+t*dx),py-(ay+t*dy));
}
function pdfReaderDrawingHit(item, point, width, height) {
  const x=point.x*width,y=point.y*height,pts=item.points||[],radius=Math.max(9,(item.width||3)*2.5);
  if (item.type==="textBox") return false;
  if (item.type==="rect" && pts.length>1) {
    const a=pts[0],b=pts[pts.length-1],l=Math.min(a.x,b.x)*width,r=Math.max(a.x,b.x)*width,t=Math.min(a.y,b.y)*height,bt=Math.max(a.y,b.y)*height;
    return x>=l-radius&&x<=r+radius&&y>=t-radius&&y<=bt+radius&&
      (Math.abs(x-l)<radius||Math.abs(x-r)<radius||Math.abs(y-t)<radius||Math.abs(y-bt)<radius);
  }
  if (item.type==="circle" && pts.length>1) {
    const a=pts[0],b=pts[pts.length-1],cx=(a.x+b.x)*width/2,cy=(a.y+b.y)*height/2,rx=Math.abs(b.x-a.x)*width/2,ry=Math.abs(b.y-a.y)*height/2;
    if(!rx||!ry)return false;
    const normalized=Math.sqrt(((x-cx)/rx)**2+((y-cy)/ry)**2);
    return Math.abs(normalized-1)*Math.min(rx,ry)<=radius;
  }
  if (pts.length===1) return Math.hypot(x-pts[0].x*width,y-pts[0].y*height)<=radius;
  for(let i=1;i<pts.length;i++) if(pdfReaderDistanceToSegment(x,y,pts[i-1].x*width,pts[i-1].y*height,pts[i].x*width,pts[i].y*height)<=radius)return true;
  return false;
}
function findPdfReaderDrawing(point, canvas) {
  const drawings=getCurrentPdfReaderRecord().drawings||[];
  for(let i=drawings.length-1;i>=0;i--) if(drawings[i].page===activePdfReader.page&&pdfReaderDrawingHit(drawings[i],point,canvas.clientWidth,canvas.clientHeight)) return drawings[i];
  return null;
}
function startPdfReaderDrawing(event) {
  if (!activePdfReader || !["pen","line","rect","circle","highlighter","eraser","select"].includes(activePdfReader.toolMode)) return;
  const canvas=event.currentTarget,point=pdfReaderPoint(event,canvas),mode=activePdfReader.toolMode;
  if(mode==="select"){
    const found=findPdfReaderDrawing(point,canvas);
    activePdfReader.selectedDrawingId=found?.id||null;
    if(found){pdfReaderRecordSnapshot();activePdfReader.movingDrawing={id:found.id,last:point,item:JSON.parse(JSON.stringify(found))};canvas.setPointerCapture(event.pointerId);}
    drawPdfReaderAnnotations();return;
  }
  if(mode==="eraser"&&activePdfReader.eraserMode==="stroke"){
    const found=findPdfReaderDrawing(point,canvas);
    if(found){pdfReaderRecordSnapshot();updateCurrentPdfReaderRecord(record=>{record.drawings=(record.drawings||[]).filter(item=>item.id!==found.id)});drawPdfReaderAnnotations();updatePdfReaderUndoButton();persistPdfReaderAnnotations("تم حذف العنصر كاملاً.");}
    return;
  }
  const color=document.getElementById("pdfReaderInkColor")?.value||"#d32f2f";
  const width=Number(document.getElementById("pdfReaderInkWidth")?.value)||3;
  const type=mode==="eraser"?"eraser":mode;
  pdfReaderRecordSnapshot();
  activePdfReader.drawing={
    id:generateUniqueId(),page:activePdfReader.page,type,
    color:mode==="highlighter"?"#ffeb3b":color,
    width:mode==="highlighter"?Math.max(8,width*4):mode==="eraser"?Math.max(10,width*4):width,
    alpha:mode==="highlighter"?(Number(document.getElementById("pdfReaderHighlightOpacity")?.value||32)/100):1,
    points:[point]
  };
  canvas.setPointerCapture(event.pointerId);
  drawPdfReaderAnnotations();
}
function movePdfReaderDrawing(event) {
  if (!activePdfReader) return;
  const canvas=event.currentTarget,point=pdfReaderPoint(event,canvas);
  if(activePdfReader.movingDrawing){
    const move=activePdfReader.movingDrawing,dx=point.x-move.last.x,dy=point.y-move.last.y;
    move.item.points=(move.item.points||[]).map(p=>({x:Math.max(0,Math.min(1,p.x+dx)),y:Math.max(0,Math.min(1,p.y+dy))}));
    move.last=point;drawPdfReaderAnnotations();return;
  }
  if(!activePdfReader.drawing)return;
  const drawing=activePdfReader.drawing;
  if(["line","rect","circle"].includes(drawing.type)){
    if(drawing.points.length===1)drawing.points.push(point);else drawing.points[1]=point;
  } else drawing.points.push(point);
  drawPdfReaderAnnotations();
}
function finishPdfReaderDrawing() {
  if (!activePdfReader) return;
  if(activePdfReader.movingDrawing){
    const moved=activePdfReader.movingDrawing;
    activePdfReader.movingDrawing=null;
    updateCurrentPdfReaderRecord(record=>{const index=(record.drawings||[]).findIndex(item=>item.id===moved.id);if(index>=0)record.drawings[index]=moved.item});
    drawPdfReaderAnnotations();persistPdfReaderAnnotations("تم تحريك العنصر.");
    updatePdfReaderUndoButton();return;
  }
  if(!activePdfReader.drawing)return;
  const drawing=activePdfReader.drawing;activePdfReader.drawing=null;
  if(drawing.points.length<2&&drawing.type!=="pen"&&drawing.type!=="highlighter"&&drawing.type!=="eraser")return;
  const saved=updateCurrentPdfReaderRecord(record=>{record.drawings=Array.isArray(record.drawings)?record.drawings:[];record.drawings.push(drawing)});
  if(saved){drawPdfReaderAnnotations();updatePdfReaderUndoButton();persistPdfReaderAnnotations("تم حفظ الرسم على الصفحة.");}
}
function persistPdfReaderAnnotations(message) {
  const status=document.getElementById("pdfReaderStatus");
  if(status)status.textContent=message;
}
function drawPdfReaderAnnotations() {
  if (!activePdfReader) return;
  const canvas=document.getElementById("pdfReaderAnnotationCanvas");
  if(!canvas?.width||!canvas?.height)return;
  const ctx=canvas.getContext("2d"),ratio=Math.min(window.devicePixelRatio||1,2);
  const w=canvas.clientWidth||canvas.width/ratio,h=canvas.clientHeight||canvas.height/ratio;
  ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  const record=getCurrentPdfReaderRecord(),drawings=(record.drawings||[]).filter(item=>item.page===activePdfReader.page);
  if(activePdfReader.movingDrawing){const index=drawings.findIndex(item=>item.id===activePdfReader.movingDrawing.id);if(index>=0)drawings[index]=activePdfReader.movingDrawing.item}
  if(activePdfReader.drawing)drawings.push(activePdfReader.drawing);
  // Raster strokes are isolated from geometric shapes so the normal eraser never removes shapes.
  drawings.filter(item=>["pen","highlighter","eraser"].includes(item.type)).forEach(item=>{
    const pts=item.points||[];if(!pts.length)return;ctx.save();ctx.beginPath();ctx.moveTo(pts[0].x*w,pts[0].y*h);
    if(pts.length===1)ctx.lineTo(pts[0].x*w+.1,pts[0].y*h+.1);
    else if(pts.length===2)ctx.lineTo(pts[1].x*w,pts[1].y*h);
    else for(let i=1;i<pts.length-1;i++){const mx=(pts[i].x+pts[i+1].x)*w/2,my=(pts[i].y+pts[i+1].y)*h/2;ctx.quadraticCurveTo(pts[i].x*w,pts[i].y*h,mx,my)}
    if(pts.length>2){const last=pts[pts.length-1];ctx.lineTo(last.x*w,last.y*h)}
    ctx.strokeStyle=item.type==="eraser"?"#000":(item.color||"#d32f2f");ctx.lineWidth=item.width||3;ctx.lineCap="round";ctx.lineJoin="round";
    if(item.type==="eraser")ctx.globalCompositeOperation="destination-out";
    if(item.type==="highlighter")ctx.globalAlpha=item.alpha??.32;
    ctx.stroke();ctx.restore();
  });
  drawings.filter(item=>["line","rect","circle"].includes(item.type)).forEach(item=>{
    const pts=item.points||[];if(pts.length<2)return;ctx.save();ctx.beginPath();ctx.strokeStyle=item.color||"#d32f2f";ctx.lineWidth=item.width||3;ctx.lineCap="round";ctx.lineJoin="round";
    const a=pts[0],b=pts[pts.length-1],x=a.x*w,y=a.y*h,x2=b.x*w,y2=b.y*h;
    if(item.type==="line"){ctx.moveTo(x,y);ctx.lineTo(x2,y2)}
    else if(item.type==="rect")ctx.strokeRect(x,y,x2-x,y2-y);
    else ctx.ellipse((x+x2)/2,(y+y2)/2,Math.abs(x2-x)/2,Math.abs(y2-y)/2,0,0,Math.PI*2);
    ctx.stroke();
    if(item.id===activePdfReader.selectedDrawingId){ctx.setLineDash([5,4]);ctx.strokeStyle="#5968df";ctx.lineWidth=1.2;ctx.strokeRect(Math.min(x,x2)-6,Math.min(y,y2)-6,Math.abs(x2-x)+12,Math.abs(y2-y)+12)}
    ctx.restore();
  });
}
function addPdfReaderTextBox(event) {
  if (!activePdfReader || activePdfReader.toolMode !== "text") return;
  const wrap = document.querySelector(".pdf-reader-page-wrap");
  const rect = wrap.getBoundingClientRect();
  const box = {
    id: generateUniqueId(), page: activePdfReader.page,
    x: Math.max(0, (event.clientX - rect.left) / rect.width),
    y: Math.max(0, (event.clientY - rect.top) / rect.height),
    text: "اكتب ملاحظتك هنا"
  };
  pdfReaderRecordSnapshot();
  updateCurrentPdfReaderRecord(record => {
    record.textBoxes = Array.isArray(record.textBoxes) ? record.textBoxes : [];
    record.textBoxes.push(box);
  });
  updatePdfReaderUndoButton();
  renderPdfReaderTextBoxes();
  setPdfReaderTool("off");
  const el = document.querySelector('[data-text-box-id="' + box.id + '"] .pdf-reader-text-content');
  el?.focus();
  const range = document.createRange();
  if (el) range.selectNodeContents(el);
  window.getSelection()?.removeAllRanges();
  if (el) window.getSelection()?.addRange(range);
}
function renderPdfReaderTextBoxes() {
  if (!activePdfReader) return;
  const host = document.getElementById("pdfReaderTextBoxes");
  if (!host) return;
  const record = getCurrentPdfReaderRecord();
  host.innerHTML = "";
  (record.textBoxes || []).filter(item => item.page === activePdfReader.page).forEach(item => {
    const el = document.createElement("div");
    el.className = "pdf-reader-text-box";
    el.dataset.textBoxId = item.id;
    el.style.left = (item.x * 100) + "%";
    el.style.top = (item.y * 100) + "%";

    const content = document.createElement("div");
    content.className = "pdf-reader-text-content";
    content.contentEditable = "true";
    content.spellcheck = false;
    content.textContent = item.text || "";
    content.setAttribute("role", "textbox");
    content.setAttribute("aria-label", "مربع نص قابل للتحرير");
    content.addEventListener("input", () => updateCurrentPdfReaderRecord(record => {
      const target = (record.textBoxes || []).find(box => box.id === item.id);
      if (target) target.text = content.textContent;
    }));

    const moveHandle = document.createElement("button");
    moveHandle.type = "button";
    moveHandle.className = "pdf-reader-text-box-move";
    moveHandle.textContent = "⠿";
    moveHandle.title = "اسحب لتحريك مربع النص";
    moveHandle.setAttribute("aria-label", "تحريك مربع النص");
    moveHandle.addEventListener("pointerdown", event => {
      event.preventDefault();
      event.stopPropagation();
      const wrap = document.querySelector(".pdf-reader-page-wrap");
      const rect = wrap.getBoundingClientRect();
      const startX = event.clientX, startY = event.clientY;
      const initialX = item.x, initialY = item.y;
      const move = moveEvent => {
        const x = Math.max(0, Math.min(0.85, initialX + (moveEvent.clientX - startX) / rect.width));
        const y = Math.max(0, Math.min(0.95, initialY + (moveEvent.clientY - startY) / rect.height));
        el.style.left = (x * 100) + "%";
        el.style.top = (y * 100) + "%";
        item.x = x; item.y = y;
      };
      const finish = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", finish);
        updateCurrentPdfReaderRecord(record => {
          const target = (record.textBoxes || []).find(box => box.id === item.id);
          if (target) { target.x = item.x; target.y = item.y; }
        });
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", finish, { once: true });
    });
    el.addEventListener("dblclick", async event => {
      if (event.target === moveHandle || event.target === content) return;
      if (await medStepConfirm("هل تريد حذف مربع النص؟")) {
        updateCurrentPdfReaderRecord(record => { record.textBoxes = (record.textBoxes || []).filter(box => box.id !== item.id); });
        renderPdfReaderTextBoxes();
      }
    });
    el.append(content, moveHandle);
    host.appendChild(el);
  });
}
function undoPdfReaderHighlight() {
  if (!activePdfReader) return;
  if (activePdfReader.undoStack?.length) {
    const snapshot = activePdfReader.undoStack[activePdfReader.undoStack.length - 1];
    const saved = updateCurrentPdfReaderRecord(record => {
      record.drawings = JSON.parse(JSON.stringify(snapshot.drawings || []));
      record.textBoxes = JSON.parse(JSON.stringify(snapshot.textBoxes || []));
    });
    if (!saved) {
      persistPdfReaderAnnotations("تعذّر التراجع لأن التغييرات لم تُحفظ.");
      return;
    }
    activePdfReader.undoStack.pop();
    activePdfReader.drawing = null;
    activePdfReader.movingDrawing = null;
    activePdfReader.selectedDrawingId = null;
    drawPdfReaderAnnotations();
    renderPdfReaderTextBoxes();
    updatePdfReaderUndoButton();
    persistPdfReaderAnnotations("تم التراجع عن آخر رسم أو تعديل.");
    return;
  }
  let undone = false;
  const saved = updateCurrentPdfReaderRecord(record => {
    record.highlightUndo = Array.isArray(record.highlightUndo) ? record.highlightUndo : [];
    if (!record.highlightUndo.length) return;
    record.highlights = record.highlightUndo.pop();
    undone = true;
  });
  if (saved && undone) {
    applyPdfReaderMarks();
    updatePdfReaderUndoButton();
    document.getElementById("pdfReaderStatus").textContent = "تم التراجع عن آخر تعديل للتظليل.";
  } else {
    updatePdfReaderUndoButton();
    document.getElementById("pdfReaderStatus").textContent = "لا توجد عمليات تراجع محفوظة.";
  }
}
function openPdfReaderConfirm() {
  const dialog = document.getElementById("pdfReaderConfirm");
  if (!dialog) return;
  dialog.hidden = false;
  document.getElementById("pdfReaderConfirmAccept")?.focus();
}
function closePdfReaderConfirm() {
  const dialog = document.getElementById("pdfReaderConfirm");
  if (dialog) dialog.hidden = true;
  document.getElementById("pdfReaderClearPage")?.focus();
}
function clearPdfReaderPage() {
  if (!activePdfReader) return;
  const record = getCurrentPdfReaderRecord();
  const page = activePdfReader.page;
  const hasDrawings = (record.drawings || []).some(item => item.page === page);
  const hasBoxes = (record.textBoxes || []).some(item => item.page === page);
  if (!hasDrawings && !hasBoxes) {
    persistPdfReaderAnnotations("لا توجد إضافات لمسحها في هذه الصفحة.");
    return;
  }
  openPdfReaderConfirm();
}
function confirmClearPdfReaderPage() {
  if (!activePdfReader) return;
  const page = activePdfReader.page;
  const record = getCurrentPdfReaderRecord();
  const hasDrawings = (record.drawings || []).some(item => item.page === page);
  const hasBoxes = (record.textBoxes || []).some(item => item.page === page);
  if (!hasDrawings && !hasBoxes) {
    closePdfReaderConfirm();
    return;
  }
  pdfReaderRecordSnapshot();
  const saved = updateCurrentPdfReaderRecord(record => {
    record.drawings = (record.drawings || []).filter(item => item.page !== page);
    record.textBoxes = (record.textBoxes || []).filter(item => item.page !== page);
  });
  if (!saved) {
    activePdfReader.undoStack.pop();
    closePdfReaderConfirm();
    persistPdfReaderAnnotations("تعذّر مسح الصفحة بسبب مشكلة في الحفظ.");
    return;
  }
  closePdfReaderConfirm();
  drawPdfReaderAnnotations();
  renderPdfReaderTextBoxes();
  updatePdfReaderUndoButton();
  persistPdfReaderAnnotations("تم مسح إضافات الصفحة الحالية. يمكنك التراجع عنها بزر التراجع.");
}
function updatePdfReaderUndoButton() {
  const button = document.getElementById("pdfReaderUndoHighlight");
  if (!button || !activePdfReader) return;
  const record = getCurrentPdfReaderRecord();
  const hasDrawingUndo = Boolean(activePdfReader.undoStack?.length);
  const hasHighlightUndo = Array.isArray(record.highlightUndo) && record.highlightUndo.length > 0;
  button.disabled = !(hasDrawingUndo || hasHighlightUndo);
  button.title = button.disabled ? "لا توجد تعديلات للتراجع عنها" : "التراجع عن آخر تعديل";
}
function updatePdfReaderNavigation() {
  if (!activePdfReader?.pdf) return;
  const page = activePdfReader.page, total = activePdfReader.pdfiumDocument && activePdfReader.renderer === "pdfium"
    ? activePdfReader.pdfiumDocument.getPageCount()
    : activePdfReader.pdf.numPages;
  document.getElementById("pdfReaderPrev").disabled = page <= 1;
  document.getElementById("pdfReaderNext").disabled = page >= total;
  document.getElementById("pdfReaderTotal").textContent = total;
}
function changePdfReaderPage(delta) {
  if (!activePdfReader?.pdf) return;
  const total = activePdfReader.pdfiumDocument && activePdfReader.renderer === "pdfium"
    ? activePdfReader.pdfiumDocument.getPageCount() : activePdfReader.pdf.numPages;
  activePdfReader.page = Math.max(1, Math.min(total, activePdfReader.page + delta));
  renderPdfReaderPage();
}
function goToPdfReaderPage() {
  if (!activePdfReader?.pdf) return;
  const input = document.getElementById("pdfReaderPage");
  const total = activePdfReader.pdfiumDocument && activePdfReader.renderer === "pdfium"
    ? activePdfReader.pdfiumDocument.getPageCount() : activePdfReader.pdf.numPages;
  const page = Math.max(1, Math.min(total, Number(input?.value) || 1));
  activePdfReader.page = page;
  renderPdfReaderPage();
}
function changePdfReaderZoom(delta) {
  if (!activePdfReader) return;
  activePdfReader.scale = Math.max(.65, Math.min(2.2, activePdfReader.scale + delta));
  renderPdfReaderPage();
}
function closeLectureReader() {
  const modal = document.getElementById("pdfReaderModal");
  if (modal) modal.hidden = true;
  document.body.classList.remove("pdf-reader-open");
  if (activePdfReader?.pdf) {
    try { activePdfReader.pdf.destroy(); } catch (error) {}
  }
  if (activePdfReader?.pdfiumDocument) {
    try { activePdfReader.pdfiumDocument.destroy(); } catch (error) {}
  }
  activePdfReader = null;
}
function updatePdfReaderBookmarkButton() {
  const button = document.getElementById("pdfReaderBookmark");
  if (!button || !activePdfReader) return;
  const record = getCurrentPdfReaderRecord();
  const saved = (record.bookmarks || []).includes(activePdfReader.page);
  button.textContent = saved ? "★ إزالة العلامة" : "☆ حفظ الصفحة";
}
function togglePdfReaderBookmark() {
  if (!activePdfReader) return;
  const page = activePdfReader.page;
  updateCurrentPdfReaderRecord(record => {
    record.bookmarks = Array.isArray(record.bookmarks) ? record.bookmarks : [];
    record.bookmarks = record.bookmarks.includes(page) ? record.bookmarks.filter(item => item !== page) : [...record.bookmarks, page].sort((a,b)=>a-b);
  });
  updatePdfReaderBookmarkButton();
  updatePdfReaderNotesList();
  document.getElementById("pdfReaderStatus").textContent = "تم تحديث العلامة المرجعية";
}
function getPdfReaderSelection() {
  const selection = window.getSelection();
  const layer = document.getElementById("pdfReaderTextLayer");
  if (!selection || selection.isCollapsed || !layer || !layer.contains(selection.anchorNode) || !layer.contains(selection.focusNode)) return "";
  return selection.toString().trim().slice(0, 600);
}
function savePdfReaderNote() {
  if (!activePdfReader) return;
  const quote = getPdfReaderSelection();
  const noteInput = document.getElementById("pdfReaderNoteInput");
  const note = noteInput?.value.trim();
  if (!note) {
    document.getElementById("pdfReaderStatus").textContent = "اكتب الملاحظة أولاً ثم اضغط حفظ.";
    noteInput?.focus();
    return;
  }
  const item = { id: String(Date.now()) + Math.random().toString(16).slice(2,6), page: activePdfReader.page, quote: quote || "", note, createdAt: new Date().toISOString() };
  const saved = updateCurrentPdfReaderRecord(record => { record.notes = Array.isArray(record.notes) ? record.notes : []; record.notes.push(item); });
  if (saved) {
    noteInput.value = "";
    window.getSelection()?.removeAllRanges();
    document.getElementById("pdfReaderStatus").textContent = quote ? "تم حفظ الملاحظة وربطها بالنص المحدد." : "تم حفظ ملاحظة الصفحة.";
    updatePdfReaderNotesList();
  }
}

function pushPdfReaderHighlightUndo(record) {
  record.highlightUndo = Array.isArray(record.highlightUndo) ? record.highlightUndo : [];
  record.highlights = Array.isArray(record.highlights) ? record.highlights : [];
  record.highlightUndo.push(record.highlights.map(item => ({ ...item })));
  if (record.highlightUndo.length > 30) record.highlightUndo.shift();
}
function highlightPdfReaderSelection(color = "#fff176") {
  if (!activePdfReader) return;
  const quote = getPdfReaderSelection();
  if (!quote) {
    document.getElementById("pdfReaderStatus").textContent = "حدد النص الذي تريد تظليله أولاً.";
    return;
  }
  const saved = updateCurrentPdfReaderRecord(record => {
    pushPdfReaderHighlightUndo(record);
    record.highlights = record.highlights.filter(item => !(item.page === activePdfReader.page && item.quote === quote));
    record.highlights.push({ page: activePdfReader.page, quote, color, createdAt: new Date().toISOString() });
  });
  if (saved) {
    hidePdfReaderContextMenu();
    window.getSelection()?.removeAllRanges();
    applyPdfReaderMarks();
    updatePdfReaderUndoButton();
    document.getElementById("pdfReaderStatus").textContent = "تم حفظ التظليل باللون المختار.";
  }
}
function removePdfReaderHighlight() {
  if (!activePdfReader) return;
  const quote = getPdfReaderSelection();
  if (!quote) {
    document.getElementById("pdfReaderStatus").textContent = "حدد النص الذي تريد إلغاء تظليله أولاً.";
    hidePdfReaderContextMenu();
    return;
  }
  let removed = false;
  const saved = updateCurrentPdfReaderRecord(record => {
    record.highlights = Array.isArray(record.highlights) ? record.highlights : [];
    removed = record.highlights.some(item => item.page === activePdfReader.page && item.quote === quote);
    if (removed) {
      pushPdfReaderHighlightUndo(record);
      record.highlights = record.highlights.filter(item => !(item.page === activePdfReader.page && item.quote === quote));
    }
  });
  hidePdfReaderContextMenu();
  window.getSelection()?.removeAllRanges();
  if (saved && removed) {
    applyPdfReaderMarks();
    updatePdfReaderUndoButton();
    document.getElementById("pdfReaderStatus").textContent = "تم إلغاء تظليل النص المحدد.";
  } else if (!removed) {
    document.getElementById("pdfReaderStatus").textContent = "لا يوجد تظليل محفوظ لهذا النص المحدد.";
  }
}

function showPdfReaderContextMenu(event) {
  const layer = document.getElementById("pdfReaderTextLayer");
  if (!layer?.contains(event.target) || !getPdfReaderSelection()) return;
  event.preventDefault();
  const menu = document.getElementById("pdfReaderContextMenu");
  if (!menu) return;
  menu.hidden = false;
  const width = 190, height = 92;
  menu.style.left = Math.max(8, Math.min(event.clientX, window.innerWidth - width - 8)) + "px";
  menu.style.top = Math.max(8, Math.min(event.clientY, window.innerHeight - height - 8)) + "px";
}
function hidePdfReaderContextMenu() {
  const menu = document.getElementById("pdfReaderContextMenu");
  if (menu) menu.hidden = true;
}
function applyPdfReaderMarks() {
  // The page is rendered without a selectable text layer; annotations live on their own overlay.
  return;
  const record = getCurrentPdfReaderRecord();
  const layer = document.getElementById("pdfReaderTextLayer");
  const highlights = (record.highlights || []).filter(item => item.page === activePdfReader.page);
  const notes = (record.notes || []).filter(item => item.page === activePdfReader.page);
  const query = document.getElementById("pdfReaderSearchInput")?.value.trim().toLocaleLowerCase();
  layer.querySelectorAll("span").forEach(span => {
    const value = (span.textContent || "").trim();
    if (!value) return;
    const mark = highlights.find(item => item.quote && (value.includes(item.quote) || item.quote.includes(value)));
    const noted = notes.some(item => item.quote && (value.includes(item.quote) || item.quote.includes(value)));
    span.classList.toggle("pdf-reader-annotated", !!mark || noted);
    span.style.setProperty("--pdf-reader-highlight-color", mark?.color || "#fff176");
    span.classList.toggle("pdf-reader-search-hit", !!query && value.toLocaleLowerCase().includes(query));
  });
}
function updatePdfReaderNotesList() {
  const host = document.getElementById("pdfReaderSavedItems");
  if (!host || !activePdfReader) return;
  const record = getCurrentPdfReaderRecord();
  const bookmarks = (record.bookmarks || []).map(page => ({ type:"bookmark", page, label:"علامة مرجعية" }));
  const notes = (record.notes || []).map(note => ({ type:"note", page:note.page, label:note.note, quote:note.quote, id:note.id }));
  const items = [...bookmarks, ...notes].sort((a,b)=>a.page-b.page);
  host.innerHTML = items.length ? items.map(item => `<article class="pdf-reader-saved-item"><button type="button" class="pdf-reader-saved-jump" onclick="jumpToPdfReaderPage(${item.page})"><strong>${item.type === "bookmark" ? "★" : "✎"} صفحة ${item.page}</strong><span>${escapePdfReaderHtml(item.label)}</span>${item.quote ? `<small>${escapePdfReaderHtml(item.quote)}</small>` : ""}</button>${item.type === "note" ? `<button type="button" class="pdf-reader-delete-note" onclick="deletePdfReaderNote('${item.id}')">حذف</button>` : ""}</article>`).join("") : '<p class="pdf-reader-empty">ستظهر هنا تعليقاتك وعلاماتك المرجعية.</p>';
}
function escapePdfReaderHtml(value) {
  return String(value || "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
}
function jumpToPdfReaderPage(page) {
  if (!activePdfReader?.pdf) return;
  activePdfReader.page = page;
  renderPdfReaderPage();
}
async function deletePdfReaderNote(id) {
  if (!activePdfReader || !(await medStepConfirm("هل تريد حذف هذا التعليق؟"))) return;
  updateCurrentPdfReaderRecord(record => { record.notes = (record.notes || []).filter(item => String(item.id) !== String(id)); });
  updatePdfReaderNotesList();
  applyPdfReaderMarks();
}
function searchPdfReader() {
  if (!activePdfReader?.pdf) return;
  const query = document.getElementById("pdfReaderSearchInput")?.value.trim().toLocaleLowerCase() || "";
  if (!query) {
    activePdfReader.matches = [];
    activePdfReader.matchIndex = -1;
    document.getElementById("pdfReaderStatus").textContent = "اكتب كلمة للبحث داخل المحاضرة.";
    applyPdfReaderMarks();
    return;
  }
  document.getElementById("pdfReaderStatus").textContent = "جارٍ البحث في صفحات المحاضرة…";
  const state = activePdfReader;
  (async () => {
    const matches = [];
    for (let pageNumber = 1; pageNumber <= state.pdf.numPages; pageNumber++) {
      const page = await state.pdf.getPage(pageNumber);
      const content = rebuildPdfReaderTextContent(await page.getTextContent());
      if (content.items.some(item => String(item.str || "").toLocaleLowerCase().includes(query))) matches.push(pageNumber);
    }
    if (!activePdfReader || activePdfReader !== state) return;
    state.matches = matches;
    state.matchIndex = matches.length ? 0 : -1;
    document.getElementById("pdfReaderStatus").textContent = matches.length ? `وُجدت الكلمة في ${matches.length} صفحة.` : "لم نعثر على الكلمة في النص المستخرج من الملف.";
    if (matches.length) {
      state.page = matches[0];
      renderPdfReaderPage();
    } else applyPdfReaderMarks();
  })().catch(error => {
    console.error("PDF search error:", error);
    document.getElementById("pdfReaderStatus").textContent = "تعذّر إكمال البحث داخل الملف.";
  });
}
function movePdfReaderSearchMatch(direction) {
  if (!activePdfReader?.matches?.length) return;
  const state = activePdfReader;
  state.matchIndex = (state.matchIndex + direction + state.matches.length) % state.matches.length;
  state.page = state.matches[state.matchIndex];
  renderPdfReaderPage();
  document.getElementById("pdfReaderStatus").textContent = `النتيجة ${state.matchIndex + 1} من ${state.matches.length}`;
}

// =====================================
// تفاصيل المحاضرة
// =====================================
let activeLectureDetailsId = null;

function closeLectureDetails() {
  activeLectureDetailsId = null;
  const panel = document.getElementById("lectureDetailsPanel");
  const tools = document.querySelector("#lecturesView .lecture-library-tools");
  const list = document.getElementById("lecturesList");
  if (panel) {
    panel.hidden = true;
    panel.style.display = "none";
  }
  if (tools) tools.hidden = false;
  if (list) list.hidden = false;
  showAppView("lectures");
  requestAnimationFrame(() => {
    if (panel) panel.style.removeProperty("display");
    (tools || list)?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function openLectureDetails(id) {
  try { localStorage.setItem('medstep_last_lecture_id', String(id)); } catch (error) {}
  renderHomeDashboard();
  const lecture = lectures.find(item => String(item.id) === String(id));
  if (!lecture) return;
  activeLectureDetailsId = String(lecture.id);
  const tools = document.querySelector("#lecturesView .lecture-library-tools");
  const list = document.getElementById("lecturesList");
  if (tools) tools.hidden = true;
  if (list) list.hidden = true;
  const detailsPanel = document.getElementById("lectureDetailsPanel");
  if (detailsPanel) {
    detailsPanel.hidden = false;
    detailsPanel.style.removeProperty("display");
  }
  renderLectureDetails();
  const panel = document.getElementById("lectureDetailsPanel");
  panel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function renderLectureDetailsGroup(title, count, content, emptyText) {
  const body = count ? content : `<p class="lecture-details-empty">${emptyText}</p>`;
  if (count > 2) {
    return `<details class="lecture-details-section lecture-details-collapsible">
      <summary class="lecture-details-section-head">
        <h4>${title}</h4><span class="lecture-details-group-meta"><span class="lecture-details-count">${count}</span><span class="lecture-details-arrow" aria-hidden="true">⌄</span></span>
      </summary>
      <div class="lecture-details-group-content">${body}</div>
    </details>`;
  }
  return `<section class="lecture-details-section">
    <div class="lecture-details-section-head"><h4>${title}</h4><span class="lecture-details-count">${count}</span></div>
    ${body}
  </section>`;
}

function getLectureSummaries() {
  try { const data = JSON.parse(localStorage.getItem("medstep_lecture_summaries") || "{}"); return data && typeof data === "object" && !Array.isArray(data) ? data : {}; } catch (error) { return {}; }
}
function saveLectureSummary(lectureId) {
  const input = document.getElementById("lectureSummaryInput"), status = document.getElementById("lectureSummaryStatus"), savedAt = document.getElementById("lectureSummarySavedAt");
  if (!input || !lectures.some(item => String(item.id) === String(lectureId))) return;
  try { const summaries = getLectureSummaries(), value = input.value.trim(); if (value) summaries[String(lectureId)] = { text: value, updatedAt: new Date().toISOString() }; else delete summaries[String(lectureId)]; localStorage.setItem("medstep_lecture_summaries", JSON.stringify(summaries)); if (status) status.textContent = "تم الحفظ"; if (savedAt) savedAt.textContent = value ? "آخر حفظ: " + new Date(summaries[String(lectureId)].updatedAt).toLocaleString("ar") : "تم حذف الملخص الفارغ"; } catch (error) { if (status) status.textContent = "تعذر الحفظ"; medStepAlert("تعذّر حفظ الملخص. تحقق من مساحة التخزين في المتصفح."); }
}
function prepareLectureAction(action, lectureId) {
  const lecture = lectures.find(item => String(item.id) === String(lectureId)); if (!lecture) return; const subject = resolveLectureSubject(lecture.subject || "غير مصنف");
  if (action === "card") { showAppView("cards"); const select = document.getElementById("subject"); if (select) select.value = subject; renderCardLectureOptions(String(lecture.id)); const field = document.getElementById("question"); field?.scrollIntoView({ behavior: "smooth", block: "center" }); field?.focus({ preventScroll: true }); return; }
  if (action === "quiz") { showAppView("quizzes"); const select = document.getElementById("manualQuizSubject"); if (select) select.value = subject; renderManualQuizLectureOptions(String(lecture.id)); const field = document.getElementById("manualQuizTitle"); if (field) field.value = "اختبار: " + (lecture.name || "محاضرة"); field?.scrollIntoView({ behavior: "smooth", block: "center" }); field?.focus({ preventScroll: true }); return; }
  if (action === "task") { showAppView("planner"); const title = document.getElementById("studyTaskTitle"), subjectInput = document.getElementById("studyTaskSubject"); if (title && !title.value.trim()) title.value = "مراجعة: " + (lecture.name || "محاضرة"); if (subjectInput) subjectInput.value = subject; renderStudyTaskLectureOptions(String(lecture.id)); const select = document.getElementById("studyTaskLecture"); if (select) select.value = String(lecture.id); title?.scrollIntoView({ behavior: "smooth", block: "center" }); title?.focus({ preventScroll: true }); }
}

function getLectureStudySteps() {
  try {
    const data = JSON.parse(localStorage.getItem("medstep_lecture_steps") || "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch (error) { return {}; }
}

function toggleLectureStudyStep(lectureId, step) {
  const allowed = ["read", "summary", "quiz", "cards"];
  if (!allowed.includes(step) || !lectures.some(item => String(item.id) === String(lectureId))) return;
  try {
    const allSteps = getLectureStudySteps();
    const current = allSteps[String(lectureId)] && typeof allSteps[String(lectureId)] === "object" ? allSteps[String(lectureId)] : {};
    current[step] = !current[step];
    allSteps[String(lectureId)] = current;
    localStorage.setItem("medstep_lecture_steps", JSON.stringify(allSteps));
    renderLectureDetails();
  } catch (error) {
    medStepAlert("تعذّر حفظ تقدم المحاضرة في هذا المتصفح.");
  }
}

function getLectureQuizResults() {
  try {
    const data = JSON.parse(localStorage.getItem("medstep_lecture_quiz_results") || "[]");
    return Array.isArray(data) ? data : [];
  } catch (error) { return []; }
}

function saveLectureQuizResult(quiz, questions, answers, score) {
  if (!quiz || !Array.isArray(questions) || !questions.length) return;
  try {
    const results = getLectureQuizResults();
    const missedQuestions = questions
      .filter((question, index) => answers?.[index] !== question.correctOption)
      .map(({ prompt, options, correctOption, explanation }) => ({ prompt, options, correctOption, explanation }))
      .filter(question => JSON.stringify(question).length <= 4000)
      .slice(0, 5);
    results.unshift({
      id: generateUniqueId(),
      quizId: String(quiz.id || ""),
      lectureId: quiz.lectureId ? String(quiz.lectureId) : "",
      title: String(quiz.title || "اختبار"),
      subject: String(quiz.subject || ""),
      score,
      total: questions.length,
      percentage: Math.round(score / questions.length * 100),
      completedAt: new Date().toISOString(),
      missedQuestions
    });
    const history = results.slice(0, 200).map((result, index) => {
      if (index < 20 || !result?.missedQuestions) return result;
      const { missedQuestions: discarded, ...summary } = result;
      return summary;
    });
    localStorage.setItem("medstep_lecture_quiz_results", JSON.stringify(history));
    window.smartPlannerOnQuizResult?.(results[0]);
  } catch (error) {
    console.warn("Could not save lecture quiz result:", error);
  }
}

function getStudyReviewQuestionKey(question) {
  return JSON.stringify([question.prompt, ...["a", "b", "c", "d"].map(key => question.options?.[key]), question.correctOption]);
}

function saveStudyReviewProgress(quiz, answers) {
  try {
    const results = getLectureQuizResults();
    const source = results.find(result => result.id === quiz.studyReviewResultId);
    if (!source || !Array.isArray(source.missedQuestions)) return;
    const corrected = new Set(quiz.questions
      .filter((question, index) => answers[index] === question.correctOption)
      .map(getStudyReviewQuestionKey));
    if (!corrected.size) return;
    source.missedQuestions = source.missedQuestions.filter(question => !corrected.has(getStudyReviewQuestionKey(question)));
    localStorage.setItem("medstep_lecture_quiz_results", JSON.stringify(results));
  } catch (error) {
    console.warn("Could not save study review progress:", error);
  }
}

function returnToLectureDetails(lectureId) {
  showAppView("lectures");
  openLectureDetails(String(lectureId || ""));
}

function openLectureRelatedCards(lectureId) {
  const lecture = lectures.find(item => String(item.id) === String(lectureId));
  if (!lecture) return;
  const linked = cards.filter(card => String(card.lectureId || "") === String(lecture.id));
  showAppView("cards");
  const search = document.getElementById("cardSearchInput");
  if (search) search.value = "";
  currentFilter = "الكل";
  cardLibrarySubject = String(linked[0]?.subject || resolveLectureSubject(lecture.subject || "عام"));
  cardLibraryLectureId = String(lecture.id);
  renderCards();
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (typeof window.medStepNuwaOnPageChange === "function") window.medStepNuwaOnPageChange(viewName);
}

function openLectureRelatedQuizzes(lectureId) {
  const lecture = lectures.find(item => String(item.id) === String(lectureId));
  if (!lecture) return;
  const linked = manualQuizzes.filter(quiz => String(quiz.lectureId || "") === String(lecture.id));
  showAppView("quizzes");
  manualQuizLibrarySubject = String(linked[0]?.subject || resolveLectureSubject(lecture.subject || "عام"));
  manualQuizLibraryLectureId = String(lecture.id);
  renderManualQuizzes();
  document.getElementById("manualQuizList")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderLectureRelatedResults(lectureId) {
  const lecture = lectures.find(item => String(item.id) === String(lectureId));
  const view = document.getElementById("statsView");
  const anchor = document.getElementById("statsSection");
  if (!lecture || !view || !anchor) return;
  let panel = document.getElementById("lectureRelatedResultsPanel");
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "lectureRelatedResultsPanel";
    panel.className = "lecture-context-panel";
    view.insertBefore(panel, anchor);
  }
  const results = getLectureQuizResults()
    .filter(result => String(result.lectureId || "") === String(lecture.id))
    .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
  const rows = results.map(result => {
    const date = result.completedAt ? new Date(result.completedAt).toLocaleString("ar") : "تاريخ غير محدد";
    return '<article class="lecture-context-row"><div><strong>' +
      escapeHTML(result.title || "اختبار") + '</strong><small>' + escapeHTML(date) +
      '</small></div><span>' + Number(result.score || 0) + ' / ' + Number(result.total || 0) +
      ' · ' + Number(result.percentage || 0) + '%</span></article>';
  }).join("");
  panel.innerHTML = '<div class="lecture-context-heading"><div><h3>نتائج اختبارات المحاضرة</h3><p>' +
    escapeHTML(lecture.name || "محاضرة بلا عنوان") + '</p></div><button type="button" class="btn-small-ghost" onclick="returnToLectureDetails(&quot;' +
    escapeAttr(lecture.id) + '&quot;)">العودة للمحاضرة</button></div>' +
    (rows || '<p class="lecture-context-empty">لا توجد نتائج مسجلة لهذه المحاضرة حتى الآن.</p>');
}

function openLectureRelatedResults(lectureId) {
  showAppView("stats");
  renderLectureRelatedResults(lectureId);
  document.getElementById("lectureRelatedResultsPanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderLectureRelatedTasks(lectureId) {
  const lecture = lectures.find(item => String(item.id) === String(lectureId));
  const view = document.getElementById("plannerView");
  const anchor = view?.querySelector(".smart-plans-section");
  if (!lecture || !view) return;
  let panel = document.getElementById("lectureRelatedTasksPanel");
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "lectureRelatedTasksPanel";
    panel.className = "lecture-context-panel";
    if (anchor) view.insertBefore(panel, anchor);
    else view.appendChild(panel);
  }
  const tasks = studyPlan
    .filter(task => String(task.lectureId || "") === String(lecture.id))
    .sort((a, b) => Number(a.completed) - Number(b.completed) ||
      String(a.date || a.scheduledDate || "").localeCompare(String(b.date || b.scheduledDate || "")));
  const rows = tasks.map(task => {
    const dateValue = task.date || task.scheduledDate || "";
    const dateLabel = dateValue ? new Date(dateValue + "T00:00:00").toLocaleDateString("ar") : "موعد غير محدد";
    return '<article class="lecture-context-row ' + (task.completed ? "is-completed" : "") +
      '"><div><strong>' + escapeHTML(task.title || "مهمة دراسية") + '</strong><small>' +
      escapeHTML(dateLabel) + ' · ' + Math.max(0, Number(task.duration) || 0) +
      ' دقيقة</small></div><button type="button" class="btn-small-ghost" onclick="toggleStudyTask(&quot;' +
      escapeAttr(task.id) + '&quot;);renderLectureRelatedTasks(&quot;' + escapeAttr(lecture.id) +
      '&quot;)">' + (task.completed ? "إلغاء الإنجاز" : "تم الإنجاز") + '</button></article>';
  }).join("");
  panel.innerHTML = '<div class="lecture-context-heading"><div><h3>مهام المحاضرة</h3><p>' +
    escapeHTML(lecture.name || "محاضرة بلا عنوان") + '</p></div><button type="button" class="btn-small-ghost" onclick="returnToLectureDetails(&quot;' +
    escapeAttr(lecture.id) + '&quot;)">العودة للمحاضرة</button></div>' +
    (rows || '<p class="lecture-context-empty">لا توجد مهام مرتبطة بهذه المحاضرة بعد.</p>');
}

function openLectureRelatedTasks(lectureId) {
  showAppView("planner");
  renderLectureRelatedTasks(lectureId);
  document.getElementById("lectureRelatedTasksPanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function renderLectureDetails() {
  const panel = document.getElementById("lectureDetailsPanel");
  if (!panel || !activeLectureDetailsId) return;
  const lecture = lectures.find(item => String(item.id) === activeLectureDetailsId);
  if (!lecture) { closeLectureDetails(); return; }

  const linkedCards = cards.filter(card => String(card.lectureId || "") === String(lecture.id));
  const linkedQuizzes = manualQuizzes.filter(quiz => String(quiz.lectureId || "") === String(lecture.id));
  const linkedTasks = studyPlan.filter(task => String(task.lectureId || "") === String(lecture.id));
  const linkedResults = getLectureQuizResults().filter(result => String(result.lectureId || "") === String(lecture.id));
  const sizeLabel = Number.isFinite(Number(lecture.sizeKB))
    ? Number(lecture.sizeKB).toLocaleString("ar") + " KB"
    : "غير محدد";
  const typeLabel = escapeHTML(lecture.type || "ملف محاضرة");
  const fileAvailable = Boolean(lecture.sessionUrl || sessionLectureUrls.get(String(lecture.id)) || lecture.dataUrl);

  panel.hidden = false;
  panel.innerHTML =
    '<div class="lecture-details-top">' +
      '<button type="button" class="btn-small-ghost" onclick="closeLectureDetails()">← العودة إلى مكتبة المحاضرات</button>' +
      '<span class="lecture-details-subject">' + escapeHTML(resolveLectureSubject(lecture.subject || "غير مصنف")) + '</span>' +
    '</div>' +
    '<section class="lecture-details-hero lecture-details-hero-compact">' +
      '<div class="lecture-details-file-icon" aria-hidden="true">📄</div>' +
      '<div class="lecture-details-title"><h3>' + escapeHTML(lecture.name || "محاضرة بلا عنوان") +
      '</h3><p>' + typeLabel + ' <span aria-hidden="true">·</span> ' + sizeLabel + '</p></div>' +
      '<button type="button" class="btn btn-primary lecture-open-file-button" onclick="openLecture(&quot;' + escapeAttr(lecture.id) +
      '&quot;)" ' + (fileAvailable ? "" : "disabled") + '>' +
      (fileAvailable ? "فتح المحاضرة" : "الملف غير متاح") + '</button>' +
    '</section>' +
    '<section class="lecture-summary-coming-soon" aria-label="ملخص المحاضرة">' +
      '<div><strong>ملخص المحاضرة</strong><small>ميزة قيد التطوير</small></div>' +
      '<button type="button" disabled aria-disabled="true">قريباً</button>' +
    '</section>' +
    '<details class="lecture-more-disclosure">' +
      '<summary><span><strong>المزيد</strong><small>أدوات الدراسة والمحتوى المرتبط</small></span><span class="lecture-summary-chevron" aria-hidden="true">⌄</span></summary>' +
      '<div class="lecture-more-content">' +
        '<section class="lecture-details-section lecture-details-quick-actions">' +
          '<h4>أدوات الدراسة</h4>' +
          '<div class="lecture-workflow-actions">' +
            '<button type="button" onclick="prepareLectureAction(&quot;card&quot;,&quot;' + escapeAttr(lecture.id) + '&quot;)"><span>＋</span><strong>إضافة بطاقة</strong></button>' +
            '<button type="button" onclick="prepareLectureAction(&quot;quiz&quot;,&quot;' + escapeAttr(lecture.id) + '&quot;)"><span>✎</span><strong>إنشاء اختبار</strong></button>' +
            '<button type="button" onclick="prepareLectureAction(&quot;task&quot;,&quot;' + escapeAttr(lecture.id) + '&quot;)"><span>✓</span><strong>إضافة مهمة</strong></button>' +
          '</div>' +
        '</section>' +
        '<section class="lecture-related-links" aria-label="المحتوى المرتبط بالمحاضرة">' +
          '<h4>المحتوى المرتبط</h4>' +
          '<div class="lecture-related-link-grid">' +
            '<button type="button" onclick="openLectureRelatedCards(&quot;' + escapeAttr(lecture.id) + '&quot;)"><span>البطاقات</span><strong>' + linkedCards.length + '</strong></button>' +
            '<button type="button" onclick="openLectureRelatedQuizzes(&quot;' + escapeAttr(lecture.id) + '&quot;)"><span>الاختبارات</span><strong>' + linkedQuizzes.length + '</strong></button>' +
            '<button type="button" onclick="openLectureRelatedResults(&quot;' + escapeAttr(lecture.id) + '&quot;)"><span>النتائج</span><strong>' + linkedResults.length + '</strong></button>' +
            '<button type="button" onclick="openLectureRelatedTasks(&quot;' + escapeAttr(lecture.id) + '&quot;)"><span>المهام</span><strong>' + linkedTasks.length + '</strong></button>' +
          '</div>' +
        '</section>' +
      '</div>' +
    '</details>';

  medStepAIRefreshLectureStatus(lecture.id);
}

// =====================================
// MedStep AI — dedicated local research workspace
// =====================================
let medStepAIConversation = [];
let medStepAICurrentResults = [];
let medStepAICurrentIndex = 0;
let medStepAICurrentLectureId = "";
let medStepAISelectedLectureIds = [];
let medStepAIReviewPages = null;
let medStepAIReviewSourceSize = 0;
const medStepAIConversationsByLecture = {};
let medStepAIConversationLoadToken = 0;
const medStepAIConversationSaveQueues = new Map();
const medStepAILoadedConversationIds = new Set();
let medStepAIRequestSequence = 0;
let medStepAIActiveRequestId = 0;
let medStepAIActiveAbortController = null;

function medStepAINow() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now() : Date.now();
}

function medStepAICancelActiveRequest() {
  if (medStepAIActiveAbortController) {
    try { medStepAIActiveAbortController.abort(); } catch (error) {}
  }
  medStepAIActiveAbortController = null;
  medStepAIActiveRequestId = ++medStepAIRequestSequence;
  medStepAISyncSendButton();
  medStepAISetThinkingState("");
}

function medStepAISyncSendButton() {
  const button = document.getElementById("medstepAISearchButton");
  if (!button) return;
  const question = document.getElementById("medstepAIQuestion");
  const busy = Boolean(medStepAIActiveAbortController);
  button.disabled = busy || !question?.value.trim();
  button.classList.toggle("is-loading", busy);
}

const MEDSTEP_AI_ASSISTANT_URL = "https://medstep-quiz.zeynmuhammed97.workers.dev/assistant";

let medStepAIMode = "guide";
function medStepAIConversationKey(lectureId) {
  return String(lectureId || "__general__");
}

function medStepAISaveConversation(lectureId = medStepAICurrentLectureId) {
  const key = medStepAIConversationKey(lectureId);
  const snapshot = (lectureId === medStepAICurrentLectureId
    ? medStepAIConversation
    : (medStepAIConversationsByLecture[lectureId] || [])).slice(-30);
  medStepAIConversationsByLecture[lectureId] = snapshot;
  if (!window.MedStepAIEngine?.saveChatConversation) return Promise.resolve(false);
  const previous = medStepAIConversationSaveQueues.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(() =>
    window.MedStepAIEngine.saveChatConversation(key, snapshot)
  ).catch(error => {
    console.warn("Nuwa conversation could not be saved:", error);
    return false;
  });
  medStepAIConversationSaveQueues.set(key, next);
  return next;
}

function medStepAISwitchConversation(lectureId) {
  const id = String(lectureId || "");
  const previousId = medStepAICurrentLectureId;
  const conversationKey = medStepAIConversationKey(id);
  if (previousId === id && medStepAILoadedConversationIds.has(conversationKey)) {
    medStepAIConversation = (medStepAIConversationsByLecture[id] || medStepAIConversation || []).slice(-30);
    medStepAIRenderConversation();
    return;
  }
  if (previousId !== id) medStepAICancelActiveRequest();
  if (previousId !== id && (previousId || medStepAIConversation.length)) {
    medStepAIConversationsByLecture[previousId] = medStepAIConversation.slice(-30);
    medStepAISaveConversation(previousId);
  }
  medStepAICurrentLectureId = id;
  medStepAIConversation = (medStepAIConversationsByLecture[id] || []).slice(-30);
  const initialSnapshot = medStepAIConversation.slice();
  const token = ++medStepAIConversationLoadToken;
  medStepAIRenderConversation();
  if (!window.MedStepAIEngine?.getChatConversation) {
    medStepAILoadedConversationIds.add(conversationKey);
    return;
  }
  window.MedStepAIEngine.getChatConversation(conversationKey).then(messages => {
    if (token !== medStepAIConversationLoadToken || id !== medStepAICurrentLectureId) return;
    const restored = Array.isArray(messages) ? messages.slice(-30) : [];
    const live = medStepAIConversation.slice(-30);
    const changedWhileLoading = JSON.stringify(live) !== JSON.stringify(initialSnapshot);
    if (changedWhileLoading) {
      const seen = new Set();
      medStepAIConversation = restored.concat(live).filter(message => {
        const signature = [message.role, message.savedAt || "", message.text || ""].join("|");
        if (seen.has(signature)) return false;
        seen.add(signature);
        return true;
      }).slice(-30);
    } else {
      medStepAIConversation = restored;
    }
    medStepAIConversationsByLecture[id] = medStepAIConversation.slice();
    medStepAILoadedConversationIds.add(conversationKey);
    medStepAIRenderConversation();
    medStepAISaveConversation(id);
  }).catch(error => {
    console.warn("Nuwa conversation restore failed:", error);
  });
}

function getMedStepAIPageContext() {
  const activeView = document.querySelector(".app-view.active");
  const pageNames = {
    homeView: "الرئيسية", statsView: "الإحصائيات", lecturesView: "المحاضرات",
    cardsView: "البطاقات", quizzesView: "الاختبارات", focusView: "التركيز",
    plannerView: "مخطط الدراسة", translatorView: "المترجم الطبي", settingsView: "الإعدادات"
  };
  const pageId = activeView?.id || "homeView";
  const pageName = pageNames[pageId] || activeView?.querySelector("h1,h2,h3")?.textContent?.trim() || "الصفحة الرئيسية";
  return { pageName, pageId };
}
function setMedStepAIMode(mode) {
  medStepAIMode = "study";
  const modal = document.getElementById("medstepAIModal");
  const lectureBar = modal?.querySelector(".medstep-ai-lecturebar");
  const tools = modal?.querySelector(".medstep-ai-suggestions");
  const diagnostic = modal?.querySelector(".medstep-ai-diagnostic");
  const leader = null;
  const leaderTitle = null;
  const title = modal?.querySelector("#medstepAISubtitle");
  const chatHeading = null;
  const disclaimer = modal?.querySelector(".medstep-ai-local-disclaimer");
  modal?.classList.toggle("medstep-ai-guide-mode", medStepAIMode === "guide");
  modal?.classList.toggle("medstep-ai-study-mode", medStepAIMode === "study");
  if (lectureBar) lectureBar.hidden = medStepAIMode !== "study";
  if (tools) tools.hidden = medStepAIMode !== "study";
  if (diagnostic) diagnostic.hidden = medStepAIMode !== "study";
  if (leaderTitle) leaderTitle.textContent = medStepAIMode === "study" ? "مساعد الدراسة" : "مساعد الموقع";
  if (leader) leader.textContent = medStepAIMode === "study" ? "ألخّص وأشرح وأجهّز لك أسئلة." : "أشرح لك الصفحات والأدوات ببساطة.";
  
  if (title) title.textContent = "اسألني عن أي شيء.";
  if (disclaimer) disclaimer.hidden = medStepAIMode !== "study";
}
function openMedStepAIHowItWorks() {
  const { pageName, pageId } = getMedStepAIPageContext();
  const descriptions = {
    homeView: "الرئيسية هي نقطة الانطلاق في MedStep. منها تصل بسرعة إلى المحاضرات والبطاقات والاختبارات ومخطط الدراسة، وتتابع آخر ما كنت تدرسه وملخص نشاطك. استخدمها للانتقال إلى الأداة التي تحتاجها ومتابعة دراستك من مكان واحد.",
    lecturesView: "مكتبة المحاضرات مخصصة لإضافة ملفاتك وتنظيمها حسب المادة. يمكنك رفع ملفات المحاضرات، والبحث عنها، وفتح تفاصيل كل محاضرة لمتابعة محتواها واستخدامها في الدراسة. كما يمكن تجهيز نص المحاضرة للاستفادة منه في المساعد والاختبارات عندما يكون استخراج النص مدعوماً.",
    cardsView: "مكتبة البطاقات تساعدك على تحويل المعلومات إلى أسئلة وأجوبة قصيرة للمراجعة النشطة. أضف بطاقاتك، ونظّمها وابحث فيها، ثم راجعها بشكل متكرر لترسيخ المعلومات واسترجاعها دون الاكتفاء بإعادة القراءة.",
    quizzesView: "مركز الاختبارات يتيح لك إنشاء اختبار ذكي اعتماداً على محاضراتك أو إعداد اختبار يدوي بأسئلتك الخاصة. اختر نمط الاختبار وإعداداته، ثم استخدم النتائج لمراجعة ما أتقنته وتحديد المواضيع التي تحتاج إلى مزيد من الدراسة.",
    plannerView: "مخطط الدراسة يساعدك على تنظيم أهدافك الدراسية ضمن خطط مرتبطة بمادة أو امتحان. أنشئ خطة، وحدد أولوياتها وموعدها عند الحاجة، واربط بها المحاضرات والمهام لمتابعة التقدم بصورة أوضح.",
    focusView: "صفحة التركيز توفر مؤقتاً لجلسات الدراسة والاستراحات. ابدأ الجلسة أو أوقفها وأعد ضبطها، واضبط إعدادات المؤقت بما يناسبك، وتابع وقت التركيز وسجل الجلسات للمساعدة على تنظيم وقت الدراسة.",
    statsView: "لوحة الأداء الدراسي تعرض مؤشرات تساعدك على متابعة نشاطك وتقدمك، مثل المحاضرات والمهام والمراجعات والبطاقات. استخدمها لملاحظة انتظامك وتحديد الجوانب التي تحتاج إلى اهتمام أكبر.",
    translatorView: "المترجم الطبي أداة لمساعدتك على ترجمة المصطلحات والنصوص الطبية بين اللغتين المتاحتين. اختر اتجاه الترجمة، وأدخل النص المطلوب، ثم راجع الناتج في سياقه العلمي لأن بعض المصطلحات الطبية قد تحمل أكثر من معنى بحسب السياق.",
    settingsView: "الإعدادات تجمع خيارات تخصيص MedStep، مثل المظهر والألوان ووضع العرض وإعدادات القراءة والتخطيط والتذكيرات والنسخ الاحتياطي. راجع الخيارات المتاحة وعدّلها بما يناسب طريقة استخدامك."
  };
  const title = document.getElementById("medstepAIPageInfoTitle");
  const content = document.getElementById("medstepAIPageInfoContent");
  const modal = document.getElementById("medstepAIPageInfoModal");
  if (!title || !content || !modal) return;
  title.textContent = "طريقة العمل — " + pageName;
  content.textContent = descriptions[pageId] || ("هذه صفحة " + pageName + " في MedStep. تعرض الصفحة الأدوات والخيارات المرتبطة بهذا القسم، ويمكنك استخدام العناصر الظاهرة فيها لإنجاز مهامه.");
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("medstep-ai-page-info-open");
  content.focus();
}

function closeMedStepAIPageInfo() {
  const modal = document.getElementById("medstepAIPageInfoModal");
  if (!modal) return;
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("medstep-ai-page-info-open");
}

function openMedStepAI(preferredLectureId) {
  const modal = document.getElementById("medstepAIModal");
  const select = document.getElementById("medstepAILectureSelect");
  if (!modal || !select) return;
  const detailPanel = document.getElementById("lectureDetailsPanel");
  const inLectureStudy = Boolean(preferredLectureId || (activeLectureDetailsId && detailPanel && !detailPanel.hidden));
  const mode = "study";
  const previous = select.value;
  select.innerHTML = '<option value="">كل المحاضرات المفهرسة</option>' + lectures.map(item => '<option value="' + escapeAttr(item.id) + '">' + escapeHTML(item.name || "محاضرة بلا عنوان") + ' · ' + escapeHTML(resolveLectureSubject(item.subject || "غير مصنف")) + '</option>').join("");
  const requested = String(preferredLectureId || (inLectureStudy ? activeLectureDetailsId : "") || (inLectureStudy ? previous : ""));
  const target = inLectureStudy && lectures.some(item => String(item.id) === requested) ? requested : "";
  let savedSources = [];
  try { savedSources = JSON.parse(localStorage.getItem("medstep_ai_selected_lectures") || "[]"); } catch (error) {}
  const lectureIds = new Set(lectures.map(item => String(item.id)));
  const sources = target ? [target] : Array.isArray(savedSources)
    ? Array.from(new Set(savedSources.map(String))).filter(id => lectureIds.has(id)) : [];
  setMedStepAIMode(mode);
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("medstep-ai-modal-open");
  const sourcePanel = document.getElementById("medstepAILectureSourcePanel");
  if (sourcePanel) sourcePanel.hidden = true;
  select.value = sources.length === 1 ? sources[0] : "";
  medStepAISelectLecture(select.value, sources);
  if (medStepAISelectedLectureIds.length !== 1) {
    const chosen = lectures.filter(item => medStepAISelectedLectureIds.includes(String(item.id)));
    const name = document.getElementById("medstepAILectureName");
    const subject = document.getElementById("medstepAILectureSubject");
    if (name) name.textContent = chosen.length ? chosen.length + " محاضرات محددة" : "كل المحاضرات";
    if (subject) subject.textContent = "";
  }
  const input = document.getElementById("medstepAIQuestion");
  if (input) {
    input.value = "";
    input.placeholder = "اكتب ما تريده هنا";
  }
  medStepAISyncSendButton();
}

function closeMedStepAI() {
  const modal = document.getElementById("medstepAIModal");
  if (!modal) return;
  medStepAICancelActiveRequest();
  medStepAISaveConversation();
  if (document.fullscreenElement === document.getElementById("medstepAIDialog")) document.exitFullscreen?.().catch(() => {});
  modal.classList.remove("open", "is-fullscreen-fallback");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("medstep-ai-modal-open");
  medStepAISyncFullscreenButton();
}

async function toggleMedStepAIFullscreen() {
  const modal = document.getElementById("medstepAIModal");
  const dialog = document.getElementById("medstepAIDialog");
  if (!modal || !dialog) return;
  try {
    if (document.fullscreenElement === dialog) await document.exitFullscreen();
    else if (dialog.requestFullscreen) await dialog.requestFullscreen();
    else modal.classList.toggle("is-fullscreen-fallback");
  } catch (error) { modal.classList.toggle("is-fullscreen-fallback"); }
  medStepAISyncFullscreenButton();
}

function medStepAISyncFullscreenButton() {
  const modal = document.getElementById("medstepAIModal");
  const dialog = document.getElementById("medstepAIDialog");
  const button = document.getElementById("medstepAIFullscreenButton");
  if (!modal || !dialog || !button) return;
  const active = modal.classList.contains("open") &&
    (document.fullscreenElement === dialog || modal.classList.contains("is-fullscreen-fallback"));
  button.title = active ? "الخروج من ملء الشاشة" : "ملء الشاشة";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-pressed", String(active));
  button.querySelector("path")?.setAttribute("d", active
    ? "M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4"
    : "M8 3H3v5M16 3h5v5M3 16v5h5m13-5v5h-5");
}

document.addEventListener("fullscreenchange", medStepAISyncFullscreenButton);
document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  if (document.getElementById("medstepAIPageInfoModal")?.classList.contains("open")) {
    closeMedStepAIPageInfo();
    return;
  }
  if (document.getElementById("medstepAIModal")?.classList.contains("open") && !document.fullscreenElement) closeMedStepAI();
});


function medStepAIUpdateLectureSourcePicker() {
  const button = document.getElementById("medstepAILectureSourceButton");
  const list = document.getElementById("medstepAILectureSourceList");
  const count = document.getElementById("medstepAILectureSourceCount");
  if (!button || !list) return;
  const selected = new Set(medStepAISelectedLectureIds.map(String));
  if (count) count.textContent = selected.size ? selected.size + " محددة" : "كل المحاضرات";
  const panel = document.getElementById("medstepAILectureSourcePanel");
  button.setAttribute("aria-expanded", String(Boolean(panel && !panel.hidden)));
  list.innerHTML = lectures.length ? lectures.map(item => {
    const id = String(item.id);
    const checked = selected.has(id);
    return '<label class="medstep-ai-source-option"><input type="checkbox" value="' + escapeAttr(id) + '"' + (checked ? ' checked' : '') + ' onchange="medStepAIChangeLectureSource(this)"><span><strong>' + escapeHTML(item.name || "محاضرة بلا عنوان") + '</strong><small>' + escapeHTML(resolveLectureSubject(item.subject || "غير مصنف")) + '</small></span></label>';
  }).join("") : '<p class="lecture-details-placeholder">ما في محاضرات بالمكتبة حالياً.</p>';
}
function medStepAIToggleLectureSourcePicker() {
  const panel = document.getElementById("medstepAILectureSourcePanel");
  const button = document.getElementById("medstepAILectureSourceButton");
  if (!panel || !button) return;
  panel.hidden = !panel.hidden;
  button.setAttribute("aria-expanded", String(!panel.hidden));
  if (!panel.hidden) medStepAIUpdateLectureSourcePicker();
}

function medStepAIChangeAllLectureSources(checked) {
  medStepAICancelActiveRequest();
  medStepAISelectedLectureIds = checked ? lectures.map(item => String(item.id)) : [];
  try { localStorage.setItem("medstep_ai_selected_lectures", JSON.stringify(medStepAISelectedLectureIds)); } catch (error) {}
  const list = document.getElementById("medstepAILectureSourceList");
  if (list) list.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = checked; });
  const button = document.getElementById("medstepAILectureSourceButton");
  if (button) button.setAttribute("aria-expanded", "true");
  const count = document.getElementById("medstepAILectureSourceCount");
  if (count) count.textContent = checked ? lectures.length + " محددة" : "كل المحاضرات";
  const name = document.getElementById("medstepAILectureName");
  if (name) name.textContent = checked ? lectures.length + " محاضرات محددة" : "كل المحاضرات";
  const subject = document.getElementById("medstepAILectureSubject");
  if (subject) subject.textContent = "";
  const status = document.getElementById("medstepAIStatus");
  if (status) status.textContent = checked ? "تم تحديد كل المحاضرات كمصادر." : "تم مسح التحديد؛ البحث مفتوح في كل المحاضرات المفهرسة.";
  const primary = medStepAISelectedLectureIds.length === 1 ? medStepAISelectedLectureIds[0] : "";
  medStepAISwitchConversation(primary);
  const select = document.getElementById("medstepAILectureSelect");
  if (select) select.value = primary;
  if (primary) medStepAIRefreshLectureStatus(primary);
  else {
    const indexButton = document.getElementById("medstepAIIndexButton");
    if (indexButton) indexButton.disabled = true;
  }
}

function medStepAIChangeLectureSource(input) {
  medStepAICancelActiveRequest();
  const id = String(input?.value || "");
  const next = new Set(medStepAISelectedLectureIds.map(String));
  if (input.checked) next.add(id); else next.delete(id);
  medStepAISelectedLectureIds = Array.from(next).filter(value => lectures.some(item => String(item.id) === value));
  try { localStorage.setItem("medstep_ai_selected_lectures", JSON.stringify(medStepAISelectedLectureIds)); } catch (error) {}
  const primary = medStepAISelectedLectureIds.length === 1 ? medStepAISelectedLectureIds[0] : "";
  const select = document.getElementById("medstepAILectureSelect");
  if (select) select.value = primary;
  medStepAISwitchConversation(primary);
  medStepAIReviewPages = null;
  medStepAIHideReview();
  const chosen = lectures.filter(item => medStepAISelectedLectureIds.includes(String(item.id)));
  const name = document.getElementById("medstepAILectureName");
  const subject = document.getElementById("medstepAILectureSubject");
  const meta = document.getElementById("medstepAIIndexMeta");
  if (name) name.textContent = chosen.length === 0 ? "كل المحاضرات" : chosen.length === 1 ? (chosen[0].name || "محاضرة بلا عنوان") : chosen.length + " محاضرات محددة";
  if (subject) subject.textContent = chosen.length ? chosen.map(item => resolveLectureSubject(item.subject || "غير مصنف")).filter((v,i,a)=>a.indexOf(v)===i).join(" · ") : "سيبحث نُوى في كل المحاضرات المفهرسة.";
  if (meta) meta.textContent = chosen.length ? "نُوى سيستخدم المحاضرات المحددة فقط كمصادر للإجابة." : "لم يتم تحديد مصادر؛ سيبحث نُوى في كل المحاضرات المفهرسة.";
  if (chosen.length !== 1) {
    const indexButton = document.getElementById("medstepAIIndexButton");
    if (indexButton) indexButton.disabled = true;
  } else medStepAIRefreshLectureStatus(primary);
  medStepAIUpdateLectureSourcePicker();
  const status = document.getElementById("medstepAIStatus");
  if (status) status.textContent = chosen.length ? "تم تحديد " + chosen.length + " مصدر دراسي." : "البحث مفتوح ضمن كل المحاضرات المفهرسة.";
}

function medStepAISelectLecture(lectureId, sourceIds) {
  const id = String(lectureId || "");
  medStepAISwitchConversation(id);
  medStepAISelectedLectureIds = sourceIds || (id ? [id] : []);
  try { localStorage.setItem("medstep_ai_selected_lectures", JSON.stringify(medStepAISelectedLectureIds)); } catch (error) {}
  medStepAIUpdateLectureSourcePicker();
  medStepAIReviewPages = null;
  medStepAIReviewSourceSize = 0;
  medStepAIHideReview();
  medStepAICurrentResults = []; medStepAICurrentIndex = 0;
  const lecture = lectures.find(item => String(item.id) === id);
  const name = document.getElementById("medstepAILectureName");
  const subject = document.getElementById("medstepAILectureSubject");
  const indexButton = document.getElementById("medstepAIIndexButton");
  const question = document.getElementById("medstepAIQuestion");
  const status = document.getElementById("medstepAIStatus");
  const meta = document.getElementById("medstepAIIndexMeta");
  if (!lecture) {
    if (name) name.textContent = "لم يتم اختيار محاضرة";
    if (subject) subject.textContent = "اختر محاضرة من مكتبتك للبدء";
    if (indexButton) { indexButton.disabled = true; indexButton.textContent = "استخراج النص للمراجعة"; }
    medStepAISyncSendButton();
    if (question) question.disabled = false;
    if (status) status.textContent = medStepAIMode === "guide" ? "الصفحة الحالية: " + getMedStepAIPageContext().pageName : "";
    if (meta) meta.textContent = "لا يلزم اختيار محاضرة يدوياً؛ البحث يشمل كل المحاضرات المفهرسة على هذا المتصفح.";
    medStepAIRenderConversation(); return;
  }
  if (name) name.textContent = lecture.name || "محاضرة بلا عنوان";
  if (subject) subject.textContent = resolveLectureSubject(lecture.subject || "غير مصنف");
  const source = lecture.sessionUrl || sessionLectureUrls.get(id) || lecture.dataUrl;
  if (indexButton) { indexButton.disabled = !source; indexButton.textContent = source ? "استخراج النص للمراجعة" : "الملف غير متاح"; }
  if (question) question.disabled = false;
  medStepAISyncSendButton();
  if (status) status.textContent = "جارٍ التحقق من فهرسة المحاضرة… ويمكنك بدء محادثة عامة الآن.";
  if (meta) meta.textContent = source ? "فهرسة المحاضرة تضيف مصادر وصفحات إلى إجابات المساعد." : "الملف غير متاح حالياً؛ يمكنك استخدام المحادثة العامة.";
  medStepAIRenderConversation();
  medStepAIRefreshLectureStatus(id);
}

function medStepAIHideReview() {
  const panel = document.getElementById("medstepAIReviewPanel");
  const textarea = document.getElementById("medstepAIReviewText");
  if (panel) panel.hidden = true;
  if (textarea) textarea.value = "";
}

function medStepAIFormatReviewPages(pages) {
  return (pages || []).map(page => "— الصفحة " + page.pageNumber + " —\n\n" + String(page.text || "")).join("\n\n");
}

function medStepAIParseReviewedPages(value) {
  const source = String(value || "").replace(/\r/g, "").trim();
  const marker = /^\s*[—–-]\s*الصفحة\s+(\d+)\s*[—–-]\s*$/gm;
  const matches = [];
  let match;
  while ((match = marker.exec(source)) !== null) matches.push({ number: Number(match[1]), start: match.index, end: marker.lastIndex });
  if (!matches.length) return [{ pageNumber: 1, text: source }];
  return matches.map((item, index) => ({
    pageNumber: item.number || index + 1,
    text: source.slice(item.end, index + 1 < matches.length ? matches[index + 1].start : source.length).trim()
  }));
}

async function medStepAIExtractForReview(lectureId) {
  const id = String(lectureId || "");
  const lecture = lectures.find(item => String(item.id) === id);
  const source = lecture && (lecture.sessionUrl || sessionLectureUrls.get(id) || lecture.dataUrl);
  const button = document.getElementById("medstepAIIndexButton");
  const status = document.getElementById("medstepAIStatus");
  const meta = document.getElementById("medstepAIIndexMeta");
  if (!lecture || id !== medStepAICurrentLectureId) return;
  if (!source) { if (meta) meta.textContent = "الملف غير متاح. أعد رفع المحاضرة من جهازك أولاً."; return; }
  if (!window.MedStepAIEngine || !window.MedStepAIEngine.extractPdfPages) { if (meta) meta.textContent = "محرك الاستخراج غير جاهز. حدّث الصفحة وحاول مجدداً."; return; }
  if (button) { button.disabled = true; button.textContent = "جارٍ استخراج النص…"; }
  if (status) status.textContent = "استخراج النص للمراجعة";
  if (meta) meta.textContent = "يجري استخراج النص وترتيبه حسب الصفحات محلياً.";
  try {
    const result = await window.MedStepAIEngine.extractPdfPages(source);
    if (id !== medStepAICurrentLectureId) return;
    medStepAIReviewPages = result.pages;
    medStepAIReviewSourceSize = result.sourceSize || 0;
    const panel = document.getElementById("medstepAIReviewPanel");
    const textarea = document.getElementById("medstepAIReviewText");
    const reviewMeta = document.getElementById("medstepAIReviewMeta");
    if (textarea) textarea.value = medStepAIFormatReviewPages(result.pages);
    if (reviewMeta) reviewMeta.textContent = result.pageCount + " صفحة · " + result.characterCount.toLocaleString("ar") + " حرف. يمكنك تعديل النص قبل الفهرسة.";
    if (panel) panel.hidden = false;
    if (meta) meta.textContent = "تم استخراج النص. راجعه ثم اضغط «اعتماد النص وفهرسته».";
    if (status) status.textContent = "بانتظار مراجعتك";
    if (button) button.textContent = "اعتماد النص وفهرسته";
    document.getElementById("medstepAIApproveReviewButton")?.focus();
  } catch (error) {
    console.error("MedStep AI extraction review error:", error);
    if (status) status.textContent = "تعذّر استخراج النص";
    if (meta) meta.textContent = error?.message || "حدث خطأ أثناء استخراج النص.";
  } finally {
    if (id === medStepAICurrentLectureId && button) button.disabled = false;
  }
}

async function medStepAIIndexLecture(lectureId) {
  const id = String(lectureId || "");
  if (!medStepAIReviewPages || medStepAIReviewPages.length === 0) {
    await medStepAIExtractForReview(id);
    return;
  }
  await medStepAIApproveReview();
}

async function medStepAIApproveReview() {
  const id = medStepAICurrentLectureId;
  const lecture = lectures.find(item => String(item.id) === id);
  const textarea = document.getElementById("medstepAIReviewText");
  const button = document.getElementById("medstepAIApproveReviewButton");
  const indexButton = document.getElementById("medstepAIIndexButton");
  const status = document.getElementById("medstepAIStatus");
  const meta = document.getElementById("medstepAIIndexMeta");
  if (!lecture || !textarea || !window.MedStepAIEngine?.indexReviewedPages) return;
  const pages = medStepAIParseReviewedPages(textarea.value);
  if (!pages.some(page => page.text.trim())) {
    if (meta) meta.textContent = "النص فارغ. أضف النص أو أعد الاستخراج قبل الفهرسة.";
    return;
  }
  medStepAICancelActiveRequest();
  if (button) { button.disabled = true; button.textContent = "جارٍ اعتماد النص…"; }
  if (indexButton) indexButton.disabled = true;
  if (status) status.textContent = "قيد فهرسة النص المراجع";
  if (meta) meta.textContent = "يجري حفظ المقاطع محلياً في متصفحك.";
  try {
    const result = await window.MedStepAIEngine.indexReviewedPages(id, pages, {
      name: lecture.name || "", subject: lecture.subject || "", sourceName: lecture.name || ""
    });
    if (id !== medStepAICurrentLectureId) return;
    medStepAIReviewPages = pages;
    medStepAIHideReview();
    if (status) status.textContent = "مفهرسة";
    if (meta) meta.textContent = result.pageCount + " صفحة · " + result.chunkCount + " مقطع · " + result.characterCount.toLocaleString("ar") + " حرف";
    document.getElementById("medstepAIQuestion").disabled = false;
    medStepAISyncSendButton();
    if (indexButton) indexButton.textContent = "مراجعة وإعادة فهرسة";
  } catch (error) {
    console.error("MedStep AI reviewed indexing error:", error);
    if (status) status.textContent = "تعذّرت الفهرسة";
    if (meta) meta.textContent = error?.message || "حدث خطأ أثناء فهرسة النص.";
  } finally {
    if (button) { button.disabled = false; button.textContent = "اعتماد النص وفهرسته"; }
    if (indexButton) indexButton.disabled = false;
  }
}

async function medStepAIReextractReview() {
  medStepAIReviewPages = null;
  medStepAIReviewSourceSize = 0;
  await medStepAIExtractForReview(medStepAICurrentLectureId);
}

function medStepAICancelReview() {
  medStepAIReviewPages = null;
  medStepAIReviewSourceSize = 0;
  medStepAIHideReview();
  const button = document.getElementById("medstepAIIndexButton");
  if (button) {
    const status = document.getElementById("medstepAIStatus")?.textContent || "";
    button.textContent = status === "مفهرسة" ? "مراجعة النص وإعادة الفهرسة" : "استخراج النص للمراجعة";
  }
}

async function medStepAIRefreshLectureStatus(lectureId) {
  const id = String(lectureId || "");
  if (!window.MedStepAIEngine || !id) return;
  try {
    const record = await window.MedStepAIEngine.getLectureStatus(id);
    if (id !== medStepAICurrentLectureId) return;
    const status = document.getElementById("medstepAIStatus");
    const meta = document.getElementById("medstepAIIndexMeta");
    const indexButton = document.getElementById("medstepAIIndexButton");
    const question = document.getElementById("medstepAIQuestion");
    if (record && Number(record.engineVersion || 1) >= 32) {
      if (indexButton) indexButton.textContent = "مراجعة النص وإعادة الفهرسة";
      if (status) status.textContent = "مفهرسة";
      if (meta) meta.textContent = record.pageCount + " صفحة · " + record.chunkCount + " مقطع · آخر فهرسة: " + new Date(record.indexedAt).toLocaleString("ar");
      medStepAISyncSendButton();
      if (question) question.disabled = false;
    } else if (record) {
      if (indexButton) indexButton.textContent = "إعادة استخراج النص للمراجعة";
      if (status) status.textContent = "المحاضرة تحتاج إعادة فهرسة";
      if (meta) meta.textContent = "المحادثة العامة تعمل؛ أعد فهرسة المحاضرة لإضافة مقتطفاتها إلى الإجابات.";
      medStepAISyncSendButton();
      if (question) question.disabled = false;
    } else {
      if (indexButton) indexButton.textContent = "استخراج النص للمراجعة";
      if (status) status.textContent = "المحاضرة غير مفهرسة";
      if (meta) meta.textContent = "المحادثة العامة تعمل؛ الفهرسة مطلوبة لإضافة محتوى هذه المحاضرة إلى الإجابات.";
      medStepAISyncSendButton();
      if (question) question.disabled = false;
    }
  } catch (error) {
    const meta = document.getElementById("medstepAIIndexMeta");
    if (id === medStepAICurrentLectureId && meta) meta.textContent = "تعذّر قراءة حالة الفهرسة المحلية.";
  }
}

function medStepAIFormatInlineText(value) {
  // Render safe inline emphasis while preserving mixed Arabic/Latin directionality.
  const emphasized = String(value || "").split(/(\*\*[^*]+\*\*)/g);
  if (emphasized.length > 1) return emphasized.map(part => /^\*\*[^*]+\*\*$/.test(part)
    ? "<strong>" + medStepAIFormatInlineText(part.slice(2, -2)) + "</strong>"
    : medStepAIFormatInlineTextPlain(part)).join("");
  return medStepAIFormatInlineTextPlain(value);
}

function medStepAIFormatInlineTextPlain(value) {
  // Keep LaTeX delimiters and their contents in one text node for KaTeX.
  const mathParts = String(value || "").split(/(\$\$[\s\S]+?\$\$|\$(?!\$)[^\n$]+?\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\))/g);
  return mathParts.map(part => {
    if (/^(?:\$\$[\s\S]+\$\$|\$(?!\$)[^\n$]+\$|\\\[[\s\S]+\\\]|\\\([\s\S]+\\\))$/.test(part)) {
      return '<span dir="ltr" class="medstep-ai-math-source">' + escapeHTML(part) + '</span>';
    }
    const parts = part.split(/([A-Za-z0-9][A-Za-z0-9_.+/%-]*(?:\s+[A-Za-z0-9][A-Za-z0-9_.+/%-]*)*|[α-ωΑ-ΩβΒγΓδΔμΜπΠ]+)/g);
    return parts.map(token => {
      if (/^[A-Za-z0-9][A-Za-z0-9_.+/%-]*(?:\s+[A-Za-z0-9][A-Za-z0-9_.+/%-]*)*$/.test(token) || /^[α-ωΑ-ΩβΒγΓδΔμΜπΠ]+$/.test(token)) {
        return '<bdi dir="ltr" class="medstep-ai-inline-ltr">' + escapeHTML(token) + '</bdi>';
      }
      return escapeHTML(token);
    }).join("");
  }).join("");
}

function medStepAIFormatExcerpt(value) {
  const lines = String(value || "").replace(/\r/g, "").split("\n");
  if (!lines.some(line => line.trim())) return '<p class="medstep-ai-excerpt-line">لا يوجد نص قابل للعرض في هذا المقطع.</p>';
  return lines.map(line => {
    if (!line.trim()) return '<div class="medstep-ai-paragraph-gap" aria-hidden="true"></div>';
    const trimmed = line.trim();
    const explicitHeading = /^#{1,6}\s+/.test(trimmed);
    const cleanLine = trimmed.replace(/^#{1,6}\s+/, "");
    const headingKey = cleanLine.normalize("NFKC")
      .replace(/[\p{Cf}\u200B-\u200D\uFEFF\u064B-\u065F\u0670]/gu, "")
      .replace(/[أإآٱ]/g, "ا").replace(/ـ/g, "").replace(/\s*[:：]\s*/g, ":").replace(/\s+/g, " ").trim();
    const knownArabicHeadings = [
      "فرط الحساسية والارج",
      "فرط الحساسية العاجل",
      "فرط الحساسية السام للخلايا",
      "فرط الحساسية بالمعقد المناعي",
      "فرط الحساسية المتأخر",
      "التاق",
      "خضاب ليبور",
      "الاضطرابات المشتركة",
      "االختالطات المناعية", "الاختلاطات المناعية",
      "االختالطات غير المناعية", "االختاالطات غير المناعية", "الاختلاطات غير المناعية",
      "االختالطات االنتانية", "االختالطات اإلنتانية", "الاختلاطات الإنتانية",
      "االنحالل الحاد", "االنحالل المتأخر", "االرتكاس الحموي غير االنحاللي",
      "االرتكاس االليرجائي", "االرتكاس التأقي",
      "األذية الرئوية الحادة المرتبطة بنقل الدم", "متالزمة الطعم ضد الثوي",
      "الفرفرية بعد نقل الدم", "زيادة العبء الحجمي", "انخفاض حرارة الجسم",
      "اضطراب الشوارد", "فرط حمل الحديد", "هبوط الضغط",
      "العدوى الفيروسية", "العدوى الجرثومية",
      "ماذا نقصد بالتمنيع األليلي", "ماذا نقصد بالتمنيع الاليلي"
    ];
    const arabicMedicalHeading = knownArabicHeadings.some(heading => {
      const normalizedHeading = heading.normalize("NFKC")
        .replace(/[\p{Cf}\u200B-\u200D\uFEFF]/gu, "")
        .replace(/[أإآٱ]/g, "ا").replace(/ـ/g, "").replace(/\s+/g, " ").trim();
      return headingKey === normalizedHeading ||
        headingKey.startsWith(normalizedHeading + ":") ||
        headingKey.startsWith(normalizedHeading + "：");
    });
    const isBullet = /^(?:[•●▪◦✓✔➢➤❖◆►]|[-–—]\s|\d+[.)-]\s)/.test(cleanLine);
    const isEnglish = /^[\x00-\x7F]+$/.test(cleanLine) && /[A-Za-z]/.test(cleanLine);
    const isHeading = explicitHeading || arabicMedicalHeading || (!isBullet && isEnglish && cleanLine.length <= 72 &&
      /^[A-Z][A-Za-z0-9 ,()/-]{5,}$/.test(cleanLine));
    const contentText = cleanLine.replace(/^(?:[•●▪◦✓✔➢➤❖◆►]|[-–—]\s|\d+[.)-]\s)/, "").trim();
    if (isBullet && !contentText) return "";
    const content = medStepAIFormatInlineText(contentText);
    if (isBullet) {
      return '<div dir="rtl" class="medstep-ai-excerpt-line is-bullet"><span class="medstep-ai-excerpt-bullet" aria-hidden="true">•</span><span>' + content + '</span></div>';
    }
    if (isHeading) return '<h5 dir="' + (isEnglish ? "ltr" : "rtl") + '" class="medstep-ai-excerpt-line is-heading' + (isEnglish ? " is-english" : "") + '">' + content + '</h5>';
    return '<p dir="' + (isEnglish ? "ltr" : "rtl") + '" class="medstep-ai-excerpt-line' + (isEnglish ? " is-english" : "") + '">' + content + '</p>';
  }).join("");
}
function medStepAIRenderConversation() {
  const box = document.getElementById("medstepAIResults");
  if (!box) return;
  if (!medStepAIConversation.length) {
    box.innerHTML = "";
    return;
  }
  box.innerHTML = medStepAIConversation.map(message => {
    if (message.role === "user") return '<article class="medstep-ai-chat-row is-user"><div class="medstep-ai-chat-content is-user"><div class="medstep-ai-chat-label">أنت <span>سؤالك</span></div><div class="medstep-ai-chat-bubble medstep-ai-user-bubble" dir="auto">' + escapeHTML(message.text) + '</div></div></article>';
    const page = Number(message.pageNumber);
    let sourceLabel = "";
    if (message.pageCount) sourceLabel = '<span>المحاضرة كاملة · ' + Number(message.pageCount).toLocaleString("ar") + ' صفحة</span>';
    else if (message.sourcePages?.length) sourceLabel = '<span>الصفحات ' + escapeHTML(message.sourcePages.join("، ")) + '</span>';
    else if (Number.isFinite(page) && page > 0) sourceLabel = '<span>من المحاضرة · الصفحة ' + page.toLocaleString("ar") + '</span>';
    const qualityNote = message.hasReplacementChars ? '<div class="medstep-ai-quality-note">بعض الأحرف غير واضحة في النص المستخرج من ملف PDF.</div>' : "";
    const sourceNote = message.sourceNote ? '<small class="medstep-ai-chat-source-note">' + escapeHTML(message.sourceNote) + '</small>' : "";
    const organizationMeta = message.organized
      ? '<div class="medstep-ai-organization-meta">تنظيم بنيوي محلي · ' +
        Number(message.headingCount || 0).toLocaleString("ar") + ' عناوين · ' +
        Number(message.paragraphCount || 0).toLocaleString("ar") + ' فقرات · ' +
        Number(message.bulletCount || 0).toLocaleString("ar") + ' نقاط</div>'
      : "";
    return '<article class="medstep-ai-chat-row is-assistant"><div class="medstep-ai-chat-avatar" aria-hidden="true"><img src="assets/medstep-ai-avatar.webp?v=20261208-avatar-real1" alt=""></div><div class="medstep-ai-chat-content"><div class="medstep-ai-chat-label">نُوى <span>المساعد الذكي</span></div>' + (sourceLabel || sourceNote ? '<div class="medstep-ai-chat-source">' + sourceLabel + sourceNote + '</div>' : '') + '<div class="medstep-ai-chat-bubble medstep-ai-excerpt" dir="auto">' + medStepAIFormatExcerpt(message.text) + '</div>' + organizationMeta + qualityNote + (message.matchedTerms?.length ? '<small class="medstep-ai-chat-matches">مصطلحات مرتبطة: ' + escapeHTML(message.matchedTerms.join("، ")) + '</small>' : "") + (message.hasMore ? '<button type="button" class="medstep-ai-next" onclick="medStepAIShowNextResult()">عرض المقطع التالي <span aria-hidden="true">←</span></button>' : "") + '</div></article>';
  }).join("");
  if (window.renderMathInElement) {
    box.querySelectorAll(".medstep-ai-math-source").forEach(node => {
      if (node.dataset.mathRendered === "true") return;
      try {
        window.renderMathInElement(node, {
          delimiters: [
            { left: "$", right: "$", display: true },
            { left: "$", right: "$", display: false },
            { left: "\\[", right: "\\]", display: true },
            { left: "\\(", right: "\\)", display: false }
          ],
          throwOnError: false,
          strict: "ignore",
          trust: false,
          ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code"]
        });
        node.dataset.mathRendered = "true";
      } catch (error) {
        node.classList.add("is-math-fallback");
      }
    });
  }
  box.scrollTop = box.scrollHeight;
}

function medStepAIShowNextResult() {
  if (medStepAICurrentIndex >= medStepAICurrentResults.length - 1) return;
  medStepAICurrentIndex += 1;
  const item = medStepAICurrentResults[medStepAICurrentIndex];
  medStepAIConversation.push({
    role: "assistant",
    savedAt: new Date().toISOString(),
    pageNumber: Number(item.pageNumber) || 1,
    text: item.text || "",
    matchedTerms: item.matchedTerms || [],
    hasReplacementChars: /\uFFFD/.test(item.text || ""),
    hasMore: medStepAICurrentIndex < medStepAICurrentResults.length - 1
  });
  if (medStepAIConversation.length > 30) medStepAIConversation = medStepAIConversation.slice(-30);
  medStepAIConversationsByLecture[medStepAICurrentLectureId] = medStepAIConversation.slice();
  medStepAIRenderConversation();
  medStepAISaveConversation();
}

function medStepAIClassifyRequest(question) {
  const value = String(question || "").trim();
  const normalized = value.normalize("NFKC").toLocaleLowerCase("ar")
    .replace(/[إأآٱ]/g, "ا").replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـ]/g, "");
  const tasks = [];
  const add = (name, pattern) => { if (pattern.test(normalized)) tasks.push(name); };
  add("summarize", /(?:لخص|تلخيص|ملخص|خلاصه|اختصر|موجز)/);
  add("explain", /(?:اشرح|شرح|فسر|وضح|بسط|تبسيط|ما معنى|ماذا يعني)/);
  add("compare", /(?:قارن|مقارنه|الفرق بين|ما الفرق)/);
  add("extract", /(?:استخرج|استخراج|المصطلحات|مصطلحات|المعلومات المستخرجه|حدد|اذكر|عدد)/);
  add("organize", /(?:رتب|نظم|نسق|اعادة تنظيم|اعاده تنظيم|تنظيم|اجعل.*مرتب)/);
  // A plain summary is one task. Do not split it into extraction/organization
  // just because the student asks for key points or a well-organized answer.
  if (tasks.includes("summarize")) {
    const asksForAnotherTask = /(?:و|ثم|بالاضافه الى|كذلك)\s*(?:استخرج|استخراج|حدد|اذكر|عدد|رتب|نظم|نسق|قارن|اشرح|ترجم|انشئ|اعمل|ضع)(?:\s|$)/.test(normalized);
    if (!asksForAnotherTask) {
      tasks.splice(0, tasks.length, "summarize");
    }
  }
  add("questions", /(?:اسئله|اختبار|اختيار من متعدد|mcq|صح وخطا|صواب وخطا)/);
  add("rewrite", /(?:اعد صياغه|اعاده صياغه|حسن الصياغه)/);
  add("translate", /(?:ترجم|ترجمه)/);
  // Formatting-only instructions should not become a separate content task.
  if (/(?:رتب|نظم|نسق)\s+(?:الاجابه|النتيجه)\s+بعناوين(?:\s+واضحه)?/.test(normalized)) {
    const formattingIndex = tasks.indexOf("organize");
    if (formattingIndex >= 0) tasks.splice(formattingIndex, 1);
  }
  const pageRange = window.MedStepAIEngine?.parsePageRange?.(value) || null;
  const reindex = /(?:اعد\s+فهرس(?:ه|ة)?|اعاده\s+فهرس(?:ه|ة)?|قم\s+ب(?:اعاده\s+)?فهرس(?:ه|ة)?|فهرس(?:ه|ة)?\s+من\s+جديد)/.test(normalized);
  const organize = tasks.includes("organize");
  const explicitPageSelection = /(?:الصفحه|صفحه|الصفحات|صفحات)\s*(?:رقم\s*)?(?:\d+|الاولى|الاول|الثانيه|الثاني|الثالثه|الثالث|الرابعه|الرابع|الاخيره|المحدده|المعينه)/.test(normalized);
  const targetedScope = /(?:الفقره|المقطع|الجزء|هذا النص|النص التالي|الموضوع|موضوع|المصطلح|مصطلح|التعريف|تعريف|الفصل|الباب|المحاضره\s+(?:عن|حول))/.test(normalized) || explicitPageSelection;
  const wholeLecture = /(?:المحاضره(?:\s+(?:المحدده|المعينه))?\s*(?:كلها|كامله|بالكامل)|كامل المحاضره|كل المحاضره|من اولها لاخرها|من البدايه للنهايه|كامل المحتوى)/.test(normalized) ||
    (/(?:المحاضره|محاضره)/.test(normalized) && !targetedScope);
  const cleanedTopic = value
    .replace(/^(?:من فضلك\s*)?(?:رتب|نظم|نسق|اعادة تنظيم|إعادة تنظيم|نظم لي|رتب لي|رتبلي|نظملي)\s*/i, "")
    .replace(/(?:المحاضرة|المحاضره)\s*(?:كاملة|كامله|كلها|بالكامل)/gi, "")
    .replace(/(?:الفقرة|المقطع|الجزء)\s*(?:المتعلقة|المتعلق|عن|حول|بخصوص)?\s*/gi, "")
    .replace(/^(?:المتعلقة بـ|المتعلق بـ|الخاصة بـ|الخاص بـ|عن|حول|بخصوص)\s*/i, "")
    .replace(/^ب(?=ال)/, "")
    .replace(/[؟?!،,:؛.]+$/g, "")
    .trim();
  const scope = wholeLecture ? "whole_lecture" : pageRange ? "page_range" : targetedScope ? "selected_text" : "request";
  return { tasks: tasks.length ? Array.from(new Set(tasks)) : (pageRange ? ["extract"] : ["answer"]), organize: organize, wholeLecture: wholeLecture, scope: scope, topic: cleanedTopic, pageRange: pageRange, reindex: reindex };
}

async function medStepAIAddAssistantMessage(message, timing = null) {
  medStepAIConversation.push(Object.assign({ role: "assistant", savedAt: new Date().toISOString() }, message));
  if (medStepAIConversation.length > 30) medStepAIConversation = medStepAIConversation.slice(-30);
  medStepAIConversationsByLecture[medStepAICurrentLectureId] = medStepAIConversation.slice();
  const renderStartedAt = timing ? medStepAINow() : 0;
  medStepAIRenderConversation();
  if (timing) timing.renderMs += medStepAINow() - renderStartedAt;
  const persistStartedAt = timing ? medStepAINow() : 0;
  await medStepAISaveConversation();
  if (timing) timing.persistMs += medStepAINow() - persistStartedAt;
}

function medStepAISetThinkingState(label) {
  const status = document.getElementById("medstepAIThinkingStatus");
  if (!status) return;
  const text = status.querySelector(".medstep-ai-thinking-label");
  if (text) text.textContent = label || "";
  status.hidden = !label;
  status.classList.toggle("is-active", Boolean(label));
}

function medStepAISplitLongText(value, maxChars) {
  const source = String(value || "");
  const parts = [];
  let start = 0;
  while (start < source.length) {
    let end = Math.min(source.length, start + maxChars);
    if (end < source.length) {
      const newline = source.lastIndexOf("\n", end);
      const space = source.lastIndexOf(" ", end);
      const boundary = Math.max(newline, space);
      if (boundary > start + Math.floor(maxChars * 0.55)) end = boundary + 1;
    }
    parts.push(source.slice(start, end));
    start = end;
  }
  return parts;
}

function medStepAIBuildLectureSummaryChunks(lecture, pages, maxChars = 8500) {
  const units = [];
  (Array.isArray(pages) ? pages : []).forEach(page => {
    const pageNumber = Math.max(1, Number(page.pageNumber) || 1);
    const pageText = String(page.text || "").trim();
    if (!pageText) return;
    medStepAISplitLongText(pageText, Math.max(1000, maxChars - 80)).forEach((part, partIndex) => {
      units.push({
        pageNumber,
        partIndex: partIndex + 1,
        text: "— الصفحة " + pageNumber + " —\n" + part.trim()
      });
    });
  });
  const chunks = [];
  let current = [];
  let currentLength = 0;
  function flush() {
    if (!current.length) return;
    const pageNumbers = Array.from(new Set(current.map(item => item.pageNumber)));
    chunks.push({
      index: chunks.length + 1,
      pages: pageNumbers,
      text: "المحاضرة: " + String(lecture?.name || "محاضرة بلا عنوان") + "\n" +
        current.map(item => item.text).join("\n\n")
    });
    current = [];
    currentLength = 0;
  }
  units.forEach(unit => {
    const addition = unit.text.length + (current.length ? 2 : 0);
    if (current.length && currentLength + addition > maxChars) flush();
    current.push(unit);
    currentLength += unit.text.length + (current.length > 1 ? 2 : 0);
  });
  flush();
  return chunks;
}

const MEDSTEP_AI_QUOTA_COOLDOWN_KEY = "medstepAIWorkersQuotaUntil";

function medStepAIIsQuotaError(error) {
  return /4006|daily free allocation|free allocation.*neurons|quota.*exhausted|neurons.*exhausted/i
    .test(String(error?.message || error || ""));
}

function medStepAIQuotaUntil() {
  try {
    const stored = Number(localStorage.getItem(MEDSTEP_AI_QUOTA_COOLDOWN_KEY) || 0);
    if (stored > Date.now()) return stored;
    if (stored) localStorage.removeItem(MEDSTEP_AI_QUOTA_COOLDOWN_KEY);
  } catch (error) {}
  return 0;
}

function medStepAIStartQuotaCooldown() {
  const nextUtcMidnight = new Date();
  nextUtcMidnight.setUTCHours(24, 0, 0, 0);
  const until = nextUtcMidnight.getTime();
  try { localStorage.setItem(MEDSTEP_AI_QUOTA_COOLDOWN_KEY, String(until)); } catch (error) {}
  return until;
}

function medStepAIQuotaNotice(until = medStepAIQuotaUntil()) {
  const remainingMs = Math.max(0, until - Date.now());
  const totalMinutes = Math.ceil(remainingMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const formatArabicTime = (value, singular, dual, plural, many) => {
    if (value === 1) return singular;
    if (value === 2) return dual;
    if (value >= 3 && value <= 10) return value + " " + plural;
    return value + " " + many;
  };
  const parts = [];
  if (hours) parts.push(formatArabicTime(hours, "ساعة واحدة", "ساعتان", "ساعات", "ساعة"));
  if (minutes) parts.push(formatArabicTime(minutes, "دقيقة واحدة", "دقيقتان", "دقائق", "دقيقة"));
  const remaining = parts.join(" و") || "أقل من دقيقة";
  return [
    "انتهت الحصة المجانية اليومية لنُوى.",
    "توقفت الردود الآلية مؤقتاً.",
    "تتجدد الحصة خلال: " + remaining + ".",
    "يمكنك المحاولة مجدداً بعدها."
  ].join("\n");
}

async function medStepAICallAssistant(question, context, subject = "", options = {}) {
  const history = Array.isArray(options.history) ? options.history : [];
  const controllerSignal = options.signal || null;
  const timing = options.timing || null;
  const maxAttempts = Math.max(1, Math.min(2, Number(options.maxAttempts) || 2));
  let lastError = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (controllerSignal?.aborted) throw new DOMException("تم إلغاء الطلب بعد تغيير المحادثة.", "AbortError");
    const controller = new AbortController();
    let timedOut = false;
    const abortFromOwner = () => controller.abort();
    controllerSignal?.addEventListener("abort", abortFromOwner, { once: true });
    const timeoutMs = Math.max(15000, Math.min(90000, Number(options.timeoutMs) || 45000));
    const timeoutId = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const startedAt = medStepAINow();
    if (timing) timing.modelCalls += 1;

    try {
      const response = await fetch(MEDSTEP_AI_ASSISTANT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(medStepAIBuildBoundedAssistantPayload(question, context, subject, history, options))
      });
      let data;
      try { data = await response.json(); }
      catch (error) {
        if (controller.signal.aborted) throw error;
      }
      const answer = typeof data?.answer === "string" ? data.answer.trim() : "";
      if (!response.ok || data?.success === false || !answer) {
        const error = new Error(data?.error || "وصل رد غير مكتمل من خدمة المساعد.");
        error.status = response.status;
        throw error;
      }
      return answer;
    } catch (error) {
      lastError = timedOut
        ? new Error("استغرق الطلب وقتاً أطول من المتوقع. حاول تقسيم المطلوب أو إعادة المحاولة.")
        : error;
      if (medStepAIIsQuotaError(lastError)) throw lastError;
      const retryable = !timedOut && !controllerSignal?.aborted && attempt + 1 < maxAttempts &&
        (error?.name === "TypeError" || [500, 502, 503, 504].includes(Number(error?.status)));
      if (!retryable) throw lastError;
    } finally {
      clearTimeout(timeoutId);
      controllerSignal?.removeEventListener("abort", abortFromOwner);
      if (timing) timing.workerMs += medStepAINow() - startedAt;
    }
    await new Promise(resolve => setTimeout(resolve, 650));
  }
  throw lastError || new Error("تعذّر الحصول على إجابة من المساعد.");
}

// Execute compound study requests as small, ordered model calls. Completed stages
// are retained in the returned answer if a later stage fails.
function medStepAINormalizeTaskText(value) {
  return String(value || "").normalize("NFKC").toLocaleLowerCase("ar")
    .replace(/[إأآٱ]/g, "ا").replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـ]/g, "").replace(/[٠-٩]/g, digit => "٠١٢٣٤٥٦٧٨٩".indexOf(digit));
}

function medStepAIGetTaskDirective(question, task, patterns) {
  const source = String(question || "");
  const normalized = medStepAINormalizeTaskText(source);
  const match = patterns[task]?.exec(normalized);
  if (!match) return "";
  const index = match.index;
  const separators = /[،,؛;.\n]|(?:ثم|وبعدها|بعدها|بعد ذلك)/g;
  let start = 0;
  let separator;
  while ((separator = separators.exec(normalized)) && separator.index < index) {
    start = separator.index + separator[0].length;
  }
  let end = normalized.length;
  separators.lastIndex = index + match[0].length;
  separator = separators.exec(normalized);
  if (separator) end = separator.index;
  return source.slice(start, end).trim().replace(/^(?:ثم|وبعدها|بعدها|بعد ذلك)\s*/u, "").trim();
}

function medStepAIRequestedTaskCount(question, task) {
  const normalized = medStepAINormalizeTaskText(question);
  const pattern = task === "extract"
    ? /(\d{1,2})\s*(?:مصطلح|مصطلحات|نقطه|نقاط|معلومه|معلومات)/u
    : task === "questions"
      ? /(\d{1,2})\s*(?:سؤال|اسئله)/u
      : null;
  const match = pattern?.exec(normalized);
  return match ? Math.max(1, Math.min(20, Number(match[1]))) : null;
}

function medStepAIHasExpectedItemCount(value, task, expected) {
  if (!expected) return true;
  const source = String(value || "");
  let matches = [];
  if (task === "extract") {
    matches = source.match(/^\s*(?:[-*•❖✓]|\d{1,2}[.)、])\s+\S/gmu) || [];
  } else if (task === "questions") {
    matches = source.match(/^\s*(?:(?:السؤال|س)\s*(?:الأول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|\d+)|\d+[.)、])\s*[:：.-]?\s*\S/gmu) || [];
  } else {
    return true;
  }
  return matches.length >= expected;
}

function medStepAIDedupeStageText(value, seenBlocks, stageLabel) {
  let text = String(value || "").trim();
  text = text.replace(/^#{1,3}\s+[^\n]+\n+/u, heading => {
    const cleanHeading = heading.replace(/^#+\s*/, "").trim().replace(/[*_]/g, "");
    return cleanHeading.toLocaleLowerCase("ar") === stageLabel.toLocaleLowerCase("ar") ? "" : heading;
  });
  const blocks = text.split(/\n\s*\n/u).map(block => block.trim()).filter(Boolean);
  const unique = [];
  for (const block of blocks) {
    const key = block.normalize("NFKC").toLocaleLowerCase("ar")
      .replace(/[إأآٱ]/g, "ا").replace(/ة/g, "ه")
      .replace(/[\s\p{P}\p{S}]+/gu, "");
    if (!key || seenBlocks.has(key)) continue;
    seenBlocks.add(key);
    unique.push(block);
  }
  return unique.join("\n\n").trim();
}

// Execute each requested task in isolation. A stage receives only its own
// directive and lecture evidence, never the full compound request or prior
// generated answers; this prevents the model from redoing completed sections.
function medStepAITruncateUtf8Bytes(value, maxBytes) {
  const source = String(value || "");
  const encoder = new TextEncoder();
  let output = "";
  let usedBytes = 0;
  for (const character of source) {
    const size = encoder.encode(character).length;
    if (usedBytes + size > maxBytes) break;
    output += character;
    usedBytes += size;
  }
  return output;
}

function medStepAIBuildBoundedAssistantPayload(question, context, subject, history, options = {}) {
  // Bound every field in UTF-8 bytes. The previous implementation only reduced
  // context, allowing history/coverage metadata to push the serialized body over
  // the Worker limit even when the lecture excerpt itself was small.
  const maxPayloadBytes = 22000;
  const encoder = new TextEncoder();
  const truncate = (value, bytes) => medStepAITruncateUtf8Bytes(value, bytes);
  const rawCoverage = options.evidenceCoverage && typeof options.evidenceCoverage === "object"
    ? options.evidenceCoverage : null;
  const evidenceCoverage = rawCoverage ? {
    totalParts: Math.max(0, Math.min(4, Math.floor(Number(rawCoverage.totalParts) || 0))),
    coveredParts: Math.max(0, Math.min(4, Math.floor(Number(rawCoverage.coveredParts) || 0))),
    isComplete: rawCoverage.isComplete === true,
    parts: (Array.isArray(rawCoverage.parts) ? rawCoverage.parts : []).slice(0, 4).map((part, index) => ({
      index: Math.max(1, Math.floor(Number(part?.index) || index + 1)),
      text: truncate(part?.text || "", 120),
      covered: part?.covered === true,
      confidence: ["strong", "weak", "none"].includes(part?.confidence) ? part.confidence : "none",
      evidenceQuality: ["strong", "weak", "missing"].includes(part?.evidenceQuality) ? part.evidenceQuality : "missing",
      evidenceCount: Math.max(0, Math.min(20, Math.floor(Number(part?.evidenceCount) || 0))),
      weakEvidenceCount: Math.max(0, Math.min(20, Math.floor(Number(part?.weakEvidenceCount) || 0))),
      pages: (Array.isArray(part?.pages) ? part.pages : []).slice(0, 4).map(page => Math.max(1, Math.floor(Number(page) || 1))),
      weakPages: (Array.isArray(part?.weakPages) ? part.weakPages : []).slice(0, 4).map(page => Math.max(1, Math.floor(Number(page) || 1)))
    }))
  } : null;

  const payload = {
    question: truncate(question, 5000),
    history: (Array.isArray(history) ? history : []).slice(-4).map(item => ({
      role: item?.role === "assistant" ? "assistant" : "user",
      content: truncate(item?.content || "", 500)
    })).filter(item => item.content),
    // Allow larger Arabic chunks while staying below the Worker request limit.
    context: truncate(context, 17000),
    subject: truncate(subject, 200),
    evidenceCoverage,
    mode: truncate(options.mode || "study", 40),
    page: truncate(options.page || "", 60)
  };

  const sizeOf = () => encoder.encode(JSON.stringify(payload)).length;
  // Keep a 2 KB margin below the Worker-side 24 KB rejection threshold.
  while (sizeOf() > maxPayloadBytes) {
    const contextBytes = encoder.encode(payload.context).length;
    if (contextBytes > 0) {
      payload.context = truncate(payload.context, Math.max(0, contextBytes - 750));
      continue;
    }
    if (payload.history.length) {
      payload.history.shift();
      continue;
    }
    if (payload.evidenceCoverage?.parts?.length) {
      payload.evidenceCoverage.parts.pop();
      continue;
    }
    const questionBytes = encoder.encode(payload.question).length;
    if (questionBytes > 1000) {
      payload.question = truncate(payload.question, Math.max(1000, questionBytes - 500));
      continue;
    }
    if (payload.page) { payload.page = ""; continue; }
    if (payload.subject) { payload.subject = ""; continue; }
    throw new Error("تعذّر تجهيز الطلب ضمن حد الحجم الآمن. اختصر التوجيه وأعد المحاولة.");
  }
  return payload;
}
function medStepAISplitTextByUtf8Bytes(value, maxBytes = 8500) {
  const source = String(value || "");
  if (!source) return [];
  const encoder = new TextEncoder();
  if (encoder.encode(source).length <= maxBytes) return [source];

  const chunks = [];
  let current = "";
  let currentBytes = 0;
  let lastPreferredBreak = -1;

  for (const character of source) {
    const characterBytes = encoder.encode(character).length;
    if (current && currentBytes + characterBytes > maxBytes) {
      let cutAt = lastPreferredBreak > Math.floor(current.length * 0.55)
        ? lastPreferredBreak + 1
        : current.length;
      let piece = current.slice(0, cutAt);
      let remainder = current.slice(cutAt);
      if (encoder.encode(remainder).length + characterBytes > maxBytes) {
        piece = current;
        remainder = "";
      }
      if (piece) chunks.push(piece);
      current = remainder;
      currentBytes = encoder.encode(current).length;
      lastPreferredBreak = -1;
      for (let i = 0; i < current.length; i++) {
        if (/[\n\s]/u.test(current[i])) lastPreferredBreak = i;
      }
    }
    current += character;
    currentBytes += characterBytes;
    if (character === "\n" || /\s/u.test(character)) lastPreferredBreak = current.length - 1;
  }
  if (current) chunks.push(current);
  return chunks;
}

async function medStepAICombineCompoundStageParts(parts, stage, subject, options = {}) {
  let current = parts.slice();
  while (current.length > 1) {
    const next = [];
    for (let index = 0; index < current.length; index += 2) {
      if (options.signal?.aborted) throw new DOMException("تم إلغاء الطلب بعد تغيير المحادثة.", "AbortError");
      const pair = current.slice(index, index + 2);
      if (pair.length === 1) {
        next.push(pair[0]);
        continue;
      }
      const mergeQuestion = [
        "ادمج النتائج الجزئية للمهمة نفسها في نتيجة واحدة متماسكة.",
        "حافظ على كل معلومة فريدة مدعومة بالمقاطع، واحذف التكرار فقط. لا تضف معلومات من خارج النص.",
        "المهمة: " + stage.instruction,
        "لا تنفذ مهاماً أخرى ولا تدّع تغطية ما لم يرد في النتائج."
      ].join("\n\n");
      const merged = await medStepAICallAssistant(mergeQuestion, pair.map((part, partIndex) =>
        "— نتيجة جزئية " + (index + partIndex + 1) + " —\n" + part
      ).join("\n\n"), subject, {
        history: [], signal: options.signal, timing: options.timing, timeoutMs: 90000, maxAttempts: 2,
        mode: options.mode || "study", page: options.page || ""
      });
      next.push(merged);
    }
    current = next;
  }
  return current[0] || "";
}

async function medStepAIExecuteCompoundTasks(question, request, context, subject, options = {}) {
  const stageConfig = {
    summarize: { label: "ملخص الفكرة", instruction: "لخّص الفكرة أو الجزء المحدد فقط من محتوى المحاضرة، دون شرح المهام الأخرى." },
    explain: { label: "شرح الفكرة الرئيسية", instruction: "اشرح الفكرة المحددة فقط بوضوح وبأسلوب تعليمي مبسط." },
    compare: { label: "المقارنة", instruction: "قارن بين العناصر المذكورة في توجيه هذه المرحلة فقط، وبيّن أوجه التشابه والاختلاف." },
    extract: { label: "المصطلحات والمعلومات المستخرجة", instruction: "استخرج المصطلحات أو المعلومات المطلوبة في هذه المرحلة فقط. عرّف كل مصطلح بدقة، ولا تضف أسئلة أو شرحاً عاماً." },
    organize: { label: "تنظيم المحتوى", instruction: "نظّم المحتوى المحدد فقط بعناوين ونقاط مرتبة، دون إعادة توليد محتوى المراحل الأخرى." },
    questions: { label: "أسئلة المراجعة وإجاباتها", instruction: "أنشئ أسئلة المراجعة المطلوبة في هذه المرحلة فقط، مع إجابة نموذجية لكل سؤال." },
    rewrite: { label: "إعادة الصياغة", instruction: "أعد صياغة الجزء المحدد فقط مع الحفاظ على المعنى العلمي." },
    translate: { label: "الترجمة", instruction: "ترجم الجزء المحدد فقط بدقة مع الحفاظ على المصطلحات العلمية." }
  };
  const positionPatterns = {
    summarize: /(?:لخص|تلخيص|ملخص|خلاصه|اختصر|موجز)/u,
    explain: /(?:اشرح|شرح|فسر|وضح|بسط|تبسيط|ما معنى|ماذا يعني)/u,
    compare: /(?:قارن|مقارنه|الفرق بين|ما الفرق)/u,
    extract: /(?:استخرج|حدد|اذكر|عدد|اعطني النقاط|النقاط المهمه|اهم النقاط)/u,
    organize: /(?:رتب|نظم|نسق|اعاده تنظيم|تنظيم|اجعل.*مرتب|بشكل مفهوم|بشكل منظم)/u,
    questions: /(?:اسئله|سؤال|اختبار|اختيار من متعدد|mcq|صح وخطا|صواب وخطا)/u,
    rewrite: /(?:اعد صياغه|اعاده صياغه|حسن الصياغه)/u,
    translate: /(?:ترجم|ترجمه)/u
  };
  const normalizedQuestion = medStepAINormalizeTaskText(question);
  const stages = (Array.isArray(request.tasks) ? request.tasks : [])
    .filter(task => stageConfig[task])
    .map(task => ({
      task,
      ...stageConfig[task],
      position: normalizedQuestion.search(positionPatterns[task] || /$^/u),
      directive: medStepAIGetTaskDirective(question, task, positionPatterns),
      requestedCount: medStepAIRequestedTaskCount(question, task)
    }))
    .sort((a, b) => a.position - b.position);
  const sections = [];
  const seenBlocks = new Set();
  const pageNumbersIn = value => Array.from(new Set(
    Array.from(String(value || "").matchAll(/— الصفحة\s+(\d+)\s+—/gu), match => Number(match[1]))
      .filter(number => Number.isInteger(number) && number > 0)
  )).sort((a, b) => a - b);
  const processedPageSet = new Set();
  const failedPageSet = new Set();
  const executionCoverage = {
    requestedPages: pageNumbersIn(context),
    totalParts: 0,
    completedParts: 0,
    failedParts: 0,
    mergeCompleted: false
  };

  for (let index = 0; index < stages.length; index++) {
    if (options.signal?.aborted) throw new DOMException("تم إلغاء الطلب بعد تغيير المحادثة.", "AbortError");
    const stage = stages[index];
    medStepAISetThinkingState("ينفّذ " + stage.label + " (" + (index + 1) + "/" + stages.length + ")");
    const countInstruction = stage.requestedCount
      ? "العدد المطلوب بدقة: " + stage.requestedCount + ". أخرج هذا العدد فقط، ورتّب العناصر ترقيمياً من 1 إلى " + stage.requestedCount + "."
      : "";
    const stageQuestion = [
      "أنت تنفّذ الآن مهمة واحدة مستقلة من طلب متعدد المراحل.",
      "المهمة الوحيدة المسموح بتنفيذها: " + stage.instruction,
      stage.directive ? "توجيه الطالب الخاص بهذه المهمة: " + stage.directive : "",
      countInstruction,
      "استخدم نص المحاضرة المرفق دليلاً. لا تعِد شرح الفكرة الرئيسية أو أي قسم آخر إلا إذا كان ذلك هو المطلوب في هذه المرحلة.",
      "عند توفر أرقام صفحات في السياق، اربط كل معلومة برقم صفحتها. قد يحتوي المقطع على متابعة لصفحة سابقة؛ لا تفصلها عن رقم الصفحة المرفق بها.",
      "في المعلومات الطبية، تجنب الأحكام المطلقة والتعميمات غير المدعومة، وميّز بين الحقائق العلمية وتفاصيل البروتوكول أو اختلاف المراجع.",
      "أعد محتوى هذه المهمة فقط، دون مقدمة أو خاتمة أو عناوين لأقسام أخرى. لا تذكر أنك تنفذ مراحل."
    ].filter(Boolean).join("\n\n");

    try {
      // Keep each UTF-8 request comfortably below the Worker body limit.
      // Long Arabic contexts are split by bytes, not JavaScript character count.
      const contextParts = window.MedStepAIEngine?.splitLectureContextByPages
        ? window.MedStepAIEngine.splitLectureContextByPages(context, 8500)
        : medStepAISplitTextByUtf8Bytes(context, 8500);
      let result;
      executionCoverage.totalParts = Math.max(executionCoverage.totalParts, contextParts.length);
      if (contextParts.length <= 1) {
        const partPages = pageNumbersIn(contextParts[0] || "");
        try {
          result = await medStepAICallAssistant(stageQuestion, contextParts[0] || "", subject, {
            history: [],
            evidenceCoverage: options.evidenceCoverage || null,
            mode: options.mode || "study",
            page: options.page || "",
            signal: options.signal,
            timing: options.timing,
            timeoutMs: 90000,
            maxAttempts: 2
          });
          partPages.forEach(page => processedPageSet.add(page));
          executionCoverage.completedParts++;
          executionCoverage.mergeCompleted = true;
        } catch (error) {
          partPages.forEach(page => failedPageSet.add(page));
          executionCoverage.failedParts++;
          throw error;
        }
      } else {
        const partialResults = [];
        for (let batchStart = 0; batchStart < contextParts.length; batchStart += 2) {
          if (options.signal?.aborted) throw new DOMException("تم إلغاء الطلب بعد تغيير المحادثة.", "AbortError");
          const batchIndices = [batchStart, batchStart + 1].filter(index => index < contextParts.length);
          medStepAISetThinkingState("يعالج " + stage.label + " · المقاطع " +
            (batchStart + 1) + "–" + (batchStart + batchIndices.length) + " من " + contextParts.length);
          const batchResults = await Promise.all(batchIndices.map(async partIndex => {
            const partialQuestion = [
              stageQuestion,
              "هذا مقطع " + (partIndex + 1) + " من " + contextParts.length + " من سياق المحاضرة.",
              "استخرج ما يخص هذه المهمة من هذا المقطع فقط، ولا تفترض أنه يمثل المحاضرة كاملة. لا تلتزم بعدد العناصر النهائي في هذا الاستخراج الجزئي."
            ].join("\n\n");
            try {
              const text = await medStepAICallAssistant(partialQuestion, contextParts[partIndex], subject, {
                history: [], mode: options.mode || "study", page: options.page || "",
                signal: options.signal, timing: options.timing, timeoutMs: 90000, maxAttempts: 2
              });
              return { ok: true, text, pages: pageNumbersIn(contextParts[partIndex]) };
            } catch (error) {
              return { ok: false, error, pages: pageNumbersIn(contextParts[partIndex]) };
            }
          }));
          batchResults.forEach(item => {
            if (item.ok) {
              partialResults.push(item.text);
              item.pages.forEach(page => processedPageSet.add(page));
              executionCoverage.completedParts++;
            } else {
              item.pages.forEach(page => failedPageSet.add(page));
              executionCoverage.failedParts++;
            }
          });
          const failed = batchResults.find(item => !item.ok);
          if (failed) throw failed.error;
        }
        const mergedParts = await medStepAICombineCompoundStageParts(partialResults, stage, subject, options);
        const finalStageQuestion = [
          stageQuestion,
          "هذه نتائج مرحلية مستخرجة من جميع مقاطع السياق. أخرج الآن النتيجة النهائية الموحدة للمهمة، مع إزالة التكرار والتحقق من العدد المطلوب إن وُجد."
        ].join("\n\n");
        result = await medStepAICallAssistant(finalStageQuestion, mergedParts, subject, {
          history: [], evidenceCoverage: options.evidenceCoverage || null,
          mode: options.mode || "study", page: options.page || "",
          signal: options.signal, timing: options.timing, timeoutMs: 90000, maxAttempts: 2
        });
        executionCoverage.mergeCompleted = true;
      }
      if (!medStepAIHasExpectedItemCount(result, stage.task, stage.requestedCount)) {
        throw new Error("لم يُنتج العدد المطلوب كاملاً في مرحلة «" + stage.label + "».");
      }
      const uniqueText = medStepAIDedupeStageText(result, seenBlocks, stage.label);
      if (!uniqueText) throw new Error("لم تنتج هذه المرحلة محتوى جديداً قابلاً للعرض.");
      sections.push("## " + stage.label + "\n\n" + uniqueText);
    } catch (error) {
      if (options.signal?.aborted) throw error;
      const partial = sections.join("\n\n");
      const detail = String(error?.message || "").trim().slice(0, 220);
      return {
        answer: (partial ? partial + "\n\n" : "") +
          "**لم يكتمل الطلب بالكامل:** تعذّر تنفيذ مرحلة «" + stage.label +
          "» بعد محاولتين. احتفظت نُوى بنتائج المراحل المكتملة.\n\n" +
          (detail ? "_سبب التعذّر: " + detail.replace(/[<>]/g, "") + "_\n\n" : "") +
          "يمكنك إعادة هذه المرحلة وحدها.",
        completed: sections.length,
        total: stages.length,
        complete: false,
        failedTask: stage.task,
        error: detail,
        coverage: {
          requestedPages: executionCoverage.requestedPages,
          processedPages: Array.from(processedPageSet).filter(page => !failedPageSet.has(page)).sort((a, b) => a - b),
          failedPages: Array.from(failedPageSet).sort((a, b) => a - b),
          totalParts: executionCoverage.totalParts,
          completedParts: executionCoverage.completedParts,
          failedParts: executionCoverage.failedParts,
          mergeCompleted: executionCoverage.mergeCompleted
        }
      };
    }
  }

  return {
    answer: sections.join("\n\n"),
    completed: sections.length,
    total: stages.length,
    complete: sections.length === stages.length,
    coverage: {
      requestedPages: executionCoverage.requestedPages,
      processedPages: Array.from(processedPageSet).filter(page => !failedPageSet.has(page)).sort((a, b) => a - b),
      failedPages: Array.from(failedPageSet).sort((a, b) => a - b),
      totalParts: executionCoverage.totalParts,
      completedParts: executionCoverage.completedParts,
      failedParts: executionCoverage.failedParts,
      mergeCompleted: executionCoverage.mergeCompleted
    }
  };
}
function medStepAIBuildNoteBatches(notes, maxChars = 8500) {
  const batches = [];
  let current = [];
  let length = 0;
  (Array.isArray(notes) ? notes : []).forEach((note, index) => {
    const pieces = medStepAISplitLongText(String(note || ""), maxChars - 100);
    pieces.forEach((piece, partIndex) => {
      const labeled = pieces.length > 1
        ? "ملاحظات ممتدة " + (index + 1) + "، جزء " + (partIndex + 1) + ":\n" + piece
        : piece;
      if (current.length && length + labeled.length + 2 > maxChars) {
        batches.push(current.join("\n\n"));
        current = [];
        length = 0;
      }
      current.push(labeled);
      length += labeled.length + 2;
    });
  });
  if (current.length) batches.push(current.join("\n\n"));
  return batches;
}

// Keep successful lecture-summary chunks in this browser so a later attempt
// can resume without paying the inference cost for already completed parts.
const MEDSTEP_SUMMARY_CACHE_KEY = "medstep_summary_chunk_cache_v1";
const MEDSTEP_SUMMARY_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const MEDSTEP_SUMMARY_CACHE_MAX_ENTRIES = 80;
const MEDSTEP_SUMMARY_CACHE_MAX_BYTES = 450000;

function medStepAISummaryCacheHash(value) {
  const source = String(value || "");
  let hash = 2166136261;
  for (let index = 0; index < source.length; index++) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function medStepAIReadSummaryChunkCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(MEDSTEP_SUMMARY_CACHE_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (error) {
    return {};
  }
}

function medStepAIGetCachedSummaryChunk(cacheKey) {
  const cache = medStepAIReadSummaryChunkCache();
  const entry = cache[cacheKey];
  if (!entry || typeof entry.text !== "string" || !entry.text.trim()) return "";
  if (!Number.isFinite(Number(entry.updatedAt)) || Date.now() - Number(entry.updatedAt) > MEDSTEP_SUMMARY_CACHE_TTL) {
    delete cache[cacheKey];
    try { localStorage.setItem(MEDSTEP_SUMMARY_CACHE_KEY, JSON.stringify(cache)); } catch (error) {}
    return "";
  }
  return entry.text;
}

function medStepAISaveSummaryChunk(cacheKey, value) {
  const text = String(value || "").trim();
  if (!text) return false;
  try {
    const cache = medStepAIReadSummaryChunkCache();
    cache[cacheKey] = { text, updatedAt: Date.now() };
    const entries = Object.entries(cache)
      .filter(([, entry]) => entry && typeof entry.text === "string" &&
        Number.isFinite(Number(entry.updatedAt)) &&
        Date.now() - Number(entry.updatedAt) <= MEDSTEP_SUMMARY_CACHE_TTL)
      .sort((a, b) => Number(b[1].updatedAt) - Number(a[1].updatedAt))
      .slice(0, MEDSTEP_SUMMARY_CACHE_MAX_ENTRIES);
    let serialized = JSON.stringify(Object.fromEntries(entries));
    while (serialized.length > MEDSTEP_SUMMARY_CACHE_MAX_BYTES && entries.length > 1) {
      entries.pop();
      serialized = JSON.stringify(Object.fromEntries(entries));
    }
    localStorage.setItem(MEDSTEP_SUMMARY_CACHE_KEY, serialized);
    return true;
  } catch (error) {
    // Cache is an optimization only; summary generation must still work if
    // browser storage is disabled or full.
    return false;
  }
}

function medStepAIValidateSummaryCoverage(chunks, notes, failures) {
  const expected = Array.isArray(chunks) ? chunks.length : 0;
  const accounted = new Map();
  const issues = [];
  (Array.isArray(notes) ? notes : []).forEach(note => {
    const index = Number(note?.chunkIndex);
    if (!Number.isInteger(index) || index < 0 || index >= expected) {
      issues.push("نتيجة جزء تحمل رقماً غير صالح.");
      return;
    }
    if (!String(note?.text || "").trim()) issues.push("نتيجة الجزء " + (index + 1) + " فارغة.");
    if (accounted.has(index)) issues.push("الجزء " + (index + 1) + " مسجل أكثر من مرة.");
    accounted.set(index, "completed");
  });
  (Array.isArray(failures) ? failures : []).forEach(failure => {
    const index = Number(failure?.chunkIndex);
    if (!Number.isInteger(index) || index < 0 || index >= expected) {
      issues.push("سجل فشل جزء يحمل رقماً غير صالح.");
      return;
    }
    if (accounted.has(index)) issues.push("الجزء " + (index + 1) + " مسجل كناجح وفاشل معاً أو مكرر.");
    accounted.set(index, "failed");
  });
  const missing = [];
  for (let index = 0; index < expected; index++) {
    if (!accounted.has(index)) missing.push(index + 1);
  }
  if (missing.length) issues.push("أجزاء بلا نتيجة تنفيذ: " + missing.join("، ") + ".");
  return {
    valid: issues.length === 0 && accounted.size === expected,
    expected,
    completed: (Array.isArray(notes) ? notes : []).length,
    failed: (Array.isArray(failures) ? failures : []).length,
    missing,
    issues
  };
}

async function medStepAIGenerateFullLectureAnswer(question, sources, subject, timing, isCurrent, signal) {
  const stillCurrent = typeof isCurrent === "function" ? isCurrent : () => !signal?.aborted;
  const chunks = [];
  const totalPages = sources.reduce((sum, source) => sum + (Number(source.pageCount) || 0), 0);
  sources.forEach(source => {
    medStepAIBuildLectureSummaryChunks(source, source.pages, 5200).forEach(chunk => {
      chunks.push({
        ...chunk,
        index: chunks.length + 1,
        lectureName: source.name || "محاضرة بلا عنوان",
        subject: source.subject || subject || ""
      });
    });
  });
  if (!chunks.length) throw new Error("لم أعثر على صفحات مفهرسة تحتوي نصاً قابلاً للتلخيص.");

  const textPageCount = sources.reduce((sum, source) =>
    sum + (Array.isArray(source.pages) ? source.pages.filter(page => String(page.text || "").trim()).length : 0), 0);
  const normalizedQuestion = medStepAINormalizeTaskText(question).replace(/[٠-٩]/g, digit => "٠١٢٣٤٥٦٧٨٩".indexOf(digit));
  const requestedPageMatch = /(?:الى|إلى|بحدود|حوالي)?\s*(\d{1,3})\s*(?:صفحه|صفحات)/u.exec(normalizedQuestion);
  const requestedSummaryPages = requestedPageMatch ? Math.max(1, Math.min(100, Number(requestedPageMatch[1]))) : null;
  const totalSourceChars = chunks.reduce((sum, chunk) => sum + chunk.text.length, 0);
  const allEmptyPages = sources.flatMap(source =>
    (Array.isArray(source.emptyPages) ? source.emptyPages : []).map(pageNumber => ({
      lectureName: source.name || "محاضرة بلا عنوان",
      pageNumber
    }))
  );

  // A single chunk already fits the request budget. Summarize the original
  // lecture text directly instead of summarizing notes and then summarizing
  // those notes again, which can silently drop small but important facts.
  if (chunks.length === 1) {
    if (!stillCurrent()) throw new DOMException("تم إلغاء التلخيص بعد تغيير المحادثة.", "AbortError");
    medStepAISetThinkingState("يلخص المحاضرة مباشرة من النص الأصلي");
    const directQuestion = [
      "هذا هو النص الأصلي الكامل المتاح للمحاضرة ضمن مقطع واحد. أنشئ الإجابة النهائية مباشرة من النص الأصلي، ولا تنشئ ملخصاً مرحلياً ثم تعيد تلخيصه.",
      "اقرأ جميع الصفحات الواردة في السياق من أولها إلى آخرها قبل الصياغة. حافظ على كل معلومة علمية فريدة ومهمة، ولا تجعل الاختصار سبباً في إسقاط التفاصيل.",
      "قواعد اكتمال إلزامية: احتفظ بجميع عناصر القوائم والتعدادات والأمثلة وأسماء المواد والمركبات والصيغ والأرقام والنسب والاستثناءات والعبارات التي تحدد شرطاً أو قيداً مثل (فقط/وحيد/باستثناء). لا تدمج عدة عناصر متميزة في عبارة عامة، ولا تحذف وظيفة أو استخداماً مذكوراً في المصدر.",
      "رتّب المحتوى في ملخص واحد واضح، واحذف التكرار الحقيقي فقط. أرفق رقم الصفحة بكل عنوان أو مجموعة معلومات بحسب موضعها في النص. لا تخترع صفحات أو معلومات، ولا تضف تصحيحاً علمياً بصمت؛ إذا وجدت عبارة علمية مشكوكاً فيها فانقلها بوصفها ما ورد في المحاضرة ثم ضع تنبيهاً منفصلاً وموجزاً.",
      requestedSummaryPages ? "الحجم النهائي المطلوب للمحاضرة كلها نحو " + requestedSummaryPages + " صفحة، وليس لكل جزء. اضغط المحتوى بما يتناسب مع هذا الحجم مع الحفاظ على المعلومات الأساسية." : "",
      "إذا كانت هناك صفحات بلا نص مستخرج، صرّح بذلك بوضوح ولا توحِ بأن التغطية كاملة.",
      "طلب الطالب الأصلي: " + question
    ].join("\n\n");
    const missingPageNote = allEmptyPages.length
      ? "\n\nتنبيه تغطية: لم يتوفر نص مستخرج من " + allEmptyPages.map(item => item.lectureName + "، صفحة " + item.pageNumber).join("؛ ") + "."
      : "";
    const directCacheKey = medStepAISummaryCacheHash(JSON.stringify({
      version: 1,
      mode: "direct",
      question,
      subject: chunks[0].subject || subject || "",
      lectureName: chunks[0].lectureName,
      text: chunks[0].text + missingPageNote
    }));
    let answer = medStepAIGetCachedSummaryChunk(directCacheKey);
    if (!answer) {
      answer = await medStepAICallAssistant(directQuestion, chunks[0].text + missingPageNote, chunks[0].subject || subject, { timing, signal });
      if (!stillCurrent()) throw new DOMException("تم إلغاء التلخيص بعد تغيير المحادثة.", "AbortError");
      medStepAISaveSummaryChunk(directCacheKey, answer);
    }
    if (!String(answer || "").trim()) {
      throw new Error("لم يُنتج التلخيص المباشر محتوى صالحاً؛ لم أعرض نتيجة فارغة.");
    }
    const directCoverage = medStepAIValidateSummaryCoverage(chunks, [{ chunkIndex: 0, text: answer }], []);
    if (!directCoverage.valid) {
      throw new Error("تعذّر التحقق من اكتمال التلخيص المباشر: " + directCoverage.issues.join(" "));
    }
    if (!stillCurrent()) throw new DOMException("تم إلغاء التلخيص بعد تغيير المحادثة.", "AbortError");
    return {
      answer: answer + (allEmptyPages.length
        ? "\n\n**ملاحظة التغطية:** لم يتوفر نص مستخرج من " + allEmptyPages.map(item => "الصفحة " + item.pageNumber).join("، ") + "؛ لذلك لا يغطي الملخص هذه الصفحات."
        : ""),
      pageCount: totalPages,
      textPageCount,
      chunkCount: chunks.length + allEmptyPages.length,
      completedChunks: 1,
      failedChunks: allEmptyPages.length
    };
  }

  const notes = [];
  const failures = [];
  let completedChunks = 0;
  const pagesWithoutText = sources.flatMap(source =>
    (Array.isArray(source.emptyPages) ? source.emptyPages : []).map(pageNumber => ({
      lectureName: source.name || "محاضرة بلا عنوان",
      pageNumber
    }))
  );
  for (let batchStart = 0; batchStart < chunks.length; batchStart += 1) {
    if (!stillCurrent()) throw new DOMException("تم إلغاء التلخيص بعد تغيير المحادثة.", "AbortError");
    const batch = chunks.slice(batchStart, batchStart + 1);
    const first = batchStart + 1;
    const last = batchStart + batch.length;
    medStepAISetThinkingState(batch.length > 1
      ? "يعالج الأجزاء " + first + "–" + last + " من " + chunks.length
      : "يعالج الجزء " + first + " من " + chunks.length);
    const results = await Promise.all(batch.map(async chunk => {
      const cacheKey = medStepAISummaryCacheHash(JSON.stringify({
        version: 1,
        mode: "chunk",
        question,
        subject: chunk.subject || subject || "",
        lectureName: chunk.lectureName,
        text: chunk.text
      }));
      const cachedNote = medStepAIGetCachedSummaryChunk(cacheKey);
      if (cachedNote) {
        return { note: "المحاضرة: " + chunk.lectureName + " · الصفحات: " + chunk.pages.join("، ") + "\n" + cachedNote, cached: true, chunkIndex: chunk.index - 1 };
      }
      try {
        const partQuestion = [
          "هذه معالجة مرحلية لجزء محدد من محاضرة، وليست المحاضرة كاملة.",
          "نفّذ المهمة المطلوبة على هذا الجزء فقط. إذا كان الطلب تلخيصاً أو تبسيطاً، فاكتب ملاحظات مركزة وواضحة لهذا الجزء بلغة أسهل، دون إنشاء أقسام مستقلة للاستخراج أو التنظيم.",
          requestedSummaryPages ? "الحجم النهائي المطلوب للمحاضرة كلها نحو " + requestedSummaryPages + " صفحة. حصة هذا الجزء من الحجم النهائي تقارب " + Math.max(0.2, requestedSummaryPages * chunk.text.length / Math.max(1, totalSourceChars)).toFixed(1) + " صفحة؛ اختصر هذا الجزء بما يتناسب مع حصته ولا تتعامل معه كأنه ملخص مستقل بالحجم الكامل." : "",
          "احتفظ بالتعاريف والآليات والأسباب والنتائج والاستثناءات والأرقام والمصطلحات المهمة، ولا تضف معلومة من خارج النص. أخرج نتيجة واحدة منظمة ومكثفة مع أرقام الصفحات، ولا تدّع أن هذا الجزء يمثل المحاضرة كلها.",
          "مراجعة اكتمال إلزامية قبل الإخراج: لا تحذف أي عنصر من تعداد أو قائمة، ولا تدمج أمثلة متعددة في مثال واحد، واحتفظ بكل اسم مادة أو مركب أو صيغة أو رقم أو نسبة أو شرط أو استثناء أو وظيفة أو استخدام. لا تختصر عبارة دقيقة مثل (المصدر الوحيد للكربون) إلى عبارة أعم مثل (مصدر للكربون). إذا كان النص قصيراً ففضّل التغطية الكاملة على الاختصار الشديد.",
          "طلب الطالب الأصلي: " + question
        ].join("\n\n");
        const answer = await medStepAICallAssistant(partQuestion, chunk.text, chunk.subject || subject, { timing, signal, timeoutMs: 90000, maxAttempts: 2 });
        if (!stillCurrent()) throw new DOMException("تم إلغاء التلخيص بعد تغيير المحادثة.", "AbortError");
        medStepAISaveSummaryChunk(cacheKey, answer);
        return {
          note: "المحاضرة: " + chunk.lectureName + " · الصفحات: " + chunk.pages.join("، ") + "\n" + answer,
          cached: false,
          chunkIndex: chunk.index - 1
        };
      } catch (error) {
        if (!stillCurrent() || signal?.aborted || medStepAIIsQuotaError(error)) throw error;
        return {
          failure: { chunkIndex: chunk.index - 1, lectureName: chunk.lectureName, pages: chunk.pages, error: String(error?.message || "تعذّر معالجة الجزء").slice(0, 180) }
        };
      }
    }));
    results.forEach(result => {
      if (result.note) notes.push({ chunkIndex: result.chunkIndex, note: result.note });
      if (result.failure) failures.push(result.failure);
    });
    completedChunks += results.filter(result => result.note).length;
    const reusedChunks = results.filter(result => result.note && result.cached).length;
    medStepAISetThinkingState("اكتمل " + completedChunks + " من " + chunks.length + " جزءاً" +
      (reusedChunks ? " · استُعيد " + reusedChunks + " من المحاولات السابقة" : "") +
      (failures.length ? " · تعذّر " + failures.length : ""));
  }
  const chunkCoverage = medStepAIValidateSummaryCoverage(chunks, notes.map(note => ({
    chunkIndex: note.chunkIndex,
    text: note.note
  })), failures);
  if (!chunkCoverage.valid) {
    throw new Error("لم يجتز التلخيص فحص تغطية الأجزاء، لذلك لم أعرض نتيجة قد تكون ناقصة. " + chunkCoverage.issues.join(" "));
  }
  if (!notes.length) {
    const firstFailure = failures[0] || null;
    const failedPageLabels = failures
      .flatMap(item => (item.pages || []).map(page => "صفحة " + page))
      .filter(Boolean);
    const uniqueFailedPages = Array.from(new Set(failedPageLabels));
    const failureReason = String(firstFailure?.error || "لم يصل رد صالح من خدمة التلخيص.").trim().slice(0, 240);
    throw new Error(
      "تعذّر تلخيص أي جزء من المحاضرة بعد فشل " + failures.length + " جزءاً." +
      (uniqueFailedPages.length ? " الصفحات المتأثرة: " + uniqueFailedPages.join("، ") + "." : "") +
      " السبب الذي أعادته الخدمة: " + failureReason +
      " لم أعرض ملخصاً ناقصاً على أنه كامل."
    );
  }

  // Merge the completed part summaries into one coherent lecture summary.
  // Keep merge requests below the Worker payload limit so no notes are silently truncated.
  if (!stillCurrent()) throw new DOMException("تم إلغاء التلخيص بعد تغيير المحادثة.", "AbortError");

  const encoder = new TextEncoder();
  const byteLength = value => encoder.encode(String(value || "")).length;
  const mergePrompt = (stage, isFinal) => [
    "أنت الآن في مرحلة دمج ملاحظات مستخرجة من أجزاء متتابعة للمحاضرة نفسها. هذه ليست مهمة تلخيص جزء جديد.",
    "أنشئ نصاً واحداً مترابطاً، لا تعرض الملاحظات كأجزاء مستقلة ولا تكرر مقدمات أو عناوين الملخص.",
    "ادمج المعلومات المتكررة فعلاً فقط، مع الحفاظ على كل معلومة فريدة: التعاريف، الآليات، الأسباب والنتائج، القوائم وعناصرها، الأمثلة، المصطلحات، الأرقام والنسب، الشروط والاستثناءات والوظائف والاستخدامات.",
    "لا تستبدل التفاصيل المحددة بعبارات عامة، ولا تضف أي معلومة من خارج الملاحظات، ولا تصحح محتوى المحاضرة بصمت.",
    "رتّب الأفكار حسب ترابطها العلمي وتسلسلها في المحاضرة، واجمع المعلومات المتعلقة بالموضوع نفسه حتى لو وردت في أجزاء مختلفة.",
    "حافظ على أرقام الصفحات واربط كل معلومة بصفحتها الواردة في الملاحظات. لا تخترع أرقام صفحات.",
    isFinal
      ? "هذه هي الصيغة النهائية: اكتب ملخصاً واحداً بعناوين فرعية واضحة، واختم بقسم واحد قصير بعنوان «نقاط للمراجعة» دون إعادة الملخص."
      : "هذا دمج وسيط: احتفظ بالتفاصيل والصفحات، ولا تضف مقدمة أو خاتمة أو نقاط مراجعة.",
    "طلب الطالب الأصلي: " + question,
    "مرحلة الدمج: " + stage
  ].join("\n\n");

  async function mergeNoteGroup(group, index, isFinal) {
    if (!stillCurrent()) throw new DOMException("تم إلغاء التلخيص بعد تغيير المحادثة.", "AbortError");
    const context = group.join("\n\n");
    const stage = "دمج " + (index + 1);
    const prompt = mergePrompt(stage, isFinal);
    const cacheKey = medStepAISummaryCacheHash(JSON.stringify({
      version: 1,
      mode: isFinal ? "final-merge" : "intermediate-merge",
      question,
      subject: subject || "",
      prompt,
      context
    }));
    const cachedMerge = medStepAIGetCachedSummaryChunk(cacheKey);
    if (cachedMerge) return cachedMerge;

    const merged = await medStepAICallAssistant(
      prompt,
      context,
      subject,
      { timing, signal, timeoutMs: 90000, maxAttempts: 2 }
    );
    if (!stillCurrent()) throw new DOMException("تم إلغاء التلخيص بعد تغيير المحادثة.", "AbortError");
    medStepAISaveSummaryChunk(cacheKey, merged);
    return merged;
  }

  // Split long notes at safe Unicode boundaries before grouping. This prevents
  // a single oversized note from becoming an unmergeable one-item group.
  function splitNoteForMerge(value, maxBytes = 4800) {
    const source = String(value || "").trim();
    if (!source) return [];
    if (byteLength(source) <= maxBytes) return [source];

    const chars = Array.from(source);
    const parts = [];
    let offset = 0;
    while (offset < chars.length) {
      let end = offset;
      let usedBytes = 0;
      while (end < chars.length) {
        const size = byteLength(chars[end]);
        if (usedBytes + size > maxBytes) break;
        usedBytes += size;
        end++;
      }
      if (end === offset) end++;

      if (end < chars.length) {
        const minimumEnd = offset + Math.floor((end - offset) * 0.72);
        let preferred = -1;
        for (let i = end - 1; i >= minimumEnd; i--) {
          if (chars[i] === "\\n") { preferred = i + 1; break; }
        }
        if (preferred < 0) {
          for (let i = end - 1; i >= minimumEnd; i--) {
            if (/\\s/.test(chars[i])) { preferred = i + 1; break; }
          }
        }
        if (preferred > offset) end = preferred;
      }

      parts.push(chars.slice(offset, end).join(""));
      offset = end;
    }
    return parts.filter(Boolean);
  }

  let mergeItems = notes
    .map(note => String(note.note || "").trim())
    .filter(Boolean)
    .flatMap(note => splitNoteForMerge(note));

  let mergeRound = 0;
  while (mergeItems.reduce((sum, item) => sum + byteLength(item), 0) > 14500) {
    if (++mergeRound > 5) {
      throw new Error("تعذّر دمج الملخصات ضمن حدود السياق الآمن. لم أعرضها كملخص نهائي غير مكتمل.");
    }
    const groups = [];
    let currentGroup = [];
    let currentBytes = 0;
    for (const item of mergeItems) {
      const itemBytes = byteLength(item);
      if (currentGroup.length && currentBytes + itemBytes > 11500) {
        groups.push(currentGroup);
        currentGroup = [];
        currentBytes = 0;
      }
      currentGroup.push(item);
      currentBytes += itemBytes;
    }
    if (currentGroup.length) groups.push(currentGroup);

    if (groups.length >= mergeItems.length) {
      // A model-produced intermediate result may itself be long. Split it
      // before retrying instead of failing because it occupies one group.
      const smallerItems = mergeItems.flatMap(item => splitNoteForMerge(item, 3600));
      if (smallerItems.length <= mergeItems.length) {
        throw new Error("تعذّر تقسيم ملاحظات الأجزاء إلى مجموعات قابلة للدمج بأمان.");
      }
      mergeItems = smallerItems;
      continue;
    }

    medStepAISetThinkingState("يدمج الملخصات المرحلية في بنية واحدة");
    const mergedGroups = [];
    for (let index = 0; index < groups.length; index++) {
      mergedGroups.push(await mergeNoteGroup(groups[index], index, false));
    }
    mergeItems = mergedGroups.flatMap(item => splitNoteForMerge(item));
  }

  medStepAISetThinkingState("يصوغ الملخص النهائي الموحّد");
  let answer = await mergeNoteGroup(mergeItems, mergeRound, true);

  if (!String(answer || "").trim()) {
    throw new Error("فشل التحقق النهائي: مرحلة الدمج لم تُنتج ملخصاً صالحاً.");
  }
  const finalCoverage = medStepAIValidateSummaryCoverage(chunks, notes.map(note => ({
    chunkIndex: note.chunkIndex,
    text: note.note
  })), failures);
  if (!finalCoverage.valid || finalCoverage.expected !== chunks.length) {
    throw new Error("فشل التحقق النهائي من تغطية المحاضرة؛ لم أعرض الملخص. " + finalCoverage.issues.join(" "));
  }

  const coverageItems = [];
  if (failures.length) {
    coverageItems.push(
      "أجزاء تعذّرت معالجتها: " +
      failures.map(item => item.lectureName + " (الصفحات " + item.pages.join("، ") + (item.error ? "؛ السبب: " + item.error : "") + ")").join("؛ ")
    );
  }
  if (pagesWithoutText.length) {
    coverageItems.push(
      "صفحات لا يتوفر لها نص مستخرج: " +
      pagesWithoutText.map(item => item.lectureName + "، صفحة " + item.pageNumber).join("؛ ")
    );
  }

  if (coverageItems.length) {
    answer += "\n\n**ملاحظة التغطية:** " + coverageItems.join(". ") +
      ". التلخيص جزئي؛ لم يتم استنتاج محتوى الأجزاء أو الصفحات غير المتاحة.";
  } else {
    answer += "\n\n**التغطية:** تمت معالجة جميع أجزاء النص المستخرج من المحاضرة.";
  }

  return {
    answer,
    pageCount: totalPages,
    textPageCount,
    chunkCount: chunks.length + pagesWithoutText.length,
    completedChunks: notes.length,
    failedChunks: failures.length + pagesWithoutText.length
  };
}

async function medStepAISearchLecture(lectureId) {
  const selectedIds = medStepAISelectedLectureIds.filter(id => lectures.some(item => String(item.id) === String(id)));
  const id = selectedIds.length === 1 ? String(selectedIds[0]) : "";
  const input = document.getElementById("medstepAIQuestion");
  const question = input?.value.trim() || "";
  const resultsBox = document.getElementById("medstepAIResults");
  if (!question || !resultsBox || medStepAIActiveAbortController) return;

  const requestId = ++medStepAIRequestSequence;
  medStepAIActiveRequestId = requestId;
  const requestConversationId = medStepAICurrentLectureId;
  const requestController = new AbortController();
  medStepAIActiveAbortController = requestController;
  const isCurrentRequest = () => requestId === medStepAIActiveRequestId &&
    requestConversationId === medStepAICurrentLectureId;
  const timing = { requestId, startedAt: medStepAINow(), retrievalMs: 0, indexingMs: 0, workerMs: 0, persistMs: 0, modelCalls: 0, renderMs: 0 };
  const request = medStepAIClassifyRequest(question);
  const isWholeLectureSummaryRequest = request.scope === "whole_lecture" &&
    request.tasks.length === 1 && (request.tasks.includes("summarize") || request.tasks.includes("explain"));
  const quotaUntil = medStepAIQuotaUntil();
  const localOrganize = Boolean(id && id === medStepAICurrentLectureId && request.organize && request.tasks.length === 1 && window.MedStepAIEngine);
  input.value = "";
  medStepAISyncSendButton();
  medStepAISetThinkingState(localOrganize ? "يرتّب محتوى المحاضرة" : "يراجع سؤالك");
  const previousHistory = medStepAIConversation
    .filter(message => message.role === "user" || (message.role === "assistant" && message.aiGenerated))
    .slice(-8)
    .map(message => ({ role: message.role, content: String(message.text || "").slice(0, 1200) }));
  medStepAIConversation.push({ role: "user", text: question, savedAt: new Date().toISOString() });
  medStepAIRenderConversation();
  const userSaveStartedAt = medStepAINow();
  medStepAISaveConversation().then(() => {
    timing.persistMs += medStepAINow() - userSaveStartedAt;
  });

  try {
    if (isWholeLectureSummaryRequest && quotaUntil) {
      await medStepAIAddAssistantMessage({ text: medStepAIQuotaNotice(quotaUntil), aiGenerated: true }, timing);
      return;
    }
    // Inspect all stored pages only for tasks that depend on page coverage.
    if (id && !request.reindex && window.MedStepAIEngine && typeof medStepAIAutoIndexLecture === "function") {
      const targetLecture = lectures.find(item => String(item.id) === String(id));
      if (targetLecture) {
        let needsIndex = false;
        try {
          const currentIndex = await window.MedStepAIEngine.getLectureStatus(id);
          needsIndex = !currentIndex || Number(currentIndex.chunkCount || 0) < 1;
          if (!needsIndex && (localOrganize || request.pageRange || request.wholeLecture)) {
            const storedContent = await window.MedStepAIEngine.getLectureContent(id);
            const storedPages = Array.isArray(storedContent?.pages) ? storedContent.pages : [];
            const hasAnyText = storedPages.some(page => String(page.text || "").trim());
            const hasEmptyPages = Array.isArray(storedContent?.emptyPages) && storedContent.emptyPages.length > 0;
            const pageCountMismatch = storedPages.length !== Number(currentIndex.pageCount || 0);
            needsIndex = !hasAnyText || hasEmptyPages || pageCountMismatch;
          }
        } catch (indexReadError) {
          needsIndex = true;
        }
        if (!isCurrentRequest()) return;
        if (needsIndex) {
          medStepAISetThinkingState("يفهرس المحاضرة تلقائياً قبل تنفيذ الأمر");
          const indexingStartedAt = medStepAINow();
          const indexed = await medStepAIAutoIndexLecture(targetLecture);
          timing.indexingMs += medStepAINow() - indexingStartedAt;
          if (!isCurrentRequest()) return;
          if (indexed?.error || indexed?.skipped || Number(indexed?.chunkCount || 0) < 1) {
            await medStepAIAddAssistantMessage({
              text: "تعذّرت فهرسة المحاضرة تلقائياً، لذلك لم أنفّذ الأمر على محتوى غير مكتمل. " +
                (indexed?.message || "تحقق من توفر ملف PDF ثم أعد المحاولة.")
            });
            return;
          }
        }
      }
    }
    if (request.reindex) {
      if (selectedIds.length !== 1) {
        await medStepAIAddAssistantMessage({
          text: "لإعادة فهرسة المحاضرة، حدّد محاضرة واحدة فقط من قائمة المحاضرات ثم أعد الأمر."
        });
        return;
      }
      const lectureToReindex = lectures.find(item => String(item.id) === String(selectedIds[0]));
      if (!lectureToReindex) {
        await medStepAIAddAssistantMessage({ text: "لم أتمكن من تحديد المحاضرة المطلوبة لإعادة فهرستها." });
        return;
      }
      medStepAISetThinkingState("يعيد استخراج وفهرسة صفحات ملف PDF الأصلي");
      const reindexStartedAt = medStepAINow();
      const reindexResult = await medStepAIAutoIndexLecture(lectureToReindex);
      timing.indexingMs += medStepAINow() - reindexStartedAt;
      if (!isCurrentRequest()) return;
      if (reindexResult?.error || reindexResult?.skipped) {
        await medStepAIAddAssistantMessage({
          text: "لم تكتمل إعادة الفهرسة، ولم أعتمد الفهرس القديم على أنه محدث. " +
            (reindexResult?.message || "ملف PDF الأصلي غير متاح أو تعذّر استخراجه.")
        });
        return;
      }
      const verifiedContent = await window.MedStepAIEngine.getLectureContent(lectureToReindex.id);
      if (!isCurrentRequest()) return;
      const requestedRange = request.pageRange;
      const requestedPages = requestedRange
        ? verifiedContent.pages.filter(page => page.pageNumber >= requestedRange.from && page.pageNumber <= requestedRange.to)
        : verifiedContent.pages;
      const emptyRequestedPages = requestedPages.filter(page => !String(page.text || "").trim()).map(page => page.pageNumber);
      const missingRequestedPages = requestedRange
        ? Array.from({ length: requestedRange.to - requestedRange.from + 1 }, (_, index) => requestedRange.from + index)
            .filter(pageNumber => !requestedPages.some(page => Number(page.pageNumber) === pageNumber))
        : [];
      const rangeExceedsPdf = Boolean(requestedRange && requestedRange.to > Number(verifiedContent.pageCount || 0));
      const coverageComplete = !rangeExceedsPdf && !missingRequestedPages.length &&
        !emptyRequestedPages.length &&
        (!requestedRange || requestedPages.length === requestedRange.to - requestedRange.from + 1);
      await medStepAIAddAssistantMessage({
        text: "نتيجة إعادة فهرسة «" + (lectureToReindex.name || "المحاضرة") + "» من ملف PDF الأصلي:\n\n" +
          "• صفحات الملف المسجلة: " + verifiedContent.pageCount + "\n" +
          "• الصفحات المطلوبة: " + (requestedRange ? requestedRange.from + "–" + requestedRange.to : "كامل المحاضرة") + "\n" +
          "• الصفحات التي تحتوي نصاً: " + requestedPages.filter(page => String(page.text || "").trim()).length + " من " + requestedPages.length + "\n" +
          "• المقاطع المحفوظة: " + verifiedContent.chunkCount +
          (rangeExceedsPdf ? "\n• النطاق يتجاوز آخر صفحة في الملف." : "") +
          (missingRequestedPages.length ? "\n• صفحات غير موجودة في الفهرس: " + missingRequestedPages.join("، ") + "." : "") +
          (emptyRequestedPages.length ? "\n• صفحات بلا نص مستخرج: " + emptyRequestedPages.join("، ") + "." : "") +
          "\n\n" + (coverageComplete ? "اكتملت إعادة الفهرسة والتحقق من الصفحات المطلوبة." : "أُعيدت الفهرسة، لكن لا يمكن اعتماد النطاق على أنه مكتمل.")
      }, timing);
      return;
    }
    if (localOrganize) {
      if (request.wholeLecture || !request.topic) {
        const lecture = await window.MedStepAIEngine.getLectureContent(id);
        if (!isCurrentRequest()) return;
        const organized = (window.MedStepAILayoutEngine?.organizeStoredText || window.MedStepAIEngine.organizeText)(lecture.text);
        await medStepAIAddAssistantMessage({
          text: organized.text, organized: true, pageCount: lecture.pageCount,
          headingCount: organized.headingCount, paragraphCount: organized.paragraphCount,
          bulletCount: organized.bulletCount, hasReplacementChars: /\uFFFD/.test(organized.text)
        });
      } else {
        const topicResults = await window.MedStepAIEngine.searchLecture(id, request.topic, { limit: 12 });
        if (!isCurrentRequest()) return;
        if (!topicResults.length) {
          await medStepAIAddAssistantMessage({ text: "لم أعثر على فقرة واضحة لهذا الموضوع. جرّب ذكر مصطلح أدق من المحاضرة." });
        } else {
          const ordered = topicResults.slice().sort((a, b) => a.pageNumber - b.pageNumber);
          const sourceText = ordered.map(item => "— الصفحة " + item.pageNumber + " —\n" + item.text).join("\n\n");
          const organized = (window.MedStepAILayoutEngine?.organizeStoredText || window.MedStepAIEngine.organizeText)(sourceText);
          const sourcePages = Array.from(new Set(ordered.map(item => Number(item.pageNumber)).filter(Boolean)));
          await medStepAIAddAssistantMessage({
            text: organized.text, organized: true, sourcePages,
            headingCount: organized.headingCount, paragraphCount: organized.paragraphCount,
            bulletCount: organized.bulletCount, hasReplacementChars: /\uFFFD/.test(organized.text)
          });
        }
      }
    } else {
      let context = "";
      let sourcePages = [];
      let subject = "";
      let evidenceCoverage = null;
      let wantsFullSummary = false;
      let fullSummarySources = [];
      let pageRangeResult = null;
      let pageRangeError = "";
      let fullLectureTaskResult = null;
      let fullLectureTaskError = "";
      const retrievalStartedAt = medStepAINow();
      const indexingBeforeRetrieval = timing.indexingMs;
      if (window.MedStepAIEngine) {
        try {
          // A selected lecture narrows retrieval. With no selection, search every indexed lecture in this browser.
          let searchLectures = selectedIds.length ? lectures.filter(item => selectedIds.includes(String(item.id))) : lectures.slice();
          if (!selectedIds.length && typeof window.MedStepAIEngine.getIndexedLectureIds === "function") {
            const indexedIds = new Set((await window.MedStepAIEngine.getIndexedLectureIds()).map(String));
            if (!isCurrentRequest()) return;
            searchLectures = searchLectures.filter(item => indexedIds.has(String(item.id)));
          }
          const eligibleLectures = [];
          const lectureStatusRows = await Promise.all(searchLectures.map(async item => ({
            item,
            record: await window.MedStepAIEngine.getLectureStatus(item.id)
          })));
          if (!isCurrentRequest()) return;
          for (const row of lectureStatusRows) {
            const item = row.item;
            let record = row.record;
            // Repair missing/empty local indexes automatically when the PDF is still available.
            if ((!record || Number(record.chunkCount || 0) < 1) && typeof medStepAIAutoIndexLecture === "function") {
              let savedSource = null;
              try {
                if (window.MedStepAIEngine.getLectureSource) {
                  savedSource = await window.MedStepAIEngine.getLectureSource(item.id);
                }
              } catch (sourceReadError) {
                console.warn("MedStep lecture source recovery failed:", sourceReadError);
              }
              const source = item._sourceFile || savedSource?.blob || item.sessionUrl ||
                sessionLectureUrls.get(String(item.id)) || item.dataUrl;
              if (source) {
                const indexingStartedAt = medStepAINow();
                const indexed = await medStepAIAutoIndexLecture(item);
                timing.indexingMs += medStepAINow() - indexingStartedAt;
                if (!isCurrentRequest()) return;
                if (!indexed?.error && !indexed?.skipped) record = await window.MedStepAIEngine.getLectureStatus(item.id);
              }
            }
            // Older indexes remain searchable; engineVersion alone must not hide valid stored chunks.
            if (record && Number(record.chunkCount || 0) > 0) eligibleLectures.push(item);
          }
          // Whole-lecture simplification uses the same source-grounded chunk pipeline as summarization.
          // This prevents a long lecture from being truncated into one ordinary assistant request.
          wantsFullSummary = request.tasks.length === 1 &&
            (request.tasks.includes("summarize") || request.tasks.includes("explain")) &&
            request.scope === "whole_lecture";
          const wantsFullLectureTasks = request.scope === "whole_lecture" &&
            request.tasks.some(task => ["extract", "explain", "compare", "organize", "questions", "rewrite", "translate"].includes(task)) &&
            !wantsFullSummary;
          if (request.pageRange) {
            if (selectedIds.length !== 1) {
              pageRangeError = "لجلب نطاق صفحات محدد، اختر محاضرة واحدة فقط من قائمة المحاضرات ثم أعد الطلب.";
            } else {
              const rangeLecture = eligibleLectures.find(item => String(item.id) === String(selectedIds[0]));
              if (!rangeLecture) {
                pageRangeError = "لم أجد فهرساً جاهزاً للمحاضرة المحددة. أعد فهرستها ثم حاول مجدداً.";
              } else {
                const full = await window.MedStepAIEngine.getLectureContent(rangeLecture.id);
                if (!isCurrentRequest()) return;
                const from = request.pageRange.from;
                const to = request.pageRange.to;
                if (to > Number(full.pageCount || 0)) {
                  pageRangeError = "النطاق المطلوب ينتهي عند الصفحة " + to + "، بينما يحتوي فهرس المحاضرة على " + Number(full.pageCount || 0) + " صفحة فقط.";
                } else if (to - from + 1 > 200) {
                  pageRangeError = "النطاق المطلوب واسع جداً لطلب واحد. قسّمه إلى نطاقات لا تتجاوز 200 صفحة.";
                } else {
                  const rangePages = full.pages.filter(page => page.pageNumber >= from && page.pageNumber <= to);
                  const textPages = rangePages.filter(page => String(page.text || "").trim());
                  const emptyPages = rangePages.filter(page => !String(page.text || "").trim()).map(page => page.pageNumber);
                  if (rangePages.length !== to - from + 1) {
                    pageRangeError = "الفهرس لا يحتوي سجلاً لكل صفحات النطاق " + from + "–" + to + ". أعد فهرسة الملف قبل المتابعة.";
                  } else if (emptyPages.length) {
                    pageRangeError = "لم يكتمل استخراج النص من الصفحات " + emptyPages.join("، ") +
                      " ضمن النطاق " + from + "–" + to + ". لم أرسل نطاقاً ناقصاً للتلخيص أو الشرح؛ أعد فهرسة الملف أو افحص الصفحات المذكورة.";
                  } else if (!textPages.length) {
                    pageRangeError = "لم يُستخرج نص من أي صفحة ضمن النطاق " + from + "–" + to + ". أعد فحص استخراج PDF لهذه الصفحات.";
                  } else {
                    context = rangePages.map(page =>
                      "— الصفحة " + page.pageNumber + " —\n" + String(page.text || "").trim()
                    ).join("\n\n");
                    sourcePages = textPages.map(page => Number(page.pageNumber));
                    pageRangeResult = {
                      from, to, requestedCount: to - from + 1,
                      textPageCount: textPages.length, emptyPages
                    };
                    subject = rangeLecture.name || "المحاضرة المحددة";
                  }
                }
              }
            }
          }
          if (wantsFullLectureTasks) {
            if (selectedIds.length !== 1) {
              fullLectureTaskError = "لتحليل المحاضرة كاملة، اختر محاضرة واحدة فقط من قائمة المحاضرات ثم أعد الطلب.";
            } else {
              const fullLecture = eligibleLectures.find(item => String(item.id) === String(selectedIds[0]));
              if (!fullLecture) {
                fullLectureTaskError = "لم أجد فهرساً جاهزاً للمحاضرة المحددة. أعد فهرستها ثم حاول مجدداً.";
              } else {
                const full = await window.MedStepAIEngine.getLectureContent(fullLecture.id);
                if (!isCurrentRequest()) return;
                const pages = Array.isArray(full.pages) ? full.pages : [];
                const textPages = pages.filter(page => String(page.text || "").trim());
                const emptyPages = pages.filter(page => !String(page.text || "").trim()).map(page => page.pageNumber);
                const expectedPageCount = Number(full.pageCount) || pages.length;
                if (!textPages.length) {
                  fullLectureTaskError = "لم يُستخرج نص قابل للمعالجة من المحاضرة المحددة. أعد فحص استخراج PDF وفهرسته.";
                } else if (pages.length !== expectedPageCount || emptyPages.length) {
                  fullLectureTaskError = "لا يمكن تنفيذ الطلب على المحاضرة كاملة لأن استخراج النص غير مكتمل. " +
                    (emptyPages.length ? "الصفحات التي لم يُستخرج منها نص: " + emptyPages.join("، ") + ". " : "") +
                    "المتاح نصياً " + textPages.length + " من " + expectedPageCount + " صفحة. أعد فهرسة الملف قبل المتابعة.";
                } else {
                  context = pages.map(page =>
                    "— الصفحة " + page.pageNumber + " —\n" + String(page.text || "").trim()
                  ).join("\n\n");
                  sourcePages = textPages.map(page => Number(page.pageNumber));
                  fullLectureTaskResult = {
                    pageCount: expectedPageCount,
                    textPageCount: textPages.length,
                    emptyPages
                  };
                  subject = fullLecture.name || "المحاضرة المحددة";
                }
              }
            }
          }
          if (selectedIds.length && eligibleLectures.length) {
            const selectedLecture = eligibleLectures.find(item => selectedIds.includes(String(item.id))) || eligibleLectures[0];
            subject = resolveLectureSubject(selectedLecture.subject || "عام");
          }
          if (wantsFullSummary && eligibleLectures.length) {
            const summarySources = selectedIds.length
              ? eligibleLectures.filter(item => selectedIds.includes(String(item.id)))
              : eligibleLectures;
            for (const source of summarySources) {
              // Reading may throw when metadata exists but its page/chunk index is incomplete.
              // Keep that failure recoverable so the original PDF can be indexed again.
              let full = null;
              let readError = null;
              try {
                full = await window.MedStepAIEngine.getLectureContent(source.id);
              } catch (error) {
                readError = error;
              }
              if (!isCurrentRequest()) return;
              let allPages = Array.isArray(full?.pages) ? full.pages : [];
              let pages = allPages.filter(page => String(page.text || "").trim());

              // A metadata row or stale chunk count is not proof of usable lecture text.
              // Repair an empty or unreadable local index from the original PDF before giving up.
              if (!full || !pages.length) {
                const lectureRecord = lectures.find(item => String(item.id) === String(source.id));
                const pdfSource = lectureRecord &&
                  (lectureRecord.sessionUrl || sessionLectureUrls.get(String(lectureRecord.id)) || lectureRecord.dataUrl);
                if (pdfSource && typeof medStepAIAutoIndexLecture === "function") {
                  const indexingStartedAt = medStepAINow();
                  const repaired = await medStepAIAutoIndexLecture(lectureRecord);
                  timing.indexingMs += medStepAINow() - indexingStartedAt;
                  if (!isCurrentRequest()) return;
                  if (!repaired?.error && !repaired?.skipped) {
                    try {
                      full = await window.MedStepAIEngine.getLectureContent(source.id);
                      if (!isCurrentRequest()) return;
                      allPages = Array.isArray(full?.pages) ? full.pages : [];
                      pages = allPages.filter(page => String(page.text || "").trim());
                      readError = null;
                    } catch (error) {
                      readError = error;
                      full = null;
                      allPages = [];
                      pages = [];
                    }
                  }
                }
              }

              // Never pass an empty-only lecture to the summary pipeline.
              if (!pages.length) continue;
              const expectedPageCount = Number(full.pageCount) || allPages.length;
              const recordedPageNumbers = new Set(allPages
                .map(page => Number(page.pageNumber))
                .filter(pageNumber => Number.isInteger(pageNumber) && pageNumber > 0));
              const emptyPageNumbers = allPages
                .filter(page => !String(page.text || "").trim())
                .map(page => Number(page.pageNumber) || 0)
                .filter(Boolean);
              // Missing page records are coverage gaps too; do not let a pageCount
              // metadata value masquerade as proof that every page was indexed.
              const missingPageNumbers = Array.from(
                { length: expectedPageCount },
                (_, index) => index + 1
              ).filter(pageNumber => !recordedPageNumbers.has(pageNumber));
              const emptyPages = Array.from(new Set([...emptyPageNumbers, ...missingPageNumbers]))
                .sort((a, b) => a - b);
              fullSummarySources.push({
                name: source.name || full.name || "محاضرة بلا عنوان",
                subject: resolveLectureSubject(source.subject || full.subject || "عام"),
                pageCount: expectedPageCount,
                pages,
                emptyPages
              });
            }
            if (summarySources.length) {
              subject = summarySources.map(item => item.name || "محاضرة بلا عنوان").join("، ");
            }
          }
          if (!wantsFullSummary && !request.pageRange && !wantsFullLectureTasks && !context && eligibleLectures.length) {
            const searchFn = window.MedStepAIEngine.searchLectureByParts || window.MedStepAIEngine.searchLecture;
            const perLectureResults = await Promise.all(eligibleLectures.map(async item => {
              const matches = await searchFn(String(item.id), question, { limit: 10 });
              const relevant = window.MedStepAIEngine.filterRelevantResults
                ? window.MedStepAIEngine.filterRelevantResults(matches, { limit: id ? 6 : 4 })
                : (matches || []).filter(match => Number(match.queryCoverage) >= 0.2).slice(0, id ? 6 : 4);
              return relevant.map(match => Object.assign({}, match, {
                lectureId: String(item.id),
                lectureName: item.name || "محاضرة بلا عنوان",
                text: "المحاضرة: " + (item.name || "محاضرة بلا عنوان") + "\n" + String(match.text || "")
              }));
            }));
            if (!isCurrentRequest()) return;
            const relevantMatches = perLectureResults.flat()
              .sort((a, b) => Number(b.relevance || b.queryCoverage || 0) - Number(a.relevance || a.queryCoverage || 0))
              .slice(0, id ? 6 : 8);
            if (window.MedStepAIEngine.assembleLectureContext) {
              const assembled = window.MedStepAIEngine.assembleLectureContext(relevantMatches, {
                maxChunks: id ? 6 : 8, maxChars: 10500
              });
              context = assembled.context;
              sourcePages = assembled.sourcePages;
              if (window.MedStepAIEngine.evaluateEvidenceCoverage) {
                evidenceCoverage = window.MedStepAIEngine.evaluateEvidenceCoverage(question, assembled.selected);
              }
            } else {
              const selected = relevantMatches.slice().sort((a, b) => a.pageNumber - b.pageNumber);
              context = selected.map(item => "— الصفحة " + Number(item.pageNumber || 1) + " —\n" + String(item.text || "")).join("\n\n").slice(0, 10500);
              sourcePages = Array.from(new Set(selected.map(item => Number(item.pageNumber)).filter(Boolean)));
              if (window.MedStepAIEngine.evaluateEvidenceCoverage) {
                evidenceCoverage = window.MedStepAIEngine.evaluateEvidenceCoverage(question, selected);
              }
            }
          }
          // If semantic retrieval finds no matching phrase, still provide real lecture text
          // so broad learning prompts can be answered from the selected source.
          if (!wantsFullSummary && !request.pageRange && !wantsFullLectureTasks && !context && eligibleLectures.length) {
            const selectedLectureRecords = selectedIds.length
              ? lectures.filter(item => selectedIds.includes(String(item.id)))
              : [];
            const eligibleSelectedLectures = eligibleLectures.filter(item => selectedIds.includes(String(item.id)));
            const sourceLectures = selectedIds.length
              ? (eligibleSelectedLectures.length ? eligibleSelectedLectures : selectedLectureRecords)
              : eligibleLectures;
            const perLectureBudget = Math.max(900, Math.floor(10500 / Math.max(1, sourceLectures.length)));
            const fallbackParts = [];
            for (const item of sourceLectures) {
              const full = await window.MedStepAIEngine.getLectureContent(item.id);
              if (!isCurrentRequest()) return;
              const pages = Array.isArray(full?.pages) ? full.pages.filter(page => String(page.text || "").trim()) : [];
              if (!pages.length) continue;
              const pageText = pages.map(page => "— الصفحة " + page.pageNumber + " —\n" + page.text).join("\n\n");
              const excerpt = pageText.slice(0, perLectureBudget);
              if (excerpt.trim()) {
                fallbackParts.push("المحاضرة: " + (item.name || "محاضرة بلا عنوان") + "\n" + excerpt);
                const pageNumbers = pages.filter(page => excerpt.includes("— الصفحة " + page.pageNumber + " —")).map(page => Number(page.pageNumber)).filter(Boolean);
                sourcePages = sourcePages.concat(pageNumbers);
              }
            }
            if (fallbackParts.length) {
              context = fallbackParts.join("\n\n").slice(0, 10500);
              sourcePages = Array.from(new Set(sourcePages)).slice(0, 30);
            }
          }
          if (!selectedIds.length && eligibleLectures.length) subject = "جميع المواد ذات المحاضرات المفهرسة";
          if (selectedIds.length && eligibleLectures.length) subject = "المحاضرات المحددة: " + eligibleLectures.map(item => item.name || "محاضرة بلا عنوان").join("، ");
        } catch (contextError) {
          if (!isCurrentRequest()) return;
          console.warn("MedStep AI local context retrieval failed:", contextError);
        }
      }
      timing.retrievalMs = Math.max(0, medStepAINow() - retrievalStartedAt - (timing.indexingMs - indexingBeforeRetrieval));

      if (fullLectureTaskError) {
        if (!isCurrentRequest()) return;
        await medStepAIAddAssistantMessage({ text: fullLectureTaskError, aiGenerated: true }, timing);
        if (!isCurrentRequest()) return;
        const status = document.getElementById("medstepAIStatus");
        if (status) status.textContent = "تعذّر تجهيز المحاضرة كاملة.";
        return;
      }

      if (pageRangeError) {
        if (!isCurrentRequest()) return;
        await medStepAIAddAssistantMessage({ text: pageRangeError, aiGenerated: true }, timing);
        if (!isCurrentRequest()) return;
        const status = document.getElementById("medstepAIStatus");
        if (status) status.textContent = "تعذّر تجهيز نطاق الصفحات المطلوب.";
        return;
      }

      if (wantsFullSummary) {
        if (!fullSummarySources.length) {
          if (!isCurrentRequest()) return;
          await medStepAIAddAssistantMessage({
            text: "لم أجد نصاً مفهرساً كافياً لتلخيص المحاضرة كاملة. افتح المحاضرة واضغط «استخراج النص للمراجعة» ثم اعتمد النص وفهرسه، وبعدها أعد الطلب.",
            aiGenerated: true
          }, timing);
          if (!isCurrentRequest()) return;
          const status = document.getElementById("medstepAIStatus");
          if (status) status.textContent = "لا توجد صفحات مفهرسة قابلة للتلخيص.";
          return;
        }
        const summary = await medStepAIGenerateFullLectureAnswer(question, fullSummarySources, subject, timing, isCurrentRequest, requestController.signal);
        if (!isCurrentRequest()) return;
        await medStepAIAddAssistantMessage({
          text: summary.answer,
          pageCount: summary.pageCount,
          aiGenerated: true,
          sourceNote: "نص مستخرج في " + summary.textPageCount + " من " + summary.pageCount + " صفحات" +
            (summary.failedChunks ? " · التغطية جزئية" : " · المحاضرة كاملة")
        }, timing);
        if (!isCurrentRequest()) return;
        const status = document.getElementById("medstepAIStatus");
        if (status) status.textContent = summary.failedChunks
          ? "اكتمل التلخيص جزئياً مع توضيح الأجزاء غير المعالجة."
          : "اكتمل تلخيص جميع أجزاء المحاضرة.";
        return;
      }

      if (!wantsFullSummary && selectedIds.length && !context.trim()) {
        if (!isCurrentRequest()) return;
        await medStepAIAddAssistantMessage({
          text: "المحاضرة محددة، لكن تعذّر الوصول إلى نصها المفهرس حالياً. لم أقدّم شرحاً عاماً حتى لا أخلطه بمحتوى محاضرتك. أعد فهرسة المحاضرة من صفحة المحاضرات ثم أعد المحاولة.",
          aiGenerated: true
        }, timing);
        if (!isCurrentRequest()) return;
        const status = document.getElementById("medstepAIStatus");
        if (status) status.textContent = "تعذّر الوصول إلى نص المحاضرة المحددة.";
        return;
      }

      medStepAISetThinkingState("يحضّر الإجابة");
      let answer;
      let compoundResult = null;
      if (request.tasks.length > 1 || Boolean(pageRangeResult) || Boolean(fullLectureTaskResult)) {
        compoundResult = await medStepAIExecuteCompoundTasks(question, request, context, subject, {
          history: previousHistory,
          evidenceCoverage,
          mode: medStepAIMode,
          page: medStepAIMode === "guide" ? getMedStepAIPageContext().pageName : "",
          signal: requestController.signal,
          timing
        });
        answer = compoundResult.answer;
      } else {
        answer = await medStepAICallAssistant(question, context, subject, {
          history: previousHistory,
          evidenceCoverage,
          mode: medStepAIMode,
          page: medStepAIMode === "guide" ? getMedStepAIPageContext().pageName : "",
          signal: requestController.signal,
          timing
        });
      }
      if (!isCurrentRequest()) return;
      await medStepAIAddAssistantMessage({
        text: answer, sourcePages, aiGenerated: true,
        pageCount: fullLectureTaskResult ? fullLectureTaskResult.pageCount : 0,
        sourceNote: pageRangeResult
          ? ("الصفحات " + pageRangeResult.from + "–" + pageRangeResult.to +
            " · نص مستخرج في " + pageRangeResult.textPageCount + " من " + pageRangeResult.requestedCount + " صفحات" +
            (pageRangeResult.emptyPages.length ? " · بلا نص: " + pageRangeResult.emptyPages.join("، ") : "") +
            (compoundResult?.coverage ? " · عولجت فعلياً: " + compoundResult.coverage.processedPages.length + " صفحة (" + (compoundResult.coverage.processedPages.join("، ") || "لا شيء") + ")" +
              (compoundResult.coverage.failedPages.length ? " · فشل في صفحات: " + compoundResult.coverage.failedPages.join("، ") : "") +
              " · الأجزاء: " + compoundResult.coverage.completedParts + "/" + compoundResult.coverage.totalParts +
              " · الدمج النهائي: " + (compoundResult.coverage.mergeCompleted ? "نجح" : "لم يكتمل") : " · لا يتوفر سجل تنفيذ تفصيلي"))
          : fullLectureTaskResult
            ? ("المحاضرة كاملة · نص مستخرج في " + fullLectureTaskResult.textPageCount + " من " + fullLectureTaskResult.pageCount + " صفحات" +
              (fullLectureTaskResult.emptyPages.length ? " · بلا نص: " + fullLectureTaskResult.emptyPages.join("، ") : ""))
            : (context ? "من المحاضرات المحددة" : "")
      }, timing);
      if (!isCurrentRequest()) return;
      const status = document.getElementById("medstepAIStatus");
      if (status) status.textContent = compoundResult && !compoundResult.complete
        ? "اكتمل " + compoundResult.completed + " من " + compoundResult.total + " مراحل؛ حُفظت النتائج المكتملة."
        : (compoundResult ? "اكتملت جميع مراحل الطلب المركّب." : (medStepAIMode === "guide" ? "الصفحة الحالية: " + getMedStepAIPageContext().pageName : (context ? "إجابة مدعومة بمصادر من " + (selectedIds.length ? "المحاضرات المحددة." : "مكتبتك.") : "لم أجد نصاً مفهرساً مناسباً ضمن المصادر المختارة؛ تحقق من فهرسة المحاضرات أو اسأل سؤالاً عاماً.")));
    }
  } catch (error) {
    if (isCurrentRequest()) {
      console.error("MedStep AI request error:", error);
      if (medStepAIIsQuotaError(error)) {
        const until = medStepAIStartQuotaCooldown();
        await medStepAIAddAssistantMessage({ text: medStepAIQuotaNotice(until), aiGenerated: true }, timing);
        const status = document.getElementById("medstepAIStatus");
        if (status) status.textContent = "توقفت الردود الآلية مؤقتاً بسبب نفاد الحصة المجانية.";
      } else {
        await medStepAIAddAssistantMessage({ text: error?.message || "حدث خطأ أثناء معالجة الطلب.", aiGenerated: true }, timing);
      }
    }
  } finally {
    if (isCurrentRequest()) {
      medStepAIActiveAbortController = null;
      medStepAISyncSendButton();
      medStepAISetThinkingState("");
      timing.totalMs = medStepAINow() - timing.startedAt;
      console.info("[Nuwa timing]", {
        requestId: timing.requestId,
        retrievalMs: Math.round(timing.retrievalMs),
        indexingMs: Math.round(timing.indexingMs),
        workerMs: Math.round(timing.workerMs),
        persistMs: Math.round(timing.persistMs),
        modelCalls: timing.modelCalls,
        renderMs: Math.round(timing.renderMs),
        totalMs: Math.round(timing.totalMs)
      });
    }
  }
}

// =====================================
// عرض المحاضرات
// =====================================

let lectureLongPressTimer = null;
let lectureSuppressNextClick = false;

function closeLectureDeleteMenus(except = null) {
  document.querySelectorAll(".lecture-folder-tile.menu-open").forEach(tile => {
    if (tile !== except) {
      tile.classList.remove("menu-open");
      tile.querySelector(".lecture-folder-menu-trigger")?.setAttribute("aria-expanded", "false");
    }
  });
}

function toggleLectureActions(event) {
  const trigger = event.target?.closest?.(".lecture-folder-menu-trigger");
  if (!trigger) return;
  event.preventDefault();
  const tile = trigger.closest(".lecture-folder-tile");
  if (!tile) return;
  const willOpen = !tile.classList.contains("menu-open");
  closeLectureDeleteMenus(tile);
  tile.classList.toggle("menu-open", willOpen);
  trigger.setAttribute("aria-expanded", String(willOpen));
}

// Use bubbling delegation: the tile's own click handler ignores the options
// area, then this listener toggles the menu. Outside clicks close open menus.
if (!window.__medStepLectureMenuListener) {
  document.addEventListener("click", event => {
    const deleteButton = event.target?.closest?.(".lecture-folder-delete");
    if (deleteButton) {
      event.preventDefault();
      event.stopPropagation();
      deleteLecture(deleteButton.dataset.lectureId || "");
      return;
    }
    if (event.target?.closest?.(".lecture-folder-menu-trigger")) {
      toggleLectureActions(event);
      return;
    }
    if (!event.target?.closest?.(".lecture-folder-tile")) {
      closeLectureDeleteMenus();
    }
  });
  window.__medStepLectureMenuListener = true;
}

function handleLectureTileClick(event, id) {
  if (event.target.closest(".lecture-folder-context, .lecture-folder-menu-trigger")) return;
  closeLectureDeleteMenus();
  openLectureDetails(id);
}

function populateLectureThumbnailSettings() {
  const select = document.getElementById("settingsLectureThumbnailSelect");
  if (!select) return;
  const current = select.value;
  const sorted = [...lectures].sort((a,b) => String(a.name || "").localeCompare(String(b.name || ""), "ar"));
  select.innerHTML = '<option value="">اختر محاضرة</option>' + sorted.map(item =>
    `<option value="${escapeAttr(item.id)}">${escapeHTML(item.name || "محاضرة بلا عنوان")} — ${escapeHTML(resolveLectureSubject(item.subject || "غير مصنف"))}</option>`
  ).join("");
  if (sorted.some(item => String(item.id) === current)) select.value = current;
  updateLectureThumbnailPreview();
}

function updateLectureThumbnailPreview() {
  const select = document.getElementById("settingsLectureThumbnailSelect");
  const image = document.getElementById("settingsLectureThumbnailPreview");
  const preview = document.getElementById("settingsLectureThumbnailPreviewWrap");
  const clear = document.getElementById("settingsLectureThumbnailClear");
  const lecture = lectures.find(item => String(item.id) === String(select?.value || ""));
  if (!lecture?.thumbnailDataUrl) {
    if (preview) preview.hidden = true;
    if (image) image.removeAttribute("src");
    if (clear) clear.disabled = !lecture;
    return;
  }
  if (image) image.src = lecture.thumbnailDataUrl;
  if (preview) preview.hidden = false;
  if (clear) clear.disabled = false;
}

function handleLectureThumbnailSelect(event) {
  const file = event.target?.files?.[0];
  const lectureId = document.getElementById("settingsLectureThumbnailSelect")?.value;
  if (!file || !lectureId) return;
  if (!file.type.startsWith("image/")) {
    medStepAlert("يرجى اختيار صورة صالحة.");
    event.target.value = "";
    return;
  }
  const reader = new FileReader();
  reader.onload = function (e) {
    const img = new Image();
    img.onload = function () {
      const maxDim = 480;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) { medStepAlert("تعذّر تجهيز الصورة."); return; }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.68);
      const previous = [...lectures];
      const lecture = lectures.find(item => String(item.id) === String(lectureId));
      if (!lecture) return;
      lecture.thumbnailDataUrl = dataUrl;
      if (!saveLecturesToStorage()) { lectures = previous; return; }
      renderLectures();
      updateLectureThumbnailPreview();
      if (event.target) event.target.value = "";
    };
    img.onerror = () => medStepAlert("تعذّرت قراءة الصورة المختارة.");
    img.src = e.target.result;
  };
  reader.onerror = () => medStepAlert("تعذّر قراءة ملف الصورة.");
  reader.readAsDataURL(file);
}

function clearLectureThumbnail() {
  const select = document.getElementById("settingsLectureThumbnailSelect");
  const lectureId = select?.value;
  const lecture = lectures.find(item => String(item.id) === String(lectureId || ""));
  if (!lecture || !lecture.thumbnailDataUrl) return;
  const previous = [...lectures];
  delete lecture.thumbnailDataUrl;
  if (!saveLecturesToStorage()) { lectures = previous; return; }
  renderLectures();
  updateLectureThumbnailPreview();
  const input = document.getElementById("settingsLectureThumbnailInput");
  if (input) input.value = "";
}

function renderLectures() {
  renderHomeDashboard();
  renderLectureProgressStats();
  renderLectureSubjectOptions();
  renderCardLectureOptions();
  const listEl = document.getElementById("lecturesList");
  if (!listEl) return;

  const searchQuery = (
    document.getElementById("lectureSearchInput")?.value || ""
  ).trim().toLocaleLowerCase("ar");
  const selectedSubject =
    document.getElementById("lectureFilterSelect")?.value || "الكل";

  const filteredLectures = lectures.filter(lec => {
    const subject = resolveLectureSubject(lec.subject || "غير مصنف");
    const matchesSubject =
      selectedSubject === "الكل" || subject === selectedSubject;
    const matchesSearch =
      !searchQuery ||
      String(lec.name || "").toLocaleLowerCase("ar").includes(searchQuery);
    return matchesSubject && matchesSearch;
  });

  if (!filteredLectures.length) {
    listEl.innerHTML = `
      <div class="lecture-empty-state">
        <span>📂</span>
        <strong>${lectures.length ? "لا توجد محاضرات مطابقة للبحث." : "مكتبة المحاضرات فارغة."}</strong>
        <p>${lectures.length ? "جرّب كلمة بحث أخرى أو اختر كل المواد." : "ارفع ملفاتك واختر المادة التي تنتمي إليها."}</p>
      </div>
    `;
    return;
  }

  const groups = {};
  filteredLectures.forEach(lec => {
    const subject = resolveLectureSubject(lec.subject || "غير مصنف");
    if (!groups[subject]) groups[subject] = [];
    groups[subject].push(lec);
  });

  const subjectCoverImages = {
    "تشريح 1": "https://commons.wikimedia.org/wiki/Special:FilePath/Internal_organs.svg",
    "تشريح 2": "https://commons.wikimedia.org/wiki/Special:FilePath/Internal_organs.svg",
    "فيزيولوجيا": "https://commons.wikimedia.org/wiki/Special:FilePath/Heart_circulation_diagram.svg",
    "نسج": "https://commons.wikimedia.org/wiki/Special:FilePath/Histologia.jpg",
    "كيمياء حيوية": "https://commons.wikimedia.org/wiki/Special:FilePath/Protein_structure_examples.png",
    "باثولوجيا": "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e0/Whole_slide_image_of_H%26E_stained_breast_tumour_tissue.png/960px-Whole_slide_image_of_H%26E_stained_breast_tumour_tissue.png",
    "فارماكولوجيا": "https://commons.wikimedia.org/wiki/Special:FilePath/Protein_structure_examples.png"
  };
  const subjectCoverFallback = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 90'%3E%3Crect width='120' height='90' rx='14' fill='%23eee8ff'/%3E%3Cpath d='M60 20v50M35 45h50' stroke='%23765bd6' stroke-width='8' stroke-linecap='round'/%3E%3C/svg%3E";
  listEl.innerHTML = Object.entries(groups).map(([subject, items]) => {
    const cover = subjectCoverImages[subject] || subjectCoverFallback;
    return `
    <section class="lecture-subject-group">
      <div class="lecture-group-heading">
        <div class="lecture-group-title">
          <img class="lecture-subject-cover" src="${cover}" alt="صورة مادة ${escapeAttr(subject)}" loading="lazy" onerror="this.onerror=null;this.src='${subjectCoverFallback}'">
          <h4>${escapeHTML(subject)}</h4>
        </div>
        <span>${items.length} محاضرة</span>
      </div>
      <div class="lecture-group-items">
        ${items.map(lec => `
          <article class="lecture-folder-tile"
            role="button" tabindex="0"
            aria-label="فتح محاضرة ${escapeAttr(lec.name)}"
            onclick="handleLectureTileClick(event, '${escapeAttr(lec.id)}')"
            onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();handleLectureTileClick(event,'${escapeAttr(lec.id)}')}"
            >
            ${lec.thumbnailDataUrl
              ? `<img class="lecture-file-thumbnail" src="${lec.thumbnailDataUrl}" alt="صورة مصغرة لمحاضرة ${escapeAttr(lec.name)}" loading="lazy">`
              : `<svg class="lecture-folder-icon" viewBox="0 0 112 88" aria-hidden="true">
              <defs>
                <linearGradient id="folderBack" x1="0" y1="0" x2="0.9" y2="1">
                  <stop offset="0" stop-color="#FFE982"/><stop offset="1" stop-color="#E9A900"/>
                </linearGradient>
                <linearGradient id="folderFront" x1="0" y1="0" x2="0.15" y2="1">
                  <stop offset="0" stop-color="#FFDF55"/><stop offset="1" stop-color="#F4B900"/>
                </linearGradient>
              </defs>
              <path d="M8 19a9 9 0 0 1 9-9h27l10 10h34a9 9 0 0 1 9 9v42a9 9 0 0 1-9 9H17a9 9 0 0 1-9-9z" fill="url(#folderBack)"/>
              <path d="M8 32a9 9 0 0 1 9-9h78a9 9 0 0 1 9 9v39a9 9 0 0 1-9 9H17a9 9 0 0 1-9-9z" fill="url(#folderFront)"/>
              <path d="M13 34a6 6 0 0 1 6-6h76a6 6 0 0 1 6 6" fill="none" stroke="#FFF5B9" stroke-width="3" stroke-linecap="round" opacity=".8"/>
              <path d="M13 43h82" stroke="#FFF1A6" stroke-width="1.5" opacity=".32"/>
            </svg>`}
            <span class="lecture-folder-name" title="${escapeAttr(lec.name)}">${escapeHTML(lec.name)}</span>
            <span class="lecture-folder-meta">${escapeHTML(lec.sizeKB)} KB</span>
            <button type="button" class="lecture-folder-menu-trigger" aria-label="خيارات ${escapeAttr(lec.name)}" aria-haspopup="true" aria-expanded="false" title="خيارات المحاضرة">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="19" r="1.6" fill="currentColor"/></svg>
            </button>
            <div class="lecture-folder-context" role="group" aria-label="خيارات المحاضرة">
              <button type="button" class="lecture-folder-delete" data-lecture-id="${escapeAttr(lec.id)}">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6"/></svg>
                <span>حذف المحاضرة</span>
              </button>
            </div>
          </article>
        `).join("")}
      </div>
    </section>
  `;
  }).join("");
}

let pendingLectureDeleteId = null;

function openLectureDeleteConfirm(id) {
  const lecture = lectures.find(item => String(item.id) === String(id));
  if (!lecture) return;
  pendingLectureDeleteId = String(id);
  const dialog = document.getElementById("lectureDeleteConfirm");
  if (!dialog) {
    pendingLectureDeleteId = null;
    return;
  }
  const name = document.getElementById("lectureDeleteConfirmName");
  if (name) name.textContent = lecture.name || "هذه المحاضرة";
  dialog.hidden = false;
  document.getElementById("lectureDeleteConfirmAccept")?.focus();
}

function closeLectureDeleteConfirm() {
  const dialog = document.getElementById("lectureDeleteConfirm");
  if (dialog) dialog.hidden = true;
  pendingLectureDeleteId = null;
}

function confirmDeleteLecture() {
  if (!pendingLectureDeleteId) return;
  const id = pendingLectureDeleteId;
  const previousLectures = [...lectures];
  lectures = lectures.filter(lec => String(lec.id) !== id);

  if (!saveLecturesToStorage()) {
    lectures = previousLectures;
    closeLectureDeleteConfirm();
    return;
  }

  const fileUrl = sessionLectureUrls.get(id);
  if (fileUrl) {
    URL.revokeObjectURL(fileUrl);
    sessionLectureUrls.delete(id);
  }

  closeLectureDeleteConfirm();
  if (activeLectureDetailsId === id) closeLectureDetails();
  void window.MedStepAIEngine?.deleteLectureSource?.(id).catch(error => console.warn("Lecture source cleanup failed:", error));
  renderLectures();
  void renderLectureStorageInfo();
}

async function deleteLecture(id) {
  const lecture = lectures.find(item => String(item.id) === String(id));
  if (!lecture) return;
  const accepted = await medStepConfirm(
    "هل تريد حذف «" + (lecture.name || "هذه المحاضرة") + "» من المكتبة؟ لا يمكن التراجع عن هذا الإجراء.",
    "تأكيد حذف المحاضرة"
  );
  if (!accepted) return;

  const previousLectures = [...lectures];
  lectures = lectures.filter(item => String(item.id) !== String(id));
  if (!saveLecturesToStorage()) {
    lectures = previousLectures;
    return;
  }

  const fileUrl = sessionLectureUrls.get(String(id));
  if (fileUrl) {
    URL.revokeObjectURL(fileUrl);
    sessionLectureUrls.delete(String(id));
  }
  if (activeLectureDetailsId === String(id)) closeLectureDetails();
  void window.MedStepAIEngine?.deleteLectureSource?.(id).catch(error => console.warn("Lecture source cleanup failed:", error));
  closeLectureDeleteMenus();
  renderLectures();
  void renderLectureStorageInfo();
}

// =====================================
// الوضع الليلي والنهاري
// =====================================

function loadMedStepPreferences() {
  const defaults = { fontFamily: "cairo", fontSize: 16, lineHeight: 1.7, compact: false, focusMinutes: 25, notifications: false };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.preferences) || "{}");
    return {
      fontFamily: ["cairo","system","arial"].includes(saved.fontFamily) ? saved.fontFamily : defaults.fontFamily,
      fontSize: [14,15,16,18,20].includes(Number(saved.fontSize)) ? Number(saved.fontSize) : defaults.fontSize,
      lineHeight: [1.5,1.7,1.9,2.1].includes(Number(saved.lineHeight)) ? Number(saved.lineHeight) : defaults.lineHeight,
      compact: saved.compact === true,
      focusMinutes: [15,25,40,50].includes(Number(saved.focusMinutes)) ? Number(saved.focusMinutes) : defaults.focusMinutes,
      notifications: saved.notifications === true
    };
  } catch (error) { return defaults; }
}

function applyMedStepPreferences() {
  medStepPreferences = loadMedStepPreferences();
  const prefs = medStepPreferences;
  const fontMap = { cairo: "'Cairo', sans-serif", system: "system-ui, sans-serif", arial: "Arial, sans-serif" };
  document.documentElement.style.setProperty("--medstep-font-family", fontMap[prefs.fontFamily]);
  document.documentElement.style.setProperty("--medstep-reading-size", prefs.fontSize + "px");
  document.documentElement.style.setProperty("--medstep-line-height", String(prefs.lineHeight));
  document.body.classList.toggle("medstep-compact-mode", prefs.compact);
  const values = {
    settingsFontFamily: prefs.fontFamily,
    settingsFontSize: String(prefs.fontSize),
    settingsLineHeight: String(prefs.lineHeight),
    settingsCompactMode: prefs.compact,
    settingsFocusDuration: String(prefs.focusMinutes),
    settingsNotifications: prefs.notifications && ("Notification" in window) && Notification.permission === "granted"
  };
  Object.entries(values).forEach(([id,value]) => {
    const control = document.getElementById(id);
    if (control) control.type === "checkbox" ? control.checked = value : control.value = value;
  });
  const status = document.getElementById("settingsNotificationStatus");
  if (status) status.textContent = !("Notification" in window) ? "هذا المتصفح لا يدعم إشعارات الويب." : Notification.permission === "granted" ? "إذن الإشعارات مسموح." : Notification.permission === "denied" ? "تم حظر الإشعارات من إعدادات المتصفح." : "لم يُطلب الإذن بعد.";
}

function saveMedStepPreferences() {
  const getValue = (id,fallback) => document.getElementById(id)?.value ?? fallback;
  const prefs = {
    fontFamily: getValue("settingsFontFamily",medStepPreferences.fontFamily),
    fontSize: Number(getValue("settingsFontSize",medStepPreferences.fontSize)),
    lineHeight: Number(getValue("settingsLineHeight",medStepPreferences.lineHeight)),
    compact: !!document.getElementById("settingsCompactMode")?.checked,
    focusMinutes: Number(getValue("settingsFocusDuration",medStepPreferences.focusMinutes)),
    notifications: medStepPreferences.notifications
  };
  const valid = ["cairo","system","arial"].includes(prefs.fontFamily) &&
    [14,15,16,18,20].includes(prefs.fontSize) && [1.5,1.7,1.9,2.1].includes(prefs.lineHeight) &&
    [15,25,40,50].includes(prefs.focusMinutes);
  if (!valid) return;
  medStepPreferences = prefs;
  try { localStorage.setItem(STORAGE_KEYS.preferences,JSON.stringify(prefs)); } catch (error) {}
  applyMedStepPreferences();
  if (!timerRunning && !isBreakMode) {
    seconds = prefs.focusMinutes * 60;
    if (typeof updateTimerDisplay === "function") updateTimerDisplay();
  }
}

async function setMedStepNotifications(enabled) {
  if (!enabled) {
    medStepPreferences.notifications = false;
  } else if (!("Notification" in window)) {
    medStepPreferences.notifications = false;
    medStepAlert("هذا المتصفح لا يدعم إشعارات الويب.");
  } else {
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    medStepPreferences.notifications = permission === "granted";
    if (!medStepPreferences.notifications) medStepAlert("لم يتم منح إذن الإشعارات. يمكنك تغييره من إعدادات المتصفح.");
  }
  try { localStorage.setItem(STORAGE_KEYS.preferences,JSON.stringify(medStepPreferences)); } catch (error) {}
  applyMedStepPreferences();
}

async function sendMedStepTestNotification() {
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    medStepAlert("هذا المتصفح لا يدعم إشعارات الويب المطلوبة. جرّب فتح MedStep في Chrome.");
    return;
  }
  if (Notification.permission !== "granted" || !medStepPreferences.notifications) {
    medStepAlert("فعّل السماح بإشعارات المتصفح أولاً.");
    return;
  }
  try {
    const registration = await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
    await registration.showNotification("MedStep", {
      body: "تم إعداد إشعارات المتصفح بنجاح.",
      tag: "medstep-test-notification",
      icon: "/assets/medstep-favicon.svg",
      badge: "/assets/medstep-favicon.svg"
    });
  } catch (error) {
    console.error("MedStep notification error:", error);
    medStepAlert("تعذّر إرسال الإشعار. تأكد من فتح الموقع في Chrome وأنه غير محظور من إعدادات الهاتف.");
  }
}

function syncThemeIcon() {
  const btn = document.getElementById("themeToggleBtn");
  if (!btn) return;

  const isLight = document.body.classList.contains("light-mode");
  const icon = btn.querySelector(".settings-theme-icon");
  const label = btn.querySelector(".settings-theme-label");
  const themeIcon = isLight
    ? '<svg class="lucide-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/></svg>'
    : '<svg class="lucide-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>';
  if (icon) icon.innerHTML = themeIcon;
  else btn.innerHTML = themeIcon;
  if (label) label.textContent = isLight ? "تفعيل الوضع الداكن" : "تفعيل الوضع الفاتح";
  btn.title = isLight ? "تفعيل الوضع الداكن" : "تفعيل الوضع الفاتح";
  btn.setAttribute("aria-label", btn.title);
}

function setMedStepTheme(theme) {
  const isLight = theme === "light";
  document.body.classList.toggle("light-mode", isLight);
  document.documentElement.style.colorScheme = isLight ? "light" : "dark";
  syncThemeIcon();
  try {
    localStorage.setItem(STORAGE_KEYS.theme, isLight ? "light" : "dark");
  } catch (e) {}
}

function toggleDarkMode() {
  const currentlyLight = document.body.classList.contains("light-mode");
  setMedStepTheme(currentlyLight ? "dark" : "light");
}

function setMedStepPalette(palette) {
  const legacyMap = { professional: "vibrant", elegant: "violet" };
  const requestedPalette = legacyMap[palette] || palette;
  const allowedPalettes = ["violet", "vibrant", "bold"];
  const selectedPalette = allowedPalettes.includes(requestedPalette) ? requestedPalette : "vibrant";
  document.body.dataset.palette = selectedPalette;
  const selector = document.getElementById("paletteSelect");
  if (selector) selector.value = selectedPalette;
  try {
    localStorage.setItem(STORAGE_KEYS.palette, selectedPalette);
  } catch (e) {}
}

try {
  const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
  setMedStepTheme(savedTheme === "light" ? "light" : "dark");
} catch (e) {
  setMedStepTheme("dark");
}

try {
  const savedPalette = localStorage.getItem(STORAGE_KEYS.palette);
  setMedStepPalette(savedPalette || "vibrant");
} catch (e) {
  setMedStepPalette("vibrant");
}

applyMedStepPreferences();

// =====================================
// مؤقت التركيز Pomodoro
// =====================================

function toggleMinimizeTimer() {
  const timerBox = document.getElementById("floatingTimerModal");
  const btn = document.getElementById("timerCollapseBtn");

  if (!timerBox) return;

  const isMinimized = timerBox.classList.toggle("minimized");

  if (btn) {
    btn.textContent = isMinimized ? "+" : "_";
  }
}

function updateTimerDisplay() {
  const display = document.getElementById("timerDisplay");
  if (!display) return;
  const safeSeconds = Math.max(0, seconds);
  const digits = [...(Math.floor(safeSeconds / 60).toString().padStart(2, "0") + (safeSeconds % 60).toString().padStart(2, "0"))];
  if (!display.querySelector(".timer-flip-digit")) {
    display.innerHTML = digits.map((digit, index) => (index === 2 ? '<span class="timer-flip-separator" aria-hidden="true">:</span>' : "") + createTimerFlipDigit(digit)).join("");
  }
  const digitNodes = display.querySelectorAll(".timer-flip-digit");
  digits.forEach((digit, index) => {
    const node = digitNodes[index];
    if (!node || node.dataset.value === digit) return;
    const previousDigit = node.dataset.value;
    node.dataset.value = digit;
    node.querySelector(".timer-flip-top .timer-flip-value").textContent = digit;
    node.querySelector(".timer-flip-bottom .timer-flip-value").textContent = digit;
    const flapValue = node.querySelector(".timer-flip-flap .timer-flip-value");
    flapValue.textContent = previousDigit;
    node.classList.remove("is-flipping");
    void node.offsetWidth;
    node.classList.add("is-flipping");
    window.setTimeout(() => { flapValue.textContent = digit; node.classList.remove("is-flipping"); }, 500);
  });
  display.setAttribute("aria-label", `${Math.floor(safeSeconds / 60)} دقيقة و${safeSeconds % 60} ثانية متبقية`);
}

function createTimerFlipDigit(value) {
  return `<span class="timer-flip-digit" data-value="${value}" aria-hidden="true">` +
    `<span class="timer-flip-top"><span class="timer-flip-value">${value}</span></span>` +
    `<span class="timer-flip-bottom"><span class="timer-flip-value">${value}</span></span>` +
    `<span class="timer-flip-flap"><span class="timer-flip-value">${value}</span></span></span>`;
}

function stopTimerInterval() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
  timerRunning = false;
  targetEndTime = null;
  quizTimerActive = false;
  const toggleBtn = document.getElementById("timerToggleBtn");
  if (toggleBtn) { toggleBtn.textContent = "ابدأ المؤقت"; toggleBtn.disabled = false; }
}

function toggleTimer() {
  if (timerRunning) return;
  if (seconds <= 0) seconds = (isBreakMode ? 5 : 25) * 60;
  timerRunning = true;
  targetEndTime = Date.now() + seconds * 1000;
  const toggleBtn = document.getElementById("timerToggleBtn");
  if (toggleBtn) { toggleBtn.textContent = "يعمل"; toggleBtn.disabled = true; }
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    seconds = Math.max(0, Math.ceil((targetEndTime - Date.now()) / 1000));
    updateTimerDisplay();
    if (seconds <= 0) {
      const finishedBreak = isBreakMode;
      stopTimerInterval();
      seconds = (isBreakMode ? 5 : 25) * 60;
      updateTimerDisplay();
      medStepAlert(finishedBreak ? "☕ انتهت الراحة!" : "⏰ انتهت الجلسة!");
    }
  }, 250);
}

function startQuizCountdown(minutes) {
  stopTimerInterval();
  const safeMinutes = Math.min(300, Math.max(1, Number(minutes) || 25));
  seconds = Math.round(safeMinutes * 60);
  isBreakMode = false;
  quizTimerActive = true;
  timerRunning = true;
  targetEndTime = Date.now() + seconds * 1000;
  updateTimerDisplay();
  const modeBtn = document.getElementById("timerModeBtn");
  if (modeBtn) modeBtn.style.display = "none";
  const resetBtn = document.getElementById("timerResetBtn");
  if (resetBtn) resetBtn.style.display = "none";
  timerInterval = setInterval(() => {
    seconds = Math.max(0, Math.ceil((targetEndTime - Date.now()) / 1000));
    updateTimerDisplay();
    if (seconds <= 0) {
      stopTimerInterval();
      if (focusQuiz) finishFocusQuiz();
    }
  }, 250);
}

function restoreTimerControls() {
  const modeBtn = document.getElementById("timerModeBtn");
  const resetBtn = document.getElementById("timerResetBtn");
  if (modeBtn) modeBtn.style.display = "";
  if (resetBtn) resetBtn.style.display = "";
}

function switchPomodoroMode() {
  stopTimerInterval();

  isBreakMode = !isBreakMode;

  seconds = (isBreakMode ? 5 : 25) * 60;

  const modeBtn = document.getElementById("timerModeBtn");

  if (modeBtn) {
    modeBtn.style.borderColor =
      isBreakMode ? "#22c55e" : "";
  }

  updateTimerDisplay();
}

function resetTimer() {
  stopTimerInterval();

  seconds = (isBreakMode ? 5 : 25) * 60;

  updateTimerDisplay();
}

// =====================================
// تشغيل الموقع عند تحميل الصفحة
// =====================================

// =====================================
// الاختبارات اليدوية المستقلة حسب المادة
const MANUAL_QUIZZES_KEY = "medstep_manual_quizzes";
let manualQuizzes = safeLoadArray(MANUAL_QUIZZES_KEY);
let manualQuizDraft = [];
let activeManualQuiz = null;
let activeManualIndex = 0;
let activeManualAnswers = [];
let manualAnswerLocked = false;

function persistManualQuizzes() {
  try { localStorage.setItem(MANUAL_QUIZZES_KEY, JSON.stringify(manualQuizzes)); return true; }
  catch (error) { medStepAlert("تعذّر حفظ الاختبار. قد تكون مساحة التخزين ممتلئة."); return false; }
}
function addManualQuestion() {
  const prompt = document.getElementById("manualQuestionText").value.trim();
  const keys = ["a","b","c","d"];
  const options = Object.fromEntries(keys.map(k=>[k,document.getElementById("manualOption"+k.toUpperCase()).value.trim()]));
  const status = document.getElementById("manualQuestionEntryStatus") || document.getElementById("manualQuizStatus");
  if (!prompt || keys.some(k=>!options[k])) {
    status.textContent="اكتب السؤال واملأ الخيارات الأربعة أولاً.";
    status.className="quiz-settings-status is-warning";
    return;
  }
  manualQuizDraft.push({prompt,options,correctOption:document.getElementById("manualCorrectOption").value,explanation:document.getElementById("manualExplanation").value.trim()});
  ["manualQuestionText","manualOptionA","manualOptionB","manualOptionC","manualOptionD","manualExplanation"].forEach(id=>document.getElementById(id).value="");
  document.getElementById("manualQuestionEditorTitle").textContent="السؤال "+(manualQuizDraft.length+1);
  status.textContent="تمت إضافة السؤال. يمكنك إدخال السؤال التالي مباشرة.";
  status.className="quiz-settings-status is-success";
  renderManualDraft();
}
function renderManualDraft() {
  const box=document.getElementById("manualDraftQuestions"); if(!box)return;
  box.innerHTML=manualQuizDraft.map((q,i)=>'<div class="manual-draft-item"><span><strong>'+(i+1)+'.</strong> '+escapeHTML(q.prompt)+'</span><button type="button" class="btn-small-ghost" onclick="removeManualDraftQuestion('+i+')">حذف</button></div>').join("");
}
function removeManualDraftQuestion(i) { manualQuizDraft.splice(i,1); document.getElementById("manualQuestionEditorTitle").textContent="السؤال "+(manualQuizDraft.length+1); renderManualDraft(); }
function saveManualQuiz() {
  const title=document.getElementById("manualQuizTitle").value.trim(), subject=document.getElementById("manualQuizSubject").value, lectureId=document.getElementById("manualQuizLecture")?.value || null, status=document.getElementById("manualQuizStatus");
  const durationMinutes = Math.min(300, Math.max(1, Number(document.getElementById("manualQuizDuration")?.value) || 25));
  if(!title||!manualQuizDraft.length){status.textContent="أدخل اسم الاختبار وأضف سؤالاً واحداً على الأقل.";status.className="quiz-settings-status is-warning";return;}
  try { localStorage.setItem("medstep_last_manual_quiz_lecture_id", lectureId || ""); } catch (error) {}
  manualQuizzes.unshift({id:generateUniqueId(),title,subject,lectureId,durationMinutes,questions:manualQuizDraft.map(q=>({...q})),createdAt:new Date().toISOString()});
  if(!persistManualQuizzes()){manualQuizzes.shift();return;}
  manualQuizDraft=[]; document.getElementById("manualQuizTitle").value=""; document.getElementById("manualQuestionEditorTitle").textContent="السؤال الأول";
  status.textContent="تم حفظ الاختبار بنجاح.";status.className="quiz-settings-status is-success";renderManualDraft();renderManualQuizzes();
}
let manualQuizLibrarySubject = "";
let manualQuizLibraryLectureId = "";

function openManualQuizSubject(subject) {
  manualQuizLibrarySubject = String(subject || "");
  manualQuizLibraryLectureId = "";
  renderManualQuizzes();
}

function openManualQuizLecture(lectureId) {
  manualQuizLibraryLectureId = String(lectureId || "");
  renderManualQuizzes();
}

function backManualQuizLibrary() {
  if (manualQuizLibraryLectureId) manualQuizLibraryLectureId = "";
  else manualQuizLibrarySubject = "";
  renderManualQuizzes();
}

function renderManualQuizLibraryNavigation() {
  const nav = document.getElementById("manualQuizLibraryNav");
  if (!nav) return;
  if (!manualQuizLibrarySubject) {
    nav.innerHTML = '<span class="card-library-path is-current">المواد</span>';
    return;
  }
  const lecture = manualQuizLibraryLectureId && manualQuizLibraryLectureId !== "__unlinked__"
    ? lectures.find(item => String(item.id) === manualQuizLibraryLectureId)
    : null;
  nav.innerHTML = `
    <button type="button" class="card-library-back" onclick="backManualQuizLibrary()">← ${manualQuizLibraryLectureId ? "المحاضرات" : "المواد"}</button>
    <span class="card-library-separator">/</span>
    <button type="button" class="card-library-crumb" onclick="openManualQuizSubject('${escapeAttr(manualQuizLibrarySubject)}')">${escapeHTML(manualQuizLibrarySubject)}</button>
    ${manualQuizLibraryLectureId ? '<span class="card-library-separator">/</span><span class="card-library-path is-current">'+(lecture ? escapeHTML(lecture.name || "محاضرة بلا عنوان") : "اختبارات غير مرتبطة بمحاضرة")+'</span>' : ""}
  `;
}

function renderManualQuizzes() {
  renderQuizLandingLibrary();
  renderLectureProgressStats();
  const box = document.getElementById("manualQuizList");
  if (!box) return;
  renderManualQuizLibraryNavigation();
  const subjects = [...new Set(manualQuizzes.map(q => String(q.subject || "عام")))]
    .sort((a, b) => a.localeCompare(b, "ar"));

  if (!manualQuizLibrarySubject) {
    box.className = "card-library-list";
    box.innerHTML = subjects.length ? subjects.map(subject => {
      const count = manualQuizzes.filter(q => String(q.subject || "عام") === subject).length;
      return `<button type="button" class="card-library-row" onclick="openManualQuizSubject('${escapeAttr(subject)}')">
        <span class="card-library-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg></span>
        <span class="card-library-row-title">${escapeHTML(subject)}</span>
        <span class="card-library-row-count">${count} اختبار</span>
        <span class="card-library-chevron">‹</span>
      </button>`;
    }).join("") : '<p class="card-library-empty">لا توجد اختبارات محفوظة بعد.</p>';
    return;
  }

  const subjectQuizzes = manualQuizzes.filter(q => String(q.subject || "عام") === manualQuizLibrarySubject);
  if (!manualQuizLibraryLectureId) {
    const groups = new Map();
    subjectQuizzes.forEach(quiz => {
      const lecture = quiz.lectureId
        ? lectures.find(item => String(item.id) === String(quiz.lectureId))
        : null;
      const key = lecture ? String(lecture.id) : "__unlinked__";
      if (!groups.has(key)) groups.set(key, { lecture, quizzes: [] });
      groups.get(key).quizzes.push(quiz);
    });
    const rows = [...groups.entries()]
      .filter(([key]) => key !== "__unlinked__")
      .sort((a, b) => String(a[1].lecture?.name || "").localeCompare(String(b[1].lecture?.name || ""), "ar"))
      .map(([key, group]) => `<button type="button" class="card-library-row" onclick="openManualQuizLecture('${escapeAttr(key)}')">
        <span class="card-library-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v6h5M9 13h6M9 17h6"/></svg></span>
        <span class="card-library-row-title">${escapeHTML(group.lecture?.name || "محاضرة بلا عنوان")}</span>
        <span class="card-library-row-count">${group.quizzes.length} اختبار</span>
        <span class="card-library-chevron">‹</span>
      </button>`);
    const unlinked = groups.get("__unlinked__");
    if (unlinked) rows.push(`<button type="button" class="card-library-row" onclick="openManualQuizLecture('__unlinked__')">
      <span class="card-library-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 4h3v16H5zM11 4h3v16h-3zM17 4h3v16h-3z"/></svg></span>
      <span class="card-library-row-title">اختبارات غير مرتبطة بمحاضرة</span>
      <span class="card-library-row-count">${unlinked.quizzes.length} اختبار</span>
      <span class="card-library-chevron">‹</span>
    </button>`);
    box.className = "card-library-list";
    box.innerHTML = rows.join("") || '<p class="card-library-empty">لا توجد اختبارات ضمن هذه المادة.</p>';
    return;
  }

  const selectedQuizzes = subjectQuizzes.filter(quiz => {
    const linked = quiz.lectureId && lectures.some(item => String(item.id) === String(quiz.lectureId));
    return manualQuizLibraryLectureId === "__unlinked__" ? !linked : String(quiz.lectureId || "") === manualQuizLibraryLectureId;
  });
  box.className = "manual-quiz-list";
  box.innerHTML = selectedQuizzes.length ? selectedQuizzes.map(q => {
    const linkedLecture = q.lectureId ? lectures.find(item => String(item.id) === String(q.lectureId)) : null;
    const lectureLabel = linkedLecture ? '<p class="card-lecture-tag">📖 '+escapeHTML(linkedLecture.name || "محاضرة بلا عنوان")+'</p>' : '';
    return '<article class="manual-quiz-card"><div><span class="manual-quiz-subject">'+escapeHTML(q.subject || "عام")+'</span><h4>'+escapeHTML(q.title)+'</h4>'+lectureLabel+'<p>'+q.questions.length+' سؤال</p></div><div class="manual-quiz-actions"><button type="button" class="btn btn-primary" onclick="startManualQuiz(&quot;'+escapeAttr(q.id)+'&quot;)">ابدأ الاختبار</button><button type="button" class="btn-small-ghost" onclick="deleteManualQuiz(&quot;'+escapeAttr(q.id)+'&quot;)">حذف</button></div></article>';
  }).join("") : '<p class="card-library-empty">لا توجد اختبارات في هذا القسم.</p>';
}
async function deleteManualQuiz(id) { if(!(await medStepConfirm("هل تريد حذف هذا الاختبار؟")))return;const old=manualQuizzes;manualQuizzes=manualQuizzes.filter(q=>String(q.id)!==String(id));if(!persistManualQuizzes())manualQuizzes=old;renderManualQuizzes(); }
function startManualQuiz(id) {
  const quiz = manualQuizzes.find(item => String(item.id) === String(id));
  if (!quiz || !Array.isArray(quiz.questions) || !quiz.questions.length) return;
  startFocusQuiz(quiz, "manual");
}

let smartQuizQuestions = [];
let focusQuiz = null;
let focusQuizSource = null;
let focusQuizMode = "training";
let focusQuizIndex = 0;
let focusQuizAnswers = [];
let focusQuizConfirmed = [];

function getSelectedQuizMode(source = focusQuizSource) {
  if (source === "study-review") return "training";
  const selectorId = source === "manual" ? "manualQuizRunMode" : "quizRunMode";
  return document.getElementById(selectorId)?.value === "exam" ? "exam" : "training";
}

function startFocusQuiz(quiz, source) {
  if (!quiz || !Array.isArray(quiz.questions) || !quiz.questions.length) return;
  const normalizedQuestions = quiz.questions.map(q => ({
    ...q,
    correctOption: String(q?.correctOption || "").toLowerCase()
  }));
  const validQuestions = normalizedQuestions.filter(q =>
    q && q.prompt && q.options && ["a","b","c","d"].every(k => q.options[k] !== undefined)
    && ["a","b","c","d"].includes(q.correctOption)
  );
  if (!validQuestions.length) {
    medStepAlert("لا توجد أسئلة صالحة لبدء الاختبار.");
    return;
  }

  focusQuiz = { ...quiz, questions: validQuestions };
  focusQuizSource = source;
  focusQuizMode = getSelectedQuizMode(source);
  focusQuizIndex = 0;
  focusQuizAnswers = Array(validQuestions.length).fill(null);
  focusQuizConfirmed = Array(validQuestions.length).fill(false);
  document.body.classList.add("quiz-mode");
  const overlay = document.getElementById("quizFocusOverlay");
  if (!overlay) return;
  overlay.hidden = false;
  renderFocusQuizQuestion();
  startQuizCountdown(quiz.durationMinutes || 25);
}

function renderFocusQuizQuestion() {
  const overlay = document.getElementById("quizFocusOverlay");
  if (!overlay || !focusQuiz) return;
  const q = focusQuiz.questions[focusQuizIndex];
  if (!q) return;

  const mode = focusQuizMode;
  const selected = focusQuizAnswers[focusQuizIndex];
  const confirmed = focusQuizConfirmed[focusQuizIndex];
  const options = ["a","b","c","d"].map(key => {
    const classes = ["focus-answer-option"];
    if (selected === key) classes.push("selected");
    if (confirmed && mode === "training" && key === q.correctOption) classes.push("correct");
    if (confirmed && mode === "training" && selected === key && key !== q.correctOption) classes.push("incorrect");
    return `<button type="button" class="${classes.join(" ")}" ${confirmed && mode === "training" ? "disabled" : ""} onclick="selectFocusQuizAnswer('${key}')"><strong>${key.toUpperCase()}.</strong> ${escapeHTML(q.options[key])}</button>`;
  }).join("");

  const answeredCount = focusQuizAnswers.filter(Boolean).length;
  const feedback = confirmed
    ? (mode === "training"
        ? `<div class="focus-feedback"><strong>${selected === q.correctOption ? "إجابة صحيحة ✓" : "الإجابة الصحيحة: " + q.correctOption.toUpperCase()}</strong>${q.explanation ? "<p>" + escapeHTML(q.explanation) + "</p>" : ""}</div>`
        : '<div class="focus-feedback">تم تثبيت إجابتك. ستظهر النتيجة بعد إنهاء الاختبار.</div>')
    : "";

  overlay.innerHTML = `
    <div class="focus-quiz-shell">
      <header class="focus-quiz-header">
        <div><span class="focus-quiz-eyebrow">${mode === "exam" ? "وضع امتحاني" : "وضع تدريبي"}</span><h2>${escapeHTML(focusQuiz.title || "اختبار MedStep")}</h2><p>${escapeHTML(focusQuiz.subject || "اختبار ذكي")}</p></div>
        <button type="button" class="btn-small-ghost" onclick="closeFocusQuiz(true)">✕ إنهاء</button>
      </header>
      <div class="focus-quiz-progress-meta"><span>السؤال ${focusQuizIndex + 1} من ${focusQuiz.questions.length}</span><span>${answeredCount} إجابة منجزة</span></div>
      <div class="focus-quiz-progress"><span style="width:${((focusQuizIndex + 1) / focusQuiz.questions.length) * 100}%"></span></div>
      <main class="focus-quiz-question">
        <span class="focus-question-number">السؤال ${focusQuizIndex + 1}</span>
        <h3>${escapeHTML(q.prompt)}</h3>
        <div class="focus-quiz-options">${options}</div>
        ${feedback}
        <div class="focus-quiz-controls">
          <button type="button" class="btn-small-ghost" onclick="moveFocusQuiz(-1)" ${focusQuizIndex === 0 ? "disabled" : ""}>السابق</button>
          ${!confirmed
            ? '<button type="button" class="btn btn-primary" onclick="confirmFocusQuizAnswer()" ' + (!selected ? "disabled" : "") + '>تأكيد الإجابة</button>'
            : (focusQuizIndex === focusQuiz.questions.length - 1
                ? '<button type="button" class="btn btn-primary" onclick="finishFocusQuiz()">إنهاء وعرض النتيجة</button>'
                : '<button type="button" class="btn btn-primary" onclick="moveFocusQuiz(1)">السؤال التالي</button>')}
        </div>
      </main>
      <p class="focus-quiz-hint">${mode === "exam" ? "لن تظهر الإجابات الصحيحة إلا بعد إنهاء الاختبار." : "ستظهر صحة إجابتك وتفسيرها بعد التأكيد."}</p>
    </div>`;
}

function selectFocusQuizAnswer(key) {
  if (!focusQuiz || focusQuizConfirmed[focusQuizIndex]) return;
  if (!["a","b","c","d"].includes(key)) return;
  focusQuizAnswers[focusQuizIndex] = key;
  renderFocusQuizQuestion();
}

function confirmFocusQuizAnswer() {
  if (!focusQuiz || !focusQuizAnswers[focusQuizIndex]) return;
  focusQuizConfirmed[focusQuizIndex] = true;
  renderFocusQuizQuestion();
}

function moveFocusQuiz(direction) {
  if (!focusQuiz) return;
  const next = focusQuizIndex + direction;
  if (next < 0 || next >= focusQuiz.questions.length) return;
  if (focusQuizMode === "training" && direction > 0 && !focusQuizConfirmed[focusQuizIndex]) return;
  focusQuizIndex = next;
  renderFocusQuizQuestion();
}

function restartCompletedFocusQuiz() {
  if (!focusQuiz) return;
  const quizToRestart = focusQuiz;
  const sourceToRestart = focusQuizSource;
  startFocusQuiz(quizToRestart, sourceToRestart);
}

function finishFocusQuiz() {
  if (!focusQuiz) return;
  const completedQuiz = focusQuiz;
  const completedQuestions = completedQuiz.questions;
  const completedAnswers = [...focusQuizAnswers];
  stopTimerInterval();
  restoreTimerControls();
  const overlay = document.getElementById("quizFocusOverlay");
  const total = focusQuiz.questions.length;
  const score = focusQuiz.questions.reduce((sum, q, i) => sum + (focusQuizAnswers[i] === q.correctOption ? 1 : 0), 0);
  if (focusQuizSource === "manual" || focusQuizSource === "smart") {
    saveLectureQuizResult(completedQuiz, completedQuestions, completedAnswers, score);
    renderQuizPerformanceAnalytics();
  } else if (focusQuizSource === "study-review") {
    saveStudyReviewProgress(completedQuiz, completedAnswers);
  }
  const details = focusQuiz.questions.map((q, i) => {
    const chosen = focusQuizAnswers[i];
    const correct = q.correctOption;
    return `<article class="focus-review-item ${chosen === correct ? "is-correct" : "is-incorrect"}">
      <h4>${i + 1}. ${escapeHTML(q.prompt)}</h4>
      <p>إجابتك: <strong>${chosen ? chosen.toUpperCase() + " — " + escapeHTML(q.options[chosen]) : "لم تتم الإجابة"}</strong></p>
      <p>الإجابة الصحيحة: <strong>${correct.toUpperCase()} — ${escapeHTML(q.options[correct])}</strong></p>
      ${q.explanation ? "<p class=\"focus-review-explanation\">" + escapeHTML(q.explanation) + "</p>" : ""}
    </article>`;
  }).join("");

  overlay.innerHTML = `<div class="focus-quiz-shell focus-result-shell">
    <div class="focus-result-heading"><span>اكتمل الاختبار</span><h2>نتيجتك</h2><strong>${score} / ${total}</strong><p>${Math.round(score / total * 100)}% إجابات صحيحة</p></div>
    <div class="focus-review-list"><h3>مراجعة الإجابات</h3>${details}</div>
    <div class="focus-result-actions"><button type="button" class="btn" onclick="restartCompletedFocusQuiz()">↻ إعادة الاختبار</button><button type="button" class="btn btn-primary" onclick="closeFocusQuiz(false); returnToLectureAfterQuiz(&quot;${escapeAttr(completedQuiz.lectureId || "")}&quot;)">العودة إلى المحاضرة</button></div>
  </div>`;
}

function returnToLectureAfterQuiz(lectureId) {
  if (!lectureId) { showAppView("quizzes"); return; }
  const lecture = lectures.find(item => String(item.id) === String(lectureId));
  if (lecture) returnToLectureDetails(lecture.id);
  else showAppView("quizzes");
}

async function closeFocusQuiz(askConfirm) {
  if (!focusQuiz) return;
  if (askConfirm && !(await medStepConfirm("هل تريد إنهاء الاختبار والعودة؟", "إنهاء الاختبار"))) return;
  stopTimerInterval();
  restoreTimerControls();
  document.body.classList.remove("quiz-mode");
  const overlay = document.getElementById("quizFocusOverlay");
  if (overlay) { overlay.hidden = true; overlay.innerHTML = ""; }
  focusQuiz = null;
  focusQuizSource = null;
  focusQuizMode = "training";
  focusQuizIndex = 0;
  focusQuizAnswers = [];
  focusQuizConfirmed = [];
}

function closeManualQuiz() {
  if (focusQuizSource === "manual") closeFocusQuiz(false);
  const box = document.getElementById("manualQuizRunner");
  if (box) { box.hidden = true; box.innerHTML = ""; }
}

// إعداد الاختبارات الذكية - المرحلة الأولى
// =====================================

function getQuizCandidateCards() {
  const selectedSubject = document.getElementById("quizSubjectSelect")?.value || quizSettings.subject || "الكل";
  return selectedSubject === "الكل" ? [...cards] : cards.filter(card => card.subject === selectedSubject);
}



// =====================================
// مخطط الدراسة الذكي
// =====================================

function getLocalDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function saveStudyPlan() {
  try {
    localStorage.setItem(STORAGE_KEYS.studyPlan, JSON.stringify(studyPlan));
    return true;
  } catch (error) {
    medStepAlert("تعذّر حفظ مخطط الدراسة في هذا المتصفح. لم يتم اعتماد التغيير.");
    return false;
  }
}

function initStudyPlanner() {
  const dateInput = document.getElementById("studyTaskDate");
  if (dateInput && !dateInput.value) dateInput.value = getLocalDateString();

  const list = document.getElementById("studyPlannerSubjects");
  if (list) {
    const subjects = [...new Set([
      ...subjectNames,
      ...lectureSubjectNames,
      ...cards.map(card => String(card.subject || "عام")),
      ...lectures.map(item => String(item.subject || "عام"))
    ])].filter(Boolean).sort((a, b) => a.localeCompare(b, "ar"));
    list.innerHTML = subjects.map(name =>
      `<option value="${escapeAttr(name)}"></option>`
    ).join("");
  }
  renderStudyTaskLectureOptions();
  loadStudyPlannerSettings();
  renderStudyPlanner();
}

function renderStudyTaskLectureOptions(selectedId) {
  const select = document.getElementById("studyTaskLecture");
  const subjectInput = document.getElementById("studyTaskSubject");
  if (!select) return;
  const currentId = selectedId !== undefined ? String(selectedId || "") : select.value;
  const enteredSubject = String(subjectInput?.value || "").trim();
  const resolvedSubject = enteredSubject ? resolveLectureSubject(enteredSubject) : "";
  const matchingLectures = resolvedSubject
    ? lectures.filter(lecture =>
        resolveLectureSubject(lecture.subject || "غير مصنف") === resolvedSubject
      )
    : [];
  select.innerHTML = [
    '<option value="">بدون ربط بمحاضرة</option>',
    ...matchingLectures.map(lecture =>
      `<option value="${escapeAttr(lecture.id)}">${escapeHTML(lecture.name || "محاضرة بدون اسم")}</option>`
    )
  ].join("");
  if (matchingLectures.some(lecture => String(lecture.id) === currentId)) {
    select.value = currentId;
  } else {
    select.value = "";
  }
  select.disabled = !resolvedSubject || matchingLectures.length === 0;
  const hint = document.getElementById("studyTaskLectureHint");
  if (hint) {
    hint.textContent = !resolvedSubject
      ? "اختر المادة أولاً لعرض محاضراتها."
      : matchingLectures.length
        ? "يمكنك ترك هذا الحقل دون اختيار."
        : "لا توجد محاضرات محفوظة لهذه المادة حالياً.";
  }
}

function syncStudyTaskSubjectFromLecture() {
  const select = document.getElementById("studyTaskLecture");
  const subjectInput = document.getElementById("studyTaskSubject");
  const lecture = lectures.find(item => String(item.id) === String(select?.value || ""));
  if (!lecture || !subjectInput) return;
  subjectInput.value = resolveLectureSubject(lecture.subject || "غير مصنف");
  renderStudyTaskLectureOptions(lecture.id);
}

function getStudyTaskLectureName(task) {
  if (!task?.lectureId) return "";
  const lecture = lectures.find(item => String(item.id) === String(task.lectureId));
  return lecture ? String(lecture.name || "محاضرة بدون اسم") : "";
}

function addStudyTask() {
  const titleInput = document.getElementById("studyTaskTitle");
  const subjectInput = document.getElementById("studyTaskSubject");
  const dateInput = document.getElementById("studyTaskDate");
  const durationInput = document.getElementById("studyTaskDuration");
  const lectureInput = document.getElementById("studyTaskLecture");
  const status = document.getElementById("studyPlannerStatus");
  if (!titleInput || !dateInput || !durationInput) return;

  const title = titleInput.value.trim();
  const date = dateInput.value;
  const duration = Number(durationInput.value);

  if (!title) {
    if (status) status.textContent = "اكتب اسم المهمة أولاً.";
    titleInput.focus();
    return;
  }
  if (!date || Number.isNaN(Date.parse(date + "T00:00:00"))) {
    if (status) status.textContent = "حدد موعد إنجاز صحيحاً.";
    dateInput.focus();
    return;
  }
  if (!Number.isFinite(duration) || duration < 5 || duration > 1440) {
    if (status) status.textContent = "المدة يجب أن تكون بين 5 و1440 دقيقة.";
    durationInput.focus();
    return;
  }

  const task = {
    id: generateUniqueId(),
    title,
    subject: subjectInput?.value.trim() || "عام",
    lectureId: lectureInput?.value || null,
    date,
    duration,
    completed: false,
    createdAt: new Date().toISOString()
  };

  studyPlan.unshift(task);
  if (!saveStudyPlan()) {
    studyPlan.shift();
    return;
  }

  titleInput.value = "";
  durationInput.value = "45";
  if (lectureInput) lectureInput.value = "";
  if (status) status.textContent = "تمت إضافة المهمة إلى مخططك.";
  renderStudyPlanner();
  titleInput.focus();
}

function toggleStudyTask(id) {
  const index = studyPlan.findIndex(task => String(task.id) === String(id));
  if (index < 0) return;
  const previous = studyPlan[index].completed;
  studyPlan[index].completed = !previous;
  if (!saveStudyPlan()) {
    studyPlan[index].completed = previous;
    return;
  }
  renderStudyPlanner();
}

function deleteStudyTask(id) {
  const index = studyPlan.findIndex(task => String(task.id) === String(id));
  if (index < 0) return;
  const removed = studyPlan.splice(index, 1)[0];
  if (!saveStudyPlan()) {
    studyPlan.splice(index, 0, removed);
    return;
  }
  renderStudyPlanner();
}

function getStudyWeekBounds(date = new Date()) {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const day = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - day);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return { start: getLocalDateString(start), end: getLocalDateString(end) };
}


function getPlannerSettingsFromUI() {
  const hours = Number(document.getElementById("plannerDailyHours")?.value);
  const days = [...document.querySelectorAll('input[name="plannerDay"]:checked')]
    .map(input => Number(input.value));
  if (!Number.isFinite(hours) || hours < 0.25 || hours > 24) {
    return { error: "حدد عدد ساعات بين 0.25 و24 ساعة يومياً." };
  }
  if (!days.length) return { error: "اختر يوماً واحداً على الأقل للدراسة." };
  return { dailyHours: hours, days };
}

function saveStudyPlannerSettings() {
  const status = document.getElementById("plannerScheduleStatus");
  const settings = getPlannerSettingsFromUI();
  if (settings.error) {
    if (status) status.textContent = settings.error;
    return false;
  }
  const previous = studyPlanSettings;
  studyPlanSettings = settings;
  try {
    localStorage.setItem(STORAGE_KEYS.studyPlanSettings, JSON.stringify(studyPlanSettings));
    if (status) status.textContent = "تم حفظ ساعات الدراسة وأيامك المفضلة.";
    return true;
  } catch (error) {
    studyPlanSettings = previous;
    if (status) status.textContent = "تعذّر حفظ الإعدادات في هذا المتصفح.";
    return false;
  }
}

function loadStudyPlannerSettings() {
  const hours = document.getElementById("plannerDailyHours");
  if (hours) hours.value = String(studyPlanSettings.dailyHours || 4);
  const selectedDays = Array.isArray(studyPlanSettings.days)
    ? studyPlanSettings.days.map(Number)
    : [1, 2, 3, 4, 5];
  document.querySelectorAll('input[name="plannerDay"]').forEach(input => {
    input.checked = selectedDays.includes(Number(input.value));
  });
}

function generateStudySchedule() {
  const status = document.getElementById("plannerScheduleStatus");
  const settings = getPlannerSettingsFromUI();
  if (settings.error) {
    if (status) status.textContent = settings.error;
    return;
  }
  const pending = studyPlan
    .filter(task => !task.completed)
    .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")) ||
      String(a.createdAt || "").localeCompare(String(b.createdAt || "")));
  if (!pending.length) {
    if (status) status.textContent = "لا توجد مهام غير منجزة لتوزيعها.";
    return;
  }

  const capacity = settings.dailyHours * 60;
  const allocations = new Map();
  const assignments = new Map();
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (const task of pending) {
    const duration = Math.max(5, Number(task.duration) || 45);
    let placed = false;
    const due = task.date ? new Date(task.date + "T00:00:00") : new Date(today);
    if (due < today) due.setTime(today.getTime());
    const cursor = new Date(today);

    while (cursor <= due) {
      const day = cursor.getDay();
      const dateKey = getLocalDateString(cursor);
      const used = allocations.get(dateKey) || 0;
      if (settings.days.includes(day) && duration <= capacity && used + duration <= capacity) {
        allocations.set(dateKey, used + duration);
        assignments.set(String(task.id), dateKey);
        placed = true;
        break;
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    if (!placed) assignments.set(String(task.id), "");
  }

  const previous = studyPlan.map(task => task.scheduledDate);
  studyPlan.forEach(task => {
    if (!task.completed && assignments.has(String(task.id))) {
      task.scheduledDate = assignments.get(String(task.id)) || "";
    }
  });
  if (!saveStudyPlan()) {
    studyPlan.forEach((task, index) => { task.scheduledDate = previous[index]; });
    return;
  }
  studyPlanSettings = settings;
  try { localStorage.setItem(STORAGE_KEYS.studyPlanSettings, JSON.stringify(studyPlanSettings)); } catch (e) {}

  const scheduled = [...assignments.values()].filter(Boolean).length;
  const unscheduled = pending.length - scheduled;
  if (status) status.textContent = unscheduled
    ? `تم توزيع ${scheduled} مهمة، وبقيت ${unscheduled} دون موعد مناسب قبل مواعيدها النهائية. جرّب زيادة الساعات أو أيام الدراسة.`
    : `تم توزيع جميع المهام (${scheduled}) وفق الساعات والأيام التي اخترتها.`;
  const filter = document.getElementById("studyPlannerFilter");
  if (filter) filter.value = "scheduled";
  renderStudyPlanner();
}

function changeStudyPlannerWeek(direction) {
  studyPlannerWeekOffset = direction === 0 ? 0 : studyPlannerWeekOffset + direction;
  renderStudyPlannerWeek();
}

function renderStudyPlannerWeek() {
  const grid = document.getElementById("plannerWeekGrid");
  const range = document.getElementById("plannerWeekRange");
  if (!grid) return;

  const anchor = new Date();
  anchor.setHours(0, 0, 0, 0);
  anchor.setDate(anchor.getDate() + studyPlannerWeekOffset * 7);
  const bounds = getStudyWeekBounds(anchor);
  const start = new Date(bounds.start + "T00:00:00");
  const end = new Date(start);
  end.setDate(end.getDate() + 6);

  if (range) {
    range.textContent = start.toLocaleDateString("ar", { day: "numeric", month: "long" }) +
      " — " + end.toLocaleDateString("ar", { day: "numeric", month: "long", year: "numeric" });
  }

  const today = getLocalDateString();
  const dayNames = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
  const cards = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const key = getLocalDateString(date);
    const tasks = studyPlan.filter(task => task.scheduledDate === key)
      .sort((a, b) => Number(a.completed) - Number(b.completed) ||
        String(a.title || "").localeCompare(String(b.title || ""), "ar"));
    const remaining = tasks.filter(task => !task.completed)
      .reduce((sum, task) => sum + Math.max(0, Number(task.duration) || 0), 0);
    const taskMarkup = tasks.length ? tasks.map(task => {
      const safeId = escapeAttr(task.id);
      return `<article class="planner-week-task ${task.completed ? "is-completed" : ""}">
        <button type="button" class="planner-task-check" onclick="toggleStudyTask('${safeId}')" aria-label="${task.completed ? "إلغاء الإنجاز" : "تحديد كمكتملة"}">${task.completed ? "✓" : ""}</button>
        <div class="planner-week-task-copy">
          <strong>${escapeHTML(task.title || "مهمة دراسية")}</strong>
          <span>${escapeHTML(task.subject || "عام")} · ${Math.max(0, Number(task.duration) || 0)} د</span>
          ${getStudyTaskLectureName(task) ? `<span class="planner-week-lecture">📖 ${escapeHTML(getStudyTaskLectureName(task))}</span>` : ""}
        </div>
      </article>`;
    }).join("") : '<p class="planner-week-empty">لا توجد مهام مجدولة</p>';
    const remainingLabel = remaining >= 60
      ? (remaining / 60).toFixed(1) + " س متبقية"
      : remaining + " د متبقية";
    return `<section class="planner-day-card ${key === today ? "is-today" : ""}">
      <header class="planner-day-heading">
        <div><strong>${dayNames[date.getDay()]}</strong><span>${date.toLocaleDateString("ar", { day: "numeric", month: "short" })}</span></div>
        <small>${remainingLabel}</small>
      </header>
      <div class="planner-day-tasks">${taskMarkup}</div>
      <footer>${tasks.length} مهمة</footer>
    </section>`;
  });
  grid.innerHTML = cards.join("");
}

function renderStudyPlanner() {
  renderHomeDashboard();
  renderLectureProgressStats();
  renderStudyAnalyticsDashboard();
  const list = document.getElementById("studyPlannerList");
  if (!list) return;
  renderStudyPlannerWeek();

  const today = getLocalDateString();
  const week = getStudyWeekBounds();
  const total = studyPlan.length;
  const completed = studyPlan.filter(task => task.completed).length;
  const pending = studyPlan.filter(task => !task.completed);
  const remainingMinutes = pending.reduce((sum, task) => sum + (Number(task.duration) || 0), 0);
  const progress = total ? Math.round((completed / total) * 100) : 0;

  const totalEl = document.getElementById("plannerTotal");
  const completedEl = document.getElementById("plannerCompleted");
  const remainingEl = document.getElementById("plannerRemaining");
  const hoursEl = document.getElementById("plannerHours");
  const bar = document.getElementById("plannerProgressBar");
  const progressText = document.getElementById("plannerProgressText");
  if (totalEl) totalEl.textContent = total;
  if (completedEl) completedEl.textContent = completed;
  if (remainingEl) remainingEl.textContent = pending.length;
  if (hoursEl) hoursEl.textContent = remainingMinutes >= 60
    ? `${(remainingMinutes / 60).toFixed(1)} س`
    : `${remainingMinutes} د`;
  if (bar) bar.style.width = progress + "%";
  if (progressText) progressText.textContent = total
    ? `أنجزت ${progress}% من مهامك المسجلة.`
    : "أضف أول مهمة لتبدأ بتنظيم دراستك.";

  const filter = document.getElementById("studyPlannerFilter")?.value || "all";
  let visible = [...studyPlan];
  if (filter === "today") visible = visible.filter(task => task.date === today);
  if (filter === "week") visible = visible.filter(task => task.date >= week.start && task.date < week.end);
  if (filter === "scheduled") visible = visible.filter(task => Boolean(task.scheduledDate));
  if (filter === "pending") visible = visible.filter(task => !task.completed);
  if (filter === "completed") visible = visible.filter(task => task.completed);

  visible.sort((a, b) =>
    String(a.date || "").localeCompare(String(b.date || "")) ||
    Number(a.completed) - Number(b.completed) ||
    String(a.title || "").localeCompare(String(b.title || ""), "ar")
  );

  if (!visible.length) {
    list.innerHTML = '<div class="planner-empty"><span>🗓️</span><strong>لا توجد مهام في هذا العرض</strong><p>أضف مهمة جديدة أو اختر تصفية مختلفة.</p></div>';
    return;
  }

  list.innerHTML = visible.map(task => {
    const safeId = escapeAttr(task.id);
    const taskDate = String(task.date || "");
    const dateLabel = taskDate === today
      ? "اليوم"
      : taskDate
        ? new Date(taskDate + "T00:00:00").toLocaleDateString("ar", { weekday: "long", day: "numeric", month: "short" })
        : "موعد غير محدد";
    const overdue = !task.completed && taskDate && taskDate < today;
    const scheduledLabel = task.scheduledDate ? new Date(task.scheduledDate + "T00:00:00").toLocaleDateString("ar", { weekday: "long", day: "numeric", month: "short" }) : "";
    return `
      <article class="planner-task ${task.completed ? "is-completed" : ""} ${overdue ? "is-overdue" : ""}">
        <button type="button" class="planner-task-check" onclick="toggleStudyTask('${safeId}')" aria-label="${task.completed ? "إلغاء الإنجاز" : "تحديد كمكتملة"}">${task.completed ? "✓" : ""}</button>
        <div class="planner-task-content">
          <strong>${escapeHTML(task.title || "مهمة دراسية")}</strong>
          <div class="planner-task-meta">
            <span>📚 ${escapeHTML(task.subject || "عام")}</span>
            ${getStudyTaskLectureName(task) ? `<span class="planner-task-lecture">📖 ${escapeHTML(getStudyTaskLectureName(task))}</span>` : ""}
            <span>📅 الموعد النهائي: ${escapeHTML(dateLabel)}</span>
            ${scheduledLabel ? `<span>🗓️ الجدول: ${escapeHTML(scheduledLabel)}</span>` : ""}
            <span>⏱️ ${Math.max(0, Number(task.duration) || 0)} دقيقة</span>
            ${overdue ? '<span class="planner-overdue-label">متأخرة</span>' : ""}
          </div>
        </div>
        <button type="button" class="planner-task-delete" onclick="deleteStudyTask('${safeId}')" aria-label="حذف المهمة" title="حذف المهمة">حذف</button>
      </article>
    `;
  }).join("");
}

function renderHomeDashboard() {
  const dateEl = document.getElementById("homeWelcomeDate");
  if (!dateEl) return;
  const now = new Date();
  const today = getLocalDateString(now);
  dateEl.textContent = now.toLocaleDateString("ar", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const dueCount = cards.filter(card => isCardDue(card, now)).length;
  const todayTasks = studyPlan.filter(task => task.date === today || task.scheduledDate === today);
  const uniqueTodayTasks = [...new Map(todayTasks.map(task => [String(task.id), task])).values()];
  const completedToday = uniqueTodayTasks.filter(task => task.completed).length;
  const pendingToday = uniqueTodayTasks.filter(task => !task.completed);
  const progress = uniqueTodayTasks.length ? Math.round(completedToday / uniqueTodayTasks.length * 100) : 0;

  const dueEl = document.getElementById("homeDueCards");
  const dueHint = document.getElementById("homeDueHint");
  const tasksEl = document.getElementById("homeTasksCount");
  const tasksHint = document.getElementById("homeTasksHint");
  const lecturesEl = document.getElementById("homeLecturesCount");
  const percentEl = document.getElementById("homeProgressPercent");
  const barEl = document.getElementById("homeProgressBar");
  const captionEl = document.getElementById("homeProgressCaption");
  if (dueEl) dueEl.textContent = dueCount;
  if (dueHint) dueHint.textContent = dueCount ? "بطاقات جديدة أو مستحقة الآن" : (cards.length ? "أحسنت، لا توجد مراجعات مستحقة" : "أضف بطاقاتك لتبدأ المراجعة");
  if (tasksEl) tasksEl.textContent = pendingToday.length;
  if (tasksHint) tasksHint.textContent = uniqueTodayTasks.length ? completedToday + " من " + uniqueTodayTasks.length + " مهام مكتملة" : "لم تخطط لمهام اليوم بعد";
  if (lecturesEl) lecturesEl.textContent = lectures.length;
  if (percentEl) percentEl.textContent = progress + "%";
  if (barEl) barEl.style.width = progress + "%";
  if (captionEl) captionEl.textContent = uniqueTodayTasks.length
    ? (completedToday === uniqueTodayTasks.length ? "رائع! أنجزت كل مهام اليوم." : "أنجزت " + completedToday + " من " + uniqueTodayTasks.length + " مهام اليوم.")
    : "أضف مهاماً إلى خطة الدراسة لتتابع تقدمك اليومي.";

  const tasksBox = document.getElementById("homeTodayTasks");
  if (tasksBox) {
    tasksBox.innerHTML = pendingToday.length
      ? pendingToday.slice(0, 4).map(task => {
          const safeId = escapeAttr(task.id);
          return '<div class="home-task-row"><button type="button" class="home-task-check" onclick="toggleStudyTask(\'' + safeId + '\')" aria-label="إنجاز المهمة"></button><div class="home-task-copy"><strong>' + escapeHTML(task.title || "مهمة دراسية") + '</strong><span>' + escapeHTML(task.subject || "عام") + ' · ' + Math.max(0, Number(task.duration) || 0) + ' دقيقة</span></div></div>';
        }).join("")
      : '<div class="home-empty-state"><span>✦</span><strong>' + (uniqueTodayTasks.length ? "أنجزت مهام اليوم كلها!" : "يومك يبدأ بخطوة") + '</strong><p>' + (uniqueTodayTasks.length ? "يمكنك الآن متابعة المراجعة أو قراءة محاضرة." : "أضف مهمة دراسية وحدد لها وقتاً من مخطط الدراسة.") + '</p><button type="button" onclick="showAppView(\'planner\')">تنظيم مهامي ←</button></div>';
  }

  const recentBox = document.getElementById("homeRecentLecture");
  if (recentBox) {
    let lastId = "";
    try { lastId = localStorage.getItem("medstep_last_lecture_id") || ""; } catch (error) {}
    const recent = lectures.find(lecture => String(lecture.id) === String(lastId)) || lectures[lectures.length - 1];
    if (recent) {
      recentBox.innerHTML = '<div class="home-recent-file"><span class="home-file-icon">▤</span><div><strong>' + escapeHTML(recent.name || "محاضرة بدون عنوان") + '</strong><span>' + escapeHTML(resolveLectureSubject(recent.subject || "غير مصنف")) + '</span></div></div><button type="button" class="home-resume-button" onclick="resumeHomeLecture(\'' + escapeAttr(recent.id) + '\')">متابعة المحاضرة ←</button>';
    } else {
      recentBox.innerHTML = '<div class="home-empty-state"><span>▤</span><strong>مكتبتك بانتظار أول محاضرة</strong><p>أضف ملفات محاضراتك لتجمع دراستك في مكان واحد.</p><button type="button" onclick="openDrawerTab(\'lect\')">إضافة محاضرة ←</button></div>';
    }
  }
}

function resumeHomeLecture(id) {
  showAppView("lectures");
  openLectureDetails(id);
}


function toggleMainNavigation(force) {
  const isMobile = window.matchMedia("(max-width: 760px)").matches;
  const toggle = document.getElementById("mainNavigationToggle");
  if (isMobile) {
    const shouldOpen = typeof force === "boolean" ? force : !document.body.classList.contains("main-nav-open");
    document.body.classList.toggle("main-nav-open", shouldOpen);
    if (toggle) toggle.setAttribute("aria-expanded", shouldOpen ? "true" : "false");
  } else {
    if (typeof force === "boolean" && force === false) return;
    document.body.classList.toggle("main-nav-collapsed");
    if (toggle) toggle.setAttribute("aria-expanded", document.body.classList.contains("main-nav-collapsed") ? "true" : "false");
  }
}

function showAppView(viewName) {
  // Close the mobile navigation drawer before switching the visible workspace.
  if (window.matchMedia("(max-width: 760px)").matches) {
    document.body.classList.remove("main-nav-open");
    const navigationToggle = document.getElementById("mainNavigationToggle");
    if (navigationToggle) navigationToggle.setAttribute("aria-expanded", "false");
  }
  const views = {
    home: document.getElementById("homeView"),
    lectures: document.getElementById("lecturesView"),
    stats: document.getElementById("statsView"),
    cards: document.getElementById("cardsView"),
    quizzes: document.getElementById("quizzesView"),
    focus: document.getElementById("focusView"),
    planner: document.getElementById("plannerView"),
    translator: document.getElementById("translatorView"),
    settings: document.getElementById("settingsView")
  };
  if (!views[viewName]) return;
  if (viewName !== "stats") document.getElementById("lectureRelatedResultsPanel")?.remove();
  if (viewName !== "planner") document.getElementById("lectureRelatedTasksPanel")?.remove();
  const animatedPageViews = new Set(["lectures", "cards", "quizzes", "focus", "planner", "translator"]);
  Object.entries(views).forEach(([name, element]) => {
    if (!element) return;
    element.classList.remove("view-enter");
    element.classList.toggle("active", name === viewName);
  });
  if (animatedPageViews.has(viewName)) {
    const targetView = views[viewName];
    void targetView.offsetWidth;
    targetView.classList.add("view-enter");
  }
  document.querySelectorAll(".main-nav-btn[data-view]").forEach(button => {
    const active = button.dataset.view === viewName;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (viewName === "quizzes" && typeof initQuizSetup === "function") initQuizSetup();
  if (viewName === "settings" && typeof populateLectureThumbnailSettings === "function") populateLectureThumbnailSettings();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function toggleSettingsView() {
  const settingsView = document.getElementById("settingsView");
  if (!settingsView) return;
  if (settingsView.classList.contains("active")) {
    showAppView("home");
  } else {
    showAppView("settings");
  }
}

function openQuizSetup() {
  showAppView("quizzes");
  const section = document.getElementById("quizSetupSection");
  if (!section) return;
  section.scrollIntoView({ behavior: "smooth", block: "start" });
  document.getElementById("quizSubjectSelect")?.focus({ preventScroll: true });
}

function initQuizSetup() {
  const lectureSelect = document.getElementById("quizLectureSelect");
  const countSelect = document.getElementById("quizQuestionCount");
  if (!lectureSelect || !countSelect) return;
  const previous = lectureSelect.value || quizSettings.lectureId || "";
  const available = [...lectures].sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""),"ar"));
  lectureSelect.innerHTML = ['<option value="">اختر محاضرة من مكتبتك</option>', ...available.map(item=>'<option value="'+escapeAttr(item.id)+'">'+escapeHTML(item.name||"محاضرة بلا عنوان")+' — '+escapeHTML(resolveLectureSubject(item.subject||"عام"))+'</option>')].join("");
  lectureSelect.value = available.some(item=>String(item.id)===String(previous)) ? String(previous) : "";
  countSelect.value = ["5","10","15"].includes(String(quizSettings.questionCount)) ? String(quizSettings.questionCount) : "5";
  const difficulty=document.getElementById("quizDifficulty");
  if(difficulty) difficulty.value=["سهل","متوسط","صعب"].includes(quizSettings.difficulty)?quizSettings.difficulty:"متوسط";
  updateQuizSetupSummary();
  syncQuizPickerButtons();
}
function updateQuizSetupSummary() {
  const summary=document.getElementById("quizSetupSummary"), select=document.getElementById("quizLectureSelect"), count=document.getElementById("quizQuestionCount");
  if(!summary||!select||!count)return;
  const lecture=lectures.find(item=>String(item.id)===String(select.value));
  summary.innerHTML=lecture?'<div class="quiz-summary-item"><span>المحاضرة المختارة</span><strong>'+escapeHTML(lecture.name||"محاضرة")+'</strong></div><div class="quiz-summary-item"><span>عدد الأسئلة</span><strong>'+Number(count.value)+'</strong></div>':'<p>اختر محاضرة أولاً لتوليد أسئلة من محتوى ملف PDF.</p>';
  const status=document.getElementById("quizSettingsStatus"); if(status)status.textContent="";
}
function saveQuizSettings() {
  const lectureId=document.getElementById("quizLectureSelect")?.value||"", count=Number(document.getElementById("quizQuestionCount")?.value||5), difficulty=document.getElementById("quizDifficulty")?.value||"متوسط", status=document.getElementById("quizSettingsStatus");
  if(!lectureId){if(status){status.textContent="اختر محاضرة أولاً.";status.className="quiz-settings-status is-warning";}return;}
  quizSettings={lectureId,questionCount:count,difficulty};
  try{localStorage.setItem(STORAGE_KEYS.quizSettings,JSON.stringify(quizSettings));if(status){status.textContent="تم حفظ إعدادات التوليد.";status.className="quiz-settings-status is-success";}}
  catch(error){if(status){status.textContent="تعذّر حفظ الإعدادات في هذا المتصفح.";status.className="quiz-settings-status is-warning";}}
}

const QUIZ_WORKER_URL = "https://medstep-quiz.zeynmuhammed97.workers.dev/generate";
const QUIZ_APPROVED_STORAGE_KEY = "medstep_approved_quiz_questions";
let smartQuizMeta = null;

async function extractLectureTextForQuiz(lecture) {
  if(!lecture) throw new Error("لم يتم العثور على المحاضرة.");
  if(!(/pdf/i.test(String(lecture.type||""))||/\.pdf$/i.test(String(lecture.name||"")))) throw new Error("توليد الاختبارات يدعم حالياً ملفات PDF فقط.");
  if(!window.pdfjsLib) throw new Error("أداة قراءة PDF غير جاهزة. أعد تحميل الصفحة.");
  const source=lecture.sessionUrl||sessionLectureUrls.get(String(lecture.id))||lecture.dataUrl;
  if(!source) throw new Error("ملف المحاضرة غير متاح في هذه الجلسة. أعد رفع ملف PDF من جهازك.");
  const response=await fetch(source); if(!response.ok) throw new Error("تعذّر الوصول إلى ملف المحاضرة. أعد رفعه ثم حاول مجدداً.");
  const pdf=await window.pdfjsLib.getDocument({data:await response.arrayBuffer()}).promise;
  if(pdf.numPages>50) throw new Error("المحاضرة تتجاوز حد 50 صفحة الحالي.");
  const pages=[];
  for(let n=1;n<=pdf.numPages;n++){
    const page=await pdf.getPage(n), rawContent=await page.getTextContent();
    const content=rebuildPdfReaderTextContent(rawContent);
    const items=content.items.filter(x=>typeof x.str==="string"&&x.str.trim());
    const text=items.map(x=>x.str).join("\n").replace(/\s+\n/g,"\n").trim();
    if(text)pages.push("— الصفحة "+n+" —\n"+text);
  }
  const text=pages.join("\n\n").trim();
  if(text.length<100)throw new Error("لم يُعثر على نص كافٍ. قد يكون PDF مصوّراً ويحتاج OCR، وهي ميزة غير متاحة حالياً.");
  if(text.length>30000)throw new Error("نص المحاضرة يتجاوز حد 30 ألف حرف في الخدمة الحالية.");
  return text;
}
function renderGeneratedQuizQuestions(questions){
  const output=document.getElementById("quizGeneratedQuestions");if(!output)return;
  output.innerHTML=questions.map((item,i)=>{
    const opts=["a","b","c","d"].map(k=>'<li class="quiz-option '+(k===item.correctOption?"is-correct":"")+'"><strong>'+k.toUpperCase()+'.</strong><span>'+escapeHTML(item.options[k])+'</span>'+(k===item.correctOption?'<span class="quiz-correct-label">الإجابة الصحيحة</span>':"")+'</li>').join("");
    return '<article class="quiz-generated-card"><h3>السؤال '+(i+1)+'</h3><p class="quiz-generated-prompt">'+escapeHTML(item.prompt)+'</p><ol class="quiz-generated-options" type="a">'+opts+'</ol><div class="quiz-generated-explanation"><strong>التفسير:</strong><p>'+escapeHTML(item.explanation||"—")+'</p></div></article>';
  }).join("");
  output.hidden=false;
  output.insertAdjacentHTML("beforeend",'<div class="smart-quiz-start-row"><button type="button" class="btn btn-primary" onclick="startSmartQuizFocus()">▶ ابدأ الاختبار</button><button type="button" class="btn" onclick="saveGeneratedLectureQuiz()">💾 حفظ ضمن اختباراتي</button></div>');
}
function startSmartQuizFocus(){
  if(!smartQuizQuestions.length||!smartQuizMeta)return;
  startFocusQuiz({id:smartQuizMeta.id,title:smartQuizMeta.title,subject:smartQuizMeta.subject,lectureId:smartQuizMeta.lectureId,durationMinutes:25,questions:smartQuizQuestions},"smart");
}
function saveGeneratedLectureQuiz(){
  if(!smartQuizQuestions.length||!smartQuizMeta)return;
  if(manualQuizzes.some(q=>String(q.id)===String(smartQuizMeta.id)))return;
  const quiz={id:smartQuizMeta.id,title:smartQuizMeta.title,subject:smartQuizMeta.subject,lectureId:smartQuizMeta.lectureId,durationMinutes:25,questions:smartQuizQuestions.map(q=>({...q})),createdAt:new Date().toISOString(),generatedBy:"MedStep AI"};
  manualQuizzes.unshift(quiz);if(!persistManualQuizzes()){manualQuizzes.shift();return;}renderManualQuizzes();
  const status=document.getElementById("quizSettingsStatus");if(status){status.textContent="تم حفظ الاختبار وربطه بالمحاضرة ضمن اختباراتك.";status.className="quiz-settings-status is-success";}
}
async function generateSmartQuiz(){
  const status=document.getElementById("quizSettingsStatus"),button=document.getElementById("quizGenerateBtn"),output=document.getElementById("quizGeneratedQuestions");
  const lectureId=document.getElementById("quizLectureSelect")?.value||"",lecture=lectures.find(x=>String(x.id)===lectureId);
  const count=Math.min(15,Math.max(1,Number(document.getElementById("quizQuestionCount")?.value||5))),difficulty=document.getElementById("quizDifficulty")?.value||"متوسط";
  if(!status||!button||!output)return;
  if(!lecture){status.textContent="اختر محاضرة أولاً.";status.className="quiz-settings-status is-warning";return;}
  button.disabled=true;button.textContent="جارٍ استخراج المحاضرة...";status.textContent="يُستخرج النص من PDF داخل متصفحك أولاً.";status.className="quiz-settings-status";output.hidden=true;output.innerHTML="";
  try{
    const lectureText=await extractLectureTextForQuiz(lecture);
    button.textContent="جارٍ توليد الأسئلة...";
    const response=await fetch(QUIZ_WORKER_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({lectureText,count,subject:resolveLectureSubject(lecture.subject||"عام"),difficulty})});
    let data;try{data=await response.json();}catch{throw new Error("وصل رد غير مفهوم من خدمة التوليد.");}
    if(!response.ok||data.success===false)throw new Error(data.error||"فشل طلب توليد الأسئلة (HTTP "+response.status+").");
    if(!Array.isArray(data.questions))throw new Error("صيغة الأسئلة المستلمة غير صحيحة.");
    const letters=["a","b","c","d"];
    smartQuizQuestions=data.questions.slice(0,count).map(q=>{
      const answer=Number(q.correctAnswer);
      if(!q||typeof q.question!=="string"||!Array.isArray(q.options)||q.options.length!==4||!Number.isInteger(answer)||answer<0||answer>3||q.options.some(x=>typeof x!=="string"||!x.trim()))return null;
      return {prompt:q.question.trim(),options:Object.fromEntries(letters.map((k,i)=>[k,q.options[i].trim()])),correctOption:letters[answer],explanation:String(q.explanation||"")};
    }).filter(Boolean);
    if(!smartQuizQuestions.length)throw new Error("لم تصل أسئلة متوافقة مع نظام الاختبارات.");
    smartQuizMeta={id:generateUniqueId(),lectureId:String(lecture.id),subject:resolveLectureSubject(lecture.subject||"عام"),title:"اختبار ذكي: "+(lecture.name||"محاضرة")};
    renderGeneratedQuizQuestions(smartQuizQuestions);
    status.textContent="تم إنشاء "+smartQuizQuestions.length+" سؤالاً من المحاضرة. يمكنك بدء الاختبار أو حفظه.";
    status.className="quiz-settings-status is-success";
  }catch(error){status.textContent=error.message||"حدث خطأ أثناء توليد الاختبار.";status.className="quiz-settings-status is-warning";}
  finally{button.disabled=false;button.textContent="🧠 توليد أسئلة من المحاضرة";}
}
// =====================================
// تشغيل الموقع عند تحميل الصفحة
// =====================================

updateTimerDisplay();
initStudyPlanner();
renderCardSubjectOptions();
renderCardLectureOptions();
renderManualQuizSubjectOptions();
initQuizSetup();
updateCardStats();
renderSubjects();
renderCards();
renderHomeDashboard();
renderQuizPerformanceAnalytics();
renderLectures();
renderManualQuizzes();
initQuizPickers();
renderQuizLandingLibrary();


// Quick actions for the compact MedStep AI toolbar.

async function medStepAIRunExtractionDiagnostic() {
  const id = medStepAICurrentLectureId;
  const lecture = lectures.find(item => String(item.id) === String(id));
  const pageInput = document.getElementById("medstepAIDiagnosticPage");
  const output = document.getElementById("medstepAIDiagnosticOutput");
  const button = document.getElementById("medstepAIDiagnosticButton");
  if (!lecture || !output || !window.MedStepAIEngine?.diagnosePdfPage) return;
  const source = lecture.sessionUrl || sessionLectureUrls.get(id) || lecture.dataUrl;
  if (!source) { output.value = "ملف المحاضرة غير متاح. أعد رفعه من جهازك أولاً."; return; }
  const pageNumber = Math.max(1, Number(pageInput?.value) || 1);
  if (button) { button.disabled = true; button.textContent = "جارٍ الفحص…"; }
  output.value = "يجري استخراج بيانات الصفحة محلياً…";
  try {
    const result = await window.MedStepAIEngine.diagnosePdfPage(source, pageNumber);
    if (id !== medStepAICurrentLectureId) return;

    // Send only the bounded PDF.js glyph metadata, never lecture text or PDF bytes.
    const diagnosticBaseUrl = new URL(QUIZ_WORKER_URL).origin;
    const upload = await fetch(diagnosticBaseUrl + "/diagnostics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pageNumber: result.pageNumber,
        pageCount: result.pageCount,
        itemCount: result.itemCount,
        itemDetails: result.itemDetails
      })
    });
    let saved;
    try { saved = await upload.json(); }
    catch { throw new Error("وصل رد غير مفهوم من خدمة حفظ التشخيص."); }
    if (!upload.ok || !saved.success || !saved.reportUrl) {
      throw new Error(saved.error || "تعذّر حفظ تقرير التشخيص.");
    }

    window.medStepAIDiagnosticData = {
      pageNumber: result.pageNumber,
      pageCount: result.pageCount,
      itemCount: result.itemCount,
      itemDetails: (result.itemDetails || []).slice(0, 250)
    };

    const sections = [
      "تم إنشاء تقرير التشخيص وحفظ نسخة مؤقتة في KV لمدة 10 دقائق.",
      saved.githubSaved ? "تم أيضاً حفظ نسخة دائمة في مستودع GitHub الخاص." : "لم يتم حفظ نسخة GitHub: " + (saved.githubError || "سبب غير محدد."),
      saved.githubUrl ? "رابط نسخة GitHub: " + saved.githubUrl : "",
      "رابط التقرير المؤقت (صالح لمدة 10 دقائق):",
      saved.reportUrl,
      "",
      "إذا تعذرت قراءة الرابط، اضغط «تنزيل ملف التشخيص» وارفع الملف هنا.",
      "الملف يحتوي بيانات عناصر PDF.js المحدودة فقط، وليس ملف PDF.",
      "",
      "عدد العناصر المرسلة: " + Math.min(result.itemDetails?.length || 0, 250)
    ];
    output.value = sections.join("\n");
  } catch (error) {
    output.value = "تعذّر إرسال التشخيص تلقائياً: " + (error?.message || "خطأ غير معروف");
  } finally {
    if (button) { button.disabled = false; button.textContent = "استخراج التشخيص"; }
  }
}

function medStepAICopyDiagnostic() {
  const output = document.getElementById("medstepAIDiagnosticOutput");
  if (!output || !output.value) return;
  output.focus();
  output.select();
  try {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(output.value).then(() => {
        const button = document.getElementById("medstepAICopyDiagnosticButton");
        if (button) { const old = button.textContent; button.textContent = "تم النسخ"; setTimeout(() => button.textContent = old, 1400); }
      }).catch(() => {});
    }
  } catch (error) {}
}

function medStepAIDownloadDiagnostic() {
  const data = window.medStepAIDiagnosticData;
  if (!data) {
    medStepAlert("شغّل التشخيص أولاً حتى يصبح الملف جاهزاً.");
    return;
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "medstep-diagnostic-page-" + data.pageNumber + ".json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}


function medStepAIHideSuggestions() {
  const input = document.getElementById("medstepAIQuestion");
  const panel = input?.closest(".medstep-ai-chat-panel");
  panel?.classList.remove("has-input-focus");
  input?.blur();
}

function medStepAIUseQuickAction(action) {
  const input = document.getElementById("medstepAIQuestion");
  if (!input || medStepAIActiveAbortController) return;
  const chatPanel = input.closest(".medstep-ai-chat-panel");
  chatPanel?.classList.remove("has-input-focus");
  const prompts = {
    explain: "اشرح لي المفهوم الأساسي في هذه المحاضرة بطريقة مبسطة، مع مثال تعليمي.",
    summarize: "لخّص المحاضرة المحددة كاملة اعتماداً على نصها المستخرج، ولا تطلب مني لصق فقرة. رتّب الملخص إلى فكرة عامة، عناوين رئيسية وفرعية، أهم النقاط والتفاصيل، ثم خلاصة للمراجعة. حافظ على المصطلحات العلمية ولا تخترع معلومات غير موجودة بالمصدر.",
    rewrite: "أعد صياغة الفقرة التي سأرسلها بلغة عربية واضحة وسلسة مناسبة لطالب الطب، مع الحفاظ الكامل على المعنى العلمي والمصطلحات الأساسية. لا تحذف فكرة مهمة ولا تضف معلومة جديدة. بعد الصياغة، أضف توضيحاً قصيراً للمصطلحات الصعبة عند الحاجة.",
    compare: "قارن بين أهم مفهومين مرتبطين بسؤالي في جدول أو نقاط واضحة.",
    quiz: "أنشئ جلسة تدريب من محتوى المحاضرة بأسئلة متنوعة تقيس الفهم والتذكر والتطبيق. اطرح سؤالاً واحداً فقط في كل رسالة، وانتظر إجابتي، ثم قيّمها واشرح سبب صحة الإجابة مع الإشارة إلى صفحة المصدر إن توفرت. لا تكشف الإجابة قبل أن أجيب.",
    flashcards: "استخرج أهم المعلومات وحوّلها إلى بطاقات مراجعة بصيغة سؤال وجواب واضحة.",
    plan: "اقترح خطة مذاكرة عملية لهذا الموضوع مع تقسيمه إلى جلسات ومراجعة."
  };
  if (action === "rewrite") { input.value = "أعد صياغة الفقرة التالية بلغة أوضح مع الحفاظ على المعنى العلمي:\n"; input.placeholder = "الصق الفقرة بعد هذا الطلب..."; input.setSelectionRange?.(input.value.length, input.value.length); medStepAISyncSendButton(); return; }
  if (action === "organize-all") input.value = "رتب المحاضرة كاملة";
  else if (action === "organize-topic") input.value = "رتب الفقرة المتعلقة بـ ";
  else if (action === "search") {
    input.value = "";
    input.placeholder = "اكتب كلمة أو موضوعاً للبحث في المحاضرة";
  } else if (prompts[action]) {
    input.value = prompts[action];
    input.blur();
    medStepAISearchLecture(medStepAICurrentLectureId);
    return;
  }
  if (typeof input.setSelectionRange === "function") {
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }
  medStepAISyncSendButton();
}


// =====================================
// واجهة الاختبارات المختصرة والقوائم الداخلية
// =====================================
function showQuizLanding() {
  const landing = document.getElementById("quizLanding");
  const smart = document.getElementById("quizSetupSection");
  const manual = document.getElementById("manualQuizPanel");
  if (landing) landing.hidden = false;
  if (smart) smart.hidden = true;
  if (manual) manual.hidden = true;
  document.getElementById("quizzesView")?.scrollIntoView({behavior:"smooth",block:"start"});
}
function showQuizCreator(type) {
  const landing = document.getElementById("quizLanding");
  const smart = document.getElementById("quizSetupSection");
  const manual = document.getElementById("manualQuizPanel");
  if (landing) landing.hidden = true;
  if (smart) smart.hidden = type !== "smart";
  if (manual) manual.hidden = type !== "manual";
  if (type === "smart") { initQuizSetup(); syncQuizPickerButtons(); }
  if (type === "manual") { renderManualQuizSubjectOptions(); renderManualQuizLectureOptions(); syncQuizPickerButtons(); }
  (type === "smart" ? smart : manual)?.scrollIntoView({behavior:"smooth",block:"start"});
}
function renderQuizLandingLibrary() {
  const box = document.getElementById("quizLandingLibrary");
  if (!box) return;
  if (!Array.isArray(manualQuizzes) || !manualQuizzes.length) {
    box.innerHTML = '<p class="quiz-library-empty">لا توجد اختبارات محفوظة بعد.</p>';
    return;
  }
  box.innerHTML = '<div class="quiz-landing-list">' + manualQuizzes.slice(0,5).map(q => {
    const subject = escapeHTML(q.subject || "عام");
    const title = escapeHTML(q.title || "اختبار");
    const count = Array.isArray(q.questions) ? q.questions.length : 0;
    return '<article class="quiz-landing-item"><div><strong>'+title+'</strong><small>'+subject+' · '+count+' أسئلة</small></div><button type="button" onclick="startManualQuiz(&quot;'+escapeAttr(q.id)+'&quot;)">ابدأ</button></article>';
  }).join("") + '</div><button type="button" class="quiz-library-manage" onclick="toggleQuizSavedLibrary()">إدارة الاختبارات المحفوظة</button>';
}
function toggleQuizSavedLibrary() {
  const panel = document.getElementById("quizFullSavedLibrary");
  if (!panel) return;
  panel.hidden = !panel.hidden;
  if (!panel.hidden) {
    renderManualQuizzes();
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}
let activeQuizPickerId = "";
function initQuizPickers() {
  const ids = ["quizLectureSelect","quizQuestionCount","quizDifficulty","quizRunMode","manualQuizRunMode","manualQuizSubject","manualQuizLecture","manualCorrectOption"];
  const view = document.getElementById("quizzesView");
  if (!view) return;
  let modal = document.getElementById("quizPickerModal");
  if (!modal) {
    modal = document.createElement("section");
    modal.id = "quizPickerModal";
    modal.className = "quiz-picker-modal";
    modal.hidden = true;
    modal.setAttribute("aria-hidden","true");
    modal.innerHTML = '<div class="quiz-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="quizPickerTitle"><div class="quiz-picker-heading"><h3 id="quizPickerTitle">اختيار</h3><button type="button" class="quiz-picker-close" onclick="closeQuizPicker()" aria-label="إغلاق">×</button></div><div id="quizPickerOptions" class="quiz-picker-options"></div></div>';
    document.body.appendChild(modal);
    modal.addEventListener("click", event => { if (event.target === modal) closeQuizPicker(); });
  }
  ids.forEach(id => {
    const select = document.getElementById(id);
    if (!select) return;
    select.hidden = true;
    select.dataset.quizPickerSource = "true";
    let trigger = document.getElementById(id+"PickerButton");
    if (!trigger) {
      trigger = document.createElement("button");
      trigger.type = "button";
      trigger.id = id+"PickerButton";
      trigger.className = "quiz-picker-trigger";
      trigger.setAttribute("aria-haspopup","dialog");
      trigger.setAttribute("aria-controls","quizPickerModal");
      trigger.addEventListener("click", () => openQuizPicker(id));
      select.insertAdjacentElement("afterend", trigger);
    }
    select.addEventListener("change", syncQuizPickerButtons);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      closeQuizPicker();
      closeManualQuestionModal();
    }
  });
  const questionModal = document.getElementById("manualQuestionModal");
  if (questionModal && questionModal.parentElement !== document.body) {
    document.body.appendChild(questionModal);
    questionModal.addEventListener("click", event => { if (event.target === questionModal) closeManualQuestionModal(); });
  }
  syncQuizPickerButtons();
}
function syncQuizPickerButtons() {
  ["quizLectureSelect","quizQuestionCount","quizDifficulty","quizRunMode","manualQuizRunMode","manualQuizSubject","manualQuizLecture","manualCorrectOption"].forEach(id => {
    const select = document.getElementById(id), trigger = document.getElementById(id+"PickerButton");
    if (!select || !trigger) return;
    const option = [...select.options].find(item => item.value === select.value);
    const value = option ? option.textContent.trim() : (id === "manualQuizLecture" ? "بدون ربط بمحاضرة" : "اختر");
    const labels = {quizLectureSelect:"اختر المحاضرة",quizQuestionCount:"عدد الأسئلة",quizDifficulty:"الصعوبة",quizRunMode:"نمط الاختبار",manualQuizRunMode:"نمط الاختبار",manualQuizSubject:"اختر المادة",manualQuizLecture:"اختر المحاضرة",manualCorrectOption:"الإجابة الصحيحة"};
    trigger.innerHTML = '<span>'+escapeHTML(value || labels[id])+'</span><span aria-hidden="true">⌄</span>';
    trigger.setAttribute("aria-label", labels[id]+": "+(value || "غير محدد"));
  });
}
function openQuizPicker(selectId) {
  const select = document.getElementById(selectId), modal = document.getElementById("quizPickerModal");
  const optionsBox = document.getElementById("quizPickerOptions");
  if (!select || !modal || !optionsBox) return;
  activeQuizPickerId = selectId;
  const titles = {quizLectureSelect:"اختيار المحاضرة",quizQuestionCount:"عدد الأسئلة",quizDifficulty:"مستوى الصعوبة",quizRunMode:"نمط الاختبار",manualQuizRunMode:"نمط الاختبار",manualQuizSubject:"اختيار المادة",manualQuizLecture:"اختيار المحاضرة",manualCorrectOption:"الإجابة الصحيحة"};
  document.getElementById("quizPickerTitle").textContent = titles[selectId] || "اختيار";
  optionsBox.innerHTML = [...select.options].map(option => '<button type="button" class="quiz-picker-option'+(option.value===select.value?' is-selected':'')+'" data-value="'+escapeAttr(option.value)+'"><span>'+escapeHTML(option.textContent.trim())+'</span>'+(option.value===select.value?'<span aria-hidden="true">✓</span>':'')+'</button>').join("");
  optionsBox.querySelectorAll(".quiz-picker-option").forEach(button => button.addEventListener("click", () => selectQuizPickerOption(button.dataset.value)));
  modal.hidden = false;
  modal.setAttribute("aria-hidden","false");
}
function closeQuizPicker() {
  const modal = document.getElementById("quizPickerModal");
  if (!modal) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden","true");
  activeQuizPickerId = "";
}
function selectQuizPickerOption(value) {
  const select = document.getElementById(activeQuizPickerId);
  if (!select) return closeQuizPicker();
  select.value = value;
  select.dispatchEvent(new Event("change",{bubbles:true}));
  syncQuizPickerButtons();
  closeQuizPicker();
}


function openManualQuestionModal() {
  const modal = document.getElementById("manualQuestionModal");
  if (!modal) return;
  modal.hidden = false;
  modal.setAttribute("aria-hidden","false");
  document.body.classList.add("manual-question-modal-open");
  // لا نفتح لوحة المفاتيح تلقائياً؛ تظهر فقط عند لمس حقل الكتابة.
}
function closeManualQuestionModal() {
  const modal = document.getElementById("manualQuestionModal");
  if (!modal) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden","true");
  document.body.classList.remove("manual-question-modal-open");
}

// Keep the storage estimate visible after the lecture library is rendered.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => { void renderLectureStorageInfo(); }, { once: true });
} else {
  void renderLectureStorageInfo();
}
