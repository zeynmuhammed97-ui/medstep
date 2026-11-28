const STORAGE_KEYS = {
  cards: "medstep_cards",
  lectures: "medstep_lectures",
  theme: "medstep_theme"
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
let currentFilter = "الكل";
let reviewQueue = [];
let reviewTotal = 0;
let showReviewAnswer = false;

let timerInterval = null;
let timerRunning = false;
let isBreakMode = false;
let seconds = 25 * 60;
let targetEndTime = null;
let pendingCardImageData = "";

const medicalDictionary = {
  "dyspnea": { ar: "زلة تنفسية / ضيق في التنفس", root: "Dys- (صعب/مضطرب) + -pnea (تنفس)" },
  "tachycardia": { ar: "تسرّع القلب", root: "Tachy- (سريع) + cardi- (قلب) + -ia (حالة)" },
  "bradycardia": { ar: "بطء القلب", root: "Brady- (بطيء) + cardi- (قلب) + -ia (حالة)" },
  "hypertension": { ar: "فرط ضغط الدم", root: "Hyper- (مفرط) + tension (ضغط)" },
  "hypotension": { ar: "انخفاض ضغط الدم", root: "Hypo- (منخفض) + tension (ضغط)" }
};

function generateUniqueId() {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str == null ? "" : String(str);
  return div.innerHTML;
}

function escapeAttr(str) {
  return escapeHTML(str).replace(/'/g, "&#39;").replace(/"/g, "&quot;");
}

function saveToStorage() {
  try {
    localStorage.setItem(STORAGE_KEYS.cards, JSON.stringify(cards));
    return true;
  } catch (e) {
    alert("تعذّر حفظ البطاقات: قد تكون مساحة التخزين المحلية ممتلئة (خصوصاً بسبب الصور).");
    return false;
  }
}

function saveLecturesToStorage() {
  try {
    localStorage.setItem(STORAGE_KEYS.lectures, JSON.stringify(lectures));
    return true;
  } catch (e) {
    alert("تعذّر حفظ قائمة المحاضرات بسبب امتلاء مساحة التخزين.");
    return false;
  }
}

function handleLectureUpload(event) {
  const files = Array.from(event.target?.files || []);
  if (!files.length) return;

  const maxLocalBytes = 1.5 * 1024 * 1024;
  let processed = 0;
  const newItems = [];

  files.forEach(file => {
    const baseItem = {
      id: generateUniqueId(),
      name: file.name,
      type: file.type || "application/octet-stream",
      sizeKB: Math.max(1, Math.round(file.size / 1024)),
      dataUrl: ""
    };

    if (file.size > maxLocalBytes) {
      newItems.push(baseItem);
      processed++;
      finalizeUpload();
      return;
    }

    const reader = new FileReader();
    reader.onload = function (e) {
      baseItem.dataUrl = typeof e.target?.result === "string" ? e.target.result : "";
      newItems.push(baseItem);
      processed++;
      finalizeUpload();
    };
    reader.onerror = function () {
      newItems.push(baseItem);
      processed++;
      finalizeUpload();
    };
    reader.readAsDataURL(file);
  });

  function finalizeUpload() {
    if (processed < files.length) return;
    const previousLectures = [...lectures];
    lectures = [...newItems, ...lectures];
    if (!saveLecturesToStorage()) {
      lectures = previousLectures;
      return;
    }
    renderLectures();
    if (event.target) event.target.value = "";
  }
}

function openLecture(id) {
  const lec = lectures.find(l => String(l.id) === String(id));
  if (!lec) return;

  if (!lec.dataUrl) {
    alert("هذا الملف أكبر من الحد المسموح للتخزين المحلي في المتصفح (أكثر من 1.5 MB) أو لم يُحفظ رابطه، لذا لا يمكن فتحه مباشرة.");
    return;
  }

  const win = window.open("", "_blank", "noopener,noreferrer");
  if (!win) {
    alert("يرجى السماح للنوافذ المنبثقة (Pop-ups) في المتصفح لفتح الملف.");
    return;
  }

  win.document.write(`
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="UTF-8" />
      <title>${escapeHTML(lec.name)}</title>
      <style>
        body { margin: 0; font-family: system-ui, sans-serif; background: #111; color: #fff; display: flex; flex-direction: column; height: 100vh; }
        .bar { padding: 10px 16px; background: #1e1b4b; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
        a { color: #f472b6; font-weight: bold; text-decoration: none; }
        iframe, img { flex: 1; width: 100%; border: none; object-fit: contain; }
      </style>
    </head>
    <body>
      <div class="bar">
        <span>📄 ${escapeHTML(lec.name)}</span>
        <a href="${escapeAttr(lec.dataUrl)}" download="${escapeAttr(lec.name)}">⬇ تحميل الملف</a>
      </div>
      ${lec.type.startsWith("image/")
        ? `<img src="${escapeAttr(lec.dataUrl)}" alt="${escapeAttr(lec.name)}" />`
        : `<iframe src="${escapeAttr(lec.dataUrl)}" title="${escapeAttr(lec.name)}"></iframe>`
      }
    </body>
    </html>
  `);
  win.document.close();
}

function renderLectures() {
  const listEl = document.getElementById("lecturesList");
  if (!listEl) return;

  if (!lectures.length) {
    listEl.innerHTML = `<p style="color: var(--text-muted); font-size: 13px; text-align: center;">لا توجد ملفات.</p>`;
    return;
  }

  listEl.innerHTML = lectures.map(lec => `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:10px; background:var(--bg-soft); border-radius:8px; margin-bottom:8px;">
      <div style="min-width:0;">
        <div style="font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">📄 ${escapeHTML(lec.name)}</div>
        <div style="font-size:11px; color:var(--text-muted);">${escapeHTML(lec.sizeKB)} KB</div>
      </div>
      <div style="display:flex; gap:6px; flex-shrink:0;">
        <button type="button" class="btn-small-ghost" onclick="openLecture('${escapeAttr(lec.id)}')">فتح</button>
        <button type="button" class="delete-btn" onclick="deleteLecture('${escapeAttr(lec.id)}')">حذف</button>
      </div>
    </div>`).join("");
}
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);

      pendingCardImageData = canvas.toDataURL("image/jpeg", 0.78);
      updateImagePreviewUI();
    };
    img.onerror = function () {
      alert("تعذّر قراءة الصورة المختارة.");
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
    if (statusText) statusText.textContent = "تم تجهيز الصورة";
    if (clearBtn) clearBtn.style.display = "inline-block";
  } else {
    if (wrap) wrap.style.display = "none";
    if (img) img.src = "";
    if (statusText) statusText.textContent = "لم يتم اختيار صورة";
    if (clearBtn) clearBtn.style.display = "none";
  }
}

