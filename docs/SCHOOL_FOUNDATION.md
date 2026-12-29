# School foundation — phase zero

Status: student-only prototype checkpoint; no live runtime changes or deployments. 2026-12-29.

Scope update: guardian/parent pages, accounts, linking, dashboards, reports, and subscriptions are deferred in their entirety until the student experience is ready. Keep existing private-data isolation; do not add guardian rules or interfaces now.
Baseline: staging/medstep-sync at a6ab8d55ae461b5e22a4f387c81fe7bab6b4a4f0.
Preserved baseline: backup/school-baseline-20261229. Production main is separate.

## Verified baseline
The Staging deploy workflow run 52510846997 passed app syntax, 360 Worker tests, 27 account/sync/focus tests, 18 focus layout tests and 1 Chromium document-assets test, followed by successful Staging deployment. Worker run 52510847010 independently reports 360/360 passing on the same SHA (not counted twice).
These are existing automated run results, not a new live test or a complete security audit. A fresh targeted local Node 24 run of the exact baseline sources recovered through the repository connector passed 54/54 tests (assistant prompts/router/provider and account-record/Nuwa-account sync). A full local checkout was blocked by certificate verification; no TLS checks were disabled. Full fresh regression, two-device and live environment checks remain required before integration.

## Isolation and reuse decisions
- Keep existing university data paths, IDs, auth and UI working unchanged. No data migration or new provider is required in phase zero.
- Use a separate school module and routes; feature defaults off and no school access through client-selected role alone. Shared auth, account sync, presentation components, quiz UI, planner, and assistant provider abstraction can be reused behind explicit interfaces.
- Do not expand app.js/style.css with an additional monolithic implementation. Add small dedicated modules and theme-aware school styles. Do not replace unrelated files.
- Latest Staging has independent account-record sync, Nuwa-account sync, document preparation and model routing. Preserve them. University lecture OCR stays available; school reference content is processed and reviewed once centrally, not per student.
- Default school rollout: Syrian scientific secondary, mathematics pilot. No official content in this design file. Confirm authorized sources and version before publication.

## Proposed data contracts (logical; storage choice tested later)
- Profile: authenticated uid, school/university workspace, country, curriculum version and grade/track; server-authorized role distinct from editable profile fields. Legacy accounts remain university by default.
- Curriculum: immutable version ID -> subject ID -> unit ID -> lesson ID -> concept ID; prerequisites are explicit concept references. Draft/reviewed/published status, source attribution and page locator, revision and reviewer metadata. Only reviewed published content is served. No per-user copy of the entire curriculum.
- Question: stable ID, curriculum version, concept IDs, type, difficulty, rubric, reviewed expected answer and provenance. Start with existing MCQ, then support numerical/expression/step answers. Correctness checks must account for equivalent expressions, domains and grading rubric; a model answer alone is not a trusted score.
- Student progress: UID plus curriculum version and concept ID; assessment attempt IDs, timestamps, confidence/coverage and mastery estimate. Distinguish unassessed from incorrect; repeat questions alone do not prove mastery. Server-calculated results are authoritative for reports; existing self-managed university results are not assumed authoritative.
- Tutoring session: UID, lesson/concept, goal, current stage, selected reviewed reference, attempt IDs, feedback and resumable state. Steps: diagnose prerequisites, teach, practice with hints, independent attempt, verify, next action. Avoid leaking solutions before independent attempts.
- Deferred future design only — guardians: verified UID, revocable child-specific link and consent status; explicit aggregate progress read scope. Private conversations, personal notes, uploads and other student records remain inaccessible by default. Deny by default, server-side authorization, no universal student data access. No UI-only security.
- Deferred future design only — parent report: computed summarized learning activity, mastery evidence and improvement, date range and coverage; do not infer mental health, rank children or portray recorded minutes as proof of study quality.

## Baseline gaps confirmed in inspected staging code
- auth-preview/firestore.rules permits verified owners only for six existing datasets; school records need new, separately tested student-only rules, not a broad relaxation. Guardian scopes are postponed.
- auth-preview/study-assessments.mjs uses a four-option question schema and lecture-linked results; school diagnostics need concept mapping and trusted scoring.
- auth-preview/study-plans.mjs uses lecture/task references; add concept-aware adaptive planning behind a school interface.
- auth-preview/staging-library-store.mjs stores lecture metadata + PDF chunks; school content needs a versioned structured catalog and review lifecycle.
- auth-preview/nuwa-router.mjs and docs/NUWA_ROUTER.md document provider scopes and defaults; do not enable new data processors automatically. Classify school tasks and age-appropriate policy separately from provider selection.
- docs/ACCOUNT_SYNC_PHASE2.md notes that live two-device checks are still required.

