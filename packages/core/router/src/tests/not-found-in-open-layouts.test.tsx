/** A layout around the not-found page that says no is left out: the next not-found page above shows. */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RouterProvider, RouterView } from '../components'
import { guardNotFoundPages } from '../guard-not-found'
import { lazyGuardNotFoundPages } from '../guard-not-found-lazy'
import { notFound } from '../not-found'
import { createRouter } from '../router'
import type { NavigationGuard, RouteRecord, RouterInstance, RouterOptions } from '../types'

const layout = (name: string) => () => h('section', { class: name }, h(RouterView, {}))
const page = (text: string) => () => h('h1', null, text)

let stop: (() => void) | undefined

afterEach(() => {
  stop?.()
  stop = undefined
  document.body.innerHTML = ''
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

/** What a visitor sees at `path` after the first load, and the router. */
async function open(path: string, routes: RouteRecord[], options: Partial<RouterOptions> = {}, start?: (router: RouterInstance) => void): Promise<{ text: () => string; router: RouterInstance }> {
  window.history.replaceState(null, '', path)
  const router = createRouter({ routes, mode: 'history', guardNotFound: guardNotFoundPages(), ...options }) as unknown as RouterInstance
  start?.(router)
  const root = document.body.appendChild(document.createElement('div'))
  stop = mount(h(RouterProvider, { router }, h(RouterView, {})), root)
  await settled()

  const seen = (el: Element): string | null => (el.matches('[role=alert]') ? 'refused' : el.matches('h1') ? el.textContent : `${el.className} >`)

  return { text: () => [...root.querySelectorAll('section, h1, [role=alert]')].map(seen).join(' '), router }
}

const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 20))

const no: NavigationGuard = () => false
const board: RouteRecord = { path: '/board', component: page('Board') }

/** A layout without a part of its own in the address: a route group. */
const group = (name: string, rest: Partial<RouteRecord>): RouteRecord => ({ path: '/', component: layout(name), children: [board], ...rest })

/** A site with a not-found page of its own, and `inside` it. */
const site = (inside: RouteRecord, rest: Partial<RouteRecord> = {}): RouteRecord[] => [
  { path: '/', component: layout('site'), notFoundComponent: page('Nothing here'), children: [{ path: '/', component: page('Home') }, inside], ...rest },
]

const app = (beforeEnter?: NavigationGuard): RouteRecord => group('app', { notFoundComponent: page('Nothing in the app'), ...(beforeEnter && { beforeEnter }) })

