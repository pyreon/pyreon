/**
 * The life of a router: `resetScope()` and `destroy()` end it, and work that
 * began before asks `_lifeOf` before it writes, starts or shows anything.
 */
import { h, UserScope } from '@pyreon/core'
import { batch, resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter, lazy, lazySearch, prefetchLoaderData, preloadRoute, RouterProvider, RouterView } from '../index'
import { _lifeOf } from '../internal'
import type { LoaderContext, RouteRecord, RouterInstance, RouterOptions } from '../types'

let undo: (() => unknown)[] = []

afterEach(async () => {
  for (const fn of undo.splice(0).reverse()) await fn()
})

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0))
}

/** A promise and its resolver. */
function deferred<T = void>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })

  return { promise, resolve }
}

const make = (routes: RouteRecord[], extra: Partial<RouterOptions> = {}): RouterInstance =>
  createRouter({ mode: 'memory', initialEntries: ['/'], routes: [{ path: '/', component: () => 'home' }, ...routes], ...extra }) as unknown as RouterInstance

function show(router: RouterInstance): { text: () => string; leave: () => void } {
  const el = document.createElement('div')
  let there = true
  const off = mount(h(RouterProvider, { router: router as never }, h(RouterView, null)), el)
  const leave = (): void => {
    if (there) off()
    there = false
  }
  undo.push(leave)

  return { text: () => el.textContent!, leave }
}

/** Everything the router keeps of its loaders. */
const kept = (router: RouterInstance): unknown[] => [...[...router._loaderCache.values()].map((entry) => entry.data), ...router._loaderData.values()]

/** A layout whose loader is `loader`, with two pages below it. */
const below = (loader: NonNullable<RouteRecord['loader']>): RouteRecord => ({
  path: '/team',
  component: () => h(RouterView, null),
  loader,
  prefetchLoader: true,
  children: [
    { path: 'a', component: () => 'page a' },
    { path: 'b', component: () => 'page b' },
  ],
})

describe('_lifeOf', () => {
  it('a navigation and invalidateLoader() do not end it', async () => {
    const router = make([{ path: '/other', component: () => 'other', loader: async () => 1 }])
    show(router)
    await settle()
    const alive = _lifeOf(router)
    await router.push('/other')
    router.invalidateLoader()
    await router.revalidate()
    expect(alive()).toBe(true)
  })

  it.each(["resetScope('user')", "resetScope('test')", 'destroy()'])('%s ends it, and the next one begins', async (what) => {
    const router = make([])
    show(router)
    await settle()
    const alive = _lifeOf(router)
    const ended = what === 'destroy()' ? router.destroy() : resetScope(what.includes('user') ? 'user' : 'test')
    expect(alive()).toBe(false)
    expect(_lifeOf(router)()).toBe(true)
    await ended
  })
})

// The provider in the scope leaves with the page, which destroys the router: nothing ends a second time.
describe('a provider inside a <UserScope>', () => {
  const calls = ['by itself', 'in an event handler'].flatMap((how) => ['at once', 'when the page is back'].map((when) => [how, when] as const))

  it.each(calls)('what starts after the reset is of the next life (called %s, its guard and loader answer %s)', async (how, when) => {
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {}) // The provider comes back, with a router that was destroyed.
    const orders = deferred<string>()
    const later = async (): Promise<void> => {
      if (when !== 'at once') await settle()
    }
    const guard = vi.fn(async () => (await later(), true as const))
    const loader = vi.fn(async () => (await later(), 'for the next one'))
    const router = make([
      { path: '/orders', component: () => 'orders', loader: () => orders.promise },
      { path: '/login', component: () => 'login', beforeEnter: guard, loader },
    ])
    const el = document.createElement('div')
    undo.push(mount(h(UserScope, null, h(RouterProvider, { router: router as never }, h(RouterView, null))), el))
    await settle()
    const before = _lifeOf(router)
    const old = router.push('/orders')
    await settle()
    let after!: () => boolean
    let next!: Promise<unknown>
    let ended!: Promise<void>
    const signOut = (): void => {
      ended = resetScope('user')
      after = _lifeOf(router)
      next = router.push('/login')
    }
    if (how === 'by itself') signOut()
    else batch(signOut)
    expect([before(), after()]).toEqual([false, true])
    orders.resolve('for the one before')
    await ended
    await expect(old).resolves.toBe('superseded')
    await expect(next).resolves.toBe('committed')
    await settle()
    expect([before(), after(), el.textContent]).toEqual([false, true, 'login'])
    expect([guard.mock.calls.length, loader.mock.calls.length]).toEqual([1, 1])
    expect(new Set(kept(router))).toEqual(new Set(['for the next one']))
  })
})