## Validation gates before integration
1. Run current baseline regressions on a fresh checkout and preserve all passing checks.
2. Verify existing student account login, existing university records, logout/switch-account isolation and two-device sync in an authorized test environment.
3. Add tests for legacy account compatibility, disabled school feature, school profile and curriculum IDs, curriculum publication/versioning, and student/admin access separation. Test cross-account access and attempted privilege escalation. Guardian linking and revocation tests belong to a later, separately approved phase.
4. Pilot one reviewed sample math lesson with a versioned concept graph, answered diagnostic and independent mastery checks; verify equivalent expressions and incorrect-domain cases.
5. Verify tutoring remains within a student's curriculum when appropriate, labels missing reference support and safely handles wrong or out-of-range answers; synthetic content first.
6. Validate media/rendering and mobile layout; no changes to existing university pages or production configuration until tests pass.
7. Review provider privacy/retention, child safety and data minimization before real student trials. Set request/usage limits, measure latency and cost, and test fallback using synthetic data.
8. Staging deployment only after explicit integration review; no direct production deployment from this branch.

## Next checkpoint
Implemented the isolated school-preview/ student dashboard, pilot profile type/schema, synthetic versioned curriculum, diagnostic, practice, recommendation and 11 passing core/simulated-DOM checks. This is not included in the public asset allowlist or connected to Firebase/Nuwa. Chromium executable missing locally, so the real browser suite remains pending. Next: authorized math content, student-only server authorization and scoped persistent progress; verify desktop/mobile and full existing regression suite before Staging integration. No guardian implementation, fees, subscriptions, or live learner data in this checkpoint.

## Student account checkpoint
The school preview now has an opt-in Staging-only account mode, limited to one explicitly authorized verified Firebase test UID. Existing authentication is reused; a separate per-student durable-object name and SQLite state isolate enrollment and answers. No guardian or subscription implementation, no new Firestore collection/rule, no provider call, and no live account data. The backend validates curriculum version, assessment/question/choice identifiers, derives progress and recommendations itself, and rejects attempts to supply another UID, forge scores or overwrite confirmed answers. Auth changes clear the displayed account state. Client responses are checked against the current authenticated user.

The feature is disabled unless explicitly configured for Staging and never activates in the production build; the offline synthetic preview remains available for local testing. See school-preview/README.md. 26 isolated unit, SQLite-adapter, configuration and simulated UI checks pass; the existing whole-project regression suite, full bundler, live Firebase sign-in, actual durable-object persistence, cross-device and browser tests remain required before enabling even the pilot. No deployment was performed.

## Textbook outline checkpoint
Received both user-supplied Syrian Ministry of Education grade-12 scientific mathematics volumes (2025–2026 as printed on their copyright pages). The first PDF has 232 pages, the second 196. Their visually inspected contents pages (3–5 of each) list seven units each and 63 instructional section starts (34 + 29). The sample first unit spans printed pages 6–18 of part 1; lesson starts 7 and 12, exercises start 15. Direct text extraction of representative pages returned predominantly page numbers, so mathematics and layout require visual review and validation rather than blind OCR. PDF page counts and representative pages were checked; full page-by-page content audit remains pending.

Added a versioned outline catalog and linked it to student-only subject navigation, with all lessons marked pending. File references are titles and printed page starts only. The PDFs remain private in the user's library; no scans or textbook body/official exercises are committed, no content is sent to providers, and no book permissions are assumed. Existing synthetic curriculum identifiers and scoring remain unchanged. 28 isolated tests pass; real browser, full build, and live Staging account/persistence checks remain pending. Next: original draft of the first unit (sequence definitions/indexing, explicit vs recurrence, monotonicity and induction), reviewed math and feedback, then a controlled integration of tutor activities. Guardian work remains deferred.

## Teacher guides and examination references checkpoint

Received five additional user-provided PDFs. All have a distribution-service wrapper as PDF page 1. Page locators below are physical PDF pages (not printed textbook pages). Visual inspection of all 14 guide chapter-opening pages, the first unit's learning objectives and sample worked solution, the examination headings and all six pages of the 2026 scoring table establishes the following reference inventory. No external authenticity or publication permission has been verified; full mathematical/content and edition alignment review is still required.

| Reference | PDF pages | Role / verified coverage |
| --- | ---: | --- |
| Mathematics teacher guide, part 1 | 293 | Seven unit openers at 2, 22, 74, 118, 160, 222, 264; match textbook part 1 unit order. Worked solutions and unit objectives. Integration is present. |
| Mathematics teacher guide, part 2 | 211 | Seven unit openers at 2, 42, 80, 104, 128, 152, 176; match textbook part 2 unit order. |
| 2026 general scientific examination | 9 | Questions at 2–3 (reformatted copy); detailed scanned marking tables at 4–9, bearing Ministry attribution and ending with the marking-scheme conclusion. Strongest supplied assessment reference, subject to verification before official claims. |
| 2026 Suwayda exceptional sitting | 8 | Questions at 2–3; pages 4–8 are teacher-authored worked answers, not an identified official marking scheme. |
| 2025 general scientific examination with solutions | 6 | Questions at 2–4; handwritten teacher-authored worked answers at 5–6. Historical MCQ practice, not a current grading scheme. |

