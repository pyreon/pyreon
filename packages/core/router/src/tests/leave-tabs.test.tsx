/**
 * Who is asked in a router with tabs (`beforeLeave`, `onBeforeRouteLeave`): a page whose view goes, in whichever tab it is.
 * Nobody because another tab opens: the page stays there, hidden.
 */
import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { onBeforeRouteLeave, RouterProvider, RouterView, routerTabs } from '../index'
import { createRouter, setActiveRouter } from '../router'
import type { ResolvedRoute, RouteRecord, Router, RouterInstance } from '../types'

const flush = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const tabs = () => routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }])

let router: Router | null = null
/** Who was asked: the record, and `from`. */
let asked: string[] = []
/** What a guard answers, by the path of the page it is for. */
let answers: Record<string, unknown> = {}

const ask = (who: string) => (_: ResolvedRoute, from: ResolvedRoute) => {
  asked.push(`${who} ${from.path}`)

  return answers[from.path] as boolean
}

beforeEach(() => {
  asked = []
  answers = {}
})

afterEach(() => {
  router?.destroy()
  router = null
  setActiveRouter(null)
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

let nodes = 0

/** A page that says in the DOM which one it is, with a number of its own. */
const page = (name: string) => () => {
  onBeforeRouteLeave(ask(`${name}, component:`))

  return h('p', { 'data-page': name, id: `n${++nodes}` })
}

const record = (path: string, extra: Partial<RouteRecord> = {}): RouteRecord => ({
  path,
  component: page(path),
  beforeLeave: ask(path),
  ...extra,
})

/** The panels of a tab bar, for the tabs in `names`. */
const panels = (names: string[]): VNodeChild[] => names.map((name) => h('section', { id: name }, router!.withTab(name, () => h(RouterView, {}))))

/** An app whose tab bar is around all pages (`isInside` false), or in a layout, beside which there is a `/login`. */
function start({ isInside = true, names = ['feed', 'me'], more = [] as RouteRecord[] } = {}): RouterInstance {
  const pages = [record('/feed'), record('/feed/post/:id'), record('/me'), record('/me/settings'), record('/users/:id'), ...more]
  const Layout = () => {
    onBeforeRouteLeave(ask('layout, component:'))

    return h('main', {}, ...panels(names))
  }
  window.history.replaceState(null, '', '/feed')
  router = createRouter({
    mode: 'history',
    tabs: tabs(),
    routes: isInside ? [{ path: '/', component: Layout, beforeLeave: ask('layout'), children: pages }, record('/login')] : pages,
  })
  const el = document.createElement('div')
  document.body.appendChild(el)
  mount(h(RouterProvider, { router }, ...(isInside ? [h(RouterView, {})] : panels(names))), el)

  return router as RouterInstance
}

/** The pages in the DOM, by tab. */
const drawn = (): string[] => [...document.querySelectorAll('[data-page]')].map((node) => `${node.getAttribute('data-page')} ${node.id}`)

/** `beforeLeave` and the component's guard, which follow one rule. */
const both = (...paths: [record: string, from: string][]): string[] => [
  ...paths.map(([name, from]) => `${name} ${from}`),
  ...paths.map(([name, from]) => `${name}, component: ${from}`),
]

describe.each([
  ['in a layout', true],
  ['around all pages', false],
])('a tab bar %s', (_, isInside) => {
  it('asks nobody when another tab opens, and when it comes back', async () => {
    const r = start({ isInside })
    await r.push('/feed/post/1')
    asked = []
    answers = { '/feed/post/1': false }
    expect(await r.selectTab('me')).toBe('committed')
    // Both pages, and they stay.
    const before = drawn()
    expect(before).toHaveLength(2)
    expect(await r.selectTab('feed')).toBe('committed')
    expect(await r.push('/me')).toBe('committed')
    expect(asked).toEqual([])
    expect(drawn()).toEqual(before)
  })

  it.each(['/feed', '/feed/post/2'])('asks the page of the other tab that %s takes down, and tells it its own route', async (to) => {
    const r = start({ isInside })
    await r.push('/feed/post/1')
    await r.selectTab('me')
    asked = []
    const before = drawn()
    answers = { '/feed/post/1': false }
    expect(await r.push(to)).toBe('cancelled')
    expect(asked).toEqual(['/feed/post/:id /feed/post/1'])
    expect([r.activeTab(), r.tabStack('feed'), r.currentRoute().path, drawn()]).toEqual(['me', ['/feed', '/feed/post/1'], '/me', before])
    asked = []
    answers = {}
    expect(await r.push(to)).toBe('committed')
    expect(asked).toEqual(both(['/feed/post/:id', '/feed/post/1']))
    expect([r.activeTab(), r.currentRoute().path]).toEqual(['feed', to])
  })

  it('asks the page of the active tab as without tabs', async () => {
    const r = start({ isInside })
    await r.push('/feed/post/1')
    asked = []
    await r.push('/users/7')
    expect(asked).toEqual(both(['/feed/post/:id', '/feed/post/1']))
    asked = []
    await r.push('/users/7?tab=posts')
    expect(asked).toEqual([])
  })

  it('goes where the page of the other tab says', async () => {
    const r = start({ isInside })
    await r.push('/feed/post/1')
    await r.selectTab('me')
    answers = { '/feed/post/1': '/me/settings' }
    expect(await r.push('/feed')).toBe('committed')
    expect([r.activeTab(), r.currentRoute().path, r.tabStack('feed')]).toEqual(['me', '/me/settings', ['/feed', '/feed/post/1']])
  })

  it('does not ask a tab whose content is not there', async () => {
    const r = start({ isInside, names: ['me'] })
    await r.push('/feed/post/1')
    await r.selectTab('me')
    asked = []
    await r.push('/feed')
    expect(asked).toEqual([])
  })

  it('does not ask a page of the other tab that shows its error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = record('/feed/broken', { loader: () => Promise.reject(new Error('down')), errorComponent: () => h('p', {}, 'error') })
    const r = start({ isInside, more: [broken] })
    await r.push('/feed/broken')
    await flush()
    expect(document.body.textContent).toContain('error')
    await r.selectTab('me')
    await r.push('/me/settings')
    asked = []
    await r.push('/feed')
    expect(asked).toEqual([])
  })

  it('Back asks the page that it takes down, in the tab that it opens', async () => {
    const r = start({ isInside })
    await r.push('/feed/post/1')
    const entry = window.history.state
    await r.push('/feed/post/2')
    await r.selectTab('me')
    asked = []
    window.history.replaceState(entry, '', '/feed/post/1')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await flush(5)
    expect(asked).toEqual(both(['/feed/post/:id', '/feed/post/2']))
    expect([r.activeTab(), r.currentRoute().path]).toEqual(['feed', '/feed/post/1'])
  })
})

it('a page beside the layout of the tab bar takes the pages of all tabs down: each is asked, also two of one record', async () => {
  const r = start()
  await r.push('/users/1')
  await r.selectTab('me')
  await r.push('/users/2')
  asked = []
  answers = { '/users/1': false }
  expect(await r.push('/login')).toBe('cancelled')
  expect(asked).toEqual(['layout /users/2', '/users/:id /users/1'])
  asked = []
  answers = {}
  expect(await r.push('/login')).toBe('committed')
  expect([...asked].sort()).toEqual(
    ['layout /users/2', 'layout, component: /users/2', ...both(['/users/:id', '/users/1'], ['/users/:id', '/users/2'])].sort(),
  )
  // They are gone: on the way back only the page beside the layout is asked.
  asked = []
  await r.push('/feed')
  expect(asked).toEqual(both(['/login', '/login']))
})

it('a layout inside a tab stays for another page of it, also from the other tab', async () => {
  const Inner = () => h('div', {}, h(RouterView, {}))
  const r = start({ more: [{ path: 'feed/team', component: Inner, beforeLeave: ask('team'), children: [record('news'), record('jobs')] }] })
  await r.push('/feed/team/news')
  await r.selectTab('me')
  asked = []
  await r.push('/feed/team/jobs')
  expect(asked).toEqual(both(['news', '/feed/team/news']))
})

it.each([
  ['first', 0],
  ['second', 1],
])('a tab that is drawn twice: its page is asked once, and also when the %s one has gone', async (_, nth) => {
  const r = start({ isInside: false, names: ['me'] })
  const bars = [1, 2].map(() => mount(h(RouterProvider, { router: r }, ...panels(['feed'])), document.body.appendChild(document.createElement('div'))))
  /** Who is asked when `/feed` takes the page down from the other tab. */
  const leave = async (): Promise<string[]> => {
    await r.push('/feed/post/1')
    await r.selectTab('me')
    asked = []
    await r.push('/feed')

    return asked
  }
  const [page, component] = both(['/feed/post/:id', '/feed/post/1'])
  expect(await leave()).toEqual([page, component, component])
  bars[nth]!()
  expect(await leave()).toEqual([page, component])
  bars[1 - nth]!()
  expect(await leave()).toEqual([])
})

it('random navigations: a page is asked exactly when it goes from the DOM', async () => {
  let state = 4711
  const next = (): number => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!
  const wrong: string[] = []

  for (let run = 0; run < 120; run++) {
    const isInside = next() < 0.5
    const r = start({ isInside })
    const done: string[] = []
    for (let left = 6; left > 0; left--) {
      const shows = new Map([...document.querySelectorAll('[data-page]')].map((node) => [node.id, node.getAttribute('data-page')!]))
      asked = []
      const to = pick(['tab feed', 'tab me', '/feed', '/me', '/feed/post/1', '/feed/post/2', '/me/settings', '/users/1', '/users/2', ...(isInside ? ['/login'] : [])])
      done.push(to)
      await (to.startsWith('tab ') ? r.selectTab(to.slice(4)) : r.push(to))
      await flush()
      const gone = [...shows].filter(([id]) => !document.getElementById(id)).map(([, name]) => name)
      const pages = asked.filter((one) => !one.startsWith('layout')).map((one) => one.slice(0, one.lastIndexOf(' ')))
      const expected = gone.flatMap((name) => [name, `${name}, component:`])
      if (expected.sort().join() !== pages.sort().join()) wrong.push(`${done.join(' > ')}: ${gone.join()} went, asked: ${pages.join()}`)
    }
    r.destroy()
    document.body.innerHTML = ''
  }
  expect(wrong).toEqual([])
})
