/**
 * `resetScope('user')` and what a navigation does late. Two rules:
 *
 * 1. What a reset has ended writes, shows and reports nothing, however late it
 *    answers. Only where it says to go counts, until something else navigates.
 * 2. After a reset nothing is shown, so the page is loaded as the first one of
 *    a document: by the same guards, with the same error page.
 */
import { h, onMount, onUnmount, UserScope } from '@pyreon/core'
import { batch, effect, registerReset, resetScope, resetSignal, setErrorHandler, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter, notFound, prefetchLoaderData, redirect, RouterProvider, RouterView, useLoaderData, useMiddlewareData } from '../index'
import { setLoaderData } from '../loader-data-store'
import { serverData } from '../server-data'
import type { NavigationGuard, ResolvedRoute, RouteRecord, RouterInstance, RouterOptions } from '../types'

let undo: (() => unknown)[] = []

afterEach(async () => {
  for (const fn of undo.splice(0).reverse()) await fn()
  // The next test is another document, also after a reset that failed.
  Object.assign((globalThis as { [key: symbol]: object })[Symbol.for('pyreon/reset')]!, { joins: undefined, leaves: undefined })
})

/** What a refused first page shows (#5495). */
const REFUSED = 'This page could not be loaded. Reload the page to try again.'
const wait = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await wait()
}

/** A promise and its resolver. */
function deferred<T = void>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })

  return { promise, resolve }
}

const routes = (): RouteRecord[] => [
  { path: '/', component: () => 'home' },
  { path: '/login', component: () => 'login' },
  { path: '/orders', component: () => 'orders' },
  { path: '/other', component: () => 'other' },
]

const make = (extra: Partial<RouterOptions> = {}): RouterInstance =>
  createRouter({ mode: 'memory', initialEntries: ['/other'], routes: routes(), ...extra }) as unknown as RouterInstance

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

/** The page shows what its loader answered. */
const Data = () => {
  const data = useLoaderData<string>()

  return h('p', null, () => String(data()))
}

/** Rejects when a reset ends it, like a request with `resetSignal()`. */
const untilReset = (): Promise<never> =>
  new Promise((_, reject) => {
    const ends = resetSignal()
    ends.addEventListener('abort', () => reject(ends.reason))
  })

describe('what a reset has ended', () => {
  it.each(['the refresh of a stale page', 'revalidate()'])('%s: the late answer is not written, its request is aborted, and it is no failure', async (what) => {
    const onError = vi.fn()
    const answer = deferred<string>()
    let who = 'ada'
    let late: AbortSignal | undefined
    const swr = what !== 'revalidate()'
    const router = make({
      onError,
      routes: [
        ...routes().filter((r) => r.path !== '/orders'),
        {
          path: '/orders',
          component: Data,
          staleWhileRevalidate: swr,
          loader: async ({ signal: ends }) => {
            if (who !== 'ada, again') return `orders of ${who}`
            late = ends

            return answer.promise
          },
        },
      ],
    })
    const { text } = show(router)
    await router.push('/orders')
    await router.push('/other')
    if (!swr) await router.push('/orders')
    who = 'ada, again'
    if (swr) await router.push('/orders') // Shows the stale data, and asks again behind it.
    else void router.revalidate()
    await settle()
    expect(text()).toBe('orders of ada')
    expect(late?.aborted).toBe(false)

    who = 'bob'
    await resetScope('user')
    expect(late?.aborted).toBe(true)
    await settle()
    expect(text()).toBe('orders of bob')
    answer.resolve('orders of ada, late')
    await settle()
    expect(text()).toBe('orders of bob')
    expect([...router._loaderData.values()]).toEqual(['orders of bob'])
    expect(onError).not.toHaveBeenCalled()
  })

  it("a prefetch that ends with notFound() does not take the next user's page away", async () => {
    let who = 'ada'
    const answer = deferred()
    const orders = vi.fn(async () => (who === 'ada' ? answer.promise.then(() => notFound()) : 'orders of bob'))
    const router = make({
      routes: [
        { path: '/other', component: () => 'other' },
        { path: '/orders', component: Data, prefetchLoader: true, loader: orders },
        { path: '*', component: () => 'not found' },
      ],
    })
    const { text } = show(router)
    await settle()
    const prefetch = prefetchLoaderData(router, '/orders')
    await settle()
    expect(orders).toHaveBeenCalledOnce()
    who = 'bob'
    await resetScope('user')
    await router.push('/orders')
    expect(text()).toBe('orders of bob')
    answer.resolve()
    await prefetch
    await settle()
    expect(text()).toBe('orders of bob')
  })

  it('a refresh that rejects because of the reset is not reported', async () => {
    const onError = vi.fn()
    let slow = false
    const router = make({
      onError,
      routes: [...routes(), { path: '/news', component: Data, staleWhileRevalidate: true, loader: async () => (slow ? untilReset() : 'news') }],
    })
    show(router)
    await router.push('/news')
    await router.push('/other')
    slow = true
    await router.push('/news')
    slow = false
    await resetScope('user')
    await settle()
    expect(onError).not.toHaveBeenCalled()
  })

  it.each(['while the reset runs', 'after it'])('a view transition that the browser calls back %s shows nothing', async (when) => {
    let callBack!: () => void
    const update = deferred()
    const orders = vi.fn(() => 'orders')
    const after = vi.fn()
    window.history.replaceState(null, '', '/other')
    const router = make({ mode: 'history', viewTransition: true, routes: [...routes().filter((r) => r.path !== '/orders'), { path: '/orders', component: orders }] })
    router.afterEach(after)
    const { text } = show(router)
    await settle()
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: (cb: () => void) => {
        callBack = cb

        return { updateCallbackDone: update.promise }
      },
    })
    const cleared = deferred()
    undo.push(registerReset(() => cleared.promise))
    const push = router.push('/orders')
    await settle()
    Reflect.deleteProperty(document, 'startViewTransition')

    const done = resetScope('user')
    if (when === 'while the reset runs') callBack()
    expect(text()).toBe('')
    cleared.resolve()
    await done
    if (when !== 'while the reset runs') callBack()
    update.resolve()
    await expect(push).resolves.toBe('superseded')
    await settle()
    expect(text()).toBe('other')
    expect(orders).not.toHaveBeenCalled()
    // Once, for the first page: after the reset it is the same one.
    expect(after.mock.calls.map(([to]) => (to as ResolvedRoute).path)).toEqual(['/other'])
  })

  it('a navigation without guards starts no loader', async () => {
    const loader = vi.fn(async () => 'orders')
    const router = make({ routes: [...routes().filter((r) => r.path !== '/orders'), { path: '/orders', component: Data, loader }] })
    const { text } = show(router)
    await settle()
    const push = router.push('/orders')
    const done = resetScope('user')
    await expect(push).resolves.toBe('superseded')
    await done
    await settle()
    expect(loader).not.toHaveBeenCalled()
    expect(text()).toBe('other')
  })

  it('while one part of a page loads: the refresh of its stale part does not start', async () => {
    const answer = deferred<string>()
    const news = vi.fn(async () => 'news')
    const router = make({
      routes: [
        ...routes().slice(1),
        { path: '/', component: () => h(RouterView, null), loader: async () => answer.promise, children: [{ path: 'news', component: Data, staleWhileRevalidate: true, loader: news }] },
      ],
    })
    const { text } = show(router)
    await settle()
    router._loaderData.set(router._resolve('/news').matched.at(-1)!, 'news of before')
    const push = router.push('/news')
    await settle()
    await resetScope('user')
    answer.resolve('layout')
    await expect(push).resolves.toBe('superseded')
    await settle()
    expect(news).not.toHaveBeenCalled()
    expect(text()).toBe('other')
  })

  it.each(['called by itself', 'in an event handler'])('the unmount hooks of the page still have its data (%s)', async (where) => {
    const drafts: string[] = []
    const Page = () => {
      const data = useLoaderData<string>()
      onUnmount(() => void drafts.push(data()))

      return 'orders'
    }
    const router = make({ routes: [{ path: '/orders', component: Page, loader: async () => 'orders of ada' }] })
    show(router)
    await router.replace('/orders')
    let reset!: Promise<void>
    const signOut = (): void => void (reset = resetScope('user'))
    if (where === 'called by itself') signOut()
    else batch(signOut)
    expect(drafts).toEqual(['orders of ada'])
    await reset
  })

  it('leaves the next page a controller of its own', async () => {
    const router = make({ routes: [...routes(), { path: '/news', component: Data, loader: async () => 'news' }] })
    show(router)
    await router.push('/news')
    const before = router._abortController!
    const done = resetScope('user')
    expect(before.signal.aborted).toBe(true)
    expect(router._abortController).toBeNull()
    await done
    await settle()
    expect(router._abortController!.signal.aborted).toBe(false)
  })

  it('forgets where the pages were scrolled to', async () => {
    const top = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(700)
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    undo.push(() => {
      top.mockRestore()
      scrollTo.mockRestore()
    })
    const seen: (number | null)[] = []
    window.history.replaceState(null, '', '/other')
    const router = make({
      mode: 'history',
      scrollBehavior: (_to, _from, saved) => {
        seen.push(saved)

        return 'none'
      },
    })
    show(router)
    await settle()
    await router.push('/orders')
    await router.push('/other')
    await settle()
    expect(seen).toEqual([null, 700])
    await resetScope('user')
    await settle()
    seen.length = 0
    // Not one, and none is remembered for where the page after a reset comes from (nowhere).
    await router.push('/')
    await router.push('/orders')
    await settle()
    expect(seen).toEqual([null, null])
  })
})

