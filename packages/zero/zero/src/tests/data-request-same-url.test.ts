/**
 * A data request (`/_pyreon/data?path=<page>`) is parsed ONCE, as a URL, and
 * every reader gets that URL: the route-middleware gate, the router (its
 * guards, `useRoute`, the loader context) and the server loader's `request`.
 *
 * The endpoint used to hand the raw `path` string to the router and
 * `new URL(path)` to the loader. URL parsing drops raw TAB/LF/CR and trailing
 * spaces, so the guard saw `role=adm\nin` (allowed) while the loader read
 * `role=admin` and returned the admin data. A browser never sends those
 * characters raw (it percent-encodes them), so a target that holds one is
 * refused; every other target reads the same in all places, and the same as a
 * full page load of that URL.
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { LoaderContext, RouteRecord } from '@pyreon/router'
import { useRoute } from '@pyreon/router'
import { currentRequest } from '@pyreon/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from '../entry-server'

const ORIGIN = 'http://localhost'

interface Reads {
  guard: Record<string, string>[]
  from: string[]
  route: Record<string, string>[]
  loaderQuery: Record<string, string>[]
  loaderUrl: string[]
  loaderRole: (string | null)[]
  currentUrl: string[]
}

const reads: Reads = { guard: [], from: [], route: [], loaderQuery: [], loaderUrl: [], loaderRole: [], currentUrl: [] }

const Page: ComponentFn = () => {
  reads.route.push({ ...useRoute()().query })

  return h('p', null, 'page')
}

// pyreon-lint-disable-next-line pyreon/no-missing-fallback -- a test fixture: an unmatched URL must stay unmatched
const routes: RouteRecord[] = [
  { path: '/', component: Page },
  { path: '/from', component: Page },
  {
    path: '/t',
    component: Page,
    // An allowlist on the query: the admin view is refused.
    beforeEnter: (to, from) => {
      reads.guard.push({ ...to.query })
      reads.from.push(from.path + JSON.stringify(from.query))

      return to.query.role !== 'admin'
    },
    serverLoader: async ({ request, query }: LoaderContext) => {
      const url = new URL(request!.url)
      reads.loaderQuery.push({ ...query })
      reads.loaderUrl.push(request!.url)
      reads.currentUrl.push(currentRequest()?.url ?? 'none')
      reads.loaderRole.push(url.searchParams.get('role'))

      return { secret: url.searchParams.get('role') === 'admin' ? 'ADMIN-SECRET' : 'public' }
    },
  },
]

let errorSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  for (const list of Object.values(reads)) list.length = 0
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => errorSpy.mockRestore())

const handler = createServer({ routes, config: { mode: 'ssr', ssr: { mode: 'string' } } })

async function dataRequest(target: string, from?: string): Promise<{ status: number; body: string }> {
  const fromParam = from === undefined ? '' : `&from=${encodeURIComponent(from)}`
  const res = await handler(new Request(`${ORIGIN}/_pyreon/data?path=${encodeURIComponent(target)}${fromParam}`))

  return { status: res.status, body: await res.text() }
}

/** What each reader saw, cleared for the next request. */
function take(): Reads {
  const copy = JSON.parse(JSON.stringify(reads)) as Reads
  for (const list of Object.values(reads)) list.length = 0

  return copy
}

