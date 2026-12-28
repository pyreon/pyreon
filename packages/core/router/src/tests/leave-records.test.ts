/** Which records a navigation leaves (#5372): their `beforeLeave` runs, parent first, and no other one. */
import { afterEach, describe, expect, test, vi } from 'vitest'
import { h, onUnmount } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { RouterProvider, RouterView } from '../components'
import { guardNotFoundPages } from '../guard-not-found'
import { notFound } from '../not-found'
import { createRouter, onBeforeRouteLeave } from '../router'
import type { RouteRecord, RouterInstance } from '../types'

const Page = () => null

/** Two levels with a param each, and a page that has two addresses. */
function routes(asked: string[]): RouteRecord[] {
  const record = (name: string, path: string, children?: RouteRecord[], more: Partial<RouteRecord> = {}): RouteRecord =>
    ({ path, component: Page, beforeLeave: () => void asked.push(name), ...(children && { children }), ...more })

  return [
    record('home', '/'),
    record('app', '/app', [
      record('teams', 'teams'),
      record('team', 'teams/:team', [
        record('board', 'board'),
        // As the file routes of zero write it: the whole path.
        record('member', '/app/teams/:team/members/:member'),
        record('files', 'files/:path*'),
      ]),
    ]),
    record('user', '/users/:id', [record('user.edit', 'edit')], { alias: ['/people/:who'] }),
    record('list', '/list/:page?'),
  ]
}

async function open(url: string) {
  const asked: string[] = []
  const router = createRouter({ routes: routes(asked), url, mode: 'memory' })
  await router.isReady()

  return { router, asked }
}

describe('beforeLeave', () => {
  test.each<[why: string, from: string, to: string, left: string[]]>([
    ['another page: every record of this one', '/app/teams/1/board', '/', ['app', 'team', 'board']],
    ['another page in the same layouts: the page only', '/app/teams/1/board', '/app/teams/1/members/7', ['board']],
    ['a page beside the inner layout', '/app/teams/1/board', '/app/teams', ['team', 'board']],
    ['into a layout from the page beside it', '/app/teams', '/app/teams/1/board', ['teams']],
    ['the page’s own param', '/app/teams/1/members/7', '/app/teams/1/members/8', ['member']],
    ['a layout’s own param: it, and the page in it', '/app/teams/1/board', '/app/teams/2/board', ['team', 'board']],
    ['the same with a page that spells the whole path', '/app/teams/1/members/7', '/app/teams/2/members/7', ['team', 'member']],
    ['a param of many segments', '/app/teams/1/files/a/b', '/app/teams/1/files/a/c', ['files']],
    ['a param of its own that goes', '/list/2', '/list', ['list']],
    ['a user after another one', '/users/1', '/users/2', ['user']],
    ['the same page at its other address', '/users/1', '/people/1', ['user']],
    ['a user after another one at the other address', '/people/1', '/people/2', ['user']],
    ['only the query', '/app/teams/1/board?tab=a', '/app/teams/1/board?tab=b', []],
    ['only the hash', '/app/teams/1/board', '/app/teams/1/board#end', []],
    ['the page it is on', '/app/teams/1/board', '/app/teams/1/board', []],
  ])('%s', async (_why, from, to, left) => {
    const { router, asked } = await open(from)
    expect(await router.push(to)).toBe('committed')
    expect(asked).toEqual(left)
  })

  test('Back leaves by the same rule', async () => {
    const { router, asked } = await open('/app/teams/1/board')
    await router.push('/app/teams/1/members/7')
    asked.length = 0
    router.back()
    await vi.waitFor(() => expect(router.currentRoute().path).toBe('/app/teams/1/board'))
    expect(asked).toEqual(['member'])
  })

  test('replace, and a redirect: each address that is tried is asked about', async () => {
    const asked: string[] = []
    const all = routes(asked)
    const router = createRouter({ routes: [...all, { path: '/old', component: Page, beforeEnter: () => '/app/teams/1/members/7' }], url: '/app/teams/1/board', mode: 'memory' })
    await router.isReady()
    await router.replace('/old')
    expect(router.currentRoute().path).toBe('/app/teams/1/members/7')
    // Out of everything to `/old`, then only out of the page.
    expect(asked).toEqual(['app', 'team', 'board', 'board'])
  })
})

