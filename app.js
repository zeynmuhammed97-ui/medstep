let cards =
JSON.parse(
localStorage.getItem("medstep_cards")
) || [];

let selectedSubject = "";
function saveCard() {

const question =
document.getElementById("question").value;

const answer =
document.getElementById("answer").value;

const subject =
document.getElementById("subject").value;

if(!question || !answer){
alert("يرجى إدخال السؤال والجواب");
return;
}

cards.push({
id: Date.now(),
subject,
question,
answer
});

localStorage.setItem(
"medstep_cards",
JSON.stringify(cards)
);

document.getElementById("question").value="";
document.getElementById("answer").value="";

renderCards();
updateStats();
renderSubjects();

}

function deleteCard(id){

cards = cards.filter(
card => card.id !== id
);

localStorage.setItem(
"medstep_cards",
JSON.stringify(cards)
);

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
            <div class="card-subject">
              📚 ${card.subject || "بدون مادة"}
            </div>
            <div class="card-question">
              ${card.question}
            </div>
            <div class="card-hint">
              اضغط على البطاقة لإظهار الجواب
            </div>
          </div>
          <div class="flip-card-back">
            <div class="card-answer">
              ${card.answer}
            </div>
            <button
              class="delete-btn"
              onclick="event.stopPropagation(); deleteCard(${card.id})">
              🗑 حذف
            </button>
          </div>
        </div>
      </div>
    `;
  });
}

function updateStats(){

const count =
document.getElementById("cardCount");

if(count){
count.innerText = cards.length;
}

}

window.onload = function(){

renderCards();
updateStats();
renderSubjects();

};
let currentReviewIndex = 0;

function startReview(){

if(cards.length === 0){

alert("لا توجد بطاقات للمراجعة");

return;
}

currentReviewIndex = 0;

showReviewCard();

}

function showReviewCard(){

const box =
document.getElementById("reviewBox");

const card =
cards[currentReviewIndex];

if(!card){

box.innerHTML =
"<h3>🎉 انتهت المراجعة</h3>";

return;
}

box.innerHTML = `
<div class="card">
<h3>${card.question}</h3>

<br>

<button
class="btn"
onclick="showAnswer()">

إظهار الجواب

</button>

<div id="answerBox"></div>

</div>
`;

}

function showAnswer(){

const card =
cards[currentReviewIndex];

document.getElementById("answerBox")
.innerHTML = `
<hr>

<h3>${card.answer}</h3>

<br>

<button onclick="rateCard()">
التالي
</button>
`;

}

function rateCard(){

currentReviewIndex++;

showReviewCard();

}
function renderSubjects() {
  const slider = document.getElementById("subjectsSlider");
  if (!slider) return;

  const normalizedSelected = (selectedSubject || "").trim().toLowerCase();
  const isAllActive = normalizedSelected === "";

  slider.innerHTML = `
    <div
      class="subject-chip ${isAllActive ? "active" : ""}"
      onclick="filterSubject('')">
      📚 الكل
    </div>
  `;

  const stats = {};
  cards.forEach(card => {
    const subjectName = (card.subject || "").trim();
    if (!subjectName) return;
    stats[subjectName] = (stats[subjectName] || 0) + 1;
  });

  Object.keys(stats).forEach(subject => {
    const isActive = subject.toLowerCase() === normalizedSelected;
    const safeSubject = subject.replace(/'/g, "\\'");

    slider.innerHTML += `
      <div
        class="subject-chip ${isActive ? "active" : ""}"
        onclick="filterSubject('${safeSubject}')">
        <div>${subject}</div>
        <small>${stats[subject]} بطاقة</small>
      </div>
    `;
  });
}

function filterSubject(subject) {
  selectedSubject = subject || "";
  renderSubjects();
  renderCards();
}
