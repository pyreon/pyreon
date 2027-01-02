// @vitest-environment happy-dom
/**
 * The title of a route (`meta.title`) counts as the first thing that its component says with `useHead({ title })`: more than
 * a layout around it, less than the page itself. The same on the server (`route-title-ssr.test.ts`), on the first page,
 * whoever drew it, and after a click.
 */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { ErrorBoundary, h, Show } from '@pyreon/core'
import { createHeadContext, HeadProvider, useHead, type UseHeadInput } from '@pyreon/head'
import { resetScope, signal } from '@pyreon/reactivity'
import { createRouter, type Router, type RouteRecord, RouterProvider, RouterView, notFound, routerTabs, useRouter } from '@pyreon/router'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startClient } from '../client'
import { type Case, CASES, nameOf, routesOf, titleOf } from './route-title-cases'

let undo: (() => void)[] = []

function clean(): void {
  for (const fn of undo.splice(0).reverse()) fn()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
  document.title = 'before'
}

beforeEach(clean)

afterEach(() => {
  clean()
  history.replaceState(null, '', '/')
})

const settle = (ms = 4): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** `html`: what the server drew. */
async function open(routes: RouteRecord[], path: string, { hasProvider = false, html = '', App = () => h(RouterView, null) as VNodeChild } = {}): Promise<{ router: Router; stop: () => void; container: HTMLElement }> {
  history.replaceState(null, '', path)
  let router!: Router
  const Shell: ComponentFn = () => {
    router = useRouter()

    return h(App, null)
  }
  const container = document.body.appendChild(document.createElement('div'))
  container.innerHTML = html
  const stop = startClient({ App: hasProvider ? () => h(HeadProvider, null, h(Shell, null)) : Shell, routes, container })
  undo.push(stop)
  await expect.poll(() => container.querySelector('p')).not.toBeNull()
  await settle()

  return { router, stop, container }
}

type Way = (one: Case, options: { hasProvider: boolean }) => Promise<unknown>

const DRAWN = '<div data-pyreon-router-view="true"><main><div data-pyreon-router-view="true"><p>PAGE</p></div></main></div>'

const WAYS: Record<string, Way> = {
  'the first page': (one, options) => open(routesOf(one), '/page', options),
  'the first page, whose code loads': (one, options) => open(routesOf(one, 'lazy'), '/page', options),
  'the first page, drawn by the server': (one, options) => open(routesOf(one), '/page', { ...options, html: DRAWN }),
  'after a click': async (one, options) => (await open(routesOf(one), '/start', options)).router.push('/page'),
  'after a click, whose code loads': async (one, options) => (await open(routesOf(one, 'lazy'), '/start', options)).router.push('/page'),
  'after a click, from a page without a title': async (one, options) => (await open(routesOf(one), '/none', options)).router.push('/page'),
  'there, away and back': async (one, options) => {
    const { router } = await open(routesOf(one), '/page', options)
    await router.push('/start')
    await router.push('/page')
  },
}

// The first one here: no head has written a title before.
it('a sign-out that leads to a page without a title empties the one of the click before it', async () => {
  let isIn = true
  const { router } = await open(
    [{ path: '/none', component: page('NONE') }, { path: '/mail', component: page('MAIL'), meta: { title: 'Mail of Ada' }, beforeEnter: () => isIn || '/none' }],
    '/none',
    { App: () => {
      useHead({ htmlAttrs: { lang: 'en' } })

      return h(RouterView, null)
    } },
  )
  await router.push('/mail')
  expect(document.title).toBe('Mail of Ada')
  isIn = false
  await resetScope('user')
  await settle()
  expect([router.currentRoute().path, document.title]).toEqual(['/none', ''])
})

describe.each(Object.keys(WAYS))('%s', (way) => {
  it.each([true, false])('the innermost of its routes, layouts and `useHead()` says the title (with a <HeadProvider>: %s)', async (hasProvider) => {
    const wrong: string[] = []
    for (const one of CASES) {
      const expected = titleOf(one)
      if (!expected) continue
      await WAYS[way]!(one, { hasProvider })
      await settle()
      if (document.title !== expected) wrong.push(`${nameOf(one)}: ${document.title}`)
      clean()
    }
    expect(wrong).toEqual([])
  })
})

const page = (name: string, title?: string | (() => string)): ComponentFn => () => {
  if (typeof title === 'function') useHead(() => ({ title: title() }))
  else if (title) useHead({ title })

  return h('p', null, name)
}

it('two pages with a title each, whose `useHead()` say the same one: that stays', async () => {
  const { router } = await open(
    [
      { path: '/a', component: page('A', 'Both'), meta: { title: 'A' } },
      { path: '/b', component: page('B', 'Both'), meta: { title: 'B' } },
    ],
    '/a',
  )
  expect(document.title).toBe('Both')
  await router.push('/b')
  expect(document.title).toBe('Both')
})

it('a page without a title gives the one of the layout back', async () => {
  const Layout: ComponentFn = () => {
    useHead({ title: 'Site' })

    return h('main', null, h(RouterView, null))
  }
  const { router } = await open(
    [{ path: '/', component: Layout, children: [{ path: '/a', component: page('A'), meta: { title: 'A' } }, { path: '/b', component: page('B') }] }],
    '/a',
  )
  expect(document.title).toBe('A')
  await router.push('/b')
  expect(document.title).toBe('Site')
})

