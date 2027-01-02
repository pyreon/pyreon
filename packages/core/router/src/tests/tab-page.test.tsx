/**
 * What a tab of `routerTabs()` shows: while it is active the page that the router shows, not-found and error pages too, and while
 * it is hidden the page that it had. A page loads when its tab is opened.
 */
import { h } from '@pyreon/core'
import { resetScope } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardNotFoundPages } from '../guard-not-found'
import { onBeforeRouteLeave, redirect, RouterProvider, RouterView, routerTabs, useBlocker, useLoaderData, useRoute } from '../index'
import { notFound } from '../not-found'
import { createRouter, setActiveRouter } from '../router'
import type { ResolvedRoute, RouteRecord, RouterInstance } from '../types'

const settle = (ms = 5): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const page = (name: string) => () => h('p', {}, name)

let router: RouterInstance | undefined

afterEach(() => {
  router?.destroy()
  router = undefined
  setActiveRouter(null)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** What the route objects say that a component in each tab reads, beside the view. */
let routes: Record<string, () => ResolvedRoute> = {}

/** `/feed` and `/me` in a tab each, below a layout with a not-found page, and `more`. */
function start(more: RouteRecord[], { url = '/feed', isInside = true } = {}): (id: string) => string {
  routes = {}
  const Tab = ({ name }: { name: string }) => {
    routes[name] = useRoute()

    return h(RouterView, {})
  }
  const panels = () => ['feed', 'me'].map((name) => h('section', { id: name }, router!.withTab(name, () => h(Tab, { name }))))
  const pages: RouteRecord[] = [{ path: '/feed', component: page('feed') }, { path: '/me', component: page('me') }, ...more]
  const Layout = () => h('main', {}, ...panels())
  router = createRouter({
    mode: 'memory',
    url,
    onError: () => undefined,
    guardNotFound: guardNotFoundPages(),
    tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]),
    routes: isInside ? [{ path: '/', component: Layout, notFoundComponent: page('nothing here'), children: pages }] : pages,
  }) as RouterInstance
  const el = document.createElement('div')
  document.body.appendChild(el)
  mount(h(RouterProvider, { router }, ...(isInside ? [h(RouterView, {})] : panels())), el)

  return (id) => el.querySelector(`#${id}`)?.textContent ?? '(no tab)'
}

const routeAt = (path: string): RouteRecord => router!.routes.flatMap((route) => [route, ...(route.children ?? [])]).find((route) => route.path === path)!

describe.each<[string, (answer: () => boolean) => Partial<RouteRecord>]>([
  ['a guard', (answer) => ({ beforeEnter: () => answer() || notFound() })],
  ['a loader', (answer) => ({ gcTime: 0, loader: async () => answer() || notFound() })],
])('%s says that there is no such page', (_, record) => {
  it('the tab shows the not-found page, also while it is hidden, and asks again when it is opened', async () => {
    let isThere = false
    const tab = start([{ path: '/feed/post', component: page('post'), ...record(() => isThere) }])
    await settle()
    expect(await router!.push('/feed/post')).toBe('committed')
    expect([tab('feed'), routes.feed!().isNotFound]).toEqual(['nothing here', true])
    await router!.selectTab('me')
    expect([tab('feed'), tab('me'), routes.feed!().isNotFound]).toEqual(['nothing here', 'me', true])
    await router!.selectTab('feed')
    expect(tab('feed')).toBe('nothing here')
    isThere = true
    await router!.selectTab('me')
    await router!.selectTab('feed')
    expect([tab('feed'), tab('me'), routes.feed!().isNotFound ?? false]).toEqual(['post', 'me', false])
  })

  it('the first page, too', async () => {
    const tab = start([{ path: '/feed/post', component: page('post'), ...record(() => false) }], { url: '/feed/post' })
    await settle()
    expect(tab('feed')).toBe('nothing here')
  })
})

