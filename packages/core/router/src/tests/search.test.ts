/**
 * A route's `search`: what the loader, the guards and the component get of an
 * address, what an invalid value does, and what the loader is keyed on.
 */
import { h } from '@pyreon/core'
import { _address, _MAX_PARAM } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import {
  createRouter,
  defineSearch,
  type InferSearch,
  type LoaderContext,
  preloadRoute,
  queryReadKeys,
  resolveRoute,
  type Router,
  type RouteRecord,
  RouterProvider,
  RouterView,
  runServerLoaders,
  useSearch,
} from '../index'
import { _searchProblem, resolvePage } from '../match'
import type { RouterInstance } from '../types'

const Page = () => h('p', null, 'page')
const settle = (ms = 0): Promise<void> => new Promise((done) => setTimeout(done, ms))

interface Issue { message: string; path?: PropertyKey[] }

/** A Standard Schema with a type, as the libraries make them. */
function schema<T extends object>(read: (raw: Record<string, string>) => T | Issue[]) {
  return {
    '~standard': {
      version: 1 as const,
      vendor: 'test',
      validate: (raw: unknown) => {
        const out = read(raw as Record<string, string>)

        return Array.isArray(out) ? { issues: out as Issue[] } : { value: out as T }
      },
      types: undefined as { input: unknown; output: T } | undefined,
    },
  }
}

const listSearch = schema((raw) =>
  raw.page !== undefined && !/^[1-9]\d*$/.test(raw.page)
    ? [{ message: 'not a page', path: ['page'] }]
    : { page: Number(raw.page ?? 1), q: raw.q ?? '' },
)

let router: Router | null = null
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  router?.destroy()
  router = null
  document.body.innerHTML = ''
})

describe('search: what an address reads as', () => {
  const routes: RouteRecord[] = [{ path: '/list', component: Page, search: defineSearch(listSearch) }]

  it('a refused value counts as absent, the others stay', () => {
    expect(resolveRoute('/list?page=abc&q=x', routes)).toMatchObject({ search: { page: 1, q: 'x' }, path: '/list' })
    expect(resolveRoute('/list?page=abc', routes).isNotFound).toBeUndefined()
  })

  it('a value over the limit counts as absent', () => {
    expect(resolveRoute(`/list?q=${'x'.repeat(_MAX_PARAM + 1)}`, routes).search).toEqual({ page: 1, q: '' })
  })

  it('a repeated key gives its first value, as ctx.query does', () => {
    expect(resolveRoute('/list?q=a&q=b', routes).search).toEqual({ page: 1, q: 'a' })
  })

  it('merges a layout and a page, and gives each loader its own', async () => {
    const seen: Record<string, unknown> = {}
    const layout = schema((raw) => ({ theme: raw.theme ?? 'light', page: 'layout' }))
    const nested: RouteRecord[] = [
      {
        path: '/app',
        component: () => h(RouterView, null),
        search: defineSearch(layout),
        loader: async ({ search }: LoaderContext<typeof layout>) => {
          seen.layout = search

          return 1
        },
        children: [
          {
            path: 'list',
            component: Page,
            search: defineSearch(listSearch),
            loader: async ({ search }: LoaderContext<typeof listSearch>) => {
              seen.page = search

              return 2
            },
          },
        ],
      },
    ]
    router = createRouter({ routes: nested, url: '/' })
    await router.push('/app/list?theme=dark&page=2')

    expect(router.currentRoute().search).toEqual({ theme: 'dark', page: 2, q: '' })
    expect(seen).toEqual({ layout: { theme: 'dark', page: 'layout' }, page: { page: 2, q: '' } })

    // Another page of the list: the layout reads the same, so its loader does not run.
    delete seen.layout
    await router.push('/app/list?theme=dark&page=3')
    expect(seen).toEqual({ page: { page: 3, q: '' } })
  })
})

