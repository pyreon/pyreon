// @vitest-environment happy-dom
/** `useHead` in an app that `startClient` started, without a `<HeadProvider>` (#5469). */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { _appComponent } from '@pyreon/core/internal'
import { HeadProvider, type UseHeadInput, useHead } from '@pyreon/head'
import { signal } from '@pyreon/reactivity'
import { createRouter, lazy, RouterProvider, RouterView, useRouter } from '@pyreon/router'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hydrateIslands, startClient } from '../client'

const cleanups: (() => void)[] = []

/** `App` started at the current address; the router it runs with. */
async function start(App: ComponentFn, container: HTMLElement = document.createElement('div')) {
  let router: ReturnType<typeof useRouter> | undefined
  const Shell: ComponentFn = () => {
    router = useRouter()

    return h(_appComponent(App), null)
  }
  const stop = startClient({ App: Shell, routes, container })
  cleanups.push(stop)
  await expect.poll(() => router).toBeDefined()
  await Promise.resolve()

  return { router: router as ReturnType<typeof useRouter>, stop, container }
}

/** The text of the page's own tag, so a test sees every tag the head holds. */
const metas = () =>
  [...document.head.querySelectorAll<HTMLMetaElement>('meta[data-pyreon-head]')].map((m) => `${m.name}=${m.content}`).sort()

const page =
  (name: string): ComponentFn =>
  () => {
    useHead({ title: name, meta: [{ name: 'description', content: `${name} text` }] })

    return h('p', null, name)
  }

/** A component that sets `head` and shows `children`. */
const sets =
  (head: UseHeadInput | (() => UseHeadInput), children: () => VNodeChild = () => null): ComponentFn =>
  () => {
    useHead(head)

    return children()
  }

const COUNT = 'window.__headRuns = (window.__headRuns ?? 0) + 1'
const View: ComponentFn = () => h(RouterView, null)
const Counted = sets({ title: 'Counted', script: [{ children: COUNT }] }, () => h('p', null, 'Counted'))

const routes = [
  { path: '/', component: page('Home') },
  { path: '/about', component: page('About') },
  { path: '/counted', component: Counted },
  { path: '/file', component: lazy(async () => ({ default: Counted })) },
  { path: '/plain', component: () => h('p', null, 'Plain') },
  { path: '/named', component: () => h('p', null, 'Named'), meta: { title: 'The name' } },
  { path: '/both', component: page('Both'), meta: { title: 'The name' } },
  { path: '*', component: () => h('p', null, 'Not found') },
]

/** What the server sent: the page, and the tags of its head. */
function serverPage(text: string, head: string): HTMLElement {
  document.head.insertAdjacentHTML('beforeend', head)
  document.title = text
  const app = document.createElement('div')
  app.innerHTML = `<div data-pyreon-router-view="true"><p>${text}</p></div>`
  document.body.append(app)
  cleanups.push(() => app.remove())

  return app
}

