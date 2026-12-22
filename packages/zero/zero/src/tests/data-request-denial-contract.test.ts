/**
 * #5092 merged with #5106: the guarantees of both, through zero's production
 * entry (`createServer`) and the real client router.
 *
 * - The route's lazy `validateSearch` resolves BEFORE its guards, on the page
 *   and on `/_pyreon/data`, so a guard and the server loader see the same
 *   validated search (a wizard guard reads `from` and the validated search).
 * - A lazy validator whose chunk fails on the server: the page answers 500,
 *   the data endpoint a JSON 500 naming the step, `no-store`, no guard and no
 *   loader ran; on the client the navigation rejects and never commits.
 * - A guard that throws behind a lazy validator fails closed (page string and
 *   stream, data endpoint): 500, no secret, zero loaders.
 * - ONE denial contract on data requests:
 *     a router GUARD returns false → 403 JSON → the navigation is CANCELLED;
 *     a MIDDLEWARE gate redirects   → `{ redirect }` → a client redirect;
 *     a MIDDLEWARE gate answers its own page (401/403) → `{ document: true }`
 *       → the page loads as a document
 *       (`data-request-denial-contract-client.test.ts`: needs a browser
 *       location; this file runs in node, so the routers are server routers
 *       and the client routers run in memory mode).
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { NavigationGuard, RouteRecord, SearchValidator } from '@pyreon/router'
import { createRouter, lazyValidateSearch, RouterView, serverData, useLoaderData } from '@pyreon/router'
import type { ServerErrorInfo } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { ROUTE_GATE_TAG } from '../route-gate'
import type { RouteMiddlewareEntry, ZeroConfig } from '../types'

const ORIGIN = 'http://localhost'
const TAG = Symbol.for(ROUTE_GATE_TAG)
const Home: ComponentFn = () => h('p', null, 'home')
const Layout: ComponentFn = () => h('section', null, h(RouterView, null))

const Secret: ComponentFn = () => {
  const data = useLoaderData<{ secret: string }>()
  return h('h1', null, 'TOP-SECRET ', () => data()?.secret ?? '')
}

/** `?page=` as a number (the validated search a guard and a loader rely on). */
const pageValidator: SearchValidator = (raw) => ({ page: Number(raw.page ?? '1') })

interface Probe {
  /** `to.search` / `from.path` each guard call saw. */
  guardSaw: Array<{ search: Record<string, unknown>; from: string }>
  loaders: number
}

/**
 * The server's routes and the client's (the same tree; the client's carry
 * `hasServerLoader` + `serverData()` instead of the loader, as zero's
 * generated client routes do). `validator` is the lazy chunk's loader.
 */
function trees(probe: Probe, opts: { validator?: () => Promise<SearchValidator>; guard?: NavigationGuard } = {}) {
  const load = opts.validator ?? (async () => pageValidator)
  const build = (server: boolean): RouteRecord[] => {
    const loader = (secret: string) =>
      server
        ? {
            serverLoader: async () => {
              probe.loaders++
              return { secret }
            },
          }
        : { hasServerLoader: true, serverData: serverData() }
    const guard: NavigationGuard = (to, from) => {
      probe.guardSaw.push({ search: { ...to.search }, from: from.path })
      return opts.guard ? opts.guard(to, from) : true
    }

    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
    return [
      { path: '/', component: Home },
      { path: '/login', component: Home },
      { path: '/wiz/step1', component: Home },
      {
        path: '/wiz/step2',
        component: Secret,
        validateSearch: lazyValidateSearch(load),
        // A wizard step: only from step 1, and only with a numeric page.
        beforeEnter: (to, from) => {
          probe.guardSaw.push({ search: { ...to.search }, from: from.path })
          return (from.path === '/wiz/step1' && typeof to.search.page === 'number') || '/wiz/step1'
        },
        ...loader('STEP2-DATA'),
      },
      {
        path: '/lazy',
        component: Secret,
        validateSearch: lazyValidateSearch(load),
        beforeEnter: guard,
        ...loader('LAZY-SECRET-42'),
      },
      // A `_layout` gated by zero route middleware; its page ALSO has a guard.
      {
        path: '/admin',
        component: Layout,
        [TAG]: 'gadmin',
        children: [{ path: '/admin', component: Secret, beforeEnter: guard, ...loader('ADMIN-SECRET-42') }],
      } as RouteRecord,
      // A `_layout` gated by route middleware that answers its own 403 page.
      {
        path: '/staff',
        component: Layout,
        [TAG]: 'gstaff',
        children: [{ path: '/staff', component: Secret, beforeEnter: guard, ...loader('STAFF-SECRET-42') }],
      } as RouteRecord,
    ]
  }

  return { server: build(true), client: build(false) }
}

