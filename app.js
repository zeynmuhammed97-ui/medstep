let cards = JSON.parse(localStorage.getItem("medstep_cards")) || [];
let selectedSubject = "";
let openSubjects = {}; // لتتبع أي بوابة مفتوحة حالياً

// حالة جلسة المراجعة الحالية
let reviewQueue = [];
let currentReviewCard = null;
let answerRevealed = false;

const DAY_MS = 24 * 60 * 60 * 1000;

// تهيئة بيانات FSRS لأي بطاقة قديمة أو جديدة
function ensureFSRSData(card) {
  const now = Date.now();
  return {
    ...card,
    fsrs: {
      stability: typeof card.fsrs?.stability === "number" ? card.fsrs.stability : 0.4, // باليوم
      difficulty: typeof card.fsrs?.difficulty === "number" ? card.fsrs.difficulty : 5.0, // من 1 إلى 10
      reps: typeof card.fsrs?.reps === "number" ? card.fsrs.reps : 0,
      lapses: typeof card.fsrs?.lapses === "number" ? card.fsrs.lapses : 0,
      lastReview: card.fsrs?.lastReview || null,
      due: typeof card.fsrs?.due === "number" ? card.fsrs.due : now
    }
  };
}

// تطبيع جميع البطاقات عند التحميل
cards = cards.map(ensureFSRSData);
saveToStorage();

function saveToStorage() {
  localStorage.setItem("medstep_cards", JSON.stringify(cards));
}

