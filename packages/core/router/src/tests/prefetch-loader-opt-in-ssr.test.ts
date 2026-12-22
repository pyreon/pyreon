// @vitest-environment node
/**
 * Server side of "a prefetch never runs a loader on its own authority":
 * the router's own URL is approved by its guards for this request, so every
 * loader of that chain runs (the SSR recipe); any other path is a prefetch:
 * only opted-in loaders, no guard.
 */
import { h } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import { prefetchLoaderData } from '../loader'
import { createRouter } from '../router'
import type { RouteRecord, RouterInstance } from '../types'

function routes(log: string[], allow: boolean): RouteRecord[] {
  return [
    { path: '/', component: () => h('p', null, 'home') },
    {
      path: '/admin',
      component: () => h('div', null, 'admin'),
      beforeEnter: () => {
        log.push('guard')
        return allow
      },
      loader: async () => {
        log.push('admin')
        return 1
      },
    },
    { path: '/open', component: () => h('p', null, 'open'), prefetchLoader: true, loader: async () => log.push('open') },
  ]
}

describe('server: prefetchLoaderData', () => {
  it("the router's own URL: the guards approve, then every loader runs", async () => {
    const log: string[] = []
    const router = createRouter({ routes: routes(log, true), url: '/admin' })
    await prefetchLoaderData(router as RouterInstance, '/admin')
    expect(log).toEqual(['guard', 'admin'])
  })

  it("the router's own URL refused by its guard: no loader", async () => {
    const log: string[] = []
    const router = createRouter({ routes: routes(log, false), url: '/admin' })
    await prefetchLoaderData(router as RouterInstance, '/admin').catch(() => {})
    expect(log).toEqual(['guard'])
  })

  it('another path is a prefetch: an opted-in loader runs, a guarded one that did not opt in does not', async () => {
    const log: string[] = []
    const router = createRouter({ routes: routes(log, true), url: '/' })
    await prefetchLoaderData(router as RouterInstance, '/admin')
    await prefetchLoaderData(router as RouterInstance, '/open')
    expect(log).toEqual(['open'])
  })
})