describe('an answer that comes when the life it was asked in is over is kept nowhere', () => {
  const starts: Record<string, (router: RouterInstance) => Promise<unknown>> = {
    'a navigation': (router) => router.push('/team/a'),
    'a prefetch': (router) => prefetchLoaderData(router, '/team/a'),
  }
  const reads: Record<string, (ctx: LoaderContext, late: Promise<void>) => Promise<void>> = {
    'never reads the path': (_, late) => late,
    'reads the path first': (ctx, late) => (void ctx.path, late),
    'reads the path at the end': (ctx, late) => late.then(() => void ctx.path),
  }
  const cases = Object.keys(starts).flatMap((start) => Object.keys(reads).map((read) => [start, read] as const))

  // None of these loaders listens to its signal.
  it.each(cases)('%s, whose loader %s', async (start, read) => {
    let who = 'ada'
    const late = deferred()
    const router = make([
      below(async (ctx) => {
        const name = who
        if (name === 'ada') await reads[read]!(ctx, late.promise)

        return name
      }),
    ])
    show(router)
    await settle()
    const flight = starts[start]!(router)
    await settle()
    who = 'bob'
    await resetScope('user')
    await settle()
    late.resolve()
    await flight
    await settle()
    expect(kept(router)).toEqual([])
    await router.push('/team/a')
    expect(new Set(kept(router))).toEqual(new Set(['bob']))
  })

  it.each(['never reads the path', 'reads the path first'])('nor does it touch the run that has begun since (a loader that %s)', async (read) => {
    const answers = [deferred<string>(), deferred<string>()]
    let runs = 0
    const router = make([
      below((ctx) => {
        if (read === 'reads the path first') void ctx.path

        return answers[runs++]!.promise
      }),
    ])
    show(router)
    await settle()
    const first = prefetchLoaderData(router, '/team/a')
    await settle()
    await resetScope('user')
    await settle()
    const push = router.push('/team/a')
    await settle()
    answers[0]!.resolve('ada')
    await first
    // Still under way, so it is shared.
    const joined = prefetchLoaderData(router, '/team/a')
    await settle()
    expect([runs, kept(router)]).toEqual([2, []])
    answers[1]!.resolve('bob')
    await Promise.all([push, joined])
    expect([runs, new Set(kept(router))]).toEqual([2, new Set(['bob'])])
  })

  it('an answer of a guard: the page it lets in is not shown', async () => {
    const late = deferred<true>()
    const loader = vi.fn(async () => 'ada')
    const router = make([{ path: '/orders', component: () => 'orders', loader, beforeEnter: () => late.promise }])
    const { text } = show(router)
    await settle()
    const push = router.push('/orders')
    await settle()
    await resetScope('user')
    await settle()
    late.resolve(true)
    await expect(push).resolves.toBe('superseded')
    await settle()
    expect([text(), kept(router), loader.mock.calls.length]).toEqual(['home', [], 0])
  })

  it.each(['while its code loads', 'while its loader runs'])('preloadRoute() in a browser, %s', async (when) => {
    const code = deferred()
    const late = deferred()
    let who = 'ada'
    const loader = vi.fn(async () => {
      const name = who
      if (name === 'ada') await late.promise

      return name
    })
    const search = lazySearch(async () => {
      await code.promise

      return ({ page }: Record<string, string>) => ({ page })
    })
    const router = make([], { routes: [{ path: '/', component: () => 'home', loader, ...(when === 'while its code loads' ? { search } : {}) }] })
    show(router)
    const flight = preloadRoute(router, '/').catch(() => {})
    await settle()
    who = 'bob'
    const reset = resetScope('user')
    if (when === 'while its code loads') loader.mockClear()
    code.resolve()
    await reset
    await settle()
    const runs = loader.mock.calls.length
    late.resolve()
    await flight
    await settle()
    expect(kept(router)).not.toContain('ada')
    // The page of the next user is loaded once, by its own visit.
    expect(loader.mock.calls.length).toBe(runs)
  })
})

