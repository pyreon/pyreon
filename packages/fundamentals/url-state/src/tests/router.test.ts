/**
 * Cells next to the real `@pyreon/router`, in every mode. A cell finds the
 * router by itself: the app registers nothing.
 */
import { h, onMount, onUnmount } from '@pyreon/core'
import { createRouter, defineSearch, lazySearch, type Router, RouterProvider, RouterView, setActiveRouter, useSearch } from '@pyreon/router'
import { getCurrentScope, setCurrentScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { UrlStateSignal } from '../index'
import { defineSearch as defineOwnSearch, useUrlState } from '../index'
import { searches } from './fixtures/json-searches'
import { ownScope, settle, tick } from './helpers'

type Options = Partial<Parameters<typeof createRouter>[0]>

const routes = [
  { path: '/', component: () => null },
  { path: '/products', component: () => null },
]

let stop: (() => void)[] = []

beforeEach(() => {
  history.replaceState(null, '', '/')
})

afterEach(() => {
  for (const fn of stop) fn()
  stop = []
  vi.restoreAllMocks()
})

ownScope()

/** A router as `<RouterProvider>` leaves it behind for code outside its tree. */
function start(options: Options): Router {
  const router = createRouter({ routes, ...options })
  setActiveRouter(router as never)
  stop.push(() => {
    setActiveRouter(null)
    router.destroy()
  })

  return router
}

describe('where the parameters live', () => {
  it('history mode: in the search, with the base and the fragment left alone', async () => {
    history.replaceState(null, '', '/app/products?sort=name#top')
    const router = start({ mode: 'history', base: '/app' })
    const page = useUrlState('page', 1)
    page.set(2)
    await settle()
    expect(location.pathname + location.search + location.hash).toBe('/app/products?sort=name&page=2#top')
    expect(router.currentRoute()).toMatchObject({ path: '/products', query: { sort: 'name', page: '2' } })
  })

  it('hash mode: in the fragment, next to the route', async () => {
    history.replaceState(null, '', '/host?page=9#/products?sort=name')
    const router = start({ mode: 'hash' })
    const page = useUrlState('page', 1)
    expect(page()).toBe(1)
    page.set(3)
    await settle()
    expect(location.hash).toBe('#/products?sort=name&page=3')
    expect(location.search).toBe('?page=9')
    expect(router.currentRoute().path).toBe('/products')
    page.reset()
    await settle()
    expect(location.hash).toBe('#/products?sort=name')
  })

  it('hash mode: an empty fragment is the root route', async () => {
    start({ mode: 'hash' })
    useUrlState('page', 1).set(2)
    await settle()
    expect(location.hash).toBe('#/?page=2')
  })

  it("memory mode: in the router, never in the page's address", async () => {
    history.replaceState(null, '', '/host?page=9#top')
    const router = start({ mode: 'memory', initialEntries: ['/products?page=2#reviews'] })
    const page = useUrlState('page', 1, { replace: false })
    expect(page()).toBe(2)
    page.set(4)
    await settle()
    expect(router.currentRoute()).toMatchObject({ path: '/products', query: { page: '4' }, hash: 'reviews' })
    expect(location.pathname + location.search + location.hash).toBe('/host?page=9#top')
    router.back()
    await settle()
    expect(page()).toBe(2)
  })
})

describe('a navigation reaches the cells', () => {
  it.each(['history', 'hash', 'memory'] as const)('%s mode: a push is seen, once, by every cell', async (mode) => {
    const router = start({ mode })
    const seen = vi.fn()
    const page = useUrlState('page', 1, { onChange: seen })
    const other = useUrlState('page', 1)
    await router.push('/products?page=2')
    expect(page()).toBe(2)
    expect(other()).toBe(2)
    expect(seen.mock.calls).toEqual([[2]])
    await router.push('/products?page=2&q=x')
    expect(seen).toHaveBeenCalledTimes(1)
  })

  it('a cell made before the router follows it, and brings along what was just written', async () => {
    const page = useUrlState('page', 1)
    const q = useUrlState('q', '')
    q.set('early')
    const router = start({ mode: 'history' })
    expect(q()).toBe('early')
    await settle()
    expect(router.currentRoute().query).toEqual({ q: 'early' })
    await router.push('/?page=7')
    expect(page()).toBe(7)
    expect(q()).toBe('')
  })

  it('a cell under a provider belongs to its router, not to the active one', async () => {
    history.replaceState(null, '', '/?page=5')
    const outer = createRouter({ routes, mode: 'history' })
    const inner = createRouter({ routes, mode: 'memory', initialEntries: ['/?page=8'] })
    const seen: Record<string, number> = {}
    const Show = (props: { name: string }) => {
      seen[props.name] = useUrlState('page', 1)()

      return null
    }
    const el = document.createElement('div')
    stop.push(
      mount(
        h(RouterProvider, { router: outer }, h(RouterProvider, { router: inner }, h(Show, { name: 'inner' })), h(Show, { name: 'outer' })),
        el,
      ),
    )
    expect(seen).toEqual({ inner: 8, outer: 5 })
  })
})

describe('one tick, one history entry', () => {
  it('writes of several cells go out as one navigation; Back and Forward restore all of them', async () => {
    history.replaceState(null, '', '/products')
    const router = start({ mode: 'memory', initialEntries: ['/products'] })
    const push = vi.spyOn(router, 'push')
    const q = useUrlState('q', '', { replace: false })
    const page = useUrlState('page', 1)
    const tags = useUrlState('tags', [] as string[], { arrayFormat: 'repeat' })
    q.set('a')
    page.set(3)
    tags.set(['x', 'y'])
    expect([q(), page(), tags()]).toEqual(['a', 3, ['x', 'y']])
    await settle()
    expect(push.mock.calls).toEqual([['/products?q=a&page=3&tags=x&tags=y', { scroll: false, viewTransition: false }]])
    router.back()
    await settle()
    expect([q(), page(), tags()]).toEqual(['', 1, []])
    router.forward()
    await settle()
    expect([q(), page(), tags()]).toEqual(['a', 3, ['x', 'y']])
  })

  it('a write while the router still works on the one before sends both along', async () => {
    let open: () => void = () => {}
    const slow = { path: '/slow', component: () => null, loader: () => new Promise<void>((resolve) => (open = resolve)) }
    const router = start({ mode: 'memory', routes: [slow], initialEntries: ['/slow'] })
    const q = useUrlState('q', '', { replace: false })
    const page = useUrlState('page', 1)
    q.set('a')
    await settle()
    expect(router.currentRoute().query).toEqual({})
    page.set(2)
    await settle()
    open()
    await settle()
    expect(router.currentRoute().query).toEqual({ q: 'a', page: '2' })
    expect([q(), page()]).toEqual(['a', 2])
    // The first asked for an entry, so there is one to go back to.
    router.back()
    await settle()
    open()
    await settle()
    expect([q(), page()]).toEqual(['', 1])
  })

  it('an older navigation that ends later does not take back what a newer one still brings', async () => {
    const loaded: (() => void)[] = []
    const slow = { path: '/slow', component: () => null, loader: () => new Promise<void>((resolve) => loaded.push(resolve)) }
    const router = start({ mode: 'memory', routes: [slow], initialEntries: ['/slow'] })
    const q = useUrlState('q', '')
    const page = useUrlState('page', 1)
    q.set('a')
    await settle()
    const older = loaded.splice(0)
    page.set(2)
    await settle()
    for (const end of older) end()
    await settle()
    expect(router.currentRoute().query).toEqual({})
    expect([q(), page()]).toEqual(['a', 2])
    for (const end of loaded) end()
    await settle()
    expect(router.currentRoute().query).toEqual({ q: 'a', page: '2' })
  })

  it('an edit that still waits for its delay outlives the end of the navigation before it', async () => {
    const router = start({ mode: 'history' })
    const page = useUrlState('page', 1)
    const q = useUrlState('q', '', { debounceMs: 500 }) // Long enough for `settle` on a slow machine.
    page.set(2)
    await tick() // On its way.
    q.set('typed')
    await settle()
    expect(router.currentRoute().query).toEqual({ page: '2' })
    expect(q()).toBe('typed')
    await vi.waitFor(() => expect(router.currentRoute().query).toEqual({ page: '2', q: 'typed' }), 5_000)
  })

  it('a value set back before the address followed leaves the address alone', async () => {
    const router = start({ mode: 'history' })
    const replace = vi.spyOn(router, 'replace')
    const page = useUrlState('page', 1)
    page.set(2)
    page.set(1)
    await settle()
    expect(replace).not.toHaveBeenCalled()
    expect(location.search).toBe('')
  })
})

describe('next to a navigation of the app', () => {
  it('a write and a push to another page in one tick: the page changes, the edit goes with the old one', async () => {
    const router = start({ mode: 'history' })
    const q = useUrlState('q', 'none')
    q.set('')
    void router.push('/products')
    await settle()
    expect(location.pathname + location.search).toBe('/products')
    expect(q()).toBe('none')
  })

  it('a write during a slow navigation waits for it, and is kept when the page stays', async () => {
    let open: () => void = () => {}
    const list = { path: '/', component: () => null, loader: async ({ query }: { query: Record<string, string> }) => query.tab && new Promise<void>((r) => (open = r)) }
    const router = start({ mode: 'history', routes: [list] })
    const q = useUrlState('q', '')
    const going = router.push('/?tab=2')
    q.set('typed')
    await settle()
    expect(location.search).toBe('')
    open()
    expect(await going).toBe('committed')
    await settle()
    open()
    await settle()
    expect(location.search).toBe('?tab=2&q=typed')
    expect(q()).toBe('typed')
  })

  it('does not wait for a navigation that was replaced, however long its loader runs', async () => {
    const never = { path: '/never', component: () => null, loader: () => new Promise<void>(() => {}) }
    const router = start({ mode: 'history', routes: [...routes, never] })
    void router.push('/never')
    await settle()
    await router.push('/products')
    const page = useUrlState('page', 1)
    page.set(2)
    await settle()
    expect(location.pathname + location.search).toBe('/products?page=2')
  })

  it('what a later navigation says about a parameter wins over a debounced edit of it', async () => {
    const router = start({ mode: 'history' })
    const q = useUrlState('q', '', { debounceMs: 5 })
    const page = useUrlState('page', 1, { debounceMs: 5 })
    q.set('typed')
    page.set(4)
    await router.push('/?q=link')
    expect([q(), page()]).toEqual(['link', 4])
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(location.search).toBe('?q=link&page=4')
  })

  it('a refused edit leaves the cell with what the address says', async () => {
    const router = start({ mode: 'history' })
    const seen = vi.fn()
    const page = useUrlState<number>('page', 1, { onChange: seen })
    router.beforeEach((to) => to.query.page === undefined)
    page.set(2)
    expect(page()).toBe(2)
    await settle()
    expect(page()).toBe(1)
    expect(seen.mock.calls).toEqual([[1]])
    expect(location.search).toBe('')
  })

  it('a navigation that throws is reported by the router, and the cell goes back', async () => {
    const onError = vi.fn(() => false as const)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const bad = { path: '/', component: () => null, loader: async ({ query }: { query: Record<string, string> }) => { if (query.page) throw new Error('down') } }
    start({ mode: 'history', routes: [bad], onError })
    const page = useUrlState('page', 1)
    page.set(2)
    await settle()
    expect(page()).toBe(1)
    expect(onError).toHaveBeenCalled()
  })

  it.each(['the guard throws', 'the navigation rejects'])('%s: reported once, by the router, and the cell goes back', async (how) => {
    const onError = vi.fn(() => false as const)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const router = start({ mode: 'history', onError })
    if (how === 'the guard throws') {
      router.beforeEach((to) => {
        if (to.query.page) throw new Error('no answer')
      })
    } else vi.spyOn(router, 'replace').mockRejectedValue(new Error('no answer'))
    const page = useUrlState('page', 1)
    page.set(2)
    await settle()
    expect(page()).toBe(1)
    expect(onError).toHaveBeenCalledTimes(1)
  })
})

describe('a page that shows its cells (#4814)', () => {
  it.each(['history', 'memory'] as const)('stays mounted through a write (%s mode)', async (mode) => {
    history.replaceState(null, '', '/search')
    const counts = { mounts: 0, unmounts: 0 }
    let q!: UrlStateSignal<string>
    let shown!: () => object
    const search = defineSearch((raw) => ({ q: raw.q ?? '' }))
    const SearchPage = () => {
      q = useUrlState(search).q
      shown = useSearch<typeof search>()
      onMount(() => void counts.mounts++)
      onUnmount(() => void counts.unmounts++)

      return h('input', { id: 'search' })
    }
    const router = createRouter({
      mode,
      routes: [{ path: '/search', component: SearchPage, search }],
      ...(mode === 'memory' ? { initialEntries: ['/search'] } : {}),
    })
    const el = document.createElement('div')
    stop.push(mount(h(RouterProvider, { router }, h(RouterView, null)), el))
    await settle()
    const input = el.querySelector('#search')
    for (const value of ['p', 'py', 'pyr']) {
      q.set(value)
      await settle()
    }
    expect(shown()).toEqual({ q: 'pyr' })
    expect(q()).toBe('pyr')
    expect(counts).toEqual({ mounts: 1, unmounts: 0 })
    expect(el.querySelector('#search')).toBe(input)
  })
})

it('without a router: a path that starts with two slashes stays a path of this host', async () => {
  history.replaceState(null, '', `${location.origin}//evil.example/x`)
  useUrlState('page', 1).set(2)
  await tick()
  expect(location.href).toBe(`${location.origin}//evil.example/x?page=2`)
})

it('a cell and the route read the same of an odd address: a repeated, an unnamed, an encoded parameter', () => {
  const search = defineSearch((raw) => ({ q: raw.q ?? '', all: Object.keys(raw).sort().join() }))
  const router = start({ mode: 'history', url: '/products?q=a%20b&q=c&=x&__proto__=y&flag&%71=d', routes: [{ path: '/products', component: () => null, search }] })
  const cells = useUrlState(search)
  expect({ q: cells.q(), all: cells.all() }).toEqual(router.currentRoute().search)
  expect(cells.q()).toBe('a b')
})

it('the `search` of a route written by hand gives its cells, typed', async () => {
  const search = defineSearch((raw: Record<string, string>) => ({ q: raw.q ?? '', page: Number(raw.page ?? 1) }))
  const router = start({ mode: 'history', url: '/products?q=tea&page=3', routes: [{ path: '/products', component: () => null, search }] })
  const { q, page } = useUrlState(search, { resets: 'page' })
  expectTypeOf(page()).toEqualTypeOf<number>()
  expect([q(), page()]).toEqual(['tea', 3])
  q.set('cup')
  await settle()
  expect(router.currentRoute().search).toEqual({ q: 'cup', page: 1 })
})

it('a route takes only what the `defineSearch` of the router made, and says so in development', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  const search = defineOwnSearch((raw) => ({ page: Number(raw.page ?? 1) }))
  // @ts-expect-error -- what `defineSearch` of this package makes has nothing for a route
  start({ routes: [{ path: '/products', component: () => null, search }] })
  expect(String(error.mock.calls[0]?.[0])).toContain('Write `search: defineSearch(schema)`, with `defineSearch` from "@pyreon/router"')

  // The one of the router takes it over.
  const both = defineSearch(search)
  start({ mode: 'history', url: '/products?page=3', routes: [{ path: '/products', component: () => null, search: both }] })
  const { page } = useUrlState(both)
  expectTypeOf(page()).toEqualTypeOf<number>()
  expect(page()).toBe(3)
})