describe('the load of the page after a reset is a first load', () => {
  const toLogin: NavigationGuard = (to) => (to.path === '/login' ? true : undefined)

  it.each(['guard', 'middleware'])('a sign-out during the first load, whose %s rejects because of it, ends on the login', async (step) => {
    const onError = vi.fn()
    let user: string | null = 'ada'
    const ask = async (to: ResolvedRoute): Promise<string | undefined> => {
      if (toLogin(to, to)) return undefined

      return user === null ? '/login' : untilReset()
    }
    const router = make({
      onError,
      initialEntries: ['/orders'],
      routes: step === 'guard' ? routes() : routes().map((r) => ({ ...r, middleware: ({ to }) => ask(to) })),
    })
    if (step === 'guard') router.beforeEach(ask)
    const { text } = show(router)
    await settle()
    expect(text()).toBe('')
    user = null
    await resetScope('user')
    await settle()
    expect(text()).toBe('login')
    expect(onError).not.toHaveBeenCalled()
  })

  it('a reset before the first load has started: the page comes once its guards have answered', async () => {
    const asked = vi.fn(async () => (await wait(), true as const))
    const router = make({ initialEntries: ['/orders'] })
    router.beforeEach(asked)
    const { text } = show(router)
    const done = resetScope('user')
    expect(text()).toBe('')
    await done
    expect(text()).toBe('')
    await settle()
    expect(text()).toBe('orders')
    expect(asked).toHaveBeenCalledOnce()
  })

  it('a reset before the router was shown at all: its first load does not run beside it', async () => {
    const asked = vi.fn(async () => true as const)
    const cleared = deferred()
    undo.push(registerReset(() => cleared.promise))
    const router = make({ initialEntries: ['/orders'] })
    router.beforeEach(asked)
    const done = resetScope('user')
    const { text } = show(router)
    await settle()
    expect([text(), asked.mock.calls.length]).toEqual(['', 0])
    cleared.resolve()
    await done
    await settle()
    expect([text(), asked.mock.calls.length]).toEqual(['orders', 1])
  })

  it('a router made while a reset runs waits for its end too', async () => {
    const cleared = deferred()
    undo.push(registerReset(() => cleared.promise))
    const done = resetScope('user')
    const { text } = show(make())
    await settle()
    expect(text()).toBe('')
    cleared.resolve()
    await done
    await settle()
    expect(text()).toBe('other')
  })

  it('a sign-out at the very moment the guards of the first load have answered', async () => {
    for (let later = 0; later < 12; later++) {
      const answer = deferred()
      const cleared = deferred()
      const off = registerReset(() => cleared.promise)
      const router = make()
      router.beforeEach(() => answer.promise.then(() => true))
      const { text, leave } = show(router)
      await settle()
      answer.resolve()
      for (let i = 0; i < later; i++) await Promise.resolve()
      const done = resetScope('user')
      await settle()
      expect(text(), `${later} steps later`).toBe('')
      cleared.resolve()
      await done
      await settle()
      expect(text(), `${later} steps later`).toBe('other')
      off()
      leave()
    }
  })

  it('its guards and middleware are told that there is no page it comes from', async () => {
    const from: number[] = []
    const router = make({ routes: routes().map((r) => ({ ...r, middleware: (ctx) => void from.push(ctx.from.matched.length) })) })
    router.beforeEach((_to, prev) => void from.push(prev.matched.length))
    show(router)
    await settle()
    await router.push('/orders')
    from.length = 0
    await resetScope('user')
    await settle()
    expect(from).toEqual([0, 0])
  })

  it.each(['at once', 'after the page was loaded and refused', 'by way of a redirect'])('the page that is gone cannot refuse to leave (a navigation %s)', async (when) => {
    const beforeLeave = vi.fn(() => false as const)
    let refuse = false
    const router = make({
      initialEntries: ['/edit'],
      routes: [
        { path: '/edit', component: () => 'edit', beforeLeave, beforeEnter: () => !refuse },
        { path: '/old-login', component: () => null, redirect: '/login' },
        { path: '/login', component: () => 'login' },
      ],
    })
    const { text } = show(router)
    await settle()
    expect(text()).toBe('edit')
    await expect(router.push('/login')).resolves.toBe('cancelled')
    expect(beforeLeave).toHaveBeenCalledOnce()
    refuse = when === 'after the page was loaded and refused'
    await resetScope('user')
    if (refuse) await settle()
    await expect(router.replace(when === 'by way of a redirect' ? '/old-login' : '/login')).resolves.toBe('committed')
    await settle()
    expect(text()).toBe('login')
    expect(beforeLeave).toHaveBeenCalledOnce()
  })

  it.each(['a guard throws', 'the data request fails'])('%s: the error page, as on a first load', async (what) => {
    const load = async (signedOut: boolean): Promise<[string, number]> => {
      const onError = vi.fn()
      const guard = what === 'a guard throws'
      let down = !signedOut
      const fail = (): void => {
        if (down) throw new Error('the server is down')
      }
      const router: RouterInstance = make({
        onError,
        initialEntries: ['/news'],
        serverData: { _fetch: async (_: unknown, { to }: { to: ResolvedRoute }) => (fail(), setLoaderData(router, to.matched[0]!, to, 1), { action: 'continue' }) } as never,
        routes: [...routes(), { path: '/news', component: () => 'news', ...(guard ? {} : { hasServerLoader: true }) }],
      })
      router.beforeEach(() => {
        if (guard) fail()

        return true
      })
      const { text } = show(router)
      // Without a server the client asks for the data of its first page this way.
      if (!guard) await router.replace('/news').catch((err: unknown) => router._reportFailure(err, '/news'))
      await settle()
      if (signedOut) {
        expect(text()).toBe('news')
        down = true
        await resetScope('user')
        await settle()
      }

      return [text(), onError.mock.calls.length]
    }
    const after = await load(true)
    expect(after[1]).toBe(1)
    expect(after[0]).not.toBe('')
    if (what === 'a guard throws') expect(after).toEqual(await load(false))
  })

  it('the server answers the data request with a page (a gate in front of it): that page is loaded, once', async () => {
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    let signedIn = true
    vi.stubGlobal('fetch', vi.fn(async () => (signedIn ? Response.json({ data: { 0: 'news' } }) : new Response('<h1>Sign in</h1>', { status: 401, headers: { 'content-type': 'text/html' } }))))
    undo.push(() => {
      reload.mockRestore()
      vi.unstubAllGlobals()
      sessionStorage.clear()
    })
    window.history.replaceState(null, '', '/other')
    const onError = vi.fn()
    const router = make({ mode: 'history', onError, serverData: serverData(), routes: [...routes(), { path: '/news', component: Data, hasServerLoader: true }] })
    const { text } = show(router)
    await router.push('/news')
    expect(text()).toBe('news')
    signedIn = false
    await resetScope('user')
    await settle()
    expect(reload).toHaveBeenCalledOnce()
    expect(onError).not.toHaveBeenCalled()
    expect(text()).toBe('')
  })

  it.each(['after the reset', 'while the page loads'])('a navigation of the app %s that is refused: the address of before is loaded', async (when) => {
    let signedOut = false
    const router = make()
    router.beforeEach(async (to) => {
      if (signedOut) await wait(2)

      return !(signedOut && to.path === '/orders')
    })
    const { text } = show(router)
    await settle()
    signedOut = true
    await resetScope('user')
    if (when !== 'after the reset') await wait(1)
    await expect(router.push('/orders')).resolves.toBe('cancelled')
    await vi.waitFor(() => expect(text()).toBe('other'))
  })

  it('two navigations of the app, the first one answered first: the address of before is not loaded in between', async () => {
    const asked: string[] = []
    const answers: Record<string, ReturnType<typeof deferred<true>>> = { '/orders': deferred<true>(), '/': deferred<true>() }
    const router = make()
    const { text } = show(router)
    await settle()
    router.beforeEach((to) => {
      asked.push(to.path)

      return answers[to.path]?.promise ?? true
    })
    await resetScope('user')
    const first = router.push('/orders')
    await settle()
    const second = router.push('/')
    await settle()
    answers['/orders']!.resolve(true)
    await expect(first).resolves.toBe('superseded')
    await settle()
    answers['/']!.resolve(true)
    await expect(second).resolves.toBe('committed')
    expect(asked).toEqual(['/orders', '/'])
    expect(text()).toBe('home')
  })

  describe('a session that ended by itself', () => {
    it('a guard signs out and says where to go: one request', async () => {
      let session = true
      const me = vi.fn(async () => (await wait(), session))
      const router = make()
      router.beforeEach(async (to) => {
        if (to.path === '/login' || (await me())) return true
        await resetScope('user')

        return '/login'
      })
      const { text } = show(router)
      await settle()
      me.mockClear()
      session = false
      await expect(router.push('/orders')).resolves.toBe('committed')
      await settle()
      expect(text()).toBe('login')
      expect(me).toHaveBeenCalledOnce()
    })

    it.each(['guard', 'middleware'])('a %s does during the first load: one request', async (step) => {
      const me = vi.fn(async () => (await wait(), false))
      const ask = async (to: ResolvedRoute): Promise<string | undefined> => {
        if (to.path === '/login' || (await me())) return undefined
        await resetScope('user')

        return '/login'
      }
      const router = make({ routes: step === 'guard' ? routes() : routes().map((r) => ({ ...r, middleware: ({ to }) => ask(to) })) })
      if (step === 'guard') router.beforeEach(ask)
      const { text } = show(router)
      await vi.waitFor(() => expect(text()).toBe('login'))
      await settle()
      expect(me).toHaveBeenCalledOnce()
    })

    it('a loader does: one request', async () => {
      let session = true
      const orders = vi.fn(async () => (await wait(), session))
      const router = make({
        routes: [
          { path: '/login', component: () => 'login' },
          { path: '/other', component: () => 'other' },
          {
            path: '/',
            component: () => h(RouterView, null),
            loader: async () => 'layout', // Answers first, and does not say where to go.
            children: [
              {
                path: 'orders',
                component: () => 'orders',
                loader: async () => {
                  if (await orders()) return 'ok'
                  await resetScope('user')

                  return redirect('/login')
                },
              },
            ],
          },
        ],
      })
      const { text } = show(router)
      await settle()
      session = false
      await expect(router.push('/orders')).resolves.toBe('committed')
      await settle()
      expect(text()).toBe('login')
      expect(router._loaderData.size).toBe(0)
      expect(orders).toHaveBeenCalledOnce()
    })

    it('what answers a 401 for all requests does, and the guard only reads: one request', async () => {
      let session = true
      const me = vi.fn(async () => {
        await wait()
        if (!session) void resetScope('user')

        return session ? { id: 1 } : null
      })
      const router = make()
      router.beforeEach(async (to) => (to.path === '/login' || (await me()) !== null ? true : '/login'))
      const { text } = show(router)
      await settle()
      me.mockClear()
      session = false
      await expect(router.push('/orders')).resolves.toBe('committed')
      await settle()
      expect(text()).toBe('login')
      expect(me).toHaveBeenCalledOnce()
    })

    it('says nowhere to go: the page is loaded ten times, then its error page says what to do', async () => {
      const onError = vi.fn()
      const me = vi.fn(async () => {
        await resetScope('user')

        return false
      })
      let session = true
      const router = make({ onError })
      router.beforeEach(() => session || me())
      const { text } = show(router)
      await settle()
      session = false
      void router.push('/orders')
      await vi.waitFor(() => expect(onError).toHaveBeenCalled())
      await settle()
      expect(text()).not.toBe('')
      expect(onError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: expect.stringContaining("Say where to go when nobody is signed in: `await resetScope('user'); return '/login'`") }), expect.anything())
      expect(me).toHaveBeenCalledTimes(11)
    })

    it('the page shows in between, because it asks who is signed in: it ends all the same', async () => {
      const onError = vi.fn()
      let session = true
      const me = vi.fn(async () => {
        await wait()
        if (!session) void resetScope('user')
      })
      const Asks = () => {
        onMount(() => void me())

        return 'orders'
      }
      const router = make({ onError, routes: [{ path: '/other', component: () => 'other' }, { path: '/orders', component: Asks }] })
      const { text } = show(router)
      await settle()
      session = false
      void router.push('/orders')
      await vi.waitFor(() => expect(onError).toHaveBeenCalled())
      await settle()
      expect(me).toHaveBeenCalledTimes(11)
      expect(onError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: expect.stringContaining('loaded 10 times in a row') }), expect.anything())
      expect(text()).toContain('could not be loaded')
    })

    it('afterEach() resets: the page loads once more, and nobody is told of it again', async () => {
      const onError = vi.fn()
      const router = make({ onError })
      const { text } = show(router)
      await settle()
      const reset = vi.fn(() => void resetScope('user'))
      router.afterEach(reset)
      await router.push('/orders')
      await settle()
      expect([reset.mock.calls.length, onError.mock.calls.length, text()]).toEqual([1, 0, 'orders'])
    })

    it('ten sign-outs with time between them are no loop', async () => {
      const onError = vi.fn()
      const router = make({ onError })
      const { text } = show(router)
      await settle()
      const now = vi.spyOn(Date, 'now')
      undo.push(() => now.mockRestore())
      for (let i = 1; i <= 12; i++) {
        now.mockReturnValue(1_000_000 * i)
        await resetScope('user')
        await settle()
      }
      expect(onError).not.toHaveBeenCalled()
      expect(text()).toBe('other')
    })
  })

  describe('where a late step says to go is not followed', () => {
    /** A push whose guard waits, and a reset. */
    const late = async () => {
      const answer = deferred<string>()
      const router = make()
      router.beforeEach((to) => (to.path === '/orders' ? answer.promise : true))
      const page = show(router)
      await settle()
      const push = router.push('/orders')
      await settle()

      return { answer, router, push, ...page }
    }

    it('once the app went somewhere itself', async () => {
      const { answer, router, push, text } = await late()
      await resetScope('user')
      const own = router.push('/')
      answer.resolve('/login')
      await expect(Promise.all([own, push])).resolves.toEqual(['committed', 'superseded'])
      await settle()
      expect(text()).toBe('home')
    })

    it('once a page is shown', async () => {
      const { answer, push, text } = await late()
      await resetScope('user')
      await settle()
      expect(text()).toBe('other')
      answer.resolve('/login')
      await expect(push).resolves.toBe('superseded')
      await settle()
      expect(text()).toBe('other')
    })

    it.each(['while the reset runs', 'after it'])('once no provider shows the router (it left %s)', async (when) => {
      const { answer, router, push, leave } = await late()
      if (when === 'after it') await resetScope('user')
      else undo.push(registerReset(leave))
      if (when !== 'after it') await resetScope('user')
      leave()
      answer.resolve('/login')
      await expect(push).resolves.toBe('superseded')
      await settle()
      expect(router._currentPath.peek()).toBe('/other')
    })
  })

  it.each(['after the reset', 'while it runs'])('a guard that sends the visitor to another site %s: this page is not loaded again', async (when) => {
    const leave = vi.spyOn(window.location, 'replace').mockImplementation(() => {})
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    undo.push(() => {
      leave.mockRestore()
      assign.mockRestore()
    })
    let session = true
    const guard = vi.fn(() => {
      if (!session && when === 'while it runs') void resetScope('user')

      return session || 'https://login.example.com/'
    })
    window.history.replaceState(null, '', '/other')
    const router = make({ mode: 'history' })
    router.beforeEach(guard)
    const { text } = show(router)
    await settle()
    guard.mockClear()
    session = false
    if (when === 'while it runs') await router.push('/orders')
    else await resetScope('user')
    await settle()
    expect(guard).toHaveBeenCalledOnce()
    expect(leave.mock.calls.length + assign.mock.calls.length).toBe(1)
    expect(text()).toBe('')
  })
})

