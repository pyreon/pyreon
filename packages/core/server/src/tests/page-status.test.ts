/**
 * The status of a page says what its navigation came to (#5542): a refused page
 * is not a `200` with nothing in it, and neither is an address without a route.
 * A guard's `notFound()` shows the app's not-found page (#5114).
 */
import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import type { RouteRecord } from '@pyreon/router'
import { createRouter, notFound, redirect, RouterView } from '@pyreon/router'
import { guardNotFoundPages } from '@pyreon/router/guard-not-found'
import { _guardedInBuild } from '../guarded-in-build'
import { createHandler } from '../handler'
import { renderPage } from '../render-page'

const App: ComponentFn = () => h('main', null, h(RouterView, null))
const Layout: ComponentFn = () => h('section', null, 'LAYOUT ', h(RouterView, null))
const Home: ComponentFn = () => h('p', null, 'home')

const Secret: ComponentFn = () => {
  useHead({ title: 'SECRET TITLE' })

  return h('p', null, 'SECRET')
}

const refuse = (): false => false
const loader = vi.fn(async () => ({ secret: 'SECRET DATA' }))

const routes = (extra: RouteRecord[] = []): RouteRecord[] => [
  { path: '/', component: Home },
  { path: '/page', component: Secret, loader, beforeEnter: refuse },
  { path: '/middleware', component: Secret, loader, middleware: refuse },
  { path: '/layout', component: Layout, beforeEnter: refuse, loader, children: [{ path: 'child', component: Secret, loader }] },
  { path: '/below', component: Layout, children: [{ path: 'child', component: Secret, loader, beforeEnter: refuse }] },
  { path: '/no-post', component: Home, loader: async () => notFound() },
  { path: '/hidden', component: Secret, loader, beforeEnter: () => notFound() },
  { path: '/hidden-middleware', component: Secret, loader, middleware: () => notFound() },
  ...extra,
]

const withNotFoundPage: RouteRecord[] = [
  { path: '/', component: Layout, notFoundComponent: () => h('p', null, 'NOT FOUND PAGE'), children: routes() },
]

const REFUSED = ['/page', '/page?x=1', '/middleware', '/layout/child', '/below/child']

describe.each(['string', 'stream'] as const)('the status of a page (%s)', (mode) => {
  const ask = async (path: string, tree = routes(), init: RequestInit = {}, headers: Record<string, string> = {}) => {
    const middleware = [({ headers: set }: { headers: Headers }) => Object.entries(headers).forEach(([k, v]) => set.set(k, v))]
    const res = await createHandler({ App, mode, routes: tree, middleware })(new Request(`http://localhost${path}`, init))

    return { status: res.status, cache: res.headers.get('cache-control'), res, body: await res.text() }
  }

  beforeEach(() => loader.mockClear())

  it.each(REFUSED)('a refused page is a 403 that nobody stores, without anything of the page: %s', async (path) => {
    const { status, cache, body } = await ask(path)
    expect([status, cache]).toEqual([403, 'private, no-store'])
    expect(body).not.toMatch(/SECRET|LAYOUT/)
    expect(loader).not.toHaveBeenCalled()
    // The app starts: a client navigation from here works.
    expect(body).toContain('<main>')
    expect(body).toContain('entry-client')
  })

  it('takes a 403 out of shared caches also when middleware shares every page', async () => {
    const shared = { 'cache-control': 'public, s-maxage=600', 'cdn-cache-control': 'max-age=600', 'x-own': 'yes' }
    const { res, cache } = await ask('/page', routes(), {}, shared)
    expect([cache, res.headers.get('cdn-cache-control'), res.headers.get('x-own')]).toEqual(['private, no-store', null, 'yes'])
    expect((await ask('/', routes(), {}, shared)).cache).toBe('public, s-maxage=600')
  })

  it.each(['/hidden', '/hidden?x=1', '/hidden-middleware'])('the not-found page of a guard is a 404 that nobody stores: %s', async (path) => {
    const shared = { 'cache-control': 'public, s-maxage=600', 'cdn-cache-control': 'max-age=600' }
    const { status, cache, res, body } = await ask(path, withNotFoundPage, {}, shared)
    expect([status, cache, res.headers.get('cdn-cache-control')]).toEqual([404, 'private, no-store', null])
    expect(body).toContain('NOT FOUND PAGE')
    expect(body).not.toContain('SECRET')
    expect(loader).not.toHaveBeenCalled()
    // The same page for everybody: no guard decided it.
    for (const open of ['/no-post', '/nope']) expect(await ask(open, withNotFoundPage, {}, shared)).toMatchObject({ status: 404, cache: 'public, s-maxage=600' })
  })

  it('an address without a route is a 404, with and without a not-found page', async () => {
    const [bare, page] = [await ask('/nope'), await ask('/nope', withNotFoundPage)]
    expect([bare.status, page.status]).toEqual([404, 404])
    expect(page.body).toContain('NOT FOUND PAGE')
  })

  it('HEAD has the status and the headers of GET', async () => {
    const [refused, unknown] = [await ask('/page', routes(), { method: 'HEAD' }), await ask('/nope', routes(), { method: 'HEAD' })]
    expect([refused.status, refused.cache, refused.body]).toEqual([403, 'private, no-store', ''])
    expect([unknown.status, unknown.body]).toEqual([404, ''])
  })

  it('leaves the other answers alone', async () => {
    expect(await ask('/')).toMatchObject({ status: 200, cache: null })
    expect((await ask('/no-post')).status).toBe(404)
    // An app without routes answers every address itself.
    expect((await ask('/anything', [])).status).toBe(200)
  })
})

it('a guard of the router refuses like one of a route', async () => {
  const router = () => createRouter({ routes: routes(), mode: 'history', url: '/', beforeEach: [refuse] })
  expect(await renderPage(App, router, '/')).toMatchObject({ kind: 'html', status: 403, denied: true })
})

it.each<[string, number, boolean]>([
  ['/', 200, false],
  ['/nope', 404, false],
  ['/no-post', 404, false],
  ['/page', 403, true],
  ['/hidden', 404, true],
])('renderPage says whether a guard decided the answer: %s', async (path, status, denied) => {
  const router = () => createRouter({ routes: withNotFoundPage, mode: 'history', url: path, guardNotFound: guardNotFoundPages() })
  expect(await renderPage(App, router, path)).toMatchObject({ kind: 'html', status, denied })
})

describe('a page that a build renders for a file', () => {
  const built = async (record: Partial<RouteRecord>) => {
    const router = createRouter({ routes: [{ path: '/page', component: Secret, ...record }], mode: 'history', url: '/page' })
    const { kind } = await renderPage(App, router, '/page')

    return _guardedInBuild(router, kind === 'redirect' ? 'redirect' : 'page')
  }

  it.each<[string, Partial<RouteRecord>, 'browser' | 'nobody' | undefined]>([
    ['refused by a guard', { beforeEnter: refuse }, 'browser'],
    ['refused by route middleware', { middleware: refuse }, 'browser'],
    ['sent elsewhere by a guard', { beforeEnter: () => '/sign-in' }, 'browser'],
    ['refused, islands-only', { beforeEnter: refuse, meta: { hydrate: 'islands' } as never }, 'nobody'],
    ['let through', { beforeEnter: () => true }, undefined],
    ['let through, sent elsewhere by its loader', { beforeEnter: () => true, loader: async () => redirect('/new') }, undefined],
    ['with a redirect of its own', { beforeEnter: refuse, redirect: '/new' }, undefined],
  ])('%s: who runs the guard again', async (_, record, asks) => {
    expect(await built(record)).toBe(asks)
  })
})
