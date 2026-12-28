import test from "node:test";
import assert from "node:assert/strict";
import { normalizeAssistantRequest, buildAssistantMessages, classifyAssistantTasks } from "../src/assistant/router.js";

test("routes requests for extracted terms and information to the extraction task", () => {
  const result = classifyAssistantTasks("المصطلحات والمعلومات المستخرجة من المحاضرة");
  assert.deepEqual(result.tasks, ["extract"]);
  assert.equal(result.scope, "selected_text");
});

test("normalizes assistant input with existing size limits and defaults", () => {
  const input = normalizeAssistantRequest({
    question: "  سؤال  ",
    context: " سياق ",
    subject: " مادة ",
    page: " صفحة ",
    mode: "unknown",
    history: Array.from({ length: 10 }, (_, i) => ({ role: i === 9 ? "assistant" : "user", content: " م" + i + " " }))
  });
  assert.equal(input.question, "سؤال");
  assert.equal(input.context, "سياق");
  assert.equal(input.subject, "مادة");
  assert.equal(input.page, "صفحة");
  assert.equal(input.mode, "study");
  assert.equal(input.history.length, 8);
  assert.equal(input.history[0].content, "م2");
  assert.equal(input.history.at(-1).role, "assistant");
});

test("normalizes study mode and bounds long fields", () => {
  const input = normalizeAssistantRequest({
    question: "q".repeat(7000),
    context: "c".repeat(13000),
    subject: "s".repeat(120),
    page: "p".repeat(120),
    mode: "study",
    history: [{ role: "system", content: "history" }]
  });
  assert.equal(input.question.length, 6000);
  assert.equal(input.context.length, 12000);
  assert.equal(input.subject.length, 100);
  assert.equal(input.page.length, 100);
  assert.equal(input.mode, "study");
  assert.equal(input.history[0].role, "user");
});

test("assembles study messages with history, subject, context, and question", () => {
  const messages = buildAssistantMessages({
    question: "اشرح",
    context: "نص المحاضرة",
    subject: "تشريح",
    history: [{ role: "assistant", content: "سابقاً" }],
    mode: "study",
    page: "المحاضرات"
  });
  assert.equal(messages.length, 3);
  assert.equal(messages[1].content, "سابقاً");
  assert.match(messages[0].content, /المساعد الذكي العام/);
  assert.match(messages[2].content, /المادة الدراسية: تشريح/);
  assert.match(messages[2].content, /نص المحاضرة/);
  assert.match(messages[2].content, /سؤال الطالب:\nاشرح/);
});

test("legacy guide requests are normalized to the general assistant", () => {
  const messages = buildAssistantMessages({
    question: "كيف أستخدمها؟",
    context: "",
    subject: "",
    history: [],
    mode: "guide",
    page: "البطاقات"
  });
  assert.equal(messages.length, 2);
  assert.match(messages[0].content, /المساعد الذكي العام/);
  assert.match(messages[1].content, /يمكنك مساعدة الطالب في جميع أنواع الأسئلة/);
  assert.doesNotMatch(messages[1].content, /وضع دليل الموقع/);
  assert.match(messages[1].content, /لا يوجد نص محاضرة مرفق/);
});

test("handles null and non-object payloads without throwing", () => {
  for (const payload of [null, undefined, "invalid", 42]) {
    const input = normalizeAssistantRequest(payload);
    assert.equal(input.question, "");
    assert.equal(input.mode, "study");
    assert.equal(input.page, "الصفحة الحالية");
    assert.deepEqual(input.history, []);
  }
});

 
test("passes complete evidence coverage into the study prompt", () => {
  const input = normalizeAssistantRequest({
    question: "الأسباب والتشخيص", context: "— الصفحة 2 — دليل الأسباب", mode: "study",
    evidenceCoverage: { totalParts: 2, coveredParts: 2, isComplete: true, parts: [
      { index: 1, text: "الأسباب", covered: true, pages: [2] },
      { index: 2, text: "التشخيص", covered: true, pages: [6] }
    ] }
  });
  const messages = buildAssistantMessages(input);
  assert.match(messages.at(-1).content, /تقرير تغطية الأدلة/);
  assert.match(messages.at(-1).content, /التغطية: 2 من 2 أجزاء/);
  assert.match(messages.at(-1).content, /صفحات الدليل القوي: 6/);
  assert.doesNotMatch(messages.at(-1).content, /(?<!قوي )الصفحات: 6/);
});

