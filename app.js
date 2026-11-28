const isAllSelected = !selectedSubject;
  const totalDue = cards.filter(c => isCardDue(c)).length;
  const allReadyPct =
    cards.length > 0 ? Math.round(((cards.length - totalDue) / cards.length) * 100) : 0;

  let html = `
    <div class="subject-gate ${isAllSelected ? "selected-filter" : ""}">
      <div class="subject-gate-header" onclick="selectSubjectFilter('', event)">
        <span class="subject-gate-title">📚 الكل (${cards.length} • ${totalDue} مستحقة)</span>
        <span class="subject-gate-arrow">${isAllSelected ? "✓" : "عرض"}</span>
      </div>
      <div class="gate-mini-progress">
        <div class="gate-mini-progress-fill" style="width: ${allReadyPct}%;"></div>
      </div>
    </div>
  `;

  Object.keys(groupedCards).forEach((subject, index) => {
    const subjectCards = groupedCards[subject];
    const dueInSubject = subjectCards.filter(c => isCardDue(c)).length;
    const readyPct =
      subjectCards.length > 0
        ? Math.round(((subjectCards.length - dueInSubject) / subjectCards.length) * 100)
        : 0;

    const gateKey = `gate_${index}`;
    const isOpen = !!openSubjects[gateKey];
    const isFiltered =
      (selectedSubject || "").trim().toLowerCase() === subject.toLowerCase();
    const safeSubject = subject.replace(/'/g, "\\'");

    const titlesListHtml =
      subjectCards.length > 0
        ? `<ul class="subject-card-titles">
            ${subjectCards
              .map(
                c => `
              <li class="subject-card-title-item" onclick="selectSubjectFilter('${safeSubject}', event)">
                - ${escapeHtml(c.question || "بطاقة بدون عنوان")} <small>(${formatDueText(ensureFSRSData(c).fsrs.due)})</small>
              </li>
            `
              )
              .join("")}
          </ul>`
        : `<p class="empty-state">لا توجد بطاقات بعد في هذه المادة.</p>`;

    html += `
      <div class="subject-gate ${isOpen ? "is-open" : ""} ${isFiltered ? "selected-filter" : ""}">
        <div class="subject-gate-header" onclick="toggleSubjectGate('${gateKey}', event)">
          <span class="subject-gate-title">${escapeHtml(subject)} ${dueInSubject > 0 ? `(${dueInSubject})` : ""}</span>
          <span class="subject-gate-arrow">${isOpen ? "▲" : "▼"}</span>
        </div>
        <div class="gate-mini-progress">
          <div class="gate-mini-progress-fill" style="width: ${readyPct}%;"></div>
        </div>
        <div class="subject-gate-body" style="display: ${isOpen ? "block" : "none"};">
          <div class="subject-gate-count">عدد البطاقات: <strong>${subjectCards.length}</strong> (مستحقة: <strong>${dueInSubject}</strong>)</div>
          ${titlesListHtml}
          <button
            type="button"
            class="subject-filter-btn"
            onclick="selectSubjectFilter('${safeSubject}', event)">
            ${isFiltered ? "إلغاء الفلترة بهذه المادة" : "عرض بطاقات هذه المادة فقط"}
          </button>
        </div>
      </div>
    `;
  });

  slider.innerHTML = html;
}

function filterSubject(subject) {
  selectedSubject = subject || "";
  renderSubjects();
  renderCards();
}