describe('after a reset that failed', () => {
  it.each(['called by itself', 'in an event handler', 'in an effect'])('a binding beside the page throws when it leaves: the page is gone all the same (%s)', async (where) => {
    const user = signal<{ name: string } | null>({ name: 'ada' })
    const router = make({ initialEntries: ['/orders'], routes: [{ path: '/orders', component: Data, loader: async () => `orders of ${user.peek()?.name}` }] })
    const header = document.createElement('header')
    // Both take for granted that somebody is signed in, and are updated before the page.
    const offs = [
      mount(h('i', { title: () => router.currentRoute().matched[0]!.path }), header),
      mount(h('i', { title: () => user()!.name }), header),
    ]
    const menu = document.createElement('div')
    undo.push(mount(h(UserScope, null, () => `menu of ${user()?.name}`), menu))
    const { text } = show(router)
    await router.replace('/orders')
    expect([text(), menu.textContent]).toEqual(['orders of ada', 'menu of ada'])
    undo.push(registerReset(() => user.set(null)))
    let reset!: Promise<unknown>
    const signOut = (): void => {
      user.set(null)
      reset = resetScope('user').catch((error: AggregateError) => error.errors)
    }
    if (where === 'called by itself') reset = resetScope('user').catch((error: AggregateError) => error.errors)
    else if (where === 'in an event handler') batch(signOut)
    else {
      const ended = signal(false)
      const watch = effect(() => void (ended() && signOut()))
      undo.push(() => watch.dispose())
      ended.set(true)
    }
    expect([text(), menu.textContent]).toEqual(['', ''])
    expect(await reset).toEqual([expect.any(TypeError), expect.any(TypeError)])
    await settle()
    expect([router._loaderCache.size, router._loaderData.size, text(), menu.textContent]).toEqual([0, 0, '', ''])
    for (const off of offs) off()
    await resetScope('user')
    await settle()
    expect([text(), menu.textContent]).toEqual(['orders of undefined', 'menu of undefined'])
  })

  it('nothing comes back: not by a navigation, nor with another provider or scope, until one succeeds', async () => {
    let broken = true
    undo.push(registerReset(() => {
      if (broken) throw new Error('not cleared')
    }))
    const router = make()
    const first = show(router)
    await settle()
    await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
    await expect(router.push('/orders')).resolves.toBe('cancelled')
    expect(first.text()).toBe('')
    first.leave()
    const second = show(router)
    await expect(router.push('/orders')).resolves.toBe('cancelled')
    const el = document.createElement('div')
    undo.push(mount(h(UserScope, null, h('i', null, 'menu')), el))
    await settle()
    expect([second.text(), el.textContent]).toEqual(['', ''])
    broken = false
    await resetScope('user')
    await settle()
    expect([second.text(), el.textContent]).toEqual(['other', 'menu'])
    await expect(router.push('/orders')).resolves.toBe('committed')
  })
})