it('a search that is loaded with its page gives the cells of that page', async () => {
  const search = lazySearch(async () => defineSearch((raw: Record<string, string>) => ({ page: Number(raw.page ?? 1) })))
  const router = start({ mode: 'history', url: '/', routes: [{ path: '/', component: () => null }, { path: '/products', component: () => null, search }] })
  await router.push('/products?page=3')
  const { page } = useUrlState(search)
  expect(page()).toBe(3)
  page.set(4)
  await settle()
  expect(router.currentRoute().search).toEqual({ page: 4 })
})

describe.each(Object.entries(searches))('a transform that throws, %s', (_, schema) => {
  const search = defineSearch(schema)
  const loader = vi.fn(({ search: read }: { search: unknown }) => read)
  const open = (path: string) => {
    history.replaceState(null, '', path)
    loader.mockClear()

    return start({
      mode: 'history',
      routes: [
        { path: '/', component: () => null },
        { path: '/list', component: () => null, search, loader: loader as never },
      ],
    })
  }

  it('is the default for a page opened in the browser, and for a cell', async () => {
    const router = open('/list?filter=abc')
    expect(router.currentRoute().search).toEqual({ filter: {} })
    expect(useUrlState(search).filter()).toEqual({})
    await settle()
  })

  it('is the default for a navigation, and for its loader', async () => {
    const router = open('/')
    const { filter } = useUrlState(search)
    await router.push('/list?filter=[1]')
    expect(filter()).toEqual([1])
    await router.push('/list?filter=abc')
    expect(filter()).toEqual({})
    expect(loader.mock.calls.map(([ctx]) => ctx.search)).toEqual([{ filter: [1] }, { filter: {} }])
  })
})

