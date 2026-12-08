// @vitest-environment node
//
// #5031 review round 3: EVERY request-scoped channel middleware can write
// before the render marks the request per-visitor, not only stores and
// queries: a state-tree hook, `@pyreon/storage`, and context middleware
// provided (`pushContext`). Through the real zero ISR (default key) and
// `createHandler` with an app-set `public` header. Also: a store middleware
// only READS stays the render's (main's output, byte for byte), and the
// reason is visible in production (`x-pyreon-per-visitor`, a warning).
import { createContext, h, pushContext, useContext, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { RouterView } from '@pyreon/router'
import type { Middleware } from '@pyreon/server'
import { createHandler } from '@pyreon/server'
import { model } from '@pyreon/state-tree'
import { useMemoryStorage } from '@pyreon/storage'
import { defineStore } from '@pyreon/store'
import { createServer } from '@pyreon/zero/server'
import { dehydrate, QueryClient } from '../index'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const App = () => h(RouterView, null)
const p = (html: string) => html.match(/<p>[^]*?<\/p>/)?.[0]
const as = (email?: string) => new Request('http://x/q', email ? { headers: { 'x-forwarded-email': email } } : {})

const Session = model({ state: { user: '' } }).actions((self: { user: { set(v: string): void } }) => ({
  setUser(u: string) {
    self.user.set(u)
  },
}))

const useSession = Session.asHook('channels-session')
const Who = createContext<string>('guest')

type Channel = { name: string; mw: Middleware; Page: () => VNodeChild; reason: string }
const email = (ctx: { req: Request }) => ctx.req.headers.get('x-forwarded-email')

const channels: Channel[] = [
  {
    name: 'state-tree',
    mw: (ctx) => {
      const who = email(ctx)
      if (who) useSession().setUser(who)
    },
    Page: () => h('p', null, 'Hi ', () => useSession().user() || 'guest'),
    reason: 'state-tree "channels-session"',
  },
  {
    name: 'storage',
    mw: (ctx) => {
      const who = email(ctx)
      if (who) useMemoryStorage<string>('channels-viewer', '').set(who)
    },
    Page: () => h('p', null, 'Hi ', () => useMemoryStorage<string>('channels-viewer', '')() || 'guest'),
    // The first pre-render entry the render looks up (#5031 round 4: read time).
    reason: 'storage "entry:memory:channels-viewer"',
  },
  {
    name: 'context',
    mw: (ctx) => {
      const who = email(ctx)
      if (who) pushContext(new Map([[Who.id, who]]))
    },
    Page: () => h('p', null, 'Hi ', useContext(Who)),
    reason: 'context provided before the render (provide() / pushContext in middleware)',
  },
]

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => warn.mockRestore())

describe('every pre-render channel marks the request per-visitor', () => {
  it.each(channels)('$name: zero ISR (default key) never serves alice’s render to the next visitor', async ({ mw, Page, reason }) => {
    const handler = createServer({ routes: [{ path: '/q', component: Page }], config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [mw] })
    const alice = await handler(as('alice@x'))
    expect(p(await alice.text())).toContain('alice@x')
    expect(alice.headers.get('x-isr-cache')).toBe('BYPASS')
    expect(alice.headers.get('x-pyreon-per-visitor')).toBe(reason)
    const anon = await handler(as())
    const anonHtml = await anon.text()
    expect(anon.headers.get('x-isr-cache')).toBe('MISS')
    expect(anonHtml).not.toContain('alice')
    expect(p(anonHtml)).toContain('guest')
  })

  it.each(channels)('$name: createHandler downgrades an app-set public header and names the reason', async ({ mw, Page, reason }) => {
    for (const mode of ['string', 'stream'] as const) {
      const pub: Middleware = (ctx) => void ctx.headers.set('cache-control', 'public, s-maxage=60')
      const handler = createHandler({ App, routes: [{ path: '/q', component: Page }], middleware: [pub, mw], mode })
      const alice = await handler(as('alice@x'))
      expect(p(await alice.text())).toContain('alice@x')
      expect(alice.headers.get('cache-control')).toBe('private')
      // A streamed page decides before its body renders: the first entry
      // created before the render, of the same channel.
      if (mode === 'string') expect(alice.headers.get('x-pyreon-per-visitor')).toBe(reason)
      else expect(alice.headers.get('x-pyreon-per-visitor')).toMatch(new RegExp(`^${reason.split(' ')[0]}`))
      const anon = await handler(as())
      await anon.text()
      expect(anon.headers.get('cache-control')).toBe('public, s-maxage=60')
      expect(anon.headers.get('x-pyreon-per-visitor')).toBeNull()
    }
  })

  it('production: the ISR refusal warns once per handler, naming the cause and the options', async () => {
    const prev = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      const { mw, Page } = channels[0]!
      const handler = createServer({ routes: [{ path: '/q', component: Page }], config: { mode: 'isr', isr: { revalidate: 60 } }, middleware: [mw] })
      await (await handler(as('alice@x'))).text()
      await (await handler(as('bob@x'))).text()
      const says = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.includes('Not caching'))
      expect(says).toHaveLength(1)
      expect(says[0]).toContain('state-tree "channels-session"')
      expect(says[0]).toContain('cacheKeyPerVisitor: true')
    } finally {
      process.env.NODE_ENV = prev
    }
  })

  it('a key declared per visitor caches the per-visitor page even though its CDN header became private', async () => {
    const { mw, Page } = channels[0]!
    const pub: Middleware = (ctx) => void ctx.headers.set('cache-control', 'public, s-maxage=60')
    const handler = createServer({
      routes: [{ path: '/q', component: Page }],
      config: { mode: 'isr', isr: { revalidate: 60, cacheKeyPerVisitor: true, cacheKey: (req) => `/q|${req.headers.get('x-forwarded-email')}` } },
      middleware: [pub, mw],
    })
    expect((await handler(as('alice@x'))).headers.get('x-isr-cache')).toBe('MISS')
    const again = await handler(as('alice@x'))
    expect(again.headers.get('x-isr-cache')).toBe('HIT')
    expect(again.headers.get('cache-control')).toBe('private')
    expect(p(await again.text())).toContain('alice@x')
  })
})

