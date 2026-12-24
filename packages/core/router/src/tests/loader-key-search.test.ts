// The default loader cache key covers the query parameters the loader READ
// (#5089). It used to be `path + params` only, so a query-only navigation
// (`?page=1` → `?page=2`) was served page 1's data for the loader's `gcTime`.
// Keying on the whole search instead (the first fix) re-ran every LAYOUT
// loader on every search keystroke and, with validated values serialised,
// collided `Set`/`Map` values. So each loader receives a query that records
// what it reads; the entry is keyed on those parameters' raw values. A loader
// that reads nothing is never re-run by the query, `utm_*` noise busts nothing,
// and raw strings cannot collide. An explicit `loaderKey` still decides alone.
// The page stays mounted across a query-only navigation (#4814).
import { h, onMount } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { hydrateLoaderData, prefetchLoaderData, serializeLoaderData } from '../loader'
import { defineSearch, queryReadKeys, RouterProvider, RouterView, useLoaderData } from '../index'
import { createRouter, setActiveRouter } from '../router'
import type { LoaderContext, RouteRecord, Router, RouterInstance } from '../types'

const settle = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

let router: Router | null = null

afterEach(() => {
  router?.destroy()
  router = null
  setActiveRouter(null)
  document.body.innerHTML = ''
})

interface Probe {
  runs: string[]
  mounts: number
  shown: string[]
}

/** A `/list` page whose loader reads `query.page`; the page records what it shows. */
function listRoute(probe: Probe, extra: Partial<RouteRecord> = {}): RouteRecord {
  const Page = () => {
    const data = useLoaderData<{ page: string }>()
    onMount(() => {
      probe.mounts++
    })
    effect(() => {
      probe.shown.push(data().page)
    })

    return h('p', null, () => data().page)
  }

  return {
    path: '/list',
    component: Page,
    loader: async ({ query }) => {
      const page = query.page ?? '1'
      probe.runs.push(page)
      return { page }
    },
    ...extra,
  }
}

const home: RouteRecord = { path: '/', component: () => h('p', null, 'home') }

function start(routes: RouteRecord[], url: string, maxCacheSize?: number): HTMLElement {
  window.history.replaceState(null, '', url)
  router = createRouter({ mode: 'history', routes, loaderKeys: queryReadKeys(), ...(maxCacheSize ? { maxCacheSize } : {}) })
  const el = document.createElement('div')
  document.body.appendChild(el)
  mount(h(RouterProvider, { router }, h(RouterView, null)), el)

  return el
}

const cache = (): RouterInstance['_loaderCache'] => (router as RouterInstance)._loaderCache

/** The cache keys as the app sees them, through `invalidateLoader`. */
function appKeys(): string[] {
  const keys: string[] = []
  router!.invalidateLoader((key) => {
    keys.push(key)

    return false
  })

  return keys
}

