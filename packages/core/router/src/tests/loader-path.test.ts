/**
 * `LoaderContext.path`: the page a loader runs for. In a browser the previous page is still on screen while a loader
 * runs, so the context is the only correct source. A layout has the same record and params on every page below it, so
 * a loader that reads the path must not be answered from another page's cache entry.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { RouterProvider, RouterView } from '../components'
import { createRouter, setActiveRouter } from '../router'
import { hydrateLoaderData, prefetchLoaderData, useLoaderData } from '../loader'
import { type LoaderKeys, queryReadKeys } from '../query-read-keys'
import { _lazyExportedSearch, defineSearch, lazySearch } from '../search'
import { runServerLoaders, preloadRoute } from '../server-loaders'
import type { LoaderContext, RouteRecord, RouterInstance } from '../types'

const Page = () => h('p', null)
const tick = () => new Promise<void>((r) => setTimeout(r, 1))

/** Node's process (the test runs in node under happy-dom): where an unhandled rejection surfaces. */
const proc = (globalThis as unknown as {
  process: { on(event: string, fn: () => void): void; off(event: string, fn: () => void): void }
}).process

afterEach(() => setActiveRouter(null))

/** A layout at `/` over /about and /de/about; its loader is `loader`. */
function tree(loader: NonNullable<RouteRecord['loader']>, extra: Partial<RouteRecord> = {}): RouteRecord[] {
  return [
    {
      path: '/',
      component: Page,
      loader,
      prefetchLoader: true,
      ...extra,
      children: [
        { path: '/start', component: Page },
        { path: '/about', component: Page },
        { path: '/de/about', component: Page },
      ],
    },
  ]
}

