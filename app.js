// ============================================================
// 1. المتغيرات العامة والحالة الأولية
// ============================================================
let cards = JSON.parse(localStorage.getItem("medstep_cards")) || [];
let selectedSubject = "";
let openSubjects = {};

// حالة جلسة المراجعة بنظام FSRS
let reviewQueue = [];
let totalSessionCards = 0;
let currentReviewCard = null;
let answerRevealed = false;
let hintRevealed = false;
let sessionStruggles = [];

// وضع التركيز والوضع الليلي وملء الشاشة
let isFocusMode = false;
let isDarkMode = localStorage.getItem("medstep_dark_mode") !== "0";
let isFullScreenReview = false;

// صورة البطاقة المؤقتة قبل الحفظ
let pendingCardImageData = "";

// مؤقت الدراسة (بومودورو + عدّاد الجلسة)
const POMODORO_WORK_SEC = 25 * 60;
const POMODORO_BREAK_SEC = 5 * 60;
let timerSeconds = POMODORO_WORK_SEC;
let timerMode = "work";
let timerRunning = false;
let sessionSeconds = 0;

const DAY_MS = 24 * 60 * 60 * 1000;

// ============================================================
// 2. أدوات مساعدة
// ============================================================
function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function ensureFSRSData(card) {
  const now = Date.now();
  return {
    ...card,
    hint: typeof card.hint === "string" ? card.hint : "",
    image: typeof card.image === "string" ? card.image : "",
    fsrs: {
      stability: typeof card.fsrs?.stability === "number" ? card.fsrs.stability : 0.4,
      difficulty: typeof card.fsrs?.difficulty === "number" ? card.fsrs.difficulty : 5.0,
      reps: typeof card.fsrs?.reps === "number" ? card.fsrs.reps : 0,
      lapses: typeof card.fsrs?.lapses === "number" ? card.fsrs.lapses : 0,
      lastReview: card.fsrs?.lastReview || null,
      due: typeof card.fsrs?.due === "number" ? card.fsrs.due : now
    }
  };
}

function saveToStorage() {
  localStorage.setItem("medstep_cards", JSON.stringify(cards));
}

function isCardDue(card, now = Date.now()) {
  const c = ensureFSRSData(card);
  return c.fsrs.due <= now;
}

function getCardStatusClass(card) {
  const c = ensureFSRSData(card);
  if (isCardDue(c)) return "status-due";
  if (c.fsrs.stability >= 3) return "status-mastered";
  return "status-new";
}

function formatDueText(dueTimestamp) {
  const diffMs = dueTimestamp - Date.now();
  if (diffMs <= 0) return "مستحقة الآن";

  const diffMinutes = Math.round(diffMs / (60 * 1000));
  if (diffMinutes < 60) return `بعد ${diffMinutes} دقيقة`;

  const diffHours = Math.round(diffMs / (60 * 60 * 1000));
  if (diffHours < 24) return `بعد ${diffHours} ساعة`;

  const diffDays = Math.round(diffMs / DAY_MS);
  if (diffDays === 1) return "غداً";
  return `بعد ${diffDays} أيام`;
}

// ============================================================
// 3. التهيئة الأولية للبطاقات
// ============================================================
cards = cards.map(ensureFSRSData);
saveToStorage();

// ============================================================
// 4. إدارة صور البطاقات
// ============================================================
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
    if (clearBtn) clearBtn.style.display = "inline-block";
  } else {
    if (wrap) wrap.style.display = "none";
    if (img) img.src = "";
    if (statusText) statusText.textContent = "لم يتم اختيار صورة";
    if (clearBtn) clearBtn.style.display = "none";
  }
}

// ============================================================
// 5. خوارزمية FSRS
// ============================================================
function computeFSRSUpdate(fsrs, rating, now = Date.now()) {
  let s = Math.max(0.1, fsrs.stability);
  let d = Math.min(10, Math.max(1, fsrs.difficulty));
  let reps = fsrs.reps;
  let lapses = fsrs.lapses;

  const elapsedDays = fsrs.lastReview
    ? Math.max(0, (now - fsrs.lastReview) / DAY_MS)
    : 0;

  const retrievability = Math.exp(Math.log(0.9) * (elapsedDays / s));
  const deltaD = -(rating - 3) * 0.65;
  d = Math.min(10, Math.max(1, +(d + deltaD).toFixed(2)));

  let intervalDays = 1;

  if (reps === 0 && !fsrs.lastReview) {
    if (rating === 1) {
      s = 0.25;
      lapses += 1;
      intervalDays = 0.007;
    } else if (rating === 2) {
      s = 0.8;
      reps = 1;
      intervalDays = 0.5;
    } else if (rating === 3) {
      s = 2.0;
      reps = 1;
      intervalDays = 1;
    } else if (rating === 4) {
      s = 4.0;
      reps = 1;
      intervalDays = 4;
    }
  } else {
    if (rating === 1) {
      lapses += 1;
      reps = 0;
      s = Math.max(0.2, +(s * 0.35 * Math.pow(11 - d, 0.15)).toFixed(2));
      intervalDays = 0.007;
    } else {
      reps += 1;
      const hardPenalty = rating === 2 ? 0.75 : 1;
      const easyBonus = rating === 4 ? 1.35 : 1;
      const difficultyFactor = Math.pow(11 - d, 0.2);
      const stabilityFactor = Math.pow(s, -0.35);
      const retrievabilityBoost = Math.exp(0.6 * (1 - retrievability));

      s = +(
        s *
        (1 + 1.4 * difficultyFactor * stabilityFactor * retrievabilityBoost * hardPenalty * easyBonus)
      ).toFixed(2);

      if (rating === 2) {
        intervalDays = Math.max(0.5, +(s * 0.8).toFixed(2));
      } else if (rating === 3) {
        intervalDays = Math.max(1, Math.round(s));
      } else if (rating === 4) {
        intervalDays = Math.max(2, Math.round(s * 1.25));
      }
    }
  }

  const nextDue = now + Math.round(intervalDays * DAY_MS);

  return {
    updatedFsrs: { stability: s, difficulty: d, reps, lapses, lastReview: now, due: nextDue },
    intervalDays,
    nextDue
  };
}

