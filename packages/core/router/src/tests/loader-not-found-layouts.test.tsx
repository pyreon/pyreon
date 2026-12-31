/**
 * The not-found page of a loader stands in the layouts of its own page: the
 * same page on the server, in a browser that takes over the server's page and
 * after a click. A route group has the path of what is around it, so a path
 * alone can name the not-found page of another folder.
 */
import { lazy } from '@pyreon/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { guardNotFoundPages } from '../guard-not-found'
import { hydrateLoaderData, serializeLoaderData } from '../loader'
import { _readAddress, notFoundAt } from '../match'
import { notFound } from '../not-found'
import { createRouter } from '../router'
import { preloadRoute } from '../server-loaders'
import type { RouteComponent, RouteRecord, RouterInstance, RouterOptions } from '../types'

const named = (name: string): RouteComponent => Object.assign(() => null, { label: name })
/** As in a browser, which gets the code of a route when it is needed. */
const namedLater = (name: string): RouteComponent => Object.assign(lazy(async () => ({ default: () => null })), { label: name })

const none = (): never => notFound()

type Make = (name: string) => RouteComponent

const page = (path: string, more: Partial<RouteRecord> = {}): RouteRecord => ({ path, component: named(path), ...more })

/** A layout. With `has`, it has a not-found page. */
const layout = (as: Make, name: string, path: string, has: boolean, children: RouteRecord[]): RouteRecord => ({
  path,
  component: as(name),
  children,
  ...(has && { notFoundComponent: named(`nothing in ${name}`) as never }),
})

/** The names of the layouts and of the page in them. */
const shown = (router: RouterInstance): string[] =>
  router.currentRoute().matched.map(({ component }) => (component as { label?: string }).label ?? '?')

const make = (routes: RouteRecord[], url: string, more: Partial<RouterOptions> = {}): RouterInstance =>
  createRouter({ routes, url, mode: 'history', ...more }) as RouterInstance

const sent = (router: RouterInstance): unknown => JSON.parse(JSON.stringify(serializeLoaderData(router)))

/** What is shown at `address` when the page there finds nothing, everywhere it can be asked for. */
async function everywhere(routesOf: (as: Make, step: Partial<RouteRecord>) => RouteRecord[], address: string, base = ''): Promise<Record<string, string[]>> {
  const options = { base, guardNotFound: guardNotFoundPages() }
  const isAt = (router: RouterInstance): boolean => router.currentRoute().isNotFound === true && router.currentRoute().path === _readAddress(address)

  const server = make(routesOf(named, { loader: none }), base + address, options)
  await preloadRoute(server, address)
  expect(isAt(server)).toBe(true)

  const browser = make(routesOf(namedLater, { loader: none }), base + address, options)
  hydrateLoaderData(browser, sent(server))
  expect(isAt(browser)).toBe(true)

  const click = make([...routesOf(namedLater, { loader: none }), page('/start')], `${base}/start`, options)
  expect(await click.push(address)).toBe('committed')
  expect(isAt(click)).toBe(true)

  // A guard of the page itself asks the same question.
  const guarded = make([...routesOf(namedLater, { beforeEnter: none }), page('/start')], `${base}/start`, options)
  await guarded.push(address)

  return { server: shown(server), browser: shown(browser), click: shown(click), guard: guarded.currentRoute().isNotFound ? shown(guarded) : [] }
}

interface Place {
  what: string
  address: string
  routes: (as: Make, step: Partial<RouteRecord>) => RouteRecord[]
  expected: string[]
  /** Where a guard in place of the loader stands above another page. */
  guard?: string[]
}

