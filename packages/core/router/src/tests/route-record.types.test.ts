/** Compile-time tests: what a route has to say. */
import type { ComponentFn } from '@pyreon/core'
import { describe, expectTypeOf, it } from 'vitest'
import type { RouteMeta, RouteRecord } from '../types'

const Page: ComponentFn = () => null

describe('RouteRecord', () => {
  it('is a page, a layout, a group of routes or a redirect', () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Page },
      { path: '/shop', component: Page, children: [{ path: 'cart', component: Page }] },
      { path: '/admin', beforeEnter: () => true, loader: async () => 1, children: [{ path: 'users', component: Page }] },
      { path: '/old', redirect: '/shop' },
      { path: '/older', redirect: (to) => `/shop${to.path}` },
    ]
    expectTypeOf(routes).toEqualTypeOf<RouteRecord[]>()
    expectTypeOf<RouteRecord['component']>().extract<undefined>().toEqualTypeOf<undefined>()
  })

  it('shows something', () => {
    // @ts-expect-error neither a component, nor children, nor a redirect
    const empty: RouteRecord = { path: '/empty', meta: { title: 'Empty' } }
    const nested: RouteRecord = {
      path: '/admin',
      // @ts-expect-error the same below a group
      children: [{ path: 'users' }],
    }
    expectTypeOf([empty, nested]).toEqualTypeOf<RouteRecord[]>()
  })

  it('says in its meta what the browser starts, also for its not-found page', () => {
    const routes: RouteRecord[] = [
      { path: '/', component: Page, meta: { hydrate: 'app' }, notFoundComponent: Page, notFoundMeta: { hydrate: 'islands' } },
      { path: '/help', component: Page, meta: { hydrate: 'islands' } },
      // @ts-expect-error no such kind of page
      { path: '/other', component: Page, meta: { hydrate: 'island' } },
    ]
    expectTypeOf(routes).toEqualTypeOf<RouteRecord[]>()
    expectTypeOf<RouteMeta['hydrate']>().toEqualTypeOf<'islands' | 'app' | undefined>()
  })
})
