/**
 * A prefetch never runs a loader on its own authority.
 *
 * - In the browser, `prefetchLoaderData` and the link prefetch run only the
 *   loaders whose route set `prefetchLoader: true`, and never a guard.
 * - A route with a SERVER loader is never prefetched, opted in or not: the
 *   data endpoint is not asked (it would run the route's guards for a page
 *   the visitor never opened). A navigation still asks it, after the guards.
 * - On the server, the router's own URL is approved by its guards for the
 *   request, so every loader of that chain runs; any other path is a
 *   prefetch and follows the browser rule.
 *
 * Real `h()` + `mount` (happy-dom); the Chromium twin is
 * `prefetch-never-runs-loaders.browser.test.tsx`.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RouterProvider } from '../components'
import { Link } from '../link'
import { prefetchLoaderData } from '../loader'
import { createRouter, setActiveRouter } from '../router'
import { serverData } from '../server-data'
import type { RouteRecord, RouterInstance } from '../types'

const flushAll = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
  await new Promise((r) => setTimeout(r, 0))
}

afterEach(() => {
  setActiveRouter(null)
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

function guarded(log: string[], extra: Partial<RouteRecord> = {}): RouteRecord {
  return {
    path: '/admin',
    component: () => h('div', null, 'admin'),
    beforeEnter: () => {
      log.push('guard')
      return false
    },
    loader: async () => {
      log.push('loader')
      return 1
    },
    ...extra,
  }
}

describe('browser: a prefetch runs only opted-in loaders, and no guard', () => {
  it('hover over a link to a guarded route: no loader, no guard', async () => {
    const log: string[] = []
    const router = createRouter({ mode: 'hash', routes: [{ path: '/', component: () => h('p', null, 'home') }, guarded(log)] })
    await router.push('/')
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(Link, { to: '/admin' }, 'go')), el)
    el.querySelector('a')!.dispatchEvent(new MouseEvent('mouseenter'))
    await flushAll()
    expect(log).toEqual([])
  })

  it('a parent layout that opted in is warmed, its child that did not is not', async () => {
    const log: string[] = []
    const router = createRouter({
      mode: 'hash',
      routes: [
        { path: '/', component: () => h('p', null, 'home') },
        {
          path: '/app',
          component: () => h('div', null, 'layout'),
          prefetchLoader: true,
          loader: async () => {
            log.push('layout')
            return 1
          },
          children: [{ path: 'page', component: () => h('p', null, 'page'), loader: async () => log.push('page') }],
        },
      ],
    })
    await router.push('/')
    await prefetchLoaderData(router as RouterInstance, '/app/page')
    expect(log).toEqual(['layout'])
  })

  it('a SERVER loader is never prefetched, even opted in: the data endpoint is not asked', async () => {
    const fetchSpy = vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchSpy)
    const log: string[] = []
    const router = createRouter({
      mode: 'hash',
      routes: [
        { path: '/', component: () => h('p', null, 'home') },
        {
          path: '/admin',
          component: () => h('div', null, 'admin'),
          hasServerLoader: true,
          serverData: serverData(),
          prefetchLoader: true,
          beforeEnter: () => {
            log.push('guard')
            return true
          },
        },
      ],
    })
    await router.push('/')
    await prefetchLoaderData(router as RouterInstance, '/admin')
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(Link, { to: '/admin' }, 'go')), el)
    el.querySelector('a')!.dispatchEvent(new MouseEvent('mouseenter'))
    await flushAll()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(log).toEqual([])
  })
})
