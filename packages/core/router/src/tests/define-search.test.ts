/**
 * The value of a route's `search`: `defineSearch(schema)` brings the code that
 * reads an address, and the router only asks it. What it is to the types, to
 * other code that takes a schema, and what happens to one that is not made by it.
 */
import { h } from '@pyreon/core'
import { computed, signal } from '@pyreon/reactivity'
import { defineSearch as defineOwnSearch } from '@pyreon/reactivity/internal'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import {
  createRouter,
  defineSearch,
  type InferSearch,
  lazySearch,
  type LoaderContext,
  notFound,
  preloadRoute,
  resolveRoute,
  type RouteRecord,
  type RouteSearch,
} from '../index'
import { _exportedSearch, _lazyExportedSearch } from '../internal'
import { _searchProblem, resolvePage } from '../match'
import type { RouterInstance } from '../types'

const Page = () => h('p', null, 'page')

/** page: a positive number, else refused. Typed as the libraries type theirs. */
const paged = {
  '~standard': {
    version: 1 as const,
    vendor: 'test',
    validate(raw: unknown) {
      const { page = '1' } = raw as Record<string, string>

      return /^[1-9]\d*$/.test(page) ? { value: { page: Number(page) } } : { issues: [{ message: 'not a page', path: ['page'] }] }
    },
    types: undefined as { input: unknown; output: { page: number } } | undefined,
  },
}

/** Refuses an address without `team`. */
const team = (raw: Record<string, string>) => {
  if (!raw.team) throw new Error('no team')

  return { team: raw.team }
}

let error: ReturnType<typeof vi.spyOn>
let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  error = vi.spyOn(console, 'error').mockImplementation(() => {})
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  error.mockRestore()
  warn.mockRestore()
})