test("passes partial and missing evidence explicitly without inventing pages", () => {
  const input = normalizeAssistantRequest({
    question: "الأسباب والتشخيص", context: "— الصفحة 2 — دليل الأسباب", mode: "study",
    evidenceCoverage: { totalParts: 2, coveredParts: 1, isComplete: false, parts: [
      { index: 1, text: "الأسباب", covered: true, pages: [2] },
      { index: 2, text: "التشخيص", covered: false, pages: [] }
    ] }
  });
  const messages = buildAssistantMessages(input);
  assert.match(messages.at(-1).content, /التشخيص — لا يوجد دليل كافٍ مسترجع/);
  assert.doesNotMatch(messages.at(-1).content, /التشخيص.*الصفحات:/);
});

test("omits evidence report for ordinary single questions without a lecture index", () => {
  const input = normalizeAssistantRequest({ question: "ما هو فقر الدم؟", mode: "study" });
  const messages = buildAssistantMessages(input);
  assert.doesNotMatch(messages.at(-1).content, /تقرير تغطية الأدلة/);
  assert.match(messages.at(-1).content, /لا يوجد نص محاضرة مرفق/);
});


test("bounds untrusted evidence coverage metadata before prompt assembly", () => {
  const input = normalizeAssistantRequest({
    question: "سؤال",
    evidenceCoverage: {
      totalParts: 99,
      coveredParts: 99,
      isComplete: true,
      parts: Array.from({ length: 6 }, (_, index) => ({
        index: index + 1,
        text: "x".repeat(300),
        covered: true,
        pages: Array.from({ length: 10 }, (_, page) => page + 1)
      }))
    }
  });
  assert.equal(input.evidenceCoverage.totalParts, 4);
  assert.equal(input.evidenceCoverage.coveredParts, 4);
  assert.equal(input.evidenceCoverage.parts.length, 4);
  assert.equal(input.evidenceCoverage.parts[0].text.length, 240);
  assert.equal(input.evidenceCoverage.parts[0].pages.length, 8);
});


test("normalizes evidence strength and distinguishes weak pages", () => {
  const input = normalizeAssistantRequest({
    question: "سؤال",
    evidenceCoverage: {
      totalParts: 1, coveredParts: 0, isComplete: false,
      parts: [{
        index: 1, text: "الأسباب", covered: false, confidence: "weak",
        evidenceQuality: "weak", evidenceCount: 0, weakEvidenceCount: 2,
        pages: [], weakPages: [3, 5]
      }]
    }
  });
  const userMessage = buildAssistantMessages(input).at(-1).content;
  assert.match(userMessage, /توجد نتائج ضعيفة لا تكفي للاستناد/);
  assert.match(userMessage, /صفحات النتائج الضعيفة: 3, 5/);
  assert.doesNotMatch(userMessage, /صفحات الدليل القوي/);
});

test("classifies multiple requested study tasks without dropping any", async () => {
  const { classifyAssistantTasks } = await import("../src/assistant/router.js");
  const result = classifyAssistantTasks("لخص المحاضرة كاملة ثم قارن بين الأسباب واستخرج أهم النقاط وأنشئ أسئلة");
  assert.deepEqual(result.tasks, ["summarize", "compare", "extract", "questions"]);
  assert.equal(result.scope, "whole_lecture");
  assert.match(result.labels.join(" "), /تلخيص/);
  assert.match(result.labels.join(" "), /مقارنة/);
});

