import type { ComponentFn } from '@pyreon/core'
import { h } from '@pyreon/core'
import type { RouteRecord } from '@pyreon/router'
import { RouterView } from '@pyreon/router'
import { createHandler } from '../handler'
import type { Middleware } from '../middleware'
import { hasRouteGate } from '../route-gate'

// A page behind a route guard answers one request, so its response lets no
// shared cache keep it, whatever the app's middleware set.
const App: ComponentFn = () => h('main', null, h(RouterView, null))
const Page: ComponentFn = () => h('p', null, 'page')
const cached: Middleware = (ctx) => void ctx.headers.set('cache-control', 'public, max-age=60, s-maxage=600')

const route = (extra: Partial<RouteRecord>): RouteRecord => ({ path: '/page', component: Page, ...extra }) as RouteRecord

test('hasRouteGate: a guard or middleware, one or a list; an empty list is none', () => {
  const step = () => undefined
  for (const extra of [{ beforeEnter: step }, { beforeEnter: [step] }, { middleware: step }, { middleware: [step] }]) expect(hasRouteGate(route(extra))).toBe(true)
  for (const extra of [{}, { beforeEnter: [] }, { middleware: [] }, { beforeLeave: step }]) expect(hasRouteGate(route(extra))).toBe(false)
})

for (const mode of ['string', 'stream'] as const) {
  describe(`createHandler (${mode}): a page behind a guard`, () => {
    const control = async (routes: RouteRecord[]) => {
      const res = await createHandler({ App, routes, mode, middleware: [cached] })(new Request('http://localhost/page'))
      await res.text()

      return res.headers.get('cache-control')
    }

    test.each<[string, RouteRecord[]]>([
      ['allowed by its guard', [route({ beforeEnter: () => true })]],
      ['refused by its guard', [route({ beforeEnter: () => false })]],
      ['allowed by route middleware', [route({ middleware: () => undefined })]],
      ['under a layout with a guard', [{ path: '/', component: () => h(RouterView, null), beforeEnter: () => true, children: [route({})] }]],
    ])('is private: %s', async (_name, routes) => {
      expect(await control(routes)).toBe('private, max-age=60')
    })

    test('a page without one keeps the header it was given', async () => {
      expect(await control([route({ beforeEnter: [] })])).toBe('public, max-age=60, s-maxage=600')
    })
  })
}