describe('defineSearch', () => {
  it('has the type of what the schema or the function gives', () => {
    const list = defineSearch(paged)
    const mine = defineSearch(team)
    expectTypeOf(list).toEqualTypeOf<RouteSearch<{ page: number }>>()
    expectTypeOf<InferSearch<typeof list>>().toEqualTypeOf<{ page: number }>()
    expectTypeOf<InferSearch<typeof mine>>().toEqualTypeOf<{ team: string }>()
    expectTypeOf<LoaderContext<typeof mine>['search']>().toEqualTypeOf<{ team: string }>()
    const lazily = lazySearch(() => Promise.resolve(paged))
    expectTypeOf<InferSearch<typeof lazily>>().toEqualTypeOf<{ page: number }>()
  })

  it('takes no async function: the type refuses it, and so does every address', () => {
    // @ts-expect-error -- a promise is no search
    const later = defineSearch(async (raw: Record<string, string>) => ({ team: raw.team }))
    expect(resolvePage('/?team=a', [{ path: '/', component: Page, search: later }, { path: '*', component: Page }]).matched[0]!.path).toBe('*')
  })

  it('is a Standard Schema, also of a function', () => {
    const list = defineSearch(paged)['~standard']
    expect(list).toMatchObject({ version: 1, vendor: 'pyreon' })
    expect(list.validate({ page: '2' })).toEqual({ value: { page: 2 } })
    expect(list.validate({ page: 'x' })).toMatchObject({ issues: [{ path: ['page'] }] })
    const { validate } = defineSearch(team)['~standard']
    expect(validate({ team: 'a' })).toEqual({ value: { team: 'a' } })
    expect(validate({})).toEqual({ issues: [{}] })
  })

  it('takes a schema that is a function itself, as ArkType makes them', () => {
    const callable = Object.assign(() => ({ page: -1 }), paged)
    expect(resolveRoute('/?page=2', [{ path: '/', component: Page, search: defineSearch(callable) }]).search).toEqual({ page: 2 })
  })

  it('leaves one that is made already as it is, a lazy one too', async () => {
    const list = defineSearch(paged)
    expect(defineSearch(list)).toBe(list)
    const lazily = lazySearch(() => Promise.resolve(list))
    expect(defineSearch(lazily)).toBe(lazily)
    await lazily._defineSearch.load!()
    expect(resolveRoute('/?page=2', [{ path: '/', component: Page, search: lazily }]).search).toEqual({ page: 2 })
  })

  it('loads a lazy one once, also when two ask at the same time', async () => {
    const load = vi.fn(() => Promise.resolve(paged))
    const { _defineSearch } = lazySearch(load)
    const ask = _defineSearch.load!
    await Promise.all([ask(), ask()])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('loads a lazy one that a lazy one gives, and tries again when that fails', async () => {
    let fail = true
    const load = vi.fn(async () => {
      if (fail) throw new Error('chunk failed')

      return paged
    })
    // Whatever is around it: the route file is a chunk, and its `search` another one.
    const inner = () => lazySearch(async () => lazySearch(load))
    for (const search of [lazySearch(async () => inner()), _lazyExportedSearch(async () => ({ search: inner() }), 'a.tsx'), _exportedSearch(inner())!]) {
      load.mockClear()
      fail = true
      const routes: RouteRecord[] = [{ path: '/list', component: Page, search }]
      await expect(search._defineSearch.load!()).rejects.toThrow('chunk failed')
      expect(search._defineSearch.load).not.toBeNull()
      fail = false
      await Promise.all([search._defineSearch.load!(), search._defineSearch.load!()])
      expect(search._defineSearch.load).toBeNull()
      expect(load).toHaveBeenCalledTimes(2)
      expect(resolvePage('/list?page=2', routes).search).toEqual({ page: 2 })
    }
  })

  it.each([
    ['nothing', undefined, '`defineSearch` got `undefined`'],
    ['no schema', { page: 1 }, '`defineSearch` got a value that is neither'],
  ])('that got %s says so, and gives no advice about defaults', (_, schema, text) => {
    const routes: RouteRecord[] = [{ path: '/list', component: Page, search: defineSearch(schema as never) }]
    expect(resolvePage('/list?page=2', routes).matched).toEqual([])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(text))
    expect(_searchProblem('/list', routes)).toMatch(/The `search` of "\/list" checks nothing.*the import/)
  })

  it('says that a lazy one is not loaded, instead of reading as another schema', async () => {
    const lazily = lazySearch(() => Promise.resolve(paged))
    expect(lazily['~standard'].validate({})).toEqual({ issues: [{}] })
    expect(error).toHaveBeenCalledWith(expect.stringContaining('not loaded yet'))
    await lazily._defineSearch.load!()
    expect(lazily['~standard'].validate({ page: '3' })).toEqual({ value: { page: 3 } })
  })
})

describe('a `search` that is not made by it', () => {
  // @ts-expect-error -- the type names the function: `_defineSearch` is missing
  const page: RouteRecord = { path: '/list', component: Page, search: paged }
  // @ts-expect-error -- the same for a function
  const byFunction: RouteRecord = { path: '/list', component: Page, search: team }
  // @ts-expect-error -- what `defineSearch` of `@pyreon/url-state` makes: the type names `read`, `address`, …
  const byOther: RouteRecord = { path: '/list', component: Page, search: defineOwnSearch(paged) }

  it.each([page, byFunction, byOther])('is said in development, with the route and the fix', (record) => {
    expect(() => resolveRoute('/other', [record])).not.toThrow()
    expect(error).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/`search` of "\/list" is a plain schema.*`search: defineSearch\(schema\)`/))
  })

  it.each(['development', 'production'])('never passes as a route without one (%s)', async (env) => {
    vi.stubEnv('NODE_ENV', env)
    expect(() => resolveRoute('/list', [{ ...page }])).toThrow(TypeError)
    const under: RouteRecord = { path: '/', component: Page, search: defineSearch(paged), children: [{ ...page }] }
    expect(() => resolveRoute('/list', [under])).toThrow(TypeError)
    expect(error).toHaveBeenCalledTimes(env === 'production' ? 0 : 2)
  })

  it.each(['development', 'production'])('the one of url-state never passes as a route without one either (%s)', (env) => {
    vi.stubEnv('NODE_ENV', env)
    expect(() => resolveRoute('/list', [{ ...byOther }])).toThrow(TypeError)
    // The `search` of its layout asks it like its own.
    const under: RouteRecord = { path: '/', component: Page, search: defineSearch(team), children: [{ ...byOther }] }
    expect(resolveRoute('/list?team=a&page=2', [under]).search).toEqual({ team: 'a', page: 2 })
    // `defineSearch` of the router makes a route's out of it.
    const taken: RouteRecord = { ...byOther, search: defineSearch(defineOwnSearch(team)) }
    expect(resolveRoute('/list?team=a', [taken]).search).toEqual({ team: 'a' })
    expect(resolvePage('/list', [taken]).matched).toEqual([])
  })

  it('says nothing about one that is', () => {
    resolveRoute('/a', [
      { path: '/a', component: Page, search: defineSearch(paged) },
      { path: '/b', component: Page, search: lazySearch(() => Promise.resolve(paged)) },
    ])
    expect(error).not.toHaveBeenCalled()
  })
})

