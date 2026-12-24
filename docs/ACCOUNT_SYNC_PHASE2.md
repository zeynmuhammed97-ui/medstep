# Phase 2: Account and sync staging candidate

- Base: production main 5f80f126; staging branch was 45 commits behind, an ancestor.
- Firebase local persistence across restarts is consistent in all account entry points; explicit logout remains available.
- Existing verified-account collection isolation and PDF queue remain unchanged.
- Completed focus sessions now live under students/{uid}/studyPlans/focus-session-{id}; per-session immutable ID prevents double counting. Running timer and focus settings are isolated per UID on the device. Account-linked planner records update in the same transaction.
- Reader annotation field updates are stored under students/{uid}/studyPlans/reader-{lectureId}; JSON serialization avoids Firestore nested-array restrictions. Annotations may be pending while offline or paused; account changes stop writes. Drawings, boxes, bookmarks and highlights merge by identity; scalar page and undo history use last committed values. Size limit 800 KiB.
- Existing old guest timer and history are not automatically attributed to a signed-in user; their ownership cannot be verified.
- Nuwa conversation store remains device-local, scoped by verified UID. Cross-device chat sync requires a separate conflict-aware migration.
- Unit/Worker checks can run without live account credentials; Firebase two-device and actual staging verification are still required before production.
