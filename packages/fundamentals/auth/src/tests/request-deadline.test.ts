/**
 * Every request to the identity provider has a deadline (#4931). Without one, a provider or proxy
 * that accepts the connection and stalls left the single-flight refresh pending forever, so every
 * later `refresh()` returned a promise that never settled, and a stalled sign-in stayed
 * `signingIn`. Fake timers throughout: nothing here waits in real time.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAuth, createJwksCache, discover, exchangeCode, memoryFlowStore, refreshTokens, revokeToken, useOidc } from '../index'
import type { FetchLike, OidcMetadata, PendingFlow } from '../index'
import { _resetRedirectClaims } from '../redirects'

beforeEach(() => vi.useFakeTimers())

afterEach(() => {
  vi.useRealTimers()
  _resetRedirectClaims()
})

const issuer = 'https://idp.example'
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
const meta: OidcMetadata = { issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, revocation_endpoint: `${issuer}/revoke` }
const client = { clientId: 'app', redirectUri: 'https://app.example/cb' }
const flow: PendingFlow = { state: 's', nonce: 'n', codeVerifier: 'v', issuer, clientId: 'app', redirectUri: client.redirectUri, binding: 'b', createdAt: 0 }

/** A request that is accepted and never answered — unless the caller aborts it. */
const stall = (init?: RequestInit) =>
  new Promise<Response>((_, reject) =>
    // pyreon-lint-disable-next-line pyreon/no-raw-addeventlistener -- a fake fetch honouring the request's AbortSignal, as a real fetch does
    init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
  )

/** A request that is never answered and ignores its signal (a fetch wrapper that drops it). */
const deaf = () => new Promise<Response>(() => {})

/** Headers arrive, the body never does. */
const stalledBody = () =>
  Promise.resolve(new Response(new ReadableStream({ start() {} }), { status: 200, headers: { 'content-type': 'application/json' } }))

const DEFAULT_MS = 30_000

/** Settle `p` against the fake clock; resolves to its outcome. */
async function outcome<T>(p: Promise<T>, ms: number): Promise<{ value?: T; error?: unknown; pending?: true }> {
  let r: { value?: T; error?: unknown; pending?: true } = { pending: true }
  p.then(
    (value) => (r = { value }),
    (error) => (r = { error }),
  )
  await vi.advanceTimersByTimeAsync(ms)

  return r
}

