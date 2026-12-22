// What the package does with input that is not an answer, not a number, not the cookie asked for,
// or not an ID token; and the order of the callback checks.
import { describe, expect, it, vi } from 'vitest'
import {
  AuthError,
  createAttemptLimiter,
  createAuth,
  createFlowBinding,
  createGuard,
  createJwksCache,
  generateTotpSecret,
  memoryFlowStore,
  passkeyChallenge,
  readFlowBinding,
  signSession,
  totp,
  verifyAssertion,
  verifyIdToken,
  verifyRegistration,
  verifySession,
  verifyTotp,
} from '../index'
import type { FlowStore, Jwk, OidcMetadata, PendingFlow } from '../index'
import { base64url } from '../pkce'

const code = async (run: () => unknown): Promise<string> => {
  try {
    await run()

    return 'ok'
  } catch (e) {
    return e instanceof AuthError ? e.code : `unexpected ${String(e)}`
  }
}

const secrets = ['s'.repeat(32)]
const signedOut = { redirect: '/login?returnTo=%2Fadmin' }

describe('createGuard answers now, or throws', () => {
  // The types refuse a Promise; plain JavaScript does not.
  const guard = (opts: Record<string, unknown>) => createGuard({ loginPath: '/login', ...opts } as unknown as Parameters<typeof createGuard>[0])

  it('a Promise from `session` throws, whatever it would resolve to', async () => {
    for (const cookie of ['', 'garbage.sig', await signSession({ sub: 'ada' }, { secrets })]) {
      const g = guard({ session: () => verifySession(cookie, { secrets }) })
      expect(() => g('/admin')).toThrow(/^\[Pyreon\] auth: createGuard is synchronous, but `session` returned a Promise/)
      expect(await code(() => g('/admin'))).toBe('async_guard')
    }
  })

  it('a Promise that rejects throws the same, with no unhandled rejection', async () => {
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    const g = guard({ session: () => Promise.reject(new Error('store down')) })
    expect(await code(() => g('/admin'))).toBe('async_guard')
    await new Promise((r) => setTimeout(r, 5))
    process.off('unhandledRejection', unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })

  it('the awaited result works', async () => {
    const user = await verifySession(await signSession({ sub: 'ada' }, { secrets }), { secrets })
    const nobody = await verifySession('garbage.sig', { secrets })
    expect(createGuard({ session: () => user, loginPath: '/login' })('/admin')).toBe(true)
    expect(createGuard({ session: () => nobody, loginPath: '/login' })('/admin')).toEqual(signedOut)
  })

  it('`allow` lets the user through with `true` only', () => {
    const g = (answer: unknown) => guard({ session: () => ({ sub: 'ada' }), allow: () => answer })('/admin')
    expect(g(true)).toBe(true)
    for (const answer of [undefined, null, 0, 1, 'yes', {}, false]) expect(g(answer), String(answer)).toEqual(signedOut)
    expect(() => g(Promise.resolve(true))).toThrow(/`allow` returned a Promise/)
  })
})

describe('the flow binding cookie is read by its exact name', () => {
  const own = 'a'.repeat(43)
  const other = 'b'.repeat(43)
  const name = '__Host-pyreon-auth-binding'
  // Characters `String.trim()` removes that are part of a cookie name for the browser.
  const blanks = ['\u00a0', '\ufeff', '\u2000', '\u3000', '\u000b', '\u000c']

  it('reads it anywhere in the header, with spaces and tabs around it', () => {
    for (const header of [`${name}=${own}`, `x=1; ${name}=${own}`, `x=1;${name}=${own}`, `x=1; \t ${name} \t=\t ${own} \t; y=2`]) {
      expect(readFlowBinding(header), header).toBe(own)
    }
  })

  it.each(blanks)('a name with another character in front or behind is another cookie (%j)', (blank) => {
    for (const planted of [`${blank}${name}=${other}`, `${name}${blank}=${other}`]) {
      expect(readFlowBinding(planted)).toBeNull()
      expect(readFlowBinding(`x=1; ${planted}`)).toBeNull()
      expect(readFlowBinding(`${planted}; ${name}=${own}`)).toBe(own)
      expect(createFlowBinding(planted).value).not.toBe(other)
      expect(createFlowBinding(`${planted}; ${name}=${own}`).value).toBe(own)
    }
  })

  it('a long run of spaces is read in linear time', () => {
    const start = performance.now()
    expect(readFlowBinding(`${' '.repeat(200_000)}x=1; ${name}=${own}`)).toBe(own)
    expect(performance.now() - start).toBeLessThan(500)
  })
})

describe('a callback is matched to its flow before any request to the provider', () => {
  const issuer = 'https://idp.example'
  const redirectUri = 'https://app.example/cb'
  const setup = (over: { flows?: FlowStore; issuer?: string } = {}) => {
    const requests: string[] = []
    let down = false
    const flows = over.flows ?? memoryFlowStore()
    const make = (binding: string | null, configured = over.issuer ?? issuer) => {
      let location = ''
      const auth = createAuth({
        issuer: configured,
        client: { clientId: 'app', redirectUri },
        flows,
        binding,
        redirect: (url) => (location = url),
        fetch: async (url) => {
          requests.push(url)
          if (down) throw new TypeError('offline')
          if (url.endsWith('/openid-configuration')) {
            return Response.json({ issuer, authorization_endpoint: `${issuer}/a`, token_endpoint: `${issuer}/t`, jwks_uri: `${issuer}/jwks` })
          }

          return Response.json({ error: 'invalid_grant' }, { status: 400 })
        },
      })

      return { auth, state: () => new URL(location).searchParams.get('state') ?? '' }
    }

    return { requests, flows, make, offline: (v: boolean) => (down = v) }
  }

  it('no binding, an unknown state and a provider error without a flow make no request', async () => {
    const { requests, make } = setup()
    for (const [binding, query, want] of [
      [null, '?code=c&state=s', 'unbound_flow'],
      ['b1', '?code=c&state=s', 'unknown_flow'],
      ['b1', '?error=access_denied', 'provider_error'],
    ] as const) {
      const { auth } = make(binding)
      await auth.handleCallback(`/cb${query}`)
      expect(auth.error()?.code).toBe(want)
      auth.dispose()
    }
    expect(requests).toEqual([])
  })

  it('a callback for a pending flow goes on to the provider', async () => {
    const { requests, make } = setup()
    const start = make('b1')
    await start.auth.signIn()
    requests.length = 0
    const back = make('b1')
    await back.auth.handleCallback(`/cb?code=c&state=${start.state()}`)
    expect(requests).toEqual([`${issuer}/.well-known/openid-configuration`, `${issuer}/t`])
    expect(back.auth.error()?.code).toBe('token_exchange_failed')
    // The code was presented, so the flow is spent.
    await back.auth.handleCallback(`/cb?code=c&state=${start.state()}`)
    expect(back.auth.error()?.code).toBe('unknown_flow')
  })

  it('the provider unreachable at the callback keeps the flow, so the callback can be retried', async () => {
    const { make, offline } = setup()
    const start = make('b1')
    await start.auth.signIn()
    const back = make('b1')
    offline(true)
    await back.auth.handleCallback(`/cb?code=c&state=${start.state()}`)
    expect(back.auth.error()?.code).toBe('network_error')
    offline(false)
    await back.auth.handleCallback(`/cb?code=c&state=${start.state()}`)
    expect(back.auth.error()?.code).toBe('token_exchange_failed')
  })

  it('finds the flow when the issuer is configured with and without a trailing slash', async () => {
    const { make } = setup()
    const start = make('b1', `${issuer}/`)
    await start.auth.signIn()
    const back = make('b1', issuer)
    await back.auth.handleCallback(`/cb?code=c&state=${start.state()}`)
    expect(back.auth.error()?.code).toBe('token_exchange_failed')
  })

  it('a stored flow without a usable creation time is expired', async () => {
    const m = new Map<string, PendingFlow>()
    const flows: FlowStore = { save: (k, f) => void m.set(k, { ...f, createdAt: Number.NaN }), take: (k) => m.get(k) ?? null }
    const { make } = setup({ flows })
    const start = make('b1')
    await start.auth.signIn()
    await start.auth.handleCallback(`/cb?code=c&state=${start.state()}`)
    expect(start.auth.error()?.code).toBe('flow_expired')
  })
})

describe('numeric options are checked when they are set', () => {
  const meta: OidcMetadata = { issuer: 'https://idp.example', authorization_endpoint: 'https://idp.example/a', token_endpoint: 'https://idp.example/t', jwks_uri: 'https://idp.example/jwks' }
  const BAD = [Number.NaN, -1, '5' as unknown as number]

  it('verifyIdToken: skew, maxAge, now', async () => {
    const { token, keys } = await idToken({})
    const run = (opts: object) => code(() => verifyIdToken(token, keys, meta, { clientId: 'app', ...opts }))
    for (const v of BAD) {
      expect(await run({ skew: v }), `skew ${v}`).toBe('invalid_option')
      expect(await run({ maxAge: v }), `maxAge ${v}`).toBe('invalid_option')
      expect(await run({ now: v }), `now ${v}`).toBe('invalid_option')
    }
    for (const opts of [{ skew: Infinity }, { skew: 601 }, { maxAge: Infinity }]) expect(await run(opts)).toBe('invalid_option')
    for (const opts of [{}, { skew: 0 }, { skew: 600 }, { maxAge: 60 }, { maxAge: undefined }]) expect(await run(opts)).toBe('ok')
  })

  it('an expired token stays expired', async () => {
    const { token, keys } = await idToken({ exp: Math.floor(Date.now() / 1000) - 3600 })
    for (const opts of [{}, { skew: 600 }]) expect(await code(() => verifyIdToken(token, keys, meta, { clientId: 'app', ...opts }))).toBe('expired')
    for (const opts of [{ skew: Number.NaN }, { now: Number.NaN }]) expect(await code(() => verifyIdToken(token, keys, meta, { clientId: 'app', ...opts }))).toBe('invalid_option')
  })

  it('createAttemptLimiter: max, windowMs, maxKeys', async () => {
    for (const v of [...BAD, Infinity, 1.5]) {
      expect(await code(() => createAttemptLimiter({ max: v })), `max ${v}`).toBe('invalid_option')
      expect(await code(() => createAttemptLimiter({ maxKeys: v })), `maxKeys ${v}`).toBe('invalid_option')
    }
    for (const v of [...BAD, 0]) expect(await code(() => createAttemptLimiter({ windowMs: v })), `windowMs ${v}`).toBe('invalid_option')
    const untilReset = createAttemptLimiter({ max: 1, windowMs: Infinity })
    expect(untilReset.attempt('a').allowed).toBe(true)
    expect(untilReset.attempt('a').allowed).toBe(false)
  })

  it('createJwksCache and createAuth: the key-set times, at construction', async () => {
    for (const v of BAD) {
      for (const jwks of [{ maxAgeMs: v }, { minRefreshMs: v }]) {
        expect(await code(() => createJwksCache(meta, undefined, jwks))).toBe('invalid_option')
        const auth = () => createAuth({ metadata: meta, client: { clientId: 'a', redirectUri: 'https://app.example/n' }, flows: memoryFlowStore(), binding: 'b', redirect: () => {}, jwks })
        expect(await code(auth)).toBe('invalid_option')
      }
    }
    expect(await code(() => createJwksCache(meta, undefined, { maxAgeMs: Infinity, minRefreshMs: 0 }))).toBe('ok')
  })

  it('sessions: maxAge when signing, now when signing and verifying', async () => {
    for (const v of [Number.NaN, Infinity, -1]) expect(await code(() => signSession({ sub: 'a' }, { secrets, maxAge: v }))).toBe('invalid_option')
    const value = await signSession({ sub: 'a' }, { secrets, maxAge: 0 })
    expect(await verifySession(value, { secrets })).toBeNull()
    expect(await code(() => verifySession(value, { secrets }, Number.NaN))).toBe('invalid_option')
  })

  it('verifyTotp: window, now, lastUsedStep', async () => {
    const secret = generateTotpSecret()
    const now = 1_800_000_000_000
    const step = now / 30_000
    const current = await totp(secret, { now })
    const run = (opts: object) => code(() => verifyTotp(secret, current, { now, ...opts }))
    for (const v of [...BAD, 11, 1.5]) expect(await run({ window: v }), `window ${v}`).toBe('invalid_option')
    for (const v of [Number.NaN, -1, 1.5, 'x', {}]) expect(await run({ lastUsedStep: v }), `lastUsedStep ${String(v)}`).toBe('invalid_option')
    expect(await run({ now: Number.NaN })).toBe('invalid_option')
    expect((await verifyTotp(secret, await totp(secret, { now: now - 300_000 }), { now, window: 10 })).ok).toBe(true)
    // A counter may come back from a database as null, a string or a bigint.
    const last = async (v: unknown) => (await verifyTotp(secret, current, { now, lastUsedStep: v as number })).ok
    for (const v of [undefined, null, step - 1, String(step - 1), BigInt(step - 1)]) expect(await last(v), typeof v).toBe(true)
    for (const v of [step, String(step), BigInt(step)]) expect(await last(v), typeof v).toBe(false)
  })
})

describe('passkeys: an expected challenge is required', () => {
  const rpId = 'app.example'
  const origin = 'https://app.example'
  const clientData = (type: string, challenge?: string) => base64url(new TextEncoder().encode(JSON.stringify({ type, origin, ...(challenge === undefined ? {} : { challenge }) })))

  it.each(['', undefined, null])('%j never matches, for sign-in and registration', async (expected) => {
    for (const sent of [undefined, '']) {
      const common = { challenge: expected as string, origin, rpId }
      const assertion = await verifyAssertion({ authenticatorData: '', clientDataJSON: clientData('webauthn.get', sent), signature: '' }, { ...common, publicKey: {} })
      expect(assertion).toEqual({ ok: false, reason: 'no expected challenge' })
      expect(await verifyRegistration({ attestationObject: '', clientDataJSON: clientData('webauthn.create', sent) }, common)).toEqual({ ok: false, reason: 'no expected challenge' })
    }
  })

  it('a stored signCount that is not a count throws', async () => {
    const input = { authenticatorData: '', clientDataJSON: clientData('webauthn.get', 'x'), signature: '' }
    expect(await code(() => verifyAssertion(input, { challenge: passkeyChallenge(), origin, rpId, publicKey: {}, signCount: Number.NaN }))).toBe('invalid_option')
  })
})

describe('verifyIdToken accepts ID tokens only', () => {
  const meta: OidcMetadata = { issuer: 'https://idp.example', authorization_endpoint: 'https://idp.example/a', token_endpoint: 'https://idp.example/t' }
  const run = async (o: Parameters<typeof idToken>[0], typ?: unknown) => {
    const { token, keys } = await idToken(o, typ)

    return code(() => verifyIdToken(token, keys, meta, { clientId: 'app' }))
  }

  it('by header typ', async () => {
    for (const typ of [undefined, '', null, 'JWT', 'jwt', 'application/JWT', 'id_token+jwt']) expect(await run({}, typ), String(typ)).toBe('ok')
    for (const typ of ['at+jwt', 'application/at+jwt', 'logout+jwt', 'secevent+jwt', 'dpop+jwt', 'xjwt', 'jwt ', 5, {}]) expect(await run({}, typ), String(typ)).toBe('bad_token')
  })

  it('without an events claim', async () => {
    expect(await run({ events: { 'http://schemas.openid.net/event/backchannel-logout': {} } })).toBe('bad_token')
  })
})

/** An ES256 token for client `app` with these claims, and the key set that verifies it. */
async function idToken(claims: Record<string, unknown>, typ?: unknown): Promise<{ token: string; keys: Jwk[] }> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', pair.publicKey)
  const now = Math.floor(Date.now() / 1000)
  const part = (v: object) => base64url(new TextEncoder().encode(JSON.stringify(v)))
  const input = `${part({ alg: 'ES256', kid: 'k', typ })}.${part({ iss: 'https://idp.example', aud: 'app', sub: 'ada', iat: now, exp: now + 300, ...claims })}`
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(input)))

  return { token: `${input}.${base64url(signature)}`, keys: [{ kty, crv, x, y, kid: 'k' } as Jwk] }
}
