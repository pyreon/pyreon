/**
 * Where a view, and a component in one, is in the matched chain: each view
 * shows the record after the one around it, whenever it mounts, and
 * `onBeforeRouteLeave` belongs to the record in whose component it is called.
 */
import { h, lazy, Show, Suspense } from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { KeepAlive, mount, Transition } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { lazy as lazyRoute, onBeforeRouteLeave, RouterProvider, RouterView, routerTabs, useLoaderData } from '../index'
import { createRouter, setActiveRouter } from '../router'
import type { Router, RouteRecord } from '../types'

let asked: string[] = []
const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  asked = []
  setActiveRouter(null)
})

/** A component that wants to be asked. */
const Asks = (props: { name: string }) => {
  onBeforeRouteLeave((to) => void asked.push(`${props.name} → ${to.path}`))

  return h('i', null, props.name)
}

/** The next view of the chain. */
const View = () => h(RouterView, null)

const leaf = (name: string): ComponentFn => () => h('b', null, name, h(Asks, { name }))

function show(router: Router, app: () => unknown): HTMLElement {
  const el = document.createElement('div')
  const unmount = mount(h(RouterProvider, { router }, h(app as ComponentFn, null)), el)
  cleanups.push(() => {
    unmount()
    router.destroy()
  })

  return el
}

async function open(routes: RouteRecord[], url: string, app: () => unknown = View) {
  const router = createRouter({ routes, url, mode: 'memory' })
  const el = show(router, app)
  await router.isReady()
  await vi.waitFor(() => expect(el.textContent).not.toBe(''))

  return { router, el }
}

const section = (Layout: ComponentFn): RouteRecord[] => [
  {
    path: '/team/:team',
    component: Layout,
    children: [
      { path: 'board', component: leaf('board') },
      { path: 'member/:member', component: leaf('member') },
    ],
  },
  { path: '/', component: leaf('home') },
]