function isCardDue(card, now = Date.now()) {
  const c = ensureFSRSData(card);
  return c.fsrs.due <= now;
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

// خوارزمية FSRS المبسطة لحساب الثبات والصعوبة والفترة القادمة (بالأيام)
// rating: 1 = Again, 2 = Hard, 3 = Good, 4 = Easy
function computeFSRSUpdate(fsrs, rating, now = Date.now()) {
  let s = Math.max(0.1, fsrs.stability);
  let d = Math.min(10, Math.max(1, fsrs.difficulty));
  let reps = fsrs.reps;
  let lapses = fsrs.lapses;

  // حساب الأيام المنقضية منذ آخر مراجعة
  const elapsedDays = fsrs.lastReview
    ? Math.max(0, (now - fsrs.lastReview) / DAY_MS)
    : 0;

  // احتمالية التذكر التقريبية R بناءً على الثبات
  const retrievability = Math.exp(Math.log(0.9) * (elapsedDays / s));

  // تحديث الصعوبة D (1..10)
  const deltaD = -(rating - 3) * 0.65;
  d = Math.min(10, Math.max(1, +(d + deltaD).toFixed(2)));

  let intervalDays = 1;

  if (reps === 0 && !fsrs.lastReview) {
    // بطاقة جديدة لم تُراجع من قبل
    if (rating === 1) {
      s = 0.25;
      lapses += 1;
      intervalDays = 0.007; // ~10 دقائق
    } else if (rating === 2) {
      s = 0.8;
      reps = 1;
      intervalDays = 0.5; // 12 ساعة
    } else if (rating === 3) {
      s = 2.0;
      reps = 1;
      intervalDays = 1; // يوم واحد
    } else if (rating === 4) {
      s = 4.0;
      reps = 1;
      intervalDays = 4; // 4 أيام
    }
  } else {
    // بطاقة تمت مراجعتها سابقاً
    if (rating === 1) {
      // نسيان / خطأ
      lapses += 1;
      reps = 0;
      s = Math.max(0.2, +(s * 0.35 * Math.pow(11 - d, 0.15)).toFixed(2));
      intervalDays = 0.007; // ~10 دقائق
    } else {
      // تذكر ناجح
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
  const question = document.getElementById("question").value.trim();
  const answer = document.getElementById("answer").value.trim();
  const subject = document.getElementById("subject").value;

  if (!question || !answer) {
    alert("يرجى إدخال السؤال والجواب");
    return;
  }

  cards.push(
    ensureFSRSData({
      id: Date.now(),
      subject,
      question,
      answer
    })
  );

  saveToStorage();

  document.getElementById("question").value = "";
  document.getElementById("answer").value = "";

  renderCards();
  updateStats();
  renderSubjects();
}

function deleteCard(id) {
  cards = cards.filter(card => card.id !== id);
  saveToStorage();

  renderCards();
  updateStats();
  renderSubjects();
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

    cardsBox.innerHTML += `
      <div class="flip-card" onclick="this.classList.toggle('flipped')">
        <div class="flip-card-inner">
          <div class="flip-card-front">
            <div class="card-top">
              <span class="card-subject">📚 ${card.subject || "بدون مادة"}</span>
              <span class="card-side-tag">سؤال • ${dueLabel}</span>
            </div>
            <div class="card-question">${card.question}</div>
            <div class="card-bottom">
              <span class="card-hint">اضغط لقلب البطاقة (S: ${card.fsrs.stability}d)</span>
            </div>
          </div>
          <div class="flip-card-back">
            <div class="card-top">
              <span class="card-back-label">💡 الجواب</span>
              <span class="card-side-tag">إجابة</span>
            </div>
            <div class="card-answer">${card.answer}</div>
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

window.onload = function () {
  renderCards();
  updateStats();
  renderSubjects();
};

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

  // الأولوية للبطاقات المستحقة الآن، وإذا لم يوجد بطاقات مستحقة نعرض الأقرب استحقاقاً
  const dueCards = basePool
    .filter(c => isCardDue(c, now))
    .sort((a, b) => ensureFSRSData(a).fsrs.due - ensureFSRSData(b).fsrs.due);

  reviewQueue =
    dueCards.length > 0
      ? [...dueCards]
      : [...basePool].sort((a, b) => ensureFSRSData(a).fsrs.due - ensureFSRSData(b).fsrs.due);

  nextReviewCard();
}

function nextReviewCard() {
  const box = document.getElementById("reviewBox");
  if (!box) return;

  answerRevealed = false;

  if (reviewQueue.length === 0) {
    currentReviewCard = null;
    box.innerHTML = `
      <div class="card">
        <h3>🎉 أحسنت! أنهيت بطاقات جلسة FSRS الحالية</h3>
        <p>تم تحديث مواعيد المراجعة القادمة لبطاقاتك تلقائياً.</p>
      </div>
    `;
    updateStats();
    renderCards();
    renderSubjects();
    return;
  }

  currentReviewCard = ensureFSRSData(reviewQueue.shift());

  box.innerHTML = `
    <div class="card fsrs-review-card">
      <div class="fsrs-meta">
        <span>📚 ${currentReviewCard.subject || "بدون مادة"}</span>
        <span>متبقي في الجلسة: ${reviewQueue.length + 1}</span>
      </div>
      <h3>${currentReviewCard.question}</h3>
      <br>
      <button type="button" class="btn" onclick="showAnswer()">
        إظهار الجواب
      </button>
      <div id="answerBox"></div>
    </div>
  `;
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
    <p class="fsrs-answer-text">${currentReviewCard.answer}</p>
    <p class="fsrs-prompt">قيّم مدى تذكرك للإجابة (FSRS):</p>
    <div class="fsrs-ratings">
      <button type="button" class="fsrs-btn again" onclick="rateCard(1)">
        ❌ نسيت / صعب جداً<br><small>${preview1}</small>
      </button>
      <button type="button" class="fsrs-btn hard" onclick="rateCard(2)">
        😓 صعب<br><small>${preview2}</small>
      </button>
      <button type="button" class="fsrs-btn good" onclick="rateCard(3)">
        ✅ جيد<br><small>${preview3}</small>
      </button>
      <button type="button" class="fsrs-btn easy" onclick="rateCard(4)">
        ⚡ سهل<br><small>${preview4}</small>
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

  // إذا اختار المستخدم "نسيت" والفترة أقل من يوم، نعيد البطاقة لنهاية الجلسة الحالية لتثبيتها
  if (rating === 1 && intervalDays < 1) {
    reviewQueue.push(cards[cardIndex]);
  }

  updateStats();
  renderCards();
  renderSubjects();
  nextReviewCard();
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

  let html = `
    <div class="subject-gate ${isAllSelected ? "selected-filter" : ""}">
      <div class="subject-gate-header" onclick="selectSubjectFilter('', event)">
        <span class="subject-gate-title">📚 الكل (${cards.length} بطاقة • ${totalDue} مستحقة)</span>
        <span class="subject-gate-arrow">${isAllSelected ? "✓" : "عرض الكل"}</span>
      </div>
    </div>
  `;

  Object.keys(groupedCards).forEach((subject, index) => {
    const subjectCards = groupedCards[subject];
    const dueInSubject = subjectCards.filter(c => isCardDue(c)).length;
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
                - ${c.question || "بطاقة بدون عنوان"} <small>(${formatDueText(ensureFSRSData(c).fsrs.due)})</small>
              </li>
            `
              )
              .join("")}
          </ul>`
        : `<p class="subject-empty-note">لا توجد بطاقات بعد في هذه المادة.</p>`;

    html += `
      <div class="subject-gate ${isOpen ? "is-open" : ""} ${isFiltered ? "selected-filter" : ""}">
        <div class="subject-gate-header" onclick="toggleSubjectGate('${gateKey}', event)">
          <span class="subject-gate-title">${subject} ${dueInSubject > 0 ? `(${dueInSubject} للمراجعة)` : ""}</span>
          <span class="subject-gate-arrow">${isOpen ? "▲" : "▼"}</span>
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
