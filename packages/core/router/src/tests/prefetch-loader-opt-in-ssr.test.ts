// @vitest-environment node
/**
 * Server side of "a prefetch never runs a loader on its own authority":
 * the router's own URL is approved by its guards for this request, so every
 * loader of that chain runs (the SSR recipe); any other path is a prefetch:
 * only opted-in loaders, no guard.
 */
import { h } from '@pyreon/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

describe('a server prefetch that skips a loader says so', () => {
  afterEach(() => vi.restoreAllMocks())
  const warned = async (url: string, path: string): Promise<string[]> => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const router = createRouter({ routes: routes([], true), mode: 'history', url }) as unknown as RouterInstance
    await prefetchLoaderData(router, path)

    return warn.mock.calls.map((c) => String(c[0]))
  }

  it('another URL, and the same path without its query: warns with the fix', async () => {
    for (const [url, path] of [['/', '/admin'], ['/admin?tab=a', '/admin']] as const) {
      const [message, ...more] = await warned(url, path)
      expect(message).toContain(`prefetchLoaderData(router, "${path}") skipped 1 loader(s)`)
      expect(message).toContain('createRouter({ routes, url: path })')
      expect(more).toEqual([])
      vi.restoreAllMocks()
    }
  })

  it('silent when nothing was skipped: its own URL, an opted-in loader, no loader', async () => {
    expect(await warned('/admin?tab=a', '/admin?tab=a')).toEqual([])
    expect(await warned('/', '/open')).toEqual([])
    expect(await warned('/open', '/')).toEqual([])
  })
})
