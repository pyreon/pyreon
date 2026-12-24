/**
 * The Phase-5 single-fetch server-loader pipeline — both halves.
 *
 * `runServerLoaders` (server) runs the matched chain's `serverLoader`s and
 * keys the result; `fetchServerLoaderData` (client) fetches that payload in
 * ONE request and maps it back onto the chain. Neither had a single test, and
 * their own comments record two bugs that were found by review rather than by
 * a suite:
 *
 *   * finding C — path-keying collided a layout with its index page, so the
 *     page's data was silently overwritten by the layout's. The fix keys by
 *     MATCHED-CHAIN INDEX. Nothing checked that the two halves still agree on
 *     it, and they have to: the client maps `data[i]` back by position.
 *   * finding F — running isomorphic `loader`s on the server DOUBLE-FIRED
 *     their side effects, because they run client-side too.
 *
 * Everything here is a path where a bug is silent rather than loud: wrong
 * data on the right route, a stale response overwriting a newer one, a
 * redirect that never happens. The happy path was never the risk.
 */
import { afterEach, vi } from 'vitest'
import { serverData } from '../server-data'
import { runServerLoaders } from '../server-loaders'
import { createRouter } from '../router'
import { redirect } from '../redirect'
import type { LoaderContext, RouteRecord, RouterInstance } from '../types'

// The document-load belt lives in sessionStorage across a reload; each test starts clean.
afterEach(() => sessionStorage.clear())

const SD = serverData()
const Layout = () => null
const Page = () => null

/** A router whose data endpoint we control. */
function makeRouter(routes: RouteRecord[], url = '/', dataEndpoint?: string): RouterInstance {
  return createRouter({
    routes,
    url,
    ...(dataEndpoint ? { dataEndpoint } : {}),
  }) as RouterInstance
}

// ─── server half: runServerLoaders ───────────────────────────────────────────

describe('runServerLoaders — what the data endpoint runs', () => {
  test('runs serverLoaders and NOT isomorphic loaders (finding F: double-fire)', async () => {
    // An isomorphic `loader` runs on the client as well. Running it here too
    // fires its side effects twice — a POST sent twice, a counter double
    // incremented. The chain below has one of each.
    let isomorphicRuns = 0
    let serverRuns = 0
    const routes: RouteRecord[] = [
      {
        path: '/app',
        component: Layout,
        serverLoader: async () => {
          serverRuns++
          return 'from-server'
        },
        children: [
          {
            path: 'page',
            component: Page,
            loader: async () => {
              isomorphicRuns++
              return 'from-isomorphic'
            },
          },
        ],
      },
    ]
    const router = makeRouter(routes, '/app/page')
    const res = await runServerLoaders(router, '/app/page')

    expect(serverRuns, 'the serverLoader must run').toBe(1)
    expect(isomorphicRuns, 'the isomorphic loader must NOT run on the server').toBe(0)
    expect(res.kind).toBe('data')
  })

  test('keys by chain INDEX so a layout cannot overwrite its index page (finding C)', async () => {
    // The reproduced bug: a layout at `/dash` and its index child both resolve
    // to path `/dash`, so a path-keyed record kept only one of them — and the
    // one it kept was the layout, silently blanking the page's data.
    const routes: RouteRecord[] = [
      {
        path: '/dash',
        component: Layout,
        serverLoader: async () => 'LAYOUT',
        children: [{ path: '', component: Page, serverLoader: async () => 'INDEX' }],
      },
    ]
    const router = makeRouter(routes, '/dash')
    const res = await runServerLoaders(router, '/dash')

    expect(res.kind).toBe('data')
    const data = (res as { kind: 'data'; data: Record<number, unknown> }).data
    // Two DISTINCT entries — under path-keying this object had one.
    expect(Object.keys(data)).toHaveLength(2)
    expect(data[0]).toBe('LAYOUT')
    expect(data[1]).toBe('INDEX')
  })

  test('a SYNCHRONOUS redirect() throw is caught, not leaked', async () => {
    // `redirect()` throws. A synchronous throw inside the map callback escapes
    // Promise.all's rejection path unless it is wrapped — the wrap is why
    // `Promise.resolve().then(...)` is there.
    const routes: RouteRecord[] = [
      {
        path: '/private',
        component: Page,
        serverLoader: () => {
          redirect('/login', 302)
        },
      },
    ]
    const router = makeRouter(routes, '/private')
    const res = await runServerLoaders(router, '/private')

    expect(res.kind).toBe('redirect')
    expect(res).toMatchObject({ to: '/login', status: 302 })
  })

  test('an ASYNCHRONOUS redirect() is caught the same way', async () => {
    const routes: RouteRecord[] = [
      {
        path: '/private',
        component: Page,
        serverLoader: async () => {
          await Promise.resolve()
          redirect('/login')
        },
      },
    ]
    const res = await runServerLoaders(makeRouter(routes, '/private'), '/private')
    expect(res).toMatchObject({ kind: 'redirect', to: '/login', status: 307 })
  })

  test('a NON-redirect error rethrows rather than being swallowed as a redirect', async () => {
    // The catch inspects the error; anything that is not a redirect must
    // surface, or a genuine server fault reads as a successful navigation.
    const routes: RouteRecord[] = [
      {
        path: '/boom',
        component: Page,
        serverLoader: () => {
          throw new Error('db is down')
        },
      },
    ]
    const router = makeRouter(routes, '/boom')
    await expect(runServerLoaders(router, '/boom')).rejects.toThrow('db is down')
  })

  test('passes params, query and a signal to the loader, and the Request when given', async () => {
    let seen: Record<string, unknown> = {}
    const routes: RouteRecord[] = [
      {
        path: '/u/:id',
        component: Page,
        serverLoader: async (ctx: LoaderContext) => {
          seen = ctx as unknown as Record<string, unknown>
          return 'ok'
        },
      },
    ]
    const router = makeRouter(routes, '/u/7?tab=posts')
    const request = new Request('https://example.test/u/7?tab=posts')
    await runServerLoaders(router, '/u/7?tab=posts', request)

    expect(seen.params).toEqual({ id: '7' })
    expect(seen.query).toMatchObject({ tab: 'posts' })
    expect(seen.signal).toBeInstanceOf(AbortSignal)
    expect(seen.request, 'the Request must be forwarded when supplied').toBe(request)
  })

  test('omits `request` entirely when none is supplied', async () => {
    // `exactOptionalPropertyTypes` — an explicit `request: undefined` is a
    // different shape from an absent key, and loaders branch on `in`.
    let seen: Record<string, unknown> = {}
    const routes: RouteRecord[] = [
      {
        path: '/x',
        component: Page,
        serverLoader: async (ctx: LoaderContext) => {
          seen = ctx as unknown as Record<string, unknown>
          return 1
        },
      },
    ]
    await runServerLoaders(makeRouter(routes, '/x'), '/x')
    expect('request' in seen).toBe(false)
  })
})

