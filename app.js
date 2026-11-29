
const STORAGE_KEYS = {
  cards: "medstep_cards",
  lectures: "medstep_lectures",
  theme: "medstep_theme",
  quizSettings: "medstep_quiz_settings"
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
let seconds = 25 * 60;
let targetEndTime = null;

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

const medicalDictionary = {
  "dyspnea": {
    ar: "زلة تنفسية / ضيق في التنفس",
    root: "Dys- (صعب/مضطرب) + -pnea (تنفس)"
  },
  "tachycardia": {
    ar: "تسرّع القلب",
    root: "Tachy- (سريع) + cardi- (قلب) + -ia (حالة)"
  },
  "bradycardia": {
    ar: "بطء القلب",
    root: "Brady- (بطيء) + cardi- (قلب) + -ia (حالة)"
  },
  "hypertension": {
    ar: "فرط ضغط الدم",
    root: "Hyper- (مفرط) + tension (ضغط)"
  },
  "hypotension": {
    ar: "انخفاض ضغط الدم",
    root: "Hypo- (منخفض) + tension (ضغط)"
  }
};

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
    alert(
      "تعذّر حفظ البطاقات: قد تكون مساحة التخزين المحلية ممتلئة (خصوصاً بسبب الصور)."
    );

    return false;
  }
}
// =====================================
// إحصائيات البطاقات
// =====================================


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
        <span>✨ بطاقات جديدة</span>
        <strong>${newCards}</strong>
      </div>
      <div class="stats-row">
        <span>⏰ بطاقات مستحقة</span>
        <strong>${dueCards}</strong>
      </div>
      <div class="stats-row">
        <span>📅 بطاقات مؤجلة</span>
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
            <span>📚 ${escapeHTML(subject)}</span>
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
        <span>📅 مجموع مراجعات آخر 7 أيام</span>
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
          <span>📝 إجمالي التقييمات</span>
          <strong>${totalReviews}</strong>
        </div>

        <div class="stats-row">
          <span>✅ تذكر جيد أو سهل</span>
          <strong>${successfulReviews}</strong>
        </div>

        <div class="stats-row">
          <span>🔄 احتاجت إلى إعادة أو كانت صعبة</span>
          <strong>${difficultReviews}</strong>
        </div>

        <div class="stats-row">
          <span>🎯 نسبة التذكر الجيد</span>
          <strong>${successRate}%</strong>
        </div>
      `
      : `
        <p class="stats-empty">
          ستظهر نتائجك بعد إجراء أول مراجعة.
        </p>
      `;
  }
}

function saveLecturesToStorage() {
  try {
    localStorage.setItem(
      STORAGE_KEYS.lectures,
      JSON.stringify(lectures)
    );

    return true;
  } catch (e) {
    alert("تعذّر حفظ قائمة المحاضرات بسبب امتلاء مساحة التخزين.");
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
    alert("يرجى اختيار صورة صالحة.");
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
      alert("تعذّر قراءة الصورة المختارة.");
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

function renderCards() {
  updateCardStats();
  const box = document.getElementById("cards");
  const countEl = document.getElementById("cardsCount");

  const searchQuery = (
    document.getElementById("cardSearchInput")?.value || ""
  ).trim().toLowerCase();

  if (!box) return;

  const filteredCards = cards.filter(c => {
    const matchesSubject =
      currentFilter === "الكل" ||
      c.subject === currentFilter;

    const matchesSearch =
      !searchQuery ||
      String(c.question || "").toLowerCase().includes(searchQuery) ||
      String(c.answer || "").toLowerCase().includes(searchQuery) ||
      String(c.subject || "").toLowerCase().includes(searchQuery);

    return matchesSubject && matchesSearch;
  });

  if (countEl) {
    countEl.textContent = filteredCards.length;
  }

  box.innerHTML = "";

  if (filteredCards.length === 0) {
    box.innerHTML = `
      <p style="
        text-align:center;
        color:var(--text-muted);
        grid-column:1/-1;
      ">
        لا توجد بطاقات.
      </p>
    `;

    return;
  }

  filteredCards.forEach(card => {
    const imgHtml = card.image
      ? `
        <img
          src="${escapeAttr(card.image)}"
          style="
            max-width:100%;
            max-height:85px;
            border-radius:8px;
            margin-bottom:6px;
            object-fit:contain;
          "
          alt="صورة البطاقة"
        >
      `
      : "";

    box.innerHTML += `
      <div
        class="flip-card"
        onclick="this.classList.toggle('flipped')"
      >
        <div class="flip-card-inner">

          <div class="flip-card-front">
            <div class="card-top">
              <span class="card-subject">
                📚 ${escapeHTML(card.subject)}
              </span>
              <span>👆 اضغط للقلب</span>
            </div>

            <div class="card-question">
              ${imgHtml}
              ${escapeHTML(card.question)}
            </div>

            <div class="card-top" style="justify-content:flex-end;">
              <button
                type="button"
                class="delete-btn"
                onclick="
                  event.stopPropagation();
                  deleteCard('${escapeAttr(card.id)}')
                "
              >
                حذف
              </button>
            </div>
          </div>

          <div class="flip-card-back">
            <div class="card-top">
              <span>💡 الجواب</span>
              <span>👆 اضغط للعودة</span>
            </div>

            <div class="card-answer">
              ${escapeHTML(card.answer)}
            </div>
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
}

