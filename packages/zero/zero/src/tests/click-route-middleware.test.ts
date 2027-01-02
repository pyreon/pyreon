// @vitest-environment happy-dom
/**
 * A click on a page with route middleware runs it, as a page load does.
 *
 * The browser's record of a route file with `middleware` carries
 * `hasServerMiddleware`; the router asks the data endpoint before it shows the
 * page, and the server answers with what the middleware decided. Here a
 * history-mode client router works against the real `createServer`; every
 * request of the browser is recorded, and so is a document load.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, defineSearch, hydrateLoaderData, RouterView, serverData } from '@pyreon/router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { ROUTE_GATE_TAG } from '../route-gate'
import type { RouteMiddlewareEntry } from '../types'

const ORIGIN = 'http://localhost'
const TAG = Symbol.for(ROUTE_GATE_TAG)
const Page = () => h('p', null, 'page')
const Layout = () => h('section', null, h(RouterView, null))

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

/** An app whose `/account` layout and `/staff` page have middleware that answers `answer()`. */
function app(answer: (url: URL) => Response | undefined) {
  const log: string[] = []

  const build = (server: boolean): RouteRecord[] => {
    const gated = (gate: string) => (server ? { [TAG]: gate } : { hasServerMiddleware: true, serverData: serverData() })
    const serverLoaded = server
      ? {
          serverLoader: async () => {
            log.push('server loader')

            return { total: 42 }
          },
        }
      : { hasServerLoader: true, serverData: serverData() }

    const loader = async () => {
      log.push('loader')

      return 'orders'
    }

    const guard = () => {
      log.push(server ? 'guard on the server' : 'guard')

      return true
    }

    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
    return [
      { path: '/', component: Page },
      { path: '/open', component: Page },
      { path: '/login', component: Page },
      {
        path: '/account',
        component: Layout,
        ...gated('gaccount'),
        children: [
          { path: '/account', component: Page },
          { path: '/account/orders', component: Page, loader },
          { path: '/account/guarded', component: Page, beforeEnter: guard },
          { path: '/account/report', component: Page, ...serverLoaded },
        ],
      } as RouteRecord,
      { path: '/staff', component: Page, ...gated('gstaff') } as RouteRecord,
    ]
  }

  const entry = (path: string, gate: string): RouteMiddlewareEntry => ({
    pattern: path,
    patterns: [path, `${path}/*`],
    gate,
    middleware: (ctx) => {
      log.push(`middleware ${ctx.url.pathname}${ctx.url.search}`)

      return answer(ctx.url)
    },
  })

  const handler = createServer({
    routes: build(true),
    routeMiddleware: [entry('/account', 'gaccount'), entry('/staff', 'gstaff')],
    config: { mode: 'ssr', ssr: { mode: 'string' } },
  })
  const requests: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(decodeURIComponent(String(url).replace(/^.*\?path=([^&]*).*$/, '$1')))
    const res = await handler(new Request(new URL(String(url), ORIGIN)))
    log.push('answer')

    return res
  })
  const documents: string[] = []
  const assign = vi.spyOn(window.location, 'assign').mockImplementation((url: string | URL) => {
    documents.push(String(url).replace(window.location.origin, ''))
  })
  const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {
    documents.push('reload')
  })

  const open = (at = '/') => {
    window.history.replaceState(null, '', at)
    const router = createRouter({ routes: build(false), mode: 'history' })
    cleanups.push(() => assign.mockRestore(), () => reload.mockRestore(), () => router.destroy())

    return router
  }

  return { open, log, requests, documents }
}

const toLogin = (url: URL) =>
  new Response(null, { status: 302, headers: { location: `/login?next=${encodeURIComponent(url.pathname + url.search)}` } })

const refusal = (status: number) => () => new Response('<h1>No</h1>', { status, headers: { 'content-type': 'text/html' } })

describe('a click on a page with route middleware', () => {
  it('is answered by the middleware: it passes, so the page is shown', async () => {
    const { open, log, requests, documents } = app(() => undefined)
    const router = open()
    expect(await router.push('/account')).toBe('committed')
    expect(router.currentRoute().path).toBe('/account')
    expect(requests).toEqual(['/account'])
    expect(log).toEqual(['middleware /account', 'answer'])
    expect(documents).toEqual([])
  })

  it('goes where the middleware redirects, and the page is never shown', async () => {
    const { open, documents } = app(toLogin)
    const router = open()
    const shown: string[] = []
    cleanups.push(router.afterEach((to) => void shown.push(to.path)))
    await router.push('/account?tab=2')
    expect(router.currentRoute().path).toBe('/login')
    expect(router.currentRoute().query).toEqual({ next: '/account?tab=2' })
    expect(shown).toEqual(['/login'])
    expect(documents).toEqual([])
  })

  it.each([401, 403, 404])('loads the page as a document when the middleware answers %i', async (status) => {
    const { open, documents } = app(refusal(status))
    const router = open()
    await router.push('/staff?of=1')
    expect(documents).toEqual(['/staff?of=1'])
    expect(router.currentRoute().path).toBe('/')
  })

  it('runs a loader of the browser only after the middleware passed', async () => {
    const passing = app(() => undefined)
    await passing.open().push('/account/orders')
    expect(passing.requests).toEqual(['/account/orders'])
    expect(passing.log).toEqual(['middleware /account/orders', 'answer', 'loader'])

    const refusing = app(toLogin)
    await refusing.open().push('/account/orders')
    expect(refusing.log).toEqual(['middleware /account/orders', 'answer'])
  })

  it('uses the request of a server loader, not a second one', async () => {
    const { open, log, requests } = app(() => undefined)
    await open().push('/account/report')
    expect(requests).toEqual(['/account/report'])
    expect(log).toEqual(['middleware /account/report', 'server loader', 'answer'])
  })

  it('runs again for another page under the same layout', async () => {
    let signedIn = true
    const { open, requests } = app((url) => (signedIn ? undefined : toLogin(url)))
    const router = open()
    await router.push('/account')
    signedIn = false
    await router.push('/account/guarded')
    expect(requests).toEqual(['/account', '/account/guarded'])
    expect(router.currentRoute().path).toBe('/login')
  })

  it('leaves the guards of a page without a server loader to the browser', async () => {
    const { open, log } = app(() => undefined)
    expect(await open().push('/account/guarded')).toBe('committed')
    expect(log).toEqual(['guard', 'middleware /account/guarded', 'answer'])
  })
})