// ─── client half: fetchServerLoaderData ──────────────────────────────────────

/** Install a fetch stub; returns the calls it saw. */
function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response> | Response): {
  urls: string[]
  restore: () => void
} {
  const urls: string[] = []
  const original = globalThis.fetch
  globalThis.fetch = ((url: string, init: RequestInit) => {
    urls.push(String(url))
    return Promise.resolve(impl(String(url), init))
  }) as typeof fetch

  return { urls, restore: () => void (globalThis.fetch = original) }
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('fetchServerLoaderData — the client half', () => {
  test('maps payload data back onto the chain BY INDEX', async () => {
    // The other side of finding C. The server keys by position; the client
    // must resolve the same path to the same chain and map back by position.
    const routes: RouteRecord[] = [
      {
        path: '/dash',
        component: Layout,
        hasServerLoader: true, serverData: SD,
        children: [{ path: '', component: Page, hasServerLoader: true, serverData: SD }],
      },
    ]
    const router = makeRouter(routes, '/')
    const f = stubFetch(() => json({ data: { 0: 'LAYOUT', 1: 'INDEX' } }))
    try {
      await router.push('/dash')
      const matched = router.currentRoute().matched
      expect(router._loaderData.get(matched[0]!)).toBe('LAYOUT')
      expect(router._loaderData.get(matched[1]!)).toBe('INDEX')
    } finally {
      f.restore()
    }
  })

  test('sends path, query and hash-free target to the endpoint, URL-encoded', async () => {
    const routes: RouteRecord[] = [{ path: '/search', component: Page, hasServerLoader: true, serverData: SD }]
    const router = makeRouter(routes, '/')
    const f = stubFetch(() => json({ data: {} }))
    try {
      await router.push('/search?q=a%20b&tag=x%2Fy')
      expect(f.urls).toHaveLength(1)
      const sent = new URL(f.urls[0]!, 'https://h.test')
      const target = sent.searchParams.get('path')!
      // Round-trips through decode: the reserved characters must survive.
      expect(target).toContain('/search')
      expect(target).toContain('q=a%20b')
      expect(target).toContain('tag=x%2Fy')
    } finally {
      f.restore()
    }
  })

  test('a non-OK response THROWS naming the status rather than continuing blank', async () => {
    // Silently continuing would render the route with no data, which looks
    // like an empty result rather than a failed fetch.
    const routes: RouteRecord[] = [{ path: '/x', component: Page, hasServerLoader: true, serverData: SD }]
    const router = makeRouter(routes, '/')
    const f = stubFetch(() => json({}, 503))
    try {
      await expect(router.push('/x')).rejects.toThrow(/HTTP 503/)
      // ...without leaving the loading count stuck (#5106 review).
      expect(router.pending()).toBe(false)
    } finally {
      f.restore()
    }
  })

  test('a payload redirect becomes a client navigation', async () => {
    const routes: RouteRecord[] = [
      { path: '/private', component: Page, hasServerLoader: true, serverData: SD },
      { path: '/login', component: Page },
    ]
    const router = makeRouter(routes, '/')
    const f = stubFetch(() => json({ redirect: { to: '/login', status: 302 } }))
    try {
      await router.push('/private')
      expect(router.currentRoute().path).toBe('/login')
    } finally {
      f.restore()
    }
  })

  test('applies data ONLY to records flagged hasServerLoader', async () => {
    // A payload naming an index the client did not mark remote must not be
    // written: the endpoint and the client can disagree after a deploy, and
    // writing blind would put server data on an isomorphic route.
    const routes: RouteRecord[] = [
      {
        path: '/mix',
        component: Layout,
        children: [{ path: '', component: Page, hasServerLoader: true, serverData: SD }],
      },
    ]
    const router = makeRouter(routes, '/')
    const f = stubFetch(() => json({ data: { 0: 'SHOULD-NOT-LAND', 1: 'ok' } }))
    try {
      await router.push('/mix')
      const matched = router.currentRoute().matched
      expect(router._loaderData.has(matched[0]!), 'unflagged record must stay empty').toBe(false)
      expect(router._loaderData.get(matched[1]!)).toBe('ok')
    } finally {
      f.restore()
    }
  })

  test('an absent `data` key is treated as empty, not as a crash', async () => {
    const routes: RouteRecord[] = [{ path: '/x', component: Page, hasServerLoader: true, serverData: SD }]
    const router = makeRouter(routes, '/')
    const f = stubFetch(() => json({}))
    try {
      await expect(router.push('/x')).resolves.toBeDefined()
    } finally {
      f.restore()
    }
  })

  test('a SUPERSEDED navigation does not write its stale data', async () => {
    // The leak-class-F shape: a slow first fetch resolving after a newer
    // navigation has committed must not clobber it. Three generation checks
    // exist for this; without them the user sees the previous page's data.
    const routes: RouteRecord[] = [
      { path: '/slow', component: Page, hasServerLoader: true, serverData: SD },
      { path: '/fast', component: Page, hasServerLoader: true, serverData: SD },
    ]
    const router = makeRouter(routes, '/')
    let releaseSlow: (r: Response) => void = () => {}
    const f = stubFetch((url) => {
      if (url.includes('slow')) {
        return new Promise<Response>((res) => {
          releaseSlow = res
        })
      }

      return json({ data: { 0: 'FAST' } })
    })
    try {
      const slow = router.push('/slow')
      const fast = router.push('/fast')
      await fast
      // The newer navigation has committed; now let the old one land.
      releaseSlow(json({ data: { 0: 'STALE' } }))
      await slow

      expect(router.currentRoute().path, 'the newer navigation owns the URL').toBe('/fast')
      const matched = router.currentRoute().matched
      expect(
        router._loaderData.get(matched[0]!),
        'the stale response must not overwrite the committed one',
      ).toBe('FAST')
    } finally {
      f.restore()
    }
  })

  test('an aborted fetch cancels quietly instead of surfacing as a route error', async () => {
    // An abort is a navigation being superseded, not a fault — surfacing it
    // would flash the route error boundary on every fast double-click.
    const routes: RouteRecord[] = [{ path: '/x', component: Page, hasServerLoader: true, serverData: SD }]
    const router = makeRouter(routes, '/')
    const f = stubFetch((_url, init) => {
      const signal = (init as { signal?: AbortSignal }).signal
      return new Promise<Response>((_res, rej) => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        if (signal?.aborted) rej(err)
        else signal?.addEventListener('abort', () => rej(err))
      })
    })
    try {
      const first = router.push('/x')
      // A second navigation aborts the first's controller.
      await router.push('/')
      await expect(first).resolves.toBeDefined()
    } finally {
      f.restore()
    }
  })
})

