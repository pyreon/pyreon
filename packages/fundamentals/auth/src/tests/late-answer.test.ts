// @vitest-environment happy-dom
/**
 * The provider answers a sign-in after `signOut()`: a popup, a hidden frame, "Back" to the app and "Forward"
 * again. What a server does is in `late-answer-server.test.ts`.
 */
import { resetScope } from '@pyreon/reactivity'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAuth, memoryFlowStore, sessionStorageFlowStore, useOidc } from '../index'
import type { FetchLike, FlowStore, PendingFlow } from '../index'
import { _resetRedirectClaims } from '../redirects'

const ISSUER = 'https://idp.example'

const METADATA = {
  issuer: ISSUER,
  authorization_endpoint: `${ISSUER}/authorize`,
  token_endpoint: `${ISSUER}/token`,
  jwks_uri: `${ISSUER}/jwks`,
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const YEAR = 365 * 24 * HOUR

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  _resetRedirectClaims()
  sessionStorage.clear()
})

interface Options {
  flows?: FlowStore
  /** The provider's configuration has to be asked for. */
  discovery?: () => void | Promise<void>
  clientId?: string
  redirectUri?: string
}

/** One document of the app. */
function make({ flows = memoryFlowStore(), discovery, clientId = 'c', redirectUri = 'https://app.example/cb' }: Options = {}) {
  const went: string[] = []
  const codes: string[] = []
  const fetch: FetchLike = async (url, init) => {
    if (String(url).endsWith('/openid-configuration')) {
      await discovery?.()

      return Response.json(METADATA)
    }
    codes.push(new URLSearchParams(String(init?.body)).get('code') ?? '')

    return Response.json({ access_token: 'at', token_type: 'Bearer' })
  }
  const auth = createAuth({
    ...(discovery ? { issuer: ISSUER } : { metadata: METADATA }),
    client: { clientId, redirectUri, scope: 'profile' },
    flows,
    binding: 'b'.repeat(43),
    redirect: (url) => void went.push(url),
    fetch,
  })
  const answer = (n = went.length - 1) => `${redirectUri}?code=c${n}&state=${new URL(went[n]!).searchParams.get('state')}`

  return { auth, went, codes, flows, answer }
}

type Made = ReturnType<typeof make>

/** What came of the answer `url` in this document, and the codes it sent. */
async function outcome({ auth, codes }: Made, url: string): Promise<[string, string[]]> {
  await auth.handleCallback(url)

  return [auth.error()?.code ?? auth.status(), codes]
}

describe('after signOut() the answer to an earlier sign-in', () => {
  it('signs nobody in, and its code goes nowhere', async () => {
    const page = make()
    await page.auth.signIn()
    await page.auth.signOut()

    expect(await outcome(page, page.answer())).toEqual(['unknown_flow', []])
    expect([page.auth.status(), page.auth.tokens()]).toEqual(['error', null])
  })

  it('also when it was the older of two', async () => {
    const page = make()
    await page.auth.signIn()
    await page.auth.signIn()
    await page.auth.signOut()

    expect(await outcome(page, page.answer(0))).toEqual(['unknown_flow', []])
    expect(await outcome(page, page.answer(1))).toEqual(['unknown_flow', []])
  })

  it('also when it is there already, and the provider is still asked for its configuration', async () => {
    const first = make()
    await first.auth.signIn()
    let go: (() => void) | undefined
    const page = make({ flows: first.flows, discovery: () => new Promise((resolve) => (go = resolve)) })
    const answering = page.auth.handleCallback(first.answer())
    await vi.waitFor(() => expect(go).toBeDefined())
    await page.auth.signOut()
    go!()
    await answering

    expect([page.auth.status(), page.auth.error(), page.codes]).toEqual(['signedOut', undefined, []])
  })

  it('also when it came once before, while the provider was unreachable', async () => {
    let isOffline = true
    const first = make()
    await first.auth.signIn()
    const page = make({
      flows: first.flows,
      discovery: () => {
        if (isOffline) throw new TypeError('offline')
      },
    })
    expect(await outcome(page, first.answer())).toEqual(['network_error', []])
    await page.auth.signOut()
    isOffline = false

    expect(await outcome(page, first.answer())).toEqual(['unknown_flow', []])
  })

  it('also with useOidc', async () => {
    const went: string[] = []
    const auth = useOidc({
      issuer: ISSUER,
      clientId: 'c',
      redirectUri: 'https://app.example/cb',
      scope: 'profile',
      redirect: (url) => void went.push(url),
      fetch: async () => Response.json(METADATA),
    })
    await auth.signIn()
    expect(auth.error()).toBeUndefined()
    await auth.signOut()
    await auth.handleCallback(`https://app.example/cb?code=x&state=${new URL(went[0]!).searchParams.get('state')}`)

    expect([auth.status(), auth.error()]).toEqual(['error', 'unknown_flow'])
  })

  it.each([
    ['sessionStorage', () => sessionStorageFlowStore()],
    ['a store of the app', () => memoryFlowStore()],
  ])('also when another document of the tab signed out: flows in %s', async (_name, store) => {
    const before = make({ flows: store() })
    await before.auth.signIn()
    await make({ flows: before.flows }).auth.signOut()

    expect(await outcome(make({ flows: before.flows }), before.answer())).toEqual(['unknown_flow', []])
  })

  it('also in a page that was made before that and comes back out of the cache of the browser', async () => {
    const before = make()
    await before.auth.signIn()
    await make({ flows: before.flows }).auth.signOut()

    expect(await outcome(before, before.answer())).toEqual(['unknown_flow', []])
  })

  it('also when a page and its hidden frame take turns', async () => {
    const page = make()
    const frame = make({ flows: page.flows })
    await page.auth.signIn()
    await frame.auth.signIn()
    await page.auth.signOut()
    await frame.auth.signIn()
    await frame.auth.signOut()
    await page.auth.signIn()

    expect(await outcome(frame, frame.answer(0))).toEqual(['unknown_flow', []])
    expect(await outcome(frame, frame.answer(1))).toEqual(['unknown_flow', []])
    expect(await outcome(frame, page.answer(0))).toEqual(['unknown_flow', []])
    expect(await outcome(frame, page.answer(1))).toEqual(['signedIn', ['c1']])
  })

  it("also after a later resetScope('user')", async () => {
    const before = make()
    await before.auth.signIn()
    await before.auth.signOut()
    await resetScope('user')
    await resetScope('user')

    expect(await outcome(make({ flows: before.flows }), before.answer())).toEqual(['unknown_flow', []])
  })

  it('also when the next sign-in is on its way', async () => {
    const page = make()
    await page.auth.signIn()
    void page.auth.signOut()
    await page.auth.signIn()

    expect(await outcome(page, page.answer(0))).toEqual(['unknown_flow', []])
    expect(await outcome(page, page.answer(1))).toEqual(['signedIn', ['c1']])
  })
})

