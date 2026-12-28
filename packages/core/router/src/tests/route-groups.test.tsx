/**
 * A route with `children` and no `component` is a group: the child stands in its
 * place, and what the group declares (guards, loader, error page) counts for it.
 */
import { type ComponentFn, h, onUnmount, provide } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import { guardNotFoundPages } from '../guard-not-found'
import { createRouter, defineSearch, lazy, notFound, RouterProvider, RouterView, routerTabs, useLoaderData, useParams, useSearch } from '../index'
import { setActiveRouter } from '../router'
import { RouterTabContext } from '../tab-context'
import type { RouteRecord, Router, RouterOptions } from '../types'

const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

const heading =
  (name: string): ComponentFn =>
  () =>
    h('h1', null, name)

const Users = heading('Users')
const Layout: ComponentFn = () => h('main', null, h(RouterView, null))

const Data: ComponentFn = () => {
  const data = useLoaderData()

  return h('p', null, () => String(data()))
}

/** One view: the place of a page, without the marks of the renderer. */
const view = (inside: string): string => `<div data-pyreon-router-view>${inside}</div>`
const html = (el: Element): string => el.innerHTML.replace(/<!--.*?-->/g, '').replace(/(data-pyreon-router-view)="\w*"/g, '$1')

let router: Router
let el: HTMLElement
let unmount: () => void

function start(routes: RouteRecord[], options: Partial<RouterOptions> = {}): void {
  router = createRouter({ mode: 'history', routes: [{ path: '/', component: heading('Home') }, ...routes], ...options })
  el = document.body.appendChild(document.createElement('div'))
  unmount = mount(h(RouterProvider, { router }, h(RouterView, null)), el)
}