Both guide volumes match all 14 textbook units by title/order; this does not confirm equal pagination, identical edition or every exercise. Follow the 2025–2026 student textbooks for syllabus scope and use guides to cross-check methods, goals and explanations. Visually verify mathematical notation; do not treat poorly extracted PDF text or OCR as trusted mathematics. Track these references privately without publishing the uploaded books, scans, question text, teacher answers or marking tables; authorization for any republishing remains separate.

### Observed examination layouts (not predictions of future exams)

- General 2026 and Suwayda 2026: 600 marks in 210 minutes. 10 MCQs × 10 = 100; 3 short written questions × 40 = 120; 3 exercises × 60 = 180; 2 extended problems × 100 = 200. Support formula work, multi-part solutions, written proof, tables and diagrams alongside MCQ.
- General 2025: 600 marks in 150 minutes; 30 MCQs × 20. Keep as a separate historical exam profile; never use its all-MCQ format as a default for the supplied 2026 curriculum.
- The supplied 2026 general marking table explicitly differentiates intermediate steps, method, application, result, and, where applicable, alternative solution methods and stated deductions. Scope these rules to individual questions; do not infer universal deductions or an official score from unrelated teacher solutions. Before a scoring profile is labeled official, independently verify the source and review the transcribed rubric against the matching question and total.

### Student tutoring and assessment implementation order

1. First real unit: sequences and induction. Use both first-unit objectives and current textbook scope. Build reviewable original lesson content for arithmetic/geometric sequence properties, explicit and recursive definitions/indexing, common differences/ratios and monotonicity methods; then induction (base case, hypothesis, inductive step, conclusion). Use stable concept IDs linked to existing outline; distinguish later sequence convergence and summation where applicable. Prerequisites, worked examples, progressively faded hints, independent practice, error explanations and a mastery check per concept.
2. Design question records with concept, prompt, target form, admissible domains/assumptions, expected answer, rubric steps and maximum marks, alternative valid routes, explicit deduction/partial-credit dependencies, source locator, review version/status. Store student reasoning attempts independently of marks. Verify equivalent forms and valid alternative mathematical arguments; distinguish an incorrect answer from a correct answer without supporting steps.
3. Build a deterministic marks ledger with nonnegative capped totals, no duplicated credit, evidence per awarded criterion, and explicit needs-review status when the parser/model cannot assess mathematical reasoning. Nuwa may explain or propose criterion evaluations but must not silently decide a definitive official grade, invent a required method, or penalize an alternative valid proof. Test correct, incomplete, contradictory, alternative-method and ambiguous answers. Pilot with original reviewed problems and clearly labeled internal scoring before relying on verified official rubric.
4. Add targeted training, lesson mastery and adaptive next steps; then the 2026-style timed practice exam and separate historical 2025 mode. Revisit handwriting/photo ingestion only after the structured-input grader is stable, with explicit uncertainty rather than guessed symbols.
5. One-unit validation by a qualified mathematics reviewer, including a student attempt from scratch and benchmark marking against human judgments, precedes all-unit rollout. Guardian functionality, subscriptions, university data changes and production deployment remain out of scope.

This checkpoint records reference inspection and implementation design only; it does not activate content, copy official questions, change scoring code or deploy anything.

## First original unit draft checkpoint
Visually inspected student textbook part 1 pages 6–18 (the entire first unit), then wrote an original review draft mapped to its two lesson IDs. Seven concepts with worked examples, formula blocks and 22 original multiple-choice questions cover sequence indexing/recursive definitions, arithmetic/geometric properties and sums, monotonicity by difference/positive ratio/associated function, mathematical induction, divisibility and recurrence bounds. The draft is accessible from the existing school-only dashboard, subject index, and plan. Other units remain outline-only. Supported concept practice provides a hint and feedback, and differentiates correct first responses without hints from hinted ones; hints persist when revisiting an item. Explicit arithmetic and selected numeric answers were checked programmatically; a teacher's full content and pedagogy review remains required. No exam questions, teacher guide passages, scanned PDFs, or externally hosted assets were added.

The draft has its own in-memory attempt ledger, cleared at refresh or account change. It neither writes to the account server nor changes existing diagnostic, scoring or curriculum authorization. Results are labeled first practice evidence, not mastery or official exam marks. No Nuwa provider request, open mathematical proof grading or live student use is enabled. 32 isolated automated checks pass. Attempted three actual Chromium browser tests including desktop/mobile first-unit flow; all failed at browser launch because the installed wrapper points to a missing binary, before any page assertions. Full build, actual desktop/mobile visual validation and live test account integration remain pending. The current university app, main and Staging branches are unchanged. Next: qualified teacher review, structured calculation/proof grading with an explicitly internal rubric, then controlled Staging validation.
