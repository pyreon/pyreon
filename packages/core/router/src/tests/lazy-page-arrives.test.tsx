/**
 * A lazy page and its data arrive together (#5540): a navigation starts the code of
 * its pages beside their loaders and commits when both are there. Until then the old
 * page stays, `useTransition()` is true and `push()` waits. A code that does not load
 * is a failure of that navigation, as the one of a loader is.
 */
import { type ComponentFn, h, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { createRouter, lazy, notFound, redirect, RouterProvider, RouterView, routerTabs, useLoaderData, useTransition } from '../index'
import { setActiveRouter } from '../router'
import type { RouteRecord, Router, RouterInstance, RouterOptions } from '../types'

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))
/** After this long the last retry of a load has failed (0.5, 1 and 2 s). */
const ALL_RETRIES = 3500

const heading =
  (name: string): ComponentFn =>
  () =>
    h('h1', null, name)

/** Something that loads when the test says so. */
function pending<T>() {
  const { promise, resolve, reject } = Promise.withResolvers<T>()
  const load = vi.fn(() => promise)

  return { load, resolve, reject }
}

const pageCode = () => pending<{ default: ComponentFn }>()

let router: Router
let view: HTMLElement
let isBusy: () => boolean
let unmount: () => void

function start(routes: RouteRecord[], options: Partial<RouterOptions> = {}): void {
  router = createRouter({ mode: 'history', routes: [{ path: '/', component: heading('Home') }, ...routes], ...options })
  view = document.body.appendChild(document.createElement('div'))
  const App = (): VNodeChild => {
    isBusy = useTransition()

    return h(RouterView, null)
  }
  unmount = mount(h(RouterProvider, { router }, h(App, null)), view)
}

const now = () => ({ shows: view.textContent, address: window.location.pathname, busy: isBusy() })

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  unmount()
  router.destroy()
  setActiveRouter(null)
  document.body.innerHTML = ''
  document.title = ''
  sessionStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('the first visit to a lazy page', () => {
  it('asks for code and data at once, and shows the page when both are there', async () => {
    const code = pageCode()
    const data = pending<string>()
    start([{ path: '/book', component: lazy(code.load), loader: data.load, meta: { title: 'Book' } }])
    let result: unknown
    const pushed = router.push('/book').then((r) => {
      result = r
    })
    await tick()
    expect([code.load, data.load].map((f) => f.mock.calls.length)).toEqual([1, 1])

    data.resolve('data')
    await tick()
    expect(now()).toEqual({ shows: 'Home', address: '/', busy: true })
    expect([document.title, result]).toEqual(['', undefined])

    code.resolve({ default: heading('Book') })
    await pushed
    expect(now()).toEqual({ shows: 'Book', address: '/book', busy: false })
    expect([document.title, result]).toEqual(['Book', 'committed'])
  })

  it('waits for the data when the code is faster, and for the code alone without a loader', async () => {
    const data = pending<string>()
    start([
      { path: '/book', component: lazy(async () => heading('Book')), loader: data.load },
      { path: '/plain', component: lazy(async () => heading('Plain')) },
    ])
    const pushed = router.push('/book')
    await tick()
    expect(now()).toEqual({ shows: 'Home', address: '/', busy: true })
    data.resolve('data')
    await pushed
    expect(view.textContent).toBe('Book')

    await router.push('/plain')
    expect(view.textContent).toBe('Plain')
  })

  it('loads a lazy layout and its lazy page side by side, once each', async () => {
    const layout = pageCode()
    const page = pageCode()
    start([{ path: '/shop', component: lazy(layout.load), children: [{ path: 'cart', component: lazy(page.load) }, { path: 'pay', component: heading('Pay') }] }])
    const pushed = router.push('/shop/cart')
    await tick()
    expect([layout.load, page.load].map((f) => f.mock.calls.length)).toEqual([1, 1])

    page.resolve({ default: heading('Cart') })
    await tick()
    expect(view.textContent).toBe('Home')
    layout.resolve({ default: () => h('section', null, 'Shop ', h(RouterView, null)) })
    await pushed
    expect(view.textContent).toBe('Shop Cart')

    await router.push('/shop/pay')
    await router.push('/shop/cart')
    expect(view.textContent).toBe('Shop Cart')
    expect([layout.load, page.load].map((f) => f.mock.calls.length)).toEqual([1, 1])
  })

  it('is loaded below a route without a component, after its guard', async () => {
    let isSignedIn = false
    const code = vi.fn(async () => ({ default: heading('Users') }))
    const group = { path: '/admin', beforeEnter: () => isSignedIn, children: [{ path: 'users', component: lazy(code) }] }
    start([])
    router.destroy()
    router = createRouter({ mode: 'history', routes: [{ path: '/', component: heading('Home') }, group as unknown as RouteRecord] })
    expect([await router.push('/admin/users'), code.mock.calls.length]).toEqual(['cancelled', 0])
    isSignedIn = true
    expect([await router.push('/admin/users'), code.mock.calls.length]).toEqual(['committed', 1])
  })

  it('shows its `loading` component as soon as the data is there', async () => {
    const code = pageCode()
    const data = pending<string>()
    start([{ path: '/book', component: lazy(code.load, { loading: heading('Loading') }), loader: data.load }])
    const pushed = router.push('/book')
    await tick()
    expect([code.load.mock.calls.length, view.textContent]).toEqual([1, 'Home'])

    data.resolve('data')
    await pushed
    expect(now()).toEqual({ shows: 'Loading', address: '/book', busy: false })
    code.resolve({ default: heading('Book') })
    await tick()
    expect([code.load.mock.calls.length, view.textContent]).toEqual([1, 'Book'])
  })
})