test("recognizes the exact compound request used in the Nuwa timeout regression", async () => {
  const { classifyAssistantTasks } = await import("../src/assistant/router.js");
  const result = classifyAssistantTasks("اشرح الفكرة الرئيسية في المحاضرة، ثم استخرج 5 مصطلحات طبية مع تعريفاتها، وبعدها ضع 3 أسئلة مراجعة مع إجاباتها النموذجية. رتّب الإجابة بعناوين واضحة ونفّذ جميع المطلوب.");
  assert.deepEqual(result.tasks, ["explain", "extract", "questions"]);
});

test("recognizes organization wording used by the browser task classifier", async () => {
  const { classifyAssistantTasks } = await import("../src/assistant/router.js");
  const result = classifyAssistantTasks("اشرح الفكرة ونظم النص بشكل مفهوم");
  assert.deepEqual(result.tasks, ["explain", "organize"]);
});

test("recognizes organization requests without an explicit verb", async () => {
  const { classifyAssistantTasks } = await import("../src/assistant/router.js");
  assert.deepEqual(classifyAssistantTasks("اجعل النص بشكل منظم").tasks, ["organize"]);
});

test("defaults ordinary questions to a direct answer task", async () => {
  const { classifyAssistantTasks } = await import("../src/assistant/router.js");
  assert.deepEqual(classifyAssistantTasks("ما هو فقر الدم؟").tasks, ["answer"]);
});

test("adds explicit task intent to the model prompt", () => {
  const input = normalizeAssistantRequest({
    question: "لخص المحاضرة كاملة ثم قارن بين الأسباب",
    context: "محتوى المحاضرة",
    history: []
  });
  const userMessage = buildAssistantMessages(input).at(-1).content;
  assert.match(userMessage, /المهام المطلوبة: تلخيص \+ مقارنة/);
  assert.match(userMessage, /النطاق: المحاضرة كاملة/);
});

test("distinguishes a whole-lecture request from a selected paragraph", async () => {
  const { classifyAssistantTasks } = await import("../src/assistant/router.js");
  assert.equal(classifyAssistantTasks("لخص المحاضرة كاملة").scope, "whole_lecture");
  assert.equal(classifyAssistantTasks("لخص المحاضرة المحددة كاملة والصفحات 1، 2، 3، 4، 5، 6، 7، 8 من المحاضرات المحددة").scope, "whole_lecture");
  assert.equal(classifyAssistantTasks("لخص هذه الفقرة").scope, "selected_text");
});

test("treats a bare lecture summary as whole-lecture and a named topic as targeted", async () => {
  const { classifyAssistantTasks } = await import("../src/assistant/router.js");
  assert.equal(classifyAssistantTasks("لخص المحاضرة").scope, "whole_lecture");
  assert.equal(classifyAssistantTasks("لخص موضوع النزف").scope, "selected_text");
  assert.equal(classifyAssistantTasks("لخص أسباب النزف").scope, "request");
});

test("preserves an ordered list of requested tasks in the normalized payload", () => {
  const input = normalizeAssistantRequest({
    question: "لخص المحاضرة كاملة ثم قارن بين الأسباب واستخرج أهم النقاط وأنشئ أسئلة",
    history: []
  });
  assert.deepEqual(input.taskIntent.tasks, ["summarize", "compare", "extract", "questions"]);
  assert.equal(input.taskIntent.scope, "whole_lecture");
});


test("keeps the compound Gram-stain request to its three requested content tasks", async () => {
  const { classifyAssistantTasks } = await import("../src/assistant/router.js");
  const result = classifyAssistantTasks("اشرح الفكرة الرئيسية في المحاضرة، ثم استخرج 5 مصطلحات طبية مع تعريفاتها، وبعدها ضع 3 أسئلة مراجعة مع إجاباتها النموذجية. رتّب الإجابة بعناوين واضحة ونفّذ جميع المطلوب.");
  assert.deepEqual(result.tasks, ["explain", "extract", "questions"]);
  assert.equal(result.labels.length, 3);
});

