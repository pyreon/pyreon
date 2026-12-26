// @vitest-environment happy-dom
/** `signOut()` clears everything of the user in every package, and `resetScope('user')` signs out here. */
import { batch, effect, registerReset, renderEffect, resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _holdsUntil, _loadWhenBack, _resetState } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuth, memoryFlowStore } from '../index'
import type { FetchLike } from '../index'
import { _resetRedirectClaims } from '../redirects'

const ISSUER = 'https://idp.example'
const cleanups: (() => void)[] = []

afterEach(() => {
  for (const fn of cleanups.splice(0)) fn()
  _resetState().joins = undefined
  _loadWhenBack(false)
  vi.restoreAllMocks()
  _resetRedirectClaims()
  localStorage.clear()
})

/** An instance signed in as a user, and the order in which things happen. */
async function signedIn(options: { fetch?: FetchLike; endSession?: string | null | undefined; saveFails?: () => boolean } = {}) {
  const log: string[] = []
  let location = ''
  const fetch: FetchLike = async (url, init) => {
    if (String(url).endsWith('/revoke')) {
      if (!log.includes('revoked')) log.push('revoked') // Once for both tokens.
      init?.signal?.throwIfAborted()

      return new Response(null, { status: 200 })
    }

    return Response.json({ access_token: 'at-A', token_type: 'Bearer', refresh_token: 'rt-A' })
  }
  const flows = memoryFlowStore()
  let isFirst = true
  const auth = createAuth({
    metadata: {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/authorize`,
      token_endpoint: `${ISSUER}/token`,
      revocation_endpoint: `${ISSUER}/revoke`,
      ...(options.endSession !== null && { end_session_endpoint: options.endSession ?? `${ISSUER}/logout` }),
    },
    client: { clientId: 'c', redirectUri: 'https://app.example/cb' },
    flows: {
      take: (key) => flows.take(key),
      save: async (key, flow) => {
        if (!isFirst && options.saveFails?.()) throw new Error('full')
        isFirst = false
        await flows.save(key, flow)
      },
    },
    binding: 'b'.repeat(43),
    redirect: (url) => log.push(`to ${new URL((location = url)).pathname}`),
    fetch: options.fetch ?? fetch,
  })
  const signIn = async (): Promise<void> => {
    await auth.signIn()
    await auth.handleCallback(`https://app.example/cb?code=x&state=${new URL(location).searchParams.get('state')}`)
  }
  await signIn()
  expect(auth.status()).toBe('signedIn')
  log.length = 0
  cleanups.push(registerReset(async () => {
    log.push('clearing')
    await new Promise((resolve) => setTimeout(resolve, 5))
    log.push('cleared')
  }))

  return { auth, log, signIn }
}

describe('signOut()', () => {
  it('clears everything of the user, and only then goes to the provider', async () => {
    const { auth, log } = await signedIn()
    const done = auth.signOut({ endProviderSession: true })
    expect(auth.tokens()).toBeNull()

    expect(await done).toEqual({ revoked: true, error: undefined })
    expect(log).toEqual(['clearing', 'cleared', 'revoked', 'to /logout'])
  })

  it('from an event handler too: the reset does not end the revocation', async () => {
    const { auth, log } = await signedIn()
    let done: Promise<unknown> | undefined
    batch(() => (done = auth.signOut()))
    expect(await done).toEqual({ revoked: true, error: undefined })
    expect(log).toEqual(['clearing', 'cleared', 'revoked'])
  })

  describe('a sign-in that starts before the page is cleared', () => {
    it('waits for that, and then goes to the provider', async () => {
      const { auth, log } = await signedIn()
      void auth.signOut({ revokeTokens: false })
      await auth.signIn()

      expect([auth.status(), auth.error()]).toEqual(['signingIn', undefined])
      expect(log).toEqual(['clearing', 'cleared', 'to /authorize'])
    })

    it('ends signed in', async () => {
      const { auth, signIn } = await signedIn()
      void auth.signOut({ revokeTokens: false })
      await signIn()
      expect(auth.status()).toBe('signedIn')
      expect(auth.tokens()?.access_token).toBe('at-A')
    })

    it('goes there once, after the last of two sign-outs', async () => {
      const { auth, log } = await signedIn()
      const all = [0, 1].flatMap(() => [auth.signOut({ revokeTokens: false }), auth.signIn()])
      await Promise.all(all)

      expect(auth.status()).toBe('signingIn')
      expect(log.filter((line) => line === 'to /authorize')).toHaveLength(1)
      expect(log.at(-1)).toBe('to /authorize')
    })

    it('goes there also when nobody was signed in', async () => {
      const { auth, log } = await signedIn()
      await auth.signOut({ revokeTokens: false })
      log.length = 0
      void auth.signOut()
      await auth.signIn()

      expect(auth.status()).toBe('signingIn')
      expect(log).toEqual(['clearing', 'cleared', 'to /authorize'])
    })

    it.each([
      ['goes there, which leaves the page behind', false],
      ['and fails as well: the page is loaded again, because it is empty', true],
    ])('when the page could not be cleared, %s', async (_what, fails) => {
      const { auth, log } = await signedIn({ saveFails: () => fails })
      cleanups.push(registerReset(() => {
        throw new Error('broken')
      }))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      vi.spyOn(location, 'reload').mockImplementation(() => void log.push('reload'))
      const [left] = await Promise.allSettled([auth.signOut({ revokeTokens: false }), auth.signIn()])

      expect(left).toMatchObject({ status: 'rejected', reason: { message: expect.stringContaining('1 of the resets failed') } })
      expect(auth.status()).toBe(fails ? 'error' : 'signingIn')
      expect(log).toEqual(['clearing', 'cleared', fails ? 'reload' : 'to /authorize'])
    })

    it('does not start when the user signs out again', async () => {
      const { auth, log } = await signedIn()
      void auth.signOut({ revokeTokens: false })
      const dropped = auth.signIn()
      await Promise.all([dropped, auth.signOut()])

      expect(auth.status()).toBe('signedOut')
      expect(log).not.toContain('to /authorize')
    })
  })

  describe('a part of the page that reads the claims of whoever is there', () => {
    async function put(where: 'inside' | 'outside') {
      const { auth } = await signedIn()
      auth.claims.set({ sub: '1', name: 'ada' } as never)
      const heard = vi.fn()
      setErrorHandler(heard)
      // oxlint-disable-next-line no-console
      cleanups.push(() => setErrorHandler((error) => console.error('[pyreon] Unhandled effect error:', error)))
      const shown = signal(true)
      let there = true
      if (where === 'inside') {
        cleanups.push(_holdsUntil(() => {
          shown.set(false)

          return () => {}
        }, 'page'))
      }
      let name: unknown
      const page = effect(() => {
        there = shown()

        return there ? renderEffect(() => void (name = auth.claims()!.name)) : undefined
      })
      cleanups.push(() => page.dispose())
      expect(name).toBe('ada')

      return { auth, heard, isThere: () => there }
    }

    it('leaves with the user, and never sees nobody', async () => {
      const { auth, heard, isThere } = await put('inside')
      const done = auth.signOut()
      expect([auth.claims(), isThere()]).toEqual([null, false])
      await expect(done).resolves.toEqual({ revoked: true, error: undefined })
      expect(heard).not.toHaveBeenCalled()
    })

    it('that does not leave still shows the name: it rejects, and the page is loaded again', async () => {
      const { auth, heard } = await put('outside')
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
      await expect(auth.signOut()).rejects.toThrow(/1 of the resets failed/)
      expect(reload).toHaveBeenCalledOnce()
      expect(heard).not.toHaveBeenCalled()
      _resetState().joins = undefined
    })
  })

  it('when a reset fails: the rest still happens, then it rejects', async () => {
    const { auth, log } = await signedIn()
    cleanups.push(registerReset(() => {
      throw new Error('broken')
    }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
    await expect(auth.signOut({ endProviderSession: true })).rejects.toThrow(/1 of the resets failed/)
    expect(reload).not.toHaveBeenCalled() // The provider's page is a document of its own.
    expect(log).toEqual(['clearing', 'cleared', 'revoked', 'to /logout'])
    // The visitor chose to stay, or came back: this page is empty.
    window.dispatchEvent(new Event('click'))
    expect(reload).toHaveBeenCalledOnce()
  })

  it('when a reset fails, a click while the provider is told does not cut that off', async () => {
    const { auth, log } = await signedIn()
    cleanups.push(registerReset(() => {
      throw new Error('broken')
    }))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
    const push = log.push.bind(log)
    log.push = (...lines) => {
      if (lines.includes('revoked')) window.dispatchEvent(new Event('click'))

      return push(...lines)
    }
    await expect(auth.signOut({ endProviderSession: true })).rejects.toThrow(/1 of the resets failed/)
    expect([...log]).toEqual(['clearing', 'cleared', 'revoked', 'to /logout'])
    expect(reload).not.toHaveBeenCalled()
  })
})

it.each([
  ['only of the app', undefined, {}],
  ['of a provider that has no address for it', null, { endProviderSession: true }],
  ['of a provider whose address is refused', 'http://idp.example/logout', { endProviderSession: true }],
])('when a reset fails and nobody leaves the page (a sign-out %s), it is loaded again: it is empty', async (_what, endSession, options) => {
  const { auth, log } = await signedIn({ endSession })
  cleanups.push(registerReset(() => {
    throw new Error('broken')
  }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const reload = vi.spyOn(location, 'reload').mockImplementation(() => void log.push('reload'))
  await expect(auth.signOut(options)).rejects.toThrow(endSession ? /https/ : /1 of the resets failed/)
  expect(log).toEqual(['clearing', 'cleared', 'revoked', 'reload'])
  reload.mockRestore()
})

it('a sign-in counts as use of a document that was just loaded because a reset had failed', async () => {
  _resetState().startedOver = Date.now() // Now, a reset that fails is reported and loads nothing.
  const { auth } = await signedIn()
  cleanups.push(registerReset(() => {
    throw new Error('broken')
  }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
  await expect(auth.signOut()).rejects.toThrow(/1 of the resets failed/)
  expect(reload).toHaveBeenCalledOnce()
  reload.mockRestore()
})

/** What nobody holds any more is really gone. */
const collect = async (): Promise<void> => {
  await new Promise((r) => setTimeout(r))
  globalThis.gc!()
}

describe("resetScope('user')", () => {
  it('signs out an app that kept only parts of the instance', async () => {
    const parts = async () => {
      const { tokens, status } = (await signedIn()).auth

      return { tokens, status }
    }
    const { tokens, status } = await parts()
    await collect()
    expect(tokens()).not.toBeNull()
    await resetScope('user')
    expect([tokens(), status()]).toEqual([null, 'signedOut'])
  })

  it('lets go of a disposed instance, at once or when its session has ended', async () => {
    const held = (): number => _resetState().own?.length ?? 0
    const { auth, signIn } = await signedIn()
    const before = held()
    auth.dispose()
    expect(held()).toBe(before)
    await resetScope('user')
    expect(auth.tokens()).toBeNull()
    expect(held()).toBe(before - 1)
    await signIn() // Used again after all.
    expect(held()).toBe(before)
    await resetScope('user')
    auth.dispose()
    expect(held()).toBe(before - 1)
  })

  it.each(['a refresh', 'a sign-in'])('ends the session here, also with %s in flight', async (inFlight) => {
    const answers: ((_: Response) => void)[] = []
    let calls = 0
    const { auth, signIn } = await signedIn({
      fetch: () => (calls++ === 0 ? Promise.resolve(Response.json({ access_token: 'at-A', token_type: 'Bearer', refresh_token: 'rt-A' })) : new Promise((resolve) => answers.push(resolve))),
    })
    const working = inFlight === 'a refresh' ? auth.refresh() : signIn()
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    await resetScope('user')
    // A sign-in that the user waits for says why nothing came of it.
    const nobody = inFlight === 'a refresh' ? ['signedOut', null, undefined] : ['signedOut', null, 'cancelled']
    const now = () => [auth.status(), auth.tokens(), auth.error()?.code]
    expect(now()).toEqual(nobody)

    for (const answer of answers) answer(Response.json({ access_token: 'at-A2', token_type: 'Bearer' }))
    await working
    expect(now()).toEqual(nobody)
  })
})
