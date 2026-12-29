// Isolated school preview. A profile selects a workspace, not permissions.
const idPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const isId = value => typeof value === "string" && idPattern.test(value);
export const previewScope = Object.freeze({ country: "SY", grade: 12, track: "scientific", curriculumId: "sy12-science-math-preview-v1" });
export function resolveStudentProfile(input, schoolEnabled = false) {
  if (!schoolEnabled || input?.workspace !== "school") return { workspace: "university" };
  if (input.country !== previewScope.country || input.grade !== previewScope.grade ||
      input.track !== previewScope.track || input.curriculumId !== previewScope.curriculumId) return null;
  return { workspace: "school", ...previewScope };
}

export function validatePreviewCurriculum(c) {
  if (!c || c.id !== previewScope.curriculumId || c.status !== "synthetic-preview" || !c.subjects?.length)
    throw new Error("Expected synthetic curriculum only");
  const seen = new Set(), concepts = new Map(), questions = new Set();
  function add(id) {
    if (!isId(id) || seen.has(id)) throw new Error("Invalid or duplicate ID");
    seen.add(id);
  }
  for (const subject of c.subjects) {
    add(subject.id);
    if (!subject.units?.length) throw new Error("Missing units");
    for (const unit of subject.units) {
      add(unit.id);
      if (!unit.lessons?.length) throw new Error("Missing lessons");
      for (const lesson of unit.lessons) {
        add(lesson.id);
        if (!lesson.concepts?.length) throw new Error("Missing concepts");
        for (const concept of lesson.concepts) {
          add(concept.id);
          if (!Array.isArray(concept.prerequisites) || !concept.title || !concept.explanation)
            throw new Error("Missing concept data");
          concepts.set(concept.id, concept);
          if (!Array.isArray(concept.questions) || !["diagnostic", "practice"].every(kind =>
            concept.questions.filter(q => q.kind === kind).length >= 2)) throw new Error("Insufficient questions");
          for (const q of concept.questions) {
            add(q.id); questions.add(q.id);
            if (!["diagnostic", "practice"].includes(q.kind) || !q.prompt || !q.feedback ||
                !Array.isArray(q.options) || q.options.length !== 4 ||
                !q.options.every(x => typeof x === "string" && x.trim()) ||
                new Set(q.options).size !== 4 ||
                !Number.isInteger(q.correct) || q.correct < 0 || q.correct >= q.options.length)
              throw new Error("Invalid question");
          }
        }
      }
    }
  }
  const visited = new Set(), active = new Set();
  function visit(id) {
    if (!concepts.has(id) || active.has(id)) throw new Error("Unknown or cyclic prerequisite");
    if (visited.has(id)) return;
    active.add(id); for (const pre of concepts.get(id).prerequisites) visit(pre);
    active.delete(id); visited.add(id);
  }
  for (const id of concepts.keys()) visit(id);
  return concepts;
}

export function questionsFor(concepts, kind, conceptId = null) {
  return [...concepts.values()].filter(c => !conceptId || c.id === conceptId)
    .flatMap(c => c.questions.filter(q => q.kind === kind).map(q => ({ ...q, conceptId: c.id })));
}

// Only user choices are recorded; correctness derives from the versioned fixture.
// This is local synthetic evidence, not a server-authoritative school result.
export function recordChoice(attempts, question, choice) {
  if (!Number.isInteger(choice) || choice < 0 || choice >= question.options.length ||
      Object.hasOwn(attempts, question.id)) return attempts;
  return { ...attempts, [question.id]: choice };
}
export function conceptEvidence(concept, attempts, kind = "diagnostic") {
  const questions = concept.questions.filter(q => q.kind === kind);
  const answered = questions.filter(q => Object.hasOwn(attempts, q.id) &&
    Number.isInteger(attempts[q.id]) && attempts[q.id] >= 0 && attempts[q.id] < q.options.length);
  const correct = answered.filter(q => attempts[q.id] === q.correct).length;
  return { answered: answered.length, total: questions.length, correct,
    state: !answered.length ? "unassessed" : answered.length < questions.length ? "partial" :
      correct === questions.length ? "passed" : "needs-review" };
}
export function nextConcept(concepts, attempts) {
  const ordered = [...concepts.values()];
  const learned = c => conceptEvidence(c, attempts, "practice").state === "passed" ||
    (conceptEvidence(c, attempts, "practice").state === "unassessed" &&
      conceptEvidence(c, attempts, "diagnostic").state === "passed");
  // Prefer prerequisite-ready concepts that need review, then unassessed ones.
  const ready = ordered.filter(c => !learned(c) &&
    c.prerequisites.every(id => learned(concepts.get(id))));
  return ready.find(c => [conceptEvidence(c, attempts).state, conceptEvidence(c, attempts,"practice").state].includes("needs-review")) ?? ready[0] ?? null;
}
