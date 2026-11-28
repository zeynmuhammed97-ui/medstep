let cards = JSON.parse(localStorage.getItem("medstep_cards")) || [];
let selectedSubject = "";
let openSubjects = {}; // لتتبع أي بوابة مفتوحة حالياً
let currentReviewIndex = 0;

function saveCard() {
  const question = document.getElementById("question").value;
  const answer = document.getElementById("answer").value;
  const subject = document.getElementById("subject").value;

  if (!question || !answer) {
    alert("يرجى إدخال السؤال والجواب");
    return;
  }

  cards.push({
    id: Date.now(),
    subject,
    question,
    answer
  });

  localStorage.setItem("medstep_cards", JSON.stringify(cards));

  document.getElementById("question").value = "";
  document.getElementById("answer").value = "";

  renderCards();
  updateStats();
  renderSubjects();
}

function deleteCard(id) {
  cards = cards.filter(card => card.id !== id);
  localStorage.setItem("medstep_cards", JSON.stringify(cards));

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

  filteredCards.forEach(card => {
    cardsBox.innerHTML += `
      <div class="flip-card" onclick="this.classList.toggle('flipped')">
        <div class="flip-card-inner">
          <div class="flip-card-front">
            <div class="card-top">
              <span class="card-subject">📚 ${card.subject || "بدون مادة"}</span>
              <span class="card-side-tag">سؤال</span>
            </div>
            <div class="card-question">${card.question}</div>
            <div class="card-bottom">
              <span class="card-hint">اضغط لقلب البطاقة</span>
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
    count.innerText = cards.length;
  }
}

window.onload = function () {
  renderCards();
  updateStats();
  renderSubjects();
};

function startReview() {
  if (cards.length === 0) {
    alert("لا توجد بطاقات للمراجعة");
    return;
  }

  currentReviewIndex = 0;
  showReviewCard();
}

function showReviewCard() {
  const box = document.getElementById("reviewBox");
  const card = cards[currentReviewIndex];

  if (!card) {
    box.innerHTML = "<h3>🎉 انتهت المراجعة</h3>";
    return;
  }

  box.innerHTML = `
    <div class="card">
      <h3>${card.question}</h3>
      <br>
      <button class="btn" onclick="showAnswer()">إظهار الجواب</button>
      <div id="answerBox"></div>
    </div>
  `;
}

function showAnswer() {
  const card = cards[currentReviewIndex];

  document.getElementById("answerBox").innerHTML = `
    <hr>
    <h3>${card.answer}</h3>
    <br>
    <button onclick="rateCard()">التالي</button>
  `;
}

function rateCard() {
  currentReviewIndex++;
  showReviewCard();
}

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

  // 1. تجهيز جميع المواد من قائمة الاختيار أولاً
  const selectEl = document.getElementById("subject");
  if (selectEl) {
    Array.from(selectEl.options).forEach(opt => {
      const name = opt.textContent.trim();
      if (name && !groupedCards[name]) {
        groupedCards[name] = [];
      }
    });
  }

  // 2. توزيع البطاقات حسب المادة
  cards.forEach(card => {
    const subjectName = (card.subject || "بدون مادة").trim();
    if (!groupedCards[subjectName]) {
      groupedCards[subjectName] = [];
    }
    groupedCards[subjectName].push(card);
  });

  // خيار عرض الكل
  const isAllSelected = !selectedSubject;
  let html = `
    <div class="subject-gate ${isAllSelected ? "selected-filter" : ""}">
      <div class="subject-gate-header" onclick="selectSubjectFilter('', event)">
        <span class="subject-gate-title">📚 الكل (${cards.length} بطاقة)</span>
        <span class="subject-gate-arrow">${isAllSelected ? "✓" : "عرض الكل"}</span>
      </div>
    </div>
  `;

  // بناء البوابات لكل مادة
  Object.keys(groupedCards).forEach((subject, index) => {
    const subjectCards = groupedCards[subject];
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
                - ${c.question || "بطاقة بدون عنوان"}
              </li>
            `
              )
              .join("")}
          </ul>`
        : `<p class="subject-empty-note">لا توجد بطاقات بعد في هذه المادة.</p>`;

    html += `
      <div class="subject-gate ${isOpen ? "is-open" : ""} ${isFiltered ? "selected-filter" : ""}">
        <div class="subject-gate-header" onclick="toggleSubjectGate('${gateKey}', event)">
          <span class="subject-gate-title">${subject}</span>
          <span class="subject-gate-arrow">${isOpen ? "▲" : "▼"}</span>
        </div>
        <div class="subject-gate-body" style="display: ${isOpen ? "block" : "none"};">
          <div class="subject-gate-count">عدد البطاقات: <strong>${subjectCards.length}</strong></div>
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
