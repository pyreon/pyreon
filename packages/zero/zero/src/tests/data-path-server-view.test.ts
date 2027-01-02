/**
 * The data path through zero's production entry (`createServer`) and the
 * real client router (node: the routers here are server routers, the client
 * routers run in memory mode with `fetch` answered by the handler).
 *
 * #5095: a server loader sees on a client navigation's data request what it
 * sees on a full page load of the same URL: the query as written (repeated
 * keys, a bare flag), and a `request` whose URL is the PAGE's, with the
 * visitor's headers. It used to get a query rebuilt from the parsed record
 * (`?tag=a&tag=b` → `?tag=b`) and the data endpoint's own URL.
 *
 * #5130: a `revalidate()` after a logout, against a server guard that returns
 * false, redirects or throws: the old data is never kept on screen. A memory
 * router cannot load a document, so the route is replaced by its error state;
 * in a browser (history mode) the page is reloaded instead
 * (`link-failure-and-denied-revalidate.test.tsx` in the router).
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { LoaderContext, NavigationGuard, RouteRecord, RouterInstance } from '@pyreon/router'
import { createRouter, serverData } from '@pyreon/router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import type { ZeroConfig } from '../types'

const ORIGIN = 'http://localhost'
const Page: ComponentFn = () => h('p', null, 'page')
const config: ZeroConfig = { mode: 'ssr', ssr: { mode: 'string' } }

interface Seen {
  search: string
  tags: string[]
  pathname: string
  cookie: string | null
  query: Record<string, string>
}

type GuardMode = 'false' | 'redirect' | 'throw'

const session = { signedIn: true, guard: 'false' as GuardMode }

/** Same tree on both sides: the server's carries the loader, the client's the marker. */
function trees(seen: Seen[]) {
  const signedIn: NavigationGuard = () => {
    if (session.signedIn) return true
    if (session.guard === 'redirect') return '/login'
    if (session.guard === 'throw') throw new Error('session store down')

    return false
  }
  const build = (server: boolean): RouteRecord[] => {
    const loader = (value: string) =>
      server
        ? {
            serverLoader: async ({ request, query }: LoaderContext) => {
              const url = new URL(request!.url)
              seen.push({
                search: url.search,
                tags: url.searchParams.getAll('tag'),
                pathname: url.pathname,
                cookie: request!.headers.get('cookie'),
                query: { ...query },
              })

              return { value }
            },
          }
        : { hasServerLoader: true, serverData: serverData() }

    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
    return [
      { path: '/', component: Page },
      { path: '/login', component: Page },
      { path: '/t', component: Page, ...loader('T') },
      // The guard runs on the server only here: a guard that can decide only
      // there (it reads the session) passes in the browser.
      { path: '/dash', component: Page, ...(server ? { beforeEnter: signedIn } : {}), ...loader('DASH-SECRET') },
    ]
  }

  return { server: build(true), client: build(false) }
}

let errorSpy: ReturnType<typeof vi.spyOn>
let warnSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  session.signedIn = true
  session.guard = 'false'
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  errorSpy.mockRestore()
  warnSpy.mockRestore()
  vi.unstubAllGlobals()
})

function setup(onError?: (e: unknown) => void) {
  const seen: Seen[] = []
  const t = trees(seen)
  const handler = createServer({ routes: t.server, config })
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
    handler(new Request(new URL(String(url), ORIGIN), { headers: { ...(init?.headers as object), cookie: 'sid=1' } })),
  )
  const router = createRouter({
    routes: t.client,
    mode: 'memory',
    url: '/',
    ...(onError ? { onError } : {}),
  }) as unknown as RouterInstance

  return { seen, handler, router }
}

describe('a server loader sees the same request on a page load and a data request (#5095)', () => {
  const url = '/t?tag=a&tag=b&flag&q=a+b'

  it('query as written, the page URL, the visitor headers', async () => {
    const { seen, handler, router } = setup()
    try {
      const page = await handler(new Request(`${ORIGIN}${url}`, { headers: { cookie: 'sid=1' } }))
      expect(page.status).toBe(200)
      expect(await router.push(url)).toBe('committed')
      expect(seen).toHaveLength(2)
      const [full, data] = seen
      expect(full).toEqual({
        search: '?tag=a&tag=b&flag&q=a+b',
        tags: ['a', 'b'],
        pathname: '/t',
        cookie: 'sid=1',
        // The first value of a repeated key, as `URLSearchParams.get()`.
        query: { tag: 'a', flag: '', q: 'a b' },
      })
      expect(data).toEqual(full)
    } finally {
      router.destroy()
    }
  })
})

describe('revalidate() after a logout never keeps the old data (#5130)', () => {
  async function onDash(onError?: (e: unknown) => void) {
    const s = setup(onError)
    expect(await s.router.push('/dash')).toBe('committed')
    expect(s.router._loaderData.get(s.router.currentRoute().matched[0]!)).toEqual({ value: 'DASH-SECRET' })
    // The logout action: the session ends on the server.
    session.signedIn = false

    return s
  }

  it('the server guard returns false: the route is replaced by its error state, reported', async () => {
    const onError = vi.fn()
    const { router } = await onDash(onError)
    try {
      session.guard = 'false'
      await router.revalidate()
      expect(router._initialGate()).toBe(true)
      expect(router._initialError()).not.toBeNull()
      expect(onError).toHaveBeenCalledTimes(1)
      expect(String(onError.mock.calls[0]![0])).toMatch(/403/)
    } finally {
      router.destroy()
    }
  })

  it('the server guard redirects: the client follows it to /login', async () => {
    const { router } = await onDash()
    try {
      session.guard = 'redirect'
      await router.revalidate()
      await vi.waitFor(() => expect(router.currentRoute().path).toBe('/login'))
      expect(router._initialGate()).toBe(false)
    } finally {
      router.destroy()
    }
  })

  it('the server guard throws (500, fails closed): the route is replaced by its error state, reported', async () => {
    const onError = vi.fn()
    const { router } = await onDash(onError)
    try {
      session.guard = 'throw'
      await router.revalidate()
      expect(router._initialGate()).toBe(true)
      expect(router._initialError()).not.toBeNull()
      expect(String(onError.mock.calls[0]![0])).toMatch(/500/)
    } finally {
      router.destroy()
    }
  })

  it('still signed in: revalidate refreshes in place', async () => {
    const { router } = await onDash()
    try {
      session.signedIn = true
      await router.revalidate()
      expect(router._initialGate()).toBe(false)
      expect(router.currentRoute().path).toBe('/dash')
    } finally {
      router.destroy()
    }
  })
})
