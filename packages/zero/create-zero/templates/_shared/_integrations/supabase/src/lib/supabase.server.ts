import { createClient, type SupabaseClient } from '@supabase/supabase-js'

import { visitorToken } from './visitor-token'

/**
 * Supabase on the server. A client carries one visitor's session, so there is
 * no shared client here: every request builds its own.
 *
 *   - `supabaseFor(request)`: queries, as the visitor who sent `request`.
 *   - `supabaseAuth()`: sign-up, sign-in, token checks and sign-out.
 *
 * Both use the anon key, so your row-level security policies decide what each
 * visitor reads and writes. Work that must bypass them (a webhook, a cron job)
 * builds its own client with the service-role key, never one of these.
 *
 * The server reads SUPABASE_URL / SUPABASE_ANON_KEY from `process.env`. Import
 * this file only from server code: API routes, `.server.ts` loaders, middleware.
 */

/**
 * A client for one request, sending that visitor's access token with every
 * query. Without a signed-in visitor (or without a request, in a prerender) it
 * queries as an anonymous visitor. `auth` is not available on it: use
 * `supabaseAuth()`.
 */
export function supabaseFor(request: Request | undefined): SupabaseClient {
  const token = request ? visitorToken(request) : undefined

  return createClient(url(), anonKey(), { accessToken: async () => token ?? null })
}

/**
 * A client for one auth call. Signing in stores the session in the client, so
 * build one per call, take the token from the result and drop the client.
 */
export function supabaseAuth(): SupabaseClient['auth'] {
  const client = createClient(url(), anonKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  return client.auth
}

const url = (): string => process.env.SUPABASE_URL ?? ''
const anonKey = (): string => process.env.SUPABASE_ANON_KEY ?? ''
