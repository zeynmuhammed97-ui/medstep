# MedStep school student preview

Student-only prototype. All guardian pages, accounts, linking, reports and subscriptions are deferred. The existing university app stays in place.

## Offline demo
The standalone RTL page provides a dashboard, original synthetic math lessons, four-question diagnostic, separate practice and a prerequisite-aware recommendation. The content is not a reviewed official curriculum. No account connection, model call, storage or network transmission in this mode; refresh resets the sample.

From repository root, run `python3 -m http.server 8765 --bind 127.0.0.1`, then open `http://127.0.0.1:8765/school-preview/`.

## Curriculum reference catalog
The supplied Syrian scientific-grade-12 math textbook set is dated 2025–2026 (two parts, 232 and 196 PDF pages). The separately versioned outline contains 14 units and 63 lesson start references, checked against the visible contents pages 3–5 of both volumes; same-page starts are preserved. The Subjects view shows book/unit/lesson navigation and marks lessons outside the first draft unit as pending. No actual book pages, scans, copied explanations, or official exercises are bundled or sent to an AI provider. Sample diagnostic and account progress still use the separate original synthetic curriculum. Before publishing any textbook extracts, verify reuse rights; develop original lessons and exercises against the reference, with review and versioning.

## Optional account pilot (not activated)
The staging build can bundle this page with the existing Firebase authentication only when the staging library is enabled and the private staging settings explicitly contain `schoolPreview: { enabled: true, testerUid: "<verified-test-uid>" }`. The UID belongs in private deployment configuration only. The build emits server-only flags; production rejects this option and the public release allowlist remains unchanged by default. The endpoint also verifies the exact approved Staging origin, verified Firebase identity and the designated UID. The server uses a separate durable-object instance keyed by verified UID; enrollment and confirmed answers persist, score/next lesson are derived server-side, and duplicate answer retries are idempotent. Account changes clear the UI, and failed saves are not displayed as confirmed. No Firestore rules are relaxed.

## Tests
- `node --test school-preview/*.test.mjs school-preview/server/*.test.mjs auth-preview/school-preview-settings.test.mjs`: 32 passing checks at this checkpoint (core, simulated UI, account client, SQLite adapter, authorization and configuration).
- With local server running and Playwright/Chromium installed: `node --test school-preview/browser.test.cjs`. Optional `CHROMIUM_PATH` and `SCHOOL_PREVIEW_URL`. Three browser tests (including draft lesson and hint flow at desktop/mobile sizes) were attempted; Chromium executable is missing behind the system wrapper, so none ran and visual checks remain pending.
- Full staging build and existing regressions, actual Firebase account and Durable Object integration, two-device synchronization and live boundary checks must pass before pilot activation. No live deployment or actual account testing performed.

## Next
Review the first sequence and induction unit with a mathematics teacher; implement structured written-answer grading and tutor sessions separately; test the real staging integration using one authorized test account and avoid live learners until safeguards are verified. Implement tutor sessions using the existing Nuwa provider interface only after safety and regression reviews. No automatic activation or production deployment.

## First-unit draft
Both catalog lessons are now navigable from home, subject index and study plan. Seven short concept lessons with original explanations, worked examples, formulas and 22 original multiple-choice items cover explicit/recursive sequences, arithmetic/geometric sequences and sums, monotonicity, the induction principle, divisibility, and recurrence bounds. The written textbook unit was visually inspected (pp. 6–18). This is a teaching draft, not a reviewed complete or officially approved lesson. Hints remain marked even when revisiting a concept. Each first response is counted separately from independently correct responses; previously answered items cannot be overwritten. Results stay in the current session, reset after refresh/account switch, and never affect the synthetic server ledger or its recommendation. No AI calls, no written proof grading, no official mark calculation. No uploaded PDFs or official exercises are included. No live deployment.