test("study prompts discourage unsupported absolute medical claims and duplicate sections", () => {
  const input = normalizeAssistantRequest({
    question: "استخرج 5 مصطلحات طبية مع تعريفاتها",
    context: "صبغة غرام",
    history: []
  });
  const messages = buildAssistantMessages(input);
  assert.match(messages[0].content, /لا تصغ أحكاماً طبية مطلقة/);
  assert.match(messages[0].content, /السافرانين أو الفوكسين/);
  assert.match(messages[0].content, /هذا العدد نفسه من المصطلحات/);
});

test("keeps broad mention and identification requests as direct answers", () => {
  for (const question of ["اذكر أسباب فقر الدم", "حدد وظيفة الكبد", "عدد أنواع الخلايا"]) {
    assert.deepEqual(classifyAssistantTasks(question).tasks, ["answer"]);
  }
});

test("classifies explicit extraction and important-point requests", () => {
  for (const question of ["استخرج أسباب فقر الدم", "أهم النقاط في المحاضرة", "قائمة المصطلحات الطبية"]) {
    assert.deepEqual(classifyAssistantTasks(question).tasks, ["extract"]);
  }
});

test("includes detailed guidance only for the requested task", () => {
  const direct = buildAssistantMessages(normalizeAssistantRequest({
    question: "ما هو فقر الدم؟", history: []
  }));
  assert.doesNotMatch(direct[0].content, /عند التلخيص:/);
  assert.doesNotMatch(direct[0].content, /عند استخراج المصطلحات أو المعلومات:/);

  const summary = buildAssistantMessages(normalizeAssistantRequest({
    question: "لخص المحاضرة", context: "محتوى المحاضرة", history: []
  }));
  assert.match(summary[0].content, /عند التلخيص:/);
  assert.doesNotMatch(summary[0].content, /عند استخراج المصطلحات أو المعلومات:/);

  const extraction = buildAssistantMessages(normalizeAssistantRequest({
    question: "استخرج 5 مصطلحات طبية", context: "محتوى المحاضرة", history: []
  }));
  assert.match(extraction[0].content, /عند استخراج المصطلحات أو المعلومات:/);
  assert.doesNotMatch(extraction[0].content, /عند التلخيص:/);
});

test("keeps evidence limits and medical safety guidance in ordinary answers", () => {
  const messages = buildAssistantMessages(normalizeAssistantRequest({
    question: "ما هو فقر الدم؟", history: []
  }));
  assert.match(messages[0].content, /النتائج الضعيفة/);
  assert.match(messages[0].content, /لا تشخّص حالة شخصية/);
  assert.match(messages[0].content, /لا تعرض خطوات التفكير الداخلية/);
});


test("structured summary and audit do not turn format instructions into multiple study tasks", () => {
  for (const prefix of ["نفّذ طلب الطالب باستخدام نص المحاضرة المرفق فقط.", "مراجعة علمية مستقلة:"]) {
    const input = normalizeAssistantRequest({
      question: prefix + " استخرج المصطلحات، اكتب ملخصاً، أعد صياغة المعلومات ورتبها. [[page:N]] [[MEDSTEP_END]]",
      context: "— الصفحة 1 —\nشرح من المحاضرة"
    });
    assert.equal(input.structuredSummary, true);
    assert.deepEqual(input.taskIntent.tasks, ["summarize"]);
    const messages = buildAssistantMessages(input);
    assert.match(messages[0].content, /لا تضف مقدمة أو خاتمة أو أقساماً خارج الوسوم/);
    assert.doesNotMatch(messages[0].content, /اختم بـ"نقاط للمراجعة"/);
    assert.doesNotMatch(messages.at(-1).content, /المهام المطلوبة:/);
  }
  const ordinary = normalizeAssistantRequest({question:"قارن بين مفهومين ثم استخرج المصطلحات",context:"نص"});
  assert.equal(ordinary.structuredSummary,false);
  assert.deepEqual(ordinary.taskIntent.tasks,["compare","extract"]);
});

