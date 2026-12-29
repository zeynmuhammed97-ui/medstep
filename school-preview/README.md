# MedStep school student preview

Student-only prototype. All guardian pages, accounts, linking, reports and subscriptions are deferred. The existing university app stays in place.

## Offline demo
The standalone RTL page provides a dashboard, original synthetic math lessons, four-question diagnostic, separate practice and a prerequisite-aware recommendation. The content is not a reviewed official curriculum. No account connection, model call, storage or network transmission in this mode; refresh resets the sample.

From repository root, run `python3 -m http.server 8765 --bind 127.0.0.1`, then open `http://127.0.0.1:8765/school-preview/`.

## Optional account pilot (not activated)
The staging build can bundle this page with the existing Firebase authentication only when the staging library is enabled and the private staging settings explicitly contain `schoolPreview: { enabled: true, testerUid: "<verified-test-uid>" }`. The UID belongs in private deployment configuration only. The build emits server-only flags; production rejects this option and the public release allowlist remains unchanged by default. The endpoint also verifies the exact approved Staging origin, verified Firebase identity and the designated UID. The server uses a separate durable-object instance keyed by verified UID; enrollment and confirmed answers persist, score/next lesson are derived server-side, and duplicate answer retries are idempotent. Account changes clear the UI, and failed saves are not displayed as confirmed. No Firestore rules are relaxed.

## Tests
- `node --test school-preview/*.test.mjs school-preview/server/*.test.mjs auth-preview/school-preview-settings.test.mjs`: 26 passing checks at this checkpoint (core, simulated UI, account client, SQLite adapter, authorization and configuration).
- With local server running and Playwright/Chromium installed: `node --test school-preview/browser.test.cjs`. Optional `CHROMIUM_PATH` and `SCHOOL_PREVIEW_URL`. Chromium was missing locally; desktop/mobile visual checks remain pending.
- Full staging build and existing regressions, actual Firebase account and Durable Object integration, two-device synchronization and live boundary checks must pass before pilot activation. No live deployment or actual account testing performed.

## Next
Review authorized math curriculum; test the real staging integration using one authorized test account and avoid live learners until safeguards are verified. Implement tutor sessions using the existing Nuwa provider interface only after safety and regression reviews. No automatic activation or production deployment.