const session = { signedIn: false }

const routeMiddleware = (): RouteMiddlewareEntry[] => [
  {
    pattern: '/admin',
    patterns: ['/admin'],
    gate: 'gadmin',
    // `requireUser({ redirectTo })`'s shape: a 302 to the sign-in page.
    middleware: (ctx) =>
      session.signedIn
        ? undefined
        : new Response(null, { status: 302, headers: { location: `/login?next=${encodeURIComponent(ctx.url.pathname)}` } }),
  },
  {
    pattern: '/staff',
    patterns: ['/staff'],
    gate: 'gstaff',
    middleware: () => new Response('<h1>Staff only</h1>', { status: 403, headers: { 'content-type': 'text/html' } }),
  },
]

const string: ZeroConfig = { mode: 'ssr', ssr: { mode: 'string' } }
const stream: ZeroConfig = { mode: 'ssr', ssr: { mode: 'stream' } }

function server(probe: Probe, config: ZeroConfig, opts: Parameters<typeof trees>[1] = {}, onError?: (e: unknown, i: ServerErrorInfo) => void) {
  return createServer({
    routes: trees(probe, opts).server,
    routeMiddleware: routeMiddleware(),
    config,
    ...(onError ? { onError } : {}),
  })
}

const dataUrl = (page: string, from?: string) =>
  `${ORIGIN}/_pyreon/data?path=${encodeURIComponent(page)}${from === undefined ? '' : `&from=${encodeURIComponent(from)}`}`

const newProbe = (): Probe => ({ guardSaw: [], loaders: 0 })

/**
 * Run `p` while the router's validator retry backoff (500/1000/2000 ms) is
 * pending: the timers are fake, advanced until `p` settles.
 */
async function settle<T>(p: Promise<T>): Promise<T> {
  let done = false
  const out = p.finally(() => {
    done = true
  })
  // The caller awaits `out`; until then a rejection must not count as unhandled.
  out.catch(() => {})
  while (!done) await vi.advanceTimersByTimeAsync(500)

  return out
}

let errorSpy: ReturnType<typeof vi.spyOn>
let warnSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  session.signedIn = false
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  errorSpy.mockRestore()
  warnSpy.mockRestore()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the data endpoint resolves a lazy validateSearch before the guards', () => {
  it('the guard sees the validated search; the server loader runs after it, with the same query', async () => {
    const probe = newProbe()
    const res = await server(probe, string)(new Request(dataUrl('/lazy?page=3')))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { '0': { secret: 'LAZY-SECRET-42' } } })
    // Validated (a number), not the raw string: the validator loaded first.
    expect(probe.guardSaw).toEqual([{ search: { page: 3 }, from: '/' }])
    expect(probe.loaders).toBe(1)
  })

  it('a wizard guard reads `from` together with the validated search', async () => {
    const probe = newProbe()
    const handler = server(probe, string)
    const ok = await handler(new Request(dataUrl('/wiz/step2?page=2', '/wiz/step1')))
    expect(ok.status).toBe(200)
    expect(await ok.text()).toContain('STEP2-DATA')
    expect(probe.guardSaw).toEqual([{ search: { page: 2 }, from: '/wiz/step1' }])
    // Without `from` (a direct request): START, so the guard redirects to step 1.
    const direct = await handler(new Request(dataUrl('/wiz/step2?page=2')))
    expect(await direct.json()).toEqual({ redirect: { to: '/wiz/step1', status: 307 } })
    expect(probe.loaders).toBe(1)
  })

  it('a client push from step 1 sends `from`, and the guard approves with the validated search', async () => {
    const probe = newProbe()
    const handler = server(probe, string)
    vi.stubGlobal('fetch', (url: string) => handler(new Request(new URL(String(url), ORIGIN))))
    const router = createRouter({ routes: trees(probe).client, mode: 'memory', url: '/wiz/step1' })
    try {
      expect(await router.push('/wiz/step2?page=4')).toBe('committed')
      expect(router.currentRoute().path).toBe('/wiz/step2')
      // The server's guard: validated search, `from` = the route the click left.
      expect(probe.guardSaw.at(-1)).toEqual({ search: { page: 4 }, from: '/wiz/step1' })
      expect(probe.loaders).toBe(1)
    } finally {
      router.destroy()
    }
  })
})