describe('onBeforeRouteLeave belongs to the route in whose component it is called', () => {
  const layouts: Record<string, ComponentFn> = {
    'in the layout itself': () => {
      onBeforeRouteLeave((to) => void asked.push(`layout → ${to.path}`))

      return View()
    },
    'in a part before the page': () => h('section', null, h(Asks, { name: 'layout' }), View()),
    'in a part after the page': () => h('section', null, View(), h(Asks, { name: 'layout' })),
  }

  test.each(Object.entries(layouts))('a layout is asked when it is left, not for a page inside it: %s', async (_where, Layout) => {
    const { router } = await open(section(Layout), '/team/1/board')
    await router.push('/team/1/member/7')
    expect(asked).toEqual(['board → /team/1/member/7'])
    await router.push('/team/1/member/8?tab=a')
    expect(asked.splice(0)).toEqual(['board → /team/1/member/7', 'member → /team/1/member/8'])
    await router.push('/team/2/member/8')
    expect(asked.splice(0).sort()).toEqual(['layout → /team/2/member/8', 'member → /team/2/member/8'])
    await router.push('/')
    expect(asked.sort()).toEqual(['layout → /', 'member → /'])
  })

  test('a part that is set up later belongs to the same route', async () => {
    const isOpen = signal(false)
    let arrives: (component: ComponentFn) => void = () => {}
    const Late = lazy(() => new Promise<{ default: ComponentFn }>((resolve) => (arrives = (component) => resolve({ default: component }))))
    const Layout = () =>
      h(
        'section',
        null,
        View(),
        h(Show, { when: () => isOpen() }, () => h(Asks, { name: 'shown later' })),
        h(Suspense, { fallback: null }, h(Late, null)),
      )
    const { router, el } = await open(section(Layout), '/team/1/board')
    isOpen.set(true)
    arrives(() => h(Asks, { name: 'loaded later' }))
    await vi.waitFor(() => expect(el.textContent).toContain('loaded later'))
    expect(el.textContent).toContain('shown later')

    await router.push('/team/1/member/7')
    expect(asked.splice(0)).toEqual(['board → /team/1/member/7'])
    await router.push('/')
    expect(asked.sort()).toEqual(['loaded later → /', 'member → /', 'shown later → /'])
  })

  test('outside every view it is asked whenever a page is left', async () => {
    const { router } = await open(section(View), '/team/1/board', () => h('div', null, h(Asks, { name: 'header' }), View()))
    await router.push('/team/1/board?tab=a')
    expect(asked).toEqual([])
    await router.push('/team/1/member/7')
    await router.push('/')
    expect(asked.filter((line) => line.startsWith('header'))).toEqual(['header → /team/1/member/7', 'header → /'])
  })

  test('false keeps the layout, and the page in it', async () => {
    let stays = true
    const Layout = () => {
      onBeforeRouteLeave(() => !stays)

      return View()
    }
    const { router, el } = await open(section(Layout), '/team/1/board')
    expect(await router.push('/team/1/member/7')).toBe('committed')
    expect(await router.push('/')).toBe('cancelled')
    expect(el.textContent).toContain('member')
    stays = false
    expect(await router.push('/')).toBe('committed')
  })

  test('on a page that was not found', async () => {
    const routes: RouteRecord[] = [{ path: '/', component: View, notFoundComponent: leaf('nothing here'), children: [{ path: 'home', component: leaf('home') }] }]
    const { router } = await open(routes, '/unknown')
    await router.push('/home')
    expect(asked).toEqual(['nothing here → /home'])
  })

  test('in a tab: the page of that tab, not the one of another tab', async () => {
    const page = (name: string, path: string): RouteRecord => ({ path, component: leaf(name) })
    const router: Router = createRouter({
      routes: [{ path: '/', component: () => h(Tabs, null), children: [page('feed', 'feed'), page('post', 'feed/:id'), page('me', 'me'), page('settings', 'me/settings')] }],
      tabs: routerTabs([
        { name: 'feed', root: '/feed' },
        { name: 'me', root: '/me' },
      ]),
      url: '/feed',
      mode: 'memory',
    })
    const Tabs = (): VNodeChild => h('div', null, router.withTab('feed', View), router.withTab('me', View))
    const el = show(router, View)
    await router.isReady()
    await vi.waitFor(() => expect(el.textContent).toContain('feed'))

    await router.push('/feed/1')
    expect(asked.splice(0)).toEqual(['feed → /feed/1'])
    await router.selectTab('me')
    await router.push('/me/settings')
    // `post` was left for the other tab; it stays mounted there and has no say in this one.
    expect(asked).toEqual(['post → /me', 'me → /me/settings'])
  })

  test('with another router inside a page: each router asks its own', async () => {
    const inner = createRouter({ routes: [{ path: '/', component: leaf('step 1') }, { path: '/two', component: leaf('step 2') }], url: '/', mode: 'memory' })
    cleanups.push(() => inner.destroy())
    const Wizard = () => h(RouterProvider, { router: inner }, h(Asks, { name: 'wizard' }), View())
    const { router, el } = await open([{ path: '/wizard', component: Wizard }, { path: '/', component: leaf('home') }], '/wizard')
    await vi.waitFor(() => expect(el.textContent).toContain('step 1'))
    await inner.push('/two')
    expect(asked.splice(0).sort()).toEqual(['step 1 → /two', 'wizard → /two'])
    await router.push('/')
    expect(asked).toEqual([])
  })
})

