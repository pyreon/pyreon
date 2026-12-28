/**
 * The Supabase access token of the visitor who sent `request`, if any, from the
 * `Authorization: Bearer …` header. If your app keeps the token somewhere else
 * (an HttpOnly cookie), read it here: `supabaseFor(request)` uses this function.
 */
export function visitorToken(request: Request): string | undefined {
  return /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]
}
