/** `afterEach` runs after every page that is shown in the browser: also after the first one, which no navigation brings. */
import { h, onMount, type VNodeChild } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, hydrateLoaderData, lazy, notFound, redirect, RouterProvider, RouterView, routerTabs, useLoaderData } from '../index'
import { _askFirst, _beforeHydration } from '../internal'
import { serverData } from '../server-data'
import type { ResolvedRoute, RouteRecord, RouterInstance, RouterOptions } from '../types'

const settle = (ms = 8): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const text = (name: string) => () => h('p', {}, name)

const down = async (): Promise<never> => {
  throw new Error('down')
}

let router: RouterInstance
let el: HTMLElement
/** What the hook heard of: the page, where it came from, and what was on the screen. */
let heard: string[] = []

const hook = (to: ResolvedRoute, from: ResolvedRoute): void => {
  heard.push(`${to.path}${to.isNotFound ? ' (not found)' : ''} from ${from.matched.length ? from.path : 'nowhere'}: ${el.textContent}`)
}

function make(page: Partial<RouteRecord> = {}, options: Partial<RouterOptions> = {}): void {
  router = createRouter({
    url: '/a',
    mode: 'memory',
    onError: () => undefined,
    afterEach: [hook],
    routes: [
      { path: '/a', component: text('A'), ...page },
      { path: '/b', component: text('B') },
      { path: '*', component: text('nothing here') },
    ],
    ...options,
  }) as RouterInstance
}

const view = () => h(RouterProvider, { router }, h(RouterView, {}))

beforeEach(() => {
  heard = []
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  el = document.createElement('div')
  document.body.appendChild(el)
})

