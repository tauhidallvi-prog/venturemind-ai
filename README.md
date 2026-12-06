# VentureMind AI

Provider-independent AI consulting workspace built with React, Vite, and a small Node/Express server. It supports Google Gemini, OpenAI, Groq, and OpenRouter through server-side adapters, with ordered automatic fallback.

## Run locally

Requires Node.js 20.19+ or 22.12+ (supported by current Vite releases).

```bash
npm install
npm run dev
```

Open the Vite URL shown in the terminal (normally http://localhost:5173). The API runs on port 3001 and Vite proxies `/api` requests to it. Run `npm test` for adapter-fallback tests and `npm run build` for a production frontend build.

The default is **Demo mode**: the advisor returns an explicitly labeled local sample; it does not call an AI provider and does not require a paid service or key.

## Enable live AI

1. Copy `.env.example` to `.env` (ignored by Git).
2. Add one or more provider API keys to the server environment. Available variables: `GOOGLE_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`.
3. Set `AI_DEMO_MODE=false` and choose `AI_DEFAULT_PROVIDER`.
4. Configure `AI_PROVIDER_PRIORITY` as a comma-separated order, for example `google,openai,groq,openrouter`.
5. Set a long, random `AI_ADMIN_TOKEN` to allow protected provider switching and enable/disable controls in AI Provider Settings.
6. Restart the server. Provider keys are read only by Node and never sent to the browser. Do not commit `.env` or paste credentials into chat, issues, or logs.

Models are configurable with `GOOGLE_MODEL`, `OPENAI_MODEL`, `GROQ_MODEL`, and `OPENROUTER_MODEL`. Use model names available to your account/provider. OpenRouter attribution headers are configurable with `OPENROUTER_SITE_URL` and `OPENROUTER_APP_NAME`.

## Provider and fallback behavior

- Provider adapters implement one server-side `generate({ message, system })` interface. Gemini uses Google's generateContent API; OpenAI, Groq, and OpenRouter use their compatible chat completions APIs. Add a provider by registering metadata and an adapter in `server/providers.js`.
- The active provider is attempted first, then other enabled, keyed providers in the configured priority order. Rate limits, timeouts, network errors, and server errors can trigger failover. Authentication, invalid-response, and request errors are logged and surfaced without retrying that same request against another provider where retrying would not help.
- A successful fallback is identified in the response. If every attempt fails, the API returns HTTP 503 and a clear error; it never manufactures an AI response.
- Provider request/token/error/fallback counters and sanitized events are held in memory and reset on restart. Prompts, API keys, and raw provider error bodies are not included in logs. Quota is shown only when reliably provided; this API reports no remaining quota rather than estimating it.
- Enable/disable and primary-provider selection require `AI_ADMIN_TOKEN` sent as a Bearer token. Changes are in-memory for the current server process; provider order and credentials are configured through the server environment. This starter is not a multi-tenant production control plane: put it behind authenticated admin access, use a secret manager, add persistent metrics/config storage and rate limiting before public deployment.
- `/api/status` exposes provider names, readiness, models, counters, and sanitized events—not secrets. `/api/chat` accepts `{ "message": "..." }` and returns an explicit `mode` of `demo` or `live`.

## Security and operations

Keep API keys exclusively in server-side environment variables or a deployment secret manager. Never use `VITE_` prefixed key variables. Use HTTPS in deployment, restrict administrator access, rotate credentials, and review provider terms, privacy, and cost limits. Usage counts are telemetry, not billing or quota estimates. Configure provider limits with each provider directly.
