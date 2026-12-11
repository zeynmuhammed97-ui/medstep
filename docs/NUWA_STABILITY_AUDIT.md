# Nuwa Stability Audit — 2026-12-10

## Scope
This audit branch is isolated from `main`. No Cloudflare deployment is performed by this work.

## Confirmed findings from source inspection

### Conversation persistence
- `medStepAIConversation` is initialized as an in-memory array.
- `medStepAIConversationsByLecture` is an in-memory object.
- Selecting a lecture switches between those in-memory arrays.
- The only related persistent preference found is `medstep_ai_selected_lectures` in localStorage.
- The original implementation had no conversation store, so closing/reloading discarded chat history. This was confirmed and has now been addressed on the audit branch.

### Task routing and summary
- Task routing is based on `medStepAIClassifyRequest` regular expressions.
- Whole-summary detection uses a separate regular expression (`wantsFullSummary`) with a narrower set of phrases than the classifier.
- Whole-lecture context is capped at 10,500 characters and each source is sliced to a per-lecture budget. Longer lecture content can be silently truncated before it reaches the assistant.
- The assistant request sends a single context payload; there is no visible multi-part summary orchestration in this path.
- A selected lecture with no usable context returns a reindex message instead of answering from unsupported general knowledge; preserve this safety behavior.

### Request lifecycle and latency
- The current request pipeline performs lecture status checks and possible automatic indexing before the assistant fetch.
- It then sends one POST request to the assistant Worker.
- The UI exposes a general thinking label, but the pipeline does not expose measured durations for retrieval, indexing, network wait, and rendering.
- There is a lecture-switch guard after some awaits; request ownership/cancellation should be reviewed to prevent stale responses and confusing disabled/loading state.

### Styling
- `style.css` contains 3,746 parsed CSS rules.
- 208 rules target Nuwa/chat-related selectors.
- Multiple selectors are redefined repeatedly; for example assistant bubble (9), excerpt heading (9), bullet row (8 or more related rules), and strong text (6).
- Conflicting rules include white backgrounds on assistant bubbles, excerpt headings/bullets, and highlighted strong text. Later overrides also alternate between transparent and tinted surfaces. This is a confirmed cascade-maintenance problem and a strong explanation for persistent white patches.
- Do not add another broad override. Consolidate the Nuwa styles into one authoritative section after mapping selectors and theme variables.

### Asset versions
- `style.css` query version is `20261210-nuwa-white-fix1`.
- `app.js` now uses `20261210-stability-audit1` and `medstep-ai-engine.js` uses `20261210-chat-store1` on this branch.

## Conversation persistence implementation — committed on audit branch

- Increased IndexedDB schema version from 2 to 3 without deleting or recreating existing stores.
- Added the `chat_conversations` object store keyed by conversation ID.
- Added save, restore, and delete APIs to `MedStepAIEngine`; each record keeps a bounded latest-30-message history and only the supported message metadata needed by the chat renderer.
- Added per-conversation serialized write queues in `app.js` to prevent overlapping saves from overwriting newer snapshots.
- Added per-lecture conversation restore and a load token so a late IndexedDB read cannot replace a different active thread.
- Wired persistence to user-message submission, assistant replies, next-result insertion, conversation close, lecture changes, and source-selection changes.
- Fixed assistant opening so a previously selected single lecture opens its own saved thread instead of merely changing the active conversation ID.
- Updated the engine asset cache token.

### Validation performed
- Parsed both modified JavaScript files with the JavaScript runtime: syntax OK.
- Confirmed the DB version, store creation, exported APIs, and both cache tokens by source checks.
- Browser interaction tests (refresh restoration, lecture A/B isolation, and multi-tab upgrade behavior) have not yet been run. Do not treat these as visually or operationally verified until tested in a browser.

## Task routing and full-summary implementation — committed on audit branch