function renderCards() {
  const box = document.getElementById("cards");
  const countEl = document.getElementById("cardsCount");
  const searchQuery = (document.getElementById("cardSearchInput")?.value || "").trim().toLowerCase();
  if (!box) return;

  const filteredCards = cards.filter(c => {
    const matchesSubject = currentFilter === "الكل" || c.subject === currentFilter;
    const matchesSearch = !searchQuery ||
      String(c.question || "").toLowerCase().includes(searchQuery) ||
      String(c.answer || "").toLowerCase().includes(searchQuery) ||
      String(c.subject || "").toLowerCase().includes(searchQuery);
    return matchesSubject && matchesSearch;
  });

  if (countEl) countEl.textContent = filteredCards.length;
  box.innerHTML = "";

  if (filteredCards.length === 0) {
    box.innerHTML = `<p style="text-align:center; color:var(--text-muted); grid-column: 1/-1;">لا توجد بطاقات.</p>`;
    return;
  }

  filteredCards.forEach(card => {
    const imgHtml = card.image
      ? `<img src="${escapeAttr(card.image)}" style="max-width: 100%; max-height: 85px; border-radius: 8px; margin-bottom: 6px; object-fit: contain;" alt="صورة البطاقة">`
      : "";

    box.innerHTML += `
      <div class="flip-card" onclick="this.classList.toggle('flipped')">
        <div class="flip-card-inner">
          <div class="flip-card-front">
            <div class="card-top">
              <span class="card-subject">📚 ${escapeHTML(card.subject)}</span>
              <span>👆 اضغط للقلب</span>
            </div>
            <div class="card-question">${imgHtml}${escapeHTML(card.question)}</div>
            <div class="card-top" style="justify-content: flex-end;">
              <button type="button" class="delete-btn" onclick="event.stopPropagation(); deleteCard('${escapeAttr(card.id)}')">حذف</button>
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
  const slider = document.getElementById("subjectsSlider");
  if (!slider) return;

  const uniqueSubjects = [...new Set(cards.map(c => c.subject).filter(Boolean))];
  if (currentFilter !== "الكل" && !uniqueSubjects.includes(currentFilter)) {
    currentFilter = "الكل";
  }

  const subjects = ["الكل", ...uniqueSubjects];
  slider.innerHTML = subjects.map(sub => {
    const count = sub === "الكل" ? cards.length : cards.filter(c => c.subject === sub).length;
    const safeSub = String(sub).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    return `<div class="subject-chip ${currentFilter === sub ? "active" : ""}" onclick="filterSubject('${safeSub}')">${escapeHTML(sub)} (${count})</div>`;
  }).join("");
}

function filterSubject(sub) {
  currentFilter = sub;
  renderSubjects();
  renderCards();
}

function saveCard() {
  const qEl = document.getElementById("question");
  const aEl = document.getElementById("answer");
  const sEl = document.getElementById("subject");
  if (!qEl || !aEl || !sEl) return;

  const q = qEl.value.trim();
  const a = aEl.value.trim();
  const s = sEl.value.trim() || "عام";

  if (!q || !a) {
    alert("املأ السؤال والجواب!");
    return;
  }

  const newCard = {
    id: generateUniqueId(),
    subject: s,
    question: q,
    answer: a,
    image: pendingCardImageData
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
}

function deleteCard(id) {
  if (!confirm("تأكيد الحذف؟")) return;
  const previousCards = [...cards];
  cards = cards.filter(c => String(c.id) !== String(id));
  if (!saveToStorage()) {
    cards = previousCards;
    return;
  }
  renderSubjects();
  renderCards();
}

function exportCardsJSON() {
  const payload = JSON.stringify({ exportedAt: new Date().toISOString(), cards }, null, 2);
  const blob = new Blob([payload], { type: "application/json" });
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
      const imported = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.cards) ? parsed.cards : null);
      if (!imported) {
        alert("ملف النسخة الاحتياطية غير صالح.");
        return;
      }

      const normalized = imported
        .filter(item => item && item.question && item.answer)
        .map(item => ({
          id: String(item.id || generateUniqueId()),
          subject: String(item.subject || "عام"),
          question: String(item.question),
          answer: String(item.answer),
          image: typeof item.image === "string" ? item.image : ""
        }));

      const previousCards = [...cards];
      cards = [...normalized, ...cards];
      if (!saveToStorage()) {
        cards = previousCards;
        return;
      }

      renderSubjects();
      renderCards();
      alert(`تم استيراد ${normalized.length} بطاقة بنجاح.`);
    } catch (err) {
      alert("تعذّر قراءة ملف JSON.");
    } finally {
      event.target.value = "";
    }
  };
  reader.readAsText(file);
}

function startReview() {
  const pool = currentFilter === "الكل"
    ? [...cards]
    : cards.filter(c => c.subject === currentFilter);

  if (pool.length === 0) {
    alert("لا توجد بطاقات!");
    return;
  }

  reviewQueue = pool.sort(() => Math.random() - 0.5);
  reviewTotal = reviewQueue.length;
  showReviewAnswer = false;

  const reviewSection = document.getElementById("reviewSection");
  if (reviewSection) {
    reviewSection.style.display = "block";
    reviewSection.scrollIntoView({ behavior: "smooth" });
  }
  renderReviewCard();
}

function renderReviewCard() {
  const box = document.getElementById("reviewBox");
  if (!box) return;

  if (reviewQueue.length === 0) {
    box.innerHTML = `
      <div class="review-card-box">
        <h3 style="color:#4ade80; margin-bottom:10px;">🎉 أنهيت الجلسة!</h3>
        <button type="button" class="btn" onclick="endReview()">إغلاق</button>
      </div>`;
    return;
  }

  const current = reviewQueue[0];
  const imgHtml = current.image
    ? `<div style="margin-bottom:10px;"><img src="${escapeAttr(current.image)}" alt="صورة المراجعة" style="max-width: 100%; max-height: 150px; border-radius: 10px; object-fit: contain;"></div>`
    : "";

  box.innerHTML = `
    <div class="review-card-box">
      <div class="review-progress">${escapeHTML(current.subject)} | المتبقي: ${reviewQueue.length}/${reviewTotal}</div>
      <div class="review-content">${imgHtml}${escapeHTML(current.question)}</div>
      ${showReviewAnswer
        ? `<div class="review-answer-box"><strong>💡 الإجابة:</strong><br>${escapeHTML(current.answer)}</div>
           <div class="review-actions">
             <button type="button" class="btn-hard" onclick="rateCard(false)">🔁 صعب</button>
             <button type="button" class="btn-easy" onclick="rateCard(true)">✅ تذكرتها</button>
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
  if (!remembered && card) reviewQueue.push(card);
  showReviewAnswer = false;
  renderReviewCard();
}

function endReview() {
  const reviewSection = document.getElementById("reviewSection");
  if (reviewSection) reviewSection.style.display = "none";
  reviewQueue = [];
}

function toggleDrawer() {
  const drawer = document.getElementById("studyDrawer");
  const backdrop = document.getElementById("studyDrawerBackdrop");
  if (drawer) drawer.classList.toggle("open");
  if (backdrop) backdrop.classList.toggle("open");
}

function switchTab(tab) {
  document.querySelectorAll(".drawer-tab-panel").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".drawer-tab-btn").forEach(b => b.classList.remove("active"));

  if (tab === "trans") {
    document.getElementById("tabTrans")?.classList.add("active");
    document.querySelectorAll(".drawer-tab-btn")[0]?.classList.add("active");
  } else {
    document.getElementById("tabLect")?.classList.add("active");
    document.querySelectorAll(".drawer-tab-btn")[1]?.classList.add("active");
  }
}

function findDictionaryMatch(term, dir) {
  const normalized = term.toLowerCase().trim();
  if (dir === "en|ar" && medicalDictionary[normalized]) {
    return { term, ...medicalDictionary[normalized] };
  }
  if (dir === "ar|en") {
    const entry = Object.entries(medicalDictionary).find(([, val]) =>
      val.ar.toLowerCase().includes(normalized)
    );
    if (entry) {
      return { term: entry[0], ...entry[1] };
    }
  }
  return null;
}

async function translateMedicalTerm() {
  const inputEl = document.getElementById("medicalTermInput");
  const resultEl = document.getElementById("translationResult");
  const dirEl = document.getElementById("translateDirection");
  if (!inputEl || !resultEl || !dirEl) return;

  const term = inputEl.value.trim();
  const dir = dirEl.value;

  if (!term) {
    resultEl.innerHTML = `<span style="color:#f87171;">أدخل مصطلحاً.</span>`;
    return;
  }

  const dictMatch = findDictionaryMatch(term, dir);
  if (dictMatch) {
    resultEl.innerHTML = `
      <div><strong>المصطلح:</strong> ${escapeHTML(dictMatch.term)}</div>
      <div><strong>الترجمة:</strong> <span style="color:#c084fc;">${escapeHTML(dictMatch.ar)}</span></div>
      <div style="font-size:12px; color:var(--text-muted); margin-top:4px;"><strong>التحليل:</strong> ${escapeHTML(dictMatch.root)}</div>`;
    return;
  }

  resultEl.innerHTML = `<span style="color:var(--text-muted);">جاري الترجمة...</span>`;
  try {
    const [fromLang, toLang] = dir.split("|");
    const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(term)}&langpair=${encodeURIComponent(fromLang)}|${encodeURIComponent(toLang)}`);
    if (!res.ok) throw new Error("Network response error");
    const data = await res.json();
    const translated = data?.responseData?.translatedText;

    if (translated) {
      resultEl.innerHTML = `
        <div><strong>الأصلي:</strong> ${escapeHTML(term)}</div>
        <div><strong>الترجمة:</strong> <span style="color:#c084fc;">${escapeHTML(translated)}</span></div>`;
    } else {
      resultEl.innerHTML = `<span style="color:#f87171;">تعذرت الترجمة.</span>`;
    }
  } catch (e) {
    resultEl.innerHTML = `<span style="color:#f87171;">لا يوجد اتصال أو تعذّر الوصول لخدمة الترجمة.</span>`;
  }
}

function handleLectureUpload(event) {
  const files = Array.from(event.target?.files || []);
  if (!files.length) return;

  const added = files.map(file => ({
    id: generateUniqueId(),
    name: file.name,
    sizeKB: Math.max(1, Math.round(file.size / 1024))
  }));

  lectures = [...added, ...lectures];
  if (!saveLecturesToStorage()) {
    lectures = lectures.slice(added.length);
    return;
  }

  renderLectures();
  event.target.value = "";
}

function renderLectures() {
  const listEl = document.getElementById("lecturesList");
  if (!listEl) return;

  if (!lectures.length) {
    listEl.innerHTML = `<p style="color: var(--text-muted); font-size: 13px; text-align: center;">لا توجد ملفات.</p>`;
    return;
  }

  listEl.innerHTML = lectures.map(lec => `
    <div style="display:flex; justify-content:space-between; align-items:center; padding:10px; background:var(--bg-soft); border-radius:8px; margin-bottom:8px;">
      <div>
        <div style="font-weight:700;">📄 ${escapeHTML(lec.name)}</div>
        <div style="font-size:11px; color:var(--text-muted);">${escapeHTML(lec.sizeKB)} KB</div>
      </div>
      <button type="button" class="delete-btn" onclick="deleteLecture('${escapeAttr(lec.id)}')">حذف</button>
    </div>`).join("");
}

function deleteLecture(id) {
  const previousLectures = [...lectures];
  lectures = lectures.filter(l => String(l.id) !== String(id));
  if (!saveLecturesToStorage()) {
    lectures = previousLectures;
    return;
  }
  renderLectures();
}

function syncThemeIcon() {
  const btn = document.getElementById("themeToggleBtn");
  if (!btn) return;
  const isLight = document.body.classList.contains("light-mode");
  btn.textContent = isLight ? "☀️" : "🌙";
}

function toggleDarkMode() {
  const isLight = document.body.classList.toggle("light-mode");
  syncThemeIcon();
  try {
    localStorage.setItem(STORAGE_KEYS.theme, isLight ? "light" : "dark");
  } catch (e) {}
}

if (localStorage.getItem(STORAGE_KEYS.theme) === "light") {
  document.body.classList.add("light-mode");
}
syncThemeIcon();

function toggleMinimizeTimer() {
  const timerBox = document.getElementById("floatingTimerModal");
  const btn = document.getElementById("timerCollapseBtn");
  if (!timerBox) return;
  const isMinimized = timerBox.classList.toggle("minimized");
  if (btn) btn.textContent = isMinimized ? "+" : "_";
}

function updateTimerDisplay() {
  const display = document.getElementById("timerDisplay");
  if (!display) return;
  const safeSeconds = Math.max(0, seconds);
  const m = Math.floor(safeSeconds / 60).toString().padStart(2, "0");
  const s = (safeSeconds % 60).toString().padStart(2, "0");
  display.textContent = `${m}:${s}`;
}

function stopTimerInterval() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  timerRunning = false;
  targetEndTime = null;
  const toggleBtn = document.getElementById("timerToggleBtn");
  if (toggleBtn) toggleBtn.textContent = "ابدأ";
}

