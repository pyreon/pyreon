// @vitest-environment happy-dom
/**
 * A gate on a CLIENT navigation, both halves together (#5084): the real
 * `createServer` with the documented gates and the real `createRouter().push()`
 * (history mode, as zero's client runs). The only stand-ins are `fetch`, which
 * forwards to the server and FOLLOWS 3xx the way a browser's `fetch` does, and
 * `location.assign` (a document load), which is recorded. Real
 * redirect-following and a real document load run in the `ssr-node` e2e.
 *
 * Before the fix `push('/dash')` rejected with `SyntaxError: Unexpected token
 * '<'` (the followed redirect's HTML) and a 401 gate with "data endpoint
 * returned HTTP 401". The wire format is tested in `data-request-gate.test.ts`.
 */
import { createRouter } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dataUrl, makeServer, ORIGIN, trees } from './data-request-gate.fixture'

/** Browser `fetch` semantics: redirects are followed (`redirect: 'follow'`). */
function installBrowserFetch(handler: (req: Request) => Promise<Response>) {
  const original = globalThis.fetch
  const seen: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    let url = new URL(String(input), ORIGIN)
    let redirected = false
    for (let hops = 0; hops < 20; hops++) {
      seen.push(`${url.pathname}${url.search}`)
      const res = await handler(new Request(url, { headers: init?.headers ?? {} }))
      const loc = res.headers.get('location')
      if ([301, 302, 303, 307, 308].includes(res.status) && loc) {
        url = new URL(loc, url)
        redirected = true
        continue
      }
      if (redirected) Object.defineProperty(res, 'redirected', { value: true })

      return res
    }
    throw new Error('too many redirects')
  }) as typeof fetch

  return { seen, restore: () => void (globalThis.fetch = original) }
}

const cleanups: Array<() => void> = []

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()!()
  // The router's document-load belt lives in sessionStorage across a reload.
  sessionStorage.clear()
})

async function navigate(handler: (req: Request) => Promise<Response>, to: string, base?: string) {
  const f = installBrowserFetch(handler)
  const documentLoads: string[] = []
  const assign = vi.spyOn(window.location, 'assign').mockImplementation((url: string | URL) => {
    documentLoads.push(String(url))
  })
  window.history.replaceState(null, '', base ? `${base}/` : '/')
  const router = createRouter({ routes: trees().client, mode: 'history', ...(base ? { base } : {}) })
  cleanups.push(f.restore, () => assign.mockRestore(), () => router.destroy())
  const outcome = await router.push(to).then(
    (r) => r,
    (e: unknown) => `threw: ${String(e)}`,
  )
  const r = router.currentRoute()

  return { outcome, path: r.path, query: r.query, fetched: f.seen, documentLoads }
}

describe('a gate redirect on a client navigation is a client redirect', () => {
  it('requireUser({ redirectTo }) on a _layout: push(/dash) lands on /login?next=/dash', async () => {
    const res = await navigate(makeServer(), '/dash')
    expect(res.outcome).toBe('committed')
    expect(res.path).toBe('/login')
    expect(res.query.next).toBe('/dash')
    // ONE request: the envelope is not a 3xx, so fetch followed nothing. It
    // carries the route the navigation leaves as `from` (#5106).
    expect(res.fetched).toEqual([`${dataUrl('/dash')}&from=%2F`])
    expect(res.documentLoads).toEqual([])
  })

  it('an app-level middleware redirect: push(/open) lands on /login?next=/open', async () => {
    const authEverywhere: Middleware = (ctx) => {
      if (ctx.url.pathname === '/login' || ctx.req.headers.get('x-user')) return undefined
      return Response.redirect(new URL(`/login?next=${encodeURIComponent(ctx.url.pathname)}`, ctx.url), 302)
    }
    const res = await navigate(makeServer([authEverywhere]), '/open')
    expect(res.outcome).toBe('committed')
    expect(res.path).toBe('/login')
    expect(res.query.next).toBe('/open')
  })

  it('a gate redirect carrying Set-Cookie still navigates', async () => {
    const res = await navigate(makeServer(), '/cookie')
    expect(res.path).toBe('/login')
  })

  it('a page serverLoader throwing redirect() keeps working (the model the gates now follow)', async () => {
    const res = await navigate(makeServer(), '/moved')
    expect(res.outcome).toBe('committed')
    expect(res.path).toBe('/login')
  })

  it('a cross-origin redirect is a DOCUMENT load of that URL; the router stays put', async () => {
    const res = await navigate(makeServer(), '/sso')
    expect(res.outcome).toBe('committed')
    expect(res.documentLoads).toEqual([`https://auth.example.com/login?return=${encodeURIComponent(`${ORIGIN}/sso`)}`])
    expect(res.path).toBe('/')
  })

  it('requireUser({ redirectTo }) under a base: push(/dash) lands on /app/login, with the whole path in next=', async () => {
    const res = await navigate(makeServer([], '/app/'), '/dash', '/app')
    expect(res.path).toBe('/login')
    expect(window.location.pathname).toBe('/app/login')
    expect(res.query.next).toBe('/app/dash')
    expect(res.documentLoads).toEqual([])
  })

  it('under a base: a target outside the base is a document load, one inside is a client navigation', async () => {
    const toOutside: Middleware = (ctx) =>
      ctx.url.pathname === '/app/open' ? Response.redirect(new URL('/login?from=gate', ctx.url), 307) : undefined
    const outside = await navigate(makeServer([toOutside], '/app/'), '/open', '/app')
    expect(outside.documentLoads).toEqual([`${ORIGIN}/login?from=gate`])
    const toLoginInBase: Middleware = (ctx) =>
      ctx.url.pathname === '/app/open' ? Response.redirect(new URL('/app/login?from=gate', ctx.url), 307) : undefined
    const inside = await navigate(makeServer([toLoginInBase], '/app/'), '/open', '/app')
    expect(inside.path).toBe('/login')
    expect(inside.query.from).toBe('gate')
    expect(inside.documentLoads).toEqual([])
  })
})

describe('a refusing gate on a client navigation loads the page as a document', () => {
  it('requireUser() without redirectTo (401): a document load of the page, never the error boundary', async () => {
    const res = await navigate(makeServer(), '/locked')
    expect(res.outcome).toBe('committed')
    expect(res.documentLoads).toEqual([`${window.location.origin}/locked`])
  })

  it('a 403 gate: the same', async () => {
    const res = await navigate(makeServer(), '/forbidden?x=1')
    expect(res.documentLoads).toEqual([`${window.location.origin}/forbidden?x=1`])
  })

  it('an admitted navigation commits with the data', async () => {
    const res = await navigate(makeServer(), '/open')
    expect(res.outcome).toBe('committed')
    expect(res.path).toBe('/open')
    expect(res.documentLoads).toEqual([])
  })
})