for (const [name, loaderKeys] of [
  ['the default keys', undefined],
  ['queryReadKeys()', queryReadKeys()],
] as const) {
  describe(`ctx.path with ${name}`, () => {
    const make = (routes: RouteRecord[], url = '/start') =>
      createRouter({ routes, url, ...(loaderKeys ? { loaderKeys } : {}) }) as unknown as RouterInstance

    test('is the target of the navigation, before and after an await', async () => {
      const seen: string[] = []
      const r = make(
        tree(async (ctx) => {
          const before = ctx.path
          await tick()
          seen.push(`${before} ${ctx.path} (on screen ${r.currentRoute().path})`)
        }),
      )
      await r.push('/de/about?q=1#top')
      expect(seen).toEqual(['/de/about /de/about (on screen /start)'])
    })

    test('a layout loader that reads it runs for each page, and each page gets its own data', async () => {
      const layout = vi.fn(async (ctx: LoaderContext) => `layout of ${ctx.path}`)
      const routes = tree(layout)
      const r = make(routes)
      const data = () => r._loaderData.get(routes[0]!)
      await r.push('/about')
      expect(data()).toBe('layout of /about')
      await r.push('/de/about')
      expect(data()).toBe('layout of /de/about')
      await r.push('/about')
      expect(data()).toBe('layout of /about')
      expect(layout, 'going back is a cache hit').toHaveBeenCalledTimes(2)
    })

    test('a layout loader that does not read it runs once', async () => {
      const layout = vi.fn(async () => 'same')
      const r = make(tree(layout))
      await r.push('/about')
      await r.push('/de/about')
      expect(layout).toHaveBeenCalledTimes(1)
    })

    test('two pages prefetched at once never share a run that read it, and do share one that did not', async () => {
      const reads = vi.fn(async (ctx: LoaderContext) => {
        await tick()
        return ctx.path
      })
      const ignores = vi.fn(async () => tick())
      for (const [loader, runs] of [[reads, 2], [ignores, 1]] as const) {
        const routes = tree(loader)
        const r = make(routes)
        await Promise.all([prefetchLoaderData(r, '/about'), prefetchLoaderData(r, '/de/about')])
        expect(loader).toHaveBeenCalledTimes(runs)
        await r.push('/de/about')
        if (loader === reads) expect(r._loaderData.get(routes[0]!)).toBe('/de/about')
        expect(loader).toHaveBeenCalledTimes(runs)
      }
    })

    test('a shared run that failed for one page does not fail the other', async () => {
      const r = make(
        tree(async (ctx) => {
          await tick()
          if (ctx.path === '/about') throw new Error('no such page')
        }),
      )
      const results = await Promise.allSettled([prefetchLoaderData(r, '/about'), prefetchLoaderData(r, '/de/about')])
      expect(results.map((x) => x.status)).toEqual(['rejected', 'fulfilled'])
    })

    test('a prefetch and the click after it share the run in which the path is read for the first time', async () => {
      let finish!: () => void
      const gate = new Promise<void>((r) => (finish = r))
      const layout = vi.fn(async (ctx: LoaderContext) => {
        const { path } = ctx
        await gate
        return `layout of ${path}`
      })
      const r = make(tree(layout))
      const calls = layout.mock.calls.length
      const prefetched = prefetchLoaderData(r, '/de/about')
      await tick()
      expect(layout.mock.calls.length - calls, 'the prefetch runs it').toBe(1)
      const clicked = r.push('/de/about')
      await tick()
      expect(layout.mock.calls.length - calls).toBe(1)
      finish()
      await Promise.all([prefetched, clicked])
      expect(layout.mock.calls.length - calls).toBe(1)
      expect((r as unknown as RouterInstance)._loaderInflight.size, 'nothing stays in flight').toBe(0)
    })

    test('two prefetches with different queries keep their runs when the path is read for the first time', async () => {
      let finish!: () => void
      const gate = new Promise<void>((r) => (finish = r))
      const layout = vi.fn(async (ctx: LoaderContext) => {
        const { path } = ctx
        await gate
        return `layout of ${path}`
      })
      const page = vi.fn(async () => gate)
      const routes = tree(layout)
      Object.assign(routes[0]!.children![2]!, { loader: page, prefetchLoader: true })
      const r = make(routes)
      const runs = () => [layout.mock.calls.length, page.mock.calls.length]
      const prefetched = [prefetchLoaderData(r, '/about?a=1'), prefetchLoaderData(r, '/de/about?a=2')]
      await tick()
      expect(runs()).toEqual([2, 1])
      const clicked = r.push('/de/about?a=2')
      await tick()
      expect(runs(), 'the click shares the runs of the second one').toEqual([2, 1])
      finish()
      await Promise.all([...prefetched, clicked])
      expect(runs()).toEqual([2, 1])
      expect(r._loaderData.get(routes[0]!)).toBe('layout of /de/about')
      expect(r._loaderInflight.size).toBe(0)
    })

    test('a layout and its page with one loader keep a run each when the path is read for the first time', async () => {
      let finish!: () => void
      const gate = new Promise<void>((r) => (finish = r))
      const loader = vi.fn(async (ctx: LoaderContext) => {
        const { path } = ctx
        await gate
        return path
      })
      const routes = tree(loader)
      Object.assign(routes[0]!.children![2]!, { loader, prefetchLoader: true })
      const r = make(routes)
      const prefetched = prefetchLoaderData(r, '/de/about')
      await tick()
      const clicked = r.push('/de/about')
      await tick()
      finish()
      await Promise.all([prefetched, clicked])
      expect(loader).toHaveBeenCalledTimes(2)
    })

    // Whoever joins a run that turns out to depend on its page gets a run of its own.
    test.each(
      ['one layout', 'two layouts with one loader'].flatMap((layouts) =>
        ['a navigation', 'a prefetch'].flatMap((second) => ['before', 'after'].map((asked) => [layouts, second, asked] as const)),
      ),
    )('%s: %s that joins a run %s it first reads the path gets the data of its own page', async (layouts, second, asked) => {
      let finish!: () => void
      const gate = new Promise<void>((r) => (finish = r))
      const loader = vi.fn(async (ctx: LoaderContext) => {
        if (asked === 'after') void ctx.path
        await gate
        return ctx.path
      })
      const layout = (...pages: string[]): RouteRecord => ({
        path: '/',
        component: Page,
        loader,
        prefetchLoader: true,
        children: pages.map((path) => ({ path, component: Page })),
      })
      const r = make([{ path: '/start', component: Page }, ...(layouts === 'one layout' ? [layout('/about', '/de/about')] : [layout('/about'), layout('/de/about')])])
      const data = () => r._loaderData.get(r.currentRoute().matched[0]!)
      const first = prefetchLoaderData(r, '/about')
      await tick()
      expect(loader).toHaveBeenCalledTimes(1)
      const joined = second === 'a navigation' ? r.push('/de/about') : prefetchLoaderData(r, '/de/about')
      await tick()
      finish()
      await Promise.all([first, joined])
      expect(loader).toHaveBeenCalledTimes(2)
      expect(r._loaderInflight.size).toBe(0)
      if (second === 'a navigation') expect(data()).toBe('/de/about')
      for (const page of ['/de/about', '/about']) {
        await r.push(page)
        expect(data()).toBe(page)
      }
      expect(loader, 'both pages are in the cache').toHaveBeenCalledTimes(2)
    })

    test.each(['a newer navigation', 'router.destroy()'])('a navigation that joined a run and was ended by %s starts none of its own', async (end) => {
      const unhandled = vi.fn()
      proc.on('unhandledRejection', unhandled)
      let finish!: () => void
      const gate = new Promise<void>((r) => (finish = r))
      const loader = vi.fn(async (ctx: LoaderContext) => {
        await gate
        return ctx.path
      })
      const r = make([{ path: '/other', component: Page }, ...tree(loader)], '/other')
      const first = prefetchLoaderData(r, '/about')
      await tick()
      const joined = r.push('/de/about')
      await tick()
      if (end === 'router.destroy()') r.destroy()
      else await r.push('/other?again')
      finish()
      await first
      expect([await joined, r.currentRoute().path]).toEqual(['superseded', '/other'])
      await tick()
      proc.off('unhandledRejection', unhandled)
      expect(loader).toHaveBeenCalledTimes(1)
      expect(r._loaderInflight.size).toBe(0)
      expect(unhandled).not.toHaveBeenCalled()
    })

    test('a loader that reads it only for some pages leaves nothing in flight, whichever run ends first', async () => {
      for (const order of [[0, 1], [1, 0]]) {
        const ends: (() => void)[] = []
        const r = make(
          tree(async (ctx) => {
            const mine = ends.length
            await new Promise<void>((done) => ends.push(done))
            // The first run never reads the path, the one after it does.
            return mine === 0 ? 'any page' : ctx.path
          }),
        )
        const old = new AbortController()
        const first = prefetchLoaderData(r, '/about')
        await tick()
        // The entry of an aborted run is replaced, so two runs of one key are alive at once.
        for (const run of r._loaderInflight.values()) run.signal = old.signal
        old.abort()
        const second = prefetchLoaderData(r, '/de/about')
        await tick()
        expect(ends).toHaveLength(2)
        for (const i of order) {
          ends[i]!()
          await tick()
        }
        await Promise.all([first, second])
        expect(r._loaderInflight.size, `ended ${order}`).toBe(0)
      }
    })

    test('a loaderKey shares a run between pages, also of a loader that is known to read the path', async () => {
      const loader = vi.fn(async (ctx: LoaderContext) => {
        await tick()

        return ctx.path
      })
      // `gcTime: 0`: nothing answers from the cache.
      const routes = tree(loader, { loaderKey: () => 'all', gcTime: 0 })
      const r = make([{ path: '/other', component: Page, loader }, ...routes])
      await r.push('/other')
      await Promise.all([prefetchLoaderData(r, '/about'), prefetchLoaderData(r, '/de/about')])
      expect(loader).toHaveBeenCalledTimes(2)
    })

    test('a loaderKey receives it and decides alone', async () => {
      const layout = vi.fn(async (ctx: LoaderContext) => ctx.path.startsWith('/de'))
      const r = make(tree(layout, { loaderKey: ({ path }) => (path.startsWith('/de') ? 'de' : 'en') }))
      await r.push('/about')
      await r.push('/de/about')
      await r.push('/about')
      expect(layout).toHaveBeenCalledTimes(2)
    })
  })
}

