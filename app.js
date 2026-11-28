let cards = JSON.parse(localStorage.getItem("medstep_cards")) || [];
let lectures = JSON.parse(localStorage.getItem("medstep_lectures")) || [];
let currentFilter = "الكل";

// صورة البطاقة المؤقتة قبل الحفظ
let pendingCardImageData = "";

// وضع ملء الشاشة للمراجعة
let isFullScreenReview = false;

// متغيرات المراجعة
let reviewQueue = [];
let reviewTotal = 0;
let showReviewAnswer = false;

// متغيرات المؤقت (25 دقيقة تركيز / 5 دقائق استراحة)
let timerInterval = null;
let timerRunning = false;
let isBreakMode = false;
let seconds = 25 * 60;

// قاموس طبي سريع للمصطلحات الشائعة والبادئات (إنجليزي -> عربي)
const medicalDictionary = {
  "dyspnea": { ar: "زلة تنفسية / ضيق في التنفس", root: "Dys- (صعب/مضطرب) + -pnea (تنفس)" },
  "tachycardia": { ar: "تسرّع القلب (زيادة معدل نبض القلب عن 100/دقيقة)", root: "Tachy- (سريع) + cardi- (قلب) + -ia (حالة)" },
  "bradycardia": { ar: "بطء القلب (انخفاض معدل نبض القلب عن 60/دقيقة)", root: "Brady- (بطيء) + cardi- (قلب) + -ia (حالة)" },
  "hypertension": { ar: "فرط ضغط الدم / ارتفاع ضغط الدم", root: "Hyper- (مفرط/مرتفع) + tension (ضغط/توتر)" },
  "hypotension": { ar: "انخفاض ضغط الدم", root: "Hypo- (منخفض/دون الطبيعي) + tension (ضغط)" },
  "edema": { ar: "وذمة / تورّم ناتج عن تجمّع السوائل", root: "Oidema (تورّم/انتفاخ)" },
  "anemia": { ar: "فقر الدم", root: "An- (نقص/غياب) + -emia (حالة الدم)" },
  "nephritis": { ar: "التهاب الكلية", root: "Nephr- (كلية) + -itis (التهاب)" },
  "hepatitis": { ar: "التهاب الكبد", root: "Hepat- (كبد) + -itis (التهاب)" },
  "pneumonia": { ar: "ذات الرئة / التهاب رئوي", root: "Pneumon- (رئة) + -ia (حالة)" },
  "ischemia": { ar: "نقص التروية الدموية", root: "Isch- (حبس/منع) + -emia (دم)" },
  "infarction": { ar: "احتشاء (تموّت نسيجي بسبب نقص التروية)", root: "Infarctus (محشو/مسدود)" }
};

// قاموس محلي عربي -> إنجليزي لتفادي أخطاء الترجمة الآلية
const arToEnMedicalDictionary = {
  "زله تنفسيه": "Dyspnea",
  "ضيق نفس": "Dyspnea",
  "تسرع القلب": "Tachycardia",
  "بطء القلب": "Bradycardia",
  "ارتفاع ضغط الدم": "Hypertension",
  "فرط ضغط الدم": "Hypertension",
  "انخفاض ضغط الدم": "Hypotension",
  "وذمه": "Edema",
  "فقر الدم": "Anemia",
  "التهاب الكليه": "Nephritis",
  "التهاب الكبد": "Hepatitis",
  "ذات الرئه": "Pneumonia",
  "التهاب رئوي": "Pneumonia",
  "نقص الترويه": "Ischemia",
  "نقص الترويه الدمويه": "Ischemia",
  "احتشاء": "Infarction",
  "احتشاء عضله القلب": "Myocardial Infarction (MI)",
  "قصور القلب": "Heart Failure (HF)",
  "فشل كلوي": "Renal Failure",
  "سكته دماغيه": "Stroke / CVA",
  "جلطه دماغيه": "Stroke / CVA",
  "التهاب السحايا": "Meningitis",
  "انتان": "Sepsis",
  "تعفن الدم": "Sepsis"
};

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

function escapeHTML(str) {
  const div = document.createElement('div');
  div.textContent = str || "";
  return div.innerHTML;
}