// The page is being built, or is on its way out, when it resets. It leaves when that has ended.
describe('a reset that fails loads the document', () => {
  /** What the browser would load, each time. */
  const documents = (): (() => string[]) => {
    const before = location.href
    const loaded: string[] = []
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => void loaded.push(location.pathname + location.search + location.hash))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    undo.push(() => {
      reload.mockRestore()
      document.documentElement.removeAttribute('style')
      history.replaceState(null, '', before)
      vi.restoreAllMocks()
    })
    undo.push(registerReset(() => {
      throw new Error('no backend')
    }))

    return () => loaded
  }
  const modes: Record<string, { options: Partial<RouterOptions>; at: (path: string) => string }> = {
    'history': { options: { mode: 'history' }, at: (path) => path },
    'history, with a base': { options: { mode: 'history', base: '/app' }, at: (path) => `/app${path}` },
    'hash': { options: { mode: 'hash' }, at: (path) => `/#${path}` },
  }
  const start = async (mode: string, extra: Partial<RouterOptions> = {}): Promise<{ router: RouterInstance; text: () => string }> => {
    history.replaceState(null, '', modes[mode]!.at('/other'))
    const router = createRouter({ routes: routes(), ...modes[mode]!.options, ...extra } as RouterOptions) as unknown as RouterInstance
    const { text } = show(router)
    await settle()

    return { router, text }
  }

  describe.each(Object.keys(modes))('mode %s', (mode) => {
    it.each(['guard', 'middleware', 'loader'])('a %s finds the session gone', async (step) => {
      const loaded = documents()
      let session = true
      const gone = async (): Promise<string | undefined> => {
        if (session) return undefined
        await resetScope('user')

        return '/login'
      }
      const { router, text } = await start(mode, {
        routes: [
          ...routes().filter((r) => r.path !== '/orders'),
          {
            path: '/orders',
            component: () => 'orders',
            ...(step === 'middleware' && { middleware: async () => (await gone()) as never }),
            ...(step === 'loader' && { loader: async () => (await gone()) && redirect('/login') }),
          },
        ],
      })
      if (step === 'guard') router.beforeEach(async (to) => (to.path === '/orders' && (await gone())) || true)
      expect(text()).toBe('other')
      session = false
      await router.push('/orders?page=2')
      await settle()
      // Not where the visitor was going: the guard of that page asks again when somebody goes there.
      expect([loaded(), text()]).toEqual([[modes[mode]!.at('/other')], ''])
    })

    it('during the first load', async () => {
      const loaded = documents()
      const { text } = await start(mode, {
        routes: routes().map((r) => (r.path === '/other' ? { ...r, beforeEnter: async () => {
          await resetScope('user')

          return '/login'
        } } : r)),
      })
      expect([loaded(), text()]).toEqual([[modes[mode]!.at('/other')], ''])
    })

    it.each(['while it runs', 'after it'])('the app navigates %s: at that address, the last one', async (when) => {
      const loaded = documents()
      const { router, text } = await start(mode)
      const reset = resetScope('user').catch(() => {})
      if (when === 'after it') await reset
      const gone = [router.push('/orders'), router.push('/login')]
      await reset
      expect(await Promise.all(gone)).not.toContain('committed')
      expect([loaded().at(-1), text()]).toEqual([modes[mode]!.at('/login'), ''])
    })

    it('and nobody navigates: once, where it is', async () => {
      const loaded = documents()
      const { text } = await start(mode)
      await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
      await settle()
      expect([loaded(), text()]).toEqual([[modes[mode]!.at('/other')], ''])
    })
  })

  it('a router in memory has no address to load instead', async () => {
    const loaded = documents()
    const here = location.pathname + location.search + location.hash
    const router = make()
    const { text } = show(router)
    await settle()
    await expect(resetScope('user')).rejects.toThrow('1 of the resets failed')
    await expect(router.push('/login')).resolves.toBe('cancelled')
    expect([loaded(), text()]).toEqual([[here], ''])
  })

  it('in that document the guard gets through: the login, and no document after it', async () => {
    const loaded = documents()
    history.replaceState({ 'pyreon:reset': Date.now() }, '', '/orders')
    const state = (globalThis as { [key: symbol]: { startedOver?: number | undefined } })[Symbol.for('pyreon/reset')]!
    state.startedOver = Date.now()
    undo.push(() => void (state.startedOver = undefined))
    const reported = vi.fn()
    setErrorHandler(reported)
    undo.push(() => setErrorHandler((error) => reportError(error)))
    const router = createRouter({ routes: routes(), mode: 'history' }) as unknown as RouterInstance
    router.beforeEach(async (to) => {
      if (to.path === '/login') return true
      await resetScope('user')

      return '/login'
    })
    const { text } = show(router)
    await settle()
    expect([loaded(), text(), location.pathname]).toEqual([[], 'login', '/login'])
    expect(reported.mock.calls.map(([error]) => (error as Error).message)).toEqual(['no backend'])
  })
})