it('a page without a title, where nobody else has one: the tab keeps the one it has', async () => {
  const { router } = await open([{ path: '/a', component: page('A'), meta: { title: 'A' } }, { path: '/b', component: page('B') }], '/a', { App: () => {
    useHead({ htmlAttrs: { lang: 'en' } })

    return h(RouterView, null)
  } })
  await router.push('/b')
  await settle()
  expect(document.title).toBe('A')
})

it('`afterEach` finds the title of the page', async () => {
  const { router } = await open(
    [
      { path: '/a', component: page('A', 'Own A'), meta: { title: 'A' } },
      { path: '/b', component: page('B'), meta: { title: 'B' } },
    ],
    '/a',
  )
  const seen: string[] = []
  router.afterEach(() => void seen.push(document.title))
  await router.push('/b')
  await router.push('/a')
  expect(seen).toEqual(['B', 'Own A'])
})

it('`afterEach` finds it too when that page has the first `useHead()` of the app', async () => {
  const { router } = await open(
    [
      { path: '/a', component: page('A'), meta: { title: 'A' } },
      { path: '/b', component: page('B', 'Own B'), meta: { title: 'B' } },
      { path: '/c', component: page('C', 'Own C'), meta: { title: 'C' } },
    ],
    '/a',
  )
  const heard: string[] = []
  router.afterEach(() => void heard.push(document.title))
  await router.push('/b')
  await settle()
  expect(document.title).toBe('Own B')
  await router.push('/c')
  expect(document.title).toBe('Own C')
  // The first one comes a moment later: until then it is the title of the route.
  expect(heard).toEqual(['B', 'Own C'])
})

it.each([true, false])('what a loader does not find has the title of the not-found page, not of its route (with a <HeadProvider>: %s)', async (hasProvider) => {
  const { router } = await open(
    [
      {
        path: '/',
        component: () => h(RouterView, null),
        meta: { title: 'Shop' },
        notFoundComponent: page('NONE'),
        children: [
          { path: '/start', component: page('START'), meta: { title: 'Start' } },
          { path: '/item', component: page('ITEM'), meta: { title: 'Item' }, loader: async () => notFound() },
        ],
      },
    ],
    '/start',
    { hasProvider },
  )
  expect(document.title).toBe('Start')
  await router.push('/item')
  expect(document.title).toBe('Shop')
})

it('the not-found page can be the only one with a title', async () => {
  const Layout: ComponentFn = () => {
    useHead({ titleTemplate: '%s | Site' })

    return h('main', null, h(RouterView, null))
  }
  const { router } = await open([{ path: '/', component: Layout, notFoundComponent: page('NONE'), notFoundMeta: { title: 'Nothing here' }, children: [{ path: '/a', component: page('A') }] }], '/a')
  await router.push('/gone')
  expect(document.title).toBe('Nothing here | Site')
})

it('a page asks for the title without the template of the site: `titleTemplate: \'%s\'`', async () => {
  const Layout: ComponentFn = () => {
    useHead({ titleTemplate: '%s | Site' })

    return h('main', null, h(RouterView, null))
  }
  const Plain: ComponentFn = () => {
    useHead({ titleTemplate: '%s' })

    return h('p', null, 'plain')
  }
  const { router } = await open(
    [{ path: '/', component: Layout, children: [{ path: '/a', component: page('A'), meta: { title: 'A' } }, { path: '/b', component: Plain, meta: { title: 'B' } }] }],
    '/a',
  )
  expect(document.title).toBe('A | Site')
  await router.push('/b')
  expect(document.title).toBe('B')
  await router.push('/a')
  expect(document.title).toBe('A | Site')
})

it('a `titleTemplate` is followed for the title that shows, and called once for a change, however many pages were open and whoever wrote last', async () => {
  const shop = signal('Shop')
  const help = signal('Help')
  const template = vi.fn((title: string) => `${title} | ${title === 'B' ? help() : shop()}`)
  const Layout: ComponentFn = () => {
    useHead({ titleTemplate: template })

    return h('main', null, h(RouterView, null), h(Show, { when: hasNote }, () => h(Note, null)))
  }
  const hasNote = signal(false)
  const Note: ComponentFn = () => {
    useHead({ meta: [{ name: 'note', content: 'x' }] })

    return null
  }
  const { router } = await open(
    [{ path: '/', component: Layout, children: [{ path: '/a', component: page('A'), meta: { title: 'A' } }, { path: '/b', component: page('B', () => 'B') }] }],
    '/a',
  )
  for (const path of ['/b', '/a', '/b', '/a', '/b']) await router.push(path)
  expect(document.title).toBe('B | Help')
  help.set('Questions')
  expect(document.title).toBe('B | Questions')
  template.mockClear()
  help.set('Answers')
  expect([document.title, template.mock.calls.length]).toEqual(['B | Answers', 1])
  hasNote.set(true)
  template.mockClear()
  help.set('More')
  expect([document.title, template.mock.calls.length]).toEqual(['B | More', 1])
})