function toggleTimer() {
  if (timerRunning) {
    if (targetEndTime) {
      seconds = Math.max(0, Math.ceil((targetEndTime - Date.now()) / 1000));
    }
    stopTimerInterval();
    updateTimerDisplay();
    return;
  }

  if (seconds <= 0) {
    seconds = (isBreakMode ? 5 : 25) * 60;
  }

  timerRunning = true;
  targetEndTime = Date.now() + seconds * 1000;
  const toggleBtn = document.getElementById("timerToggleBtn");
  if (toggleBtn) toggleBtn.textContent = "إيقاف";

  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    seconds = Math.max(0, Math.ceil((targetEndTime - Date.now()) / 1000));
    updateTimerDisplay();

    if (seconds <= 0) {
      const finishedBreak = isBreakMode;
      stopTimerInterval();
      seconds = (isBreakMode ? 5 : 25) * 60;
      updateTimerDisplay();
      alert(finishedBreak ? "☕ انتهت الراحة!" : "⏰ انتهت الجلسة!");
    }
  }, 250);
}

function switchPomodoroMode() {
  stopTimerInterval();
  isBreakMode = !isBreakMode;
  seconds = (isBreakMode ? 5 : 25) * 60;
  const modeBtn = document.getElementById("timerModeBtn");
  if (modeBtn) modeBtn.style.borderColor = isBreakMode ? "#22c55e" : "";
  updateTimerDisplay();
}

function resetTimer() {
  stopTimerInterval();
  seconds = (isBreakMode ? 5 : 25) * 60;
  updateTimerDisplay();
}

updateTimerDisplay();
renderSubjects();
renderCards();
renderLectures();