describe('called by the page itself', () => {
  const places = ['setup', 'a child', 'an effect', 'onMount', 'onMount of a child', 'onUnmount']
  const cases = places.flatMap((place) =>
    ['the first page', 'a page navigated to'].flatMap((which) => ['', 'a header that throws, '].map((header) => [place, which, header] as const)),
  )

  it.each(cases)('in %s of %s, %sit leaves once, and nothing of it goes on', async (place, which, header) => {
    const [clock, leaving] = [signal(0), signal(false)]
    const left: number[] = []
    const alive: number[] = []
    let made = 0
    let reset: Promise<unknown> | undefined
    const signOut = (): void => {
      reset ??= resetScope('user').catch((error: AggregateError) => error.errors.map(String))
    }
    const at = (here: string): void => void (here === place && signOut())
    const Child = () => {
      at('a child')
      onMount(() => at('onMount of a child'))

      return null
    }
    const Page = () => {
      const id = ++made
      onUnmount(() => {
        left.push(id)
        leaving.set(true)
        at('onUnmount')
      })
      effect(() => void (clock() > 0 && alive.push(id)))
      at('setup')
      if (place === 'an effect') effect(signOut)
      onMount(() => at('onMount'))

      return h('p', null, `page ${id}`, h(Child, null))
    }
    const router = make({ initialEntries: [which === 'the first page' ? '/page' : '/other'], routes: [...routes(), { path: '/page', component: Page }] })
    const el = document.createElement('div')
    const App = () =>
      h(
        RouterProvider,
        { router: router as never },
        h('i', {
          title: () => {
            if (header && leaving()) throw new Error('header')

            return ''
          },
        }),
        h(UserScope, null, h(RouterView, null)),
      )
    if (header) undo.push(() => resetScope('user')) // Until one succeeds every page stays empty, also in the next test.
    const off = mount(h(App, null), el)
    undo.push(off)
    if (which !== 'the first page') await router.push('/page')
    if (place === 'onUnmount') await router.push('/other')
    expect(el.textContent).toBe('')
    expect(left).toEqual([1])
    await expect(reset).resolves.toEqual(header ? ['Error: header'] : undefined)
    await settle()
    const next = place === 'onUnmount' ? [] : [2]
    expect(el.textContent).toBe(header ? '' : place === 'onUnmount' ? 'other' : 'page 2')
    clock.set(1)
    expect(alive).toEqual(header ? [] : next)
    undo.pop()
    off()
    clock.set(2)
    expect(alive).toEqual(header ? [] : next)
    expect(left).toEqual(header ? [1] : [1, ...next])
  })
})

