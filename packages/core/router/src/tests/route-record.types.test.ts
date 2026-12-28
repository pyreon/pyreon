/** Compile-time tests: what a route has to say. */
import type { ComponentFn } from '@pyreon/core'
import { describe, expectTypeOf, it } from 'vitest'
import type { RouteRecord } from '../types'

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
})