// ─── a data request answered with a page (#5084) ─────────────────────────────
//
// Something in front of the endpoint can answer the data request with a page:
// a gate's raw 302 that `fetch` FOLLOWS to the target's HTML, a proxy's login
// page, an SPA fallback, or zero's own `{ document: true }` envelope for a
// refusing gate (401/403). The router used to `res.json()` an HTML body
// (`SyntaxError: Unexpected token '<'`) or throw "HTTP 401" into the route
// error boundary. It now loads the page as a DOCUMENT — what a full page load
// shows. (Real `fetch` redirect-following and a real document load are covered
// by the `ssr-node` e2e; here `location.assign` is observed.)
describe('fetchServerLoaderData — a page answer becomes a document load', () => {
  const routes: RouteRecord[] = [
    { path: '/', component: Page },
    { path: '/dash', component: Page, hasServerLoader: true, serverData: SD },
  ]

  function historyRouter(base?: string): RouterInstance {
    window.history.replaceState(null, '', base ? `${base}/` : '/')
    return createRouter({ routes, mode: 'history', ...(base ? { base } : {}) }) as RouterInstance
  }

  function observeAssign(): { calls: string[]; restore: () => void } {
    const calls: string[] = []
    // The router's document-load funnel assigns on a push and replaces on a
    // replace: both are a document load of `url`.
    const spies = [
      vi.spyOn(window.location, 'assign').mockImplementation((url: string | URL) => void calls.push(String(url))),
      vi.spyOn(window.location, 'replace').mockImplementation((url: string | URL) => void calls.push(String(url))),
    ]

    return { calls, restore: () => spies.forEach((spy) => spy.mockRestore()) }
  }

  const html = (status = 200): Response =>
    new Response('<!DOCTYPE html><p>Sign in</p>', { status, headers: { 'content-type': 'text/html' } })

  test('an HTML answer (a followed redirect, a proxy page) loads the page as a document', async () => {
    const router = historyRouter()
    const a = observeAssign()
    const f = stubFetch(() => html())
    try {
      expect(await router.push('/dash?tab=1')).toBe('committed')
      expect(a.calls).toEqual([`${window.location.origin}/dash?tab=1`])
      expect(router._loaderData.size, 'no data written from a page answer').toBe(0)
    } finally {
      f.restore()
      a.restore()
      router.destroy()
    }
  })

  test('a JSON answer that fetch reached through a redirect is not trusted as loader data', async () => {
    const router = historyRouter()
    const a = observeAssign()
    const f = stubFetch(() => {
      const res = json({ data: { 0: 'FROM_ANOTHER_URL' } })
      Object.defineProperty(res, 'redirected', { value: true })
      return res
    })
    try {
      await router.push('/dash')
      expect(a.calls).toEqual([`${window.location.origin}/dash`])
      expect(router._loaderData.size).toBe(0)
    } finally {
      f.restore()
      a.restore()
      router.destroy()
    }
  })

  test('a { document: true } envelope with the gate status (401) loads the page, never the error boundary', async () => {
    const router = historyRouter('/app')
    const a = observeAssign()
    const f = stubFetch(() => json({ document: true }, 401))
    try {
      expect(await router.push('/dash')).toBe('committed')
      // The DOCUMENT url carries the router base.
      expect(a.calls).toEqual([`${window.location.origin}/app/dash`])
    } finally {
      f.restore()
      a.restore()
      router.destroy()
    }
  })

  test('an error status WITHOUT the envelope still fails the navigation (loader failure, 5xx)', async () => {
    const router = historyRouter()
    const a = observeAssign()
    const f = stubFetch(() => json({ error: 'loader failed' }, 500))
    try {
      await expect(router.push('/dash')).rejects.toThrow(/HTTP 500/)
      expect(a.calls).toEqual([])
    } finally {
      f.restore()
      a.restore()
      router.destroy()
    }
  })

  test('a redirect envelope to another origin is a document load of that URL', async () => {
    const router = historyRouter()
    const a = observeAssign()
    const f = stubFetch(() => json({ redirect: { to: 'https://auth.example.com/login?return=%2Fdash', status: 302 } }))
    try {
      await router.push('/dash')
      expect(a.calls).toEqual(['https://auth.example.com/login?return=%2Fdash'])
    } finally {
      f.restore()
      a.restore()
      router.destroy()
    }
  })

  test('a hash-mode router cannot load a route as a document: it fails with the reason, never loops', async () => {
    const router = makeRouter(routes, '/')
    const a = observeAssign()
    const f = stubFetch(() => json({ document: true }, 403))
    try {
      await expect(router.push('/dash')).rejects.toThrow(/cannot load a route as a document/)
      expect(a.calls).toEqual([])
    } finally {
      f.restore()
      a.restore()
    }
  })
})