it.each<{ first: UseHeadInput | undefined; hasProvider: boolean }>([
  { first: { title: 'Home' }, hasProvider: false },
  { first: { title: 'Home' }, hasProvider: true },
  { first: undefined, hasProvider: false },
  { first: undefined, hasProvider: true },
])('a `titleTemplate` of the layout is followed for the title of the second page, that says it once: $first before (with a <HeadProvider>: $hasProvider)', async ({ first, hasProvider }) => {
  const unread = signal(0)
  const Layout: ComponentFn = () => {
    useHead({ titleTemplate: (title) => (title === 'Inbox' ? `(${unread()}) Inbox` : title) })

    return h('main', null, h(RouterView, null))
  }
  const says = (name: string, head?: UseHeadInput): ComponentFn => () => {
    if (head) useHead(head)

    return h('p', null, name)
  }
  const { router } = await open(
    [{ path: '/', component: Layout, children: [{ path: '/home', component: says('HOME', first) }, { path: '/inbox', component: says('INBOX', { title: 'Inbox' }) }] }],
    '/home',
    { hasProvider },
  )
  await router.push('/inbox')
  expect(document.title).toBe('(0) Inbox')
  unread.set(3)
  expect(document.title).toBe('(3) Inbox')
})

it('a `titleTemplate` that reads a signal is followed', async () => {
  const site = signal('Site')
  const Layout: ComponentFn = () => {
    useHead({ titleTemplate: (title) => `${title} | ${site()}` })

    return h('main', null, h(RouterView, null))
  }
  await open([{ path: '/', component: Layout, children: [{ path: '/a', component: page('A'), meta: { title: 'A' } }] }], '/a')
  expect(document.title).toBe('A | Site')
  site.set('Shop')
  expect(document.title).toBe('A | Shop')
})

it.each(['before', 'around', 'after'].flatMap((where) => [true, false].flatMap((byRoute) => [true, false].map((isDrawn) => ({ where, byRoute, isDrawn })))))(
  'the same $where the view of a layout with the only <HeadProvider>, also when the visitor comes back to it (title of the route: $byRoute, tags of the server: $isDrawn)',
  async ({ where, byRoute, isDrawn }) => {
    if (isDrawn) document.head.innerHTML = '<meta name="site" content="y" data-pyreon-head="meta:site">'
    const site = signal('Site')
    const say = (): void => useHead({ titleTemplate: (title) => `${title} | ${site()}`, meta: [{ name: 'site', content: 'y' }] })
    const Says: ComponentFn = () => {
      say()

      return null
    }
    const Around: ComponentFn = () => {
      say()

      return h('main', null, h(RouterView, null))
    }
    const parts = { before: () => [h(Says, null), h(RouterView, null)], around: () => [h(Around, null)], after: () => [h(RouterView, null), h(Says, null)] }[where]!
    const { router } = await open(
      [
        {
          path: '/',
          component: () => h(HeadProvider, null, ...parts()),
          children: [byRoute ? { path: '/a', component: page('A'), meta: { title: 'A' } } : { path: '/a', component: page('A', 'A') }],
        },
        { path: '/out', component: page('OUT') },
      ],
      '/a',
    )
    const seen = [document.title]
    site.set('Shop')
    seen.push(document.title)
    await router.push('/out')
    await router.push('/a')
    await settle()
    seen.push(document.title)
    site.set('Market')
    seen.push(document.title)
    expect(seen).toEqual(['A | Site', 'A | Shop', 'A | Shop', 'A | Market'])
  },
)

it('the title stays when the app goes, and the next app says its own', async () => {
  const { stop } = await open([{ path: '/a', component: page('A', 'Own A'), meta: { title: 'A' } }], '/a')
  stop()
  expect(document.title).toBe('Own A')
  await open([{ path: '/b', component: page('B'), meta: { title: 'B' } }], '/b')
  expect(document.title).toBe('B')
})

it('a router in memory says nothing: the title belongs to the page around it', async () => {
  const inner = createRouter({ mode: 'memory', url: '/x', routes: [{ path: '/x', component: page('X'), meta: { title: 'X' } }, { path: '/y', component: page('Y'), meta: { title: 'Y' } }] })
  const Around: ComponentFn = () => {
    useHead({ meta: [{ name: 'description', content: 'text' }] })

    return h('section', null, h('p', null, 'A'), h(RouterProvider, { router: inner }, h(RouterView, null)))
  }
  await open([{ path: '/a', component: Around, meta: { title: 'A' } }], '/a')
  expect(document.title).toBe('A')
  await inner.push('/y')
  expect(document.title).toBe('A')
})

it('the first `useHead()` of the app can stand in a router in memory: its template is that of the page around', async () => {
  const Inner: ComponentFn = () => {
    useHead({ titleTemplate: '%s | Site' })

    return h('p', null, 'X')
  }
  const inner = createRouter({ mode: 'memory', url: '/x', routes: [{ path: '/x', component: Inner, meta: { title: 'X' } }] })
  await open([{ path: '/a', component: () => h(RouterProvider, { router: inner }, h(RouterView, null)), meta: { title: 'A' } }], '/a')
  expect(document.title).toBe('A | Site')
})

