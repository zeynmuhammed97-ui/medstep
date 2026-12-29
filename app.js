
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
    input.type = item.inputType === "password" ? "password" : "text";
    input.value = item.defaultValue || "";
    input.placeholder = item.placeholder || "";
    input.setAttribute("aria-label", item.inputLabel || "إدخال النص");
  }
  if (cancel) cancel.hidden = item.kind === "alert";
  if (accept) accept.textContent = item.acceptLabel || (item.kind === "alert" ? "حسناً" : item.kind === "confirm" ? "تأكيد" : "حفظ");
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
  if (input?.type === "password") input.value = "";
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
const medStepStudyPreview = window.MedStepStudyPreview;

function safeLoadArray(key) {
  if (medStepStudyPreview) return [];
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

const subjectRegistry = window.MedStepSubjects;
let subjectCatalog = medStepStudyPreview ? new Map() : loadLocalSubjectCatalog();

function loadLocalSubjectCatalog() {
  try { return subjectRegistry.fromStorage(key => localStorage.getItem(key)); }
  catch { return new Map(); }
}

function resolveLectureSubject(value) {
  return subjectRegistry.resolve(value, subjectCatalog);
}

function studySubjectReferences() {
  const plans = medStepStudyPreview?.plans || safeLoadArray("medstep_smart_planner_v1");
  return [...lectures, ...cards, ...manualQuizzes, ...studyPlan, ...plans, ...getLectureQuizResults()]
    .map(record => typeof record?.subject === "string" ? record.subject.trim() : "").filter(Boolean);
}

function getStudySubjectNames() {
  return subjectRegistry.names(subjectCatalog, studySubjectReferences());
}

function studySubjectReference(name) {
  return subjectRegistry.reference(name, subjectCatalog);
}

async function storeSubjectChange(from, to) {
  const action = { from, to, id: "~subject:" + generateUniqueId(), references: studySubjectReferences() };
  if (medStepStudyPreview) {
    const saved = await medStepStudyPreview.changeSubject(action);
    if (!medStepStudyPreview.active) throw new Error("انتهت جلسة الحساب.");
    subjectCatalog = subjectRegistry.catalog(saved);
  } else {
    const update = () => {
      const saved = subjectRegistry.change(loadLocalSubjectCatalog(), action);
      localStorage.setItem(subjectRegistry.key, JSON.stringify(saved));
      subjectCatalog = subjectRegistry.catalog(saved);
    };
    if (navigator.locks) await navigator.locks.request(subjectRegistry.key, update);
    else update();
  }
  refreshSubjectViews(from, to);
}

async function enterStudySubject(name) {
  const reference = studySubjectReference(name);
  if (reference || !name || name === subjectRegistry.uncategorized) return reference;
  await storeSubjectChange("", name);
  return studySubjectReference(name);
}

function refreshSubjectViews(from, to) {
  if (from) {
    for (const id of ["lectureSubjectInput", "lectureFilterSelect", "subject", "manualQuizSubject", "focusSubjectSelect", "smartPlanSubject", "studyTaskSubject"]) {
      const field = document.getElementById(id);
      if (field?.value !== from) continue;
      if (field instanceof HTMLSelectElement && to && ![...field.options].some(option => option.value === to)) {
        field.add(new Option(to, to));
      }
      field.value = to;
    }
    if (cardLibrarySubject === from) cardLibrarySubject = to || subjectRegistry.uncategorized;
    if (manualQuizLibrarySubject === from) manualQuizLibrarySubject = to || subjectRegistry.uncategorized;
    if (currentFilter === from) currentFilter = to || "الكل";
  }
  refreshStudySubjectLists();
  renderCardSubjectOptions();
  renderManualQuizSubjectOptions();
  renderLectures();
  renderSubjects();
  renderCards();
  renderManualQuizzes();
  renderQuizLandingLibrary();
  renderAccountQuizResults();
  renderQuizPerformanceAnalytics();
  window.refreshSmartPlannerSubjects?.();
  window.MedStepFocus?.refresh();
  renderSubjectManager();
}

let subjectBeingEdited = "";
let subjectBeingDeleted = "";
let savingSubject = false;

function resetSubjectManager() {
  subjectBeingEdited = "";
  subjectBeingDeleted = "";
  const dialog = document.getElementById("medstepSubjectDialog");
  const form = dialog.querySelector("form");
  form.hidden = false;
  form.reset();
  form.querySelector('[type="submit"]').textContent = "إضافة مادة";
  form.querySelector("[data-cancel-subject-edit]").hidden = true;
  dialog.querySelector("#medstepSubjectDelete").hidden = true;
  dialog.querySelector("#medstepSubjectStatus").textContent = "";
}

function renderSubjectManager() {
  const dialog = document.getElementById("medstepSubjectDialog");
  if (!dialog?.open) return;
  const list = document.getElementById("medstepSubjectList");
  list.replaceChildren(...getStudySubjectNames().map(name => {
    const row = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = name;
    label.dir = "auto";
    row.append(label);
    for (const [verb, action] of [["تعديل", "edit"], ["حذف", "delete"]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-ghost";
      button.textContent = verb;
      button.setAttribute("aria-label", verb + " " + name);
      button.dataset.subjectAction = action;
      button.dataset.subjectName = name;
      row.append(button);
    }
    return row;
  }));
}

async function saveSubjectEdit(from, to) {
  if (savingSubject) return;
  const dialog = document.getElementById("medstepSubjectDialog");
  const status = document.getElementById("medstepSubjectStatus");
  const form = dialog.querySelector("form");
  savingSubject = true;
  form.inert = true;
  dialog.querySelector("#medstepSubjectList").inert = true;
  dialog.querySelector("#medstepSubjectDelete").inert = true;
  status.textContent = "جارٍ الحفظ…";
  try {
    if (from !== to) await storeSubjectChange(from, to);
    resetSubjectManager();
    status.textContent = to ? (from ? "تم تعديل اسم المادة." : "تمت إضافة المادة.") : "تم حذف المادة.";
  } catch (error) {
    status.textContent = error?.code || !error?.message ? "تعذّر حفظ التغيير. حاول مجدداً." : error.message;
  } finally {
    savingSubject = false;
    form.inert = false;
    dialog.querySelector("#medstepSubjectList").inert = false;
    dialog.querySelector("#medstepSubjectDelete").inert = false;
    if (!form.hidden) document.getElementById("medstepSubjectName").focus();
  }
}

document.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const dialog = document.getElementById("medstepSubjectDialog");
  if (!dialog || savingSubject) return;
  if (button.hasAttribute("data-manage-subjects")) {
    resetSubjectManager();
    dialog.onkeydown = key => { if (key.key === "Escape") key.stopPropagation(); };
    dialog.oncancel = key => { if (savingSubject) key.preventDefault(); };
    dialog.showModal();
    renderSubjectManager();
    document.getElementById("medstepSubjectName").focus();
  } else if (button.hasAttribute("data-close-subjects")) {
    dialog.close();
  } else if (button.hasAttribute("data-cancel-subject-edit")) {
    resetSubjectManager();
    document.getElementById("medstepSubjectName").focus();
  } else if (button.hasAttribute("data-confirm-subject-delete")) {
    void saveSubjectEdit(subjectBeingDeleted, "");
  } else if (button.dataset.subjectAction) {
    resetSubjectManager();
    const name = button.dataset.subjectName;
    const form = dialog.querySelector("form");
    if (button.dataset.subjectAction === "edit") {
      subjectBeingEdited = name;
      const input = document.getElementById("medstepSubjectName");
      input.value = name;
      form.querySelector('[type="submit"]').textContent = "حفظ الاسم";
      form.querySelector("[data-cancel-subject-edit]").hidden = false;
      input.focus();
      input.select();
    } else {
      subjectBeingDeleted = name;
      form.hidden = true;
      dialog.querySelector("#medstepSubjectDelete").hidden = false;
      dialog.querySelector("[data-confirm-subject-delete]").focus();
    }
  }
});

document.addEventListener("submit", event => {
  if (event.target.id !== "medstepSubjectForm") return;
  event.preventDefault();
  const name = document.getElementById("medstepSubjectName").value.trim();
  if (name) void saveSubjectEdit(subjectBeingEdited, name);
});

window.addEventListener("storage", event => {
  if (!medStepStudyPreview && event.key === subjectRegistry.key) {
    subjectCatalog = loadLocalSubjectCatalog();
    refreshSubjectViews();
  }
});

function subjectChoices(select, selected, emptyLabel, emptyValue = "") {
  if (!select) return;
  const subjects = getStudySubjectNames();
  select.replaceChildren(new Option(emptyLabel, emptyValue), ...subjects.map(name => new Option(name, name)));
  select.value = subjects.includes(selected) ? selected : emptyValue;
}

function renderLectureSubjectOptions() {
  const upload = document.getElementById("lectureSubjectInput");
  const filter = document.getElementById("lectureFilterSelect");
  subjectChoices(upload, upload?.value, "اختر المادة");
  if (filter) {
    const selected = filter.value;
    subjectChoices(filter, selected, "كل المواد", "الكل");
    if (lectures.some(lecture => resolveLectureSubject(lecture.subject) === subjectRegistry.uncategorized)) {
      filter.add(new Option(subjectRegistry.uncategorized, subjectRegistry.uncategorized));
      if (selected === subjectRegistry.uncategorized) filter.value = selected;
    }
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

function prepareMedStepChoiceList(options) {
  let tools = options.previousElementSibling;
  if (!tools?.classList.contains("choice-list-tools")) {
    tools = document.createElement("div");
    tools.className = "choice-list-tools";
    tools.innerHTML = '<input type="search" autocomplete="off" placeholder="ابحث في الخيارات…" aria-label="ابحث في الخيارات">' +
      '<p role="status" hidden></p>';
    options.before(tools);
  }
  const search = tools.querySelector("input");
  const message = tools.querySelector("p");
  const buttons = [...options.querySelectorAll("button")];
  const normalize = value => value.normalize("NFKC").replace(/[\u0640\u064B-\u065F\u0670]/g, "")
    .replace(/[إأآٱ]/g, "ا").trim().toLowerCase();
  const labels = buttons.map(button => {
    if (button.classList.contains("is-selected")) button.setAttribute("aria-current", "true");
    return normalize(button.textContent);
  });
  search.hidden = buttons.length <= 7;
  search.value = "";
  search.oninput = () => {
    const query = normalize(search.value);
    let hasMatch = false;
    buttons.forEach((button, index) => {
      const match = labels[index].includes(query);
      button.hidden = !match;
      hasMatch ||= match;
    });
    message.textContent = hasMatch ? "" : (buttons.length ? "لا توجد نتائج مطابقة." : "لا توجد خيارات متاحة.");
    message.hidden = hasMatch;
    tools.hidden = search.hidden && message.hidden;
    options.scrollTop = 0;
  };
  search.oninput();
}

function openLectureSubjectPicker(selectId) {
  renderLectureSubjectOptions();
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
  prepareMedStepChoiceList(options);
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

function loadQuizSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.quizSettings));
    return saved && typeof saved === "object"
      ? {
          subject: typeof saved.subject === "string" ? saved.subject : "الكل",
          lectureId: typeof saved.lectureId === "string" ? saved.lectureId : "",
          difficulty: typeof saved.difficulty === "string" ? saved.difficulty : "متوسط",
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
  if (medStepStudyPreview) return false;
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
      const subject = resolveLectureSubject(card.subject);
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
      const subject = resolveLectureSubject(card.subject);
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
          return `<div class="lecture-progress-detail-row"><strong>${escapeHTML(quiz.title || "اختبار بلا عنوان")}</strong><span>${escapeHTML(resolveLectureSubject(quiz.subject))} · ${escapeHTML(lecture?.name || "محاضرة بلا عنوان")}</span></div>`;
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
          return `<div class="lecture-progress-detail-row"><strong>${escapeHTML(task.title || "مهمة دراسية")}</strong><span>${escapeHTML(resolveLectureSubject(task.subject))} · ${escapeHTML(lecture?.name || "غير مرتبطة بمحاضرة")} · ${date}</span></div>`;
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
    const subject = resolveLectureSubject(card.subject);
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
  const detail = open ? `<section class="lecture-progress-details" aria-live="polite"><div class="lecture-progress-details-head"><strong>${detailTitle}</strong><button type="button" class="lecture-progress-close medstep-close" onclick="toggleLectureProgressDetails('')" aria-label="إغلاق التفاصيل"></button></div><div class="lecture-progress-details-list">${renderLectureProgressDetails(open,data)}</div></section>` : "";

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
  if (medStepStudyPreview) return;
  const info = document.getElementById("lectureStorageInfo");
  if (!info) return;
  try {
    const estimate = await navigator.storage?.estimate?.();
    const quota = Number(estimate?.quota) || 0;
    const remaining = Math.max(0, quota - (Number(estimate?.usage) || 0));
    if (!quota) {
      info.textContent = "";
      return;
    }
    const amount = document.createElement("bdi");
    amount.textContent = formatLectureBytes(remaining);
    const total = document.createElement("bdi");
    total.textContent = formatLectureBytes(quota);
    info.replaceChildren("المتاح تقريبًا ", amount, " من ", total);
  } catch {
    info.textContent = "";
  }
}

function saveLecturesToStorage() {
  if (medStepStudyPreview) return false;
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
    <button type="button" class="card-library-crumb" onclick="openCardSubject(${escapeAttr(JSON.stringify(cardLibrarySubject))})">${escapeHTML(cardLibrarySubject)}</button>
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
  const subjectNamesInCards = [...new Set(cards.map(card => resolveLectureSubject(card.subject)))]
    .sort((a, b) => a.localeCompare(b, "ar"));

  if (!cardLibrarySubject) {
    if (!subjectNamesInCards.length) {
      box.innerHTML = '<p class="card-library-empty">لا توجد بطاقات بعد. أضف بطاقة لتظهر المواد هنا.</p>';
      return;
    }

    box.className = "card-library-list";
    box.innerHTML = subjectNamesInCards.map(subject => {
      const count = cards.filter(card => resolveLectureSubject(card.subject) === subject).length;
      return `
        <button type="button" class="card-library-row card-library-subject" onclick="openCardSubject(${escapeAttr(JSON.stringify(subject))})">
          <span class="card-library-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg></span>
          <span class="card-library-row-title">${escapeHTML(subject)}</span>
          <span class="card-library-row-count">${count} بطاقة</span>
          <span class="card-library-chevron">‹</span>
        </button>
      `;
    }).join("");
    return;
  }

  const subjectCards = cards.filter(card => resolveLectureSubject(card.subject) === cardLibrarySubject);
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
      ? cards.filter(card => resolveLectureSubject(card.subject) === cardLibrarySubject)
      : cards;
    if (countEl) countEl.textContent = subjectCards.length;
    return;
  }

  const filteredCards = cards.filter(card => {
    const linkedLecture = lectures.find(item => String(item.id) === String(card.lectureId || ""));
    const lectureName = String(linkedLecture?.name || "");
    const lectureSubject = String(linkedLecture ? resolveLectureSubject(linkedLecture.subject || "غير مصنف") : "");
    const matchesSubject = searchQuery
      ? (currentFilter === "الكل" || resolveLectureSubject(card.subject) === currentFilter)
      : resolveLectureSubject(card.subject) === cardLibrarySubject;
    const matchesLecture = searchQuery || cardLibraryLectureId === "__all__"
      ? true
      : cardLibraryLectureId === "__unlinked__"
        ? !linkedLecture
        : String(card.lectureId || "") === cardLibraryLectureId;
    const matchesSearch = !searchQuery ||
      String(card.question || "").toLowerCase().includes(searchQuery) ||
      String(card.answer || "").toLowerCase().includes(searchQuery) ||
      resolveLectureSubject(card.subject).toLowerCase().includes(searchQuery) ||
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
              <span class="card-subject"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21Z"/><path d="M4 5.5v15.5M8 7h8M8 11h8"/></svg>${escapeHTML(resolveLectureSubject(card.subject))}</span>
              <span class="card-flip-hint">اضغط لعرض الجواب</span>
            </div>
            ${lectureTagHtml}
            <div class="card-question">${imgHtml}${escapeHTML(card.question)}</div>
            ${medStepStudyPreview && !medStepStudyPreview.deleteCard ? "" : `<div class="card-top" style="justify-content:flex-end;">
              <button type="button" class="delete-btn" onclick="event.stopPropagation();deleteCard('${escapeAttr(card.id)}')">حذف</button>
            </div>`}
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
    ...new Set(cards.map(c => resolveLectureSubject(c.subject)))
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
      : cards.filter(c => resolveLectureSubject(c.subject) === sub).length;

    const safeSub = escapeAttr(JSON.stringify(String(sub)));

    return `
      <div
        class="subject-chip ${currentFilter === sub ? "active" : ""}"
        onclick="filterSubject(${safeSub})"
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

function renderCardSubjectOptions(selectedValue) {
  const select = document.getElementById("subject");
  if (!select) return;
  subjectChoices(select, selectedValue ?? select.value, "اختر المادة");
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

  renderCardSubjectOptions(resolveLectureSubject(lecture.subject));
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
  prepareMedStepChoiceList(options);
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
  subjectChoices(select, selectedValue ?? select.value, "اختر المادة");
  renderManualQuizLectureOptions();
  syncQuizPickerButtons();
}

function renderManualQuizLectureOptions(selectedValue) {
  const select = document.getElementById("manualQuizLecture");
  const subjectSelect = document.getElementById("manualQuizSubject");
  if (!select || !subjectSelect) return;
  const subject = subjectSelect.value;
  const previous = selectedValue !== undefined ? String(selectedValue)
    : String(select.value || (!medStepStudyPreview && localStorage.getItem("medstep_last_manual_quiz_lecture_id")) || "");
  const available = lectures.filter(lecture =>
    !subject || resolveLectureSubject(lecture.subject) === subject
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
  if (!medStepStudyPreview) {
    try { localStorage.setItem("medstep_last_manual_quiz_lecture_id", ""); } catch (error) {}
  }
  renderManualQuizLectureOptions("");
}

function syncManualQuizSubjectFromLecture() {
  const lectureSelect = document.getElementById("manualQuizLecture");
  if (!lectureSelect) return;
  if (!medStepStudyPreview) {
    try { localStorage.setItem("medstep_last_manual_quiz_lecture_id", lectureSelect.value || ""); } catch (error) {}
  }
  if (!lectureSelect.value) return;
  const lecture = lectures.find(item => String(item.id) === String(lectureSelect.value));
  if (!lecture) return;
  renderManualQuizSubjectOptions(resolveLectureSubject(lecture.subject || "غير مصنف"));
}
function openCardAddModal() {
  renderCardSubjectOptions();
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

let savingAccountCard = false;
let pendingAccountCard;
async function saveCard() {
  const qEl = document.getElementById("question");
  const aEl = document.getElementById("answer");
  const sEl = document.getElementById("subject");

  if (!qEl || !aEl || !sEl) return;

  const q = qEl.value.trim();
  const a = aEl.value.trim();
  const s = studySubjectReference(sEl.value);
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

  if (medStepStudyPreview) {
    if (savingAccountCard || !medStepStudyPreview.active || !medStepStudyPreview.saveCard) return;
    const { id, ...contents } = newCard;
    const signature = JSON.stringify(contents);
    if (pendingAccountCard?.signature !== signature) pendingAccountCard = { id, signature };
    newCard.id = pendingAccountCard.id;
    savingAccountCard = true;
    try {
      await medStepStudyPreview.saveCard(newCard);
      pendingAccountCard = undefined;
      if (!medStepStudyPreview.active) return;
    } catch (error) {
      if (medStepStudyPreview.active) medStepAlert(error.message || "تعذّرت مزامنة البطاقة.");
      return;
    } finally {
      savingAccountCard = false;
    }
  } else {
    cards.unshift(newCard);
    if (!saveToStorage()) {
      cards.shift();
      return;
    }
    renderSubjects();
    renderCards();
  }

  clearCardImage();

  qEl.value = "";
  aEl.value = "";
  closeCardAddModal();
}

async function deleteCard(id) {
  if (!(await medStepConfirm("هل تريد حذف هذه البطاقة؟"))) return;
  if (medStepStudyPreview) {
    try { await medStepStudyPreview.deleteCard?.(id); }
    catch { if (medStepStudyPreview.active) medStepAlert("تعذّر حذف البطاقة. أعد المحاولة."); }
    return;
  }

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

function exportCardsJSON() {
  const payload = JSON.stringify({
    exportedAt: new Date().toISOString(),
    cards: cards.map(card => ({ ...card, subject: resolveLectureSubject(card.subject) }))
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

  reader.onload = async function (e) {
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
          subject: String(item.subject || ""),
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

      if (medStepStudyPreview?.saveCard) {
        let saved = 0;
        for (const card of normalized) {
          try {
            await medStepStudyPreview.saveCard(card);
            saved++;
          } catch {
            if (!medStepStudyPreview.active) return;
          }
        }
        medStepAlert(`تمت مزامنة ${saved} من ${normalized.length} بطاقة مع حسابك.`);
        return;
      }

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
          card => resolveLectureSubject(card.subject) === currentFilter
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
        resolveLectureSubject(card.subject) === currentFilter;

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
          📚 ${escapeHTML(resolveLectureSubject(current.subject))}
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

    if (medStepStudyPreview?.saveCardReview) {
      await medStepStudyPreview.saveCardReview(updatedCard, oldCard, result.revlog);
    } else {
      cards[cardIndex] = updatedCard;
      if (!saveToStorage()) {
        cards[cardIndex] = oldCard;
        isRatingCard = false;
        if (ratingButton) ratingButton.disabled = false;
        document.querySelectorAll(".fsrs-rating").forEach(button => { button.disabled = false; });
        return;
      }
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

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", renderTranslatorHistory, { once: true });
else renderTranslatorHistory();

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

  if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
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
const lecturePreparation = new Map();
let lecturePreparationQueue = Promise.resolve();
const medStepAIReviewJobs = new Map();
const medStepAIOrganizationJobs = new Map();
let medStepAIOrganizationQueue = Promise.resolve();

function medStepAIOrganizationNamespace(scope, id) {
  return "organized-study-v1:" + encodeURIComponent(scope) + ":" + encodeURIComponent(id);
}
function medStepAIOrganizationSignature(page, text) {
  return page + ":" + text.length + ":" + medStepAISummaryCacheHash(text);
}
function medStepAIOrganizationUnits(full) {
  const damage = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/gu;
  const pages = full.pages.flatMap(page => {
    const original = String(page.text || "").trim();
    const count = original.match(damage)?.length || 0;
    const letters = original.replace(damage, "").match(/\p{L}/gu)?.length || 0;
    if (letters < 12 || (count && (letters < 40 || count > 20 || count / original.length > .025))) return [];
    return [{ ...page, extractionUncertain: Boolean(page.extractionUncertain || count),
      text: count ? original.replace(damage, " [موضع غير مقروء] ") : original }];
  });
  const uncertainty = new Map(pages.map(page => [page.pageNumber, page.extractionUncertain]));
  return medStepAIBuildLectureSummaryChunks(full, pages, 3400, 2).flatMap(chunk => chunk.units)
    .map((unit, index) => ({ id: index + 1, originalPage: unit.pageNumber,
      uncertain: Boolean(uncertainty.get(unit.pageNumber)),
      signature: medStepAIOrganizationSignature(unit.pageNumber, unit.sourceText), text: unit.sourceText }));
}
async function medStepAIReadOrganization(id, revision, scope = medStepAIReadingScope()) {
  if (!scope || !revision || !id || !window.MedStepAIEngine?.loadOrganizedStudyUnits) return [];
  const records = await window.MedStepAIEngine.loadOrganizedStudyUnits(medStepAIOrganizationNamespace(scope, id), revision).catch(() => []);
  return scope === medStepAIReadingScope() ? records : [];
}
function medStepAIOrganizationSupported() {
  return Boolean(medStepStudyPreview && medStepAIReadingScope() && document.documentElement.hasAttribute("data-student-tools"));
}
function medStepAIUpdateOrganizationView(id) {
  if (id !== medStepAICurrentLectureId) return;
  const status = document.getElementById("medstepAIOrganizeStatus");
  if (!status) return;
  const lecture = lectures.find(item => String(item.id) === id);
  const supported=Boolean(lecture&&isLecturePdf(lecture)&&medStepAIOrganizationSupported());
  const job = medStepAIOrganizationJobs.get(id);
  const stored = medStepAISavedReading(medStepAIReadingScope(), id, "organize");
  const label = job?.label || (stored?.state === "error" ? stored.label || "التجهيز متوقف · استأنفه دون إعادة الأجزاء المحفوظة." :
    stored?.state === "pending" ? stored.label || "بانتظار استئناف التجهيز" : "");
  medStepAIUpdateUnifiedButton(id);
  status.hidden = !label || !supported;
  status.textContent = label;
  if (!job && supported && stored?.state === "done") {
    const scope = medStepAIReadingScope();
    void window.MedStepAIEngine.getLectureStatus(id).then(async record => {
      const entries = await medStepAIReadOrganization(id, String(record?.indexedAt || ""), scope);
      if (id !== medStepAICurrentLectureId || scope !== medStepAIReadingScope() || medStepAIOrganizationJobs.has(id)) return;
      if (entries.length) {
        status.hidden = false;
        const uncertain = new Set(entries.filter(item => item.uncertain).map(item => item.originalPage)).size;
        const skipped = stored.skippedPages || 0;
        const models = [...new Set(entries.map(item => item.model).filter(Boolean))].map(model =>
          model === "openai/gpt-oss-20b" ? "Groq 20B" : model.includes("glm-4.7-flash") ? "GLM Flash" : "GPT-OSS 20B");
        status.textContent = "محفوظ محليًا · " + entries.length + " جزء منظم" +
          (models.length ? " · " + models.join("، ") : "") +
          (uncertain ? " · " + uncertain + " صفحة مسودتها غير مؤكدة" : "") +
          (skipped ? " · " + skipped + " صفحة غير قابلة للتجهيز" : "");
      }
    }).catch(() => {});
  }
}
async function medStepAIRequestOrganization(units, signal) {
  signal.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 75000);
  try {
    const response = await medStepFetchStudentTool("assistant", null, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
      body: JSON.stringify({ lecturePreparation: 1, units: units.map(({ id, text, uncertain }) => ({ id, text, uncertain })) })
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.success || !Array.isArray(data.units)) {
      throw medStepAIServiceError(response, data, "تعذّر تجهيز معلومات المحاضرة.");
    }
    if (data.units.length !== units.length || units.some(unit =>
        data.units.filter(item => item.id === unit.id && typeof item.draft === "string" && item.draft.trim()).length !== 1)) {
      throw new Error("لم يُرجع النموذج جميع أجزاء المحاضرة المطلوبة.");
    }
    return units.map(unit => {
      const answer = data.units.find(item => item.id === unit.id);
      return { id: unit.id, originalPage: unit.originalPage, signature: unit.signature,
        uncertain: unit.uncertain, model: String(response.headers.get("X-MedStep-AI-Model") || ""),
        heading: answer.heading, category: answer.category, terms: answer.terms, draft: answer.draft,
        evidenceVersion: 1, evidence: medStepAIEvidencePassages(unit.text) };
    });
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", cancel);
  }
}
// The server only receives the same extracted parts that the existing
// organization model would receive. The PDF/OCR index stays unchanged.
function medStepAIOrganizationDelay(ms, signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener("abort", cancel); resolve(); }, ms);
    function cancel() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

async function medStepAICloudOrganizationRequest(path, method, body, signal) {
  signal.throwIfAborted();
  const connection = AbortSignal.any([signal, AbortSignal.timeout(25000)]);
  const response = await medStepFetchStudentTool(path, null, {
    method, signal: connection, cache: "no-store",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => null);
  signal.throwIfAborted();
  return { response, data };
}

async function medStepAICloudOrganization(job, revision, units, pending, completed, update, explicit) {
  const { signal } = job.controller;
  const path = "preparation/" + encodeURIComponent(job.id) + "?revision=" + encodeURIComponent(revision);
  const source = new Map(units.map(unit => [unit.id, unit]));
  const assertCurrent = async () => {
    signal.throwIfAborted();
    if (!medStepAIReadingCurrent(job)) throw new Error("تغيّرت جلسة الحساب.");
    const current = await window.MedStepAIEngine.getLectureStatus(job.id);
    if (!medStepAIReadingCurrent(job) || String(current?.indexedAt || "") !== revision)
      throw new Error("تغيّر النص؛ أعد التجهيز للنسخة الجديدة.");
  };
  await assertCurrent();
  job.serverRevision = revision;
  medStepAIStoreReading(job, "pending");
  let { response, data } = await medStepAICloudOrganizationRequest(path, "POST", {
    units: pending.map(({id, originalPage, signature, text, uncertain}) => ({id, originalPage, signature, text, uncertain})),
    retry: explicit
  }, signal);
  // Deliberately fall back only for a definitive rejection, never a lost
  // response: in that case the durable job may already have been accepted.
  if (!response.ok && [400, 404, 405, 409, 413, 422].includes(response.status)) {
    delete job.serverRevision;
    medStepAIStoreReading(job, "pending");
    return false;
  }
  if (!response.ok || !data?.success) throw medStepAIServiceError(response, data, "تعذّر إرسال التجهيز إلى الخادم.");
  let networkFailures = 0;
  while (true) {
    await assertCurrent();
    if (data.revision !== revision || !Array.isArray(data.results) || !["queued","done","error"].includes(data.state))
      throw new Error("تعذّر التحقق من نسخة التجهيز المحفوظة.");
    const fresh = [];
    for (const answer of data.results) {
      const unit = source.get(answer.id);
      if (!unit || answer.signature !== unit.signature || answer.originalPage !== unit.originalPage ||
          answer.uncertain !== unit.uncertain || typeof answer.draft !== "string" || !answer.draft.trim())
        throw new Error("تغيّر أحد أجزاء التجهيز؛ لم يتم اعتماده.");
      if (completed.get(unit.id)?.signature === unit.signature) continue;
      fresh.push({ id: unit.id, originalPage: unit.originalPage, signature: unit.signature, uncertain: unit.uncertain,
        model: String(answer.model || ""), heading: answer.heading, category: answer.category, terms: answer.terms,
        draft: answer.draft, evidenceVersion: 1, evidence: medStepAIEvidencePassages(unit.text) });
    }
    if (fresh.length) {
      await assertCurrent();
      await window.MedStepAIEngine.saveOrganizedStudyUnits(medStepAIOrganizationNamespace(job.scope, job.id), revision, fresh);
      fresh.forEach(unit => completed.set(unit.id, unit));
    }
    const count = units.filter(unit => completed.get(unit.id)?.signature === unit.signature).length;
    if (data.state === "done") {
      if (count !== units.length) throw new Error("لم تصل جميع أجزاء التجهيز المحفوظة.");
      delete job.serverRevision;
      return true;
    }
    if (data.state === "error") {
      job.serverTerminal = true;
      throw new Error(data.message || "توقّف التجهيز على الخادم؛ أعد المحاولة.");
    }
    update("التجهيز على الخادم · " + count + " من " + units.length + " جزء · يمكنك إغلاق التطبيق" +
      (data.message ? " · " + data.message + (data.retryAt>Date.now() ? " المحاولة التالية " + new Date(data.retryAt).toLocaleTimeString("ar-u-nu-latn",{hour:"2-digit",minute:"2-digit"}) : "") : ""));
    medStepAIStoreReading(job, "pending");
    // When the server is waiting for a retry or quota reset, poll less often.
    const wait = Math.max(5000, Math.min(30000, Number(data.retryAt || 0) - Date.now()));
    await medStepAIOrganizationDelay(wait, signal);
    for (;;) {
      try {
        ({ response, data } = await medStepAICloudOrganizationRequest(path, "GET", null, signal));
        if (!response.ok || !data?.success) throw medStepAIServiceError(response, data, "تعذّرت متابعة التجهيز.");
        networkFailures = 0;
        break;
      } catch (error) {
        signal.throwIfAborted();
        if (++networkFailures >= 4 || navigator.onLine === false) throw error;
        update("التجهيز مستمر على الخادم · بانتظار الاتصال لمتابعة النتيجة");
        await medStepAIOrganizationDelay(10000, signal);
      }
    }
  }
}

function medStepAIStartOrganization(lecture, { explicit = false, restoreJob } = {}) {
  // Page indexing and retrieval are sufficient until a study request arrives.
  if(medStepAICloudOcrEnabled()){
    if(restoreJob)medStepAIForgetReading(restoreJob);
    return Promise.resolve({skipped:true});
  }
  const scope = medStepAIReadingScope(), id = String(lecture?.id || "");
  if (!id || lecture.deletingPdf || lectureDeleteRequests.has(id) || !isLecturePdf(lecture) || !medStepAIOrganizationSupported()) return Promise.resolve({ skipped: true });
  if (medStepAIOrganizationJobs.has(id)) return medStepAIOrganizationJobs.get(id).promise;
  const saved = medStepAISavedReading(scope, id, "organize");
  if (!explicit && saved?.state === "error" && !restoreJob) return Promise.resolve({ skipped: true });
  const job = restoreJob || (saved?.state === "pending" ? saved : medStepAINewReading(scope, id, "organize"));
  job.controller = new AbortController();
  job.label = "بانتظار التجهيز الذكي";
  const { signal } = job.controller;
  const update = label => {
    if (!medStepAIReadingCurrent(job)) return;
    job.label = label;
    refreshLecturePreparationIndicator();
    medStepAIUpdateOrganizationView(id);
  };
  const work = async () => {
    signal.throwIfAborted();
    if (!medStepAIReadingCurrent(job)) return;
    const activeRecord = medStepAISavedReading(scope, id, "organize");
    if (!job.localSaveUnavailable && activeRecord?.token !== job.token) return;
    let full;
    try { full = await window.MedStepAIEngine.getLectureContent(id); }
    catch (error) { if (!explicit) throw error; }
    if (!full?.pageCount && explicit) {
      update("يستخرج النص أولًا على جهازك؛ اترك التطبيق مفتوحًا حتى ينتهي…");
      await medStepAIAutoIndexLecture(lecture, { vision: true });
      full = await window.MedStepAIEngine.getLectureContent(id);
    }
    signal.throwIfAborted();
    if (!medStepAIReadingCurrent(job)) return;
    const revision = full.indexedAt;
    if (!revision) throw new Error("يلزم استخراج نص المحاضرة أولًا.");
    const units = medStepAIOrganizationUnits(full);
    const eligiblePages = new Set(units.map(unit => unit.originalPage));
    const skippedPages = full.pages.length - eligiblePages.size;
    job.skippedPages = skippedPages;
    if (!units.length) throw new Error("لا توجد نصوص مقروءة كفاية للتجهيز. راجع استخراج PDF / OCR أولًا.");
    const previous = await medStepAIReadOrganization(id, revision, scope);
    const completed = new Map(previous.map(unit => [unit.id, unit]));
    const backfilled = units.flatMap(unit => {
      const savedUnit = completed.get(unit.id);
      return savedUnit?.signature === unit.signature && savedUnit.evidenceVersion !== 1 ?
        [{ ...savedUnit, evidenceVersion: 1, evidence: medStepAIEvidencePassages(unit.text) }] : [];
    });
    if (backfilled.length) await window.MedStepAIEngine.saveOrganizedStudyUnits(medStepAIOrganizationNamespace(scope, id), revision, backfilled);
    let done = units.filter(unit => completed.get(unit.id)?.signature === unit.signature).length;
    const pending = units.filter(unit => completed.get(unit.id)?.signature !== unit.signature);
    update("التجهيز الذكي · " + done + " من " + units.length + " جزء");
    const onServer = pending.length && await medStepAICloudOrganization(job, revision, units, pending, completed, update, explicit);
    if (onServer) done = units.length;
    // Keep the original local path as a fallback for an unsynced/oversize PDF
    // or an unavailable route. Only local model calls are globally serialized.
    const localWork = async () => {
    while (!onServer && pending.length) {
      signal.throwIfAborted();
      if (!medStepAIReadingCurrent(job)) return;
      const batch = [pending.shift()];
      if (pending.length && batch[0].text.length + pending[0].text.length <= 3400) batch.push(pending.shift());
      const result = await medStepAIRequestOrganization(batch, signal);
      signal.throwIfAborted();
      if (!medStepAIReadingCurrent(job)) return;
      const actual = await window.MedStepAIEngine.getLectureStatus(id);
      if (String(actual?.indexedAt || "") !== revision) throw new Error("تغيّر نص المحاضرة؛ أعد التجهيز للنسخة الجديدة.");
      await window.MedStepAIEngine.saveOrganizedStudyUnits(medStepAIOrganizationNamespace(scope, id), revision, result);
      done += batch.length;
      update("التجهيز الذكي · " + done + " من " + units.length + " جزء");
    }
    };
    if (!onServer && pending.length) {
      const local = medStepAIOrganizationQueue.then(localWork);
      medStepAIOrganizationQueue = local.catch(() => {});
      await local;
    }
    if (!medStepAIReadingCurrent(job)) return;
    update("اكتمل تجهيز " + done + " جزء" + (skippedPages ? " · " + skippedPages + " صفحة غير قابلة للتجهيز" : ""));
    delete job.serverRevision;
    medStepAIStoreReading(job, "done");
    return { done, skippedPages };
  };
  // Each private lecture can submit its durable job independently; closing the
  // app after several accepted jobs will not strand the later ones.
  const scheduled = Promise.resolve().then(() => navigator.locks
    ? navigator.locks.request("medstep-organize-" + medStepAIOrganizationNamespace(scope, id), { signal }, work) : work());
  const promise = scheduled.catch(error => {
    if (medStepAIReadingCurrent(job)) {
      const state = job.serverRevision && !job.serverTerminal ? "pending" : medStepAIReadingFailureState();
      update(state === "pending" ? (job.serverRevision ?
        "التجهيز على الخادم أو بانتظار تأكيد الإرسال · استأنف عند الاتصال" : "بانتظار الاتصال · الأجزاء المنجزة محفوظة") :
        error?.message || "تعذّر التجهيز · أعد المحاولة.");
      medStepAIStoreReading(job, state);
    }
    return { error: true };
  }).finally(() => {
    if (medStepAIOrganizationJobs.get(id) === job) medStepAIOrganizationJobs.delete(id);
    if (scope === medStepAIReadingScope()) {
      refreshLecturePreparationIndicator();
      medStepAIUpdateOrganizationView(id);
    }
  });
  job.promise = promise;
  medStepAIOrganizationJobs.set(id, job);
  refreshLecturePreparationIndicator();
  medStepAIUpdateOrganizationView(id);
  return promise;
}
function medStepAIOrganizeSelectedLecture() {
  const lecture = lectures.find(item => String(item.id) === medStepAICurrentLectureId);
  if (lecture) void medStepAIStartOrganization(lecture, { explicit: true });
}


function medStepAIReadingScope() {
  return medStepStudyPreview ? (medStepStudyPreview.active ? String(window.MedStepStudentAccess?.userId() || "") : "") : "local";
}
function medStepAIReadingKey(scope, id, kind) {
  return "medstep_reading_v1:" + encodeURIComponent(scope) + ":" + kind + ":" + encodeURIComponent(id);
}
function medStepAISavedReading(scope, id, kind) {
  if (!scope) return null;
  try {
    const record = JSON.parse(localStorage.getItem(medStepAIReadingKey(scope, id, kind)) || "null");
    return record?.scope === scope && record.id === id && record.kind === kind && record.token ? record : null;
  } catch (_) { return null; }
}
function medStepAIStoreReading(job, state = job.state) {
  job.state = state;
  const record = { id: job.id, scope: job.scope, kind: job.kind, token: job.token,
    forceOcr: Boolean(job.forceOcr), vision: Boolean(job.vision), retry: Boolean(job.retry), state,
    ...(job.kind === "index" ? { phase: job.phase === "ocr" ? "ocr" : "native", errorLabel: String(job.errorLabel || "").slice(0, 220) } : {}),
    ...(job.kind === "review" && job.recoveryCheckpoint ? { recoveryCheckpoint: job.recoveryCheckpoint } : {}),
    ...(job.kind === "organize" ? { label: String(job.label || "").slice(0, 250), skippedPages: Number(job.skippedPages) || 0,
      ...(job.serverRevision ? { serverRevision: String(job.serverRevision) } : {}) } : {}) };
  try { localStorage.setItem(medStepAIReadingKey(job.scope, job.id, job.kind), JSON.stringify(record)); }
  catch (_) { job.localSaveUnavailable = true; }
}
function medStepAIReadingCheckpoint(job) {
  return "reading:" + job.scope + ":" + job.kind + ":" + job.id + ":" + job.token;
}
function medStepAIForgetReading(job) {
  const saved = medStepAISavedReading(job.scope, job.id, job.kind);
  if (saved?.token === job.token) {
    try { localStorage.removeItem(medStepAIReadingKey(job.scope, job.id, job.kind)); } catch (_) {}
  }
  void window.MedStepAIEngine?.clearPreparationPages(medStepAIReadingCheckpoint(job)).catch(() => {});
}
function medStepAINewReading(scope, id, kind, options = {}) {
  const job = { scope, id, kind, token: crypto.randomUUID(), ...options, state: "pending" };
  medStepAIStoreReading(job);
  return job;
}
function medStepAIReadingErrorLabel(error, phase) {
  const base = phase === "ocr" ? "توقّفت القراءة المصوّرة؛ النص الرقمي محفوظ" : "تعذّر تجهيز النص الرقمي";
  const name = String(error?.name || "");
  const message = String(error?.message || "");
  if (name === "QuotaExceededError") return base + " · مساحة تخزين المتصفح غير كافية.";
  if (name === "InvalidStateError" || name === "TransactionInactiveError" || name === "VersionError" || name === "UnknownError")
    return base + " · تعذّر حفظ البيانات في المتصفح.";
  if (/لم يُعثر على ملف PDF الأصلي|لم يتم توفير ملف PDF صالح|تعذّر الوصول إلى ملف المحاضرة/u.test(message))
    return base + " · افتح الملف الأصلي في المحاضرات.";
  if (/Failed to fetch|NetworkError|dynamic import|loading dynamically imported module|Load failed|مكتبة PDF غير جاهزة|تعذّر تحميل موارد القراءة المحلية/iu.test(message))
    return base + " · تعذّر تحميل الملف أو محرك القراءة.";
  if (/InvalidPDF|PasswordException/i.test(name)) return base + " · تعذّر فتح ملف PDF.";
  if (/انقطع الاتصال|أغلق علامات MedStep الأخرى|لا يدعم التخزين المحلي|تعذّر مطابقة ترتيب صفحات الفهرس|لا يوجد نص صالح للفهرسة/u.test(message))
    return base + " · " + message.slice(0, 140);
  return base + " · أعد المحاولة لاستكمال الصفحات المحفوظة.";
}
function medStepAIReadingFailureState() {
  return navigator.onLine === false ? "pending" : "error";
}
function medStepAIReadingCurrent(job) {
  return medStepAIReadingScope() === job.scope && !job.controller?.signal.aborted;
}
function medStepAIPauseReading() {
  for (const job of medStepAIReviewJobs.values()) job.controller?.abort();
  for (const job of medStepAIIndexingByLecture.values()) job.controller?.abort();
  for (const job of medStepAIOrganizationJobs.values()) job.controller?.abort();
  for (const job of medStepAIUnifiedJobs.values()) job.controller?.abort();
  medStepAIUnifiedJobs.clear();
  medStepAIOrganizationJobs.clear();
  medStepAIReviewJobs.clear();
  medStepAIIndexingByLecture.clear();
  lecturePreparation.clear();
  refreshLecturePreparationIndicator();
  medStepAIResetReviewView();
}
function medStepAIQueueReading(id, signal, work) {
  const task = lecturePreparationQueue.then(() => navigator.locks
    ? navigator.locks.request("medstep-pdf-" + id, { signal }, work) : work());
  lecturePreparationQueue = task.catch(() => {});
  return task;
}

function isLecturePdf(lecture) {
  return /pdf/i.test(String(lecture?.type || "")) || /\.pdf$/i.test(lecture?.name || "");
}

function refreshLecturePreparationIndicator() {
  const indicator = document.getElementById("lecturePreparationIndicator");
  if (!indicator) return;
  const tasks = [...lecturePreparation.values()].filter(item => item.state === "queued" || item.state === "processing")
    .concat([...medStepAIOrganizationJobs.values()].map(job => ({ state: "processing", label: job.label })));
  const current = tasks.find(item => item.state === "processing") || tasks[0];
  indicator.hidden = !current;
  indicator.textContent = current ? "تجهيز المحاضرات بالخلفية · " + current.label + (tasks.length > 1 ? " · " + tasks.length + " ملفات" : "") : "";
}

function setLecturePreparation(id, state, label) {
  lecturePreparation.set(id, { state, label });
  refreshLecturePreparationIndicator();
  for (const row of document.querySelectorAll("[data-lecture-preparation]")) {
    if (row.dataset.lecturePreparation !== id) continue;
    row.hidden = false;
    row.querySelector("small").textContent = label;
    row.querySelector("button").hidden = !["error", "partial"].includes(state);
  }
  if (medStepAICurrentLectureId === id) {
    const status = document.getElementById("medstepAIAutoIndexStatus");
    if (status) {
      status.hidden = false;
      status.textContent = label;
    }
  }
}

function readyLecturePreparation(id, result) {
  const readable = Math.max(0, Math.min(result.pageCount,
    result.readablePages ?? (result.pageCount - (result.failedOcrPages?.length || 0))));
  const incomplete = readable < result.pageCount || result.failedOcrPages?.length;
  const available=Array.isArray(result.pageTexts)?result.pageTexts.filter(text=>String(text||"").trim()).length:readable;
  const review=new Set([...(result.uncertainPages||[]),...(result.failedOcrPages||[])].filter(n=>!result.nonStudyPages?.includes(n)&&!result.imageOnlyPages?.includes(n))).size;
  setLecturePreparation(id, incomplete ? "partial" : "ready",
    incomplete ? "نص متاح · " + available + " من " + result.pageCount + " صفحة" + (review?" · "+review+" تحتاج مراجعة":"") :
      "جاهزة لنَوَى · " + result.pageCount + " صفحة");
}

function medStepAIAutoIndexLecture(lecture, { retry = false, vision = false, requestSignal, restoreJob } = {}) {
  const id = String(lecture?.id || "");
  const scope = medStepAIReadingScope();
  if (!scope || !id || lecture.deletingPdf || lectureDeleteRequests.has(id) || !isLecturePdf(lecture)) return Promise.resolve({ skipped: true });
  requestSignal?.throwIfAborted();
  const pending = medStepAIIndexingByLecture.get(id);
  if (pending) {
    if (vision && !pending.vision) return pending.indexing.then(() => {
      requestSignal?.throwIfAborted();
      return medStepAIAutoIndexLecture(lecture, { retry: true, vision, requestSignal });
    });
    return pending.indexing;
  }
  const prior = medStepAISavedReading(scope, id, "index");
  // A restored request is a snapshot, not ownership of a job. Another tab
  // may have committed it (or replaced it) while this tab was suspended.
  if(restoreJob && (!prior || prior.token!==restoreJob.token || prior.state!=="pending"))
    return Promise.resolve({skipped:true});
  const reusable = prior && (prior.state === "pending" || (retry && prior.state === "error")) && (!vision || prior.vision);
  const job = restoreJob ? prior : (reusable ? prior : medStepAINewReading(scope, id, "index", { retry, vision }));
  if (prior && prior.token !== job.token) medStepAIForgetReading(prior);
  job.retry = Boolean(job.retry || retry);
  job.errorLabel = "";
  if(!restoreJob)medStepAIStoreReading(job, "pending");
  job.controller = new AbortController();
  const { signal } = job.controller;
  setLecturePreparation(id, "queued", restoreJob ? "بانتظار استئناف تجهيز النص" : "بانتظار تجهيز النص");
  const prepare = async () => {
    signal.throwIfAborted();
    if (!medStepAIReadingCurrent(job)) return { skipped: true };
    const saved = medStepAISavedReading(scope, id, "index");
    if (!job.localSaveUnavailable && saved?.token !== job.token) {
      const existing = await window.MedStepAIEngine?.getLectureStatus(id);
      if (existing?.chunkCount && medStepAIReadingCurrent(job)) readyLecturePreparation(id, existing);
      return existing || { skipped: true };
    }
    if(restoreJob && !job.vision && !job.forceOcr) {
      const existing=await window.MedStepAIEngine.getLectureStatus(id);
      signal.throwIfAborted();
      if(!medStepAIReadingCurrent(job))return {skipped:true};
      if(existing?.manuallyReviewed || (existing?.pageCount&&existing.sourceDigest&&existing.localPassDone&&
        Number(existing.engineVersion)>=Number(window.MedStepAIEngine.extractionVersion))) {
        readyLecturePreparation(id,existing);
        medStepAIForgetReading(job);
        return {...existing,reused:true};
      }
    }
    if (!job.retry && job.phase !== "ocr") {
      const existing = await window.MedStepAIEngine?.getLectureStatus(id);
      signal.throwIfAborted();
      const needsDocumentUpgrade=medStepAICloudOcrEnabled()&&!existing?.manuallyReviewed&&Number(existing?.engineVersion)>0&&
        Number(existing.engineVersion)<Number(window.MedStepAIEngine.extractionVersion||0);
      if (!needsDocumentUpgrade&&(existing?.chunkCount || (existing?.pageCount && existing?.sourceDigest && medStepAICloudOcrEnabled()))) {
        readyLecturePreparation(id, existing);
        medStepAIForgetReading(job);
        return { ...existing, reused: true };
      }
    }
    const result = await medStepAIRunAutoIndexLecture(lecture, signal, job.vision, job);
    if (medStepAIReadingCurrent(job)) {
      medStepAIForgetReading(job);
      // Newly extracted lectures can be prepared independently; never block
      // retrieval or reopen OCR for an already indexed lecture.
      if (result?.chunkCount&&!medStepAIUnifiedActive(id,scope)) void medStepAIStartOrganization(lecture);
    }
    return result;
  };
  const indexing = medStepAIQueueReading(id, signal, prepare).catch(error => {
    if (medStepAIReadingCurrent(job)) {
      const state = medStepAIReadingFailureState();
      job.errorLabel = medStepAIReadingErrorLabel(error, job.phase);
      medStepAIStoreReading(job, state);
      setLecturePreparation(id, state === "pending" ? "queued" : "error", state === "pending" ?
        "بانتظار الاتصال · ستُستأنف القراءة المحفوظة" : job.errorLabel);
      console.warn("MedStep PDF preparation failed", { phase: job.phase || "native", name: error?.name || "Error" });
    }
    return { error: true, message: job.errorLabel || medStepAIReadingErrorLabel(error, job.phase) };
  }).finally(() => {
    if (medStepAIIndexingByLecture.get(id) === job) {
      medStepAIIndexingByLecture.delete(id);
      if(scope===medStepAIReadingScope() && id===medStepAICurrentLectureId){
        medStepAIUpdateUnifiedButton(id);
        void medStepAIRefreshLectureStatus(id);
      }
    }
  });
  job.indexing = indexing;
  medStepAIIndexingByLecture.set(id, job);
  return indexing;
}

function retryLecturePreparation(event, id) {
  event.stopPropagation();
  const lecture = lectures.find(item => String(item.id) === id);
  if (lecture) void medStepAIAutoIndexLecture(lecture, { retry: true });
}

async function restoreLecturePreparation() {
  const scope = medStepAIReadingScope();
  if (!scope || !window.MedStepAIEngine || navigator.onLine === false) return;
  for (const lecture of lectures.filter(item => isLecturePdf(item) && !item.deletingPdf && !lectureDeleteRequests.has(String(item.id)))) {
    if (scope !== medStepAIReadingScope()) return;
    const id = String(lecture.id);
    const unified=medStepAIUnifiedSaved(scope,id);
    const reviewRecord=medStepAISavedReading(scope,id,"review");
    if(medStepAICloudOcrEnabled()&&unified?.state==="pending"&&!["pending","review"].includes(reviewRecord?.state)&&!medStepAIReviewJobs.has(id)) {
      if(!medStepAIUnifiedActive(id,scope))void medStepAIUnifiedRun(lecture);
      continue;
    }
    const organized = medStepAISavedReading(scope, id, "organize");
    if (organized?.state === "pending" && !medStepAIOrganizationJobs.has(id)) {
      void medStepAIStartOrganization(lecture, { restoreJob: organized });
    }
    const review = medStepAISavedReading(scope, id, "review");
    const interruptedReview = medStepAIReviewJobs.get(id);
    if (review && ["pending", "review"].includes(review.state) && (!interruptedReview || interruptedReview.waitingForNetwork)) {
      if (interruptedReview?.waitingForNetwork) medStepAIReviewJobs.delete(id);
      void medStepAIStartReviewJob(lecture, review);
    }
    if (medStepAIIndexingByLecture.has(id)) continue;
    const saved = medStepAISavedReading(scope, id, "index");
    if (saved?.state === "pending") {
      void medStepAIAutoIndexLecture(lecture, { restoreJob: saved });
      continue;
    }
    if (saved?.state === "error") {
      setLecturePreparation(id, "error", saved.errorLabel || "تعذّر تجهيز النص · أعد المحاولة");
      continue;
    }
    if (medStepStudyPreview) continue;
    try {
      const record = await window.MedStepAIEngine.getLectureStatus(id);
      if (scope !== medStepAIReadingScope() || !lectures.includes(lecture)) continue;
      if (record?.chunkCount || (record?.pageCount && record?.sourceDigest && medStepAICloudOcrEnabled())) readyLecturePreparation(id, record);
      else if (lecture.prepareAutomatically) void medStepAIAutoIndexLecture(lecture);
    } catch {
      if (lecture.prepareAutomatically && lectures.includes(lecture)) {
        setLecturePreparation(id, "error", "تعذّر استئناف التجهيز");
      }
    }
  }
}

async function medStepAIRunAutoIndexLecture(lecture, signal, vision = false, job) {
  const id = String(lecture.id);
  // Use the same authenticated source resolver as the PDF reader. A pending
  // upload or a lecture whose metadata has not yet caught up can still have
  // its original PDF in the account queue. Do not gate retrieval on flags.
  const source = lecture._sourceFile || await getLectureSourceUrl(lecture);
  if (!source) throw new Error("لم يُعثر على ملف PDF الأصلي في الحساب أو الجهاز. افتح المحاضرة أو أعد رفع نفس الملف دون حذف الفهرس.");
  if (!window.MedStepAIEngine?.indexPdf) throw new Error("محرك فهرسة PDF غير متاح. حدّث الصفحة وأعد المحاولة.");
  signal.throwIfAborted();
  if (!document.documentElement.hasAttribute("data-document-ocr")) {
    if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
    if (!window.pdfjsLib && document.documentElement.hasAttribute("data-student-tools")) {
      const pdf = await import("/study/pdf.mjs");
      pdf.GlobalWorkerOptions.workerSrc = "/study/pdf.worker.mjs";
      window.pdfjsLib ||= pdf;
    }
  }
  const engine = window.MedStepAIEngine;
  const cloud = medStepAICloudOcrEnabled() && !vision;
  const splitReading = cloud && document.documentElement.hasAttribute("data-document-ocr");
  const meta = {name:lecture.name || "",subject:resolveLectureSubject(lecture.subject),sourceName:lecture.name || ""};
  const settings = {
    resume:true,preparationId:medStepAIReadingCheckpoint(job),checkpointAll:true,signal,
    deferOcr:cloud,
    visionReader:vision && document.documentElement.hasAttribute("data-student-tools") ? medStepAIReadPageImage : undefined,
    onProgress:progress=>{
      if(!medStepAIReadingCurrent(job))return;
      if(progress?.stage==="font-repair") {
        setLecturePreparation(id,"processing","إصلاح ترميز الخط العربي…");return;
      }
      if(progress?.page) {
        const label=progress.resumed?"استئناف القراءة":progress.stage==="ocr-regions"?"إصلاح مواضع النص":
          progress.stage==="vision-regions"?"قراءة المناطق عالية الدقة":progress.stage==="vision"?"قراءة ذكية للصورة":
          progress.stage==="ocr"?"قراءة OCR":job.phase==="ocr"?"استكمال الصفحات":"استخراج النص الرقمي";
        setLecturePreparation(id,"processing",label+" · "+progress.page+" من "+progress.pageCount);
      }
    }
  };
  let result;
  if(splitReading){
    // A phone may terminate its heavy image worker without a catch handler.
    // Commit the entire digital pass (including explicit missing-page markers)
    // before allocating the first OCR canvas/worker. The old index also remains
    // available throughout the second pass, which only reads uncertain pages.
    const previous=await engine.getLectureStatus(id).catch(()=>null);
    signal.throwIfAborted();
    const canResumeOcr=previous?.pageCount && previous?.sourceDigest && !previous.manuallyReviewed &&
      Number(previous.engineVersion)>=Number(engine.extractionVersion||0) && (job.retry||job.phase==="ocr");
    if(canResumeOcr)result=previous;
    else{
      job.phase="native";medStepAIStoreReading(job,"pending");
      setLecturePreparation(id,"processing","جارٍ استخراج النص الرقمي…");
      result=await engine.indexPdf(id,source,meta,{...settings,localRecoveryBudgetMs:0,retryUncertain:false});
      signal.throwIfAborted();
      if(!medStepAIReadingCurrent(job))return result;
      readyLecturePreparation(id,result);
      if(id===medStepAICurrentLectureId)void medStepAIRefreshLectureStatus(id);
    }
    if(!medStepAIReadingCurrent(job))return result;
    if(result.readablePages<result.pageCount||result.failedOcrPages?.length||result.uncertainPages?.length){
      job.phase="ocr";medStepAIStoreReading(job,"pending");
      setLecturePreparation(id,"processing","النص الرقمي محفوظ · استكمال الصفحات المصوّرة…");
      result=await engine.indexPdf(id,source,meta,{...settings,localRecoveryBudgetMs:75000,retryUncertain:true});
    }
  }else{
    job.phase="native";medStepAIStoreReading(job,"pending");
    setLecturePreparation(id,"processing","جارٍ تجهيز النص…");
    result=await engine.indexPdf(id,source,meta,{...settings,localRecoveryBudgetMs:cloud?75000:0,retryUncertain:Boolean(job.retry)});
  }
  if (medStepAIReadingCurrent(job)) {
    readyLecturePreparation(id, result);
    if(medStepAICloudOcrEnabled()&&!medStepAIUnifiedActive(id,job.scope)) void medStepAICloudOcrSmart(medStepAIRecoveryView(id),false,false);
    if (id === medStepAICurrentLectureId) void medStepAIRefreshLectureStatus(id);
  }
  return result;
}

async function deletePreparedLecture(id) {
  id = String(id);
  const scope = medStepAIReadingScope();
  const fileUrl = sessionLectureUrls.get(id);
  if (fileUrl) { URL.revokeObjectURL(fileUrl); sessionLectureUrls.delete(id); }
  const organization = medStepAIOrganizationJobs.get(id);
  const review = medStepAIReviewJobs.get(id);
  const running = medStepAIIndexingByLecture.get(id);
  for (const job of [organization, review, running, medStepAIUnifiedActive(id,scope)]) job?.controller.abort();
  try {localStorage.removeItem(medStepAIUnifiedKey(scope,id));}catch{}
  for (const kind of ["index", "review", "organize"]) {
    const saved = medStepAISavedReading(scope, id, kind);
    if (saved) medStepAIForgetReading(saved);
  }
  lecturePreparation.delete(id);
  refreshLecturePreparationIndicator();
  if (medStepAICurrentLectureId === id) medStepAIResetReviewView();
  // Only background cleanup waits for canceled tasks; deletion of the account
  // file and its UI never waits for the shared AI processing queue.
  await Promise.allSettled([organization?.promise, review?.promise, running?.indexing]);
  if (scope !== medStepAIReadingScope() ||
      lectures.some(item => String(item.id) === id && !item.deletingPdf)) return;
  if (scope) await window.MedStepAIEngine?.clearPreparationPages(medStepAIOrganizationNamespace(scope, id)).catch(() => {});
  await window.MedStepAIEngine?.deleteLectureSource(id);
  await window.MedStepAIEngine?.deleteLectureIndex(id);
}


async function handleLectureUpload(event) {
  const files = Array.from(event.target?.files || []);
  if (!files.length) return;

  if (medStepStudyPreview?.savePdf) {
    if (!medStepStudyPreview.active || event.target.disabled) return;
    const failed = [];
    const subject = studySubjectReference(document.getElementById("lectureSubjectInput")?.value);
    event.target.disabled = true;
    try {
      for (const file of files) {
        if (!isLecturePdf(file)) { failed.push(file.name + " (يدعم الحساب PDF)"); continue; }
        try {
          if (file.size > 20 * 1024 * 1024) throw new Error("حجم الملف يتجاوز ٢٠ ميغابايت.");
          const bytes = new Uint8Array(await file.arrayBuffer());
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
          const id = "pdf-" + Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
          const lecture = { id, name: file.name, subject, type: "application/pdf" };
          await medStepStudyPreview.savePdf(lecture, file, bytes);
          if (!medStepStudyPreview.active) break;
          void medStepAIAutoIndexLecture({ ...lecture, _sourceFile: file });
        } catch (error) {
          failed.push(file.name + " (" + error.message + ")");
        }
      }
    } finally {
      event.target.value = "";
      event.target.disabled = false;
    }
    if (failed.length && medStepStudyPreview.active) await medStepAlert("تعذّر مزامنة بعض الملفات:\n" + failed.join("\n"));
    return;
  }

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
  const subject = studySubjectReference(document.getElementById("lectureSubjectInput")?.value);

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
        prepareAutomatically: isLecturePdf(file),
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

  newItems.forEach(item => { void medStepAIAutoIndexLecture(item); });
  renderLectures();
  void renderLectureStorageInfo();
  if (event.target) event.target.value = "";

  if (failures.length) {
    await medStepAlert("تمت إضافة " + newItems.length + " ملف/ملفات، وتعذّر حفظ " +
      failures.length + ":\n" + failures.join("\n"));
  }
}

const lectureSourceRequests = new Map();
const lectureOpenRequests = new Map();
const lectureDeleteRequests = new Set();

function lectureSourceSession() { return medStepStudyPreview ? medStepAIReadingScope() : "local"; }

async function getLectureSourceUrl(lecture) {
  const id = String(lecture.id);
  if (lecture.deletingPdf || lectureDeleteRequests.has(id)) throw new Error("جارٍ حذف المحاضرة.");
  const scope = lectureSourceSession();
  if (!scope) throw new Error("سجّل دخولك لفتح المحاضرة.");
  const source = lecture.sessionUrl || sessionLectureUrls.get(id) || lecture.dataUrl;
  if (source) return source;
  const key = JSON.stringify([scope, id]);
  if (lectureSourceRequests.has(key)) return lectureSourceRequests.get(key);
  const request = (async () => {
    const file = medStepStudyPreview
      ? await medStepStudyPreview.getPdf?.(id)
      : (await window.MedStepAIEngine?.getLectureSource(id))?.blob;
    if (scope !== lectureSourceSession() || lectureDeleteRequests.has(id) ||
        !lectures.some(item => String(item.id) === id && !item.deletingPdf)) {
      throw new Error("لم تعد المحاضرة متاحة في الجلسة الحالية.");
    }
    if (!file) return "";
    if (sessionLectureUrls.has(id)) return sessionLectureUrls.get(id);
    const url = URL.createObjectURL(file);
    sessionLectureUrls.set(id, url);
    return url;
  })();
  lectureSourceRequests.set(key, request);
  try { return await request; }
  finally { if (lectureSourceRequests.get(key) === request) lectureSourceRequests.delete(key); }
}

async function openLecture(id) {
  id = String(id);
  const lecture = lectures.find(item => String(item.id) === id);
  if (!lecture || lecture.deletingPdf || lectureDeleteRequests.has(id) || lectureOpenRequests.has(id)) return;
  const scope = lectureSourceSession();
  const button = activeLectureDetailsId === id
    ? document.querySelector("#studyPreviewOpenSyncedPdf, .lecture-open-file-button") : null;
  const label = button?.textContent;
  const token = {};
  lectureOpenRequests.set(id, token);
  if (button) { button.disabled = true; button.textContent = "جارٍ فتح المحاضرة…"; button.setAttribute("aria-busy", "true"); }
  try {
    const targetUrl = await getLectureSourceUrl(lecture);
    if (lectureOpenRequests.get(id) !== token || scope !== lectureSourceSession() ||
        lectureDeleteRequests.has(id) || !lectures.some(item => String(item.id) === id && !item.deletingPdf) ||
        (button && activeLectureDetailsId !== id)) return;
    if (!targetUrl) {
      throw new Error("لم نعثر على نسخة محفوظة من الملف. اختر ملف PDF من جهازك وحاول مجددًا.");
    }
    if (!isLecturePdf(lecture)) openLectureFilePreview(lecture, targetUrl);
    else openLectureReader(lecture, targetUrl);
  } catch (error) {
    console.error("MedStep lecture restore failed:", error);
    if (scope === lectureSourceSession() && !lectureDeleteRequests.has(id) &&
        (!button || activeLectureDetailsId === id)) {
      void medStepAlert(error?.message || "تعذّر فتح المحاضرة، أعد المحاولة.");
    }
  } finally {
    if (lectureOpenRequests.get(id) === token) lectureOpenRequests.delete(id);
    if (button?.isConnected) {
      button.disabled = false;
      button.textContent = label;
      button.removeAttribute("aria-busy");
    }
  }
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
  if (medStepStudyPreview) {
    const data = structuredClone(medStepStudyPreview.notes || {});
    return data;
  }
  try {
    const value = JSON.parse(localStorage.getItem(PDF_READER_STORAGE_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch (error) { return {}; }
}
function savePdfReaderData(data) {
  if (medStepStudyPreview) {
    if (!activePdfReader) return false;
    const record = data[String(activePdfReader.lectureId)] || {};
    const id = String(activePdfReader.lectureId);
    const success = medStepStudyPreview.saveReaderAnnotations?.(id, medStepStudyPreview.notes[id] || {}, record);
    if (!success) {
      const status = document.getElementById("pdfReaderStatus");
      if (status) status.textContent = "تعذّر حفظ علامات القارئ. تحقق من مساحة التخزين وحجم الرسومات.";
    }
    return !!success;
  }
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

function openLectureReader(lecture, source, initialPage) {
  const modal = document.getElementById("pdfReaderModal");
  if (!modal) { void medStepAlert("تعذّر تشغيل قارئ PDF."); return; }
  if (activePdfReader) closeLectureReader();
  closeLectureDetails();
  activePdfReader = {
    lectureId: String(lecture.id), lectureName: lecture.name, pdf: null,
    pdfiumDocument: null, renderer: "pdfjs",
    page: 1, scale: 1, fitPage: true, matches: [], matchIndex: -1, loading: true,
    toolMode: "off", drawing: null, eraserMode: "pixel",
    undoStack: [], movingDrawing: null, selectedDrawingId: null
  };
  togglePdfReaderNotes(false);
  const readerState = activePdfReader;
  const record = getCurrentPdfReaderRecord();
  readerState.page = Math.max(1, Number(initialPage) || Number(record.page) || 1);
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
  document.getElementById("pdfReaderStatus").textContent = "جارٍ تحميل المحاضرة…";
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("pdf-reader-open");

  let loadingTask, timeout;
  const loadPdf = async () => {
    if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
    if (!window.pdfjsLib && medStepStudyPreview) {
      const pdf = await import("/study/pdf.mjs");
      pdf.GlobalWorkerOptions.workerSrc = "/study/pdf.worker.mjs";
      window.pdfjsLib ||= pdf;
    }
    if (!window.pdfjsLib) throw new Error("قارئ PDF غير متاح. أعد فتح المحاضرة.");
    if (activePdfReader !== readerState) throw new Error("تم إغلاق القارئ.");
    loadingTask = window.pdfjsLib.getDocument({ url: source, ...(medStepStudyPreview ? { isEvalSupported: false } : {}) });
    readerState.loadingTask = loadingTask;
    loadingTask.onProgress = ({ loaded, total }) => {
      if (activePdfReader === readerState && readerState.loading && total > 0) {
        document.getElementById("pdfReaderStatus").textContent = "جارٍ تحميل المحاضرة… " + Math.min(100, Math.round(loaded / total * 100)) + "%";
      }
    };
    return loadingTask.promise;
  };
  const deadline = new Promise((_, reject) => {
    timeout = setTimeout(() => {
      if (loadingTask) void Promise.resolve(loadingTask.destroy()).catch(() => {});
      reject(new Error("انتهت مهلة تحميل المحاضرة. أغلق القارئ وأعد الفتح."));
    }, 45000);
  });
  Promise.race([loadPdf(), deadline]).then(async pdf => {
    clearTimeout(timeout);
    if (activePdfReader !== readerState) {
      try { pdf.destroy(); } catch (error) {}
      return;
    }
    readerState.pdf = pdf;
    readerState.loading = false;
    readerState.page = Math.min(readerState.page, pdf.numPages);
    document.getElementById("pdfReaderTotal").textContent = pdf.numPages;
    document.getElementById("pdfReaderStatus").textContent = "جارٍ تهيئة عرض المحاضرة…";

    try {
      const [library, bytes] = await Promise.all([
        getMedStepPdfiumLibrary(),
        pdf.getData()
      ]);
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

    if (activePdfReader === readerState) await renderPdfReaderPage();
  }).catch(error => {
    clearTimeout(timeout);
    if (activePdfReader !== readerState) return;
    readerState.loading = false;
    console.error("MedStep PDF reader error:", error);
    document.getElementById("pdfReaderStatus").textContent = "تعذّر عرض المحاضرة: " + (error?.message || "أعد فتح الملف.");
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
  const revision = (state.renderRevision || 0) + 1;
  state.renderRevision = revision;
  if (state.pageRenderTask) {
    const previous = state.pageRenderTask;
    previous.cancel();
    await previous.promise.catch(() => {});
    if (activePdfReader !== state || state.renderRevision !== revision) return;
  }
  const pageNumber = Math.max(1, Math.min(state.page, state.pdf.numPages));
  state.page = pageNumber;
  const pageInput = document.getElementById("pdfReaderPage");
  if (pageInput) pageInput.value = pageNumber;
  const canvas = document.getElementById("pdfReaderCanvas");
  const context = canvas.getContext("2d", { alpha: false });
  if (state.fitPage) {
    const fitPage = await state.pdf.getPage(pageNumber);
    if (activePdfReader !== state || state.renderRevision !== revision) return;
    const size = fitPage.getViewport({ scale: 1 });
    const area = document.querySelector(".pdf-reader-document-area");
    if (area && area.clientWidth && area.clientHeight) {
      const style = getComputedStyle(area);
      const width = area.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const height = area.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      state.scale = Math.max(.1, Math.min(width / size.width, height / size.height));
    }
  }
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
      if (!activePdfReader || activePdfReader !== state || state.renderRevision !== revision) {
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
    if (!activePdfReader || activePdfReader !== state || state.renderRevision !== revision) return;
    const viewport = page.getViewport({ scale: state.scale });
    cssWidth = Math.floor(viewport.width);
    cssHeight = Math.floor(viewport.height);
    canvas.width = Math.floor(viewport.width * outputScale);
    canvas.height = Math.floor(viewport.height * outputScale);
    canvas.style.width = cssWidth + "px";
    canvas.style.height = cssHeight + "px";
    canvas.hidden = false;
    const task = page.render({
      canvasContext: context, viewport,
      transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : null
    });
    state.pageRenderTask = task;
    try { await task.promise; }
    catch (error) {
      if (activePdfReader === state && state.renderRevision === revision && error?.name !== "RenderingCancelledException") {
        document.getElementById("pdfReaderStatus").textContent = "تعذّر عرض الصفحة. جرّب إعادة فتح المحاضرة.";
      }
      return;
    } finally { if (state.pageRenderTask === task) state.pageRenderTask = null; }
  }

  if (!activePdfReader || activePdfReader !== state || state.renderRevision !== revision) return;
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
    document.querySelectorAll("#pdfReaderModal .pdf-reader-tool-popover").forEach(p => { if (!p.parentElement.contains(event.target)) p.hidden = true; });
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
  document.querySelectorAll("#pdfReaderModal .pdf-reader-tool-popover").forEach(p => p.hidden = true);
  activePdfReader.toolMode = mode;
  document.getElementById("pdfReaderShapesButton")?.classList.toggle("is-active", ["line","rect","circle"].includes(mode));
  activePdfReader.selectedDrawingId = null;
  installPdfReaderPan();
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
    button.classList.toggle("is-active", (button.dataset.pdfTool === mode || (button.dataset.pdfTool === "select" && mode === "off")));
    button.setAttribute("aria-pressed", (button.dataset.pdfTool === mode || (button.dataset.pdfTool === "select" && mode === "off")) ? "true" : "false");
  });
  const labels = { off:"التصفح", select:"تحديد وتحريك", pen:"القلم", line:"الخط المستقيم", rect:"المستطيل", circle:"الدائرة", highlighter:"التظليل", text:"مربع النص", eraser:"الممحاة" };
  const status = document.getElementById("pdfReaderStatus");
  if (status) status.textContent = "الأداة الحالية: " + (labels[mode] || "التصفح");
  drawPdfReaderAnnotations();
}
function togglePdfReaderEraserMenu() {
  const menu = document.getElementById("pdfReaderEraserMenu");
  if (!menu) return;
  togglePdfReaderPopover("pdfReaderEraserMenu");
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
function togglePdfReaderPopover(id) {
  const menu = document.getElementById(id);
  if (!menu) return;
  const open = menu.hidden;
  document.querySelectorAll("#pdfReaderModal .pdf-reader-tool-popover").forEach(p => p.hidden = true);
  menu.hidden = !open;
  if (open) {
    const anchor = menu.parentElement.getBoundingClientRect();
    const shell = document.querySelector(".pdf-reader-shell").getBoundingClientRect();
    const width = menu.offsetWidth;
    menu.style.left = Math.max(shell.left + 6, Math.min(anchor.left, shell.right - width - 6)) - anchor.left + "px";
    menu.style.right = "auto";
  }
}
function openPdfReaderInkMenu(mode) {
  if (!activePdfReader) return;
  if (activePdfReader.toolMode === mode) togglePdfReaderPopover("pdfReader-" + mode + "-menu");
  else setPdfReaderTool(mode);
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
  const ink=document.getElementById("pdfReader-"+(mode==="highlighter"?"highlighter":"pen")+"-menu");
  const color=ink?.querySelector("[data-ink-color]")?.value||"#d32f2f";
  const width=Number(ink?.querySelector("[data-ink-width]")?.value)||3;
  const alpha=Number(ink?.querySelector("[data-ink-alpha]")?.value||100)/100;
  const type=mode==="eraser"?"eraser":mode;
  pdfReaderRecordSnapshot();
  activePdfReader.drawing={
    id:generateUniqueId(),page:activePdfReader.page,type,
    color,
    width:mode==="eraser"?Math.max(10,width*4):width,
    alpha:mode==="eraser"?1:alpha,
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
function refreshAccountPdfReaderDrawings() {
  if (!activePdfReader || !medStepStudyPreview?.active) return;
  const record = medStepStudyPreview.notes?.[String(activePdfReader.lectureId)] || {};
  const signature = JSON.stringify((record.drawings || []).filter(item => item.page === activePdfReader.page));
  if (signature !== activePdfReader.accountDrawingsSignature) drawPdfReaderAnnotations();
  updatePdfReaderBookmarkButton();
}
function drawPdfReaderAnnotations() {
  if (!activePdfReader) return;
  const canvas=document.getElementById("pdfReaderAnnotationCanvas");
  if(!canvas?.width||!canvas?.height)return;
  const ctx=canvas.getContext("2d"),ratio=Math.min(window.devicePixelRatio||1,2);
  const w=canvas.clientWidth||canvas.width/ratio,h=canvas.clientHeight||canvas.height/ratio;
  ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
  const record=getCurrentPdfReaderRecord(),drawings=(record.drawings||[]).filter(item=>item.page===activePdfReader.page);
  activePdfReader.accountDrawingsSignature = JSON.stringify(drawings);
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
    if(item.type!=="eraser")ctx.globalAlpha=item.alpha??(item.type==="highlighter"?.32:1);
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
  activePdfReader.fitPage = false;
  activePdfReader.scale = Math.max(.1, Math.min(2.2, activePdfReader.scale + delta));
  renderPdfReaderPage();
}
function closeLectureReader() {
  const modal = document.getElementById("pdfReaderModal");
  if (modal) {
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }
  document.body.classList.remove("pdf-reader-open");
  if (activePdfReader?.pdf) {
    try { activePdfReader.pdf.destroy(); } catch (error) {}
  }
  if (activePdfReader?.pdfiumDocument) {
    try { activePdfReader.pdfiumDocument.destroy(); } catch (error) {}
  }
  if (!activePdfReader?.pdf && activePdfReader?.loadingTask) {
    void Promise.resolve(activePdfReader.loadingTask.destroy()).catch(() => {});
  }
  // Keep the session URL valid for concurrent indexing and subsequent opens.
  // It is revoked on deletion or account sign-out instead.
  activePdfReader = null;
}
function updatePdfReaderBookmarkButton() {
  const button = document.getElementById("pdfReaderBookmark");
  if (!button || !activePdfReader) return;
  const record = getCurrentPdfReaderRecord();
  const saved = (record.bookmarks || []).includes(activePdfReader.page);
  const label = button.querySelector("span");
  if (label) label.textContent = saved ? "إزالة العلامة" : "حفظ الصفحة";
  const svg = button.querySelector("svg");
  if (svg) svg.style.fill = saved ? "currentColor" : "none";
  button.title = saved ? "إزالة العلامة" : "حفظ الصفحة";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-pressed", String(saved));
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
async function savePdfReaderNote() {
  if (!activePdfReader) return;
  const quote = getPdfReaderSelection();
  const noteInput = document.getElementById("pdfReaderNoteInput");
  const note = noteInput?.value.trim();
  if (!note) {
    document.getElementById("pdfReaderStatus").textContent = "اكتب الملاحظة أولاً ثم اضغط حفظ.";
    noteInput?.focus();
    return;
  }
  const reader = activePdfReader;
  const status = document.getElementById("pdfReaderStatus");
  const item = { id: medStepStudyPreview ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2,6), page: reader.page, quote: quote || "", note, createdAt: new Date().toISOString() };
  let saved;
  if (medStepStudyPreview?.saveNote) {
    if (noteInput.readOnly) return;
    noteInput.readOnly = true;
    status.textContent = "جارٍ حفظ الملاحظة في حسابك…";
    try {
      await medStepStudyPreview.saveNote(reader.lectureId, item);
      saved = true;
    } catch (error) {
      if (activePdfReader === reader) status.textContent = error.message || "تعذّر حفظ الملاحظة. أعد المحاولة.";
    } finally {
      noteInput.readOnly = false;
    }
  } else {
    saved = updateCurrentPdfReaderRecord(record => { record.notes = Array.isArray(record.notes) ? record.notes : []; record.notes.push(item); });
  }
  if (saved && activePdfReader === reader) {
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
  host.innerHTML = items.length ? items.map(item => `<article class="pdf-reader-saved-item"><button type="button" class="pdf-reader-saved-jump" onclick="jumpToPdfReaderPage(${item.page})"><strong>${item.type === "bookmark" ? "★" : "✎"} صفحة ${item.page}</strong><span>${escapePdfReaderHtml(item.label)}</span>${item.quote ? `<small>${escapePdfReaderHtml(item.quote)}</small>` : ""}</button>${item.type === "note" && (!medStepStudyPreview || medStepStudyPreview.deleteNote) ? `<button type="button" class="pdf-reader-delete-note" onclick="deletePdfReaderNote('${item.id}')">حذف</button>` : ""}</article>`).join("") : '<p class="pdf-reader-empty">ستظهر هنا تعليقاتك وعلاماتك المرجعية.</p>';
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
  const reader = activePdfReader;
  if (!reader || !(await medStepConfirm("هل تريد حذف هذا التعليق؟")) || activePdfReader !== reader) return;
  if (medStepStudyPreview?.deleteNote) {
    try {
      await medStepStudyPreview.deleteNote(reader.lectureId, id);
    } catch (error) {
      if (activePdfReader === reader) document.getElementById("pdfReaderStatus").textContent = error.message || "تعذّر حذف الملاحظة.";
    }
    return;
  }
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
  if (!medStepStudyPreview) {
    try { localStorage.setItem('medstep_last_lecture_id', String(id)); } catch (error) {}
  }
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
        <h4>${title}</h4><span class="lecture-details-group-meta"><span class="lecture-details-count">${count}</span><span class="medstep-chevron lecture-details-arrow" aria-hidden="true"></span></span>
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
  if (medStepStudyPreview) return medStepStudyPreview.summaries || {};
  try { const data = JSON.parse(localStorage.getItem("medstep_lecture_summaries") || "{}"); return data && typeof data === "object" && !Array.isArray(data) ? data : {}; } catch (error) { return {}; }
}
async function saveLectureSummary(lectureId) {
  const input = document.getElementById("lectureSummaryInput"), status = document.getElementById("lectureSummaryStatus"), savedAt = document.getElementById("lectureSummarySavedAt");
  if (!input || !lectures.some(item => String(item.id) === String(lectureId))) return;
  if (medStepStudyPreview) {
    const value = input.value.trim();
    if (status) status.textContent = "جارٍ حفظ الملخص على الحساب…";
    try {
      const updatedAt = await medStepStudyPreview.saveSummary(String(lectureId), value);
      if (status) status.textContent = "تم الحفظ على الحساب";
      if (savedAt) savedAt.textContent = value ? "آخر حفظ: " + new Date(updatedAt).toLocaleString("ar") : "تم حذف الملخص";
    } catch (error) {
      if (status) status.textContent = "لم تتم المزامنة";
      medStepAlert(error.message || "تعذّر حفظ الملخص على الحساب. أعد المحاولة.");
    }
    return;
  }
  try { const summaries = getLectureSummaries(), value = input.value.trim(); if (value) summaries[String(lectureId)] = { text: value, updatedAt: new Date().toISOString() }; else delete summaries[String(lectureId)]; localStorage.setItem("medstep_lecture_summaries", JSON.stringify(summaries)); if (status) status.textContent = "تم الحفظ"; if (savedAt) savedAt.textContent = value ? "آخر حفظ: " + new Date(summaries[String(lectureId)].updatedAt).toLocaleString("ar") : "تم حذف الملخص الفارغ"; } catch (error) { if (status) status.textContent = "تعذر الحفظ"; medStepAlert("تعذّر حفظ الملخص. تحقق من مساحة التخزين في المتصفح."); }
}
function prepareLectureAction(action, lectureId) {
  const lecture = lectures.find(item => String(item.id) === String(lectureId)); if (!lecture) return; const subject = resolveLectureSubject(lecture.subject || "غير مصنف");
  if (action === "card") { showAppView("cards"); const select = document.getElementById("subject"); if (select) select.value = subject; renderCardLectureOptions(String(lecture.id)); const field = document.getElementById("question"); field?.scrollIntoView({ behavior: "smooth", block: "center" }); field?.focus({ preventScroll: true }); return; }
  if (action === "quiz") { showAppView("quizzes"); const select = document.getElementById("manualQuizSubject"); if (select) select.value = subject; renderManualQuizLectureOptions(String(lecture.id)); const field = document.getElementById("manualQuizTitle"); if (field) field.value = "اختبار: " + (lecture.name || "محاضرة"); field?.scrollIntoView({ behavior: "smooth", block: "center" }); field?.focus({ preventScroll: true }); return; }
  if (action === "task") { showAppView("planner"); const title = document.getElementById("studyTaskTitle"), subjectInput = document.getElementById("studyTaskSubject"); if (title && !title.value.trim()) title.value = "مراجعة: " + (lecture.name || "محاضرة"); if (subjectInput) subjectInput.value = subject; renderStudyTaskLectureOptions(String(lecture.id)); const select = document.getElementById("studyTaskLecture"); if (select) select.value = String(lecture.id); title?.scrollIntoView({ behavior: "smooth", block: "center" }); title?.focus({ preventScroll: true }); }
}

function getLectureStudySteps() {
  if (medStepStudyPreview) return medStepStudyPreview.lectureSteps;
  try {
    const data = JSON.parse(localStorage.getItem("medstep_lecture_steps") || "{}");
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch (error) { return {}; }
}

function updateAccountLectureSteps() {
  if (!medStepStudyPreview || !activeLectureDetailsId) return;
  const steps = getLectureStudySteps()[activeLectureDetailsId];
  document.querySelectorAll("#studentLectureProgress input").forEach(input => {
    if (!input.disabled) input.checked = steps?.[input.value] === true;
  });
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
  if (medStepStudyPreview) return medStepStudyPreview.results;
  try {
    const data = JSON.parse(localStorage.getItem("medstep_lecture_quiz_results") || "[]");
    return Array.isArray(data) ? data : [];
  } catch (error) { return []; }
}

function buildLectureQuizResult(quiz, questions, answers, score) {
  const missedQuestions = questions
    .filter((question, index) => answers?.[index] !== question.correctOption)
    .map(({ prompt, options, correctOption, explanation }) => ({ prompt, options, correctOption, explanation }))
    .filter(question => JSON.stringify(question).length <= 4000)
    .slice(0, 5);
  return {
    id: medStepStudyPreview ? crypto.randomUUID() : generateUniqueId(),
    quizId: String(quiz.id || ""),
    lectureId: quiz.lectureId ? String(quiz.lectureId) : "",
    title: String(quiz.title || "اختبار"),
    subject: String(quiz.subject || ""),
    score,
    total: questions.length,
    percentage: Math.round(score / questions.length * 100),
    completedAt: new Date().toISOString(),
    missedQuestions
  };
}

function saveLectureQuizResult(quiz, questions, answers, score) {
  if (!quiz || !Array.isArray(questions) || !questions.length) return;
  try {
    const results = getLectureQuizResults();
    results.unshift(buildLectureQuizResult(quiz, questions, answers, score));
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
  if (medStepStudyPreview) return;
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
  cardLibrarySubject = resolveLectureSubject(linked[0]?.subject || lecture.subject);
  cardLibraryLectureId = String(lecture.id);
  renderCards();
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (typeof window.medStepNuwaOnPageChange === "function") window.medStepNuwaOnPageChange(viewName);
}

function openLectureRelatedQuizzes(lectureId) {
  if (!medStepRequireStudent(() => openLectureRelatedQuizzes(lectureId))) return;
  const lecture = lectures.find(item => String(item.id) === String(lectureId));
  if (!lecture) return;
  const linked = manualQuizzes.filter(quiz => String(quiz.lectureId || "") === String(lecture.id));
  showAppView("quizzes");
  manualQuizLibrarySubject = resolveLectureSubject(linked[0]?.subject || lecture.subject);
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

function renderAccountQuizResults() {
  const host = document.getElementById("studentQuizResultRows");
  if (!host) return;
  host.innerHTML = getLectureQuizResults().map(result => {
    const date = result.completedAt ? new Date(result.completedAt).toLocaleString("ar") : "";
    return `<article class="quiz-landing-item"><div><strong>${escapeHTML(result.title)}</strong><small>${escapeHTML(resolveLectureSubject(result.subject))}${date ? " · " + escapeHTML(date) : ""}</small></div><bdi>${result.score} / ${result.total} · ${result.percentage}%</bdi></article>`;
  }).join("") || '<p class="quiz-library-empty">لا توجد نتائج محفوظة بعد.</p>';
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

  if (medStepStudyPreview) {
    panel.innerHTML = '<button type="button" class="btn-small-ghost" onclick="closeLectureDetails()">← العودة إلى المحاضرات</button>' +
      '<section class="lecture-details-hero lecture-details-hero-compact"><div class="lecture-details-title"><h3>' + escapeHTML(lecture.name) +
      '</h3><p>' + (lecture.hasPrivatePdf ? "محفوظة في حسابك" : lecturePdfSyncLabel(lecture.pdfSync) ||
        "اختر ملف PDF الخاص بهذه المحاضرة لعرض ملاحظاتها على الصفحات.") + '</p></div>' +
      (lecture.deletingPdf ? '<p role="status">الحذف لم يكتمل. ارجع إلى المحاضرات وأعد محاولة الحذف.</p>' :
      lecture.hasPrivatePdf || lecture.pdfSync ? '<button type="button" class="btn btn-primary" id="studyPreviewOpenSyncedPdf">فتح ملف المحاضرة</button>' : "") +
      '<button type="button" class="btn btn-ghost" id="studyPreviewChoosePdf"' + (lecture.deletingPdf ? " disabled" : "") + '>اختيار ملف PDF</button>' +
      '<input type="file" id="studyPreviewPdf" accept=".pdf,application/pdf" hidden></section>' +
      '<section class="lecture-details-section"><h4>تقدّم المحاضرة</h4><div class="student-lecture-progress" id="studentLectureProgress">' +
      '<label><input type="checkbox" value="read">قراءة المحاضرة</label><label><input type="checkbox" value="summary">مراجعة الملخص</label>' +
      '<label><input type="checkbox" value="quiz">حل الاختبار</label><label><input type="checkbox" value="cards">مراجعة البطاقات</label></div>' +
      '<p id="studentLectureProgressStatus" role="status"></p></section>';
    updateAccountLectureSteps();
    const progressStatus = document.getElementById("studentLectureProgressStatus");
    document.getElementById("studentLectureProgress").addEventListener("change", async event => {
      const control = event.target;
      control.disabled = true;
      try {
        await medStepStudyPreview.setLectureStep(lecture.id, control.value, control.checked);
        if (progressStatus.isConnected) progressStatus.textContent = "تم حفظ التقدّم في حسابك.";
      } catch {
        if (progressStatus.isConnected) progressStatus.textContent = "تعذّر حفظ التقدّم. أعد المحاولة.";
      } finally {
        control.disabled = false;
        if (control.isConnected) updateAccountLectureSteps();
      }
    });
    const input = document.getElementById("studyPreviewPdf");
    document.getElementById("studyPreviewChoosePdf").onclick = () => input.click();
    document.getElementById("studyPreviewOpenSyncedPdf")?.addEventListener("click", () => void openLecture(lecture.id));
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (await file.slice(0, 5).text() !== "%PDF-") {
        await medStepAlert("اختر ملف PDF صالحًا.");
        input.value = "";
        return;
      }
      if (!medStepStudyPreview.active || activeLectureDetailsId !== String(lecture.id)) return;
      const previous = sessionLectureUrls.get(String(lecture.id));
      if (previous) URL.revokeObjectURL(previous);
      const source = URL.createObjectURL(file);
      sessionLectureUrls.set(String(lecture.id), source);
      openLectureReader(lecture, source);
    };
    return;
  }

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
      (fileAvailable ? "فتح المحاضرة" : "جارٍ فحص الملف…") + '</button>' +
    '</section>' +
    '<section class="lecture-summary-coming-soon" aria-label="ملخص المحاضرة">' +
      '<div><strong>ملخص المحاضرة</strong><small>ميزة قيد التطوير</small></div>' +
      '<button type="button" disabled aria-disabled="true">قريباً</button>' +
    '</section>' +
    '<details class="lecture-more-disclosure">' +
      '<summary><span><strong>المزيد</strong><small>أدوات الدراسة والمحتوى المرتبط</small></span><span class="medstep-chevron lecture-summary-chevron" aria-hidden="true"></span></summary>' +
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

  if (!fileAvailable) {
    const button = panel.querySelector('.lecture-open-file-button');
    const updateFileButton = source => {
      if (!button?.isConnected) return;
      button.disabled = !source;
      button.textContent = source ? "فتح المحاضرة" : "الملف غير متاح";
    };
    void getLectureSourceUrl(lecture).then(updateFileButton, () => updateFileButton(""));
  }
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
let medStepAIReviewRevision = 0;
let medStepAIReviewBusy = false;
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
let medStepAIStudentUid = "";
const medStepAIAccountChats = new Map();
function medStepAIConversationKey(lectureId) {
  const key = String(lectureId || "__general__");
  return medStepAIStudentUid ? "student:" + medStepAIStudentUid + ":" + key : key;
}

function medStepAIAccountChatActive() {
  return Boolean(typeof medStepStudyPreview !== "undefined" && medStepStudyPreview?.active && medStepAIStudentUid && medStepStudyPreview.uid === medStepAIStudentUid &&
    window.MedStepStudentAccess?.userId() === medStepAIStudentUid && medStepStudyPreview.saveNuwaChat);
}
function medStepAIChatGenerationKey(id) { return "medstep_nuwa_generation:" + medStepAIConversationKey(id); }
function medStepAIChatGeneration(id) {
  try { return localStorage.getItem(medStepAIChatGenerationKey(id)) || "initial"; } catch { return "initial"; }
}
function medStepAIRememberGeneration(id, generation) {
  try { localStorage.setItem(medStepAIChatGenerationKey(id), generation); } catch {}
}
function medStepAIChatAdditions(before, after) {
  const signature = message => JSON.stringify([message.role, message.savedAt, message.text]);
  const seen = new Set(before.map(signature));
  return after.filter(message => !seen.has(signature(message)));
}
function medStepAIAccountSaveChat(id, messages, clear = false) {
  if (!medStepAIAccountChatActive()) return true;
  const previous = medStepAIAccountChats.get(id);
  if (!previous && !clear) return true; // wait for the initial local read before migrating
  const generation = clear ? crypto.randomUUID() : previous.generation;
  const seed = clear || previous.seeded ? [] : previous.messages;
  const additions = clear ? [] : medStepAIChatAdditions(previous.messages, messages);
  if (!clear && !seed.length && !additions.length && previous.seeded) return true;
  if (!clear && !seed.length && !additions.length) return true;
  const next = {generation, messages, seeded:true};
  // Enqueue publishes synchronously; install the baseline before that notification.
  medStepAIAccountChats.set(id, next);
  const saved = medStepStudyPreview.saveNuwaChat(id, {generation, seed, additions, clear});
  if (saved) medStepAIRememberGeneration(id, generation);
  else {
    medStepAIAccountChats.set(id, {...(previous || next), unsynced:true});
    const status = document.getElementById("medstepAIStatus");
    if (status) status.textContent = "حُفظت المحادثة محليًا، لكن تعذّر حفظها في قائمة مزامنة الحساب.";
  }
  return saved;
}
function medStepAIReceiveAccountChat() {
  if (!medStepAIAccountChatActive() || !medStepStudyPreview.nuwaChatsReady) return;
  const id = medStepAICurrentLectureId;
  const previous = medStepAIAccountChats.get(id);
  if (!previous || previous.unsynced || !medStepAILoadedConversationIds.has(medStepAIConversationKey(id))) return;
  const remote = medStepStudyPreview.nuwaChats?.[id];
  if (!remote) return;
  if (remote.generation !== previous.generation) medStepAICancelActiveRequest();
  medStepAIRememberGeneration(id, remote.generation);
  medStepAIAccountChats.set(id, {generation:remote.generation, messages:remote.messages, seeded:true});
  if (JSON.stringify(medStepAIConversation) === JSON.stringify(remote.messages)) return;
  medStepAIConversation = remote.messages.slice(-30);
  medStepAIConversationsByLecture[id] = medStepAIConversation.slice();
  medStepAIRenderConversation();
  void medStepAISaveConversation(id);
}
function medStepAISaveConversation(lectureId = medStepAICurrentLectureId) {
  const key = medStepAIConversationKey(lectureId);
  const snapshot = (lectureId === medStepAICurrentLectureId
    ? medStepAIConversation
    : (medStepAIConversationsByLecture[lectureId] || [])).slice(-30);
  medStepAIConversationsByLecture[lectureId] = snapshot;
  if (medStepAIAccountChatActive() && !medStepAILoadedConversationIds.has(key)) return Promise.resolve(false);
  medStepAIAccountSaveChat(lectureId, snapshot);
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

let medStepAIClearingConversation = false;
async function medStepAIClearConversation() {
  if (medStepAIClearingConversation) return;
  const id = medStepAICurrentLectureId;
  const key = medStepAIConversationKey(id);
  const button = document.getElementById("medstepAIClearConversationButton");
  medStepAIClearingConversation = true;
  if (button) button.disabled = true;
  try {
    const message = "هل تريد مسح المحادثة الحالية مع نَوَى؟ لن تُحذف المحاضرات أو البطاقات أو المحادثات الأخرى.";
    const confirmed = document.fullscreenElement
      ? window.confirm(message) : await medStepConfirm(message, "مسح المحادثة");
    if (!confirmed || id !== medStepAICurrentLectureId || key !== medStepAIConversationKey(id)) return;
    medStepAICancelActiveRequest();
    ++medStepAIConversationLoadToken;
    medStepAIConversation = [];
    medStepAIConversationsByLecture[id] = [];
    medStepAILoadedConversationIds.add(key);
    medStepAICurrentResults = [];
    medStepAICurrentIndex = 0;
    const input = document.getElementById("medstepAIQuestion");
    if (input) input.value = "";
    medStepAISyncSendButton();
    medStepAIRenderConversation();
    const cloudClearSaved = medStepAIAccountSaveChat(id, [], true);
    const previous = medStepAIConversationSaveQueues.get(key) || Promise.resolve();
    const next = previous.catch(() => {}).then(() => {
      if (!window.MedStepAIEngine?.deleteChatConversation) throw new Error("Storage unavailable");
      return window.MedStepAIEngine.deleteChatConversation(key);
    });
    medStepAIConversationSaveQueues.set(key, next);
    await next;
    if (id === medStepAICurrentLectureId && key === medStepAIConversationKey(id)) {
      const status = document.getElementById("medstepAIStatus");
      if (status && !medStepAIConversation.length && !medStepAIActiveAbortController) status.textContent = cloudClearSaved ? "تم مسح المحادثة. يمكنك بدء محادثة جديدة." : "تم المسح على الجهاز، لكن تعذّرت مزامنة المسح مع الحساب.";
    }
  } catch (error) {
    console.warn("Nuwa conversation clear failed:", error);
    const message = "تعذّر حفظ المسح على الجهاز. حاول مجدداً.";
    if (document.fullscreenElement) window.alert(message);
    else await medStepAlert(message);
  } finally {
    medStepAIClearingConversation = false;
    if (button) button.disabled = false;
  }
}

function medStepAISwitchConversation(lectureId) {
  const id = String(lectureId || "");
  const previousId = medStepAICurrentLectureId;
  const conversationKey = medStepAIConversationKey(id);
  if (previousId === id && medStepAILoadedConversationIds.has(conversationKey)) {
    medStepAIConversation = (medStepAIConversationsByLecture[id] || medStepAIConversation || []).slice(-30);
    medStepAIReceiveAccountChat();
    medStepAIRenderConversation();
    return;
  }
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
    if (medStepAIAccountChatActive()) {
      const remote = medStepStudyPreview.nuwaChats?.[id];
      if (remote) {
        medStepAIAccountChats.set(id, {generation:remote.generation, messages:remote.messages, seeded:true});
        medStepAIRememberGeneration(id, remote.generation);
        medStepAIConversation = remote.messages.concat(medStepAIChatAdditions(remote.messages, medStepAIChatAdditions(initialSnapshot, live))).slice(-30);
      } else {
        medStepAIAccountChats.set(id, {generation:medStepAIChatGeneration(id), messages:restored, seeded:false});
      }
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
  const leader = null;
  const leaderTitle = null;
  const title = modal?.querySelector("#medstepAISubtitle");
  const chatHeading = null;
  const disclaimer = modal?.querySelector(".medstep-ai-local-disclaimer");
  modal?.classList.toggle("medstep-ai-guide-mode", medStepAIMode === "guide");
  modal?.classList.toggle("medstep-ai-study-mode", medStepAIMode === "study");
  if (lectureBar) lectureBar.hidden = medStepAIMode !== "study";
  if (tools) tools.hidden = medStepAIMode !== "study";
  if (leaderTitle) leaderTitle.textContent = medStepAIMode === "study" ? "مساعد الدراسة" : "مساعد الموقع";
  if (leader) leader.textContent = medStepAIMode === "study" ? "ألخّص وأشرح وأجهّز لك أسئلة." : "أشرح لك الصفحات والأدوات ببساطة.";
  
  if (title) title.textContent = "المساعد الدراسي";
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

function medStepRequireStudent(resume) {
  if (!document.documentElement.hasAttribute("data-student-tools")) return true;
  if (window.MedStepStudentAccess) return window.MedStepStudentAccess.require(resume);
  window.addEventListener("medstep-student-access-ready", resume, { once: true });
  return false;
}

async function medStepFetchStudentTool(tool, legacyUrl, options) {
  if (!document.documentElement.hasAttribute("data-student-tools")) return fetch(legacyUrl, options);
  const token = await window.MedStepStudentAccess?.token();
  if (!token) throw new Error("سجّل الدخول بحساب بريده مؤكّد لاستخدام هذه الأداة.");
  return fetch("/api/student/" + tool, {
    ...options,
    headers: { ...options.headers, Authorization: "Bearer " + token }
  });
}

async function medStepAIReadPageImage({ page, image, region, purpose, target, signal }) {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, region ? 40000 : 45000);
  try {
  const response = await medStepFetchStudentTool("vision", null, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ page, image, ...(region ? { region } : {}), ...(purpose ? { purpose } : {}), ...(target ? { target } : {}) }),
    signal: controller.signal
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) {
    const error = new Error(result?.error || "تعذّرت قراءة الصورة.");
    error.code = response.status === 401 || response.status === 403 ? "account_required" :
      response.status === 429 ? "daily_quota" : result?.code || (response.status >= 500 ? "vision_unavailable" : "");
    throw error;
  }
  return result;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", cancel);
  }
}

window.addEventListener("medstep-student-locked", () => {
  medStepAICancelActiveRequest();
  closeMedStepAI();
  medStepAIPauseReading();
  window.MedStepNuwaMap?.reset();
  for (const key of Object.keys(medStepAIConversationsByLecture)) delete medStepAIConversationsByLecture[key];
  ++medStepAIConversationLoadToken;
  medStepAIStudentUid = "";
  void showDocumentReading("");
  medStepAIConversation = [];
  medStepAICurrentLectureId = "";
  medStepAILoadedConversationIds.clear();
  medStepAIAccountChats.clear();
  medStepAIRenderConversation();
  void closeFocusQuiz(false, true);
  closeManualQuestionModal();
  if (document.getElementById("quizzesView")?.classList.contains("active")) showAppView("home");
});

function openMedStepAI(preferredLectureId) {
  if (!medStepRequireStudent(() => openMedStepAI(preferredLectureId))) return;
  const nextUid = window.MedStepStudentAccess?.userId() || "";
  if (nextUid !== medStepAIStudentUid) {
    medStepAICancelActiveRequest();
    ++medStepAIConversationLoadToken;
    for (const key of Object.keys(medStepAIConversationsByLecture)) delete medStepAIConversationsByLecture[key];
    medStepAILoadedConversationIds.clear();
    medStepAIAccountChats.clear();
    medStepAIConversation = [];
    medStepAICurrentLectureId = "";
  }
  medStepAIStudentUid = nextUid;
  const modal = document.getElementById("medstepAIModal");
  const select = document.getElementById("medstepAILectureSelect");
  if (!modal || !select) return;
  const detailPanel = document.getElementById("lectureDetailsPanel");
  const inLectureStudy = Boolean(preferredLectureId || (activeLectureDetailsId && detailPanel && !detailPanel.hidden));
  const mode = "study";
  const previous = select.value;
  select.innerHTML = '<option value="">محادثة عامة</option>' + lectures.map(item => '<option value="' + escapeAttr(item.id) + '">' + escapeHTML(item.name || "محاضرة بلا عنوان") + ' · ' + escapeHTML(resolveLectureSubject(item.subject || "غير مصنف")) + '</option>').join("");
  const requested = String(preferredLectureId || (inLectureStudy ? activeLectureDetailsId : "") || (inLectureStudy ? previous : ""));
  const target = inLectureStudy && lectures.some(item => String(item.id) === requested) ? requested : "";
  let sources = medStepAISelectedLectureIds;
  if (!medStepAIActiveAbortController || preferredLectureId) {
    let savedSources = [];
    try { savedSources = JSON.parse(localStorage.getItem("medstep_ai_selected_lectures") || "[]"); } catch (error) {}
    sources = target ? [target] : Array.isArray(savedSources) ? savedSources.map(String) : [];
  }
  setMedStepAIMode(mode);
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("medstep-ai-modal-open");
  const sourcePanel = document.getElementById("medstepAILectureSourcePanel");
  if (sourcePanel) sourcePanel.hidden = true;
  medStepAISetActionsMenu(false);
  medStepAISelectLecture("", sources);
  const input = document.getElementById("medstepAIQuestion");
  if (input) {
    input.value = "";
    input.placeholder = "اسأل نَوَى...";
  }
  medStepAISyncSendButton();
}

function medStepAISetActionsMenu(open, restoreFocus = false) {
  const menu = document.getElementById("medstepAIActionsMenu");
  const button = document.getElementById("medstepAIActionsButton");
  if (!menu || !button) return;
  menu.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
  if (open) {
    const panel = document.getElementById("medstepAILectureSourcePanel");
    if (panel && !panel.hidden) medStepAIToggleLectureSourcePicker();
  } else if (restoreFocus) button.focus();
}
function medStepAIToggleActionsMenu() {
  medStepAISetActionsMenu(Boolean(document.getElementById("medstepAIActionsMenu")?.hidden));
}
function medStepAIShowSuggestions() {
  const input = document.getElementById("medstepAIQuestion");
  input?.closest(".medstep-ai-chat-panel")?.classList.add("has-input-focus");
  input?.focus();
}
document.addEventListener("click", event => {
  const menu = document.getElementById("medstepAIActionsMenu");
  if (menu && !menu.hidden && !menu.contains(event.target) &&
      !document.getElementById("medstepAIActionsButton")?.contains(event.target)) medStepAISetActionsMenu(false);
  const panel = document.getElementById("medstepAILectureSourcePanel");
  if (panel && !panel.hidden && !panel.contains(event.target) &&
      !document.getElementById("medstepAILectureSourceButton")?.contains(event.target)) medStepAIToggleLectureSourcePicker();
});

function closeMedStepAI() {
  medStepAISetActionsMenu(false);
  medStepAIHideSuggestions();
  medStepAIOcrPanelReset();
  const modal = document.getElementById("medstepAIModal");
  if (!modal) return;
  window.MedStepNuwaMap?.close();
  medStepAISaveReviewDraft();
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
  const label = button.querySelector("span");
  if (label) label.textContent = button.title;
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
  const actions = document.getElementById("medstepAIActionsMenu");
  if (actions && !actions.hidden) { medStepAISetActionsMenu(false, true); return; }
  const sources = document.getElementById("medstepAILectureSourcePanel");
  if (sources && !sources.hidden) { medStepAIToggleLectureSourcePicker(); document.getElementById("medstepAILectureSourceButton")?.focus(); return; }
  if (!document.fullscreenElement && window.MedStepNuwaMap?.back()) return;
  if (document.getElementById("medstepAIModal")?.classList.contains("open") && !document.fullscreenElement) closeMedStepAI();
});


function medStepAIDisplayLectureName(name) {
  return String(name || "محاضرة بلا عنوان").replace(/\.pdf$/iu, "").replace(/[_-]\d{6,}(?:[_-]\d{6,})*$/u, "").trim() || "محاضرة";
}
function medStepAIUpdateLectureSourcePicker() {
  const button = document.getElementById("medstepAILectureSourceButton");
  const list = document.getElementById("medstepAILectureSourceList");
  const count = document.getElementById("medstepAILectureSourceCount");
  if (!button || !list) return;
  const selected = new Set(medStepAISelectedLectureIds.map(String));
  if (count) {
    const source = selected.size === 1 && lectures.find(item => selected.has(String(item.id)));
    const name = source ? medStepAIDisplayLectureName(source.name) : selected.size ? selected.size + " محاضرات محددة" : "اختر محاضراتك";
    count.textContent = name;
    button.title = name;
    button.setAttribute("aria-label", "مصادر المحاضرات: " + name);
  }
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
  if (!panel.hidden) { medStepAISetActionsMenu(false); medStepAIUpdateLectureSourcePicker(); }
}

function medStepAIChangeAllLectureSources(checked) {
  medStepAISelectLecture("", checked ? lectures.map(item => String(item.id)) : []);
}

function medStepAIChangeLectureSource(input) {
  const next = new Set(medStepAISelectedLectureIds);
  if (input.checked) next.add(input.value);
  else next.delete(input.value);
  medStepAISelectLecture("", [...next]);
}

let documentReadingTimer, documentReadingToken=0;
async function showDocumentReading(id,start=false,details=false) {
  clearTimeout(documentReadingTimer);
  const token=++documentReadingToken,scope=medStepAIReadingScope();
  const panel=document.getElementById("nuwaCloudDraft");
  if(!panel)return;
  const label=panel.querySelector("summary"), body=panel.querySelector("div");
  panel.hidden=true;panel.open=false;body.textContent="";
  if(!id||!scope||!medStepAICloudOcrEnabled())return;
  const current=()=>token===documentReadingToken&&scope===medStepAIReadingScope()&&id===medStepAICurrentLectureId;
  try{
    const path="preparation/"+encodeURIComponent(id)+"?document=1"+(details?"&details=1":"");
    const res=await medStepFetchStudentTool(path,null,{method:start?"POST":"GET",cache:"no-store",signal:AbortSignal.timeout(20000)});
    const data=await res.json();
    if(!current())return;
    if(!res.ok||data.state==="absent"){
      if(res.status===404&&lectures.some(l=>String(l.id)===id&&l.pdfSync)){
        label.textContent="بانتظار رفع الملف · أبقِ الموقع مفتوحًا";panel.hidden=false;
        documentReadingTimer=setTimeout(()=>showDocumentReading(id),6000);
      }
      return;
    }
    if(data.legacyError&&!start)return showDocumentReading(id,true);
    if((data.state==="indexed"||data.state==="done"||data.state==="error"&&data.completed)&&!details)return showDocumentReading(id,false,true);
    panel.hidden=false;
    if(data.state==="indexed"){
      label.textContent="النص السحابي متاح · "+data.total+" مقطع";
      body.textContent="نص مستخرج للمراجعة، قد تغيب الصور وبعض الصفحات.\n\n"+medStepStudyText(data.parts.join("\n"));
      return;
    }
    label.textContent=data.state==="queued"?(data.waiting==="quota"?"الخدمة محدودة · المحاولة التالية "+new Date(data.retryAt).toLocaleTimeString("ar-u-nu-latn",{hour:"2-digit",minute:"2-digit"}):data.waiting==="retry"?"التجهيز السحابي مستمر · إعادة تلقائية للأجزاء المتعثرة":"استخراج النص بالخلفية · الصور تحتاج الموقع")+(data.total?" · "+data.completed+"/"+data.total:""):
      data.state==="done"?"عرض المسودة السحابية · "+data.completed+" مقطع":
      data.state==="review"?"يحتاج الملف إلى قراءة الصفحات على الجهاز":"تعذّر تجهيز بعض المقاطع · "+data.completed+"/"+data.total+" · اضغط تجهيز للمحاولة";
    body.textContent=data.state==="queued"?"تستمر قراءة النص على الخادم. أبقِ الموقع مفتوحًا لاستكمال فهرسة الصفحات والصور.":
      data.drafts?.length?"مسودة غير مدققة للنص المتاح، قد تغيب الصور وبعض الصفحات. راجع الأصل.\n\n"+data.drafts.map((x,i)=>x||"تعذّر تجهيز المقطع "+(i+1)).join("\n\n"):
      "استخدم تجهيز المحاضرة لفحص النص والصور على هذا الجهاز.";
    if(data.state==="queued")documentReadingTimer=setTimeout(()=>showDocumentReading(id),10000);
  }catch{if(current()){panel.hidden=false;label.textContent="تعذّر التحقق من حالة المسودة السحابية";}}
}

function medStepAISelectLecture(lectureId, sourceIds) {
  const sources = sourceIds || (lectureId ? [String(lectureId)] : []);
  const chosen = lectures.filter(item => sources.includes(String(item.id)));
  const selectedIds = chosen.map(item => String(item.id));
  const id = chosen.length === 1 ? String(chosen[0].id) : "";
  if (medStepAICurrentLectureId !== id || selectedIds.length !== medStepAISelectedLectureIds.length ||
      selectedIds.some(selectedId => !medStepAISelectedLectureIds.includes(selectedId))) {
    medStepAICancelActiveRequest();
  }
  if (medStepAICurrentLectureId !== id) {
    medStepAIOcrPanelReset();
    medStepAISaveReviewDraft();
    medStepAIResetReviewView();
  }
  medStepAISwitchConversation(id);
  medStepAISelectedLectureIds = selectedIds;
  try { localStorage.setItem("medstep_ai_selected_lectures", JSON.stringify(medStepAISelectedLectureIds)); } catch (error) {}
  const select = document.getElementById("medstepAILectureSelect");
  if (select) select.value = id;
  medStepAIUpdateLectureSourcePicker();
  void showDocumentReading(id);
  medStepAICurrentResults = []; medStepAICurrentIndex = 0;
  const lecture = id ? chosen[0] : null;
  const name = document.getElementById("medstepAILectureName");
  const subject = document.getElementById("medstepAILectureSubject");
  const indexButton = document.getElementById("medstepAIIndexButton");
  const question = document.getElementById("medstepAIQuestion");
  const status = document.getElementById("medstepAIStatus");
  const meta = document.getElementById("medstepAIIndexMeta");
  const isPdf = lecture && (/pdf/i.test(String(lecture.type || "")) || /\.pdf$/i.test(lecture.name || ""));
  medStepAIUpdateUnifiedButton(id);
  if (question) question.disabled = false;
  medStepAISyncSendButton();
  if (name) name.textContent = lecture?.name || (chosen.length ? chosen.length + " محاضرات محددة" : "محادثة عامة");
  if (subject) subject.textContent = lecture ? resolveLectureSubject(lecture.subject || "غير مصنف") : "";
  if (status) status.textContent = "";
  if (meta) meta.textContent = "";
  const oldAutoStatus = document.getElementById("medstepAIAutoIndexStatus");
  if (oldAutoStatus) { oldAutoStatus.textContent = ""; oldAutoStatus.hidden = true; }
  medStepAIRenderConversation();
  medStepAIUpdateOrganizationView(id);
  if (lecture && !medStepAIRenderReviewJob(id)) {
    void medStepAIRefreshLectureStatus(id);
    void restoreLecturePreparation();
  }
}

// Preparation has one public, live status row. Existing detailed status
// producers are retained for reviews and errors, without duplicate UI rows.
function medStepAIPreparationProgressLabel({review, preparation, upload, planning, unified, organization, saved, meta, organizationMeta, recoveryMeta, recoveryOpen}) {
  const compact = value => String(value || "").replace(/\s+/g, " ").trim();
  if (review?.state === "pending") return compact((review.progress || "بانتظار قراءة المحاضرة…") + (review.localSaveUnavailable ? " · الحفظ المحلي غير متاح." : ""));
  if (review?.state === "approving") return "جارٍ اعتماد النص وفهرسته…";
  if (review?.state === "review") return compact(meta || "النص جاهز للمراجعة.");
  if (review?.state === "error") return compact(meta || review.error || "تعذّر استخراج النص.");
  if (["queued", "processing"].includes(preparation?.state)) return compact(preparation.label);
  if (upload?.progress) return compact(upload.progress);
  if (planning) return "جارٍ فحص الصفحات الناقصة والصور…";
  if (unified?.state === "pending") {
    const label = compact(unified.label);
    if (label.startsWith("المرحلة 3")) return compact(organization?.label || "جارٍ تنظيم المعلومات…");
    if (label.startsWith("المرحلة 1") || label.startsWith("استخراج النص جارٍ")) return "جارٍ استخراج النص…";
    if (label.startsWith("المرحلة 2")) return "جارٍ استعادة الصفحات وتصنيف الصور…";
    if (label.startsWith("تم إرسال دفعة")) return "جارٍ استعادة الصفحات المرسلة…";
    if (label.startsWith("الاستعادة على الخادم")) return label.replace(/ · التجهيز يستفيد.*$/, "");
    return label;
  }
  if (organization?.label) return compact(organization.label);
  if (saved?.state === "error" || saved?.state === "pending") return compact(saved.label);
  if (preparation?.state === "error") return compact(preparation.label);
  if (recoveryOpen && /(?:[1-9]\d* قيد الانتظار|[1-9]\d* متوقفة|تعذّر|توقّف)/.test(recoveryMeta || "")) return compact(recoveryMeta);
  // A saved preparation job can finish while the underlying OCR remains
  // uncertain. Showing "ready" here would contradict the actual page flags.
  const indexWarning = compact(meta).match(/(?:فهرس قديم يحتاج مراجعة|نص يحتاج مراجعة: \d+ صفحة)/);
  if (indexWarning) {
    const count = compact(meta).match(/^\d+ صفحة/);
    return [indexWarning[0], count?.[0]].filter(Boolean).join(" · ");
  }
  if (saved?.state === "done") {
    const pages = compact(meta).match(/^\d+ صفحة/);
    const partial = compact(organizationMeta).match(/\d+ صفحة غير قابلة للتجهيز/);
    return ["اكتمل التجهيز", pages?.[0],
      compact(saved.label).includes("للمراجعة") ? "مراجعة مطلوبة" : "", partial?.[0]].filter(Boolean).join(" · ");
  }
  if (preparation?.label) return compact(preparation.label);
  const count = compact(meta).match(/^\d+ صفحة/);
  if (count) return "النص جاهز · " + count[0];
  return compact(meta || organizationMeta);
}

function medStepAIPreparationPresentation(local, cloud) {
  const active = value => /(?:جار[ٍي]|قيد الانتظار|بالخلفية|بانتظار|الحصة|الخدمة محدودة|الاستعادة على الخادم|تجهيز على الخادم|تجهيز سحابي|التجهيز السحابي|التجهيز الذكي|تجهيز النص|استخراج النص|قراءة الصفحة|يقرأ|يتعرّف OCR|يتعرف OCR|تحتاج الموقع)/u.test(value);
  const issue = value => /(?:تعذّر|تعذر|تحتاج|مراجعة|غير قابلة|متوقفة|توقّف|الحصة|الخدمة محدودة)/u.test(value);
  const selected = cloud && (active(cloud) || issue(cloud)) && !issue(local) ? cloud : local || cloud;
  if (!selected) return {summary:"", progress:null, tone:"neutral"};
  const progressSource = active(cloud) && /[\d٠-٩۰-۹]+\s*(?:من|\/)\s*[\d٠-٩۰-۹]+/u.test(cloud) ? cloud : selected;
  const normalized = progressSource.replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16));
  const counts = normalized.match(/(\d+)\s*(?:من|\/)\s*(\d+)/u);
  const progress = counts && active(progressSource) && +counts[2] > 0 && +counts[1] < +counts[2] ? {completed:+counts[1], total:+counts[2]} : null;
  let summary = selected;
  if (issue(selected)) {
    if (/الحصة|الخدمة محدودة/u.test(selected)) summary = "بانتظار تجدد الحصة";
    else if (/تعذّر|تعذر|متوقفة|توقّف/u.test(selected)) summary = "تجهيز يحتاج متابعة";
    else summary = "قراءة تحتاج مراجعة";
  } else if (active(selected)) summary = "التجهيز مستمر";
  else if (/^(?:النص جاهز|اكتمل التجهيز)/u.test(selected)) summary = selected.replace(/^اكتمل التجهيز/u,"جاهزة").replace(/^النص جاهز/u,"النص جاهز");
  if (progress) summary += " · " + progress.completed + " من " + progress.total;
  return {summary,progress,tone:issue(selected)?"warning":active(selected)?"pending":"neutral"};
}
function medStepAIRenderPreparationProgress() {
  const line = document.getElementById("medstepAIPreparationProgress");
  if (!line) return;
  const id = medStepAICurrentLectureId, scope = medStepAIReadingScope();
  const lecture = lectures.find(item => String(item.id) === id);
  const read = key => document.getElementById(key)?.textContent || "";
  const key = JSON.stringify([scope, id]);
  const label = scope && lecture && isLecturePdf(lecture) ? medStepAIPreparationProgressLabel({
    review: medStepAIReviewJobs.get(id), preparation: lecturePreparation.get(id),
    upload: medStepAIOcrUploads.get(key), planning: medStepAIOcrPlanning.has(key),
    unified: medStepAIUnifiedActive(id, scope), organization: medStepAIOrganizationJobs.get(id),
    saved: medStepAIUnifiedSaved(scope, id), meta: read("medstepAIIndexMeta"),
    organizationMeta: read("medstepAIOrganizeStatus"), recoveryMeta: read("medstepAIOcrStatus"),
    recoveryOpen: medStepAIOcrView?.key === key
  }) : "";
  const details = document.getElementById("medstepAIPreparationDetails");
  const full = document.getElementById("medstepAIPreparationFullStatus");
  const draft = document.getElementById("nuwaCloudDraft");
  const cloud = draft && !draft.hidden ? draft.querySelector("summary")?.textContent || "" : "";
  const presentation = medStepAIPreparationPresentation(label, cloud);
  // Keep the exact status available, but make the collapsed row readable.
  if (line.textContent !== presentation.summary) line.textContent = presentation.summary;
  if (full && full.textContent !== label) full.textContent = label;
  if (full) full.hidden = !label;
  if (details) { details.hidden = !presentation.summary; details.dataset.tone = presentation.tone; }
  const track = document.getElementById("medstepAIPreparationTrack");
  if (track) {
    track.hidden = !presentation.progress;
    if (presentation.progress) {
      track.max = presentation.progress.total;
      track.value = presentation.progress.completed;
    }
  }
}

function medStepAIObservePreparationProgress() {
  if (typeof MutationObserver === "undefined") return;
  const observer = new MutationObserver(medStepAIRenderPreparationProgress);
  for (const id of ["medstepAIIndexMeta", "medstepAIAutoIndexStatus", "medstepAIOrganizeStatus", "medstepAIUnifiedStatus", "medstepAIOcrStatus"]) {
    const element = document.getElementById(id);
    if (element) observer.observe(element, { childList:true, characterData:true, subtree:true });
  }
  const draft = document.getElementById("nuwaCloudDraft");
  if (draft) observer.observe(draft, { childList:true, characterData:true, subtree:true, attributes:true, attributeFilter:["hidden"] });
  medStepAIRenderPreparationProgress();
}

// One coordinator for the existing extraction, recovery and organization
// queues. It never replaces a readable index or auto-approves OCR drafts.
const medStepAIUnifiedJobs=new Map();
function medStepAIUnifiedKey(scope,id) {
  return "medstep_unified_preparation_v1:"+encodeURIComponent(scope)+":"+encodeURIComponent(id);
}
function medStepAIUnifiedSaved(scope,id) {
  try {return JSON.parse(localStorage.getItem(medStepAIUnifiedKey(scope,id))||"null");}catch{return null;}
}
function medStepAIUnifiedActive(id,scope=medStepAIReadingScope()) {
  return medStepAIUnifiedJobs.get(JSON.stringify([scope,String(id)]));
}
function medStepAIUnifiedStore(job,state,label) {
  job.state=state;job.label=label;
  try {localStorage.setItem(medStepAIUnifiedKey(job.scope,job.id),JSON.stringify({state,label,revision:job.revision||""}));}catch{}
  if(job.scope===medStepAIReadingScope()&&job.id===medStepAICurrentLectureId)medStepAIUpdateUnifiedButton(job.id);
}
// A failed background page still has a valid index and its own retry action.
function medStepAIRecoveryOnly(saved) {
  return saved?.state==="error"&&/^توقفت [0-9]+ مهمة استعادة/u.test(saved.label||"");
}
function medStepAIRefreshRecoveryState(view,rows,record,pending) {
  if(!medStepAIOcrVisible(view)||medStepAIUnifiedActive(view.id,view.scope)||
     medStepAIIndexingByLecture.has(view.id)||!record?.sourceDigest||!rows.length||
     rows.some(r=>r.pdfDigest!==record.sourceDigest))return;
  const saved=medStepAIUnifiedSaved(view.scope,view.id);
  if(!medStepAIRecoveryOnly(saved)&&saved?.state!=="done")return;
  const waiting=rows.filter(r=>r.state==="queued").length;
  const errors=rows.filter(r=>r.state==="error").length;
  const remaining=pending.length;
  const state=errors?"error":"done";
  const label=errors?"توقفت "+errors+" مهمة استعادة؛ راجع التفاصيل.":
    waiting?"تستمر قراءة "+waiting+" صفحة بالخلفية.":
    remaining?"النص المتاح محفوظ · "+remaining+" صفحة تحتاج مراجعة أو قراءة إضافية.":
    "اكتمل استخراج النص الدراسي.";
  if(saved.label!==label||saved.state!==state)
    medStepAIUnifiedStore({id:view.id,scope:view.scope,revision:record.indexedAt},state,label);
}
function medStepAIUpdateUnifiedButton(id=medStepAICurrentLectureId) {
  if(id!==medStepAICurrentLectureId)return;
  const button=document.getElementById("medstepAIIndexButton");
  const status=document.getElementById("medstepAIUnifiedStatus");
  if(!button)return;
  const lecture=lectures.find(l=>String(l.id)===id);
  const scope=medStepAIReadingScope();
  const job=medStepAIUnifiedActive(id,scope);
  const saved=medStepAIUnifiedSaved(scope,id);
  const review=medStepAIReviewJobs.get(id);
  button.hidden=!lecture||!isLecturePdf(lecture);
  button.disabled=button.hidden||review?.state==="approving";
  const action = review?.state==="review"?"مراجعة":
    job||medStepAIIndexingByLecture.has(id)||medStepAIOrganizationJobs.has(id)||review?.state==="pending"?"متابعة":
    saved?.state==="done"||medStepAIRecoveryOnly(saved)?"التفاصيل":"تجهيز";
  button.textContent=action;
  button.title=action==="تجهيز"?"تجهيز المحاضرة":action==="التفاصيل"?"عرض تفاصيل تجهيز المحاضرة":action+" تجهيز المحاضرة";
  button.setAttribute("aria-label",button.title);
  if(status)status.textContent=job?.label||saved?.label||"يقرأ النص ثم يستعيد الصفحات الناقصة والصور ويجهّز المعلومات.";
}
// Asking a study question is not a request to redo durable OCR jobs.
function medStepAIUsePreparedReading(record,request) {
  if(request.reindex || !record?.chunkCount || !record.pageCount)return false;
  if(medStepAICloudOcrEnabled() && record.sourceDigest &&
     Number(record.engineVersion)>=Number(window.MedStepAIEngine.compatibleExtractionVersion||window.MedStepAIEngine.extractionVersion))return true;
  if(!request.pageRange || !record.pageTexts)return false;
  const pages=medStepAIRequestedPageNumbers(request.pageRange);
  return pages.length>0 && pages.every(n=>String(record.pageTexts[n-1]||"").trim() &&
    !record.uncertainPages?.includes(n) && !record.failedOcrPages?.includes(n) &&
    !window.MedStepAIEngine.countBrokenGlyphs?.(record.pageTexts[n-1]));
}
function medStepAIUnifiedNeedsIndex(record) {
  // Never rebuild an existing index just because a page is uncertain. It is
  // the recovery queue's responsibility and requires review before replacement.
  return !record?.chunkCount && !(record?.pageCount && record?.sourceDigest);
}
function medStepAIUnifiedDelayForQueue(rows,now=Date.now()) {
  const due=rows.filter(r=>r.state==="queued").map(r=>Number(r.retryAt)||now);
  return due.length?Math.max(5000,Math.min(30000,Math.min(...due)-now)):5000;
}
async function medStepAIUnifiedRun(lecture,{explicit=false}={}) {
  const view=medStepAIRecoveryView(String(lecture?.id||""));
  if(!medStepAICloudOcrEnabled()||!medStepAIOcrCurrent(view)||!isLecturePdf(lecture))return;
  const old=medStepAIUnifiedActive(view.id,view.scope);
  if(old)return old.promise;
  const existingReview=medStepAIReviewJobs.get(view.id);
  const savedReview=medStepAISavedReading(view.scope,view.id,"review");
  if(["pending","review","approving"].includes(existingReview?.state)||["pending","review"].includes(savedReview?.state)) {
    if(explicit&&view.id===medStepAICurrentLectureId) {
      medStepAIOcrPanelReset();
      if(existingReview)medStepAIRenderReviewJob(view.id);
      else void medStepAIExtractForReview(view.id);
    }
    return;
  }
  const job={...view,controller:new AbortController(),state:"pending",label:"يفحص حالة المحاضرة…"};
  medStepAIUnifiedJobs.set(view.key,job);
  medStepAIUnifiedStore(job,"pending",job.label);
  const signal=job.controller.signal;
  const check=()=>{signal.throwIfAborted();if(!medStepAIOcrCurrent(view))throw new DOMException("تغيّر الحساب أو المحاضرة.","AbortError");};
  const update=label=>{check();medStepAIUnifiedStore(job,"pending",label);};
  const run=async()=>{
    check();
    // An indexing job may already have started during upload; join it rather
    // than asking for a second vision indexing pass.
    const indexing=medStepAIIndexingByLecture.get(view.id);
    if(indexing) {
      update("استخراج النص جارٍ · يُستأنف التجهيز تلقائيًا بعده.");
      await indexing.indexing;
      check();
    }
    let record=await window.MedStepAIEngine.getLectureStatus(view.id);
    check();
    const nativeUpgrade=Boolean(record?.chunkCount && !record?.manuallyReviewed && Number(record?.engineVersion)>0 &&
      Number(record.engineVersion)<Number(window.MedStepAIEngine.extractionVersion||0));
    const prior=medStepAISavedReading(view.scope,view.id,"index");
    const localEnabled=document.documentElement?.hasAttribute("data-document-ocr");
    const localResume=Boolean(localEnabled&&!record?.manuallyReviewed&&prior?.state==="pending"&&prior.phase==="ocr");
    const localRetry=Boolean(localEnabled&&explicit&&!record?.localPassDone&&!record?.manuallyReviewed&&(record?.uncertainPages?.length||record?.failedOcrPages?.length));
    if(medStepAIUnifiedNeedsIndex(record)||nativeUpgrade||localRetry||localResume) {
      update("المرحلة 1 · استخراج النص الرقمي أولًا؛ تُرسل الصفحات المحتاجة للمراجعة إلى الخلفية.");
      const readResult=await medStepAIAutoIndexLecture(lecture,prior?.state==="pending"?
        {restoreJob:prior,vision:prior.vision,retry:nativeUpgrade||localRetry||localResume}:
        {retry:explicit||nativeUpgrade||localRetry,vision:false});
      check();
      record=await window.MedStepAIEngine.getLectureStatus(view.id);
      if(medStepAIUnifiedNeedsIndex(record))throw new Error(readResult?.message||"لم يكتمل استخراج النص؛ أعد المحاولة أو افتح المراجعة اليدوية.");
      // A failed optional OCR pass does not block the already committed native
      // index. The same account/digest-bound server queue can restore missing pages.
    }
    if(["pending","review","approving"].includes(medStepAIReviewJobs.get(view.id)?.state)) {
      medStepAIUnifiedStore(job,"pending","بانتظار اعتماد مراجعة النص لاستكمال التجهيز.");return;
    }
    job.revision=String(record.indexedAt||"");
    update("المرحلة 2 · استعادة النص الناقص فقط.");
    if((nativeUpgrade||localRetry||localResume)&&record.sourceDigest){
      const needs=new Set([...(record.uncertainPages||[]),...(record.failedOcrPages||[]),...(record.imageOnlyPages||[])]);
      const confirmed=Array.from({length:record.pageCount},(_,i)=>i+1).filter(n=>!needs.has(n)&&String(record.pageTexts?.[n-1]||"").trim());
      if(confirmed.length)try{
        await medStepAICloudOcrRequest(view,{pdfDigest:record.sourceDigest,discardQueuedPages:confirmed},"text",signal);
      }catch{/* Existing durable reading remains safe if an older Worker is running. */}
      check();
    }
    let organization=null,recoveryError="",retry=explicit,filled=false;
    const mergeDrafts=async rows=>{
      if(!rows?.some(row=>row.state==="done")||!window.MedStepAIEngine.mergeRecoveredDrafts)return;
      check();
      // An atomic revision/digest guard in the engine refuses a concurrent
      // manual review or a different PDF version.
      const result=await window.MedStepAIEngine.mergeRecoveredDrafts(view.id,rows).catch(()=>null);
      check();
      if(result){
        record=await window.MedStepAIEngine.getLectureStatus(view.id);
        job.revision=String(record?.indexedAt||"");
        readyLecturePreparation(view.id,record);
        if(view.id===medStepAICurrentLectureId)void medStepAIRefreshLectureStatus(view.id);
      }
    };
    const organize=()=>{
      if(!organization&&medStepAIOrganizationSupported())organization=medStepAIStartOrganization(lecture,{explicit});
      return organization;
    };
    // Keep automatically filling the bounded OCR queue while the app is
    // open. Previously accepted pages run on the server if the app closes.
    const batchLimit=Math.max(160,Math.min(10000,record.pageCount*2+16));
    for(let batch=0;batch<batchLimit;) {
      check();
      let textJobs,visualJobs;
      try{[textJobs,visualJobs]=await Promise.all([medStepAICloudOcrRequest(view),medStepAICloudOcrRequest(view,null,"visual")]);}
      catch(error){recoveryError=error?.message||"تعذّر الاتصال بالاستعادة.";break;}
      check();
      await mergeDrafts(textJobs);
      const queued=textJobs.filter(p=>p.state==="queued");
      // On reopening, admit the remaining pages even when an earlier batch
      // is still pending. Once a batch is admitted, avoid repeated PDF scans.
      if(queued.length&&filled) {
        organize();
        update("الاستعادة على الخادم · "+queued.length+" مهمة قيد الانتظار · يمكنك إغلاق التطبيق بعد إرسال الصفحات.");
        await medStepAIOrganizationDelay(medStepAIUnifiedDelayForQueue(queued),signal);
        continue;
      }
      if(!queued.length)filled=false;
      if(medStepAIOcrPlanning.has(view.key)||medStepAIOcrUploads.has(view.key)) {
        await medStepAIOrganizationDelay(2000,signal);continue;
      }
      const outcome=await medStepAICloudOcrSmart(view,retry,false);
      check();
      if(outcome?.busy) {await medStepAIOrganizationDelay(2000,signal);continue;}
      retry=false;
      organize();
      batch+=Number(outcome?.sent)||0;
      if(outcome?.queueFull) {
        update("طابور القراءة ممتلئ مؤقتًا · تُرسل بقية الصفحات تلقائيًا بعد توفر مساحة.");
        filled=queued.length>0||Boolean(outcome?.sent);
        await medStepAIOrganizationDelay(Math.max(15000,medStepAIUnifiedDelayForQueue(queued)),signal);
        continue;
      }
      if(outcome?.error) {recoveryError=outcome.error;break;}
      filled=true;
      if(!outcome?.sent) {
        if(queued.length) {
          update("الاستعادة على الخادم · "+queued.length+" مهمة قيد الانتظار · يمكنك إغلاق التطبيق.");
          await medStepAIOrganizationDelay(medStepAIUnifiedDelayForQueue(queued),signal);
          continue;
        }
        break;
      }
      update("تم إرسال دفعة الاستعادة · تُستكمل الدفعات تلقائيًا أثناء فتح التطبيق.");
      await medStepAIOrganizationDelay(1500,signal);
      if(batch>=batchLimit)recoveryError="بلغت القراءة الخلفية الحد التجريبي؛ راجع نتائجها.";
    }
    check();
    update("حفظ الفهرس ونتائج القراءة.");
    const result=await organize();
    check();
    let textJobs=[],visualJobs=[];
    try{[textJobs,visualJobs]=await Promise.all([medStepAICloudOcrRequest(view),medStepAICloudOcrRequest(view,null,"visual")]);}
    catch(error){recoveryError ||= error?.message||"تعذّر الوصول إلى نتائج الاستعادة."; }
    check();
    await mergeDrafts(textJobs);
    const failed=textJobs.filter(p=>p.state==="error").length;
    const remaining=new Set([...(record?.uncertainPages||[]),...(record?.failedOcrPages||[])].filter(n=>!record?.nonStudyPages?.includes(n)&&!record?.imageOnlyPages?.includes(n)));
    const reviewNeeded=remaining.size>0;
    if(result?.error) {
      const pending=medStepAISavedReading(view.scope,view.id,"organize")?.state==="pending";
      medStepAIUnifiedStore(job,pending?"pending":"error",pending?"التجهيز محفوظ على الخادم · استأنفه عند الاتصال.":"توقّف التجهيز · اضغط الزر للاستئناف دون إعادة الأجزاء المحفوظة.");
    }else if(recoveryError||failed){
      medStepAIUnifiedStore(job,navigator.onLine===false?"pending":"error",recoveryError||"توقفت "+failed+" مهمة استعادة؛ النتائج السليمة محفوظة.");
    }else{
      medStepAIUnifiedStore(job,"done",reviewNeeded?"النص المتاح محفوظ · "+remaining.size+" صفحة تحتاج مراجعة أو قراءة إضافية.":"اكتمل استخراج النص الدراسي · الصور التعليمية متاحة من الأصل.");
    }
    if(medStepAIOcrVisible(medStepAIOcrView))void medStepAICloudOcrRefresh(medStepAIOcrView);
  };
  job.promise=Promise.resolve().then(run).catch(error=>{
    if(!signal.aborted&&medStepAIOcrCurrent(view))medStepAIUnifiedStore(job,navigator.onLine===false?"pending":"error",error?.message||"توقّف التجهيز؛ النتائج السابقة محفوظة.");
  }).finally(()=>{
    if(medStepAIUnifiedJobs.get(view.key)===job)medStepAIUnifiedJobs.delete(view.key);
    if(view.scope===medStepAIReadingScope())medStepAIUpdateUnifiedButton(view.id);
  });
  return job.promise;
}
function medStepAIUnifiedAfterApproval(lecture) {
  const id=String(lecture.id),scope=medStepAIReadingScope();
  const unified=medStepAIUnifiedActive(id,scope);
  const organization=medStepAIOrganizationJobs.get(id);
  unified?.controller.abort();
  organization?.controller?.abort();
  void Promise.allSettled([unified?.promise,organization?.promise]).then(()=>{
    if(scope===medStepAIReadingScope()&&medStepAIOcrCurrent(medStepAIRecoveryView(id)))void medStepAIUnifiedRun(lecture);
  });
}
async function medStepAIUnifiedPrepareLecture() {
  const id=medStepAICurrentLectureId;
  const lecture=lectures.find(l=>String(l.id)===id);
  if(!lecture||!isLecturePdf(lecture))return;
  if(!medStepAICloudOcrEnabled()) {
    // Keep the legacy local review path usable outside the experimental
    // cloud environment, and retain the existing organizer where supported.
    if(medStepAIOrganizationSupported()&&(await window.MedStepAIEngine?.getLectureStatus(id))?.chunkCount) {
      if(id===medStepAICurrentLectureId)void medStepAIStartOrganization(lecture,{explicit:true});
    }else void medStepAIExtractForReview(id);
    return;
  }
  const review=medStepAIReviewJobs.get(id);
  if(review?.state==="review"||review?.state==="pending") {medStepAIOcrPanelReset();medStepAIRenderReviewJob(id);return;}
  if(review?.state==="approving")return;
  const scope=medStepAIReadingScope();
  const saved=medStepAIUnifiedSaved(scope,id);
  medStepAICloudOcrOpen();
  medStepAIUpdateUnifiedButton(id);
  // Opening details must not enqueue document conversion or a second OCR pass.
  // Uncertain pages have their own explicit recovery and review actions.
  if(medStepAIUnifiedActive(id)||saved?.state==="done"||medStepAIRecoveryOnly(saved)) {
    void showDocumentReading(id,false);
    return;
  }
  void showDocumentReading(id,true);
  void medStepAIUnifiedRun(lecture,{explicit:true});
}


// Independent experimental page recovery; never replaces an approved index.
let medStepAIOcrView = null;
let medStepAIOcrPollTimer = null;
const medStepAIOcrUploads = new Map();
const medStepAIOcrPlanning = new Set();
function medStepAICloudOcrEnabled() {
  return Boolean(medStepStudyPreview?.active && document.documentElement.hasAttribute("data-student-tools") &&
    /^medstep-staging\.[a-z0-9-]+\.workers\.dev$/.test(location.hostname));
}
function medStepAIOcrPanelReset() {
  clearTimeout(medStepAIOcrPollTimer);
  medStepAIOcrView?.closePageReview?.();
  medStepAIOcrView = null;
  const panel = document.getElementById("medstepAIOcrPanel");
  if (panel) panel.hidden = true;
  const output = document.getElementById("medstepAIOcrOutput");
  if (output) output.value = "";
  document.getElementById("medstepAIVisualDrafts")?.replaceChildren();
  medStepAIRenderPreparationProgress();
}
function medStepAIOcrCurrent(view) {
  return view && view.scope === medStepAIReadingScope() && !lectureDeleteRequests.has(view.id) &&
    lectures.some(item => String(item.id) === view.id && !item.deletingPdf);
}
function medStepAIOcrVisible(view) {
  return medStepAIOcrCurrent(view) && medStepAIOcrView === view && medStepAICurrentLectureId === view.id;
}
async function medStepAICloudOcrRequest(view, body, kind="text", signal) {
  if (!medStepAIOcrCurrent(view)) throw new Error("تغيّر الحساب أو المحاضرة.");
  const token = await window.MedStepStudentAccess?.token();
  if (!token || !medStepAIOcrCurrent(view)) throw new Error("تغيّرت جلسة الدخول.");
  const response = await fetch("/api/student/ocr/" + encodeURIComponent(view.id) + (kind==="visual"?"?kind=visual":""), {
    method: body ? "POST" : "GET", cache: "no-store", signal,
    headers: { Authorization: "Bearer " + token, ...(body ? {"Content-Type":"application/json"} : {}) },
    ...(body ? {body:JSON.stringify(body)} : {})
  });
  const result = await response.json().catch(() => null);
  if (!medStepAIOcrCurrent(view)) throw new Error("تغيّر الحساب أو المحاضرة.");
  if (!response.ok || !result?.success || !Array.isArray(result.pages)) {
    const error=new Error(result?.error || "تعذّر الوصول إلى القراءة الخلفية.");
    error.code=result?.code;throw error;
  }
  return result.pages.map(p=>({...p,pdfDigest:result.pdfDigest}));
}
function medStepAICloudOcrRender(view, pages) {
  if (!medStepAIOcrVisible(view)) return;
  const output = document.getElementById("medstepAIOcrOutput");
  const status = document.getElementById("medstepAIOcrStatus");
  const done = pages.filter(p => p.state === "done").length;
  const pending = pages.filter(p => p.state === "queued").length;
  const failed = pages.filter(p => p.state === "error").length;
  const upload = medStepAIOcrUploads.get(view.key);
  status.textContent = upload ? upload.progress : medStepAIOcrPlanning.has(view.key) ? "جارٍ اكتشاف الصفحات الناقصة والصور…" : !pages.length ? "لا توجد مهام استعادة مرسلة حاليًا."  :
    done + " منجزة · " + pending + " قيد الانتظار · " + failed + " متوقفة" +
    (pending ? " · الصفحات المستلمة تكمل القراءة حتى بعد إغلاق الموقع." : "") +
    (pages.find(p => p.message)?.message ? " · " + pages.find(p => p.message).message : "");
  output.value = pages.map(p => "— الصفحة " + p.page + " —\n" +
    (p.state === "done" ? (p.result.status === "image_only" ? "[صورة دون نص دراسي بحسب القراءة؛ راجع الأصل]" :
      (p.result.status === "partial" ? "[قراءة جزئية؛ راجع الأصل]\n" : "[مسودة غير معتمدة]\n") + p.result.text +
      (p.result.warnings.length ? "\nتنبيهات: " + p.result.warnings.join("؛ ") : "")) :
      p.message || "بانتظار القراءة")).join("\n\n");
  document.getElementById("medstepAIOcrStart").disabled = Boolean(upload);
}
// The review is local, explicitly page-scoped and never sends another AI request.
async function medStepAIPageReview(view,rows) {
  const box=document.getElementById("nuwaPageReview");
  if(!box||!medStepAIOcrVisible(view)||view.editingPage)return;
  const engine=window.MedStepAIEngine,record=await engine.getLectureStatus(view.id);
  if(!medStepAIOcrVisible(view)||view.editingPage)return;
  box.replaceChildren();box.hidden=true;
  if(!record?.sourceDigest||record.manuallyReviewed||!record.indexedAt||!engine.saveReviewedPage||record.pageTexts?.length!==record.pageCount)return;
  const pending=[...new Set([...(record.uncertainPages||[]),...(record.failedOcrPages||[])])]
    .filter(n=>!record.nonStudyPages?.includes(n)&&!record.imageOnlyPages?.includes(n)).sort((a,b)=>a-b);
  medStepAIRefreshRecoveryState(view,rows,record,pending);
  if(!pending.length)return;
  const create=(tag,label)=>{const el=document.createElement(tag);el.textContent=label;return el;};
  const button=(name,action)=>{const el=create("button",name);el.type="button";el.className="btn btn-ghost";el.onclick=action;return el;};
  const actions=create("div","");actions.className="medstep-ai-review-actions";
  const message=create("p","");message.setAttribute("role","status");
  const editor=create("div","");
  const reset=()=>{
    view.editingPage=null;view.previewTask?.destroy().catch(()=>{});view.previewTask=null;
    editor.replaceChildren();actions.hidden=false;actions.style.display="";message.textContent="";
  };
  view.closePageReview=()=>{reset();box.replaceChildren();box.hidden=true;};
  const busy=()=>medStepAIUnifiedActive(view.id,view.scope)||medStepAIIndexingByLecture.has(view.id)||
    medStepAIReviewJobs.has(view.id)||medStepAISavedReading(view.scope,view.id,"review");
  const review=async n=>{
    if(busy()){message.textContent="انتظر انتهاء التجهيز أو المراجعة المفتوحة قبل التعديل.";return;}
    reset();actions.hidden=true;actions.style.display="none";
    const token=view.editingPage={number:n},active=()=>medStepAIOcrVisible(view)&&view.editingPage===token;
    message.textContent="جارٍ فتح الصفحة "+n+" من الملف الأصلي…";
    const cancel=button("رجوع",reset);editor.append(cancel);
    try{
      const lecture=lectures.find(l=>String(l.id)===view.id);
      const url=await getLectureSourceUrl(lecture);
      if(!url||!active())throw Error();
      const response=await fetch(url);
      if(!response.ok)throw Error();
      const bytes=new Uint8Array(await response.arrayBuffer());
      const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
      if(Array.from(hash,b=>b.toString(16).padStart(2,"0")).join("")!==record.sourceDigest)throw Error();
      if(!window.pdfjsLib){const lib=await import("/study/pdf.mjs");lib.GlobalWorkerOptions.workerSrc="/study/pdf.worker.mjs";window.pdfjsLib ||= lib;}
      if(!active())return;
      const task=view.previewTask=window.pdfjsLib.getDocument({data:bytes,isEvalSupported:false});
      const pdf=await task.promise, page=await pdf.getPage(n);
      const base=page.getViewport({scale:1});
      const viewport=page.getViewport({scale:Math.min(3,1700/Math.max(base.width,base.height))});
      const canvas=document.createElement("canvas");
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      canvas.style.cssText="width:100%;height:auto;display:block";
      canvas.setAttribute("aria-label","أصل الصفحة "+n);
      await page.render({canvasContext:canvas.getContext("2d"),viewport,intent:"print"}).promise;
      if(!active())return;
      page.cleanup();view.previewTask=null;await task.destroy();
      if(!active())return;
      const row=rows.find(r=>r.pdfDigest===record.sourceDigest&&r.page===n&&r.state==="done");
      const field=create("textarea","");field.dir="auto";field.maxLength=40000;field.style.cssText="width:100%;min-height:12rem;box-sizing:border-box";
      field.setAttribute("aria-label","تصحيح نص الصفحة "+n);
      field.value=record.pageTexts[n-1]||row?.result?.text||"";
      message.textContent="ص "+n+" · طابق النص والأرقام مع الأصل. يُحفظ تصحيح هذه الصفحة على الجهاز فقط.";
      editor.replaceChildren(canvas,field);
      const alt=row?.result?.text;
      // A late draft can arrive after the preparation job already stopped.
      // Offer only independently anchored repairs, not manual certification.
      const previousText=record.pageTexts[n-1];
      if(previousText&&row?.result?.page===n&&record.pageMethods?.[n-1]!=="reviewed_page"&&
          engine.anchoredScanWords&&engine.anchoredScanWords(previousText,row.result,record.lineReadings?.[n])!==previousText){
        const apply=button("استكمال الكلمات المطابقة من القراءة المحفوظة",async()=>{
          if(!active()||busy()||apply.disabled||field.value!==previousText)return;
          apply.disabled=true;
          try{
            const latest=await engine.getLectureStatus(view.id);
            if(!active()||latest?.indexedAt!==record.indexedAt||field.value!==previousText)return;
            const merged=await engine.mergeRecoveredDrafts(view.id,[row]);
            if(!active())return;
            if(!merged)throw Error();
            reset();await medStepAIPageReview(view,rows);
          }catch{if(active()){message.textContent="تعذّر حفظ الاستكمال. بقي النص الأصلي محفوظاً.";apply.disabled=false;}}
        });
        field.addEventListener("input",()=>{apply.disabled=field.value!==previousText;});
        editor.append(apply);
      }
      if(alt&&alt!==field.value){
        const comparison=create("details","");
        comparison.append(create("summary","عرض قراءة الخادم للمقارنة"),create("p",alt));
        editor.append(comparison);
      }
      const save=button("راجعت الصفحة · حفظ التصحيح",async()=>{
        if(!active()||save.disabled)return;
        if(busy()){message.textContent="انتظر انتهاء المهمة الحالية قبل الحفظ.";return;}
        save.disabled=cancel.disabled=field.disabled=true;
        try{
          const commit=async()=>{

            if(!active()||busy())throw Error("تغيّرت حالة المحاضرة، أعد فتح الصفحة.");
            await engine.saveReviewedPage(view.id,n,field.value,record.indexedAt,record.sourceDigest);
          };
          // Retain the edit and return to the student immediately if another
          // tab is still extracting this same document.
          if(navigator.locks)await navigator.locks.request("medstep-pdf-"+view.id,{ifAvailable:true},lock=>{
            if(!lock)throw Error("تبويب آخر يجهّز المحاضرة. بقي تعديلك هنا، أعد الحفظ بعد انتهائه.");
            return commit();
          });
          else await commit();
          if(!active())return;
          reset();
          const next=await engine.getLectureStatus(view.id);
          if(!medStepAIOcrVisible(view))return;
          readyLecturePreparation(view.id,next);
          await medStepAIRefreshLectureStatus(view.id);
          await medStepAIPageReview(view,rows);
          if(medStepAIOcrVisible(view))document.getElementById("medstepAIOcrStatus").textContent="حُفظت مراجعة الصفحة "+n+".";
        }catch(e){if(active()){message.textContent=e.name==="AbortError"?"تغيّر الفهرس، أعد فتح المراجعة.":e.message;save.disabled=cancel.disabled=field.disabled=false;}}
      });
      const controls=create("div","");controls.className="medstep-ai-review-actions";
      controls.append(save,cancel);editor.append(controls);
    }catch{if(active())message.textContent="تعذّر فتح الأصل المطابق. بقي النص المحفوظ دون تعديل.";}
  };
  for(const n of pending)actions.append(button("ص "+n,()=>review(n)));
  box.append(create("strong","راجع الصفحات المتبقية فقط"),actions,message,editor);box.hidden=false;
}
async function medStepAICloudOcrRefresh(view) {
  clearTimeout(medStepAIOcrPollTimer);
  if (!medStepAIOcrVisible(view)) return;
  let shouldPoll = false;
  const epoch=view.refreshEpoch=(view.refreshEpoch||0)+1;
  try {
    const [pages,visuals] = await Promise.all([medStepAICloudOcrRequest(view),medStepAICloudOcrRequest(view,null,"visual")]);
    if(!medStepAIOcrVisible(view)||epoch!==view.refreshEpoch)return;
    medStepAICloudOcrRender(view,pages);
    medStepAICloudVisualRender(view,visuals);
    void medStepAIPageReview(view,pages).catch(()=>{});
    shouldPoll = [...pages,...visuals].some(p=>p.state==="queued") || medStepAIOcrUploads.has(view.key);
  } catch(error) {
    if (medStepAIOcrVisible(view)&&epoch===view.refreshEpoch) document.getElementById("medstepAIOcrStatus").textContent = error.message;
  }
  if (shouldPoll && epoch===view.refreshEpoch && medStepAIOcrVisible(view)) medStepAIOcrPollTimer = setTimeout(()=>medStepAICloudOcrRefresh(view),6000);
}
function medStepAICloudOcrOpen() {
  if (!medStepAICloudOcrEnabled() || !medStepAICurrentLectureId) return;
  medStepAIOcrPanelReset();
  const id = medStepAICurrentLectureId, scope = medStepAIReadingScope();
  const view = {id,scope,key:JSON.stringify([scope,id])};
  if (!medStepAIOcrCurrent(view)) return;
  medStepAIOcrView = view;
  const panel = document.getElementById("medstepAIOcrPanel");
  panel.hidden = false;
  medStepAIUpdateUnifiedButton(id);
  document.getElementById("medstepAIVisualStatus").textContent="جارٍ جلب حالة الصور…";
  document.getElementById("medstepAIOcrPages").value = "";
  document.getElementById("medstepAIOcrStatus").textContent = "جارٍ جلب حالة الصفحات…";
  document.getElementById("medstepAIOcrStart").disabled = medStepAIOcrUploads.has(view.key);
  void medStepAICloudOcrRefresh(view);
}
function medStepAICloudOcrPageNumbers(value) {
  const digits = String(value).replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) - (c <= "٩" ? 1632 : 1776)));
  const parts = digits.trim().split(/[\s,،]+/);
  if (!parts.length || parts.some(p=>!/^\d{1,4}$/.test(p))) throw new Error("اكتب أرقام الصفحات مفصولة بفواصل، مثل 2، 4، 6.");
  const pages = [...new Set(parts.map(Number))].sort((a,b)=>a-b);
  if (pages.length > 8 || pages.some(p=>p<1||p>5000)) throw new Error("اختر من صفحة واحدة إلى 8 صفحات في كل مرة.");
  return pages;
}
// For a failed page only, reuse the rendered canvas. Keep the same total
// upload ceiling, with one temporary surface and no retained full page copy.
function medStepAIRetryHalves(canvas,context) {
  const split=window.MedStepAIEngine?.ocrSplitY?.(canvas,context);
  if(!Number.isInteger(split)||split<100||split>canvas.height-100)return null;
  const part=document.createElement("canvas"),images=[];
  try{
    for(const [y,h] of [[0,split],[split,canvas.height-split]]){
      for(const max of [1450,1100,850]){
        const scale=Math.min(1,max/Math.max(canvas.width,h));
        part.width=Math.round(canvas.width*scale);part.height=Math.round(h*scale);
        part.getContext("2d",{alpha:false}).drawImage(canvas,0,y,canvas.width,h,0,0,part.width,part.height);
        const url=part.toDataURL("image/jpeg",max===1450?.83:.72);
        if(url.length<=595000&&url.startsWith("data:image/jpeg;base64,/9j/")){images.push(url);break;}
      }
    }
    return images.length===2?images:null;
  }finally{part.width=part.height=0;}
}
async function medStepAICloudOcrStart(options={}) {
  const view = options.view || medStepAIOcrView;
  if (!medStepAIOcrCurrent(view) || medStepAIOcrUploads.has(view.key)) return {busy:true,sent:0};
  const status = document.getElementById("medstepAIOcrStatus");
  let work=options.work;
  try { if(!work) work=medStepAICloudOcrPageNumbers(document.getElementById("medstepAIOcrPages").value).map(page=>({page,kind:options.kind||"text"})); }
  catch(error) {if(medStepAIOcrVisible(view))status.textContent = error.message;return;}
  const selected=work.map(x=>x.page);
  const upload = {progress:"جارٍ تحضير صور الصفحات؛ أبقِ الموقع مفتوحًا حتى يتم استلامها."};
  medStepAIOcrUploads.set(view.key,upload);
  if(medStepAIOcrVisible(view)){document.getElementById("medstepAIOcrStart").disabled = true;status.textContent = upload.progress;}
  let task, canvas, errorMessage = "", sent=0, queueFull=false;
  const check = () => {if (!medStepAIOcrCurrent(view)) throw new Error("تغيّر الحساب أو المحاضرة.");};
  const update = message => {upload.progress=message;if(medStepAIOcrVisible(medStepAIOcrView)&&medStepAIOcrView.key===view.key)
    document.getElementById("medstepAIOcrStatus").textContent=message;
    if(view.id===medStepAICurrentLectureId&&view.scope===medStepAIReadingScope())medStepAIRenderPreparationProgress();};
  try {
    const states={text:await medStepAICloudOcrRequest(view),visual:[]};
    if(work.some(x=>x.kind==="visual"))states.visual=await medStepAICloudOcrRequest(view,null,"visual");
    const record=options.record||await window.MedStepAIEngine?.getLectureStatus(view.id);
    const lecture = lectures.find(item => String(item.id) === view.id);
    const source = await getLectureSourceUrl(lecture);
    check();
    if (!source) throw new Error("الملف الأصلي غير متاح.");
    const response = await fetch(source);
    if (!response.ok) throw new Error("تعذر فتح الملف الأصلي.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
    const pdfDigest = Array.from(hash, b=>b.toString(16).padStart(2,"0")).join("");
    if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
    if (!window.pdfjsLib) {
      const pdf = await import("/study/pdf.mjs");
      pdf.GlobalWorkerOptions.workerSrc = "/study/pdf.worker.mjs";
      window.pdfjsLib ||= pdf;
    }
    check();
    task = window.pdfjsLib.getDocument({data:bytes,isEvalSupported:false});
    const pdf = await task.promise;
    if (selected.some(p=>p>pdf.numPages)) throw new Error("المحاضرة تحتوي " + pdf.numPages + " صفحة فقط.");
    for (const {page,kind} of work) {
      check();
      let original;
      try {
      let current=states[kind];
      const saved = current.find(p=>p.page===page);
      const retryPartial=kind==="text"&&saved?.state==="done"&&saved.result?.status==="partial";
      update("جارٍ تجهيز الصفحة " + page + " من " + pdf.numPages + "…");
      const retrySplit=kind==="text"&&saved?.state==="error"&&!saved.resumeBottom;
      if (saved?.state === "error"&&!retrySplit) current = await medStepAICloudOcrRequest(view,{page,pdfDigest,retry:true},kind);
      else if (!saved||retryPartial||retrySplit) {
        original = await pdf.getPage(page);
        const base = original.getViewport({scale:1});
        const viewport = original.getViewport({scale:Math.min(4,2800/Math.max(base.width,base.height))});
        canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d",{alpha:false});
        await original.render({canvasContext:context,viewport,intent:"print",background:"#ffffff"}).promise;
        check();
        if(retrySplit){
          const halves=medStepAIRetryHalves(canvas,context);
          if(!halves)throw Error("تعذّر تجهيز جزأَي الصفحة. راجع الأصل.");
          current=await medStepAICloudOcrRequest(view,{page,pdfDigest,retry:true,halves},kind);
          (view.retrySent??=new Set()).add(page);
        }else{
        let image = canvas.toDataURL("image/jpeg",.85);
        if (image.length>1200000) image=canvas.toDataURL("image/jpeg",.65);
        if(image.length>1200000){
          const smaller=document.createElement("canvas");
          const ratio=Math.min(.85,Math.sqrt(1100000/image.length));
          smaller.width=Math.floor(canvas.width*ratio);smaller.height=Math.floor(canvas.height*ratio);
          smaller.getContext("2d",{alpha:false}).drawImage(canvas,0,0,smaller.width,smaller.height);
          image=smaller.toDataURL("image/jpeg",.67);smaller.width=smaller.height=0;
        }
        if (image.length>1200000) throw new Error("صورة الصفحة "+page+" كبيرة جدًا للقراءة الخلفية؛ استخدم OCR الحالي.");
        const nearby=[String(record?.pageTexts?.[page-1]||"").slice(0,400),String(record?.pageTexts?.[page-2]||"").slice(-320),String(record?.pageTexts?.[page]||"").slice(0,220)].filter(Boolean).join("\n");
        const lectureContext=(String(lecture.name||"")+" "+String(resolveLectureSubject(lecture.subject)||"")+" "+nearby).slice(0,1200);
        current = await medStepAICloudOcrRequest(view,{page,pdfDigest,image,...(retryPartial?{retryPartial:true}:{}),...(kind==="visual"?{context:lectureContext}:options.work?{context:"",autoClassify:true}:{})},kind);
        }
        canvas.width=canvas.height=0;canvas=null;
        original.cleanup();original=null;
      }
      sent++;
      update("استلم الخادم " + sent + " من " + selected.length + " صفحة.");
      states[kind]=current;
      const active=medStepAIOcrView?.key===view.key?medStepAIOcrView:view;
      if(kind==="visual")medStepAICloudVisualRender(active,current);else medStepAICloudOcrRender(active,current);
      } catch(error) {
        check();
        if(error.code==="queue_full"||!navigator.onLine||/حساب|جلسة|الحصة|طابور/u.test(error.message||""))throw error;
        errorMessage ||= "تعذّرت قراءة الصفحة "+page+"؛ الصفحات الأخرى تُرسل بصورة مستقلة.";
      } finally {
        if(canvas){canvas.width=canvas.height=0;canvas=null;}
        original?.cleanup?.();
      }
    }
  } catch(error) {queueFull=error.code==="queue_full";errorMessage=error.message || "تعذّر إرسال بقية الصفحات.";}
  finally {
    if(canvas) canvas.width=canvas.height=0;
    if(task) void task.destroy().catch(()=>{});
    medStepAIOcrUploads.delete(view.key);
    const active = medStepAIOcrView;
    if (active?.key===view.key && medStepAIOcrVisible(active)) {
      document.getElementById("medstepAIOcrStart").disabled=false;
      await medStepAICloudOcrRefresh(active);
      if(errorMessage && medStepAIOcrVisible(active)) {
        document.getElementById("medstepAIOcrStatus").textContent=errorMessage+" · الصفحات المستلمة سابقًا محفوظة.";
      }
    }
  }
  return {sent,error:errorMessage,queueFull};
}

// Only missing/uncertain text and known image-only pages are selected. Previously
// completed work is reused even across devices; an explicit retry is needed for errors.
function medStepAIRecoveryPlan(record, textJobs, visualJobs, retry=false) {
  const count=Number(record?.pageCount)||0;
  const visual=new Set(record?.imageOnlyPages||[]);
  const nonStudy=new Set(record?.nonStudyPages||[]);
  const uncertain=new Set([...(record?.uncertainPages||[]),...(record?.failedOcrPages||[])]);
  const pending=(jobs,page)=>!jobs.some(j=>j.page===page&&(
    !retry||(j.state!=="error"&&!(j.state==="done"&&j.result?.status==="partial"))));
  const jobs=[];
  for(let page=1;page<=count;page++) {
    if(nonStudy.has(page))continue;
    if(visual.has(page)) {
      if(pending(visualJobs,page)) jobs.push({page,kind:"visual"});
    } else if((uncertain.has(page)||!String(record?.pageTexts?.[page-1]||"").trim())&&pending(textJobs,page)) jobs.push({page,kind:"text"});
  }
  // A newly recovered image-only result also needs classification, but its
  // uncertain text status is never silently changed in the trusted index.
  for(const j of textJobs) if(j.state==="done"&&j.result?.status==="image_only"&&j.page<=count&&
    pending(visualJobs,j.page)&&!jobs.some(x=>x.page===j.page&&x.kind==="visual")) jobs.push({page:j.page,kind:"visual"});
  return jobs.slice(0,48);
}
function medStepAIRecoveryView(id) {
  const scope=medStepAIReadingScope();
  return {id:String(id),scope,key:JSON.stringify([scope,String(id)])};
}
async function medStepAICloudOcrSmart(view=medStepAIOcrView, explicit=true, scan=explicit) {
  if(!medStepAICloudOcrEnabled()||!medStepAIOcrCurrent(view)||medStepAIOcrUploads.has(view.key)||medStepAIOcrPlanning.has(view.key))return {busy:true,sent:0};
  medStepAIOcrPlanning.add(view.key);
  if(medStepAIOcrVisible(view)) document.getElementById("medstepAIOcrStatus").textContent="جارٍ اكتشاف الصفحات الناقصة والصور…";
  try {
    const record=await window.MedStepAIEngine?.getLectureStatus(view.id);
    if(!record?.pageCount) {if(medStepAIOcrVisible(view)) document.getElementById("medstepAIOcrStatus").textContent="اقرأ المحاضرة أولًا ليحدد نَوَى الصفحات الناقصة.";return;}
    const [textJobs,visualJobs]=await Promise.all([medStepAICloudOcrRequest(view),medStepAICloudOcrRequest(view,null,"visual")]);
    if(!medStepAIOcrCurrent(view))return;
    const work=medStepAIRecoveryPlan(record,textJobs,visualJobs,explicit);
    // For existing lectures, the explicit smart scan also detects embedded
    // figures on text-bearing pages, without resending already classified pages.
    if(scan&&work.length<48) {
      const candidates=await medStepAIScanVisualCandidates(view,record,visualJobs,work,48-work.length,explicit,textJobs);
      work.push(...candidates);
    }
    if(!work.length) {
      if(medStepAIOcrVisible(view)) document.getElementById("medstepAIOcrStatus").textContent="لا توجد صفحات ناقصة جديدة؛ النتائج السابقة محفوظة.";
      return {sent:0};
    }
    return await medStepAICloudOcrStart({view,work,record});
  } catch(error) {
    if(medStepAIOcrVisible(view)) document.getElementById("medstepAIOcrStatus").textContent=error.message||"تعذّر بدء الاستعادة.";
    return {sent:0,error:error?.message||"تعذّر بدء الاستعادة."};
  } finally {medStepAIOcrPlanning.delete(view.key);}
}
async function medStepAIScanVisualCandidates(view,record,visualJobs,work,limit,retry=true,textJobs=[]) {
  if(!limit||!window.MedStepAILectureView?.figureBounds)return [];
  const seen=new Set([...visualJobs.filter(p=>!retry||p.state!=="error").map(p=>p.page),...work.map(p=>p.page),...textJobs.filter(p=>p.state==="queued").map(p=>p.page)]);
  const found=[];let loading;
  try {
    const lecture=lectures.find(item=>String(item.id)===view.id);
    const source=await getLectureSourceUrl(lecture);
    if(!source||!medStepAIOcrCurrent(view))return [];
    if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
    if(!window.pdfjsLib) {
      const pdf=await import("/study/pdf.mjs");pdf.GlobalWorkerOptions.workerSrc="/study/pdf.worker.mjs";window.pdfjsLib ||= pdf;
    }
    loading=window.pdfjsLib.getDocument({url:source,isEvalSupported:false});
    const pdf=await loading.promise;
    for(let n=1;n<=Math.min(pdf.numPages,record.pageCount)&&found.length<limit;n++) {
      if(!medStepAIOcrCurrent(view))return [];
      if(seen.has(n))continue;
      const page=await pdf.getPage(n);
      try {
        const vp=page.getViewport({scale:1});
        const figures=window.MedStepAILectureView.figureBounds(await page.getOperatorList(),window.pdfjsLib.OPS,vp,window.pdfjsLib.Util.transform);
        if(figures.length)found.push({page:n,kind:"visual"});
      }finally{page.cleanup?.();}
    }
  }catch{}finally{await loading?.destroy().catch(()=>{});}
  return found;
}
// Cloud results are bound to the original PDF digest. Noneducational or
// uncertain results never produce a rendered image.
function medStepAIClassifiedRegions(rows) {
  return (rows||[]).filter(p=>p.state==="done"&&p.result?.classification==="educational"&&
    /^[a-f0-9]{64}$/.test(p.pdfDigest||"")&&Number.isInteger(p.page)&&p.page>0).flatMap(p=>
    (p.result.regions||[]).filter(r=>Array.isArray(r.box)&&r.box.length===4&&r.box.every(n=>Number.isInteger(n)&&n>=0&&n<=1000)&&
      r.box[2]-r.box[0]>=50&&r.box[3]-r.box[1]>=50&&["image","diagram","table"].includes(r.kind)&&
      typeof r.caption==="string"&&typeof r.observation==="string"&&
      !/(?:شعار|علامة مائية|فريق التفريغ|إعلان تجاري|للطباعة|watermark|\blogo\b)/iu.test(r.caption+" "+r.observation)).map(r=>({...r,page:p.page,pdfDigest:p.pdfDigest}))).slice(0,16);
}
// Independent numeric evidence stays beside its original figure. Never feed
// an unverified value to the approved text, answers or exam generator.
// Cache only local observations, never a cloud decision or a rendered page.
const medStepAIFigureReadings=new Map();
function medStepAIFigureKey(view,r){
  return JSON.stringify([view.scope,view.id,r.pdfDigest,r.page,r.kind,r.box]);
}
async function medStepAIReadFigureValues(canvas,view,r,current){
  const key=medStepAIFigureKey(view,r);
  if(medStepAIFigureReadings.has(key))return medStepAIFigureReadings.get(key);
  const modulePath="/study/document/figures/reader.mjs";
  const {inspectFigure}=await import(modulePath);
  const values=await inspectFigure(canvas,r.kind,current);
  if(values.length&&current()){
    if(medStepAIFigureReadings.size>=48)medStepAIFigureReadings.delete(medStepAIFigureReadings.keys().next().value);
    medStepAIFigureReadings.set(key,values);
  }
  return values;
}
function medStepAIFigureNumberText(text){
  return String(text||"").normalize("NFC").replace(/[٠-٩۰-۹]/gu,d=>String(d.charCodeAt(0)%16))
    .replace(/[\u200e\u200f\u2066-\u2069]/gu,"").replace(/−/gu,"-").replace(/٪/gu,"%")
    .replace(/٫/gu,".").replace(/(\d)\s*%/gu,"$1%");
}
// Only a labelled measurement can supplement a source. No surrounding
// prose, visual interpretation or generated formula is imported into context.
function medStepAIFigureFacts(page,row,local){
  const result=row?.result;
  if(row?.state!=="done"||result?.page!==page.pageNumber||row.page!==result.page||
    result.independentPixels!==true||!Array.isArray(result.warnings)||page.imageOnly||page.nonStudy||
    !page.text?.trim()||page.recoveredDraft||page.reviewedPage)return [];
  const equationOnly=result.status==="partial"&&result.warnings.length===1&&
    result.warnings[0]==="يوجد موضع غير واضح أو حدّ مكرر أو ناقص في معادلة. راجع الأصل.";
  if(!equationOnly&&(result.status!=="complete"||result.warnings.length))return [];
  const body=medStepAIFigureNumberText(page.text),lines=medStepAIFigureNumberText(result.text).split(/\r?\n/).map(x=>x.trim());
  const found=[];
  for(let i=0;i<lines.length;i++){
    const m=/^([A-Za-z][A-Za-z0-9₀-₉/%_.-]{0,30})\s*[=:]\s*(-?\d{1,5}(?:\.\d+)?%?)$/u.exec(lines[i]);
    if(!m||(!m[2].endsWith("%")&&!m[2].startsWith("-")))continue;
    const group=lines.slice(Math.max(0,i-3),i).reverse().find(x=>/^[A-Z]$/u.test(x));
    found.push({label:m[1],group,value:m[2]});
  }
  if(!local)return found;
  if(!found.length||found.length>12)return [];
  // A reversed pair of panels is not evidence for either assignment.
  const ordered=local.map(medStepAIFigureNumberText);
  if(ordered.length!==found.length||found.some((f,i)=>ordered[i]!==f.value))return [];
  const compact=s=>s.normalize("NFKC").toLowerCase().replace(/[\s%]/g,"");
  const facts=[];
  for(const {label,group,value} of found){
    if(found.filter(f=>f.value===value).length!==1)return [];
    const same=found.filter(f=>compact(f.label)===compact(label));
    if(same.length>1&&(!group||same.some((f,i)=>f.group!==String.fromCharCode(65+i))))return [];
    // Never supersede a measurement already present in the indexed page.
    if(compact(body).includes(compact(label)+"=")||compact(body).includes(compact(label)+":"))continue;
    facts.push((group?group+" · ":"")+label+" = "+value);
  }
  return facts;
}
async function medStepAIWithFigureEvidence(id,full,selected,signal){
  if(!full?.sourceDigest||full.manuallyReviewed||!full.pages?.length||
    typeof medStepAICloudOcrEnabled!=="function"||!medStepAICloudOcrEnabled()||
    !document.documentElement.hasAttribute("data-document-ocr"))return full;
  const view=medStepAIRecoveryView(id),allowed=new Set(selected||full.pages.map(p=>p.pageNumber));
  if(signal?.aborted||typeof AbortSignal==="undefined"||!AbortSignal.timeout||(signal&&!AbortSignal.any))return full;
  const timeout=AbortSignal.timeout(12000),stop=signal?AbortSignal.any([signal,timeout]):timeout;
  const current=()=>!stop.aborted&&medStepAIOcrCurrent(view);
  try{
    const visuals=await medStepAICloudOcrRequest(view,null,"visual",stop);
    const regions=medStepAIClassifiedRegions(visuals.filter(v=>allowed.has(v.page))).filter(r=>r.pdfDigest===full.sourceDigest&&
      ["diagram","table"].includes(r.kind)&&visuals.find(v=>v.page===r.page)?.result?.regions?.length===1);
    if(!regions.length||!current())return full;
    const rows=await medStepAICloudOcrRequest(view,null,"text",stop);
    const pages=new Map(full.pages.map(p=>[p.pageNumber,p])),evidence=new Map(),pending=[];
    for(const r of regions){
      const page=pages.get(r.page),row=rows.find(q=>q.page===r.page&&q.pdfDigest===r.pdfDigest);
      if(!page||!medStepAIFigureFacts(page,row).length)continue;
      const cached=medStepAIFigureReadings.get(medStepAIFigureKey(view,r));
      if(cached)evidence.set(r.page,cached);
      else if(!navigator.connection?.saveData&&!(navigator.deviceMemory<=2)&&pending.length<4)pending.push(r);
    }
    if(pending.length&&current()){
      await medStepAIRenderClassifiedRegions(null,view,pending,{current,signal:stop,accept:(r,v)=>evidence.set(r.page,v)});
    }
    if(!current()||!evidence.size)return full;
    const actual=await window.MedStepAIEngine.getLectureStatus(view.id);
    if(!current()||!actual||actual.indexedAt!==full.indexedAt||actual.sourceDigest!==full.sourceDigest)return full;
    return {...full,pages:full.pages.map(page=>{
      const local=evidence.get(page.pageNumber);
      if(!local?.length||actual.pageMethods?.[page.pageNumber-1]==="reviewed_page")return page;
      const row=rows.find(q=>q.page===page.pageNumber&&q.pdfDigest===full.sourceDigest);
      const facts=medStepAIFigureFacts(page,row,local);
      return facts.length?{...page,text:page.text+"\nقيم الرسم المطابقة لقراءتين\n"+facts.join("\n")}:page;
    })};
  }catch{return full;}
}
function medStepAIInspectFigure(canvas,caption,region,current,view){
  if(!document.documentElement.hasAttribute("data-document-ocr")||
     !["diagram","table"].includes(region.kind)||typeof IntersectionObserver!=="function")return;
  const check=async()=>{
    if(!current()||!canvas.isConnected)return;
    try{
      const values=await medStepAIReadFigureValues(canvas,view,region,()=>current()&&canvas.isConnected);
      if(!values.length||!current()||!caption.isConnected)return;
      const line=document.createElement("div"),numbers=document.createElement("bdi");
      numbers.dir="ltr";numbers.textContent=[...new Set(values)].join(" · ");
      line.append("قيم محتملة من الرسم للمراجعة ",numbers);
      caption.append(line);
    }catch{/* The original and existing caption remain usable offline. */}
  };
  const observer=new IntersectionObserver(entries=>{
    if(!entries.some(item=>item.isIntersecting))return;
    observer.disconnect();
    if(navigator.connection?.saveData||navigator.deviceMemory<=2){
      const action=document.createElement("button");action.type="button";
      action.textContent="فحص أرقام الرسم محلياً (تحميل أولي نحو 22 MB)";
      action.addEventListener("click",()=>{action.remove();void check();},{once:true});
      caption.append(action);
    }else void check();
  });
  observer.observe(canvas);
}
// The classifier may return a label or an edge of the plot. Snap only
// unambiguous matches to the embedded image on the same verified page.
function medStepAIFigureCrops(regions,images,viewport){
  const native=images.map(({left,top,width,height})=>[
    left/viewport.width,top/viewport.height,(left+width)/viewport.width,(top+height)/viewport.height
  ].map(v=>Math.min(1000,Math.max(0,v*1000))));
  const area=([x,y,r,b])=>Math.max(0,r-x)*Math.max(0,b-y);
  const matches=regions.map(({kind,box})=>{
    if(!["diagram","table"].includes(kind))return null;
    const [x,y,r,b]=box;
    const candidates=native.filter(rect=>{
      const [l,t,u,v]=rect;
      const overlap=area([Math.max(x,l),Math.max(y,t),Math.min(r,u),Math.min(b,v)]);
      const share=overlap/area(box),coverage=overlap/area(rect);
      if(area(rect)>area(box)*6||area(rect)>700000)return false;
      if(coverage>.62&&share>.50)return true;
      if(native.length!==1||regions.length!==1||area(rect)<80000)return false;
      const aligned=Math.min(r,u)-Math.max(x,l)>.75*(r-x)||
        Math.min(b,v)-Math.max(y,t)>.75*(b-y);
      return aligned&&share>=.10&&coverage>=.025;
    });
    return candidates.length===1?candidates[0]:null;
  });
  return matches.map((match,i)=>match&&matches.indexOf(match)===matches.lastIndexOf(match)?match:regions[i].box);
}
async function medStepAIRenderClassifiedRegions(container,view,regions,collect=null) {
  if((!collect&&!container?.isConnected)||!regions.length||!medStepAIOcrCurrent(view))return;
  let loading,surface;
  const current=collect?.current||(()=>container.isConnected&&medStepAIOcrCurrent(view)&&!container.hidden);
  try {
    const lecture=lectures.find(item=>String(item.id)===view.id);
    const source=await getLectureSourceUrl(lecture);
    if(!source||!current())return;
    const response=await fetch(source,{signal:collect?.signal});
    if(!response.ok)return;
    const bytes=new Uint8Array(await response.arrayBuffer());
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
    if(!current())return;
    const approved=regions.filter(r=>r.pdfDigest===digest);
    if(!approved.length)return;
    if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
    if(!window.pdfjsLib) {
      const pdf=await import("/study/pdf.mjs");
      pdf.GlobalWorkerOptions.workerSrc="/study/pdf.worker.mjs";window.pdfjsLib ||= pdf;
    }
    loading=window.pdfjsLib.getDocument({data:bytes,isEvalSupported:false});
    const pdf=await loading.promise;
    for(const n of [...new Set(approved.map(r=>r.page))]) {
      if(!current()||n>pdf.numPages)break;
      const page=await pdf.getPage(n);
      const base=page.getViewport({scale:1});
      const vp=page.getViewport({scale:Math.min(3,2000/Math.max(base.width,base.height))});
      surface=document.createElement("canvas");surface.width=Math.ceil(vp.width);surface.height=Math.ceil(vp.height);
      await page.render({canvasContext:surface.getContext("2d",{alpha:false}),viewport:vp,intent:"print",background:"#fff"}).promise;
      if(!current())break;
      const pageRegions=approved.filter(r=>r.page===n);
      let images=[];
      if(pageRegions.some(r=>r.kind==="diagram"||r.kind==="table")&&window.MedStepAILectureView?.figureBounds){
        try{
          const lib=window.pdfjsLib;
          images=window.MedStepAILectureView.figureBounds(await page.getOperatorList({intent:"print"}),lib.OPS,vp,lib.Util.transform);
        }catch{/* Keep the original region for vector art and unsupported PDFs. */}
      }
      if(!current())break;
      const crops=medStepAIFigureCrops(pageRegions,images,vp);
      for(const [index,r] of pageRegions.entries()) {
        const [x1,y1,x2,y2]=crops[index];
        const sx=surface.width*x1/1000,sy=surface.height*y1/1000,sw=surface.width*(x2-x1)/1000,sh=surface.height*(y2-y1)/1000;
        const figure=document.createElement("figure");figure.className="nuwa-original-figure";
        const button=document.createElement("button");button.type="button";button.className="nuwa-figure-zoom";button.setAttribute("aria-label","تكبير الصورة الأصلية");button.setAttribute("aria-pressed","false");
        button.addEventListener("click",event=>{event.stopPropagation();button.setAttribute("aria-pressed",String(button.getAttribute("aria-pressed")!=="true"));});
        const canvas=document.createElement("canvas");canvas.width=Math.ceil(sw);canvas.height=Math.ceil(sh);canvas.setAttribute("role","img");canvas.setAttribute("aria-label",r.caption);
        canvas.getContext("2d").drawImage(surface,sx,sy,sw,sh,0,0,canvas.width,canvas.height);
        if(collect){
          try{collect.accept(r,await medStepAIReadFigureValues(canvas,view,r,current));}
          finally{canvas.width=canvas.height=0;}
          if(!current())break;
          continue;
        }
        const caption=document.createElement("figcaption");caption.textContent="ص "+n+" · "+r.caption+" · وصف آلي غير معتمد: "+r.observation;
        button.append(canvas);figure.append(button,caption);container.append(figure);
        medStepAIInspectFigure(canvas,caption,r,current,view);
      }
      surface.width=surface.height=0;surface=null;page.cleanup?.();
    }
  } catch(error) {console.warn("Nuwa classified figure unavailable",error?.name);}
  finally {if(surface)surface.width=surface.height=0;await loading?.destroy().catch(()=>{});}
}
function medStepAICloudVisualRender(view,rows) {
  if(!medStepAIOcrVisible(view))return;
  const status=document.getElementById("medstepAIVisualStatus");
  const slot=document.getElementById("medstepAIVisualDrafts");
  const labels={educational:"تعليمية",irrelevant:"غير تعليمية",uncertain:"غير مؤكدة"};
  status.textContent=rows.length?rows.map(p=>"ص "+p.page+": "+(p.state==="done"?labels[p.result?.classification]||"غير مؤكدة":p.message||"بانتظار التحليل")).join(" · "):"لم تُحلّل صور بعد.";
  const regions=medStepAIClassifiedRegions(rows),signature=JSON.stringify(regions);
  if(view.visualSignature===signature)return;
  view.visualSignature=signature;
  slot.replaceChildren();
  const figures=document.createElement("div");slot.append(figures);
  void medStepAIRenderClassifiedRegions(figures,view,regions);
}
// Import only empty pages into the existing editable review. Existing wording
// and uncertainty flags stay intact; the user still explicitly approves indexing.
function medStepAIApplyRecoveredDrafts(pages,rows) {
  const recovered=new Map(rows.filter(p=>p.state==="done"&&["complete","partial"].includes(p.result?.status)&&
    typeof p.result.text==="string"&&p.result.text.trim()).map(p=>[p.page,p.result.text]));
  return pages.map(p=>!String(p.text||"").trim()&&!p.imageOnly&&recovered.has(p.pageNumber)?
    {...p,text:recovered.get(p.pageNumber),extractionUncertain:true,extractionMethod:"vision",failedOcr:true}:p);
}
async function medStepAIReviewRecoveredDrafts() {
  const view=medStepAIOcrView;
  if(!medStepAIOcrVisible(view)||medStepAIReviewBusy)return;
  const id=view.id;
  try {
    const [record,rows]=await Promise.all([window.MedStepAIEngine.getLectureStatus(id),medStepAICloudOcrRequest(view)]);
    if(!medStepAIOcrVisible(view)||!record?.pageCount)return;
    // Do not overwrite any open or saved user-edited review.
    if(medStepAIReviewJobs.has(id)||medStepAISavedReading(view.scope,id,"review")) {
      document.getElementById("medstepAIOcrStatus").textContent="توجد مراجعة سابقة؛ انسخ المسودة إلى الصفحات الناقصة يدويًا حفاظًا على تعديلاتك.";return;
    }
    const oldPages=Array.from({length:record.pageCount},(_,i)=>({pageNumber:i+1,text:record.pageTexts?.[i]||"",
      imageOnly:record.imageOnlyPages?.includes(i+1)||false,extractionUncertain:record.uncertainPages?.includes(i+1)||record.failedOcrPages?.includes(i+1)||!record.pageTexts?.[i],
      extractionMethod:record.pageMethods?.[i]||"text"}));
    const pages=medStepAIApplyRecoveredDrafts(oldPages,rows);
    if(!pages.some((p,i)=>p!==oldPages[i])) {
      document.getElementById("medstepAIOcrStatus").textContent="لا توجد صفحة فارغة يمكن ملؤها دون استبدال النص الحالي. قارن المسودات بالنص الموجود يدويًا.";return;
    }
    const job={id,scope:view.scope,kind:"review",token:crypto.randomUUID(),controller:new AbortController(),state:"review",result:{pages,pageCount:pages.length,
      ocrPages:record.ocrPages||0,visionPages:record.visionPages||0,failedOcrPages:pages.filter(p=>p.extractionUncertain&&!p.imageOnly).map(p=>p.pageNumber),imageOnlyPages:record.imageOnlyPages||[],ocrErrors:[]}};
    // Keep the review only in this session; the cloud drafts themselves remain
    // durable. No previous saved review or index is overwritten.
    job.localSaveUnavailable=true;
    job.recoveryIndexRevision=record.indexedAt;
    medStepAIReviewJobs.set(id,job);
    medStepAIOcrPanelReset();medStepAIResetReviewView();medStepAIRenderReviewJob(id);
  }catch(error){if(medStepAIOcrVisible(view))document.getElementById("medstepAIOcrStatus").textContent=error.message;}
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

function medStepAISaveReviewDraft() {
  const job = medStepAIReviewJobs.get(medStepAICurrentLectureId);
  const panel = document.getElementById("medstepAIReviewPanel");
  if (job?.result && panel && !panel.hidden && !medStepAIReviewBusy) {
    job.draft = document.getElementById("medstepAIReviewText").value;
  }
}

function medStepAIRenderReviewJob(id) {
  if (id !== medStepAICurrentLectureId) return false;
  const job = medStepAIReviewJobs.get(id);
  if (!job || !medStepAIReadingCurrent(job)) return false;
  const button = document.getElementById("medstepAIIndexButton");
  const status = document.getElementById("medstepAIStatus");
  const meta = document.getElementById("medstepAIIndexMeta");
  const panel = document.getElementById("medstepAIReviewPanel");
  const force = document.getElementById("medstepAIForceOcr");
  const approve = document.getElementById("medstepAIApproveReviewButton");
  medStepAIReviewBusy = ["pending", "approving"].includes(job.state);
  medStepAIUpdateUnifiedButton(id);
  force.disabled = approve.disabled = medStepAIReviewBusy;
  if (job.state === "pending") {
    status.textContent = "";
    meta.textContent = job.progress || "بانتظار قراءة المحاضرة…";
    if (job.localSaveUnavailable) meta.textContent += " · الحفظ المحلي غير متاح.";
    return true;
  }
  if (job.state === "error") {
    status.textContent = "";
    meta.textContent = job.error || "أعد محاولة القراءة.";
    return true;
  }
  if (job.state === "approving") return true;
  if (job.result) {
    medStepAIReviewPages = job.result.pages;
    if (panel.hidden) document.getElementById("medstepAIReviewText").value = job.draft ?? medStepAIFormatReviewPages(job.result.pages);
    const failures = [...new Set(job.result.failedOcrPages || [])];
    const imageOnly = job.result.imageOnlyPages || [];
    force.textContent = failures.length ? "إعادة قراءة الصفحات الناقصة فقط" : "إعادة قراءة المحاضرة";
    document.getElementById("medstepAIReviewMeta").textContent = job.result.pageCount + " صفحة · قراءة ذكية: " + (job.result.visionPages || 0) + " · OCR: " + job.result.ocrPages +
      (failures.length ? " · تحتاج إعادة قراءة: " + failures.join("، ") : "") +
      (imageOnly.length ? " · صور دون نص دراسي (راجع الأصل): " + imageOnly.join("، ") : "") +
      (job.result.ocrErrors?.length ? " · " + job.result.ocrErrors[0].reason : "") +
      " · راجع النص وعدّله قبل الفهرسة.";
    panel.hidden = false;
    status.textContent = "";
    meta.textContent = "النص جاهز للمراجعة.";
    return true;
  }
  return false;
}

function medStepAIStartReviewJob(lecture, job) {
  if (!medStepAIReadingCurrent(job)) return Promise.resolve();
  const id = job.id;
  if (medStepAIReviewJobs.has(id)) return medStepAIReviewJobs.get(id).promise;
  job.controller = new AbortController();
  job.state = "pending";
  const { signal } = job.controller;
  medStepAIReviewJobs.set(id, job);
  setLecturePreparation(id, "queued", "بانتظار قراءة المحاضرة");
  medStepAIRenderReviewJob(id);
  job.promise = medStepAIQueueReading(id, signal, async () => {
    signal.throwIfAborted();
    if (!medStepAIReadingCurrent(job)) return;
    const stored = medStepAISavedReading(job.scope, id, "review");
    if (!job.localSaveUnavailable && stored?.token !== job.token) return;
    const source = await getLectureSourceUrl(lecture);
    signal.throwIfAborted();
    if (!source) throw new Error("الملف الأصلي غير متاح. أعد رفع ملف PDF.");
    if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
    if (!window.pdfjsLib && document.documentElement.hasAttribute("data-student-tools")) {
      const pdf = await import("/study/pdf.mjs");
      pdf.GlobalWorkerOptions.workerSrc = "/study/pdf.worker.mjs";
      window.pdfjsLib ||= pdf;
    }
    const result = await window.MedStepAIEngine.extractPdfPages(source, {
      forceOcr: job.forceOcr, preparationId: medStepAIReadingCheckpoint(job),
      recoveryPreparationId: job.recoveryCheckpoint?.startsWith("reading:" + job.scope + ":review:" + job.id + ":") ? job.recoveryCheckpoint : undefined,
      checkpointAll: true, signal,
      visionReader: document.documentElement.hasAttribute("data-student-tools") ? medStepAIReadPageImage : undefined,
      onProgress: progress => {
        if (!medStepAIReadingCurrent(job)) return;
        job.progress = progress.message || "قراءة الصفحة " + progress.page + " من " + progress.pageCount;
        setLecturePreparation(id, "processing", job.progress);
        medStepAIRenderReviewJob(id);
      }
    });
    if (!medStepAIReadingCurrent(job)) return;
    job.result = result;
    if (job.recoveryCheckpoint) {
      void window.MedStepAIEngine.clearPreparationPages(job.recoveryCheckpoint).catch(() => {});
      job.recoveryCheckpoint = "";
    }
    medStepAIStoreReading(job, "review");
    const incomplete = result.failedOcrPages.length;
    setLecturePreparation(id, incomplete ? "partial" : "ready", "اكتملت القراءة · " + result.pageCount + " صفحة بانتظار المراجعة" +
      (incomplete ? " · " + incomplete + " تحتاج إعادة قراءة" : ""));
    medStepAIRenderReviewJob(id);
  }).catch(error => {
    if (!medStepAIReadingCurrent(job)) return;
    job.error = error?.message || "حدث خطأ أثناء استخراج النص.";
    const state = medStepAIReadingFailureState();
    job.waitingForNetwork = state === "pending";
    if (job.waitingForNetwork) job.progress = "بانتظار الاتصال · الصفحات المنجزة محفوظة";
    medStepAIStoreReading(job, state);
    setLecturePreparation(id, state === "pending" ? "queued" : "error", state === "pending" ?
      "بانتظار الاتصال · الصفحات المنجزة محفوظة" : "تعذّر استخراج النص · أعد المحاولة من نَوَى");
    medStepAIRenderReviewJob(id);
  });
  return job.promise;
}

async function medStepAIExtractForReview(lectureId, forceOcr = false) {
  medStepAIOcrPanelReset();
  const id = String(lectureId || "");
  const lecture = lectures.find(item => String(item.id) === id);
  const scope = medStepAIReadingScope();
  if (!lecture || !scope || id !== medStepAICurrentLectureId || medStepAIReviewBusy) return;
  if (!window.MedStepAIEngine?.extractPdfPages) return;
  const existing = medStepAIReviewJobs.get(id);
  if (existing?.state === "review" && !forceOcr) return medStepAIRenderReviewJob(id);
  if (existing?.state === "pending" || existing?.state === "approving") return existing.promise;
  const saved = medStepAISavedReading(scope, id, "review");
  // A retry of a partial review reuses the matching PDF's good checkpoint
  // pages, not the failed pages; the new extraction has its own checkpoint.
  const retryIncomplete = forceOcr && existing?.result?.failedOcrPages?.length > 0 && saved;
  if (forceOcr && existing?.result) {
    const field = document.getElementById("medstepAIReviewText");
    if (field && field.value !== medStepAIFormatReviewPages(existing.result.pages) &&
        !await medStepConfirm("إعادة القراءة تستبدل المسودة الحالية. هل تريد المتابعة؟", "إعادة قراءة المحاضرة")) return;
  }
  const job = saved && ["pending", "review"].includes(saved.state) && !forceOcr ? saved :
    medStepAINewReading(scope, id, "review", { forceOcr: Boolean(forceOcr && !retryIncomplete),
      ...(retryIncomplete ? { recoveryCheckpoint: medStepAIReadingCheckpoint(saved) } : {}) });
  if (saved && saved.token !== job.token && !retryIncomplete) medStepAIForgetReading(saved);
  medStepAIReviewJobs.delete(id);
  medStepAIResetReviewView();
  return medStepAIStartReviewJob(lecture, job);
}

async function medStepAIApproveReview() {
  const id = medStepAICurrentLectureId;
  const lecture = lectures.find(item => String(item.id) === id);
  const textarea = document.getElementById("medstepAIReviewText");
  const button = document.getElementById("medstepAIApproveReviewButton");
  const indexButton = document.getElementById("medstepAIIndexButton");
  const status = document.getElementById("medstepAIStatus");
  const meta = document.getElementById("medstepAIIndexMeta");
  if (!lecture || !textarea || !medStepAIReviewPages || medStepAIReviewBusy || !window.MedStepAIEngine?.indexReviewedPages) return;
  const pages = medStepAIParseReviewedPages(textarea.value);
  if (!pages.some(page => page.text.trim())) {
    if (meta) meta.textContent = "النص فارغ. أضف النص أو أعد الاستخراج قبل الفهرسة.";
    return;
  }
  if (pages.length !== medStepAIReviewPages.length || pages.some((page, index) => page.pageNumber !== medStepAIReviewPages[index].pageNumber)) {
    meta.textContent = "أبقِ عناوين الصفحات وأرقامها كما هي وعدّل النص تحتها فقط.";
    return;
  }
  const job = medStepAIReviewJobs.get(id);
  const scope = medStepAIReadingScope();
  const originalPages = medStepAIReviewPages;
  const revision = ++medStepAIReviewRevision;
  const current = () => scope === medStepAIReadingScope() && revision === medStepAIReviewRevision && id === medStepAICurrentLectureId;
  if (job) { job.draft = textarea.value; job.state = "approving"; }
  medStepAIReviewBusy = true;
  medStepAICancelActiveRequest();
  if (button) { button.disabled = true; button.textContent = "جارٍ اعتماد النص…"; }
  if (indexButton) indexButton.disabled = true;
  if (status) status.textContent = "";
  if (meta) meta.textContent = "يجري حفظ المقاطع محلياً في متصفحك.";
  try {
    const reviewedPages = pages.map((page, index) => ({
      ...page,
      // A confirmation saves the text; it is not proof that all OCR failures
      // have been corrected, particularly for images and missing labels.
      extractionUncertain: Boolean(originalPages[index]?.extractionUncertain),
      imageOnly: Boolean(originalPages[index]?.imageOnly) && !page.text.trim(),
      extractionMethod: originalPages[index]?.extractionMethod || "text"
    }));
    const signal = job?.controller.signal || new AbortController().signal;
    const approval = medStepAIQueueReading(id, signal, async () => {
      signal.throwIfAborted();
      if (scope !== medStepAIReadingScope()) throw new Error("تغيّر الحساب.");
      if(job?.recoveryIndexRevision && (await window.MedStepAIEngine.getLectureStatus(id))?.indexedAt!==job.recoveryIndexRevision) throw new Error("تغير النص المعتمد؛ أعد فتح مسودة الاستعادة.");
      signal.throwIfAborted();
      return window.MedStepAIEngine.indexReviewedPages(id, reviewedPages, {
        name: lecture.name || "", subject: resolveLectureSubject(lecture.subject), sourceName: lecture.name || ""
      });
    });
    if (job) job.promise = approval.catch(() => {});
    const result = await approval;
    if (job) {
      medStepAIForgetReading(job);
      if (medStepAIReviewJobs.get(id) === job) medStepAIReviewJobs.delete(id);
    }
    if (scope === medStepAIReadingScope()) {
      readyLecturePreparation(id, result);
      if(medStepAICloudOcrEnabled()) medStepAIUnifiedAfterApproval(lecture);
      else if (result?.chunkCount) void medStepAIStartOrganization(lecture);
    }
    if (!current()) {
      if (id === medStepAICurrentLectureId && scope === medStepAIReadingScope()) {
        medStepAIResetReviewView();
        void medStepAIRefreshLectureStatus(id);
      }
      return;
    }
    medStepAIReviewPages = null;
    medStepAIHideReview();
    readyLecturePreparation(id, result);
    if (status) status.textContent = "";
    if (meta) meta.textContent = result.pageCount + " صفحة · " + result.chunkCount + " مقطع · " + result.characterCount.toLocaleString("ar-u-nu-latn") + " حرف";
    document.getElementById("medstepAIQuestion").disabled = false;
    medStepAISyncSendButton();
  } catch (error) {
    if (job && medStepAIReadingCurrent(job)) { job.state = "review"; medStepAIRenderReviewJob(id); }
    if (!current()) return;
    console.error("MedStep AI reviewed indexing error:", error);
    if (status) status.textContent = "تعذّرت الفهرسة";
    if (meta) meta.textContent = error?.message || "حدث خطأ أثناء فهرسة النص.";
  } finally {
    if (current()) {
      medStepAIReviewBusy = false;
      if (button) { button.disabled = false; button.textContent = "اعتماد النص وفهرسته"; }
      if (indexButton) medStepAIUpdateUnifiedButton(id);
    }
  }
}

function medStepAICancelReview() {
  medStepAISaveReviewDraft();
  medStepAIResetReviewView();
}
function medStepAIResetReviewView() {
  medStepAIReviewRevision++;
  medStepAIReviewBusy = false;
  medStepAIReviewPages = null;
  medStepAIHideReview();
  const button = document.getElementById("medstepAIIndexButton");
  if(button)medStepAIUpdateUnifiedButton();
  const approve = document.getElementById("medstepAIApproveReviewButton");
  if (approve) { approve.textContent = "اعتماد النص وفهرسته"; approve.disabled = false; }
  const force = document.getElementById("medstepAIForceOcr");
  if (force) force.disabled = false;
}

async function medStepAIRefreshLectureStatus(lectureId) {
  const id = String(lectureId || "");
  if (!window.MedStepAIEngine || !id || medStepAIReviewJobs.has(id)) return;
  const revision = medStepAIReviewRevision;
  try {
    const record = await window.MedStepAIEngine.getLectureStatus(id);
    if (id !== medStepAICurrentLectureId || revision !== medStepAIReviewRevision || medStepAIReviewJobs.has(id)) return;
    const status = document.getElementById("medstepAIStatus");
    const meta = document.getElementById("medstepAIIndexMeta");
    const question = document.getElementById("medstepAIQuestion");
    if (record && Number(record.engineVersion || 1) >= 32) {
      if (status) status.textContent = "";
      const legacyIndex = Number(record.engineVersion) < (window.MedStepAIEngine.compatibleExtractionVersion || window.MedStepAIEngine.extractionVersion);
      const uncertainCount = new Set([...(record.uncertainPages || []), ...(record.failedOcrPages || [])].filter(n=>!record.imageOnlyPages?.includes(n)&&!record.nonStudyPages?.includes(n))).size;
      const indexWarning = legacyIndex ? " · فهرس قديم يحتاج مراجعة" : uncertainCount ? " · نص يحتاج مراجعة: " + uncertainCount + " صفحة" : "";
      if (meta) meta.textContent = record.pageCount + " صفحة" + indexWarning + " · " + record.chunkCount + " مقطع" + (record.visionAttempted ? " · قراءة الصورة: " + (record.visionPages || 0) + " · OCR: " + (record.ocrPages || 0) + (record.regionRecoveredPages ? " · مستعادة بالمناطق: " + record.regionRecoveredPages : "") : "") + " · آخر فهرسة: " + new Date(record.indexedAt).toLocaleString("ar-u-nu-latn");
      medStepAISyncSendButton();
      if (question) question.disabled = false;
    } else if (record) {
      if (status) status.textContent = "المحاضرة تحتاج إعادة فهرسة";
      if (meta) meta.textContent = "المحادثة العامة تعمل؛ أعد فهرسة المحاضرة لإضافة مقتطفاتها إلى الإجابات.";
      medStepAISyncSendButton();
      if (question) question.disabled = false;
    } else {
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

function medStepAIDisplayDigits(value) {
  return String(value ?? "").replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16)).replace(/(?<=\d)٫(?=\d)/g, ".").replace(/(?<=\d)٬(?=\d)/g, ",");
}
function medStepAIFormatInlineText(value) {
  value = medStepAIDisplayDigits(value);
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
    const spaced = part
      .replace(/([A-Z][a-z]{3,})(?=[A-Z][a-z]{2,})/g, "$1 ")
      .replace(/([A-Za-z₀-₉])(?=\p{Script=Arabic})|(\p{Script=Arabic})(?=[A-Za-z])/gu, "$1$2 ");
    const parts = spaced.split(/([A-Za-z0-9][A-Za-z0-9₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹_.+/%-]*(?:\s+[A-Za-z0-9][A-Za-z0-9₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹_.+/%-]*)*|[α-ωΑ-ΩβΒγΓδΔμΜπΠ]+)/g);
    return parts.map(token => {
      if (/^[A-Za-z0-9][A-Za-z0-9₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹_.+/%-]*(?:\s+[A-Za-z0-9][A-Za-z0-9₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹_.+/%-]*)*$/.test(token) || /^[α-ωΑ-ΩβΒγΓδΔμΜπΠ]+$/.test(token)) {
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
async function openNuwaSourcePage(lectureId, page, control) {
  const lecture = lectures.find(item => String(item.id) === lectureId);
  if (!lecture) return;
  let file;
  try { file = await getLectureSourceUrl(lecture); } catch {}
  if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
  if (!control.isConnected || !document.getElementById("medstepAIModal")?.classList.contains("open")) return;
  if (!file || !window.pdfjsLib) {
    await medStepAlert("ملف المحاضرة غير متاح للفتح على هذا الجهاز حاليًا.");
    return;
  }
  closeMedStepAI();
  openLectureReader(lecture, file, Number(page));
}

function medStepAIRenderConversation() {
  const box = document.getElementById("medstepAIResults");
  if (!box) return;
  box.medStepAIFigureObserver?.disconnect();
  if (!medStepAIConversation.length) {
    box.innerHTML = "";
    box.medStepAILastRenderedMessage = null;
    box.scrollTop = 0;
    return;
  }
  const lastMessage = medStepAIConversation.at(-1);
  const previousScroll = box.scrollTop;
  const newMessage = box.medStepAILastRenderedMessage !== lastMessage;
  box.medStepAILastRenderedMessage = lastMessage;
  box.innerHTML = medStepAIConversation.map((message, index) => {
    if (message.role === "user") return '<article class="medstep-ai-chat-row is-user"><div class="medstep-ai-chat-content is-user"><div class="medstep-ai-chat-label">أنت <span>سؤالك</span></div><div class="medstep-ai-chat-bubble medstep-ai-user-bubble" dir="auto">' + escapeHTML(medStepAIDisplayDigits(message.text)) + '</div></div></article>';
    const page = Number(message.pageNumber);
    let sourceLabel = "";
    if (message.pageCount) sourceLabel = '<span>ملف المحاضرة · ' + Number(message.pageCount).toLocaleString("en-US",{useGrouping:false}) + ' صفحة</span>';
    else if (message.sourcePages?.length) sourceLabel = '<span>الصفحات ' + escapeHTML(medStepAIDisplayDigits(message.sourcePages.join("، "))) + '</span>';
    else if (Number.isFinite(page) && page > 0) sourceLabel = '<span>من المحاضرة · الصفحة ' + page.toLocaleString("en-US",{useGrouping:false}) + '</span>';
    const qualityNote = message.hasReplacementChars ? '<div class="medstep-ai-quality-note">بعض الأحرف غير واضحة في النص المستخرج من ملف PDF.</div>' : "";
    let noteText = String(message.sourceNote || "");
    noteText = medStepAIDisplayDigits(noteText);
    // Older cached summaries reported only validated pages. Show their actual
    // rendered page coverage as well; never imply that those pages were verified.
    if (message.sourceLectureId && message.pageCount && /صفحات اجتازت الفحص:/u.test(noteText) && !/صفحات (?:ملخّصة|مشروحة):/u.test(noteText)) {
      const summarized = new Set(Array.from(String(message.text || "").matchAll(/^\[\[page:(\d+)\]\]$/gm), match => Number(match[1]))).size;
      if (summarized) noteText += " · صفحات ملخّصة: " + summarized + " من " + message.pageCount;
    }
    const coverage = noteText.match(/صفحات (?:ملخّصة|مشروحة):\s*([\d٠-٩۰-۹]+)\s*من\s*([\d٠-٩۰-۹]+)/u);
    const partial = /نتيجة جزئية|النتيجة جزئية|تعذّر|تعذر|نفدت|غير مؤكدة/u.test(noteText);
    const shortSource = [/تعذّر توليد الرد|تعذر توليد الرد/u.test(noteText) ? "تعذّر توليد الرد" : partial ? "نتيجة جزئية أو غير مؤكدة" : "", coverage ? coverage[1] + " من " + coverage[2] + " صفحة" : "", message.hasReplacementChars ? "أحرف غير واضحة" : ""].filter(Boolean).join(" · ");
    const organizationMeta = message.organized
      ? '<div class="medstep-ai-organization-meta">تنظيم بنيوي محلي · ' +
        Number(message.headingCount || 0).toLocaleString("en-US",{useGrouping:false}) + ' عناوين · ' +
        Number(message.paragraphCount || 0).toLocaleString("en-US",{useGrouping:false}) + ' فقرات · ' +
        Number(message.bulletCount || 0).toLocaleString("en-US",{useGrouping:false}) + ' نقاط</div>'
      : "";
    const matchMeta = message.matchedTerms?.length ? '<small class="medstep-ai-chat-matches">مصطلحات مرتبطة: ' + escapeHTML(medStepAIDisplayDigits(message.matchedTerms.join("، "))) + '</small>' : "";
    const sourceNote = noteText || qualityNote || organizationMeta || matchMeta || message.sourcePages?.length > 3
      ? '<details class="nuwa-source-disclosure"><summary>' + escapeHTML(shortSource || (message.sourcePages?.length > 3 ? message.sourcePages.length + " صفحات مصدر" : "تفاصيل المصدر")) +
        '</summary>' + sourceLabel + (noteText ? '<small class="medstep-ai-chat-source-note">' + escapeHTML(noteText) + '</small>' : "") + qualityNote + organizationMeta + matchMeta + '</details>' : "";
    if (sourceNote) sourceLabel = "";
    const readingView = window.MedStepAILectureView;
    const isReadingSheet = Boolean(readingView && !message.verbatim);
    const lecture = message.sourceLectureId && lectures.find(item => String(item.id) === message.sourceLectureId);
    let summaryFooter = false;
    const sheet = isReadingSheet ? readingView.render(message.text, {
      inline: medStepAIFormatInlineText, escape: escapeHTML, messageIndex: index,
      title: lecture && (message.pageCount || message.organized || message.studySheet) ? medStepAIDisplayLectureName(lecture.name) : (message.organized ? "المحاضرة المنظّمة" : ""),
      sourcePages: message.sourcePages,
      withFigures: Boolean(lecture),
      thematic: Boolean(message.pageCount && !message.organized),
      sourceFooter(notes, caution) {
        summaryFooter = true;
        const label = partial || (coverage && Number(coverage[1]) < Number(coverage[2]))
          ? "تغطية جزئية" : caution || qualityNote ? "بعض الصفحات تحتاج مراجعة" : "المصدر";
        return '<details class="nuwa-source-disclosure"><summary>' + label + '</summary>' +
          (noteText ? '<small class="medstep-ai-chat-source-note">' + escapeHTML(noteText) + '</small>' : "") +
          qualityNote + notes + '</details>';
      }
    }) : "";
    const excerpt = message.verbatim
      ? escapeHTML(medStepAIDisplayDigits(message.text)).replace(/\r?\n/g, "<br>")
      : sheet ? "" : medStepAIFormatExcerpt(message.text);
    return '<article class="medstep-ai-chat-row is-assistant' + (isReadingSheet ? " has-reading-sheet" : "") + '"><div class="medstep-ai-chat-content"><div class="medstep-ai-chat-label">نَوَى <span>المساعد الذكي</span></div>' + (!summaryFooter && (sourceLabel || sourceNote) ? '<div class="medstep-ai-chat-source">' + sourceLabel + sourceNote + '</div>' : '') + (sheet || '<div class="medstep-ai-chat-bubble medstep-ai-excerpt" dir="auto">' + excerpt + '</div>') + (message.hasMore ? '<button type="button" class="medstep-ai-next" onclick="medStepAIShowNextResult()">عرض المقطع التالي <span aria-hidden="true">←</span></button>' : "") + '</div></article>';
  }).join("");
  const figureQueue = [];
  let loadingFigures = false;
  async function loadVisibleFigures() {
    if (loadingFigures) return;
    loadingFigures = true;
    try {
      while (figureQueue.length) {
        const { slot, lectureId } = figureQueue.shift();
        if (slot.isConnected) await medStepAIShowRelatedFigure(slot, lectureId);
      }
    } finally {
      loadingFigures = false;
    }
  }
  const figuresBySection = new Map();
  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      const section = entry.target;
      const figures = figuresBySection.get(section);
      if (!entry.isIntersecting || !figures) continue;
      observer.unobserve(section);
      figureQueue.push(...figures);
      figuresBySection.delete(section);
    }
    void loadVisibleFigures();
  }, { root: box, rootMargin: "140px 0px" }) : null;
  box.medStepAIFigureObserver = observer;
  box.querySelectorAll(".medstep-ai-chat-row").forEach((row, index) => {
    const message=medStepAIConversation[index];
    const lectureId = message.sourceLectureId;
    if(lectureId&&medStepAICloudOcrEnabled()&&Array.isArray(message.visualRegions)&&message.visualRegions.length) {
      const sheet=row.querySelector(".nuwa-reading-sheet")||row.querySelector(".medstep-ai-chat-content");
      if(sheet) {
        const section=document.createElement("section");
        const heading=document.createElement("h4");heading.textContent="صور تعليمية من المحاضرة · مراجعة بصرية";
        const figures=document.createElement("div");section.append(heading,figures);sheet.append(section);
        // Revalidate persisted data as well as the original file digest.
        const rows=message.visualRegions.map(r=>({page:r.page,pdfDigest:r.pdfDigest,state:"done",result:{classification:"educational",regions:[r]}}));
        void medStepAIRenderClassifiedRegions(figures,medStepAIRecoveryView(lectureId),medStepAIClassifiedRegions(rows));
      }
    }
    row.querySelectorAll("[data-nuwa-pdf-page]").forEach(button => {
      button.addEventListener("click", () => void openNuwaSourcePage(lectureId, button.dataset.nuwaPdfPage, button));
    });
    row.querySelectorAll("[data-nuwa-illustration]").forEach(slot => {
      if (observer) {
        const section = slot.closest(".nuwa-source-page") || slot.parentElement;
        if (!figuresBySection.has(section)) figuresBySection.set(section, []);
        figuresBySection.get(section).push({ slot, lectureId });
        observer.observe(section);
      } else {
        figureQueue.push({ slot, lectureId });
      }
    });
  });
  if (!observer) void loadVisibleFigures();
  box.onclick = event => {
    const link = event.target.closest("[data-reading-target]");
    if (link) {
      const target = document.getElementById(link.dataset.readingTarget);
      for (let parent = target?.parentElement; parent && parent !== box; parent = parent.parentElement) if (parent.tagName === "DETAILS") parent.open = true;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    }
    const zoom = event.target.closest(".nuwa-figure-zoom");
    if (zoom) zoom.setAttribute("aria-pressed", String(zoom.getAttribute("aria-pressed") !== "true"));
  };
  function renderEquations() {
    if (!window.renderMathInElement) return;
    box.querySelectorAll(".medstep-ai-math-source").forEach(node => {
      if (node.dataset.mathRendered === "true") return;
      try {
        window.renderMathInElement(node, {
          delimiters: [
            { left: "$$", right: "$$", display: true },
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
  if (window.renderMathInElement) renderEquations();
  else if (window.MedStepTools && box.querySelector(".medstep-ai-math-source")) {
    window.MedStepTools.math().then(renderEquations).catch(() => {});
  }
  if (!newMessage) {
    box.scrollTop = previousScroll;
  } else {
    const newest = box.lastElementChild;
    if (newest?.classList.contains("has-reading-sheet")) {
      box.scrollTo({ top: box.scrollTop + newest.getBoundingClientRect().top - box.getBoundingClientRect().top, behavior: "instant" });
    } else {
      box.scrollTop = box.scrollHeight;
    }
  }
}

async function medStepAIShowRelatedFigure(slot, lectureId) {
  const viewer = window.MedStepAILectureView;
  const lecture = lectures.find(item => String(item.id) === lectureId);
  const pageNumber = Number(slot.dataset.nuwaIllustration);
  const topics = JSON.parse(decodeURIComponent(slot.dataset.nuwaTopics));
  let loadingTask;
  let page;
  let surface;
  try {
    const source = lecture && await getLectureSourceUrl(lecture);
    if (source && slot.isConnected) {
      if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
      const pdfjs = window.pdfjsLib;
      const layout = window.MedStepAILayoutEngine;
      if (pdfjs && layout) {
        loadingTask = pdfjs.getDocument({ url: source, isEvalSupported: false });
        const pdf = await loadingTask.promise;
        page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1 });
        const bounds = viewer.figureBounds(await page.getOperatorList(), pdfjs.OPS, viewport, pdfjs.Util.transform);
        if (bounds.length) {
          const text = await page.getTextContent();
          const lines = layout.extractPageLayout(text.items, text.styles, viewport.width).lines;
          const rect = viewer.matchSourceFigure(bounds, lines, viewport, topics);
          if (rect && slot.isConnected) {
            const scale = Math.min(2.5, 2200 / Math.max(viewport.width, viewport.height));
            const renderedViewport = page.getViewport({ scale });
            surface = document.createElement("canvas");
            surface.width = Math.ceil(renderedViewport.width);
            surface.height = Math.ceil(renderedViewport.height);
            await page.render({ canvasContext: surface.getContext("2d"), viewport: renderedViewport, intent: "print" }).promise;
            if (!slot.isConnected) return;
            const figure = document.createElement("figure");
            const button = document.createElement("button");
            const canvas = document.createElement("canvas");
            const caption = document.createElement("figcaption");
            figure.className = "nuwa-original-figure";
            button.className = "nuwa-figure-zoom";
            button.type = "button";
            button.setAttribute("aria-label", "تكبير أو تصغير " + rect.caption);
            button.setAttribute("aria-pressed", "false");
            caption.textContent = medStepAIDisplayDigits(rect.caption) + " · من المحاضرة · ص " + pageNumber;
            canvas.setAttribute("role", "img");
            canvas.setAttribute("aria-label", rect.caption);
            canvas.width = Math.ceil(rect.width * scale);
            canvas.height = Math.ceil(rect.height * scale);
            canvas.getContext("2d").drawImage(surface, rect.left * scale, rect.top * scale,
              rect.width * scale, rect.height * scale, 0, 0, canvas.width, canvas.height);
            button.append(canvas);
            figure.append(button, caption);
            slot.append(figure);
            return;
          }
        }
      }
    }
  } catch (error) {
    console.warn("Nuwa could not check the PDF figure:", error?.name);
  } finally {
    if (surface) surface.width = surface.height = 0;
    page?.cleanup();
    await loadingTask?.destroy().catch(() => {});
  }

  if (!slot.isConnected) return;
  const external = viewer.externalFigure(topics, escapeHTML);
  if (external) {
    slot.innerHTML = external;
    const incoming = slot.firstElementChild;
    if (slot.closest(".nuwa-reading-sheet")?.querySelectorAll('[data-figure-key="' + incoming.dataset.figureKey + '"]').length > 1) {
      incoming.remove();
    }
  }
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
    hasReplacementChars: /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/u.test(item.text || ""),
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
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/(?:^|[\s،؛,.؟?!])(?:و\s*)?(?:اذكر|حدد|اكتب|بين)\s+(?:لي\s+)?(?:رقم\s+)?(?:الصفحه|الصفحات|المصدر|المراجع)(?![\p{L}\p{N}]|\s*(?:رقم\s*)?\d)/gu," ");
  const scopeText=normalized.replace(/(?:وفق|حسب|اعتمادا\s+على|بناء\s+على|استنادا\s+الى|بالاستناد\s+الى|من)\s+(?:هذه\s+|هذي\s+)?المحاضره(?:\s+المحدده)?(?:\s+فقط)?(?!\p{L})/gu," ");
  const tasks = [];
  const add = (name, pattern) => { if (pattern.test(normalized)) tasks.push(name); };
  const wantsRewrite = /(?:اعد\s*(?:لي\s*)?صياغه|اعاده\s+صياغه|حسن\s+الصياغه|صغ\s+المحاضره)/u.test(normalized);
  const excludesSummary = /(?:دون|بدون|بلا|لا|ما)\s+(?:اي\s+)?(?:تلخيص|اختصار|تلخص|تختصر)/u.test(normalized);
  const preservesWording = /(?:حرفيا|كما هو|كما هي|متل ما هو|مثل ما هو|(?:دون|بدون|بلا)\s+(?:اي\s+)?(?:(?:تلخيص|اختصار)\s+(?:او\s+|و))?(?:تغيير|تعديل|اعاده صياغه)|(?:لا|ما)\s+(?:تغير|تعدل|تحذف))/u.test(normalized);
  const copiesText = /(?:استخرج|استخراج|انسخ|نسخ|اكتب|اعرض|رتب|نظم|نسق)/u.test(normalized);
  const verbatim = preservesWording && copiesText && !/(?:ثم|بعدها)\s+(?:اشرح|لخص|ترجم|قارن|استخرج)/u.test(normalized);
  if (!excludesSummary) add("summarize", /(?:لخص|تلخيص|ملخص|خلاصه|اختصر|موجز)/);
  add("explain", /(?:اشرح|شرح|فسر|وضح|بسط|تبسيط|ما معنى|ماذا يعني)/);
  add("compare", /(?:قارن|مقارنه|الفرق بين|ما الفرق)/);
  add("extract", /(?:استخرج|استخراج|المصطلحات|مصطلحات|المعلومات المستخرجه|(?:^|[\s،؛])و?(?:حدد|اذكر|عدد)(?!\p{L}))/u);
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
  if (wantsRewrite) tasks.push("rewrite");
  add("translate", /(?:ترجم|ترجمه)/);
  // Formatting-only instructions should not become a separate content task.
  if (/(?:رتب|نظم|نسق)\s+(?:الاجابه|النتيجه)\s+بعناوين(?:\s+واضحه)?/.test(normalized)) {
    const formattingIndex = tasks.indexOf("organize");
    if (formattingIndex >= 0) tasks.splice(formattingIndex, 1);
  }
  const summaryScope = tasks.includes("summarize") ? window.MedStepAIEngine?.summaryPageScope?.(value) : null;
  // In "page 3 into 5 cards", 5 is the output size, not the last page.
  const pageInput = value.replace(/(?:إلى|الى|الي|إلي)\s+(?=(?:[0-9٠-٩۰-۹]+\s+)?(?:بطاق(?:ة|ه|ات|تين|تان)|أسئلة|اسئلة|اسئله|سؤالين|اختبار|flashcards?)(?!\p{L}))/giu," بعدد ");
  const pageRange = (summaryScope ? summaryScope.range : (pageInput === value ? window.MedStepAIEngine?.parsePageRange?.(value) : window.MedStepAIEngine?.parsePageRange?.(pageInput))) || null;
  const reindex = /(?:اصلح\s+(?:الصفحات|القراءه|الاستخراج)|اصلاح\s+(?:الصفحات|القراءه|الاستخراج)|اعد\s+فهرس(?:ه|ة)?|اعاده\s+فهرس(?:ه|ة)?|قم\s+ب(?:اعاده\s+)?فهرس(?:ه|ة)?|فهرس(?:ه|ة)?\s+من\s+جديد|^فهرس(?:ه|ة)?\s+(?:المحاضره|الملف)(?:\s|$))/.test(normalized);
  const memorize = /مفاتيح الحفظ|(?:جمل|عبارات) (?:جاهزه |مخصصه )?للحفظ|(?:لازم|يجب|المطلوب)\s+(?:ينحفظ|حفظه)|قالب الحفظ|(?:رتب|لخص|جهز|اعمل).{0,20}للحفظ/u.test(normalized);
  const organize = !memorize && !verbatim && tasks.includes("organize");
  const explicitPageSelection = /(?:الصفحه|صفحه|الصفحات|صفحات|(?:ال)?صفحت(?:ين|ان))\s*(?:رقم\s*)?(?:[0-9٠-٩۰-۹]+|الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|الاخيره|المحدده|المعينه)/.test(normalized);
  const targetedScope = /(?:الفقره|المقطع|الجزء|هذا النص|النص التالي|الموضوع|موضوع|المصطلح|مصطلح|التعريف|تعريف|الفصل|الباب|المحاضره\s+(?:عن|حول))/.test(normalized) || explicitPageSelection;
  const wholeLecture = /(?:المحاضره(?:\s+(?:المحدده|المعينه))?\s*(?:كلها|كامله|بالكامل)|كامل المحاضره|كل المحاضره|من اولها لاخرها|من البدايه للنهايه|كامل المحتوى)/.test(normalized) ||
    (/(?:المحاضره|محاضره)/.test(scopeText) && !targetedScope);
  const cleanedTopic = value
    .replace(/^(?:من فضلك\s*)?(?:رتب|نظم|نسق|اعادة تنظيم|إعادة تنظيم|نظم لي|رتب لي|رتبلي|نظملي)\s*/i, "")
    .replace(/(?:المحاضرة|المحاضره)\s*(?:كاملة|كامله|كلها|بالكامل)/gi, "")
    .replace(/(?:الفقرة|المقطع|الجزء)\s*(?:المتعلقة|المتعلق|عن|حول|بخصوص)?\s*/gi, "")
    .replace(/^(?:المتعلقة بـ|المتعلق بـ|الخاصة بـ|الخاص بـ|عن|حول|بخصوص)\s*/i, "")
    .replace(/^ب(?=ال)/, "")
    .replace(/[؟?!،,:؛.]+$/g, "")
    .trim();
  const bareSummary = tasks.length===1 && tasks[0]==="summarize" &&
    /^(?:(?:لخص|اختصر)(?:\s+لي)?|(?:اعمل|اعطني|اعطيني|اريد|بدي|اريد ان احصل على)\s+(?:لي\s+)?ملخص(?:ا)?|ملخص|تلخيص)(?:\s+(?:مرتب|مبسط|شامل|مختصر))?[؟?!،.]*$/u.test(normalized);
  const scope = pageRange ? "page_range" : (wholeLecture || bareSummary || summaryScope?.outputPages) ? "whole_lecture" : targetedScope ? "selected_text" : "request";
  // A page citation restricts the evidence. It does not request a glossary.
  const directPageQuestion = pageRange && !verbatim &&
    tasks.every(task=>task==="extract") &&
    /(?:[؟?]|(?:^|\s)(?:ما|ماذا|كيف|لماذا|هل|شو|ليش|كم|اين|متى)\s)/u.test(normalized) &&
    !/(?:استخرج|استخراج|مصطلحات|المعلومات المستخرجه)/u.test(normalized);
  const directCards = pageRange?.count===1 && !verbatim && tasks.every(task=>task==="extract") &&
    /(?:بطاقات|بطاقتين|بطاقتان|بطاقه|flashcards?)/u.test(normalized);
  const selectedTasks = directPageQuestion || directCards ? ["answer"] : verbatim ? ["extract"] : tasks.length ? Array.from(new Set(tasks)) : (pageRange ? ["extract"] : ["answer"]);
  return { tasks: selectedTasks, directCards, organize, wholeLecture: scope === "whole_lecture", scope, topic: cleanedTopic, pageRange, outputPages: summaryScope?.outputPages, invalidPageRange: (explicitPageSelection || window.MedStepAIEngine?.hasShorthandPageSelection?.(value)) && !pageRange, reindex, memorize, verbatim };
}

async function medStepAIAddAssistantMessage(message, timing = null) {
  medStepAIConversation.push(Object.assign({ role: "assistant", historyScope: timing?.historyScope, savedAt: new Date().toISOString() }, message));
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

function medStepAIBuildLectureSummaryChunks(lecture, pages, maxChars = 8500, maxPages = Infinity) {
  const units = [];
  (Array.isArray(pages) ? pages : []).forEach(page => {
    const pageNumber = Math.max(1, Number(page.pageNumber) || 1);
    const pageText = String(page.text || "").trim();
    if (!pageText) return;
    medStepAISplitLongText(pageText, Math.max(1000, maxChars - 80)).forEach(part => {
      units.push({
        pageNumber,
        sourceText: part.trim(),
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
      units: current,
      pages: pageNumbers,
      text: "المحاضرة: " + String(lecture?.name || "محاضرة بلا عنوان") + "\n" +
        current.map(item => item.text).join("\n\n")
    });
    current = [];
    currentLength = 0;
  }
  units.forEach(unit => {
    const addition = unit.text.length + (current.length ? 2 : 0);
    if (current.length && (current.length >= maxPages || currentLength + addition > maxChars || current.at(-1).pageNumber === unit.pageNumber)) flush();
    current.push(unit);
    currentLength += unit.text.length + (current.length > 1 ? 2 : 0);
  });
  flush();
  return chunks;
}

const MEDSTEP_AI_QUOTA_COOLDOWN_KEY = "medstepAIQuotaV2:";
function medStepQuotaKey(scope=""){return MEDSTEP_AI_QUOTA_COOLDOWN_KEY+(medStepAIStudentUid||"local")+(scope?":"+scope:"");}

function medStepAIIsQuotaError(error) {
  if (["daily_quota","rate_limit"].includes(error?.aiCode)) return true;
  return /\b(?:4006|3036)\b|daily free allocation|free allocation.*neurons|quota.*exhausted|neurons.*exhausted/i
    .test(String(error?.message || error || ""));
}

function medStepAIQuotaUntil(scope="") {
  try {
    const stored = Number(localStorage.getItem(medStepQuotaKey(scope)) || 0);
    if (stored > Date.now()) return stored;
    if (stored) localStorage.removeItem(medStepQuotaKey(scope));
  } catch (error) {}
  return 0;
}

function medStepAIStartQuotaCooldown(error,scope="") {
  const nextUtcMidnight = new Date();
  nextUtcMidnight.setUTCHours(24, 0, 0, 0);
  const retry=Number(error?.retryMs);
  const temporary=error?.alternateAvailable||error?.aiCode==="rate_limit";
  const until = Number.isFinite(retry)&&retry>0 ? Date.now()+Math.max(1000,Math.min(86400000,retry)) :
    temporary ? Math.min(Date.now()+300000,nextUtcMidnight.getTime()) : nextUtcMidnight.getTime();
  try { localStorage.setItem(medStepQuotaKey(scope), String(until)); } catch (error) {}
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
    "توقفت الخدمة مؤقتًا بسبب الحصة.",
    "توقفت الردود الآلية مؤقتاً.",
    "يمكن إعادة المحاولة خلال: " + remaining + ".",
    "يمكنك المحاولة مجدداً بعدها."
  ].join("\n");
}

function medStepAIServiceError(response, data, fallback) {
  const error = new Error(data?.error || fallback);
  error.status = response.status;
  error.aiCode = data?.code;
  error.alternateAvailable = data?.alternateAvailable === true;
  error.retryMs = Number(data?.retryMs)||0;
  return error;
}

function medStepAIAllowsExcerptFallback(question, request) {
  // Never present raw source passages as an explanation or other transformation.
  return !request?.tasks?.some(task => ["explain","summarize","rewrite","compare","translate","questions","organize"].includes(task)) &&
    /(?:مقتطفات|مقتطف|اقتباسات|اقتباس)/u.test(medStepAINormalizeTaskText(question));
}

function medStepAIMayUseLocalStudy(error) {
  if (error?.aiCode === "account_verification_unavailable") return false;
  return medStepAIIsQuotaError(error) || [408, 429, 500, 502, 503, 504].includes(error?.status) ||
    ["TimeoutError", "TypeError"].includes(error?.name);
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
    const timeoutMs = Math.max(15000, Math.min(90000, Number(options.timeoutMs) || (String(context || "").trim() ? 65000 : 45000)));
    const timeoutId = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const startedAt = medStepAINow();
    if (timing) timing.modelCalls += 1;

    try {
      const response = await medStepFetchStudentTool("assistant", MEDSTEP_AI_ASSISTANT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(medStepAIBuildBoundedAssistantPayload(
          options.readingFormat && window.MedStepAILectureView?.formatGuide
            ? question + "\n\n" + (context ? window.MedStepAILectureView.formatGuide : window.MedStepAILectureView.formatGuide.replace("لا تضع روابط صور ولا تخترع رسماً أو رقماً أو معلومة من خارج المصدر.", "في السؤال العام أجب من المعرفة العلمية دون ادعاء الاستناد إلى محاضرة أو اختلاق حقائق أو مراجع.")) : question,
          context, subject, history, options
        ))
      });
      let data;
      try { data = await response.json(); }
      catch (error) {
        if (controller.signal.aborted) throw error;
      }
      const answer = typeof data?.answer === "string" ? data.answer.trim() : "";
      if (!response.ok || data?.success === false || !answer) {
        throw medStepAIServiceError(response, data, "وصل رد غير مكتمل من خدمة المساعد.");
      }
      return answer;
    } catch (error) {
      lastError = timedOut
        ? new DOMException("استغرق الطلب وقتاً أطول من المتوقع. حاول مرة أخرى.", "TimeoutError")
        : error;
      if (medStepAIIsQuotaError(lastError)) throw lastError;
      const retryable = !timedOut && !controllerSignal?.aborted && attempt + 1 < maxAttempts &&
        medStepAIMayUseLocalStudy(error);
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
    .replace(/[ًٌٍَُِّْـ]/g, "").replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) >= 0x6f0 ? digit.charCodeAt(0) - 0x6f0 : digit.charCodeAt(0) - 0x660));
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

async function medStepAIRewriteLecturePages(question, context, subject, options) {
  const sources = Array.from(context.matchAll(/^— الصفحة (\d+) —\n([\s\S]*?)(?=^— الصفحة \d+ —\n|(?![\s\S]))/gm));
  const sections = [];
  const processedPages = [];
  const failedPages = [];
  let completedParts = 0;
  const endMarker = "[[MEDSTEP_END]]";
  const prompt = [
    "أعد صياغة النص المرفق بنفس ترتيب أفكاره وبصياغة تعليمية واضحة. أعد النص كاملاً بكل التفاصيل والعناوين والتعدادات والأرقام والوحدات والمعادلات، دون تلخيص أو إضافة معلومات جديدة.",
    "هذا جزء من صفحة واحدة. لا تكرر عناوين المحاضرة العامة، ولا تكتب علامة رقم الصفحة. اجعل آخر سطر بعد اكتمال محتوى الجزء " + endMarker + " حرفياً.",
    "توجيه الطالب: " + medStepAITruncateUtf8Bytes(question, 1000)
  ].join("\n\n");
  const pages = sources.map(([, page, content]) => ({
    page: Number(page),
    parts: medStepAISplitTextByUtf8Bytes(content.trim(), 4250)
  }));
  const totalParts = pages.reduce((count, source) => count + source.parts.length, 0);
  if (!totalParts) throw new Error("لم أجد نصاً صالحاً لإعادة الصياغة في الصفحات المطلوبة.");
  let quotaError;
  for (const { page, parts } of pages) {
    if (options.signal?.aborted) throw new DOMException("تم إلغاء الطلب بعد تغيير المحادثة.", "AbortError");
    const rewritten = [];
    let pageFailed = false;
    for (const part of parts) {
      medStepAISetThinkingState("يعيد صياغة الصفحة " + page + " · اكتمل " + completedParts + " من " + totalParts + " جزء");
      try {
        if (quotaError) throw quotaError;
        const input = "— الصفحة " + page + " —\n" + part;
        const result = await medStepAICallAssistant(prompt, input, subject, {
          signal: options.signal, timing: options.timing, timeoutMs: 90000, readingFormat: true
        });
        if (!result.endsWith(endMarker) || result.slice(0, -endMarker.length).trim().length < Math.min(25, part.trim().length)) {
          throw new Error("وصلت صياغة مقطوعة لهذا الجزء.");
        }
        rewritten.push(result.slice(0, -endMarker.length).trim()
          .replace(/^(?:—\s*الصفحة[^\n]*—|\[\[page:\d+\]\])\s*$/gm, ""));
        completedParts++;
      } catch (error) {
        if (options.signal?.aborted) throw error;
        if (medStepAIIsQuotaError(error)) quotaError = error;
        pageFailed = true;
        rewritten.push("تنبيه: تعذّرت إعادة صياغة هذا الجزء. يُعرض أدناه النص المستخرج من الملف.\n\n" + part);
      }
    }
    (pageFailed ? failedPages : processedPages).push(page);
    sections.push("[[page:" + page + "]]\n\n" + rewritten.join("\n\n"));
  }
  if (quotaError) medStepAIStartQuotaCooldown();
  return {
    text: sections.join("\n\n"),
    processedPages, failedPages, totalParts, completedParts
  };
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
    Array.from(String(value || "").matchAll(/(?:—|متابعة) الصفحة\s+(\d+)\s+—/gu), match => Number(match[1]))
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
    if (stage.task === "rewrite" && executionCoverage.requestedPages.length && options.fullPageContext) {
      const rewritten = await medStepAIRewriteLecturePages(stage.directive || question, context, subject, options);
      const partial = Boolean(rewritten.failedPages.length);
      const report = partial
        ? "تنبيه: بقي نص مستخرج في الصفحات " + rewritten.failedPages.join("، ") + " لأن إعادة صياغة بعض أجزائها لم تكتمل.\n\n"
        : "";
      sections.push("## " + stage.label + "\n\n" + report + rewritten.text);
      executionCoverage.totalParts += rewritten.totalParts;
      executionCoverage.completedParts += rewritten.completedParts;
      executionCoverage.failedParts += rewritten.totalParts - rewritten.completedParts;
      rewritten.processedPages.forEach(page => processedPageSet.add(page));
      rewritten.failedPages.forEach(page => failedPageSet.add(page));
      continue;
    }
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
      "في المعلومات الطبية، تجنب الأحكام المطلقة والتعميمات غير المدعومة، وميّز بين الحقائق العلمية وتفاصيل البروتوكول أو اختلاف المراجع. احتفظ بالاسم العلمي الإنجليزي كما يظهر في المصدر، ولا تخمن تصحيح اسم أو رمز مشوه؛ أشر إلى عدم وضوحه. لا تستنبط معلومات من الصور غير المقروءة.",
      "أعد محتوى هذه المهمة فقط، دون مقدمة أو خاتمة أو عناوين لأقسام أخرى. لا تذكر أنك تنفذ مراحل."
    ].filter(Boolean).join("\n\n");

    try {
      // Keep each UTF-8 request comfortably below the Worker body limit.
      // Long Arabic contexts are split by bytes, not JavaScript character count.
      const contextParts = window.MedStepAIEngine?.splitLectureContextByPages
        ? window.MedStepAIEngine.splitLectureContextByPages(context, 8500)
        : medStepAISplitTextByUtf8Bytes(context, 8500);
      let result;
      executionCoverage.totalParts += Math.max(1, contextParts.length);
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
          "» بعد محاولتين. احتفظت نَوَى بنتائج المراحل المكتملة.\n\n" +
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
    complete: sections.length === stages.length && executionCoverage.failedParts === 0,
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
// Keep successful lecture-summary chunks in this browser so a later attempt
// can resume without paying the inference cost for already completed parts.
const MEDSTEP_SUMMARY_CACHE_KEY = "medstep_summary_chunk_cache_v3";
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

// Use whole snippets from the source when inference is unavailable. Spread the
// selection across the page so a long introduction does not hide later topics.

function medStepAIExtractSummaryPoints(source, limit = 4) {
  const candidates = String(source || "").split(/\r?\n/u)
    .filter(line => !/^\s*(?:#{1,6}\s|\[\[|—\s*الصفحة|(?:ملاحظة|تنبيه|مخطط)\s*:|\|)/u.test(line))
    .flatMap(line => line.split(/(?<=[.!؟])\s+/u))
    .map(line => line.trim().replace(/^(?:[-*•▪]+\s+|\d+[.)]\s+)/u, ""))
    .filter(line => {
      const letters = line.match(/\p{L}/gu)?.length || 0;
      return letters >= 8 && (line.length >= 24 || line.split(/\s+/u).length >= 4);
    });
  const distinct = [...new Set(candidates)];
  const count = Math.min(distinct.length, limit);
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor(index * distinct.length / count);
    const end = Math.floor((index + 1) * distinct.length / count);
    const group = distinct.slice(start, end);
    return group.reduce((best, line) => {
      const score = value => Math.min(value.length, 220) -
        (value.match(/\uFFFD/g)?.length || 0) * 90 - Math.max(0, value.length - 380);
      return score(line) > score(best) ? line : best;
    });
  });
}

// Stable evidence passages are derived from the exact indexed source, never
// from a model's reconstruction. All text (including tables) remains attached
// to its PDF page. The audit may map several passages to one rewritten block.
// A study view only. Original page records remain intact for exact quotations.
function medStepStudyText(raw) {
  const brand=/^(?:جامعة\s+(?:إدلب|ادلب|دمشق|حلب|[\p{L}]+(?: [\p{L}]+)?)|كلية (?:الطب|الصيدلة|العلوم|الهندسة|طب الأسنان)(?: البشري)?|(?:إعداد|اعداد|تدقيق|تنسيق|تفريغ|إشراف|اشراف)\s*[:：-]?\s*(?:فريق|د\.|الدكتور|الطالب|الطالبة|الدكتورة|مكتب)[\p{L} .:ـ-]{0,55}|(?:شعار (?:جامعة|مكتبة|فريق)|فريق (?:التفريغ|الطباعة|المحاضرات)|مكتبة [\p{L}]+ للطباعة|الدكتور(?:ة)?\s*[:：]|د\.)[\p{L} .:ـ-]{0,45}|(?:علامة مائية|watermark|شعار الجامعة|جميع الحقوق محفوظة|university of idlib|idlib university)\s*[:：-]?.{0,35}|(?:https?:\/\/)?(?:t\.me|telegram\.me|wa\.me)\/\S+)$/iu;
  return String(raw||"").normalize("NFC").replace(/[\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,"")
    .replace(/\[(?:علامة مائية|watermark|شعار الجامعة)\s*[:：][^\]\n]{1,80}\]/giu," ")
    .split(/\r?\n/u).map(line=>{
      const clean=line.replace(/^#{1,6}\s*/u,"").replace(/[\u200b-\u200f\u0640\u064b-\u065f]/gu,"").replace(/^[#>*•\s«]+|[»*\s]+$/gu,"").trim();
      if(brand.test(clean)||/^هذا العمل جهد طلابي تطوعي.{0,300}مسؤوليتها الأكاديمية.{0,35}$/u.test(clean))return "";
      return line.replace(/^(?:(?:جامعة إدلب|جامعة ادلب|كلية الطب البشري|إعداد فريق التفريغ)\s*[،|–—-]\s*)+/u,"");
    }).join("\n").replace(/\n{3,}/g,"\n\n").trim();
}
function medStepAINonStudyTextPage(raw) {
  const normalized=String(raw||"").normalize("NFKC").replace(/[\u200b-\u200f\u0640\u064b-\u065f]/gu,"")
    .replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/[:：،.!؟]/g," ")
    .replace(/\s+/g," ").trim();
  // Exact administrative forms, not a general keyword test: a scientific
  // page mentioning a university, a barcode or a note must remain available.
  if(!/(?:دون ملاحظاتك|اضف بار\s*كو\s*د قناه دفعتكم)/u.test(normalized))return false;
  const cleaned=medStepStudyText(String(raw||"").normalize("NFKC").split(/\r?\n/u).filter(line=>!/^\s*د\.[^\n]{1,45}$/u.test(line)).join("\n")).normalize("NFKC")
    .replace(/[\u200b-\u200f\u0640\u064b-\u065f]/gu,"")
    .replace(/[أإآ]/g,"ا").replace(/ة/g,"ه").replace(/[:：،.!؟]/g," ")
    .replace(/\s+/g," ").trim()
    .replace(/(?:دون ملاحظاتك|اضف بار\s*كو\s*د قناه دفعتكم)/gu," ")
    .replace(/[\s\p{N}\p{P}\p{S}]+/gu,"");
  return cleaned.length===0;
}
function medStepStudyPages(pages){
  return pages.map(page=>({...page,text:medStepStudyText(page.text)})).filter(page=>page.text);
}

// Read-only study overlay: use a completed background OCR draft only where
// the indexed PDF has no usable text, and only when the exact PDF digest matches.
function medStepAISummaryNeedsRecoveredText(page) {
  if(page?.imageOnly||medStepAINonStudyTextPage(page?.text))return false;
  const text=medStepStudyText(page?.text);
  const damage=(text.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/gu)||[]).length;
  const letters=(text.match(/\p{L}/gu)||[]).length;
  return text.includes("[موضع غير مقروء]")||letters<12||(damage>0&&(letters<40||damage>20||damage/Math.max(1,text.length)>.025));
}
function medStepAISummaryRecoveredPages(full,rows) {
  if(full?.manuallyReviewed||!/^[a-f0-9]{64}$/u.test(full?.sourceDigest||""))return full.pages;
  const recovered=new Map((rows||[]).filter(row=>row.state==="done"&&row.pdfDigest===full.sourceDigest&&
    ["complete","partial"].includes(row.result?.status)&&typeof row.result?.text==="string"&&
    !medStepAISummaryNeedsRecoveredText({text:row.result.text})&&!medStepAINonStudyTextPage(row.result.text))
    .map(row=>[row.page,row]));
  return full.pages.map(page=>{
    if(!medStepAISummaryNeedsRecoveredText(page)||!recovered.has(page.pageNumber))return page;
    const row=recovered.get(page.pageNumber),candidate=row.result.text;
    const text=typeof window!=="undefined"&&window.MedStepAIEngine?.chooseRecoveredText?
      window.MedStepAIEngine.chooseRecoveredText(page.text,row):
      String(page.text||"").trim()?page.text:candidate;
    return text!==page.text?{...page,text,extractionUncertain:true,recoveredDraft:true}:page;
  });
}
function medStepAIEvidencePassages(value) {
  const text = String(value || "").trim();
  if (!text) return [];
  const pieces = text.split(/\n+|(?<=[.!؟؛])\s+(?=\p{L})/u).map(part => part.trim()).filter(Boolean);
  const blocks = [];
  for (const piece of pieces) {
    const previous = blocks.at(-1);
    if (previous && previous.length + piece.length < 360) blocks[blocks.length - 1] += "\n" + piece;
    else blocks.push(piece);
  }
  return blocks.map((source, index) => ({ id: index + 1, source }));
}
function medStepAIFormatEvidenceSource(chunk) {
  return "المحاضرة: " + chunk.source.name + "\n" + chunk.units.map(unit =>
    "— الصفحة " + unit.pageNumber + " —\n" + medStepAIEvidencePassages(unit.sourceText)
      .map(passage => "[دليل " + passage.id + "] " + passage.source).join("\n")).join("\n\n");
}
// A visual RTL percentage can have its sign before the number. Only
// normalize unambiguous prefixes, never a sign following another value.
function medStepAIPercentOrder(value) {
  return String(value || "").replace(/(?<![\p{N}.,٫])([%٪])([+-]?[0-9٠-٩۰-۹]+(?:[.٫][0-9٠-٩۰-۹]+)?)(?![\p{N}]|[.٫]\p{N})/gu,"$2$1");
}
function medStepAIEvidenceTokens(value) {
  return new Set(String(value || "").normalize("NFKC").toLowerCase().replace(/ی/g,"ي").replace(/ھ/g,"ه")
    .replace(/[أإآٱ]/g, "ا").replace(/[\u064b-\u065fـ]/g, "").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .split(/[^\p{L}\p{N}]+/u).map(term => term.replace(/^(?:[وف]?ال)(?=.{3,})/u, ""))
    .filter(term => term.length >= 3 && !/^(?:هذه|هذا|تلك|ذلك|التي|الذي|هناك|عند|على|الى|الى|معنى|المصدر|صفحه|النص|اساسي|تعريف|تفصيل|للحفظ|تنبيه|مخطط|استثناء|منها|ومن|وهي|يكون|يمكن|حيث)$/u.test(term)));
}
function medStepAIEvidenceMeasurements(value) {
  const normalized = medStepAIPercentOrder(value).normalize("NFKC")
    .replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) >= 0x6f0 ? d.charCodeAt(0) - 0x6f0 : d.charCodeAt(0) - 0x660))
    .replace(/٫/g, ".").replace(/٪/g, "%").replace(/−/g, "-").toLowerCase();
  const matches = normalized.matchAll(/([+-]?\d+(?:\.\d+)?)\s*(%|mmhg|cmh2o|mmol\/l|mg\/dl|ml|µg|μg|kg|hz|cm|mm|مل|سم|كغ|درجة)(?![\p{L}\p{N}])/gu);
  return new Set([...matches].map(match => match[1] + ({ "مل": "ml", "سم": "cm", "كغ": "kg", "μg": "µg" }[match[2]] || match[2])));
}
function medStepAICheckEvidence(unit, answer) {
  const passages = medStepAIEvidencePassages(unit.sourceText);
  const covered = new Set();
  const measurementsByPassage = new Map();
  const output = [];
  let block = [];
  const marker = /^\[\[evidence:([1-9]\d*(?:,[1-9]\d*)*)\]\]$/u;
  for (const line of String(answer || "").split(/\r?\n/u)) {
    const normalizedLine = line.trim().replace(/^\[\[evidence:\s*([0-9٠-٩۰-۹,، \t]+)\s*\]\]$/iu, (_, ids) =>
      "[[evidence:" + ids.replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) >= 0x6f0 ? d.charCodeAt(0) - 0x6f0 : d.charCodeAt(0) - 0x660)).replace(/،/g, ",").replace(/[ \t]/g, "") + "]]");
    const ids = normalizedLine.match(marker);
    if (!ids) {
      if (/\[\[evidence:/iu.test(line)) return null;
      block.push(line);
      continue;
    }
    const prose = block.join("\n").trim();
    block = [];
    if (!/\p{L}/u.test(prose)) return null;
    const refs = ids[1].split(",").map(Number);
    if (new Set(refs).size !== refs.length || refs.length > 4) return null;
    const words = medStepAIEvidenceTokens(prose);
    const outputValues = medStepAIEvidenceMeasurements(prose);
    const supportedValues = new Set(refs.flatMap(id => [...medStepAIEvidenceMeasurements(passages[id - 1]?.source)]));
    if ([...outputValues].some(value => !supportedValues.has(value))) return null;
    for (const id of refs) {
      const passage = passages[id - 1];
      if (!passage) return null;
      const terms = medStepAIEvidenceTokens(passage.source);
      // Require a recognizable source term in the mapped rewritten block.
      // This is a conservative linkage check, not proof of scientific truth.
      if (terms.size && ![...terms].some(term => words.has(term))) return null;
      covered.add(id);
      const measurements = measurementsByPassage.get(id) || new Set();
      for (const value of outputValues) measurements.add(value);
      measurementsByPassage.set(id, measurements);
    }
    output.push(prose);
  }
  if (block.some(line => line.trim()) || covered.size !== passages.length || !output.length) return null;
  if (passages.some(passage => [...medStepAIEvidenceMeasurements(passage.source)].some(value => !measurementsByPassage.get(passage.id)?.has(value)))) return null;
  return { text: output.join("\n\n"), covered: covered.size, total: passages.length };
}

async function medStepAIGenerateFullLectureAnswer(question, sources, subject, timing, isCurrent, signal, { memorize = false, outputPages = null, requireEvidence = false, explain = false, economy = false } = {}) {
  economy=Boolean(economy&&!memorize&&!explain);
  requireEvidence = Boolean(requireEvidence && !memorize && !economy);
  const stillCurrent = () => !signal?.aborted && (typeof isCurrent !== "function" || isCurrent());
  const ensureCurrent = () => {
    if (!stillCurrent()) throw new DOMException("تم إلغاء التلخيص بعد تغيير المحادثة.", "AbortError");
  };
  // A single damaged glyph in a long page must not erase readable material.
  // Retain the readable portion strictly as uncertain; never reconstruct the
  // broken word or silently promote that page to complete coverage.
  const damagedGlyph = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/gu;
  sources = sources.map(source => {
    const pages = [], unusable = [], nonStudyPages = [];
    const visualPages = new Set(source.imageOnlyPages || []);
    for (const page of source.pages) {
      if (page.imageOnly && !String(page.text || "").trim()) { visualPages.add(page.pageNumber); continue; }
      const original = medStepStudyText(page.text);
      if(economy&&medStepAINonStudyTextPage(page.text)){nonStudyPages.push(page.pageNumber);continue;}
      if(!original && String(page.text||"").trim()){unusable.push(page.pageNumber);continue;}
      const damaged = original.match(damagedGlyph)?.length || 0;
      const readable = original.replace(damagedGlyph, "");
      const letters = readable.match(/\p{L}/gu)?.length || 0;
      // Only salvage isolated damage. Near-empty and badly corrupted pages
      // remain explicit gaps instead of being presented as complete.
      if (!original || !letters || (damaged && (letters < 40 || damaged > 20 || damaged / original.length > .025))) {
        unusable.push(page.pageNumber);
        continue;
      }
      pages.push({
        ...page,
        text: damaged ? original.replace(damagedGlyph, " [موضع غير مقروء] ") : original,
        extractionUncertain: Boolean(page.extractionUncertain || damaged),
        partialReadable: Boolean((page.extractionUncertain || damaged) && letters >= 40)
      });
    }
    return { ...source, pages, nonStudyPages, imageOnlyPages: [...visualPages], emptyPages: Array.from(new Set([...(source.emptyPages || []), ...unusable])).filter(page => !visualPages.has(page)&&!nonStudyPages.includes(page)) };
  });
  if (!economy && !memorize && typeof medStepAIReadOrganization === "function") {
    await Promise.all(sources.map(async source => {
      const records = await medStepAIReadOrganization(source.lectureId, source.indexedAt);
      source.preparedDrafts = new Map(records.map(record => [record.signature, record.draft]));
    }));
    ensureCurrent();
  }
  const chunks = sources.flatMap(source => medStepAIBuildLectureSummaryChunks(source, source.pages, economy ? 8000 : explain ? 1900 : 3400, economy ? 4 : explain ? 1 : 2)
    .map(chunk => ({ ...chunk, source })));
  if (!chunks.length) throw new Error("لم أجد نصًا دراسيًا صالحًا بعد استبعاد الترويسات والشعارات. راجع الصفحة الأصلية أو جرّب صفحة أخرى.");

  const pageCount = sources.reduce((sum, source) => sum + (Number(source.pageCount) || 0), 0);
  const textPageCount = sources.reduce((sum, source) => sum + source.pages.length, 0);
  const imageOnlyPageCount = sources.reduce((sum, source) => sum + source.imageOnlyPages.length, 0);
  const nonStudyPageCount=sources.reduce((sum,source)=>sum+source.nonStudyPages.length,0);
  const studyPageCount = pageCount - imageOnlyPageCount - nonStudyPageCount;
  const missingPages = sources.filter(source => source.emptyPages?.length);
  const requestedLength = /(?:الى|بحدود|حوالي)\s*(\d{1,3})\s*(?:صفحه|صفحات)/u.exec(medStepAINormalizeTaskText(question));
  const requestedPages = outputPages || (requestedLength ? Math.max(1, Math.min(100, Number(requestedLength[1]))) : null);
  const totalChars = chunks.reduce((sum, chunk) => sum + chunk.text.length, 0);
  const endMarker = "[[MEDSTEP_END]]";
  const sections = [];
  // Page identity comes from the indexed PDF. A response can omit a page or
  // finish early, so accept each identifiable page and fill only the gaps.
  const parseSections = (answer, pages, requireAudit = false, units = []) => {
    const results = new Map();
    const normalized = String(answer || "").trim().replace(/^```(?:markdown|md|text)?[ \t]*\r?\n/i, "").replace(/\n```[ \t]*$/, "").trim()
      .replace(/^\s*\[\[(page|verified):[ \t]*([0-9٠-٩۰-۹]+)[ \t]*\]\][ \t]*$/gim, (_, kind, digits) =>
        "[[" + kind.toLowerCase() + ":" + digits.replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) >= 0x6f0 ? d.charCodeAt(0) - 0x6f0 : d.charCodeAt(0) - 0x660)) + "]]");
    if (!normalized.endsWith(endMarker)) return results;
    const body = normalized.slice(0, -endMarker.length).trim();
    const tags = Array.from(body.matchAll(/^\[\[page:(\d+)\]\]\s*$/gm));
    for (const [index, tag] of tags.entries()) {
      const page = Number(tag[1]);
      if (tags.filter(other => Number(other[1]) === page).length !== 1) continue;
      let text = body.slice(tag.index + tag[0].length, tags[index + 1]?.index).trim();
      if (requireAudit) {
        const audit = text.match(/(?:^|\n)\[\[verified:(\d+)\]\]\s*$/u);
        if (!audit || Number(audit[1]) !== page) continue;
        text = text.slice(0, audit.index).trim();
        if (requireEvidence) {
          const unit = units.find(item => item.pageNumber === page);
          const checked = unit && medStepAICheckEvidence(unit, text);
          if (!checked) continue;
          text = checked.text;
        }
      } else {
        text = text.replace(/(?:^|\n)\[\[verified:\d+\]\]\s*$/u, "").trim();
      }
      text = text.replace(/\[\[evidence:[^\n]*?\]\]/gi, "").trim();
      if (pages.includes(page) && /\p{L}/u.test(text) && !results.has(page)) results.set(page, text);
    }
    return results;
  };
  const gaps = new Map();
  const provisional = new Map();
  const problems = new Set();
  const quotaScope=economy?"compact-summary":"";
  let quotaUntil=medStepAIQuotaUntil(quotaScope);
  let quotaBlocked = Boolean(quotaUntil);
  const clean = value => medStepAINormalizeTaskText(value).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  function usable(unit, text) {
    if (!text || /(?:لا توجد (?:معلومات|مادة) (?:علمية|دراسية)|لا يمكن (?:قراءة|تلخيص)|صفحة غير مقروءة)/u.test(text) || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/u.test(text)) return false;
    const body = text.replace(/^#{1,6}[^\n]*$/gm, "").trim();
    if (!/\p{L}/u.test(body)) return false;
    const source = clean(unit.sourceText);
    const prose = clean(body.replace(/^(?:أساسي|تعريف|للحفظ|تنبيه|مخطط|تفصيل|استثناء)\s*:/gm, ""));
    if (!memorize && prose.length >= 65 && source.includes(prose)) return false;
    const lines = body.split("\n").map(line => clean(line.replace(/^[-*•\s]*(?:أساسي|تعريف|للحفظ|تنبيه|مخطط|تفصيل|استثناء)\s*:/u, ""))).filter(line => line.length >= 45);
    if (!memorize && lines.length >= 2 && lines.every(line => source.includes(line))) return false;
    if (memorize) return true;
    // A model may prepend an original sentence to otherwise copied paragraphs.
    // Detect substantial verbatim overlap across line breaks and punctuation,
    // while allowing unavoidable names, definitions and short technical terms.
    const sourceWords = source.split(/\s+/u).filter(Boolean);
    const outputWords = prose.split(/\s+/u).filter(Boolean);
    const windowSize = 8;
    if (outputWords.length >= 16 && sourceWords.length >= windowSize) {
      const phrases = new Set();
      for (let i = 0; i <= sourceWords.length - windowSize; i++) phrases.add(sourceWords.slice(i, i + windowSize).join(" "));
      const copiedPositions = new Set();
      for (let i = 0; i <= outputWords.length - windowSize; i++) {
        if (phrases.has(outputWords.slice(i, i + windowSize).join(" "))) {
          for (let j = i; j < i + windowSize; j++) copiedPositions.add(j);
        }
      }
      if (copiedPositions.size >= 16 && copiedPositions.size / outputWords.length >= .7) return false;
    }
    // Preserve scientifically meaningful numeric tokens, not bullets or
    // page numbers. Arabic digits and typographic minus signs are equivalent.
    const values = (raw, all = false) => {
      const normalized = medStepAIPercentOrder(raw).normalize("NFKC")
        .replace(/[٠-٩۰-۹]/g, d => String(d.charCodeAt(0) >= 0x6f0 ? d.charCodeAt(0) - 0x6f0 : d.charCodeAt(0) - 0x660))
        .replace(/٫/g, ".").replace(/٪/g, "%").replace(/−/g, "-")
        .replace(/^\s*(?:[-*]\s*)?\d+[.)]\s+/gm, "");
      const matches = normalized.matchAll(/((?:(?<![\d.])[+-])?\d+(?:\.\d+)?)(?!\d|\.\d)(?:\s*(%|mmHg|cmH2O|mmol(?:\/L)?|mg(?:\/dL)?|mL|µg|μg|kg|Hz|cm|mm|ml|مل(?:م)?|مليمتر|سم|كغ|درجة(?:\s*مئوية)?|وحدة|غرام)(?![\p{L}\p{N}]))?/giu);
      const result = new Set();
      for (const [, number, unit] of matches) {
        if (all || number.includes(".") || unit) result.add(number + (unit === "%" ? "%" : ""));
      }
      return result;
    };
    const expected = values(unit.sourceText), actual = values(text);
    // A glued or garbled unit may be recognized only after rewriting. Accept
    // the same source number when the output restores spacing; never accept a
    // changed sign, decimal, or an invented percentage/measurement.
    const allSourceValues = values(unit.sourceText, true);
    if(economy) {
      const sourceTerms=medStepAIEvidenceTokens(unit.sourceText), outputTerms=medStepAIEvidenceTokens(body);
      const linked=[...outputTerms].filter(term=>sourceTerms.has(term)).length;
      return linked>=Math.min(2,sourceTerms.size) && sourceTerms.size>0 &&
        [...actual].every(n=>allSourceValues.has(n)) &&
        [...medStepAIEvidenceMeasurements(body)].every(value=>medStepAIEvidenceMeasurements(unit.sourceText).has(value));
    }
    return [...expected].every(n => actual.has(n)) && [...actual].every(n => allSourceValues.has(n));
  }
  let aiAvailable = !quotaBlocked;
  let shortLimit=false;
  const compactDeadline=Date.now()+105000;
  const compactBudget=()=>compactDeadline-Date.now();

  const cacheScope = typeof medStepAIStudentUid === "string" ? medStepAIStudentUid : "";
  const unitCacheKey = (source, unit) => "page:" + medStepAISummaryCacheHash(JSON.stringify({
    v: 14, explain, evidence: requireEvidence, account: cacheScope, name: source.name, subject: source.subject || subject,
    page: unit.pageNumber, text: unit.sourceText, question, memorize, outputPages
  }));
  function oneUnitChunk(source, unit) {
    return { source, units: [unit], pages: [unit.pageNumber], text: "المحاضرة: " + source.name + "\n" + unit.text };
  }

  async function compactChunk(chunk, retry=false) {
    // Keep the original v1 checkpoint compatible. New v2 keys omit only the
    // index revision: exact page text, request, account and lecture still bind
    // the draft, so repairing another OCR page never invalidates this one.
    const key=(unit,legacy=false)=>"compact:"+medStepAISummaryCacheHash(JSON.stringify(legacy?{
      v:1,account:cacheScope,lecture:chunk.source.lectureId||chunk.source.name,revision:chunk.source.indexedAt||"",
      page:unit.pageNumber,text:unit.sourceText,question,outputPages
    }:{
      v:2,account:cacheScope,lecture:chunk.source.lectureId||chunk.source.name,
      page:unit.pageNumber,text:unit.sourceText,question,outputPages
    }));
    const found=new Map(), remaining=[];
    for(const unit of chunk.units) {
      const current=medStepAIGetCachedSummaryChunk(key(unit));
      const cached=usable(unit,current)?current:medStepAIGetCachedSummaryChunk(key(unit,true));
      if(usable(unit,cached)){
        found.set(unit.pageNumber,{page:unit.pageNumber,text:cached,verified:false,locallyChecked:true});
        if(!current)medStepAISaveSummaryChunk(key(unit),cached);
      }else remaining.push(unit);
    }
    let serviceFailed=false;
    if(remaining.length&&aiAvailable&&compactBudget()>=15000) {
      const context="المحاضرة: "+chunk.source.name+"\n"+remaining.map(unit=>medStepAIPercentOrder(unit.text)).join("\n\n");
      const prompt=[
        "تلخيص دراسي موجز للمقاطع المحددة: اعتمد على محتوى الصفحات فقط. استخلص المفاهيم العلمية والعلاقات والتعاريف والشروط والأرقام المهمة بأسلوبك، مع حذف التكرار والإدارة والشعارات والعلامات المائية. لا تضف معرفة خارجية ولا تخمّن المواضع المشوهة.",
        "لكل صفحة متاحة ابدأ بسطر مستقل [[page:N]] ثم عنوان ### باسم الموضوع و2–4 نقاط مركزة. استخدم «تعريف:»، «أساسي:»، «للحفظ:» أو «مخطط:» عند الاقتضاء فقط. اربط السبب والنتيجة فقط إذا وردا في المصدر. اختصر دون نسخ. لا تحقق أو تدّعي اعتماد النص.",
        "غطِّ كل صفحة من: "+remaining.map(unit=>unit.pageNumber).join("، ")+". اختم بسطر مستقل [[MEDSTEP_END]]. لا تضع نصًا خارج الوسوم.",
        retry?"استكمل الصفحات المحددة فقط. أعد كتابة الأفكار المقروءة في نقاط قصيرة. إذا كان الرقم أو الوحدة مشوهين فلا تخمّن القيمة أو تصلحها، واتركها خارج الملخص.":" ",
        requestedPages?"احترم حجم الملخص المطلوب تقريبًا؛ اجعل هذا الجزء متناسبًا مع حجم نصه.":"",
        "طلب الطالب: "+medStepAITruncateUtf8Bytes(question,500)
      ].filter(Boolean).join("\n");
      try {
        const answer=await medStepAICallAssistant(prompt + "\n\nتنسيق العرض: اجمع المفاهيم المتصلة تحت عناوين موضوعية محددة ومتسقة عبر الصفحات، حتى عندما يمتد الموضوع لعدة صفحات. إذا تضمنت الصفحة عدة مواضيع مستقلة فاستخدم عنوان ### لكل موضوع، و#### لعناوينه الفرعية. لا تستخدم عنوان الصفحة أو رقمها كعنوان علمي؛ أبقِ وسوم الصفحات والأدلة المطلوبة للتحقق فقط. استخدم الأرقام 0–9 في النص، وفقرات قصيرة، ومصطلحات علمية عربية وإنجليزية عندما يسندها النص، وخطًا عريضًا للكلمات المهمة فقط. لا تحول الرد إلى اقتباسات أو تكرر المعلومة نفسها. استخدم جدول Markdown للمقارنات الصريحة، ومخطط: للتسلسل الصريح فقط.",context,chunk.source.subject||subject,{timing,signal,timeoutMs:Math.min(30000,compactBudget()),maxAttempts:1,readingFormat:false});
        ensureCurrent();
        const parsed=parseSections(answer,remaining.map(unit=>unit.pageNumber));
        for(const unit of remaining){
          const text=parsed.get(unit.pageNumber);
          if(!usable(unit,text))continue;
          found.set(unit.pageNumber,{page:unit.pageNumber,text,verified:false,locallyChecked:true});
          medStepAISaveSummaryChunk(key(unit),text);
        }
        if(remaining.some(unit=>!found.has(unit.pageNumber)))problems.add("format");
      }catch(error){
        ensureCurrent();
        if(medStepAIIsQuotaError(error)){
          shortLimit=error?.aiCode==="rate_limit"&&Number(error.retryMs)>0;
          quotaUntil=medStepAIStartQuotaCooldown(error,quotaScope);
          quotaBlocked=true;aiAvailable=false;
        }else if([401,403].includes(error?.status)||error?.aiCode==="account_verification_unavailable"){
          problems.add("auth");aiAvailable=false;
        }else if(error?.aiCode==="summary_format"){
          problems.add("format"); // batch-specific, never disable the following pages
        }else{
          serviceFailed=true;problems.add("generation");
          if(error?.name==="TimeoutError"||/timeout/i.test(String(error?.message||"")))problems.add("timeout");
        }
      }
    }else if(remaining.length&&compactBudget()<15000)problems.add("deadline");
    return {source:chunk.source,parts:chunk.units.flatMap(unit=>found.has(unit.pageNumber)?[found.get(unit.pageNumber)]:[]),
      missing:remaining.filter(unit=>!found.has(unit.pageNumber)),serviceFailed};
  }

  async function summarizeChunk(chunk, retry = false, fineRetry = false) {

    const lectureSubject = chunk.source.subject || subject;
    const sourceConfirmed = unit => !chunk.source.staleExtraction &&
      !chunk.source.pages.find(item => item.pageNumber === unit.pageNumber)?.extractionUncertain;
    const cached = chunk.units.map(unit => ({ unit, text: sourceConfirmed(unit) ? medStepAIGetCachedSummaryChunk(unitCacheKey(chunk.source, unit)) : "" }));
    const remaining = cached.filter(item => !usable(item.unit, item.text));
    if (remaining.length < cached.length) {
      // Every accepted segment is checkpointed separately. If one page in a
      // two-page request failed, never regenerate its successful neighbour.
      const parts = [];
      for (const item of cached) {
        if (usable(item.unit, item.text)) parts.push({page: item.unit.pageNumber, text: item.text, verified: true});
        else parts.push(...(await summarizeChunk(oneUnitChunk(chunk.source, item.unit), retry, fineRetry)).parts);
      }
      return { source: chunk.source, parts, serviceFailed: false };
    }
    const prompt = [
      "استخلص المفاهيم ونظّمها حسب الموضوع واربط الأفكار المتصلة. استبعد العلامات المائية وشعارات الجامعات والمكاتب وفرق التفريغ وأسماء المحاضرين والترويسات وإخلاء المسؤولية والإعلانات، واحتفظ بالأسماء المرتبطة بمفهوم علمي. لا تنقل النص حرفيًا.",
      "نفّذ طلب الطالب باستخدام نص المحاضرة المرفق فقط. اكتب لكل صفحة أهم أفكارها وتعريفاتها والأسباب والنتائج والتفاصيل اللازمة للمذاكرة، مع المصطلحات العلمية والأرقام والشروط المهمة. حافظ على ترتيب المصدر؛ عند ظهور [موضع غير مقروء] اترك الجزء المفقود دون تخمين ولخّص المعنى المقروء فقط. إن وجدت كلمات عربية ملتصقة بسبب PDF فافصلها إذا كان معناها واضحًا دون تخمين أي حقيقة أو رمز.",
      "لكل صفحة متاحة ابدأ بسطر مستقل بالصيغة [[page:N]] حيث N رقمها في النص، ثم عنوان موضوعي بصيغة ### وفقرة أو نقاط قصيرة. لا تكرر المقدمة أو الخلاصة لكل صفحة. بعد آخر صفحة اختم بسطر مستقل " + endMarker + ".",
      !memorize ? "أعد بناء المعنى بأسلوبك، لا تنسخ جملاً ولا تكتفِ بالعناوين. اختصر التكرار فقط. راجع كل فقرة وجدول قبل الإنهاء واحفظ كل فكرة مستقلة والنفي والاستثناءات والقيم والوحدات. اكتب الفكرة المركزية بسطر «أساسي:» ثم نقاط قصيرة. استخدم «تعريف:» للمفهوم و«تفصيل:» للتوضيح و«للحفظ:» لقيمة مهمة و«استثناء:» للقيود. مثّل السببية الصريحة بسطر «مخطط: السبب ← الآلية ← النتيجة». لا تفرض تصنيفاً أو علاقة غير موجودة. عند وجود أعمدة موسومة [يمين] و[يسار]، اعتبرها مواضع مرئية لا قائمة واحدة؛ حافظ على عنوان كل عمود وعناصره والنفي في التصنيفات. تجاهل الإعلانات والشعارات. لا تخمّن محتوى صورة غير موصوفة." : "",
      retry ? "أعد صياغة هذا الجزء وحده بدقة. استوعب كل معلومة؛ حافظ على الأرقام والإشارات والوحدات كما وردت. اكتب وسم الصفحة والنهاية حرفياً." : "",
      memorize ? "جهّز مفاتيح الحفظ. اختر ١–٣ جمل قصيرة مستقلة لكل صفحة تركز على التعريفات أو الشروط أو الأرقام التي تستحق الحفظ. ابدأ كل جملة بـ «للحفظ:». إذا ذكر النص تسلسلاً واضحاً فاعرضه في سطر «مخطط: خطوة ← خطوة». لا تحول قائمة غير مترابطة إلى علاقة سببية. استخدم **التأكيد** للمصطلح الحاسم فقط." : "",
      explain ? "المطلوب شرح تعليمي لا تلخيص مقتضب: فسّر كل مفهوم ومصطلح وعلاقة واردة في المصدر بلغة واضحة، وبيّن كيف ترتبط الأفكار خطوة بخطوة. اشرح السبب والنتيجة عندما يذكرهما النص ولا تضف حقائق من خارج المحاضرة. تجاهل المقدمة الإدارية والتنبيهات غير الدراسية." : "",
      "الصفحات الموجودة في هذا الجزء: " + chunk.pages.join("، ") + ".",
      requestedPages ? "الحجم التقريبي المطلوب لهذا الجزء " + Math.max(0.2, requestedPages * chunk.text.length / totalChars).toFixed(1) + " صفحة." : "",
      "طلب الطالب: " + medStepAITruncateUtf8Bytes(question, 1350)
    ].filter(Boolean).join("\n\n");
    const cacheKey = medStepAISummaryCacheHash(JSON.stringify({ version: 14, explain, evidence: requireEvidence, account: cacheScope, prompt, subject: lectureSubject, text: chunk.text }));
    let pageAnswers = parseSections(chunk.units.every(sourceConfirmed) ? medStepAIGetCachedSummaryChunk(cacheKey) : "", chunk.pages, !memorize, chunk.units);
    // Drafts remain isolated from verified cache entries. Only the auditor
    // can promote a saved draft, using this exact account and source revision.
    const draftKey = unit => "pending:"+medStepAISummaryCacheHash(JSON.stringify([cacheScope,chunk.source.lectureId,chunk.source.indexedAt,unitCacheKey(chunk.source,unit)]));
    const canResume = requireEvidence && !memorize && Boolean(chunk.source.indexedAt && chunk.source.lectureId);
    const resumed = canResume ? chunk.units.map(unit=>medStepAIGetCachedSummaryChunk(draftKey(unit))) : [];
    const haveDrafts = canResume && chunk.units.every((unit,i)=>usable(unit,resumed[i]));
    let drafts = haveDrafts ? new Map(chunk.units.map((unit,i)=>[unit.pageNumber,resumed[i]])) : new Map();
    if(canResume&&!haveDrafts&&chunk.units.length>1&&chunk.units.some((unit,i)=>usable(unit,resumed[i]))){
      const parts=[];
      for(const unit of chunk.units)parts.push(...(await summarizeChunk(oneUnitChunk(chunk.source,unit),retry,fineRetry)).parts);
      return {source:chunk.source,parts,serviceFailed:false};
    }
    let serviceFailed = false;
    const recordError = (error, phase) => {
      ensureCurrent();
      problems.add(phase);
      if (error?.name === "TimeoutError" || /timeout/i.test(String(error?.message || ""))) problems.add("timeout");
      if (medStepAIIsQuotaError(error)) {
        quotaUntil=medStepAIStartQuotaCooldown(error);
        quotaBlocked = true;
        aiAvailable = false;
      } else if ([401, 403].includes(error?.status) || error?.aiCode === "account_verification_unavailable") {
        problems.add("auth");
        aiAvailable = false;
      }
    };
    if (pageAnswers.size < chunk.pages.length && aiAvailable) {
      let verifiedAnswer = "";
      try {
        const preparedDrafts = !globalThis.window?.MedStepStudentAccess && !memorize && !explain && !requestedPages && !retry && chunk.source.preparedDrafts &&
          typeof medStepAIOrganizationSignature === "function" ? chunk.units.map(unit =>
            chunk.source.preparedDrafts.get(medStepAIOrganizationSignature(unit.pageNumber, unit.sourceText))) : [];
        // Only the draft-generation step is skipped. The second model still
        // checks every fact and number against the unchanged original PDF text.
        const reusable = preparedDrafts.length === chunk.units.length &&
          chunk.units.every((unit, index) => usable(unit, preparedDrafts[index]));
        const answer = haveDrafts || reusable ? chunk.units.map((unit, index) =>
          "[[page:" + unit.pageNumber + "]]\n" + (haveDrafts?resumed[index]:preparedDrafts[index])).join("\n\n") + "\n" + endMarker :
          await medStepAICallAssistant(prompt + "\n\nتنسيق العرض: اجمع المفاهيم المتصلة تحت عناوين موضوعية محددة ومتسقة عبر الصفحات، حتى عندما يمتد الموضوع لعدة صفحات. إذا تضمنت الصفحة عدة مواضيع مستقلة فاستخدم عنوان ### لكل موضوع، و#### لعناوينه الفرعية. لا تستخدم عنوان الصفحة أو رقمها كعنوان علمي؛ أبقِ وسوم الصفحات والأدلة المطلوبة للتحقق فقط. استخدم الأرقام 0–9 في النص، وفقرات قصيرة، ومصطلحات علمية عربية وإنجليزية عندما يسندها النص، وخطًا عريضًا للكلمات المهمة فقط. لا تحول الرد إلى اقتباسات أو تكرر المعلومة نفسها. استخدم جدول Markdown للمقارنات الصريحة، ومخطط: للتسلسل الصريح فقط.", chunk.text, lectureSubject, {
            timing, signal, timeoutMs: 75000, maxAttempts: 1, readingFormat: false
          });
        ensureCurrent();
        drafts = parseSections(answer, chunk.pages);
        if (!drafts.size) problems.add("format");
        if (memorize) {
          pageAnswers = drafts;
          verifiedAnswer = answer;
        } else if (drafts.size) {
          // Preserve locally admissible drafts if the independent audit fails
          // technically. A draft is never a verified result or a shared cache entry.
          const draft = chunk.pages.filter(page => drafts.has(page)).map(page =>
            "[[page:" + page + "]]\n" + drafts.get(page)).join("\n\n");
          const auditContext = "النص الأصلي (المصدر الوحيد للحقائق):\n" + (requireEvidence ? medStepAIFormatEvidenceSource(chunk) : chunk.text) +
            "\n\nمسودة تعليمية غير موثوقة للتحقق والتصحيح:\n" + draft;
          if (medStepAITruncateUtf8Bytes(auditContext, 16000) !== auditContext || auditContext.length > 12000) {
            problems.add("audit");
          } else if (aiAvailable) {
            medStepAISetThinkingState("يراجع المعلومات والتصنيفات مقابل المصدر…");
            const auditPrompt = [
              "مراجعة علمية مستقلة: قارن المسودة بالنص الأصلي صفحة بصفحة. صحّح الأخطاء وأضف الأفكار العلمية الفريدة المحذوفة. احفظ النفي والتصنيفات وعناوين الأعمدة والأسماء والقيم والوحدات والأمثلة والشروط. لا تخمّن النص أو الصور غير المقروءة. لخّص المعلومات المقروءة فقط عند ظهور [موضع غير مقروء].",
              "أعد النص الدراسي المصحح بأسلوبك مع عناوين وبطاقات «أساسي:»، «تعريف:»، «تفصيل:»، «للحفظ:»، «تنبيه:». لكل صفحة ابدأ بسطر [[page:N]] واختتمها بسطر [[verified:N]] فقط إذا طابقت المصدر. عند نقص المصدر لا تضع وسم التحقق. بعد آخر صفحة اختم بسطر [[MEDSTEP_END]]. لا تكتب أي تقرير أو خاتمة خارج الوسوم.",
              requireEvidence ? "كل [دليل N] جزء من المصدر يجب تغطيته. استخدم الأرقام الإنجليزية والفاصلة الإنجليزية في وسوم الأدلة؛ إذا كان الدليل إداريًا بحتًا فتجاهله ولا تحوّله إلى معلومة دراسية. بعد كل فقرة أو مجموعة نقاط أو جدول متصل في الرد اكتب سطرًا مستقلًا [[evidence:1,2]] يشير إلى أرقام الأدلة التي تسند ذلك النص في الصفحة نفسها (أربعة أدلة بحد أقصى لكل كتلة، ويجوز تكرار الدليل). اربط جميع الأدلة بلا استثناء، ولا تربط رقمًا بمعلومة لا يثبتها النص. لا تضع أي نص دراسي بلا سطر أدلة؛ حافظ على عنوان واسم علمي مميز من الدليل عند إعادة الصياغة. أرقام الأدلة تبدأ من 1 في كل صفحة. استخدم الجداول Markdown للمقارنة المتقابلة فقط، ومخطط: خطوة ← خطوة للتسلسل الصريح فقط. اختم الصفحة بوسم verified فقط بعد تغطيتها. لا تنسخ الأدلة حرفيًا." : "",
              explain ? "حافظ على الشرح المفهومي المبسّط ولا تستبدله باختصار مخل؛ صحح محتواه وفق النص فقط." : "",
              requireEvidence ? "أولوية التدقيق: أبقِ وسوم كل صفحة مستقلة. إذا تكررت الفكرة عبر صفحتين فاستخدم لها نفس العنوان والعبارة داخل كل صفحة مع أدلتها، وسيدمجها العرض. لا تحذف دليلاً بسبب التكرار. راجع التغطية قبل الإرسال ولا تضع علامة التدقيق إن عجزت عن التحقق. ضع كل وسم بسطر منفصل بلا تعداد أو خط عريض." : "",
              "راجع الصفحات التالية فقط: " + chunk.pages.join("، "),
              "راعِ طلب الطالب في ترتيب العرض دون إضافة معلومات من خارج المصدر: " + medStepAITruncateUtf8Bytes(question, requireEvidence ? 400 : 1000)
            ].join("\n\n");
            try {
              verifiedAnswer = await medStepAICallAssistant(auditPrompt + "\n\nاستخدم عناوين موضوعية عربية موجزة. اجمع المعلومات في الصفحة نفسها فقط. التزم بمصطلحات النص ولا تستنتج علاقات سببية أو تنشئ سهماً غير وارد فيه.", auditContext, lectureSubject, {
                timing, signal, timeoutMs: 75000, maxAttempts: 1, readingFormat: false
              });
              ensureCurrent();
              pageAnswers = parseSections(verifiedAnswer, chunk.pages, true, chunk.units);
              // If a completed audit corrected a page without certifying it,
              // prefer the corrected text, never resurrect a rejected draft.
              const corrected = parseSections(verifiedAnswer, chunk.pages);
              if (corrected.size || String(verifiedAnswer).trim().endsWith(endMarker)) drafts = corrected;
              if (pageAnswers.size < chunk.pages.length) problems.add("audit");
            } catch (error) {
              recordError(error, "audit");
            }
          }
        }
        if (verifiedAnswer && chunk.units.every(unit => sourceConfirmed(unit) && usable(unit, pageAnswers.get(unit.pageNumber)))) medStepAISaveSummaryChunk(cacheKey, verifiedAnswer);
      } catch (error) {
        recordError(error, "generation");
        serviceFailed = true;
      }
    }

    if(canResume)for(const unit of chunk.units){
      const draft=drafts.get(unit.pageNumber);
      if(usable(unit,draft))medStepAISaveSummaryChunk(draftKey(unit),draft);
      else if(haveDrafts&&!usable(unit,pageAnswers.get(unit.pageNumber)))medStepAISaveSummaryChunk(draftKey(unit),"0");
    }
    const parts = [];
    for (const unit of chunk.units) {
      ensureCurrent();
      const page = unit.pageNumber;
      const text = pageAnswers.get(page);
      if (usable(unit, text)) {
        parts.push({ page, text, verified: true });
        if (sourceConfirmed(unit)) medStepAISaveSummaryChunk(unitCacheKey(chunk.source, unit), text);
      } else if (requireEvidence && !canResume && !retry && aiAvailable && !serviceFailed && usable(unit, drafts.get(page))) {
        // Retry only this unlinked part. If the service still cannot establish
        // coverage, keep a clearly labelled draft, never count it as checked.
        const recovered = await summarizeChunk(oneUnitChunk(chunk.source, unit), true);
        if (recovered.parts.length) parts.push(...recovered.parts);
        else {
          if (!provisional.has(chunk.source)) provisional.set(chunk.source, new Set());
          provisional.get(chunk.source).add(page);
          parts.push({ page, text: drafts.get(page), verified: false });
        }
      } else if (!memorize && (!chunk.source.staleExtraction || explain || canResume) &&
        (!chunk.source.pages.find(item => item.pageNumber === page)?.extractionUncertain ||
          chunk.source.pages.find(item => item.pageNumber === page)?.partialReadable) &&
        usable(unit, drafts.get(page))) {
        if (!provisional.has(chunk.source)) provisional.set(chunk.source, new Set());
        provisional.get(chunk.source).add(page);
        parts.push({ page, text: drafts.get(page), verified: false });
      } else if (!retry && aiAvailable) {
        if (!serviceFailed) problems.add("validation");
        const recovered = await summarizeChunk(oneUnitChunk(chunk.source, unit), true);
        parts.push(...recovered.parts);
        if (recovered.parts.length) serviceFailed = false;
      } else if (retry && !fineRetry && !serviceFailed && aiAvailable && unit.sourceText.length > 1800 && !memorize) {
        // When even the isolated page failed its coverage check, reduce only
        // that page to smaller sections. Never repeat this unboundedly.
        const smaller = medStepAISplitLongText(unit.sourceText, 1300).map(part => ({
          pageNumber: page, sourceText: part.trim(), text: "— الصفحة " + page + " —\n" + part.trim()
        })).filter(part => part.sourceText);
        for (const part of smaller) {
          const recovered = await summarizeChunk(oneUnitChunk(chunk.source, part), true, true);
          parts.push(...recovered.parts);
        }
      } else {
        if (!gaps.has(chunk.source)) gaps.set(chunk.source, new Set());
        gaps.get(chunk.source).add(page);
      }
    }
    return { source: chunk.source, parts, serviceFailed };
  }

  // Keep strict evidence audits independent of compact generation.
  if(!economy){
    let failures=0;
    for(let i=0;i<chunks.length;i+=2){
      ensureCurrent();
      medStepAISetThinkingState((explain?"يشرح الصفحات · ":"يلخّص المحاضرة · ")+i+" من "+chunks.length+" مقطع");
      const batch=await Promise.all(chunks.slice(i,i+2).map(c=>summarizeChunk(c)));
      failures=batch.every(r=>r.serviceFailed)?failures+1:0;
      if(failures>=2)aiAvailable=false;
      sections.push(...batch);
    }
  }else{
    const byUnit=new Map();
    const jobs=chunks.map(c=>({source:c.source,units:c.units}));
    let failures=0,waited=false;
    async function perform(job,repair){
      ensureCurrent();
      let result=await compactChunk(job,repair);
      // A single bounded wait only for an explicit temporary provider delay.
      // Daily limits, expired deadlines and invalid responses never spin.
      const delay=quotaUntil-Date.now();
      if(result.missing.length&&shortLimit&&!waited&&delay>0&&delay+15500<compactBudget()){
        waited=true;
        medStepAISetThinkingState("حُفظ التقدم · استئناف تلقائي بعد "+Math.ceil(delay/1000)+" ثانية");
        await new Promise((resolve,reject)=>{
          const finish=()=>{signal?.removeEventListener("abort",cancel);resolve();};
          const timer=setTimeout(finish,delay+100);
          const cancel=()=>{clearTimeout(timer);reject(new DOMException("تم الإلغاء","AbortError"));};
          signal?.addEventListener("abort",cancel,{once:true});
          if(signal?.aborted)cancel();
        });
        ensureCurrent();
        quotaUntil=medStepAIQuotaUntil(quotaScope);
        quotaBlocked=Boolean(quotaUntil);
        aiAvailable=!quotaBlocked;
        if(aiAvailable)result=await compactChunk(job,repair);
      }
      for(const part of result.parts){
        const unit=job.units.find(u=>u.pageNumber===part.page);
        if(unit)byUnit.set(unit,part);
      }
      failures=result.serviceFailed?failures+1:0;
      if(failures>=2)aiAvailable=false;
    }
    const totalUnits=jobs.reduce((n,x)=>n+x.units.length,0);
    for(const job of jobs){
      medStepAISetThinkingState("يلخّص المحاضرة · "+byUnit.size+" من "+totalUnits+" مقطع");
      await perform(job,false);
    }
    // Pack only gaps. Never combine different lectures or duplicate page IDs.
    const repairs=[];
    for(const {source,units} of jobs)for(const unit of units){
      if(byUnit.has(unit))continue;
      let group=repairs.at(-1);
      if(!group||group.source!==source||group.units.length>=2||group.length+unit.text.length>8000||
         group.units.some(u=>u.pageNumber===unit.pageNumber)){
        group={source,units:[],length:0};repairs.push(group);
      }
      group.units.push(unit);group.length+=unit.text.length+2;
    }
    const limit=Math.min(repairs.length,8,Math.max(2,Math.ceil(jobs.length/2)));
    for(let i=0;i<limit&&aiAvailable&&compactBudget()>=15000;i++){
      medStepAISetThinkingState("يستكمل المقاطع الناقصة · "+(i+1)+" من "+limit);
      await perform(repairs[i],true);
    }
    for(const {source,units} of jobs){
      for(const u of units)if(!byUnit.has(u)){
        if(!gaps.has(source))gaps.set(source,new Set());
        gaps.get(source).add(u.pageNumber);
      }
      sections.push({source,parts:units.map(u=>byUnit.get(u)).filter(Boolean)});
    }
  }
  ensureCurrent();

  const wholePageVerified = (source, page) =>
    !source.staleExtraction && !gaps.get(source)?.has(page) && !provisional.get(source)?.has(page) &&
    !source.pages.find(item => item.pageNumber === page)?.extractionUncertain;
  const eligibleOverview=(source,part)=>economy ? part.locallyChecked&&!gaps.get(source)?.has(part.page) :
    part.verified&&wholePageVerified(source,part.page);
  const overview = [...new Set(sections.flatMap(({ source, parts }) => parts
    .filter(part => eligibleOverview(source,part)).flatMap(part => Array.from(part.text.matchAll(/^#{1,6}\s+(.+)$/gm), match => match[1].replace(/\*\*/g, "").trim()))
    .filter(title => title.length <= 100 && !/^(?:الصفحة|ملخص|خلاصة|أهم النقاط|الفكرة العامة)/u.test(title))))];
  const reviewPool = sections.flatMap(({ source, parts }) => parts.filter(part => eligibleOverview(source,part)).flatMap(part =>
    medStepAIExtractSummaryPoints(part.text, 1).filter(point => point.length <= 380)));
  const reviewPoints = [...new Set(reviewPool)];
  const reviewCount = Math.min(6, reviewPoints.length);
  const review = Array.from({ length: reviewCount }, (_, index) =>
    "- " + reviewPoints[Math.floor(index * reviewPoints.length / reviewCount)]);
  const grouped = [];
  for (const { source, parts } of sections) {
    for (const part of parts) {
      const previous = grouped.at(-1);
      if (previous?.source === source && previous.page === part.page) {
        previous.text += "\n\n" + part.text;
        previous.verified = previous.verified && part.verified;
        previous.locallyChecked=previous.locallyChecked&&part.locallyChecked;
      }
      else grouped.push({ source, ...part });
    }
  }
  const topics = new Map();
  if (!memorize && sources.length === 1) {
    for (const part of grouped) {
      const {page,text}=part;
      if (!eligibleOverview(sources[0],part)) continue;
      const headings = [...text.matchAll(/^#{1,6}\s+(.+?)\s*$/gm)];
      headings.forEach((match, index) => {
        const title = match[1].replace(/\*\*/g, "").trim();
        if (!overview.includes(title)) return;
        const key = medStepAINormalizeTaskText(title).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        const body = text.slice(match.index + match[0].length, headings[index + 1]?.index);
        const points = medStepAIExtractSummaryPoints(body, 3).filter(point => point.length <= 165).slice(0, 2);
        const topic = topics.get(key) ?? { title, pages: new Set(), points: [] };
        topic.pages.add(page);
        if (!topic.points.length) topic.points = points;
        topics.set(key, topic);
      });
    }
  }
  const topicCards = [...topics.values()].slice(0, 16).map(topic => [
    "### " + topic.title,
    topic.points.length > 1 ? topic.points.map(point => "- " + point).join("\n") : topic.points[0],
    "[[refs:" + [...topic.pages].join(",") + "]]"
  ].filter(Boolean).join("\n\n"));
  let currentSource;
  const details = grouped.map(({ source, page, text, verified }) => {
    const title = sources.length > 1 && currentSource !== source ? "[[endpage]]\n\n## " + source.name + "\n\n" : "";
    currentSource = source;
    return title + "[[page:" + page + "]]\n\n" +
      (source.pages.find(item => item.pageNumber === page)?.extractionUncertain
        ? "تنبيه: هذا " + (explain ? "شرح" : "ملخص") + " للجزء المقروء من الصفحة فقط؛ استخراج النص غير مؤكد، راجع الأصل." +
          (source.pages.find(item=>item.pageNumber===page)?.recoveredDraft?" استُخدمت مسودة القراءة الخلفية المطابقة للملف دون اعتمادها.":"") + "\n\n" : "") +
      (!verified && !economy ? "تنبيه: مسودة أولية لم تجتز المراجعة المستقلة؛ راجع المعلومات مع الأصل.\n\n" : "") + text;
  });
  const formatPages = (source, pages) => (sources.length > 1 ? source.name + "، " : "") +
    Array.from(pages).sort((a, b) => a - b).map(page => page.toLocaleString("ar-u-nu-latn")).join("، ");
  const notes = [];
  if (missingPages.length) notes.push("صفحات لم يتوفر لها نص صالح في الفهرس: " +
    missingPages.map(source => formatPages(source, source.emptyPages)).join("؛ ") + ".");
  if (gaps.size) notes.push("تعذّر " + (explain ? "شرح" : "تلخيص") + " هذه الصفحات بالكامل: " +
    Array.from(gaps, ([source, pages]) => formatPages(source, pages)).join("؛ ") + "." +
    (quotaBlocked ? " نفدت الحصة المتاحة مؤقتًا. أعد نفس الطلب" + (quotaUntil>Date.now()?" بعد "+new Date(quotaUntil).toLocaleTimeString("ar-u-nu-latn",{hour:"2-digit",minute:"2-digit"}):" لاحقًا") + " لاستكمال العمل المتاح على هذا الجهاز." :
      problems.has("auth") ? " تعذّر التحقق من الحساب؛ تحقق من تسجيل الدخول." :
      problems.has("deadline") ? " بلغ الطلب حد الوقت المخصص له. أعد نفس الطلب لاستكمال الصفحات المتبقية دون إعادة الأجزاء المحفوظة." :
      problems.has("timeout") ? " استغرقت الخدمة وقتًا أطول من المتوقع. حاول مجددًا." :
      problems.has("generation") ? " لم تُرجع خدمة الذكاء الاصطناعي ردًا صالحًا. حاول مجددًا." :
      " تعذّر مطابقة الرد لشروط التغطية أو سلامة المعلومات. حاول مجددًا."));
  if (provisional.size) notes.push("مسودة غير مدققة في الصفحات: " +
    Array.from(provisional, ([source, pages]) => formatPages(source, pages)).join("؛ ") +
    ". لم تُحسب ضمن الصفحات التي اجتازت المراجعة.");
  const failedPages = Array.from(gaps.values()).reduce((count, pages) => count + pages.size, 0);
  const unclear = sources.filter(source => source.pages.some(page => page.extractionUncertain));
  if (unclear.length) notes.push("قراءة OCR غير مؤكدة (ومنها الصفحات التي تعذّر التحقق من صورتها) في الصفحات: " + unclear.map(source =>
    formatPages(source, source.pages.filter(page => page.extractionUncertain).map(page => page.pageNumber))
  ).join("؛ ") + ". راجع الأصل أو أعد القراءة عبر OCR.");
  const unverifiedExtraction = sources.filter(source => source.staleExtraction);
  if (unverifiedExtraction.length) notes.push("الفهرس من إصدار سابق ولم يُعد التحقق منه من الملف الأصلي؛ لا يمكن تأكيد اكتمال الاستخراج.");
  const incomplete = notes.length > 0;
  const visualSources = sources.filter(source => source.imageOnlyPages.length);
  const nonStudyNote=nonStudyPageCount?"ملاحظة: استُبعدت صفحات الملاحظات والإرشادات الإدارية بلا نص دراسي: "+sources.filter(source=>source.nonStudyPages.length).map(source=>formatPages(source,source.nonStudyPages)).join("؛ ")+".":"";
  const visualNote = visualSources.length ? "صفحات مصورة بلا نص دراسي مستخرج (راجع الصور في الأصل): " +
    visualSources.map(source => formatPages(source, source.imageOnlyPages)).join("؛ ") + "." : "";
  const status = !details.length ? "تعذّر توليد الرد من المحاضرة." :
    incomplete ? "النتيجة جزئية. تفاصيل الصفحات في نهاية الرد." :
    memorize ? "مفاتيح الحفظ جاهزة." : economy ? "تم تلخيص النص المقروء بفحص آلي أساسي." : requireEvidence ? "اكتمل فحص الربط الآلي بالمصدر؛ راجع المعلومات العلمية عند الحاجة." : "تمت معالجة جميع الأجزاء المفهرسة.";
  const warning = notes.length ? "تنبيه: " + notes.join(" ") +
    (unclear.length || unverifiedExtraction.length ? " افتح ملف المحاضرة للتأكد من توفره، ثم اكتب «أصلح الصفحات غير المقروءة» بعد اختيار محاضرة واحدة." : "") : "";
  const answer = !details.length ? [warning, visualNote, nonStudyNote].filter(Boolean).join("\n") : [
    warning, nonStudyNote, visualNote ? "ملاحظة: " + visualNote : "",
    economy ? "ملاحظة: ملخص موضوعي من النص المتاح، بفحص آلي للأرقام والارتباط بالمصدر؛ لم يخضع لتدقيق علمي مستقل." : "",
    memorize ? "## مفاتيح الحفظ" : overview.length ? "## الفكرة العامة\n\n" +
      "تتناول المحاضرة " + overview.slice(0, 5).join("، ") + "." : "",
    ...(topicCards.length ? ["## محاور مترابطة", ...topicCards] : []),
    memorize ? "" : "## أهم النقاط والتفاصيل",
    ...details,
    ...(!memorize && review.length ? ["[[endpage]]\n\n## خلاصة للمراجعة\n\n" + review.join("\n")] : [])
  ].filter(Boolean).join("\n\n");
  const verifiedPageCount = grouped.filter(({ source, page, verified }) =>
    verified && wholePageVerified(source, page)).length;
  return {
    answer, economy, pageCount, studyPageCount, imageOnlyPageCount, nonStudyPageCount, textPageCount, verifiedPageCount, summarizedPageCount: economy?grouped.filter(part=>!gaps.get(part.source)?.has(part.page)).length:grouped.length,
    processedPages: sources.length === 1 ? [...new Set(grouped.map(part => part.page))] : [],
    failedPages, status, hasContent: Boolean(details.length),
    missingPages: missingPages.reduce((count, source) => count + source.emptyPages.length, 0)
  };
}

// Visual interpretation is opt-in and never enters the verified text index.
function medStepAIVisualPageRequest(question) {
  const normalized = medStepAINormalizeTaskText(question).trim();
  const match = /^(?:صف|اشرح|حلل|اقرا|استخرج) (?:لي )?(الصوره|الصور|الرسم|الرسومات|المخطط|المخططات|الجدول|الجداول) (?:في|من) ((?:الصفحه|صفحه|الصفحات|صفحات)\s*(?:رقم\s*)?[\s\S]+)$/u.exec(normalized);
  if (!match) return null;
  const target = /جدول|جداول/u.test(match[1]) ? "table" : /مخطط|رسم/u.test(match[1]) ? "diagram" : "image";
  const selector = match[2].replace(/[.!؟?]+$/u, "").trim();
  // Reject a partial parse: the explicit visual route must not silently
  // process only the first page of a mixed or malformed instruction.
  const valid = /^(?:الصفحه|صفحه|الصفحات|صفحات)\s*(?:رقم\s*)?\d{1,4}(?:(?:\s*(?:[,،]|و)\s*\d{1,4})+|\s*(?:الى|حتى|لغايه|[-–—])\s*(?:(?:الصفحه|صفحه)\s*)?\d{1,4})?$/u.test(selector);
  const range = valid ? window.MedStepAIEngine?.parsePageRange(selector) : null;
  if (!range) return { target, pages: [], error: "حدّد أرقام الصفحات بوضوح، مثل «اشرح الجدول في الصفحات ٢ و٤»." };
  if (range.count > 4) return { target, pages: [], error: "حدّد أربع صفحات مصوّرة كحد أقصى في كل طلب، حفاظًا على سرعة الاستجابة والحصة المتاحة." };
  return { target, pages: range.pages || Array.from({length:range.count}, (_, index)=>range.from+index) };
}
function medStepAIFormatVisualResult(result, pageNumber, target) {
  const list = (heading, items) => items.length ? "### " + heading + "\n" + items.map(item => "- " + item).join("\n") : "";
  const cell = value => value === null ? "غير مقروء" : String(value).replace(/\|/g, "∣").replace(/\r?\n/g, " ");
  const parts = ["## قراءة بصرية · الصفحة " + pageNumber,
    "تنبيه: قراءة آلية للصورة الأصلية وليست تدقيقًا علميًا أو تشخيصًا. راجع PDF."];
  if (target === "table") {
    if (result.target !== target || !["complete","partial","not_found"].includes(result.tableStatus) ||
        !Array.isArray(result.tables)) throw new Error("لم تكتمل قراءة الجدول.");
    if (result.tableStatus === "not_found") parts.push("لم يُرصد جدول علمي في الصفحة.");
    if (result.tableStatus === "partial") parts.push("تنبيه: قراءة الجدول جزئية؛ لم تُستكمل الخانات أو الأجزاء غير الواضحة.");
    for (const [index, table] of result.tables.entries()) {
      if (!Array.isArray(table.columns) || table.columns.length < 2 || !Array.isArray(table.rows) ||
          !table.rows.every(row => Array.isArray(row) && row.length === table.columns.length)) throw new Error("بنية الجدول غير صالحة.");
      parts.push("### " + (table.caption || "الجدول " + (index + 1)),
        [ "| " + table.columns.map(cell).join(" | ") + " |",
          "| " + table.columns.map(() => "---").join(" | ") + " |",
          ...table.rows.map(row => "| " + row.map(cell).join(" | ") + " |") ].join("\n"));
    }
  }
  return [...parts, list("ما يظهر بصريًا", result.observations), list("الأوسمة والنصوص المرئية", result.labels),
    list("حدود القراءة", result.limitations)].filter(Boolean).join("\n\n");
}
async function medStepAIDescribeLecturePage(lecture, pageNumber, signal, target) {
  const scope = medStepAIReadingScope(), id = String(lecture.id);
  const ensureCurrent = () => {
    signal.throwIfAborted();
    if (!scope || scope !== medStepAIReadingScope() || lectureDeleteRequests.has(id) ||
        !lectures.some(item => String(item.id) === id && !item.deletingPdf)) throw new DOMException("لم تعد المحاضرة متاحة.", "AbortError");
  };
  ensureCurrent();
  if (!document.documentElement.hasAttribute("data-student-tools")) throw new Error("قراءة الصور غير متاحة في هذه النسخة.");
  const source = await getLectureSourceUrl(lecture);
  ensureCurrent();
  if (!source) throw new Error("ملف PDF الأصلي غير متاح.");
  if (!window.pdfjsLib && window.MedStepTools) await window.MedStepTools.pdf().catch(() => {});
  if (!window.pdfjsLib) {
    const pdf = await import("/study/pdf.mjs");
    pdf.GlobalWorkerOptions.workerSrc = "/study/pdf.worker.mjs";
    window.pdfjsLib ||= pdf;
  }
  ensureCurrent();
  const loading = window.pdfjsLib.getDocument({ url: source, isEvalSupported: false });
  let canvas, page, renderTask;
  const cancel = () => { renderTask?.cancel?.(); void Promise.resolve(loading.destroy?.()).catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const pdf = await loading.promise;
    ensureCurrent();
    if (pageNumber > pdf.numPages) throw new Error("المحاضرة تحتوي " + pdf.numPages + " صفحة فقط.");
    page = await pdf.getPage(pageNumber);
    const vp = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(3, (target === "table" ? 2400 : 2000) / Math.max(vp.width, vp.height)) });
    canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("تعذر تجهيز صورة الصفحة.");
    renderTask = page.render({ canvasContext: ctx, viewport, intent: "print", background: "#fff" });
    await renderTask.promise;
    ensureCurrent();
    let image = canvas.toDataURL("image/jpeg", .85);
    if (image.length > 1900000) image = canvas.toDataURL("image/jpeg", .60);
    if (image.length > 1900000) throw new Error("صورة الصفحة كبيرة جدًا للقراءة.");
    const result = await medStepAIReadPageImage({ page: pageNumber, image, purpose: "describe", target, signal });
    ensureCurrent();
    if (result.purpose !== "describe" || result.page !== pageNumber || result.target !== target || !Array.isArray(result.observations) ||
        !Array.isArray(result.labels) || !Array.isArray(result.limitations)) throw new Error("لم تكتمل القراءة البصرية.");
    return medStepAIFormatVisualResult(result, pageNumber, target);
  } finally {
    signal.removeEventListener("abort", cancel);
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    try { page?.cleanup?.(); } catch (_) {}
    try { await loading.destroy?.(); } catch (_) {}
  }
}

async function medStepAIDescribeLecturePages(lecture, visual, signal, onProgress, read = medStepAIDescribeLecturePage) {
  const scope = medStepAIReadingScope();
  const completed = [], failures = [], sections = [];
  let blocked = false;
  for (const pageNumber of visual.pages) {
    signal.throwIfAborted();
    if (!scope || scope !== medStepAIReadingScope()) throw new DOMException("تغيّرت جلسة الدخول.", "AbortError");
    if (blocked) { failures.push(pageNumber); continue; }
    onProgress?.(completed.length + failures.length + 1, visual.pages.length, pageNumber);
    try {
      const text = await read(lecture, pageNumber, signal, visual.target);
      signal.throwIfAborted();
      if (scope !== medStepAIReadingScope()) throw new DOMException("تغيّرت جلسة الدخول.", "AbortError");
      sections.push(text); completed.push(pageNumber);
    } catch (error) {
      if (signal.aborted || scope !== medStepAIReadingScope() || error?.name === "AbortError") throw error;
      failures.push(pageNumber);
      if (["daily_quota","account_required"].includes(error?.code)) blocked = true;
    }
  }
  if (failures.length) sections.push("تنبيه: تعذّرت القراءة البصرية للصفحات " + failures.join("، ") +
    (blocked ? "؛ توقفت المحاولة بسبب الحصة أو جلسة الحساب." : "؛ تأكد من أرقام الصفحات أو أعد طلبها منفردة."));
  return { answer: sections.join("\n\n"), completed, failures };
}

// Preserve confirmed image-only pages as a distinct class. Missing records or
// empty pages without explicit image-only metadata are still coverage gaps.
function medStepAIRequestedPageNumbers(range) {
  return Array.isArray(range.pages) ? range.pages.slice() :
    Array.from({ length: range.to - range.from + 1 }, (_, index) => range.from + index);
}
function medStepAIPageRangeLabel(range) {
  return Array.isArray(range.pages) ? range.pages.join("، ") :
    range.from === range.to ? String(range.from) : range.from + "–" + range.to;
}
function medStepAITextCoverage(pages, from, to, requestedNumbers = null) {
  const records = new Map();
  for (const page of pages || []) {
    const n = Number(page.pageNumber);
    if (n >= from && n <= to && !records.has(n)) records.set(n, page);
  }
  const textPages = [], imageOnlyPages = [], missingPages = [], uncertainPages = [];
  for (const n of requestedNumbers || Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => from + index)) {
    const page = records.get(n);
    if (page && String(page.text || "").trim()) {
      textPages.push(page);
      if (page.extractionUncertain) uncertainPages.push(n);
    } else if (page?.imageOnly === true) imageOnlyPages.push(n);
    else missingPages.push(n);
  }
  return { textPages, imageOnlyPages, missingPages, uncertainPages };
}
function medStepAITextCoverageNotice(coverage) {
  if (!coverage) return "";
  return (coverage.imageOnlyPages?.length ? "تنبيه: الصفحات المصوّرة " + coverage.imageOnlyPages.join("، ") +
    " لا تحتوي نصًا دراسيًا مستخرجًا ولم تُحلّل صورها في هذه الإجابة. راجع الأصل أو اطلب «صف الصورة في الصفحة " + coverage.imageOnlyPages[0] + "»." : "") +
    (coverage.uncertainPages?.length ? "\nتنبيه: قراءة النص غير مؤكدة في الصفحات " + coverage.uncertainPages.join("، ") + "؛ راجع الأصل." : "");
}

// A common source-grounded catalog for Nuwa and Smart Quiz. The original index
// remains the authority. Organized drafts are optional hints, never facts.
// No new model call, extraction, storage schema or summary cache is needed.
function medStepAIContainsSourceTerm(source, term) {
  const normalize = value => String(value || "").normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
  const text = normalize(source), query = normalize(term);
  if (query.length < 2 || query.length > 160) return false;
  let position = text.indexOf(query);
  while (position !== -1) {
    const before = Array.from(text.slice(Math.max(0, position - 2), position)).at(-1) || "";
    const after = Array.from(text.slice(position + query.length, position + query.length + 2))[0] || "";
    if (!/[\p{L}\p{N}\p{M}]/u.test(before) && !/[\p{L}\p{N}\p{M}]/u.test(after)) return true;
    position = text.indexOf(query, position + query.length);
  }
  return false;
}

function medStepAIBuildSharedKnowledge(full, organized = []) {
  const pages = (full.pages || []).map(page => {
    const text=medStepStudyText(page.text);
    return {...page,text,evidence:medStepAIEvidencePassages(text),studyTerms:[]};
  });
  const pagesByNumber = new Map(pages.map(page => [Number(page.pageNumber), page]));
  if (Array.isArray(organized) && organized.length) {
    const currentUnits = new Map(medStepAIOrganizationUnits(full).map(unit => [unit.id, unit]));
    for (const saved of organized) {
      const unit = currentUnits.get(saved?.id);
      const page = unit && pagesByNumber.get(unit.originalPage);
      // Even same-revision drafts must match the exact original unit and page.
      if (!unit || !page || unit.signature !== saved.signature || unit.originalPage !== saved.originalPage ||
          unit.uncertain || page.extractionUncertain || !Array.isArray(saved.terms)) continue;
      for (const raw of saved.terms) {
        const term = typeof raw === "string" ? raw.trim() : "";
        if (page.studyTerms.length >= 16) break;
        if (term && !page.studyTerms.includes(term) && medStepAIContainsSourceTerm(unit.text, term) &&
            medStepAIContainsSourceTerm(page.text, term)) page.studyTerms.push(term);
      }
    }
  }
  return { ...full, pages, coverage: medStepAITextCoverage(pages, 1, Number(full.pageCount) || pages.length) };
}

async function medStepAIReadSharedKnowledge(lectureId, { includeTerms = true } = {}) {
  const scope = medStepAIReadingScope(), id = String(lectureId || "");
  const engine = window.MedStepAIEngine;
  if (!scope || !id || !engine) throw new Error("لا توجد جلسة أو محاضرة متاحة.");
  let full = await engine.getLectureContent(id);
  if (scope !== medStepAIReadingScope()) throw new Error("تغيّرت جلسة الدخول.");
  if(typeof medStepAICloudOcrEnabled==="function"&&medStepAICloudOcrEnabled()&&engine.mergeRecoveredDrafts&&
    full.sourceDigest&&!full.manuallyReviewed&&full.pages?.some(page=>page.extractionUncertain||!page.text)){
    try{
      const rows=await medStepAICloudOcrRequest(medStepAIRecoveryView(id),null,"text",AbortSignal.timeout(3000));
      if(scope===medStepAIReadingScope()&&await engine.mergeRecoveredDrafts(id,rows))full=await engine.getLectureContent(id);
    }catch{}
  }
  if (scope !== medStepAIReadingScope()) throw new Error("تغيّرت جلسة الدخول.");
  const organized = includeTerms ? await medStepAIReadOrganization(id, full.indexedAt, scope) : [];
  const actual = await engine.getLectureStatus(id);
  if (scope !== medStepAIReadingScope() || !actual || String(actual.indexedAt || "") !== String(full.indexedAt || "")) {
    throw new Error("تغيّر مصدر المحاضرة أثناء القراءة؛ أعد المحاولة.");
  }
  return medStepAIBuildSharedKnowledge(full, organized);
}

// Keep retrieval and source annotations on one lecture revision even if a
// background OCR repair finishes while the question is being prepared.
async function medStepAISearchSharedKnowledge(lectureId, question) {
  const scope = medStepAIReadingScope(), id = String(lectureId);
  const engine = window.MedStepAIEngine;
  const search = engine.searchLectureByParts || engine.searchLecture;
  if (!scope) throw new Error("لا توجد جلسة متاحة.");
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = await engine.getLectureStatus(id);
    if (scope !== medStepAIReadingScope() || !before) throw new Error("تغيّر مصدر المحاضرة.");
    const pageSnapshot=Array.isArray(before.pageTexts)&&before.pageTexts.length>0&&
      before.pageTexts.length===Number(before.pageCount)&&before.pageTexts.every(text=>typeof text==="string");
    let searchTexts=before.pageTexts;
    if(pageSnapshot&&before.sourceDigest&&typeof medStepAIWithFigureEvidence==="function"&&
       /رسم|مخطط|جدول|شكل|نسب|قيم|%|٪|[A-Za-z]{2,}/u.test(question)){
      const projected=await medStepAIWithFigureEvidence(id,{...before,pages:searchTexts.map((text,i)=>({
        text,pageNumber:i+1,imageOnly:before.imageOnlyPages?.includes(i+1),nonStudy:before.nonStudyPages?.includes(i+1),
        reviewedPage:before.pageMethods?.[i]==="reviewed_page",recoveredDraft:before.pageMethods?.[i]==="vision_draft"
      }))});
      searchTexts=projected.pages.map(p=>p.text);
    }
    const matches = await search(id, question, { limit: 10, cleanText: medStepStudyText,
      ...(pageSnapshot?{pageTexts:searchTexts,pageCount:before.pageCount}:{}) });
    // A page snapshot already contains every original text. Do not rebuild a
    // full evidence catalog or repeat its literal source terms for each query.
    const knowledge = pageSnapshot?null:await medStepAIReadSharedKnowledge(id).catch(() => null);
    if (scope !== medStepAIReadingScope()) throw new Error("تغيّرت جلسة الدخول.");
    const after = await engine.getLectureStatus(id);
    if (scope !== medStepAIReadingScope()) throw new Error("تغيّرت جلسة الدخول.");
    if (after && String(before.indexedAt || "") === String(after.indexedAt || "") &&
        (!knowledge || knowledge.indexedAt === String(after.indexedAt || ""))) {
      const uncertainty = pageSnapshot ? before.pageTexts.flatMap((text,i)=>
        engine.hasSuspiciousArabicLayout?.(text)||engine.countBrokenGlyphs?.(text)||
        (before.sourceSize===0&&before.manuallyReviewed===undefined)?[i+1]:[]) : [];
      return { matches, knowledge, uncertainPages: knowledge?.coverage.uncertainPages ||
        [...new Set([...(after.uncertainPages || []), ...(after.failedOcrPages || []), ...uncertainty])] };
    }
  }
  throw new Error("تغيّر نص المحاضرة أثناء البحث؛ أعد المحاولة.");
}

// Only requests for an overview may use a small initial excerpt when search
// found no topical match. A specific question must not cite arbitrary pages.
function medStepAITopicForRetrieval(question,history) {
  const isFollowup=value=>/^(?:كمل|اكمل|تابع|وضح (?:اكثر|اكتر)|اشرح (?:اكثر|اكتر)|بالتفصيل|ليش|لماذا|اعطني مثال|اعطيني مثال|مثال|ما معنى ذلك|شو يعني ذلك)$/u.test(
    String(value||"").normalize("NFKC").replace(/[أإآٱ]/g,"ا").replace(/[\u064b-\u065f\u0640]/g,"").replace(/[؟?!،.]+$/u,"").trim());
  const topic=isFollowup(question)?
    ((Array.isArray(history)?history:[]).slice().reverse().find(item=>item.role==="user"&&String(item.content||"").trim()&&!isFollowup(item.content))?.content||question):question;
  // Retrieval needs the scientific topic, not source/citation instructions.
  // The original question is still sent to the answer model unchanged.
  const cleaned=String(topic||"")
    .replace(/^\s*(?:وفق|حسب|اعتماد[اً]ا?\s+على|بناء[ً]?\s+على|استناد[اً]ا?\s+[إا]لى)\s+(?:هذه\s+|هذي\s+)?المحاضر[ةه](?:\s+المحدد[ةه])?(?:\s+فقط)?[\s،:؛]+/u,"")
    .replace(/(?:^|[\s،؛,.؟?!])(?:و\s*)?(?:اذكر|أذكر|حدد|اكتب|أكتب)\s+(?:لي\s+)?(?:رقم\s+)?(?:الصفح[ةه]|الصفحات|المصدر|المراجع)(?:\s*[.؟?!،؛]*)$/u,"")
    .trim();
  return cleaned||topic;
}

function medStepAIBroadLectureOverview(question) {
  const normalized=String(question||"").normalize("NFKC").toLowerCase()
    .replace(/[أإآٱ]/g,"ا").replace(/ة/g,"ه").replace(/[\u064b-\u065f\u0640]/g,"")
    .replace(/[؟?!،.]+$/u,"").trim();
  return /^(?:ما (?:هو )?(?:موضوع|محتوى|محاور) (?:هذه |هذي )?المحاضره|عن ماذا تتحدث (?:هذه )?المحاضره|(?:اعطني|اعطيني|بدي) (?:فكره|نظره عامه) عن (?:هذه )?المحاضره)$/u.test(normalized);
}

function medStepAISharedReadingNotice(matches) {
  const labels = new Set((matches || []).filter(match => match.extractionUncertain)
    .map(match => (match.lectureName || "المحاضرة") + "، ص " + match.pageNumber));
  return labels.size ? "تنبيه: بعض النصوص المستخدمة تحتاج مراجعة الأصل (" + [...labels].join("؛ ") + ")." : "";
}

function medStepAISharedMatchText(match, knowledge) {
  const source = String(match.text || "");
  const page = knowledge?.pages.find(item => Number(item.pageNumber) === Number(match.pageNumber));
  const terms = (page?.studyTerms || []).filter(term => medStepAIContainsSourceTerm(source, term)).slice(0, 5);
  return source + (terms.length ? "\nمصطلحات مأخوذة من النص أعلاه: " + terms.join("، ") : "");
}

function medStepAIReviewIntent(question) {
  const normalized = medStepAINormalizeTaskText(question).replace(/[.!؟?]+$/u, "").trim();
  if (/^(?:اختبرني|دربني|اعمل لي اختبار)\s+(?:(?:ب|على|في|من)\s*)?(?:اخطائي|اخطايي|نقاط ضعفي)(?:\s+في الاختبارات)?$/u.test(normalized)) return "practice";
  if (/^(?:راجع(?: لي)?|راجعني في|حلل(?: لي)?|ما(?: هي)?|اعرض(?: لي)?|حدد(?: لي)?)\s+(?:اخطائي|اخطايي|نقاط ضعفي)(?:\s+في الاختبارات)?$/u.test(normalized)) return "review";
  return null;
}

// The latest attempt of the same quiz supersedes its old mistakes. Only
// actual saved questions are used; low scores alone cannot identify a topic.
function medStepAIBuildMistakeReview(results, selectedIds = []) {
  const selected = new Set(selectedIds.map(String));
  const valid = (Array.isArray(results) ? results : []).filter(r => {
    const total = Number(r?.total), score = Number(r?.score);
    return r && Number.isInteger(total) && total > 0 && Number.isInteger(score) && score >= 0 && score <= total &&
      (!selected.size || selected.has(String(r.lectureId || "")));
  }).slice().sort((a,b) => (Date.parse(b.completedAt) || 0) - (Date.parse(a.completedAt) || 0));
  const latest = new Map();
  for (const r of valid) {
    const key = r.quizId ? JSON.stringify([String(r.lectureId || ""), String(r.quizId)]) : "result:" + String(r.id || latest.size);
    if (!latest.has(key)) latest.set(key, r);
  }
  const subjects = new Map(), items = new Map();
  let missingDetails = 0;
  for (const r of latest.values()) {
    const subject = String(r.subject || "غير مصنف").slice(0, 150);
    const stats = subjects.get(subject) || { subject, score: 0, total: 0, attempts: 0 };
    stats.score += Number(r.score); stats.total += Number(r.total); stats.attempts++;
    subjects.set(subject, stats);
    const misses = Number(r.total) - Number(r.score);
    if (!misses) continue;
    const questions = (Array.isArray(r.missedQuestions) ? r.missedQuestions : []).filter(q =>
      typeof q?.prompt === "string" && q.prompt.trim() &&
      ["a","b","c","d"].includes(q.correctOption) &&
      ["a","b","c","d"].every(k => typeof q.options?.[k] === "string" && q.options[k].trim())).slice(0, misses);
    const seen = new Set();
    for (const q of questions) {
      const key = JSON.stringify([String(r.lectureId || ""), subject, q.prompt.trim(), ...["a","b","c","d"].map(k=>q.options[k]), q.correctOption]);
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = items.get(key) || { question: { prompt: q.prompt, options: {...q.options}, correctOption: q.correctOption, explanation: String(q.explanation || "") },
        subject, title: String(r.title || "اختبار"), occurrences: 0, weakness: 0 };
      entry.occurrences++;
      entry.weakness = Math.max(entry.weakness, misses / Number(r.total));
      items.set(key, entry);
    }
    missingDetails += Math.max(0, misses - seen.size);
  }
  return { attempts: latest.size, missingDetails,
    subjects: [...subjects.values()].sort((a,b) => a.score/a.total - b.score/b.total),
    items: [...items.values()].sort((a,b) => b.occurrences-a.occurrences || b.weakness-a.weakness).slice(0, 8) };
}
function medStepAIFormatMistakeReview(review, practice = false) {
  if (!review.attempts) return "لا توجد نتائج اختبارات محفوظة ضمن المصادر المحددة. أكمل اختبارًا أولًا، أو أزل تحديد المحاضرات لتراجع نتائج جميع موادك.";
  if (practice && review.items.length) return "جهّزت تدريبًا من " + review.items.length + " أسئلة تحتاج مراجعة وفق آخر محاولة لكل اختبار. ستظهر الإجابة بعد تثبيت اختيارك. هذا تدريب مستقل لا يغيّر نتائج اختباراتك المحفوظة.";
  const clean = value => String(value || "").replace(/\s+/gu," ").trim().slice(0,600);
  const parts = ["## أولويات المراجعة حسب آخر نتيجة لكل اختبار",
    ...review.subjects.slice(0,8).map(s => "- " + clean(s.subject) + ": " + s.score + " من " + s.total + " (" + Math.round(s.score/s.total*100) + "%)")];
  if (review.items.length) {
    parts.push("## أسئلة تحتاج مراجعة", ...review.items.map((item, i) => {
      const q = item.question;
      return "### " + (i + 1) + ". " + clean(q.prompt) + "\n" +
        "للحفظ: الإجابة المسجلة في الاختبار: " + clean(q.options[q.correctOption]) + "\n" +
        (q.explanation ? "تفصيل: " + clean(q.explanation) + "\n" : "") +
        "المادة: " + clean(item.subject) + " · " + clean(item.title) +
        (item.occurrences > 1 ? " · تكررت في " + item.occurrences + " اختبارات" : "");
    }), "للتدرّب على هذه الأسئلة دون كشف الإجابات مسبقًا، اكتب «اختبرني بأخطائي».");
  } else parts.push("لا توجد أسئلة خاطئة محفوظة بالتفصيل في أحدث النتائج؛ لا يعني ذلك بالضرورة إتقان جميع الموضوعات.");
  if (review.missingDetails) parts.push("تنبيه: توجد " + review.missingDetails + " إجابة غير صحيحة أو غير مجابة دون تفاصيل محفوظة؛ لم أخترع محتواها.");
  parts.push("هذه مراجعة للنتائج والإجابات المسجلة في الاختبارات، وليست تدقيقًا طبيًا مستقلاً.");
  return parts.join("\n\n");
}

// A normal long summary is a text task. A partial existing index is usable
// with explicit coverage warnings; do not spend OCR quota or block its answer.
function medStepAIUsesCompactSummary(request, question, pageCount) {
  return !request.pageRange && !request.verbatim && !request.memorize && !request.reindex &&
    request.tasks.includes("summarize") && Number(pageCount) > 8 &&
    !/(?:تدقيق مستقل|مراجعة مستقلة|تحقق من كل معلومة)/u.test(question);
}

async function medStepAISearchLecture(lectureId) {
  if (!medStepRequireStudent(() => void medStepAISearchLecture(lectureId))) return;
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
  let localEvidence = null;
  const visualPage = medStepAIVisualPageRequest(question);
  const reviewIntent = medStepAIReviewIntent(question);
  const historyScope = JSON.stringify([selectedIds.slice().sort(), request.pageRange || null, ...(visualPage ? ["visual-only"] : reviewIntent ? ["local-review-only"] : [])]);
  timing.historyScope = historyScope;
  const localOrganize = Boolean(id && id === medStepAICurrentLectureId && request.organize && request.tasks.length === 1 && window.MedStepAIEngine);
  const fullSummaryIntent = !request.verbatim && (request.memorize || (request.tasks.length === 1 &&
    (request.tasks.includes("summarize") || request.tasks.includes("explain")) &&
    (request.scope === "whole_lecture" || request.scope === "page_range")));
  const useVision = document.documentElement.hasAttribute("data-student-tools") &&
    (fullSummaryIntent || request.verbatim || request.reindex || request.tasks.includes("extract"));
  const visionAttemptedHere = new Set();
  input.value = "";
  medStepAISyncSendButton();
  medStepAISetThinkingState(localOrganize ? "يرتّب محتوى المحاضرة" : "يراجع سؤالك");
  const previousHistory = medStepAIConversation
    .filter(message => message.historyScope === historyScope && (message.role === "user" || message.aiGenerated))
    .slice(-8)
    .map(message => ({ role: message.role, content: String(message.text || "").slice(0, 1200) }));
  medStepAIConversation.push({ role: "user", text: question, historyScope, savedAt: new Date().toISOString() });
  medStepAIRenderConversation();
  const userSaveStartedAt = medStepAINow();
  medStepAISaveConversation().then(() => {
    timing.persistMs += medStepAINow() - userSaveStartedAt;
  });

  try {
    if (visualPage) {
      if (visualPage.error || !id) {
        await medStepAIAddAssistantMessage({ text: visualPage.error || "اختر محاضرة واحدة أولًا لقراءة الصور أو الجداول." }, timing);
        return;
      }
      const lecture = lectures.find(item => String(item.id) === id);
      const result = await medStepAIDescribeLecturePages(lecture, visualPage, requestController.signal,
        (done, total, page) => medStepAISetThinkingState("يفحص الصفحة " + page + " · " + done + " من " + total));
      if (isCurrentRequest()) await medStepAIAddAssistantMessage({ text: result.answer, aiGenerated: true, studySheet: true,
        sourceLectureId: id, sourcePages: result.completed, sourceNote: "قراءة بصرية مستقلة · " + result.completed.length + " من " + visualPage.pages.length + " صفحات · راجع الأصل" }, timing);
      return;
    }
    if (reviewIntent) {
      const scope = medStepAIReadingScope();
      if (!scope || (medStepStudyPreview && (!medStepStudyPreview.active || medStepStudyPreview.uid !== scope))) {
        await medStepAIAddAssistantMessage({ text: "سجّل الدخول إلى حسابك أولًا لعرض نتائج اختباراتك." }, timing);
        return;
      }
      if (reviewIntent === "practice" && focusQuiz) {
        await medStepAIAddAssistantMessage({ text: "أنهِ الاختبار المفتوح أولًا ثم اطلب تدريب نَوَى على أخطائك." }, timing);
        return;
      }
      const review = medStepAIBuildMistakeReview(getLectureQuizResults(), selectedIds);
      const answer = medStepAIFormatMistakeReview(review, reviewIntent === "practice");
      await medStepAIAddAssistantMessage({ text: answer, studySheet: true, sourceNote: "من نتائج اختباراتك المحفوظة · دون استدعاء مزوّد ذكاء اصطناعي" }, timing);
      if (reviewIntent === "practice" && review.items.length && isCurrentRequest() && scope === medStepAIReadingScope() && !focusQuiz) {
        closeMedStepAI();
        startFocusQuiz({ title: "تدريب نَوَى على أخطائك", subject: "", lectureId: id,
          durationMinutes: Math.max(5, review.items.length * 2), questions: review.items.map(item => item.question) }, "nuwa-review");
      }
      return;
    }
    const pastedNote = /^مفاتيح الحفظ\s*[:：]\s*(\S[\s\S]*)/u.exec(question)?.[1];
    if (pastedNote) {
      const points = medStepAIExtractSummaryPoints(pastedNote, 4);
      await medStepAIAddAssistantMessage({
        text: "## مفاتيح الحفظ\n\n" + (points.length ? points : [pastedNote])
          .map(point => (/\S\s*[←→]\s*\S/u.test(point) ? "مخطط: " : "للحفظ: ") + point).join("\n\n"),
        studySheet: true
      }, timing);
      return;
    }
    if (request.invalidPageRange) {
      await medStepAIAddAssistantMessage({ text: "حدّد رقم صفحة أو نطاقًا أو قائمة صفحات صالحة، مثل «الصفحة ٢» أو «الصفحات ٢ و٤» أو «الصفحات ٢ إلى ٤»." }, timing);
      return;
    }
    if (request.verbatim && selectedIds.length !== 1) {
      await medStepAIAddAssistantMessage({
        text: "اختر محاضرة واحدة من «محاضراتي» وحدّد الصفحة أو النطاق المطلوب. إذا أردت نسخ المحاضرة كاملة اكتب «انسخ المحاضرة حرفيًا»."
      }, timing);
      return;
    }
    if (request.memorize && !request.pageRange && (!selectedIds.length || !request.wholeLecture)) {
      await medStepAIAddAssistantMessage({
        text: "حدّد محاضرة من «محاضراتي» واكتب رقم الصفحة أو نطاقها، مثل «مفاتيح الحفظ من الصفحة ٢ إلى ٤». لتحويل ملاحظة مباشرة اكتب «مفاتيح الحفظ:» ثم نصّها."
      }, timing);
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
            const pageCountMismatch = storedPages.length !== Number(currentIndex.pageCount || 0);
            // Explicitly approved indexes must not be overwritten. A summary
            // also handles isolated damaged glyphs itself, with page warnings,
            // instead of restarting a long OCR pass before it can answer.
            const reviewedIndex = currentIndex.manuallyReviewed || (currentIndex.sourceSize === 0 && currentIndex.manuallyReviewed !== false);
            const compactSummary = fullSummaryIntent && medStepAIUsesCompactSummary(request, question, currentIndex.pageCount);
            needsIndex = !hasAnyText || (!compactSummary && !reviewedIndex && (pageCountMismatch ||
              (!fullSummaryIntent && storedPages.some(page => window.MedStepAIEngine.countBrokenGlyphs?.(page.text) > 0) && !medStepAIUsePreparedReading(currentIndex,request))));
          }
        } catch (indexReadError) {
          needsIndex = true;
        }
        if (!isCurrentRequest()) return;
        if (needsIndex) {
          medStepAISetThinkingState("يفهرس المحاضرة تلقائياً قبل تنفيذ الأمر");
          const indexingStartedAt = medStepAINow();
          const indexed = await medStepAIAutoIndexLecture(targetLecture, { retry: true, vision: useVision, requestSignal: requestController.signal });
          if (useVision) visionAttemptedHere.add(String(targetLecture.id));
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
      const existingIndex = await window.MedStepAIEngine.getLectureStatus(lectureToReindex.id);
      if ((existingIndex?.manuallyReviewed || (existingIndex?.sourceSize === 0 && existingIndex?.manuallyReviewed !== false)) &&
          !await medStepConfirm("إعادة الاستخراج من PDF ستستبدل النص الذي اعتمدته سابقًا. هل تريد المتابعة؟")) {
        await medStepAIAddAssistantMessage({ text: "أبقيت النص الذي اعتمدته سابقًا دون تغيير." }, timing);
        return;
      }
      if (!isCurrentRequest()) return;
      medStepAISetThinkingState("يعيد استخراج وفهرسة صفحات ملف PDF الأصلي");
      const reindexStartedAt = medStepAINow();
      const reindexResult = await medStepAIAutoIndexLecture(lectureToReindex, { retry: true, vision: useVision, requestSignal: requestController.signal });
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
      const requestedNumbers = requestedRange ? medStepAIRequestedPageNumbers(requestedRange) : null;
      const requestedPages = requestedNumbers
        ? verifiedContent.pages.filter(page => requestedNumbers.includes(Number(page.pageNumber)))
        : verifiedContent.pages;
      const emptyRequestedPages = requestedPages.filter(page => !String(page.text || "").trim()).map(page => page.pageNumber);
      const missingRequestedPages = requestedRange
        ? requestedNumbers
            .filter(pageNumber => !requestedPages.some(page => Number(page.pageNumber) === pageNumber))
        : [];
      const uncertainRequestedPages = requestedPages.filter(page => page.extractionUncertain).map(page => page.pageNumber);
      const rangeExceedsPdf = Boolean(requestedRange && requestedRange.to > Number(verifiedContent.pageCount || 0));
      const coverageComplete = !rangeExceedsPdf && !missingRequestedPages.length &&
        !emptyRequestedPages.length && !uncertainRequestedPages.length &&
        (!requestedRange || requestedPages.length === requestedNumbers.length);
      await medStepAIAddAssistantMessage({
        text: "نتيجة إعادة فهرسة «" + (lectureToReindex.name || "المحاضرة") + "» من ملف PDF الأصلي:\n\n" +
          "• صفحات الملف المسجلة: " + verifiedContent.pageCount + "\n" +
          "• الصفحات المطلوبة: " + (requestedRange ? medStepAIPageRangeLabel(requestedRange) : "كامل المحاضرة") + "\n" +
          "• الصفحات التي تحتوي نصاً: " + requestedPages.filter(page => String(page.text || "").trim()).length + " من " + requestedPages.length + "\n" +
          "• الصفحات التي اجتازت فحص القراءة: " + requestedPages.filter(page => String(page.text || "").trim() && !page.extractionUncertain).length + " من " + requestedPages.length + "\n" +
          "• المقاطع المحفوظة: " + verifiedContent.chunkCount +
          (rangeExceedsPdf ? "\n• النطاق يتجاوز آخر صفحة في الملف." : "") +
          (missingRequestedPages.length ? "\n• صفحات غير موجودة في الفهرس: " + missingRequestedPages.join("، ") + "." : "") +
          (emptyRequestedPages.length ? "\n• صفحات بلا نص مستخرج: " + emptyRequestedPages.join("، ") + "." : "") +
          (uncertainRequestedPages.length ? "\n• صفحات تحتاج مراجعة القراءة: " + uncertainRequestedPages.join("، ") + "." : "") +
          "\n\n" + (coverageComplete ? "اكتملت إعادة الفهرسة والتحقق من الصفحات المطلوبة." : "أُعيدت الفهرسة، لكن لا يمكن اعتماد النطاق على أنه مكتمل.")
      }, timing);
      return;
    }
    if (localOrganize && !request.pageRange) {
      if (request.wholeLecture || !request.topic) {
        const lecture = await window.MedStepAIEngine.getLectureContent(id);
        if (!isCurrentRequest()) return;
        const organized = (window.MedStepAILayoutEngine?.organizeStoredText || window.MedStepAIEngine.organizeText)(lecture.text);
        await medStepAIAddAssistantMessage({
          text: organized.text, organized: true, pageCount: lecture.pageCount,
          sourceLectureId: id, sourcePages: lecture.indexedPageNumbers,
          headingCount: organized.headingCount, paragraphCount: organized.paragraphCount,
          bulletCount: organized.bulletCount, hasReplacementChars: /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/u.test(organized.text)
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
            text: organized.text, organized: true, sourcePages, sourceLectureId: id,
            headingCount: organized.headingCount, paragraphCount: organized.paragraphCount,
            bulletCount: organized.bulletCount, hasReplacementChars: /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/u.test(organized.text)
          });
        }
      }
    } else {
      let context = "";
      let sourcePages = [];
      let subject = "";
      let evidenceCoverage = null;
      let retrievalNotice = "";
      let retrievalNoMatch = false;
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
          // Only the student's explicit selections are eligible for remote context.
          const searchLectures = lectures.filter(item => selectedIds.includes(String(item.id)));
          const eligibleLectures = [];
          wantsFullSummary = fullSummaryIntent;
          const lectureStatusRows = await Promise.all(searchLectures.map(async item => ({
            item,
            record: await window.MedStepAIEngine.getLectureStatus(item.id)
          })));
          if (!isCurrentRequest()) return;
          for (const row of lectureStatusRows) {
            const item = row.item;
            let record = row.record;
            if(record?.sourceDigest&&!record.manuallyReviewed&&medStepAICloudOcrEnabled()&&window.MedStepAIEngine.mergeRecoveredDrafts&&
                (record.uncertainPages?.length||record.failedOcrPages?.length||!record.chunkCount)){
              try{
                const rows=await medStepAICloudOcrRequest(medStepAIRecoveryView(String(item.id)),null,"text",
                  AbortSignal.any([requestController.signal,AbortSignal.timeout(3000)]));
                if(!isCurrentRequest())return;
                if(await window.MedStepAIEngine.mergeRecoveredDrafts(item.id,rows))record=await window.MedStepAIEngine.getLectureStatus(item.id);
              }catch{}
            }
            // Repair missing/empty local indexes automatically when the PDF is still available.
            if ((!record || (Number(record.chunkCount || 0) < 1 && !(record.pageCount && record.sourceDigest && medStepAICloudOcrEnabled()))) && !visionAttemptedHere.has(String(item.id)) && typeof medStepAIAutoIndexLecture === "function") {
              // The resolver can recover the authenticated PDF even before
              // hasPrivatePdf/pdfSync metadata appears. Let it check the source.
              const indexingStartedAt = medStepAINow();
              const indexed = await medStepAIAutoIndexLecture(item, { vision: useVision, requestSignal: requestController.signal });
              if (useVision) visionAttemptedHere.add(String(item.id));
              timing.indexingMs += medStepAINow() - indexingStartedAt;
              if (!isCurrentRequest()) return;
              if (!indexed?.error && !indexed?.skipped) record = await window.MedStepAIEngine.getLectureStatus(item.id);
            }
            // Older indexes remain searchable; engineVersion alone must not hide valid stored chunks.
            if (record && (Number(record.chunkCount || 0) > 0 || (record.pageCount && record.sourceDigest && medStepAICloudOcrEnabled()))) eligibleLectures.push(item);
          }
          // Whole-lecture simplification uses the same source-grounded chunk pipeline as summarization.
          // This prevents a long lecture from being truncated into one ordinary assistant request.
          if (wantsFullSummary || useVision) {
            for (const lecture of eligibleLectures) {
              if (selectedIds.length && !selectedIds.includes(String(lecture.id))) continue;
              const record = await window.MedStepAIEngine.getLectureStatus(lecture.id);
              if (visionAttemptedHere.has(String(lecture.id))) continue;
              if (medStepAIUsePreparedReading(record,request)) continue;
              const stale = Number(record?.engineVersion) < (window.MedStepAIEngine.compatibleExtractionVersion || window.MedStepAIEngine.extractionVersion);
              const incomplete = record?.failedOcrPages?.length || record?.uncertainPages?.length || record?.readablePages < record?.pageCount;
              const needsVision = useVision && incomplete && !record?.visionAttempted;
              const upgradedRecovery = Boolean(incomplete && Number(record?.engineVersion) < window.MedStepAIEngine.extractionVersion);
              if (fullSummaryIntent && Number(record?.chunkCount || 0) > 0 && medStepAIUsesCompactSummary(request, question, record.pageCount)) continue;
              // Never silently replace text that the student explicitly reviewed
              // and approved. A fresh extraction remains available on demand.
              if (!(record?.manuallyReviewed || (record?.sourceSize === 0 && record?.manuallyReviewed !== false)) &&
                  (stale || needsVision || (incomplete && !record?.visionAttempted && !medStepAICloudOcrEnabled()) || upgradedRecovery)) {
                medStepAISetThinkingState("يعيد فحص الصفحات غير المؤكدة من الملف الأصلي…");
                const started = medStepAINow();
                await medStepAIAutoIndexLecture(lecture, { retry: true, vision: useVision, requestSignal: requestController.signal });
                timing.indexingMs += medStepAINow() - started;
                if (!isCurrentRequest()) return;
              }
            }
          }
          const wantsFullLectureTasks = !request.pageRange && (request.verbatim || (request.scope === "whole_lecture" &&
            request.tasks.some(task => ["extract", "explain", "compare", "organize", "questions", "rewrite", "translate"].includes(task)))) &&
            !wantsFullSummary;
          if (request.pageRange) {
            if (selectedIds.length !== 1) {
              pageRangeError = "لجلب نطاق صفحات محدد، اختر محاضرة واحدة فقط من قائمة المحاضرات ثم أعد الطلب.";
            } else {
              const rangeLecture = eligibleLectures.find(item => String(item.id) === String(selectedIds[0]));
              if (!rangeLecture) {
                pageRangeError = "لم أجد فهرساً جاهزاً للمحاضرة المحددة. أعد فهرستها ثم حاول مجدداً.";
              } else {
                let full = wantsFullSummary
                  ? await window.MedStepAIEngine.getLectureContent(rangeLecture.id)
                  : await medStepAIReadSharedKnowledge(rangeLecture.id, { includeTerms: false });
                if (!isCurrentRequest()) return;
                const from = request.pageRange.from;
                const to = request.pageRange.to;
                const requestedNumbers = medStepAIRequestedPageNumbers(request.pageRange);
                const rangeLabel = medStepAIPageRangeLabel(request.pageRange);
                if (to > Number(full.pageCount || 0)) {
                  pageRangeError = "النطاق المطلوب ينتهي عند الصفحة " + to + "، بينما يحتوي فهرس المحاضرة على " + Number(full.pageCount || 0) + " صفحة فقط.";
                } else if (requestedNumbers.length > 200) {
                  pageRangeError = "النطاق المطلوب واسع جداً لطلب واحد. قسّمه إلى نطاقات لا تتجاوز 200 صفحة.";
                } else {
                  if(!request.verbatim&&!localOrganize){
                    full=await medStepAIWithFigureEvidence(rangeLecture.id,full,requestedNumbers,requestController.signal);
                    if(!isCurrentRequest())return;
                  }
                  const rangePages = full.pages.filter(page => requestedNumbers.includes(Number(page.pageNumber))).sort((a,b) => a.pageNumber - b.pageNumber);
                  const textPages = rangePages.filter(page => String(page.text || "").trim());
                  const emptyPages = rangePages.filter(page => !String(page.text || "").trim()).map(page => page.pageNumber);
                  const coverage = medStepAITextCoverage(rangePages, from, to, requestedNumbers);
                  if (rangePages.length !== requestedNumbers.length) {
                    pageRangeError = "الفهرس لا يحتوي سجلاً لكل صفحات النطاق " + rangeLabel + ". أعد فهرسة الملف قبل المتابعة.";
                  } else if (coverage.missingPages.length && !wantsFullSummary) {
                    pageRangeError = "لم يكتمل استخراج النص من الصفحات " + coverage.missingPages.join("، ") +
                      " ضمن النطاق " + rangeLabel + ". لم أرسل نطاقاً ناقصاً للتلخيص أو الشرح؛ أعد فهرسة الملف أو افحص الصفحات المذكورة.";
                  } else if (!textPages.length) {
                    pageRangeError = "لم يُستخرج نص من أي صفحة ضمن النطاق " + rangeLabel + ". أعد فحص استخراج PDF لهذه الصفحات.";
                  } else {
                    context = (request.verbatim || wantsFullSummary ? rangePages : medStepStudyPages(coverage.textPages)).map(page =>
                      "— الصفحة " + page.pageNumber + " —\n" + String(page.text || "").trim()
                    ).join("\n\n");
                    sourcePages = textPages.map(page => Number(page.pageNumber));
                    pageRangeResult = {
                      from, to, rangeLabel, requestedCount: requestedNumbers.length,
                      textPageCount: textPages.length, emptyPages: coverage.missingPages,
                      imageOnlyPages: coverage.imageOnlyPages, uncertainPages: coverage.uncertainPages
                    };
                    subject = rangeLecture.name || "المحاضرة المحددة";
                    if (wantsFullSummary) fullSummarySources.push({
                      name: rangeLecture.name || "المحاضرة المحددة",
                      lectureId: String(rangeLecture.id), indexedAt: full.indexedAt,
                      subject: resolveLectureSubject(rangeLecture.subject),
                      pageCount: requestedNumbers.length,
                      staleExtraction: Number(full.engineVersion) < (window.MedStepAIEngine.compatibleExtractionVersion || window.MedStepAIEngine.extractionVersion),
                      pages: textPages,
                      imageOnlyPages: rangePages.filter(page => page.imageOnly && !String(page.text || "").trim()).map(page => page.pageNumber),
                      emptyPages
                    });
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
                const full = await medStepAIReadSharedKnowledge(fullLecture.id, { includeTerms: false });
                if (!isCurrentRequest()) return;
                const pages = Array.isArray(full.pages) ? full.pages : [];
                const expectedPageCount = Number(full.pageCount) || pages.length;
                const coverage = medStepAITextCoverage(pages, 1, expectedPageCount);
                const { textPages, missingPages: emptyPages } = coverage;
                if (!textPages.length) {
                  fullLectureTaskError = "لم يُستخرج نص قابل للمعالجة من المحاضرة المحددة. أعد فحص استخراج PDF وفهرسته.";
                } else if (pages.length !== expectedPageCount || emptyPages.length) {
                  fullLectureTaskError = "لا يمكن تنفيذ الطلب على المحاضرة كاملة لأن استخراج النص غير مكتمل. " +
                    (emptyPages.length ? "الصفحات التي لم يُستخرج منها نص: " + emptyPages.join("، ") + ". " : "") +
                    "المتاح نصياً " + textPages.length + " من " + expectedPageCount + " صفحة. أعد فهرسة الملف قبل المتابعة.";
                } else {
                  context = (request.verbatim ? textPages : medStepStudyPages(textPages)).map(page =>
                    "— الصفحة " + page.pageNumber + " —\n" + String(page.text || "").trim()
                  ).join("\n\n");
                  sourcePages = textPages.map(page => Number(page.pageNumber));
                  fullLectureTaskResult = {
                    pageCount: expectedPageCount,
                    textPageCount: textPages.length, emptyPages,
                    imageOnlyPages: coverage.imageOnlyPages, uncertainPages: coverage.uncertainPages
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
          if (wantsFullSummary && !request.pageRange && eligibleLectures.length) {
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
              if (!full || (!pages.length && !(full.pageCount && full.sourceDigest && medStepAICloudOcrEnabled()))) {
                const lectureRecord = lectures.find(item => String(item.id) === String(source.id));
                if (lectureRecord && typeof medStepAIAutoIndexLecture === "function") {
                  const indexingStartedAt = medStepAINow();
                  const repaired = await medStepAIAutoIndexLecture(lectureRecord, { retry: true, vision: useVision, requestSignal: requestController.signal });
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

              // Include missing-only lectures in the coverage denominator if
              // other selected lectures have readable text.
              if (!full && !allPages.length) continue;
              const expectedPageCount = Number(full.pageCount) || allPages.length;
              if(!full.manuallyReviewed&&
                 /^[a-f0-9]{64}$/u.test(full.sourceDigest||"")&&allPages.some(medStepAISummaryNeedsRecoveredText)&&medStepAICloudOcrEnabled()){
                try{
                  const rows=await medStepAICloudOcrRequest(medStepAIRecoveryView(String(source.id)),null,"text",
                    AbortSignal.any([requestController.signal,AbortSignal.timeout(3000)]));
                  if(!isCurrentRequest())return;
                  allPages=medStepAISummaryRecoveredPages(full,rows);
                  pages=allPages.filter(page=>String(page.text||"").trim());
                }catch{/* Keep the original index and do not delay the summary. */}
              }
              const augmented=await medStepAIWithFigureEvidence(source.id,{...full,pages:allPages},null,requestController.signal);
              if(!isCurrentRequest())return;
              allPages=augmented.pages;
              pages=allPages.filter(page=>String(page.text||"").trim());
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
                lectureId: String(source.id), indexedAt: full.indexedAt,
                subject: resolveLectureSubject(source.subject || full.subject),
                pageCount: expectedPageCount,
                staleExtraction: Number(full.engineVersion) < (window.MedStepAIEngine.compatibleExtractionVersion || window.MedStepAIEngine.extractionVersion),
                pages,
                imageOnlyPages: allPages.filter(page => page.imageOnly && !String(page.text || "").trim()).map(page => page.pageNumber),
                emptyPages
              });
            }
            if (summarySources.length) {
              subject = summarySources.map(item => item.name || "محاضرة بلا عنوان").join("، ");
            }
          }
          if (!wantsFullSummary && !request.pageRange && !wantsFullLectureTasks && !context && eligibleLectures.length) {
            const retrievalQuestion=medStepAITopicForRetrieval(question,previousHistory);
            const perLectureResults = await Promise.all(eligibleLectures.map(async item => {
              const { matches, knowledge, uncertainPages } = await medStepAISearchSharedKnowledge(item.id, retrievalQuestion);
              const annotatedMatches = matches.map(match => ({ ...match, text:medStepStudyText(match.text), extractionUncertain: uncertainPages.includes(Number(match.pageNumber)) })).filter(match=>match.text);
              const relevant = window.MedStepAIEngine.filterRelevantResults
                ? window.MedStepAIEngine.filterRelevantResults(annotatedMatches, { limit: id ? 10 : 8 })
                : annotatedMatches.filter(match => Number(match.queryCoverage) >= 0.2).slice(0, id ? 6 : 4);
              return relevant.map(match => Object.assign({}, match, {
                lectureId: String(item.id),
                lectureName: item.name || "محاضرة بلا عنوان",
                text: "المحاضرة: " + (item.name || "محاضرة بلا عنوان") + "\n" + medStepAISharedMatchText(match, knowledge),
                extractionUncertain: uncertainPages.includes(Number(match.pageNumber))
              }));
            }));
            if (!isCurrentRequest()) return;
            // The final context assembler balances all subquestions across
            // lectures before enforcing its own total budget.
            const relevantMatches = perLectureResults.flat();
            if (window.MedStepAIEngine.assembleLectureContext) {
              const engine=window.MedStepAIEngine;
              const assembled = engine.assembleStudyQuestionContext
                ? engine.assembleStudyQuestionContext(relevantMatches,retrievalQuestion,{
                  maxChunks:id?6:8,compact:Boolean(retrievalQuestion===question&&id&&selectedIds.length===1&&request.tasks.length===1&&["answer","explain"].includes(request.tasks[0]))
                })
                : engine.assembleLectureContext(relevantMatches,{maxChunks:id?6:8,maxChars:10500});
              context = assembled.context;
              sourcePages = assembled.sourcePages;
              retrievalNotice = medStepAISharedReadingNotice(assembled.selected);
              if (window.MedStepAIEngine.evaluateEvidenceCoverage) {
                evidenceCoverage = window.MedStepAIEngine.evaluateEvidenceCoverage(retrievalQuestion, assembled.selected);
              }
            } else {
              const selected = relevantMatches.slice().sort((a, b) => a.pageNumber - b.pageNumber);
              context = selected.map(item => "— الصفحة " + Number(item.pageNumber || 1) + " —\n" + String(item.text || "")).join("\n\n").slice(0, 10500);
              sourcePages = Array.from(new Set(selected.map(item => Number(item.pageNumber)).filter(Boolean)));
              retrievalNotice = medStepAISharedReadingNotice(selected);
              if (window.MedStepAIEngine.evaluateEvidenceCoverage) {
                evidenceCoverage = window.MedStepAIEngine.evaluateEvidenceCoverage(retrievalQuestion, selected);
              }
            }
          }
          // Only an explicit overview may have a small excerpt fallback. Do
          // not use unrelated first pages to answer a specific question.
          if (!wantsFullSummary && !request.pageRange && !wantsFullLectureTasks && !context && eligibleLectures.length &&
              !medStepAIBroadLectureOverview(question)) retrievalNoMatch = true;
          if (!wantsFullSummary && !request.pageRange && !wantsFullLectureTasks && !context && eligibleLectures.length &&
              medStepAIBroadLectureOverview(question)) {
            const perLectureBudget = Math.floor(3500 / eligibleLectures.length);
            const fallbackParts = [];
            for (const item of eligibleLectures) {
              const full = await medStepAIReadSharedKnowledge(item.id, { includeTerms: false });
              if (!isCurrentRequest()) return;
              const pages = medStepStudyPages(full.coverage.textPages);
              if (!pages.length) continue;
              const pageText = pages.map(page => "— الصفحة " + page.pageNumber + " —\n" + page.text).join("\n\n");
              const heading="المحاضرة: " + (item.name || "محاضرة بلا عنوان") + "\n";
              const excerpt = pageText.slice(0, Math.max(0,perLectureBudget-heading.length-2));
              if (excerpt.trim() && excerpt.includes(" —\n")) {
                fallbackParts.push(heading + excerpt);
                const pageNumbers = pages.filter(page => excerpt.includes("— الصفحة " + page.pageNumber + " —")).map(page => Number(page.pageNumber)).filter(Boolean);
                sourcePages = sourcePages.concat(pageNumbers);
                const notice = medStepAISharedReadingNotice(pageNumbers.map(pageNumber => ({
                  lectureName: item.name, pageNumber, extractionUncertain: full.coverage.uncertainPages.includes(pageNumber)
                })));
                if (notice) retrievalNotice += (retrievalNotice ? "\n" : "") + notice;
              }
            }
            if (fallbackParts.length) {
              context = fallbackParts.join("\n\n");
              sourcePages = Array.from(new Set(sourcePages)).slice(0, 30);
              retrievalNotice = "نظرة أولية من مقتطفات محدودة؛ للحصول على تغطية جميع الصفحات اطلب تلخيص المحاضرة كاملة." + (retrievalNotice?"\n"+retrievalNotice:"");
            }
          }
          if (selectedIds.length && eligibleLectures.length) subject = "المحاضرات المحددة: " + eligibleLectures.map(item => item.name || "محاضرة بلا عنوان").join("، ");
        } catch (contextError) {
          if (!isCurrentRequest()) return;
          if ((request.wholeLecture || request.verbatim) && !request.pageRange && !wantsFullSummary) fullLectureTaskError = "تعذّر قراءة المحاضرة كاملة من الفهرس.";
          if (request.pageRange) pageRangeError = "تعذّر قراءة الصفحات المطلوبة من الفهرس.";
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

      if (request.pageRange && !pageRangeResult && !pageRangeError) pageRangeError = "تعذّر تجهيز الصفحات المحددة.";
      if (pageRangeError) {
        if (!isCurrentRequest()) return;
        await medStepAIAddAssistantMessage({ text: pageRangeError, aiGenerated: true }, timing);
        if (!isCurrentRequest()) return;
        const status = document.getElementById("medstepAIStatus");
        if (status) status.textContent = "تعذّر تجهيز نطاق الصفحات المطلوب.";
        return;
      }

      if (request.verbatim && context && (pageRangeResult || fullLectureTaskResult)) {
        if (!isCurrentRequest()) return;
        await medStepAIAddAssistantMessage({
          text: context, verbatim: true, sourcePages, sourceLectureId: id,
          hasReplacementChars: /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/u.test(context),
          sourceNote: "النص المستخرج من " + sourcePages.length + " صفحة" +
            ((pageRangeResult || fullLectureTaskResult)?.imageOnlyPages?.length ? " · صور بلا نص: " + (pageRangeResult || fullLectureTaskResult).imageOnlyPages.join("، ") : "") +
            ((pageRangeResult || fullLectureTaskResult)?.uncertainPages?.length ? " · نص يحتاج مراجعة: " + (pageRangeResult || fullLectureTaskResult).uncertainPages.join("، ") : "")
        }, timing);
        return;
      }

      if (localOrganize && pageRangeResult) {
        const organized = (window.MedStepAILayoutEngine?.organizeStoredText || window.MedStepAIEngine.organizeText)(context);
        await medStepAIAddAssistantMessage({
          text: organized.text, organized: true, sourcePages, sourceLectureId: id,
          sourceNote: medStepAITextCoverageNotice(pageRangeResult),
          headingCount: organized.headingCount, paragraphCount: organized.paragraphCount,
          bulletCount: organized.bulletCount, hasReplacementChars: /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/u.test(organized.text)
        }, timing);
        return;
      }

      if (wantsFullSummary) {
        if (!fullSummarySources.length) {
          if (!isCurrentRequest()) return;
          await medStepAIAddAssistantMessage({
            text: selectedIds.length ? "لم أجد نصاً مفهرساً كافياً. اختر المحاضرة واضغط «استخراج PDF / OCR»، ثم اعتمد النص وأعد الطلب." : "حدّد المحاضرة التي تريد تلخيصها من «محاضراتي» ثم أعد الطلب.",
            aiGenerated: true
          }, timing);
          if (!isCurrentRequest()) return;
          const status = document.getElementById("medstepAIStatus");
          if (status) status.textContent = "لا توجد صفحات مفهرسة قابلة للتلخيص.";
          return;
        }
        const summary = await medStepAIGenerateFullLectureAnswer(
          question, fullSummarySources, subject, timing, isCurrentRequest, requestController.signal,
          { memorize: request.memorize, outputPages: request.outputPages, requireEvidence: true,
            explain: request.tasks.includes("explain") && !request.tasks.includes("summarize"),
            economy: medStepAIUsesCompactSummary(request, question, fullSummarySources.reduce((n,source)=>n+source.pageCount,0)) }
        );
        if (!isCurrentRequest()) return;
        let visualRegions=[];
        if(id&&medStepAICloudOcrEnabled()) {
          try {visualRegions=medStepAIClassifiedRegions(await medStepAICloudOcrRequest(medStepAIRecoveryView(id),null,"visual")).filter(region=>!request.pageRange||medStepAIRequestedPageNumbers(request.pageRange).includes(region.page));}catch{}
        }
        if (!isCurrentRequest()) return;
        await medStepAIAddAssistantMessage({
          text: summary.answer,
          ...(visualRegions.length?{visualRegions}:{}),
          pageCount: summary.pageCount,
          sourceLectureId: id,
          sourcePages: summary.hasContent ? summary.processedPages : [],
          aiGenerated: true,
          hasReplacementChars: fullSummarySources.some(source => source.pages.some(page => /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD\p{Co}]/u.test(page.text))),
          sourceNote: summary.status + (request.tasks.includes("explain") && !request.tasks.includes("summarize") ? " · صفحات مشروحة: " : " · صفحات ملخّصة: ") +
            summary.summarizedPageCount + " من " + summary.studyPageCount + (summary.economy ? " · فحص آلي أساسي دون تدقيق مستقل" :
            " · صفحات اجتازت الفحص: " + summary.verifiedPageCount + " من " + summary.studyPageCount) +
            (summary.imageOnlyPageCount ? " · صفحات مصورة للمراجعة: " + summary.imageOnlyPageCount : "")
        }, timing);
        if (!isCurrentRequest()) return;
        const status = document.getElementById("medstepAIStatus");
        if (status) status.textContent = summary.hasContent ? "" : summary.status;
        return;
      }

      if (!wantsFullSummary && selectedIds.length && retrievalNoMatch && !context.trim()) {
        if (!isCurrentRequest()) return;
        await medStepAIAddAssistantMessage({
          text:"بحثت في النصوص المفهرسة للمحاضرات المحددة، ولم أجد مقطعًا مرتبطًا بالسؤال بما يكفي. جرّب كتابة المصطلح بطريقة أخرى أو بالإنجليزية، أو حدّد صفحته. يمكنك أيضًا إلغاء تحديد المحاضرة لطلب شرح عام مستقل عنها."
        },timing);
        if (isCurrentRequest()) {const status=document.getElementById("medstepAIStatus");if(status)status.textContent="لم يُعثر على مقتطف مناسب للسؤال.";}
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

      if (context.trim() && sourcePages.length) localEvidence = { context, sourcePages };
      medStepAISetThinkingState("يحضّر الإجابة");
      let answer;
      let compoundResult = null;
      const directPageAnswer = pageRangeResult && request.tasks.length===1 && request.tasks[0]==="answer";
      if (!directPageAnswer && (request.tasks.length > 1 || Boolean(pageRangeResult) || Boolean(fullLectureTaskResult))) {
        compoundResult = await medStepAIExecuteCompoundTasks(question, request, context, subject, {
          history: previousHistory,
          evidenceCoverage,
          fullPageContext: Boolean(pageRangeResult || fullLectureTaskResult),
          mode: medStepAIMode,
          page: medStepAIMode === "guide" ? getMedStepAIPageContext().pageName : "",
          signal: requestController.signal,
          timing
        });
        answer = compoundResult.answer;
      } else {
        const prompt = request.directCards ? question + "\nالمخرجات بطاقات فقط بالعدد المطلوب. اكتب لكل بطاقة سطرين فقط، الأول يبدأ بـ «س» والثاني بـ «ج». التزم بالمصدر دون أي أقسام إضافية." :
          directPageAnswer ? question + "\nأجب عن كل أجزاء السؤال فقط من الصفحات المرفقة. لا تسرد بقية الجدول. حافظ على الرموز والأرقام كما وردت." : question;
        answer = await medStepAICallAssistant(prompt, context, subject, {
          history: directPageAnswer ? [] : previousHistory,
          evidenceCoverage,
          readingFormat: !directPageAnswer,
          mode: medStepAIMode,
          page: medStepAIMode === "guide" ? getMedStepAIPageContext().pageName : "",
          signal: requestController.signal,
          timing
        });
      }
      if (!isCurrentRequest()) return;
      await medStepAIAddAssistantMessage({
        text: [medStepAITextCoverageNotice(pageRangeResult || fullLectureTaskResult), retrievalNotice, answer].filter(Boolean).join("\n\n"), sourcePages, aiGenerated: true,
        studySheet: Boolean(context) || medStepAIMode === "study", sourceLectureId: id,
        pageCount: fullLectureTaskResult ? fullLectureTaskResult.pageCount : 0,
        sourceNote: pageRangeResult
          ? ("الصفحات " + pageRangeResult.rangeLabel +
            " · نص مستخرج في " + pageRangeResult.textPageCount + " من " + pageRangeResult.requestedCount + " صفحات" +
            (pageRangeResult.emptyPages.length ? " · بلا نص: " + pageRangeResult.emptyPages.join("، ") : "") +
            (compoundResult?.coverage ? " · عولجت فعلياً: " + compoundResult.coverage.processedPages.length + " صفحة (" + (compoundResult.coverage.processedPages.join("، ") || "لا شيء") + ")" +
              (compoundResult.coverage.failedPages.length ? " · فشل في صفحات: " + compoundResult.coverage.failedPages.join("، ") : "") +
              " · الأجزاء: " + compoundResult.coverage.completedParts + "/" + compoundResult.coverage.totalParts +
              " · الدمج النهائي: " + (compoundResult.coverage.mergeCompleted ? "نجح" : "لم يكتمل") : " · لا يتوفر سجل تنفيذ تفصيلي"))
          : fullLectureTaskResult
            ? ("نص مستخرج في " + fullLectureTaskResult.textPageCount + " من " + fullLectureTaskResult.pageCount +
              " صفحة" + (compoundResult?.coverage ? " · الأجزاء المنجزة " + compoundResult.coverage.completedParts +
                "/" + compoundResult.coverage.totalParts : ""))
            : (context ? "من المحاضرات المحددة" : "")
      }, timing);
      if (!isCurrentRequest()) return;
      const status = document.getElementById("medstepAIStatus");
      if (status) status.textContent = compoundResult && !compoundResult.complete
        ? "اكتملت معالجة جزء من الطلب. راجع ملاحظات التغطية داخل الرد."
        : (compoundResult ? "اكتملت جميع مراحل الطلب المركّب." : (medStepAIMode === "guide" ? "الصفحة الحالية: " + getMedStepAIPageContext().pageName : (context ? "إجابة مدعومة بمصادر من " + (selectedIds.length ? "المحاضرات المحددة." : "مكتبتك.") : "إجابة عامة بلا نص مرفق من محاضراتك.")));
    }
  } catch (error) {
    if (isCurrentRequest()) {
      console.error("MedStep AI request error:", error);
      const quota = medStepAIIsQuotaError(error);
      const notice = quota ? medStepAIQuotaNotice(medStepAIStartQuotaCooldown(error)) : "";
      const excerpts = medStepAIAllowsExcerptFallback(question, request) && localEvidence && medStepAIMayUseLocalStudy(error)
        ? medStepAIExtractSummaryPoints(localEvidence.context, 5) : [];
      if (excerpts.length) {
        await medStepAIAddAssistantMessage({
          text: "### مقتطفات من المحاضرة\n\n" + (quota ? "نفدت الحصة اليومية." : "توليد الشرح متعذّر مؤقتًا.") +
            " هذه مقتطفات للمراجعة من النص المتاح.\n\n" + excerpts.map(line => "- " + line).join("\n"),
          sourceLectureId: id, sourcePages: localEvidence.sourcePages, aiGenerated: true, studySheet: true
        }, timing);
      } else {
        await medStepAIAddAssistantMessage({ text: notice || (medStepAIMayUseLocalStudy(error) && !medStepAIAllowsExcerptFallback(question, request)
            ? "تعذّر توليد الإجابة المطلوبة مؤقتًا. لم أستبدلها بمقتطفات من المحاضرة. أعد المحاولة بعد قليل."
            : error?.message || "حدث خطأ أثناء معالجة الطلب."), aiGenerated: true }, timing);
      }
      if (isCurrentRequest()) {
        const status = document.getElementById("medstepAIStatus");
        if (status) status.textContent = excerpts.length ? "عُرضت مقتطفات من المحاضرة." :
          quota ? "نفدت الحصة اليومية مؤقتًا." : "تعذّر إكمال الإجابة المطلوبة.";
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

const subjectCoverPrefix = "medstep_subject_cover:";
const subjectCoverReads = new Map();

function customSubjectCover(key) {
  try {
    const image = localStorage.getItem(subjectCoverPrefix + key) || "";
    return /^data:image\/jpeg;base64,[a-z0-9+/=]+$/i.test(image) ? image : "";
  } catch { return ""; }
}

async function chooseSubjectCover(event) {
  const input = event.target;
  const file = input.files?.[0];
  const key = input.dataset.subjectCover;
  input.value = "";
  if (!file || !key) return;
  if (!["image/png", "image/jpeg", "image/webp", "image/avif"].includes(file.type) || file.size > 10 * 1024 * 1024) {
    await medStepAlert("اختر صورة JPG أو PNG أو WebP أو AVIF بحجم لا يتجاوز ١٠ ميغابايت.");
    return;
  }
  const operation = Symbol();
  subjectCoverReads.set(key, operation);
  let image;
  try {
    image = await createImageBitmap(file);
    if (subjectCoverReads.get(key) !== operation) return;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 192;
    const size = Math.min(image.width, image.height);
    const context = canvas.getContext("2d");
    if (!context || !size) throw new Error("Invalid cover");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 192, 192);
    context.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 192, 192);
    localStorage.setItem(subjectCoverPrefix + key, canvas.toDataURL("image/jpeg", .8));
    renderLectures();
    focusSubjectCoverPicker(key);
  } catch {
    await medStepAlert("تعذّر حفظ صورة المادة على هذا الجهاز.");
  } finally {
    image?.close();
    if (subjectCoverReads.get(key) === operation) subjectCoverReads.delete(key);
  }
}

function focusSubjectCoverPicker(key) {
  for (const input of document.querySelectorAll("[data-subject-cover]")) {
    if (input.dataset.subjectCover === key) input.previousElementSibling?.focus();
  }
}

async function resetSubjectCover(button) {
  const key = button.dataset.resetSubjectCover;
  subjectCoverReads.delete(key);
  try {
    localStorage.removeItem(subjectCoverPrefix + key);
    renderLectures();
    focusSubjectCoverPicker(key);
  } catch {
    await medStepAlert("تعذّرت إعادة صورة المادة التلقائية.");
  }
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

  const groups = Object.create(null);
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
    const key = studySubjectReference(subject) || subject;
    const custom = customSubjectCover(key);
    const automatic = !medStepStudyPreview && Object.keys(subjectCoverImages).find(name => subject.includes(name));
    const cover = custom || subjectCoverImages[automatic] || subjectCoverFallback;
    return `
    <section class="lecture-subject-group">
      <div class="lecture-group-heading">
        <div class="lecture-group-title">
          <button type="button" class="lecture-subject-cover-picker" onclick="this.nextElementSibling.click()" aria-label="${custom ? "تغيير" : "إضافة"} صورة مادة ${escapeAttr(subject)}">
            <img class="lecture-subject-cover" src="${cover}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${subjectCoverFallback}'">
            <span aria-hidden="true">+</span>
          </button>
          <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" data-subject-cover="${escapeAttr(key)}" onchange="chooseSubjectCover(event)" hidden>
          <h4>${escapeHTML(subject)}</h4>
          ${custom ? `<button type="button" class="lecture-subject-cover-reset" data-reset-subject-cover="${escapeAttr(key)}" onclick="resetSubjectCover(this)">إزالة الصورة</button>` : ""}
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
              ? `<img class="lecture-file-thumbnail" src="${escapeAttr(lec.thumbnailDataUrl)}" alt="صورة مصغرة لمحاضرة ${escapeAttr(lec.name)}" loading="lazy">`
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
            ${medStepStudyPreview ? "" : `<span class="lecture-folder-meta">${escapeHTML(lec.sizeKB)} KB</span>`}
            ${lec.pdfSync ? `<small class="lecture-preparation" role="status">${lecturePdfSyncLabel(lec.pdfSync)}</small>` : ""}
            ${lectureDeleteRequests.has(String(lec.id)) ? '<small role="status">جارٍ حذف المحاضرة…</small>' :
              lec.deletingPdf ? '<small role="status">الحذف لم يكتمل · أعد محاولة الحذف من الخيارات</small>' : ""}
            ${lec.pdfSync === "blocked" && !lec.deletingPdf ? `<button type="button" class="btn-small-ghost" onclick="retryLecturePdfSync(event, &quot;${escapeAttr(lec.id)}&quot;)">إعادة المزامنة</button>` : ""}
            ${(!medStepStudyPreview || medStepStudyPreview.savePdf) && isLecturePdf(lec) ? renderLecturePreparation(lec.id) : ""}
            <button type="button" class="lecture-folder-menu-trigger" aria-label="خيارات ${escapeAttr(lec.name)}" aria-haspopup="true" aria-expanded="false" title="خيارات المحاضرة">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="19" r="1.6" fill="currentColor"/></svg>
            </button>
            <div class="lecture-folder-context" role="group" aria-label="خيارات المحاضرة">
              <button type="button" class="lecture-folder-delete" data-lecture-id="${escapeAttr(lec.id)}" ${lectureDeleteRequests.has(String(lec.id)) ? "disabled" : ""}>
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

function lecturePdfSyncLabel(state) {
  if (state === "pending") return "محفوظ على هذا الجهاز · بانتظار المزامنة";
  if (state === "blocked") return "محفوظ على هذا الجهاز · تعذّرت المزامنة";
  return "";
}

async function retryLecturePdfSync(event, id) {
  event.stopPropagation();
  try {
    await medStepStudyPreview?.retryPdf(id);
  } catch {
    await medStepAlert("تعذّرت إعادة المزامنة. تأكّد من اتصالك وحاول مجددًا.");
  }
}

function renderLecturePreparation(lectureId) {
  const id = String(lectureId);
  const info = lecturePreparation.get(id);
  const retry = ["error", "partial"].includes(info?.state);
  return `<span class="lecture-preparation" data-lecture-preparation="${escapeAttr(id)}" ${info ? "" : "hidden"}>
    <small>${escapeHTML(info?.label || "")}</small>
    <button type="button" onclick="retryLecturePreparation(event, &quot;${escapeAttr(id)}&quot;)" ${retry ? "" : "hidden"}>إعادة التجهيز</button>
  </span>`;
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
  void deletePreparedLecture(id).catch(error => console.warn("Lecture source cleanup failed:", error));
  renderLectures();
  void renderLectureStorageInfo();
}

async function deleteLecture(id) {
  id = String(id);
  const lecture = lectures.find(item => String(item.id) === id);
  if (!lecture || lectureDeleteRequests.has(id)) return;
  const accepted = await medStepConfirm(
    "هل تريد حذف «" + (lecture.name || "هذه المحاضرة") + "» من المكتبة؟ لا يمكن التراجع عن حذف الملف. ستبقى البطاقات والاختبارات والملاحظات المرتبطة.",
    "تأكيد حذف المحاضرة"
  );
  if (!accepted || lectureDeleteRequests.has(id)) return;
  const scope = lectureSourceSession();
  lectureDeleteRequests.add(id);
  closeLectureDeleteMenus();
  if (medStepStudyPreview) {
    try {
      if (!medStepStudyPreview.deleteLecture) throw new Error("الحذف من الحساب غير متاح في هذه النسخة.");
      // Cancel background requests immediately, but don't wait for the global AI queue.
      for (const jobs of [medStepAIOrganizationJobs, medStepAIReviewJobs, medStepAIIndexingByLecture]) jobs.get(id)?.controller?.abort();
      for (const node of document.querySelectorAll(".lecture-folder-tile")) {
        if (node.querySelector(".lecture-folder-delete")?.dataset.lectureId === id) node.setAttribute("aria-busy", "true");
      }
      setLecturePreparation(id, "processing", "جارٍ حذف المحاضرة…");
      await medStepStudyPreview.deleteLecture(id);
      if (scope !== lectureSourceSession()) return;
      if (activeLectureDetailsId === id) closeLectureDetails();
      if (activePdfReader?.lectureId === id) closeLectureReader();
      void deletePreparedLecture(id).catch(error => console.warn("Lecture source cleanup failed:", error));
    } catch (error) {
      if (scope === lectureSourceSession()) {
        lecturePreparation.delete(id);
        refreshLecturePreparationIndicator();
        renderLectures();
        void medStepAlert(error?.message || "تعذّر حذف المحاضرة من الحساب. أعد المحاولة.");
      }
    } finally {
      lectureDeleteRequests.delete(id);
      if (scope === lectureSourceSession()) renderLectures();
    }
    return;
  }
  const previousLectures = [...lectures];
  lectures = lectures.filter(item => String(item.id) !== id);
  if (!saveLecturesToStorage()) {
    lectures = previousLectures;
    lectureDeleteRequests.delete(id);
    return;
  }
  const fileUrl = sessionLectureUrls.get(id);
  if (fileUrl) { URL.revokeObjectURL(fileUrl); sessionLectureUrls.delete(id); }
  if (activeLectureDetailsId === id) closeLectureDetails();
  if (activePdfReader?.lectureId === id) closeLectureReader();
  lectureDeleteRequests.delete(id);
  void deletePreparedLecture(id).catch(error => console.warn("Lecture source cleanup failed:", error));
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
  window.MedStepAccountPreferences?.changed();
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
    await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
    await showMedStepNotification("MedStep", {
      body: "تم إعداد إشعارات المتصفح بنجاح.",
      tag: "medstep-test-notification"
    });
  } catch (error) {
    console.error("MedStep notification error:", error);
    medStepAlert("تعذّر إرسال الإشعار. تأكد من فتح الموقع في Chrome وأنه غير محظور من إعدادات الهاتف.");
  }
}

async function showMedStepNotification(title, { body, tag }) {
  const options = {
    body, tag,
    icon: "/assets/medstep-app-192.png?v=20261215-ring",
    badge: "/assets/medstep-notification-badge.png?v=20261215-ring"
  };
  const registration = await navigator.serviceWorker?.getRegistration();
  if (registration?.active) return registration.showNotification(title, options);
  new Notification(title, options);
}

function syncMedStepChromeColor() {
  const meta = document.querySelector('meta[name="theme-color"]');
  const color = getComputedStyle(document.body).getPropertyValue("--medstep-chrome-color").trim();
  if (meta && color) meta.content = color;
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
  syncMedStepChromeColor();
  syncThemeIcon();
  try {
    localStorage.setItem(STORAGE_KEYS.theme, isLight ? "light" : "dark");
  } catch (e) {}
  window.MedStepAccountPreferences?.changed();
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
  syncMedStepChromeColor();
  const selector = document.getElementById("paletteSelect");
  if (selector) selector.value = selectedPalette;
  try {
    localStorage.setItem(STORAGE_KEYS.palette, selectedPalette);
  } catch (e) {}
  window.MedStepAccountPreferences?.changed();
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
  if (medStepStudyPreview) return false;
  try { localStorage.setItem(MANUAL_QUIZZES_KEY, JSON.stringify(manualQuizzes)); return true; }
  catch (error) { medStepAlert("تعذّر حفظ الاختبار. قد تكون مساحة التخزين ممتلئة."); return false; }
}
function addManualQuestion() {
  if (!medStepRequireStudent(addManualQuestion)) return;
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
let pendingAccountQuiz = null;
let savingAccountQuiz = false;

async function saveManualQuiz() {
  if (!medStepRequireStudent(() => void saveManualQuiz())) return;
  const title=document.getElementById("manualQuizTitle").value.trim(), subject=studySubjectReference(document.getElementById("manualQuizSubject").value), lectureId=document.getElementById("manualQuizLecture")?.value || null, status=document.getElementById("manualQuizStatus");
  const durationMinutes = Math.min(300, Math.max(1, Number(document.getElementById("manualQuizDuration")?.value) || 25));
  if(!title||!manualQuizDraft.length){status.textContent="أدخل اسم الاختبار وأضف سؤالاً واحداً على الأقل.";status.className="quiz-settings-status is-warning";return;}
  const draft = { title, subject, lectureId, durationMinutes, questions: manualQuizDraft.map(q => ({ ...q })) };
  if (medStepStudyPreview) {
    if (savingAccountQuiz || !medStepStudyPreview.active) return;
    const identity = JSON.stringify(draft);
    if (pendingAccountQuiz?.identity !== identity) {
      pendingAccountQuiz = { identity, quiz: { ...draft, id: crypto.randomUUID(), createdAt: new Date().toISOString() } };
    }
    const editor = document.getElementById("manualQuizPanel");
    savingAccountQuiz = true;
    editor.inert = true;
    status.textContent = "جارٍ حفظ الاختبار في حسابك…";
    try {
      await medStepStudyPreview.saveQuiz(pendingAccountQuiz.quiz);
      if (!medStepStudyPreview.active) return;
      pendingAccountQuiz = null;
    } catch {
      if (medStepStudyPreview.active) {
        status.textContent = "تعذّر الحفظ. بقيت مسودة الاختبار مفتوحة لتعيد المحاولة.";
        status.className = "quiz-settings-status is-warning";
      }
      return;
    } finally {
      editor.inert = false;
      savingAccountQuiz = false;
    }
  } else {
    try { localStorage.setItem("medstep_last_manual_quiz_lecture_id", lectureId || ""); } catch (error) {}
    manualQuizzes.unshift({ ...draft, id: generateUniqueId(), createdAt: new Date().toISOString() });
    if(!persistManualQuizzes()){manualQuizzes.shift();return;}
  }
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
    <button type="button" class="card-library-crumb" onclick="openManualQuizSubject(${escapeAttr(JSON.stringify(manualQuizLibrarySubject))})">${escapeHTML(manualQuizLibrarySubject)}</button>
    ${manualQuizLibraryLectureId ? '<span class="card-library-separator">/</span><span class="card-library-path is-current">'+(lecture ? escapeHTML(lecture.name || "محاضرة بلا عنوان") : "اختبارات غير مرتبطة بمحاضرة")+'</span>' : ""}
  `;
}

function renderManualQuizzes() {
  renderQuizLandingLibrary();
  renderLectureProgressStats();
  const box = document.getElementById("manualQuizList");
  if (!box) return;
  renderManualQuizLibraryNavigation();
  const subjects = [...new Set(manualQuizzes.map(q => resolveLectureSubject(q.subject)))]
    .sort((a, b) => a.localeCompare(b, "ar"));

  if (!manualQuizLibrarySubject) {
    box.className = "card-library-list";
    box.innerHTML = subjects.length ? subjects.map(subject => {
      const count = manualQuizzes.filter(q => resolveLectureSubject(q.subject) === subject).length;
      return `<button type="button" class="card-library-row" onclick="openManualQuizSubject(${escapeAttr(JSON.stringify(subject))})">
        <span class="card-library-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg></span>
        <span class="card-library-row-title">${escapeHTML(subject)}</span>
        <span class="card-library-row-count">${count} اختبار</span>
        <span class="card-library-chevron">‹</span>
      </button>`;
    }).join("") : '<p class="card-library-empty">لا توجد اختبارات محفوظة بعد.</p>';
    return;
  }

  const subjectQuizzes = manualQuizzes.filter(q => resolveLectureSubject(q.subject) === manualQuizLibrarySubject);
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
    return '<article class="manual-quiz-card"><div><span class="manual-quiz-subject">'+escapeHTML(resolveLectureSubject(q.subject))+'</span><h4>'+escapeHTML(q.title)+'</h4>'+lectureLabel+'<p>'+q.questions.length+' سؤال</p></div><div class="manual-quiz-actions"><button type="button" class="btn btn-primary" onclick="startManualQuiz(&quot;'+escapeAttr(q.id)+'&quot;)">ابدأ الاختبار</button><button type="button" class="btn-small-ghost" onclick="deleteManualQuiz(&quot;'+escapeAttr(q.id)+'&quot;)">حذف</button></div></article>';
  }).join("") : '<p class="card-library-empty">لا توجد اختبارات في هذا القسم.</p>';
}
async function deleteManualQuiz(id) {
  if (!(await medStepConfirm("هل تريد حذف هذا الاختبار؟"))) return;
  if (medStepStudyPreview) {
    try { await medStepStudyPreview.deleteQuiz(id); }
    catch { if (medStepStudyPreview.active) medStepAlert("تعذّر حذف الاختبار. أعد المحاولة."); }
    return;
  }
  const old = manualQuizzes;
  manualQuizzes = manualQuizzes.filter(q => String(q.id) !== String(id));
  if (!persistManualQuizzes()) manualQuizzes = old;
  renderManualQuizzes();
}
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
let accountQuizCompletion = null;

function getSelectedQuizMode(source = focusQuizSource) {
  if (source === "study-review" || source === "nuwa-review") return "training";
  const selectorId = document.body.classList.contains("student-study") ? "studentQuizRunMode" : source === "manual" ? "manualQuizRunMode" : "quizRunMode";
  return document.getElementById(selectorId)?.value === "exam" ? "exam" : "training";
}

function startFocusQuiz(quiz, source) {
  if (!medStepRequireStudent(() => startFocusQuiz(quiz, source))) return;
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

  accountQuizCompletion = null;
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
        <div><span class="focus-quiz-eyebrow">${mode === "exam" ? "وضع امتحاني" : "وضع تدريبي"}</span><h2>${escapeHTML(focusQuiz.title || "اختبار MedStep")}</h2><p>${escapeHTML(focusQuiz.subject ? resolveLectureSubject(focusQuiz.subject) : focusQuizSource === "manual" ? "اختبار يدوي" : ["study-review", "nuwa-review"].includes(focusQuizSource) ? "مراجعة دراسية" : "اختبار ذكي")}</p></div>
        <button type="button" class="btn-small-ghost" onclick="closeFocusQuiz(true)"><span class="medstep-close-icon" aria-hidden="true"></span> إنهاء</button>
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

async function restartCompletedFocusQuiz() {
  if (!focusQuiz) return;
  const quizToRestart = focusQuiz;
  const sourceToRestart = focusQuizSource;
  if (medStepStudyPreview && !(await canLeaveAccountQuizResult())) return;
  if (focusQuiz !== quizToRestart) return;
  startFocusQuiz(quizToRestart, sourceToRestart);
}

async function canLeaveAccountQuizResult() {
  if (!accountQuizCompletion) return true;
  if (accountQuizCompletion.saving) return false;
  return accountQuizCompletion.saved || await medStepConfirm("النتيجة غير محفوظة في الحساب. هل تريد المغادرة؟");
}

async function saveAccountQuizResult() {
  const completion = accountQuizCompletion;
  if (!medStepStudyPreview?.active || !completion || completion.saving || completion.saved) return;
  const status = document.getElementById("studentQuizCompletionStatus");
  const retry = document.getElementById("studentQuizRetry");
  completion.saving = true;
  status.textContent = "جارٍ حفظ النتيجة في حسابك…";
  retry.hidden = true;
  try {
    await medStepStudyPreview.saveResult(completion.result);
    completion.saved = true;
    if (accountQuizCompletion === completion) status.textContent = "تم حفظ النتيجة في حسابك.";
  } catch {
    if (accountQuizCompletion === completion) {
      status.textContent = "تعذّر حفظ النتيجة. أعد المحاولة قبل المغادرة.";
      retry.hidden = false;
    }
  } finally {
    completion.saving = false;
  }
}

function finishFocusQuiz() {
  if (!focusQuiz || accountQuizCompletion) return;
  const completedQuiz = focusQuiz;
  const completedQuestions = completedQuiz.questions;
  const completedAnswers = [...focusQuizAnswers];
  stopTimerInterval();
  restoreTimerControls();
  const overlay = document.getElementById("quizFocusOverlay");
  const total = focusQuiz.questions.length;
  const score = focusQuiz.questions.reduce((sum, q, i) => sum + (focusQuizAnswers[i] === q.correctOption ? 1 : 0), 0);
  if (focusQuizSource === "manual" || focusQuizSource === "smart") {
    if (medStepStudyPreview) {
      accountQuizCompletion = { result: buildLectureQuizResult(completedQuiz, completedQuestions, completedAnswers, score) };
    } else {
      saveLectureQuizResult(completedQuiz, completedQuestions, completedAnswers, score);
      renderQuizPerformanceAnalytics();
    }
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
    ${accountQuizCompletion ? '<p id="studentQuizCompletionStatus" role="status"></p>' : ""}
    <div class="focus-result-actions"><button type="button" class="btn" onclick="restartCompletedFocusQuiz()">↻ إعادة الاختبار</button>${accountQuizCompletion
      ? '<button type="button" class="btn" id="studentQuizRetry" onclick="saveAccountQuizResult()" hidden>إعادة حفظ النتيجة</button><button type="button" class="btn btn-primary" onclick="closeFocusQuiz(false)">العودة إلى الاختبارات</button>'
      : `<button type="button" class="btn btn-primary" onclick="closeFocusQuiz(false); returnToLectureAfterQuiz(&quot;${escapeAttr(completedQuiz.lectureId || "")}&quot;)">العودة إلى المحاضرة</button>`}</div>
  </div>`;
  if (accountQuizCompletion) void saveAccountQuizResult();
}

function returnToLectureAfterQuiz(lectureId) {
  if (!lectureId) { showAppView("quizzes"); return; }
  const lecture = lectures.find(item => String(item.id) === String(lectureId));
  if (lecture) returnToLectureDetails(lecture.id);
  else showAppView("quizzes");
}

async function closeFocusQuiz(askConfirm, sessionEnded = false) {
  if (!focusQuiz) return;
  const closing = focusQuiz;
  if (medStepStudyPreview && !sessionEnded && !(await canLeaveAccountQuizResult())) return;
  if (askConfirm && !(await medStepConfirm("هل تريد إنهاء الاختبار والعودة؟", "إنهاء الاختبار"))) return;
  if (focusQuiz !== closing) return;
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
  accountQuizCompletion = null;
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
  return selectedSubject === "الكل" ? [...cards] : cards.filter(card => resolveLectureSubject(card.subject) === selectedSubject);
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

  refreshStudySubjectLists();
  renderStudyTaskLectureOptions();
  loadStudyPlannerSettings();
  renderStudyPlanner();
}

function refreshStudySubjectLists() {
  const names = getStudySubjectNames();
  for (const id of ["studyPlannerSubjects", "smartPlanSubjects"]) {
    document.getElementById(id)?.replaceChildren(...names.map(name => new Option(name, name)));
  }
}

function renderStudyTaskLectureOptions(selectedId) {
  const select = document.getElementById("studyTaskLecture");
  const subjectInput = document.getElementById("studyTaskSubject");
  if (!select) return;
  const currentId = selectedId !== undefined ? String(selectedId || "") : select.value;
  const enteredSubject = String(subjectInput?.value || "").trim();
  const resolvedSubject = enteredSubject;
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

async function addStudyTask() {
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

  let subject;
  try { subject = await enterStudySubject(subjectInput?.value.trim()); }
  catch (error) { if (status) status.textContent = error.message; return; }
  const task = {
    id: generateUniqueId(),
    title,
    subject,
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
          <span>${escapeHTML(resolveLectureSubject(task.subject))} · ${Math.max(0, Number(task.duration) || 0)} د</span>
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
            <span>📚 ${escapeHTML(resolveLectureSubject(task.subject))}</span>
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
  const recentBox = document.getElementById("homeRecentLecture");
  if (!dateEl && !recentBox) return;
  const now = new Date();
  const today = getLocalDateString(now);
  if (dateEl) dateEl.textContent = now.toLocaleDateString("ar", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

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
          return '<div class="home-task-row"><button type="button" class="home-task-check" onclick="toggleStudyTask(\'' + safeId + '\')" aria-label="إنجاز المهمة"></button><div class="home-task-copy"><strong>' + escapeHTML(task.title || "مهمة دراسية") + '</strong><span>' + escapeHTML(resolveLectureSubject(task.subject)) + ' · ' + Math.max(0, Number(task.duration) || 0) + ' دقيقة</span></div></div>';
        }).join("")
      : '<div class="home-empty-state"><span>✦</span><strong>' + (uniqueTodayTasks.length ? "أنجزت مهام اليوم كلها!" : "يومك يبدأ بخطوة") + '</strong><p>' + (uniqueTodayTasks.length ? "يمكنك الآن متابعة المراجعة أو قراءة محاضرة." : "أضف مهمة دراسية وحدد لها وقتاً من مخطط الدراسة.") + '</p><button type="button" onclick="showAppView(\'planner\')">تنظيم مهامي ←</button></div>';
  }

  if (recentBox) {
    let lastId = "";
    try { lastId = localStorage.getItem("medstep_last_lecture_id") || ""; } catch (error) {}
    const recent = lectures.find(lecture => String(lecture.id) === String(lastId)) || lectures[lectures.length - 1];
    if (recent) {
      const page = Number(getPdfReaderData()[String(recent.id)]?.page);
      const label = String(recent.id) === String(lastId) ? "متابعة المحاضرة" : "فتح المحاضرة";
      recentBox.innerHTML = '<div class="home-recent-file"><span class="home-file-icon" aria-hidden="true">▤</span><div><strong>' + escapeHTML(recent.name || "محاضرة بدون عنوان") + '</strong><span>' + escapeHTML(resolveLectureSubject(recent.subject || "غير مصنف")) + (page > 0 ? " · الصفحة " + page : "") + '</span></div></div><button type="button" class="home-resume-button">' + label + ' ←</button>';
      recentBox.querySelector("button").onclick = () => resumeHomeLecture(recent.id);
    } else {
      recentBox.innerHTML = '<div class="home-empty-state"><p>لا توجد محاضرات محفوظة بعد.</p><button type="button">إضافة محاضرة ←</button></div>';
      recentBox.querySelector("button").onclick = () => {
        closeLectureDetails();
        document.getElementById("lectureFileInput")?.click();
      };
    }
  }
}

function resumeHomeLecture(id) {
  showAppView("lectures");
  openLectureDetails(id);
  void openLecture(id);
}


function toggleMainNavigation(force) {
  const isMobile = window.matchMedia("(max-width: 760px)").matches;
  const toggle = document.getElementById("mainNavigationToggle");
  if (isMobile) {
    const wasOpen = document.body.classList.contains("main-nav-open");
    const shouldOpen = typeof force === "boolean" ? force : !wasOpen;
    document.body.classList.toggle("main-nav-open", shouldOpen);
    const more = document.getElementById("mainNavigationMore");
    for (const trigger of [toggle, more]) trigger?.setAttribute("aria-expanded", String(shouldOpen));
    if (shouldOpen && !wasOpen) document.querySelector("#mainNavigation .main-navigation-close")?.focus();
    else if (!shouldOpen && wasOpen) more?.focus();
  } else {
    if (typeof force === "boolean" && force === false) return;
    document.body.classList.toggle("main-nav-collapsed");
    if (toggle) toggle.setAttribute("aria-expanded", document.body.classList.contains("main-nav-collapsed") ? "true" : "false");
  }
}

document.getElementById("mainNavigation")?.addEventListener("keydown", event => {
  if (!document.body.classList.contains("main-nav-open")) return;
  if (event.key === "Escape") toggleMainNavigation(false);
  if (event.key !== "Tab") return;
  const actions = [...event.currentTarget.querySelectorAll("button, a[href]")].filter(action => action.getClientRects().length);
  const edge = event.shiftKey ? actions[0] : actions.at(-1);
  if (document.activeElement === edge) {
    event.preventDefault();
    (event.shiftKey ? actions.at(-1) : actions[0])?.focus();
  }
});

function showAppView(viewName) {
  if (window.matchMedia("(max-width: 760px)").matches) toggleMainNavigation(false);
  if (viewName === "quizzes" && !medStepRequireStudent(() => showAppView(viewName))) return;
  if (document.body.classList.contains("student-study") && !["cards", "lectures", "quizzes", "stats", "planner"].includes(viewName)) return;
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
  document.getElementById("mainNavigationMore")?.classList.toggle("active", ["focus", "planner", "translator"].includes(viewName));
  if (viewName === "home") renderHomeDashboard();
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
  if (!medStepRequireStudent(openQuizSetup)) return;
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
  countSelect.value = [...countSelect.options].some(option => option.value === String(quizSettings.questionCount))
    ? String(quizSettings.questionCount) : "5";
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
  if (!medStepRequireStudent(saveQuizSettings)) return;
  const lectureId=document.getElementById("quizLectureSelect")?.value||"", count=Number(document.getElementById("quizQuestionCount")?.value||5), difficulty=document.getElementById("quizDifficulty")?.value||"متوسط", status=document.getElementById("quizSettingsStatus");
  if(!lectureId){if(status){status.textContent="اختر محاضرة أولاً.";status.className="quiz-settings-status is-warning";}return;}
  quizSettings={lectureId,questionCount:count,difficulty};
  try{localStorage.setItem(STORAGE_KEYS.quizSettings,JSON.stringify(quizSettings));if(status){status.textContent="تم حفظ إعدادات التوليد.";status.className="quiz-settings-status is-success";}}
  catch(error){if(status){status.textContent="تعذّر حفظ الإعدادات في هذا المتصفح.";status.className="quiz-settings-status is-warning";}}
}

const QUIZ_WORKER_URL = "https://medstep-quiz.zeynmuhammed97.workers.dev/generate";
const QUIZ_APPROVED_STORAGE_KEY = "medstep_approved_quiz_questions";
const SMART_QUIZ_MAX_QUESTIONS = 30;
const SMART_QUIZ_BATCH_SIZE = 10;
let smartQuizMeta = null;

async function prepareSmartQuizSource(lecture, refreshOcr) {
  if (!isLecturePdf(lecture)) throw new Error("توليد الاختبارات يدعم حاليًا ملفات PDF فقط.");
  let prepared = await medStepAIAutoIndexLecture(lecture, { retry: refreshOcr });
  let indexed = await medStepAIReadSharedKnowledge(lecture.id);
  const needsRepair = indexed.coverage.missingPages.length ||
    (prepared.failedOcrPages || []).some(page => !indexed.coverage.imageOnlyPages.includes(page));
  if (prepared.reused && (refreshOcr || (needsRepair&&!(typeof medStepAICloudOcrEnabled==="function"&&medStepAICloudOcrEnabled())))) {
    prepared = await medStepAIAutoIndexLecture(lecture, { retry: true });
    indexed = await medStepAIReadSharedKnowledge(lecture.id);
  }
  const pages = typeof medStepStudyPages==="function" ? medStepStudyPages(indexed.coverage.textPages).map(page=>({...page,evidence:medStepAIEvidencePassages(page.text)})) : indexed.coverage.textPages;
  if (pages.reduce((length, page) => length + page.text.length, 0) < 100) {
    throw new Error("ما توفر نص كافٍ بعد محاولة OCR. جرّب إعادة قراءة الصفحات المصوّرة أو استخدم نسخة أوضح من الملف.");
  }
  return { pages, coverage: indexed.coverage,
    partial: Boolean(prepared.error || indexed.coverage.missingPages.length || indexed.coverage.imageOnlyPages.length ||
      indexed.coverage.uncertainPages.length || pages.length < indexed.pageCount) };
}

function buildSmartQuizBatches(pages, count) {
  const batchCount = Math.ceil(count / SMART_QUIZ_BATCH_SIZE);
  return Array.from({ length: batchCount }, (_, index) => {
    const start = Math.floor(index * pages.length / batchCount);
    const end = Math.floor((index + 1) * pages.length / batchCount);
    const segment = pages.slice(start, end);
    const available = segment.length ? segment : pages;
    const selected = available.length > 160 ? Array.from({ length: 160 }, (_, position) =>
      available[Math.round(position * (available.length - 1) / 159)]) : available;
    const pageBudget = Math.floor(16000 / selected.length) - 32;
    const text = selected.map(page => {
      let excerpt = page.text.trim();
      if (excerpt.length > pageBudget) {
        const terms = page.studyTerms || [];
        const passages = (page.evidence || medStepAIEvidencePassages(excerpt)).map(passage => passage.source);
        const relevant = terms.length ? passages.filter(passage => terms.some(term => medStepAIContainsSourceTerm(passage, term))) : [];
        const broad = medStepAIExtractSummaryPoints(excerpt, 6);
        const points = [...new Set([...broad.slice(0, 3), ...relevant.slice(0, 3), ...broad.slice(3)])];
        excerpt = (points.length ? points.join("\n") : excerpt).slice(0, pageBudget);
      }
      return "— الصفحة " + page.pageNumber + " —\n" + excerpt;
    }).join("\n\n");
    return {
      count: Math.min(SMART_QUIZ_BATCH_SIZE, count - index * SMART_QUIZ_BATCH_SIZE),
      text, pages: selected.map(page => page.pageNumber)
    };
  });
}

function normalizeSmartQuizQuestions(items, seen) {
  const letters = ["a", "b", "c", "d"];
  return items.flatMap(item => {
    const answer = item?.correctAnswer === null || item?.correctAnswer === "" ? NaN : Number(item?.correctAnswer);
    const prompt = typeof item?.question === "string" ? item.question.trim() : "";
    const key = medStepAINormalizeTaskText(prompt).replace(/[^\p{L}\p{N}]+/gu, "");
    const options = Array.isArray(item?.options) ? item.options.map(option => typeof option === "string" ? option.trim() : "") : [];
    if (!key || seen.has(key) || options.length !== 4 || options.some(option => !option) ||
      new Set(options.map(medStepAINormalizeTaskText)).size !== 4 || !Number.isInteger(answer) || !letters[answer]) return [];
    seen.add(key);
    return [{
      prompt, options: Object.fromEntries(letters.map((letter, index) => [letter, options[index]])),
      correctOption: letters[answer], explanation: String(item.explanation || "")
    }];
  });
}
function buildLocalLectureQuiz(pages, count, seen) {
  const stop = /^(?:المحاضرة|الصفحة|التاليه|التالية|التعريف|الاولى|الأولى|وهناك|والتي|والذي|عندما|ويمكن|لأنها|لانها|وبالتالي|the|which|their|usually)$/iu;
  const entries = pages.flatMap(page => medStepAIExtractSummaryPoints(page.text, 18).map(line => ({
    page: page.pageNumber, line,
    words: [...line.matchAll(/\p{L}{5,}/gu)].filter(match => !stop.test(match[0]))
  })));
  const wordKey = value => medStepAINormalizeTaskText(value);
  const vocabulary = new Map(entries.flatMap(entry => entry.words.map(match => [wordKey(match[0]), match[0]])));
  const questions = [];
  const usedAnswers = new Set();
  for (const { page, line, words } of entries) {
    if (questions.length === count) break;
    const lineTerms = words.map(match => wordKey(match[0]));
    const answer = words.find(match => {
      const word = wordKey(match[0]);
      return !usedAnswers.has(word) && lineTerms.indexOf(word) === lineTerms.lastIndexOf(word);
    });
    if (!answer) continue;
    const isArabic = value => /\p{Script=Arabic}/u.test(value);
    const alternatives = Array.from(vocabulary.values()).filter(word => isArabic(word) === isArabic(answer[0]) &&
      Math.abs(word.length - answer[0].length) <= 4 && !lineTerms.includes(wordKey(word))).slice(0, 3);
    if (alternatives.length !== 3) continue;
    const start = Math.max(0, answer.index - 72);
    const end = Math.min(line.length, answer.index + answer[0].length + 72);
    const excerpt = (start ? "… " : "") + line.slice(start, answer.index) + "____" +
      line.slice(answer.index + answer[0].length, end) + (end < line.length ? " …" : "");
    const prompt = "أكمل الكلمة الواردة في هذا المقتطف (ص " + page.toLocaleString("ar") + "): «" + excerpt + "»";
    const correctAnswer = questions.length % 4;
    alternatives.splice(correctAnswer, 0, answer[0]);
    const item = normalizeSmartQuizQuestions([{ question: prompt, options: alternatives, correctAnswer,
      explanation: "وردت «" + answer[0] + "» في نص المحاضرة، الصفحة " + page.toLocaleString("ar") + "." }], seen)[0];
    if (item) {
      usedAnswers.add(wordKey(answer[0]));
      questions.push({ ...item, fromLectureText: true });
    }
  }
  return questions;
}

function renderGeneratedQuizQuestions(questions){
  const output=document.getElementById("quizGeneratedQuestions");if(!output)return;
  output.innerHTML=questions.map((item,i)=>{
    const opts=["a","b","c","d"].map(k=>'<li class="quiz-option '+(k===item.correctOption?"is-correct":"")+'"><strong>'+k.toUpperCase()+'.</strong><span>'+escapeHTML(item.options[k])+'</span>'+(k===item.correctOption?'<span class="quiz-correct-label">الإجابة الصحيحة</span>':"")+'</li>').join("");
    return '<article class="quiz-generated-card"><h3>السؤال '+(i+1)+'</h3>'+(item.fromLectureText?'<small>تمرين إكمال من نص المحاضرة</small>':'')+'<p class="quiz-generated-prompt">'+escapeHTML(item.prompt)+'</p><ol class="quiz-generated-options" type="a">'+opts+'</ol><div class="quiz-generated-explanation"><strong>التفسير:</strong><p>'+escapeHTML(item.explanation||"—")+'</p></div></article>';
  }).join("");
  output.hidden=false;
  output.insertAdjacentHTML("beforeend",'<div class="smart-quiz-start-row"><button type="button" class="btn btn-primary" onclick="startSmartQuizFocus()">▶ ابدأ الاختبار</button><button type="button" class="btn" onclick="saveGeneratedLectureQuiz()">💾 حفظ ضمن اختباراتي</button></div>');
}
function startSmartQuizFocus(){
  if(!smartQuizQuestions.length||!smartQuizMeta)return;
  startFocusQuiz({id:smartQuizMeta.id,title:smartQuizMeta.title,subject:smartQuizMeta.subject,lectureId:smartQuizMeta.lectureId,durationMinutes:25,questions:smartQuizQuestions},"smart");
}
async function saveGeneratedLectureQuiz(){
  if(!medStepRequireStudent(() => void saveGeneratedLectureQuiz()))return;
  if(!smartQuizQuestions.length||!smartQuizMeta)return;
  if(manualQuizzes.some(q=>String(q.id)===String(smartQuizMeta.id)))return;
  const quiz={id:smartQuizMeta.id,title:smartQuizMeta.title,subject:smartQuizMeta.subject,lectureId:smartQuizMeta.lectureId,durationMinutes:25,questions:smartQuizQuestions.map(q=>({...q})),createdAt:new Date().toISOString(),generatedBy:"MedStep AI"};
  const status=document.getElementById("quizSettingsStatus");
  if (medStepStudyPreview) {
    if (savingAccountQuiz || !medStepStudyPreview.active) return;
    savingAccountQuiz = true;
    try { await medStepStudyPreview.saveQuiz(quiz); }
    catch (error) {
      if (status && medStepStudyPreview.active) status.textContent = error.message || "تعذّر مزامنة الاختبار.";
      return;
    } finally { savingAccountQuiz = false; }
    if (!medStepStudyPreview.active) return;
  } else {
    manualQuizzes.unshift(quiz);
    if(!persistManualQuizzes()){manualQuizzes.shift();return;}
    renderManualQuizzes();
  }if(status){status.textContent="تم حفظ الاختبار وربطه بالمحاضرة ضمن اختباراتك.";status.className="quiz-settings-status is-success";}
}
async function generateSmartQuiz(){
  if(!medStepRequireStudent(()=>void generateSmartQuiz()))return;
  const status=document.getElementById("quizSettingsStatus"),button=document.getElementById("quizGenerateBtn"),output=document.getElementById("quizGeneratedQuestions");
  const lectureId=document.getElementById("quizLectureSelect")?.value||"",lecture=lectures.find(x=>String(x.id)===lectureId);
  const count=Math.min(SMART_QUIZ_MAX_QUESTIONS,Math.max(1,Number(document.getElementById("quizQuestionCount")?.value||5))),difficulty=document.getElementById("quizDifficulty")?.value||"متوسط";
  if(!status||!button||!output||button.disabled)return;
  if(!lecture){status.textContent="اختر محاضرة أولاً.";status.className="quiz-settings-status is-warning";return;}
  const accountId = window.MedStepStudentAccess?.userId();
  const assertAccount = () => {
    if (accountId !== window.MedStepStudentAccess?.userId()) throw new Error("تغيّرت جلسة الدخول. ابدأ الاختبار من جديد.");
  };
  smartQuizQuestions = [];
  smartQuizMeta = null;
  button.disabled=true;button.textContent="جارٍ تجهيز المحاضرة…";status.textContent="يُجهّز نص الـPDF، وتُقرأ الصفحات المصوّرة بتقنية OCR.";status.className="quiz-settings-status";output.hidden=true;output.innerHTML="";
  try{
    const source = await prepareSmartQuizSource(lecture, document.getElementById("quizRefreshOcr")?.checked);
    const batches = buildSmartQuizBatches(source.pages, count);
    const questions = [];
    const seen = new Set();
    const covered = new Set();
    let lastError;
    let useLocal = false;
    button.textContent = "جارٍ توليد الأسئلة…";
    for (const [index, batch] of batches.entries()) {
      assertAccount();
      status.textContent = "توليد الدفعة " + (index + 1) + " من " + batches.length + " · جاهز " + questions.length + " من " + count;
      try {
        const response = await medStepFetchStudentTool("quiz", QUIZ_WORKER_URL, {
          method: "POST", signal: AbortSignal.timeout(55000), headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lectureText: batch.text, count: batch.count, subject: resolveLectureSubject(lecture.subject || "عام"), difficulty })
        });
        const result = await response.json().catch(() => null);
        if (!response.ok || result?.success === false || !Array.isArray(result?.questions)) {
          throw medStepAIServiceError(response, result, "وصلت دفعة أسئلة بصيغة غير صالحة.");
        }
        questions.push(...normalizeSmartQuizQuestions(result.questions.slice(0, batch.count), seen));
        batch.pages.forEach(page => covered.add(page));
      } catch (error) {
        if (!medStepAIMayUseLocalStudy(error)) throw error;
        lastError = error;
        useLocal = true;
        if (!questions.length || medStepAIIsQuotaError(error)) break;
      }
    }
    assertAccount();
    const local = useLocal ? buildLocalLectureQuiz(source.pages, count - questions.length, seen) : [];
    questions.push(...local);
    if (!questions.length) throw lastError || new Error("لم تصل أسئلة متوافقة مع نظام الاختبارات.");
    smartQuizQuestions = questions;
    smartQuizMeta={id:generateUniqueId(),lectureId:String(lecture.id),subject:lecture.subject || "",title:"اختبار ذكي: "+(lecture.name||"محاضرة")};
    renderGeneratedQuizQuestions(smartQuizQuestions);
    status.textContent = "جاهز " + questions.length + " من " + count + " سؤالًا." +
      (local.length ? " منها " + local.length + " تمرين إكمال من النص بسبب تعذّر خدمة التوليد." : "") +
      (questions.length < count ? " لم يتوفر عدد كافٍ من الأسئلة المختلفة والمكتملة." : "") +
      (!local.length && covered.size < source.pages.length ? " استُخدم محتوى من " + covered.size + " من " + source.pages.length + " صفحة متاحة." : "") +
      (source.partial ? " الأسئلة مبنيّة على النص المتاح." : "") +
      (source.coverage.imageOnlyPages.length ? " صفحات مصوّرة غير مشمولة: " + source.coverage.imageOnlyPages.join("، ") + "." : "") +
      (source.coverage.missingPages.length ? " صفحات لم تُقرأ: " + source.coverage.missingPages.join("، ") + "." : "") +
      (source.coverage.uncertainPages.length ? " راجع دقة النص في الصفحات " + source.coverage.uncertainPages.join("، ") + "." : "");
    status.className = "quiz-settings-status " + (questions.length < count || source.partial || local.length ||
      covered.size < source.pages.length ? "is-warning" : "is-success");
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
    summarize: "لخّص المحاضرة المحددة كاملة اعتماداً على نصها المستخرج، ولا تطلب مني لصق فقرة. اجمع المعلومات تحت عناوين موضوعية مترابطة مهما اختلفت صفحاتها؛ لا تقسّم الملخص حسب الصفحات. اكتب فكرة عامة ثم المحاور وخلاصة للمراجعة، مع مراجع صفحات صغيرة وأرقام إنجليزية. حافظ على المصطلحات العلمية ولا تخترع معلومات غير موجودة بالمصدر.",
    rewrite: "أعد صياغة الفقرة التي سأرسلها بلغة عربية واضحة وسلسة مناسبة لطالب الطب، مع الحفاظ الكامل على المعنى العلمي والمصطلحات الأساسية. لا تحذف فكرة مهمة ولا تضف معلومة جديدة. بعد الصياغة، أضف توضيحاً قصيراً للمصطلحات الصعبة عند الحاجة.",
    compare: "قارن بين أهم مفهومين مرتبطين بسؤالي في جدول أو نقاط واضحة.",
    mistakes: "راجع أخطائي",
    quiz: "أنشئ جلسة تدريب من محتوى المحاضرة بأسئلة متنوعة تقيس الفهم والتذكر والتطبيق. اطرح سؤالاً واحداً فقط في كل رسالة، وانتظر إجابتي، ثم قيّمها واشرح سبب صحة الإجابة مع الإشارة إلى صفحة المصدر إن توفرت. لا تكشف الإجابة قبل أن أجيب.",
    flashcards: "استخرج أهم المعلومات وحوّلها إلى بطاقات مراجعة بصيغة سؤال وجواب واضحة.",
    plan: "اقترح خطة مذاكرة عملية لهذا الموضوع مع تقسيمه إلى جلسات ومراجعة."
  };
  if (action === "rewrite") { input.value = "أعد صياغة الفقرة التالية بلغة أوضح مع الحفاظ على المعنى العلمي:\n"; input.placeholder = "الصق الفقرة بعد هذا الطلب..."; input.setSelectionRange?.(input.value.length, input.value.length); medStepAISyncSendButton(); return; }
  if (action === "organize-all") input.value = "رتب المحاضرة كاملة";
  else if (action === "organize-topic") input.value = "رتب الفقرة المتعلقة بـ ";
  else if (action === "visual") {
    input.value = "صف الصورة في الصفحة ";
    input.focus();
  }
  else if (action === "memorize") {
    input.value = medStepAISelectedLectureIds.length ? "جهّز مفاتيح الحفظ من الصفحة " : "مفاتيح الحفظ: ";
    input.focus();
  }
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
  if (!medStepRequireStudent(() => showQuizCreator(type))) return;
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
    const subject = escapeHTML(resolveLectureSubject(q.subject));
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
    modal.innerHTML = '<div class="quiz-picker-dialog" role="dialog" aria-modal="true" aria-labelledby="quizPickerTitle"><div class="quiz-picker-heading"><h3 id="quizPickerTitle">اختيار</h3><button type="button" class="quiz-picker-close medstep-close" onclick="closeQuizPicker()" aria-label="إغلاق"></button></div><div id="quizPickerOptions" class="quiz-picker-options"></div></div>';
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
      if (!modal.hidden) closeQuizPicker();
      else closeManualQuestionModal();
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
    trigger.innerHTML = '<span>'+escapeHTML(value || labels[id])+'</span><span class="medstep-chevron" aria-hidden="true"></span>';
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
  prepareMedStepChoiceList(optionsBox);
  modal.hidden = false;
  modal.setAttribute("aria-hidden","false");
  modal.querySelector(".quiz-picker-close")?.focus();
}
function closeQuizPicker() {
  const modal = document.getElementById("quizPickerModal");
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  modal.setAttribute("aria-hidden","true");
  document.getElementById(activeQuizPickerId + "PickerButton")?.focus();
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
  if (!medStepRequireStudent(openManualQuestionModal)) return;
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

if (medStepStudyPreview) {
  document.getElementById("studentQuizResults")?.removeAttribute("hidden");
  window.addEventListener("medstep-study-records", () => {
    queueMicrotask(medStepAIReceiveAccountChat);
    const nextCatalog = medStepStudyPreview.subjectCatalog;
    const subjectListChanged = JSON.stringify([...subjectCatalog]) !== JSON.stringify(nextCatalog);
    subjectCatalog = subjectRegistry.catalog(nextCatalog);
    cards = medStepStudyPreview.cards;
    const lastLecture = lectures.find(lecture => String(lecture.id) === activeLectureDetailsId);
    lectures = medStepStudyPreview.lectures;
    const currentLecture = lectures.find(lecture => String(lecture.id) === activeLectureDetailsId);
    if (lastLecture && currentLecture && (lastLecture.pdfSync !== currentLecture.pdfSync ||
        lastLecture.deletingPdf !== currentLecture.deletingPdf ||
        lastLecture.hasPrivatePdf !== currentLecture.hasPrivatePdf)) renderLectureDetails();
    manualQuizzes = medStepStudyPreview.quizzes;
    refreshStudySubjectLists();
    renderCardSubjectOptions();
    renderManualQuizSubjectOptions();
    if (subjectListChanged) {
      renderSubjectManager();
      if (medStepStudyPreview.active) window.refreshSmartPlannerSubjects?.();
    }
    renderSubjects();
    renderCards();
    renderLectures();
    renderManualQuizzes();
    renderAccountQuizResults();
    renderQuizPerformanceAnalytics();
    if (medStepStudyPreview.active) {
      if (activeLectureDetailsId && !lectures.some(lecture => lecture.id === activeLectureDetailsId)) closeLectureDetails();
      updateAccountLectureSteps();
      if (activePdfReader && !lectures.some(lecture => lecture.id === activePdfReader.lectureId && !lecture.deletingPdf)) closeLectureReader();
      updatePdfReaderNotesList();
      refreshAccountPdfReaderDrawings();
      void restoreLecturePreparation();
    } else {
      const manager = document.getElementById("medstepSubjectDialog");
      if (manager?.open) {
        manager.close();
        resetSubjectManager();
      }
      void closeFocusQuiz(false, true);
      closeManualQuestionModal();
      closeQuizPicker();
      manualQuizDraft = [];
      pendingAccountQuiz = null;
      renderManualDraft();
      for (const id of ["manualQuizTitle", "manualQuestionText", "manualOptionA", "manualOptionB", "manualOptionC", "manualOptionD", "manualExplanation"]) {
        const field = document.getElementById(id);
        if (field) field.value = "";
      }
      closeLectureDetails();
      closeLectureReader();
      lectureOpenRequests.clear();
      lectureSourceRequests.clear();
      for (const source of sessionLectureUrls.values()) URL.revokeObjectURL(source);
      sessionLectureUrls.clear();
      document.getElementById("pdfReaderSavedItems")?.replaceChildren();
    }
  });
}

medStepAIObservePreparationProgress();
window.addEventListener("online", () => { void restoreLecturePreparation(); });

// Keep the storage estimate visible after the lecture library is rendered.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    void renderLectureStorageInfo();
    void restoreLecturePreparation();
  }, { once: true });
} else {
  void renderLectureStorageInfo();
  void restoreLecturePreparation();
}

function installPdfReaderPan() {
  const area=document.querySelector("#pdfReaderModal .pdf-reader-document-area");
  if(!area || area.dataset.panReady)return;
  area.dataset.panReady="1";
  let center=null, mouse=null;
  const midpoint=t=>({x:(t[0].clientX+t[1].clientX)/2,y:(t[0].clientY+t[1].clientY)/2});
  area.addEventListener("touchstart",e=>{
    if(e.touches.length===2){
      center=midpoint(e.touches);
      if(activePdfReader){activePdfReader.drawing=null;activePdfReader.movingDrawing=null;drawPdfReaderAnnotations();}
      e.preventDefault();e.stopPropagation();
    }
  },{capture:true,passive:false});
  area.addEventListener("touchmove",e=>{
    if(e.touches.length===2){const p=midpoint(e.touches);if(center){area.scrollLeft+=center.x-p.x;area.scrollTop+=center.y-p.y;}center=p;e.preventDefault();e.stopPropagation();}
  },{capture:true,passive:false});
  const end=()=>{center=null;};
  area.addEventListener("touchend",end);area.addEventListener("touchcancel",end);
  area.addEventListener("pointerdown",e=>{
    if(e.pointerType!=="mouse"||e.button!==0||activePdfReader?.toolMode!=="off")return;
    mouse={x:e.clientX,y:e.clientY};area.setPointerCapture(e.pointerId);area.style.cursor="grabbing";e.preventDefault();
  });
  area.addEventListener("pointermove",e=>{if(!mouse||e.pointerType!=="mouse")return;area.scrollLeft+=mouse.x-e.clientX;area.scrollTop+=mouse.y-e.clientY;mouse={x:e.clientX,y:e.clientY};});
  const release=()=>{mouse=null;area.style.cursor="";};
  area.addEventListener("pointerup",release);area.addEventListener("pointercancel",release);area.addEventListener("lostpointercapture",release);
}