it('signOut() asks nothing of the store, so it waits for none', async () => {
  const never = new Promise<never>(() => {})
  const { auth } = make({ flows: { save: () => {}, take: () => never } })
  await auth.signIn()

  expect(await auth.signOut()).toEqual({ revoked: false, error: undefined })
})

describe('the answer is still good', () => {
  it('for the older one of two attempts', async () => {
    const page = make()
    await page.auth.signIn()
    await page.auth.signIn()

    expect(await outcome(page, page.answer(0))).toEqual(['signedIn', ['c0']])
  })

  it.each([
    ['the page was disposed', ({ auth }: Made) => auth.dispose()],
    // The page is on its way to the provider, and a request that ended meanwhile may have called this.
    ["resetScope('user') ran", () => resetScope('user')],
    ['another client of the tab signed out', () => make({ clientId: 'other' }).auth.signOut()],
  ])('in the next document, when %s', async (_what, then) => {
    const before = make()
    await before.auth.signIn()
    await then(before)

    expect(await outcome(make({ flows: before.flows }), before.answer())).toEqual(['signedIn', ['c0']])
  })
})

describe('what was first', () => {
  let now = 0
  beforeEach(() => {
    now = 1_800_000_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
  })

  const MOVES: [string, number][] = [
    ['stands still', 0],
    ['goes back', -HOUR],
    ['goes back by minutes', -5 * MINUTE],
    ['goes ahead by minutes', 5 * MINUTE],
  ]

  it.each(MOVES)('a clock that %s before the sign-out does not make the earlier sign-in the later one', async (_how, by) => {
    const before = make()
    await before.auth.signIn()
    now += by
    await make({ flows: before.flows }).auth.signOut()

    expect(await outcome(before, before.answer())).toEqual(['unknown_flow', []])
  })

  it.each(MOVES)('a clock that %s after the sign-out does not make the new sign-in the earlier one', async (_how, by) => {
    const before = make()
    await before.auth.signOut()
    now += by
    await before.auth.signIn()

    expect(await outcome(make({ flows: before.flows }), before.answer())).toEqual(['signedIn', ['c0']])
  })

  it.each([
    ['cuts off', Math.floor],
    ['rounds up', Math.ceil],
  ])('nor does a store that %s the part below a second', async (_how, whole) => {
    now += 400
    const kept = memoryFlowStore()
    const flows: FlowStore = {
      save: (key, flow) => kept.save(key, { ...flow, createdAt: whole(flow.createdAt / 1000) * 1000 }),
      take: kept.take,
    }
    const page = make({ flows })
    await page.auth.signIn()
    now += 100
    void page.auth.signOut()
    await page.auth.signIn()

    expect(await outcome(page, page.answer(0))).toEqual(['unknown_flow', []])
    expect(await outcome(page, page.answer(1))).toEqual(['signedIn', ['c1']])
  })

  it('two attempts in the moment after a sign-out are both good', async () => {
    const page = make()
    await page.auth.signOut()
    await page.auth.signIn()
    await page.auth.signIn()

    expect(await outcome(make({ flows: page.flows }), page.answer(0))).toEqual(['signedIn', ['c0']])
    expect(await outcome(make({ flows: page.flows }), page.answer(1))).toEqual(['signedIn', ['c1']])
  })

  it('a flow has its ten minutes, and the hour a clock went back on top', async () => {
    const page = make()
    await page.auth.signOut()
    await page.auth.signIn()
    now -= HOUR
    await page.auth.signIn()
    await page.auth.signIn()
    now += 9 * MINUTE
    expect(await outcome(make({ flows: page.flows }), page.answer(1))).toEqual(['signedIn', ['c1']])
    now += HOUR + 2 * MINUTE

    expect(await outcome(make({ flows: page.flows }), page.answer(2))).toEqual(['flow_expired', []])
  })

  it('a sign-in works in a tab whose clock was years ahead, and so does the next sign-out', async () => {
    const page = make()
    now += 10 * YEAR
    await page.auth.signOut()
    now -= 10 * YEAR
    await page.auth.signIn()
    await page.auth.signIn()
    expect(await outcome(make({ flows: page.flows }), page.answer(0))).toEqual(['signedIn', ['c0']])
    await make({ flows: page.flows }).auth.signOut()

    expect(await outcome(make({ flows: page.flows }), page.answer(1))).toEqual(['unknown_flow', []])
  })

  it('a sign-in that starts after a clock was set back leaves the pending ones of other clients in sessionStorage', async () => {
    const flows = sessionStorageFlowStore()
    const page = make({ flows })
    await page.auth.signOut()
    now -= HOUR
    const other = make({ flows, clientId: 'other' })
    await other.auth.signIn()
    await page.auth.signIn()

    expect(await outcome(make({ flows, clientId: 'other' }), other.answer())).toEqual(['signedIn', ['c0']])
  })
})