it('a view that is taken away takes its title with it, and without a view the router says the title', async () => {
  const inArea = signal(true)
  const inApp = signal(true)
  const Area: ComponentFn = () => {
    useHead({ htmlAttrs: { lang: 'en' } })

    return h('main', null, h('p', null, 'AREA'), h(Show, { when: inArea }, h(RouterView, null)))
  }
  const child = (name: string): RouteRecord => ({ path: `/${name}`, component: page(name), meta: { title: name } })
  const { router } = await open([{ path: '/', component: Area, meta: { title: 'Area' }, children: [child('a'), child('b'), child('c')] }], '/a', {
    hasProvider: true,
    App: () => h(Show, { when: inApp }, h(RouterView, null)),
  })
  expect(document.title).toBe('a')
  inArea.set(false)
  expect(document.title).toBe('Area')
  await router.push('/b')
  expect(document.title).toBe('Area')
  inApp.set(false)
  await router.push('/c')
  expect(document.title).toBe('c')
})

describe('beside another app, whose title counts more', () => {
  /** Returns what takes it away. */
  const other = (): (() => void) => {
    const Other: ComponentFn = () => {
      useHead({ title: 'Other' })

      return null
    }
    const stop = mount(h(HeadProvider, null, h(Other, null)), document.body.appendChild(document.createElement('div')))
    undo.push(stop)

    return stop
  }
  const Says: ComponentFn = () => {
    useHead({ htmlAttrs: { lang: 'en' } })

    return null
  }
  const routes: RouteRecord[] = ['a', 'b'].map((name) => ({ path: `/${name}`, component: page(name), meta: { title: name } }))

  it('a click changes nothing until that one is gone', async () => {
    const { router } = await open(routes, '/a', { App: () => h('main', null, h(Says, null), h(RouterView, null)) })
    const stop = other()
    expect(document.title).toBe('Other')
    await router.push('/b')
    expect(document.title).toBe('Other')
    stop()
    expect(document.title).toBe('b')
  })

  it('a view that went with everything that the app said, and is back, has its place', async () => {
    const isThere = signal(true)
    await open(routes, '/a', { hasProvider: true, App: () => h(Show, { when: isThere }, () => h('main', null, h(Says, null), h(RouterView, null))) })
    isThere.set(false)
    await settle()
    isThere.set(true)
    await settle()
    expect(document.title).toBe('a')
    other()()
    expect(document.title).toBe('a')
  })

  it('so has one that is back alone', async () => {
    const isSaid = signal(true)
    const isThere = signal(true)
    await open(routes, '/a', {
      hasProvider: true,
      App: () => h('main', null, h(Show, { when: isSaid }, () => h(Says, null)), h(Show, { when: isThere }, () => h(RouterView, null))),
    })
    isSaid.set(false)
    isThere.set(false)
    await settle()
    isThere.set(true)
    await settle()
    expect(document.title).toBe('a')
    other()()
    expect(document.title).toBe('a')
  })
})

/** The page that the app opens with has a template of its own, as one that stands alone. */
it.each(
  ['%s', (title: string) => `own ${title}`].flatMap((own) =>
    ([['a `meta.title`', 'Inbox'], ['a `useHead()`', 'Inbox'], ['no title', 'App']] as const).flatMap(([says, title]) => [true, false].map((hasProvider) => ({ own, says, title, hasProvider }))),
  ),
)('the template of a layout is followed on the page after one with a template of its own ($own, then $says, with a <HeadProvider>: $hasProvider)', async ({ own, says, title, hasProvider }) => {
  const unread = signal(0)
  let calls = 0
  const Layout: ComponentFn = () => {
    useHead({ title: 'App', titleTemplate: (text) => (calls++, `(${unread()}) ${text}`) })

    return h('main', null, h(RouterView, null))
  }
  const Start: ComponentFn = () => {
    useHead({ titleTemplate: own })

    return h('p', null, 'START')
  }
  const { router } = await open(
    [{ path: '/', component: Layout, children: [
      { path: '/start', component: Start, meta: { title: 'Start' } },
      { path: '/inbox', component: page('INBOX', says === 'a `useHead()`' ? title : undefined), ...(says === 'a `meta.title`' && { meta: { title } }) },
    ] }],
    '/start',
    { hasProvider },
  )
  expect(document.title).toBe(own === '%s' ? 'Start' : 'own Start')
  for (const count of [1, 2, 3]) {
    await router.push('/inbox')
    expect(document.title).toBe(`(${unread()}) ${title}`)
    calls = 0
    unread.set(count)
    expect([document.title, calls]).toEqual([`(${count}) ${title}`, 1])
    await router.push('/start')
    calls = 0
    unread.set(count + 10)
    expect([document.title, calls]).toEqual([own === '%s' ? 'Start' : 'own Start', 0])
  }
})

it('a title that the tab has already is not written again', async () => {
  const { router } = await open(['A', 'B'].map((name) => ({ path: `/${name}`, component: page(name), meta: { title: 'Same' } })), '/A', { App: () => {
    useHead({ htmlAttrs: { lang: 'en' } })

    return h(RouterView, null)
  } })
  const seen = vi.fn()
  const watch = new MutationObserver(seen)
  watch.observe(document.head, { childList: true, subtree: true, characterData: true })
  await router.push('/B')
  await settle()
  watch.disconnect()
  expect([document.title, seen.mock.calls.length]).toEqual(['Same', 0])
})