describe('an address whose `search` refuses it shows another page', () => {
  it('gets the data of the page that is shown', async () => {
    const build = (server: boolean): RouteRecord[] => [
      { path: '/', component: Page },
      {
        path: '/need',
        component: Page,
        search: defineSearch(() => {
          throw new Error('a key is missing')
        }),
      },
      { path: '*', component: Page, ...(server ? { serverLoader: async () => 'DATA' } : { hasServerLoader: true, serverData: serverData() }) },
    ]
    const handler = createServer({ routes: build(true), config: { mode: 'ssr', ssr: { mode: 'string' } } })
    const answers: unknown[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      const res = await handler(new Request(new URL(String(url), ORIGIN)))
      answers.push(await res.clone().json())

      return res
    })
    window.history.replaceState(null, '', '/')
    const router = createRouter({ routes: build(false), mode: 'history' })
    cleanups.push(() => router.destroy())
    expect(await router.push('/need')).toBe('committed')
    expect(answers).toEqual([{ data: { 0: 'DATA' } }])
  })
})

describe('what does not ask', () => {
  it('a page without middleware', async () => {
    const { open, requests } = app(toLogin)
    expect(await open().push('/open')).toBe('committed')
    expect(requests).toEqual([])
  })

  it('the page on screen: its first load in the browser, a new query, a new fragment', async () => {
    const { open, requests } = app(toLogin)
    const router = open('/account?tab=1')
    await router.isReady()
    await router.replace('/account?tab=1')
    await router.push('/account?tab=1#top')
    await router.push('/account?tab=2')
    expect(router.currentRoute().query).toEqual({ tab: '2' })
    expect(requests).toEqual([])
  })
})

describe('the page on screen asks again', () => {
  it('at another query when it has a server loader, as before', async () => {
    const { open, log, requests } = app(() => undefined)
    const router = open('/account/report?of=1')
    // The page came from the server with its data.
    hydrateLoaderData(router as never, { '/account/report': { total: 1 } })
    await router.isReady()
    await router.push('/account/report?of=2')
    expect(requests).toEqual(['/account/report?of=2'])
    expect(log).toEqual(['middleware /account/report?of=2', 'server loader', 'answer'])
  })

  it('on revalidate(); refused, the page is loaded again', async () => {
    let signedIn = true
    const { open, requests, documents } = app((url) => (signedIn ? undefined : toLogin(url)))
    const router = open('/account')
    await router.isReady()
    await router.revalidate()
    expect(requests).toEqual(['/account'])
    expect(router.currentRoute().path).toBe('/account')
    signedIn = false
    await router.revalidate()
    await vi.waitFor(() => expect(router.currentRoute().path).toBe('/login'))
    expect(requests).toEqual(['/account', '/account'])
    expect(documents).toEqual([])
  })

  it.each(['/account', '/account?tab=2'])('when a guard of the browser had refused it and approves it later, at %s', async (address) => {
    let approved = false
    const { open, requests } = app(toLogin)
    const router = open('/account')
    router.beforeEach(() => approved)
    await router.isReady()
    expect(router.currentRoute().matched).toEqual([])
    approved = true
    await router.push(address)
    expect(requests).toEqual([address])
    expect(router.currentRoute().path).toBe('/login')
  })

  it('after a refusal that could not load it again: a new query does not bring it back', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    cleanups.push(() => error.mockRestore())
    const { open, requests, documents } = app(refusal(401))
    const router = open('/account')
    await router.isReady()
    // The first refusal loads the page again. The second one within a minute shows the error state.
    await router.revalidate()
    await router.revalidate()
    expect(documents).toEqual(['reload'])
    await router.push('/account?tab=2')
    expect(requests).toEqual(['/account', '/account', '/account?tab=2'])
    expect(documents).toEqual(['reload', '/account?tab=2'])
    expect(router.currentRoute().matched).toEqual([])
  })
})
