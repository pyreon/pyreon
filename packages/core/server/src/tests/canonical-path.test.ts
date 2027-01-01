// @vitest-environment node
/**
 * Middleware and the router read the same path: `createHandler` makes the
 * request's path canonical before its first middleware runs, and runs the
 * middleware for each spelling a page can keep.
 */
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { RouterView, useRoute } from '@pyreon/router'
import { describe, expect, it } from 'vitest'
import {
  _alsoForUrl,
  _bringsOwnPageGates,
  _canonicalPathname,
  _canonicalUrl,
  _forEachUrl,
  _otherSpellings,
  _runAllMiddleware,
  _shownUrl,
  _underBase,
} from '../canonical-path'
import { _canonicalBase } from '../canonical-pathname'
import { createHandler } from '../handler'
import type { Middleware, MiddlewareContext } from '../middleware'
import { oncePerRequest } from '../once-per-request'

const ORIGIN = 'http://localhost'

let renders: string[] = []

const page = (name: string, path: string): RouteRecord => ({
  path,
  component: () => {
    const route = useRoute()
    renders.push(`${name} ${JSON.stringify(route().params)}`)

    return h('p', null, name)
  },
})

const routes: RouteRecord[] = [
  page('home', '/'),
  page('admin', '/admin'),
  page('user', '/users/:id'),
  {
    path: '/docs',
    component: () => h('section', null, h(RouterView, null)),
    children: [page('docs', ':slug*')],
  },
]

describe('_canonicalPathname', () => {
  it.each([
    ['/', '/'],
    ['//', '/'],
    ['/admin', '/admin'],
    ['/admin/', '/admin/'],
    ['/admin//', '/admin/'],
    ['//admin///users', '/admin/users'],
    ['/%61dmin', '/admin'],
    ['/%7euser/%2Dx%5f%2E', '/~user/-x_.'],
    // Not unreserved: data in a param, or a character a URL has to encode.
    ['/a%2Fb/%40me/a%20b/%C3%A9/%5C', '/a%2Fb/%40me/a%20b/%C3%A9/%5C'],
    // Its digits have one case, the one URL parsing writes.
    ['/a%2fb/caf%c3%a9', '/a%2Fb/caf%C3%A9'],
    // Decoded once, never twice.
    ['/%2561dmin', '/%2561dmin'],
    // The router reads a segment that does not decode as written.
    ['/%61%/%61', '/%61%/a'],
    ['/Admin', '/Admin'],
  ])('%s → %s', (from, to) => {
    expect(_canonicalPathname(from)).toBe(to)
    // Once is enough: the canonical form of a canonical path is itself.
    expect(_canonicalPathname(to)).toBe(to)
  })

  it('_canonicalUrl keeps the origin and the query, and the object when nothing changes', () => {
    const own = new URL('/admin?next=//x', ORIGIN)
    expect(_canonicalUrl(own)).toBe(own)
    expect(_canonicalUrl(new URL(`${ORIGIN}//example.com//a?next=//x`)).href).toBe(`${ORIGIN}/example.com/a?next=//x`)
  })
})

describe('_canonicalBase', () => {
  it.each([
    ['/app', '/app'],
    ['/app/', '/app/'],
    ['/caf%c3%a9/', '/caf%C3%A9/'],
    ['/café/', '/caf%C3%A9/'],
    ['/a//b', '/a/b'],
    // Not a path on this origin: a base for assets only.
    ['./', './'],
    ['', ''],
    ['https://cdn.example.com//x/', 'https://cdn.example.com//x/'],
  ])('%s → %s', (from, to) => {
    expect(_canonicalBase(from)).toBe(to)
  })
})

