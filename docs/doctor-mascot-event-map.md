# MedStep Doctor Mascot — Verified Behavior & Event Map

Branch: `feature/doctor-mascot-hybrid`

This document records the current, source-verified integration map for the future hybrid mascot. It does not change runtime behavior. The original mascot remains untouched until the transparent layer assets pass the asset gate.

## 1. Contextual states from existing app views

The current `medstep-site-guide.js` already maps active `.app-view` elements to guide contexts:

| Existing view ID | Guide context | Future mascot state |
|---|---|---|
| `homeView` | `home` | `idle` |
| `lecturesView` | `lectures` | `explaining` |
| `cardsView` | `cards` | `explaining` |
| `quizzesView` | `quizzes` | `thinking` |
| `focusView` | `focus` | `thinking` |
| `plannerView` | `planner` | `explaining` |
| `statsView` | `stats` | `idle` |
| `settingsView` | `settings` | `idle` |

The guide already observes class changes on `.app-view` nodes and rerenders its content. Reuse this lifecycle rather than adding another page observer.

## 2. Verified quiz/review hooks in app.js

The following function names and behaviors were confirmed in the current development branch:

| Function | Verified behavior | Future state/event |
|---|---|---|
| `startFocusQuiz(quiz, source)` | Validates questions, initializes quiz state, opens overlay, renders first question, starts countdown | Set `thinking` |
| `selectFocusQuizAnswer(key)` | Stores selected option and rerenders; correctness is not confirmed yet | Keep `thinking` |
| `confirmFocusQuizAnswer()` | Marks current answer confirmed; selected option and correct option are available | `success` if correct, otherwise `retry` |
| `moveFocusQuiz(direction)` | Moves between questions when allowed and rerenders | `thinking` |
| `finishFocusQuiz()` | Stops timer, calculates final score, renders result summary | Brief `success` only if score is positive/full-score policy is agreed; otherwise `idle` |
| `closeFocusQuiz(askConfirm)` | Stops timer, hides overlay, resets quiz state | Return to view-derived state / `idle` |

Important: in exam mode, answer confirmation does not reveal correctness in the UI. The mascot must not reveal the answer either. For exam mode, keep `thinking` on confirmation and only use a result state after the quiz is finished.

The regular flashcard review flow was also inspected:

| Function | Verified behavior | Future state/event |
|---|---|---|
| `startReview()` | Opens review section, prepares due-card queue, initializes session, renders first card | `thinking` |
| `revealReviewAnswer()` | Reveals the current card answer | `explaining` |
| `rateCard(ratingValue)` | Applies FSRS rating, saves the updated card, advances the queue | `retry` for Again; restrained `thinking` for Hard; brief `success` for Good/Easy, then return to `thinking` |
| `renderReviewCard()` | Renders active card or completion screen when queue is empty | Keep current context; completion can play a short `success` |
| `endReview()` | Hides review section and clears session state | Return to view-derived state / `idle` |

Important: FSRS ratings are the learner's self-assessment of recall, not an independently verified answer key. Therefore, use a gentle feedback motion rather than presenting Good/Easy as a correctness judgment.

## 3. State priority and return rules

Use a single state coordinator with this priority:

1. A short-lived quiz feedback state (`success` or `retry`) while training feedback is visible.
2. Active quiz/review state (`thinking`).
3. Current page context (`explaining` on learning/planning views; otherwise `idle`).

Transient feedback must expire or be explicitly cleared, then return to the current page context. It must not permanently overwrite the page state.

## 4. Proposed event contract

When implementation begins, prefer a tiny optional interface guarded by feature availability:

- `MedStepDoctor.setContext(state)`
- `MedStepDoctor.playFeedback(state)`
- `MedStepDoctor.resetFeedback()`

Allowed state values: `idle`, `thinking`, `explaining`, `success`, `retry`.

The app should call the interface optionally (for example, `window.MedStepDoctor?.playFeedback?.("success")`) so the app remains fully functional if the rig is disabled or assets fail to load.

Do not add these calls until the visual rig exists and the state interface is implemented and tested. This avoids no-op hooks spreading through the main application and avoids coupling quiz logic to an unfinished animation.

## 5. Motion and accessibility rules

- The existing `startBlinking()` in `medstep-site-guide.js` is the only blink scheduler. Never start another one from the rig controller.
- The guide currently starts blinking once during its `init()` path. Preserve this lifecycle.
- Each animated element must have exactly one owner for its `transform`.
- State transitions should use short, restrained motions and settle back to context state.
- Respect `prefers-reduced-motion`; in reduced-motion mode use static poses and no continuous idle loop.
- Pause nonessential animation while `document.hidden` is true and avoid unnecessary animation frames when the mascot is not visible.
- Keep the existing guide panel, toggle, labels, action buttons, and their IDs unchanged.

## 6. Remaining source inspection before wiring

The key review and quiz hooks are now identified. Before wiring them, confirm whether the final review-session completion state should use the same positive gesture as a correct quiz answer or a distinct completion pose. No rating or quiz behavior should be changed as part of the mascot integration.

## 7. Isolated controller added

Added `medstep-doctor-motion.js` on this development branch. It is a state coordinator only; it does not move or redraw the mascot.

Available API:
- `MedStepDoctor.setContext("idle" | "thinking" | "explaining")`
- `MedStepDoctor.playFeedback("success" | "retry", optionalDurationMs)`
- `MedStepDoctor.resetFeedback()`
- `MedStepDoctor.getState()`
- `MedStepDoctor.destroy()`

Behavior:
- Feedback temporarily takes priority over the page/activity context, then returns to that context.
- Feedback duration defaults to 1100 ms and is clamped to 400–2500 ms.
- The feedback countdown pauses while the document is hidden and resumes when visible.
- The controller writes `data-mascot-state` to the existing guide root/toggle and emits `medstep:doctor-statechange` for a future visual rig.
- Initialization is idempotent; it does not add a blink scheduler and does not own any CSS transforms.

**Integration boundary:** the file is intentionally not referenced from `index.html` and no calls have been added to `app.js` or `medstep-site-guide.js` yet. This keeps the live site behavior unchanged until the transparent layer assets are inspected and the visual rig can consume these states.

## 8. Current implementation boundary

Completed now:
- Audited the current guide view mapping.
- Confirmed the existing blink scheduler and its initialization.
- Confirmed the quiz lifecycle hook names and training/exam distinction.
- Inspected the flashcard review reveal and FSRS rating functions.
- Documented the state priority and event contract.
- Added the isolated state controller on the development branch.

Not done yet:
- The controller is not loaded by the site and has not been exercised in the browser.
- No animation transforms or visual layer rig have been added.
- No image layers have been added.
- No changes to production `main`.

Reason: the original aligned transparent layers and reconstructed joint areas are prerequisites for safe, visible animation.