it('what something else writes to the tab after a click stays when another tag of the head changes', async () => {
  const color = signal('red')
  const { router } = await open(
    [{ path: '/a', component: page('A'), meta: { title: 'A' } }, { path: '/b', component: page('B'), meta: { title: 'B' } }],
    '/a',
    { App: () => {
      useHead(() => ({ meta: [{ name: 'theme-color', content: color() }] }))

      return h(RouterView, null)
    } },
  )
  await router.push('/b')
  document.title = '(1) B'
  color.set('blue')
  await settle()
  expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('blue')
  expect(document.title).toBe('(1) B')
})

it('a sign-out empties the title of a route that is gone, also after a page without one', async () => {
  const { router, stop } = await open([{ path: '/none', component: page('NONE') }, { path: '/mail', component: page('MAIL'), meta: { title: 'Mail of Ada' } }], '/none', { App: () => {
    useHead({ htmlAttrs: { lang: 'en' } })

    return h(RouterView, null)
  } })
  await router.push('/mail')
  expect(document.title).toBe('Mail of Ada')
  stop()
  await resetScope('user')
  expect(document.title).toBe('')
})

it('a view that was taken away has no title for the first `useHead()` of the app that comes after that', async () => {
  const inApp = signal(true)
  const later = signal(false)
  const Later: ComponentFn = () => {
    useHead({ meta: [{ name: 'description', content: 'text' }] })

    return null
  }
  const { router } = await open([{ path: '/a', component: page('A'), meta: { title: 'A' } }, { path: '/b', component: page('B'), meta: { title: 'B' } }], '/a', {
    App: () => h('main', null, h(Show, { when: inApp }, h(RouterView, null)), h(Show, { when: later }, h(Later, null))),
  })
  expect(document.title).toBe('A')
  inApp.set(false)
  await router.push('/b')
  expect(document.title).toBe('B')
  later.set(true)
  await settle()
  expect(document.querySelector('meta[name="description"]')).not.toBeNull()
  expect(document.title).toBe('B')
})

/** `<HeadProvider>` around a part of the app: with a head of its own, or as it is mostly written, for the head of the app. */
const HEADS = [
  ['of its own', () => ({ context: createHeadContext() })],
  ['of the app', () => null],
] as const

const withHeads = <T,>(cases: readonly T[]) => cases.flatMap((one) => HEADS.map(([whose, props]) => ({ whose, props, one })))

it.each(withHeads([{}, { title: 'Site' }]))('a head ($whose) around a part of the app without a `useHead()` has nobody who writes: the router does, whatever the head of the document has ($one)', async ({ props, one: meta }) => {
  const later = signal(false)
  const theme = signal('light')
  const Later: ComponentFn = () => {
    useHead(() => ({ meta: [{ name: 'color-scheme', content: theme() }] }))

    return null
  }
  const Layout: ComponentFn = () => h('main', null, h(Show, { when: later }, h(Later, null)), h(HeadProvider, props(), h(RouterView, null)))
  const { router } = await open(
    [{ path: '/', component: Layout, meta, children: [{ path: '/a', component: page('A'), meta: { title: 'A' } }, { path: '/b', component: page('B'), meta: { title: 'B' } }] }],
    '/a',
  )
  later.set(true)
  await router.push('/b')
  expect(document.title).toBe('B')
  theme.set('dark')
  expect(document.querySelector('meta[name="color-scheme"]')?.getAttribute('content')).toBe('dark')
  expect(document.title).toBe('B')
})

it.each(withHeads([null]))('a head ($whose) around a part of the app whose page has no title: the one of the layout around it counts', async ({ props }) => {
  const inHead: ComponentFn = () => h('main', null, h(HeadProvider, props(), h(RouterView, null)))
  const { router } = await open(
    [
      {
        path: '/',
        component: inHead,
        meta: { title: 'Site' },
        notFoundComponent: page('NONE'),
        children: [{ path: '/a', component: inHead, meta: { title: 'Area' }, children: [{ path: '/a/a', component: page('A', 'Own A') }] }],
      },
    ],
    '/a/a',
  )
  expect(document.title).toBe('Own A')
  await router.push('/no/where')
  expect(document.title).toBe('Site')
  await router.push('/a/a')
  expect(document.title).toBe('Own A')
})

it.each(withHeads([null]))('a head ($whose) around a part of the app says the title of its pages, also when the document gets a head later', async ({ props }) => {
  const later = signal(false)
  const Later: ComponentFn = () => {
    useHead({ meta: [{ name: 'description', content: 'text' }] })

    return null
  }
  const Layout: ComponentFn = () => h('main', null, h(HeadProvider, props(), h(RouterView, null)), h(Show, { when: later }, h(Later, null)))
  await open([{ path: '/', component: Layout, children: [{ path: '/a', component: page('A', 'Own A'), meta: { title: 'A' } }] }], '/a')
  expect(document.title).toBe('Own A')
  later.set(true)
  await settle()
  expect(document.querySelector('meta[name="description"]')).not.toBeNull()
  expect(document.title).toBe('Own A')
})

it('a head of its own around a page that says something, but no title: the router says the one of the layout around it', async () => {
  const Area: ComponentFn = () => {
    useHead({ meta: [{ name: 'description', content: 'text' }] })

    return h('p', null, 'AREA')
  }
  const { router } = await open(
    [
      {
        path: '/',
        component: () => h(HeadProvider, { context: createHeadContext() }, h(RouterView, null)),
        meta: { title: 'Site' },
        children: [{ path: '/a', component: page('A'), meta: { title: 'A' } }, { path: '/b', component: Area }],
      },
    ],
    '/a',
  )
  expect(document.title).toBe('A')
  await router.push('/b')
  await settle()
  expect(document.title).toBe('Site')
})