function deleteCard(id) {
  if (!confirm("تأكيد الحذف؟")) return;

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
        alert("ملف النسخة الاحتياطية غير صالح.");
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

      alert(
        `تم استيراد ${normalized.length} بطاقة بنجاح.`
      );

    } catch (err) {
      console.error(err);
      alert("تعذّر قراءة ملف JSON.");
    } finally {
      event.target.value = "";
    }
  };

  reader.readAsText(file);
}

// =====================================
// جلسة المراجعة الذكية
// =====================================

async function startReview() {
  const reviewSection = document.getElementById("reviewSection");
  const box = document.getElementById("reviewBox");

  if (!reviewSection || !box) return;

  if (cards.length === 0) {
    alert("لا توجد بطاقات للمراجعة. أضف بعض البطاقات أولاً.");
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

    const pool = currentFilter === "الكل"
      ? [...cards]
      : cards.filter(
          card => card.subject === currentFilter
        );

    const now = new Date();

    // البطاقات الجديدة والمستحقة فقط
    reviewQueue = pool.filter(
      card => isCardDue(card, now)
    );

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

    alert(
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

// =====================================
// القائمة الجانبية
// =====================================

function toggleDrawer() {
  const drawer = document.getElementById("studyDrawer");
  const backdrop = document.getElementById("studyDrawerBackdrop");

  if (drawer) {
    drawer.classList.toggle("open");
  }

  if (backdrop) {
    backdrop.classList.toggle("open");
  }
}

function switchTab(tab) {
  document.querySelectorAll(".drawer-tab-panel")
    .forEach(p => p.classList.remove("active"));

  document.querySelectorAll(".drawer-tab-btn")
    .forEach(b => b.classList.remove("active"));

  if (tab === "trans") {
    document.getElementById("tabTrans")?.classList.add("active");

    document.querySelectorAll(".drawer-tab-btn")[0]
      ?.classList.add("active");
  } else {
    document.getElementById("tabLect")?.classList.add("active");

    document.querySelectorAll(".drawer-tab-btn")[1]
      ?.classList.add("active");
  }
}

// =====================================
// الترجمة الطبية
// =====================================

function findDictionaryMatch(term, dir) {
  const normalized = term.toLowerCase().trim();

  if (
    dir === "en|ar" &&
    medicalDictionary[normalized]
  ) {
    return {
      term,
      ...medicalDictionary[normalized]
    };
  }

  if (dir === "ar|en") {
    const entry = Object.entries(medicalDictionary)
      .find(([, val]) =>
        val.ar.toLowerCase().includes(normalized)
      );

    if (entry) {
      return {
        term: entry[0],
        ...entry[1]
      };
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
    resultEl.innerHTML = `
      <span style="color:#f87171;">
        أدخل مصطلحاً.
      </span>
    `;

    return;
  }

  const dictMatch = findDictionaryMatch(term, dir);

  if (dictMatch) {
    resultEl.innerHTML = `
      <div>
        <strong>المصطلح:</strong>
        ${escapeHTML(dictMatch.term)}
      </div>

      <div>
        <strong>الترجمة:</strong>
        <span style="color:#c084fc;">
          ${escapeHTML(dictMatch.ar)}
        </span>
      </div>

      <div style="
        font-size:12px;
        color:var(--text-muted);
        margin-top:4px;
      ">
        <strong>التحليل:</strong>
        ${escapeHTML(dictMatch.root)}
      </div>
    `;

    return;
  }

  resultEl.innerHTML = `
    <span style="color:var(--text-muted);">
      جاري الترجمة...
    </span>
  `;

  try {
    const [fromLang, toLang] = dir.split("|");

    const res = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(term)}&langpair=${encodeURIComponent(fromLang)}|${encodeURIComponent(toLang)}`
    );

    if (!res.ok) {
      throw new Error("Network response error");
    }

    const data = await res.json();

    const translated = data?.responseData?.translatedText;

    if (translated) {
      resultEl.innerHTML = `
        <div>
          <strong>الأصلي:</strong>
          ${escapeHTML(term)}
        </div>

        <div>
          <strong>الترجمة:</strong>
          <span style="color:#c084fc;">
            ${escapeHTML(translated)}
          </span>
        </div>
      `;
    } else {
      resultEl.innerHTML = `
        <span style="color:#f87171;">
          تعذرت الترجمة.
        </span>
      `;
    }

  } catch (e) {
    resultEl.innerHTML = `
      <span style="color:#f87171;">
        لا يوجد اتصال أو تعذّر الوصول لخدمة الترجمة.
      </span>
    `;
  }
}

// =====================================
// رفع ملفات المحاضرات
// =====================================

function handleLectureUpload(event) {
  const files = Array.from(event.target?.files || []);

  if (!files.length) return;

  const maxLocalBytes = 1.5 * 1024 * 1024;

  let processed = 0;
  const newItems = [];

  files.forEach(file => {
    const id = generateUniqueId();

    try {
      sessionLectureUrls.set(
        id,
        URL.createObjectURL(file)
      );
    } catch (e) {}

    const baseItem = {
      id,
      name: file.name,
      type: file.type || "application/pdf",
      sizeKB: Math.max(
        1,
        Math.round(file.size / 1024)
      ),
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
      baseItem.dataUrl =
        typeof e.target?.result === "string"
          ? e.target.result
          : "";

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

    lectures = [
      ...newItems,
      ...lectures
    ];

    if (!saveLecturesToStorage()) {
      lectures = previousLectures;
      return;
    }

    renderLectures();

    if (event.target) {
      event.target.value = "";
    }
  }
}

function openLecture(id) {
  const lec = lectures.find(
    l => String(l.id) === String(id)
  );

  if (!lec) return;

  const targetUrl =
    sessionLectureUrls.get(String(lec.id)) ||
    lec.dataUrl;

  if (!targetUrl) {
    alert(
      "هذا الملف كبير (" +
      lec.sizeKB +
      " KB) ولا يُحفظ محتواه بعد إعادة تحميل الصفحة. اضغط (+ تحميل ملف محاضرة) واختر الملف من جهازك لفتحه فوراً."
    );

    return;
  }

  window.open(
    targetUrl,
    "_blank",
    "noopener,noreferrer"
  );
}

// =====================================
// عرض المحاضرات
// =====================================

function renderLectures() {
  const listEl = document.getElementById("lecturesList");

  if (!listEl) return;

  if (!lectures.length) {
    listEl.innerHTML = `
      <p style="
        color:var(--text-muted);
        font-size:13px;
        text-align:center;
      ">
        لا توجد ملفات.
      </p>
    `;

    return;
  }

  listEl.innerHTML = lectures.map(lec => `
    <div style="
      display:flex;
      justify-content:space-between;
      align-items:center;
      gap:10px;
      padding:10px;
      background:var(--bg-soft);
      border:1px solid var(--panel-border);
      border-radius:10px;
      margin-bottom:8px;
      min-width:0;
    ">

      <div style="
        min-width:0;
        flex:1;
        text-align:right;
      ">

        <div style="
          font-weight:700;
          overflow:hidden;
          text-overflow:ellipsis;
          white-space:nowrap;
        ">
          📄 ${escapeHTML(lec.name)}
        </div>

        <div style="
          font-size:11px;
          color:var(--text-muted);
        ">
          ${escapeHTML(lec.sizeKB)} KB
        </div>

      </div>

      <div style="
        display:flex;
        align-items:center;
        gap:6px;
        flex-shrink:0;
      ">

        <button
          type="button"
          onclick="openLecture('${escapeAttr(lec.id)}')"
          style="
            display:inline-flex !important;
            visibility:visible !important;
            opacity:1 !important;
            align-items:center;
            justify-content:center;
            background:linear-gradient(135deg,#a855f7,#ec4899) !important;
            color:#ffffff !important;
            border:1px solid #c084fc !important;
            border-radius:8px;
            padding:6px 13px;
            min-width:54px;
            font-size:13px;
            font-weight:700;
            line-height:1.4;
            cursor:pointer;
          "
        >
          فتح
        </button>

        <button
          type="button"
          class="delete-btn"
          onclick="deleteLecture('${escapeAttr(lec.id)}')"
        >
          حذف
        </button>

      </div>
    </div>
  `).join("");
}

function deleteLecture(id) {
  if (!confirm("هل أنت متأكد من حذف هذا الملف؟")) {
    return;
  }

  const previousLectures = [...lectures];

  lectures = lectures.filter(
    lec => String(lec.id) !== String(id)
  );

  if (!saveLecturesToStorage()) {
    lectures = previousLectures;
    return;
  }

  const fileUrl = sessionLectureUrls.get(String(id));

  if (fileUrl) {
    URL.revokeObjectURL(fileUrl);
    sessionLectureUrls.delete(String(id));
  }

  renderLectures();
}

// =====================================
// الوضع الليلي والنهاري
// =====================================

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
    localStorage.setItem(
      STORAGE_KEYS.theme,
      isLight ? "light" : "dark"
    );
  } catch (e) {}
}

try {
  if (
    localStorage.getItem(STORAGE_KEYS.theme) === "light"
  ) {
    document.body.classList.add("light-mode");
  }
} catch (e) {}

syncThemeIcon();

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

  const m = Math.floor(safeSeconds / 60)
    .toString()
    .padStart(2, "0");

  const s = (safeSeconds % 60)
    .toString()
    .padStart(2, "0");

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

  if (toggleBtn) {
    toggleBtn.textContent = "ابدأ";
  }
}

function toggleTimer() {
  if (timerRunning) {
    if (targetEndTime) {
      seconds = Math.max(
        0,
        Math.ceil(
          (targetEndTime - Date.now()) / 1000
        )
      );
    }

    stopTimerInterval();
    updateTimerDisplay();

    return;
  }

  if (seconds <= 0) {
    seconds = (isBreakMode ? 5 : 25) * 60;
  }

  timerRunning = true;

  targetEndTime =
    Date.now() + seconds * 1000;

  const toggleBtn = document.getElementById("timerToggleBtn");

  if (toggleBtn) {
    toggleBtn.textContent = "إيقاف";
  }

  if (timerInterval) {
    clearInterval(timerInterval);
  }

  timerInterval = setInterval(() => {
    seconds = Math.max(
      0,
      Math.ceil(
        (targetEndTime - Date.now()) / 1000
      )
    );

    updateTimerDisplay();

    if (seconds <= 0) {
      const finishedBreak = isBreakMode;

      stopTimerInterval();

      seconds = (isBreakMode ? 5 : 25) * 60;

      updateTimerDisplay();

      alert(
        finishedBreak
          ? "☕ انتهت الراحة!"
          : "⏰ انتهت الجلسة!"
      );
    }
  }, 250);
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

const QUIZ_BANK_KEY = "medstep_quiz_bank";
const QUIZ_API_URL_KEY = "medstep_quiz_api_url";
let quizDrafts = [];

function loadQuizBank() {
  try { const value = JSON.parse(localStorage.getItem(QUIZ_BANK_KEY)); return Array.isArray(value) ? value : []; }
  catch (error) { return []; }
}
function saveQuizBank(bank) { localStorage.setItem(QUIZ_BANK_KEY, JSON.stringify(bank)); }
function initQuizGenerator() {
  const input = document.getElementById("quizApiUrl");
  if (input) input.value = localStorage.getItem(QUIZ_API_URL_KEY) || "";
}
function saveQuizApiUrl() {
  const input = document.getElementById("quizApiUrl");
  const status = document.getElementById("quizGeneratorStatus");
  if (!input || !status) return;
  const value = input.value.trim().replace(/\/+$/, "");
  if (value && !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/.*)?$/i.test(value)) {
    status.textContent = "أدخل رابط Worker صحيحاً يبدأ بـ https://";
    status.className = "quiz-settings-status is-warning"; return;
  }
  try {
    localStorage.setItem(QUIZ_API_URL_KEY, value);
    status.textContent = value ? "تم حفظ رابط خدمة التوليد على هذا الجهاز." : "تم حذف رابط الخدمة المحفوظ.";
    status.className = "quiz-settings-status is-success";
  } catch (error) {
    status.textContent = "تعذّر حفظ الرابط في هذا المتصفح.";
    status.className = "quiz-settings-status is-warning";
  }
}
function getQuizApiUrl() { return (localStorage.getItem(QUIZ_API_URL_KEY) || "").trim().replace(/\/+$/, ""); }
function shuffleQuizItems(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1)); [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function normalizeGeneratedQuestion(item, sourceCard) {
  const keys = ["a", "b", "c", "d"];
  const options = keys.map(key => String((item.options || {})[key] || "").trim());
  const correctIndex = keys.indexOf(String(item.correctOption || "").toLowerCase());
  if (!item.prompt || options.some(option => !option) || new Set(options).size !== 4 || correctIndex < 0) throw new Error("وصل سؤال بخيارات غير مكتملة أو مكررة.");
  return {
    id: "draft-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9),
    cardId: sourceCard.id, subject: String(sourceCard.subject || "عام"),
    prompt: String(item.prompt).trim(), options, correctIndex,
    explanation: String(item.explanation || "").trim(),
    sourceCard: { id: sourceCard.id, subject: String(sourceCard.subject || "عام"), question: String(sourceCard.question || ""), answer: String(sourceCard.answer || "") }
  };
}
async function requestQuizQuestions(sourceCards) {
  const endpoint = getQuizApiUrl();
  if (!endpoint) throw new Error("أضف رابط Cloudflare Worker واحفظه أولاً.");
  const response = await fetch(endpoint + "/generate", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cards: sourceCards.map(card => ({
      id: String(card.id), subject: String(card.subject || "عام"),
      question: String(card.question || ""), answer: String(card.answer || "")
    })) })
  });
  let payload;
  try { payload = await response.json(); } catch (error) { throw new Error("استجابة الخدمة ليست بصيغة JSON."); }
  if (!response.ok) throw new Error(payload.error || ("تعذّر التوليد (HTTP " + response.status + ")."));
  if (!Array.isArray(payload.questions)) throw new Error("لم تُرجع الخدمة قائمة أسئلة صحيحة.");
  return payload.questions;
}
async function generateQuizDrafts() {
  const status = document.getElementById("quizGeneratorStatus");
  const button = document.getElementById("generateQuizBtn");
  const reviewArea = document.getElementById("quizDraftReview");
  if (!status || !button || !reviewArea) return;
  const available = getQuizCandidateCards().filter(card => String(card.question || "").trim() && String(card.answer || "").trim());
  const requested = Number(document.getElementById("quizQuestionCount")?.value || 5);
  const count = requested === 0 ? available.length : Math.min(requested, available.length);
  if (!count) { status.textContent = "لا توجد بطاقات تحتوي على سؤال وإجابة يمكن تحويلهما إلى اختبار."; status.className = "quiz-settings-status is-warning"; return; }
  if (!getQuizApiUrl()) { status.textContent = "احفظ رابط Cloudflare Worker أولاً."; status.className = "quiz-settings-status is-warning"; return; }
  button.disabled = true; button.textContent = "جارٍ توليد الأسئلة...";
  status.textContent = "يجري إعداد الأسئلة. قد يستغرق ذلك بعض الوقت."; status.className = "quiz-settings-status";
  reviewArea.innerHTML = "";
  try {
    const chosen = shuffleQuizItems(available).slice(0, count);
    const generated = [];
    for (let offset = 0; offset < chosen.length; offset += 10) {
      const batch = chosen.slice(offset, offset + 10);
      const result = await requestQuizQuestions(batch);
      const byId = new Map(batch.map(card => [String(card.id), card]));
      result.forEach(item => { const source = byId.get(String(item.cardId)); if (source) generated.push(normalizeGeneratedQuestion(item, source)); });
    }
    quizDrafts = generated; renderQuizDrafts();
    status.textContent = generated.length ? "تم توليد " + generated.length + " سؤالاً. راجع كل سؤال واعتمده قبل إضافته إلى بنك الاختبارات." : "لم يصل أي سؤال صالح. تحقق من البطاقات وإعدادات الخدمة ثم أعد المحاولة.";
    status.className = generated.length ? "quiz-settings-status is-success" : "quiz-settings-status is-warning";
  } catch (error) { status.textContent = error.message || "حدث خطأ أثناء توليد الأسئلة."; status.className = "quiz-settings-status is-warning"; }
  finally { button.disabled = false; button.textContent = "توليد أسئلة للمراجعة"; }
}
function renderQuizDrafts() {
  const area = document.getElementById("quizDraftReview");
  if (!area) return;
  if (!quizDrafts.length) { area.innerHTML = '<p class="quiz-empty-state">لا توجد أسئلة بانتظار المراجعة حالياً.</p>'; return; }
  area.innerHTML = quizDrafts.map((draft, index) => {
    const optionsHtml = draft.options.map((option, optionIndex) =>
      '<label class="quiz-option-editor"><input type="radio" name="quizCorrect' + index + '" value="' + optionIndex + '"' +
      (optionIndex === draft.correctIndex ? " checked" : "") + '><span class="quiz-option-letter">' +
      String.fromCharCode(65 + optionIndex) + '</span><input type="text" class="quiz-draft-option" value="' +
      escapeAttr(option) + '" aria-label="الخيار ' + (optionIndex + 1) + '"></label>').join("");
    return '<article class="quiz-draft-card" data-draft-index="' + index + '">' +
      '<div class="quiz-draft-head"><strong>السؤال ' + (index + 1) + '</strong><span>' + escapeHTML(draft.subject) + '</span></div>' +
      '<label class="quiz-editor-label" for="quizDraftPrompt' + index + '">نص السؤال</label>' +
      '<textarea id="quizDraftPrompt' + index + '" class="quiz-draft-prompt" rows="3">' + escapeHTML(draft.prompt) + '</textarea>' +
      '<div class="quiz-options-editor">' + optionsHtml + '</div>' +
      '<label class="quiz-editor-label" for="quizDraftExplanation' + index + '">تفسير الإجابة (اختياري)</label>' +
      '<textarea id="quizDraftExplanation' + index + '" class="quiz-draft-explanation" rows="2">' + escapeHTML(draft.explanation) + '</textarea>' +
      '<div class="quiz-draft-actions"><button type="button" class="btn btn-primary" onclick="approveQuizDraft(' + index + ')">اعتماد السؤال</button>' +
      '<button type="button" class="btn btn-ghost" onclick="regenerateQuizDraft(' + index + ')">إعادة التوليد</button>' +
      '<button type="button" class="btn-small-ghost" onclick="rejectQuizDraft(' + index + ')">رفض</button></div></article>';
  }).join("");
}
function readQuizDraftFromEditor(index) {
  const card = document.querySelector('[data-draft-index="' + index + '"]');
  if (!card) throw new Error("تعذّر العثور على السؤال.");
  const prompt = card.querySelector(".quiz-draft-prompt")?.value.trim() || "";
  const options = [...card.querySelectorAll(".quiz-draft-option")].map(input => input.value.trim());
  const correctIndex = Number(card.querySelector('input[name="quizCorrect' + index + '"]:checked')?.value);
  const explanation = card.querySelector(".quiz-draft-explanation")?.value.trim() || "";
  if (!prompt || options.length !== 4 || options.some(option => !option)) throw new Error("أكمل نص السؤال والخيارات الأربعة أولاً.");
  if (new Set(options).size !== 4) throw new Error("يجب أن تكون الخيارات الأربعة مختلفة.");
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) throw new Error("حدد الإجابة الصحيحة.");
  return { prompt, options, correctIndex, explanation };
}
function approveQuizDraft(index) {
  const status = document.getElementById("quizGeneratorStatus");
  try {
    const draft = quizDrafts[index]; if (!draft) return;
    const edited = readQuizDraftFromEditor(index);
    const bank = loadQuizBank();
    bank.push({ id: "mcq-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
      cardId: draft.cardId, subject: draft.subject, prompt: edited.prompt, options: edited.options,
      correctIndex: edited.correctIndex, explanation: edited.explanation, createdAt: new Date().toISOString() });
    saveQuizBank(bank); quizDrafts.splice(index, 1); renderQuizDrafts();
    if (status) { status.textContent = "تم اعتماد السؤال وحفظه محلياً في بنك الاختبارات."; status.className = "quiz-settings-status is-success"; }
  } catch (error) { if (status) { status.textContent = error.message; status.className = "quiz-settings-status is-warning"; } }
}
function rejectQuizDraft(index) {
  quizDrafts.splice(index, 1); renderQuizDrafts();
  const status = document.getElementById("quizGeneratorStatus");
  if (status) status.textContent = "تم رفض السؤال وحذفه من قائمة المراجعة.";
}
async function regenerateQuizDraft(index) {
  const status = document.getElementById("quizGeneratorStatus");
  const draft = quizDrafts[index]; if (!draft) return;
  try {
    if (status) status.textContent = "جارٍ إعادة توليد السؤال " + (index + 1) + "...";
    const result = await requestQuizQuestions([draft.sourceCard]);
    if (!result.length) throw new Error("لم يصل سؤال جديد من الخدمة.");
    quizDrafts[index] = normalizeGeneratedQuestion(result[0], draft.sourceCard); renderQuizDrafts();
    if (status) { status.textContent = "تم إنشاء بديل جديد. راجعه قبل الاعتماد."; status.className = "quiz-settings-status is-success"; }
  } catch (error) { if (status) { status.textContent = error.message || "تعذرت إعادة التوليد."; status.className = "quiz-settings-status is-warning"; } }
}
// =====================================

// =====================================
// تشغيل الموقع عند تحميل الصفحة
// =====================================

// =====================================
// إعداد الاختبارات الذكية - المرحلة الأولى
// =====================================

function getQuizCandidateCards() {
  const selectedSubject = document.getElementById("quizSubjectSelect")?.value || quizSettings.subject || "الكل";
  return selectedSubject === "الكل" ? [...cards] : cards.filter(card => card.subject === selectedSubject);
}

function openQuizSetup() {
  const section = document.getElementById("quizSetupSection");
  if (!section) return;
  section.scrollIntoView({ behavior: "smooth", block: "start" });
  document.getElementById("quizSubjectSelect")?.focus({ preventScroll: true });
}

function initQuizSetup() {
  const subjectSelect = document.getElementById("quizSubjectSelect");
  const countSelect = document.getElementById("quizQuestionCount");
  if (!subjectSelect || !countSelect) return;

  const subjects = [...new Set(cards.map(card => String(card.subject || "عام")))]
    .sort((a, b) => a.localeCompare(b, "ar"));

  subjectSelect.innerHTML = [
    '<option value="الكل">كل المواد</option>',
    ...subjects.map(subject => `<option value="${escapeAttr(subject)}">${escapeHTML(subject)}</option>`)
  ].join("");

  subjectSelect.value = subjects.includes(quizSettings.subject) ? quizSettings.subject : "الكل";
  countSelect.value = String(quizSettings.questionCount);
  updateQuizSetupSummary();
}

function updateQuizSetupSummary() {
  const summary = document.getElementById("quizSetupSummary");
  const countSelect = document.getElementById("quizQuestionCount");
  if (!summary || !countSelect) return;

  const available = getQuizCandidateCards().length;
  const requested = Number(countSelect.value);
  const planned = requested === 0 ? available : Math.min(requested, available);

  summary.innerHTML = `
    <div class="quiz-summary-item"><span>البطاقات المتاحة</span><strong>${available}</strong></div>
    <div class="quiz-summary-item"><span>عدد أسئلة الاختبار</span><strong>${planned}</strong></div>
  `;

  const status = document.getElementById("quizSettingsStatus");
  if (status) status.textContent = "";
}

function saveQuizSettings() {
  const subjectSelect = document.getElementById("quizSubjectSelect");
  const countSelect = document.getElementById("quizQuestionCount");
  const status = document.getElementById("quizSettingsStatus");
  if (!subjectSelect || !countSelect || !status) return;

  const available = getQuizCandidateCards().length;
  if (available === 0) {
    status.textContent = "لا توجد بطاقات ضمن المادة المحددة. أضف بطاقات أولاً.";
    status.className = "quiz-settings-status is-warning";
    return;
  }

  const requested = Number(countSelect.value);
  quizSettings = {
    subject: subjectSelect.value,
    questionCount: requested === 0 ? available : Math.min(requested, available)
  };

  try {
    localStorage.setItem(STORAGE_KEYS.quizSettings, JSON.stringify(quizSettings));
    status.textContent = `تم حفظ الإعدادات: ${quizSettings.questionCount} سؤالاً من ${quizSettings.subject === "الكل" ? "كل المواد" : quizSettings.subject}.`;
    status.className = "quiz-settings-status is-success";
  } catch (error) {
    status.textContent = "تعذّر حفظ الإعدادات في هذا المتصفح.";
    status.className = "quiz-settings-status is-warning";
  }

  updateQuizSetupSummary();
}

// =====================================
// تشغيل الموقع عند تحميل الصفحة
// =====================================

updateTimerDisplay();
initQuizSetup();
initQuizGenerator();
updateCardStats();
renderSubjects();
renderCards();
renderLectures();
