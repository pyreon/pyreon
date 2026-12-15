// @vitest-environment happy-dom
/**
 * The browser half of the data-request denial contract
 * (`data-request-denial-contract.test.ts` has the rest): a history-mode client
 * router against the real `createServer`. A MIDDLEWARE gate that answers its
 * own 403 page reaches the client as `{ document: true }` with the 403 kept,
 * and loads as a document; a page GUARD's 403 (no `document`) cancels. The
 * two share a status, so the client must read `document` first and neither
 * may shadow the other. `location.assign` (a document load) is recorded.
 */
import { h } from '@pyreon/core'
import type { NavigationGuard, RouteRecord } from '@pyreon/router'
import { createRouter, RouterView, serverData } from '@pyreon/router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'
import { ROUTE_GATE_TAG } from '../route-gate'
import type { RouteMiddlewareEntry } from '../types'

const ORIGIN = 'http://localhost'
const TAG = Symbol.for(ROUTE_GATE_TAG)
const Page = () => h('p', null, 'page')
const Layout = () => h('section', null, h(RouterView, null))

function trees(guard: NavigationGuard, ran: { loaders: number }) {
  const build = (server: boolean): RouteRecord[] => {
    const loader = server
      ? {
          serverLoader: async () => {
            ran.loaders++
            return { secret: 'SECRET-42' }
          },
        }
      : { hasServerLoader: true, serverData: serverData() }

    // pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
    return [
      { path: '/', component: Page },
      // A `_layout` whose route middleware answers its own 403 page.
      { path: '/staff', component: Layout, [TAG]: 'gstaff', children: [{ path: '/staff', component: Page, ...loader }] } as RouteRecord,
      // No middleware; the page's guard decides on the server.
      { path: '/guarded', component: Page, beforeEnter: guard, ...loader },
    ]
  }

  return { server: build(true), client: build(false) }
}

const routeMiddleware: RouteMiddlewareEntry[] = [
  {
    pattern: '/staff',
    patterns: ['/staff'],
    gate: 'gstaff',
    middleware: () => new Response('<h1>Staff only</h1>', { status: 403, headers: { 'content-type': 'text/html' } }),
  },
]

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

async function navigate(to: string, guard: NavigationGuard) {
  const ran = { loaders: 0 }
  const { server, client } = trees(guard, ran)
  const handler = createServer({ routes: server, routeMiddleware, config: { mode: 'ssr', ssr: { mode: 'string' } } })
  vi.stubGlobal('fetch', (url: string) => handler(new Request(new URL(String(url), ORIGIN))))
  const documentLoads: string[] = []
  const assign = vi.spyOn(window.location, 'assign').mockImplementation((url: string | URL) => {
    documentLoads.push(String(url))
  })
  window.history.replaceState(null, '', '/')
  const router = createRouter({ routes: client, mode: 'history' })
  cleanups.push(() => assign.mockRestore(), () => router.destroy())
  const outcome = await router.push(to)

  return { outcome, path: router.currentRoute().path, documentLoads, loaders: ran.loaders, loading: router.loading() }
}

describe('a 403 data answer: a middleware page loads as a document, a guard refusal cancels', () => {
  it('route middleware answers its own 403 page: { document: true } → a document load, never a cancel', async () => {
    const res = await navigate('/staff', () => true)
    expect(res.documentLoads).toEqual([`${window.location.origin}/staff`])
    expect(res.loaders).toBe(0)
  })

  it("the page's guard returns false on the server: 403 without document → cancelled, no document load", async () => {
    const res = await navigate('/guarded', () => false)
    expect(res.outcome).toBe('cancelled')
    expect(res.path).toBe('/')
    expect(res.loading).toBe(false)
    expect(res.documentLoads).toEqual([])
    expect(res.loaders).toBe(0)
  })

  it('control: the guard approves → the data, committed', async () => {
    const res = await navigate('/guarded', () => true)
    expect(res.outcome).toBe('committed')
    expect(res.path).toBe('/guarded')
    expect(res.documentLoads).toEqual([])
    expect(res.loaders).toBe(1)
  })
})
