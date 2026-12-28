/** `late-answer.test.ts` on a server: many users, one process, and some have one `sessionStorage` for all of them. */
import { afterEach, expect, it, vi } from 'vitest'
import { createAuth, memoryFlowStore } from '../index'
import type { FlowStore } from '../index'
import { _resetRedirectClaims } from '../redirects'

const ISSUER = 'https://idp.example'

afterEach(() => {
  vi.unstubAllGlobals()
  _resetRedirectClaims()
})

/** What one request of the browser with this `binding` makes. */
function request(flows: FlowStore, binding: string) {
  let went = ''
  const auth = createAuth({
    metadata: { issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorize`, token_endpoint: `${ISSUER}/token` },
    client: { clientId: 'c', redirectUri: 'https://app.example/cb', scope: 'profile' },
    flows,
    binding: binding.repeat(43),
    redirect: (url) => (went = url),
    fetch: async () => Response.json({ access_token: 'at', token_type: 'Bearer' }),
  })

  return { auth, answer: () => `/cb?code=c&state=${new URL(went).searchParams.get('state')}` }
}

it('the sign-out of one user leaves the sign-in of another with the same client alone', async () => {
  const shared = new Map<string, string>()
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => shared.get(key) ?? null, setItem: (key: string, value: string) => shared.set(key, value) })
  const flows = memoryFlowStore()
  const ada = request(flows, 'a')
  const bob = request(flows, 'b')
  await ada.auth.signIn()
  await bob.auth.signIn()
  await request(flows, 'a').auth.signOut()
  const back = request(flows, 'b')
  await back.auth.handleCallback(bob.answer())

  expect([back.auth.status(), shared.size]).toEqual(['signedIn', 0])
})
