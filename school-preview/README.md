# MedStep school student preview

Student-only prototype. Parent/guardian pages, accounts, linking, reports and subscriptions are deferred. Existing university app and live configurations are unchanged. The preview is intentionally excluded from the existing public release allowlist.

The standalone RTL page provides a dashboard, sample mathematics lessons, one diagnostic with four questions, independent practice, and a next-lesson recommendation that considers prerequisites. Curriculum and profile scope validation are isolated; the examples are original synthetic content, not a reviewed official curriculum. Sample answers and local results are not trusted server grades. No account connection, model call, storage, or data transmission. Refresh resets the sample.

## Run
From repository root, run `python3 -m http.server 8765 --bind 127.0.0.1`, then open `http://127.0.0.1:8765/school-preview/`.

## Tests
- `node --test school-preview/student-core.test.mjs school-preview/student-ui.test.mjs`: 11 passing checks at the development checkpoint (core and simulated DOM flow).
- With the local server running and Playwright/Chromium installed: `node --test school-preview/browser.test.cjs`. Optional `CHROMIUM_PATH` and `SCHOOL_PREVIEW_URL`. This browser suite is prepared but not verified here: the local Chromium executable was missing, so desktop/mobile visual checks remain pending.

## Next
Review an actual authorized math curriculum, implement the server-side student-only enrollment/authorization and scoped persistent data, and add real tutoring sessions via the existing Nuwa provider interface after safety and regression reviews. Do not enable school mode globally while checks remain pending.
