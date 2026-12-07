// @vitest-environment node
/**
 * #5012 — `createHandler` runs each request in ONE request scope, opened
 * before its first middleware: the middleware (API routes and server actions
 * are middleware here), the loaders and the render share it, concurrent
 * requests never do, and it ends with the response (a stream: once sent).
 * The scope's owner (`_requestOwner()`) is its identity; the stores and
 * clients that live in it are checked in `@pyreon/query`'s
 * `server-request-scope.ssr.test.ts`.
 */
import { createContext, h, pushContext, useContext } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { RouterView } from '@pyreon/router'
import { describe, expect, it } from 'vitest'
import { createHandler, useRequestLocals } from '../index'
import type { Middleware } from '../middleware'
import { onResponse } from '../response-hooks'

type Owner = ReturnType<typeof _requestOwner>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe.each(['string', 'stream'] as const)('createHandler (%s) — one request scope', (mode) => {
  it('middleware, loader and render of one request share one scope; 20 interleaved requests never share', async () => {
    const seen = new Map<string, { mw: Owner; loader?: Owner; render?: Owner }>()
    const mw: Middleware = async (ctx) => {
      const id = ctx.url.searchParams.get('id') as string
      await sleep(Number(id) % 3)
      seen.set(id, { mw: _requestOwner() })
      ctx.locals.id = id
    }
    const Page = () => {
      const id = useRequestLocals().id as string
      ;(seen.get(id) as { render?: Owner }).render = _requestOwner()

      return h('p', null, id)
    }
    const handler = createHandler({
      App: () => h('div', null, h(Page, null)),
      routes: [
        {
          path: '/',
          component: Page,
          loader: async ({ request }) => {
            const id = new URL((request as Request).url).searchParams.get('id') as string
            ;(seen.get(id) as { loader?: Owner }).loader = _requestOwner()

            return null
          },
        },
      ],
      mode,
      middleware: [mw],
    })
    await Promise.all(
      Array.from({ length: 20 }, async (_, i) => (await handler(new Request(`http://localhost/?id=${i}`))).text()),
    )
    const mwOwners = new Set<Owner>()
    for (const [id, o] of seen) {
      expect(o.mw, id).not.toBeNull()
      expect(o.loader, id).toBe(o.mw)
      expect(o.render, id).toBe(o.mw)
      mwOwners.add(o.mw)
    }
    expect(mwOwners.size).toBe(20)
    expect(_requestOwner()).toBeNull()
  })

  it('a middleware that answers (an API route) runs in a scope that ends with its response', async () => {
    const base = signal(0)
    let runs = 0
    let owner: Owner = null
    const handler = createHandler({
      App: () => h('p', null, 'x'),
      routes: [{ path: '/', component: () => h('p', null, 'x') }],
      mode,
      middleware: [
        () => {
          owner = _requestOwner()
          effect(() => {
            base()
            runs++
          })

          return Response.json({ ok: true })
        },
      ],
    })
    const res = await handler(new Request('http://localhost/api'))
    expect(await res.json()).toEqual({ ok: true })
    expect(owner).not.toBeNull()
    base.set(1)
    expect(runs, 'the effect was disposed with its request').toBe(1)
  })

  it('a throwing middleware still ends its scope', async () => {
    const base = signal(0)
    let runs = 0
    const errors: unknown[] = []
    const origError = console.error
    console.error = (...args: unknown[]) => void errors.push(args)
    try {
      const handler = createHandler({
        App: () => h('p', null, 'x'),
        routes: [{ path: '/', component: () => h('p', null, 'x') }],
        mode,
        middleware: [
          () => {
            effect(() => {
              base()
              runs++
            })
            throw new Error('boom')
          },
        ],
      })
      expect((await handler(new Request('http://localhost/'))).status).toBe(500)
    } finally {
      console.error = origError
    }
    expect(errors.length).toBe(1)
    base.set(1)
    expect(runs).toBe(1)
  })
})

