import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { notFound, redirect, RouterView } from '@pyreon/router'
import { createHandler } from '../handler'
import type { Middleware } from '../middleware'
import { hasRouteGate } from '../route-gate'

// A page behind a route guard answers one request, so its response lets no
// shared cache keep it, whatever the app's middleware set.
const App: ComponentFn = () => h('main', null, h(RouterView, null))
const Page: ComponentFn = () => h('p', null, 'page')

const cached: Middleware = (ctx) => {
  ctx.headers.set('cache-control', 'public, max-age=60, s-maxage=600')
  ctx.headers.set('cdn-cache-control', 'max-age=900')
}

const route = (extra: Partial<RouteRecord>): RouteRecord => ({ path: '/page', component: Page, ...extra }) as RouteRecord

test('hasRouteGate: a guard or middleware, one or a list; an empty list, null and false are none', () => {
  const step = () => undefined
  for (const extra of [{ beforeEnter: step }, { beforeEnter: [step] }, { middleware: step }, { middleware: [step] }]) expect(hasRouteGate(route(extra))).toBe(true)
  for (const extra of [{}, { beforeEnter: [] }, { middleware: [] }, { beforeLeave: step }]) expect(hasRouteGate(route(extra))).toBe(false)
  // Written without types, or by a condition: the router runs none of these.
  for (const none of [null, false, undefined]) expect(hasRouteGate({ path: '/page', beforeEnter: none, middleware: none } as unknown as RouteRecord)).toBe(false)
})

for (const mode of ['string', 'stream'] as const) {
  describe(`createHandler (${mode}): a page behind a guard`, () => {
    const answer = async (routes: RouteRecord[], middleware: Middleware[] = [cached]) => {
      const res = await createHandler({ App, routes, mode, middleware })(new Request('http://localhost/page'))
      await res.text()

      return { status: res.status, control: res.headers.get('cache-control'), cdn: res.headers.get('cdn-cache-control') }
    }

    test.each<[string, RouteRecord[]]>([
      ['allowed by its guard', [route({ beforeEnter: () => true })]],
      ['allowed by route middleware', [route({ middleware: () => undefined })]],
      ['under a layout with a guard', [{ path: '/', component: () => h(RouterView, null), beforeEnter: () => true, children: [route({})] }]],
    ])('is private: %s', async (_name, routes) => {
      expect(await answer(routes)).toEqual({ status: 200, control: 'private, max-age=60', cdn: null })
    })

    test('is stored nowhere when its guard refuses it', async () => {
      expect(await answer([route({ beforeEnter: () => false })])).toEqual({ status: 403, control: 'private, no-store', cdn: null })
    })

    test('a page without one keeps the header it was given', async () => {
      const kept = { status: 200, control: 'public, max-age=60, s-maxage=600', cdn: 'max-age=900' }
      expect(await answer([route({ beforeEnter: [] })])).toEqual(kept)
    })

    test('without a header of its own it is private, no-cache', async () => {
      expect(await answer([route({ beforeEnter: () => true })], [])).toMatchObject({ control: 'private, no-cache' })
    })

    // What the preload ends with, before there is a page.
    test.each<[string, number, string, Partial<RouteRecord>]>([
      ['its loader calls notFound()', 404, 'max-age=60', { beforeEnter: () => true, loader: () => notFound() }],
      ['its guard calls notFound()', 404, 'no-store', { beforeEnter: () => notFound() }],
      ['its guard answers a path', 307, 'no-cache', { beforeEnter: () => '/login' }],
      ['its guard calls redirect()', 307, 'no-cache', { beforeEnter: () => redirect('/login') }],
      ['its loader redirects for good', 301, 'no-cache', { beforeEnter: () => true, loader: () => redirect('/moved', 301) }],
    ])('is private when %s', async (_name, status, rest, extra) => {
      const layout = { path: '/', component: () => h(RouterView, null), notFoundComponent: () => h('p', null, 'none'), children: [route(extra)] }
      expect(await answer([layout, { path: '/login', component: Page }])).toEqual({ status, control: `private, ${rest}`, cdn: null })
    })
  })
}
