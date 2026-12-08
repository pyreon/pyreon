// @vitest-environment node
//
// #5031 review round 4: the per-visitor decision is made where the render
// READS request-scoped state, not from how middleware wrote it. Middleware can
// put a visitor's data into a store or the query cache without any change
// notification or fetch event (in-place mutation, `update` returning the same
// reference, a plain field, a write that lands after the render began, query
// `initialData`, `hydrate()`, the mutation cache). Each shape below must keep
// the page out of every shared cache and out of the serialised state, and a
// middleware that only READS a cookie or a state-tree hook must not switch
// caching off. Driven through the real `createHandler` / zero `createServer`.
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import type { Middleware, MiddlewareContext } from '@pyreon/server'
import { createHandler } from '@pyreon/server'
import { model } from '@pyreon/state-tree'
import { useCookie } from '@pyreon/storage'
import { defineStore } from '@pyreon/store'
import { createServer } from '@pyreon/zero/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dehydrate, hydrate, QueryClient, QueryClientProvider, useMutationState } from '../index'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const storeState = (html: string): string => html.match(/__PYREON_STORE_STATE__=([^<]*)/)?.[1] ?? '(none)'
const App = () => h(RouterView, null)
const email = (ctx: MiddlewareContext) => ctx.req.headers.get('x-email')
const asAlice = () => new Request('http://x/q', { headers: { 'x-email': 'alice@x' } })
const asAnon = () => new Request('http://x/q')

const pub: Middleware = (ctx) => {
  ctx.headers.set('cache-control', 'public, s-maxage=60')
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => warn.mockRestore())

type Page = () => ReturnType<typeof h>

/**
 * The probe matrix for one middleware shape: zero ISR (default key) for
 * alice then an anonymous visitor, and `createHandler` in string and stream
 * mode with an app-set `public`. None may cache or serialise alice's data.
 */
async function expectPerVisitor(mw: Middleware, Page: Page, loader?: () => Promise<unknown>) {
  const route = { path: '/q', component: Page, ...(loader ? { loader } : {}) }
  const isr = createServer({ routes: [route], config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [mw] })
  const a = await isr(asAlice())
  const at = await a.text()
  expect(at).toContain('alice@x') // the page renders the visitor's data…
  expect(a.headers.get('x-isr-cache')).toBe('BYPASS') // …so it is not cached
  expect(storeState(at)).not.toContain('alice@x') // …nor serialised
  const b = await isr(asAnon())
  expect(b.headers.get('x-isr-cache')).not.toBe('HIT')
  expect(await b.text()).not.toContain('alice@x')
  for (const mode of ['string', 'stream'] as const) {
    const handler = createHandler({ App, routes: [route], middleware: [pub, mw], mode })
    const r = await handler(asAlice())
    const rt = await r.text()
    expect(rt).toContain('alice@x')
    expect(r.headers.get('cache-control')).toBe('private')
    expect(r.headers.get('x-pyreon-per-visitor')).not.toBeNull()
    expect(storeState(rt)).not.toContain('alice@x')
  }
}

describe('stores: middleware writes that notify nothing', () => {
  it('S1: a signal object mutated in place', async () => {
    const useS = defineStore('rt-s1', () => ({ session: signal<{ user: string | null; roles: string[] }>({ user: null, roles: [] }) }))
    const mw: Middleware = (ctx) => {
      const e = email(ctx)
      if (!e) return
      const s = useS().store.session()
      s.user = e
      s.roles.push('admin')
    }
    await expectPerVisitor(mw, () => h('p', null, 'Hi ', () => useS().store.session().user ?? 'guest'))
  })

  it('S2: update() mutating and returning the same reference', async () => {
    const useS = defineStore('rt-s2', () => ({ session: signal<{ user: string | null }>({ user: null }) }))
    const mw: Middleware = (ctx) => {
      const e = email(ctx)
      if (e) useS().store.session.update((s) => ((s.user = e), s))
    }
    await expectPerVisitor(mw, () => h('p', null, 'Hi ', () => useS().store.session().user ?? 'guest'))
  })

  it('S3: a plain (non-signal) store field', async () => {
    const useS = defineStore('rt-s3', () => ({ meta: { user: '' }, n: signal(0) }))
    const mw: Middleware = (ctx) => {
      const e = email(ctx)
      if (e) useS().store.meta.user = e
    }
    await expectPerVisitor(mw, () => h('p', null, 'Hi ', useS().store.meta.user || 'guest'))
  })

  it('S4: an un-awaited write that lands after the render began', async () => {
    const useS = defineStore('rt-s4', () => ({ user: signal<string | null>(null) }))
    const mw: Middleware = (ctx) => {
      const e = email(ctx)
      if (!e) return
      const s = useS()
      void sleep(0).then(() => s.store.user.set(e))
    }
    await expectPerVisitor(mw, () => h('p', null, 'Hi ', () => useS().store.user() ?? 'guest'), async () => {
      await sleep(5)
      return {}
    })
  })
})