describe('which router a cell uses', () => {
  /** Run `fn` as code of a module: outside of every component. */
  function inModule<T>(fn: () => T): T {
    const scope = getCurrentScope()
    setCurrentScope(null)
    try {
      return fn()
    } finally {
      setCurrentScope(scope)
    }
  }

  it('one made in a component keeps the router it found; one made in a module goes with the active one', async () => {
    const first = start({ mode: 'history', url: '/products?page=1' })
    const own = useUrlState('page', 0)
    const shared = inModule(() => useUrlState('page', 0))
    expect([own(), shared()]).toEqual([1, 1])

    const second = start({ mode: 'history', url: '/products?page=2' })
    expect([own(), shared()]).toEqual([1, 2])

    await first.push('/products?page=3')
    await second.push('/products?page=4')
    expect([own(), shared()]).toEqual([3, 4])
  })

  it('what an edit resets moves along with it', async () => {
    history.replaceState(null, '', '/products?page=3')
    const { q, page } = inModule(() => useUrlState({ q: '', page: 1 }, { resets: 'page' }))
    q.set('tea')
    const router = start({ mode: 'history' })
    expect([q(), page()]).toEqual(['tea', 1])
    await settle()
    expect(router.currentRoute().query).toEqual({ q: 'tea' })
  })

  it('one made before there is a router moves to it, with what was written meanwhile', async () => {
    const early = useUrlState('page', 0)
    early.set(5)
    const router = start({ mode: 'history', url: '/products' })
    expect(early()).toBe(5)
    await settle()
    expect(router.currentRoute().query).toEqual({ page: '5' })
  })
})
