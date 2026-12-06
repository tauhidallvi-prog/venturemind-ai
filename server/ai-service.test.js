import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { runWithFallback } from './ai-service.js'

describe('runWithFallback', () => {
  it('uses the next provider when the active provider is rate limited', async () => {
    const result = await runWithFallback({ candidates: ['google', 'openai'], generate: async (id) => {
      if (id === 'google') { const error = new Error('limited'); error.category = 'rate_limit'; throw error }
      return { text: 'Recovered', usage: { inputTokens: 3, outputTokens: 4 } }
    } })
    assert.equal(result.ok, true)
    assert.equal(result.provider, 'openai')
    assert.equal(result.fallback, true)
    assert.equal(result.value.text, 'Recovered')
    assert.deepEqual(result.failures, [{ provider: 'google', category: 'rate_limit' }])
  })

  it('falls back after an authentication or quota error instead of trusting retryable', async () => {
    const attempted = []
    const result = await runWithFallback({ candidates: ['google', 'groq', 'openrouter'], generate: async (id) => {
      attempted.push(id)
      if (id !== 'openrouter') {
        const error = new Error('provider failed')
        error.category = id === 'google' ? 'quota_exhausted' : 'authentication'
        error.retryable = false
        throw error
      }
      return { text: 'Healthy provider response' }
    } })
    assert.deepEqual(attempted, ['google', 'groq', 'openrouter'])
    assert.equal(result.provider, 'openrouter')
    assert.equal(result.fallback, true)
  })

  it('reports failure and never fabricates a response if all providers fail', async () => {
    const result = await runWithFallback({ candidates: ['google', 'groq'], generate: async () => { const error = new Error('offline'); error.category = 'unavailable'; throw error } })
    assert.equal(result.ok, false)
    assert.deepEqual(result.failures.map((item) => item.category), ['unavailable', 'unavailable'])
  })

  it('returns a primary response without marking it as fallback', async () => {
    const result = await runWithFallback({ candidates: ['google', 'openai'], generate: async () => ({ text: 'Primary response' }) })
    assert.equal(result.provider, 'google')
    assert.equal(result.fallback, false)
    assert.deepEqual(result.failures, [])
  })
})
