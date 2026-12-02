// Fixes from the fifth security review of PR #4773 (rv-4773/probe-r5.ts, as tests).
import { afterEach, describe, expect, it } from 'vitest'
import { createAuth, memoryFlowStore, useOidc } from '../index'
import type { FetchLike, Jwk, OidcMetadata } from '../index'
import { base64url } from '../pkce'
import { _resetRedirectClaims } from '../redirects'

afterEach(() => _resetRedirectClaims())

const json = (b: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(b), { status }))

const meta: OidcMetadata = {
  issuer: 'https://idp.example',
  authorization_endpoint: 'https://idp.example/a',
  token_endpoint: 'https://idp.example/t',
  jwks_uri: 'https://idp.example/jwks',
}

const B = 'b'.repeat(43)

describe('a refresh whose ID token cannot be verified yet', () => {
  it('keeps the rotated refresh token, so the retry does not present the spent one', async () => {
    // A real OpenID Connect session: signed in with a verified ID token. The provider then rotates
    // its signing key, and the first refresh brings an ID token signed with the new key while the
    // key set is unreachable — the token endpoint has already rotated the refresh token.
    const enc = new TextEncoder()
    const gen = async (kid: string) => {
      const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
      const jwk = { ...((await crypto.subtle.exportKey('jwk', k.publicKey)) as Jwk), kid, alg: 'ES256', use: 'sig' }
      const sign = async (claims: object) => {
        const h = base64url(enc.encode(JSON.stringify({ alg: 'ES256', kid })))
        const p = base64url(enc.encode(JSON.stringify(claims)))
        const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.privateKey, enc.encode(`${h}.${p}`)))

        return `${h}.${p}.${base64url(sig)}`
      }

      return { jwk, sign }
    }
    const k1 = await gen('k1')
    const k2 = await gen('k2')
    const nowS = () => Math.floor(Date.now() / 1000)
    const idToken = (signer: typeof k1, extra: object = {}) =>
      signer.sign({ iss: meta.issuer, aud: 'c', sub: 'u1', exp: nowS() + 300, iat: nowS(), ...extra })
    const presented: string[] = []
    let jwksUp = true
    let rotated = false
    let nonce = ''
    let n = 0
    const f: FetchLike = async (u, init) => {
      if (u.endsWith('/jwks')) return jwksUp ? json({ keys: rotated ? [k1.jwk, k2.jwk] : [k1.jwk] }) : json({}, 503)
      const body = new URLSearchParams(String(init?.body))
      if (body.get('grant_type') === 'authorization_code') {
        return json({ access_token: 'at0', token_type: 'Bearer', refresh_token: 'rt0', id_token: await idToken(k1, { nonce }) })
      }
      presented.push(body.get('refresh_token')!)
      n++
      // The first refresh rotates AND returns an ID token (whose keys are unreachable); the retry returns none.
      return json({ access_token: `at${n}`, token_type: 'Bearer', refresh_token: `rt${n}`, ...(n === 1 ? { id_token: await idToken(k2) } : {}) })
    }
    let loc = ''
    const auth = createAuth({ metadata: meta, client: { clientId: 'c', redirectUri: 'https://app.example/cb' }, flows: memoryFlowStore(), binding: B, redirect: (u) => (loc = u), fetch: f, jwks: { minRefreshMs: 0 } })
    await auth.signIn()
    nonce = new URL(loc).searchParams.get('nonce')!
    await auth.handleCallback(`https://app.example/cb?code=x&state=${new URL(loc).searchParams.get('state')}`)
    expect(auth.status()).toBe('signedIn')
    expect(auth.claims()?.sub).toBe('u1')
    jwksUp = false
    rotated = true
    await auth.refresh()
    expect(auth.error()?.code).toBe('jwks_failed')
    expect(auth.status()).toBe('error')
    expect(auth.claims()?.sub).toBe('u1')
    jwksUp = true
    await auth.refresh()
    expect(presented).toEqual(['rt0', 'rt1'])
    expect(auth.status()).toBe('signedIn')
    expect(auth.claims()?.sub).toBe('u1')
  })
})

describe('useOidc().accessToken()', () => {
  it('never returns an expired token', async () => {
    let expiresIn = 3600
    const f: FetchLike = async (u) => (u.endsWith('openid-configuration') ? json(meta) : json({ access_token: 'at', token_type: 'Bearer', expires_in: expiresIn }))
    let loc = ''
    // No openid scope: the provider's token response carries no ID token (see id-token-required.test.ts).
    const auth = useOidc({ issuer: meta.issuer, clientId: 'c', redirectUri: 'https://app.example/cb', scope: 'profile', fetch: f, flows: memoryFlowStore(), redirect: (u) => (loc = u) })
    const signIn = async () => {
      await auth.signIn()
      await auth.handleCallback(`https://app.example/cb?code=x&state=${new URL(loc).searchParams.get('state')}`)
    }
    await signIn()
    expect(auth.accessToken()).toBe('at')
    expiresIn = -1 // a token that has already expired
    await signIn()
    expect(auth.status()).toBe('signedIn')
    expect(auth.accessToken()).toBeNull()
  })
})
