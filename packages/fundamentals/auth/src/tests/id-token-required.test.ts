/**
 * An `openid` sign-in must end with a VERIFIED ID token (OIDC Core §3.1.3.3), on every path that
 * produces a session: the authorization-code callback (`createAuth`, `useOidc`) and the refresh.
 * A token response without one used to complete the sign-in with no verified identity and the
 * nonce check skipped (#4930).
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createAuth, memoryFlowStore, useOidc } from '../index'
import { base64url } from '../pkce'
import type { FetchLike, Jwk, OidcMetadata } from '../index'
import { _resetRedirectClaims } from '../redirects'

afterEach(() => _resetRedirectClaims())

const issuer = 'https://idp.example'
const enc = new TextEncoder()
const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))
const nowS = () => Math.floor(Date.now() / 1000)

interface Mode {
  /** Include an ID token in the code-exchange response. */
  codeIdToken: boolean
  /** Include an ID token in a refresh response, for this subject (undefined: none). */
  refreshIdTokenSub: string | undefined
  /** Advertise jwks_uri (an OIDC provider) in discovery. */
  jwks: boolean
}

async function provider(init: Partial<Mode> = {}) {
  const mode: Mode = { codeIdToken: true, refreshIdTokenSub: 'u1', jwks: true, ...init }
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const jwk = { ...((await crypto.subtle.exportKey('jwk', k.publicKey)) as Jwk), kid: 'k1', alg: 'ES256', use: 'sig' }
  const sign = async (claims: object) => {
    const h = base64url(enc.encode(JSON.stringify({ alg: 'ES256', kid: 'k1' })))
    const p = base64url(enc.encode(JSON.stringify(claims)))
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.privateKey, enc.encode(`${h}.${p}`)))

    return `${h}.${p}.${base64url(sig)}`
  }
  let nonce = ''
  let refreshes = 0
  const revoked: string[] = []
  const meta: OidcMetadata = {
    issuer,
    authorization_endpoint: `${issuer}/auth`,
    token_endpoint: `${issuer}/token`,
    revocation_endpoint: `${issuer}/revoke`,
  }
  const fetchImpl: FetchLike = async (u, req) => {
    if (u.endsWith('openid-configuration')) return json(mode.jwks ? { ...meta, jwks_uri: `${issuer}/jwks` } : meta)
    if (u.endsWith('/jwks')) return json({ keys: [jwk] })
    const body = new URLSearchParams(String(req?.body))
    if (u.endsWith('/revoke')) {
      revoked.push(body.get('token') ?? '')
      return new Response('', { status: 200 })
    }
    if (body.get('grant_type') === 'refresh_token') {
      refreshes++
      const sub = mode.refreshIdTokenSub
      const id_token = sub === undefined ? undefined : await sign({ iss: issuer, aud: 'app', sub, exp: nowS() + 300, iat: nowS() })

      return json({ access_token: `at-r${refreshes}`, token_type: 'Bearer', expires_in: 60, ...(id_token ? { id_token } : {}) })
    }
    const id_token = mode.codeIdToken ? await sign({ iss: issuer, aud: 'app', sub: 'u1', email: 'a@example.com', exp: nowS() + 300, iat: nowS(), nonce }) : undefined

    return json({ access_token: 'at0', refresh_token: 'rt0', token_type: 'Bearer', expires_in: 60, ...(id_token ? { id_token } : {}) })
  }

  return { mode, fetchImpl, revoked, setNonce: (n: string) => (nonce = n) }
}

async function signedIn(p: Awaited<ReturnType<typeof provider>>, scope?: string) {
  const redirects: string[] = []
  const auth = createAuth({
    issuer,
    client: { clientId: 'app', redirectUri: 'https://app.example/cb', ...(scope === undefined ? {} : { scope }) },
    flows: memoryFlowStore(),
    binding: 'b1',
    redirect: (u) => redirects.push(u),
    fetch: p.fetchImpl,
  })
  await auth.signIn()
  const url = new URL(redirects[0]!)
  p.setNonce(url.searchParams.get('nonce')!)
  await auth.handleCallback(`https://app.example/cb?code=c&state=${url.searchParams.get('state')}`)

  return auth
}