- Added a shared task-intent classifier in the assistant Worker for summary, explanation, comparison, extraction, organization, question generation, rewriting, and translation.
- The normalized request now carries an ordered task list and a scope (whole lecture, selected text, or ordinary request); the Worker prompt explicitly tells the model to perform every requested task.
- The browser classifier uses the same task categories. Local deterministic organization only intercepts a single-task organization request, so mixed requests continue to the assistant instead of silently dropping the other tasks.
- Whole-lecture summaries now read every indexed page and split the source into ordered chunks (about 8,500 characters each). Each chunk is processed, then intermediate notes are hierarchically merged before the final answer is generated.
- Removed the former 10,500-character whole-summary truncation path. No full-summary source is sliced to fit one request.
- If a chunk fails or a page has no extracted text, the answer explicitly reports the affected pages and is marked partial rather than presented as complete.
- Targeted paragraph/section summaries continue through retrieval instead of triggering a whole-lecture summary.

### Validation performed
- Worker regression workflow completed successfully (run #49).
- JavaScript syntax checks passed for the modified browser app, local AI engine, and Worker router.
- Executed the actual page-chunking helper against a multi-page sample containing a long page: all pages were represented, chunk order was retained, and chunks stayed within the configured limit.
- Live browser/Workers AI end-to-end timing has not yet been tested. The chunked route makes multiple model requests for long lectures; request timing and controlled concurrency are the next optimization step.

## Request lifecycle and UI stability — committed on audit branch

- Added a request owner ID and AbortController so changing the selected lecture or source set cancels the previous assistant request.
- Added a 45-second timeout and one bounded retry for timeout/network/temporary server errors (429/5xx).
- Added request timing diagnostics for retrieval, indexing, Worker wait, persistence, rendering, model-call count, and total duration.
- Summary chunk work uses bounded concurrency (two chunks at a time) while preserving source order; stale or cancelled work cannot append a reply to the newly selected conversation.
- Fixed a restore race: if a student sends a message while IndexedDB is restoring a conversation, the restored history is merged with the live messages rather than overwriting them.
- Fixed first-open restoration for the general conversation. Previously, selecting the already-active empty ID returned before querying IndexedDB.
- Added timestamps to assistant messages so persisted and in-flight entries can be deduplicated reliably.

## Nuwa visual cleanup — committed on audit branch

- Removed the conflicting tail of repeated assistant-answer CSS overrides (369 lines).
- Replaced it with one theme-aware section for assistant text, bullet rows, headings, emphasis, and source picker surfaces.
- Kept the separate composer, suggestion, fullscreen, and close-button refinements intact.
- Updated the stylesheet cache token to 20261210-nuwa-theme-clean1.

### Additional validation
- Refined summary scope detection: a bare request to summarize a lecture triggers a full-lecture pass; a named topic, term, chapter, paragraph, or a lecture subsection such as "المحاضرة عن النزف" stays on targeted retrieval and no longer pulls the entire lecture by default.
- Added Worker regression cases for bare lecture summaries versus targeted topics. The updated pull-request workflow run is tracked separately after the latest commit.
- Executed the real browser-side classifier against six Arabic requests and confirmed browser/Worker scope agreement for lecture-wide, targeted, and ordinary-topic requests.
- Executed the real chunked-summary orchestration with six generated chunks, checking complete and simulated partial processing; missing extracted pages are reported explicitly in the returned answer.

- Browser app and IndexedDB engine pass JavaScript syntax checks.
- Stylesheet braces are balanced (3,877 opening and 3,877 closing braces).
- The old conflicting CSS tail is absent and the new canonical theme-aware section is present.
- Simulated a temporary HTTP 503 followed by success against the actual assistant-fetch helper: the bounded retry succeeded on the second call.
- A real browser reload/IndexedDB persistence test and visual checks across light/dark themes are still pending; these require a browser session and should not be claimed as completed.

## Phase 1 safety actions
- Created isolated branch `audit/nuwa-stability-20261210`; `main` remains untouched.
- Added local IndexedDB conversation persistence and assistant thread switching on this branch.
- Advanced the app and AI-engine cache-busting tokens in `index.html`.
- No Cloudflare Worker configuration, secrets, deployment settings, or live deployment were changed.

## Implementation order
1. Conversation persistence is implemented on the audit branch; continue regression checks for restore and lecture isolation.
2. Task-intent routing and multi-task prompt guidance are implemented on the audit branch.
3. Chunked full-lecture summarization and explicit coverage reporting are implemented on the audit branch.
4. Instrument retrieval/indexing/Worker/render durations; add request IDs, timeout/retry behavior, controlled summary concurrency, and stale-request protection.
5. Consolidate Nuwa CSS, remove duplicate/conflicting declarations, and use theme variables consistently. Keep assistant bubble, content surfaces, inline emphasis, headings, and bullet styles separately defined.
6. Run regression tests and only then consider merging to `main`; Cloudflare deployment remains a separate explicit action.

## Acceptance tests
- Close and reopen Nuwa; the conversation is restored.
- Switch lecture A -> B -> A; each conversation remains isolated.
- Refresh the page while a conversation exists; saved messages remain.
- Short and long lecture summaries include all source sections or explicitly report what could not be processed.
- Requests for summarize, explain, compare, extract, organize, and multi-part tasks route to the intended handlers.
- A delayed response for a previously selected lecture cannot overwrite the active lecture's conversation.
- Arabic/English mixed answers, headings, bullets, and emphasis render without white patches in light and dark themes.
- No unrelated site feature regresses.

## Page-range retrieval and complete extraction audit — 2026-12-11

### Confirmed failure path
- The browser classified page references as a targeted request, but the retrieval path still used semantic top-k search. This could return a handful of highly ranked chunks from unrelated/early pages instead of the requested page interval.
- Whole-lecture extraction requests were not routed through the full-lecture chunk pipeline unless the task was a summary. A terminology-only extraction could therefore fall back to semantic retrieval.
- Single-task extraction did not use the compound-task chunk orchestration, so a long context could be reduced by the bounded request builder instead of being processed end-to-end.
- The browser and Worker task classifiers did not recognize some noun-form requests such as "المصطلحات والمعلومات المستخرجة" consistently.

### Implemented on the isolated audit branch
- Added Arabic page-range parsing for Western and Arabic-Indic digits, including phrases such as "من الصفحة 9 حتى الصفحة 36".
- Explicit page ranges now read the indexed lecture pages directly, bypass semantic top-k retrieval, validate the selected lecture and page bounds, and record pages with no extracted text.
- Whole-lecture extraction and other whole-lecture content tasks now load the full indexed page sequence and use chunked task execution. A single selected lecture is required to avoid silently combining unrelated sources.
- Long extraction requests run at most two independent model calls concurrently; merge order remains deterministic.
- Added page-aware UTF-8 chunking that repeats the page label when one page spans multiple chunks, so page provenance is not lost at chunk boundaries.
- The assistant prompt now asks the model to retain page references, and the chat UI displays the actual page coverage note. A requested range is no longer mislabeled as the entire lecture.
- Added indexed-page, empty-page, and per-page chunk-count metadata to the local lecture-content result.
- Corrected malformed regular expressions affecting scanned-page detection, numbered-list recognition, and numeric chunk ordering.
- Aligned browser and Worker extraction-intent recognition.
- Updated cache-busting tokens for the browser app and local AI engine.

### Regression coverage
- Page-range parsing covers Arabic wording, Arabic-Indic digits, shorthand ranges, and reversed intervals.
- Page-aware splitting verifies repeated page labels, source-character preservation, and the configured UTF-8 byte limit.
- Context assembly verifies numeric chunk ordering within a page.
- Browser application syntax and page-range/full-lecture routing checks are included in the Worker test suite.
- The test Worker deployment workflow targets only `medstep-quiz-test`. No production Worker configuration or production deployment was intentionally changed by this audit.