test('the server passes the path without the base, to a page render and to the data endpoint', async () => {
  const seen: string[] = []
  const routes: RouteRecord[] = [
    { path: '/de/about', component: Page, serverLoader: async (ctx) => void seen.push(ctx.path) },
  ]
  await preloadRoute(createRouter({ routes, mode: 'history', base: '/app', url: '/app/de/about?q=1' }), '/de/about?q=1')
  await runServerLoaders(createRouter({ routes, url: '/de/about?q=1' }), '/de/about?q=1')
  expect(seen).toEqual(['/de/about', '/de/about'])
})

describe('a route with a `search`', () => {
  const search = defineSearch((raw) => ({ page: Number(raw.page) || 1 }))
  type Ctx = LoaderContext<typeof search>
  type Loader = NonNullable<RouteRecord['loader']>
  const make = (routes: RouteRecord[], loaderKeys?: LoaderKeys) =>
    createRouter({ routes, url: '/start', ...(loaderKeys ? { loaderKeys } : {}) }) as unknown as RouterInstance
  const withSearch = (loader: (ctx: Ctx) => Promise<unknown>, extra: Partial<RouteRecord> = {}): RouteRecord[] =>
    tree(loader as unknown as Loader, { search, ...extra })

  test('its loader gets the path of its page next to the checked search: navigation, prefetch, server render, data endpoint', async () => {
    const seen: string[] = []
    const see = async (ctx: Ctx) => void seen.push(`${ctx.path} ${JSON.stringify(ctx.search)} ${Object.keys(ctx).sort()}`)
    const url = '/de/about?page=2&utm_source=mail'
    await make(withSearch(see)).push(url)
    await prefetchLoaderData(make(withSearch(see)), url)
    const server = tree(see as unknown as Loader, { search })
    await preloadRoute(createRouter({ routes: server, url }), url)
    await runServerLoaders(
      createRouter({ routes: [{ path: '/de/about', component: Page, search, serverLoader: see as unknown as Loader }], url }),
      url,
    )
    // `query` is there in development only: it throws, and names the `search`.
    expect(seen.filter((line) => line.startsWith('/de/about '))).toEqual(Array.from({ length: 4 }, () => '/de/about {"page":2} params,path,search,signal'))
  })

  for (const [name, loaderKeys] of [['the default keys', undefined], ['queryReadKeys()', queryReadKeys()]] as const) {
    test(`a layout loader that reads the path runs once for each page and search, with ${name}`, async () => {
      const layout = vi.fn(async (ctx: Ctx) => `${ctx.path} page ${ctx.search.page}`)
      const routes = withSearch(layout)
      const r = make(routes, loaderKeys)
      const data = () => r._loaderData.get(routes[0]!)
      const steps = ['/about', '/de/about', '/de/about?page=2', '/about', '/de/about?page=2&utm_source=mail', '/de/about?page=x']
      const shown = []
      for (const step of steps) {
        await r.push(step)
        shown.push(data())
      }
      expect(shown).toEqual(['/about page 1', '/de/about page 1', '/de/about page 2', '/about page 1', '/de/about page 2', '/de/about page 1'])
      expect(layout).toHaveBeenCalledTimes(3)
    })
  }

  test('a layout loader that does not read it runs once for each search', async () => {
    const layout = vi.fn(async (ctx: Ctx) => ctx.search.page)
    const r = make(withSearch(layout))
    for (const step of ['/about', '/de/about', '/about?utm_source=mail', '/about?page=2', '/de/about?page=2']) await r.push(step)
    expect(layout.mock.calls.map(([ctx]) => ctx.search.page)).toEqual([1, 2])
  })

  test('a prefetch and the click after it share the run in which the path is read for the first time', async () => {
    let finish!: () => void
    const gate = new Promise<void>((done) => (finish = done))
    const layout = vi.fn(async (ctx: Ctx) => {
      const { path } = ctx
      await gate

      return path
    })
    const routes = withSearch(layout)
    const r = make(routes)
    const prefetched = prefetchLoaderData(r, '/de/about?page=2')
    await tick()
    const clicked = r.push('/de/about?page=2&utm_source=mail')
    await tick()
    expect(layout).toHaveBeenCalledTimes(1)
    finish()
    await Promise.all([prefetched, clicked])
    expect(layout).toHaveBeenCalledTimes(1)
    expect(r._loaderData.get(routes[0]!)).toBe('/de/about')
    expect(r._loaderInflight.size, 'nothing stays in flight').toBe(0)
  })

  test('two pages prefetched at once never share a run that read the path', async () => {
    const reads = vi.fn(async (ctx: Ctx) => {
      await tick()

      return ctx.path
    })
    const routes = withSearch(reads)
    const r = make(routes)
    await Promise.all([prefetchLoaderData(r, '/about?page=2'), prefetchLoaderData(r, '/de/about?page=2')])
    await r.push('/de/about?page=2')
    expect(r._loaderData.get(routes[0]!)).toBe('/de/about')
    expect(reads).toHaveBeenCalledTimes(2)
  })

  test('a loaderKey gets the path and the checked search, and decides alone', async () => {
    const layout = vi.fn(async (ctx: Ctx) => `${ctx.path} ${ctx.search.page}`)
    const keyed: string[] = []
    const loaderKey: RouteRecord['loaderKey'] = (ctx) => {
      const key = `${ctx.path.startsWith('/de') ? 'de' : 'en'}:${(ctx.search as { page: number }).page}`
      keyed.push(`${key} of ${Object.keys(ctx).sort()}`)

      return key
    }
    const r = make(withSearch(layout, { loaderKey }))
    for (const step of ['/about', '/de/about', '/about?page=x', '/de/about?page=2']) await r.push(step)
    expect(layout.mock.calls.map(([ctx]) => `${ctx.path} ${ctx.search.page}`)).toEqual(['/about 1', '/de/about 1', '/de/about 2'])
    expect(new Set(keyed)).toEqual(new Set(['en:1', 'de:1', 'de:2'].map((key) => `${key} of params,path,search`)))
  })

  test('a lazy `search` that turns out to be none leaves the path in the context', async () => {
    const seen: unknown[] = []
    const none = _lazyExportedSearch(async () => ({}))
    const r = make(tree(async ({ path, query }) => void seen.push([path, { ...query }]), { search: none }))
    await r.push('/de/about?page=2')
    expect(seen.at(-1)).toEqual(['/de/about', { page: '2' }])
    const late = make(withSearch(async (ctx) => void seen.push([ctx.path, ctx.search]), { search: lazySearch(async () => search) }))
    await late.push('/de/about?page=2')
    expect(seen.at(-1)).toEqual(['/de/about', { page: 2 }])
  })
})

