/**
 * `resetScope('user')` and the router: the page leaves, everything it loaded
 * for the user goes, and the URL is visited again with the guards deciding.
 */
import { h, onUnmount, UserScope } from '@pyreon/core'
import { batch, registerReset, resetScope, type Signal, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter, Link, prefetchLoaderData, RouterProvider, RouterView, routerTabs, useLoaderData } from '../index'
import type { RouteRecord, RouterInstance } from '../types'

let undo: (() => void)[] = []

afterEach(() => {
  for (const fn of undo) fn()
  undo = []
})

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

const settle = async (): Promise<void> => {
  for (let i = 0; i < 4; i++) await tick()
}

/** A promise and its resolver. */
function deferred<T>(): { promise: Promise<T>; resolve: (v: T) => void } {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })

  return { promise, resolve }
}

function app(who: { user: string | null }, extra: Partial<RouteRecord> = {}, path = '/orders') {
  const setups: string[] = []
  const Orders = () => {
    const data = useLoaderData<string>()
    setups.push(String(data()))

    return h('p', null, () => String(data()))
  }
  const router = createRouter({
    mode: 'memory',
    initialEntries: [path],
    routes: [
      { path: '/login', component: () => h('h1', null, 'Sign in') },
      { path: '/other', component: () => h('i', null, 'other') },
      { path: '/orders', component: Orders, loader: async () => `orders of ${who.user}`, ...extra },
    ],
  }) as unknown as RouterInstance
  router.beforeEach((to) => (to.path !== '/login' && who.user === null ? '/login' : true))
  const el = document.createElement('div')
  undo.push(mount(h(RouterProvider, { router: router as never }, h('nav', null, 'shell'), h(RouterView, null)), el))
  const page = (): string => el.textContent!.replace('shell', '')

  return { router, el, page, setups }
}

