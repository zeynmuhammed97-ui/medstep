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