describe('_otherSpellings', () => {
  const at = (path: string, base = '') => _otherSpellings(new URL(ORIGIN + path), routes, base).map((url) => url.pathname)

  it('a page under its base has none; nor does a path that is no page, or an escape a URL has to carry', () => {
    for (const path of ['/admin', '/users/a%2Fb', '/users/a%20b', '/docs/a%20b', '/docs/caf%C3%A9', '/docs/@a', '/nowhere/%40/a%2Fb']) {
      expect(at(path), path).toEqual([])
    }
    expect(at('/app/admin', '/app')).toEqual([])
  })

  it('a character a URL may carry either way, encoded in a param: that character', () => {
    expect(at('/users/%40me')).toEqual(['/users/@me'])
    // Every one of them, as URL parsing keeps it.
    const either = "!$&'()*+,:;=@[]|"
    const encoded = [...either].map((c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`).join('')
    expect(new URL(`/users/${either}`, ORIGIN).pathname).toBe(`/users/${either}`)
    expect(at(`/users/${encoded}`)).toEqual([`/users/${either}`])
    expect(at('/docs/%40a%2F%40b/', '/app')).toEqual(['/app/docs/%40a%2F%40b/', '/app/docs/@a/@b/', '/docs/@a/@b/'])
  })

  it('in the name of a page or a layout, too', () => {
    const named: RouteRecord[] = [page('acme', '/docs/@acme'), { path: '/@team', component: () => null, children: [page('member', ':id')] }, page('cafe', '/café')]
    const spellings = (path: string) => _otherSpellings(new URL(ORIGIN + path), named, '').map((url) => url.pathname)
    expect(spellings('/docs/%40acme')).toEqual(['/docs/@acme'])
    expect(spellings('/%40team/%40ada/')).toEqual(['/@team/@ada/'])
    // These have one way to be written, or are no page.
    for (const path of ['/docs/@acme', '/caf%C3%A9', '/@team/ada', '/docs/%40other']) expect(spellings(path), path).toEqual([])
  })

  it('outside the base: the same path under it', () => {
    expect(at('/admin', '/app')).toEqual(['/app/admin'])
    expect(at('/application', '/app')).toEqual(['/app/application'])
    expect(at('/', '/app')).toEqual(['/app/'])
  })

  it('an encoded slash in a catch-all param: the slash the router joins it with', () => {
    expect(at('/docs/a%2Fb/c/')).toEqual(['/docs/a/b/c/'])
    expect(at('/app/docs/a%2Fb', '/app')).toEqual(['/app/docs/a/b'])
    expect(at('/docs/a%2Fb', '/app')).toEqual(['/app/docs/a%2Fb', '/app/docs/a/b', '/docs/a/b'])
    // Read as the param is written where the router does not decode it.
    expect(at('/docs/a%2Fb%')).toEqual([])
  })

  it('_underBase', () => {
    const own = new URL('/app/x', ORIGIN)
    expect(_underBase(own, '/app')).toBe(own)
    expect(_underBase(own, '')).toBe(own)
    expect(_underBase(new URL('/x?a=1', ORIGIN), '/app').href).toBe(`${ORIGIN}/app/x?a=1`)
  })
})

describe('createHandler: the path middleware sees is the path the router routes', () => {
  const App = () => h(RouterView, null)
  const run = async (path: string, options: { base?: string; method?: string; middleware?: Middleware[]; routes?: RouteRecord[] } = {}) => {
    renders = []
    const seen: string[] = []
    const { base, method = 'GET', middleware = [] } = options
    const handler = createHandler({
      App,
      routes: options.routes ?? routes,
      middleware: [(ctx) => void seen.push(ctx.path), ...middleware],
      ...(base ? { base } : {}),
    })
    const res = await handler(new Request(ORIGIN + path, { method }))
    await res.text()

    return { res, seen, renders: [...renders] }
  }

  it.each([
    ['//admin?a=1', '/admin?a=1'],
    ['/%61dmin', '/admin'],
    ['/\\admin', '/admin'],
    ['//example.com//admin', '/example.com/admin'],
  ])('GET %s: 308 to %s, before the middleware', async (path, location) => {
    const { res, seen } = await run(path)
    expect([res.status, res.headers.get('location'), res.headers.get('cache-control')]).toEqual([308, location, 'no-store'])
    expect(seen).toEqual([])
  })

  it('a handler without middleware sends it to the same path', async () => {
    const res = await createHandler({ App, routes })(new Request(`${ORIGIN}//admin`))
    expect([res.status, res.headers.get('location')]).toEqual([308, '/admin'])
  })

  it('another method keeps its body: the path is rewritten in place', async () => {
    const answers: Middleware = (ctx) => new Response(`${ctx.url.pathname} ${new URL(ctx.req.url).pathname}`)
    const handler = createHandler({ App, routes, middleware: [answers] })
    const res = await handler(new Request(`${ORIGIN}//api//%6Cogin`, { method: 'POST', body: 'a=1' }))
    expect(await res.text()).toBe('/api/login //api//%6Cogin')
  })

  it('the documented guard refuses the page however its URL is written', async () => {
    const guard: Middleware = (ctx) => (ctx.path.startsWith('/admin') ? new Response('Forbidden', { status: 403 }) : undefined)
    expect((await run('/admin', { middleware: [guard] })).res.status).toBe(403)
    const under: Middleware = (ctx) => (ctx.path.startsWith('/app/admin') ? new Response('Forbidden', { status: 403 }) : undefined)
    for (const path of ['/app/admin', '/admin']) {
      const { res, renders: rendered } = await run(path, { base: '/app', middleware: [under] })
      expect([res.status, rendered]).toEqual([403, []])
    }
  })

  it('a page with other spellings runs the middleware for each, the URL as sent first', async () => {
    const split = await run('/docs/a%2Fb')
    expect(split.seen).toEqual(['/docs/a%2Fb', '/docs/a/b'])
    expect(split.renders).toEqual(['docs {"slug":"a/b"}'])
    const either = await run('/users/%40me')
    expect(either.seen).toEqual(['/users/%40me', '/users/@me'])
    expect(either.renders).toEqual(['user {"id":"@me"}'])
    const outside = await run('/admin?x=1', { base: '/app' })
    expect(outside.seen).toEqual(['/admin?x=1', '/app/admin?x=1'])
    expect(outside.renders).toEqual(['admin {}'])
  })

  it('a page is found by its name, however the URL writes it, and the middleware sees the name', async () => {
    const named = [page('acme', '/docs/@acme'), page('cafe', '/café')]
    const plain = await run('/docs/%40acme', { routes: named })
    expect([plain.res.status, plain.seen, plain.renders]).toEqual([200, ['/docs/%40acme', '/docs/@acme'], ['acme {}']])
    const accent = await run('/caf%C3%A9', { routes: named })
    expect([accent.res.status, accent.seen, accent.renders]).toEqual([200, ['/caf%C3%A9'], ['cafe {}']])
  })

  it('the not-found page of a layout is read with the name of the layout', async () => {
    const Missing = () => h('p', null, 'not here')
    const team = { path: '/@team', component: () => h(RouterView, null), notFoundComponent: Missing, children: [page('team', 'about')] }
    const { res, seen } = await run('/%40team/none', { routes: [page('home', '/'), team] })
    expect([res.status, seen]).toEqual([404, ['/%40team/none', '/@team/none']])
    // Nothing is shown for it, so it has no other name.
    expect(await run('/%40other', { routes: [page('home', '/'), team] }).then((other) => other.seen)).toEqual(['/%40other'])
  })

  it('a base with escapes is read in its canonical form', async () => {
    for (const base of ['/caf%c3%a9', '/café/']) {
      const { res, seen, renders: rendered } = await run('/caf%C3%A9/admin', { base })
      expect([res.status, seen, rendered]).toEqual([200, ['/caf%C3%A9/admin'], ['admin {}']])
    }
  })

  it('ctx.locals start over for each spelling; the ones of the last stay', async () => {
    const seen: unknown[] = []
    const middleware: Middleware[] = [
      (ctx) => {
        if (ctx.path === '/users/%40me') ctx.locals.sent = true
        ctx.locals.path = ctx.path
      },
      oncePerRequest((ctx) => {
        ctx.locals.once = ctx.path
      }),
      (ctx) => void seen.push({ ...ctx.locals }),
    ]
    await run('/users/%40me', { middleware })
    expect(seen).toEqual([
      { sent: true, path: '/users/%40me', once: '/users/%40me' },
      { path: '/users/@me', once: '/users/%40me' },
    ])
  })

  const sent = '/users/%40me'
  /** `ctx.locals` behind `middleware`: as a last one sees them for `/users/%40me` and `/users/@me`, and as they are at the end. */
  const localsBehind = async (...middleware: Middleware[]) => {
    const seen: Record<PropertyKey, unknown>[] = []
    let last: MiddlewareContext | undefined
    const look: Middleware = (ctx) => {
      last = ctx
      seen.push({ ...ctx.locals })
    }
    const res = await createHandler({ App, routes, middleware: [...middleware, look] })(new Request(ORIGIN + sent))
    await res.text()
    expect(res.status).toBe(200)

    return { seen, end: { ...last?.locals } }
  }

  it.each<[string, (ctx: MiddlewareContext) => void]>([
    ['has a property that cannot be deleted', (ctx) => void Object.defineProperty(ctx.locals, 'user', { enumerable: true, get: () => 'ann' })],
    ['is frozen', (ctx) => void Object.freeze(Object.assign(ctx.locals, { user: 'ann' }))],
    ['is sealed', (ctx) => void Object.seal(Object.assign(ctx.locals, { user: 'ann' }))],
    ['takes no new key', (ctx) => void Object.preventExtensions(Object.assign(ctx.locals, { user: 'ann' }))],
    ['is replaced by a frozen one', (ctx) => void (ctx.locals = Object.freeze({ ...ctx.locals, user: 'ann' }))],
  ])('ctx.locals start over when the object %s', async (_, close) => {
    const byPath: Middleware = (ctx) => {
      ctx.locals.path = ctx.path
      if (ctx.path === sent) ctx.locals.sent = true
    }
    expect(await localsBehind((ctx) => void (ctx.locals.before = 1), byPath, close)).toEqual({
      seen: [
        { before: 1, path: sent, sent: true, user: 'ann' },
        { before: 1, path: '/users/@me', user: 'ann' },
      ],
      // What only the URL sent has set is there at the end.
      end: { before: 1, path: '/users/@me', sent: true, user: 'ann' },
    })
    // Nothing was written before it closed: the next run can still write.
    const late: Middleware = (ctx) => {
      if (ctx.path !== sent) ctx.locals.late = true
    }
    expect((await localsBehind(late, (ctx) => void Object.freeze(ctx.locals))).seen).toEqual([{}, { late: true }])
  })

  it('a key a middleware removed stays removed', async () => {
    const { seen, end } = await localsBehind(
      (ctx) => void Object.assign(ctx.locals, { user: 'ann', flash: 'saved' }),
      (ctx) => void Object.assign(ctx.locals, { path: ctx.path, team: 'core' }),
      oncePerRequest((ctx) => {
        delete ctx.locals.flash
      }),
      (ctx) => {
        if (ctx.path === sent) return
        // One from before the URL was read, one from this run.
        delete ctx.locals.user
        delete ctx.locals.team
      },
    )
    expect(seen).toEqual([{ user: 'ann', path: sent, team: 'core' }, { path: '/users/@me' }])
    expect(end).toEqual({ path: '/users/@me' })
  })

  it('ctx.locals stay the same object, so what holds it sees every change', async () => {
    const objects = new Set<unknown>()
    const lock = { enumerable: true, value: 'id' }
    const middleware: Middleware[] = [
      // Set once, before the URL is read: it is not in the way.
      (ctx) => void objects.add(Object.defineProperty(ctx.locals, 'request', lock)),
      (ctx) => void (ctx.locals.path = ctx.path),
      oncePerRequest((ctx) => void (ctx.locals.once = true)),
      (ctx) => void objects.add(ctx.locals),
    ]
    expect((await localsBehind(...middleware)).seen).toHaveLength(2)
    expect(objects.size).toBe(1)
  })

  it('ctx.locals closed before the URL is read stay the same object', async () => {
    // A copy would not have the private field.
    class Visitor {
      readonly #name: string
      path = ''

      constructor(name: string) {
        this.#name = name
      }

      get name(): string {
        return this.#name
      }
    }
    const seen: unknown[] = []
    const look: Middleware = (ctx) => void seen.push([ctx.locals.name, ctx.locals.path])
    const visitor = () => Object.assign(new Visitor('ann'), { count: Number.NaN }) as unknown as Record<string, unknown>
    await localsBehind((ctx) => void (ctx.locals = Object.freeze(visitor())), (ctx) => void ctx.path, look)
    expect(seen.splice(0)).toEqual([
      ['ann', ''],
      ['ann', ''],
    ])
    // Sealed, a property still takes another value.
    await localsBehind((ctx) => void (ctx.locals = Object.seal(visitor())), (ctx) => void (ctx.locals.path = ctx.path), look)
    expect(seen).toEqual([
      ['ann', sent],
      ['ann', '/users/@me'],
    ])
  })

  it('an object that cannot be put back is left whole for what holds it', async () => {
    let first: unknown
    const { seen } = await localsBehind(
      (ctx) => {
        first = ctx.locals
        ctx.locals.count = 1
      },
      (ctx) => {
        ctx.locals.path = ctx.path
        ctx.locals.count = Number(ctx.locals.count) + 1
        Object.defineProperty(ctx.locals, 'user', { enumerable: true, value: 'ann' })
      },
    )
    expect(seen).toEqual([
      { count: 2, path: sent, user: 'ann' },
      { count: 2, path: '/users/@me', user: 'ann' },
    ])
    expect(first).toEqual({ count: 2, path: sent, user: 'ann' })
  })

  it('oncePerRequest(middleware) makes a property writable for every URL, with the value of that URL', async () => {
    const opens = oncePerRequest((ctx) => void (ctx.locals = { ...ctx.locals }))
    const { seen } = await localsBehind(
      (ctx) => void (ctx.locals = Object.freeze({ path: ctx.path, isPublic: ctx.path === sent })),
      opens,
      (ctx) => void (ctx.locals.path = `${String(ctx.locals.path)}!`),
    )
    expect(seen).toEqual([
      { path: `${sent}!`, isPublic: true },
      { path: '/users/@me!', isPublic: false },
    ])
  })

  it('oncePerRequest(middleware) that makes a property read-only leaves another kind of property as it is', async () => {
    const closes = oncePerRequest((ctx) => void Object.defineProperty(ctx.locals, 'role', { writable: false }))
    const kinds: (() => object)[] = [() => ({ role: 'editor' }), () => ({ get role() { return 'reader' } }), () => ({})]
    const seen: unknown[] = []
    for (const other of kinds) {
      const { seen: both } = await localsBehind(
        (ctx) => void (ctx.locals = { ...(ctx.path === sent ? { role: 'admin' } : {}) }),
        // The second URL: a value, a getter, nothing.
        (ctx) => void (ctx.path !== sent && (ctx.locals = other() as MiddlewareContext['locals'])),
        closes,
        (ctx) => void seen.push(Object.getOwnPropertyDescriptor(ctx.locals, 'role')?.writable),
      )
      expect(both[0]).toEqual({ role: 'admin' })
      seen.push(both[1])
    }
    expect(seen).toEqual([
      ...[false, false, { role: 'editor' }],
      ...[false, undefined, { role: 'reader' }],
      ...[false, undefined, {}],
    ])
  })

  it('oncePerRequest(middleware) that copies a getter gives each URL the value of its own', async () => {
    const copies = oncePerRequest((ctx) => void (ctx.locals = { ...ctx.locals, user: 'ann' }))
    const guard: Middleware = (ctx) => (ctx.locals.isPublic ? undefined : new Response('sign in', { status: 401 }))
    /** What `/users/%40me` answers when `isPublic` is a getter of the URL middleware saw. */
    const status = async (isPublic: (path: string) => boolean, own = (_path: string) => true) => {
      const reads: Middleware = (ctx) => {
        const { path } = ctx
        ctx.locals = own(path) ? { get isPublic() { return isPublic(path) } } : {}
      }

      return (await run(sent, { middleware: [reads, copies, guard] })).res.status
    }
    expect(await status(() => true)).toBe(200)
    expect(await status((path) => path === sent)).toBe(401)
    expect(await status((path) => path !== sent)).toBe(401)
    // The second URL has no such key.
    expect(await status(() => true, (path) => path === sent)).toBe(401)

    // A plain value for the second URL: its own too, and writable as in the copy.
    const { seen } = await localsBehind(
      (ctx) => void (ctx.locals = ctx.path === sent ? { get on() { return 'getter' } } : Object.freeze({ on: 'value' })),
      copies,
      (ctx) => void (ctx.locals.on = `${String(ctx.locals.on)}!`),
    )
    expect(seen).toEqual([
      { on: 'getter!', user: 'ann' },
      { on: 'value!', user: 'ann' },
    ])
  })

  it('oncePerRequest(middleware) that copies a getter every URL shares passes its value on', async () => {
    let calls = 0
    const { seen } = await localsBehind(
      (ctx) => void Object.defineProperty(ctx.locals, 'visit', { configurable: true, enumerable: true, get: () => ++calls }),
      (ctx) => void ctx.path,
      oncePerRequest((ctx) => void (ctx.locals = { ...ctx.locals })),
    )
    expect(seen).toEqual([{ visit: 1 }, { visit: 1 }])
    expect(calls).toBe(1)
  })

  it('a getter that throws while its value is taken leaves ctx.locals as they are', () => {
    const once = oncePerRequest((ctx) => void (ctx.locals = { on: ctx.locals.on, user: 'ann' }))
    const ctx = { locals: { gone: 1, get on() { return 'first' } } } as unknown as MiddlewareContext
    once(ctx)
    expect(ctx.locals).toEqual({ on: 'first', user: 'ann' })
    const own = {
      gone: 1,
      get on(): string {
        throw new Error('not for this URL')
      },
    }
    ctx.locals = own
    expect(() => once(ctx)).toThrow('not for this URL')
    expect(ctx.locals).toBe(own)
    expect(Object.keys(own)).toEqual(['gone', 'on'])
  })

  it('oncePerRequest(middleware) keeps symbol keys, and writes to a frozen ctx.locals', async () => {
    const team = Symbol('team')
    const once = () => oncePerRequest((ctx) => void (ctx.locals = { ...ctx.locals, user: 'ann', [team]: 'core' }))
    const both = { user: 'ann', [team]: 'core' }
    expect((await localsBehind((ctx) => void ctx.path, once())).seen).toEqual([both, both])
    const freezes: Middleware = (ctx) => void (ctx.locals = Object.freeze({ path: ctx.path }))
    expect((await localsBehind(freezes, once())).seen).toEqual([
      { path: sent, ...both },
      { path: '/users/@me', ...both },
    ])
  })

  it('oncePerRequest(middleware) keeps what a promise-like answer wrote late', async () => {
    const seen: unknown[] = []
    // Another library's promise: `then` only, no `Promise`.
    const later = ((ctx: MiddlewareContext) => ({
      // oxlint-disable-next-line unicorn/no-thenable -- a hand-made thenable is the case under test
      then: (done: () => void) => {
        setTimeout(() => {
          ctx.locals.late = true
          done()
        }, 0)
      },
    })) as unknown as Middleware
    await run('/users/%40me', { middleware: [(ctx) => void ctx.path, oncePerRequest(later), (ctx) => void seen.push(ctx.locals.late)] })
    expect(seen).toEqual([true, true])
  })

  it('oncePerRequest(middleware) answers at once when the middleware does', async () => {
    const context = () => ({ locals: {} }) as unknown as MiddlewareContext
    const refuse = new Response('no', { status: 401 })
    const log = oncePerRequest((ctx) => void (ctx.locals.logged = true))
    // An app that calls it itself.
    const byHand = (ctx: MiddlewareContext) => {
      const answer = log(ctx)
      if (answer) return answer

      return refuse
    }
    expect(byHand(context())).toBe(refuse)
    expect(log(context()) ?? refuse).toBe(refuse)
    expect(oncePerRequest(() => refuse)(context())).toBe(refuse)
    const slow = oncePerRequest(async () => refuse)(context())
    expect(slow).toBeInstanceOf(Promise)
    expect(await slow).toBe(refuse)
  })

  it('oncePerRequest(middleware) reads no getter in ctx.locals', () => {
    const locals: Record<string, unknown> = {}
    const unread = () => {
      throw new Error('read')
    }
    Object.defineProperty(locals, 'lazy', { configurable: true, enumerable: true, get: unread })
    const ctx = { locals } as unknown as MiddlewareContext
    const once = oncePerRequest((own) => {
      own.locals.user = 'ann'
      Object.defineProperty(own.locals, 'team', { configurable: true, enumerable: true, get: unread })
    })
    once(ctx)
    ctx.locals = {}
    once(ctx)
    // What it wrote is back as it wrote it, and nothing else.
    expect(Object.keys(ctx.locals)).toEqual(['user', 'team'])
    expect(ctx.locals.user).toBe('ann')
    expect(Object.getOwnPropertyDescriptor(ctx.locals, 'team')?.get).toBe(unread)
  })

  it('oncePerRequest(middleware) has the name of the middleware', () => {
    expect(oncePerRequest(function redeem() {}).name).toBe('redeem')
  })

  it('oncePerRequest(middleware) answers for the first spelling, once', async () => {
    let calls = 0
    const once = oncePerRequest(() => {
      calls++
    })
    expect((await run('/users/%40me', { middleware: [once] })).res.status).toBe(200)
    expect(calls).toBe(1)
    const refuses = oncePerRequest(async () => new Response('no', { status: 410 }))
    expect((await run('/users/%40me', { middleware: [refuses] })).res.status).toBe(410)
  })

  it('a middleware that rewrites the path still decides what renders', async () => {
    const rewrite: Middleware = (ctx) => {
      if (ctx.url.pathname === '/old') ctx.path = '/admin'
    }
    expect((await run('/old', { middleware: [rewrite] })).renders).toEqual(['admin {}'])
    expect((await run('/old', { base: '/app', middleware: [rewrite] })).renders).toEqual(['admin {}'])
  })

  it('middleware that brings its own gates runs once, for the URL as it is', async () => {
    const runs: string[] = []
    const gates = (name: string): Middleware => (ctx) => void runs.push(`${name} ${ctx.path}`)
    const get = async (path: string, middleware: Middleware[]) => {
      runs.length = 0
      const res = await createHandler({ App, routes, middleware })(new Request(ORIGIN + path))
      await res.text()

      return [res.status, ...runs]
    }
    const own = _bringsOwnPageGates(gates('own'))
    expect(await get(sent, [own])).toEqual([200, `own ${sent}`])
    // It has made the path canonical itself: no redirect.
    expect(await get('//admin', [own])).toEqual([200, 'own //admin'])
    // Beside another middleware the handler runs both, as it runs any.
    expect(await get(sent, [own, gates('app')])).toEqual([200, `own ${sent}`, `app ${sent}`, 'own /users/@me', 'app /users/@me'])
    expect(await get('//admin', [own, gates('app')])).toEqual([308])
  })
})

describe('_forEachUrl', () => {
  const urlOf = (path: string): URL => new URL(path, ORIGIN)
  const contextOf = (path: string) => ({ url: urlOf(path), path, locals: {} }) as unknown as MiddlewareContext

  it('_alsoForUrl asks about one more URL: what depends on the URL starts over, what ran before it does not', async () => {
    const ctx = contextOf('/a')
    const own = ctx.url
    const runs: string[] = []
    const middleware: Middleware[] = [
      (c) => {
        runs.push('session')
        c.locals.user = 'ann'
      },
      (c) => {
        runs.push(`gate ${c.path}`)
        expect(c.locals).toEqual({ user: 'ann' })
        c.locals.open = c.path
      },
    ]
    const all = () => _runAllMiddleware(ctx, middleware)
    const slash = urlOf('/a/?x=1')
    await _forEachUrl(ctx, [own, urlOf('/b')], async (_url, index) => {
      const answer = await all()
      if (index > 0) return answer
      await _alsoForUrl(ctx, slash, async () => {
        expect(_shownUrl(ctx)).toBe(slash)
        await all()
      })
      expect(_shownUrl(ctx)).toBe(own)

      return answer
    })
    expect(runs).toEqual(['session', 'gate /a', 'gate /a/?x=1', 'gate /b'])
    expect([ctx.url, ctx.path, ctx.locals]).toEqual([own, '/a', { user: 'ann', open: '/b' }])
  })

  it('_alsoForUrl puts the own URL back when the run fails, and shows the other one outside _forEachUrl too', async () => {
    const ctx = contextOf('/a')
    const own = ctx.url
    ctx.locals.kept = true
    const failing = _alsoForUrl(ctx, urlOf('/b?x=1'), async () => {
      expect([_shownUrl(ctx).pathname, ctx.path, ctx.locals]).toEqual(['/b', '/b?x=1', { kept: true }])
      throw new Error('no answer')
    })
    await expect(failing).rejects.toThrow('no answer')
    expect([ctx.url, ctx.path]).toEqual([own, '/a'])
  })

  it('_shownUrl is for the framework: reading it does not make a middleware depend on the URL', async () => {
    const runsOf = async (read: (ctx: MiddlewareContext) => URL) => {
      const ctx = contextOf('/a')
      const runs: string[] = []
      const mw: Middleware = (c) => void runs.push(read(c).pathname)
      await _forEachUrl(ctx, [ctx.url, urlOf('/b')], () => _runAllMiddleware(ctx, [mw]))

      return runs
    }
    expect(await runsOf(_shownUrl)).toEqual(['/a'])
    expect(await runsOf((ctx) => ctx.url)).toEqual(['/a', '/b'])
  })
})
