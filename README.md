# VentureMind AI

Provider-independent AI consulting workspace built with React, Vite, and a Node/Express API. Google Gemini, OpenAI, Groq, and OpenRouter use server-side adapters behind a shared interface.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open the Vite URL (normally http://localhost:5173). The API runs on port 3001 and Vite proxies `/api` requests to it. Run `npm test` for provider routing and error classification tests, and `npm run build` for a production frontend build.

The default is **Demo mode**: the advisor returns an explicitly labeled local sample; it does not call an AI provider and does not require an API key or paid AI service.

## Enable live AI

1. Copy `.env.example` to `.env` (ignored by Git).
2. Add one or more provider API keys to the server environment: `GOOGLE_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, and/or `OPENROUTER_API_KEY`.
3. Set `AI_DEMO_MODE=false`, then choose an `AI_DEFAULT_PROVIDER` with a configured key.
4. Configure `AI_PROVIDER_PRIORITY` as a comma-separated order, for example `google,openai,groq,openrouter`.
5. Set a long, random `AI_ADMIN_TOKEN` to unlock protected provider switching and enable/disable controls in AI Provider Settings.
6. Restart the server. Keys are read only by Node and never sent to the browser. Do not commit `.env` or paste credentials into chat, issues, or logs.

Model names can be configured with `GOOGLE_MODEL`, `OPENAI_MODEL`, `GROQ_MODEL`, and `OPENROUTER_MODEL`. Use model names available to your provider account. OpenRouter attribution headers are configurable with `OPENROUTER_SITE_URL` and `OPENROUTER_APP_NAME`.

## Provider switching, fallback, and credit transparency

- Provider adapters implement one server-side `generate({ message, system })` interface. Gemini uses Google's generateContent API; OpenAI, Groq, and OpenRouter use chat completions APIs. Add a provider by registering its metadata and adapter in `server/providers.js`.
- The selected provider is tried first, followed by other enabled, keyed providers in configured priority order. Rate limits, provider quota exhaustion (including quota-related 403 responses), authentication/configuration errors, network errors, and server failures all allow another configured provider to try. The response identifies successful fallback.
- If every provider fails, the API returns HTTP 503 with a clear error and no generated answer. It never presents an error or demo sample as a live AI response.
- Usage request/token/error/fallback counters and sanitized events are held in memory and reset on server restart. Prompts, API keys, and raw provider error bodies are not logged. Provider quota is not currently queried, so the interface correctly reports it as unavailable instead of estimating remaining credits.
- Switching and enable/disable controls require `AI_ADMIN_TOKEN` as a Bearer token. Settings and usage counters are process-local; they reset on restart. Provider priority and credentials are configured in server environment variables.
- This starter is not a multi-tenant production control plane. Before public deployment, put it behind authenticated admin access, use a managed secret store, and add persistence, request rate limiting, and per-user authorization.

## API

- `GET /api/health` — health check.
- `GET /api/status` — provider readiness, models, counters, mode, and sanitized events. It does not expose keys.
- `POST /api/chat` — accepts `{ "message": "..." }`; responds with `mode: "demo"` or `mode: "live"`, provider metadata, and response text. Failures are non-success HTTP responses with an error message.
- `PUT /api/settings/active-provider` and `PATCH /api/settings/providers/:id` — protected by `AI_ADMIN_TOKEN`.

Usage counts are telemetry, not billing or quota estimates. Free tiers and provider terms can change; configure spending limits directly with each provider. Switching providers does not guarantee free or unlimited usage.

## Security

Keep API keys exclusively in server-side environment variables or a deployment secret manager. Never use `VITE_`-prefixed API keys. Use HTTPS in deployment, restrict administrator access, rotate credentials, and review provider privacy, terms, and cost limits.