// ============================================================
// 6. إضافة وحذف البطاقات
// ============================================================
function saveCard() {
  const questionEl = document.getElementById("question");
  const answerEl = document.getElementById("answer");
  const subjectEl = document.getElementById("subject");
  const hintEl = document.getElementById("hint");

  const question = questionEl.value.trim();
  const answer = answerEl.value.trim();
  const subject = subjectEl.value;
  const hint = hintEl ? hintEl.value.trim() : "";

  if (!question || !answer) {
    alert("يرجى إدخال السؤال والجواب");
    return;
  }

  const newCard = ensureFSRSData({
    id: Date.now(),
    subject,
    question,
    answer,
    hint,
    image: pendingCardImageData
  });

  const previousCards = cards.slice();
  cards.push(newCard);

  try {
    saveToStorage();
  } catch (_) {
    cards = previousCards;
    alert("مساحة التخزين المحلية ممتلئة. لم يتم حفظ البطاقة.");
    return;
  }

  questionEl.value = "";
  answerEl.value = "";
  if (hintEl) hintEl.value = "";
  clearCardImage();
  questionEl.focus();

  renderCards();
  updateStats();
  renderSubjects();
}

function deleteCard(id) {
  cards = cards.filter(card => card.id !== id);
  sessionStruggles = sessionStruggles.filter(item => item.id !== id);
  saveToStorage();

  renderCards();
  updateStats();
  renderSubjects();
  renderSessionStruggles();
}