describe('onBeforeRouteLeave', () => {
  let unmount: (() => void) | undefined
  afterEach(() => unmount?.())

  test.each<[why: string, to: string, asked: string[]]>([
    ['another page', '/other', ['page']],
    ['another param', '/users/2', ['page']],
    ['only the query', '/users/1?tab=b', []],
    ['only the hash', '/users/1#end', []],
  ])('%s', async (_why, to, expected) => {
    const asked: string[] = []
    const User = () => {
      onBeforeRouteLeave(() => void asked.push('page'))

      return h('p', null, 'user')
    }
    const router = createRouter({ routes: [{ path: '/users/:id', component: User }, { path: '/other', component: Page }], url: '/users/1' }) as RouterInstance
    const el = document.createElement('div')
    unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    await vi.waitFor(() => expect(el.textContent).toBe('user'))
    await router.push(to)
    expect(asked).toEqual(expected)
    router.destroy()
  })
})

/** The view and the guards go by one rule: nothing that is typed into a page goes without a question. */
describe('who is asked, and whose view goes', () => {
  /** An app whose records write down who was asked, in `beforeLeave` and in the component, and whose view is gone. */
  function open(url: string) {
    const log = { asked: [] as string[], hooks: [] as string[], gone: [] as string[], refuses: '' }
    const App = (name: string) => () => {
      onBeforeRouteLeave(() => {
        log.hooks.push(name)

        return log.refuses !== name
      })
      onUnmount(() => void log.gone.push(name))

      return h('div', null, name, h(RouterView, {}))
    }
    const record = (name: string, path: string, more: Partial<RouteRecord> = {}): RouteRecord =>
      ({ path, component: App(name), beforeLeave: () => void log.asked.push(name), ...more }) as RouteRecord
    const loader = async () => 1
    const missing = async ({ params }: { params: Record<string, string> }) => (params.id === '9' ? notFound() : 1)
    const router = createRouter({
      url,
      guardNotFound: guardNotFoundPages(),
      routes: [
        record('root', '/', {
          notFoundComponent: () => 'nothing here',
          children: [
            record('app', '/app', { loader, children: [record('item', ':id'), record('list', 'list/all')] }),
            record('outer', '/m', { children: [record('middle', '', { loader, children: [record('page', ':id')] })] }),
            record('path', '/path', { loader, loaderKey: ({ path }) => path, children: [record('path.page', ':id')] }),
            record('query', '/query', { loader, loaderKey: ({ query }) => String(query.id) }),
            record('fixed', '/fixed/:id', { loader, loaderKey: () => 'one', children: [record('fixed.page', ':tab')] }),
            record('one', '/one/:id', { loader, loaderKey: () => 'one' }),
            record('plain', '/plain', { children: [record('plain.page', ':id'), record('plain.new', 'new')] }),
            record('user', '/user/:id', { children: [record('edit', 'edit')] }),
            record('shop', '/shop', { children: [record('shop.item', ':id', { loader: missing }), record('shop.old', 'old/:id', { beforeEnter: missing as never })] }),
            record('own', '/own', { notFoundComponent: () => 'no such page', children: [record('own.item', ':id', { loader: missing })] }),
          ],
        }),
      ],
    }) as RouterInstance
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    /** Every view shows its page, and every loader has answered. */
    const settled = async () => {
      const { matched, isNotFound } = router.currentRoute()
      await vi.waitFor(() => expect(el.querySelectorAll('[data-pyreon-router-view]').length).toBe(isNotFound ? matched.length : matched.length + 1))
    }

    return {
      log,
      router,
      el,
      settled,
      /** One navigation: who was asked, and whose view went. */
      go: async (to: string) => {
        Object.assign(log, { asked: [], hooks: [], gone: [] })
        const result = await router.push(to)
        await settled()

        return { result, asked: log.asked, hooks: log.hooks, gone: log.gone }
      },
      close: () => {
        unmount()
        router.destroy()
      },
    }
  }

  test.each<[why: string, way: string[], left: string[], gone?: string[]]>([
    ['the default key of a layout holds the params of its pages', ['/app/1', '/app/2'], ['app', 'item']],
    ['also when the page beside them has none', ['/app', '/app/2'], ['app']],
    ['of a layout in the middle: it, and the page', ['/m/1', '/m/2'], ['middle', 'page']],
    ['a page without a param of its own changes no key', ['/app', '/app/list/all'], []],
    ['a `loaderKey` with the path', ['/path/a', '/path/b'], ['path', 'path.page']],
    ['a `loaderKey` with a value of the query', ['/query?id=1', '/query?id=2'], ['query']],
    ['and another value of it', ['/query?id=1&tab=a', '/query?id=1&tab=b'], []],
    ['a `loaderKey` that stays, in a layout: asked for its own param, although its view stays', ['/fixed/1/a', '/fixed/2/b'], ['fixed', 'fixed.page'], ['fixed.page']],
    ['a `loaderKey` that stays, in a page: another param is another page', ['/one/1', '/one/2'], ['one']],
    ['a layout that becomes the page', ['/plain/1', '/plain'], ['plain', 'plain.page']],
    ['a page that becomes the layout', ['/plain', '/plain/1'], []],
    ['a layout without a loader: asked for its own param, although its view stays', ['/user/1/edit', '/user/2/edit'], ['user', 'edit'], ['edit']],
    ['compared with the page before, not with an earlier one', ['/plain/1', '/plain/new', '/plain'], ['plain.new']],
    ['the same with a loader', ['/app/1', '/app/list/all', '/app'], ['list']],
    ['a page that a loader does not find: the layout goes too', ['/shop/1', '/shop/9'], ['shop.item', 'shop']],
    ['a page that a guard does not find', ['/shop/1', '/shop/old/9'], ['shop.item', 'shop']],
    ['from the layout itself, which leaves nobody at first', ['/shop', '/shop/9'], ['shop']],
    ['a layout with a not-found page of its own stays', ['/own/1', '/own/9'], ['own.item']],
  ])('%s: %j', async (_why, way, left, gone = left) => {
    const app = open(way[0]!)
    await app.settled()
    for (const step of way.slice(1, -1)) await app.go(step)
    const last = await app.go(way.at(-1)!)
    expect(last).toEqual({ result: 'committed', asked: left, hooks: expect.anything(), gone: expect.anything() })
    expect(last.hooks.toSorted()).toEqual(left.toSorted())
    expect(last.gone.toSorted()).toEqual(gone.toSorted())
    app.close()
  })

  test.each([
    ['the loader', '/shop/9'],
    ['the guard', '/shop/old/9'],
  ])('a layout that says no to the not-found page of %s keeps the page and the address', async (_who, to) => {
    const app = open('/shop/1')
    await app.settled()
    app.log.refuses = 'shop'
    expect(await app.go(to)).toEqual({ result: 'cancelled', asked: ['shop.item', 'shop'], hooks: ['shop.item', 'shop'], gone: [] })
    expect(app.router.currentRoute().path).toBe('/shop/1')
    expect(app.el.textContent).toBe('rootshopshop.item')
    app.log.refuses = ''
    expect(await app.go('/shop/2')).toMatchObject({ result: 'committed', asked: ['shop.item'], gone: ['shop.item'] })
    app.close()
  })

  test('any way through the app: nobody goes unasked, and nobody is asked twice', async () => {
    const pages = ['/app', '/app/1', '/app/2', '/app/list/all', '/m/1', '/m/2', '/path/a', '/path/b', '/query?id=1', '/query?id=1&tab=a', '/query?id=2', '/fixed/1/a', '/fixed/2/a']
    pages.push('/one/1', '/one/2', '/plain', '/plain/1', '/plain/2', '/plain/new', '/user/1', '/user/1/edit', '/user/2/edit', '/shop', '/shop/1', '/shop/9', '/shop/old/9', '/own', '/own/1', '/own/9')
    let state = 1
    const next = (list: string[]): string => list[(state = (state * 48271) % 2147483647) % list.length]!
    for (let walk = 0; walk < 60; walk++) {
      const app = open('/app')
      await app.settled()
      const way: string[] = []
      for (let step = 0; step < 5; step++) {
        // Half of the steps stay in one part of the app.
        const near = pages.filter((page) => page.split('/')[1] === way.at(-1)?.split('/')[1])
        way.push(next(state % 2 && near.length > 0 ? near : pages))
        const { asked, hooks, gone } = await app.go(way.at(-1)!)
        // Their view stays, and the param they are left for is their own.
        const kept = asked.filter((name) => !gone.includes(name) && name !== 'fixed' && name !== 'user')
        expect({ way, unasked: gone.filter((name) => !asked.includes(name)), kept, twice: asked.filter((name, i) => asked.indexOf(name) !== i) }).toEqual({ way, unasked: [], kept: [], twice: [] })
        expect(hooks.toSorted()).toEqual(asked.toSorted())
      }
      app.close()
    }
  })
})