describe('the default loader key is the query parameters the loader read', () => {
  it('a query-only navigation that changes a READ parameter runs the loader and shows its data', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    const el = start([home, listRoute(probe)], '/')
    await router!.push('/list?page=1')
    await settle()
    await router!.push('/list?page=2')
    await settle()

    expect(probe.runs).toEqual(['1', '2'])
    expect(probe.shown.at(-1)).toBe('2')
    expect(el.querySelector('p')?.textContent).toBe('2')
    // Same record + params: kept mounted, the data arrived in place (#4814).
    expect(probe.mounts).toBe(1)

    // Back to page 1 within gcTime: served from the cache, no third run.
    await router!.push('/list?page=1')
    await settle()
    expect(probe.runs).toEqual(['1', '2'])
    expect(probe.shown.at(-1)).toBe('1')
  })

  it('a parameter the loader never read (utm_*) does not refetch, in any order', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    start([home, listRoute(probe)], '/')
    await router!.push('/list?page=3')
    await router!.push('/list?utm_source=newsletter&page=3')
    await router!.push('/list?page=3&sort=asc')
    await settle()
    expect(probe.runs).toEqual(['3'])
  })

  it('a layout loader that never reads the query is not re-run by the child page’s search', async () => {
    let layoutRuns = 0
    const pageRuns: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/app',
        component: () => h('section', null, h(RouterView, null)),
        loader: async () => {
          layoutRuns++
          return { session: 'S' }
        },
        children: [
          {
            path: 'search',
            component: () => h('p', null, 'results'),
            loader: async ({ query }) => {
              pageRuns.push(query.q ?? '')
              return { q: query.q }
            },
          },
        ],
      },
    ]
    start(routes, '/')
    await router!.push('/app/search')
    for (const q of ['a', 'ab', 'abc', 'abcd']) await router!.replace(`/app/search?q=${q}`)
    await settle()
    expect(layoutRuns).toBe(1)
    expect(pageRuns).toEqual(['', 'a', 'ab', 'abc', 'abcd'])
    expect(cache().size).toBe(6)
  })

  it('a search JSON has no exact text for is keyed on the address: two Sets cannot collide', async () => {
    const seen: string[] = []
    const search = (raw: Record<string, string>) => ({ tags: new Set((raw.tags ?? '').split(',')) })
    const routes: RouteRecord[] = [
      home,
      {
        path: '/tags',
        component: () => h('p', null, 'tags'),
        search: defineSearch(search),
        loader: async (ctx: LoaderContext<typeof search>) => {
          const tags = [...ctx.search.tags].join()
          seen.push(tags)

          return tags
        },
      },
    ]
    start(routes, '/')
    await router!.push('/tags?tags=a')
    await router!.push('/tags?tags=b')
    await settle()
    expect(seen).toEqual(['a', 'b'])
    expect((router as RouterInstance)._loaderData.get(routes[1]!)).toBe('b')
  })

  it('a read after an await is recorded', async () => {
    const seen: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/late',
        component: () => h('p', null, 'late'),
        loader: async ({ query }: LoaderContext) => {
          await settle(1)
          seen.push(query.page ?? '')
          return query.page
        },
      },
    ]
    start(routes, '/')
    await router!.push('/late?page=1')
    await router!.push('/late?page=2')
    await settle()
    expect(seen).toEqual(['1', '2'])
  })

  it('enumerating the query (spread, Object.keys, JSON) depends on the whole search', async () => {
    const seen: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/all',
        component: () => h('p', null, 'all'),
        loader: async ({ query }) => {
          const copy = { ...query }
          seen.push(JSON.stringify(copy))
          return copy
        },
      },
    ]
    start(routes, '/')
    await router!.push('/all?a=1')
    await router!.push('/all?a=1&utm_source=x')
    await router!.push('/all?utm_source=x&a=1')
    await settle()
    expect(seen).toEqual(['{"a":"1"}', '{"a":"1","utm_source":"x"}'])
  })

  it('a loader that returns ctx.query is keyed on the whole query, and caches a plain copy', async () => {
    const routes: RouteRecord[] = [home, { path: '/q', component: () => h('p', null, 'q'), loader: async ({ query }) => query }]
    start(routes, '/')
    await router!.push('/q?page=1')
    await router!.push('/q?page=2')
    await settle()
    const data = (router as RouterInstance)._loaderData.get(routes[1]!) as Record<string, string>
    expect(data).toEqual({ page: '2' })
    expect(structuredClone(data)).toEqual({ page: '2' })
  })

  it('a read through the view AFTER the loader settled (a getter in the data) drops the entry', async () => {
    const runs: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/late',
        component: () => h('p', null, 'late'),
        loader: async ({ query }) => {
          runs.push('run')
          return {
            get page() {
              return query.page
            },
          }
        },
      },
    ]
    start(routes, '/')
    await router!.push('/late?page=1')
    const first = (router as RouterInstance)._loaderData.get(routes[1]!) as { page: string }
    expect(first.page).toBe('1') // the late read
    await router!.push('/late?page=2')
    await settle()
    expect(runs).toEqual(['run', 'run'])
  })

  // Round 3: a prefetch result that can still read the query later (a getter,
  // the view nested deeper, a function) is keyed on the WHOLE query at settle
  // time, so a navigation to another query never serves it.
  for (const [label, make] of [
    ['a getter', (q: Record<string, string>) => ({ get page() { return q.page } })],
    ['the view nested two levels', (q: Record<string, string>) => ({ meta: { query: q } })],
    ['a function over it', (q: Record<string, string>) => ({ page: () => q.page })],
  ] as const) {
    it(`prefetch then navigate: data holding ${label} is never served for another query`, async () => {
      const runs: string[] = []
      const routes: RouteRecord[] = [
        home,
        {
          path: '/g',
          component: () => h('p', null, 'g'),
          prefetchLoader: true,
          loader: async ({ query }) => {
            runs.push('run')
            return make(query)
          },
        },
      ]
      start(routes, '/')
      await prefetchLoaderData(router as RouterInstance, '/g?page=2')
      await router!.push('/g?page=3')
      await settle()
      expect(runs).toEqual(['run', 'run'])
    })
  }

  // Round 4: the walk proves "does not depend on the query" or the run is
  // keyed on the whole query — never "gave up, assume not".
  class Box {
    constructor(readonly q: Record<string, string>) {}
  }
  for (const [label, make] of [
    ['the view behind 5000 row objects (the walk budget runs out first)', (q: Record<string, string>) => ({ rows: Array.from({ length: 5000 }, (_, i) => ({ i })), meta: { deep: { query: q } } })],
    ['the view 7 levels down', (q: Record<string, string>) => ({ a: { b: { c: { d: { e: { f: { g: q } } } } } } })],
    ['a class instance', (q: Record<string, string>) => ({ box: new Box(q) })],
    ['a Map', (q: Record<string, string>) => ({ m: new Map([['q', q]]) })],
    ['a Promise', (q: Record<string, string>) => ({ later: Promise.resolve().then(() => q.page) })],
  ] as const) {
    it(`prefetch then navigate: ${label} is never served for another query`, async () => {
      const runs: string[] = []
      const routes: RouteRecord[] = [
        home,
        {
          path: '/g',
          component: () => h('p', null, 'g'),
          prefetchLoader: true,
          loader: async ({ query }) => {
            runs.push('run')
            return make(query)
          },
        },
      ]
      start(routes, '/')
      await prefetchLoaderData(router as RouterInstance, '/g?page=2')
      await router!.push('/g?page=3')
      await settle()
      expect(runs).toEqual(['run', 'run'])
    })
  }

  it('plain, fully walked data that never holds the query keeps the narrow key (utm does not refetch)', async () => {
    const runs: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/w',
        component: () => h('p', null, 'w'),
        loader: async ({ query }) => {
          runs.push(query.page ?? '')
          return { page: query.page, at: new Date(0), rows: [{ id: 1, tags: ['a'] }] }
        },
      },
    ]
    start(routes, '/')
    await router!.push('/w?page=1')
    await router!.push('/w?page=1&utm_source=x')
    await settle()
    expect(runs).toEqual(['1'])
  })

  // Round 5 (S3'): a loader that never reads `ctx.query` cannot hold it, so
  // no walk and the narrow key, whatever its data size — a layout's category
  // list must not refetch on every search keystroke.
  for (const n of [100, 1000, 10000]) {
    it(`a layout loader that never reads the query, returning ${n} rows, runs once across query changes`, async () => {
      let runs = 0
      const routes: RouteRecord[] = [
        home,
        {
          path: '/shop',
          component: () => h('section', null, h(RouterView, null)),
          loader: async () => {
            runs++
            return Array.from({ length: n }, (_, i) => ({ id: i, name: `c${i}`, slug: `c-${i}` }))
          },
          children: [{ path: 'list', component: () => h('p', null, 'list'), loader: async ({ query }) => query.q ?? '' }],
        },
      ]
      start(routes, '/')
      for (const q of ['a', 'ab', 'abc', 'abcd']) await router!.push(`/shop/list?q=${q}`)
      await settle()
      expect(runs).toBe(1)
    })
  }

  it('a leaf that reads page and returns 1,000 plain rows: a utm change is a hit, a page change a miss', async () => {
    const runs: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/rows',
        component: () => h('p', null, 'rows'),
        loader: async ({ query }) => {
          runs.push(query.page ?? '1')
          return Array.from({ length: 1000 }, (_, i) => ({ id: i, page: query.page ?? '1' }))
        },
      },
    ]
    start(routes, '/')
    await router!.push('/rows?page=1')
    await router!.push('/rows?page=1&utm_source=x')
    await router!.push('/rows?page=2&utm_source=x')
    await settle()
    expect(runs).toEqual(['1', '2'])
  })

  // Round 6: a loader that does not read `ctx.query` DURING its run can still
  // reach it LATER through a closure over `ctx`. The untouched run's data is
  // scanned for anything that runs code later; found → keyed on the whole query.
  for (const [label, make] of [
    ['a function over ctx', (ctx: LoaderContext) => ({ page: () => ctx.query.page })],
    ['a getter over ctx', (ctx: LoaderContext) => ({ get page() { return ctx.query.page } })],
    ['ctx itself', (ctx: LoaderContext) => ({ ctx })],
    ['a Promise reading ctx later', (ctx: LoaderContext) => ({ later: Promise.resolve().then(() => ctx.query.page) })],
    // Round 7: only EXACT built-in prototypes are inert, and their own keys
    // are scanned too.
    ['a Date carrying a function', (ctx: LoaderContext) => ({ at: Object.assign(new Date(0), { page: () => ctx.query.page }) })],
    ['a Date subclass with a prototype getter', (ctx: LoaderContext) => {
      class Stamp extends Date {
        get page() {
          return ctx.query.page
        }
      }

      return { at: new Stamp(0) }
    }],
    ['an Array subclass with a prototype getter', (ctx: LoaderContext) => {
      class Rows extends Array<number> {
        get page() {
          return ctx.query.page
        }
      }

      return { rows: Rows.from([1, 2]) }
    }],
    ['a function nested deeper than any walk budget', (ctx: LoaderContext) => {
      let deep: Record<string, unknown> = { page: () => ctx.query.page }
      for (let i = 0; i < 20; i++) deep = { deep }
      return deep
    }],
  ] as const) {
    it(`untouched during the run, ${label}: never served for another query (prefetch, and plain navigations)`, async () => {
      const runs: string[] = []
      const routes: RouteRecord[] = [
        home,
        {
          path: '/u',
          component: () => h('p', null, 'u'),
          prefetchLoader: true,
          loader: async (ctx) => {
            runs.push('run')
            return make(ctx)
          },
        },
      ]
      start(routes, '/')
      await prefetchLoaderData(router as RouterInstance, '/u?page=2')
      await router!.push('/u?page=3')
      await router!.push('/u?page=4')
      await settle()
      expect(runs).toEqual(['run', 'run', 'run'])
    })
  }

  // Round 7: ONE scan for touched and untouched runs, with no depth or
  // container cap: plain data that read the query keeps the narrow key
  // however deep or wide it is.
  it('a touched loader returning deep, wide plain data keeps the narrow key (utm does not refetch)', async () => {
    const runs: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/deep',
        component: () => h('p', null, 'deep'),
        loader: async ({ query }) => {
          runs.push(query.page ?? '1')
          let deep: Record<string, unknown> = { leaf: 1 }
          for (let i = 0; i < 20; i++) deep = { deep }

          return { deep, rows: Array.from({ length: 5000 }, (_, i) => ({ id: i })) }
        },
      },
    ]
    start(routes, '/')
    await router!.push('/deep?page=1')
    await router!.push('/deep?page=1&utm_source=x')
    await router!.push('/deep?page=2&utm_source=x')
    await settle()
    expect(runs).toEqual(['1', '2'])
  })

  // The verdict cache holds only DEEPLY FROZEN results: a shared mutable
  // object proven plain once can gain a closure later.
  it('a shared mutable result that later gains a closure is scanned again', async () => {
    const shared: Record<string, unknown> = { rows: [1, 2] }
    let ctxRef: LoaderContext | null = null
    const runs: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/shared',
        component: () => h('p', null, 'shared'),
        loader: async (ctx) => {
          runs.push('run')
          ctxRef = ctx
          return shared
        },
      },
    ]
    start(routes, '/')
    await router!.push('/shared?page=1')
    await router!.push('/shared?page=2') // plain: the narrow key, a hit
    expect(runs).toEqual(['run'])
    await router!.push('/')
    ;(router as RouterInstance)._loaderCache.clear()
    shared.page = () => ctxRef?.query.page
    await router!.push('/shared?page=3') // now holds a function: whole query
    await router!.push('/shared?page=4')
    await settle()
    expect(runs).toEqual(['run', 'run', 'run'])
  })

  // Round 8: the scan must never turn a successful loader into a loader
  // error. A Proxy whose traps throw is unproven: the whole query.
  it('a Proxy in the data whose traps throw: the loader still succeeds, keyed on the whole query', async () => {
    const runs: string[] = []
    const hostile = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error('trap exploded')
        },
      },
    )
    const routes: RouteRecord[] = [
      home,
      {
        path: '/px',
        component: () => h('p', null, 'px'),
        loader: async () => {
          runs.push('run')
          return { hostile }
        },
      },
    ]
    start(routes, '/')
    expect(await router!.push('/px?page=1')).toBe('committed')
    expect((router as RouterInstance)._loaderData.get(routes[1]!)).toEqual(expect.objectContaining({ hostile }))
    await router!.push('/px?page=2')
    await settle()
    expect(runs).toEqual(['run', 'run'])
  })

  it('a view under a symbol key is found', async () => {
    const tag = Symbol('q')
    const runs: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/sym',
        component: () => h('p', null, 'sym'),
        prefetchLoader: true,
        loader: async ({ query }) => {
          runs.push('run')
          return { [tag]: query }
        },
      },
    ]
    start(routes, '/')
    await prefetchLoaderData(router as RouterInstance, '/sym?page=2')
    await router!.push('/sym?page=3')
    await settle()
    expect(runs).toEqual(['run', 'run'])
  })

  it('the view nested in the data is replaced by a plain copy', async () => {
    const routes: RouteRecord[] = [home, { path: '/n', component: () => h('p', null, 'n'), loader: async ({ query }) => ({ meta: { query } }) }]
    start(routes, '/')
    await router!.push('/n?page=1')
    const data = (router as RouterInstance)._loaderData.get(routes[1]!) as { meta: { query: Record<string, string> } }
    expect(structuredClone(data)).toEqual({ meta: { query: { page: '1' } } })
  })

  it('the whole-query marker cannot collide with a parameter named *a', async () => {
    const routes: RouteRecord[] = [
      home,
      { path: '/s', component: () => h('p', null, 's'), loader: async ({ query }) => ({ ...query }) },
      { path: '/r', component: () => h('p', null, 'r'), loader: async ({ query }) => query['*a'] },
    ]
    start(routes, '/')
    await router!.push('/s?a=1')
    await router!.push('/r?*a=1')
    await settle()
    expect(appKeys().sort()).toEqual(['/r:{}?*a=1', '/s:{}?#a=1'])
  })

  it('Object.entries / JSON.stringify count as reading the whole query; a spread copy is cloneable', async () => {
    const seen: string[] = []
    const routes: RouteRecord[] = [
      home,
      {
        path: '/e',
        component: () => h('p', null, 'e'),
        loader: async ({ query }) => {
          seen.push(JSON.stringify(Object.entries(query)))
          return structuredClone({ ...query })
        },
      },
    ]
    start(routes, '/')
    await router!.push('/e?a=1')
    await router!.push('/e?a=1&utm_source=x')
    await settle()
    expect(seen).toHaveLength(2)
  })

  it('an explicit loaderKey is the override: a key that ignores the query keeps serving the cache', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    start([home, listRoute(probe, { loaderKey: () => 'list' })], '/')
    await router!.push('/list?page=1')
    await router!.push('/list?page=2')
    await settle()
    expect(probe.runs).toEqual(['1'])
  })

  it('the key format: path + params, then the read parameters (absent ones too), sorted', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    start([home, listRoute(probe)], '/')
    await router!.push('/list')
    await router!.push('/list?page=2&x=1')
    await settle()
    expect(appKeys()).toEqual(['/list:{}?page', '/list:{}?page=2'])
  })

  it('the cache stays bounded by maxCacheSize', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    start([home, listRoute(probe)], '/', 3)
    for (let i = 1; i <= 10; i++) await router!.push(`/list?page=${i}`)
    await settle()
    expect(probe.runs).toHaveLength(10)
    expect(cache().size).toBeLessThanOrEqual(3)
  })
})