describe('query: data that arrives without a fetch or success event', () => {
  it('Q1: ensureQueryData with initialData; the render dehydrates the client', async () => {
    const client = new QueryClient()
    const mw: Middleware = async (ctx) => {
      const e = email(ctx)
      if (e) await client.ensureQueryData({ queryKey: ['me'], queryFn: async () => 'never', initialData: e })
    }
    const Page = () =>
      h('p', null, 'Hi ', String(client.getQueryData(['me']) ?? 'guest'), h('i', null, JSON.stringify(dehydrate(client).queries.length)))
    await expectPerVisitor(mw, Page)
    // The render's own dehydrate never carries the middleware's query.
    const handler = createHandler({ App, routes: [{ path: '/q', component: Page }], middleware: [mw] })
    expect(await (await handler(asAlice())).text()).toContain('<i>0</i>')
  })

  it('Q2: hydrate() into the request client in middleware', async () => {
    const client = new QueryClient()
    const mw: Middleware = (ctx) => {
      const e = email(ctx)
      if (!e) return
      hydrate(client, {
        mutations: [],
        queries: [
          {
            queryKey: ['me2'],
            queryHash: '["me2"]',
            dehydratedAt: Date.now(),
            state: {
              data: e,
              dataUpdateCount: 1,
              dataUpdatedAt: Date.now(),
              error: null,
              errorUpdateCount: 0,
              errorUpdatedAt: 0,
              fetchFailureCount: 0,
              fetchFailureReason: null,
              fetchMeta: null,
              isInvalidated: false,
              status: 'success',
              fetchStatus: 'idle',
            },
          },
        ],
      })
    }
    await expectPerVisitor(mw, () => h('p', null, 'Hi ', String(client.getQueryData(['me2']) ?? 'guest')))
  })

  it('M1: a mutation middleware ran, read with useMutationState, never dehydrated', async () => {
    const client = new QueryClient()
    const mw: Middleware = async (ctx) => {
      const e = email(ctx)
      if (e) await client.getMutationCache().build(client, { mutationKey: ['login'], mutationFn: async (v: string) => v }).execute(e)
    }
    const Inner = () => {
      const vars = useMutationState(() => ({ filters: { mutationKey: ['login'] }, select: (m) => m.state.variables as string }))
      const dehydrated = JSON.stringify(dehydrate(client, { shouldDehydrateMutation: () => true }).mutations.length)
      return h('p', null, 'Hi ', () => vars()[0] ?? 'guest', h('i', null, dehydrated))
    }
    const Page = () => h(QueryClientProvider, { client }, h(Inner, null))
    await expectPerVisitor(mw, Page)
    const handler = createHandler({ App, routes: [{ path: '/q', component: Page }], middleware: [mw] })
    expect(await (await handler(asAlice())).text()).toContain('<i>0</i>')
  })
})

