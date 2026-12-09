/**
 * Detect a stale chunk error — happens post-deploy when the browser requests
 * a hashed filename that no longer exists on the server. The fix is a full
 * load, so the browser gets the new bundle instead of a broken route.
 */
export function isStaleChunk(err: unknown): boolean {
  if (err instanceof TypeError && String(err.message).includes('Failed to fetch')) return true
  if (err instanceof SyntaxError) return true
  return false
}

/** How many times a lazily loaded route chunk is retried, and the first backoff. */
const RETRIES = 3
const BACKOFF_MS = 500

/**
 * Load a route chunk with the router's ONE retry policy (RouterView's lazy
 * component and the navigation's lazy `validateSearch`): up to {@link RETRIES}
 * retries, backing off 500 ms, 1 s, 2 s. Rejects with the last error.
 */
export async function loadWithRetry<T>(load: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load()
    } catch (err) {
      if (attempt >= RETRIES) throw err
      await new Promise<void>((res) => setTimeout(res, BACKOFF_MS * 2 ** attempt))
    }
  }
}