// Review of #5092: the document-load funnel. A document load of the URL already
// on screen (the zero client's cold start replaying the current URL, a
// revalidate) would reload forever; a path that is not a plain same-origin
// path (`//host`, `/\host`) must never become a cross-origin `location.assign`.
describe('fetchServerLoaderData — the document-load funnel refuses loops and other origins', () => {
  const routes: RouteRecord[] = [
    { path: '/', component: Page },
    { path: '/dash', component: Page, hasServerLoader: true, serverData: SD },
    { path: '/docs', component: Page, hasServerLoader: true, serverData: SD },
    { path: '/guarded', component: Page, hasServerLoader: true, serverData: SD, beforeEnter: () => true },
    { path: '/:a/:b', component: Page, hasServerLoader: true, serverData: SD },
  ]

  function observeAssign(): { calls: string[]; restore: () => void } {
    const calls: string[] = []
    // The router's document-load funnel assigns on a push and replaces on a
    // replace: both are a document load of `url`.
    const spies = [
      vi.spyOn(window.location, 'assign').mockImplementation((url: string | URL) => void calls.push(String(url))),
      vi.spyOn(window.location, 'replace').mockImplementation((url: string | URL) => void calls.push(String(url))),
    ]

    return { calls, restore: () => spies.forEach((spy) => spy.mockRestore()) }
  }

  const html = (): Response => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } })
  const refused = (): Response => json({ document: true }, 401)

  async function at(url: string, base: string | undefined, run: (r: RouterInstance) => Promise<unknown>, answer: () => Response) {
    // Joined to the origin as a string: `//evil.example/x` is a same-origin PATH here.
    window.history.replaceState(null, '', `${window.location.origin}${url}`)
    const router = createRouter({ routes, mode: 'history', ...(base ? { base } : {}) }) as RouterInstance
    const a = observeAssign()
    const f = stubFetch(answer)
    try {
      const outcome = await run(router).then(
        (r) => r,
        (e: unknown) => `threw: ${String(e)}`,
      )

      return { outcome, assigned: a.calls }
    } finally {
      f.restore()
      a.restore()
      router.destroy()
      window.history.replaceState(null, '', '/')
    }
  }

  test('a cold start replaying the current URL never reloads it (an SPA fallback in front of the endpoint)', async () => {
    const res = await at('/dash?tab=1', undefined, (r) => r.replace('/dash?tab=1'), html)
    expect(res.assigned).toEqual([])
    expect(res.outcome).toMatch(/already on screen/)
  })

  test('nor where a guard has not let the page show yet: this document is the answer already', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    const res = await at('/guarded', undefined, (r) => r.replace('/guarded'), html)
    expect([res.assigned.length, reload.mock.calls.length]).toEqual([0, 0])
    reload.mockRestore()
  })

  test('a revalidate of the page on screen answered { document: true } loads no other URL (the refusal reloads it, #5143)', async () => {
    const res = await at('/dash', undefined, (r) => r.revalidate(), refused)
    expect(res.assigned).toEqual([])
    // A refusal, not a failure: revalidate() resolves (revalidate-answers.test.tsx).
    expect(res.outcome).toBeUndefined()
  })

  for (const [label, url, base] of [
    ['//host', '//evil.example/x', undefined],
    ['/\\host', '/%5Cevil.example/x', undefined],
    ['//host under a base', '/app//evil.example/x', '/app'],
  ] as const) {
    test(`a ${label} path never becomes a document load of another origin`, async () => {
      const res = await at(url, base, (r) => r.revalidate(), refused)
      expect(res.assigned.filter((u) => new URL(u).origin !== window.location.origin)).toEqual([])
    })
  }

  test('an encoded authority (%2F%2Fhost) stays a same-origin path', async () => {
    const res = await at('/', undefined, (r) => r.push('/%2F%2Fevil.example/x'), refused)
    expect(res.assigned).toHaveLength(1)
    expect(new URL(res.assigned[0]!).origin).toBe(window.location.origin)
  })

  test('the hash survives a document load', async () => {
    const res = await at('/', undefined, (r) => r.push('/dash#billing'), refused)
    expect(res.assigned).toEqual([`${window.location.origin}/dash#billing`])
  })

  // Round 2: "already on screen" is decided in ONE canonical form. Each of these
  // is the URL on screen spelled the way the browser shows it while the router
  // replays its own normalised spelling (a host that 301s `/docs` → `/docs/`
  // reloaded forever).
  for (const [label, url, replay] of [
    ['a trailing slash the router strips', '/docs/', '/docs'],
    ['+ vs %20', '/dash?q=a+b', '/dash?q=a%20b'],
    ['an unencoded slash in the query', '/dash?next=/a/b', '/dash?next=%2Fa%2Fb'],
    ['a bare flag', '/dash?flag', '/dash?flag='],
    ['a repeated key', '/dash?a=1&a=2', '/dash?a=1'],
  ] as const) {
    test(`the page on screen spelled differently (${label}) is never reloaded`, async () => {
      const res = await at(url, undefined, (r) => r.replace(replay), html)
      expect(res.assigned).toEqual([])
      expect(res.outcome).toMatch(/already on screen/)
    })
  }

  test("trailingSlash: 'add' under a base: the page on screen is recognised", async () => {
    window.history.replaceState(null, '', `${window.location.origin}/app/docs`)
    const router = createRouter({ routes, mode: 'history', base: '/app', trailingSlash: 'add' }) as RouterInstance
    const a = observeAssign()
    const f = stubFetch(html)
    try {
      const outcome = await router.replace('/docs/').then(String, (e: unknown) => String(e))
      expect(a.calls).toEqual([])
      expect(outcome).toMatch(/already on screen/)
    } finally {
      f.restore()
      a.restore()
      router.destroy()
      window.history.replaceState(null, '', '/')
    }
  })

  test('the document URL keeps the query exactly as asked for (repeated keys, a bare flag, +)', async () => {
    const res = await at('/', undefined, (r) => r.push('/dash?a=1&a=2&flag&q=a+b'), refused)
    expect(res.assigned).toEqual([`${window.location.origin}/dash?a=1&a=2&flag&q=a+b`])
  })

  // Round 4: the belt is consulted only on the COLD-START chain (the first
  // navigation replaying the URL on screen, and its redirects). A hydrated
  // page never commits, so "no commit yet" is not a cold start: a visitor's
  // own repeat click must never be refused.
  test('a visitor’s repeat click on a hydrated page is never refused by the belt', async () => {
    window.history.replaceState(null, '', '/')
    const router = createRouter({ routes, mode: 'history' }) as RouterInstance
    const a = observeAssign()
    const f = stubFetch(refused)
    try {
      await router.push('/dash') // the gate: a document load
      await router.push('/dash') // Back, then the same click
      expect(a.calls).toEqual([`${window.location.origin}/dash`, `${window.location.origin}/dash`])
    } finally {
      f.restore()
      a.restore()
      router.destroy()
    }
  })

  // Round 3: the belt applies only to a fresh document's FIRST navigation (a
  // loop is always a cold start). A visitor who comes Back and clicks again
  // gets the page again, not a "would loop" error.
  test('after a commit, a second document load of the same URL is allowed (Back, click again)', async () => {
    window.history.replaceState(null, '', '/')
    const router = createRouter({ routes, mode: 'history' }) as RouterInstance
    const a = observeAssign()
    let answer: () => Response = () => json({ data: {} })
    const f = stubFetch(() => answer())
    try {
      await router.push('/docs') // a committed navigation: no longer a cold start
      answer = refused
      await router.push('/dash')
      await router.push('/dash')
      expect(a.calls).toEqual([`${window.location.origin}/dash`, `${window.location.origin}/dash`])
    } finally {
      f.restore()
      a.restore()
      router.destroy()
    }
  })

  test('an A → B → A alternation of cold starts is caught (a bounded list, not one URL)', async () => {
    // Each "document" redirects its own data request to the other page, which
    // answers with a page: every cold start would load the other one.
    const coldStart = async (at: string, other: string) => {
      window.history.replaceState(null, '', at)
      const router = createRouter({ routes, mode: 'history' }) as RouterInstance
      const a = observeAssign()
      const f = stubFetch((url) =>
        // Keyed on the TARGET (`path=`): the request also carries `from=`.
        new URL(url, 'http://x').searchParams.get('path') === at ? json({ redirect: { to: other, status: 302 } }) : html(),
      )
      try {
        const outcome = await router.replace(at).then(String, (e: unknown) => String(e))
        return { outcome, assigned: a.calls }
      } finally {
        f.restore()
        a.restore()
        router.destroy()
      }
    }
    expect((await coldStart('/dash', '/docs')).assigned).toEqual([`${window.location.origin}/docs`])
    expect((await coldStart('/docs', '/dash')).assigned).toEqual([`${window.location.origin}/dash`])
    const third = await coldStart('/dash', '/docs')
    expect(third.assigned).toEqual([])
    expect(third.outcome).toMatch(/just loaded as a document/)
  })

  test('the belt is scoped by base path', async () => {
    // A cold start at <base>/dash whose data request redirects to /docs, which
    // answers with a page.
    const cold = async (base: string) => {
      window.history.replaceState(null, '', `${base}/dash`)
      const router = createRouter({ routes, mode: 'history', base }) as RouterInstance
      const a = observeAssign()
      // Keyed on the TARGET (`path=`): the request also carries `from=`.
      const f = stubFetch((url) =>
        new URL(url, 'http://x').searchParams.get('path') === '/dash' ? json({ redirect: { to: '/docs', status: 302 } }) : html(),
      )
      try {
        await router.replace('/dash').catch(() => {})
        return a.calls
      } finally {
        f.restore()
        a.restore()
        router.destroy()
      }
    }
    expect(await cold('/one')).toHaveLength(1)
    expect(await cold('/two')).toHaveLength(1)
    expect(await cold('/one')).toHaveLength(0)
  })

  // Round 7: on Back/Forward the browser has already moved the URL to the
  // target, so "the URL on screen" is the target itself. The refusal compares
  // against what the router SHOWS (its committed path): the traversal reaches
  // the document load, which reloads the URL on screen.
  // Round 8: the Back/Forward target is path + search (no fragment). The
  // reload must keep the fragment the browser shows, never replace the entry
  // with a fragment-less URL first.
  test('Back to an entry WITH a fragment reloads it with the fragment kept', async () => {
    window.history.replaceState(null, '', '/')
    const router = createRouter({ routes, mode: 'history' }) as RouterInstance
    const a = observeAssign()
    const reloads: string[] = []
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => void reloads.push(window.location.href))
    let answer: () => Response = () => json({ data: {} })
    const f = stubFetch(() => answer())
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      await router.push('/docs?x=1#sec')
      await router.push('/dash')
      answer = refused
      window.history.replaceState({ __pyreonIdx: 1 }, '', '/docs?x=1#sec')
      window.dispatchEvent(new PopStateEvent('popstate'))
      await vi.waitFor(() => expect(reloads).toEqual([`${window.location.origin}/docs?x=1#sec`]))
      expect(a.calls).toEqual([])
    } finally {
      f.restore()
      a.restore()
      reload.mockRestore()
      consoleError.mockRestore()
      router.destroy()
      window.history.replaceState(null, '', '/')
    }
  })

  test('Back to a server-loader page whose data answer is a page reloads it as a document', async () => {
    window.history.replaceState(null, '', '/')
    const router = createRouter({ routes, mode: 'history' }) as RouterInstance
    const a = observeAssign()
    const reloads: string[] = []
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => void reloads.push(window.location.href))
    let answer: () => Response = () => json({ data: {} })
    const f = stubFetch(() => answer())
    const errors: unknown[] = []
    const onError = vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void errors.push(args))
    try {
      await router.push('/docs')
      await router.push('/dash')
      answer = refused // the session ended: /docs is now behind the gate
      // The browser's Back: the URL (and the entry's stamp) move first.
      window.history.replaceState({ __pyreonIdx: 1 }, '', '/docs')
      window.dispatchEvent(new PopStateEvent('popstate'))
      await vi.waitFor(() => expect(reloads).toEqual([`${window.location.origin}/docs`]))
      expect(a.calls).toEqual([])
      expect(errors).toEqual([])
    } finally {
      f.restore()
      a.restore()
      reload.mockRestore()
      onError.mockRestore()
      router.destroy()
      window.history.replaceState(null, '', '/')
    }
  })

})