describe('cookie identity through the update idiom, every cache path (probe D2)', () => {
  const useS = defineStore('rt-d2', () => ({ session: signal<{ user: string | null }>({ user: null }) }))
  const sid = (req: Request) => /sid=(\w+)/.exec(req.headers.get('cookie') ?? '')?.[1] ?? null
  const mw: Middleware = (ctx) => {
    const u = sid(ctx.req)
    if (u) useS().store.session.update((s) => ((s.user = `${u}@x`), s))
  }
  const Page = () => h('p', null, 'Hi ', () => useS().store.session().user ?? 'guest')
  const visit = (who?: string) => new Request('http://x/q', who ? { headers: { cookie: `sid=${who}` } } : {})

  it.each([
    ['default key, app public', {}],
    ['locale cacheKey (not per visitor), app public', { cacheKey: (req: Request) => `${new URL(req.url).pathname}::en` }],
  ])('ISR %s: bob and an anonymous visitor never get alice', async (_label, isrCfg) => {
    const isr = createServer({
      routes: [{ path: '/q', component: Page }],
      config: { mode: 'isr', isr: { revalidate: 60, ...isrCfg } },
      middleware: [pub, mw],
    })
    const a = await isr(visit('alice'))
    expect(await a.text()).toContain('alice@x')
    expect(a.headers.get('x-isr-cache')).toBe('BYPASS')
    for (const who of ['bob', undefined]) {
      const r = await isr(visit(who))
      expect(r.headers.get('x-isr-cache')).not.toBe('HIT')
      expect(await r.text()).not.toContain('alice')
    }
  })

  it.each(['string', 'stream'] as const)('createHandler %s with app public: downgraded to private', async (mode) => {
    const handler = createHandler({ App, routes: [{ path: '/q', component: Page }], middleware: [pub, mw], mode })
    const r = await handler(visit('alice'))
    expect(await r.text()).toContain('alice@x')
    expect(r.headers.get('cache-control')).toBe('private')
  })
})

describe('reads that hold no visitor data do not switch caching off (probe D3)', () => {
  const Session = model({ state: { user: '' } })
  const useSession = Session.asHook('rt-d3-session')
  const Page = () => h('p', null, 'public page')
  const cookieGuard: Middleware = () => {
    void useCookie<string>('sid', '')()
  }
  const treeGuard: Middleware = () => {
    void useSession().user()
  }

  it.each([
    ['an anonymous useCookie read (no Cookie header)', [cookieGuard], {}],
    ['a state-tree read the page never renders', [treeGuard], {}],
    ['a useCookie read of an absent cookie, app public, another cookie sent', [pub, cookieGuard], { cookie: 'consent=1' }],
  ] as const)('ISR: %s is cached', async (_label, middleware, headers) => {
    const isr = createServer({
      routes: [{ path: '/q', component: Page }],
      config: { mode: 'isr', isr: { revalidate: 60 } },
      middleware: [...middleware],
    })
    const first = await isr(new Request('http://x/q', { headers }))
    await first.text()
    expect(first.headers.get('x-isr-cache')).toBe('MISS')
    const second = await isr(new Request('http://x/q', { headers }))
    await second.text()
    expect(second.headers.get('x-isr-cache')).toBe('HIT')
    expect(second.headers.get('x-pyreon-per-visitor')).toBeNull()
  })

  it('createHandler with app public, an anonymous useCookie read: stays public', async () => {
    const handler = createHandler({ App, routes: [{ path: '/q', component: Page }], middleware: [pub, cookieGuard] })
    const r = await handler(new Request('http://x/q'))
    await r.text()
    expect(r.headers.get('cache-control')).toBe('public, s-maxage=60')
  })

  it('a cookie middleware wrote that the request did not send: the render gets its own entry, as on main (#5031 round 5)', async () => {
    const Shown = () => h('p', null, `sid=${useCookie<string>('sid', '')()}`)
    const writer: Middleware = (ctx) => {
      const e = email(ctx)
      if (e) useCookie<string>('sid', '').set(e)
    }
    const handler = createHandler({ App, routes: [{ path: '/q', component: Shown }], middleware: [pub, cookieGuard, writer] })
    const r = await handler(asAlice())
    expect(await r.text()).not.toContain('alice@x')
    expect(r.headers.get('cache-control')).toBe('public, s-maxage=60')
  })
})
