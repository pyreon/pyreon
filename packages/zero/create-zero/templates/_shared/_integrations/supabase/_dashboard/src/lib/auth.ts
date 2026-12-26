import { supabaseAuth, supabaseProblem } from './supabase.server'

/**
 * Supabase-backed auth implementation. Mirrors the in-memory stub's
 * exported surface (signIn / signUp / getSession / signOut and the types)
 * so route guards don't change when swapping backends. The session id is the
 * visitor's Supabase access token, kept in the HttpOnly session cookie.
 *
 * Without the Supabase keys nobody is signed in and nobody can sign in, in
 * development and in production alike.
 */

export interface SessionInfo {
  userId: string
  email: string
}

/** A new session, or why there is none. `status` replaces the endpoint's own 4xx. */
export type AuthResult = { sessionId: string } | { error: string; status?: number }

/** Development says what to set and where. A visitor of a deployed app gets no details: the server's log has them. */
function notSetUp(problem: string): AuthResult {
  // An app's own log, in production too.
  // pyreon-lint-ignore pyreon/dev-guard-warnings
  console.error(problem)
  const isProduction = process.env.NODE_ENV === 'production'

  return { error: isProduction ? 'Signing in is not available right now.' : problem, status: 503 }
}

export async function signUp(email: string, password: string): Promise<AuthResult> {
  const problem = supabaseProblem()
  if (problem) return notSetUp(problem)

  const { data, error } = await supabaseAuth().signUp({ email, password })
  if (error) return { error: error.message }
  if (!data.session) return { error: 'Email confirmation required — check your inbox.' }

  return { sessionId: data.session.access_token }
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  const problem = supabaseProblem()
  if (problem) return notSetUp(problem)

  const { data, error } = await supabaseAuth().signInWithPassword({ email, password })
  if (error) return { error: error.message }

  return { sessionId: data.session.access_token }
}

export async function getSession(sessionId: string | undefined): Promise<SessionInfo | null> {
  if (!sessionId || supabaseProblem()) return null
  const { data, error } = await supabaseAuth().getUser(sessionId)
  if (error || !data.user) return null

  return { userId: data.user.id, email: data.user.email ?? '' }
}

export async function signOut(sessionId: string): Promise<void> {
  if (supabaseProblem()) return

  // Ends this session at Supabase. `admin.signOut` authenticates with the
  // visitor's own token, so it needs no service-role key. The route clears the
  // cookie either way.
  await supabaseAuth().admin.signOut(sessionId, 'local')
}
