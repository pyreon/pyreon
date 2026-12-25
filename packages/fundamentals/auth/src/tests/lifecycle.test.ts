/**
 * Session lifecycle after sign-in: the JWKS cache (key rotation), token refresh,
 * provider logout, session revocation and the attempt limiter. Real ES256 keys.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAttemptLimiter, createAuth, createJwksCache, discover, endSessionUrl, memoryFlowStore, refreshTokens, revokeToken, signSession, verifySession } from '../index'
import { base64url } from '../pkce'
import { tokenKid } from '../jwt'
import type { FetchLike, Jwk, OidcMetadata } from '../index'
import { _resetRedirectClaims } from '../redirects'

// Redirect-URI claims are process-wide (see redirects.ts); each test starts with none.
afterEach(() => _resetRedirectClaims())

const issuer = 'https://idp.example'
const enc = new TextEncoder()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
const meta: OidcMetadata = {
  issuer,
  authorization_endpoint: `${issuer}/auth`,
  token_endpoint: `${issuer}/token`,
  jwks_uri: `${issuer}/jwks`,
  end_session_endpoint: `${issuer}/logout`,
}

async function keypair(kid: string): Promise<{ priv: CryptoKey; jwk: Jwk }> {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const jwk = (await crypto.subtle.exportKey('jwk', k.publicKey)) as Jwk
  return { priv: k.privateKey, jwk: { ...jwk, kid, alg: 'ES256', use: 'sig' } }
}

async function sign(kp: { priv: CryptoKey; jwk: Jwk }, claims: Record<string, unknown>): Promise<string> {
  const h = base64url(enc.encode(JSON.stringify({ alg: 'ES256', kid: kp.jwk.kid, typ: 'JWT' })))
  const p = base64url(enc.encode(JSON.stringify(claims)))
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kp.priv, enc.encode(`${h}.${p}`)))
  return `${h}.${p}.${base64url(sig)}`
}

const nowS = () => Math.floor(Date.now() / 1000)
const claims = (sub: string, nonce?: string) => ({
  iss: issuer,
  sub,
  aud: 'app',
  exp: nowS() + 300,
  iat: nowS(),
  ...(nonce ? { nonce } : {}),
})

describe('createJwksCache', () => {
  const k = (kid: string) => ({ kty: 'EC', kid }) as Jwk
  function provider() {
    let set = [k('a')]
    let calls = 0
    const f: FetchLike = () => {
      calls++
      return json({ keys: set })
    }
    return { f, rotate: (kids: string[]) => (set = kids.map(k)), calls: () => calls }
  }

  it('fetches once and serves the cached set', async () => {
    const p = provider()
    const c = createJwksCache(meta, { fetch: p.f })
    await c.keys('a')
    await c.keys('a')
    await c.keys()
    expect(p.calls()).toBe(1)
  })

  it('concurrent callers share one in-flight fetch', async () => {
    const p = provider()
    const c = createJwksCache(meta, { fetch: p.f })
    await Promise.all([c.keys(), c.keys(), c.keys()])
    expect(p.calls()).toBe(1)
  })

  it('re-fetches on an unknown kid (rotation), but no more often than minRefresh', async () => {
    const p = provider()
    let t = 0
    const c = createJwksCache(meta, { fetch: p.f, now: () => t, minRefreshMs: 1000 })
    await c.keys('a')
    p.rotate(['a', 'b'])
    // too soon: an attacker spraying random kids must not force a fetch per token
    expect((await c.keys('b')).map((x) => x.kid)).toEqual(['a'])
    expect(p.calls()).toBe(1)
    t = 1000
    expect((await c.keys('b')).map((x) => x.kid)).toEqual(['a', 'b'])
    expect(p.calls()).toBe(2)
  })

  it('re-fetches after maxAge', async () => {
    const p = provider()
    let t = 0
    const c = createJwksCache(meta, { fetch: p.f, now: () => t, maxAgeMs: 5000 })
    await c.keys()
    t = 5001
    await c.keys()
    expect(p.calls()).toBe(2)
  })

  it('does not cache a failure', async () => {
    let fail = true
    const f: FetchLike = () => (fail ? json({}, 500) : json({ keys: [k('a')] }))
    const c = createJwksCache(meta, { fetch: f })
    await expect(c.keys()).rejects.toMatchObject({ code: 'jwks_failed' })
    fail = false
    expect(await c.keys()).toHaveLength(1)
  })

  it('tokenKid reads the header kid and tolerates garbage', async () => {
    const kp = await keypair('k9')
    expect(tokenKid(await sign(kp, claims('u')))).toBe('k9')
    for (const g of ['', 'x', 'a.b.c', '%%%.x.y']) expect(tokenKid(g)).toBeUndefined()
  })
})

describe('refreshTokens / endSessionUrl', () => {
  it('posts a refresh_token grant with the client id and no secret', async () => {
    let body = ''
    const t = await refreshTokens(meta, { clientId: 'app', redirectUri: 'https://app.example/cb' }, 'rt1', { fetch: (_u, init) => {
      body = String(init?.body)
      return json({ access_token: 'at2', token_type: 'Bearer' })
    } })
    expect(t.access_token).toBe('at2')
    const p = new URLSearchParams(body)
    expect(p.get('grant_type')).toBe('refresh_token')
    expect(p.get('refresh_token')).toBe('rt1')
    expect(p.get('client_id')).toBe('app')
    expect(p.has('client_secret')).toBe(false)
  })

  it('builds the RP-initiated logout URL, or null when unsupported', () => {
    const u = new URL(endSessionUrl(meta, { idTokenHint: 'idt', clientId: 'app', postLogoutRedirectUri: 'https://app.example/' })!)
    expect(u.origin + u.pathname).toBe(`${issuer}/logout`)
    expect(u.searchParams.get('id_token_hint')).toBe('idt')
    expect(u.searchParams.get('client_id')).toBe('app')
    expect(u.searchParams.get('post_logout_redirect_uri')).toBe('https://app.example/')
    const { end_session_endpoint: _drop, ...noLogout } = meta
    expect(endSessionUrl(noLogout)).toBeNull()
    expect(() => endSessionUrl({ ...meta, end_session_endpoint: 'http://idp.example/logout' })).toThrow(/https/)
  })
})

/** A fake provider that can sign in, refresh and rotate its signing key. */
async function provider(
  opts: {
    refreshSub?: string
    refreshRotates?: boolean
    refreshStatus?: number
    noRefreshToken?: boolean
    minRefreshMs?: number
    /** Advertise a revocation_endpoint answering with this status (or hanging, for 'hang'). */
    revoke?: number | 'hang'
  } = {},
) {
  let kp = await keypair('k1')
  let nonce = ''
  let refreshes = 0
  let jwksCalls = 0
  const revocations: Record<string, string>[] = []
  const f: FetchLike = async (u, init) => {
    if (u.endsWith('openid-configuration')) return json(opts.revoke === undefined ? meta : { ...meta, revocation_endpoint: `${issuer}/revoke` })
    if (u.endsWith('/revoke')) {
      revocations.push(Object.fromEntries(new URLSearchParams(String(init?.body))))
      if (opts.revoke === 'hang') {
        return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))
      }

      return new Response('', { status: opts.revoke ?? 404 })
    }
    if (u.endsWith('/jwks')) {
      jwksCalls++
      return json({ keys: [kp.jwk] })
    }
    const p = new URLSearchParams(String(init?.body))
    if (p.get('grant_type') === 'refresh_token') {
      refreshes++
      if (opts.refreshStatus) return json({ error: 'invalid_grant' }, opts.refreshStatus)
      return json({
        access_token: `at-r${refreshes}`,
        token_type: 'Bearer',
        expires_in: 60,
        id_token: await sign(kp, claims(opts.refreshSub ?? 'u1')),
        ...(opts.refreshRotates ? { refresh_token: `rt-r${refreshes}` } : {}),
      })
    }
    return json({
      access_token: 'at0',
      token_type: 'Bearer',
      expires_in: 120,
      id_token: await sign(kp, claims('u1', nonce)),
      ...(opts.noRefreshToken ? {} : { refresh_token: 'rt0' }),
    })
  }
  const redirects: string[] = []
  const auth = createAuth({
    issuer,
    client: { clientId: 'app', redirectUri: 'https://app.example/cb' },
    flows: memoryFlowStore(),
    binding: 'b1',
    redirect: (u) => redirects.push(u),
    fetch: f,
    ...(opts.minRefreshMs === undefined ? {} : { jwks: { minRefreshMs: opts.minRefreshMs } }),
  })
  await auth.signIn()
  const a = new URL(redirects[0]!)
  nonce = a.searchParams.get('nonce')!
  const before = Date.now()
  await auth.handleCallback(`https://app.example/cb?code=c&state=${a.searchParams.get('state')}`)
  return {
    auth,
    redirects,
    before,
    rotateKey: async () => (kp = await keypair('k2')),
    jwksCalls: () => jwksCalls,
    revocations,
  }
}

