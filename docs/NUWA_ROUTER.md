# Nuwa staging routing

The existing providers remain in place. All new routes default off. Configure only server-side Worker bindings, never public assets or client configuration. Use a standard API secret named ZAI_API_KEY. Keep the account free of prepaid credit or automatic billing. Recheck prices and terms before enabling. Never log the key, prompts, responses or student IDs.

Use separate string flags set to true only after provider privacy, retention, region and usage terms are approved for each scope. General queries may also contain sensitive personal data.

- ZAI_GENERAL_ENABLED permits standalone questions without lecture context or history. Model glm-4.5-flash.
- ZAI_STUDY_ENABLED permits private study content, history, quizzes and audits. Model glm-4.7-flash. Deep summaries prefer the existing Groq analysis route. Audits try existing Cloudflare models first.
- ZAI_VISION_ENABLED permits page images and related context, including background OCR. Model glm-4.6v-flash.
- NUWA_METRICS enables content-free Worker logs for final study requests and direct Flash attempts. Token counts are reported when returned. Cooldowns are local to a Worker isolate and are not global quota tracking.

Smoke test with synthetic prompts in an isolated deployment first. Check X-MedStep-AI-Model and validation of malformed output. Disable flags to roll back. Removing the secret disables all direct routes.

On authenticated staging assistant/quiz responses, `X-MedStep-ZAI-Status` reports the routing scope and outcome (e.g. `general/accepted`, `general/flag-off`, `study/flag-off`, `general/http-429-1302`, `general/timeout`). No prompt, raw error message, or key value is included. The model header identifies the actual successful provider; a successful fallback does not prove the new provider worked.

Standalone direct Flash requests use a compact educational system prompt and only the student question. The general provider budget is 15 seconds for short definitions or 22 seconds for other standalone questions within a 39-second total routing budget. Grounded and large quiz generation prefer the existing Groq 120B route (or the configured model where applicable). Standalone general questions and small quiz generation (up to 6000 source characters) prefer the tested Groq Qwen 3.8 27B model, then use 120B for quota or temporary service failures. A malformed answer switches to the existing different-provider validation path. A non-default explicitly configured Groq model remains respected. Deep drafting retains the dedicated analysis model. Independent audits still start on Cloudflare, and the separate preparation and visual routes are unchanged. Groq rate limits and transient failures produce a per-isolate/model cooldown; fallback preserves the existing Z.ai scope flags and Cloudflare validation.
The staging-only `/?nuwa-check=1` smoke-test panel uses the existing verified student assistant endpoint and a fixed synthetic question. It never edits a chat or reads lecture content.

The staging comparison uses a fixed synthetic short fixture and a seven-page synthetic lecture. A shared cached round per fixture protects quota. The long fixture can test the free GLM-4.7-Flash and zero-price OpenRouter route without enabling their live study flags; arbitrary text is rejected. Scores indicate coverage of expected terms/numbers and are not a substitute for scientific review.

The targeted expansion benchmark tests only Groq GPT-OSS 20B, Groq Qwen 3.8 27B and OpenRouter, using a separate shared ten-minute reservation and the fixed short fixture. OpenRouter uses the dynamic zero-price `openrouter/free` router with strict zero price, no data collection and zero-data-retention constraints, and reports the actual model when supplied. Live OpenRouter remains opt-in and standalone only; the additional Groq model passed the synthetic fixture and is routed only for the small tasks listed above. The OpenRouter diagnostic returned HTTP 429, so its live flag remains unchanged/off.

## Background OCR economy
Smart recovery asks the existing vision provider for complete readable text and optional safe visual classification in one request. Both results are validated independently, stored as unverified drafts bound to the same PDF digest, and reused by the visual queue. Valid text survives malformed visual output; an image-only page still uses the existing background classification fallback when necessary. Failed combined requests retry essential OCR first. The browser does not schedule a separate visual request for pages planned or queued for OCR. This does not change the trusted index or original PDF, enable a new vision provider, or pre-generate summaries.