describe('search: an address without a required key', () => {
  const tokenSearch = schema((raw) => (raw.token ? { token: raw.token } : [{ message: 'token', path: ['token'] }]))
  const NotFound = () => h('p', null, 'nothing here')
  const make = (loader = vi.fn(async () => 'data')) => {
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: () => h('main', null, h(RouterView, null)),
        notFoundComponent: NotFound,
        children: [{ path: 'reset', component: Page, search: defineSearch(tokenSearch), loader }],
      },
    ]

    return { routes, loader }
  }

  it('is not found on the server: no loader, no component, the not-found page', async () => {
    const { routes, loader } = make()
    router = createRouter({ routes, url: '/reset' })
    await preloadRoute(router as RouterInstance, '/reset')

    expect(router.currentRoute().isNotFound).toBe(true)
    expect(router.currentRoute().matched.at(-1)!.component).toBe(NotFound)
    expect(loader).not.toHaveBeenCalled()
  })

  it('is found with the key', async () => {
    const { routes, loader } = make()
    router = createRouter({ routes, url: '/reset?token=t' })
    await preloadRoute(router as RouterInstance, '/reset?token=t')

    expect(router.currentRoute().isNotFound).toBeUndefined()
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('says once in development which route, which key and what to write', () => {
    const { routes } = make()
    resolveRoute('/reset', routes)
    resolveRoute('/reset', routes)

    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('"reset" is not found at an address without "token"')
    expect(warn.mock.calls[0]![0]).toContain('default')
    expect(_searchProblem('/reset', routes)).toBe(warn.mock.calls[0]![0])
    expect(_searchProblem('/reset?token=t', routes)).toBeUndefined()
    expect(_searchProblem('/nowhere', routes)).toBeUndefined()
  })

  it('still says which records serve the path, for what decides by path', () => {
    const { routes } = make()

    expect(resolveRoute('/reset', routes)).toMatchObject({ matched: [{ path: '/' }, { path: 'reset' }], search: {} })
    expect(resolveRoute('/reset', routes).isNotFound).toBeUndefined()
  })

  it('shows the catch-all route of an app without a `notFoundComponent`', () => {
    const { routes } = make()
    const catchAll: RouteRecord = { path: '*', component: NotFound }
    const flat: RouteRecord[] = [{ path: '/reset', component: Page, search: defineSearch(tokenSearch) }, catchAll]

    expect(resolvePage('/reset', flat)).toMatchObject({ path: '/reset', matched: [catchAll] })
    expect(resolvePage('/reset?token=t', flat).matched[0]!.path).toBe('/reset')
    // An app that has both: what every path without a route shows there.
    expect(resolvePage('/reset', [...routes, catchAll]).matched).toEqual([catchAll])
    // The catch-all refuses the address itself: no page.
    expect(resolvePage('/x', [{ path: '*', component: Page, search: defineSearch(tokenSearch) }]).matched).toEqual([])
  })

  it('leaves out a layout whose own search refuses the address', () => {
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: Page,
        notFoundComponent: NotFound,
        children: [{ path: 'in', component: Page, search: defineSearch(tokenSearch), notFoundComponent: NotFound, children: [{ path: 'x', component: Page }] }],
      },
    ]
    const route = resolvePage('/in/x', routes)

    expect(route.isNotFound).toBe(true)
    expect(route.matched.map((r) => r.path)).not.toContain('in')
  })

  it('keeps the search of a layout on the not-found page', () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Page, search: defineSearch(listSearch), notFoundComponent: NotFound, children: [{ path: 'a', component: Page }] },
    ]

    expect(resolveRoute('/nowhere?page=4', routes)).toMatchObject({ isNotFound: true, search: { page: 4, q: '' } })
  })
})