describe('hydration: the server-loaded data is the data of the URL on screen', () => {
  it('the stored data key equals the key of the hydrated route, so the page shows it and keeps it', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    // Server: a request router loads `/list?page=4&utm_source=x`.
    const server = createRouter({ routes: [home, listRoute(probe)], url: '/list?page=4&utm_source=x', loaderKeys: queryReadKeys() })
    await prefetchLoaderData(server as RouterInstance, '/list?page=4&utm_source=x')
    const blob = serializeLoaderData(server as RouterInstance)
    server.destroy()

    probe.runs.length = 0
    const routes = [home, listRoute(probe)]
    window.history.replaceState(null, '', '/list?page=4&utm_source=x')
    router = createRouter({ mode: 'history', routes, loaderKeys: queryReadKeys() })
    hydrateLoaderData(router as RouterInstance, blob)
    const r = router as RouterInstance
    expect(r._loaderDataKeys.get(routes[1]!)).toBe(r._loaderKeyOf(routes[1]!, r.currentRoute()))
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    await settle()
    expect(el.querySelector('p')?.textContent).toBe('4')
    expect(probe.runs).toEqual([])
  })
})

// Without `loaderKeys: queryReadKeys()` (a separate value, so an app without
// loaders does not bundle the tracking), a loader without `loaderKey` is keyed
// on the WHOLE query: sound — never another query's data — at the cost of a
// re-run on any query change. Never the old path + params key.
describe('without queryReadKeys(): the whole query', () => {
  it('a query-only navigation re-runs the loader and shows that query\'s data', async () => {
    const probe: Probe = { runs: [], mounts: 0, shown: [] }
    window.history.replaceState(null, '', '/')
    router = createRouter({ mode: 'history', routes: [home, listRoute(probe)] })
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    await router.push('/list?page=1')
    await router.push('/list?page=2')
    await router.push('/list?page=2&utm_source=x')
    await router.push('/list?page=2&utm_source=x')
    await settle()
    expect(probe.runs).toEqual(['1', '2', '2'])
    expect(el.textContent).toBe('2')
  })
})

