/**
 * useOidc — the shared (web + native) sign-in hook, exercised as a browser runs it: a full
 * page load to the provider and back, with only sessionStorage surviving in between.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope } from '@pyreon/reactivity'
import { _location, _writeHistory } from '@pyreon/reactivity/internal'
import { sessionStorageFlowStore, useOidc } from '../index'
import { base64url } from '../pkce'
import { isRedirectFor } from '../use-oidc'
import type { FetchLike, Jwk, PendingFlow } from '../index'
import { _resetRedirectClaims } from '../redirects'

// Redirect-URI claims are process-wide (see redirects.ts); each test starts with none.
afterEach(() => {
  vi.restoreAllMocks()
  _resetRedirectClaims()
})

const issuer = 'https://idp.example'
const enc = new TextEncoder()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))

class MemStorage implements Storage {
  private m = new Map<string, string>()
  get length() {
    return this.m.size
  }
  clear() {
    this.m.clear()
  }
  getItem(k: string) {
    return this.m.get(k) ?? null
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null
  }
  removeItem(k: string) {
    this.m.delete(k)
  }
  setItem(k: string, v: string) {
    this.m.set(k, v)
  }
}

const g = globalThis as unknown as Record<string, unknown>
const saved = { location: g.location, history: g.history, sessionStorage: g.sessionStorage, addEventListener: g.addEventListener }
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete g[k]
    else g[k] = v
  }
})

/** A browser page at `href`; `assigned` collects navigations, `replaced` history rewrites. */
function page(href: string, storage: Storage) {
  const nav = { assigned: [] as string[], replaced: [] as string[] }
  const location = Object.assign(new URL(href), { assign: (u: string) => nav.assigned.push(u) })
  const events = new EventTarget()
  g.location = location
  g.addEventListener = events.addEventListener.bind(events)
  g.history = {
    state: null,
    pushState: (...write: [unknown, string, string]) => (g.history as History).replaceState(...write),
    replaceState: (_s: unknown, _t: string, u: string) => {
      nav.replaced.push(u)
      location.href = new URL(u, location.href).href
    },
  }
  g.sessionStorage = storage

  return nav
}

