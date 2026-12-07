/* MedStep Doctor Motion State Controller
 * State coordination only: this file does not animate artwork or create a blink loop.
 * The original guide's startBlinking() remains the sole blink scheduler.
 */
(function (window, document) {
  "use strict";

  if (window.MedStepDoctor) return;

  const VALID_CONTEXTS = new Set(["idle", "thinking", "explaining"]);
  const VALID_FEEDBACK = new Set(["success", "retry"]);
  const DEFAULT_FEEDBACK_MS = 1100;
  const MIN_FEEDBACK_MS = 400;
  const MAX_FEEDBACK_MS = 2500;

  let contextState = "idle";
  let feedbackState = null;
  let feedbackTimer = 0;
  let feedbackDeadline = 0;
  let feedbackRemaining = 0;
  let destroyed = false;

  const root = () => document.getElementById("medstepSiteGuide");
  const mascot = () => document.getElementById("medstepGuideToggle");

  function effectiveState() {
    return feedbackState || contextState;
  }

  function publish(source) {
    const state = effectiveState();
    const guide = root();
    const toggle = mascot();

    if (guide) guide.dataset.mascotState = state;
    if (toggle) toggle.dataset.mascotState = state;

    let event;
    try {
      event = new CustomEvent("medstep:doctor-statechange", {
        detail: { state, context: contextState, feedback: feedbackState, source }
      });
    } catch (_) {
      return;
    }
    document.dispatchEvent(event);
  }

  function clearFeedbackTimer() {
    if (feedbackTimer) window.clearTimeout(feedbackTimer);
    feedbackTimer = 0;
    feedbackDeadline = 0;
  }

  function finishFeedback() {
    clearFeedbackTimer();
    feedbackRemaining = 0;
    if (!feedbackState) return;
    feedbackState = null;
    publish("feedback-expired");
  }

  function scheduleFeedbackExpiry(delay) {
    clearFeedbackTimer();
    if (!feedbackState || document.hidden || destroyed) return;
    const safeDelay = Math.max(0, delay);
    feedbackRemaining = safeDelay;
    feedbackDeadline = Date.now() + safeDelay;
    feedbackTimer = window.setTimeout(finishFeedback, safeDelay);
  }

  function onVisibilityChange() {
    if (document.hidden) {
      if (feedbackTimer) {
        feedbackRemaining = Math.max(0, feedbackDeadline - Date.now());
        clearFeedbackTimer();
      }
      return;
    }
    if (feedbackState) {
      if (feedbackRemaining <= 0) finishFeedback();
      else scheduleFeedbackExpiry(feedbackRemaining);
    }
  }

  function setContext(state) {
    if (destroyed || !VALID_CONTEXTS.has(state)) return false;
    contextState = state;
    publish("context");
    return true;
  }

  function playFeedback(state, duration) {
    if (destroyed || !VALID_FEEDBACK.has(state)) return false;
    const requested = Number.isFinite(duration) ? duration : DEFAULT_FEEDBACK_MS;
    const safeDuration = Math.min(MAX_FEEDBACK_MS, Math.max(MIN_FEEDBACK_MS, requested));
    feedbackState = state;
    feedbackRemaining = safeDuration;
    publish("feedback");
    scheduleFeedbackExpiry(safeDuration);
    return true;
  }

  function resetFeedback() {
    if (destroyed) return false;
    clearFeedbackTimer();
    feedbackRemaining = 0;
    feedbackState = null;
    publish("feedback-reset");
    return true;
  }

  function getState() {
    return {
      state: effectiveState(),
      context: contextState,
      feedback: feedbackState
    };
  }

  function destroy() {
    if (destroyed) return;
    clearFeedbackTimer();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    const guide = root();
    const toggle = mascot();
    if (guide) delete guide.dataset.mascotState;
    if (toggle) delete toggle.dataset.mascotState;
    destroyed = true;
    if (window.MedStepDoctor === api) {
      try { delete window.MedStepDoctor; } catch (_) { window.MedStepDoctor = undefined; }
    }
  }

  const api = Object.freeze({
    setContext,
    playFeedback,
    resetFeedback,
    getState,
    destroy
  });

  document.addEventListener("visibilitychange", onVisibilityChange);
  window.MedStepDoctor = api;
  publish("init");
})(window, document);