function saveToStorage() {
  localStorage.setItem("medstep_cards", JSON.stringify(cards));
}

// --- صور البطاقات (اختيار، ضغط، معاينة، إزالة) ---
function handleCardImageSelect(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    alert("يرجى اختيار ملف صورة صالح.");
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

      pendingCardImageData = canvas.toDataURL("image/jpeg", 0.78);
      updateImagePreviewUI();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function clearCardImage() {
  pendingCardImageData = "";
  const input = document.getElementById("cardImageInput");
  if (input) input.value = "";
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
    if (statusText) statusText.textContent = "تم تجهيز الصورة وجاهزة للحفظ";
    if (clearBtn) clearBtn.style.display = "inline-flex";
  } else {
    if (wrap) wrap.style.display = "none";
    if (img) img.src = "";
    if (statusText) statusText.textContent = "لم يتم اختيار صورة";
    if (clearBtn) clearBtn.style.display = "none";
  }
}

function renderCards() {
  const box = document.getElementById('cards');
  const filteredCards = currentFilter === "الكل"
    ? cards
    : cards.filter(c => c.subject === currentFilter);

  document.getElementById('cardsCount').textContent = filteredCards.length;
  box.innerHTML = "";

  if (filteredCards.length === 0) {
    box.innerHTML = `<p style="text-align:center; color:var(--text-muted); grid-column: 1/-1; padding: 20px;">
      ${cards.length === 0 ? 'لا توجد بطاقات بعد. أضف أول بطاقة طبية لك!' : 'لا توجد بطاقات مطابقة للفلتر الحالي.'}
    </p>`;
    return;
  }

  filteredCards.forEach(card => {
    const cardImgHtml = card.image
      ? `<img src="${card.image}" alt="صورة البطاقة" class="card-media-img">`
      : "";

    box.innerHTML += `
      <div class="flip-card" onclick="this.classList.toggle('flipped')">
        <div class="flip-card-inner">
          <div class="flip-card-front">
            <div class="card-top">
              <span class="card-subject">📚 ${escapeHTML(card.subject)}</span>
              <span>👆 اضغط للقلب</span>
            </div>
            <div class="card-question">
              ${cardImgHtml}
              <span>${escapeHTML(card.question)}</span>
            </div>
            <div class="card-top" style="justify-content: flex-end;">
              <button type="button" class="delete-btn" onclick="event.stopPropagation(); deleteCard(${card.id})">حذف</button>
            </div>
          </div>
          <div class="flip-card-back">
            <div class="card-top">
              <span>💡 الجواب</span>
              <span>👆 اضغط للعودة</span>
            </div>
            <div class="card-answer">${escapeHTML(card.answer)}</div>
          </div>
        </div>
      </div>`;
  });
}

function renderSubjects() {
  const slider = document.getElementById('subjectsSlider');
  const uniqueSubjects = [...new Set(cards.map(c => c.subject))];

  if (currentFilter !== "الكل" && !uniqueSubjects.includes(currentFilter)) {
    currentFilter = "الكل";
  }

  const subjects = ["الكل", ...uniqueSubjects];
  slider.innerHTML = subjects.map(sub => {
    const count = sub === "الكل" ? cards.length : cards.filter(c => c.subject === sub).length;
    const activeClass = currentFilter === sub ? "active" : "";
    return `<div class="subject-chip ${activeClass}" onclick="filterSubject('${sub.replace(/'/g, "\\'")}')">
      ${escapeHTML(sub)} <span style="opacity: 0.8; font-size: 11px;">(${count})</span>
    </div>`;
  }).join('');
}

function filterSubject(sub) {
  currentFilter = sub;
  renderSubjects();
  renderCards();
}

function saveCard() {
  const q = document.getElementById('question').value.trim();
  const a = document.getElementById('answer').value.trim();
  const s = document.getElementById('subject').value;

  if (!q || !a) return alert("يرجى كتابة السؤال والجواب أولاً!");

  const newCard = {
    id: Date.now(),
    subject: s,
    question: q,
    answer: a,
    image: pendingCardImageData || ""
  };

  try {
    cards.unshift(newCard);
    saveToStorage();
  } catch (_) {
    cards.shift();
    alert("مساحة التخزين المحلية ممتلئة. يُنصح بحذف بعض الصور أو البطاقات الكبيرة.");
    return;
  }

  renderSubjects();
  renderCards();

  document.getElementById('question').value = "";
  document.getElementById('answer').value = "";
  clearCardImage();
}

