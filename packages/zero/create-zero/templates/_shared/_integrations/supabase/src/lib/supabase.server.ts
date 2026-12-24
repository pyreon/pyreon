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
  const { url, anonKey } = settings()
  const token = request ? visitorToken(request) : undefined

  return createClient(url, anonKey, { accessToken: async () => token ?? null })
}

/**
 * A client for one auth call. Signing in stores the session in the client, so
 * build one per call, take the token from the result and drop the client.
 */
export function supabaseAuth(): SupabaseClient['auth'] {
  const { url, anonKey } = settings()
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  return client.auth
}

/** What to do while the keys are missing; `undefined` once Supabase is set up. */
export function supabaseProblem(): string | undefined {
  const url = process.env.SUPABASE_URL ?? ''
  const hasUrl = /^https?:\/\//i.test(url) && URL.canParse(url)
  if (hasUrl && process.env.SUPABASE_ANON_KEY) return undefined

  return (
    'Supabase is not set up. It needs SUPABASE_URL (the https:// address of your project) and ' +
    'SUPABASE_ANON_KEY. In development, copy .env.example to .env.local, fill in both and restart ' +
    'the dev server. For a deployed app, set them on your host.'
  )
}

function settings(): { url: string; anonKey: string } {
  const problem = supabaseProblem()
  if (problem) throw new Error(problem)

  return { url: process.env.SUPABASE_URL ?? '', anonKey: process.env.SUPABASE_ANON_KEY ?? '' }
}