describe('a view shows the record after the one around it', () => {
  const chain: RouteRecord[] = [
    { path: '/a', component: () => h(Outer, null), children: [{ path: 'b', component: () => h('em', null, 'middle ', View()), children: [{ path: 'c', component: () => h('b', null, 'leaf') }] }] },
  ]
  let Outer: ComponentFn

  test('also when it is taken away and comes back, or moves', async () => {
    const isWide = signal(true)
    const isOpen = signal(true)
    Outer = () => h('main', null, () => isOpen() && (isWide() ? h('section', null, View()) : h('aside', null, h('div', null, View()))))
    const { el } = await open(chain, '/a/b/c')
    expect(el.textContent).toBe('middle leaf')
    isWide.set(false)
    expect(el.textContent).toBe('middle leaf')
    isOpen.set(false)
    expect(el.textContent).toBe('')
    isOpen.set(true)
    expect(el.textContent).toBe('middle leaf')
  })

  test('two views beside each other show the same record', async () => {
    Outer = () => h('section', null, View(), h('hr', null), View())
    const { el } = await open(chain, '/a/b/c')
    expect(el.textContent).toBe('middle leafmiddle leaf')
  })

  /** Two frames around the same place: `active` says which one is shown. */
  const frames = (frame: (name: string) => VNodeChild): ComponentFn => () => h('main', null, frame('left'), frame('right'))

  test('while one frame leaves with a transition and the next one comes in', async () => {
    const active = signal('left')
    Outer = frames((name) => h(Transition, { name: 'slide', show: () => active() === name }, h('section', { id: name }, View())))
    const { el } = await open(chain, '/a/b/c')
    const texts = () => [...el.querySelectorAll('section')].map((section) => `${section.id}: ${section.textContent}`)
    expect(texts()).toEqual(['left: middle leaf'])
    active.set('right')
    // Both are on the page until the transition is over.
    expect(texts()).toEqual(['left: middle leaf', 'right: middle leaf'])
    active.set('left')
    expect(texts()).toEqual(['left: middle leaf', 'right: middle leaf'])
  })

  test('kept in the background by <KeepAlive>, it follows the page as well', async () => {
    const active = signal('left')
    Outer = frames((name) => h(KeepAlive, { active: () => active() === name }, h('section', { id: name }, View())))
    const routes: RouteRecord[] = [{ path: '/', component: () => h(Outer, null), children: [{ path: 'one', component: leaf('one') }, { path: 'two', component: leaf('two') }] }]
    const { router, el } = await open(routes, '/one')
    active.set('right')
    expect(el.textContent).toBe('oneoneoneone')
    await router.push('/two')
    active.set('left')
    expect(el.textContent).toBe('twotwotwotwo')
    // Each of the two frames shows a page of its own, and each one is asked.
    expect(asked).toEqual(['one → /two', 'one → /two'])
  })
})

describe('through a route without a component', () => {
  const eager = (component: ComponentFn): ComponentFn => component
  const deferred = (component: ComponentFn) => lazyRoute(async () => ({ default: component }))
  const Frame: ComponentFn = () => h('main', null, h(Asks, { name: 'layout' }), ' ', View())
  /** A page that shows the data of the nearest loader. */
  const Data: ComponentFn = () => {
    const data = useLoaderData<string>()

    return h('b', null, () => String(data()), ' ', h(Asks, { name: 'page' }))
  }

  const Broken: ComponentFn = () => {
    throw new Error('broken')
  }

  describe.each([
    ['eager', eager],
    ['lazy', deferred],
  ] as const)('%s pages', (_how, page) => {
    const pages = (): RouteRecord[] => [
      { path: 'page', component: page(Data) },
      { path: 'own', component: page(Data), loader: async () => 'own' },
      { path: 'broken', component: page(Broken), errorComponent: leaf('sorry') },
    ]

    test.each<[where: string, routes: () => RouteRecord[]]>([
      ['a group inside a layout', () => [{ path: '/', component: Frame, children: [{ path: 'team', loader: async () => 'team', children: pages() }] }]],
      ['two groups in each other', () => [{ path: '/', component: Frame, children: [{ path: '', loader: async () => 'outer', children: [{ path: 'team', loader: async () => 'team', children: pages() }] }] }]],
      ['a layout between two groups', () => [{ path: '/', children: [{ path: '', component: Frame, children: [{ path: 'team', loader: async () => 'team', children: pages() }] }] }]],
    ])('%s: data, error page and the hook belong to the right route', async (_where, routes) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const { router, el } = await open([...routes(), { path: '/away', component: leaf('away') }], '/team/page')
      await vi.waitFor(() => expect(el.textContent).toBe('layout team page'))

      expect(await router.push('/team/own')).toBe('committed')
      expect(el.textContent).toBe('layout own page')
      expect(asked.splice(0)).toEqual(['page → /team/own'])

      await router.push('/team/broken')
      await vi.waitFor(() => expect(el.textContent).toBe('layout sorrysorry'))
      expect(asked.splice(0)).toEqual(['page → /team/broken'])

      await router.push('/team/page')
      expect(el.textContent).toBe('layout team page')
      expect(asked.splice(0)).toEqual(['sorry → /team/page'])

      await router.push('/away')
      expect(asked.sort()).toEqual(['layout → /away', 'page → /away'])
      vi.restoreAllMocks()
    })
  })
})
