// @vitest-environment node
//
// #5031 review round 5. The design rests on one invariant: the render only
// ever reads request-scoped state its own frame created, or state that makes
// the request per-visitor and is kept out of the page; and a per-visitor
// response carries no shared-cache permission in ANY header. Each block below
// is a shape round 5 found that broke it, driven through the real
// `createHandler` / zero `createServer`.
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { createRouter, RouterView } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { createHandler, renderPage } from '@pyreon/server'
import { setCookieSource, useCookie } from '@pyreon/storage'
import { defineStore } from '@pyreon/store'
import { createServer } from '@pyreon/zero/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '../index'

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))
const p = (html: string) => (html.match(/<p>[^]*?<\/p>/)?.[0] ?? '(no p)').replace(/<!--\/?\$-->/g, '')
const storeState = (html: string): string => html.match(/__PYREON_STORE_STATE__=([^<]*)/)?.[1] ?? '(none)'
const App = () => h(RouterView, null)
const email = (ctx: MiddlewareContext) => ctx.req.headers.get('x-forwarded-email')
const ALICE = { 'x-forwarded-email': 'alice@x' }

const pub: Middleware = (ctx) => {
  ctx.headers.set('cache-control', 'public, s-maxage=60')
}

// The documented server cookie source (requests here run one at a time).
let currentCookie = ''

const cookieMw: Middleware = (ctx) => {
  currentCookie = ctx.req.headers.get('cookie') ?? ''
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  setCookieSource(() => currentCookie)
})

afterEach(() => {
  warn.mockRestore()
  setCookieSource(null)
})

type Route = { component: () => ReturnType<typeof h>; loader?: () => Promise<unknown> }

/** alice then an anonymous visitor through zero ISR, and alice through `createHandler` string + stream with app `public`. */
async function visit(mws: Middleware[], route: Route, who: Record<string, string> = ALICE, anon: Record<string, string> = {}) {
  const routes = [{ path: '/q', ...route }]
  const isr = createServer({ routes, config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [cookieMw, ...mws] })
  const alice = await isr(new Request('http://x/q', { headers: who }))
  const aliceHtml = await alice.text()
  const anonRes = await isr(new Request('http://x/q', { headers: anon }))
  const anonHtml = await anonRes.text()
  const handlers = []
  for (const mode of ['string', 'stream'] as const) {
    const handler = createHandler({ App, routes, middleware: [cookieMw, pub, ...mws], mode })
    const res = await handler(new Request('http://x/q', { headers: who }))
    handlers.push({ mode, res, html: await res.text() })
  }

  return { alice, aliceHtml, anonRes, anonHtml, handlers }
}

/** The page shows alice's data: it must be per-visitor everywhere and not serialised. */
function expectPerVisitor(r: Awaited<ReturnType<typeof visit>>) {
  expect(p(r.aliceHtml)).toContain('alice@x')
  expect(r.alice.headers.get('x-isr-cache')).toBe('BYPASS')
  expect(storeState(r.aliceHtml)).not.toContain('alice@x')
  expect(r.anonRes.headers.get('x-isr-cache')).not.toBe('HIT')
  expect(r.anonHtml).not.toContain('alice@x')
  for (const { res, html } of r.handlers) {
    expect(p(html)).toContain('alice@x')
    expect(res.headers.get('cache-control')).toBe('private')
    expect(storeState(html)).not.toContain('alice@x')
  }
}

describe('F1: a cookie the request did not send — the render gets its own entry, never middleware’s object', () => {
  it('F1a: a default derived from the visitor', async () => {
    const r = await visit([(ctx) => void (email(ctx) && useCookie<string>('r5-greet', email(ctx)!))], {
      component: () => h('p', null, 'Hi ', () => useCookie<string>('r5-greet', 'guest')()),
    })
    for (const html of [r.aliceHtml, r.anonHtml, ...r.handlers.map((x) => x.html)]) {
      expect(p(html)).toContain('Hi guest')
      expect(html).not.toContain('alice@x')
    }
  })

  it('F1b: an object default mutated in place', async () => {
    const r = await visit(
      [
        (ctx) => {
          const e = email(ctx)
          if (e) useCookie<{ name: string }>('r5-prefs', { name: 'guest' }).peek().name = e
        },
      ],
      { component: () => h('p', null, 'Hi ', () => useCookie<{ name: string }>('r5-prefs', { name: 'guest' })().name) },
    )
    for (const html of [r.aliceHtml, r.anonHtml, ...r.handlers.map((x) => x.html)]) expect(html).not.toContain('alice@x')
  })

  it('F1c: identity from a sent sid cookie, an unsent cookie mutated in place, app public', async () => {
    const r = await visit(
      [
        pub,
        () => {
          const sid = useCookie<string>('sid', '').peek()
          if (sid) useCookie<{ name: string }>('r5-prefs2', { name: 'guest' }).peek().name = `${sid}@x`
        },
      ],
      { component: () => h('p', null, 'Hi ', () => useCookie<{ name: string }>('r5-prefs2', { name: 'guest' })().name) },
      { cookie: 'sid=%22alice%22' },
      { cookie: 'sid=' },
    )
    for (const html of [r.aliceHtml, r.anonHtml, ...r.handlers.map((x) => x.html)]) expect(html).not.toContain('alice@x')
  })

  it('a cookie the request SENT, read by the page, makes it per-visitor', async () => {
    const r = await visit([() => void useCookie<string>('sid', '')()], { component: () => h('p', null, `sid=${useCookie<string>('sid', '')()}@x`) }, {
      cookie: 'sid=%22alice%22',
    })
    expect(r.alice.headers.get('x-isr-cache')).toBe('BYPASS')
    for (const { res } of r.handlers) expect(res.headers.get('cache-control')).toBe('private')
  })
})

