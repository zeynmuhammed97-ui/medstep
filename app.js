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
let isDarkMode = localStorage.getItem("medstep_dark_mode") === "1";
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

cards = cards.map(ensureFSRSData);
saveToStorage();

function saveToStorage() {
  localStorage.setItem("medstep_cards", JSON.stringify(cards));
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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

// --- إدارة صور البطاقات (اختيار، ضغط، معاينة، إزالة) ---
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

// خوارزمية FSRS: rating 1 = Again, 2 = Hard, 3 = Good, 4 = Easy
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
    updatedFsrs: {
      stability: s,
      difficulty: d,
      reps,
      lapses,
      lastReview: now,
      due: nextDue
    },
    intervalDays,
    nextDue
  };
}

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

  try {
    cards.push(newCard);
    saveToStorage();
  } catch (_) {
    cards.pop();
    alert("مساحة التخزين المحلية ممتلئة. يُنصح بتصدير نسخة JSON أو تقليل الصور.");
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
    const matchesSubject =
      !selectedSubject || cardSubject.toLowerCase() === selectedSubject.toLowerCase();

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
    const cardImgHtml = card.image
      ? `<img src="${card.image}" alt="صورة البطاقة" class="card-media-img">`
      : "";

    cardsBox.innerHTML += `
      <div class="flip-card ${statusClass}" onclick="this.classList.toggle('flipped')">
        <div class="flip-card-inner">
          <div class="flip-card-front">
            <div class="card-top">
              <div class="card-badges-group">
                <span class="card-subject">📚 ${escapeHtml(card.subject || "بدون مادة")}</span>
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
              <button
                type="button"
                class="delete-btn"
                onclick="event.stopPropagation(); deleteCard(${card.id})">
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

// --- جلسة المراجعة بنظام FSRS ---

function startReview() {
  const box = document.getElementById("reviewBox");
  if (!box) return;

  const now = Date.now();
  const basePool = selectedSubject
    ? cards.filter(
        c => (c.subject || "").trim().toLowerCase() === selectedSubject.trim().toLowerCase()
      )
    : cards;

  if (basePool.length === 0) {
    alert("لا توجد بطاقات للمراجعة");
    return;
  }

  const dueCards = basePool
    .filter(c => isCardDue(c, now))
    .sort((a, b) => ensureFSRSData(a).fsrs.due - ensureFSRSData(b).fsrs.due);

  reviewQueue =
    dueCards.length > 0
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
      <button type="button" class="fsrs-btn again" onclick="rateCard(1)">
        ❌ نسيت [1]<br><small>${preview1}</small>
      </button>
      <button type="button" class="fsrs-btn hard" onclick="rateCard(2)">
        😓 صعب [2]<br><small>${preview2}</small>
      </button>
      <button type="button" class="fsrs-btn good" onclick="rateCard(3)">
        ✅ جيد [3]<br><small>${preview3}</small>
      </button>
      <button type="button" class="fsrs-btn easy" onclick="rateCard(4)">
        ⚡ سهل [4]<br><small>${preview4}</small>
      </button>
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

  cards[cardIndex] = {
    ...currentData,
    fsrs: updatedFsrs
  };

  saveToStorage();

  if (rating === 1 || rating === 2) {
    const existingIdx = sessionStruggles.findIndex(s => s.id === currentData.id);
    const struggleEntry = {
      id: currentData.id,
      question: currentData.question,
      subject: currentData.subject,
      rating
    };
    if (existingIdx === -1) {
      sessionStruggles.push(struggleEntry);
    } else {
      sessionStruggles[existingIdx] = struggleEntry;
    }
  } else {
    sessionStruggles = sessionStruggles.filter(s => s.id !== currentData.id);
  }

  if (rating === 1 && intervalDays < 1) {
    reviewQueue.push(cards[cardIndex]);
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

  const itemsHtml = sessionStruggles
    .map(item => {
      const tag = item.rating === 1 ? "نسيت" : "صعب";
      return `<li><span>[${tag}]</span> ${escapeHtml(item.question)}</li>`;
    })
    .join("");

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

// --- اختصارات الكيبورد ---
document.addEventListener("keydown", function (e) {
  const activeTag = document.activeElement?.tagName;
  if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") {
    return;
  }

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

// --- وضع التركيز والوضع الليلي وملء الشاشة ---
function toggleFocusMode() {
  isFocusMode = !isFocusMode;
  document.body.classList.toggle("focus-mode", isFocusMode);

  document.querySelectorAll(".focus-toggle-btn").forEach(btn => {
    btn.textContent = isFocusMode ? "🔓 خروج من التركيز" : "🎯 وضع التركيز";
  });

  if (isFocusMode && !currentReviewCard && cards.length > 0) {
    startReview();
  }
}

function applyDarkModeUI() {
  document.body.classList.toggle("dark-mode", isDarkMode);
  const btn = document.getElementById("themeToggleBtn");
  if (btn) {
    btn.textContent = isDarkMode ? "☀️ وضع نهاري" : "🌙 وضع ليلي";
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

    if (!currentReviewCard && cards.length > 0) {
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

// --- مؤقت الدراسة العائم ---
function formatClock(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function playGentleBeep() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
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
  if (!modal) return;
  modal.classList.toggle("minimized");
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

// --- تصدير واستيراد نسخة احتياطية JSON ---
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
        alert("ملف JSON غير صالح: يجب أن يحتوي على مصفوفة بطاقات.");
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

// --- تصدير البطاقات كصورة PNG عالية الدقة ---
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
    ? cards.filter(
        c => (c.subject || "").trim().toLowerCase() === selectedSubject.trim().toLowerCase()
      )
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

    const cardHeight =
      52 + qLines.length * 30 + 18 + aLines.length * 28 + cardInnerPad;

    return { card, qLines, aLines, cardHeight };
  });

  const totalCardsHeight = preparedCards.reduce(
    (sum, item) => sum + item.cardHeight + cardGap,
    0
  );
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
  const titleText = selectedSubject
    ? `🩺 MedStep — ${selectedSubject}`
    : "🩺 MedStep — ملخص البطاقات الدراسية";
  ctx.fillText(titleText, width - padding - 24, padding + 42);

  ctx.fillStyle = "#f4e3b2";
  ctx.font = "500 16px Tajawal, sans-serif";
  const dateLabel = new Date().toLocaleDateString("ar-EG");
  ctx.fillText(
    `عدد البطاقات: ${targetCards.length} • التاريخ: ${dateLabel}`,
    width - padding - 24,
    padding + 70
  );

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
    ctx.fillText(
      `📚 ${card.subject || "بدون مادة"}`,
      width - padding - cardInnerPad,
      currentY + 30
    );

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

// --- بوابات المواد والفلترة ---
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
      const name = opt.textContent.trim();
      if (name && !groupedCards[name]) {
        groupedCards[name] = [];
      }
    });
  }

  cards.forEach(card => {
    const subjectName = (card.subject || "بدون مادة").trim();
    if (!groupedCards[subjectName]) {
      groupedCards[subjectName] = [];
    }
    groupedCards[subjectName].push(card);
  });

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

// --- تخزين دائم لملفات المحاضرات عبر IndexedDB ---
const LECTURE_DB_NAME = "MedStepLecturesDB";
const LECTURE_STORE_NAME = "lectures";
let lectureDbInstance = null;

function openLectureDB() {
  return new Promise((resolve, reject) => {
    if (lectureDbInstance) {
      resolve(lectureDbInstance);
      return;
    }

    const request = indexedDB.open(LECTURE_DB_NAME, 1);

    request.onupgradeneeded = function (event) {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(LECTURE_STORE_NAME)) {
        db.createObjectStore(LECTURE_STORE_NAME, { keyPath: "id" });
      }
    };

    request.onsuccess = function (event) {
      lectureDbInstance = event.target.result;
      resolve(lectureDbInstance);
    };

    request.onerror = function (event) {
      reject(event.target.error);
    };
  });
}

async function putLectureRecordToDB(record) {
  const db = await openLectureDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LECTURE_STORE_NAME, "readwrite");
    const store = tx.objectStore(LECTURE_STORE_NAME);
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function deleteLectureRecordFromDB(id) {
  const db = await openLectureDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LECTURE_STORE_NAME, "readwrite");
    const store = tx.objectStore(LECTURE_STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function getAllLectureRecordsFromDB() {
  const db = await openLectureDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LECTURE_STORE_NAME, "readonly");
    const store = tx.objectStore(LECTURE_STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function loadSavedLecturesFromDB() {
  try {
    lectureItems.forEach(item => {
      if (item.objectUrl) {
        try {
          URL.revokeObjectURL(item.objectUrl);
        } catch (_) {}
      }
    });

    const records = await getAllLectureRecordsFromDB();
    lectureItems = records.map(rec => ({
      id: rec.id,
      name: lectureCustomNames[rec.id] || rec.name,
      mime: rec.mime || "",
      objectUrl: rec.blob ? URL.createObjectURL(rec.blob) : ""
    }));

    renderLectureFilesList();

    if (lectureItems.length > 0 && !activeLectureId) {
      openLectureById(lectureItems[0].id);
    }
  } catch (_) {
    renderLectureFilesList();
  }
}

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

async function handleLectureFilesUpload(event) {
  const files = Array.from(event.target.files || []);
  if (files.length === 0) return;

  for (const file of files) {
    const id = `lec_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const defaultName = file.name.replace(/\.[^/.]+$/, "") || file.name;
    const customName = lectureCustomNames[id] || defaultName;
    const objectUrl = URL.createObjectURL(file);

    const record = {
      id,
      name: customName,
      mime: file.type || "",
      blob: file,
      createdAt: Date.now()
    };

    try {
      await putLectureRecordToDB(record);
    } catch (_) {}

    lectureItems.push({
      id,
      name: customName,
      mime: file.type || "",
      objectUrl
    });

    if (!activeLectureId) {
      activeLectureId = id;
    }
  }

  event.target.value = "";
  renderLectureFilesList();
  if (activeLectureId) {
    openLectureById(activeLectureId);
  }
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

async function renameLectureById(id) {
  const item = lectureItems.find(x => x.id === id);
  if (!item) return;

  const nextName = prompt("اكتب الاسم الجديد للمحاضرة:", item.name);
  if (nextName && nextName.trim()) {
    const trimmed = nextName.trim();
    item.name = trimmed;
    lectureCustomNames[id] = trimmed;
    saveLectureMetadata();

    try {
      const records = await getAllLectureRecordsFromDB();
      const target = records.find(r => r.id === id);
      if (target) {
        target.name = trimmed;
        await putLectureRecordToDB(target);
      }
    } catch (_) {}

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

async function removeLectureById(id) {
  const idx = lectureItems.findIndex(x => x.id === id);
  if (idx === -1) return;

  const [removed] = lectureItems.splice(idx, 1);
  if (removed?.objectUrl) {
    try {
      URL.revokeObjectURL(removed.objectUrl);
    } catch (_) {}
  }

  delete lectureAnnotations[id];
  delete lectureCustomNames[id];
  saveLectureMetadata();

  try {
    await deleteLectureRecordFromDB(id);
  } catch (_) {}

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
  initLectureCanvasEvents();
  loadSavedLecturesFromDB();
};