it('the page after a part of the app with a head of its own has its title', async () => {
  const { router } = await open(
    [
      { path: '/area', component: () => h(HeadProvider, { context: createHeadContext() }, h(RouterView, null)), children: [{ path: '/area/x', component: page('X', 'X') }] },
      { path: '/b', component: page('B'), meta: { title: 'B' } },
    ],
    '/area/x',
  )
  expect(document.title).toBe('X')
  await router.push('/b')
  await settle()
  expect(document.title).toBe('B')
})

describe('beside a title before, around or after the view', () => {
  const PLACES: Record<string, (view: VNodeChild) => VNodeChild[]> = {
    before: (view) => [h(Site, null), view],
    around: (view) => [h(Around, null, view)],
    after: (view) => [view, h(Site, null)],
  }
  const Site: ComponentFn = () => {
    useHead({ title: 'Site' })

    return null
  }
  const Around: ComponentFn<{ children?: VNodeChild }> = (props) => {
    useHead({ title: 'Site' })

    return h('section', null, props.children)
  }

  /** The title on the first page, after two clicks and after the way back. Pages A and C have the same title. */
  async function walk(where: string, inLayout: boolean, hasProvider: boolean, record: (path: string, title: string) => RouteRecord): Promise<string[]> {
    const App = () => h('main', null, ...PLACES[where]!(h(RouterView, null)))
    const pages = [record('/a', 'A'), record('/b', 'B'), record('/c', 'A')]
    const { router } = await open(inLayout ? [{ path: '/', component: App, children: pages }] : pages, '/a', { hasProvider, ...(inLayout ? {} : { App }) })
    const seen = [document.title]
    for (const go of [() => router.push('/c'), () => router.push('/b'), () => router.back()]) {
      await go()
      await settle(20)
      seen.push(document.title)
    }
    clean()

    return seen
  }

  it.each(['before', 'around', 'after'].flatMap((where) => [true, false].flatMap((inLayout) => [true, false].map((hasProvider) => ({ where, inLayout, hasProvider })))))(
    '$where it, in a layout: $inLayout, with a <HeadProvider>: $hasProvider: the title of a route counts like one that its page says first',
    async ({ where, inLayout, hasProvider }) => {
      const byRoute = await walk(where, inLayout, hasProvider, (path, title) => ({ path, component: page(title), meta: { title } }))
      const byPage = await walk(where, inLayout, hasProvider, (path, title) => ({ path, component: page(title, title) }))
      expect(byRoute).toEqual(byPage)
      expect(byRoute).toEqual([where === 'after' ? 'Site' : 'A', 'A', 'B', 'A'])
    },
  )
})

describe('a <HeadProvider> in a layout is for the head of the app, as on the server', () => {
  const Site: ComponentFn = () => h('main', null, h(HeadProvider, null, h(RouterView, null)))

  it('the template of a page counts for the title of the layout around the provider', async () => {
    const Page: ComponentFn = () => {
      useHead({ titleTemplate: '%s | Shop' })

      return h('p', null, 'A')
    }
    const { router } = await open([{ path: '/', component: Site, meta: { title: 'Site' }, children: [{ path: '/a', component: Page }, { path: '/b', component: page('B') }] }], '/a')
    expect(document.title).toBe('Site | Shop')
    await router.push('/b')
    expect(document.title).toBe('Site')
    await router.push('/a')
    expect(document.title).toBe('Site | Shop')
  })

  it('the not-found page of a first page that the server did not draw', async () => {
    const area: RouteRecord = {
      path: '/area',
      component: () => h('div', null, h(RouterView, null)),
      meta: { title: 'Area' },
      children: [{ path: '/area/a', component: page('A', 'Own A'), loader: async () => notFound() }],
    }
    await open([{ path: '/', component: Site, meta: { title: 'Site' }, notFoundComponent: page('NONE'), children: [area] }], '/area/a')
    await expect.poll(() => document.querySelector('p')?.textContent).toBe('NONE')
    await settle()
    expect(document.title).toBe('Site')
  })

  const metaNames = (): string[] => [...document.head.querySelectorAll('meta')].map(({ name }) => name).sort()

  it.each([true, false].flatMap((isFirst) => [true, false].map((isDrawn) => ({ isFirst, isDrawn }))))(
    'a provider whose child throws leaves the head to what stands beside it (the provider first: $isFirst, tags of the server: $isDrawn)',
    async ({ isFirst, isDrawn }) => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      undo.push(() => vi.restoreAllMocks())
      const Throws: ComponentFn = () => {
        useHead({ meta: [{ name: 'inner', content: 'x' }] })
        throw new Error('no')
      }
      const Says: ComponentFn = () => {
        useHead({ title: 'Said', meta: [{ name: 'said', content: 'x' }] })

        return null
      }
      const Layout: ComponentFn = () => {
        const parts = [h(ErrorBoundary, { fallback: () => h('i', null, 'broken') }, h(HeadProvider, null, h(Throws, null))), h(Says, null)]

        return h('main', null, ...(isFirst ? parts : parts.reverse()), h(RouterView, null))
      }
      if (isDrawn) document.head.innerHTML = '<meta name="old" content="y" data-pyreon-head="meta:old">'
      const { router } = await open([{ path: '/', component: Layout, children: [{ path: '/a', component: page('A') }, { path: '/b', component: page('B') }] }], '/a')
      expect([document.title, metaNames()]).toEqual(['Said', ['said']])
      await router.push('/b')
      await settle()
      expect([document.title, metaNames()]).toEqual(['Said', ['said']])
    },
  )

  it('what a layout with a provider said goes with the layout, and what stands beside it stays', async () => {
    const later = signal(false)
    const Later = page('LATER', 'Later')
    const Top: ComponentFn = () => h('main', null, h(Show, { when: later }, h(Later, null)), h(RouterView, null))
    const area = (name: string, title?: string): RouteRecord => {
      const Head: ComponentFn = () => {
        useHead({ meta: [{ name, content: 'x' }], titleTemplate: `%s | ${name}` })

        return null
      }

      return {
        path: `/${name}`,
        component: () => h('div', null, h(HeadProvider, null, h(Head, null), h(RouterView, null))),
        children: [{ path: `/${name}/page`, component: page(name), ...(title && { meta: { title } }) }],
      }
    }
    const { router } = await open([{ path: '/', component: Top, meta: { title: 'Top' }, children: [area('a', 'X'), area('b'), { path: '/c', component: page('C') }] }], '/a/page')
    const seen: [string, string[]][] = [[document.title, metaNames()]]
    for (const step of [() => router.push('/b/page'), () => router.push('/c'), () => later.set(true), () => router.push('/a/page'), () => router.push('/c')]) {
      await step()
      await settle()
      seen.push([document.title, metaNames()])
    }
    expect(seen).toEqual([
      ['X | a', ['a']],
      ['Top | b', ['b']],
      ['Top', []],
      ['Later', []],
      ['X | a', ['a']],
      ['Later', []],
    ])
  })
})