test('a layout whose loader reads the path stays mounted from page to page, and gets the data of each', async () => {
  const setups: string[] = []
  const routes = tree(async (ctx) => `layout of ${ctx.path}`)
  routes[0]!.component = () => {
    setups.push('layout')
    const data = useLoaderData<string>()

    return h('div', null, h('b', null, data), h(RouterView, null))
  }
  const router = createRouter({ routes, url: '/start' })
  await router.push('/about')
  const root = document.createElement('div')
  const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), root)
  expect(root.querySelector('b')?.textContent).toBe('layout of /about')
  await router.push('/de/about')
  expect(root.querySelector('b')?.textContent).toBe('layout of /de/about')
  expect(setups).toEqual(['layout'])
  unmount()
})

test('data from the server stays on a layout whose loader is found to read the path later', async () => {
  const layout = vi.fn(async (ctx: LoaderContext) => `layout of ${ctx.path}`)
  const routes = tree(layout)
  const r = createRouter({ routes, url: '/about' }) as unknown as RouterInstance
  expect(hydrateLoaderData(r, { '/': 'from the server' })).toBe(true)
  const key = r._loaderDataKeys.get(routes[0]!)
  await prefetchLoaderData(r, '/de/about')
  expect(layout).toHaveBeenCalledTimes(1)
  // The prefetched page has its own entry, and what is on screen stays.
  expect(r._loaderData.get(routes[0]!)).toBe('from the server')
  expect(key).toBe('/:{}')
  // From now on it is stored for its page.
  hydrateLoaderData(r, { '/': 'once more' })
  expect(r._loaderDataKeys.get(routes[0]!)).toBe('/:{}@/about')
})
