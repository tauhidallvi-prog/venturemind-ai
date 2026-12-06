import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { classifyProviderError } from './providers.js'

describe('classifyProviderError', () => {
  it('recognizes standard rate limits', () => {
    assert.equal(classifyProviderError(429), 'rate_limit')
  })

  it('recognizes quota exhaustion even when a provider reports it as HTTP 403', () => {
    assert.equal(classifyProviderError(403, '{"error":{"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded"}}'), 'quota_exhausted')
    assert.equal(classifyProviderError(400, 'insufficient_quota'), 'quota_exhausted')
  })

  it('does not disclose or persist provider response details in the classification', () => {
    const secretLookingBody = '{"message":"rate limit for key sk-secret-value"}'
    assert.equal(classifyProviderError(429, secretLookingBody), 'rate_limit')
  })

  it('categorizes auth, billing, and transient service errors', () => {
    assert.equal(classifyProviderError(401), 'authentication')
    assert.equal(classifyProviderError(402), 'billing')
    assert.equal(classifyProviderError(503), 'unavailable')
  })
})