// Round 4 (S5): the data-endpoint client is a separate value, so a router
// without server loaders does not bundle it. A hasServerLoader route with no
// client fails loudly, naming the fix.
describe('serverData() is a separate value', () => {
  test('a hasServerLoader navigation without a client fails naming serverData()', async () => {
    const router = createRouter({ routes: [{ path: '/', component: Page }, { path: '/x', component: Page, hasServerLoader: true }] })
    await expect(router.push('/x')).rejects.toThrow(/serverData\(\)/)
  })

  test('the router option covers records that carry none', async () => {
    const router = createRouter({
      routes: [{ path: '/', component: Page }, { path: '/x', component: Page, hasServerLoader: true }],
      serverData: serverData(),
    }) as RouterInstance
    const f = stubFetch(() => json({ data: { 0: 'X' } }))
    try {
      await router.push('/x')
      expect(router._loaderData.get(router.currentRoute().matched[0]!)).toBe('X')
    } finally {
      f.restore()
    }
  })
})

// Edges of reading the data endpoint's answer.
describe('fetchServerLoaderData — answer edge cases', () => {
  const routes: RouteRecord[] = [
    { path: '/', component: Page },
    { path: '/dash', component: Page, hasServerLoader: true, serverData: SD },
  ]

  async function run(answer: () => Response | Promise<Response>, during?: (r: RouterInstance) => void) {
    window.history.replaceState(null, '', '/')
    const router = createRouter({ routes, mode: 'history' }) as RouterInstance
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    const f = stubFetch(async () => {
      during?.(router)
      return answer()
    })
    try {
      const outcome = await router.push('/dash').then(String, (e: unknown) => `threw: ${String(e)}`)
      return { outcome, assigned: assign.mock.calls.length, path: router.currentRoute().path }
    } finally {
      f.restore()
      assign.mockRestore()
      router.destroy()
    }
  }

  test('an answer without a content type is a page, never parsed as data: a document load', async () => {
    const res = await run(() => new Response('<p>proxy</p>', { status: 200 }))
    expect(res.assigned).toBe(1)
  })

  test('a JSON null body is an empty payload: the navigation commits with no data', async () => {
    const res = await run(() => new Response('null', { status: 200, headers: { 'content-type': 'application/json' } }))
    expect(res.outcome).toBe('committed')
    expect(res.path).toBe('/dash')
  })

  test('a 500 whose JSON body does not parse fails naming the status', async () => {
    const res = await run(() => new Response('{oops', { status: 500, headers: { 'content-type': 'application/json' } }))
    expect(res.outcome).not.toBe('committed')
    expect(res.path).toBe('/')
  })

  test('a corrupt belt entry in sessionStorage is ignored, not a crash', async () => {
    sessionStorage.setItem('pyreon:router:document-load:/', '{"not":"a list"}')
    const res = await run(() => json({ document: true }, 401))
    expect(res.assigned).toBe(1)
  })

  test('an answer that arrives after a newer navigation started writes nothing', async () => {
    let newer: Promise<unknown> | null = null
    const res = await run(
      () => json({ data: { 0: 'stale' } }),
      (r) => {
        newer = r.push('/')
      },
    )
    await newer
    expect(res.path).toBe('/')
  })
})

