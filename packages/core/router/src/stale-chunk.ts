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
