# MedStep Quiz Worker

Cloudflare Worker API for MedStep assistant requests, quiz generation, and optional PDF diagnostics.

## Local regression tests

Requirements: Node.js 20 or newer. No third-party test packages are required.

From this directory, run:

```bash
npm test
```

The tests use Node's built-in test runner and mock the Workers AI binding. They do not call Cloudflare, external AI providers, GitHub, or production services.

Assistant code is split into `src/assistant/router.js` (request normalization and message assembly) and `src/assistant/prompts.js` (system instructions and response formatting).

## Deployment

Deployment remains managed through the existing Cloudflare Git integration and `wrangler.toml`. Running the local tests does not deploy or change Cloudflare settings.
