import { supabaseAuth } from './supabase.server'

/**
 * Supabase-backed auth implementation. Mirrors the in-memory stub's
 * exported surface (signIn / signUp / getSession / signOut / SessionInfo)
 * so route guards don't change when swapping backends. The session id is the
 * visitor's Supabase access token, kept in the HttpOnly session cookie.
 */

export interface SessionInfo {
  userId: string
  email: string
}

export async function signUp(
  email: string,
  password: string,
): Promise<{ sessionId: string } | { error: string }> {
  const { data, error } = await supabaseAuth().signUp({ email, password })
  if (error) return { error: error.message }
  if (!data.session) return { error: 'Email confirmation required — check your inbox.' }

  return { sessionId: data.session.access_token }
}

export async function signIn(
  email: string,
  password: string,
): Promise<{ sessionId: string } | { error: string }> {
  const { data, error } = await supabaseAuth().signInWithPassword({ email, password })
  if (error) return { error: error.message }
  return { sessionId: data.session.access_token }
}

export async function getSession(sessionId: string | undefined): Promise<SessionInfo | null> {
  if (!sessionId) return null
  const { data, error } = await supabaseAuth().getUser(sessionId)
  if (error || !data.user) return null

  return { userId: data.user.id, email: data.user.email ?? '' }
}

export async function signOut(sessionId: string): Promise<void> {
  // Ends this session at Supabase. `admin.signOut` authenticates with the
  // visitor's own token, so it needs no service-role key. The route clears the
  // cookie either way.
  await supabaseAuth().admin.signOut(sessionId, 'local')
}
