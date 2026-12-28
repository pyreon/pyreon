// @vitest-environment happy-dom
/** A sign-in that starts while a reset runs, whoever called that, waits for its end. */
import { batch, effect, registerReset, resetScope } from '@pyreon/reactivity'
import { _loadWhenBack, _resetState } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuth, memoryFlowStore } from '../index'
import type { FlowStore } from '../index'
import { _resetRedirectClaims } from '../redirects'

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const fn of cleanups.splice(0)) fn()
  _resetState().joins = undefined
  _loadWhenBack(false)
  vi.useRealTimers()
  vi.restoreAllMocks()
  _resetRedirectClaims()
  localStorage.clear()
  sessionStorage.clear()
})

function make(name = 'a') {
  const ISSUER = `https://${name}.example`
  const went: string[] = []
  const saved: string[] = []
  const store = memoryFlowStore()
  const flows: FlowStore = { save: (key, flow) => (saved.push(key), store.save(key, flow)), take: (key) => store.take(key) }
  const auth = createAuth({
    metadata: {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/authorize`,
      token_endpoint: `${ISSUER}/token`,
      revocation_endpoint: `${ISSUER}/revoke`,
      end_session_endpoint: `${ISSUER}/logout`,
    },
    client: { clientId: 'c', redirectUri: `https://app.example/${name}` },
    flows,
    binding: 'b'.repeat(43),
    redirect: (url) => void went.push(url),
    fetch: async (url) => (String(url).endsWith('/revoke') ? new Response(null, { status: 200 }) : Response.json({ access_token: `at-${name}`, token_type: 'Bearer', refresh_token: 'rt' })),
  })
  const back = () => `https://app.example/${name}?code=x&state=${new URL(went.at(-1)!).searchParams.get('state')}`
  const signedIn = async () => {
    await auth.signIn()
    await auth.handleCallback(back())
    expect(auth.status()).toBe('signedIn')
    went.length = 0
    saved.length = 0
  }

  return { auth, went, saved, back, signedIn }
}

/** Everything that `auth.status()` was. */
function follow(auth: { status(): string }) {
  const seen: string[] = []
  const e = effect(() => void seen.push(auth.status()))
  cleanups.push(() => e.dispose())

  return seen
}

const later = (ms = 30) => new Promise((r) => setTimeout(r, ms))

describe('a sign-in without await after', () => {
  it('signOut(): one redirect, and the status stays signingIn', async () => {
    const { auth, went, signedIn } = make()
    await signedIn()
    const seen = follow(auth)
    void auth.signOut()
    void auth.signIn()
    expect([auth.status(), auth.pending()]).toEqual(['signingIn', true])
    await later()
    expect(went.map((u) => new URL(u).pathname)).toEqual(['/authorize'])
    expect(seen).toEqual(['signedIn', 'signedOut', 'signingIn'])
    expect(auth.error()).toBeUndefined()
  })

  it("resetScope('user') of the app", async () => {
    const { auth, went, signedIn } = make()
    await signedIn()
    void resetScope('user')
    void auth.signIn()
    await later()
    expect([went.length, auth.status(), auth.tokens()]).toEqual([1, 'signingIn', null])
  })

  it("resetScope('user') in an event handler, which is one update", async () => {
    const { auth, went, signedIn } = make()
    await signedIn()
    batch(() => {
      void resetScope('user')
      void auth.signIn()
    })
    await later()
    expect([went.length, auth.status(), auth.tokens()]).toEqual([1, 'signingIn', null])
  })

  it('signOut() and resetScope() both', async () => {
    const { auth, went, signedIn } = make()
    await signedIn()
    void auth.signOut()
    void resetScope('user')
    void auth.signIn()
    await later()
    expect([went.length, auth.status()]).toEqual([1, 'signingIn'])
  })

  it('signOut() of another provider', async () => {
    const one = make('one')
    const two = make('two')
    await one.signedIn()
    void one.auth.signOut()
    void two.auth.signIn()
    await later()
    expect([two.went.length, two.auth.status(), one.auth.status()]).toEqual([1, 'signingIn', 'signedOut'])
  })
})

it('a callback that starts while the page is being cleared is not lost', async () => {
  const { auth, went, back, signedIn } = make()
  await signedIn()
  await auth.signIn()
  const url = back()
  void resetScope('user')
  await auth.handleCallback(url)
  await later()
  expect([auth.status(), auth.tokens()?.access_token]).toEqual(['signedIn', 'at-a'])
  expect(went).toHaveLength(1)
})

describe('a waiting sign-in is cancelled by', () => {
  it.each(['signOut', 'resetScope'] as const)('%s after it: no flow, no redirect', async (how) => {
    const { auth, went, saved, signedIn } = make()
    await signedIn()
    void auth.signOut()
    const waiting = auth.signIn()
    void (how === 'signOut' ? auth.signOut() : resetScope('user'))
    await waiting
    await later()
    expect([went, saved, auth.status(), auth.error()?.code]).toEqual([[], [], 'signedOut', how === 'signOut' ? undefined : 'cancelled'])
  })

  it('a later sign-in: one redirect', async () => {
    const { auth, went, signedIn } = make()
    await signedIn()
    void auth.signOut()
    void auth.signIn()
    void auth.signIn()
    await later()
    expect(went).toHaveLength(1)
  })
})

it('one that was on its way before the sign-out stays dropped', async () => {
  const { auth, went, signedIn } = make()
  await signedIn()
  const early = auth.signIn()
  void resetScope('user')
  await early
  await later()
  expect([went.length, auth.status(), auth.error()?.code]).toEqual([0, 'signedOut', 'cancelled'])
})

it('it goes to the provider only when the app has cleared too', async () => {
  const { auth, went, signedIn } = make()
  await signedIn()
  let cleared = -1
  cleanups.push(registerReset(async () => {
    await later(40)
    cleared = went.length
  }))
  void auth.signOut()
  await auth.signIn()
  expect([cleared, went.length]).toEqual([0, 1])
})

it('a reset that fails: the sign-in goes on, and the page is not loaded over it', async () => {
  const { auth, went, signedIn } = make()
  await signedIn()
  cleanups.push(registerReset(() => {
    throw new Error('broken')
  }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
  const out = auth.signOut()
  void auth.signIn()
  await expect(out).rejects.toThrow(/1 of the resets failed/)
  await later()
  expect([went.length, auth.status()]).toEqual([1, 'signingIn'])
  expect(reload).not.toHaveBeenCalled()
})

it('a reset that never ends holds it for 5 s, not for ever', async () => {
  const { auth, went, signedIn } = make()
  await signedIn()
  cleanups.push(registerReset(() => new Promise<void>(() => {})))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(location, 'reload').mockImplementation(() => {})
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  auth.signOut().catch(() => {})
  void auth.signIn()
  await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1), { interval: 1 }) // The limit runs from the clearing on.
  await vi.advanceTimersByTimeAsync(4_900)
  expect([went.length, auth.status()]).toEqual([0, 'signingIn'])
  await vi.advanceTimersByTimeAsync(200)
  vi.useRealTimers()
  await later()
  expect([went.length, auth.status()]).toEqual([1, 'signingIn'])
})

it('an effect that signs in whenever nobody is there: the provider logout does not take the page from it', async () => {
  const { auth, went, signedIn } = make()
  await signedIn()
  const e = effect(() => {
    if (auth.status() === 'signedOut') void auth.signIn()
  })
  cleanups.push(() => e.dispose())
  await auth.signOut({ endProviderSession: true })
  await later()
  expect(went.map((u) => new URL(u).pathname)).toEqual(['/authorize'])
})

it('an effect that signs out as soon as a sign-in starts ends it', async () => {
  const { auth, went, saved } = make()
  const e = effect(() => {
    if (auth.status() === 'signingIn') void auth.signOut()
  })
  cleanups.push(() => e.dispose())
  await auth.signIn()
  await later()
  expect([went, saved, auth.status()]).toEqual([[], [], 'signedOut'])
})

it('an instance that is thrown away while its sign-in waits lets go of everything', async () => {
  const before = _resetState().own?.length ?? 0
  const { auth, signedIn } = make()
  await signedIn()
  void auth.signOut()
  const waiting = auth.signIn()
  auth.dispose()
  void auth.signOut()
  await waiting
  await later()
  expect(_resetState().own?.length ?? 0).toBe(before)
})