// --- المترجم الطبي وقاموس المصطلحات ---
function normalizeArabic(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[\u064B-\u065F]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\bال/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const LOCAL_MEDICAL_DICT = {
  "dyspnea": "زلة تنفسية / ضيق نفس (dys- صعب + -pnea تنفس)",
  "tachypnea": "تسرّع التنفس (tachy- سريع + -pnea تنفس)",
  "bradycardia": "بطء القلب (brady- بطيء + cardi- قلب + -ia حالة)",
  "tachycardia": "تسرّع القلب (tachy- سريع + cardi- قلب + -ia حالة)",
  "hypertension": "ارتفاع ضغط الدم الشرياني",
  "hypotension": "انخفاض ضغط الدم الشرياني",
  "edema": "وذمة / تورم ناتج عن تجمع السوائل",
  "hematuria": "بيلة دموية / وجود دم في البول",
  "anemia": "فقر الدم",
  "ischemia": "نقص التروية الدموية",
  "infarction": "احتشاء / تموت نسيجي بسبب نقص التروية",
  "inflammation": "التهاب",
  "nephritis": "التهاب الكلية",
  "hepatomegaly": "ضخامة الكبد",
  "splenomegaly": "ضخامة الطحال",
  "osteoporosis": "هشاشة العظام",
  "arthritis": "التهاب المفاصل",
  "meningitis": "التهاب السحايا",
  "pneumonia": "ذات الرئة / التهاب رئوي",
  "sepsis": "إنتان / تعفن الدم"
};

const AR_TO_EN_MEDICAL_DICT = {
  "زله تنفسيه": "Dyspnea",
  "ضيق نفس": "Dyspnea",
  "تسرع التنفس": "Tachypnea",
  "بطء القلب": "Bradycardia",
  "تسرع القلب": "Tachycardia",
  "ارتفاع ضغط الدم": "Hypertension",
  "انخفاض ضغط الدم": "Hypotension",
  "فقر الدم": "Anemia",
  "نقص الترويه": "Ischemia",
  "نقص الترويه الدمويه": "Myocardial / Tissue Ischemia",
  "احتشاء": "Infarction",
  "احتشاء عضله القلب": "Myocardial Infarction (MI)",
  "وذمه": "Edema",
  "بيله دمويه": "Hematuria",
  "التهاب السحايا": "Meningitis",
  "ذات الرئه": "Pneumonia",
  "التهاب رئوي": "Pneumonia",
  "انتان": "Sepsis",
  "تعفن الدم": "Sepsis",
  "فشل كلوي": "Renal Failure / Nephropathy",
  "قصور كلوي": "Renal Insufficiency",
  "قصور القلب": "Heart Failure (HF)",
  "جلطه دماغيه": "Cerebrovascular Accident / Stroke",
  "سكته دماغيه": "Stroke / CVA",
  "نزيف دماغي": "Intracranial / Cerebral Hemorrhage",
  "تشنج": "Seizure / Convulsion",
  "نوبه صرعيه": "Epileptic Seizure",
  "يرقان": "Jaundice / Icterus",
  "تليف الكبد": "Liver Cirrhosis",
  "التهاب الكبد": "Hepatitis",
  "قرحه معديه": "Gastric Ulcer",
  "ارتجاع مريئي": "Gastroesophageal Reflux (GERD)",
  "سكري": "Diabetes Mellitus (DM)",
  "داء السكري": "Diabetes Mellitus",
  "هبوط السكر": "Hypoglycemia",
  "ارتفاع السكر": "Hyperglycemia",
  "هشاشه العظام": "Osteoporosis",
  "التهاب المفاصل": "Arthritis",
  "التهاب الزائده الدوديه": "Appendicitis",
  "حصوه كلوه": "Nephrolithiasis / Renal Stone",
  "حصاه كلوه": "Nephrolithiasis / Kidney Stone",
  "التهاب المسالك البوليه": "Urinary Tract Infection (UTI)",
  "ضيق التنفس الليلي": "Paroxysmal Nocturnal Dyspnea (PND)",
  "الم صدري": "Chest Pain / Angina",
  "ذبحه صدريه": "Angina Pectoris",
  "غثيان": "Nausea",
  "اقياء": "Vomiting",
  "اسهال": "Diarrhea",
  "امساك": "Constipation",
  "حمي": "Fever / Pyrexia",
  "صداع": "Cephalalgia / Headache",
  "دوار": "Vertigo / Dizziness",
  "اغماء": "Syncope"
};

let lastTranslatedText = "";

function applyTranslationToField(fieldId) {
  const target = document.getElementById(fieldId);
  if (!target || !lastTranslatedText) return;
  target.value = target.value.trim()
    ? `${target.value.trim()}\n${lastTranslatedText}`
    : lastTranslatedText;
  toggleStudyDrawer(false);
  target.focus();
}

function renderTranslatorOutput(sourceTerm, translatedText, sourceBadge) {
  const box = document.getElementById("medTransResult");
  if (!box) return;

  lastTranslatedText = translatedText;

  box.classList.remove("empty-state");
  box.innerHTML = `
    <div class="translator-result-header">
      <strong>${escapeHtml(sourceTerm)}</strong>
      <span class="hint-badge">${escapeHtml(sourceBadge)}</span>
    </div>
    <div>${escapeHtml(translatedText)}</div>
    <div class="translator-insert-actions">
      <button type="button" class="tool-btn" onclick="applyTranslationToField('question')">+ إضافة للسؤال</button>
      <button type="button" class="tool-btn" onclick="applyTranslationToField('answer')">+ إضافة للجواب</button>
      <button type="button" class="tool-btn" onclick="applyTranslationToField('hint')">+ إضافة للتلميح</button>
    </div>
  `;
}

async function translateMedicalTerm() {
  const input = document.getElementById("medTransInput");
  const dirSelect = document.getElementById("medTransDir");
  const box = document.getElementById("medTransResult");
  if (!input || !box) return;

  const rawTerm = input.value.trim();
  if (!rawTerm) {
    alert("يرجى كتابة مصطلح طبي لترجمته.");
    return;
  }

  const langpair = dirSelect ? dirSelect.value : "en|ar";
  const lowerTerm = rawTerm.toLowerCase();
  const normArTerm = normalizeArabic(rawTerm);

  if (langpair === "en|ar" && LOCAL_MEDICAL_DICT[lowerTerm]) {
    renderTranslatorOutput(rawTerm, LOCAL_MEDICAL_DICT[lowerTerm], "قاموس طبي محلي");
    return;
  }

  if (langpair === "ar|en") {
    if (AR_TO_EN_MEDICAL_DICT[normArTerm]) {
      renderTranslatorOutput(rawTerm, AR_TO_EN_MEDICAL_DICT[normArTerm], "قاموس طبي محلي");
      return;
    }
    if (LOCAL_MEDICAL_DICT[lowerTerm]) {
      renderTranslatorOutput(rawTerm, LOCAL_MEDICAL_DICT[lowerTerm], "قاموس طبي محلي");
      return;
    }
  }

  box.classList.remove("empty-state");
  box.innerHTML = `<span class="shortcuts-note">جاري الترجمة...</span>`;

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(rawTerm)}&langpair=${encodeURIComponent(langpair)}`;
    const res = await fetch(url);
    const data = await res.json();
    const apiText = data?.responseData?.translatedText?.trim();

    if (apiText) {
      const badge =
        langpair === "ar|en"
          ? "ترجمة آلية (راجع المصطلح الطبي)"
          : "ترجمة فورية";
      renderTranslatorOutput(rawTerm, apiText, badge);
    } else {
      box.innerHTML = `<span class="shortcuts-note">لم يتم العثور على ترجمة مباشرة لهذا المصطلح.</span>`;
    }
  } catch (_) {
    box.innerHTML = `<span class="shortcuts-note">تعذر الاتصال بخدمة الترجمة. جرّب مصطلحاً من القاموس المحلي أو تحقق من الإنترنت.</span>`;
  }
}

// --- القائمة الجانبية وملفات المحاضرات وأدوات الرسم ---
let lectureItems = [];
let activeLectureId = null;
let lectureAnnotations = JSON.parse(localStorage.getItem("medstep_lecture_annotations")) || {};
let lectureCustomNames = JSON.parse(localStorage.getItem("medstep_lecture_names")) || {};

let annotationTool = "pen";
let annotationColor = "#ffe066";
let isDrawingAnnotation = false;
let lastDrawPoint = null;

function toggleStudyDrawer(forceState) {
  const drawer = document.getElementById("studyDrawer");
  const backdrop = document.getElementById("studyDrawerBackdrop");
  if (!drawer || !backdrop) return;

  const shouldOpen =
    typeof forceState === "boolean" ? forceState : !drawer.classList.contains("open");

  drawer.classList.toggle("open", shouldOpen);
  backdrop.classList.toggle("open", shouldOpen);

  if (shouldOpen && activeLectureId) {
    setTimeout(resizeAndRestoreLectureCanvas, 80);
  }
}

function switchDrawerTab(tabName) {
  const isTranslator = tabName === "translator";
  document.getElementById("tabBtnTranslator")?.classList.toggle("active", isTranslator);
  document.getElementById("tabBtnLectures")?.classList.toggle("active", !isTranslator);
  document.getElementById("drawerTabTranslator")?.classList.toggle("active", isTranslator);
  document.getElementById("drawerTabLectures")?.classList.toggle("active", !isTranslator);

  if (!isTranslator && activeLectureId) {
    setTimeout(resizeAndRestoreLectureCanvas, 80);
  }
}

function saveLectureMetadata() {
  localStorage.setItem("medstep_lecture_names", JSON.stringify(lectureCustomNames));
  localStorage.setItem("medstep_lecture_annotations", JSON.stringify(lectureAnnotations));
}

function handleLectureFilesUpload(event) {
  const files = Array.from(event.target.files || []);
  if (files.length === 0) return;

  files.forEach(file => {
    const id = `lec_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const defaultName = file.name.replace(/\.[^/.]+$/, "") || file.name;
    const customName = lectureCustomNames[id] || defaultName;
    const objectUrl = URL.createObjectURL(file);

    lectureItems.push({
      id,
      name: customName,
      mime: file.type || "",
      objectUrl
    });

    if (!activeLectureId) {
      activeLectureId = id;
    }
  });

  event.target.value = "";
  renderLectureFilesList();
  openLectureById(activeLectureId);
}