describe.each([
  ['in a layout', true],
  ['around all pages', false],
])('a tab bar %s', (_, isInside) => {
  it('the error page of a loader stays in its tab, and the page comes when the tab is opened again', async () => {
    let isDown = true
    const Post = () => {
      const data = useLoaderData<string>()

      return h('p', {}, () => data())
    }
    const post: RouteRecord = {
      path: '/feed/post',
      component: Post,
      errorComponent: page('no post'),
      loader: async () => {
        if (isDown) throw new Error('down')

        return 'post'
      },
    }
    const tab = start([post], { isInside })
    await settle()
    await router!.push('/feed/post')
    expect(tab('feed')).toBe('no post')
    await router!.selectTab('me')
    expect([tab('feed'), tab('me')]).toEqual(['no post', 'me'])
    isDown = false
    await router!.selectTab('feed')
    expect([tab('feed'), tab('me')]).toEqual(['post', 'me'])
  })

  it('after a sign-out a hidden tab is empty, and loads its page when it is opened', async () => {
    let user: string | null = 'ada'
    const beforeEnter = vi.fn(() => (user ? true : '/me'))
    const post: RouteRecord = { path: '/feed/post', component: page('post'), beforeEnter }
    const tab = start([post], { isInside })
    await settle()
    await router!.push('/feed/post')
    await router!.selectTab('me')
    expect([tab('feed'), tab('me')]).toEqual(['post', 'me'])
    user = null
    beforeEnter.mockClear()
    await resetScope('user')
    await settle()
    expect([tab('feed'), tab('me'), routes.feed!().matched.length]).toEqual(['', 'me', 0])
    expect(beforeEnter).not.toHaveBeenCalled()
    await router!.selectTab('feed')
    expect(beforeEnter).toHaveBeenCalledTimes(1)
    expect([tab('feed'), tab('me'), router!.currentRoute().path]).toEqual(['', 'me', '/me'])
    user = 'bob'
    await router!.selectTab('feed')
    expect([tab('feed'), tab('me')]).toEqual(['post', 'me'])
  })

  it.each<[string, (isOpen: () => boolean) => Partial<RouteRecord>]>([
    ['a guard says no', (isOpen) => ({ beforeEnter: () => isOpen() })],
    ['a guard goes elsewhere', (isOpen) => ({ beforeEnter: () => isOpen() || '/me' })],
    ['a guard throws', (isOpen) => ({ beforeEnter: () => isOpen() || Promise.reject(new Error('down')) })],
    ['a loader goes elsewhere', (isOpen) => ({ gcTime: 0, loader: async () => isOpen() || redirect('/me') })],
  ])('a tab whose opening is refused is empty until it is opened: %s', async (_, record) => {
    let isOpen = true
    const tab = start([{ path: '/feed/post', component: page('post'), ...record(() => isOpen) }], { isInside })
    // It lets the visitor go, so the answer about the tab comes later.
    routeAt('/me').beforeLeave = () => undefined
    await settle()
    await router!.push('/feed/post')
    await router!.selectTab('me')
    expect([tab('feed'), tab('me')]).toEqual(['post', 'me'])
    isOpen = false
    await router!.selectTab('feed')
    await settle()
    expect([tab('feed'), tab('me'), routes.feed!().matched.length, router!.tabStack('feed')]).toEqual(['', 'me', 0, ['/feed', '/feed/post']])
    isOpen = true
    expect(await router!.selectTab('feed')).toBe('committed')
    expect([tab('feed'), tab('me')]).toEqual(['post', 'me'])
  })

  it('a blocker of the page on the screen says stay: the other tab keeps its page', async () => {
    const Form = () => {
      useBlocker(() => true)

      return h('p', {}, 'form')
    }
    const tab = start([{ path: '/me/form', component: Form }], { isInside })
    await settle()
    await router!.push('/me/form')
    await settle()
    expect([tab('feed'), tab('me')]).toEqual(['feed', 'form'])
    expect(await router!.selectTab('feed')).toBe('cancelled')
    await settle()
    expect([tab('feed'), tab('me'), router!.activeTab()]).toEqual(['feed', 'form', 'me'])
  })

  it('a tab runs the steps of its page when it is opened', async () => {
    const loader = vi.fn(async () => 'data')
    const beforeEnter = vi.fn(() => true)
    const tab = start([{ path: '/me/x', component: page('x') }], { isInside })
    Object.assign(routeAt('/me'), { loader, beforeEnter })
    await settle()
    expect([tab('feed'), tab('me'), routes.me!().path]).toEqual(['feed', '', '/me'])
    expect([loader.mock.calls.length, beforeEnter.mock.calls.length]).toEqual([0, 0])
    await router!.selectTab('me')
    expect([tab('feed'), tab('me')]).toEqual(['feed', 'me'])
    expect([loader.mock.calls.length, beforeEnter.mock.calls.length]).toEqual([1, 1])
  })

  it('a first page that is still waiting for its guard does not show when another tab opens', async () => {
    let answer!: (value: boolean) => void
    const beforeEnter = () => new Promise<boolean>((resolve) => (answer = resolve))
    const tab = start([{ path: '/feed/post', component: page('post'), beforeEnter }], { isInside, url: '/feed/post' })
    await settle()
    expect(isInside ? '' : tab('feed')).toBe('')
    expect(await router!.selectTab('me')).toBe('committed')
    answer(true)
    await settle()
    expect([tab('feed'), tab('me')]).toEqual(['', 'me'])
  })
})

it('a leave guard beside the view of a tab belongs to the layout around the tabs, also when the tab has not been opened', async () => {
  const asked: string[] = []
  const Tab = ({ name }: { name: string }) => {
    onBeforeRouteLeave((to) => {
      asked.push(`${name}: ${to.path}`)
    })

    return h(RouterView, {})
  }
  const Layout = () => h('main', {}, ...['feed', 'me'].map((name) => router!.withTab(name, () => h(Tab, { name }))))
  router = createRouter({
    mode: 'memory',
    url: '/feed',
    tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]),
    routes: [
      { path: '/', component: Layout, children: ['/feed', '/feed/post', '/me'].map((path) => ({ path, component: page(path) })) },
      { path: '/out', component: page('out') },
    ],
  }) as RouterInstance
  const el = document.createElement('div')
  document.body.appendChild(el)
  mount(h(RouterProvider, { router }, h(RouterView, {})), el)
  await settle()
  await router.push('/feed/post')
  await router.selectTab('me')
  await router.selectTab('feed')
  expect([asked, el.textContent]).toEqual([[], '/feed/post/me'])
  await router.push('/out')
  expect(asked.sort()).toEqual(['feed: /out', 'me: /out'])
  expect(el.textContent).toBe('out')
})