function deleteCard(id) {
  if (!confirm("هل أنت متأكد من حذف هذه البطاقة؟")) return;
  cards = cards.filter(c => c.id !== id);
  saveToStorage();
  renderSubjects();
  renderCards();
}

// --- نظام جلسة المراجعة وملء الشاشة ---
function syncFullScreenReviewUI() {
  const active = isFullScreenReview || Boolean(document.fullscreenElement);
  document.body.classList.toggle("fullscreen-review-mode", active);
  const btn = document.getElementById("fullscreenReviewBtn");
  if (btn) {
    btn.textContent = active ? "🗗 خروج من ملء الشاشة" : "⛶ ملء الشاشة";
  }
}

async function toggleFullScreenReview() {
  const currentlyActive = isFullScreenReview || Boolean(document.fullscreenElement);

  if (!currentlyActive) {
    isFullScreenReview = true;
    const section = document.getElementById('reviewSection');
    if (section && section.style.display === "none") {
      startReview();
    }
    syncFullScreenReviewUI();

    try {
      if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      }
    } catch (_) {}
  } else {
    isFullScreenReview = false;
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch (_) {}
    syncFullScreenReviewUI();
  }
}

document.addEventListener("fullscreenchange", function () {
  if (!document.fullscreenElement) {
    isFullScreenReview = false;
  }
  syncFullScreenReviewUI();
});

function startReview() {
  const pool = currentFilter === "الكل"
    ? [...cards]
    : cards.filter(c => c.subject === currentFilter);

  if (pool.length === 0) {
    return alert("لا توجد بطاقات للمراجعة في القسم المحدد!");
  }

  reviewQueue = pool.sort(() => Math.random() - 0.5);
  reviewTotal = reviewQueue.length;
  showReviewAnswer = false;

  const section = document.getElementById('reviewSection');
  section.style.display = "block";
  section.scrollIntoView({ behavior: "smooth" });
  renderReviewCard();
}

function renderReviewCard() {
  const box = document.getElementById('reviewBox');
  if (reviewQueue.length === 0) {
    box.innerHTML = `
      <div class="review-card-box">
        <h3 style="color: #4ade80; margin-bottom: 10px;">🎉 أحسنت! أنهيت جلسة المراجعة</h3>
        <p style="color: var(--text-muted); margin-bottom: 15px;">لقد راجعت جميع البطاقات بنجاح.</p>
        <button type="button" class="btn" onclick="endReview()">إغلاق الجلسة</button>
      </div>`;
    return;
  }

  const current = reviewQueue[0];
  const reviewImgHtml = current.image
    ? `<img src="${current.image}" alt="صورة الحالة" class="fsrs-media-img">`
    : "";

  box.innerHTML = `
    <div class="review-card-box">
      <div class="review-progress">
        المادة: ${escapeHTML(current.subject)} | المتبقي: ${reviewQueue.length} من ${reviewTotal}
      </div>
      <div class="review-content">
        ${reviewImgHtml}
        <span>${escapeHTML(current.question)}</span>
      </div>
      ${showReviewAnswer
        ? `<div class="review-answer-box"><strong>💡 الإجابة:</strong><br>${escapeHTML(current.answer)}</div>
           <div class="review-actions">
             <button type="button" class="tool-btn btn-hard" onclick="rateCard(false)">🔁 صعب (أعدها لاحقاً)</button>
             <button type="button" class="tool-btn btn-easy" onclick="rateCard(true)">✅ تذكرتها</button>
           </div>`
        : `<button type="button" class="btn" onclick="revealReviewAnswer()">إظهار الإجابة</button>`
      }
    </div>`;
}

function revealReviewAnswer() {
  showReviewAnswer = true;
  renderReviewCard();
}

function rateCard(remembered) {
  const card = reviewQueue.shift();
  if (!remembered) {
    reviewQueue.push(card);
  }
  showReviewAnswer = false;
  renderReviewCard();
}