describe('useHead in an app that startClient started', () => {
  beforeEach(() => {
    history.replaceState(null, '', '/')
    document.title = 'before'
  })

  afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup()
    for (const el of document.head.querySelectorAll('[data-pyreon-head]')) el.remove()
  })

  it.each([
    ['/named', 'The name', 'the server'],
    ['/named', 'The name', 'the browser'],
    ['/both', 'Both', 'the server'],
    ['/both', 'Both', 'the browser'],
  ])('%s, the first page, has the title "%s" when %s draws it', async (path, title, by) => {
    history.replaceState(null, '', path)
    const text = path === '/named' ? 'Named' : 'Both'
    const { container } = await start(View, by === 'the server' ? serverPage(text, '') : undefined)
    await expect.poll(() => [container.textContent, document.title]).toEqual([text, title])
  })

  it('keeps the nodes and the tags of the server, and follows a client navigation', async () => {
    const app = serverPage('Home', '<meta data-pyreon-head="meta:description" name="description" content="Home text">')
    const p = app.querySelector('p')
    const meta = document.head.querySelector('meta[data-pyreon-head]')
    const { router } = await start(View, app)
    expect(app.querySelector('p')).toBe(p)
    expect(document.head.querySelector('meta[data-pyreon-head]')).toBe(meta)
    expect(metas()).toEqual(['description=Home text'])

    await router.push('/about')
    expect(app.textContent).toBe('About')
    expect(document.title).toBe('About')
    expect(metas()).toEqual(['description=About text'])
  })

  it('works in an empty container too, and goes with the app', async () => {
    const { router, stop } = await start(View)
    expect(document.title).toBe('Home')
    await router.push('/about')
    expect(document.title).toBe('About')
    expect(metas()).toEqual(['description=About text'])
    stop()
    expect(metas()).toEqual([])
  })

  it.each([
    ['a page', '/counted'],
    ['a page in a file of its own', '/file'],
  ])('%s keeps the tags of the server when its layout writes first: an inline script is not written again', async (_name, url) => {
    history.replaceState(null, '', url)
    const author = signal('one')
    const app = serverPage(
      'Counted',
      `<meta data-pyreon-head="meta:author" name="author" content="one"><script data-pyreon-head="script-0">${COUNT}</script>`,
    )
    const written = [...document.head.querySelectorAll('[data-pyreon-head]')]
    await start(
      sets(() => ({ meta: [{ name: 'author', content: author() }] }), () => h(RouterView, null)),
      app,
    )
    // The same elements, not equal ones.
    expect([...document.head.querySelectorAll('[data-pyreon-head]')].every((el, i) => el === written[i])).toBe(true)
    expect(written.map((el) => el.isConnected)).toEqual([true, true])

    author.set('two')
    expect(metas()).toEqual(['author=two'])
  })

  it('an app that is stopped at once writes nothing afterwards', async () => {
    const warn = vi.spyOn(console, 'warn')
    const router = createRouter({ routes, url: '/' })
    serverPage('Home', '<meta data-pyreon-head="meta:description" name="description" content="Home text">')
    mount(h(RouterProvider, { router }, h(RouterView, null)), document.createElement('div'))()
    await Promise.resolve()
    expect(metas()).toEqual(['description=Home text'])
    expect(document.title).toBe('Home')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('the tags of the server stay while no page sets a head, and go with the first that does', async () => {
    history.replaceState(null, '', '/plain')
    const { router } = await start(View, serverPage('Plain', '<meta data-pyreon-head="meta:author" name="author" content="server">'))
    expect(metas()).toEqual(['author=server'])

    await router.push('/about')
    await Promise.resolve()
    expect(metas()).toEqual(['description=About text'])
    expect(document.title).toBe('About')
  })

  it('a `titleTemplate` that reads a signal is followed', async () => {
    const site = signal('One')
    await start(sets({ titleTemplate: (title) => `${title} | ${site()}` }, () => h(RouterView, null)))
    expect(document.title).toBe('Home | One')
    site.set('Two')
    expect(document.title).toBe('Home | Two')
  })

  it('a <HeadProvider> below the call shares its head', async () => {
    const { router } = await start(
      sets({ titleTemplate: '%s | Site', meta: [{ name: 'author', content: 'app' }] }, () => h(HeadProvider, null, h(RouterView, null))),
    )
    expect(document.title).toBe('Home | Site')
    await router.push('/about')
    expect(document.title).toBe('About | Site')
    expect(metas()).toEqual(['author=app', 'description=About text'])
  })

  it('a call beside a <HeadProvider> takes nothing away from it, nor the other way round', async () => {
    const Page = sets({ htmlAttrs: { lang: 'cs' }, bodyAttrs: { class: 'dark' } }, () => h(RouterView, null))
    const Footer = sets({ meta: [{ name: 'author', content: 'site' }] })
    const { router, stop } = await start(() => [h(HeadProvider, null, h(Page, null)), h(Footer, null)])
    const all = () => [document.title, document.documentElement.lang, document.body.className, ...metas()]
    expect(all()).toEqual(['Home', 'cs', 'dark', 'author=site', 'description=Home text'])
    await router.push('/about')
    expect(all()).toEqual(['About', 'cs', 'dark', 'author=site', 'description=About text'])
    stop()
    expect(all()).toEqual(['About', '', ''])
  })

  it.each([
    ['the provider first', 'in', 'out'],
    ['the call without a provider first', 'out', 'in'],
  ] as const)('a <HeadProvider> and a call beside it say the same: one title, no tag twice, and both go (%s)', async (_name, first, last) => {
    const shown = { in: signal(false), out: signal(false) }
    const Inside = sets({ title: 'in', meta: [{ name: 'description', content: 'in' }, { name: 'only-in', content: 'yes' }] })
    const Outside = sets({ title: 'out', meta: [{ name: 'description', content: 'out' }, { name: 'only-out', content: 'yes' }] })
    await start(() => [
      () => (shown.in() ? h(HeadProvider, null, h(Inside, null)) : null),
      () => (shown.out() ? h(Outside, null) : null),
    ])
    shown[first].set(true)
    await Promise.resolve()
    expect([document.title, ...metas()]).toEqual([first, `description=${first}`, `only-${first}=yes`])
    shown[last].set(true)
    await Promise.resolve()
    expect([document.title, ...metas()]).toEqual([last, `description=${last}`, 'only-in=yes', 'only-out=yes'])
    expect(document.head.querySelectorAll('title')).toHaveLength(1)
    shown[first].set(false)
    expect(metas()).toEqual([`description=${last}`, `only-${last}=yes`])
    shown[last].set(false)
    expect(metas()).toEqual([])
  })

  it('two heads set attributes of <html>: each changes and takes away only its own', async () => {
    const lang = signal<string | undefined>('cs')
    const theme = signal('dark')
    const shown = signal(true)
    const Inside = sets(() => ({ htmlAttrs: lang() ? { lang: lang() as string, 'data-in': 'yes' } : {} }))
    const Outside = sets(() => ({ htmlAttrs: { class: theme(), 'data-theme': theme() } }))
    const { stop } = await start(() => [h(HeadProvider, null, h(Inside, null)), () => (shown() ? h(Outside, null) : null)])
    const html = document.documentElement
    const all = () => ['lang', 'data-in', 'class', 'data-theme'].map((name) => html.getAttribute(name))
    expect(all()).toEqual(['cs', 'yes', 'dark', 'dark'])
    lang.set('de')
    expect(all()).toEqual(['de', 'yes', 'dark', 'dark'])
    theme.set('light')
    expect(all()).toEqual(['de', 'yes', 'light', 'light'])
    lang.set(undefined)
    expect(all()).toEqual([null, null, 'light', 'light'])
    lang.set('cs')
    shown.set(false)
    expect(all()).toEqual(['cs', 'yes', null, null])
    stop()
    expect(all()).toEqual([null, null, null, null])
    expect(html.getAttributeNames().filter((name) => name.startsWith('data-pyreon-head'))).toEqual([])
  })

  it('two apps in one document: each has its own head, and what the later one says is shown', async () => {
    const App = (template: string, name: string) =>
      sets({ titleTemplate: template, meta: [{ name, content: 'app' }] }, () => h(RouterView, null))
    const first = await start(App('%s | One', 'one'))
    const second = await start(App('%s | Two', 'two'))
    expect(document.title).toBe('Home | Two')
    await first.router.push('/about')
    expect([document.title, ...metas()]).toEqual(['Home | Two', 'description=Home text', 'one=app', 'two=app'])
    second.stop()
    expect([document.title, ...metas()]).toEqual(['About | One', 'description=About text', 'one=app'])
  })

  it('two apps where only the pages set a head: another page of the first app keeps its place', async () => {
    const first = await start(View)
    const second = await start(sets({ title: 'Cart' }))
    await first.router.push('/about')
    expect([first.container.textContent, document.title]).toEqual(['About', 'Cart'])
    second.stop()
    expect(document.title).toBe('About')
  })
})

