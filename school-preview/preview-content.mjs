// Original sample exercises, not official or complete Syrian curriculum.
const question = (id, kind, prompt, options, correct, feedback) =>
  ({ id, kind, prompt, options, correct, feedback });
export const curriculum = {
  id: "sy12-science-math-preview-v1", status: "synthetic-preview",
  subjects: [{ id: "math", title: "الرياضيات", units: [{
    id: "algebra-prep", title: "مراجعة أساسيات الجبر", lessons: [{
      id: "equations", title: "المعادلات الخطية", concepts: [{
        id: "linear-equations", title: "حل معادلة من الدرجة الأولى", prerequisites: [],
        explanation: "نعزل المجهول بإجراء العملية نفسها على طرفي المعادلة. مثلاً: إذا كان 2x + 6 = 14، نطرح 6 من الطرفين فنحصل على 2x = 8، ثم نقسم على 2 لنجد x = 4. نتحقق بالتعويض.",
        questions: [
          question("eq-d1","diagnostic","إذا كان 3x + 2 = 14، فما قيمة x؟",["2","4","6","12"],1,"نطرح 2 ثم نقسم على 3: الناتج 4."),
          question("eq-d2","diagnostic","حل المعادلة 5x − 7 = 8.",["1","2","3","5"],2,"نجمع 7 للطرفين: 5x = 15، إذن x = 3."),
          question("eq-p1","practice","حل المعادلة 4x + 5 = 17.",["3","4","12","22"],0,"نطرح 5 ثم نقسم على 4، فيكون x = 3."),
          question("eq-p2","practice","حل المعادلة 7x − 4 = 31.",["3","4","5","7"],2,"نجمع 4 إلى الطرفين ثم نقسم على 7، فنجد x = 5.")
        ]
      }]
    },{
      id: "functions", title: "مفهوم التابع", concepts: [{
        id: "function-values", title: "حساب قيمة تابع", prerequisites: ["linear-equations"],
        explanation: "قيمة التابع عند عدد معيّن نحسبها بالتعويض عن المتغير بهذا العدد. إذا كان f(x) = 3x − 1 فإن f(2) = 3 × 2 − 1 = 5. انتبه إلى الإشارات عند التعويض بعدد سالب.",
        questions: [
          question("fn-d1","diagnostic","إذا كان f(x) = 2x + 1، فما f(3)؟",["5","6","7","9"],2,"نعوّض 3: النتيجة 2 × 3 + 1 = 7."),
          question("fn-d2","diagnostic","إذا كان f(x) = x² − 4، فما f(−3)؟",["−13","5","−7","13"],1,"مربع العدد −3 يساوي 9، فنطرح 4 لنحصل على 5."),
          question("fn-p1","practice","إذا كان g(x) = 4x − 2، فما g(−2)؟",["−10","−6","6","10"],0,"نحسب 4 × (−2) − 2 = −10."),
          question("fn-p2","practice","إذا كان g(x) = x² + 2x، فما g(−4)؟",["−24","−8","8","24"],2,"نحسب 16 − 8 = 8.")
        ]
      }]
    }]
  }]}]
};