describe('search: the loader', () => {
  const run = async (withKeys: boolean) => {
    const seen: unknown[] = []
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      {
        path: '/list',
        component: Page,
        search: defineSearch(listSearch),
        loader: async ({ search }: LoaderContext<typeof listSearch>) => {
          seen.push(search.page)

          return search.page
        },
      },
    ]
    router = createRouter({ routes, url: '/', ...(withKeys ? { loaderKeys: queryReadKeys() } : {}) })
    await router.push('/list')
    await router.push('/list?utm_source=mail')
    await router.push('/list?page=1')
    await router.push('/list?page=zzz')
    expect(seen).toEqual([1])
    await router.push('/list?page=2')
    await router.push('/list?page=2&fbclid=1')
    expect(seen).toEqual([1, 2])
    router.destroy()
  }

  it('is keyed on the checked search alone, with and without queryReadKeys()', async () => {
    await run(false)
    await run(true)
  })

  it('gets no query: reading it says what to do', async () => {
    let error: unknown
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      {
        path: '/list',
        component: Page,
        search: defineSearch(listSearch),
        loader: async (ctx) => {
          try {
            return ctx.query.page
          } catch (err) {
            error = err

            return null
          }
        },
      },
    ]
    router = createRouter({ routes, url: '/' })
    await router.push('/list?page=2')

    expect(String(error)).toContain('"/list" declares a `search`, so its loader reads `search`, not `query`')
  })

  it('gives a loaderKey the search, and remounts only when it changes', async () => {
    const keys: unknown[] = []
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      {
        path: '/list',
        component: Page,
        search: defineSearch(listSearch),
        loader: async () => 1,
        loaderKey: ({ search }: Pick<LoaderContext<typeof listSearch>, 'search'>) => {
          keys.push(search)

          return `q:${search.q}`
        },
      },
    ]
    router = createRouter({ routes, url: '/' })
    await router.push('/list?q=a&page=3')

    expect(keys[0]).toEqual({ page: 3, q: 'a' })
  })

  it('a server loader gets the search from a page render and from the data endpoint', async () => {
    const seen: unknown[] = []
    const routes: RouteRecord[] = [
      {
        path: '/list',
        component: Page,
        search: defineSearch(listSearch),
        serverLoader: async ({ search, request }: LoaderContext<typeof listSearch>) => {
          seen.push([search, request?.url])

          return search.page
        },
      },
    ]
    const request = new Request('http://localhost/list?page=5')
    const page = createRouter({ routes, url: '/list?page=5' }) as RouterInstance
    await preloadRoute(page, '/list?page=5', request)
    const data = createRouter({ routes, url: '/list?page=x' })

    expect(await runServerLoaders(data, '/list?page=x', request)).toEqual({ kind: 'data', data: { 0: 1 } })
    expect(seen).toEqual([
      [{ page: 5, q: '' }, request.url],
      [{ page: 1, q: '' }, request.url],
    ])
    page.destroy()
    data.destroy()
  })
})

describe('useSearch', () => {
  it('follows the address in the mounted page, and keeps its object while nothing it reads changed', async () => {
    let setups = 0
    const seen: unknown[] = []
    const List = () => {
      setups++
      const search = useSearch<typeof listSearch>()

      return h('p', null, () => {
        seen.push(search())

        return `page ${search().page}`
      })
    }
    router = createRouter({ routes: [{ path: '/list', component: List, search: defineSearch(listSearch) }], url: '/list' })
    const el = document.body.appendChild(document.createElement('div'))
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    await settle()
    await router.push('/list?page=2')
    await settle()

    expect(el.textContent).toBe('page 2')
    expect(setups).toBe(1)
    await router.push('/list?page=2&utm_source=x')
    await settle()
    expect(seen.at(-1)).toBe(seen.find((s) => (s as { page: number }).page === 2))
  })

  it('has the type of the schema, of the function, or the one given', () => {
    const read = (raw: Record<string, string>) => ({ tab: raw.tab ?? 'a' })
    expectTypeOf<InferSearch<typeof listSearch>>().toEqualTypeOf<{ page: number; q: string }>()
    expectTypeOf<InferSearch<typeof read>>().toEqualTypeOf<{ tab: string }>()
    expectTypeOf<InferSearch<{ page: number }>>().toEqualTypeOf<{ page: number }>()
    expectTypeOf<LoaderContext<typeof listSearch>>().not.toHaveProperty('query')
    expectTypeOf<LoaderContext>().not.toHaveProperty('search')
  })
})

describe('the router a URL cell finds', () => {
  it('is the active one in the browser, and none once it is gone', () => {
    router = createRouter({ routes: [{ path: '/', component: Page }], url: '/' })
    const el = document.createElement('div')
    const heard = vi.fn()
    const stop = _address.subscribe(heard)
    const unmount = mount(h(RouterProvider, { router }, null), el)

    expect(_address.peek()!()).toBe(router)
    expect(heard).toHaveBeenCalled()
    unmount()
    expect(_address.peek()!()).toBeNull()
    stop()
  })
})