const PLACES: Place[] = [
  {
    what: 'a layout around the page',
    address: '/shop/items/9',
    routes: (as, step) => [layout(as, 'site', '/', true, [layout(as, 'shop', '/shop', true, [page('/shop/items/:id', step)])])],
    expected: ['site', 'shop', 'nothing in shop'],
  },
  {
    what: 'the site, when the layout of the folder has none',
    address: '/shop/items/9',
    routes: (as, step) => [layout(as, 'site', '/', true, [layout(as, 'shop', '/shop', false, [page('/shop/items/:id', step)])])],
    expected: ['site', 'nothing in site'],
  },
  {
    what: 'the site, beside a group with a layout for the same folder',
    address: '/admin/export',
    routes: (as, step) => [layout(as, 'site', '/', true, [page('/admin/export', step), layout(as, 'admin', '/admin', true, [page('/admin')])])],
    expected: ['site', 'nothing in site'],
  },
  {
    what: 'no layout, beside a group with a layout for the same folder',
    address: '/admin/export',
    routes: (as, step) => [page('/admin/export', step), layout(as, 'admin', '/admin', true, [page('/admin')])],
    expected: [],
  },
  {
    what: 'the second of two groups',
    address: '/dash',
    routes: (as, step) => [
      layout(as, 'marketing', '/', true, [page('/'), page('/about')]),
      layout(as, 'app', '/', true, [page('/dash', step)]),
    ],
    expected: ['app', 'nothing in app'],
  },
  {
    what: 'a group, beside a layout for the folder of its page',
    address: '/docs/foo',
    routes: (as, step) => [layout(as, 'docs', '/docs', true, [page('/docs')]), layout(as, 'app', '/', true, [page('/docs/:x', step)])],
    expected: ['app', 'nothing in app'],
  },
  {
    what: 'a layout without a page for its own address',
    address: '/docs/start',
    routes: (as, step) => [layout(as, 'docs', '/docs', true, [page('/docs/start', step), page('/docs/more')]), layout(as, 'app', '/', true, [page('/dash')])],
    expected: ['docs', 'nothing in docs'],
  },
  {
    what: 'a language with a parameter, beside one that is written out',
    address: '/de/items/9',
    routes: (as, step) => [layout(as, 'german', '/de', true, [page('/de')]), layout(as, 'language', '/:lang', true, [page('/:lang/items/:id', step)])],
    expected: ['language', 'nothing in language'],
  },
  {
    what: 'the site, for its page for every address',
    address: '/admin/unknown',
    routes: (as, step) => [layout(as, 'site', '/', true, [page('/:rest*', step), layout(as, 'admin', '/admin', true, [page('/admin')])])],
    expected: ['site', 'nothing in site'],
  },
  {
    what: 'a layout with a parameter, beside another one for the same folder',
    address: '/1/items/9',
    routes: (as, step) => [
      layout(as, 'site', '/', true, [layout(as, 'user', '/:user', true, [page('/:user')]), layout(as, 'shop', '/:shop', true, [page('/:shop/items/:id', step)])]),
    ],
    expected: ['site', 'shop', 'nothing in shop'],
  },
  {
    what: 'a layout whose path starts at the one around it',
    address: '/app/shop/9',
    routes: (as, step) => [layout(as, 'site', '/', true, [layout(as, 'app', '/app', true, [layout(as, 'shop', 'shop', true, [page(':id', step)])])])],
    expected: ['site', 'app', 'shop', 'nothing in shop'],
  },
  {
    what: 'a layout whose name is written in two ways',
    address: '/caf%C3%A9/9',
    routes: (as, step) => [layout(as, 'site', '/', true, [layout(as, 'cafe', '/caf%C3%A9', true, [page('/café/:id', step)])])],
    expected: ['site', 'cafe', 'nothing in cafe'],
  },
  {
    what: 'a layout with a # in its name, beside a group for the same folder',
    address: '/c%23/9',
    routes: (as, step) => [
      layout(as, 'site', '/', true, [layout(as, 'group', '/c#', true, [page('/c#/more')]), layout(as, 'sharp', '/c#', true, [page('/c#/:id', step)])]),
    ],
    expected: ['site', 'sharp', 'nothing in sharp'],
  },
  {
    what: 'a layout at its other path',
    address: '/laden/9',
    routes: (as, step) => [layout(as, 'app', '/', true, [page('/dash')]), { ...layout(as, 'shop', '/shop', true, [page(':id', step)]), alias: '/laden' }],
    expected: ['shop', 'nothing in shop'],
  },
  {
    what: 'the site, beside a group whose layout for the same folder has no page',
    address: '/empty/x',
    routes: (as, step) => [layout(as, 'site', '/', true, [page('/empty/x', step), { ...layout(as, 'empty', '/empty', true, []), layout: true }])],
    expected: ['site', 'nothing in site'],
  },
  {
    what: 'a layout without any page, for what its own loader does not find',
    address: '/empty',
    routes: (as, step) => [layout(as, 'site', '/', true, [page('/'), { ...layout(as, 'empty', '/empty', true, []), layout: true, ...step }])],
    expected: ['site', 'empty', 'nothing in empty'],
    // A guard decides about its own layout too.
    guard: ['site', 'nothing in site'],
  },
]