describe('what waits when the life ends starts nothing', () => {
  it('a prefetch that waits for the run of another page', async () => {
    const late = deferred()
    const loader = vi.fn(async (ctx: LoaderContext) => {
      await late.promise

      return ctx.path
    })
    const router = make([below(loader)])
    show(router)
    await settle()
    const first = prefetchLoaderData(router, '/team/a')
    const second = prefetchLoaderData(router, '/team/b')
    await settle()
    expect(loader).toHaveBeenCalledOnce()
    await resetScope('user')
    await settle()
    late.resolve()
    await Promise.all([first, second])
    await settle()
    expect([loader.mock.calls.length, kept(router)]).toEqual([1, []])
  })

  it('preloadRoute() in a browser, whose code arrives when the next user has the page already', async () => {
    const slow = deferred()
    let asked = 0
    const page = lazy(async () => {
      if (asked++ === 0) await slow.promise

      return { default: () => 'home' }
    })
    const loader = vi.fn(async () => 'bob')
    const router = make([], { routes: [{ path: '/', component: page, loader }] })
    const flight = preloadRoute(router, '/')
    await settle()
    const reset = resetScope('user')
    const { text } = show(router)
    await reset
    await settle()
    expect([text(), asked]).toEqual(['home', 2])
    loader.mockClear()
    slow.resolve()
    await flight
    expect(loader).not.toHaveBeenCalled()
  })

  it('a prefetch that waits for the `search` of its page', async () => {
    const code = deferred()
    const loader = vi.fn(async () => 'orders')
    const search = lazySearch(async () => {
      await code.promise

      return ({ page }: Record<string, string>) => ({ page })
    })
    const router = make([{ path: '/orders', component: () => 'orders', loader, prefetchLoader: true, search }])
    show(router)
    await settle()
    const prefetch = prefetchLoaderData(router, '/orders')
    await settle()
    await resetScope('user')
    code.resolve()
    await prefetch
    await settle()
    expect(loader).not.toHaveBeenCalled()
  })
})

it('a run of before that reads the path at last: the runs of now are found by it, too', async () => {
  const late = [deferred(), deferred()]
  let runs = 0
  const loader = vi.fn(async (ctx: LoaderContext) => {
    const run = runs++
    await late[run]!.promise

    return run === 0 ? ctx.path : 'now'
  })
  const router = make([below(loader)])
  show(router)
  await settle()
  const before = prefetchLoaderData(router, '/team/a')
  await settle()
  await resetScope('user')
  await settle()
  const push = router.push('/team/a')
  await settle()
  late[0]!.resolve()
  await before
  const joined = prefetchLoaderData(router, '/team/a')
  await settle()
  expect(loader).toHaveBeenCalledTimes(2)
  late[1]!.resolve()
  await Promise.all([push, joined])
  await prefetchLoaderData(router, '/team/a')
  expect(loader).toHaveBeenCalledTimes(2)
})

it('a run that is dropped after its first read of the path is not kept under the address it began with', async () => {
  const late = deferred()
  let runs = 0
  const loader = vi.fn(async (ctx: LoaderContext) => {
    const run = `${ctx.path}, run ${runs++}`
    await late.promise

    return run
  })
  const router = make([below(loader)])
  show(router)
  await settle()
  const prefetch = prefetchLoaderData(router, '/team/a')
  await settle()
  // The address it began with has no page in it: that key stays.
  router.invalidateLoader((key) => key.includes('/team/a'))
  expect(router._loaderInflight.size).toBe(1)
  late.resolve()
  await prefetch
  await router.push('/team/a')
  expect(loader).toHaveBeenCalledTimes(2)
  expect(kept(router)).toContain('/team/a, run 1')
})

describe('destroy()', () => {
  it('a view transition that the browser calls back after it changes neither the page nor the address', async () => {
    let callBack!: () => void
    const update = deferred()
    window.history.replaceState(null, '', '/')
    const router = make([{ path: '/orders', component: () => 'orders' }], { mode: 'history', viewTransition: true })
    show(router)
    await settle()
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: (cb: () => void) => {
        callBack = cb

        return { updateCallbackDone: update.promise }
      },
    })
    undo.push(() => Reflect.deleteProperty(document, 'startViewTransition'))
    const push = router.push('/orders')
    await settle()
    router.destroy()
    callBack()
    update.resolve()
    await expect(push).resolves.toBe('superseded')
    expect([window.location.pathname, router._currentPath.peek()]).toEqual(['/', '/'])
  })

  it('no navigation is under way after it, nor once the first load has ended', async () => {
    const router = make([{ path: '/orders', component: () => 'orders', loader: () => new Promise(() => {}) }], { beforeEach: [() => true] })
    show(router)
    expect(router._busy()).not.toBe(0)
    await settle()
    expect(router._busy()).toBe(0)
    void router.push('/orders')
    await settle()
    expect(router._busy()).not.toBe(0)
    router.destroy()
    expect(router._busy()).toBe(0)
  })
})