describe('the not-found page stands in the layouts that let it', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))

  it.each<[string, NavigationGuard | undefined]>([
    ['has no guard', undefined],
    ['lets it', () => true],
  ])('in a group that %s', async (_name, guard) => {
    expect((await open('/unknown', site(app(guard)))).text()).toBe('site > app > Nothing in the app')
  })

  it.each<[string, NavigationGuard]>([
    ['notFound()', () => notFound()],
    ['false', no],
    ['false, later', async () => false],
  ])('not in a group that says %s', async (_name, guard) => {
    expect((await open('/unknown', site(app(guard)))).text()).toBe('site > Nothing here')
  })

  it('not in a group whose middleware says false', async () => {
    const routes = site(group('app', { notFoundComponent: page('Nothing in the app'), middleware: () => false }))

    expect((await open('/unknown', routes)).text()).toBe('site > Nothing here')
  })

  it('the closest of those that let it', async () => {
    const inner = group('team', { notFoundComponent: page('Nothing in the team'), beforeEnter: no })
    const routes = site(group('app', { notFoundComponent: page('Nothing in the app'), beforeEnter: () => true, children: [inner] }))

    expect((await open('/unknown', routes)).text()).toBe('site > app > Nothing in the app')
  })

  it('a layout with a path is one of them as well', async () => {
    const shop: RouteRecord = { path: '/shop', component: layout('shop'), notFoundComponent: page('Nothing in the shop'), beforeEnter: no, children: [{ path: '/shop/cart', component: page('Cart') }] }

    expect((await open('/shop/unknown', site(shop))).text()).toBe('site > Nothing here')
  })

  it('also when a layout between the two has let it and has no page of its own', async () => {
    const routes = site(group('app', { beforeEnter: () => true, children: [group('team', { notFoundComponent: page('Nothing in the team'), beforeEnter: no })] }))

    expect((await open('/unknown', routes)).text()).toBe('site > Nothing here')
  })

  // A folder with a `_layout.tsx` and a `_404.tsx` and nothing else.
  it.each<[string, Partial<RouteRecord>]>([
    ['with an empty list of children', { children: [] }],
    ['without one', {}],
  ])('a layout that has only a not-found page is one of them, too, %s', async (_name, rest) => {
    const at = async (address: string, path: string, beforeEnter: NavigationGuard): Promise<string> => {
      const { text } = await open(address, site({ path, component: layout('empty'), layout: true, notFoundComponent: page('Nothing in empty'), beforeEnter, ...rest }))
      const seen = text()
      stop?.()
      stop = undefined

      return seen
    }

    // The last one is a route group.
    for (const [address, path] of [['/empty', '/empty'], ['/empty/unknown', '/empty'], ['/unknown', '/']] as const) {
      expect(await at(address, path, () => true), address).toBe('site > empty > Nothing in empty')
      expect(await at(address, path, () => notFound()), address).toBe('site > Nothing here')
      expect(await at(address, path, no), address).toBe('site > Nothing here')
    }
  })

  // zero starts a page like this when it did not come from a server.
  it.each<[string, NavigationGuard]>([
    ['notFound()', () => notFound()],
    ['false', no],
  ])('also when the first page starts with replace(), and the group says %s', async (_name, guard) => {
    const { text, router } = await open('/unknown?a=1', site(app(guard)), {}, (its) => void its.replace('/unknown?a=1'))

    expect(text()).toBe('site > Nothing here')
    expect([router.currentRoute().path, window.location.search]).toEqual(['/unknown', '?a=1'])
  })

  it('with the code for it loaded when it is needed', async () => {
    const guardNotFound = lazyGuardNotFoundPages(() => import('../guard-not-found'))

    expect((await open('/unknown', site(app(no)), { guardNotFound })).text()).toBe('site > Nothing here')
  })

  it('none is left: the page is refused, as in an app without a not-found page', async () => {
    const component = page('Nothing in the app')
    // As fs-router writes it: each page of the group has the not-found page of its layout.
    const alone = group('app', { notFoundComponent: component, beforeEnter: no, children: [{ path: '/', component: page('Start'), notFoundComponent: component }, board] })

    expect((await open('/unknown', [alone])).text()).toBe('refused')
  })
})

describe('a `false` stays what it is', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))

  it('for a page that is there', async () => {
    expect((await open('/board', site(app(no)))).text()).toBe('refused')
  })

  it('from a guard that goes for every page', async () => {
    window.history.replaceState(null, '', '/unknown')
    const router = createRouter({ routes: site(app()), mode: 'history', guardNotFound: guardNotFoundPages() })
    router.beforeEach(no)
    await router.isReady()

    expect(router.currentRoute().matched).toEqual([])
  })

  it('for a navigation: the visitor stays on the page', async () => {
    const { router, text } = await open('/', site(app(no)))
    expect(text()).toBe('site > Home')

    expect(await router.push('/unknown')).toBe('cancelled')
    expect([text(), router.currentRoute().path]).toEqual(['site > Home', '/'])
  })

  it('a path leads there', async () => {
    expect((await open('/unknown', site(app(() => '/')))).text()).toBe('site > Home')
  })
})

it('from the not-found page the visitor goes on, and Back asks the group again', async () => {
  const { router, text } = await open('/unknown', site(app(no)))
  await router.push('/')
  expect(text()).toBe('site > Home')

  window.history.back()
  await settled()
  // The group says `false` to this navigation, as to any other.
  expect([text(), window.location.pathname]).toEqual(['site > Home', '/'])
})
