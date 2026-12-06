export const PROVIDER_META = {
  google: { name: 'Google Gemini', description: 'Gemini models via Google AI Studio', keyEnv: 'GOOGLE_API_KEY', modelEnv: 'GOOGLE_MODEL', defaultModel: 'gemini-2.0-flash' },
  openai: { name: 'OpenAI', description: 'OpenAI chat completions API', keyEnv: 'OPENAI_API_KEY', modelEnv: 'OPENAI_MODEL', defaultModel: 'gpt-4o-mini' },
  groq: { name: 'Groq', description: 'Fast inference with Groq', keyEnv: 'GROQ_API_KEY', modelEnv: 'GROQ_MODEL', defaultModel: 'llama-3.3-70b-versatile' },
  openrouter: { name: 'OpenRouter', description: 'A gateway to many model providers', keyEnv: 'OPENROUTER_API_KEY', modelEnv: 'OPENROUTER_MODEL', defaultModel: 'openai/gpt-4o-mini' },
}

// Inspect only provider error classifications. Never return or persist the
// provider's raw error body: it may contain request metadata we don't need.
export function classifyProviderError(status, errorBody = '') {
  const detail = typeof errorBody === 'string'
    ? errorBody.toLowerCase()
    : JSON.stringify(errorBody || {}).toLowerCase()
  const quotaSignal = /quota|rate.?limit|resource_exhausted|insufficient_quota|billing|exceeded.*limit/.test(detail)

  if (status === 429) return 'rate_limit'
  if (quotaSignal) return 'quota_exhausted'
  if (status === 401 || status === 403) return 'authentication'
  if (status === 408 || status === 425 || status >= 500) return 'unavailable'
  if (status === 402) return 'billing'
  return 'request'
}

class ProviderError extends Error {
  constructor(message, category) {
    super(message)
    this.name = 'ProviderError'
    this.category = category
    // Cross-provider fallback is always attempted by ai-service. This flag is
    // retained as useful metadata for future same-provider retry policies.
    this.retryable = ['rate_limit', 'quota_exhausted', 'unavailable'].includes(category)
  }
}

async function requestJson(url, options, provider) {
  let response
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) })
  } catch (error) {
    throw new ProviderError(error?.name === 'TimeoutError' ? 'Provider request timed out' : 'Provider network request failed', 'unavailable')
  }

  if (!response.ok) {
    let errorBody = ''
    try { errorBody = await response.text() } catch { /* response may have no readable body */ }
    const category = classifyProviderError(response.status, errorBody)
    throw new ProviderError(`${provider} returned HTTP ${response.status}`, category)
  }

  try {
    return await response.json()
  } catch {
    throw new ProviderError('Provider returned an invalid response', 'invalid_response')
  }
}

function openAiCompatible({ id, env, endpoint, model, extraHeaders = {} }) {
  return {
    async generate({ message, system }) {
      const body = await requestJson(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env[PROVIDER_META[id].keyEnv]}`,
          'Content-Type': 'application/json',
          ...extraHeaders,
        },
        body: JSON.stringify({
          model: env[PROVIDER_META[id].modelEnv] || model,
          messages: [{ role: 'system', content: system }, { role: 'user', content: message }],
          temperature: 0.4,
        }),
      }, id)
      const text = body.choices?.[0]?.message?.content
      if (typeof text !== 'string' || !text.trim()) throw new ProviderError('Provider returned no text', 'invalid_response')
      return {
        text,
        usage: {
          inputTokens: body.usage?.prompt_tokens || 0,
          outputTokens: body.usage?.completion_tokens || 0,
        },
      }
    },
  }
}

export function createProviderAdapters(env = process.env) {
  return {
    google: {
      async generate({ message, system }) {
        const model = env.GOOGLE_MODEL || PROVIDER_META.google.defaultModel
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
        const body = await requestJson(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GOOGLE_API_KEY },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: 'user', parts: [{ text: message }] }],
          }),
        }, 'google')
        const text = body.candidates?.[0]?.content?.parts?.map((part) => part.text || '').join('')
        if (!text?.trim()) throw new ProviderError('Provider returned no text', 'invalid_response')
        return {
          text,
          usage: {
            inputTokens: body.usageMetadata?.promptTokenCount || 0,
            outputTokens: body.usageMetadata?.candidatesTokenCount || 0,
          },
        }
      },
    },
    openai: openAiCompatible({ id: 'openai', env, endpoint: 'https://api.openai.com/v1/chat/completions', model: PROVIDER_META.openai.defaultModel }),
    groq: openAiCompatible({ id: 'groq', env, endpoint: 'https://api.groq.com/openai/v1/chat/completions', model: PROVIDER_META.groq.defaultModel }),
    openrouter: openAiCompatible({
      id: 'openrouter',
      env,
      endpoint: 'https://openrouter.ai/api/v1/chat/completions',
      model: PROVIDER_META.openrouter.defaultModel,
      extraHeaders: {
        'HTTP-Referer': env.OPENROUTER_SITE_URL || 'http://localhost:5173',
        'X-Title': env.OPENROUTER_APP_NAME || 'VentureMind AI',
      },
    }),
  }
}