describe('an openid sign-in requires an ID token (#4930)', () => {
  it('createAuth: a token response without id_token fails the sign-in and discards the tokens', async () => {
    const p = await provider({ codeIdToken: false })
    const auth = await signedIn(p)
    expect(auth.status()).toBe('error')
    expect(auth.error()?.code).toBe('missing_id_token')
    expect(auth.error()?.message).toMatch(/^\[Pyreon\] auth: /)
    expect(auth.tokens()).toBeNull()
    expect(auth.claims()).toBeNull()
    // The issued tokens are revoked like any other failed exchange's.
    await Promise.resolve()
    expect(p.revoked.sort()).toEqual(['at0', 'rt0'])
  })

  it('useOidc: the same response never reports authenticated', async () => {
    const p = await provider({ codeIdToken: false })
    const redirects: string[] = []
    const auth = useOidc({
      issuer,
      clientId: 'app',
      redirectUri: 'https://app.example/cb',
      flows: memoryFlowStore(),
      redirect: (u) => redirects.push(u),
      fetch: p.fetchImpl,
    })
    await auth.signIn()
    const url = new URL(redirects[0]!)
    p.setNonce(url.searchParams.get('nonce')!)
    await auth.handleCallback(`https://app.example/cb?code=c&state=${url.searchParams.get('state')}`)
    expect(auth.isAuthenticated()).toBe(false)
    expect(auth.error()).toBe('missing_id_token')
    expect(auth.accessToken()).toBeNull()
  })

  it('a scope without openid is plain OAuth 2.0: no ID token needed, no claims', async () => {
    const p = await provider({ codeIdToken: false })
    const auth = await signedIn(p, 'read:user')
    expect(auth.status()).toBe('signedIn')
    expect(auth.claims()).toBeNull()
    expect(auth.tokens()?.access_token).toBe('at0')
  })

  it('a provider that publishes no jwks_uri is OAuth 2.0-only: no ID token needed', async () => {
    const p = await provider({ codeIdToken: false, jwks: false })
    const auth = await signedIn(p)
    expect(auth.status()).toBe('signedIn')
    expect(auth.claims()).toBeNull()
  })
})

describe('refresh and the ID token (#4930)', () => {
  it('a refresh response may omit the ID token (OIDC Core §12.2): identity and logout hint are kept', async () => {
    const p = await provider()
    const auth = await signedIn(p)
    const idToken = auth.tokens()?.id_token
    expect(idToken).toBeTypeOf('string')
    p.mode.refreshIdTokenSub = undefined
    await auth.refresh()
    expect(auth.status()).toBe('signedIn')
    expect(auth.tokens()?.access_token).toBe('at-r1')
    expect(auth.claims()?.sub).toBe('u1')
    expect(auth.tokens()?.id_token).toBe(idToken)
  })

  it('a refreshed ID token for another subject ends the session', async () => {
    const p = await provider()
    const auth = await signedIn(p)
    p.mode.refreshIdTokenSub = 'mallory'
    await auth.refresh()
    expect(auth.error()?.code).toBe('subject_changed')
    expect(auth.tokens()).toBeNull()
  })

  it('a refresh cannot attach an identity to a session that was signed in without one', async () => {
    const p = await provider({ codeIdToken: false })
    const auth = await signedIn(p, 'read:user')
    expect(auth.claims()).toBeNull()
    p.mode.refreshIdTokenSub = 'u1'
    await auth.refresh()
    expect(auth.error()?.code).toBe('subject_changed')
    expect(auth.claims()).toBeNull()
    expect(auth.tokens()).toBeNull()
  })
})
