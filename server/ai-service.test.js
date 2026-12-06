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
  })

  it('reports failure and never fabricates a response if all providers fail', async () => {
    const result = await runWithFallback({ candidates: ['google', 'groq'], generate: async () => { const error = new Error('offline'); error.category = 'unavailable'; throw error } })
    assert.equal(result.ok, false)
    assert.deepEqual(result.failures.map((item) => item.category), ['unavailable', 'unavailable'])
  })

  it('does not retry a non-retryable request error', async () => {
    let attempts = 0
    const result = await runWithFallback({ candidates: ['google', 'groq'], generate: async () => { attempts += 1; const error = new Error('bad request'); error.retryable = false; error.category = 'request'; throw error } })
    assert.equal(result.ok, false)
    assert.equal(attempts, 1)
  })
})
