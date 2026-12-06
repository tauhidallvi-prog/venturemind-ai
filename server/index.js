import 'dotenv/config'
import express from 'express'
import { createProviderAdapters, PROVIDER_META } from './providers.js'
import { runWithFallback } from './ai-service.js'

const app = express()
app.use(express.json({ limit: '32kb' }))
const port = Number(process.env.PORT || 3001)
const demoMode = process.env.AI_DEMO_MODE !== 'false'
const adapters = createProviderAdapters(process.env)
const defaultPriority = ['google', 'openai', 'groq', 'openrouter']
const configuredPriority = (process.env.AI_PROVIDER_PRIORITY || '').split(',').map((item) => item.trim()).filter((item) => PROVIDER_META[item])
const priority = [...new Set([...configuredPriority, ...defaultPriority])]
const enabled = Object.fromEntries(Object.keys(PROVIDER_META).map((id) => [id, true]))
let activeProvider = process.env.AI_DEFAULT_PROVIDER in PROVIDER_META ? process.env.AI_DEFAULT_PROVIDER : priority[0]
const usage = Object.fromEntries(Object.keys(PROVIDER_META).map((id) => [id, { requests: 0, successes: 0, errors: 0, fallbacks: 0, inputTokens: 0, outputTokens: 0, lastUsed: null, lastError: null }]))
const events = []
const addEvent = (event) => {
  events.unshift({ ...event, at: new Date().toISOString() })
  if (events.length > 40) events.pop()
}
const hasKey = (id) => Boolean(process.env[PROVIDER_META[id].keyEnv])
const isReady = (id) => enabled[id] && (demoMode || hasKey(id))
const publicStatus = () => ({
  mode: demoMode ? 'demo' : 'live',
  activeProvider: demoMode ? 'demo' : activeProvider,
  defaultProvider: activeProvider,
  priority,
  providers: Object.entries(PROVIDER_META).map(([id, meta]) => ({
    id, name: meta.name, description: meta.description, enabled: enabled[id], configured: hasKey(id),
    available: isReady(id), status: !enabled[id] ? 'disabled' : hasKey(id) ? 'ready' : 'not_configured',
    model: meta.modelEnv ? process.env[meta.modelEnv] || meta.defaultModel : null,
    quota: null,
    metrics: usage[id],
  })),
  events,
  adminConfigured: Boolean(process.env.AI_ADMIN_TOKEN),
  canManage: Boolean(process.env.AI_ADMIN_TOKEN),
})

app.get('/api/health', (_req, res) => res.json({ ok: true }))
app.get('/api/status', (_req, res) => res.json(publicStatus()))

function requireAdmin(req, res, next) {
  const expected = process.env.AI_ADMIN_TOKEN
  if (!expected) return res.status(503).json({ error: 'Provider management is locked. Set AI_ADMIN_TOKEN on the server to enable administrator controls.' })
  const supplied = (req.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (supplied.length !== expected.length || !Buffer.from(supplied).equals(Buffer.from(expected))) return res.status(403).json({ error: 'Administrator token is missing or invalid.' })
  next()
}

app.patch('/api/settings/providers/:id', requireAdmin, (req, res) => {
  const { id } = req.params
  if (!PROVIDER_META[id]) return res.status(404).json({ error: 'Unknown provider.' })
  if (typeof req.body.enabled !== 'boolean') return res.status(400).json({ error: 'Provide enabled as a boolean.' })
  if (!req.body.enabled && activeProvider === id) return res.status(409).json({ error: 'Choose a different default provider before disabling the active provider.' })
  enabled[id] = req.body.enabled
  addEvent({ type: 'settings', provider: id, message: `${PROVIDER_META[id].name} ${enabled[id] ? 'enabled' : 'disabled'}.` })
  res.json(publicStatus())
})

app.put('/api/settings/active-provider', requireAdmin, (req, res) => {
  const { provider } = req.body || {}
  if (!PROVIDER_META[provider]) return res.status(400).json({ error: 'Choose a supported provider.' })
  if (!enabled[provider]) return res.status(409).json({ error: 'Enable this provider before selecting it.' })
  if (!demoMode && !hasKey(provider)) return res.status(409).json({ error: `Add ${PROVIDER_META[provider].keyEnv} to the server environment before selecting this provider.` })
  activeProvider = provider
  addEvent({ type: 'provider', provider, message: `Default provider changed to ${PROVIDER_META[provider].name}.` })
  res.json(publicStatus())
})

app.post('/api/chat', async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : ''
  if (!message || message.length > 8000) return res.status(400).json({ error: 'Enter a message between 1 and 8,000 characters.' })
  const system = 'You are VentureMind, a thoughtful business strategy assistant. Give practical, clearly structured advice. Distinguish assumptions from facts and do not invent market data.'
  if (demoMode) {
    addEvent({ type: 'demo', provider: 'demo', message: 'A sample response was generated locally. No AI provider was contacted.' })
    return res.json({ mode: 'demo', provider: 'demo', providerName: 'Demo mode', fallback: false, text: `This is a local preview response—not live AI.\n\nFor “${message.slice(0, 180)}”, start by defining the customer, the costly problem you solve, and one measurable outcome. Interview 5–10 target customers, test a small offer, and track conversion and willingness to pay before investing in a larger launch.\n\nAdd a provider API key to the server environment and set AI_DEMO_MODE=false to enable real provider requests.` })
  }
  const available = priority.filter((id) => isReady(id) && adapters[id])
  const attempts = [...new Set([activeProvider, ...available])].filter((id) => available.includes(id))
  if (!attempts.length) return res.status(503).json({ error: 'No AI providers are ready. Configure a provider key on the server, or enable demo mode for a local preview.' })
  const result = await runWithFallback({
    candidates: attempts,
    generate: (id) => adapters[id].generate({ message, system }),
    onAttempt: (id) => { usage[id].requests += 1; usage[id].lastUsed = new Date().toISOString() },
    onSuccess: (id, value, fallback) => {
      usage[id].successes += 1
      usage[id].inputTokens += value.usage?.inputTokens || 0
      usage[id].outputTokens += value.usage?.outputTokens || 0
      if (fallback) usage[id].fallbacks += 1
    },
    onFailure: (id, error) => {
      usage[id].errors += 1
      usage[id].lastError = { category: error.category, at: new Date().toISOString() }
      addEvent({ type: 'failure', provider: id, message: `${PROVIDER_META[id].name} request failed (${error.category}).` })
    },
  })
  if (!result.ok) {
    addEvent({ type: 'failure', provider: activeProvider, message: 'All configured providers failed. No response was generated.' })
    return res.status(503).json({ error: 'All configured AI providers are unavailable right now. No response was generated. Check provider status and try again.', failures: result.failures.map(({ provider, category }) => ({ provider, category })) })
  }
  if (result.fallback) addEvent({ type: 'fallback', provider: result.provider, message: `Primary provider failed; successfully switched to ${PROVIDER_META[result.provider].name}.` })
  res.json({ mode: 'live', provider: result.provider, providerName: PROVIDER_META[result.provider].name, fallback: result.fallback, text: result.value.text, usage: result.value.usage || null })
})

app.use((error, _req, res, _next) => {
  console.error('Request error:', error?.message || 'Unknown error')
  res.status(500).json({ error: 'The server could not complete this request.' })
})

app.listen(port, '0.0.0.0', () => console.log(`VentureMind API listening on http://localhost:${port} (${demoMode ? 'demo mode' : 'live mode'})`))