test("compact full-lecture batches use one dedicated prompt rather than general multi-task instructions",()=>{
  const input=normalizeAssistantRequest({question:"تلخيص دراسي موجز للمقاطع المحددة: لكل صفحة [[page:N]] اختم [[MEDSTEP_END]].",context:"المحاضرة: QA\n— الصفحة 1 —\nالنص العلمي"});
  assert.equal(input.compactSummary,true);assert.equal(input.structuredSummary,true);
  const messages=buildAssistantMessages(input);
  assert.equal(messages.length,2);assert.doesNotMatch(messages[1].content,/المهام المطلوبة|يمكنك مساعدة الطالب/);
  assert.match(messages[1].content,/النص العلمي/);
  assert.equal(normalizeAssistantRequest({question:"استخلص المفاهيم ونظّمها حسب الموضوع. لكل صفحة متاحة ابدأ بسطر مستقل [[page:N]] [[MEDSTEP_END]]",context:"— الصفحة 1 —\nمادة"}).structuredSummary,true);
});

test("appended formatting and source material do not invent extra study tasks", () => {
  const guide = "\n\nرتّب الإجابة حسب المفاهيم والمواضيع لا حسب الصفحات؛ استخدم جدولاً للمقارنة";
  const input = normalizeAssistantRequest({question:"ما الفكرة الأساسية في الصفحة 2؟"+guide,context:"يمكن تقسيم الجهاز إلى عدة أقسام"});
  assert.deepEqual(input.taskIntent.tasks,["answer"]);
  assert.match(buildAssistantMessages(input)[0].content,/مكتملة المعنى/);
  assert.deepEqual(classifyAssistantTasks("اعمل سؤال اختيار من متعدد مع الإجابة والتفسير"+guide).tasks,["questions"]);
  assert.deepEqual(classifyAssistantTasks("ترجم النص التالي:\nاشرح وقارن".replace(" النص","\nالنص")).tasks,["translate"]);
});

test("a list broken into PDF headings stays with its introduction and inside one page",()=>{
  const context="— الصفحة 2 —\n- يمكن تقسيم الجهاز إلى:\n\n## الجزء الأول:\n\n## الجزء الثاني:\n\nالجزء الثالث\n\n- تفاصيل فرعية\n— الصفحة 3 —\n## موضوع آخر";
  const input=normalizeAssistantRequest({question:"ما أقسام الجهاز؟",context});
  const messages=buildAssistantMessages(input);
  assert.match(messages.at(-1).content,/    - الجزء الأول:\n\n    - الجزء الثاني:\n\n    - الجزء الثالث\n\n- تفاصيل فرعية\n— الصفحة 3 —\n## موضوع آخر/);
  assert.equal(input.context,context);
});

test("independent audits map evidence by source page without inheriting chat history or draft tags",()=>{
  const input=normalizeAssistantRequest({question:"مراجعة علمية مستقلة: [[evidence:1]] [[MEDSTEP_END]]",
    history:[{role:"user",content:"old"}],context:"— الصفحة 32 —\n[دليل 1] أ\n[دليل 2] ب\n— الصفحة 33 —\n[دليل 1] ج\nمسودة تعليمية غير موثوقة للتحقق والتصحيح:\n[دليل 9] د"});
  const messages=buildAssistantMessages(input);
  assert.equal(messages.length,2);
  const template=messages.at(-1).content.split("قالب الإخراج").at(-1);
  assert.match(template,/\[\[page:32\]\][\s\S]*?evidence:2[\s\S]*?verified:32[\s\S]*?page:33[\s\S]*?evidence:1/);
  assert.doesNotMatch(template,/evidence:9/);
  assert.match(messages[0].content,/لا تضع وسم verified إلا/);
});