describe('with tabs, the title is the one of the tab that is open', () => {
  it.each([
    ['their routes', true, false],
    ['their pages', false, true],
    ['both', true, true],
  ])('said by %s', async (_, byRoute, byPage) => {
    const unread = signal(0)
    const record = (path: string, name: string): RouteRecord => ({
      path,
      component: page(name, byPage ? () => `${name} (${unread()})` : undefined),
      ...(byRoute && { meta: { title: name } }),
    })
    history.replaceState(null, '', '/feed')
    const router = createRouter({
      mode: 'history',
      tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]),
      routes: [record('/feed', 'Feed'), record('/feed/post', 'Post'), record('/me', 'Me')],
    })
    const el = document.body.appendChild(document.createElement('div'))
    undo.push(mount(h(HeadProvider, null, h(RouterProvider, { router }, ...['feed', 'me'].map((name) => router.withTab(name, () => h(RouterView, null))))), el))
    await settle()
    const title = (name: string): string => (byPage ? `${name} (${unread()})` : name)
    expect(document.title).toBe(title('Feed'))
    await router.selectTab('me')
    expect(document.title).toBe(title('Me'))
    unread.set(3)
    expect(document.title).toBe(title('Me'))
    await router.selectTab('feed')
    expect(document.title).toBe(title('Feed'))
    await router.push('/feed/post')
    await router.selectTab('me')
    expect(document.title).toBe(title('Me'))
    await router.selectTab('feed')
    expect(document.title).toBe(title('Post'))
  })

  it.each([true, false])('also in a build without the titles of routes, where the pages say them (with a <HeadProvider>: %s)', async (hasProvider) => {
    vi.stubGlobal('__PYREON_ROUTER_TITLES__', false)
    undo.push(() => vi.unstubAllGlobals())
    history.replaceState(null, '', '/feed')
    const router = createRouter({
      mode: 'history',
      tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]),
      routes: [{ path: '/feed', component: page('Feed', 'Feed') }, { path: '/me', component: page('Me', 'Me') }],
    })
    const el = document.body.appendChild(document.createElement('div'))
    const app = h(RouterProvider, { router }, ...['feed', 'me'].map((name) => router.withTab(name, () => h(RouterView, null))))
    undo.push(mount(hasProvider ? h(HeadProvider, null, app) : app, el))
    await settle()
    const seen = [document.title]
    for (const name of ['me', 'feed', 'me']) {
      await router.selectTab(name)
      await settle()
      seen.push(document.title)
    }
    expect(seen).toEqual(['Feed', 'Me', 'Feed', 'Me'])
  })

  it.each([
    ['', true],
    [', also one that comes when both tabs are there', false],
  ])('a template around the tabs is for the title of the tab that is open%s', async (_, atOnce) => {
    history.replaceState(null, '', '/feed')
    const router = createRouter({
      mode: 'history',
      tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]),
      routes: [{ path: '/feed', component: page('Feed'), meta: { title: 'Feed' } }, { path: '/me', component: page('Me'), meta: { title: 'Me' } }],
    })
    const isThere = signal(atOnce)
    const Site: ComponentFn = () => {
      useHead({ titleTemplate: '%s | Site' })

      return null
    }
    const el = document.body.appendChild(document.createElement('div'))
    const tabs = ['feed', 'me'].map((name) => router.withTab(name, () => h(RouterView, null)))
    undo.push(mount(h(HeadProvider, null, h(RouterProvider, { router }, h(Show, { when: isThere }, h(Site, null)), ...tabs)), el))
    await settle()
    const round = async (): Promise<string[]> => {
      const seen = [document.title]
      for (const name of ['me', 'feed', 'me', 'feed']) {
        await router.selectTab(name)
        seen.push(document.title)
      }

      return seen
    }
    expect(await round()).toEqual(['Feed', 'Me', 'Feed', 'Me', 'Feed'].map((title) => (atOnce ? `${title} | Site` : title)))
    isThere.set(true)
    await settle()
    expect(await round()).toEqual(['Feed | Site', 'Me | Site', 'Feed | Site', 'Me | Site', 'Feed | Site'])
  })

  it.each([false, true])('what the title reads does not start a page again: not the tab, and not a signal in the template (below another app with a title: %s)', async (isBeside) => {
    const unread = signal(0)
    const starts: string[] = []
    const counted = (name: string): RouteRecord => ({
      path: `/${name}`,
      component: () => {
        starts.push(name)

        return h('p', null, name)
      },
      meta: { title: name },
    })
    const Site: ComponentFn = () => {
      useHead({ titleTemplate: isBeside ? '%s (3)' : (title) => `${title} (${unread()})` })

      return null
    }
    if (isBeside) undo.push(mount(h(HeadProvider, null, h(page('other', 'Other'), null)), document.body.appendChild(document.createElement('div'))))
    history.replaceState(null, '', '/feed')
    const router = createRouter({
      mode: 'history',
      tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]),
      routes: [counted('feed'), counted('me')],
    })
    const el = document.body.appendChild(document.createElement('div'))
    const tabs = ['feed', 'me'].map((name) => router.withTab(name, () => h(RouterView, null)))
    undo.push(mount(h(HeadProvider, null, h(RouterProvider, { router }, h(Site, null), ...tabs)), el))
    await settle()
    for (const name of ['me', 'feed', 'me']) await router.selectTab(name)
    unread.set(3)
    await settle()
    expect(document.title).toBe('me (3)')
    expect(starts).toEqual(['feed', 'me'])
  })

  it('also when the component with the first `useHead()` of the app has left', async () => {
    const isThere = signal(true)
    const Note: ComponentFn = () => {
      useHead({ meta: [{ name: 'note', content: 'x' }] })

      return h('i', null, 'note')
    }
    history.replaceState(null, '', '/feed')
    const router = createRouter({
      mode: 'history',
      tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]),
      routes: ['feed', 'me'].map((name) => ({ path: `/${name}`, component: page(name), meta: { title: name } })),
    })
    const el = document.body.appendChild(document.createElement('div'))
    const tabs = ['feed', 'me'].map((name) => router.withTab(name, () => h(RouterView, null)))
    undo.push(mount(h(RouterProvider, { router }, ...tabs, h(Show, { when: isThere }, () => h(Note, null))), el))
    await settle()
    expect(document.title).toBe('feed')
    isThere.set(false)
    await router.selectTab('me')
    expect(document.title).toBe('me')
    await router.selectTab('feed')
    expect(document.title).toBe('feed')
  })

  it('the template of a tab is for its own title', async () => {
    const Me: ComponentFn = () => {
      useHead({ titleTemplate: '%s | Account' })

      return h('p', null, 'ME')
    }
    history.replaceState(null, '', '/feed')
    const router = createRouter({
      mode: 'history',
      tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]),
      routes: [{ path: '/feed', component: page('Feed'), meta: { title: 'Feed' } }, { path: '/me', component: Me, meta: { title: 'Me' } }],
    })
    const el = document.body.appendChild(document.createElement('div'))
    undo.push(mount(h(HeadProvider, null, h(RouterProvider, { router }, ...['feed', 'me'].map((name) => router.withTab(name, () => h(RouterView, null))))), el))
    await settle()
    await router.selectTab('me')
    expect(document.title).toBe('Me | Account')
    await router.selectTab('feed')
    expect(document.title).toBe('Feed')
  })

  it.each(['its route', 'its page'])('an open tab in a tab that is not says nothing (the title of the other tab is said by %s)', async (by) => {
    const inner = createRouter({ mode: 'memory', url: '/x', tabs: routerTabs([{ name: 'x', root: '/x' }]), routes: [{ path: '/x', component: page('X', 'Inner') }] })
    const Me: ComponentFn = () => h(RouterProvider, { router: inner }, inner.withTab('x', () => h(RouterView, null)))
    history.replaceState(null, '', '/feed')
    const router = createRouter({
      mode: 'history',
      tabs: routerTabs([{ name: 'feed', root: '/feed' }, { name: 'me', root: '/me' }]),
      routes: [by === 'its route' ? { path: '/feed', component: page('Feed'), meta: { title: 'Feed' } } : { path: '/feed', component: page('Feed', 'Feed') }, { path: '/me', component: Me, meta: { title: 'Me' } }],
    })
    const el = document.body.appendChild(document.createElement('div'))
    undo.push(mount(h(HeadProvider, null, h(RouterProvider, { router }, ...['feed', 'me'].map((name) => router.withTab(name, () => h(RouterView, null))))), el))
    await settle()
    await router.selectTab('me')
    expect(document.title).toBe('Inner')
    await router.selectTab('feed')
    expect(document.title).toBe('Feed')
  })
})
