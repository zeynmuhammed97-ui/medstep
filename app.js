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
      sessionStr
