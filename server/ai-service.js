export async function runWithFallback({ candidates, generate, onAttempt = () => {}, onSuccess = () => {}, onFailure = () => {} }) {
  const failures = []

  // Providers are independent services. Always let the next configured provider
  // try, including when one provider's credentials/model are misconfigured.
  // retryable is advisory for future retry/backoff policies, not cross-provider
  // failover: a 403 from one account must not prevent a healthy provider helping.
  for (let index = 0; index < candidates.length; index += 1) {
    const provider = candidates[index]
    onAttempt(provider)
    try {
      const value = await generate(provider)
      onSuccess(provider, value, index > 0)
      return { ok: true, provider, value, fallback: index > 0, failures }
    } catch (error) {
      const category = error?.category || 'unknown'
      onFailure(provider, error)
      failures.push({ provider, category })
    }
  }

  return { ok: false, failures }
}