describe('useHead in an app that you mount yourself', () => {
  afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup()
    for (const el of document.head.querySelectorAll('[data-pyreon-head]')) el.remove()
  })

  it.each([
    ['mount', mount],
    ['hydrateRoot', (app: VNodeChild, el: HTMLElement) => hydrateRoot(el, app)],
  ])('with a router it needs no <HeadProvider> (%s)', async (_name, run) => {
    document.title = 'before'
    const router = createRouter({ routes, url: '/' })
    const app = h(RouterProvider, { router }, h(RouterView, null))
    const el = document.createElement('div')
    if (run !== mount) el.innerHTML = '<div data-pyreon-router-view="true"><p>Home</p></div>'
    cleanups.push(run(app, el))
    await Promise.resolve()
    expect(document.title).toBe('Home')
    await router.push('/about')
    expect(document.title).toBe('About')
  })
})

it('an island on a page of the server leaves its head alone', async () => {
  const app = serverPage('Article', '<meta data-pyreon-head="meta:description" name="description" content="server">')
  app.innerHTML = '<pyreon-island data-component="Like" data-hydrate="load" data-props="{}"></pyreon-island>'
  const stop = hydrateIslands({ Like: async () => ({ default: page('Like') }) })
  await vi.waitFor(() => expect(app.textContent).toBe('Like'))
  await Promise.resolve()
  expect(document.title).toBe('Article')
  expect(metas()).toEqual(['description=server'])
  stop()
  expect(metas()).toEqual(['description=server'])
  for (const cleanup of cleanups.splice(0)) cleanup()
  for (const el of document.head.querySelectorAll('[data-pyreon-head]')) el.remove()
})
