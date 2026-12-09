# Nuwa Stability Audit — 2026-12-10

## Scope
This audit branch is isolated from `main`. No Cloudflare deployment is performed by this work.

## Confirmed findings from source inspection

### Conversation persistence
- `medStepAIConversation` is initialized as an in-memory array.
- `medStepAIConversationsByLecture` is an in-memory object.
- Selecting a lecture switches between those in-memory arrays.
- The only related persistent preference found is `medstep_ai_selected_lectures` in localStorage.
- There is no conversation store in `medstep-ai-engine.js` (which currently has the `lecture_sources` store and DB_VERSION 2).
- Therefore closing/reloading the page can discard chat history. This is a confirmed code-level defect.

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
- `app.js` query version was still `20261209-nuwa-ivory1`.
- The app script cache version is advanced on this branch to avoid serving a stale script during subsequent testing.

## Phase 1 safety actions
- Created isolated branch `audit/nuwa-stability-20261210`; `main` remains untouched.
- Advanced only the `app.js` cache-busting token in `index.html`.
- No application logic, CSS appearance, Worker configuration, secrets, or deployment settings changed.

## Implementation order
1. Persist conversations locally with schema versioning, per-lecture keys, bounded history, safe write handling, migration from in-memory state, and explicit new/delete conversation actions.
2. Replace regex-only task routing with a normalized task-intent object and deterministic handlers; add explicit multi-task tracking.
3. Implement full-lecture summarization in chunks with ordered synthesis, source coverage checks, and honest partial-result reporting. Never silently truncate.
4. Instrument retrieval/indexing/Worker/render durations; add request IDs, timeout/retry behavior, and stale-request protection.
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