describe("resetScope('test')", () => {
  it('leaves the page where it is: it can refuse to be left, as before', async () => {
    const router = make({ initialEntries: ['/edit'], routes: [...routes(), { path: '/edit', component: () => 'edit', beforeLeave: () => false }] })
    const { text } = show(router)
    await settle()
    await resetScope('test')
    expect(text()).toBe('edit')
    await expect(router.push('/other')).resolves.toBe('cancelled')
  })

  it('gives the page back that a sign-out had taken, loaded or not', async () => {
    const router = make()
    const { text } = show(router)
    await settle()
    await resetScope('user')
    expect(text()).toBe('')
    await resetScope('test')
    expect(text()).toBe('other')
  })
})

describe("after a failed resetScope('test')", () => {
  it('the page of the next test is shown', async () => {
    const off = registerReset(() => {
      throw new Error('left behind')
    })
    await expect(resetScope('test')).rejects.toThrow('1 of the resets failed')
    off()
    const { text } = show(make())
    await settle()
    expect(text()).toBe('other')
  })
})

describe('the providers of a router', () => {
  it.each(['by itself', 'in an event handler'])('a scope around the provider: where the sign-out goes is shown (called %s)', async (how) => {
    const router = make()
    const el = document.createElement('div')
    undo.push(mount(h(UserScope, null, h(RouterProvider, { router: router as never }, h(RouterView, null))), el))
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {}) // The provider comes back, with a router that was destroyed.
    let nav!: Promise<unknown>
    const signOut = (): void => {
      void resetScope('user')
      void resetScope('user') // A double click.
      nav = router.push('/login')
    }
    if (how === 'by itself') signOut()
    else batch(signOut)
    expect(el.textContent).toBe('')
    await expect(nav).resolves.toBe('committed')
    await settle()
    expect(el.textContent).toBe('login')
    // From here on a provider that leaves ends what is in flight again.
    const late = router.push('/orders')
    undo.pop()!()
    await expect(late).resolves.toBe('superseded')
  })

  describe.each(['inside', 'around'])('a <UserScope> %s the provider', (where) => {
    /** The page, and a host that can take it away. */
    function put(router: RouterInstance): { text: () => string; leave: () => void } {
      const el = document.createElement('div')
      const provider = (content: () => unknown) => h(RouterProvider, { router: router as never }, content as never)
      const view = () => h(RouterView, null)
      // The provider comes back, with a router that was destroyed.
      if (where === 'around') vi.spyOn(console, 'warn').mockImplementation(() => {})
      let there = true
      const off = mount(where === 'around' ? h(UserScope, null, () => provider(view)) : provider(() => h(UserScope, null, view)), el)
      const leave = (): void => {
        if (there) off()
        there = false
      }
      undo.push(() => vi.restoreAllMocks(), leave)

      return { text: () => el.textContent!, leave }
    }

    it.each([
      ['guard', 'by itself'],
      ['guard', 'in an event handler'],
      ['loader', 'by itself'],
      ['loader', 'in an event handler'],
    ])('the sign-out goes to a page with a slow %s: it is shown (called %s)', async (slow, how) => {
      const asked: string[] = []
      const router = make({
        routes: [
          { path: '/other', component: () => 'other' },
          { path: '/login', component: () => 'login', loader: slow === 'loader' ? () => wait(5) : undefined } as RouteRecord,
        ],
      })
      router.beforeEach(async (to) => {
        asked.push(to.path)
        if (slow === 'guard') await wait(5)

        return true
      })
      const { text } = put(router)
      await vi.waitFor(() => expect(text()).toBe('other'))
      asked.length = 0
      let nav!: Promise<unknown>
      const signOut = (): void => {
        void resetScope('user')
        nav = router.push('/login')
      }
      if (how === 'by itself') signOut()
      else batch(signOut)
      await expect(nav).resolves.toBe('committed')
      await wait(10)
      expect(text()).toBe('login')
      expect(router.currentRoute().path).toBe('/login')
      expect(asked).toEqual(['/login'])
    })

    const steps = ['a guard', 'a middleware', 'a loader', 'what answers a 401 for all requests']
    it.each(steps.flatMap((step) => [[step, '/orders'], [step, '/other?again']] as const))('%s finds the session gone, and the answer is /login (on the way to %s): one request', async (step, to) => {
      let session = true
      let requests = 0
      const gone = async (at: string): Promise<boolean> => {
        if (at !== step) return false
        requests++
        await wait()
        if (session) return false
        if (step.startsWith('what')) void resetScope('user')
        else await resetScope('user')

        return true
      }
      const page = (path: string): RouteRecord => ({
        path,
        component: () => path,
        middleware: async () => ((await gone('a middleware')) ? '/login' : undefined),
        loader: async () => ((await gone('a loader')) ? redirect('/login') : null),
      })
      const router = make({ routes: [page('/other'), page('/orders'), { path: '/login', component: () => 'login' }] })
      router.beforeEach(async ({ path }) => {
        if (path === '/login' || !((await gone('a guard')) || (await gone(steps[3]!)))) return true

        return '/login'
      })
      const { text } = put(router)
      await vi.waitFor(() => expect(text()).toBe('/other'))
      requests = 0
      session = false
      await router.push(to)
      await vi.waitFor(() => expect(text()).toBe('login'))
      await wait(20)
      expect(text()).toBe('login')
      expect(requests).toBe(1)
    })

    it('the host takes the app away before the reset is over: a navigation that waited for it does not run', async () => {
      let end!: () => void
      undo.push(registerReset(() => new Promise<void>((r) => (end = r))))
      const router = make()
      const guard = vi.fn(() => true as const)
      router.beforeEach(guard)
      const { text, leave } = put(router)
      await vi.waitFor(() => expect(text()).toBe('other'))
      guard.mockClear()
      let reset!: Promise<void>
      let nav!: Promise<unknown>
      batch(() => {
        reset = resetScope('user')
        nav = router.push('/login')
      })
      await wait(5)
      leave()
      end()
      await reset
      await expect(nav).resolves.toBe('superseded')
      await settle()
      expect(router.currentRoute().path).toBe('/other')
      expect(guard).not.toHaveBeenCalled()
    })
  })

  it('the last one that leaves destroys it, not the first', async () => {
    const router = make()
    const first = show(router)
    const second = show(router)
    await settle()
    first.leave()
    expect(router._destroyed).toBeFalsy()
    let user = 'ada'
    router.beforeEach((to) => (to.path !== '/login' && user === 'nobody' ? '/login' : true))
    user = 'nobody'
    await resetScope('user')
    await settle()
    expect(second.text()).toBe('login')
    second.leave()
    expect(router._destroyed).toBe(true)
  })

  /** A router made once, in a module, and shown only while somebody is signed in. */
  const behindLogin = () => {
    const who = { name: 'ada' }
    const answer = deferred<string>()
    const loads = vi.fn(async () => (who.name === 'ada, slow' ? answer.promise : `orders of ${who.name}`))
    const enter = vi.fn(() => true as const)
    const router = make({
      initialEntries: ['/orders'],
      routes: [
        { path: '/other', component: () => h('p', null, () => String(useMiddlewareData()().name)) },
        { path: '/orders', component: Data, loader: loads, beforeEnter: enter, middleware: (ctx) => void (ctx.data.name = who.name) },
      ],
    })

    return { who, answer, loads, enter, router }
  }

  it('none shows it: it is cleared all the same, and the next one loads its page for the next user', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    undo.push(() => warn.mockRestore())
    const { who, loads, enter, router } = behindLogin()
    const ada = show(router)
    await router.replace('/orders')
    expect(ada.text()).toBe('orders of ada')
    expect(router._committedMiddlewareData).toEqual({ name: 'ada' })
    ada.leave()
    await resetScope('user')
    await settle()
    expect(router._committedMiddlewareData).toEqual({})
    loads.mockClear()
    enter.mockClear()
    who.name = 'bob'
    const bob = show(router)
    expect(bob.text()).toBe('')
    await settle()
    expect(bob.text()).toBe('orders of bob')
    expect([loads.mock.calls.length, enter.mock.calls.length]).toEqual([1, 1])
  })

  it.each(['with a reset', 'with none'])('the guards of the app are asked for the next one too (%s)', async (how) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    undo.push(() => warn.mockRestore())
    const { router } = behindLogin()
    let refused = how === 'with none'
    router.beforeEach((to) => !(refused && to.path === '/orders'))
    const ada = show(router)
    await settle()
    expect(ada.text() === REFUSED).toBe(refused)
    ada.leave()
    if (how === 'with a reset') await resetScope('user')
    refused = true
    const bob = show(router)
    await settle()
    expect(bob.text()).toBe(REFUSED)
    await expect(router.push('/orders')).resolves.toBe('cancelled')
    await expect(router.push('/other')).resolves.toBe('committed')
  })

  it.each(['a prefetch', 'a navigation'])('none shows it, and %s is still in flight: its answer is kept nowhere', async (what) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    undo.push(() => warn.mockRestore())
    const { who, answer, router } = behindLogin()
    const ada = show(router)
    await router.replace('/other')
    who.name = 'ada, slow'
    ada.leave()
    const flight = what === 'a prefetch' ? prefetchLoaderData(router, '/orders') : router.push('/orders')
    await settle()
    await resetScope('user')
    answer.resolve('orders of ada')
    await flight
    await settle()
    expect([router._loaderCache.size, router._loaderData.size]).toEqual([0, 0])
    who.name = 'bob'
    const bob = show(router)
    await router.replace('/orders')
    expect(bob.text()).toBe('orders of bob')
  })

  it.each(['with a reset', 'with none'])('one that leaves during the first load, and comes back (%s)', async (how) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    undo.push(() => warn.mockRestore())
    const { enter, router } = behindLogin()
    enter.mockImplementationOnce(() => new Promise(() => {}) as never) // Never answers.
    const first = show(router)
    await settle()
    first.leave()
    if (how === 'with a reset') await resetScope('user')
    const again = show(router)
    await settle()
    expect(again.text()).toBe('orders of ada')
  })

  it.each(['while the reset runs', 'right after it'])('one that leaves and comes back %s gets the page, loaded once', async (when) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    undo.push(() => warn.mockRestore())
    const { who, loads, router } = behindLogin()
    const ada = show(router)
    await router.replace('/orders')
    loads.mockClear()
    who.name = 'bob'
    let bob!: ReturnType<typeof show>
    const swap = (): void => {
      ada.leave()
      bob = show(router)
    }
    if (when === 'while the reset runs') undo.push(registerReset(swap))
    await resetScope('user')
    if (when !== 'while the reset runs') swap()
    expect(bob.text()).toBe('')
    await settle()
    expect(bob.text()).toBe('orders of bob')
    expect(loads).toHaveBeenCalledOnce()
  })
})