describe("resetScope('user') and the router", () => {
  it('takes the page off at once, forgets its data, and lets the guards decide about the URL', async () => {
    const who: { user: string | null } = { user: 'ada' }
    const { router, page } = app(who)
    await router.replace('/orders')
    expect(page()).toBe('orders of ada')

    who.user = null
    const done = resetScope('user')
    expect(page()).toBe('')
    expect([router._loaderData.size, router._loaderDataKeys.size, router._loaderCache.size]).toEqual([0, 0, 0])
    await done
    await settle()
    expect(page()).toBe('Sign in')
    expect(router.currentRoute().path).toBe('/login')
  })

  it('builds the page afresh for whoever is signed in then', async () => {
    const who = { user: 'ada' }
    const { router, page, setups } = app(who)
    await router.replace('/orders')
    who.user = 'bob'
    await resetScope('user')
    await settle()
    expect(page()).toBe('orders of bob')
    expect(setups).toEqual(['orders of ada', 'orders of bob'])
  })

  it('two calls that overlap (a double click) end on one page, loaded once', async () => {
    const who: { user: string | null } = { user: 'ada' }
    const loads: (string | null)[] = []
    const { router, page } = app(who, { loader: async () => `orders of ${loads.push(who.user) && who.user}` })
    await router.replace('/orders')
    loads.length = 0
    who.user = 'bob'
    await Promise.all([resetScope('user'), resetScope('user')])
    await settle()
    expect(page()).toBe('orders of bob')
    expect(loads).toEqual(['bob'])
  })

  it('a navigation the app starts right after the reset wins; the old URL is not visited again', async () => {
    const who: { user: string | null } = { user: 'ada' }
    const loads: (string | null)[] = []
    const { router, page } = app(who, {
      loader: async () => {
        loads.push(who.user)

        return 'orders'
      },
    })
    await router.replace('/orders')
    loads.length = 0
    router.beforeEach(async () => (await settle(), true)) // Still on its way when the reset would visit the old URL.
    await resetScope('user')
    await router.replace('/other')
    await settle()
    expect(page()).toBe('other')
    expect(loads).toEqual([])
  })

  it.each(['', ' in an event handler'])('a navigation the app does not wait to start%s: its guards and loaders run when all is cleared', async (how) => {
    const who: { user: string | null } = { user: 'ada' }
    const seen: (string | null)[] = []
    const { router, page } = app(who, {}, '/other')
    await router.replace('/other')
    undo.push(registerReset(() => {
      who.user = null
    }))
    router.beforeEach(() => void seen.push(who.user))
    let nav!: Promise<unknown>
    const signOut = (): void => {
      void resetScope('user')
      nav = router.push('/login')
    }
    if (how) batch(signOut)
    else signOut()
    await nav
    await settle()
    expect(seen).toEqual([null])
    expect(page()).toBe('Sign in')
    expect(router._blockers.size).toBe(0)
  })

  it('a navigation in flight never shows its page, and its late loader answer is kept nowhere', async () => {
    const who: { user: string | null } = { user: 'ada' }
    const slow = deferred<string>()
    const { router, page } = app(who, { loader: () => slow.promise }, '/other')
    await router.replace('/other')
    const nav = router.push('/orders')
    await tick()
    who.user = null
    await resetScope('user')
    slow.resolve('orders of ada')
    expect(await nav).not.toBe('committed')
    await settle()
    expect(page()).toBe('Sign in')
    expect(JSON.stringify([...router._loaderCache.keys()])).toBe('[]')
    expect(router._loaderData.size).toBe(0)
  })

  it('a prefetch that ends after the reset is kept nowhere either (stale-while-revalidate would show it)', async () => {
    const who = { user: 'ada' }
    const slow = deferred<string>()
    const loader = vi.fn((): Promise<string> => slow.promise)
    const { router, page } = app(who, { loader, prefetchLoader: true, staleWhileRevalidate: true }, '/other')
    await router.replace('/other')
    const prefetch = prefetchLoaderData(router, '/orders')
    await tick()
    expect(loader).toHaveBeenCalledOnce()
    who.user = 'bob'
    await resetScope('user')
    slow.resolve('orders of ada')
    await prefetch
    await settle()
    expect([router._loaderCache.size, router._loaderData.size]).toEqual([0, 0])
    loader.mockResolvedValue('orders of bob')
    await router.push('/orders')
    expect(page()).toBe('orders of bob')
  })

  it("the next user's links prefetch again", async () => {
    const who = { user: 'ada' }
    const loader = vi.fn(async () => who.user)
    const router = createRouter({
      mode: 'memory',
      initialEntries: ['/'],
      routes: [
        { path: '/', component: () => h(Link, { to: '/orders', prefetch: 'intent' } as never, 'orders') },
        { path: '/orders', component: () => null, loader, prefetchLoader: true },
      ],
    }) as unknown as RouterInstance
    const el = document.createElement('div')
    document.body.append(el)
    undo.push(mount(h(RouterProvider, { router: router as never }, h(RouterView, null)), el), () => el.remove())
    const hover = async (): Promise<void> => {
      el.querySelector('a')!.dispatchEvent(new MouseEvent('mouseenter'))
      await settle()
    }
    await settle()
    await hover()
    await hover()
    expect(loader).toHaveBeenCalledTimes(1)
    await resetScope('user')
    await settle()
    await hover()
    expect(loader).toHaveBeenCalledTimes(2)
  })

  it('pages of hidden tabs leave too', async () => {
    const left: string[] = []
    const name = signal('ada')
    const Page = (label: string) => () => {
      const who = name.peek()
      onUnmount(() => left.push(`${label} ${who}`))

      return h('p', null, `${label} ${who}`)
    }
    const router = createRouter({
      mode: 'memory',
      initialEntries: ['/feed'],
      routes: [
        { path: '/feed', component: Page('feed') },
        { path: '/me', component: Page('me') },
      ],
      tabs: routerTabs([
        { name: 'feed', root: '/feed' },
        { name: 'me', root: '/me' },
      ]),
    }) as unknown as RouterInstance
    const el = document.createElement('div')
    const tab = (n: string) => router.withTab(n, () => h(RouterView, null))
    undo.push(mount(h(RouterProvider, { router: router as never }, tab('feed'), tab('me')), el))
    await router.selectTab('me')
    expect(el.textContent).toBe('feed adame ada')
    name.set('bob')
    const done = resetScope('user')
    expect(el.textContent).toBe('')
    expect(left.sort()).toEqual(['feed ada', 'me ada'])
    await done
    await settle()
    // The tab that is open loads its page again, the other one when it is opened.
    expect(el.textContent).toBe('me bob')
    await router.selectTab('feed')
    expect(el.textContent).toBe('feed bobme bob')
  })

  it("'test' gives the page back without loading it, and a router that is destroyed stays empty", async () => {
    const who = { user: 'ada' }
    const { router } = app(who, {}, '/other')
    await router.replace('/other')
    const visit = vi.spyOn(router, '_visit')
    await resetScope('test')
    await settle()
    expect(visit).not.toHaveBeenCalled()
    expect(router._initialGate.peek()).toBe(false)
    router.destroy()
    await resetScope('user')
    await settle()
    expect(visit).not.toHaveBeenCalled()
    expect(router._initialGate.peek()).toBe(true)
  })

  it('a router destroyed while the reset runs is not visited', async () => {
    const { router } = app({ user: 'ada' }, {}, '/other')
    const visit = vi.spyOn(router, '_visit')
    undo.push(registerReset(() => router.destroy()))
    await resetScope('user')
    await settle()
    expect(visit).not.toHaveBeenCalled()
  })

  it('a router that a <RouterView> was handed, with no provider', async () => {
    const who = { user: 'ada' }
    const router = createRouter({
      mode: 'memory',
      initialEntries: ['/orders'],
      routes: [{ path: '/orders', component: () => h('p', null, useLoaderData<string>()), loader: async () => `orders of ${who.user}` }],
    })
    const el = document.createElement('div')
    undo.push(mount(h(RouterView, { router }), el))
    await router.replace('/orders')
    expect(el.textContent).toBe('orders of ada')
    who.user = 'bob'
    const done = resetScope('user')
    expect(el.textContent).toBe('')
    await done
    await settle()
    expect(el.textContent).toBe('orders of bob')
  })

  it.each([
    ['the page', 'user'],
    ['the header', 'user'],
    ['a guard', 'user'],
    ['the loader', 'user'],
    ['the page', 'test'],
  ] as const)('%s calls it once more while the page comes back (%s): what is there holds the state that is left', async (who, scope) => {
    let cart: Signal<number> | undefined
    const useCart = (): Signal<number> => (cart ??= signal(0))
    let clearings = 0
    undo.push(registerReset(() => {
      cart = undefined
      clearings++
    }))
    const again = (part: string): void => {
      if (part === who && clearings === 1) void resetScope('user')
    }
    const part = (name: string) => () => {
      const count = useCart()
      again(name)

      return h('p', null, () => `${name} ${count()} `)
    }
    const router = createRouter({
      mode: 'memory',
      routes: [{ path: '/', component: part('the page'), loader: async () => again('the loader') }],
    })
    router.beforeEach(() => {
      again('a guard')

      return true
    })
    const el = document.createElement('div')
    undo.push(mount(h(RouterProvider, { router }, h(RouterView, null), h(UserScope, null, h(part('the header'), null))), el))
    await settle()
    expect(el.textContent).toBe('the page 0 the header 0 ')
    await resetScope(scope)
    await settle()
    expect([el.textContent, clearings]).toEqual(['the page 0 the header 0 ', 2])
    useCart().set(3)
    expect(el.textContent).toBe('the page 3 the header 3 ')
  })

  it('a router that a second provider shows is cleared again', async () => {
    const who = { user: 'ada' }
    const { router } = app(who)
    router.destroy()
    const el = document.createElement('div')
    undo.push(mount(h(RouterProvider, { router: router as never }, h(RouterView, null)), el))
    await router.replace('/orders')
    who.user = 'bob'
    await resetScope('user')
    await settle()
    expect(el.textContent).toBe('orders of bob')
  })

  it('says so when a <UserScope> around the provider takes the listeners of the router along', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const router = createRouter({ mode: 'memory', routes: [{ path: '/', component: () => 'page' }] })
    const el = document.createElement('div')
    undo.push(mount(h(UserScope, null, () => h(RouterProvider, { router }, h(RouterView, null))), el), () => warn.mockRestore())
    await settle()
    expect(warn).not.toHaveBeenCalled()
    await resetScope('user')
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('a <UserScope> goes inside it, not around it'))
  })
})
