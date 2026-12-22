import { h } from '@pyreon/core'
import { flush, mountInBrowser } from '@pyreon/test-utils/browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRouter, lazy, prefetchLoaderData, RouterLink, RouterProvider } from '../index'
import { setActiveRouter } from '../router'
import type { RouterInstance } from '../types'

// A link prefetch never runs a loader on its own authority (real Chromium:
// real mouseenter, real focus, a real IntersectionObserver and
// requestIdleCallback). Before the fix, a hover over a link to `/admin` ran
// `/admin`'s loader with no guard, so a loader with a side effect (a sign-out,
// a "mark as read") fired for a visitor who never navigated there and whom
// the route's guard refuses.

type Log = string[]

function setup(log: Log, opts: { optIn?: boolean; prefetch?: string } = {}) {
  const router = createRouter({
    mode: 'hash',
    routes: [
      { path: '/', component: () => h('div', null, 'home') },
      {
        path: '/admin',
        component: lazy(() => {
          log.push('chunk')
          return Promise.resolve({ default: () => h('div', null, 'admin') })
        }),
        beforeEnter: () => {
          log.push('guard')
          return false
        },
        loader: async () => {
          // The side effect a prefetch must never cause on its own authority.
          log.push('loader')
          return 'secret'
        },
        ...(opts.optIn ? { prefetchLoader: true } : {}),
      },
    ],
  })
  const link = h(
    RouterLink,
    { id: 'go', to: '/admin', ...(opts.prefetch ? { prefetch: opts.prefetch } : {}) },
    'admin',
  )
  const { container, unmount } = mountInBrowser(h(RouterProvider, { router }, link))
  const anchor = container.querySelector<HTMLAnchorElement>('#go')!

  return { router, anchor, unmount }
}

/** Poll until `cond` holds (async prefetch pipelines), or fail. */
async function until(cond: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!cond()) {
    if (Date.now() > deadline) throw new Error('condition not met')
    await new Promise((r) => setTimeout(r, 10))
  }
}

/** Long enough for a prefetch to have run its loaders if it were going to. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await flush()
  await new Promise((r) => setTimeout(r, 50))
}

describe('a link prefetch runs no loader the route did not opt in', () => {
  beforeEach(() => {
    window.location.hash = ''
  })
  afterEach(() => {
    setActiveRouter(null)
    window.location.hash = ''
  })

  it('hover (intent): the code loads, the loader and the guard do not run', async () => {
    const log: Log = []
    const { router, anchor, unmount } = setup(log)
    await router.push('/')
    anchor.dispatchEvent(new MouseEvent('mouseenter'))
    await until(() => log.includes('chunk'))
    await settle()
    expect(log).toEqual(['chunk'])
    unmount()
  })

  it('focus (intent, keyboard): the code loads, the loader does not run', async () => {
    const log: Log = []
    const { router, anchor, unmount } = setup(log)
    await router.push('/')
    anchor.focus()
    await until(() => log.includes('chunk'))
    await settle()
    expect(log).toEqual(['chunk'])
    unmount()
  })

  it('viewport: the code loads, the loader does not run', async () => {
    const log: Log = []
    const { router, unmount } = setup(log, { prefetch: 'viewport' })
    await router.push('/')
    await until(() => log.includes('chunk'))
    await settle()
    expect(log).toEqual(['chunk'])
    unmount()
  })

  it('prefetchLoaderData in the browser runs no loader that did not opt in', async () => {
    const log: Log = []
    const { router, unmount } = setup(log, { prefetch: 'none' })
    await router.push('/')
    await prefetchLoaderData(router as RouterInstance, '/admin')
    expect(log).toEqual([])
    unmount()
  })

  it('a route that opted in (`prefetchLoader: true`) has its loader warmed on hover, still with no guard', async () => {
    const log: Log = []
    const { router, anchor, unmount } = setup(log, { optIn: true })
    await router.push('/')
    anchor.dispatchEvent(new MouseEvent('mouseenter'))
    await until(() => log.includes('loader') && log.includes('chunk'))
    await settle()
    expect(log.filter((e) => e === 'loader')).toEqual(['loader'])
    expect(log).not.toContain('guard')
    unmount()
  })

  it('another query of the page on screen: hover runs no loader, and the navigation is refused', async () => {
    const log: Log = []
    const router = createRouter({
      mode: 'hash',
      routes: [
        { path: '/', component: () => h('div', null, 'home') },
        {
          path: '/q',
          component: () => h('div', null, 'q'),
          beforeEnter: (to) => {
            log.push(`guard ${to.query.tab}`)
            return to.query.tab !== 'secret'
          },
          loaderKey: ({ query }) => `/q?tab=${query.tab}`,
          loader: async ({ query }) => {
            log.push(`loader ${query.tab}`)
            return query.tab
          },
        },
      ],
    })
    const link = h(RouterLink, { id: 'go', to: '/q?tab=secret' }, 'secret')
    const { container, unmount } = mountInBrowser(h(RouterProvider, { router }, link))
    await router.push('/q?tab=public')
    expect(log).toEqual(['guard public', 'loader public'])
    const anchor = container.querySelector<HTMLAnchorElement>('#go')!
    anchor.dispatchEvent(new MouseEvent('mouseenter'))
    await settle()
    expect(log).toEqual(['guard public', 'loader public'])
    await router.push('/q?tab=secret')
    expect(log).toEqual(['guard public', 'loader public', 'guard secret'])
    unmount()
  })

  it('the navigation itself still runs the guard first: a refused route runs no loader', async () => {
    const log: Log = []
    const { router, unmount } = setup(log, { prefetch: 'none' })
    await router.push('/')
    await router.push('/admin')
    await settle()
    expect(log).toContain('guard')
    expect(log).not.toContain('loader')
    expect(router.currentRoute().path).toBe('/')
    unmount()
  })
})