it('a `validateSearch` that is left over is said in development', () => {
  const old = { path: '/list', component: Page, validateSearch: team } as RouteRecord
  resolveRoute('/list', [old])
  expect(error).toHaveBeenCalledTimes(1)
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/`validateSearch` of "\/list" is not read.*`search: defineSearch/))
  vi.stubEnv('NODE_ENV', 'production')
  resolveRoute('/list', [{ ...old }])
  expect(error).toHaveBeenCalledTimes(1)
})

describe('what a route file exports as `search`', () => {
  const others: [string, unknown][] = [
    ['a signal', signal('')],
    ['a computed', computed(() => '')],
    ['a text', 'a'],
    ['an object', { q: '' }],
    ['nothing', undefined],
    ['null', null],
  ]

  it('counts when `defineSearch` or `lazySearch` made it', () => {
    for (const made of [defineSearch(paged), lazySearch(() => Promise.resolve(paged))]) expect(_exportedSearch(made, 'a.tsx')).toBe(made)
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    ['a schema', '"list.tsx"', 'list.tsx', paged],
    ['a schema', 'A route file', false, paged],
    // The old form of a check: it may refuse what the page relies on.
    ['a function', '"list.tsx"', 'list.tsx', team],
  ] as const)('%s as it is: the page is not found, and the reason says what to write: %s', async (_, where, file, exported) => {
    const text = new RegExp(`${where} exports a plain schema or function.*export const search = defineSearch`)
    const loader = vi.fn(async () => 'rows')
    for (const search of [_exportedSearch(exported, file)!, _lazyExportedSearch(() => Promise.resolve({ search: exported }), file)]) {
      warn.mockClear()
      const routes: RouteRecord[] = [{ path: '/', component: Page }, { path: '/list', component: Page, search, loader }]
      const router = createRouter({ routes, url: '/' })
      await router.push('/list?page=2')
      expect(router.currentRoute()).toMatchObject({ matched: [], search: {} })
      expect(loader).not.toHaveBeenCalled()
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(text))
      expect(_searchProblem('/list?page=2', routes)).toMatch(text)
    }
  })

  it.each(others)('is ignored when it is %s, and development says so', async (_, exported) => {
    expect(_exportedSearch(exported, 'list.tsx')).toBeUndefined()
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/"list.tsx" exports a `search` that is not the search of the route/))

    const loader = vi.fn(async (_ctx: unknown) => 'rows')
    const search = _lazyExportedSearch(() => Promise.resolve({ search: exported }), 'list.tsx')
    const router = createRouter({ routes: [{ path: '/', component: Page }, { path: '/list', component: Page, search, loader }], url: '/' })
    await router.push('/list?page=x&page=y')
    expect(router.currentRoute()).toMatchObject({ path: '/list', query: { page: 'x' }, search: {} })
    expect(loader).toHaveBeenCalledTimes(1)
    expect(loader.mock.calls[0]![0]).toMatchObject({ params: {}, query: { page: 'x' } })
    expect(loader.mock.calls[0]![0]).not.toHaveProperty('search')
    // Its data is that of the whole query, as on every route without a `search`.
    await router.push('/list?page=z')
    expect(loader.mock.calls[1]![0]).toMatchObject({ query: { page: 'z' } })
  })

  it('becomes one, and stops being one, when the module is edited', async () => {
    const search = _lazyExportedSearch(() => Promise.resolve({ search: 'a' }), 'list.tsx')
    const routes: RouteRecord[] = [{ path: '/list', component: Page, search }]
    await search._defineSearch.load!()
    const address = () => search._defineSearch.address(routes[0]!, resolveRoute('/list?page=2', routes))
    expect(address()).toEqual({ path: '/list', params: {}, query: { page: '2' } })
    search._defineSearch.set!(defineSearch(paged))
    expect(address()).toEqual({ path: '/list', params: {}, search: { page: 2 } })
    search._defineSearch.set!(1)
    expect(address()).toEqual({ path: '/list', params: {}, query: { page: '2' } })
    search._defineSearch.set!(paged)
    expect(resolvePage('/list?page=2', routes).matched).toEqual([])
    search._defineSearch.set!(defineSearch(paged))
    expect(resolvePage('/list?page=2', routes).search).toEqual({ page: 2 })
  })

  it('production ignores it without a word, and gives a short reason for a check that does not run', () => {
    vi.stubEnv('NODE_ENV', 'production')
    expect(_exportedSearch(signal(''))).toBeUndefined()
    // The last one is the `defineSearch` of `@pyreon/url-state`: it brings nothing for a route.
    for (const exported of [paged, team, defineOwnSearch(paged)]) {
      const routes: RouteRecord[] = [{ path: '/list', component: Page, search: _exportedSearch(exported)! }]
      expect(resolvePage('/list?page=2&team=x', routes).matched).toEqual([])
      expect(_searchProblem('/list', routes)).toBe('[Pyreon Router] `defineSearch` did not make this `search`.')
    }
    expect(warn).not.toHaveBeenCalled()
  })
})

describe('the not-found page in place of a refused address', () => {
  const NotFound = () => h('p', null, 'nothing here')

  it('leaves out a layout that refuses it too, and keeps what the others read', () => {
    const routes: RouteRecord[] = [
      {
        path: '/',
        component: Page,
        search: defineSearch(paged),
        children: [{ path: '/in', component: Page, search: defineSearch(team), notFoundComponent: NotFound, children: [{ path: '/in/a', component: Page }] }],
      },
    ]
    for (const path of ['/in/a?page=2', '/in/unknown?page=2']) {
      const shown = resolvePage(path, routes)
      expect(shown.isNotFound).toBe(true)
      expect(shown.matched.map((r) => r.path)).toEqual(['/', expect.any(String)])
      expect(shown.search).toEqual({ page: 2 })
    }
    expect(resolvePage('/in/unknown?page=2&team=x', routes).search).toEqual({ page: 2, team: 'x' })
  })

  it('is the same one when a loader says there is nothing', async () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      {
        path: '/in',
        component: Page,
        search: defineSearch(team),
        notFoundComponent: NotFound,
        children: [{ path: '/in/list', component: Page }],
      },
      // Beside the layout, so its own address is not refused.
      { path: '/in/:id', component: Page, loader: () => notFound() },
    ]
    const router = createRouter({ routes, url: '/in/7' }) as RouterInstance
    await preloadRoute(router, '/in/7')
    const shown = router.currentRoute()
    expect(shown.isNotFound).toBe(true)
    expect(shown.matched.length).toBeGreaterThan(0)
    expect(shown.matched.some((record) => record.search)).toBe(false)
    expect(shown.search).toEqual({})
  })

  it('is the page of the nearest catch-all route, as for a path without a route', () => {
    const list = (path: string): RouteRecord => ({ path, component: Page, search: defineSearch(team), meta: { title: 'list' } })
    const rest = (path: string, extra: Partial<RouteRecord> = {}): RouteRecord => ({ path, component: Page, meta: { title: path }, ...extra })
    const all = [rest('*'), rest('/:rest*'), rest('/de/:rest*', { search: defineSearch(paged) })]
    const shown = (path: string, routes: RouteRecord[]) => {
      const { params, search, matched, isNotFound } = resolvePage(path, routes)

      return { page: matched.at(-1)?.path, params, search, isNotFound }
    }
    const routes = [list('/list'), list('/de/list'), list('/de/in/:id'), rest('/:id'), ...all]
    for (const path of ['/list', '/no/such']) {
      expect(shown(`${path}?page=2`, routes)).toEqual({ page: '/:rest*', params: { rest: path.slice(1) }, search: {}, isNotFound: undefined })
    }
    for (const rest of ['list', 'in/7', 'no/such']) {
      expect(shown(`/de/${rest}?page=2`, routes)).toEqual({ page: '/de/:rest*', params: { rest }, search: { page: 2 }, isNotFound: undefined })
    }
    // One that refuses the address too is no page for it: the next one is, or none.
    const strict = rest('/:rest*', { search: defineSearch(team) })
    expect(shown('/list', [list('/list'), strict, rest('*')])).toMatchObject({ page: '*', params: {} })
    expect(shown('/any', [strict, rest('*')])).toMatchObject({ page: '*', params: {} })
    expect(shown('/list', [list('/list'), strict])).toMatchObject({ page: undefined })
    // Not a page with a parameter of its own.
    expect(shown('/list', [list('/list'), rest('/:id')])).toMatchObject({ page: undefined })
  })

  it('is what a path without a route shows, whatever the app has', () => {
    const list: RouteRecord = { path: '/list/:id', component: Page, search: defineSearch(team), meta: { title: 'list' } }
    const all: RouteRecord = { path: '*', component: Page, meta: { title: 'any' }, search: defineSearch(paged) }
    const strict: RouteRecord = { ...all, path: '(.*)', search: defineSearch(team), children: [{ path: '*', component: Page }] }
    const under: RouteRecord = { path: '/', component: Page, notFoundComponent: NotFound, children: [list] }
    for (const routes of [[list], [list, all], [all, list], [under], [under, all], [list, strict]]) {
      const { path, ...shown } = resolvePage('/list/7?page=2#row', routes)
      const { path: other, ...unknown } = resolvePage('/some/where?page=2#row', routes)
      expect([path, other]).toEqual(['/list/7', '/some/where'])
      expect(shown).toEqual(unknown)
      expect(shown.matched).not.toContain(list)
    }
  })

  it('has no problem to report for a path without a route', () => {
    const routes: RouteRecord[] = [{ path: '/in', component: Page, search: defineSearch(team), notFoundComponent: NotFound }]
    expect(_searchProblem('/in', routes)).toContain('"/in" is not found at an address without parameters')
    const under: RouteRecord[] = [
      { path: '/', component: Page, search: defineSearch(team), notFoundComponent: NotFound, children: [{ path: '/in', component: Page }] },
    ]
    expect(_searchProblem('/in', under)).toContain('"/" is not found')
    expect(_searchProblem('/unknown', under)).toBeUndefined()
    expect(_searchProblem('/in?team=x', routes)).toBeUndefined()
  })
})

// A build tool and the app it built each have a copy of the router: the values
// come from one, and the other asks them.
it('is understood by another copy of the router', async () => {
  vi.resetModules()
  const other = await import('../search')
  expect(other.defineSearch).not.toBe(defineSearch)
  const routes: RouteRecord[] = [
    { path: '/list', component: Page, search: other.defineSearch(paged) as RouteSearch },
    { path: '/in', component: Page, search: other.defineSearch(team) as RouteSearch },
    { path: '/later', component: Page, search: other.lazySearch(() => Promise.resolve(paged)) as RouteSearch },
    { path: '*', component: Page },
  ]
  expect(resolvePage('/list?page=4', routes).search).toEqual({ page: 4 })
  expect(resolvePage('/in', routes)).toMatchObject({ matched: [{ path: '*' }] })
  expect(_searchProblem('/in', routes)).toContain('"/in" is not found')

  const router = createRouter({ routes, url: '/later?page=5' }) as RouterInstance
  await router.preloadComponents('/later?page=5')
  expect(router.currentRoute().search).toEqual({ page: 5 })
})