describe('without a sessionStorage that can be used', () => {
  const denied = vi.fn()
  const refuse = (name: string) => () => {
    denied()
    throw new DOMException(name, name)
  }

  it.each([
    ['blocked', () => vi.spyOn(globalThis, 'sessionStorage', 'get').mockImplementation(refuse('SecurityError'))],
    // What was noted while there was room for it can still be read.
    ['full', () => vi.stubGlobal('sessionStorage', { length: 0, key: () => null, getItem: () => '1 1', setItem: refuse('QuotaExceededError'), removeItem: () => {} })],
  ])('%s: the page that signed out refuses the answer, and a new sign-in works, also in the next document', async (_why, breaks) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000)
    denied.mockClear()
    breaks()
    const page = make()
    await page.auth.signIn()
    await page.auth.signOut().catch(() => {}) // The rest of the disk cannot be cleared then.
    expect(denied).toHaveBeenCalled()
    expect(await outcome(page, page.answer(0))).toEqual(['unknown_flow', []])
    await page.auth.signIn()
    await page.auth.signIn()

    expect(await outcome(make({ flows: page.flows }), page.answer(1))).toEqual(['signedIn', ['c1']])
    expect(await outcome(page, page.answer(2))).toEqual(['signedIn', ['c2']])
  })

  it.each(['x y', 'NaN NaN', 'Infinity Infinity', '1e999 1e999', '9e300 9e300', '1.5 1.5', '-1', ' ', '{}'])('a damaged note (%s) counts as none', async (note) => {
    await make().auth.signOut()
    const [name] = Object.keys(sessionStorage).filter((key) => key.startsWith('pyreon.auth.order.'))
    sessionStorage.setItem(name!, note)
    const page = make()
    await page.auth.signIn()
    await page.auth.signIn()
    expect(await outcome(make({ flows: page.flows }), page.answer(0))).toEqual(['signedIn', ['c0']])
    await make({ flows: page.flows }).auth.signOut()

    expect(await outcome(make({ flows: page.flows }), page.answer(1))).toEqual(['unknown_flow', []])
    expect(sessionStorage.getItem(name!)).toMatch(/^\d{13} \d{13}$/)
  })
})

it('a flow keeps the fields it has', async () => {
  let saved: PendingFlow | undefined
  const page = make({ flows: { save: (_key, flow) => void (saved = flow), take: () => null } })
  await page.auth.signOut()
  await page.auth.signIn()

  expect(Object.keys(saved!).sort()).toEqual(['binding', 'clientId', 'codeVerifier', 'createdAt', 'issuer', 'nonce', 'redirectUri', 'state'])
})
