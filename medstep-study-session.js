/* Assemble the home study session from saved work in the current browser. */
(() => {
  "use strict";

  const dialog = document.getElementById("studySessionDialog");
  const trigger = document.getElementById("startStudySessionButton");
  const list = document.getElementById("studySessionTasks");
  const start = document.getElementById("studySessionStart");
  const estimate = document.getElementById("studySessionEstimate");
  if (!dialog || !trigger || !list || !start || !estimate) return;

  function getScheduledTasks(today) {
    const smart = safeLoadArray("medstep_smart_planner_v1")
      .filter(plan => plan && (plan.status || "active") === "active")
      .flatMap(plan => (Array.isArray(plan.tasks) ? plan.tasks : [])
        .filter(task => task && !task.completed && task.date === today)
        .map(task => ({
          type: "smart",
          title: task.title || "مهمة من الخطة",
          reason: plan.title || "مهام اليوم",
          minutes: Math.max(0, Number(task.duration) || 0),
          lectureId: String(task.lectureId || ""),
          planId: plan.id,
          taskId: task.id
        })));
    const legacy = studyPlan
      .filter(task => task && !task.completed && (task.scheduledDate || task.date) === today)
      .map(task => ({
        type: "planner",
        title: task.title || "مهمة دراسية",
        reason: task.subject || "مهام اليوم",
        minutes: Math.max(0, Number(task.duration) || 0),
        lectureId: String(task.lectureId || ""),
        taskId: task.id
      }));
    return smart.concat(legacy).slice(0, 2);
  }

  function getLectureToResume(excludedIds) {
    const reader = getPdfReaderData();
    let lastId = "";
    try { lastId = localStorage.getItem("medstep_last_lecture_id") || ""; } catch {}
    return lectures
      .map(lecture => ({ lecture, record: reader[String(lecture.id)] }))
      .filter(({ lecture, record }) => !excludedIds.has(String(lecture.id))
        && Number(record?.page) > 0
        && (!Number(record.pageCount) || Number(record.page) < Number(record.pageCount)))
      .sort((a, b) => (Date.parse(b.record.readAt) || 0) - (Date.parse(a.record.readAt) || 0)
        || Number(String(b.lecture.id) === lastId) - Number(String(a.lecture.id) === lastId))[0];
  }

  function getQuizSuggestion() {
    const seen = new Set();
    for (const result of getLectureQuizResults()) {
      if (!result || Number(result.total) < 1) continue;
      const quizId = String(result.quizId || "");
      if (quizId && seen.has(quizId)) continue;
      if (quizId) seen.add(quizId);
      if (!(Number(result.score) < Number(result.total))) continue;
      if (Array.isArray(result.missedQuestions)) {
        const questions = result.missedQuestions.filter(question => question?.prompt
          && ["a", "b", "c", "d"].includes(question.correctOption)
          && ["a", "b", "c", "d"].every(option => question.options?.[option] !== undefined)).slice(0, 5);
        if (questions.length) return {
          type: "mistakes", title: "تدرّب على أخطائك",
          reason: questions.length + " أسئلة من «" + (result.title || "اختبارك السابق") + "»",
          minutes: Math.max(3, questions.length), result, questions
        };
      } else {
        const quiz = manualQuizzes.find(item => String(item.id) === quizId && item.questions?.length);
        if (quiz) return {
          type: "quiz", title: "أعد اختبار «" + (quiz.title || "اختبار محفوظ") + "»",
          reason: "نتيجتك الأخيرة: " + result.score + " من " + result.total,
          minutes: Math.max(0, Number(quiz.durationMinutes) || 0), quizId
        };
      }
    }
    return null;
  }

  function getQuietSubject(now, due) {
    const overdueSubjects = new Set(due.map(card => String(card.subject || "عام")));
    const lastReviews = new Map();
    for (const card of cards) {
      const timestamp = Date.parse(card.fsrs?.lastReviewAt);
      const subject = String(card.subject || "عام");
      if (Number.isFinite(timestamp)) lastReviews.set(subject, Math.max(timestamp, lastReviews.get(subject) || 0));
    }
    const threshold = 14;
    return Array.from(lastReviews, ([subject, timestamp]) => ({
      subject, days: Math.floor((now.getTime() - timestamp) / 86400000)
    })).filter(({subject, days}) => days >= threshold && !overdueSubjects.has(subject))
      .sort((a, b) => b.days - a.days)[0];
  }

  function getSuggestions() {
    const now = new Date();
    const suggestions = getScheduledTasks(getLocalDateString(now));
    const due = cards.filter(card => isCardDue(card, now));
    const limit = Math.min(15, due.length);
    if (limit) suggestions.push({
      type: "cards", title: "راجع " + limit + " بطاقة",
      reason: due.length > limit ? "دفعة من " + due.length + " بطاقة جاهزة للمراجعة" : "بطاقات جديدة أو مستحقة",
      minutes: Math.max(1, Math.ceil(limit * 2 / 3)), limit
    });

    const scheduledLectures = new Set(suggestions.map(task => task.lectureId).filter(Boolean));
    const resume = getLectureToResume(scheduledLectures);
    if (resume) suggestions.push({
      type: "resume", title: "أكمل «" + (resume.lecture.name || "المحاضرة") + "»",
      reason: "تابع من الصفحة " + resume.record.page, minutes: 15, lectureId: resume.lecture.id
    });

    const quiz = getQuizSuggestion();
    if (quiz) suggestions.push(quiz);

    const quiet = getQuietSubject(now, due);
    if (quiet) suggestions.push({
      type: "subject", title: "راجع مادة «" + quiet.subject + "»",
      reason: "آخر مراجعة مسجّلة لبطاقاتها قبل " + quiet.days + " يوم",
      minutes: 10, subject: quiet.subject
    });

    if (suggestions.length) return suggestions;
    if (lectures.length) return [{ type: "library", title: "اختر محاضرة", reason: "افتح مكتبة محاضراتك" }];
    if (cards.length) return [{ type: "card-library", title: "افتح مكتبة البطاقات", reason: "لا توجد بطاقات جاهزة للمراجعة الآن" }];
    return [{ type: "upload", title: "أضف أول محاضرة", reason: "اختر ملفاً من جهازك لبدء الدراسة" }];
  }

  function openLegacyTask(taskId) {
    const task = studyPlan.find(item => String(item.id) === String(taskId));
    if (!task || task.completed) return;
    showAppView("planner");
    if (task.lectureId && lectures.some(lecture => String(lecture.id) === String(task.lectureId))) {
      openLectureRelatedTasks(task.lectureId);
      return;
    }
    const view = document.getElementById("plannerView");
    if (!view) return;
    const panel = document.getElementById("lectureRelatedTasksPanel") || document.createElement("section");
    panel.id = "lectureRelatedTasksPanel";
    panel.className = "lecture-context-panel";
    const title = document.createElement("h3");
    title.textContent = task.title || "مهمة دراسية";
    const complete = document.createElement("button");
    complete.type = "button";
    complete.className = "btn btn-primary";
    complete.textContent = "علّم المهمة كمكتملة";
    complete.addEventListener("click", () => {
      toggleStudyTask(String(task.id));
      if (studyPlan.find(item => String(item.id) === String(taskId))?.completed) panel.remove();
    });
    panel.replaceChildren(title, complete);
    view.prepend(panel);
    complete.focus();
  }

  function runSuggestion(task) {
    dialog.close();
    switch (task.type) {
      case "smart":
        if (window.MedStepFocus?.startForTask) window.MedStepFocus.startForTask(task.planId, task.taskId);
        else { showAppView("planner"); window.openSmartPlan?.(task.planId); }
        break;
      case "planner":
        openLegacyTask(task.taskId);
        break;
      case "cards":
        startReview({ allSubjects: true, limit: task.limit });
        break;
      case "resume":
        showAppView("lectures");
        openLecture(task.lectureId);
        break;
      case "mistakes":
        startFocusQuiz({
          id: task.result.quizId, title: task.title, subject: task.result.subject,
          lectureId: task.result.lectureId, studyReviewResultId: task.result.id,
          questions: task.questions, durationMinutes: task.minutes
        }, "study-review");
        break;
      case "quiz":
        showAppView("quizzes");
        startManualQuiz(task.quizId);
        break;
      case "subject":
      case "card-library": {
        showAppView("cards");
        const search = document.getElementById("cardSearchInput");
        if (search) search.value = "";
        openCardSubject(task.subject || "");
        break;
      }
      case "library":
        closeLectureDetails();
        break;
      case "upload":
        closeLectureDetails();
        document.getElementById("lectureFileInput")?.click();
        break;
    }
  }

  function openSession() {
    if (dialog.open) return;
    const suggestions = getSuggestions();
    list.replaceChildren();
    suggestions.forEach((task, index) => {
      const item = document.createElement("li");
      const action = document.createElement("button");
      action.type = "button";
      action.className = "study-session-task";
      const copy = document.createElement("span");
      const title = document.createElement("strong");
      title.textContent = task.title;
      const reason = document.createElement("small");
      reason.textContent = task.reason;
      copy.append(title, reason);
      const duration = document.createElement("span");
      duration.className = "study-session-duration";
      duration.textContent = task.minutes ? task.minutes + " د" : "";
      action.append(copy, duration);
      action.addEventListener("click", () => runSuggestion(suggestions[index]));
      item.append(action);
      list.append(item);
    });
    const total = suggestions.reduce((sum, task) => sum + (task.minutes || 0), 0);
    const hasUntimed = suggestions.some(task => !task.minutes);
    estimate.textContent = total ? (hasUntimed ? "مدة المهام المحسوبة: " : "الوقت المقدّر: ") + total + " دقيقة" : "";
    start.textContent = total ? "ابدأ الجلسة" : suggestions[0].title;
    start.onclick = () => runSuggestion(suggestions[0]);
    dialog.showModal();
  }

  trigger.addEventListener("click", openSession);
})();
