# MedStep school pilot: private Staging release runbook

This is **not an activation or deployment**. The school experiment remains opt-in;
the university app, production, library, Firebase rules, guardians and billing
are not being changed. Use an adult-controlled new test account with a verified email,
not the library publisher and not a real learner.

## When the owner is ready

1. Create the dedicated account at the existing MedStep Staging site and verify its
   email. Obtain its Firebase Authentication UID from the **Staging** Firebase
   project. Put the UID in the private execution environment, not a committed file,
   public URL or browser bundle. Never request passwords or ID tokens in chat.
2. Use the tested school commit and the existing Staging deployment environment.
   Run the full `School pilot preflight (no deployment)` suite; it must succeed.
   Prepare the same locked document/OCR dependencies and SHA-256 checked language
   models as the established Staging deployment. Run the existing document-assets
   tests. Reuse the existing Staging config and Cloudflare script-write credentials;
   no additional provider or permissions.
3. Set `MEDSTEP_STAGING_CONFIG` (existing private config), `MEDSTEP_SCHOOL_TEST_UID`
   (new private UID), and `MEDSTEP_DOCUMENT_DEPS` (existing pinned assets).
   Execute `node scripts/school-pilot-release.mjs --enable --prepare-only` to
   validate the real build without contacting the deployment API. The generated
   release uses temporary files, which are removed afterward.
4. Only after owner approval and a still-green preflight, set
   `MEDSTEP_SCHOOL_DEPLOY_CONFIRM=medstep-staging:enable` in the release job and
   execute `node scripts/school-pilot-release.mjs --enable`. Open
   `https://medstep-staging.zeynmuhammed97.workers.dev/school-original-preview/`
   with the approved verified account. The test UID is never part of served assets.
   The first activation intentionally leaves open-ended model generation disabled.
5. If the owner explicitly approves model testing and its existing quota/possible
   usage, additionally use `--open-math-ai`. Each eligible question still requires
   learner consent before sending text to the existing Cloudflare model; generated
   prose is not saved to shared memory. No model call is made by the release script.

## Open-math reliability (private tester only)

- The internal safeguard is 120 external question attempts per UTC day and
  2.5 seconds between starts; local explanations, graphs, verified calculations
  and practice are not counted. Existing daily counts are retained on deploy.
- The existing Workers AI models share the actual account-level neuron allowance.
  A daily neuron exhaustion skips both models until the next UTC day; transient
  model overload pauses only that model, allowing the configured alternate.
  The existing optional Groq fallback is not expanded beyond 16 attempts/day.
  No plan upgrade, new provider, key, or paid subscription is implied.
- The account was checked on Workers Free on 2026-12-31. Recheck the plan and
  account-wide usage before expanding to public students or changing the cap;
  this single-tester ceiling is not a production capacity guarantee.
- The two internal limits, provider outage, and network failures have separate
  error messages. Only fixed provider names, counters and cooldown timestamps
  are stored; no student prompt or draft is written by this mechanism.

## Real acceptance checks (pending)

- With no session or an unauthorized verified account, school APIs reject requests;
  the original UI frame does not mount through the normal gate. Public shell and
  synthetic curriculum assets contain no personal data.
- Confirm school frame is visually the university design on desktop and mobile;
  mascot opens original chat; navigation, themes, planner, cards, tests and focus
  operate in the isolated session. Verify university records are unchanged.
- Ask "شو يعني المتتالية الحسابية؟" then "ما فهمت" and "عطيني مثال".
  Verify the explanation and follow-up context; no actual model is needed.
- Ask "احسب نهاية (x^2-4)/(x-2) عند x=2". Confirm result 4 and successful central
  save/retrieval. Ask again with Arabic digits and alternate phrasing; from a fresh
  session on the other device, verify a central cache hit and same result. Record
  actual elapsed times, not synthetic timings. Test invalid data and unsupported
  mathematical notation; never claim a guessed answer is verified.
- If the separately approved model is enabled, decline the consent dialog, verify
  no request, then approve a new unsupported question, check mathematical quality,
  response time, quota, and draft label. Confirm the draft did not populate shared
  verified memory. No personal information or actual child accounts in the test.
- Reopen/sign out or switch accounts mid-request; verify no leak into a different
  frame and no change to personal university records.

## Stop the pilot

If there is a regression, use the same approved Staging-only release environment
and pinned document assets, run `node scripts/school-pilot-release.mjs --disable
--prepare-only`, then explicitly set
`MEDSTEP_SCHOOL_DEPLOY_CONFIRM=medstep-staging:disable` and run
`node scripts/school-pilot-release.mjs --disable`. This builds without the school
assets and explicitly disables all school feature vars, even if Wrangler keeps
unrelated existing vars. It does not delete SQLite records or alter university data.
Verify both school routes and school APIs are no longer available and the
university site still works. For serious unrelated regressions, use the normal
Staging rollback process and verify the school flags are disabled.