// #5092 merged with #5106: a 403/404 data answer WITHOUT `document` is the
// server's router guards refusing, and cancels; one WITH it is a middleware's
// own page (covered in the document-load suites above).
describe('fetchServerLoaderData — a guard refusal cancels', () => {
  const routes: RouteRecord[] = [{ path: '/', component: Page }, { path: '/x', component: Page, hasServerLoader: true, serverData: SD }]

  for (const [label, res] of [
    ['403 navigation denied', () => json({ error: 'navigation denied' }, 403)],
    ["404 (a guard's notFound())", () => json({ error: 'not found' }, 404)],
    ['403 JSON with an unparseable body (a guard needs no body)', () => new Response('{', { status: 403, headers: { 'content-type': 'application/json' } })],
  ] as const) {
    test(label, async () => {
      const router = makeRouter(routes, '/')
      const f = stubFetch(res)
      try {
        expect(await router.push('/x')).toBe('cancelled')
        expect(router.currentRoute().path).toBe('/')
        expect(router.pending()).toBe(false)
      } finally {
        f.restore()
      }
    })
  }

  test('a 500 with an unparseable JSON body rejects naming the status', async () => {
    const router = makeRouter(routes, '/')
    const f = stubFetch(() => new Response('{', { status: 500, headers: { 'content-type': 'application/json' } }))
    try {
      await expect(router.push('/x')).rejects.toThrow(/HTTP 500/)
      expect(router.currentRoute().path).toBe('/')
    } finally {
      f.restore()
    }
  })
})