describe('F2/F5b: "the render has begun" belongs to the async frame, not to the request', () => {
  it('F2a: un-awaited middleware work writes a store the render created', async () => {
    const useS = defineStore('r5-late', () => ({ user: signal<string | null>(null) }))
    expectPerVisitor(
      await visit([(ctx) => void (email(ctx) && delay(1).then(() => useS().store.user.set(email(ctx))))], {
        component: () => h('p', null, 'Hi ', () => useS().store.user() ?? 'guest'),
        loader: async () => {
          useS()
          await delay(10)
          return {}
        },
      }),
    )
  })

  it('F2b: un-awaited middleware work sets a query the render reads', async () => {
    const client = new QueryClient()
    expectPerVisitor(
      await visit([(ctx) => void (email(ctx) && delay(1).then(() => client.setQueryData(['r5-me'], email(ctx))))], {
        component: () => h('p', null, 'Hi ', String(client.getQueryData(['r5-me']) ?? 'guest')),
        loader: async () => {
          await delay(10)
          return {}
        },
      }),
    )
  })

  it('F5b: middleware renders a page for the same request, then fills the session store', async () => {
    const useS = defineStore('r5-mail-sess', () => ({ user: signal<string | null>(null) }))
    const Mail = () => h('p', null, 'mail')
    const mw: Middleware = async (ctx) => {
      const e = email(ctx)
      if (!e) return
      const router = createRouter({ routes: [{ path: '/mail', component: Mail }], mode: 'history', url: '/mail' })
      await renderPage(App, router, '/mail', { request: ctx.req })
      useS().store.user.set(e)
    }
    expectPerVisitor(await visit([mw], { component: () => h('p', null, 'Hi ', () => useS().store.user() ?? 'guest') }))
  })
})

describe('F3: a per-visitor response keeps no shared-cache permission in any header', () => {
  const useS = defineStore('r5-hdr', () => ({ user: signal<string | null>(null) }))
  const mw: Middleware = (ctx) => {
    const e = email(ctx)
    if (e) useS().store.user.set(e)
  }
  const Page = () => h('p', null, 'Hi ', () => useS().store.user() ?? 'guest')
  const SHARED = ['cdn-cache-control', 'surrogate-control', 'edge-control', 'vercel-cdn-cache-control', 'cloudflare-cdn-cache-control']
  const variants: [string, Middleware][] = [
    ['public + CDN-Cache-Control', (ctx) => {
      ctx.headers.set('cache-control', 'public, s-maxage=60')
      ctx.headers.set('cdn-cache-control', 'public, max-age=60')
    }],
    ['Surrogate-Control + Edge-Control', (ctx) => {
      ctx.headers.set('cache-control', 'public, max-age=0')
      ctx.headers.set('surrogate-control', 'max-age=60')
      ctx.headers.set('edge-control', 'cache-maxage=60s')
    }],
    ['a vendor *-CDN-Cache-Control only', (ctx) => {
      ctx.headers.set('vercel-cdn-cache-control', 'max-age=60')
      ctx.headers.set('cloudflare-cdn-cache-control', 'max-age=60')
    }],
    ['Expires only', (ctx) => void ctx.headers.set('expires', new Date(Date.now() + 60_000).toUTCString())],
    ['no cache headers at all', () => undefined],
  ]

  it.each(variants)('createHandler string + stream and zero ssr: %s', async (_label, hdr) => {
    const responses: Response[] = []
    for (const mode of ['string', 'stream'] as const) {
      responses.push(await createHandler({ App, routes: [{ path: '/q', component: Page }], middleware: [hdr, mw], mode })(new Request('http://x/q', { headers: ALICE })))
    }
    responses.push(
      await createServer({ routes: [{ path: '/q', component: Page }], config: { mode: 'ssr' }, middleware: [hdr, mw] })(new Request('http://x/q', { headers: ALICE })),
    )
    for (const res of responses) {
      expect(p(await res.text())).toContain('alice@x')
      expect(res.headers.get('cache-control')).toMatch(/^private/)
      expect(res.headers.get('cache-control')).not.toMatch(/public|s-maxage/)
      for (const name of SHARED) expect(res.headers.get(name)).toBeNull()
      expect(res.headers.get('x-pyreon-per-visitor')).not.toBeNull()
    }
  })

  it('an anonymous request keeps every header the app set', async () => {
    const res = await createHandler({ App, routes: [{ path: '/q', component: Page }], middleware: [variants[0]![1], mw] })(new Request('http://x/q'))
    await res.text()
    expect(res.headers.get('cache-control')).toBe('public, s-maxage=60')
    expect(res.headers.get('cdn-cache-control')).toBe('public, max-age=60')
  })
})