describe('a page with middleware on the server', () => {
  const gated = (serverClient = true): RouterInstance =>
    make({
      initialEntries: ['/orders'],
      routes: routes().map((r) =>
        r.path === '/orders' ? { ...r, hasServerMiddleware: true, ...(serverClient ? { serverData: serverData() } : {}) } : r,
      ),
    })

  it('asks after a reset, also at the address the document was opened at', async () => {
    const asked = vi.fn(async (_url: string) => Response.json({ redirect: { to: '/login', status: 302 } }))
    vi.stubGlobal('fetch', asked)
    undo.push(() => vi.unstubAllGlobals())
    const page = show(gated())
    await settle()
    expect(page.text()).toBe('orders')
    expect(asked).not.toHaveBeenCalled()
    await resetScope('user')
    await settle()
    expect(asked).toHaveBeenCalledOnce()
    expect(asked.mock.calls[0]![0]).toContain('path=%2Forders')
    expect(page.text()).toBe('login')
  })

  it('without a client to ask with, the navigation fails and says what is missing', async () => {
    const router = gated(false)
    await router.replace('/other')
    await expect(router.push('/orders')).rejects.toThrow(/"\/orders" has .*middleware on the server \(hasServerMiddleware\).*serverData/)
    expect(router.currentRoute().path).toBe('/other')
  })
})

describe('a part of the page that comes while a reset runs', () => {
  it('waits for it', async () => {
    const more = signal(false)
    const built = vi.fn(() => 'late')
    const cleared = deferred()
    undo.push(registerReset(() => cleared.promise))
    const el = document.createElement('div')
    undo.push(mount(h('div', null, () => (more() ? h(UserScope, null, h(built, null)) : null)), el))
    const done = resetScope('user')
    more.set(true)
    await settle()
    expect(el.textContent).toBe('')
    cleared.resolve()
    await done
    expect(el.textContent).toBe('late')
  })
})