describe('every IdP request has a deadline (#4931)', () => {
  it('discovery, code exchange, refresh, JWKS and revocation time out with AuthError timeout by default', async () => {
    const runs: (() => Promise<unknown>)[] = [
      () => discover(issuer, { fetch: (_u, i) => stall(i) }),
      () => exchangeCode(meta, client, flow, 'c', { fetch: (_u, i) => stall(i) }),
      () => refreshTokens(meta, client, 'rt', { fetch: (_u, i) => stall(i) }),
      () => createJwksCache(meta, { fetch: (_u, i) => stall(i) }).keys(),
      () => revokeToken(meta, client, 'at', { fetch: (_u, i) => stall(i) }),
    ]
    for (const run of runs) {
      const early = await outcome(run(), DEFAULT_MS - 1)
      expect(early.pending).toBe(true)
      const r = await outcome(run(), DEFAULT_MS)
      expect(r.error).toMatchObject({ name: 'AuthError', code: 'timeout' })
      expect(String((r.error as Error).message)).toMatch(/^\[Pyreon\] auth: .*timeoutMs/)
      expect(vi.getTimerCount()).toBe(0)
    }
  })

  it('also when the fetch ignores the abort signal, and when the body stalls after the headers', async () => {
    const r1 = await outcome(refreshTokens(meta, client, 'rt', { fetch: deaf }), DEFAULT_MS)
    expect(r1.error).toMatchObject({ code: 'timeout' })
    const r2 = await outcome(refreshTokens(meta, client, 'rt', { fetch: stalledBody }), DEFAULT_MS)
    expect(r2.error).toMatchObject({ code: 'timeout' })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('timeoutMs is configurable per call, and 0 / Infinity disable it', async () => {
    const r = await outcome(discover(issuer, { fetch: (_u, i) => stall(i), timeoutMs: 50 }), 50)
    expect(r.error).toMatchObject({ code: 'timeout' })
    for (const timeoutMs of [0, Number.POSITIVE_INFINITY]) {
      const off = await outcome(discover(issuer, { fetch: (_u, i) => stall(i), timeoutMs }), 10 * DEFAULT_MS)
      expect(off.pending).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    }
  })

  it('a caller signal is combined with the deadline, and the timer is cleared on every outcome', async () => {
    const ctl = new AbortController()
    const p = revokeToken(meta, client, 'at', { fetch: (_u, i) => stall(i), signal: ctl.signal })
    ctl.abort()
    const r = await outcome(p, 0)
    expect(r.error).toMatchObject({ code: 'network_error' })
    expect(vi.getTimerCount()).toBe(0)
    // Success clears it too.
    const ok = await outcome(refreshTokens(meta, client, 'rt', { fetch: () => json({ access_token: 'a', token_type: 'Bearer' }) }), 0)
    expect(ok.value).toMatchObject({ access_token: 'a' })
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('createAuth with a stalled provider (#4931)', () => {
  /** A signed-in OAuth 2.0 session (no ID token) whose token endpoint can be told to stall. */
  async function session(timeoutMs?: number) {
    let stallRefresh = true
    let refreshes = 0
    const m: OidcMetadata = { issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token` }
    const f: FetchLike = (_u, init) => {
      const body = new URLSearchParams(String(init?.body))
      if (body.get('grant_type') === 'refresh_token') {
        refreshes++
        if (stallRefresh) return stall(init)
        return json({ access_token: `at-r${refreshes}`, token_type: 'Bearer', expires_in: 60 })
      }

      return json({ access_token: 'at0', refresh_token: 'rt0', token_type: 'Bearer', expires_in: 60 })
    }
    const redirects: string[] = []
    const auth = createAuth({
      metadata: m,
      client,
      flows: memoryFlowStore(),
      binding: 'b1',
      redirect: (u) => redirects.push(u),
      fetch: f,
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    })
    await auth.signIn()
    const state = new URL(redirects[0]!).searchParams.get('state')
    await auth.handleCallback(`https://app.example/cb?code=c&state=${state}`)
    expect(auth.status()).toBe('signedIn')

    return { auth, resume: () => (stallRefresh = false), refreshes: () => refreshes }
  }

  it('a stalled refresh fails with timeout, keeps the session, and the next refresh() retries', async () => {
    const s = await session()
    const first = s.auth.refresh()
    expect(s.auth.refresh()).toBe(first) // still single-flight while in flight
    const r = await outcome(first, DEFAULT_MS)
    expect(r).toEqual({ value: undefined })
    expect(s.auth.status()).toBe('error')
    expect(s.auth.error()?.code).toBe('timeout')
    expect(s.auth.tokens()?.refresh_token).toBe('rt0') // transient: the session is kept
    s.resume()
    const second = s.auth.refresh()
    expect(second).not.toBe(first)
    await outcome(second, 0)
    expect(s.refreshes()).toBe(2)
    expect(s.auth.status()).toBe('signedIn')
    expect(s.auth.tokens()?.access_token).toBe('at-r2')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('createAuth({ timeoutMs }) sets the deadline for its requests', async () => {
    const s = await session(1000)
    const r = await outcome(s.auth.refresh(), 1000)
    expect(r).toEqual({ value: undefined })
    expect(s.auth.error()?.code).toBe('timeout')
  })

  it('a stalled discovery fails the sign-in instead of leaving it signingIn', async () => {
    const auth = createAuth({ issuer, client, flows: memoryFlowStore(), binding: 'b1', redirect: () => {}, fetch: (_u, i) => stall(i) })
    const r = await outcome(auth.signIn(), DEFAULT_MS)
    expect(r).toEqual({ value: undefined })
    expect(auth.status()).toBe('error')
    expect(auth.error()?.code).toBe('timeout')
  })
})

describe('timeoutMs is validated at the option boundary', () => {
  const BAD: unknown[] = [-1, -Infinity, Number.NaN, '5000', null]

  it('a value above the largest timer delay means no deadline, not an instant timeout', async () => {
    // Real timers: Node and Bun clamp a delay above 2^31 − 1 ms to 1 ms (TimeoutOverflowWarning),
    // so a "never" meant as 2^31 failed every request with `timeout` at once.
    vi.useRealTimers()
    const p = discover(issuer, { fetch: (_u, i) => stall(i), timeoutMs: 2 ** 31 })
    let settled: unknown = 'pending'
    p.then(
      (v) => (settled = v),
      (e: unknown) => (settled = e),
    )
    await new Promise((r) => setTimeout(r, 30))
    expect(settled).toBe('pending')
  })

  it('above the maximum no timer is armed at all; the maximum itself still arms one', async () => {
    void discover(issuer, { fetch: (_u, i) => stall(i), timeoutMs: 2 ** 31 }).catch(() => {})
    await Promise.resolve()
    expect(vi.getTimerCount()).toBe(0)
    const r = await outcome(discover(issuer, { fetch: (_u, i) => stall(i), timeoutMs: 2 ** 31 - 1 }), 0)
    expect(r.pending).toBe(true)
    expect(vi.getTimerCount()).toBe(1)
  })

  it('negative, NaN and non-number values throw instead of silently disabling the deadline', async () => {
    for (const timeoutMs of BAD) {
      const opt = { timeoutMs: timeoutMs as number }
      // Construction-time options throw synchronously.
      expect(() => createAuth({ issuer, client, flows: memoryFlowStore(), binding: 'b1', redirect: () => {}, ...opt }), String(timeoutMs)).toThrow(
        expect.objectContaining({ name: 'AuthError', code: 'invalid_timeout', message: expect.stringMatching(/^\[Pyreon\] auth: timeoutMs must be a number of milliseconds ≥ 0/) }),
      )
      expect(() => createAuth({ issuer, client, flows: memoryFlowStore(), binding: 'b1', redirect: () => {}, jwks: opt })).toThrow(
        expect.objectContaining({ code: 'invalid_timeout', message: expect.stringContaining('jwks.timeoutMs') }),
      )
      expect(() => useOidc({ issuer, clientId: 'app', redirectUri: client.redirectUri, flows: memoryFlowStore(), redirect: () => {}, ...opt })).toThrow(
        expect.objectContaining({ code: 'invalid_timeout' }),
      )
      expect(() => createJwksCache(meta, { fetch: (_u, i) => stall(i), ...opt })).toThrow(expect.objectContaining({ code: 'invalid_timeout' }))
      // Per-call RequestOptions reject, before any request is sent.
      let sent = 0
      const f: FetchLike = (_u, i) => {
        sent++
        return stall(i)
      }
      for (const run of [
        () => discover(issuer, { fetch: f, ...opt }),
        () => exchangeCode(meta, client, flow, 'c', { fetch: f, ...opt }),
        () => refreshTokens(meta, client, 'rt', { fetch: f, ...opt }),
        () => revokeToken(meta, client, 'at', { fetch: f, ...opt }),
      ]) {
        await expect(run()).rejects.toMatchObject({ name: 'AuthError', code: 'invalid_timeout' })
      }
      expect(sent).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
    }
  })
})

describe('a configuration error leaves no trace (no leaked redirect-URI claim)', () => {
  // createAuth registers its redirect URI process-wide (one provider per URI). A throw after that
  // registration returns no Auth to dispose, so the claim leaked and a correctly configured
  // provider on the same URI was then refused with "share the redirect URI".
  const other = 'https://b.example'

  it('createAuth: an invalid timeoutMs throws before the redirect URI is claimed', () => {
    for (const bad of [{ timeoutMs: -1 }, { jwks: { timeoutMs: Number.NaN } }]) {
      expect(() => createAuth({ issuer, client, flows: memoryFlowStore(), binding: 'b1', redirect: () => {}, ...bad })).toThrow(
        expect.objectContaining({ code: 'invalid_timeout' }),
      )
      // Another provider without RFC 9207 iss, on the same URI: only refused if a claim leaked.
      const ok = createAuth({ metadata: { issuer: other, authorization_endpoint: `${other}/auth`, token_endpoint: `${other}/token` }, client, flows: memoryFlowStore(), binding: 'b1', redirect: () => {} })
      ok.dispose()
    }
  })

  it('useOidc: the same, so a remount with a fixed config is not refused', () => {
    expect(() => useOidc({ issuer, clientId: 'app', redirectUri: client.redirectUri, flows: memoryFlowStore(), redirect: () => {}, timeoutMs: -1 })).toThrow(
      expect.objectContaining({ code: 'invalid_timeout' }),
    )
    const ok = createAuth({ metadata: { issuer: other, authorization_endpoint: `${other}/auth`, token_endpoint: `${other}/token` }, client, flows: memoryFlowStore(), binding: 'b1', redirect: () => {} })
    ok.dispose()
  })
})