describe('what a loader does not find is shown in', () => {
  // Development names a layout that has no page for its own address.
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
  afterEach(() => void vi.restoreAllMocks())

  it.each(PLACES)('$what', async ({ routes, address, expected, guard = expected }) => {
    const all = { server: expected, browser: expected, click: expected, guard }
    expect(await everywhere(routes, address)).toEqual(all)
    expect(await everywhere(routes, address, '/app')).toEqual(all)
  })
})

it.each<[string, Partial<RouteRecord>, string | null]>([
  ['a page', {}, '/'],
  ['a page with an empty list of children', { children: [] }, '/'],
  ['a layout', { layout: true }, null],
  ['a layout with an empty list of children', { layout: true, children: [] }, null],
  ['a route with children', { children: [page('/a')] }, null],
])('for a page beside it, only the not-found page of a page counts: %s', (_what, more, expected) => {
  const beside = page('/about')
  const routes = [page('/', { ...more, notFoundComponent: named('nothing') as never }), beside]
  expect(notFoundAt([beside], routes)).toBe(expected)
})

/** mulberry32 */
const randomOf = (seed: number) => {
  let a = seed

  return (below: number): number => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) % below
  }
}

it('is the innermost layout around the page that has one, in any tree of routes', async () => {
  const seen = new Set<string>()
  const answers = new Set<number>()
  for (let seed = 1; seed <= 400; seed++) {
    const random = randomOf(seed)
    let names = 0
    const pages: { address: string; expected: string[] }[] = []
    /** Layouts in `path`, some with a part of their own and some without, and a page in each. */
    const inside = (path: string, around: { name: string; has: boolean }[], depth: number): RouteRecord[] => {
      const address = `${path === '/' ? '' : path}/p${names++}`
      const own = around.findLastIndex(({ has }) => has)
      pages.push({ address, expected: own < 0 ? [] : [...around.slice(0, own + 1).map(({ name }) => name), `nothing in ${around[own]!.name}`] })
      const groups = Array.from({ length: depth === 0 ? 0 : random(3) }, (): RouteRecord => {
        const name = `l${names++}`
        const its = ['', '', '/a', '/b'][random(4)]!
        const its_path = `${path === '/' ? '' : path}${its}` || '/'
        const has = random(3) > 0

        return layout(named, name, its_path, has, inside(its_path, [...around, { name, has }], depth - 1))
      })

      return random(2) ? [page(address, { loader: none }), ...groups] : [...groups, page(address, { loader: none })]
    }
    const routes = inside('/', [], 3)
    const tree = JSON.stringify(routes, (key, value) => (key === 'notFoundComponent' ? 1 : value))
    if (seen.has(tree)) continue
    seen.add(tree)
    for (const { address, expected } of pages) {
      const server = make(routes, address)
      await preloadRoute(server, address)
      expect(shown(server), `${address} in ${tree}`).toEqual(expected)
      answers.add(expected.length)
    }
  }
  expect(seen.size).toBeGreaterThan(200)
  expect([...answers].sort()).toEqual([0, 2, 3, 4])
})

describe('a not-found page that is named by a path is the same one at every address', () => {
  /** The page a server shows at `at` for the one of `folder`, and what a browser makes of its answer. */
  const named404 = async (routes: (as: Make) => RouteRecord[], folder: string, at: string): Promise<string[][]> => {
    const server = make(routes(named), at)
    server._guardNotFound = { path: at, at: folder }
    await server.preloadComponents(at)
    const browser = make(routes(namedLater), at)
    hydrateLoaderData(browser, { __pyreonNotFound: folder })
    const first = shown(browser)
    await browser.isReady()
    expect([server, browser].map((router) => router.currentRoute())).toMatchObject([server, browser].map(() => ({ path: at, isNotFound: true })))

    return [shown(server), first, shown(browser)]
  }

  // The `404.html` of a static build is made at its own address.
  it.each(['/404.html', '/dash', '/unknown'])('that of a group, at %s, which another group may have', async (address) => {
    const routes = (as: Make) => [layout(as, 'marketing', '/', true, [page('/')]), layout(as, 'app', '/', false, [page('/dash')])]
    const expected = ['marketing', 'nothing in marketing']
    expect(await named404(routes, '/', address)).toEqual([expected, expected, expected])
  })

  it.each(['/docs/404.html', '/docs/foo'])('that of a folder, at %s, which is a page of another folder', async (address) => {
    const routes = (as: Make) => [layout(as, 'docs', '/docs', true, [page('/docs')]), layout(as, 'app', '/', true, [page('/docs/:x')])]
    const expected = ['docs', 'nothing in docs']
    expect(await named404(routes, '/docs', address)).toEqual([expected, expected, expected])
  })
})