describe('no code is loaded for a page that is not shown', () => {
  it.each<[string, Partial<RouteRecord>]>([
    ['a guard that refuses', { beforeEnter: () => false }],
    ['a guard that sends elsewhere', { beforeEnter: () => '/login' }],
    ['a redirect of the route', { redirect: '/login' }],
    ['middleware that sends elsewhere', { middleware: () => '/login' }],
  ])('%s', async (_name, step) => {
    const code = pageCode()
    start([{ path: '/book', component: lazy(code.load), ...step }, { path: '/login', component: heading('Login') }])
    await router.push('/book')
    await tick()
    expect(code.load).not.toHaveBeenCalled()
  })
})

describe('a navigation that ends before the code is there', () => {
  it('is overtaken: the other page comes at once, and the code is kept for later', async () => {
    const code = pageCode()
    start([{ path: '/book', component: lazy(code.load) }, { path: '/news', component: heading('News') }])
    const pushed = router.push('/book')
    await tick()
    await router.push('/news')
    expect(now()).toEqual({ shows: 'News', address: '/news', busy: false })
    expect(await pushed).toBe('superseded')

    code.resolve({ default: heading('Book') })
    await tick()
    expect(view.textContent).toBe('News')
    await router.push('/book')
    expect([view.textContent, code.load.mock.calls.length]).toEqual(['Book', 1])
  })

  it('is overtaken by one whose guard still thinks: the failed code tells nobody', async () => {
    vi.useFakeTimers()
    const onError = vi.fn()
    const guard = pending<boolean>()
    start([{ path: '/book', component: lazy(() => Promise.reject(new Error('no code'))) }, { path: '/news', component: heading('News'), beforeEnter: guard.load }], { onError })
    const pushed = router.push('/book')
    await vi.advanceTimersByTimeAsync(10)
    const next = router.push('/news')
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect(await pushed).toBe('superseded')
    expect(onError).not.toHaveBeenCalled()
    guard.resolve(true)
    await next
    expect(view.textContent).toBe('News')
  })

  it.each<[string, () => never, string]>([
    ['a redirect', () => redirect('/login'), 'Login'],
    ['a not-found page', () => notFound(), 'Not found'],
  ])('%s from the loader does not wait, and a code that fails later tells nobody', async (_name, answer, shows) => {
    vi.useFakeTimers()
    const onError = vi.fn()
    const routes: RouteRecord[] = [
      { path: '/book', component: lazy(() => Promise.reject(new Error('no code'))), loader: async () => answer() },
      { path: '/login', component: heading('Login') },
    ]
    start([{ path: '/', component: () => h(RouterView, null), notFoundComponent: heading('Not found'), children: routes }], { onError })
    await router.push('/book')
    expect(view.textContent).toBe(shows)
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect([view.textContent, onError.mock.calls.length]).toEqual([shows, 0])
  })
})