describe('#5031 round 3: a per-visitor request never carries a shared-cache header', () => {
  it('a context frame middleware pushed: public becomes private with the reason, string and stream; others untouched', async () => {
    const Who = createContext('guest')
    const routes = [{ path: '/', component: () => h('p', null, 'Hi ', useContext(Who)) }]
    const pub: Middleware = (ctx) => void ctx.headers.set('cache-control', 'public, s-maxage=60')
    const auth: Middleware = (ctx) => {
      const who = ctx.req.headers.get('x-user')
      if (who) pushContext(new Map([[Who.id, who]]))
    }
    for (const mode of ['string', 'stream'] as const) {
      const handler = createHandler({ App: () => h(RouterView, null), routes, middleware: [pub, auth], mode })
      const alice = await handler(new Request('http://x/', { headers: { 'x-user': 'alice' } }))
      expect(await alice.text()).toContain('alice')
      expect(alice.headers.get('cache-control')).toBe('private')
      expect(alice.headers.get('x-pyreon-per-visitor')).toBe('context provided before the render (provide() / pushContext in middleware)')
      const anon = await handler(new Request('http://x/'))
      expect(await anon.text()).toContain('guest')
      expect(anon.headers.get('cache-control')).toBe('public, s-maxage=60')
      expect(anon.headers.get('x-pyreon-per-visitor')).toBeNull()
    }
  })
})

describe.each(['string', 'stream'] as const)('createHandler (%s) — response hooks run INSIDE the request scope (#5012 + #4997)', (mode) => {
  // What a hook saw: whether it ran in the scope its middleware ran in, the
  // status and `Cache-Control` it was handed.
  type Seen = { path: string; same: boolean; status: number; cacheControl: string | null }

  function setup(extra: Middleware[] = []) {
    const seen: Seen[] = []
    const hookMw: Middleware = (ctx) => {
      const mwOwner = _requestOwner()
      onResponse(ctx, (response) => {
        const owner = _requestOwner()
        seen.push({
          path: ctx.url.pathname,
          same: owner !== null && owner === mwOwner,
          status: response.status,
          cacheControl: response.headers.get('cache-control'),
        })

        return response
      })
    }
    const Who = createContext('guest')
    const handler = createHandler({
      App: () => h(RouterView, null),
      routes: [{ path: '/', component: () => h('p', null, 'Hi ', useContext(Who)) }],
      mode,
      middleware: [
        hookMw,
        (ctx) => void ctx.headers.set('cache-control', 'public, s-maxage=60'),
        (ctx) => {
          if (ctx.req.headers.get('x-user')) pushContext(new Map([[Who.id, ctx.req.headers.get('x-user')]]))
        },
        (ctx) => (ctx.url.pathname === '/api' ? Response.json({ ok: true }) : undefined),
        (ctx) => {
          if (ctx.url.pathname === '/boom') throw new Error('boom')
        },
        ...extra,
      ],
    })

    return { seen, handler }
  }

  it('a page, a middleware answer and a failing middleware: the hook reads the request scope', async () => {
    const { seen, handler } = setup()
    const origError = console.error
    console.error = () => undefined
    try {
      for (const path of ['/', '/api', '/boom']) await (await handler(new Request(`http://x${path}`))).text()
    } finally {
      console.error = origError
    }
    expect(seen.map(({ path, same, status }) => ({ path, same, status }))).toEqual([
      { path: '/', same: true, status: 200 },
      { path: '/api', same: true, status: 200 },
      { path: '/boom', same: true, status: 500 },
    ])
    expect(_requestOwner()).toBeNull()
  })

  it('hook order: the hook sees the per-visitor downgrade and the status as sent; the response keeps it', async () => {
    const { seen, handler } = setup()
    const alice = await handler(new Request('http://x/', { headers: { 'x-user': 'alice' } }))
    expect(await alice.text()).toContain('alice')
    expect(alice.headers.get('cache-control')).toBe('private')
    const anon = await handler(new Request('http://x/'))
    await anon.text()
    expect(seen).toEqual([
      { path: '/', same: true, status: 200, cacheControl: 'private' },
      { path: '/', same: true, status: 200, cacheControl: 'public, s-maxage=60' },
    ])
  })
})
