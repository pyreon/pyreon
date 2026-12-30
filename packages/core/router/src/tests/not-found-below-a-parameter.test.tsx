/**
 * An address without a page gets the nearest `notFoundComponent`, also when the
 * path of its layout has a parameter: `/fr/unknown` that of `/:lang`. The
 * address goes down the routes as a page's does, a written part before a
 * parameter.
 */
import { h } from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardNotFoundPages } from '../guard-not-found'
import { notFound, RouterProvider, RouterView, useParams } from '../index'
import { resolveRoute } from '../match'
import { createRouter, setActiveRouter } from '../router'
import { preloadRoute } from '../server-loaders'
import type { RouteRecord, RouterInstance } from '../types'

const names = new Map<unknown, string>()
/** A component with a name to look for in the chain. */
const named = (name: string): ComponentFn => {
  const component: ComponentFn = () => null
  names.set(component, name)

  return component
}
const PAGE = named('page')
const page = (path: string): RouteRecord => ({ path, component: PAGE })
/** A layout with a not-found page of its own: `Lang` has `Lang404`. */
const layout = (path: string, name: string, children: RouteRecord[]): RouteRecord => ({
  path,
  component: named(name),
  notFoundComponent: named(`${name}404`),
  children,
})

const chainOf = (route: { matched: RouteRecord[] }): string => route.matched.map(({ component }) => names.get(component) ?? '?').join(' > ')
/** The chain and the parameters of an address that has no page. */
function at(url: string, routes: RouteRecord[]): [chain: string, params: Record<string, string>] {
  const route = resolveRoute(url, routes)
  expect(route.isNotFound ?? route.matched.length === 0).toBe(true)

  return [chainOf(route), { ...route.params }]
}

const LANG = layout('/:lang', 'Lang', [page('about')])

describe('the not-found page of a layout with a parameter', () => {
  it.each([
    ['below it', '/fr/unknown'],
    ['below one of its pages', '/fr/about/more'],
    ['with a slash at the end', '/fr/unknown/'],
    ['with doubled slashes', '//fr//unknown'],
    ['with a query and a fragment', '/fr/unknown?a=1#b'],
  ])('is shown %s', (_name, url) => {
    expect(at(url, [LANG])).toEqual(['Lang > Lang404', { lang: 'fr' }])
  })

  it('has the parameter decoded, as a page has it', () => {
    expect(at('/fran%C3%A7ais/unknown', [LANG])).toEqual(['Lang > Lang404', { lang: 'français' }])
  })

  it('is shown for an optional one', () => {
    expect(at('/fr/unknown', [layout('/:lang?', 'Lang', [page('about')])])).toEqual(['Lang > Lang404', { lang: 'fr' }])
  })

  it('stands inside the layouts above it, before the page of the root', () => {
    const routes = [layout('/', 'Root', [page('about'), layout('shop/:id', 'Shop', [page('info')])])]

    expect(at('/shop/7/unknown', routes)).toEqual(['Root > Shop > Shop404', { id: '7' }])
    expect(at('/unknown', routes)).toEqual(['Root > Root404', {}])
  })

  it('has the parameters of all its layouts', () => {
    const routes = [layout('/:lang', 'Lang', [layout('docs/:part', 'Docs', [page('list')])])]

    expect(at('/fr/docs/api/unknown', routes)).toEqual(['Lang > Docs > Docs404', { lang: 'fr', part: 'api' }])
    // The parameter of a layout that is not on screen is not there.
    expect(at('/fr/docs', routes)).toEqual(['Lang > Lang404', { lang: 'fr' }])
  })

  it('is that of a layout without a path around it, too', () => {
    expect(at('/fr/unknown', [layout('', 'Group', [page('/:lang'), page('/:lang/about')])])).toEqual(['Group > Group404', {}])
  })
})