describe('a data request: guard, useRoute and loader read one URL, the one a full page load reads', () => {
  // Targets a browser can send (percent-encoded where it must be) and the
  // raw forms a crafted request uses instead.
  const accepted = [
    '/t?role=adm%0Ain',
    '/t?role=adm%09in',
    '/t?role=admin%20',
    '/t?role=%20admin',
    '/t?role=a+b',
    '/t?role=a%2Bb',
    '/t?role=a b',
    '/t?role=€',
    '/t?role=%E2%82%AC',
    "/t?role='x'",
    '/t?role=a%26b&tag=1&tag=2&flag',
    '/t?role=x#admin',
    '/t?role=admin',
    '/t?role=admin&role=x',
    '/t?role=x&role=admin',
  ]

  for (const target of accepted) {
    it(`${JSON.stringify(target)}: the same values everywhere, as on a page load`, async () => {
      // A browser never sends the fragment.
      const page = await handler(new Request(`${ORIGIN}${target.split('#')[0]}`))
      const pageHtml = await page.text()
      const full = take()
      const data = await dataRequest(target)
      const viaData = take()

      // The guard decides the same, on the same query.
      expect(viaData.guard).toEqual(full.guard)
      // The router's parse (guard, loader context) is the loader's own parse.
      expect(viaData.loaderQuery).toEqual(viaData.guard.length > 0 && data.status === 200 ? viaData.guard : [])
      expect(viaData.loaderQuery).toEqual(full.loaderQuery)
      expect(viaData.loaderUrl).toEqual(full.loaderUrl)
      // `currentRequest()` in the loader is the page request too (#5129's request scope).
      expect(viaData.currentUrl).toEqual(viaData.loaderUrl)
      expect(full.currentUrl).toEqual(full.loaderUrl)
      expect(viaData.loaderRole).toEqual(full.loaderRole)
      // `useRoute` on the full page load shows that query too.
      if (full.route.length > 0) expect(full.route[0]).toEqual(full.guard[0])
      // Nobody gets the admin data past a guard that refuses it.
      expect(data.body).not.toContain('ADMIN-SECRET')
      expect(pageHtml).not.toContain('ADMIN-SECRET')
    })
  }

  // A repeated key: the router keeps the FIRST value, as the loader's
  // `URLSearchParams.get()` does. With last-wins the guard approved
  // `role=admin&role=x` (it read `x`) and the loader returned the admin data.
  for (const [target, role] of [
    ['/t?role=admin&role=x', 'admin'],
    ['/t?role=x&role=admin', 'x'],
  ] as const) {
    it(`${JSON.stringify(target)}: the guard reads the value the loader reads (${role})`, async () => {
      const page = await handler(new Request(`${ORIGIN}${target}`))
      const pageHtml = await page.text()
      const full = take()
      const data = await dataRequest(target)
      const viaData = take()
      for (const seen of [full, viaData]) {
        expect(seen.guard.map((q) => q.role)).toEqual([role])
        // The loader runs only past the guard, and then reads the same value.
        expect(seen.loaderRole).toEqual(role === 'admin' ? [] : [role])
      }
      expect(data.body).not.toContain('ADMIN-SECRET')
      expect(pageHtml).not.toContain('ADMIN-SECRET')
    })
  }

  // URL parsing would drop or rewrite these, so the router and the loader
  // would read different pages or queries: refused before anything runs.
  const refused = [
    '/t?role=adm\nin',
    '/t?role=adm\rin',
    '/t?role=adm\tin',
    '/t?role=admin ',
    '/t?role=admin\t',
    '/t?role=adm\u0000in',
    '/t?role=adm\u007Fin',
    '/t ',
    '/%2e%2e/t',
    '/x/%2E/t',
  ]

  for (const target of refused) {
    it(`${JSON.stringify(target)}: refused, no guard and no loader runs`, async () => {
      const data = await dataRequest(target)
      const seen = take()
      expect(data.body).not.toContain('ADMIN-SECRET')
      expect(data.status).toBe(400)
      expect(seen.guard).toEqual([])
      expect(seen.loaderUrl).toEqual([])
    })
  }

  it('`from` is read the same way: a crafted value is dropped, an encoded one kept', async () => {
    await dataRequest('/t?role=x', '/from?a=b%0Ac')
    expect(take().from).toEqual(['/from{"a":"b\\nc"}'])
    await dataRequest('/t?role=x')
    const start = take().from
    await dataRequest('/t?role=x', '/from?a=b\nc')
    // Not a page a client router comes from: the guards see START, as when no `from` is sent.
    expect(take().from).toEqual(start)
  })
})