// ============================================================
// 7. عرض البطاقات
// ============================================================
function renderCards() {
  const cardsBox = document.getElementById("cards");
  if (!cardsBox) return;

  let searchText = "";
  const searchInput = document.getElementById("searchInput");
  if (searchInput) {
    searchText = searchInput.value.trim().toLowerCase();
  }

  cardsBox.innerHTML = "";

  const filteredCards = cards.filter(card => {
    const cardSubject = (card.subject || "").trim();
    const matchesSubject = !selectedSubject || cardSubject.toLowerCase() === selectedSubject.toLowerCase();
    const matchesSearch =
      !searchText ||
      (card.question || "").toLowerCase().includes(searchText) ||
      (card.answer || "").toLowerCase().includes(searchText) ||
      (card.hint || "").toLowerCase().includes(searchText) ||
      cardSubject.toLowerCase().includes(searchText);

    return matchesSubject && matchesSearch;
  });

  if (filteredCards.length === 0) {
    cardsBox.innerHTML = `<p class="empty-state">لا توجد بطاقات مطابقة للفلتر الحالي.</p>`;
    return;
  }

  filteredCards.forEach(rawCard => {
    const card = ensureFSRSData(rawCard);
    const dueLabel = formatDueText(card.fsrs.due);
    const statusClass = getCardStatusClass(card);
    const hintBadge = card.hint ? `<span class="hint-badge">💡 تلميح</span>` : "";
    const imgBadge = card.image ? `<span class="hint-badge">🖼️ صورة</span>` : "";
    const cardImgHtml = card.image ? `<img src="${card.image}" alt="صورة البطاقة" class="card-media-img">` : "";

    cardsBox.innerHTML += `
      <div class="flip-card ${statusClass}" data-card-id="${card.id}" onclick="this.classList.toggle('flipped')">
        <div class="flip-card-inner">
          <div class="flip-card-front">
            <div class="card-top">
              <div class="card-badges-group">
                <span class="card-subject" style="display: inline-flex; align-items: center; gap: 4px;">
  ${getSubjectIcon(card.subject)}
  <span>${escapeHtml(card.subject || "بدون مادة")}</span>
</span>
                ${imgBadge}
                ${hintBadge}
              </div>
              <span class="card-side-tag">${dueLabel}</span>
            </div>
            <div class="card-question">
              ${cardImgHtml}
              <span>${escapeHtml(card.question)}</span>
            </div>
            <div class="card-bottom">
              <span class="card-hint">اضغط للقلب • S: ${card.fsrs.stability}d</span>
            </div>
          </div>
          <div class="flip-card-back">
            <div class="card-top">
              <span class="card-back-label">💡 الجواب</span>
              <span class="card-side-tag">إجابة</span>
            </div>
            <div class="card-answer">${escapeHtml(card.answer)}</div>
            <div class="card-bottom">
              <button type="button" class="delete-btn" onclick="event.stopPropagation(); deleteCard(${card.id})">
                🗑 حذف
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  });
}

function updateStats() {
  const count = document.getElementById("cardCount");
  if (count) {
    const dueCount = cards.filter(c => isCardDue(c)).length;
    count.innerHTML = `${cards.length} <small>(مستحقة للمراجعة: ${dueCount})</small>`;
  }
}

function updateReviewProgress() {
  const wrap = document.getElementById("reviewProgressWrap");
  const fill = document.getElementById("reviewProgressFill");
  const text = document.getElementById("reviewProgressText");
  if (!wrap || !fill || !text) return;

  if (!currentReviewCard && reviewQueue.length === 0) {
    wrap.style.display = "none";
    return;
  }

  wrap.style.display = "flex";
  const remaining = reviewQueue.length + (currentReviewCard ? 1 : 0);
  const completed = Math.max(0, totalSessionCards - remaining);
  const pct = totalSessionCards > 0 ? Math.round((completed / totalSessionCards) * 100) : 0;

  fill.style.width = `${pct}%`;
  text.textContent = `${completed} / ${totalSessionCards}`;
}

// ============================================================
// 8. جلسة المراجعة
// ============================================================
function startReview() {
  const box = document.getElementById("reviewBox");
  if (!box) return;

  const now = Date.now();
  const basePool = selectedSubject
    ? cards.filter(c => (c.subject || "").trim().toLowerCase() === selectedSubject.trim().toLowerCase())
    : cards;

  if (basePool.length === 0) {
    alert("لا توجد بطاقات للمراجعة");
    return;
  }

  const dueCards = basePool
    .filter(c => isCardDue(c, now))
    .sort((a, b) => ensureFSRSData(a).fsrs.due - ensureFSRSData(b).fsrs.due);

  reviewQueue = dueCards.length > 0
    ? [...dueCards]
    : [...basePool].sort((a, b) => ensureFSRSData(a).fsrs.due - ensureFSRSData(b).fsrs.due);

  totalSessionCards = reviewQueue.length;
  sessionStruggles = [];
  renderSessionStruggles();
  nextReviewCard();
}

function startStrugglesReview() {
  if (sessionStruggles.length === 0) return;
  const idsSet = new Set(sessionStruggles.map(s => s.id));
  reviewQueue = cards.filter(c => idsSet.has(c.id));
  if (reviewQueue.length === 0) return;
  totalSessionCards = reviewQueue.length;
  nextReviewCard();
}

function endReviewSession() {
  currentReviewCard = null;
  reviewQueue = [];
  totalSessionCards = 0;
  answerRevealed = false;
  hintRevealed = false;
  updateReviewProgress();

  const box = document.getElementById("reviewBox");
  if (box) {
    box.innerHTML = `<p class="empty-state">تم إنهاء الجلسة. يمكنك بدء جلسة جديدة في أي وقت.</p>`;
  }
  renderSessionStruggles();
}

function nextReviewCard() {
  const box = document.getElementById("reviewBox");
  if (!box) return;

  answerRevealed = false;
  hintRevealed = false;

  if (reviewQueue.length === 0) {
    currentReviewCard = null;
    updateReviewProgress();
    box.innerHTML = `
      <div class="card empty-state">
        <h3>🎉 أحسنت! أنهيت بطاقات جلسة FSRS الحالية</h3>
        <p>تم تحديث مواعيد المراجعة القادمة لبطاقاتك تلقائياً.</p>
      </div>
    `;
    updateStats();
    renderCards();
    renderSubjects();
    renderSessionStruggles();
    return;
  }

  currentReviewCard = ensureFSRSData(reviewQueue.shift());
  updateReviewProgress();

  const hintButtonHtml = currentReviewCard.hint
    ? `<button type="button" class="tool-btn hint-btn" onclick="revealHint()">💡 تلميح</button>`
    : "";
  const reviewImgHtml = currentReviewCard.image
    ? `<div class="fsrs-image-wrap"><img src="${currentReviewCard.image}" alt="صورة الحالة" class="fsrs-media-img"></div>`
    : "";

  box.innerHTML = `
    <div class="card fsrs-review-card">
      <div class="fsrs-meta">
        <span>📚 ${escapeHtml(currentReviewCard.subject || "بدون مادة")}</span>
        <span>متبقي: ${reviewQueue.length + 1}</span>
      </div>
      <h3 class="fsrs-question-text">${escapeHtml(currentReviewCard.question)}</h3>
      ${reviewImgHtml}
      <div id="hintBox"></div>
      <div class="fsrs-controls-row">
        <button type="button" class="btn" onclick="showAnswer()">إظهار الجواب</button>
        ${hintButtonHtml}
        <button type="button" class="tool-btn" onclick="endReviewSession()">إنهاء الجلسة</button>
      </div>
      <div id="answerBox"></div>
    </div>
  `;
}

function revealHint() {
  if (!currentReviewCard || !currentReviewCard.hint || hintRevealed) return;
  hintRevealed = true;
  const hintBox = document.getElementById("hintBox");
  if (hintBox) {
    hintBox.innerHTML = `<div class="fsrs-hint-box">💡 تلميح: ${escapeHtml(currentReviewCard.hint)}</div>`;
  }
}

function showAnswer() {
  if (!currentReviewCard || answerRevealed) return;
  answerRevealed = true;

  const preview1 = formatDueText(computeFSRSUpdate(currentReviewCard.fsrs, 1).nextDue);
  const preview2 = formatDueText(computeFSRSUpdate(currentReviewCard.fsrs, 2).nextDue);
  const preview3 = formatDueText(computeFSRSUpdate(currentReviewCard.fsrs, 3).nextDue);
  const preview4 = formatDueText(computeFSRSUpdate(currentReviewCard.fsrs, 4).nextDue);

  document.getElementById("answerBox").innerHTML = `
    <hr>
    <p class="fsrs-answer-text">${escapeHtml(currentReviewCard.answer)}</p>
    <p class="fsrs-prompt">قيّم مدى تذكرك للإجابة (FSRS):</p>
    <div class="fsrs-ratings">
      <button type="button" class="fsrs-btn again" onclick="rateCard(1)">❌ نسيت [1]<br><small>${preview1}</small></button>
      <button type="button" class="fsrs-btn hard" onclick="rateCard(2)">😓 صعب [2]<br><small>${preview2}</small></button>
      <button type="button" class="fsrs-btn good" onclick="rateCard(3)">✅ جيد [3]<br><small>${preview3}</small></button>
      <button type="button" class="fsrs-btn easy" onclick="rateCard(4)">⚡ سهل [4]<br><small>${preview4}</small></button>
    </div>
  `;
}

function rateCard(rating) {
  if (!currentReviewCard) return;

  const now = Date.now();
  const cardIndex = cards.findIndex(c => c.id === currentReviewCard.id);
  if (cardIndex === -1) return;

  const currentData = ensureFSRSData(cards[cardIndex]);
  const { updatedFsrs, intervalDays } = computeFSRSUpdate(currentData.fsrs, rating, now);

  cards[cardIndex] = { ...currentData, fsrs: updatedFsrs };
  saveToStorage();

  if (rating === 1 || rating === 2) {
    const existingIdx = sessionStruggles.findIndex(s => s.id === currentData.id);
    const struggleEntry = { id: currentData.id, question: currentData.question, subject: currentData.subject, rating };
    if (existingIdx === -1) sessionStruggles.push(struggleEntry);
    else sessionStruggles[existingIdx] = struggleEntry;
  } else {
    sessionStruggles = sessionStruggles.filter(s => s.id !== currentData.id);
  }

  // إعادة البطاقة المنسية إلى بداية القائمة (مبدأ Anki)
  if (rating === 1 && intervalDays < 1) {
    reviewQueue.unshift(cards[cardIndex]);
    totalSessionCards++;
  }

  updateStats();
  renderCards();
  renderSubjects();
  renderSessionStruggles();
  nextReviewCard();
}

function renderSessionStruggles() {
  const box = document.getElementById("sessionStrugglesBox");
  if (!box) return;

  if (sessionStruggles.length === 0) {
    box.innerHTML = "";
    return;
  }

  const itemsHtml = sessionStruggles.map(item => {
    const tag = item.rating === 1 ? "نسيت" : "صعب";
    return `<li><span>[${tag}]</span> ${escapeHtml(item.question)}</li>`;
  }).join("");

  box.innerHTML = `
    <div class="struggles-box">
      <div class="struggles-header">
        <strong>📌 بطاقات تحتاج تركيزاً في هذه الجلسة (${sessionStruggles.length})</strong>
        <button type="button" class="tool-btn" onclick="startStrugglesReview()">إعادة مراجعتها الآن</button>
      </div>
      <ul class="struggles-list">${itemsHtml}</ul>
    </div>
  `;
}

// ============================================================
// 9. اختصارات الكيبورد
// ============================================================
document.addEventListener("keydown", function (e) {
  const activeTag = document.activeElement?.tagName;
  if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") return;

  if (e.key === "Escape") {
    const drawer = document.getElementById("studyDrawer");
    if (drawer?.classList.contains("open")) {
      toggleStudyDrawer(false);
      return;
    }
  }

  if (!currentReviewCard) return;

  if (e.code === "Space" || e.key === "Enter") {
    if (!answerRevealed) {
      e.preventDefault();
      showAnswer();
    }
  } else if (answerRevealed && ["1", "2", "3", "4"].includes(e.key)) {
    e.preventDefault();
    rateCard(Number(e.key));
  } else if (e.key === "Escape") {
    e.preventDefault();
    endReviewSession();
  }
});

// ============================================================
// 10. وضع التركيز والثيم
// ============================================================
function toggleFocusMode() {
  isFocusMode = !isFocusMode;
  document.body.classList.toggle("focus-mode", isFocusMode);
  document.querySelectorAll(".focus-toggle-btn").forEach(btn => {
    btn.textContent = isFocusMode ? "🔓 خروج من التركيز" : "🎯 وضع التركيز";
  });
  if (isFocusMode && !currentReviewCard && cards.length > 0) startReview();
}

function applyDarkModeUI() {
  document.body.classList.toggle("light-mode", !isDarkMode);
  const btn = document.getElementById("themeToggleBtn");
  if (btn) {
    btn.innerHTML = isDarkMode
      ? '<span>☀️</span> <span class="btn-text">نهاري</span>'
      : '<span>🌙</span> <span class="btn-text">ليلي</span>';
  }
}

function toggleDarkMode() {
  isDarkMode = !isDarkMode;
  localStorage.setItem("medstep_dark_mode", isDarkMode ? "1" : "0");
  applyDarkModeUI();
}

function syncFullScreenReviewUI() {
  const active = isFullScreenReview || Boolean(document.fullscreenElement);
  document.body.classList.toggle("fullscreen-review-mode", active);
  document.querySelectorAll(".fullscreen-review-btn").forEach(btn => {
    btn.textContent = active ? "🗗 خروج من ملء الشاشة" : "⛶ ملء الشاشة وتركيز";
  });
}

async function toggleFullScreenReview() {
  const currentlyActive = isFullScreenReview || Boolean(document.fullscreenElement);
  if (!currentlyActive) {
    isFullScreenReview = true;
    isFocusMode = true;
    document.body.classList.add("focus-mode");
    document.querySelectorAll(".focus-toggle-btn").forEach(btn => {
      btn.textContent = "🔓 خروج من التركيز";
    });
    if (!currentReviewCard && cards.length > 0) startReview();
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
  if (!document.fullscreenElement) isFullScreenReview = false;
  syncFullScreenReviewUI();
});

// ============================================================
// 11. مؤقت الدراسة
// ============================================================
function formatClock(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

let sharedAudioCtx = null;

function playGentleBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === "suspended") sharedAudioCtx.resume();

    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, sharedAudioCtx.currentTime);
    gain.gain.setValueAtTime(0.08, sharedAudioCtx.currentTime);
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start();
    osc.stop(sharedAudioCtx.currentTime + 0.35);
  } catch (_) {}
}

function updateTimerUI() {
  const display = document.getElementById("timerDisplay");
  const label = document.getElementById("timerLabel");
  const toggleBtn = document.getElementById("timerToggleBtn");
  const sessionEl = document.getElementById("sessionElapsed");
  const modal = document.getElementById("floatingTimerModal");

  if (display) display.textContent = formatClock(timerSeconds);
  if (label) label.textContent = timerMode === "work" ? "تركيز" : "راحة";
  if (toggleBtn) toggleBtn.textContent = timerRunning ? "إيقاف" : "ابدأ";
  if (sessionEl) sessionEl.textContent = formatClock(sessionSeconds);
  if (modal) {
    modal.classList.toggle("mode-work", timerMode === "work");
    modal.classList.toggle("mode-break", timerMode === "break");
  }
}

function toggleFloatingTimerMinimize() {
  const modal = document.getElementById("floatingTimerModal");
  if (modal) modal.classList.toggle("minimized");
}

function toggleTimer() {
  timerRunning = !timerRunning;
  updateTimerUI();
}

function switchTimerMode() {
  timerRunning = false;
  timerMode = timerMode === "work" ? "break" : "work";
  timerSeconds = timerMode === "work" ? POMODORO_WORK_SEC : POMODORO_BREAK_SEC;
  updateTimerUI();
}

function resetTimer() {
  timerRunning = false;
  timerSeconds = timerMode === "work" ? POMODORO_WORK_SEC : POMODORO_BREAK_SEC;
  updateTimerUI();
}

setInterval(() => {
  sessionSeconds++;
  if (timerRunning) {
    if (timerSeconds > 0) {
      timerSeconds--;
    } else {
      playGentleBeep();
      timerMode = timerMode === "work" ? "break" : "work";
      timerSeconds = timerMode === "work" ? POMODORO_WORK_SEC : POMODORO_BREAK_SEC;
    }
  }
  updateTimerUI();
}, 1000);

// ============================================================
// 12. تصدير واستيراد JSON
// ============================================================
function exportCardsJSON() {
  const dataStr = JSON.stringify(cards, null, 2);
  const blob = new Blob([dataStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const dateTag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `medstep-backup-${dateTag}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function importCardsJSON(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (e) {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!Array.isArray(parsed)) {
        alert("ملف JSON غير صالح.");
        return;
      }
      const existingIds = new Set(cards.map(c => c.id));
      let addedCount = 0;
      parsed.forEach(raw => {
        if (!raw || !raw.question || !raw.answer) return;
        const normalized = ensureFSRSData({
          ...raw,
          id: existingIds.has(raw.id) ? Date.now() + Math.floor(Math.random() * 10000) : raw.id
        });
        cards.push(normalized);
        existingIds.add(normalized.id);
        addedCount++;
      });
      saveToStorage();
      renderCards();
      updateStats();
      renderSubjects();
      alert(`تم استيراد ${addedCount} بطاقة بنجاح.`);
    } catch (_) {
      alert("تعذر قراءة ملف JSON.");
    } finally {
      event.target.value = "";
    }
  };
  reader.readAsText(file);
}

// ============================================================
// 13. تصدير البطاقات كصورة PNG
// ============================================================
function wrapCanvasText(ctx, text, maxWidth) {
  const paragraphs = String(text || "").split("\n");
  const lines = [];
  paragraphs.forEach(paragraph => {
    const words = paragraph.split(" ");
    let currentLine = "";
    words.forEach(word => {
      const testLine = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(testLine).width <= maxWidth) {
        currentLine = testLine;
      } else {
        if (currentLine) lines.push(currentLine);
        currentLine = word;
      }
    });
    if (currentLine) lines.push(currentLine);
  });
  return lines.length > 0 ? lines : [""];
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function exportCardsAsImage() {
  const targetCards = selectedSubject
    ? cards.filter(c => (c.subject || "").trim().toLowerCase() === selectedSubject.trim().toLowerCase())
    : cards;

  if (targetCards.length === 0) {
    alert("لا توجد بطاقات لتصديرها كصورة.");
    return;
  }

  const scale = 2;
  const width = 1080;
  const padding = 40;
  const headerHeight = 110;
  const cardGap = 20;
  const cardInnerPad = 24;
  const textMaxWidth = width - padding * 2 - cardInnerPad * 2;

  const measureCanvas = document.createElement("canvas");
  const mCtx = measureCanvas.getContext("2d");

  const preparedCards = targetCards.map(raw => {
    const card = ensureFSRSData(raw);
    mCtx.font = "700 21px Tajawal, sans-serif";
    const qLines = wrapCanvasText(mCtx, `س: ${card.question}`, textMaxWidth);
    mCtx.font = "500 19px Tajawal, sans-serif";
    const aLines = wrapCanvasText(mCtx, `ج: ${card.answer}`, textMaxWidth);
    const cardHeight = 52 + qLines.length * 30 + 18 + aLines.length * 28 + cardInnerPad;
    return { card, qLines, aLines, cardHeight };
  });

  const totalCardsHeight = preparedCards.reduce((sum, item) => sum + item.cardHeight + cardGap, 0);
  const totalHeight = padding + headerHeight + totalCardsHeight + padding;

  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = totalHeight * scale;

  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.direction = "rtl";
  ctx.textAlign = "right";

  ctx.fillStyle = "#f6f4fa";
  ctx.fillRect(0, 0, width, totalHeight);

  const headerGrad = ctx.createLinearGradient(padding, 0, width - padding, 0);
  headerGrad.addColorStop(0, "#564282");
  headerGrad.addColorStop(1, "#8570b5");
  ctx.fillStyle = headerGrad;
  drawRoundedRect(ctx, padding, padding, width - padding * 2, 86, 18);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "800 28px Tajawal, sans-serif";
  const titleText = selectedSubject ? `🩺 MedStep — ${selectedSubject}` : "🩺 MedStep — ملخص البطاقات الدراسية";
  ctx.fillText(titleText, width - padding - 24, padding + 42);

  ctx.fillStyle = "#f4e3b2";
  ctx.font = "500 16px Tajawal, sans-serif";
  const dateLabel = new Date().toLocaleDateString("ar-EG");
  ctx.fillText(`عدد البطاقات: ${targetCards.length} • التاريخ: ${dateLabel}`, width - padding - 24, padding + 70);

  let currentY = padding + headerHeight;

  preparedCards.forEach(({ card, qLines, aLines, cardHeight }) => {
    ctx.fillStyle = "#ffffff";
    drawRoundedRect(ctx, padding, currentY, width - padding * 2, cardHeight, 16);
    ctx.fill();

    ctx.strokeStyle = "#d7cee9";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "#6d599a";
    drawRoundedRect(ctx, width - padding - 7, currentY + 12, 5, cardHeight - 24, 4);
    ctx.fill();

    ctx.fillStyle = "#6d599a";
    ctx.font = "700 15px Tajawal, sans-serif";
    ctx.fillText(`📚 ${card.subject || "بدون مادة"}`, width - padding - cardInnerPad, currentY + 30);

    let textY = currentY + 62;
    ctx.fillStyle = "#241f33";
    ctx.font = "700 21px Tajawal, sans-serif";
    qLines.forEach(line => {
      ctx.fillText(line, width - padding - cardInnerPad, textY);
      textY += 30;
    });

    textY += 4;
    ctx.strokeStyle = "#efeaf7";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padding + cardInnerPad, textY);
    ctx.lineTo(width - padding - cardInnerPad, textY);
    ctx.stroke();

    textY += 26;
    ctx.fillStyle = "#4b3873";
    ctx.font = "500 19px Tajawal, sans-serif";
    aLines.forEach(line => {
      ctx.fillText(line, width - padding - cardInnerPad, textY);
      textY += 28;
    });

    currentY += cardHeight + cardGap;
  });

  canvas.toBlob(blob => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const dateTag = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `medstep-cards-${dateTag}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, "image/png");
}

// ============================================================
// 14. المواد والفلترة
// ============================================================
function toggleSubjectGate(subjectKey, event) {
  if (event) event.stopPropagation();
  openSubjects[subjectKey] = !openSubjects[subjectKey];
  renderSubjects();
}

function selectSubjectFilter(subjectName, event) {
  if (event) event.stopPropagation();
  selectedSubject = selectedSubject === subjectName ? "" : subjectName;
  renderSubjects();
  renderCards();
}

function renderSubjects() {
  const slider = document.getElementById("subjectsSlider");
  if (!slider) return;

  const groupedCards = {};
  const selectEl = document.getElementById("subject");
  if (selectEl) {
    Array.from(selectEl.options).forEach(opt => {
      const name = (opt.value || opt.textContent).trim();
      if (name && !groupedCards[name]) groupedCards[name] = [];
    });
  }

  cards.forEach(card => {
    const subjectName = (card.subject || "بدون مادة").trim();
    if (!groupedCards[subjectName]) groupedCards[subjectName] = [];
    groupedCards[subjectName].push(card);
  });

  const isAllSelected = !selectedSubject;
  let html = `
    <div class="subject-chip ${isAllSelected ? "active" : ""}" data-subject="" onclick="selectSubjectFilter('', event)">
      <span>🌐 الكل</span>
      <span class="subject-count">${cards.length}</span>
    </div>
  `;

  Object.keys(groupedCards).forEach(subjName => {
    const list = groupedCards[subjName];
    const dueCount = list.filter(c => isCardDue(c)).length;
    const isSelected = selectedSubject === subjName;
    const dueBadge = dueCount > 0 ? `<span class="subject-due-badge">⚡ ${dueCount}</span>` : "";

  html += `
  <div class="subject-chip ${isSelected ? "active" : ""}" data-subject="${escapeHtml(subjName)}" onclick="selectSubjectFilter(this.dataset.subject, event)">
    <span style="display: inline-flex; align-items: center; gap: 6px;">
      ${getSubjectIcon(subjName)}
      <span>${escapeHtml(subjName)}</span>
    </span>
    ${dueBadge}
    <span class="subject-count">${list.length}</span>
  </div>
`;
  });

  slider.innerHTML = html;
}

// ============================================================
// 15. المترجم الطبي
// ============================================================
const medicalDictionary = {
  "dyspnea": { ar: "زلة تنفسية / ضيق في التنفس", cat: "أعراض تنفسية", prefix: "Dys- (صعوبة/خلل)", root: "pnea (تنفس)" },
  "tachycardia": { ar: "تسرع القلب", cat: "أعراض قلبية", prefix: "Tachy- (سريع)", root: "cardia (قلب)" },
  "bradycardia": { ar: "بطء القلب", cat: "أعراض قلبية", prefix: "Brady- (بطيء)", root: "cardia (قلب)" },
  "hypertension": { ar: "ارتفاع توتر شرياني / ضغط مرتفع", cat: "أمراض قلبية وعائية", prefix: "Hyper- (فوق/مرتفع)", root: "tension (ضغط)" },
  "hypotension": { ar: "انخفاض ضغط الدم", cat: "أمراض قلبية وعائية", prefix: "Hypo- (تحت/منخفض)", root: "tension (ضغط)" },
  "edema": { ar: "وذمة / تجمع سوائل", cat: "علامات سريرية", prefix: "-", root: "Edema (تورم)" },
  "cyanosis": { ar: "زراق / لون أزرق للجلد والأغشية", cat: "علامات سريرية", prefix: "Cyan- (أزرق)", root: "-osis (حالة مرضية)" },
  "analgesic": { ar: "مسكن ألم", cat: "أدوية", prefix: "An- (بدون)", root: "algesia (ألم)" },
  "antibiotic": { ar: "صادات حيوية / مضاد حيوي", cat: "أدوية", prefix: "Anti- (ضد)", root: "bio (حيوي)" },
  "pneumonia": { ar: "ذات الرئة / التهاب رئوي", cat: "أمراض تنفسية", prefix: "-", root: "Pneumo- (رئة) + -ia (التهاب/حالة)" },
  "myocardial infarction": { ar: "احتشاء عضلة القلب (جلطة قلبية)", cat: "أمراض قلبية", prefix: "Myo- (عضلة) + cardial (قلبي)", root: "Infarction (نخر انسدادي)" },
  "meningitis": { ar: "التهاب السحايا", cat: "أمراض عصبيّة", prefix: "Mening- (سحايا)", root: "-itis (التهاب)" }
};

function translateMedicalTerm() {
  const inputEl = document.getElementById("medTransInput");
  const resultEl = document.getElementById("medTransResult");
  if (!inputEl || !resultEl) return;

  const query = inputEl.value.trim().toLowerCase();
  if (!query) {
    resultEl.innerHTML = `<span class="empty-state">يرجى كتابة مصطلح للبحث عنه.</span>`;
    return;
  }

  let foundKey = null;
  let foundData = null;

  for (const [key, data] of Object.entries(medicalDictionary)) {
    if (key.includes(query) || data.ar.toLowerCase().includes(query)) {
      foundKey = key;
      foundData = data;
      break;
    }
  }

  if (foundData) {
    resultEl.innerHTML = `
      <div class="trans-result-card">
        <h4>🔍 المصطلح: <code>${escapeHtml(foundKey)}</code></h4>
        <p><strong>الترجمة / المعنى:</strong> ${escapeHtml(foundData.ar)}</p>
        <p><strong>التصنيف:</strong> ${escapeHtml(foundData.cat)}</p>
        <p><strong>البادئة والتشريح:</strong> ${escapeHtml(foundData.prefix)} | ${escapeHtml(foundData.root)}</p>
      </div>
    `;
  } else {
    resultEl.innerHTML = `
      <div class="trans-result-card">
        <p>لم يتم العثور على مطابقة دقيقة داخل القاموس المحلي للمصطلح: <strong>${escapeHtml(query)}</strong>.</p>
        <p class="shortcuts-note">جرب البحث عن مصطلحات شائعة مثل: Dyspnea, Tachycardia, Hypertension, Pneumonia</p>
      </div>
    `;
  }
}

// ============================================================
// 16. القائمة الجانبية (المترجم والمحاضرات)
// ============================================================
let isDrawerOpen = false;

function toggleStudyDrawer(forceState) {
  isDrawerOpen = typeof forceState === "boolean" ? forceState : !isDrawerOpen;
  const drawer = document.getElementById("studyDrawer");
  const backdrop = document.getElementById("studyDrawerBackdrop");
  if (drawer) drawer.classList.toggle("open", isDrawerOpen);
  if (backdrop) backdrop.classList.toggle("open", isDrawerOpen);
}

function switchDrawerTab(tabId) {
  const btnTrans = document.getElementById("tabBtnTranslator");
  const btnLect = document.getElementById("tabBtnLectures");
  const panelTrans = document.getElementById("drawerTabTranslator");
  const panelLect = document.getElementById("drawerTabLectures");

  if (tabId === "translator") {
    if (btnTrans) btnTrans.classList.add("active");
    if (btnLect) btnLect.classList.remove("active");
    if (panelTrans) panelTrans.classList.add("active");
    if (panelLect) panelLect.classList.remove("active");
  } else {
    if (btnTrans) btnTrans.classList.remove("active");
    if (btnLect) btnLect.classList.add("active");
    if (panelTrans) panelTrans.classList.remove("active");
    if (panelLect) panelLect.classList.add("active");
  }
}

// ============================================================
// 17. عارض ملفات المحاضرات
// ============================================================
let lectureFiles = JSON.parse(localStorage.getItem("medstep_lectures") || "[]");
let activeLectureId = null;

function saveLecturesToStorage() {
  try {
    localStorage.setItem("medstep_lectures", JSON.stringify(lectureFiles));
    return true;
  } catch (err) {
    alert("مساحة التخزين المحلية ممتلئة. تعذر حفظ ملفات المحاضرات. جرّب حذف ملفات قديمة أو استخدام ملفات أصغر.");
    return false;
  }
}

function handleLectureFilesUpload(event) {
  const files = event.target.files;
  if (!files || files.length === 0) return;

  Array.from(files).forEach(file => {
    const reader = new FileReader();
    reader.onload = function (e) {
      const newLecture = {
        id: Date.now() + Math.floor(Math.random() * 1000),
        name: file.name,
        type: file.type,
        data: e.target.result
      };
      lectureFiles.push(newLecture);
      if (saveLecturesToStorage()) {
        renderLectureFilesList();
        if (!activeLectureId) selectLectureFile(newLecture.id);
      } else {
        lectureFiles.pop();
      }
    };
    reader.readAsDataURL(file);
  });
  event.target.value = "";
}

function renderLectureFilesList() {
  const listEl = document.getElementById("lectureFilesList");
  if (!listEl) return;

  if (lectureFiles.length === 0) {
    listEl.innerHTML = `<p class="shortcuts-note">لم تقم بإرفاق أي ملفات محاضرة بعد. اضغط فوق لإضافة ملف PDF أو صور.</p>`;
    return;
  }

  listEl.innerHTML = lectureFiles.map(lec => `
    <div class="lecture-item ${lec.id === activeLectureId ? "active" : ""}" data-lecture-id="${lec.id}">
      <span class="lecture-item-name">📄 ${escapeHtml(lec.name)}</span>
      <button type="button" class="delete-btn" data-delete-id="${lec.id}">حذف</button>
    </div>
  `).join("");
}

// فتح PDF كـ Blob لتجنب تعليق المتصفح مع dataURL الكبيرة
function openPdfBlob(dataUrl) {
  try {
    const arr = dataUrl.split(',');
    const mime = arr[0].match(/:(.*?);/)[1];
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    const blob = new Blob([u8arr], { type: mime });
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, '_blank');
  } catch (e) {
    window.open(dataUrl, '_blank');
  }
}

function selectLectureFile(id) {
  activeLectureId = id;
  renderLectureFilesList();

  const host = document.getElementById("lectureContentHost");
  const titleEl = document.getElementById("activeLectureTitle");
  const workspace = document.getElementById("lectureWorkspace");
  if (!host) return;

  if (workspace) workspace.style.display = "block";
  const lec = lectureFiles.find(l => l.id === id);
  if (!lec) return;

  if (titleEl) titleEl.textContent = lec.name;

  if (lec.type.startsWith("image/")) {
    host.innerHTML = `<img src="${lec.data}" alt="محاضرة" class="lecture-media-view" style="max-width:100%; height:auto; display:block; margin:0 auto;">`;
  } else if (lec.type === "application/pdf") {
    // بدل تمرير dataURL داخل onclick، نخزّنها في متغير ونستخدم زر بـ addEventListener
    host.innerHTML = `
      <div style="padding: 40px; text-align: center;">
        <p style="margin-bottom: 20px; font-weight: 700; font-size: 16px; color: var(--text-main);">📄 ملف PDF جاهز: ${escapeHtml(lec.name)}</p>
        <button type="button" class="btn" id="openPdfBtn" style="display: inline-block; padding: 12px 24px; font-size: 15px; cursor: pointer;">
          📂 فتح وقراءة الملف في نافذة مستقلة
        </button>
        <p class="shortcuts-note" style="margin-top: 15px;">ملاحظة: تم تحسين طريقة التحميل لتفتح الصفحة فوراً وبدون أي تعليق في المتصفح.</p>
      </div>
    `;
    const openBtn = document.getElementById("openPdfBtn");
    if (openBtn) {
      openBtn.addEventListener("click", () => openPdfBlob(lec.data));
    }
  } else {
    host.innerHTML = `<div class="lecture-text-view" style="padding: 20px; white-space: pre-wrap; text-align: right;">${escapeHtml(lec.data)}</div>`;
  }
}

function deleteLectureFile(id) {
  lectureFiles = lectureFiles.filter(l => l.id !== id);
  if (activeLectureId === id) {
    activeLectureId = lectureFiles.length > 0 ? lectureFiles[0].id : null;
  }
  saveLecturesToStorage();
  renderLectureFilesList();
  if (activeLectureId) {
    selectLectureFile(activeLectureId);
  } else {
    const host = document.getElementById("lectureContentHost");
    if (host) host.innerHTML = "";
    const titleEl = document.getElementById("activeLectureTitle");
    if (titleEl) titleEl.textContent = "اختر محاضرة";
    const workspace = document.getElementById("lectureWorkspace");
    if (workspace) workspace.style.display = "none";
  }
}

function renameActiveLecture() {
  const lec = lectureFiles.find(l => l.id === activeLectureId);
  if (!lec) return;
  const newName = prompt("أدخل الاسم الجديد للمحاضرة:", lec.name);
  if (newName && newName.trim()) {
    lec.name = newName.trim();
    saveLecturesToStorage();
    renderLectureFilesList();
    const titleEl = document.getElementById("activeLectureTitle");
    if (titleEl) titleEl.textContent = lec.name;
  }
}

function toggleLectureFullScreen() {
  const workspace = document.getElementById("lectureWorkspace");
  if (!workspace) return;
  if (!document.fullscreenElement) {
    workspace.requestFullscreen?.().catch(err => {
      console.error("Error attempting full-screen:", err);
    });
  } else {
    document.exitFullscreen?.();
  }
}

// ============================================================
// 18. Event Delegation لملفات المحاضرات
// ============================================================
document.addEventListener("click", function (e) {
  const lectureItem = e.target.closest(".lecture-item");
  if (lectureItem) {
    const id = Number(lectureItem.dataset.lectureId);
    if (id) selectLectureFile(id);
  }

  const deleteBtn = e.target.closest("[data-delete-id]");
  if (deleteBtn) {
    e.stopPropagation();
    const id = Number(deleteBtn.dataset.deleteId);
    if (id) deleteLectureFile(id);
  }
});

// ============================================================
// 19. التهيئة الأولية عند التحميل
// ============================================================
// ============================================================
// دالة أيقونات المواد (SVG)
// ============================================================
function getSubjectIcon(subjectName) {
  const name = (subjectName || "").trim();

  // أيقونة افتراضية (كتاب)
  const defaultIcon = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>`;

  // خريطة: كل مادة → أيقونة SVG
  const icons = {
    "تشريح 1": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2c-1.5 3-3 5-3 8a3 3 0 0 0 6 0c0-3-1.5-5-3-8z"></path><path d="M12 14v8"></path><path d="M9 18h6"></path></svg>`,

    "فيزيولوجيا مرضية": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2"></path></svg>`,

    "اعراض وتشخيص": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><path d="M14 2v6h6"></path><path d="M9 13h6"></path><path d="M9 17h6"></path></svg>`,

    "تشريح مرضي 1": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2v6.5a2.5 2.5 0 0 0 5 0V2"></path><path d="M5 8v4a7 7 0 0 0 14 0V8"></path><path d="M12 15v7"></path></svg>`,

    "أدوية 1": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 20.5 3.5 13.5a5 5 0 0 1 7-7l7 7a5 5 0 0 1-7 7z"></path><path d="m8.5 8.5 7 7"></path></svg>`,

    "أحياء دقيقة 1": `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3"></path><path d="M12 19v3"></path><path d="M2 12h3"></path><path d="M19 12h3"></path><path d="m4.93 4.93 2.12 2.12"></path><path d="m16.95 16.95 2.12 2.12"></path><path d="m4.93 19.07 2.12-2.12"></path><path d="m16.95 7.05 2.12-2.12"></path></svg>`
  };

  return icons[name] || defaultIcon;
}
document.addEventListener("DOMContentLoaded", () => {
  applyDarkModeUI();
  renderCards();
  updateStats();
  renderSubjects();
  renderLectureFilesList();
  if (lectureFiles.length > 0) {
    selectLectureFile(lectureFiles[0].id);
  }
});
