export async function runWithFallback({ candidates, generate, onAttempt = () => {}, onSuccess = () => {}, onFailure = () => {} }) {
  const failures = []
  for (let index = 0; index < candidates.length; index += 1) {
    const provider = candidates[index]
    onAttempt(provider)
    try {
      const value = await generate(provider)
      onSuccess(provider, value, index > 0)
      return { ok: true, provider, value, fallback: index > 0 }
    } catch (error) {
      const category = error?.category || 'unknown'
      onFailure(provider, error)
      failures.push({ provider, category })
      if (error?.retryable === false) break
    }
  }
  return { ok: false, failures }
}
