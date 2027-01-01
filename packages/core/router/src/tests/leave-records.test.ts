/** Which records a navigation leaves (#5372): their `beforeLeave` runs, parent first, and no other one. */
import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { h, nativeCompat, onUnmount, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { RouterProvider, RouterView } from '../components'
import { guardNotFoundPages } from '../guard-not-found'
import { lazy } from '../lazy'
import { _beforeHydration } from '../life'
import { useLoaderData } from '../loader'
import { notFound } from '../not-found'
import { redirect } from '../redirect'
import { createRouter, onBeforeRouteLeave } from '../router'
import type { AnyLoaderContext, ResolvedRoute, RouteRecord, RouterInstance } from '../types'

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
  // Without a view, the page of a navigation counts as shown.
  await router.replace(url)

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
    await router.replace('/app/teams/1/board')
    await router.replace('/old')
    expect(router.currentRoute().path).toBe('/app/teams/1/members/7')
    // Out of everything to `/old`, then only out of the page.
    expect(asked).toEqual(['app', 'team', 'board', 'board'])
  })

  test.each<[start: string, more: Partial<RouteRecord>, guard?: boolean]>([
    ['nothing to wait for', {}],
    ['a global guard', {}, true],
    ['a guard of its own', { beforeEnter: () => true }],
    ['a loader', { loader: async () => 1 }],
  ])('before a view shows anything nobody is asked, and without a view the page of a navigation counts as shown. The start has %s', async (_what, more, isGuarded) => {
    const asked: string[] = []
    let answer = true
    const page = (path: string, extra: Partial<RouteRecord> = {}): RouteRecord =>
      ({ path, component: Page, beforeLeave: () => (asked.push(path.slice(1)), answer), ...extra }) as RouteRecord
    const router = createRouter({
      url: '/start',
      mode: 'memory',
      beforeEach: isGuarded ? [() => true] : [],
      routes: [page('/start', more), page('/a', { loader: async () => 1 }), page('/b')],
    })
    expect(await router.push('/a')).toBe('committed')
    expect(asked).toEqual([])
    expect(await router.push('/b')).toBe('committed')
    expect(asked).toEqual(['a'])
    answer = false
    expect(await router.push('/a')).toBe('cancelled')
    expect(router.currentRoute().path).toBe('/b')
    router.destroy()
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

/** Who is on the screen and goes away is asked, once in a navigation: nothing that is typed into a page goes without a question. */
describe('who is asked, and whose view goes', () => {
  type Answer = () => unknown
  const breaks: Answer = () => {
    throw new Error('broken')
  }

  afterEach(() => vi.restoreAllMocks())

  /**
   * An app that writes down who is asked, in `beforeLeave` and in the component, and whose view is gone. Its global guard, its
   * loaders and its leave guards answer what a test wants. `isFlat`: the parts of the app stand beside its home page, and not
   * inside a layout. So the not-found page has no layout, and a global guard can show it. `isGuarded: false`: no global guard.
   */
  function open(url: string, { isFlat = false, isGuarded = true, guard }: { isFlat?: boolean; isGuarded?: boolean; guard?: (to: ResolvedRoute) => unknown } = {}) {
    const log = {
      /** The records whose `beforeLeave` was asked, and those in whose component `onBeforeRouteLeave` was. */
      asked: [] as string[],
      hooks: [] as string[],
      /** Each question, with the address it is about. */
      questions: [] as string[],
      gone: [] as string[],
      errors: [] as unknown[],
      /** The address of the last navigation, which can be a redirect. */
      last: '',
      guard,
      /** What a component's guard, a `beforeLeave`, a route's own guard and a loader answer, by the name of the record. */
      says: {} as Record<string, Answer | undefined>,
      leaves: {} as Record<string, Answer | undefined>,
      enters: {} as Record<string, Answer | undefined>,
      loads: {} as Record<string, Answer | undefined>,
      /** What every loader does first. */
      load: undefined as ((path: string) => unknown) | undefined,
    }
    const App = (name: string) => () => {
      onBeforeRouteLeave((to) => {
        log.hooks.push(name)
        log.questions.push(`component of ${name} → ${to.path}`)

        return log.says[name]?.() as undefined
      })
      onUnmount(() => void log.gone.push(name))

      return h('div', null, name, h(RouterView, {}))
    }
    const record = (name: string, path: string, more: Partial<RouteRecord> = {}): RouteRecord =>
      ({
        path,
        component: App(name),
        beforeLeave: (to: ResolvedRoute) => {
          log.asked.push(name)
          log.questions.push(`${name} → ${to.path}`)

          return log.leaves[name]?.() as undefined
        },
        ...more,
        ...(more.loader && {
          // Each navigation asks the loader.
          gcTime: 0,
          loader: async (ctx: AnyLoaderContext) => {
            log.load?.(ctx.path)
            const answer = log.loads[name]?.()

            return answer ?? more.loader!(ctx)
          },
        }),
      }) as RouteRecord
    const loader = async () => 1
    const missing = async ({ params }: { params: Record<string, string> }) => (params.id === '9' ? notFound() : 1)
    const fails = async ({ query }: { query: Record<string, string> }) => {
      if (query.q === 'b') throw new Error('no feed')
    }
    const errorComponent = () => h('i', null, 'failed')
    const parts = [
      record('app', '/app', { loader, errorComponent, children: [record('item', ':id'), record('list', 'list/all')] }),
      record('outer', '/m', { children: [record('middle', '', { loader, children: [record('page', ':id')] })] }),
      record('path', '/path', { loader, loaderKey: ({ path }) => path, children: [record('path.page', ':id')] }),
      record('query', '/query', { loader, loaderKey: ({ query }) => String(query.id) }),
      record('fixed', '/fixed/:id', { loader, loaderKey: () => 'one', children: [record('fixed.page', ':tab')] }),
      record('one', '/one/:id', { loader, loaderKey: () => 'one' }),
      record('plain', '/plain', { children: [record('plain.page', ':id'), record('plain.new', 'new')] }),
      record('user', '/user/:id', { children: [record('edit', 'edit')] }),
      record('shop', '/shop', { children: [record('shop.item', ':id', { loader: missing }), record('shop.old', 'old/:id', { beforeEnter: missing as never })] }),
      record('own', '/own', {
        notFoundComponent: () => 'no such page',
        beforeEnter: () => log.enters.own?.() as undefined,
        children: [record('own.item', ':id', { loader: missing })],
      }),
      record('feed', '/feed', { loader: fails, errorComponent }),
      record('desk', '/desk', { children: [record('desk.page', ':id', { loader: fails, errorComponent })] }),
      record('panel', '/panel', { loader: fails, loaderKey: () => 'panel', errorComponent, children: [record('panel.page', ':id')] }),
    ]
    const home = { notFoundComponent: () => 'nothing here' }
    const router = createRouter({
      url,
      mode: 'memory',
      guardNotFound: guardNotFoundPages(),
      onError: (error) => void log.errors.push(error),
      beforeEach: isGuarded
        ? [
            (to) => {
              log.last = to.path

              return log.guard?.(to) as undefined
            },
          ]
        : [],
      routes: isFlat ? [record('root', '/', home), ...parts] : [record('root', '/', { ...home, loader, loaderKey: () => 'root', children: parts })],
    }) as RouterInstance
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    /** No navigation runs, and every view shows its page, or the error page of the first record that failed. */
    const settled = () =>
      vi.waitFor(
        () => {
          const { matched, isNotFound } = router.currentRoute()
          const failed = matched.findIndex((r) => r.errorComponent && router._loaderDataKeys.has(r) && !router._loaderData.has(r))
          expect(matched.length).toBeGreaterThan(0)
          expect(router._busy()).toBe(0)
          expect(el.querySelectorAll('[data-pyreon-router-view]').length).toBe(failed >= 0 ? failed + 1 : matched.length + (isNotFound ? 0 : 1))
        },
        { interval: 1 },
      )

    return {
      log,
      router,
      el,
      settled,
      /** What stands in the address, on the screen and in the store. */
      shows: () => [router.currentRoute().path, router.currentRoute().query, el.textContent, [...router._loaderData.values()], [...router._loaderDataKeys.values()]],
      /** One navigation: who was asked, and whose view went. */
      go: async (to: string) => {
        Object.assign(log, { asked: [], hooks: [], questions: [], gone: [] })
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
    ['a loader that fails, and has an error page: the page goes', ['/feed?q=a', '/feed?q=b'], ['feed']],
    ['in a layout: it, and the page in it', ['/panel/1?q=a', '/panel/1?q=b'], ['panel', 'panel.page']],
    ['a page whose error page is on the screen is not there', ['/feed?q=a', '/feed?q=b', '/plain'], []],
    ['nor one inside the error page of a layout', ['/panel/1?q=a', '/panel/1?q=b', '/panel/2?q=a'], []],
    ['but the layout around the error page is, and is asked', ['/desk/1?q=a', '/desk/1?q=b', '/plain'], ['desk']],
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
  ])('a layout that says no to the not-found page of %s keeps the page, its data and the address', async (_who, to) => {
    const app = open('/shop/1')
    await app.settled()
    const before = app.shows()
    app.log.says.shop = () => false
    expect(await app.go(to)).toEqual({ result: 'cancelled', asked: ['shop.item', 'shop'], hooks: ['shop.item', 'shop'], gone: [] })
    expect(app.shows()).toEqual(before)
    expect(app.el.textContent).toBe('rootshopshop.item')
    app.log.says = {}
    expect(await app.go('/shop/2')).toMatchObject({ result: 'committed', asked: ['shop.item'], gone: ['shop.item'] })
    app.close()
  })

  test('a page that says no to its error page keeps its data and the address', async () => {
    const app = open('/feed?q=a')
    await app.settled()
    const before = app.shows()
    app.log.says.feed = () => false
    expect(await app.go('/feed?q=b')).toEqual({ result: 'cancelled', asked: ['feed'], hooks: ['feed'], gone: [] })
    expect(app.shows()).toEqual(before)
    app.close()
  })

  test.each([
    ['from a page in the layout', '/shop/1', ['shop.item', 'shop']],
    ['from the layout itself', '/shop', ['shop']],
  ])('a global guard that says `notFound()`: each is asked once, %s', async (_where, from, left) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const app = open(from, { isFlat: true })
    await app.settled()
    const before = app.shows()
    app.log.guard = (to) => (to.path === '/shop/2' ? notFound() : undefined)

    // A layout that says no.
    app.log.says.shop = () => false
    expect(await app.go('/shop/2')).toMatchObject({ result: 'cancelled', hooks: ['shop'], gone: [] })
    expect(app.shows()).toEqual(before)

    app.log.says = {}
    const { result, asked, hooks, gone } = await app.go('/shop/2')
    expect([result, asked, hooks.toSorted(), gone.toSorted()]).toEqual(['committed', left, left.toSorted(), left.toSorted()])
    expect(app.el.textContent).toBe('nothing here')
    app.close()
  })

  test('the page that shows is asked about, when a guard and then a loader say `notFound()`', async () => {
    const app = open('/own/1')
    await app.settled()
    // The guard of `own` has no page inside `own`. The loader of the layout around it finds one there, which does not show.
    app.log.enters.own = () => notFound()
    app.log.loads.root = () => notFound()
    const { result, asked, hooks, gone } = await app.go('/own/2')
    expect([result, asked, hooks.toSorted(), gone.toSorted()]).toEqual(['committed', ['own.item', 'own'], ['own', 'own.item'], ['own', 'own.item']])
    expect(app.el.textContent).toBe('rootnothing here')
    app.close()
  })

  test.each(
    [true, false].flatMap((isGuarded) =>
      (['says', 'leaves'] as const).flatMap((where): [where: 'says' | 'leaves', what: string, isGuarded: boolean, step: Answer, errors: number][] => [
        [where, 'throws', isGuarded, breaks, 1],
        [where, 'throws `notFound()`', isGuarded, () => notFound(), 0],
      ]),
    ),
  )('behind the loaders a leave guard (%s) that %s ends the navigation like one in front of them, a global guard: %s', async (where, _what, isGuarded, step, errors) => {
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const ends: unknown[] = []
    // `shop` goes for another part of the app, and for the not-found page that the loader brings. That page is inside a layout,
    // or (`isFlat`) it has none, and a guard could show it.
    for (const [to, isFlat] of [['/plain/1', false], ['/shop/9', false], ['/plain/1', true], ['/shop/9', true]] as const) {
      const app = open('/shop/1', { isGuarded, isFlat })
      await app.settled()
      const before = app.shows()
      app.log[where].shop = step
      const { result, gone } = await app.go(to)
      expect(app.shows()).toEqual(before)
      expect(app.log.errors.length).toBe(errors)
      // A copy: what `close` takes down is written in as well.
      ends.push([result, [...gone], printed.mock.calls.map(([message]) => message)])
      printed.mockClear()
      app.close()
    }
    const cancelled = ['cancelled', [], errors ? [expect.stringContaining('guard')] : []]
    expect(ends).toEqual([cancelled, cancelled, cancelled, cancelled])
  })

  test.each(['says', 'leaves'] as const)('a leave guard (%s) that throws `redirect()` sends the visitor there, in front of the loaders and behind them', async (where) => {
    for (const to of ['/user/1', '/shop/9']) {
      const app = open('/shop/1')
      await app.settled()
      let isFirst = true
      app.log[where].shop = () => {
        if (!isFirst) return

        isFirst = false
        redirect('/plain')
      }
      const { result, gone } = await app.go(to)
      expect([result, app.router.currentRoute().path, gone.toSorted(), app.log.errors]).toEqual(['committed', '/plain', ['shop', 'shop.item'], []])
      app.close()
    }
  })

  test('Back to an address that has no page any more: a layout that says no gets the old address back', async () => {
    const app = open('/shop/1')
    await app.settled()
    await app.go('/shop/2')
    const before = app.shows()
    app.log.loads['shop.item'] = () => notFound()
    app.log.says.shop = () => false
    app.log.hooks.length = 0
    app.router.back()
    await vi.waitFor(() => expect(app.log.hooks).toEqual(['shop.item', 'shop']))
    await app.settled()
    expect(app.shows()).toEqual(before)

    // And the place in the history: Back goes to the same page again.
    app.log.loads = {}
    app.log.says = {}
    app.router.back()
    await vi.waitFor(() => expect(app.router.currentRoute().path).toBe('/shop/1'))
    app.close()
  })

  describe('the first page: as long as none has been shown, nobody is asked', () => {
    const no = Object.fromEntries(['root', 'shop', 'shop.item', 'shop.old', 'plain', 'plain.page'].map((name) => [name, () => false]))

    test.each(
      [true, false].flatMap((isGuarded) => ['/shop/9', '/shop/9#x', '/shop/old/9', '/shop/old/9#x'].map((address) => [address, isGuarded] as const)),
    )('loaded with `replace()`, as zero does it without the page of a server: %s, a global guard: %s', async (address, isGuarded) => {
      const app = open(address.split('#')[0]!, { isGuarded })
      Object.assign(app.log, { says: no, leaves: no })
      expect(await app.router.replace(address, { scroll: false })).toBe('committed')
      await app.settled()
      expect(app.log.questions).toEqual([])
      expect([app.router.currentRoute().path, app.router.currentRoute().hash]).toEqual([address.split('#')[0], address.split('#')[1] ?? ''])
      expect(app.el.textContent).toBe('rootnothing here')
      app.close()
    })

    test.each(['a global guard', 'a loader'])('%s sends the first page elsewhere', async (who) => {
      const isThere = (path: string) => path === '/user/1'
      const app = open('/plain/1', { guard: (to) => (who === 'a loader' || isThere(to.path) ? undefined : '/user/1') })
      if (who === 'a loader') app.log.load = (path) => (isThere(path) ? undefined : redirect('/user/1'))
      Object.assign(app.log, { says: no, leaves: no })
      await app.router.isReady()
      await app.settled()
      expect(app.router.currentRoute().path).toBe('/user/1')
      expect(app.log.questions).toEqual([])
      app.close()
    })

    test.each(['its guard', 'its data', 'its code'])('somebody goes on while it waits for %s', async (what) => {
      const never = () => new Promise<never>(() => {})
      const beforeLeave = vi.fn(() => false)
      const router = createRouter({
        url: '/slow',
        mode: 'memory',
        routes: [
          {
            path: '/slow',
            component: what === 'its code' ? lazy(never) : Page,
            beforeLeave,
            ...(what === 'its guard' && { beforeEnter: never }),
            ...(what === 'its data' && { loader: never }),
          },
          { path: '/other', component: Page },
          { path: '/last', component: Page },
        ],
      })
      const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), document.createElement('div'))
      await new Promise((done) => setTimeout(done, 1))
      void router.push('/other')
      expect(await router.push('/last')).toBe('committed')
      expect(beforeLeave).not.toHaveBeenCalled()
      unmount()
      router.destroy()
    })

    test('one that comes while a navigation waits is asked behind the loaders', async () => {
      const beforeLeave = vi.fn(() => false)
      let code!: (page: () => string) => void
      let answer!: (data: number) => void
      const router = createRouter({
        url: '/form',
        mode: 'memory',
        routes: [
          { path: '/form', component: lazy(() => new Promise((done) => (code = done))), beforeLeave },
          { path: '/slow', component: Page, loader: () => new Promise((done) => (answer = done)) },
        ],
      })
      const el = document.createElement('div')
      const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
      await vi.waitFor(() => expect(code).toBeTypeOf('function'))
      const end = router.push('/slow')
      await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
      expect(beforeLeave).not.toHaveBeenCalled()
      code(() => 'form')
      await vi.waitFor(() => expect(el.textContent).toBe('form'))
      answer(1)
      expect(await end).toBe('cancelled')
      expect(beforeLeave).toHaveBeenCalledTimes(1)
      expect([router.currentRoute().path, el.textContent]).toEqual(['/form', 'form'])
      unmount()
      router.destroy()
    })

    /** A page that the server drew (`html`), whose guard waits for `decide` in the browser. */
    function drawn(more: Partial<RouteRecord> = {}, html = '<div data-pyreon-router-view><form></form></div>') {
      const container = document.body.appendChild(document.createElement('div'))
      onTestFinished(() => container.remove())
      container.innerHTML = html
      const beforeLeave = vi.fn(() => false)
      let decide!: (answer: boolean | string) => void
      const decision = new Promise<boolean | string>((done) => (decide = done))
      const router = createRouter({
        url: '/form',
        mode: 'memory',
        routes: [
          { path: '/form', component: lazy(async () => Page), beforeLeave, beforeEnter: () => decision, ...more },
          { path: '/login', component: Page },
          { path: '/old', redirect: '/login', component: Page },
        ],
      }) as unknown as RouterInstance

      return { router, beforeLeave, decide, wait: _beforeHydration(router, !more.loader) }
    }

    test('one that the server drew is on the screen from the start', async () => {
      const { router, beforeLeave, decide, wait } = drawn()
      expect(await router.push('/login')).toBe('cancelled')
      expect(beforeLeave).toHaveBeenCalledTimes(1)
      decide(true)
      await wait
      router.destroy()
    })

    test.each(['Loading…', '<p>Loading…</p>', '<div data-pyreon-router-view><!--v--></div>'])('not while the container says that the app loads: %s', async (html) => {
      const { router, beforeLeave } = drawn({}, html)
      expect(await router.push('/login')).toBe('committed')
      expect(beforeLeave).not.toHaveBeenCalled()
      router.destroy()
    })

    test('also while its loader, which has an error page, has not answered', async () => {
      const loader = vi.fn(() => new Promise<never>(() => {}))
      const { router, beforeLeave } = drawn({ beforeEnter: [], loader, errorComponent: Page })
      await vi.waitFor(() => expect(loader).toHaveBeenCalled())
      expect(await router.push('/login')).toBe('cancelled')
      expect(beforeLeave).toHaveBeenCalledTimes(1)
      router.destroy()
    })

    test('until its guard refuses it, although its HTML stays', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { router, beforeLeave, decide, wait } = drawn()
      decide(false)
      await vi.waitFor(() => expect(router._initialError.peek()?.isRefused).toBe(true))
      expect(await router.push('/login')).toBe('committed')
      expect(beforeLeave).not.toHaveBeenCalled()
      expect(await wait).toBe(false)
      router.destroy()
    })

    test.each(['/login', '/old'])('until its guard sends the visitor elsewhere: %s', async (target) => {
      const { router, beforeLeave, decide, wait } = drawn()
      decide(target)
      expect(await wait).toBe(false)
      expect(router.currentRoute().path).toBe('/login')
      expect(beforeLeave).not.toHaveBeenCalled()
      router.destroy()
    })
  })

  test.each(['/desk/lazy', '/'])('a page whose code does not come shows an error, so only the layout around it is asked, from %s', async (url) => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const asked: string[] = []
    const router = createRouter({
      url,
      mode: 'memory',
      routes: [
        { path: '/', component: Page },
        {
          path: '/desk',
          component: () => h(RouterView, {}),
          beforeLeave: () => void asked.push('desk'),
          children: [{ path: 'lazy', component: lazy(() => Promise.reject(new Error('no code'))), beforeLeave: () => void asked.push('page') }],
        },
      ],
    })
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    if (url === '/') void router.push('/desk/lazy')
    // The code is asked for four times.
    await vi.advanceTimersByTimeAsync(10_000)
    vi.useRealTimers()
    expect(el.querySelector('[role=alert]')).not.toBeNull()
    expect(await router.push('/')).toBe('committed')
    expect(asked).toEqual(['desk'])
    unmount()
    router.destroy()
  })

  test.each([false, true])('a page that shows its error is not asked, and the next one of the same route comes (shows that it loads: %s)', async (hasLoading) => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const beforeLeave = vi.fn(() => false)
    const Item = lazy(() => Promise.reject(new Error('no code')), { error: () => 'ERROR', ...(hasLoading && { loading: () => 'loading' }) })
    const router = createRouter({
      url: '/',
      mode: 'memory',
      routes: [
        { path: '/', component: Page },
        { path: '/x/:id', component: Item, beforeLeave },
      ],
    })
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    for (const address of ['/x/1', '/x/2']) {
      const end = router.push(address)
      // The code is asked for four times.
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await end).toBe('committed')
      expect(el.textContent).toBe('ERROR')
    }
    expect(await router.push('/')).toBe('committed')
    expect(beforeLeave).not.toHaveBeenCalled()
    vi.useRealTimers()
    unmount()
    router.destroy()
  })

  test('a layout that stays, and shows its error, is not asked after a navigation inside it either, but as soon as it is there', async () => {
    const beforeLeave = vi.fn(() => false)
    let isDown = true
    const router = createRouter({
      url: '/shop/1',
      mode: 'memory',
      onError: () => {},
      routes: [
        { path: '/', component: Page },
        {
          path: '/shop',
          component: () => h('main', null, 'shop', h(RouterView, {})),
          errorComponent: () => 'ERROR',
          loader: async () => {
            if (isDown) throw new Error('down')
          },
          loaderKey: () => 'shop',
          gcTime: 0,
          beforeLeave,
          children: [
            { path: ':id', component: Page, beforeLeave },
            { path: 'late', component: lazy(() => new Promise(() => {}), { loading: () => ' late' }) },
          ],
        },
      ],
    })
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)
    await vi.waitFor(() => expect(el.textContent).toBe('ERROR'))
    expect(await router.push('/shop/2')).toBe('committed')
    expect(el.textContent).toBe('ERROR')
    expect(await router.push('/')).toBe('committed')
    expect(beforeLeave).not.toHaveBeenCalled()
    await router.push('/shop/3')
    expect(el.textContent).toBe('ERROR')
    isDown = false
    expect(await router.push('/shop/late')).toBe('committed')
    expect(el.textContent).toBe('shop late')
    expect(await router.push('/')).toBe('cancelled')
    expect(beforeLeave).toHaveBeenCalledTimes(1)
    unmount()
    router.destroy()
  })

  describe('a form with steps, each with a guard of its own', () => {
    /**
     * The steps, and what is asked. `kinds`: the guards of each step, `L` with `onBeforeRouteLeave` and `G` a global one that
     * goes with the step. The last one says no. `next`: when all of a step are asked, the next one opens.
     */
    function form(next: boolean, kinds = ['L', 'L', 'L']) {
      const asked: string[] = []
      const step = signal(1)
      const Step = (n: number) =>
        nativeCompat(() => {
          const own = kinds[n - 1]!
          for (const kind of own) {
            const guard = async () => {
              asked.push(`${kind}${n}`)
              if (next && n < 3 && kind === own.at(-1)) step.set(n + 1)
              await new Promise((done) => setTimeout(done, 1))

              return n < 3
            }
            if (kind === 'L') onBeforeRouteLeave(guard)
            else onUnmount(router.beforeEach(guard))
          }

          return `step ${n}`
        })
      const [One, Two, Three] = [Step(1), Step(2), Step(3)]
      let answer!: (data: number) => void
      const router = createRouter({
        url: '/',
        mode: 'memory',
        routes: [
          {
            path: '/',
            component: () =>
              h(Show, { when: () => step() === 1, fallback: h(Show, { when: () => step() === 2, fallback: h(Three, null) }, h(Two, null)) }, h(One, null)),
          },
          { path: '/slow', component: Page, loader: () => new Promise((done) => (answer = done)) },
        ],
      })
      const el = document.createElement('div')
      const unmount = mount(h(RouterProvider, { router }, h(RouterView, {})), el)

      return { asked, step, router, el, answer: () => answer(1), close: () => (unmount(), router.destroy()) }
    }

    test('a step that opens while the next page loads is asked', async () => {
      const { asked, step, router, el, answer, close } = form(false)
      const end = router.push('/slow')
      await vi.waitFor(() => expect(asked).toEqual(['L1']))
      await new Promise((done) => setTimeout(done, 5))
      step.set(3)
      answer()
      expect(await end).toBe('cancelled')
      expect([asked, el.textContent]).toEqual([['L1', 'L3'], 'step 3'])
      close()
    })

    test.each([
      [['L', 'L', 'L']],
      [['L', 'GL', 'L']],
      [['L', 'LG', 'L']],
      [['G', 'G', 'L']],
      [['L', 'L', 'G']],
      [['G', 'L', 'LG']],
    ])('a step that opens when the one before it is asked is asked as well: %s', async (kinds) => {
      const { asked, router, el, close } = form(true, kinds)
      expect(await router.push('/slow')).toBe('cancelled')
      expect([asked, el.textContent]).toEqual([[...kinds[0]!].map((k) => `${k}1`).concat([...kinds[1]!].map((k) => `${k}2`), `${kinds[2]![0]}3`), 'step 3'])
      close()
    })
  })

  test('a view that is built again after a no shows the data of its page', async () => {
    const isOpen = signal(true)
    const Item = () => {
      const data = useLoaderData<string>()

      return h('b', null, () => data())
    }
    const router = createRouter({
      url: '/shop/1',
      mode: 'memory',
      routes: [
        {
          path: '/shop',
          component: () => h(RouterView, {}),
          beforeLeave: () => false,
          children: [{ path: ':id', component: Item, loader: async ({ params }) => (params.id === '9' ? notFound() : `goods ${params.id}`) }],
        },
      ],
    })
    const el = document.createElement('div')
    const unmount = mount(h(RouterProvider, { router }, h(Show, { when: () => isOpen() }, () => h(RouterView, {}))), el)
    await vi.waitFor(() => expect(el.textContent).toBe('goods 1'))
    expect(await router.push('/shop/9')).toBe('cancelled')
    isOpen.set(false)
    expect(el.textContent).toBe('')
    isOpen.set(true)
    await vi.waitFor(() => expect(el.textContent).toBe('goods 1'))
    unmount()
    router.destroy()
  })

  test.each([false, true])('any way through the app: nobody goes unasked, nobody is asked twice, and a no changes nothing (flat: %s)', async (isFlat) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pages = ['/app', '/app/1', '/app/2', '/app/list/all', '/m/1', '/m/2', '/path/a', '/path/b', '/query?id=1', '/query?id=1&tab=a', '/query?id=2', '/fixed/1/a', '/fixed/2/a']
    pages.push('/one/1', '/one/2', '/plain', '/plain/1', '/plain/2', '/plain/new', '/user/1', '/user/1/edit', '/user/2/edit', '/shop', '/shop/1', '/shop/9', '/shop/old/9', '/own', '/own/1', '/own/9')
    pages.push('/feed', '/feed?q=a', '/feed?q=b', '/panel/1', '/panel/1?q=b', '/panel/2', '/desk', '/desk/1', '/desk/1?q=b')
    const names = ['root', 'app', 'item', 'shop', 'shop.item', 'own', 'own.item', 'plain', 'plain.page', 'user', 'edit', 'feed', 'panel', 'panel.page', 'desk', 'desk.page', 'fixed', 'middle']
    // Where a redirect goes. Nothing is refused there, or a walk would not end.
    const end = '/plain/new'
    let state = isFlat ? 7 : 1
    const random = (): number => (state = (state * 48271) % 2147483647)
    const next = <T>(list: T[]): T => list[random() % list.length]!
    const isTime = (times: number): boolean => random() % times === 0
    /** What the global guard and each loader answer to an address. */
    const guard = (to: ResolvedRoute): unknown => (to.path === end ? undefined : isTime(8) ? notFound() : isTime(12) ? false : isTime(12) ? end : undefined)
    const load = (path: string): void => {
      if (isTime(8)) throw new Error('the loader failed')
      if (isTime(12)) notFound()
      if (path !== end && isTime(16)) redirect(end)
    }
    const results: Record<string, number> = {}

    for (let walk = 0; walk < 80; walk++) {
      const start = next(pages)
      const app = open(start, { isFlat, guard: (to) => (to.path !== end && isTime(8) ? end : undefined) })
      app.log.load = load
      const way = [start]
      if (isTime(2)) await app.router.replace(`${start}#x`, { scroll: false })
      await app.router.isReady()
      await app.settled()
      expect({ way, questions: app.log.questions }).toEqual({ way, questions: [] })

      app.log.guard = guard
      for (let step = 0; step < 5; step++) {
        // Half of the steps stay in one part of the app.
        const near = pages.filter((page) => page.split('/')[1]!.split('?')[0] === way.at(-1)!.split('/')[1]!.split('?')[0])
        way.push(next(isTime(2) ? near : pages))
        const before = app.shows()
        app.log.says = isTime(4) ? { [next(names)]: () => false } : {}
        app.log.leaves = isTime(8) ? { [next(names)]: () => false } : {}
        const { result, gone } = await app.go(way.at(-1)!)
        results[result] = (results[result] ?? 0) + 1
        const { questions, last } = app.log
        const twice = questions.filter((question, i) => questions.indexOf(question) !== i)
        if (result === 'cancelled') {
          expect({ way, twice, gone, shows: app.shows() }).toEqual({ way, twice: [], gone: [], shows: before })
          continue
        }
        // The questions about the page that shows: a redirect is a navigation of its own.
        const about = questions.filter((question) => question.endsWith(` → ${last}`)).map((question) => question.slice(0, question.indexOf(' → ')))
        const records = about.filter((name) => !name.startsWith('component'))
        const components = about.filter((name) => name.startsWith('component')).map((name) => name.slice('component of '.length))
        // Their view stays, and the param they are left for is their own.
        const kept = records.filter((name) => !gone.includes(name) && name !== 'fixed' && name !== 'user')
        expect({ way, result, twice, unasked: gone.filter((name) => !records.includes(name)), kept }).toEqual({ way, result: 'committed', twice: [], unasked: [], kept: [] })
        expect({ way, components: components.toSorted() }).toEqual({ way, components: records.toSorted() })
      }
      app.close()
    }
    // The walk came by every end often enough to mean something.
    expect(results.committed).toBeGreaterThan(150)
    expect(results.cancelled).toBeGreaterThan(40)
  })
})