describe('a lazy validator chunk that fails on the server fails closed', () => {
  const broken = () => Promise.reject(new Error('validator chunk gone'))

  for (const [label, config] of [
    ['string', string],
    ['stream', stream],
  ] as const) {
    it(`page (${label}): 500 no-store, no secret, no guard, no loader`, async () => {
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const probe = newProbe()
      const seen: unknown[] = []
      const res = await settle(
        server(probe, config, { validator: broken }, (e) => void seen.push(e))(new Request(`${ORIGIN}/lazy?page=1`)),
      )
      const body = await res.text()
      expect(res.status).toBe(500)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
      expect(body).not.toContain('LAZY-SECRET-42')
      expect(body).not.toContain('TOP-SECRET')
      expect(probe.guardSaw).toEqual([])
      expect(probe.loaders).toBe(0)
      expect(seen.map((e) => (e as Error).message)).toEqual(['validator chunk gone'])
    })
  }

  it('data endpoint: JSON 500 naming the step, no-store, logged with a constant format, no guard, no loader', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const probe = newProbe()
    const seen: unknown[] = []
    const res = await settle(
      server(probe, string, { validator: broken }, (e) => void seen.push(e))(new Request(dataUrl('/lazy?page=%s'))),
    )
    expect(res.status).toBe(500)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await res.json()).toEqual({ error: 'route preparation failed', failed: 'preparation' })
    expect(probe.guardSaw).toEqual([])
    expect(probe.loaders).toBe(0)
    expect(seen.map((e) => (e as Error).message)).toEqual(['validator chunk gone'])
    const call = errorSpy.mock.calls.find((c) => String(c[0]).includes('Data endpoint failed'))
    expect(call?.slice(0, 3)).toEqual(['[Pyreon] Data endpoint failed for %s (%s):', '/lazy?page=%s', 'route preparation'])
  })

  for (const withOnError of [false, true]) {
    it(`client push: rejects with the 500, never commits, loading released (onError=${withOnError})`, async () => {
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      const probe = newProbe()
      const handler = server(probe, string, { validator: broken })
      vi.stubGlobal('fetch', (url: string) => handler(new Request(new URL(String(url), ORIGIN))))
      const reported: unknown[] = []
      // The client's own validator loads fine (a stale server, a client chunk
      // the deploy kept): the SERVER's preparation fails.
      const router = createRouter({
        routes: trees(newProbe()).client,
        mode: 'memory',
        url: '/',
        ...(withOnError ? { onError: (err: unknown) => void reported.push(err) } : {}),
      })
      try {
        await expect(settle(router.push('/lazy?page=1'))).rejects.toThrow(/HTTP 500/)
        expect(router.currentRoute().path).toBe('/')
        expect(router.loading()).toBe(false)
        expect(probe.loaders).toBe(0)
        // As on main, a failed data request is not routed through onError.
        expect(reported).toEqual([])
        expect(await router.push('/login')).toBe('committed')
      } finally {
        router.destroy()
      }
    })
  }
})