describe('which of two', () => {
  const inBothOrders = (routes: RouteRecord[]): RouteRecord[][] => [routes, [...routes].reverse()]

  it('a written part before a parameter, whatever comes first in the list', () => {
    for (const routes of inBothOrders([LANG, layout('/shop', 'Shop', [page('cart')])])) {
      expect(at('/shop/unknown', routes)).toEqual(['Shop > Shop404', {}])
      expect(at('/fr/unknown', routes)).toEqual(['Lang > Lang404', { lang: 'fr' }])
    }
  })

  it('below a written part never the page of a parameter beside it', () => {
    for (const shop of [page('/shop'), page('/shop/cart')]) {
      for (const routes of inBothOrders([LANG, shop])) {
        expect(at('/shop/unknown', routes)).toEqual(['', {}])
        expect(at('/shop/unknown', [layout('/', 'Root', routes)])).toEqual(['Root > Root404', {}])
      }
    }
  })

  it('of two parameters at one place the one whose routes go on', () => {
    for (const routes of inBothOrders([LANG, layout('/:org', 'Org', [page('team')])])) {
      expect(at('/x/about/unknown', routes)).toEqual(['Lang > Lang404', { lang: 'x' }])
      expect(at('/x/team/unknown', routes)).toEqual(['Org > Org404', { org: 'x' }])
    }
  })

  it('and when both do not, the first in the list', () => {
    expect(at('/x/unknown', [LANG, layout('/:organisation', 'Org', [page('team')])])).toEqual(['Lang > Lang404', { lang: 'x' }])
  })

  it('a page beside the layout has no say', () => {
    expect(at('/fr/unknown', [page('/:slug'), LANG])).toEqual(['Lang > Lang404', { lang: 'fr' }])
  })
})

describe('a layout with a parameter runs as for a page that is there', () => {
  let stop: (() => void) | undefined

  afterEach(() => {
    stop?.()
    stop = undefined
    setActiveRouter(null)
  })

  it('with its guard, its loader and its meta', async () => {
    const guard = vi.fn(() => true)
    const loader = vi.fn(async ({ params }: { params: Record<string, string> }) => params.lang)
    const lang: RouteRecord = { ...LANG, beforeEnter: guard, loader, meta: { title: 'Language' } }
    const router = createRouter({ routes: [lang], url: '/fr/unknown' }) as RouterInstance
    await preloadRoute(router, '/fr/unknown')

    const route = router.currentRoute()
    expect([chainOf(route), route.isNotFound, route.meta.title]).toEqual(['Lang > Lang404', true, 'Language'])
    expect(guard).toHaveBeenCalledTimes(1)
    expect(router._loaderData.get(lang)).toBe('fr')
  })

  it('for a loader of a page in it that finds nothing', async () => {
    const item: RouteRecord = { ...page('items/:id'), loader: async () => notFound() }
    const router = createRouter({ routes: [layout('/:lang', 'Lang', [item])], url: '/fr/items/9' }) as RouterInstance
    await preloadRoute(router, '/fr/items/9')

    const route = router.currentRoute()
    expect([chainOf(route), route.isNotFound, route.params]).toEqual(['Lang > Lang404', true, { lang: 'fr', id: '9' }])
  })

  it('for a guard of a page in it that finds nothing', async () => {
    const item: RouteRecord = { ...page('items/:id'), beforeEnter: () => notFound() }
    const router = createRouter({ routes: [layout('/', 'Root', [page('about'), layout(':lang', 'Lang', [item])])], mode: 'memory', guardNotFound: guardNotFoundPages() })
    await router.push('/fr/items/9')

    const route = router.currentRoute()
    expect([chainOf(route), route.isNotFound, route.params]).toEqual(['Root > Lang > Lang404', true, { lang: 'fr', id: '9' }])
  })

  it('and has its parameter, in useParams and in its props', async () => {
    const Lang = (props: { params: { lang: string } }) => {
      const first = useParams<{ lang: string }>().lang

      return h('div', null, first, ' ', () => props.params.lang, ' ', h(RouterView, null))
    }
    const routes: RouteRecord[] = [{ path: '/:lang', component: Lang as ComponentFn, notFoundComponent: () => 'nothing here', children: [page('about')] }]
    const router = createRouter({ routes, url: '/fr/unknown', mode: 'memory' })
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
    stop = () => {
      unmount()
      router.destroy()
    }
    await router.isReady()
    await vi.waitFor(() => expect(el.textContent).toBe('fr fr nothing here'))

    // The layout stays, as between two pages: what it read at the start does too.
    await router.push('/de/unknown')
    await vi.waitFor(() => expect(el.textContent).toBe('fr de nothing here'))
  })
})