function endReview() {
  if (isFullScreenReview || document.fullscreenElement) {
    isFullScreenReview = false;
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen();
      }
    } catch (_) {}
    syncFullScreenReviewUI();
  }
  document.getElementById('reviewSection').style.display = "none";
  reviewQueue = [];
}

// --- النافذة الجانبية والمترجم والمحاضرات ---
function toggleDrawer() {
  document.getElementById('studyDrawer').classList.toggle('open');
  document.getElementById('studyDrawerBackdrop').classList.toggle('open');
}

function switchTab(tab) {
  document.querySelectorAll('.drawer-tab-panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.drawer-tab-btn').forEach(b => b.classList.remove('active'));
  if (tab === 'trans') {
    document.getElementById('tabTrans').classList.add('active');
    document.querySelectorAll('.drawer-tab-btn')[0].classList.add('active');
  } else {
    document.getElementById('tabLect').classList.add('active');
    document.querySelectorAll('.drawer-tab-btn')[1].classList.add('active');
  }
}

async function translateMedicalTerm() {
  const inputEl = document.getElementById('medicalTermInput');
  const resultEl = document.getElementById('translationResult');
  const term = inputEl.value.trim();
  const dir = document.getElementById('translateDirection').value;

  if (!term) {
    resultEl.innerHTML = `<span style="color:#f87171;">يرجى إدخال مصطلح أو نص طبي أولاً.</span>`;
    return;
  }

  const lower = term.toLowerCase();
  const normAr = normalizeArabic(term);

  if (dir === 'en|ar' && medicalDictionary[lower]) {
    const item = medicalDictionary[lower];
    resultEl.innerHTML = `
      <div><strong>المصطلح:</strong> ${escapeHTML(term)}</div>
      <div style="margin-top:6px;"><strong>الترجمة الطبية:</strong> <span style="color:#c084fc; font-weight:700;">${escapeHTML(item.ar)}</span></div>
      <div style="margin-top:6px; font-size:12.5px; color:var(--text-muted);"><strong>التحليل اللفظي:</strong> ${escapeHTML(item.root)}</div>
    `;
    return;
  }

  if (dir === 'ar|en' && arToEnMedicalDictionary[normAr]) {
    resultEl.innerHTML = `
      <div><strong>المصطلح:</strong> ${escapeHTML(term)}</div>
      <div style="margin-top:6px;"><strong>المقابل الطبي:</strong> <span style="color:#c084fc; font-weight:700;">${escapeHTML(arToEnMedicalDictionary[normAr])}</span></div>
      <div style="margin-top:6px; font-size:12px; color:var(--text-muted);">المصدر: قاموس طبي محلي</div>
    `;
    return;
  }

  resultEl.innerHTML = `<span style="color:var(--text-muted);">جاري الترجمة...</span>`;
  try {
    const [fromLang, toLang] = dir.split('|');
    const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(term)}&langpair=${fromLang}|${toLang}`);
    const data = await res.json();
    const translated = data?.responseData?.translatedText;

    if (translated) {
      const note = dir === 'ar|en'
        ? `<div style="margin-top:6px; font-size:12px; color:var(--text-muted);">تنبيه: ترجمة آلية من العربية للإنجليزية، يُفضّل مراجعة المصطلح الطبي الدقيق.</div>`
        : "";
      resultEl.innerHTML = `
        <div><strong>النص الأصلي:</strong> ${escapeHTML(term)}</div>
        <div style="margin-top:6px;"><strong>الترجمة:</strong> <span style="color:#c084fc; font-weight:700;">${escapeHTML(translated)}</span></div>
        ${note}
      `;
    } else {
      resultEl.innerHTML = `<span style="color:#f87171;">تعذّر إتمام الترجمة حالياً.</span>`;
    }
  } catch (e) {
    resultEl.innerHTML = `<span style="color:#f87171;">لا يوجد اتصال بالإنترنت للترجمة الفورية، جرّب مصطلحاً من القاموس المحلي (مثل Dyspnea أو زلة تنفسية).</span>`;
  }
}

function handleLectureUpload(event) {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;

  files.forEach(file => {
    lectures.unshift({
      id: Date.now() + Math.random(),
      name: file.name,
      sizeKB: Math.max(1, Math.round(file.size / 1024)),
      type: file.type || 'ملف'
    });
  });

  try {
    localStorage.setItem("medstep_lectures", JSON.stringify(lectures));
  } catch (_) {
    alert("مساحة التخزين المحلية ممتلئة.");
  }
  renderLectures();
  event.target.value = "";
}

function renderLectures() {
  const listEl = document.getElementById('lecturesList');
  if (!lectures.length) {
    listEl.innerHTML = `
      <p style="color: var(--text-muted); font-size: 13px; text-align: center;">
        لم تقم بإرفاق أي ملفات محاضرة بعد. اضغط فوق لإضافة ملف PDF أو صور.
      </p>`;
    return;
  }

  listEl.innerHTML = lectures.map(lec => `
    <div class="lecture-item">
      <div style="overflow:hidden; text-overflow:ellipsis;">
        <div style="font-weight:700;">📄 ${escapeHTML(lec.name)}</div>
        <div style="font-size:11px; color:var(--text-muted);">${lec.sizeKB} KB</div>
      </div>
      <button type="button" class="delete-btn" onclick="deleteLecture('${String(lec.id)}')">حذف</button>
    </div>
  `).join('');
}

function deleteLecture(id) {
  lectures = lectures.filter(l => String(l.id) !== String(id));
  localStorage.setItem("medstep_lectures", JSON.stringify(lectures));
  renderLectures();
}

// --- الوضع الليلي والنهاري ---
function toggleDarkMode() {
  const isLight = document.body.classList.toggle('light-mode');
  document.getElementById('themeToggleBtn').textContent = isLight ? "☀️" : "🌙";
  localStorage.setItem("medstep_theme", isLight ? "light" : "dark");
}

if (localStorage.getItem("medstep_theme") === "light") {
  document.body.classList.add('light-mode');
  document.getElementById('themeToggleBtn').textContent = "☀️";
}

// --- المؤقت العائم ---
function toggleMinimizeTimer() {
  const timerBox = document.getElementById('floatingTimerModal');
  const btn = document.getElementById('timerCollapseBtn');
  if (!timerBox) return;

  const isMinimized = timerBox.classList.toggle('minimized');
  if (btn) btn.textContent = isMinimized ? "+" : "_";
}

function updateTimerLabel() {
  const titleSpan = document.querySelector('#floatingTimerModal .floating-timer-top span');
  if (titleSpan) {
    titleSpan.textContent = isBreakMode ? "⏱️ المؤقت (استراحة)" : "⏱️ المؤقت (تركيز)";
  }
}

function updateTimerDisplay() {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  document.getElementById('timerDisplay').textContent = `${m}:${s}`;
  updateTimerLabel();
}

function toggleTimer() {
  timerRunning = !timerRunning;
  document.getElementById('timerToggleBtn').textContent = timerRunning ? "إيقاف" : "ابدأ";
  if (timerRunning) {
    timerInterval = setInterval(() => {
      seconds--;
      updateTimerDisplay();
      if (seconds <= 0) {
        clearInterval(timerInterval);
        timerRunning = false;
        document.getElementById('timerToggleBtn').textContent = "ابدأ";
        alert(isBreakMode ? "☕ انتهت فترة الراحة! عد للتركيز." : "⏰ انتهت جلسة التركيز (25 دقيقة)! خذ استراحة.");
        resetTimer();
      }
    }, 1000);
  } else {
    clearInterval(timerInterval);
  }
}

function switchPomodoroMode() {
  clearInterval(timerInterval);
  timerRunning = false;
  isBreakMode = !isBreakMode;
  seconds = (isBreakMode ? 5 : 25) * 60;
  document.getElementById('timerToggleBtn').textContent = "ابدأ";
  document.getElementById('timerModeBtn').style.borderColor = isBreakMode ? "#22c55e" : "";
  updateTimerDisplay();
}

function resetTimer() {
  clearInterval(timerInterval);
  timerRunning = false;
  seconds = (isBreakMode ? 5 : 25) * 60;
  document.getElementById('timerToggleBtn').textContent = "ابدأ";
  updateTimerDisplay();
}

// التشغيل الأولي
renderSubjects();
renderCards();
renderLectures();
updateTimerDisplay();
updateImagePreviewUI();