// Edges of the tracking view and the result scan.
describe('queryReadKeys(): tracking edges', () => {
  function route(loader: NonNullable<RouteRecord['loader']>): RouteRecord[] {
    return [home, { path: '/e', component: () => h('p', null, 'e'), loader }]
  }

  it('a symbol read (a spread of the view uses Symbol.iterator checks) does not record a parameter name', async () => {
    const runs: string[] = []
    start(
      route(async ({ query }) => {
        runs.push('run')
        void (query as unknown as Record<symbol, unknown>)[Symbol.toStringTag]
        return { page: query.page }
      }),
      '/',
    )
    await router!.push('/e?page=1')
    await router!.push('/e?page=1&utm_source=x')
    await settle()
    expect(runs).toEqual(['run'])
  })

  it('a loader that returns a function is keyed on the whole query', async () => {
    const runs: string[] = []
    start(
      route(async () => {
        runs.push('run')
        return () => 'later'
      }),
      '/',
    )
    await router!.push('/e?a=1')
    await router!.push('/e?a=2')
    await settle()
    expect(runs).toEqual(['run', 'run'])
  })

  it('a deeply frozen result is scanned once and keeps the narrow key', async () => {
    const data = Object.freeze({ rows: Object.freeze([Object.freeze({ id: 1 })]) })
    const runs: string[] = []
    start(
      route(async () => {
        runs.push('run')
        return data
      }),
      '/',
    )
    await router!.push('/e?a=1')
    await router!.push('/e?a=2')
    await settle()
    expect(runs).toEqual(['run'])
  })

  it('a Proxy that lists a key it does not have is scanned without a crash', async () => {
    const liar = new Proxy({} as Record<string, unknown>, {
      ownKeys: () => ['ghost'],
      getOwnPropertyDescriptor: () => undefined,
    })
    const runs: string[] = []
    start(
      route(async () => {
        runs.push('run')
        return { liar }
      }),
      '/',
    )
    expect(await router!.push('/e?a=1')).toBe('committed')
    await router!.push('/e?a=2')
    await settle()
    expect(runs).toEqual(['run'])
  })

  it('a getter over the view read twice after the run drops the entry once', async () => {
    const runs: string[] = []
    let data: { page: string } | null = null
    start(
      route(async ({ query }) => {
        runs.push('run')
        const out = {
          get page() {
            return query.page ?? '1'
          },
        }
        data = out

        return out
      }),
      '/',
    )
    await router!.push('/e?page=1')
    void data!.page
    void data!.page
    await router!.push('/e?page=1&x=1')
    await settle()
    expect(runs).toEqual(['run', 'run'])
  })

  it('enumerating the view after the run (a closure doing Object.keys) drops the entry', async () => {
    const runs: string[] = []
    let later: (() => string[]) | null = null
    start(
      route(async ({ query }) => {
        runs.push('run')
        void query.page
        later = () => Object.keys(query)

        return { page: query.page }
      }),
      '/',
    )
    await router!.push('/e?page=1')
    expect(appKeys()).toEqual(['/e:{}?page=1'])
    later!()
    expect(appKeys()).toEqual([])
    await router!.push('/e?page=1&utm_source=x')
    await settle()
    expect(runs).toEqual(['run', 'run'])
  })
})
