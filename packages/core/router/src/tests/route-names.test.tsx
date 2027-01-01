/**
 * The name of a route is compared as it is read, not as it is written: `/caf%C3%A9`, `/caf%c3%a9` and `/café` are one page, by a
 * click, by the address bar, and on the server. A param keeps the characters that were sent. `_readAddress` has its own tests.
 */
import { h } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { Link, RouterProvider, routerTabs, useIsActive } from '../index'
import { matchPath, resolveRoute } from '../match'
import { createRouter, setActiveRouter } from '../router'
import type { RouteRecord, RouterInstance, RouterOptions } from '../types'

const Page = () => null
const NFD = 'café'.normalize('NFD')
const pages = (...paths: string[]): RouteRecord[] => paths.map((path) => ({ path, component: Page }))

/** The path of the record that answers `address`, and its params. */
const at = (address: string, routes: RouteRecord[]): [string | undefined, Record<string, string>] => {
  const { matched, params } = resolveRoute(address, routes)

  return [matched.at(-1)?.path, { ...params }]
}

let router: RouterInstance | undefined

function start(options: Partial<RouterOptions>): RouterInstance {
  router = createRouter({ mode: 'memory', routes: [], ...options }) as RouterInstance

  return router
}

afterEach(() => {
  router?.destroy()
  router = undefined
  setActiveRouter(null)
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '/')
})

