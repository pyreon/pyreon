/**
 * @vitest-environment happy-dom
 *
 * zero keys loader results on the query parameters each loader reads
 * (`queryReadKeys()`, a separate router value) whenever its routes have
 * client loaders: a layout loader that never reads the query is not re-run by
 * a child page's search. (A DOM-less router keys every run on the whole
 * query: there is no later client navigation for a narrow key to serve.)
 */
import type { RouteRecord } from '@pyreon/router'
import { describe, expect, it } from 'vitest'
import { createApp } from '../app'

describe('createApp — loader keys follow what each loader reads', () => {
  it('a layout loader that reads no query parameter runs once across query-only navigations', async () => {
    let layoutRuns = 0
    let pageRuns = 0
    const routes: RouteRecord[] = [
      { path: '/', component: () => null },
      {
        path: '/shop',
        component: () => null,
        loader: () => {
          layoutRuns++
          return { categories: ['a'] }
        },
        children: [
          {
            path: 'list',
            component: () => null,
            loader: ({ query }) => {
              pageRuns++
              return { page: query.page }
            },
          },
        ],
      },
    ]
    const { router } = createApp({ routes, routerMode: 'hash', url: '/' })
    await router.push('/shop/list?page=1')
    await router.push('/shop/list?page=2')
    await router.push('/shop/list?page=2&utm_source=x')
    expect(layoutRuns).toBe(1)
    expect(pageRuns).toBe(2)
  })
})