describe('#5031 round 4: a store middleware only READS, the loader fills and the page renders (probeC3)', () => {
  it('is per-visitor (the render reads a store created before it) and not serialised; dev says why', async () => {
    const useCart = defineStore('channels-c3cart', () => ({ items: signal<string[]>([]) }))
    const guard: Middleware = (ctx) => void ctx.headers.set('x-cart', String(useCart().store.items().length))
    const pub: Middleware = (ctx) => void ctx.headers.set('cache-control', 'public, s-maxage=60')
    const loader = async () => {
      useCart().store.items.set(['from-loader'])
      return {}
    }
    const Page = () => h('p', null, () => useCart().store.items().join(','))
    const handler = createHandler({ App, routes: [{ path: '/', component: Page, loader }], middleware: [pub, guard] })
    const res = await handler(new Request('http://x/'))
    const html = await res.text()
    expect(p(html)).toContain('from-loader')
    expect(html).not.toContain('__PYREON_STORE_STATE__={"channels-c3cart"')
    expect(res.headers.get('cache-control')).toBe('private')
    expect(res.headers.get('x-pyreon-per-visitor')).toBe('store "channels-c3cart"')
    expect(warn.mock.calls.some((c: unknown[]) => String(c[0]).includes('channels-c3cart'))).toBe(true)
  })
})

describe('queries: a fetch middleware STARTED is the middleware’s, even when it settles during the render', () => {
  it('not dehydrated by the render; a query the render sets is; the render enumerating a pre-render query marks', async () => {
    const client = new QueryClient()
    const warm: Middleware = (ctx) => {
      if (ctx.req.headers.has('x-forwarded-email')) {
        void client.prefetchQuery({
          queryKey: ['perms'],
          queryFn: () => new Promise((r) => setTimeout(() => r('SECRET-PERMS'), 5)),
        })
      }
      // Creating a query without fetching or setting it (as an observer does).
      client.getQueryCache().build(client, { queryKey: ['created-only'] })
    }
    const QueryState = () => h('pre', null, JSON.stringify(dehydrate(client).queries.map((q) => q.queryKey)))
    const loader = async () => {
      await new Promise((r) => setTimeout(r, 20)) // the middleware's fetch settles during the render
      client.setQueryData(['mine'], 'render-data')
      return {}
    }
    const handler = createHandler({ App, routes: [{ path: '/', component: QueryState, loader }], middleware: [warm] })
    const res = await handler(new Request('http://x/', { headers: { 'x-forwarded-email': 'a' } }))
    const html = await res.text()
    expect(html).not.toContain('perms')
    expect(html).toContain('[[&quot;mine&quot;]]')
    // The render's dehydrate read a query middleware created: per-visitor, and a
    // per-visitor response always says `private` (#5031 round 5), even when the
    // app set no Cache-Control.
    expect(res.headers.get('cache-control')).toBe('private')
    expect(res.headers.get('x-pyreon-per-visitor')).toBe('query ["perms"]')
    const pub: Middleware = (ctx) => void ctx.headers.set('cache-control', 'public, s-maxage=60')
    // The render's dehydrate enumerates the cache, which holds a query middleware
    // created: read-time rule, per-visitor (conservative: it cannot tell an empty one).
    const readOnly = createHandler({ App, routes: [{ path: '/', component: QueryState }], middleware: [pub, warm] })
    const ro = await readOnly(new Request('http://x/'))
    expect(ro.headers.get('cache-control')).toBe('private')
    expect(ro.headers.get('x-pyreon-per-visitor')).toBe('query ["created-only"]')
    // A page that does not read the cache stays public.
    const Plain = () => h('p', null, 'plain')
    const plain = createHandler({ App, routes: [{ path: '/', component: Plain }], middleware: [pub, warm] })
    expect((await plain(new Request('http://x/'))).headers.get('cache-control')).toBe('public, s-maxage=60')
  })
})