describe('the name of a route', () => {
  it.each([
    ['/café', ['/café', '/caf%C3%A9', '/caf%c3%a9', '/caf%C3%A9/', '//caf%C3%A9']],
    // The accent is a character of its own, as in the names of files on a Mac.
    [`/${NFD}`, ['/café', '/caf%C3%A9']],
    ['/caf%C3%A9', ['/café', '/caf%c3%a9']],
    ['/a b', ['/a b', '/a%20b']],
    ['/docs/@acme', ['/docs/@acme', '/docs/%40acme', '/d%6fcs/@acme']],
    ['/100%', ['/100%', '/100%25']],
    ['/a%2Fb', ['/a%2Fb', '/a%2fb']],
    ['/a%2520b', ['/a%2520b']],
    ['/日本語/概要', ['/日本語/概要', encodeURI('/日本語/概要')]],
    ['/%3Aid', ['/:id', '/%3Aid']],
  ])('%s answers every way to write it', (path, addresses) => {
    expect(addresses.map((address) => at(address, pages('/', path)))).toEqual(addresses.map(() => [path, {}]))
  })

  it.each([
    ['/docs/@acme', ['/docs%2F@acme', '/docs/@acme/x', '/docs']],
    ['/a/b', ['/a%2Fb', '/a%252Fb']],
    ['/a%2Fb', ['/a/b', '/a%252Fb']],
    ['/a b', ['/a%2520b', '/a+b']],
    ['/café', ['/Café', '/cafe', '/caf%E9', '/caf%C3', `/${NFD}`, '/cafe%CC%81']],
    [`/${NFD}`, [`/${NFD}`]],
    ['/%3Aid', ['/x']],
  ])('%s does not answer another name', (path, addresses) => {
    expect(addresses.map((address) => at(address, pages('/', path))[0])).toEqual(addresses.map(() => undefined))
  })

  it('goes before a param under every way to write it', () => {
    const routes = pages('/docs/:slug', '/docs/@acme', '/:any', '/café')
    for (const address of ['/docs/@acme', '/docs/%40acme', '/docs/%40acme/']) expect(at(address, routes)[0]).toBe('/docs/@acme')
    for (const address of ['/café', '/caf%C3%A9', '/caf%c3%a9/']) expect(at(address, routes)[0]).toBe('/café')
    expect(at('/docs/%40other', routes)).toEqual(['/docs/:slug', { slug: '@other' }])
  })

  it('in front of params: each one keeps the text that was sent', () => {
    const routes: RouteRecord[] = [{ path: '/město', component: Page, children: pages(':id', ':id/více/:rest*') }]
    expect(at(encodeURI('/město/brno'), routes)).toEqual([':id', { id: 'brno' }])
    expect(at(encodeURI(`/město/${NFD}`), routes)).toEqual([':id', { id: NFD }])
    expect(at(`/město/${NFD}`, routes)).toEqual([':id', { id: NFD }])
    expect(at(encodeURI(`/město/a b/více/${NFD}/c`), routes)).toEqual([':id/více/:rest*', { id: 'a b', rest: `${NFD}/c` }])
    expect(at('/m%C4%9Bsto/a%2Fb', routes)).toEqual([':id', { id: 'a/b' }])
  })

  it('of a layout: an address below it that has no page shows its not-found page', () => {
    const Missing = () => null
    const routes: RouteRecord[] = [{ path: '/café', component: Page, notFoundComponent: Missing, children: pages('menu') }]
    for (const address of ['/café/x', '/caf%C3%A9/x']) {
      const { matched, isNotFound } = resolveRoute(address, routes)
      expect([matched[0]?.path, matched.at(-1)?.component === Missing, isNotFound]).toEqual(['/café', true, true])
    }
  })

  it('of a layout: a sign that means something in the path of a route is only a sign in a name', () => {
    const folder = (path: string): RouteRecord => ({ path, component: Page, notFoundComponent: Page, children: pages('menu') })
    const routes = [folder('/'), folder('/%3Aa'), folder('/c#'), folder('/what?'), folder(`/${NFD}`), folder('/:lang/50%25')]
    const layoutAt = (address: string): [string | undefined, Record<string, string>] => {
      const { matched, params } = resolveRoute(address, routes)

      return [matched[0]?.path, { ...params }]
    }

    for (const address of ['/%3Aa/x', '/%3aa/x', '/:a/x']) expect(layoutAt(address)).toEqual(['/%3Aa', {}])
    expect(layoutAt('/c%23/x')).toEqual(['/c#', {}])
    expect(layoutAt('/what%3F/x')).toEqual(['/what?', {}])
    expect(layoutAt('/caf%C3%A9/x')).toEqual([`/${NFD}`, {}])
    expect(layoutAt('/%64e/50%25/x')).toEqual(['/:lang/50%25', { lang: 'de' }])
    // No parameter, so it is not for the names beside it.
    expect(layoutAt('/b/x')).toEqual(['/', {}])
  })

  it('in `matchPath()`', () => {
    expect(matchPath('/café/:id', '/caf%C3%A9/%40a')).toEqual({ id: '@a' })
    expect(matchPath('/café/:id', '/cafe/a')).toBeNull()
  })
})

it('random names: every way to write an address finds the page of its plain form, and no other', () => {
  // mulberry32
  let state = 7
  const random = (n: number): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t

    return ((t ^ (t >>> 14)) >>> 0) % n
  }
  const tried = new Set<string>()
  const letters = ['a', 'b', 'é', 'ž', '@', ' ', '%', '/', ':', '*', '日', '.', '+', '~']
  const name = (): string => `n${Array.from({ length: random(4) }, () => letters[random(letters.length)]).join('')}`
  /** `text` as one segment: each character as it is where that is allowed, or as its escape, in upper or lower case. */
  const written = (text: string): string =>
    [...text]
      .map((char) => {
        const escape = encodeURIComponent(char)
        if (char === '%' || char === '/' || (random(2) && escape !== char)) return random(2) ? escape : escape.toLowerCase()

        return char
      })
      .join('')
  for (let run = 0; run < 400; run++) {
    const names = [...new Set(Array.from({ length: 6 }, () => `${name()}\u0000${name()}`))].map((pair) => pair.split('\u0000'))
    const routes = pages('/:one/:two', ...names.map((parts) => `/${parts.map(encodeURIComponent).join('/')}`))
    for (const [i, parts] of names.entries()) {
      const address = `/${parts.map(written).join('/')}`
      tried.add(address)
      expect([address, at(address, routes)[0]]).toEqual([address, routes[i + 1]!.path])
      const other = `/${parts.map((part) => written(`${part}x`)).join('/')}`
      expect([other, at(other, routes)[0]]).toEqual([other, '/:one/:two'])
    }
  }
  expect(tried.size).toBeGreaterThan(1900)
})

