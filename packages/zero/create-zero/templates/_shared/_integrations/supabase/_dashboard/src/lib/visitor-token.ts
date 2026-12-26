import { readSessionId } from './session-cookie'

/**
 * The Supabase access token of the visitor who sent `request`, if any. Sign-in
 * stores it in the HttpOnly session cookie (`session-cookie.ts`).
 * `supabaseFor(request)` uses this function.
 */
export function visitorToken(request: Request): string | undefined {
  return readSessionId(request)
}