async function provider(nonceOverride?: string) {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const jwk = { ...((await crypto.subtle.exportKey('jwk', k.publicKey)) as Jwk), kid: 'k1', alg: 'ES256' }
  let nonce = ''
  const sign = async (claims: object) => {
    const h = base64url(enc.encode(JSON.stringify({ alg: 'ES256', kid: 'k1' })))
    const p = base64url(enc.encode(JSON.stringify(claims)))
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.privateKey, enc.encode(`${h}.${p}`)))
    return `${h}.${p}.${base64url(sig)}`
  }
  const now = () => Math.floor(Date.now() / 1000)
  const fetchImpl: FetchLike = async (u) => {
    if (u.endsWith('openid-configuration')) {
      return json({ issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` })
    }
    if (u.endsWith('/jwks')) return json({ keys: [jwk] })
    const id_token = await sign({ iss: issuer, aud: 'app', sub: 'u1', email: 'a@example.com', exp: now() + 300, nonce: nonceOverride ?? nonce })
    return json({ access_token: 'at', token_type: 'Bearer', expires_in: 60, id_token })
  }
  return { fetchImpl, setNonce: (n: string) => (nonce = n) }
}

const opts = (fetchImpl: FetchLike) => ({ issuer, clientId: 'app', redirectUri: 'https://app.example/callback', fetch: fetchImpl })

describe('useOidc in a browser', () => {
  it('survives the full-page round trip and scrubs the code from the URL', async () => {
    const storage = new MemStorage()
    const p = await provider()

    // Page 1: sign in → navigate away to the provider.
    const nav1 = page('https://app.example/', storage)
    const before = useOidc(opts(p.fetchImpl))
    expect([before.status(), before.pending()]).toEqual(['signedOut', false])
    await before.signIn()
    expect(before.pending()).toBe(true)
    const authorize = new URL(nav1.assigned[0]!)
    expect(authorize.origin + authorize.pathname).toBe(`${issuer}/auth`)
    p.setNonce(authorize.searchParams.get('nonce')!)
    expect(storage.length).toBe(1) // the pending flow, in sessionStorage

    // Page 2: a fresh page load on the redirect URI. Only sessionStorage survived.
    const state = authorize.searchParams.get('state')!
    const nav2 = page(`https://app.example/callback?code=c&state=${state}&iss=${encodeURIComponent(issuer)}&keep=1#top`, storage)
    const auth = useOidc(opts(p.fetchImpl))
    expect(nav2.replaced).toEqual(['/callback?keep=1#top'])
    await new Promise((r) => setTimeout(r, 0))
    for (let i = 0; i < 50 && auth.status() !== 'signedIn' && auth.status() !== 'error'; i++) await new Promise((r) => setTimeout(r, 5))
    expect(auth.error()).toBeUndefined()
    expect(auth.status()).toBe('signedIn')
    expect(auth.pending()).toBe(false)
    expect(auth.isAuthenticated()).toBe(true)
    expect(auth.subject()).toBe('u1')
    expect(auth.claim('email')).toBe('a@example.com')
    expect(auth.claim('exp')).toBeNull() // string claims only — same as native
    expect(auth.accessToken()).toBe('at')
    expect(auth.expiresAt()).toBeGreaterThan(Date.now())
    expect(storage.length).toBe(0) // the flow was consumed
  })

  it('a refused history write: the sign-in goes on, and the code is removed as soon as it can be', async () => {
    const storage = new MemStorage()
    const p = await provider()
    const nav = page('https://app.example/', storage)
    await useOidc(opts(p.fetchImpl)).signIn()
    const sent = new URL(nav.assigned[0]!).searchParams
    p.setNonce(sent.get('nonce')!)
    const nav2 = page(`https://app.example/callback?code=c&state=${sent.get('state')}&iss=${encodeURIComponent(issuer)}`, storage)
    const h = g.history as { replaceState: unknown }
    const accept = h.replaceState
    h.replaceState = () => {
      throw Object.assign(new Error('more than 100 times per 10 seconds'), { name: 'SecurityError' })
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const auth = useOidc(opts(p.fetchImpl))
    for (let i = 0; i < 50 && auth.status() !== 'signedIn'; i++) await new Promise((r) => setTimeout(r, 5))
    expect(auth.status()).toBe('signedIn')
    expect(nav2.replaced).toEqual([])
    h.replaceState = accept
    await vi.waitFor(() => expect(nav2.replaced).toEqual(['/callback']), 3000)
    warn.mockRestore()
  })

  describe('a refused removal of the code is tried again', () => {
    let calls = 0
    /** Safari's way, Chrome's way (no error, no entry), or not at all. */
    let refuse: 'throw' | 'drop' | false = false

    /** The callback page of a browser that refuses history writes while `refuse` is set. */
    const land = (how: 'throw' | 'drop' = 'throw') => {
      const nav = page('https://app.example/callback?code=c&state=s', new MemStorage())
      const h = g.history as { replaceState: (s: unknown, t: string, u: string) => void }
      const accept = h.replaceState
      calls = 0
      refuse = how
      h.replaceState = (...write) => {
        calls++
        if (refuse === 'throw') throw Object.assign(new Error('more than 100 times per 10 seconds'), { name: 'SecurityError' })
        if (refuse === false) accept(...write)
      }
      const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const scope = effectScope()
      scope.runInScope(() => useOidc(opts(async () => json({}, 500))))
      expect(calls).toBe(1)

      return { nav, scope, giveUps: () => warnings.mock.calls.filter(([m]) => String(m).includes('[Pyreon] auth:')) }
    }

    beforeEach(() => void vi.useFakeTimers())
    afterEach(() => {
      vi.useRealTimers()
      vi.restoreAllMocks()
    })

    it.each(['throw', 'drop'] as const)('until it works (%s)', (how) => {
      const { nav, giveUps } = land(how)
      vi.advanceTimersByTime(2000)
      expect(calls).toBe(3)
      refuse = false
      vi.advanceTimersByTime(60_000)
      expect(nav.replaced).toEqual(['/callback'])
      expect(calls).toBe(4)
      expect(giveUps()).toEqual([])
    })

    it('until the user leaves the address', () => {
      const { nav } = land()
      ;(g.location as URL).href = 'https://app.example/home?state=1'
      refuse = false
      vi.advanceTimersByTime(60_000)
      expect(calls).toBe(1)
      expect(nav.replaced).toEqual([])
    })

    it('also when the callback page has opened the next one, whose address was refused as well', () => {
      const { nav, scope } = land()
      _writeHistory('replaceState', null, '/home')
      scope.dispose()
      refuse = false
      vi.advanceTimersByTime(60_000)
      expect(nav.replaced).toEqual(['/home'])
    })

    it('ten times, then one warning', () => {
      const { giveUps } = land()
      vi.advanceTimersByTime(9_999)
      expect(giveUps()).toEqual([])
      vi.advanceTimersByTime(60_000)
      expect(calls).toBe(11)
      expect(giveUps()).toHaveLength(1)
    })

    it('with the address of the page the app is at by then', () => {
      const { nav } = land()
      _writeHistory('pushState', null, '/home?state=open')
      refuse = false
      vi.advanceTimersByTime(1000)
      expect(nav.replaced).toEqual(['/home?state=open'])
      expect(_location().pathname).toBe('/home')
    })
  })

  it('reports failures as the cross-target error code', async () => {
    const storage = new MemStorage()
    const p = await provider('not-this-sign-in')
    const nav = page('https://app.example/', storage)
    await useOidc(opts(p.fetchImpl)).signIn()
    const state = new URL(nav.assigned[0]!).searchParams.get('state')!
    page(`https://app.example/callback?code=c&state=${state}`, storage)
    const auth = useOidc(opts(p.fetchImpl))
    for (let i = 0; i < 50 && auth.status() !== 'error'; i++) await new Promise((r) => setTimeout(r, 5))
    expect(auth.status()).toBe('error')
    expect(auth.error()).toBe('bad_nonce')
    expect(auth.accessToken()).toBeNull()
  })

  it('does nothing on a page that is not the redirect', async () => {
    const p = await provider()
    const nav = page('https://app.example/other?state=x', new MemStorage())
    const auth = useOidc(opts(p.fetchImpl))
    expect(nav.replaced).toEqual([])
    expect(auth.status()).toBe('signedOut')
  })

  it('outside a browser (SSR) creates a session without touching location', async () => {
    delete g.location
    delete g.history
    const p = await provider()
    expect(useOidc(opts(p.fetchImpl)).status()).toBe('signedOut')
  })
})

describe('sessionStorageFlowStore', () => {
  const flow = (state: string, createdAt: number): PendingFlow => ({
    state,
    nonce: 'n',
    codeVerifier: 'v',
    issuer,
    clientId: 'app',
    redirectUri: 'https://app.example/cb',
    binding: 'b1',
    createdAt,
  })

  it('is single-use', () => {
    const s = sessionStorageFlowStore(new MemStorage())
    s.save('a', flow('a', 1000))
    expect(s.take('a')).toMatchObject({ state: 'a' })
    expect(s.take('a')).toBeNull()
  })

  it('sweeps expired flows and caps the rest; leaves foreign keys alone', () => {
    const storage = new MemStorage()
    storage.setItem('app.other', 'x')
    const s = sessionStorageFlowStore(storage)
    const now = vi.spyOn(Date, 'now').mockReturnValue(0)
    for (let i = 0; i < 5; i++) s.save(`old${i}`, flow(`old${i}`, 0))
    now.mockReturnValue(11 * 60_000)
    s.save('fresh', flow('fresh', 11 * 60_000))
    expect(storage.length).toBe(2) // the fresh flow + the app's own key
    for (let i = 0; i < 30; i++) s.save(`f${i}`, flow(`f${i}`, 11 * 60_000 + i))
    expect(storage.length).toBe(16 + 1)
    expect(storage.getItem('app.other')).toBe('x')
  })

  it('treats a corrupt entry as unknown', () => {
    const storage = new MemStorage()
    storage.setItem('pyreon.auth.flow.bad', '{')
    expect(sessionStorageFlowStore(storage).take('bad')).toBeNull()
    expect(storage.length).toBe(0)
  })
})

describe('isRedirectFor', () => {
  it('matches the redirect page carrying a result, nothing else', () => {
    const r = 'https://app.example/callback'
    expect(isRedirectFor('https://app.example/callback?code=c&state=s', r)).toBe(true)
    expect(isRedirectFor('https://app.example/callback?error=access_denied', r)).toBe(true)
    expect(isRedirectFor('https://app.example/callback', r)).toBe(false)
    expect(isRedirectFor('https://app.example/callbackx?state=s', r)).toBe(false)
    expect(isRedirectFor('https://evil.example/callback?state=s', r)).toBe(false)
    expect(isRedirectFor('not a url', r)).toBe(false)
  })
})