describe('links, `base`, tabs and the address bar', () => {
  it('a link to the page is the active one, however the address is written', async () => {
    const routes = pages('/', '/café', '/café/menu')
    start({ routes, url: '/caf%C3%A9' })
    const el = document.createElement('div')
    document.body.appendChild(el)
    const isActive: Record<string, () => boolean> = {}
    const Bar = () => {
      isActive.exact = useIsActive('/café', { exact: true })
      isActive.under = useIsActive('/café')
      isActive.other = useIsActive('/cafe')

      return h('nav', {}, h(Link, { to: '/café' }, 'a'), h(Link, { to: '/caf%c3%a9' }, 'b'), h(Link, { to: '/cafe' }, 'c'))
    }
    mount(h(RouterProvider, { router: router! }, h(Bar, {})), el)
    const current = () => [...el.querySelectorAll('a')].map((a) => a.getAttribute('aria-current'))
    const active = () => ['exact', 'under', 'other'].map((key) => isActive[key]!())
    expect([current(), active()]).toEqual([['page', 'page', null], [true, true, false]])
    await router!.push('/caf%C3%A9/menu')
    expect(active()).toEqual([false, true, false])
    await router!.push('/café')
    expect([current(), active()]).toEqual([['page', 'page', null], [true, true, false]])
  })

  it.each([
    ['/café', '/caf%C3%A9/a%20b?q=/x'],
    ['/caf%C3%A9', '/caf%c3%a9/a%20b?q=/x'],
    ['/caf%C3%A9/', '/caf%C3%A9/a%20b?q=/x'],
  ])('`base: %s` is taken off the address %s', (base, address) => {
    window.history.replaceState(null, '', address)
    start({ mode: 'history', base, routes: pages('/', '/a b') })
    expect([router!.currentRoute().matched[0]?.path, router!.currentRoute().query]).toEqual(['/a b', { q: '/x' }])
  })

  it('`base` alone is the start page, and an address beside it stays as it is', () => {
    for (const [address, path] of [['/app', '/'], ['/app/', '/'], ['/application', '/application']] as const) {
      window.history.replaceState(null, '', address)
      expect(start({ mode: 'history', base: '/app', routes: pages('/') }).currentRoute().path).toBe(path)
      router!.destroy()
    }
  })

  it('in `hash` mode, too', () => {
    window.history.replaceState(null, '', '/#/caf%C3%A9')
    expect(start({ mode: 'hash', routes: pages('/', '/café') }).currentRoute().matched[0]?.path).toBe('/café')
  })

  it('an address below the root of a tab opens that tab', async () => {
    const tabs = routerTabs([{ name: 'home', root: '/' }, { name: 'cafe', root: '/café' }])
    start({ routes: pages('/', '/café', '/café/menu'), tabs, url: '/caf%C3%A9' })
    expect([router!.activeTab(), router!.tabStack('cafe')]).toEqual(['cafe', ['/caf%C3%A9']])
    await router!.push('/')
    await router!.push('/caf%C3%A9/menu')
    expect(router!.activeTab()).toBe('cafe')
  })

  it('a tab whose root has the accent as a character of its own shows the page of that name', async () => {
    const tabs = routerTabs([{ name: 'home', root: '/' }, { name: 'cafe', root: `/${NFD}` }])
    start({ routes: pages('/', '/café', '/café/menu'), tabs, url: '/caf%C3%A9/menu' })
    expect(router!.activeTab()).toBe('cafe')
    await router!.push('/')
    await router!.selectTab('cafe')
    expect(router!.currentRoute().matched[0]?.path).toBe('/café/menu')
  })
})