describe('createAuth — after sign-in', () => {
  it('exposes expiresAt from expires_in', async () => {
    const { auth, before } = await provider()
    expect(auth.status()).toBe('signedIn')
    expect(auth.expiresAt()).toBeGreaterThanOrEqual(before + 120_000)
    expect(auth.expiresAt()).toBeLessThanOrEqual(Date.now() + 120_000)
  })

  it('refresh() swaps in new tokens, keeping the refresh token when not rotated', async () => {
    const { auth } = await provider()
    await auth.refresh()
    expect(auth.status()).toBe('signedIn')
    expect(auth.tokens()?.access_token).toBe('at-r1')
    expect(auth.tokens()?.refresh_token).toBe('rt0')
    expect(auth.claims()?.sub).toBe('u1')
    expect(auth.expiresAt()).toBeLessThanOrEqual(Date.now() + 60_000)
  })

  it('refresh() adopts a rotated refresh token', async () => {
    const { auth } = await provider({ refreshRotates: true })
    await auth.refresh()
    expect(auth.tokens()?.refresh_token).toBe('rt-r1')
    await auth.refresh()
    expect(auth.tokens()?.refresh_token).toBe('rt-r2')
  })

  it('refresh() refuses an ID token for a different user', async () => {
    const { auth } = await provider({ refreshSub: 'mallory' })
    await auth.refresh()
    expect(auth.status()).toBe('error')
    expect(auth.error()?.code).toBe('subject_changed')
    expect(auth.tokens()).toBeNull()
    expect(auth.claims()).toBeNull()
  })

  it('refresh() without a refresh token, or refused by the provider, clears the session', async () => {
    const a = await provider({ noRefreshToken: true })
    await a.auth.refresh()
    expect(a.auth.error()?.code).toBe('no_refresh_token')
    expect(a.auth.tokens()).toBeNull()

    const b = await provider({ refreshStatus: 400 })
    await b.auth.refresh()
    expect(b.auth.error()?.code).toBe('token_exchange_failed')
    expect(b.auth.status()).toBe('error')
  })

  it('an unknown kid within the re-fetch throttle fails closed without another JWKS request', async () => {
    const p = await provider()
    expect(p.jwksCalls()).toBe(1)
    await p.rotateKey()
    await p.auth.refresh()
    expect(p.auth.error()?.code).toBe('no_key')
    expect(p.jwksCalls()).toBe(1)
  })

  it('verifies a token signed by a rotated key after one JWKS re-fetch', async () => {
    const p = await provider({ minRefreshMs: 0 })
    await p.rotateKey()
    await p.auth.refresh()
    expect(p.auth.status()).toBe('signedIn')
    expect(p.jwksCalls()).toBe(2)
  })

  it('signOut({ endProviderSession }) redirects to the provider with id_token_hint', async () => {
    const { auth, redirects } = await provider()
    const idToken = auth.tokens()!.id_token!
    const signedOut = auth.signOut({ endProviderSession: true, postLogoutRedirectUri: 'https://app.example/' })
    expect(auth.status()).toBe('signedOut')
    expect(auth.tokens()).toBeNull()
    await signedOut
    const u = new URL(redirects.at(-1)!)
    expect(u.pathname).toBe('/logout')
    expect(u.searchParams.get('id_token_hint')).toBe(idToken)
    expect(u.searchParams.get('post_logout_redirect_uri')).toBe('https://app.example/')
  })

  it('signOut() revokes the refresh and access tokens when the provider advertises revocation (RFC 7009)', async () => {
    const { auth, revocations } = await provider({ revoke: 200 })
    const result = auth.signOut()
    // The local session is gone at once, before the provider answers.
    expect(auth.status()).toBe('signedOut')
    expect(auth.tokens()).toBeNull()
    expect(await result).toEqual({ revoked: true, error: undefined })
    expect(revocations).toEqual([
      { token: 'rt0', client_id: 'app', token_type_hint: 'refresh_token' },
      { token: 'at0', client_id: 'app', token_type_hint: 'access_token' },
    ])
  })

  it('a refused or unavailable revocation still signs out locally, and says so', async () => {
    const refused = await provider({ revoke: 400 })
    const r = await refused.auth.signOut()
    expect(refused.auth.status()).toBe('signedOut')
    expect(r.revoked).toBe(false)
    expect(r.error?.code).toBe('revocation_failed')
    expect((await (await provider({ revoke: 503 })).auth.signOut()).error?.code).toBe('provider_unavailable')
  })

  it('revokeTokens: false, or no advertised endpoint, stays local', async () => {
    const opted = await provider({ revoke: 200 })
    expect(await opted.auth.signOut({ revokeTokens: false })).toEqual({ revoked: false, error: undefined })
    expect(opted.revocations).toHaveLength(0)
    const none = await provider()
    expect(await none.auth.signOut()).toEqual({ revoked: false, error: undefined })
  })

  it('the provider-logout redirect waits for the revocation, and a hung provider cannot hold it', async () => {
    const p = await provider({ revoke: 200 })
    const n = p.redirects.length
    const done = p.auth.signOut({ endProviderSession: true })
    expect(p.redirects).toHaveLength(n) // not yet: the tokens are being revoked
    await done
    expect(new URL(p.redirects.at(-1)!).pathname).toBe('/logout')

    vi.useFakeTimers()
    try {
      const hung = await provider({ revoke: 'hang' })
      const m = hung.redirects.length
      const r = hung.auth.signOut({ endProviderSession: true })
      await vi.advanceTimersByTimeAsync(5000)
      expect((await r).error?.code).toBe('network_error')
      expect(new URL(hung.redirects.at(-1)!).pathname).toBe('/logout')
      expect(hung.redirects).toHaveLength(m + 1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('a sign-in started while the revocation runs is not navigated away by the provider logout', async () => {
    const p = await provider({ revoke: 200 })
    const done = p.auth.signOut({ endProviderSession: true })
    await p.auth.signIn()
    await done
    expect(p.redirects.filter((u) => new URL(u).pathname === '/logout')).toHaveLength(0)
  })

  it('revokeToken refuses cleartext and a provider without the endpoint; discovery checks it is https', async () => {
    await expect(revokeToken(meta, { clientId: 'app' }, 't')).rejects.toMatchObject({ code: 'no_revocation_endpoint' })
    await expect(revokeToken({ ...meta, revocation_endpoint: 'http://idp.example/revoke' }, { clientId: 'app' }, 't')).rejects.toMatchObject({ code: 'insecure_url' })
    const f: FetchLike = () => json({ ...meta, revocation_endpoint: 'http://idp.example/revoke' })
    await expect(discover(issuer, { fetch: f })).rejects.toMatchObject({ code: 'insecure_url' })
  })

  it('plain signOut() stays local', async () => {
    const { auth, redirects } = await provider()
    const n = redirects.length
    auth.signOut()
    expect(auth.status()).toBe('signedOut')
    expect(redirects).toHaveLength(n)
  })
})

describe('signOut overtaking a token response in flight', () => {
  // No ID token, explicit metadata: the race is about the token endpoint alone.
  function setup() {
    const m: OidcMetadata = { issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, revocation_endpoint: `${issuer}/revoke` }
    const revoked: string[] = []
    let release = () => {}
    let gate: Promise<void> | null = null
    let n = 0
    let asked = 0
    const f: FetchLike = async (u, init) => {
      const body = new URLSearchParams(String(init?.body))
      if (u.endsWith('/revoke')) {
        revoked.push(body.get('token')!)

        return new Response('', { status: 200 })
      }
      asked++
      if (gate) await gate
      n++
      const rotated = body.get('grant_type') === 'refresh_token'

      return json({ access_token: `at${n}`, token_type: 'Bearer', refresh_token: rotated ? `rt-rotated${n}` : `rt${n}` })
    }
    const redirects: string[] = []
    const auth = createAuth({ metadata: m, client: { clientId: 'app', redirectUri: 'https://app.example/cb' }, flows: memoryFlowStore(), binding: 'b', redirect: (u) => redirects.push(u), fetch: f })
    const hold = () => (gate = new Promise<void>((r) => (release = () => { gate = null; r() })))
    const callback = async () => {
      await auth.signIn()

      return `https://app.example/cb?code=c&state=${new URL(redirects.at(-1)!).searchParams.get('state')}`
    }

    return { auth, revoked, hold, release: () => release(), callback, asked: () => asked }
  }

  it('a code exchange that lands after signOut is revoked, not dropped while valid', async () => {
    const s = setup()
    const cb = await s.callback()
    s.hold()
    const landing = s.auth.handleCallback(cb)
    await vi.waitFor(() => expect(s.asked()).toBe(1))
    expect(await s.auth.signOut()).toEqual({ revoked: false, error: undefined }) // nothing held yet
    s.release()
    await landing
    expect(s.auth.status()).toBe('signedOut')
    expect(s.auth.tokens()).toBeNull()
    await vi.waitFor(() => expect(s.revoked.sort()).toEqual(['at1', 'rt1']))
  })

  it('a refresh that lands after signOut has its new tokens revoked too', async () => {
    const s = setup()
    await s.auth.handleCallback(await s.callback())
    s.hold()
    const refreshing = s.auth.refresh()
    await new Promise((r) => setTimeout(r, 0))
    expect(await s.auth.signOut()).toEqual({ revoked: true, error: undefined }) // the tokens it held: at1 / rt1
    s.release()
    await refreshing
    expect(s.auth.tokens()).toBeNull()
    await vi.waitFor(() => expect(s.revoked.sort()).toEqual(['at1', 'at2', 'rt-rotated2', 'rt1']))
  })

  it('a refresh that is committed revokes nothing', async () => {
    const s = setup()
    await s.auth.handleCallback(await s.callback())
    await s.auth.refresh()
    expect(s.auth.tokens()?.access_token).toBe('at2')
    await new Promise((r) => setTimeout(r, 0))
    expect(s.revoked).toEqual([])
  })
})

describe('session revocation', () => {
  const S = 's'.repeat(32)
  it('isRevoked rejects a revoked jti; every signed session carries one', async () => {
    const revoked = new Set<string>()
    const opts = { secrets: [S], isRevoked: (jti: string) => revoked.has(jti) }
    const v = await signSession({ sub: 'u1' }, { secrets: [S] })
    const p = await verifySession(v, opts)
    expect(typeof p?.jti).toBe('string')
    revoked.add(p!.jti as string)
    expect(await verifySession(v, opts)).toBeNull()
    // without the hook, the same cookie still verifies
    expect((await verifySession(v, { secrets: [S] }))?.sub).toBe('u1')
  })
  it('accepts an async revocation check', async () => {
    const v = await signSession({ sub: 'u1' }, { secrets: [S] })
    expect(await verifySession(v, { secrets: [S], isRevoked: async () => true })).toBeNull()
  })
})

describe('createAttemptLimiter', () => {
  it('allows max attempts per window, then reports when to retry', () => {
    let t = 0
    const l = createAttemptLimiter({ max: 3, windowMs: 1000, now: () => t })
    expect(l.attempt('u')).toEqual({ allowed: true, remaining: 2 })
    l.attempt('u')
    expect(l.attempt('u')).toEqual({ allowed: true, remaining: 0 })
    t = 400
    expect(l.attempt('u')).toEqual({ allowed: false, retryAfterMs: 600 })
    expect(l.attempt('other').allowed).toBe(true)
    t = 1000
    expect(l.attempt('u').allowed).toBe(true)
  })
  it('reset() clears a key after success', () => {
    const l = createAttemptLimiter({ max: 1 })
    l.attempt('u')
    expect(l.attempt('u').allowed).toBe(false)
    l.reset('u')
    expect(l.attempt('u').allowed).toBe(true)
  })
  it('never tracks more than maxKeys — and a full table of blocked windows refuses newcomers', () => {
    let t = 0
    const l = createAttemptLimiter({ max: 1, windowMs: 1000, maxKeys: 10, now: () => t })
    for (let i = 0; i < 1000; i++) l.attempt(`k${i}`)
    // k0..k9 hold the table and are each at their limit. Evicting one would hand it a
    // fresh budget, so the flood is refused instead — and k0 stays blocked.
    expect(l.attempt('k0').allowed).toBe(false)
    expect(l.attempt('k999')).toEqual({ allowed: false, retryAfterMs: 1000 })
    // Once the windows expire the table frees itself: still bounded, never stuck.
    t = 1000
    expect(l.attempt('k999').allowed).toBe(true)
    expect(l.attempt('k0').allowed).toBe(true)
  })

  it('a flood of distinct keys cannot reset a blocked key (audit repro)', () => {
    const l = createAttemptLimiter({ max: 5, maxKeys: 100, now: () => 0 })
    let allowed = 0
    for (let round = 0; round < 10; round++) {
      for (let i = 0; i < 6; i++) if (l.attempt('victim').allowed) allowed++
      for (let i = 0; i < 100; i++) l.attempt(`junk-${round}-${i}`)
    }
    expect(allowed).toBe(5)
  })

  it('a full table evicts the least-used unblocked window, never one at its limit', () => {
    const l = createAttemptLimiter({ max: 3, maxKeys: 3, now: () => 0 })
    l.attempt('blocked')
    l.attempt('blocked')
    l.attempt('blocked') // at its limit
    l.attempt('two')
    l.attempt('two')
    l.attempt('one')
    expect(l.attempt('new').allowed).toBe(true) // evicts `one`, the least used
    expect(l.attempt('blocked').allowed).toBe(false)
    expect(l.attempt('two')).toEqual({ allowed: true, remaining: 0 }) // kept its count
    // `blocked` and `two` are now at the limit; only `new` (one attempt) is evictable.
    expect(l.attempt('newer').allowed).toBe(true)
    expect(l.attempt('new').allowed).toBe(true) // `new` was evicted: fresh window
  })
})