describe('Back and Forward', () => {
  const back = (path: string): void => {
    window.history.replaceState(null, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }

  it('keep the page until the code of the other one is there', async () => {
    const code = pageCode()
    start([{ path: '/book', component: lazy(code.load) }])
    back('/book')
    await tick()
    expect([view.textContent, isBusy()]).toEqual(['Home', true])
    code.resolve({ default: heading('Book') })
    await tick()
    expect(now()).toEqual({ shows: 'Book', address: '/book', busy: false })
    back('/')
    await tick()
    expect(view.textContent).toBe('Home')
  })

  it('go back to the page on screen when `onError` keeps it', async () => {
    vi.useFakeTimers()
    start([{ path: '/book', component: lazy(() => Promise.reject(new Error('no code'))) }], { onError: () => false })
    back('/book')
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect(now()).toEqual({ shows: 'Home', address: '/', busy: false })
  })
})

describe('the code does not load', () => {
  const Failed = ((props: { error: Error; reset: () => void }) =>
    h('button', { onClick: () => props.reset() }, () => `Failed: ${props.error.message}`)) as ComponentFn
  /** A page whose code fails until `isBack`. */
  const flaky = () => {
    const state = { isBack: false }
    const load = vi.fn(async () => {
      if (!state.isBack) throw new Error('no code')

      return heading('Book')
    })

    return { state, load }
  }

  it('is a failure of the navigation: told once, shown at the new address, tried again on the next visit', async () => {
    vi.useFakeTimers()
    const onError = vi.fn()
    const { state, load } = flaky()
    start([{ path: '/book', component: lazy(load) }], { onError })
    const pushed = router.push('/book')
    await vi.advanceTimersByTimeAsync(ALL_RETRIES - 10)
    expect(now()).toEqual({ shows: 'Home', address: '/', busy: true })
    await vi.advanceTimersByTimeAsync(10)
    expect(await pushed).toBe('committed')
    expect(window.location.pathname).toBe('/book')
    expect(view.querySelector('[role="alert"]')?.textContent).toContain('could not be loaded')
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'no code' }), expect.objectContaining({ path: '/book' }))
    expect(load).toHaveBeenCalledTimes(4)

    await router.push('/')
    state.isBack = true
    await router.push('/book')
    expect(view.textContent).toBe('Book')
  })

  it('shows the nearest `errorComponent`, whose `reset` loads it again in place', async () => {
    vi.useFakeTimers()
    const { state, load } = flaky()
    const Layout = () => h('section', null, 'Shop ', h(RouterView, null))
    start([{ path: '/shop', component: Layout, errorComponent: Failed, children: [{ path: 'book', component: lazy(load) }] }])
    void router.push('/shop/book')
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect(view.textContent).toBe('Shop Failed: no code')

    view.querySelector('button')!.click()
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect(view.textContent).toBe('Shop Failed: no code')
    state.isBack = true
    view.querySelector('button')!.click()
    await vi.advanceTimersByTimeAsync(0)
    expect(view.textContent).toBe('Shop Book')
  })

  it('shows the `error` of `lazy()` first, also after its `loading`', async () => {
    vi.useFakeTimers()
    const { state, load } = flaky()
    start([{ path: '/book', component: lazy(load, { loading: heading('Loading'), error: Failed }), errorComponent: heading('Page error') }])
    await router.push('/book')
    expect(view.textContent).toBe('Loading')
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect(view.textContent).toBe('Failed: no code')

    // It shows again that it loads, not the old error.
    await router.push('/')
    state.isBack = true
    await router.push('/book')
    expect(view.textContent).toBe('Loading')
    await vi.advanceTimersByTimeAsync(0)
    expect(view.textContent).toBe('Book')
  })

  it('tells `onError` once when `loading` is on screen', async () => {
    vi.useFakeTimers()
    const onError = vi.fn()
    start([{ path: '/book', component: lazy(flaky().load, { loading: heading('Loading') }) }], { onError })
    await router.push('/book')
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect(onError).toHaveBeenCalledTimes(1)
  })

  it('stays on the old page when `onError` returns `false`', async () => {
    vi.useFakeTimers()
    const { state, load } = flaky()
    start([{ path: '/book', component: lazy(load) }], { onError: () => false })
    const pushed = router.push('/book')
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect(await pushed).toBe('cancelled')
    expect(now()).toEqual({ shows: 'Home', address: '/', busy: false })
    state.isBack = true
    await router.push('/book')
    expect(view.textContent).toBe('Book')
  })

  it('goes to the console when nobody listens', async () => {
    vi.useFakeTimers()
    start([{ path: '/book', component: lazy(flaky().load) }])
    void router.push('/book')
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect(console.error).toHaveBeenCalledTimes(1)
  })

  it('loads the address as a document when the code is gone after a deploy', async () => {
    vi.useFakeTimers()
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {})
    const onError = vi.fn()
    start([{ path: '/book', component: lazy(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module: /assets/book-1.js'))) }], { onError })
    void router.push('/book?tag=a')
    await vi.advanceTimersByTimeAsync(ALL_RETRIES)
    expect(assign.mock.calls).toEqual([[`${window.location.origin}/book?tag=a`]])
    expect([view.textContent, onError.mock.calls.length, reload.mock.calls.length]).toEqual(['Home', 0, 0])
  })
})

it('a layout both pages share keeps its own data until the lazy one is there', async () => {
  const code = pageCode()
  const Shop: ComponentFn = () => {
    const data = useLoaderData<string>()

    return h('section', null, () => data(), ' ', h(RouterView, null))
  }
  start([
    {
      path: '/shop/:id',
      component: Shop,
      loader: async ({ params }) => `Shop ${params['id']}`,
      children: [
        { path: 'info', component: heading('Info') },
        { path: 'cart', component: lazy(code.load) },
      ],
    },
  ])
  await router.push('/shop/1/info')
  expect(view.textContent).toBe('Shop 1 Info')

  const pushed = router.push('/shop/2/cart')
  await tick()
  // A refresh of any data wakes every view.
  const { _loadingSignal } = router as RouterInstance
  _loadingSignal.update((n) => n + 1)
  _loadingSignal.update((n) => n - 1)
  expect(now()).toEqual({ shows: 'Shop 1 Info', address: '/shop/1/info', busy: true })

  code.resolve({ default: heading('Cart') })
  await pushed
  expect(view.textContent).toBe('Shop 2 Cart')
})

it('a hidden tab keeps its page while a lazy one arrives in the other', async () => {
  const code = pageCode()
  start([{ path: '/feed', component: heading('Feed') }, { path: '/me', component: lazy(code.load) }], {
    tabs: routerTabs([
      { name: 'feed', root: '/feed' },
      { name: 'me', root: '/me' },
    ]),
  })
  await router.push('/feed')
  const switched = router.selectTab('me')
  await tick()
  expect([view.textContent, router.activeTab()]).toEqual(['Feed', 'feed'])
  code.resolve({ default: heading('Me') })
  await switched
  expect([view.textContent, router.activeTab()]).toEqual(['Me', 'me'])
})

it('the first page of a server answer is there at once, with one load', async () => {
  window.history.replaceState(null, '', '/book')
  const load = vi.fn(async () => heading('Book'))
  const first = createRouter({ mode: 'history', routes: [{ path: '/book', component: lazy(load, { loading: heading('Loading') }) }] }) as RouterInstance
  await first.preloadComponents('/book')
  const el = document.body.appendChild(document.createElement('div'))
  const stop = mount(h(RouterProvider, { router: first }, h(RouterView, null)), el)
  expect([el.textContent, load.mock.calls.length]).toEqual(['Book', 1])
  stop()
  first.destroy()
})
