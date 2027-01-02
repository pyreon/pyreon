/**
 * The router's side of the title of a route: what the views say to a head, and when. The head here only writes down what it
 * hears. `@pyreon/head` has the other side (`route-title.test.ts`), and `@pyreon/server` tests both together.
 */
import { h, provide, useContext } from '@pyreon/core'
import { _HeadContext, _RouteTitles, type _TitleEntry, type _TitleHead } from '@pyreon/core/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRouter, RouterProvider, RouterView, routerTabs } from '../index'
import type { RouteRecord, Router, RouterOptions } from '../types'

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))
let undo: (() => void) | undefined

afterEach(() => {
  undo?.()
  undo = undefined
  document.title = ''
  vi.restoreAllMocks()
})

/** A head that hears titles. `canRetitle`: it takes one anew in a single step. */
function hearing({ canRetitle = true, writes = true } = {}) {
  const entries = new Map<symbol, _TitleEntry>()
  const heard: string[] = []
  const titles = (): string[] => [...entries.values()].filter(({ isOut }) => !isOut?.()).flatMap(({ tags }) => tags.map((tag) => tag.children))
  const hear = (what: string) => (id: symbol, entry: _TitleEntry): void => {
    entries.set(id, entry)
    heard.push(`${what} ${entry.tags[0]?.children ?? 'nothing'}`)
  }
  const head: _TitleHead = {
    add: hear('add'),
    remove: (id) => void (entries.delete(id), heard.push('remove')),
    titleNow: () => ({ title: titles().at(-1) }),
    ...(writes && { sync: () => void heard.push('sync') }),
    ...(canRetitle && { retitle: hear('retitle') }),
  }

  return { head, heard, titles }
}

const routes: RouteRecord[] = [
  { path: '/a', component: () => h('p', null, 'a'), meta: { title: 'A' } },
  { path: '/b', component: () => h('p', null, 'b'), meta: { title: 'B' } },
  { path: '/none', component: () => h('p', null, 'none') },
]

/** An app at `/a`, with `head` around it, or brought by a component beside the view. */
async function start({ head, late, ...options }: { head?: _TitleHead; late?: _TitleHead } & Partial<RouterOptions> = {}) {
  window.history.replaceState(null, '', '/a')
  const router = createRouter({ mode: 'history', routes, ...options })
  const Root = () => {
    if (head) provide(_HeadContext, head)

    return h(RouterView, null)
  }
  const Late = () => {
    if (late) useContext(_RouteTitles)?.(late)

    return null
  }
  const root = document.body.appendChild(document.createElement('div'))
  const leave = mount(h(RouterProvider, { router }, h(Root, null), h(Late, null)), root)
  undo = () => {
    leave()
    root.remove()
    router.destroy()
  }
  await settle()

  return { router, leave }
}

describe('a head around the view', () => {
  it('hears the title of the page that shows, each one once, and that the view leaves', async () => {
    const { head, heard, titles } = hearing()
    const { router, leave } = await start({ head })
    expect(titles()).toEqual(['A'])
    heard.length = 0
    await router.push('/b')
    await router.push('/b?page=2')
    await router.push('/none')
    expect(heard).toEqual(['retitle B', 'retitle nothing'])
    leave()
    expect(heard.slice(2)).toEqual(['remove', 'sync'])
  })

  it('that cannot take a title anew gets it as an entry', async () => {
    const { head, heard } = hearing({ canRetitle: false })
    const { router } = await start({ head })
    heard.length = 0
    await router.push('/b')
    expect(heard).toEqual(['add B'])
  })

  it.each([
    ['writes', true, ''],
    ['does not write yet', false, 'B'],
  ])('that %s: the router leaves `document.title` to it, or not', async (_, writes, title) => {
    const { head } = hearing({ writes })
    const { router } = await start({ head })
    document.title = ''
    await router.push('/b')
    expect(document.title).toBe(title)
  })

  it('of a memory router hears nothing: that is a part of the page', async () => {
    const { head, heard } = hearing()
    const { router } = await start({ head, mode: 'memory', url: '/a' })
    await router.push('/b')
    expect(heard).toEqual([])
  })

  it('hears nothing when no route has a title', async () => {
    const { head, heard } = hearing()
    const { router } = await start({ head, routes: [{ path: '/a', component: () => 'a' }, { path: '/b', component: () => 'b' }] })
    await router.push('/b')
    expect(heard).toEqual([])
  })
})

it('a head that comes after the views hears the title of the page that is there, and of each later one', async () => {
  const { head: late, heard } = hearing()
  const { router } = await start({ late })
  expect(heard).toEqual(['add A'])
  await router.push('/b')
  expect(heard).toEqual(['add A', 'retitle B'])
})

it('without a head the router writes the title', async () => {
  const { router } = await start()
  await router.push('/b')
  expect(document.title).toBe('B')
})

it('with tabs, what the view of a tab says counts while that tab is open', async () => {
  const { head, heard, titles } = hearing()
  const tabs = routerTabs([
    { name: 'a', root: '/a' },
    { name: 'b', root: '/b' },
  ])
  window.history.replaceState(null, '', '/a')
  const router: Router = createRouter({ mode: 'history', routes, tabs })
  const Panels = () => {
    provide(_HeadContext, head)

    return ['a', 'b'].map((name) => router.withTab(name, () => h(RouterView, null)))
  }
  const root = document.body.appendChild(document.createElement('div'))
  const leave = mount(h(RouterProvider, { router }, h(Panels, null)), root)
  undo = () => {
    leave()
    root.remove()
    router.destroy()
  }
  await settle()
  expect(titles()).toEqual(['A'])
  const before = heard.length
  await router.selectTab('b')
  await settle()
  expect(titles()).toEqual(['B'])
  expect(heard.slice(before)).toContain('sync')
})
