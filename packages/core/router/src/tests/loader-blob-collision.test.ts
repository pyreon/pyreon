// @vitest-environment happy-dom
/**
 * Same-path collision in the SSR hydration blob (review follow-up to the
 * data-endpoint collision fix): a layout and its index page share a path,
 * and plain path-keying last-wins-overwrote one record's data. The blob
 * keys the first record at a path bare and subsequent same-path records as
 * `path#<occurrence>` (more cases: `loader-data-per-loader.test.ts`).
 */
import { h } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import { createRouter } from '../router'
import { hydrateLoaderData, serializeLoaderData } from '../loader'
import type { RouteRecord, RouterInstance } from '../types'

const C = () => h('div', null, 'x')

function chainRoutes() {
  const page = { path: '/dash', component: C } as RouteRecord
  const layout = { path: '/dash', component: C, children: [page] } as RouteRecord
  return { layout, page, routes: [layout] }
}

describe('hydration blob — same-path layout+page collision', () => {
  it('serialize emits DISTINCT keys for same-path records, hydrate maps them back', () => {
    const { layout, page, routes } = chainRoutes()
    const server = createRouter({ routes, mode: 'history', url: '/dash' }) as RouterInstance
    server._loaderData.set(layout, { who: 'LAYOUT' })
    server._loaderData.set(page, { who: 'PAGE' })
    const blob = serializeLoaderData(server)
    expect(blob['/dash']).toEqual({ who: 'LAYOUT' })
    expect(blob['/dash#1']).toEqual({ who: 'PAGE' }) // pre-fix: overwritten

    const client = createRouter({ routes, mode: 'history', url: '/dash' }) as RouterInstance
    hydrateLoaderData(client, blob)
    expect(client._loaderData.get(layout)).toEqual({ who: 'LAYOUT' })
    expect(client._loaderData.get(page)).toEqual({ who: 'PAGE' })
  })

  it('non-colliding chains keep the plain path', () => {
    const page = { path: '/about', component: C } as RouteRecord
    const router = createRouter({ routes: [{ path: '/', component: C, children: [page] } as RouteRecord], mode: 'history', url: '/about' }) as RouterInstance
    router._loaderData.set(page, { a: 1 })
    expect(serializeLoaderData(router)).toEqual({ '/about': { a: 1 } })
  })
})
