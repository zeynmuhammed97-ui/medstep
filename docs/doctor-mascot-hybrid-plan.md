# MedStep Doctor Mascot — Hybrid Implementation Plan

Status: preparation only. No production files or existing mascot behavior have been changed.

## Verified current integration points

- Repository: `zeynmuhammed97-ui/medstep`
- Development branch: `feature/doctor-mascot-hybrid`
- Existing mascot asset: `assets/doctor-peeking.png`
- Existing root: `#medstepSiteGuide`
- Existing toggle/button: `#medstepGuideToggle`
- Existing artwork wrapper: `.medstep-mascot-art`
- Existing image element: `.medstep-guide-mascot`
- Existing eyelid overlays: `.medstep-mascot-eyelid-left`, `.medstep-mascot-eyelid-right`
- Existing panel: `#medstepGuidePanel`
- Existing blink function: `startBlinking()` in `medstep-site-guide.js`
- Existing guide script already maps active app views (home, lectures, cards, quizzes, focus, planner, stats, settings) to guide content.
- The current CSS includes existing idle artwork animation, eyelid overlays, responsive sizing/positioning, and later override rules. New motion must not compete with the existing `transform` animation on the artwork wrapper.

## Safe implementation principles

1. Keep `main` and the deployed site untouched until the feature passes tests on this branch.
2. Keep `doctor-peeking.png` as the visual fallback and source-of-truth reference.
3. Do not add a second blink scheduler. Inspect and reuse the existing blink lifecycle; do not call `startBlinking()` from a new controller unless its initialization contract is deliberately changed and tested.
4. Avoid writing CSS `transform` from multiple owners. The future controller should own transforms for the individual rig groups; CSS should define defaults and variables.
5. Keep the existing guide IDs, open/close behavior, panel, and action buttons intact.
6. Respect `prefers-reduced-motion`, page visibility, and off-screen state. Avoid continuous animation work when not needed.
7. Do not set final pivot points or crop geometry until the aligned transparent PNG layers have been inspected.
8. Do not use generated/exploded-view previews as replacement assets.

## Proposed hybrid state model

- `idle`: subtle resting motion.
- `thinking`: slight head pose and gaze direction while waiting.
- `explaining`: restrained hand/arm gesture.
- `success`: short positive pose, then return to the previous/default state.
- `retry`: attentive, encouraging pose, then return to default.

State changes should be event-driven and should not replace the guide's existing text/action rendering.

## Integration points to inspect during implementation

- Guide view changes are already observed in `medstep-site-guide.js`; these can select contextual states without rewriting the guide.
- Quiz/review state transitions live in `app.js`. Identify the exact success, retry, question-start, and completion paths before attaching events.
- Prefer a small, namespaced public interface (for example, `window.MedStepDoctor.setState(name)`) only if needed; guard it so the app works when the rig assets are unavailable.

## Acceptance gates

### Asset gate
- Every layer is a true RGBA PNG with the agreed canvas size and matching coordinates.
- Recomposition matches the original image.
- Hidden joint regions are reconstructed; no gaps appear during small test rotations.
- The source image remains available as fallback.

### Rig gate
- Head, eyes/eyelids, arm, and hand have measured pivots.
- Child eye layers follow the head group without drift.
- The arm/hand hierarchy preserves joint overlap.
- No wall/post layer is invented unless the source artwork genuinely requires one.

### Behavior gate
- Only one blink scheduler is active.
- One motion controller owns each animated transform.
- State transitions are smooth and return to idle.
- Reduced-motion preference disables nonessential movement.
- No event listeners or animation frames are duplicated after reinitialization.

### Regression gate
- Guide opens/closes normally.
- Existing guide copy and action buttons still work.
- App navigation, lecture tools, cards, quizzes, and review remain functional.
- Mobile placement and clipping remain correct.
- The feature can be disabled to show the original image immediately.

## Current scope

Preparation and source audit only. No changes to `index.html`, `style.css`, `medstep-site-guide.js`, `app.js`, or the original image are authorized by this plan.