describe('a throwing guard behind a lazy validator fails closed', () => {
  const throwing: NavigationGuard = () => {
    throw new Error('auth service down')
  }

  for (const [label, config] of [
    ['string', string],
    ['stream', stream],
  ] as const) {
    it(`page (${label}): 500 no-store, no secret, zero loaders; the guard saw the validated search`, async () => {
      const probe = newProbe()
      const res = await server(probe, config, { guard: throwing })(new Request(`${ORIGIN}/lazy?page=7`))
      const body = await res.text()
      expect(res.status).toBe(500)
      expect(res.headers.get('Cache-Control')).toBe('private, no-store')
      expect(body).not.toContain('LAZY-SECRET-42')
      expect(body).not.toContain('TOP-SECRET')
      expect(probe.guardSaw).toEqual([{ search: { page: 7 }, from: '/' }])
      expect(probe.loaders).toBe(0)
    })
  }

  it('data endpoint: JSON 500 for the guard, no secret, zero loaders', async () => {
    const probe = newProbe()
    const res = await server(probe, string, { guard: throwing })(new Request(dataUrl('/lazy?page=7')))
    const text = await res.text()
    expect(res.status).toBe(500)
    expect(res.headers.get('Cache-Control')).toBe('private, no-store')
    expect(JSON.parse(text)).toEqual({ error: 'guard or middleware failed', failed: 'guard' })
    expect(text).not.toContain('LAZY-SECRET-42')
    expect(probe.guardSaw).toEqual([{ search: { page: 7 }, from: '/' }])
    expect(probe.loaders).toBe(0)
  })
})

describe('one denial contract on data requests (client navigation)', () => {
  async function navigate(probe: Probe, to: string, guard?: NavigationGuard) {
    const handler = server(probe, string, guard ? { guard } : {})
    const fetched: string[] = []
    vi.stubGlobal('fetch', (url: string) => {
      const u = new URL(String(url), ORIGIN)
      fetched.push(u.pathname + u.search)
      return handler(new Request(u))
    })
    const router = createRouter({ routes: trees(newProbe()).client, mode: 'memory', url: '/' })
    try {
      const outcome = await router.push(to)
      return { outcome, path: router.currentRoute().path, query: router.currentRoute().query, fetched, loading: router.loading() }
    } finally {
      router.destroy()
    }
  }

  it('a middleware gate on the _layout redirects: a client redirect; the page guard and loader never ran', async () => {
    const probe = newProbe()
    const res = await navigate(probe, '/admin')
    expect(res.outcome).toBe('committed')
    expect(res.path).toBe('/login')
    expect(res.query.next).toBe('/admin')
    // ONE data request (the envelope is not a 3xx), then none for /login.
    expect(res.fetched).toHaveLength(1)
    expect(probe.guardSaw).toEqual([])
    expect(probe.loaders).toBe(0)
  })

  it('the gate passes and the page GUARD returns false: 403, the navigation is cancelled, no loader', async () => {
    session.signedIn = true
    const probe = newProbe()
    const res = await navigate(probe, '/admin', () => false)
    expect(res.outcome).toBe('cancelled')
    expect(res.path).toBe('/')
    expect(res.loading).toBe(false)
    expect(probe.guardSaw).toHaveLength(1)
    expect(probe.loaders).toBe(0)
  })

  it('the gate passes and the guard approves: the data', async () => {
    session.signedIn = true
    const probe = newProbe()
    const res = await navigate(probe, '/admin')
    expect(res.outcome).toBe('committed')
    expect(res.path).toBe('/admin')
    expect(probe.loaders).toBe(1)
  })

  it("the wire: a guard's 403 carries no `document`, a middleware 403 does", async () => {
    session.signedIn = true
    const probe = newProbe()
    const guarded = await server(probe, string, { guard: () => false })(new Request(dataUrl('/admin')))
    expect(guarded.status).toBe(403)
    expect(await guarded.json()).toEqual({ error: 'navigation denied' })
    const page = await server(probe, string)(new Request(dataUrl('/staff')))
    expect(page.status).toBe(403)
    expect(page.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await page.json()).toEqual({ document: true })
  })
})