function renderLectureFilesList() {
  const listEl = document.getElementById("lectureFilesList");
  if (!listEl) return;

  if (lectureItems.length === 0) {
    listEl.innerHTML = `<p class="empty-state">لم يتم تحميل ملفات محاضرات بعد.</p>`;
    return;
  }

  listEl.innerHTML = lectureItems
    .map(item => {
      const isActive = item.id === activeLectureId;
      return `
        <div class="lecture-file-item ${isActive ? "active" : ""}">
          <span class="lecture-file-name" onclick="openLectureById('${item.id}')">
            📄 ${escapeHtml(item.name)}
          </span>
          <div class="lecture-file-actions">
            <button type="button" class="tool-btn" onclick="renameLectureById('${item.id}')" title="تغيير الاسم">✏️</button>
            <button type="button" class="delete-btn" onclick="removeLectureById('${item.id}')" title="حذف">✕</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function openLectureById(id) {
  const item = lectureItems.find(x => x.id === id);
  const workspace = document.getElementById("lectureWorkspace");
  const titleEl = document.getElementById("activeLectureTitle");
  const hostEl = document.getElementById("lectureContentHost");

  if (!item || !workspace || !titleEl || !hostEl) return;

  saveCurrentLectureAnnotationSnapshot();
  activeLectureId = item.id;
  titleEl.textContent = item.name;
  workspace.style.display = "block";

  if (item.mime.startsWith("image/")) {
    hostEl.innerHTML = `<img src="${item.objectUrl}" alt="${escapeHtml(item.name)}">`;
  } else {
    hostEl.innerHTML = `<iframe src="${item.objectUrl}" title="${escapeHtml(item.name)}"></iframe>`;
  }

  renderLectureFilesList();
  setTimeout(resizeAndRestoreLectureCanvas, 80);
}

function renameLectureById(id) {
  const item = lectureItems.find(x => x.id === id);
  if (!item) return;

  const nextName = prompt("اكتب الاسم الجديد للمحاضرة:", item.name);
  if (nextName && nextName.trim()) {
    item.name = nextName.trim();
    lectureCustomNames[id] = item.name;
    saveLectureMetadata();
    if (activeLectureId === id) {
      const titleEl = document.getElementById("activeLectureTitle");
      if (titleEl) titleEl.textContent = item.name;
    }
    renderLectureFilesList();
  }
}

function renameActiveLecture() {
  if (activeLectureId) {
    renameLectureById(activeLectureId);
  }
}

function removeLectureById(id) {
  const idx = lectureItems.findIndex(x => x.id === id);
  if (idx === -1) return;

  const [removed] = lectureItems.splice(idx, 1);
  if (removed?.objectUrl) {
    URL.revokeObjectURL(removed.objectUrl);
  }
  delete lectureAnnotations[id];
  saveLectureMetadata();

  if (activeLectureId === id) {
    activeLectureId = lectureItems[0]?.id || null;
    const workspace = document.getElementById("lectureWorkspace");
    if (activeLectureId) {
      openLectureById(activeLectureId);
    } else if (workspace) {
      workspace.style.display = "none";
    }
  }
  renderLectureFilesList();
}

function setAnnotationTool(toolName) {
  annotationTool = toolName;
  const canvas = document.getElementById("lectureAnnotationCanvas");

  document.getElementById("toolPointerBtn")?.classList.toggle("active-tool", toolName === "pointer");
  document.getElementById("toolPenBtn")?.classList.toggle("active-tool", toolName === "pen");
  document.getElementById("toolHighlighterBtn")?.classList.toggle("active-tool", toolName === "highlighter");
  document.getElementById("toolEraserBtn")?.classList.toggle("active-tool", toolName === "eraser");

  if (canvas) {
    canvas.classList.toggle("pointer-mode", toolName === "pointer");
    if (toolName === "eraser") {
      canvas.style.cursor = "cell";
    } else if (toolName === "pointer") {
      canvas.style.cursor = "default";
    } else {
      canvas.style.cursor = "crosshair";
    }
  }
}

function selectAnnotationColor(colorHex, btnEl) {
  annotationColor = colorHex;
  document.querySelectorAll(".color-swatch").forEach(btn => btn.classList.remove("active"));
  if (btnEl) btnEl.classList.add("active");
  if (annotationTool === "eraser") {
    setAnnotationTool("highlighter");
  }
}

function getCanvasRelativePoint(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) / rect.width) * canvas.width,
    y: ((clientY - rect.top) / rect.height) * canvas.height
  };
}

function saveCurrentLectureAnnotationSnapshot() {
  const canvas = document.getElementById("lectureAnnotationCanvas");
  if (!canvas || !activeLectureId) return;
  try {
    lectureAnnotations[activeLectureId] = canvas.toDataURL("image/png");
    saveLectureMetadata();
  } catch (_) {}
}

function resizeAndRestoreLectureCanvas() {
  const stage = document.getElementById("lectureStage");
  const canvas = document.getElementById("lectureAnnotationCanvas");
  if (!stage || !canvas) return;

  const prevDataUrl = activeLectureId ? lectureAnnotations[activeLectureId] : null;
  const width = Math.max(300, stage.clientWidth);
  const height = Math.max(360, stage.clientHeight);

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);

  if (prevDataUrl) {
    const img = new Image();
    img.onload = function () {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = prevDataUrl;
  }
}

function clearCurrentLectureAnnotations() {
  const canvas = document.getElementById("lectureAnnotationCanvas");
  if (!canvas || !activeLectureId) return;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  delete lectureAnnotations[activeLectureId];
  saveLectureMetadata();
}

async function toggleLectureFullScreen() {
  const workspace = document.getElementById("lectureWorkspace");
  const btn = document.getElementById("lectureFullscreenBtn");
  if (!workspace) return;

  const willExpand = !workspace.classList.contains("is-fullscreen");
  workspace.classList.toggle("is-fullscreen", willExpand);

  if (btn) {
    btn.textContent = willExpand ? "🗗 خروج من ملء الشاشة" : "⛶ ملء الشاشة";
  }

  try {
    if (willExpand && workspace.requestFullscreen && !document.fullscreenElement) {
      await workspace.requestFullscreen();
    } else if (!willExpand && document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
    }
  } catch (_) {}

  setTimeout(resizeAndRestoreLectureCanvas, 100);
}

document.addEventListener("fullscreenchange", function () {
  const workspace = document.getElementById("lectureWorkspace");
  const btn = document.getElementById("lectureFullscreenBtn");
  if (workspace && !document.fullscreenElement) {
    workspace.classList.remove("is-fullscreen");
    if (btn) btn.textContent = "⛶ ملء الشاشة";
    setTimeout(resizeAndRestoreLectureCanvas, 80);
  }
});

function initLectureCanvasEvents() {
  const canvas = document.getElementById("lectureAnnotationCanvas");
  if (!canvas) return;

  canvas.addEventListener("pointerdown", function (e) {
    if (!activeLectureId || annotationTool === "pointer") return;
    isDrawingAnnotation = true;
    lastDrawPoint = getCanvasRelativePoint(canvas, e.clientX, e.clientY);
  });

  canvas.addEventListener("pointermove", function (e) {
    if (!isDrawingAnnotation || !lastDrawPoint || annotationTool === "pointer") return;
    const pt = getCanvasRelativePoint(canvas, e.clientX, e.clientY);
    const ctx = canvas.getContext("2d");

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (annotationTool === "eraser") {
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineWidth = 22;
      ctx.strokeStyle = "rgba(0,0,0,1)";
    } else if (annotationTool === "highlighter") {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 0.38;
      ctx.lineWidth = 18;
      ctx.strokeStyle = annotationColor;
    } else {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = annotationColor === "#ffe066" ? "#4b3873" : annotationColor;
    }

    ctx.beginPath();
    ctx.moveTo(lastDrawPoint.x, lastDrawPoint.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    ctx.restore();

    lastDrawPoint = pt;
  });

  function stopDrawing() {
    if (!isDrawingAnnotation) return;
    isDrawingAnnotation = false;
    lastDrawPoint = null;
    saveCurrentLectureAnnotationSnapshot();
  }

  canvas.addEventListener("pointerup", stopDrawing);
  canvas.addEventListener("pointerleave", stopDrawing);
}

window.onload = function () {
  applyDarkModeUI();
  renderCards();
  updateStats();
  renderSubjects();
  updateTimerUI();
  updateImagePreviewUI();
  renderLectureFilesList();
  initLectureCanvasEvents();
};
