# MedStep MCQ Generator Worker

This Cloudflare Worker keeps the OpenAI API key on the server side. Never put the key in app.js, index.html, or the Worker source.

## Deploy

1. Create a Worker in the Cloudflare dashboard and paste the contents of worker.js.
2. Under Worker Settings -> Variables and Secrets, add a Secret named OPENAI_API_KEY with your OpenAI API key.
3. Add a plain-text variable named ALLOWED_ORIGIN with this exact value:
   https://zeynmuhammed97-ui.github.io
4. Optional: add OPENAI_MODEL as a plain-text variable. Default is gpt-4o-mini.
5. Deploy the Worker and copy its public workers.dev URL.
6. In MedStep -> Smart Quizzes, paste the Worker URL and save it.

## Important protection

- Keep OPENAI_API_KEY as a Cloudflare Secret, never as a plain-text variable.
- The Worker accepts only the configured browser origin, validates inputs, caps each request at 10 cards, and limits field lengths.
- CORS is not authentication: non-browser clients can spoof an Origin header. Before sharing the site publicly, create a Cloudflare rate-limiting rule for POST /generate (for example, start with 10 requests per minute per IP) and monitor usage.
- OpenAI API usage is billed separately from ChatGPT. Set a usage budget/alert in the OpenAI platform.
- Review every generated question and answer before approving it. AI output can contain mistakes.

## Endpoint

POST /generate

Request body:
{"cards":[{"id":"...","subject":"...","question":"...","answer":"..."}]}

The response contains a questions array. Each question has a prompt, four options (a-d), a correctOption, and an explanation.