async function visit(path: string): Promise<string> {
  await router.push(path)
  await tick()

  return html(el)
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

afterEach(() => {
  unmount?.()
  router.destroy()
  setActiveRouter(null)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('a route without a component gives its place to its child', () => {
  const lazyUsers = (): RouteRecord => ({ path: 'users', component: lazy(async () => ({ default: Users })) })

  it.each<[string, () => RouteRecord[], string]>([
    ['a page', () => [{ path: '/admin', children: [{ path: 'users', component: Users }] }], view('<h1>Users</h1>')],
    ['a lazy page', () => [{ path: '/admin', children: [lazyUsers()] }], view('<h1>Users</h1>')],
    ['a group in a group', () => [{ path: '/', children: [{ path: 'admin', children: [lazyUsers()] }] }], view('<h1>Users</h1>')],
    ['a layout in a group', () => [{ path: '/admin', children: [{ path: '', component: Layout, children: [lazyUsers()] }] }], view(`<main>${view('<h1>Users</h1>')}</main>`)],
    ['a group in a layout', () => [{ path: '/', component: Layout, children: [{ path: 'admin', children: [lazyUsers()] }] }], view(`<main>${view('<h1>Users</h1>')}</main>`)],
    ['a group between two layouts', () => [{ path: '/', component: Layout, children: [{ path: 'admin', children: [{ path: '', component: Layout, children: [lazyUsers()] }] }] }], view(`<main>${view(`<main>${view('<h1>Users</h1>')}</main>`)}</main>`)],
  ])('%s', async (_name, routes, page) => {
    start(routes())
    expect(await visit('/admin/users')).toBe(page)
    expect(await visit('/')).toBe(view('<h1>Home</h1>'))
    expect(await visit('/admin/users')).toBe(page)
  })

  it('changes only the child between two children', async () => {
    const left: string[] = []
    const page =
      (name: string): ComponentFn =>
      () => {
        const { id } = useParams<{ id: string }>()
        onUnmount(() => left.push(`${name} ${id}`))

        return h('h1', null, `${name} ${id}`)
      }
    start([{ path: '/users/:id', children: [{ path: 'posts', component: page('Posts') }, { path: 'likes', component: page('Likes') }] }])
    expect(await visit('/users/1/posts')).toBe(view('<h1>Posts 1</h1>'))
    expect(await visit('/users/1/likes')).toBe(view('<h1>Likes 1</h1>'))
    expect(await visit('/users/2/likes')).toBe(view('<h1>Likes 2</h1>'))
    expect(left).toEqual(['Posts 1', 'Likes 1'])
  })

  it('in a view that is given its router', async () => {
    router = createRouter({ mode: 'history', routes: [{ path: '/', component: heading('Home') }, { path: '/admin', children: [{ path: 'users', component: Users }] }] })
    el = document.body.appendChild(document.createElement('div'))
    unmount = mount(h(RouterView, { router }), el)
    expect(await visit('/admin/users')).toBe(view('<h1>Users</h1>'))
  })

  it('in a tab', async () => {
    router = createRouter({
      mode: 'history',
      tabs: routerTabs([{ name: 'home', root: '/' }, { name: 'admin', root: '/admin/users' }]),
      routes: [{ path: '/', component: heading('Home') }, { path: '/admin', children: [{ path: 'users', component: Users }, { path: 'users/new', component: heading('New') }] }],
    })
    const Tab: ComponentFn = () => {
      provide(RouterTabContext, { tab: 'admin', depth: 0 })

      return h(RouterView, null)
    }
    el = document.body.appendChild(document.createElement('div'))
    unmount = mount(h(RouterProvider, { router }, h(Tab, null)), el)
    expect(await visit('/admin/users')).toBe(view('<h1>Users</h1>'))
    expect(await visit('/admin/users/new')).toBe(view('<h1>New</h1>'))
  })
})

describe('what a group declares counts for its children', () => {
  it('guards, meta and a search', async () => {
    const isAllowed = signal(false)
    const Page: ComponentFn = () => {
      const search = useSearch<{ tab: string }>()

      return h('h1', null, () => search().tab)
    }
    start([{ path: '/admin', meta: { title: 'Admin' }, search: defineSearch((raw) => ({ tab: raw.tab ?? 'all' })), beforeEnter: () => isAllowed(), children: [{ path: 'users', component: Page }] }])
    expect(await visit('/admin/users')).toBe(view('<h1>Home</h1>'))
    isAllowed.set(true)
    expect(await visit('/admin/users?tab=new')).toBe(view('<h1>new</h1>'))
    expect(router.currentRoute().meta.title).toBe('Admin')
  })

  it('a loader: its page reads the data when it has none of its own', async () => {
    let runs = 0
    start([{ path: '/admin', loader: async () => `team ${++runs}`, children: [{ path: 'users', component: Data }, { path: 'own', component: Data, loader: async () => 'own' }] }])
    expect(await visit('/admin/users')).toBe(view('<p>team 1</p>'))
    expect(await visit('/admin/own')).toBe(view('<p>own</p>'))
    await router.revalidate()
    await visit('/admin/users')
    expect(el.textContent).toMatch(/^team [23]$/)
  })

  it('an error page: for its loader and for what a child throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const Broken: ComponentFn = () => {
      throw new Error('broken')
    }
    const routes = (loader?: () => Promise<unknown>): RouteRecord[] => [{ path: '/admin', ...(loader && { loader }), errorComponent: heading('Sorry'), children: [{ path: 'users', component: Users }, { path: 'broken', component: Broken }] }]
    start(routes())
    expect(await visit('/admin/broken')).toBe(view('<h1>Sorry</h1>'))
    expect(await visit('/admin/users')).toBe(view('<h1>Users</h1>'))
    unmount()
    router.destroy()
    start(routes(async () => Promise.reject(new Error('no data'))))
    expect(await visit('/admin/users')).toBe(view('<h1>Sorry</h1>'))
  })

  it('a pending component on the first page', async () => {
    window.history.replaceState(null, '', '/admin/users')
    const { promise, resolve } = Promise.withResolvers<string>()
    start([{ path: '/admin', loader: () => promise, pendingComponent: heading('Wait'), pendingMinMs: 0, children: [{ path: 'users', component: Data }] }])
    await tick()
    expect(html(el)).toBe(view('<h1>Wait</h1>'))
    resolve('team')
    await tick(5)
    expect(html(el)).toBe(view('<p>team</p>'))
  })
})

describe('the address of a group is no page', () => {
  const children: RouteRecord[] = [{ path: 'users', component: Users }]

  it('an address without a page is not found, in the place of the group', async () => {
    start([{ path: '/', component: Layout, notFoundComponent: heading('Lost'), children: [{ path: 'admin', children }, { path: 'team', notFoundComponent: heading('No team'), children }] }])
    expect(await visit('/admin')).toBe(view(`<main>${view('<h1>Lost</h1>')}</main>`))
    expect(router.currentRoute().isNotFound).toBe(true)
    expect(await visit('/team')).toBe(view(`<main>${view('<h1>No team</h1>')}</main>`))
    expect(await visit('/team/users')).toBe(view(`<main>${view('<h1>Users</h1>')}</main>`))
  })

  it('runs no guard and no loader of the group, and not those of its children', async () => {
    const loader = vi.fn(async () => 'team')
    const beforeEnter = vi.fn(() => true)
    start([{ path: '/', component: Layout, notFoundComponent: heading('Lost'), children: [{ path: 'admin', loader, beforeEnter, children: [{ path: 'users', component: Data, loader, beforeEnter }] }] }])
    expect(await visit('/admin')).toBe(view(`<main>${view('<h1>Lost</h1>')}</main>`))
    expect([loader.mock.calls.length, beforeEnter.mock.calls.length]).toEqual([0, 0])
    expect(await visit('/admin/users')).toBe(view(`<main>${view('<p>team</p>')}</main>`))
    expect([loader.mock.calls.length, beforeEnter.mock.calls.length]).toEqual([2, 2])
  })

  it('a guard of the group that finds nothing', async () => {
    start([{ path: '/', component: Layout, notFoundComponent: heading('Lost'), children: [{ path: 'admin', beforeEnter: () => notFound(), children }] }], { guardNotFound: guardNotFoundPages() })
    expect(await visit('/admin/users')).toBe(view(`<main>${view('<h1>Lost</h1>')}</main>`))
  })

  it('a child with an empty path, and a redirect, are its page', async () => {
    start([
      { path: '/admin', children: [{ path: '', component: heading('Start') }, ...children] },
      { path: '/team', redirect: '/team/users', children },
      { path: '/old', redirect: '/admin/users' },
    ])
    expect(await visit('/admin')).toBe(view('<h1>Start</h1>'))
    expect(await visit('/team')).toBe(view('<h1>Users</h1>'))
    expect(await visit('/')).toBe(view('<h1>Home</h1>'))
    expect(await visit('/old')).toBe(view('<h1>Users</h1>'))
    expect(router.currentRoute().path).toBe('/admin/users')
  })

  it('a route that shows nothing is named in development', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    start([{ path: '/empty' } as never, { path: '/also-empty', children: [] }])
    expect(error.mock.calls.map(([text]) => text)).toEqual(expect.arrayContaining([expect.stringContaining('The route "/empty" shows nothing'), expect.stringContaining('The route "/also-empty" shows nothing')]))
  })
})