describe('the two clean ways out for an auth guard that reads the session store on every request', () => {
  const sid = (req: Request) => /sid=(\w+)/.exec(req.headers.get('cookie') ?? '')?.[1] ?? null
  const Page = (use: () => { store: { user: () => string | null } }) => () => h('p', null, 'Hi ', () => use().store.user() ?? 'guest')

  it('as written (the store created for every request): anonymous visitors are not cached', async () => {
    const useSession = defineStore('r5-o1', () => ({ user: signal<string | null>(null) }))
    const guard: Middleware = (ctx) => {
      const s = useSession()
      const who = sid(ctx.req)
      if (who) s.store.user.set(`${who}@x`)
    }
    const isr = createServer({ routes: [{ path: '/q', component: Page(useSession) }], config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [guard] })
    expect((await isr(new Request('http://x/q'))).headers.get('x-isr-cache')).toBe('BYPASS')
    expect((await isr(new Request('http://x/q'))).headers.get('x-isr-cache')).toBe('BYPASS')
    const says = warn.mock.calls.map((c: unknown[]) => String(c[0])).find((m: string) => m.includes('Not caching'))
    expect(says).toContain('only when the request carries a session')
    expect(says).toContain('cacheKeyPerVisitor: true')
  })

  it('way out 1: create the session store only when the request carries a session cookie', async () => {
    const useSession = defineStore('r5-o1-gated', () => ({ user: signal<string | null>(null) }))
    const guard: Middleware = (ctx) => {
      const who = sid(ctx.req)
      if (who) useSession().store.user.set(`${who}@x`)
    }
    const isr = createServer({ routes: [{ path: '/q', component: Page(useSession) }], config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [guard] })
    expect((await isr(new Request('http://x/q'))).headers.get('x-isr-cache')).toBe('MISS')
    const hit = await isr(new Request('http://x/q'))
    expect(hit.headers.get('x-isr-cache')).toBe('HIT')
    expect(p(await hit.text())).toContain('Hi guest')
    const alice = await isr(new Request('http://x/q', { headers: { cookie: 'sid=alice' } }))
    expect(p(await alice.text())).toContain('alice@x')
    expect(alice.headers.get('x-isr-cache')).not.toBe('HIT')
    const anon = await isr(new Request('http://x/q'))
    expect(anon.headers.get('x-isr-cache')).toBe('HIT')
    expect(await anon.text()).not.toContain('alice@x')
  })

  it('way out 2: a cacheKey per visitor (cacheKeyPerVisitor: true) keeps anonymous visitors on one cached key', async () => {
    const useSession = defineStore('r5-o1-keyed', () => ({ user: signal<string | null>(null) }))
    const guard: Middleware = (ctx) => {
      const s = useSession()
      const who = sid(ctx.req)
      if (who) s.store.user.set(`${who}@x`)
    }
    const isr = createServer({
      routes: [{ path: '/q', component: Page(useSession) }],
      config: {
        mode: 'isr',
        isr: { revalidate: 60, cacheKeyPerVisitor: true, cacheKey: (req) => `${new URL(req.url).pathname}::${sid(req) ?? 'anon'}` },
      },
      middleware: [guard],
    })
    expect((await isr(new Request('http://x/q'))).headers.get('x-isr-cache')).toBe('MISS')
    expect((await isr(new Request('http://x/q'))).headers.get('x-isr-cache')).toBe('HIT')
    expect((await isr(new Request('http://x/q', { headers: { cookie: 'sid=alice' } }))).headers.get('x-isr-cache')).toBe('MISS')
    const bob = await isr(new Request('http://x/q', { headers: { cookie: 'sid=bob' } }))
    expect(await bob.text()).not.toContain('alice@x')
    const anon = await isr(new Request('http://x/q'))
    expect(anon.headers.get('x-isr-cache')).toBe('HIT')
    expect(await anon.text()).not.toContain('alice@x')
  })
})