afterEach(() => {
  router.destroy()
  document.body.innerHTML = ''
  document.title = ''
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('the first page', () => {
  it.each<[string, Partial<RouteRecord>, string]>([
    ['that is there at once', {}, '/a from nowhere: A'],
    ['behind a guard', { beforeEnter: async () => true }, '/a from nowhere: A'],
    ['whose code has to load', { component: lazy(async () => (await settle(2), text('A'))) }, '/a from nowhere: A'],
    ['with a loader, behind its `pendingComponent`', { loader: async () => settle(2), pendingComponent: text('wait'), pendingMinMs: 4 }, '/a from nowhere: A'],
    ['whose loader failed: its error page', { loader: down, errorComponent: text('ERROR') }, '/a from nowhere: ERROR'],
    ['whose loader found nothing: the not-found page', { loader: async () => notFound(), notFoundComponent: text('nothing here') }, '/a (not found) from nowhere: nothing here'],
    ['that a guard sends elsewhere: only the one that shows', { beforeEnter: () => '/b' }, '/b from nowhere: B'],
    ['that a loader sends elsewhere: only the one that shows', { loader: async () => redirect('/b') }, '/b from nowhere: B'],
  ])('%s: once, when it is on the screen', async (_, page, said) => {
    make(page)
    mount(view(), el)
    await settle(20)
    expect(heard).toEqual([said])
    await router.push('/b?x=1')
    await router.revalidate()
    expect(heard.slice(1)).toEqual([`/b from ${said.split(' ')[0]}: B`])
  })

  it.each<[string, Partial<RouteRecord>]>([
    ['a guard refuses', { beforeEnter: () => false }],
    ['a guard fails', { beforeEnter: down }],
    ['did not get its code', { component: lazy(async () => Object.assign(new TypeError('x'), { code: 'gone' }) as never) }],
  ])('that %s: not told, and the page that comes instead is', async (_, page) => {
    make(page)
    mount(view(), el)
    await settle(20)
    expect(heard).toEqual([])
    await router.push('/b')
    expect(heard).toEqual(['/b from nowhere: B'])
  })

  it('whose middleware runs on the server, in an app without a guard: it shows when the server has answered, and is told once', async () => {
    const fetched = vi.fn(async () => (await settle(10), Response.json({ data: {} })))
    vi.stubGlobal('fetch', fetched)
    make({ hasServerMiddleware: true, serverData: serverData() })
    _askFirst(router)
    mount(view(), el)
    await settle(2)
    expect([el.textContent, heard]).toEqual(['', []])
    await settle(30)
    expect([fetched.mock.calls.length, heard]).toEqual([1, ['/a from nowhere: A']])
    vi.unstubAllGlobals()
  })

  it('that a guard sends elsewhere, in an app that takes over the page of the server: only the one that shows, too', async () => {
    window.history.replaceState(null, '', '/a')
    make({ beforeEnter: () => '/b' }, { mode: 'history' })
    el.innerHTML = '<div data-pyreon-router-view="true"><p>A</p></div>'
    await _beforeHydration(router, true)
    el.innerHTML = ''
    mount(view(), el)
    await settle()
    expect(heard).toEqual(['/b from nowhere: B'])
  })

  it('in an app without a `<RouterView>`: not told, a navigation is', async () => {
    make()
    mount(h(RouterProvider, { router }, h('p', {}, 'one page')), el)
    await settle()
    expect(heard).toEqual([])
    await router.push('/b')
    expect(heard).toEqual(['/b from /a: one page'])
  })

  it('is heard of by everybody who registers while the app is mounted', async () => {
    const late = vi.fn()
    make()
    const App = () => {
      onMount(() => router.afterEach(late))

      return h(RouterView, {})
    }
    mount(h(RouterProvider, { router }, h(App, {})), el)
    expect(late).not.toHaveBeenCalled()
    await settle()
    expect([heard.length, late.mock.calls.length]).toEqual([1, 1])
  })

  it.each<[string, Partial<RouteRecord>]>([
    ['data', { loader: () => settle(10) }],
    ['code', { component: lazy(async () => (await settle(10), text('A'))) }],
    ['guard', { beforeEnter: async () => (await settle(10), true) }],
  ])('that another page replaced while its %s was on the way is not told', async (_, page) => {
    make(page)
    mount(view(), el)
    await router.push('/b')
    await settle(20)
    expect(heard).toEqual(['/b from nowhere: B'])
  })

  it('that a visitor went back to before the app took over the page of the server: told once that shows', async () => {
    window.history.replaceState(null, '', '/a')
    make({ beforeEnter: () => settle(4) }, { mode: 'history' })
    el.innerHTML = '<div data-pyreon-router-view="true"><p>A</p></div>'
    const isSame = _beforeHydration(router, true)
    await router.push('/b')
    expect([await isSame, heard]).toEqual([false, []])
    el.innerHTML = ''
    mount(view(), el)
    await settle()
    expect(heard).toEqual(['/b from nowhere: B'])
  })

  it('from a hook: a navigation that it starts goes on', async () => {
    make()
    router.afterEach((to) => {
      if (to.path === '/a') void router.push('/b')
    })
    mount(view(), el)
    await settle()
    expect(heard).toEqual(['/a from nowhere: A', '/b from /a: B'])
  })

  it.each<[string, Partial<RouteRecord>, string]>([
    ['at once', {}, 'CAFÉ'],
    ['with a loader', { loader: async () => settle(2) }, 'CAFÉ'],
    ['whose loader found nothing', { loader: async () => notFound(), notFoundComponent: text('nothing here') }, 'nothing here'],
  ])('with a base and an address that is written in escapes, %s: told once, with the path of the route, and the address stays', async (_, page, shows) => {
    window.history.replaceState(null, '', '/app/caf%C3%A9?q=a%20b#part')
    router = createRouter({
      mode: 'history',
      base: '/app',
      afterEach: [hook],
      routes: [{ path: '/café', component: text('CAFÉ'), ...page }, { path: '/b', component: text('B') }],
    }) as RouterInstance
    mount(view(), el)
    await settle(20)
    expect(el.textContent).toBe(shows)
    expect(heard.map((one) => one.replace(' (not found)', ''))).toEqual([`/café from nowhere: ${shows}`])
    expect(window.location.href.split('/app')[1]).toBe('/caf%C3%A9?q=a%20b#part')
    await router.push('/b')
    await router.push('/café')
    expect(heard).toHaveLength(3)
  })

  it('in a tab', async () => {
    make({}, { tabs: routerTabs([{ name: 'a', root: '/a' }, { name: 'b', root: '/b' }]) })
    mount(h(RouterProvider, { router }, ...['a', 'b'].map((name) => router.withTab(name, () => h(RouterView, {})))), el)
    await settle()
    expect(heard).toHaveLength(1)
    expect(heard[0]).toMatch(/^\/a from nowhere: A/)
  })
})

describe('the same page again', () => {
  it('after a reset: not a second time, but the page that a guard sends to is told', async () => {
    let user: string | null = 'ada'
    make({ beforeEnter: () => (user || el.id === 'open' ? true : '/b') })
    mount(view(), el)
    await settle()
    el.id = 'open'
    await resetScope('user')
    await settle()
    expect([heard, el.textContent]).toEqual([['/a from nowhere: A'], 'A'])
    el.id = ''
    user = null
    await resetScope('user')
    await settle()
    expect(heard.slice(1)).toEqual(['/b from nowhere: B'])
  })

  it('with a provider that comes back: not a second time', async () => {
    make({ loader: async () => 'data' })
    const leave = mount(view(), el)
    await settle()
    leave()
    mount(view(), el)
    await settle()
    expect([heard, el.textContent]).toEqual([['/a from nowhere: A'], 'A'])
  })

  it('a provider that left at once: told when the page shows again', async () => {
    make()
    mount(view(), el)()
    await settle()
    expect(heard).toEqual([])
    mount(view(), el)
    await settle()
    expect(heard).toEqual(['/a from nowhere: A'])
  })

  it('a provider that left before the page showed: told once, when it does', async () => {
    make({ loader: () => settle(4) })
    mount(view(), el)()
    await settle()
    expect(heard).toEqual([])
    mount(view(), el)
    await settle(20)
    expect(heard).toEqual(['/a from nowhere: A'])
  })
})

describe('the title of the first page (`meta.title`)', () => {
  const Data = () => {
    const data = useLoaderData<string>()

    return h('p', {}, () => data())
  }

  /** `isDrawn`: the server has rendered it. */
  async function open(isDrawn: boolean, component: () => VNodeChild, title: string): Promise<void> {
    window.history.replaceState(null, '', '/a')
    document.title = 'the app'
    make({ meta: { title: 'Page A' }, component, loader: async () => 'A' }, { mode: 'history' })
    if (isDrawn) {
      hydrateLoaderData(router, { '/a': 'A', 0: 'A' })
      el.innerHTML = '<div data-pyreon-router-view="true"><p>A</p></div>'
      await _beforeHydration(router, true)
      expect(document.title).toBe('the app')
      hydrateRoot(el, view())
    } else mount(view(), el)
    await settle()
    expect([heard, document.title]).toEqual([['/a from nowhere: A'], title])
  }

  it.each([false, true])('is the title of the document (rendered by the server: %s)', (isDrawn) => open(isDrawn, Data, 'Page A'))

  it.each([false, true])('comes before the title that the page itself sets (rendered by the server: %s)', (isDrawn) => {
    const Own = () => {
      document.title += ', set by the page'

      return Data()
    }

    return open(isDrawn, Own, 'Page A, set by the page')
  })

  it('is written once: a page that failed and loads again leaves the title that the document has by then', async () => {
    let isDown = true
    window.history.replaceState(null, '', '/a')
    make({ meta: { title: 'Page A' }, component: Data, errorComponent: text('down'), loader: async () => (isDown ? down() : 'A') }, { mode: 'history' })
    mount(view(), el)
    await settle()
    expect([el.textContent, document.title]).toEqual(['down', 'Page A'])
    document.title = '3 new messages'
    isDown = false
    await router.revalidate()
    await settle()
    expect([el.textContent, document.title]).toEqual(['A', '3 new messages'])
  })
})
