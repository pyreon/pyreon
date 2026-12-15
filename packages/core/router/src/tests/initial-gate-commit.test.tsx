/**
 * #5108: nothing the guards refused is ever exposed.
 *
 * 1. On an SPA cold start, the commit that ends the initial gate opened it
 *    (and cleared the initial error) OUTSIDE the batch that moved the path.
 *    For one render, RouterView saw "gate open, path still the guarded URL"
 *    and mounted the guarded layout before its guard's redirect landed.
 * 2. While the initial gate is set (nothing approved yet, or the initial
 *    navigation was refused), `currentRoute()` exposed the refused chain:
 *    `matched` and `meta` (a document title or breadcrumb outside RouterView
 *    showed the denied route's title over a blank view).
 */
import { h } from '@pyreon/core'
import { effect } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { createRouter, lazy, RouterProvider, RouterView, useRoute } from '../index'
import { setActiveRouter } from '../router'
import type { ResolvedRoute, RouteRecord, Router, RouterInstance } from '../types'

const SECRET = 'ADMIN SECRET TITLE'
const settle = () => new Promise<void>((r) => setTimeout(r, 20))

/** Every value `currentRoute()` ever had, from the moment the router exists. */
function recordRoutes(router: Router): Array<{ path: string; title: unknown; matched: number }> {
  const seen: Array<{ path: string; title: unknown; matched: number }> = []
  effect(() => {
    const r: ResolvedRoute = router.currentRoute()
    seen.push({ path: r.path, title: r.meta.title, matched: r.matched.length })
  })

  return seen
}

let warn: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  warn.mockRestore()
  setActiveRouter(null)
  document.body.innerHTML = ''
})

describe('#5108: a guarded layout never renders before its guard redirect', () => {
  function guardedApp() {
    const renders: string[] = []
    const Layout = () => {
      renders.push('LAYOUT')
      return h('section', null, 'LAYOUT ', h(RouterView, null))
    }
    const routes: RouteRecord[] = [
      { path: '/', component: () => h('p', null, 'home') },
      { path: '/login', component: () => h('p', null, 'login') },
      {
        path: '/admin',
        component: Layout,
        meta: { title: SECRET },
        beforeEnter: () => '/login',
        children: [{ path: 'users', component: lazy(async () => () => h('p', null, 'leaf')) }],
      },
    ]

    return { renders, routes }
  }

  test('SPA cold start: zero replays the URL on screen right after mounting', async () => {
    window.history.replaceState(null, '', '/admin/users')
    const { renders, routes } = guardedApp()
    const router = createRouter({ routes, mode: 'history' })
    const seen = recordRoutes(router)
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    await router.replace('/admin/users')
    await settle()
    expect(el.textContent).toBe('login')
    expect(renders).toEqual([])
    expect(seen.some((r) => r.title === SECRET)).toBe(false)
    expect(seen.at(-1)).toMatchObject({ path: '/login', matched: 1 })
    router.destroy()
  })

  test('the initial pipeline alone (no replay): the redirect replaces the guarded URL', async () => {
    window.history.replaceState(null, '', '/admin/users')
    const { renders, routes } = guardedApp()
    const router = createRouter({ routes, mode: 'history' })
    const seen = recordRoutes(router)
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    await router.isReady()
    await settle()
    expect(el.textContent).toBe('login')
    expect(renders).toEqual([])
    expect(seen.some((r) => r.title === SECRET)).toBe(false)
    router.destroy()
  })

  test('a shell outside RouterView reading useRoute().meta never shows the denied title', async () => {
    window.history.replaceState(null, '', '/admin/users')
    const { routes } = guardedApp()
    const router = createRouter({ routes, mode: 'history' })
    const titles: unknown[] = []
    const Shell = () => {
      const route = useRoute()
      effect(() => {
        titles.push(route().meta.title)
      })

      return h('div', null, h(RouterView, null))
    }
    const el = document.createElement('div')
    document.body.appendChild(el)
    mount(h(RouterProvider, { router }, h(Shell, null)), el)
    await router.replace('/admin/users')
    await settle()
    expect(titles).not.toContain(SECRET)
    expect(el.textContent).toBe('login')
    router.destroy()
  })
})

describe('#5108: currentRoute() hides a refused initial chain', () => {
  test('a guard that throws on the initial navigation (memory router)', async () => {
    const router = createRouter({
      mode: 'memory',
      url: '/admin',
      routes: [
        { path: '/', component: () => null },
        {
          path: '/admin',
          component: () => null,
          meta: { title: SECRET },
          beforeEnter: () => {
            throw new Error('auth down')
          },
        },
      ],
    })
    const seen = recordRoutes(router)
    expect(await router.preloadComponents('/admin')).toBe(false)
    expect((router as unknown as RouterInstance)._initialGate()).toBe(true)
    const r = router.currentRoute()
    // The URL is the URL; what the app's routes say about it is not shown.
    expect(r.path).toBe('/admin')
    expect(r.matched).toEqual([])
    expect(r.meta.title).toBeUndefined()
    expect(seen.some((s) => s.title === SECRET || s.matched > 0)).toBe(false)
    router.destroy()
  })

  test('a guard that returns false: the same', async () => {
    const router = createRouter({
      mode: 'memory',
      url: '/admin',
      routes: [
        { path: '/', component: () => null },
        { path: '/admin', component: () => null, meta: { title: SECRET }, beforeEnter: () => false },
      ],
    })
    const seen = recordRoutes(router)
    expect(await router.preloadComponents('/admin')).toBe(false)
    expect(seen.some((s) => s.title === SECRET)).toBe(false)
    expect(router.currentRoute().meta.title).toBeUndefined()
    router.destroy()
  })

  test('approved: the route and its meta appear, in one update with the gate', async () => {
    const router = createRouter({
      mode: 'memory',
      url: '/admin',
      routes: [
        { path: '/', component: () => null },
        { path: '/admin', component: () => null, meta: { title: SECRET }, beforeEnter: async () => true },
      ],
    })
    const seen = recordRoutes(router)
    expect(await router.preloadComponents('/admin')).toBe(true)
    expect(router.currentRoute().meta.title).toBe(SECRET)
    expect(router.currentRoute().matched).toHaveLength(1)
    // Hidden while pending, then shown: never the chain with the gate set.
    expect(seen[0]).toMatchObject({ matched: 0 })
    expect(seen.at(-1)).toMatchObject({ title: SECRET, matched: 1 })
    router.destroy()
  })

  test('an app without guards is unchanged: the route is there from the start', () => {
    const router = createRouter({
      mode: 'memory',
      url: '/about',
      routes: [{ path: '/about', component: () => null, meta: { title: 'About' } }],
    })
    expect(router.currentRoute().meta.title).toBe('About')
    expect(router.currentRoute().matched).toHaveLength(1)
    router.destroy()
  })
})
